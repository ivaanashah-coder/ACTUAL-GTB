"""Command line: python -m gtb_pipeline <command>

  build     regenerate public/world from the legacy data + Boston 3D tiles (+ optional Overture)
  inspect   print what a Boston 3D download covers
  expand    pull Overture buildings/roads for a lon/lat box into the world before building
"""
from __future__ import annotations
import argparse, glob, json, os, time
from .sources import legacy, boston3d, overture, realdata
from . import detail, tiles, regions, roads as roadgen
from .geo import lonlat_to_local

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(HERE)


def cmd_build(a):
    t = time.time()
    print("[1/5] legacy map data")
    W = legacy.load(a.legacy)
    print("[1a] real-world house styles, porches and driveways")
    realdata.apply(W, a.realdata)
    if a.expand:
        lon0, lat0, lon1, lat1 = (float(v) for v in a.expand.split(","))
        print("[1b] Overture expansion", a.expand)
        overture.load_buildings((lon0, lat0, lon1, lat1), W)
        rds = overture.load_roads((lon0, lat0, lon1, lat1))
        rt, wt, cb, mk = roadgen.build(rds)
        import numpy as np
        W.landcover["road"] = np.vstack([W.landcover["road"], rt]) if len(rt) else W.landcover["road"]
        W.landcover["walk"] = np.vstack([W.landcover["walk"], wt]) if len(wt) else W.landcover["walk"]
        W.curbs = np.vstack([W.curbs, cb]) if len(cb) else W.curbs
        W.marks = np.vstack([W.marks, mk]) if len(mk) else W.marks
        x0, z1 = lonlat_to_local(lon0, lat0)
        x1, z0 = lonlat_to_local(lon1, lat1)
        b = W.bounds
        W.bounds = (min(b[0], float(x0)), min(b[1], float(z0)), max(b[2], float(x1)), max(b[3], float(z1)))
    print("[2/5] Boston 3D Smart Model tiles")
    W.regions = []
    for bz in sorted(glob.glob(os.path.join(a.boston, "*BldgModels_OBJ*.zip"))):
        tile = os.path.basename(bz).split("_BldgModels")[0].split("-")[-1].replace("BOS_", "")
        tz = sorted(glob.glob(os.path.join(a.boston, f"*_{tile}_TerrainMesh*_OBJ*.zip")))
        Wt = boston3d.load_tile(bz, tz[0] if tz else None, None, ground_from_world=False)
        cx, cz = Wt.buildings[0].centroid if Wt.buildings else (0, 0)
        x0, z0, x1, z1 = W.bounds
        if x0 <= cx <= x1 and z0 <= cz <= z1:
            # inside the streamed map: replace overlapping footprints with the City's models
            from shapely.geometry import Polygon, Point
            from shapely.strtree import STRtree
            tree = STRtree([Polygon(b.rings[0]) for b in Wt.buildings])
            keep = [b for b in W.buildings if not len(tree.query(Point(b.centroid), predicate="intersects"))]
            print(f"  {tile}: inside the map, replacing {len(W.buildings) - len(keep)} footprints")
            for b in Wt.buildings:
                b.ground = float(W.ground(*b.centroid))
            W.buildings = keep + Wt.buildings
        elif tz:
            label = {"O_7": "Georges Island (Boston Harbor)"}.get(tile, f"Boston tile {tile}")
            W.regions.append(regions.write_boston_tile(Wt, a.out, tile.lower(), label))
    print("[3/5] detail tiers and house sites")
    detail.apply(W, a.detail)
    print("[4/5] tiles, far LOD, terrain, collision")
    tiles.build(W, a.out)
    print(f"[5/5] done in {time.time() - t:.1f}s -> {a.out}")


def cmd_inspect(a):
    W = boston3d.load_tile(a.zip, None, None, ground_from_world=False)
    import numpy as np
    from .geo import local_to_lonlat
    c = np.array([b.centroid for b in W.buildings])
    lon, lat = local_to_lonlat(c[:, 0], c[:, 1])
    print(f"{len(W.buildings)} structures, lon {lon.min():.5f}..{lon.max():.5f}, lat {lat.min():.5f}..{lat.max():.5f}")
    print("names:", sorted({b.name for b in W.buildings if b.name}))


def main():
    p = argparse.ArgumentParser(prog="gtb_pipeline")
    sp = p.add_subparsers(dest="cmd", required=True)
    b = sp.add_parser("build")
    b.add_argument("--legacy", default=os.path.join(ROOT, "public", "classic"))
    b.add_argument("--boston", default=os.path.join(ROOT, "data", "boston3d"))
    b.add_argument("--detail", default=os.path.join(HERE, "config", "detail.json"))
    b.add_argument("--out", default=os.path.join(ROOT, "public", "world"))
    b.add_argument("--realdata", default=os.path.join(ROOT, "data", "realdata"))
    b.add_argument("--expand", help="lon0,lat0,lon1,lat1 box to add from Overture")
    b.set_defaults(fn=cmd_build)
    i = sp.add_parser("inspect")
    i.add_argument("zip")
    i.set_defaults(fn=cmd_inspect)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
