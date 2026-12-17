"""Generate drivable road surfaces, sidewalks, curbs and lane markings from centrelines.

Used when the map is expanded beyond the legacy area (Overture/OSM centrelines).
"""
from __future__ import annotations
import numpy as np
from shapely.geometry import LineString
from shapely.ops import unary_union, triangulate
from shapely import constrained_delaunay_triangles

WALK_W = 2.4
_PEDESTRIAN = {"footway", "path", "cycleway", "steps", "pedestrian", "track", "bridleway"}


def _tris(poly_union):
    tris = constrained_delaunay_triangles(poly_union)
    out = []
    for t in getattr(tris, "geoms", []):
        c = np.asarray(t.exterior.coords)[:3]
        out.append(c)
    return np.asarray(out).reshape(-1, 3, 2)


def build(roads, log=print):
    drive = [r for r in roads if r["cls"] not in _PEDESTRIAN]
    lines = [(LineString(r["pts"]), r) for r in drive if len(r["pts"]) >= 2]
    road_poly = unary_union([l.buffer(r["width"] / 2, cap_style="flat", join_style="round") for l, r in lines])
    walk_poly = unary_union([l.buffer(r["width"] / 2 + WALK_W, cap_style="flat") for l, r in lines
                             if r["cls"] not in ("motorway", "service")]).difference(road_poly)
    road_t, walk_t = _tris(road_poly), _tris(walk_poly)
    curbs = []
    for g in getattr(road_poly, "geoms", [road_poly]):
        for ring in [g.exterior, *g.interiors]:
            c = np.asarray(ring.coords)
            curbs += [(*c[i], *c[i + 1]) for i in range(len(c) - 1)]
    marks = []
    for l, r in lines:
        if r["width"] < 8.5:
            continue
        L = l.length
        for d in np.arange(0, L - 3, 6):
            a, b = l.interpolate(d), l.interpolate(min(L, d + 3))
            marks.append((a.x, a.y, b.x, b.y, 0))   # yellow centre dashes
    log(f"  roads: {len(road_t)} road tris, {len(walk_t)} sidewalk tris, {len(curbs)} curb edges")
    return road_t, walk_t, np.asarray(curbs).reshape(-1, 4), np.asarray(marks).reshape(-1, 5)
