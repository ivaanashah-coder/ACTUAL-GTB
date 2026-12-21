"""Shape houses, porches and driveways from real-world records (data/realdata, see scripts/fetch_realdata.py).

  MassGIS Property Tax Parcels (Brookline assessor): each house's architectural style and number of
  stories. A Colonial gets a side-gabled 8:12 roof and an entry portico, a Cape one and a half storeys
  under a steep 12:12 roof, a Ranch one storey under a low roof, a Tudor a very steep roof, a Victorian a
  steep roof and a full-width front porch, a two- or three-decker stacked porches on every floor, a row
  house a flat roof and a front stoop, and so on. The building's height stays the lidar-measured one.
  Small outbuildings on a house lot become garages.

  OpenStreetMap: mapped driveways replace the estimated ones on those lots, and building tags (garage,
  shed, roof:shape, building:levels) are used where the assessor has nothing or where a mapper recorded
  the roof shape.
"""
from __future__ import annotations
import json, math, os
from collections import Counter
import numpy as np
from ..world import World, STYLES, ROOFS

S = {n: i for i, n in enumerate(STYLES)}
R = {n: i for i, n in enumerate(ROOFS)}
RESIDENTIAL = {S["colonial"], S["victorian"], S["triple_decker"], S["mansion"], S["garage"], S["brick_apartment"]}

# porch codes read by the client (src/world/meshWorker.ts): 0 estimated, 1 none, 2 entry portico or stoop,
# 3 full-width front porch, 4 porches on every floor
NONE, STOOP, PORCH, STACKED = 1, 2, 3, 4

# assessor style -> (game style or None to keep, roof, pitch rise/run, ridge 'side'|'front'|None, porch, small?)
HOUSE = {
    "COLONIAL": ("colonial", "gabled", 8 / 12, "side", STOOP),
    "GARRISON": ("colonial", "gabled", 8 / 12, "side", STOOP),
    "CAPE": ("colonial", "gabled", 12 / 12, "side", STOOP),
    "RANCH": ("colonial", "hipped", 4 / 12, "side", STOOP),
    "RAISED-RANCH": ("colonial", "gabled", 4 / 12, "side", STOOP),
    "SPLIT_LEVL": ("colonial", "gabled", 5 / 12, "side", STOOP),
    "TUDOR": (None, "gabled", 14 / 12, "front", STOOP),
    "VICTORIAN": ("victorian", "gabled", 10 / 12, "front", PORCH),
    "OLD_STYLE": ("victorian", "gabled", 9 / 12, "front", PORCH),
    "C HOUSE CONDO": ("victorian", "gabled", 9 / 12, "front", PORCH),
    "C_HOUSE": ("victorian", "gabled", 9 / 12, "front", PORCH),
    "BUNGALOW": ("colonial", "gabled", 6 / 12, "side", PORCH),
    "DUPLEX": ("victorian", "gabled", 8 / 12, "front", STACKED),
    "DUPLEX CONDO": ("victorian", "gabled", 8 / 12, "front", STACKED),
    "DECKER": ("triple_decker", None, 6 / 12, "front", STACKED),
    "DECKER CONDO": ("triple_decker", None, 6 / 12, "front", STACKED),
    "CONVENTIONAL CONTEMP": (None, "keep", 5 / 12, None, STOOP),
    "CONTEMPORY": (None, "keep", 5 / 12, None, STOOP),
    "ROW END": (None, "flat", 0, None, STOOP),
    "ROW MIDDLE": (None, "flat", 0, None, STOOP),
    "ROW END CONDO": (None, "flat", 0, None, STOOP),
    "ROW MIDDLE CONDO": (None, "flat", 0, None, STOOP),
}
OSM_ROOF = {"gabled": ("gabled", 8 / 12), "hipped": ("hipped", 6 / 12), "flat": ("flat", 0), "skillion": ("skillion", 4 / 12),
            "pyramidal": ("pyramidal", 8 / 12), "gambrel": ("gabled", 14 / 12), "mansard": ("hipped", 16 / 12),
            "half-hipped": ("hipped", 9 / 12), "quadruple_saltbox": ("hipped", 8 / 12)}
STOREY = 2.75   # metres per storey


def _poly(rings):
    from shapely.geometry import Polygon
    p = Polygon(rings[0], rings[1:]).buffer(0)
    return p


def _stories(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _rect(ring):
    """minimum rotated rectangle of a footprint as a roof rect (cx, cz, ang, halfA, halfB), A the long side"""
    from shapely.geometry import Polygon
    m = np.asarray(Polygon(ring).minimum_rotated_rectangle.exterior.coords)[:4]
    e0, e1 = m[1] - m[0], m[2] - m[1]
    if np.hypot(*e0) < np.hypot(*e1):
        e0, e1 = e1, e0
    c = m.mean(0)
    return (float(c[0]), float(c[1]), float(math.atan2(e0[1], e0[0])), float(np.hypot(*e0) / 2), float(np.hypot(*e1) / 2))


def _front_angle(b):
    r = b.rings[0]
    for i, f in enumerate(b.edge_flags):
        if f & 2:
            p, q = r[i], r[(i + 1) % len(r)]
            return math.atan2(q[1] - p[1], q[0] - p[0])
    return None


def _orient(b, ridge):
    """turn a one-rect roof so the ridge runs along the street (side gable) or toward it (front gable)"""
    if ridge is None or len(b.roof_rects) != 1:
        return
    fa = _front_angle(b)
    if fa is None:
        return
    x, z, a, A, B = b.roof_rects[0]
    along = abs(math.cos(a - fa)) > 0.707          # ridge (A axis) runs along the front
    if along == (ridge == "side"):
        return
    if max(A, B) / max(0.1, min(A, B)) > 1.5:       # a ridge across a long, narrow house would tower: trust the footprint
        return
    b.roof_rects[0] = (x, z, a + math.pi / 2, B, A)


def _shape(b, roof, pitch, floors):
    """set roof type and rise; the lidar height stays the peak, and the walls keep room for every storey"""
    if roof == "keep":
        roof = ROOFS[b.roof]
    if roof == "flat" or roof is None:
        b.roof, b.roof_h = R["flat"], 0.0
        return
    if not b.roof_rects:
        b.roof_rects = [_rect(b.rings[0])]
    b.roof = R[roof]
    half = max(r[4] for r in b.roof_rects)
    rise = half * pitch
    room = b.h - max(b.mh, 0) - max(1, floors) * STOREY - 0.3
    b.roof_h = float(max(0.8, min(rise, room))) if room > 0.8 else float(min(rise, max(0.6, b.h * 0.3)))


def apply(W: World, folder: str, log=print):
    from shapely.geometry import Point, LineString, Polygon
    from shapely.strtree import STRtree
    from shapely.ops import unary_union
    pp = os.path.join(folder, "parcels.json"); op = os.path.join(folder, "osm.json")
    if not os.path.exists(pp):
        log("  no real-world house data (run pipeline/scripts/fetch_realdata.py)")
        return
    P = json.load(open(pp))["parcels"]
    O = json.load(open(op)) if os.path.exists(op) else {"driveways": [], "buildings": []}
    polys, recs, P_ok = [], [], []
    for p in P:
        try:
            g = _poly(p["rings"]) if len(p["rings"]) == 1 else unary_union([_poly([r]) for r in p["rings"]])
        except Exception:
            continue
        if g.is_empty:
            continue
        polys.append(g); recs.append(p["recs"]); P_ok.append(p)
    ptree = STRtree(polys)
    foot = [Polygon(b.rings[0]).buffer(0) for b in W.buildings]
    btree = STRtree(foot)

    # OSM building tags, by the footprint their node centroid falls in
    tags = {}
    for ob in O["buildings"]:
        for i in btree.query(Point(ob["c"]), predicate="intersects"):
            tags[int(i)] = ob["tags"]

    # which buildings stand on which parcel
    on = {}
    for i, f in enumerate(foot):
        if f.is_empty:
            continue
        hit = ptree.query(f.representative_point(), predicate="intersects")
        if len(hit):
            on.setdefault(int(hit[0]), []).append(i)

    stats = Counter()
    for pi, bis in on.items():
        rs = [r for r in recs[pi] if r[0]]
        if not rs:
            continue
        style = Counter(r[0] for r in rs).most_common(1)[0][0]
        stories = max(_stories(r[1]) for r in rs)
        rule = HOUSE.get(style)
        bis = [i for i in bis if W.buildings[i].style in RESIDENTIAL and W.buildings[i].tier < 2]
        if not bis:
            continue
        main = max(bis, key=lambda i: foot[i].area)
        for i in bis:
            b = W.buildings[i]
            if i != main and (foot[i].area < 60 or foot[i].area < 0.35 * foot[main].area) and b.h < 6.5:
                # an outbuilding on a house lot: a garage
                b.style, b.floors = S["garage"], 1
                _shape(b, "gabled", 6 / 12, 0); b.porch = NONE; stats["garage"] += 1
                continue
            if rule is None:
                continue
            gst, roof, pitch, ridge, porch = rule
            if gst == "triple_decker" and b.style == S["brick_apartment"]:
                gst = None
            if gst:
                b.style = S[gst]
            floors = int(stories + 0.2) if stories else b.floors
            if floors:
                b.floors = max(1, min(floors, 6))
            if roof is None:   # deckers: flat-topped three-deckers, gable-front two-deckers
                roof = "flat" if stories >= 2.9 else "gabled"
            _orient(b, ridge)
            _shape(b, roof, pitch, b.floors if stories < 1.4 or style != "CAPE" else 1)
            b.porch = porch
            stats[style] += 1

    # OSM tags: garages and sheds, mapped roof shapes and levels
    for i, t in tags.items():
        b = W.buildings[i]
        if b.style not in RESIDENTIAL or b.tier >= 2:
            continue
        if t.get("building") in ("garage", "garages", "shed", "carport"):
            b.style, b.floors, b.porch = S["garage"], 1, NONE
            if "roof:shape" not in t:
                _shape(b, "gabled" if t.get("building") != "garages" else "flat", 5 / 12, 0)
            stats["osm garage"] += 1
        if t.get("building:levels", "").isdigit() and not b.floors:
            b.floors = int(t["building:levels"])
        rsh = OSM_ROOF.get(t.get("roof:shape", ""))
        if rsh:
            _shape(b, rsh[0], rsh[1], b.floors); stats["osm roof"] += 1

    # measured roofs and porches from the USGS lidar scan (scripts/lidar_houses.py) override the estimates
    lp = os.path.join(folder, "lidar.json")
    L = json.load(open(lp)) if os.path.exists(lp) else {"houses": [], "driveways": [], "lawn_lots": []}
    for h in L["houses"]:
        i = h["i"]
        if i >= len(W.buildings):
            continue
        b = W.buildings[i]
        c = foot[i].centroid
        if abs(c.x - h["c"][0]) > 2 or abs(c.y - h["c"][1]) > 2 or b.tier >= 2:
            continue                                   # footprints changed since the scan was measured
        b.roof_rects = [tuple(r) for r in h["rects"]]
        if h["roof"] == "flat":
            b.roof, b.roof_h = R["flat"], 0.0
        else:
            b.roof = R[h["roof"]]
            b.roof_h = float(min(max(h["rh"], 0.6), max(0.6, b.h - 2.4)))
        if b.porch != STACKED:
            b.porch = h["porch"]
        stats["lidar"] += 1
        stats["lidar " + h["roof"]] += 1

    # driveways mapped in OSM replace the estimated driveways on the lots they cross
    import mapbox_earcut as earcut
    x0, z0, x1, z1 = W.bounds
    drives, lots_hit = [], set()
    SURF = {"paving_stones": 16, "sett": 16, "bricks": 16, "concrete": 17, "gravel": 18, "fine_gravel": 18, "compacted": 18}
    for d in O["driveways"]:
        ln = LineString(d["line"])
        c = ln.centroid
        if not (x0 < c.x < x1 and z0 < c.y < z1) or not len(btree.query(c.buffer(40))):
            continue
        area = ln.buffer(1.5, cap_style=2, join_style=2)
        near = [foot[i] for i in btree.query(area) if foot[i].intersects(area)]
        if near:
            area = area.difference(unary_union(near))
        if area.is_empty or area.area < 4:
            continue
        drives.append((SURF.get(d.get("surface") or "", 15), area))
        for pi in ptree.query(ln):
            if polys[pi].intersection(ln).length > 3:
                lots_hit.add(int(pi))
    # keep them off the street and the sidewalk: they end where the pavement begins
    from shapely.geometry import Polygon as Pg
    pave = [Pg(t) for k in ("road", "walk") for t in W.landcover.get(k, [])]
    pave = [g for g in pave if g.is_valid and g.area > 0.01]
    ptree2 = STRtree(pave)
    for n, (kind, area) in enumerate(drives):
        hit = [pave[i] for i in ptree2.query(area) if pave[i].intersects(area)]
        if hit:
            drives[n] = (kind, area.difference(unary_union(hit).buffer(0.05)))
    # then driveways measured from the lidar (dark asphalt against lawn), on lots OSM doesn't cover;
    # lots whose side yards the scan shows clearly as lawn lose their estimated driveway
    pid = {p["id"]: k for k, p in enumerate(P_ok)}
    n_lidar = 0
    for d in L["driveways"]:
        k = pid.get(d["lot"])
        if k is None or k in lots_hit:
            continue
        cx, cz, a, A, B = d["rect"]; ca, sa = math.cos(a), math.sin(a)
        area = Polygon([(cx + ca * u - sa * v, cz + sa * u + ca * v) for u, v in [(-A, -B), (A, -B), (A, B), (-A, B)]])
        near = [foot[i] for i in btree.query(area) if foot[i].intersects(area)]
        if near:
            area = area.difference(unary_union(near))
        hit = [pave[i] for i in ptree2.query(area) if pave[i].intersects(area)]
        if hit:
            area = area.difference(unary_union(hit).buffer(0.05))
        if area.is_empty or area.area < 4:
            continue
        drives.append((15, area)); lots_hit.add(k); n_lidar += 1
    for lid in L.get("lawn_lots", []):
        k = pid.get(lid)
        if k is not None and k not in lots_hit:
            lots_hit.add(k); stats["lawn"] += 1
    hit_polys = [polys[i] for i in lots_hit]
    htree = STRtree(hit_polys) if hit_polys else None
    kept = []
    removed = 0
    for g in W.lot_ground:
        if g[0] == 15 and htree is not None:
            cpt = Point((g[1] + g[3] + g[5]) / 3, (g[2] + g[4] + g[6]) / 3)
            if len(htree.query(cpt, predicate="intersects")):
                removed += 1
                continue
        kept.append(g)
    added = 0
    for kind, area in drives:
        for part in (list(area.geoms) if hasattr(area, "geoms") else [area]):
            if part.geom_type != "Polygon" or part.area < 2:
                continue
            rings = [np.asarray(part.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in part.interiors]
            verts = np.vstack(rings)
            ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
            tri = earcut.triangulate_float64(verts, ends).reshape(-1, 3)
            for a, b_, c_ in tri:
                kept.append((kind, float(verts[a][0]), float(verts[a][1]), float(verts[b_][0]), float(verts[b_][1]), float(verts[c_][0]), float(verts[c_][1])))
                added += 1
    W.lot_ground = kept
    joined = _reach_road(W, foot, btree)
    W.credits.append("House styles and storeys: MassGIS Property Tax Parcels (Brookline assessor)")
    if L["houses"]:
        W.credits.append("Roof shapes, porches and driveways measured from USGS 3DEP lidar (MA_CentralEastern_1_2021)")
    log(f"  real-world houses: {sum(v for k, v in stats.items() if k in HOUSE)} shaped by assessor style, "
        f"{stats['garage'] + stats['osm garage']} garages, {stats['osm roof']} OSM roof shapes")
    log(f"  lidar: {stats['lidar']} roofs measured (flat {stats['lidar flat']}, gabled {stats['lidar gabled']}, hipped {stats['lidar hipped']}, pyramidal {stats['lidar pyramidal']}); "
        f"{n_lidar} driveways measured, {stats['lawn']} lots seen to have none")
    log(f"  driveways: {len(drives) - n_lidar} from OpenStreetMap ({added} triangles) replace {removed} estimated triangles on {len(lots_hit)} lots")
    top = ", ".join(f"{k.lower()} {v}" for k, v in stats.most_common(8) if k in HOUSE)
    log(f"  styles: {top}")
    log(f"  driveways joined to the road: {joined}")


def _reach_road(W: World, foot, btree) -> int:
    """Every driveway runs to the street: where one stops short, pave the gap from its street end straight
    to the nearest road surface (the sidewalk sits over the joining strip, like a curb cut)."""
    import mapbox_earcut as earcut
    from shapely.geometry import Polygon, LineString, Point
    from shapely.strtree import STRtree
    from shapely.ops import unary_union, nearest_points
    roads = [Polygon(t) for t in W.landcover.get("road", [])]
    roads = [g for g in roads if g.is_valid and g.area > 0.05]
    if not roads:
        return 0
    rtree = STRtree(roads)
    by_kind = {}
    for g in W.lot_ground:
        if g[0] == 15:
            by_kind.setdefault(g[0], []).append(Polygon([(g[1], g[2]), (g[3], g[4]), (g[5], g[6])]).buffer(0.02))
    n = 0
    for kind, tris in by_kind.items():
        merged = unary_union(tris)
        for d in (list(merged.geoms) if hasattr(merged, "geoms") else [merged]):
            if d.area < 8:
                continue
            m = np.asarray(d.minimum_rotated_rectangle.exterior.coords)[:4]
            e0, e1 = m[1] - m[0], m[2] - m[1]
            if np.hypot(*e0) < np.hypot(*e1):
                e0, e1 = e1, e0
            width = float(np.clip(np.hypot(*e1), 2.6, 3.6))
            if np.hypot(*e0) < 3:
                continue
            c = m.mean(0); u = e0 / np.hypot(*e0)
            best = None
            for end in (c + e0 / 2, c - e0 / 2):
                pe = Point(end)
                near = rtree.query(pe.buffer(30))
                if not len(near):
                    continue
                rr = min((roads[i] for i in near), key=lambda g: g.distance(pe))
                dist = rr.distance(pe)
                if best is None or dist < best[0]:
                    best = (dist, end, rr)
            if best is None or best[0] < 0.4 or best[0] > 30:
                continue
            dist, end, rr = best
            p0, p1 = nearest_points(Point(end), rr)
            v = np.array([p1.x - end[0], p1.y - end[1]]); L = np.hypot(*v)
            if L < 1e-3:
                continue
            v /= L
            # start a little inside the driveway and finish half a metre into the road
            a = np.asarray(end) - v * 1.0; b = np.asarray([p1.x, p1.y]) + v * 0.5
            strip = LineString([tuple(a), tuple(b)]).buffer(width / 2, cap_style=2, join_style=2)
            near = [foot[i] for i in btree.query(strip) if foot[i].intersects(strip)]
            if near:
                strip = strip.difference(unary_union(near))
                if strip.is_empty or strip.length == 0:
                    continue
            for part in (list(strip.geoms) if hasattr(strip, "geoms") else [strip]):
                if part.geom_type != "Polygon" or part.area < 1:
                    continue
                rings = [np.asarray(part.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in part.interiors]
                verts = np.vstack(rings); ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
                for i0, i1, i2 in earcut.triangulate_float64(verts, ends).reshape(-1, 3):
                    W.lot_ground.append((kind, float(verts[i0][0]), float(verts[i0][1]), float(verts[i1][0]), float(verts[i1][1]), float(verts[i2][0]), float(verts[i2][1])))
            n += 1
    return n
