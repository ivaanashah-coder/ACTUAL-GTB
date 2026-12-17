"""Import the original game's data (Ivaan's version).

The scripts that produced those files are lost, but the files themselves hold the
merged OpenStreetMap + Overture + MassGIS + lidar data. This importer decodes them
back into the pipeline's World model so the new pipeline can regenerate tiles,
re-tier detail and merge in new sources (Boston 3D, Overture) on top.

Inputs (from the legacy folder):
  world.json   manifest, report, POIs
  gtb.json     street graph, shops, street furniture
  height.json  gzip'd terrain blocks (cm, delta-coded rows)
  lots.json    parcels: lot ground, fences, yard props (150 m tiles)
  chunks/*.json  BSC2 chunks: buildings, land cover, markings, trees, lamps ...
"""
from __future__ import annotations
import base64, gzip, json, struct, os
import numpy as np
from ..world import World, Building, HeightBlock

_DT = {"int16": np.int16, "int32": np.int32, "float32": np.float32, "uint8": np.uint8}
_LC = {"road": "road", "walk": "walk", "lc_park": "park", "lc_wood": "wood", "lc_golf": "golf",
       "lc_green": "green", "lc_cem": "cem", "lc_pitch": "pitch", "lc_lot": "lot", "lc_sand": "sand",
       "lc_path": "path", "lc_rail": "rail", "lc_platform": "platform", "lc_water": "water"}


def _chunk(path):
    js = json.load(open(path))
    b = base64.b64decode(js["b64"])
    magic, hl = struct.unpack_from("<II", b, 0)
    if magic != 0x32435342:
        raise ValueError(f"{path}: not a BSC2 chunk")
    H = json.loads(b[8:8 + hl])
    base = 8 + hl
    A = {k: np.frombuffer(b, dtype=_DT[dt], count=n, offset=base + o) for k, (o, n, dt) in H["arrays"].items()}
    return H, A


def _heights(path):
    J = json.load(open(path))
    buf = gzip.decompress(base64.b64decode(J["gz"]))
    base_elev = struct.unpack_from("<i", buf, 0)[0] / 100
    off, blocks = 4, []
    while off < len(buf):
        w, n, s, x0, z0, b0 = struct.unpack_from("<6i", buf, off)
        off += 24
        dv = np.frombuffer(buf, dtype=np.int16, count=w * n, offset=off).reshape(n, w).astype(np.float64)
        off += w * n * 2
        off += (4 - off % 4) % 4
        d = b0 / 100 + np.cumsum(dv, axis=1) / 100
        blocks.append(HeightBlock(x0 / 100, z0 / 100, s / 100, w, n, d.astype(np.float32)))
    return base_elev, blocks


def load(folder: str, log=print) -> World:
    W = World()
    wj = json.load(open(os.path.join(folder, "world.json")))
    gj = json.load(open(os.path.join(folder, "gtb.json")))
    W.bounds = tuple(wj["bounds"])
    W.credits = list(wj.get("credits", []))
    W.pois = {k: wj.get(k) for k in ("places", "landmarks", "stops", "areas", "town", "area")}
    W.pois["shops"] = gj.get("shops", [])
    W.streets = {k: gj[k] for k in ("streets", "nodes", "edges")}
    W.streets["names"] = wj.get("names", [])
    for p in gj.get("osmp", []):
        W.props.append((p[0], p[1], p[2], p[3]))
    W.base_elev, W.heights = _heights(os.path.join(folder, "height.json"))
    log(f"  terrain: {len(W.heights)} blocks, base elevation {W.base_elev:.1f} m")

    lc = {k: [] for k in _LC.values()}
    curbs, marks, trees, lamps, sigs, rails, cars = [], [], [], [], [], [], []
    for meta in wj["chunks"]:
        H, A = _chunk(os.path.join(folder, "chunks", meta["f"]))
        cx, cz = H["cx"], H["cz"]
        names = H.get("names", {})
        bf, bi, ri, bp, ef, rc = A["bf"], A["bi"], A["ri"], A["bp"], A["ef"], A["rc"]
        for k in range(len(bf) // 4):
            h, mh, rh, par = (float(v) for v in bf[k * 4:k * 4 + 4])
            rs, rn, st, roof, fc, rcol, rcs, rcn, sd = (int(v) for v in bi[k * 9:k * 9 + 9])
            rings, flags = [], []
            for r in range(rn):
                ps, pn = int(ri[(rs + r) * 2]), int(ri[(rs + r) * 2 + 1])
                pts = bp[ps * 2:(ps + pn) * 2].reshape(-1, 2).astype(np.float64) / 10 + (cx, cz)
                rings.append(pts)
                if r == 0:
                    flags = [int(x) for x in ef[ps:ps + pn]]
            if not rings or len(rings[0]) < 3:
                continue
            rects = [tuple(float(v) for v in rc[(rcs + r) * 5:(rcs + r) * 5 + 5]) for r in range(rcn)]
            rects = [(x + cx, z + cz, a, A_, B_) for x, z, a, A_, B_ in rects]
            nm = names.get(str(k), ["", ""])
            W.buildings.append(Building(rings=rings, h=h, mh=mh, roof_h=rh, parapet=par, style=st & 255,
                                        hsrc=(st >> 8) & 7, roof=roof, facade=fc, roof_col=rcol, roof_rects=rects,
                                        edge_flags=flags, floors=sd >> 12, seed=(sd & 4095) / 4095,
                                        name=nm[0] or "", addr=nm[1] or ""))
        for key, kind in _LC.items():
            a = A.get(key)
            if a is not None and len(a):
                lc[kind].append(a.reshape(-1, 3, 2).astype(np.float64) / 10 + (cx, cz))
        def seg(a, w):
            return a.reshape(-1, w).astype(np.float64)
        if len(A.get("curb", [])):
            curbs.append(seg(A["curb"], 4) / 10 + (cx, cz, cx, cz))
        if len(A.get("mk", [])):
            m = seg(A["mk"], 5)
            m[:, :4] = m[:, :4] / 10 + (cx, cz, cx, cz)
            marks.append(m)
        if len(A.get("tree", [])):
            t = seg(A["tree"], 4)
            t[:, :2] = t[:, :2] / 10 + (cx, cz)
            t[:, 2] /= 100
            trees.append(t)
        if len(A.get("lamp", [])):
            l = seg(A["lamp"], 3)
            l[:, :2] = l[:, :2] / 10 + (cx, cz)
            l[:, 2] /= 1000
            lamps.append(l)
        if len(A.get("sig", [])):
            s = seg(A["sig"], 4)
            s[:, :2] = s[:, :2] / 10 + (cx, cz)
            s[:, 2] /= 1000
            s[:, 3] /= 10
            sigs.append(s)
        if len(A.get("rail", [])):
            rails.append(seg(A["rail"], 4) / 10 + (cx, cz, cx, cz))
        if len(A.get("car", [])):
            c = seg(A["car"], 4)
            c[:, :2] = c[:, :2] / 10 + (cx, cz)
            c[:, 2] /= 1000
            cars.append(c)
    cat = lambda L, w: np.vstack(L) if L else np.zeros((0, w))
    W.landcover = {k: (np.vstack(v) if v else np.zeros((0, 3, 2))) for k, v in lc.items()}
    W.curbs, W.marks, W.trees = cat(curbs, 4), cat(marks, 5), cat(trees, 4)
    W.lamps, W.signals, W.rails, W.parked = cat(lamps, 3), cat(sigs, 4), cat(rails, 4), cat(cars, 4)

    lots_path = os.path.join(folder, "lots.json")
    if os.path.exists(lots_path):
        L = json.load(open(lots_path))
        for t in L["t"].values():
            W.lot_ground += [tuple(g) for g in t.get("g", [])]
            W.fences += [tuple(f) for f in t.get("f", [])]
            W.props += [tuple(p) for p in t.get("p", [])]
    log(f"  legacy: {len(W.buildings)} buildings, {len(W.trees)} trees, {len(W.lamps)} lamps, "
        f"{len(W.parked)} parked cars, {len(W.props)} props, {len(W.fences)} fences, "
        f"{sum(len(v) for v in W.landcover.values())} land-cover triangles")
    return W
