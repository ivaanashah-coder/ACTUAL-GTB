"""Expand the map with Overture Maps data (buildings + transportation), read straight
from Overture's public S3 bucket with a bounding-box filter.

Overture is ODbL/CDLA; credit it in game. OpenStreetMap's own API was unreachable from
the build machine, and Overture's transportation theme carries the OSM road network.
"""
from __future__ import annotations
import json
import numpy as np
from ..geo import lonlat_to_local
from ..world import World, Building, STYLES, ROOFS

RELEASE = "2026-11-18.0"
BUCKET = "overturemaps-us-west-2/release"

_ROAD_W = {"motorway": 14, "trunk": 13, "primary": 12, "secondary": 10.5, "tertiary": 9,
           "residential": 7.5, "unclassified": 7, "living_street": 6, "service": 4.5}


def _dataset(theme, typ, release):
    import pyarrow.dataset as ds, pyarrow.fs as fs
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    return ds.dataset(f"{BUCKET}/{release}/theme={theme}/type={typ}/", filesystem=s3, format="parquet")


def _bbox_filter(bbox):
    import pyarrow.compute as pc
    x0, y0, x1, y1 = bbox
    return ((pc.field("bbox", "xmin") < x1) & (pc.field("bbox", "xmax") > x0)
            & (pc.field("bbox", "ymin") < y1) & (pc.field("bbox", "ymax") > y0))


def _style(cls, subtype, h, area, floors):
    cls, subtype = (cls or ""), (subtype or "")
    if subtype in ("commercial", "retail") or cls in ("retail", "commercial"):
        return STYLES.index("office") if h > 25 else STYLES.index("storefront")
    if subtype in ("education", "civic", "religious", "medical", "transportation") or cls in ("school", "church", "hospital", "university"):
        return STYLES.index("institutional")
    if cls in ("garage", "shed", "carport") or area < 40:
        return STYLES.index("garage")
    if h > 14 or area > 600:
        return STYLES.index("brick_apartment")
    if floors == 3 and area < 220:
        return STYLES.index("triple_decker")
    return STYLES.index("colonial")


def load_buildings(bbox, world: World | None = None, release=RELEASE, skip_existing=True, log=print):
    """bbox = (lon0, lat0, lon1, lat1)."""
    from shapely import wkb
    from shapely.geometry import Point
    W = world or World()
    d = _dataset("buildings", "building", release)
    cols = ["id", "geometry", "height", "num_floors", "roof_shape", "class", "subtype", "names", "bbox"]
    tb = d.to_table(columns=cols, filter=_bbox_filter(bbox))
    log(f"  overture buildings in bbox: {tb.num_rows}")
    taken = None
    if skip_existing and W.buildings:
        from shapely.strtree import STRtree
        from shapely.geometry import Polygon
        polys = [Polygon(b.rings[0]) for b in W.buildings]
        taken = STRtree(polys)
    added = 0
    for r in tb.to_pylist():
        g = wkb.loads(r["geometry"])
        polys = [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))
        for p in polys:
            ext = np.asarray(p.exterior.coords)[:-1]
            x, z = lonlat_to_local(ext[:, 0], ext[:, 1])
            ring = np.stack([x, z], 1)
            if taken is not None:
                c = Point(ring.mean(0))
                if len(taken.query(c, predicate="intersects")):
                    continue
            holes = []
            for it in p.interiors:
                hh = np.asarray(it.coords)[:-1]
                hx, hz = lonlat_to_local(hh[:, 0], hh[:, 1])
                holes.append(np.stack([hx, hz], 1))
            floors = int(r["num_floors"] or 0)
            h = r["height"] or (floors * 3.2 if floors else None)
            area = abs(float(np.dot(ring[:, 0], np.roll(ring[:, 1], -1)) - np.dot(ring[:, 1], np.roll(ring[:, 0], -1)))) / 2
            src = 0 if r["height"] else (1 if floors else 3)
            if h is None:
                h = 4.0 if area < 40 else 9.5
            rs = (r["roof_shape"] or "").lower()
            roof = ROOFS.index(rs) if rs in ROOFS else (0 if (h > 13 or area > 500) else 1)
            nm = ((r.get("names") or {}).get("primary") or "")
            W.buildings.append(Building(rings=[ring] + holes, h=float(h), style=_style(r["class"], r["subtype"], h, area, floors),
                                        roof=roof, roof_h=min(4.5, max(1.8, area ** .5 * .22)) if roof else 0.0,
                                        floors=floors, name=nm, hsrc=src, source="overture",
                                        seed=(hash(r["id"]) % 4096) / 4095))
            added += 1
    log(f"  overture: added {added} buildings not already in the map")
    return W


def load_roads(bbox, release=RELEASE, log=print):
    """Road centrelines in local metres: [{name, cls, width, lanes, oneway, pts (N,2)}]."""
    from shapely import wkb
    d = _dataset("transportation", "segment", release)
    tb = d.to_table(columns=["id", "geometry", "subtype", "class", "names", "bbox"], filter=_bbox_filter(bbox))
    out = []
    for r in tb.to_pylist():
        if r["subtype"] != "road":
            continue
        g = wkb.loads(r["geometry"])
        c = np.asarray(g.coords)
        x, z = lonlat_to_local(c[:, 0], c[:, 1])
        cls = r["class"] or "unclassified"
        out.append({"name": ((r.get("names") or {}).get("primary") or ""), "cls": cls,
                    "width": _ROAD_W.get(cls, 3.0 if cls in ("footway", "path", "cycleway") else 7.0),
                    "pts": np.stack([x, z], 1)})
    log(f"  overture road segments: {len(out)}")
    return out
