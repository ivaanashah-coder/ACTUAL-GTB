"""Import City of Boston 3D Smart Model downloads (BPDA).

Download page: https://www.bostonplans.org/3d-data-maps/3d-smart-model/3d-data-download
Each download is one 5,000 ft x 5,000 ft tile, e.g. BOS_O_7:
  BOS_<tile>_BldgModels_OBJ.zip   catalog.csv + objz/<Model_ID>_OBJ.zip (one OBJ per structure)
  BOS_<tile>_TerrainMesh_<yr>_OBJ.zip   one terrain mesh + ground-plan photo
  BOS_<tile>_CityModel_SKP.zip    the same buildings as one SketchUp file (not used:
                                  SketchUp's format has no open reader; the OBJs carry
                                  identical geometry)

Coordinates are NAD83 Massachusetts Mainland (EPSG:2249) in US survey feet, shifted by
(-731100, -2902900) ft. Heights are feet above the city datum.

Note: the City's model covers the City of Boston only. Brookline is its own town, so
Brookline buildings come from the legacy/Overture sources; Boston tiles add Fenway,
Longwood, Allston, Mission Hill, Jamaica Plain and the rest of the city as the map grows.
"""
from __future__ import annotations
import csv, glob, io, os, zipfile
import numpy as np
from ..geo import MassStatePlane, FT
from ..world import World, Building, HeightBlock, STYLES

OFFSET_FT = (731100.0, 2902900.0)
_SP = None


def _sp():
    global _SP
    if _SP is None:
        _SP = MassStatePlane()
    return _SP


def to_local(xft, yft):
    return _sp().to_local(np.asarray(xft) + OFFSET_FT[0], np.asarray(yft) + OFFSET_FT[1])


def tile_id_for(lon, lat):
    """Best-effort tile name (column letter A.. and row number) for a WGS84 point."""
    from pyproj import Transformer
    t = Transformer.from_crs("EPSG:4326", "EPSG:2249", always_xy=True)
    X, Y = t.transform(lon, lat)
    x, y = X - OFFSET_FT[0], Y - OFFSET_FT[1]
    return f"{chr(ord('A') + int(x // 5000) - 1)}_{int(y // 5000)}"


def _read_obj(text):
    v, faces = [], []
    for line in text.splitlines():
        if line.startswith("v "):
            v.append([float(a) for a in line.split()[1:4]])
        elif line.startswith("f "):
            idx = [int(p.split("/")[0]) for p in line.split()[1:]]
            for i in range(1, len(idx) - 1):
                faces.append((idx[0], idx[i], idx[i + 1]))
    v = np.asarray(v, dtype=np.float64).reshape(-1, 3)
    f = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    f[f < 0] += len(v) + 1     # negative (relative) indices
    return v, f - 1


def _style_for(row, height_m, area):
    use = (row.get("StructUse") or "").lower()
    kind = (row.get("StructType") or "").lower()
    if kind in ("wall", "dock", "bridge"):
        return STYLES.index("institutional")
    if "resid" in use and height_m < 14:
        return STYLES.index("triple_decker")
    if height_m > 30:
        return STYLES.index("office")
    if "commerc" in use or "retail" in use:
        return STYLES.index("storefront")
    return STYLES.index("brick_apartment")


def load_tile(bldg_zip=None, terrain_zip=None, world: World | None = None, log=print,
              ground_from_world=True) -> World:
    """Read one tile's buildings (and terrain) into `world` (new World if None)."""
    W = world or World()
    n_added = 0
    if bldg_zip:
        Z = zipfile.ZipFile(bldg_zip)
        rows = list(csv.DictReader(io.TextIOWrapper(Z.open("catalog.csv"), encoding="utf-8-sig")))
        names = {os.path.basename(n): n for n in Z.namelist()}
        for row in rows:
            mid = row["Model_ID"]
            inner = names.get(f"{mid}_OBJ.zip")
            if not inner:
                continue
            iz = zipfile.ZipFile(io.BytesIO(Z.read(inner)))
            objs = [n for n in iz.namelist() if n.lower().endswith(".obj")]
            if not objs:
                continue
            v, f = _read_obj(iz.read(objs[0]).decode("utf-8", "replace"))
            if len(f) == 0:
                continue
            x, z = to_local(v[:, 0], v[:, 1])
            elev = v[:, 2] * FT
            gx, gz = float(np.mean(x)), float(np.mean(z))
            g0 = float(W.ground(gx, gz)) if (ground_from_world and W.heights) else float(elev.min())
            verts = np.stack([x, elev - elev.min(), z], axis=1)      # y relative to the model's base
            # footprint: convex-ish outline from the lowest vertices (good enough for LOD/collision)
            from shapely.geometry import MultiPoint
            hull = MultiPoint(list(zip(x, z))).convex_hull
            if hull.geom_type != "Polygon":
                continue
            ring = np.asarray(hull.exterior.coords)[:-1]
            h = float(elev.max() - elev.min())
            b = Building(rings=[ring], h=max(h, 0.3), style=_style_for(row, h, hull.area), roof=0,
                         facade=0x9C8F80 if row.get("StructType") != "Building" else 0xA89880,
                         name=(row.get("Name") or "").title(), hsrc=6, source="boston3d",
                         mesh=(verts.astype(np.float32), f.astype(np.int32)))
            b.ground = g0
            b.base_elev = float(elev.min())
            W.buildings.append(b)
            n_added += 1
        log(f"  boston3d {os.path.basename(bldg_zip)}: {n_added} structures")
    if terrain_zip:
        Z = zipfile.ZipFile(terrain_zip)
        obj = [n for n in Z.namelist() if n.lower().endswith(".obj")][0]
        v, f = _read_obj(Z.read(obj).decode("utf-8", "replace"))
        x, z = to_local(v[:, 0], v[:, 1])
        tex = [n for n in Z.namelist() if n.lower().endswith((".jpg", ".png"))]
        W.boston_terrain = getattr(W, "boston_terrain", []) + [{
            "v": np.stack([x, v[:, 2] * FT, z], 1), "f": f, "ft": v[:, :2],
            "zip": terrain_zip, "tex": tex[0] if tex else None}]
        log(f"  boston3d terrain {os.path.basename(terrain_zip)}: {len(v)} vertices, {len(f)} triangles")
    return W


def load_folder(folder, world=None, log=print):
    W = world
    for bz in sorted(glob.glob(os.path.join(folder, "*BldgModels_OBJ*.zip"))):
        tile = os.path.basename(bz).split("_BldgModels")[0]
        tz = sorted(glob.glob(os.path.join(folder, f"{tile}_TerrainMesh*_OBJ*.zip")))
        W = load_tile(bz, tz[0] if tz else None, W, log=log)
    return W
