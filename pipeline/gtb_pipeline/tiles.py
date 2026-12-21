"""Write the streamed world: manifest, tiles, far-LOD city, terrain, street graph."""
from __future__ import annotations
import json, math, os
from collections import defaultdict
import numpy as np
from .binfmt import pack
from .geo import simplify_ring, LAT0, LON0, M_PER_DEG_LAT, M_PER_DEG_LON
from .world import World, LANDCOVER, STYLES, ROOFS

TILE = 500.0
DM = 10.0          # int16 decimetres relative to tile centre


def _q(a, c):
    return np.clip(np.round((np.asarray(a, dtype=np.float64) - c) * DM), -32767, 32767).astype(np.int16)


def _key(x, z):
    return int(math.floor(x / TILE)), int(math.floor(z / TILE))


def build(W: World, out: str, log=print):
    os.makedirs(os.path.join(out, "tiles"), exist_ok=True)
    T = defaultdict(lambda: defaultdict(list))   # (tx,tz) -> section -> items
    for i, b in enumerate(W.buildings):
        T[_key(*b.centroid)]["b"].append(b)
    for kind, tris in W.landcover.items():
        if len(tris):
            c = tris.mean(1)
            for (tx, tz), idx in _group(c):
                T[(tx, tz)]["lc_" + kind].append(tris[idx])
    for name, arr, w in (("curb", W.curbs, 4), ("mk", W.marks, 5), ("tree", W.trees, 4), ("lamp", W.lamps, 3),
                         ("sig", W.signals, 4), ("rail", W.rails, 4), ("car", W.parked, 4)):
        if len(arr):
            for (tx, tz), idx in _group(arr[:, :2]):
                T[(tx, tz)][name].append(arr[idx])
    prop_kinds = sorted({p[0] for p in W.props})
    pk = {k: i for i, k in enumerate(prop_kinds)}
    for p in W.props:
        T[_key(p[1], p[2])]["prop"].append((p[1], p[2], p[3], pk[p[0]]))
    for f in W.fences:
        T[_key((f[1] + f[3]) / 2, (f[2] + f[4]) / 2)]["fence"].append(f)
    for g in W.lot_ground:
        T[_key((g[1] + g[3] + g[5]) / 3, (g[2] + g[4] + g[6]) / 3)]["lot"].append(g)

    manifest_tiles, total = [], 0
    for (tx, tz), S in sorted(T.items()):
        cx, cz = (tx + .5) * TILE, (tz + .5) * TILE
        A, names = {}, {}
        bs = S.get("b", [])
        bf, bi, ring, pt, ef, rect = [], [], [], [], [], []
        mv, mi, mb = [], [], []
        colr, colp = [], []
        for k, b in enumerate(bs):
            gx, gz = b.centroid
            ground = getattr(b, "ground", None)
            if ground is None:
                ground = float(W.ground(gx, gz))
            rs = len(ring)
            for r in b.rings:
                ring.append((len(pt) // 2, len(r)))
                pt.extend(_q(r, (cx, cz)).ravel().tolist())
            flags = list(b.edge_flags)[:len(b.rings[0])]
            ef.extend(flags + [0] * (sum(len(r) for r in b.rings) - len(flags)))
            rcs = len(rect)
            for (x, z, a, A_, B_) in b.roof_rects:
                rect.append((x - cx, z - cz, a, A_, B_))
            bf.append((b.h, b.mh, b.roof_h, b.parapet, ground))
            bi.append((rs, len(b.rings), b.style | (b.tier << 8) | (b.hsrc << 12) | (getattr(b, 'porch', 0) << 16), b.roof, b.facade, b.roof_col,
                       rcs, len(b.roof_rects), (min(b.floors, 511) << 12) | int(b.seed * 4095)))
            if b.name or b.addr:
                names[k] = [b.name, b.addr]
            if b.mesh is not None:
                v, f = b.mesh
                mb.append((k, len(mv), len(v), len(mi), f.size))
                mv.extend((v - [cx, 0, cz]).astype(np.float32).ravel().tolist())
                mi.extend(f.ravel().tolist())
            # collision footprint: simplified outer ring
            cr = simplify_ring(b.rings[0], 0.35)
            colr.append((len(colp) // 2, len(cr), k))
            colp.extend(_q(cr, (cx, cz)).ravel().tolist())
        if bs:
            A["b_f"] = np.asarray(bf, np.float32)
            A["b_i"] = np.asarray(bi, np.int64).astype(np.int32)
            A["ring"] = np.asarray(ring, np.int32)
            A["pt"] = np.asarray(pt, np.int16)
            A["ef"] = np.asarray(ef, np.uint8)
            A["rect"] = np.asarray(rect, np.float32).reshape(-1, 5)
            A["col_ring"] = np.asarray(colr, np.int32)
            A["col_pt"] = np.asarray(colp, np.int16)
            if mb:
                A["m_b"], A["m_v"], A["m_i"] = (np.asarray(mb, np.int32), np.asarray(mv, np.float32), np.asarray(mi, np.uint32))
        for kind in LANDCOVER:
            L = S.get("lc_" + kind)
            if L:
                A["lc_" + kind] = _q(np.vstack(L).reshape(-1, 2), (cx, cz))
        for name, scale in (("curb", None), ("mk", None), ("tree", None), ("lamp", None), ("sig", None), ("rail", None), ("car", None)):
            L = S.get(name)
            if not L:
                continue
            a = np.vstack(L).astype(np.float64)
            o = np.zeros_like(a)
            if name in ("curb", "rail"):
                o = (a - [cx, cz, cx, cz]) * DM
            elif name == "mk":
                o[:, :4] = (a[:, :4] - [cx, cz, cx, cz]) * DM
                o[:, 4] = a[:, 4]
            elif name == "tree":
                o[:, :2] = (a[:, :2] - [cx, cz]) * DM
                o[:, 2] = a[:, 2] * 100
                o[:, 3] = a[:, 3]
            elif name == "lamp":
                o[:, :2] = (a[:, :2] - [cx, cz]) * DM
                o[:, 2] = a[:, 2] * 1000
            elif name == "sig":
                o[:, :2] = (a[:, :2] - [cx, cz]) * DM
                o[:, 2] = a[:, 2] * 1000
                o[:, 3] = a[:, 3] * 10
            elif name == "car":
                o[:, :2] = (a[:, :2] - [cx, cz]) * DM
                o[:, 2] = a[:, 2] * 1000
                o[:, 3] = a[:, 3]
            A[name] = np.clip(np.round(o), -32767, 32767).astype(np.int16).ravel()
        if S.get("prop"):
            a = np.asarray(S["prop"], np.float64)
            A["prop"] = np.clip(np.round(np.c_[(a[:, :2] - [cx, cz]) * DM, a[:, 2] * 1000, a[:, 3]]), -32767, 32767).astype(np.int16).ravel()
        if S.get("fence"):
            a = np.asarray(S["fence"], np.float64)
            A["fence"] = np.clip(np.round(np.c_[a[:, 0], (a[:, 1:] - [cx, cz, cx, cz]) * DM]), -32767, 32767).astype(np.int16).ravel()
        if S.get("lot"):
            a = np.asarray(S["lot"], np.float64)
            A["lot"] = np.clip(np.round(np.c_[a[:, 0], (a[:, 1:] - [cx, cz] * 3) * DM]), -32767, 32767).astype(np.int16).ravel()
        fn = f"t_{tx}_{tz}.bin"
        data = pack({"v": 3, "tx": tx, "tz": tz, "cx": cx, "cz": cz, "size": TILE, "names": names}, A)
        open(os.path.join(out, "tiles", fn), "wb").write(data)
        total += len(data)
        manifest_tiles.append({"f": fn, "tx": tx, "tz": tz, "cx": cx, "cz": cz, "n": len(bs), "kb": round(len(data) / 1024)})
    log(f"  tiles: {len(manifest_tiles)} tiles, {total / 1e6:.1f} MB")

    _far(W, out, log)
    _terrain(W, out, log)
    streets = dict(W.streets)
    json.dump(streets, open(os.path.join(out, "streets.json"), "w"), separators=(",", ":"))
    styles = {"styles": STYLES, "roofs": ROOFS, "landcover": LANDCOVER, "props": prop_kinds}
    manifest = {
        "version": 3, "frame": {"lat0": LAT0, "lon0": LON0, "mPerDegLon": M_PER_DEG_LON, "mPerDegLat": M_PER_DEG_LAT},
        "bounds": W.bounds, "tileSize": TILE, "tiles": manifest_tiles, "far": "far.bin", "terrain": "terrain.bin",
        "streets": "streets.json", "kinds": styles, "homeSites": W.home_sites,
        "detailZones": getattr(W, "detail_zones", []), "pois": W.pois, "credits": W.credits,
        "regions": getattr(W, "regions", []),
        "report": {"buildings": len(W.buildings), "trees": int(len(W.trees)), "lamps": int(len(W.lamps)),
                   "parked": int(len(W.parked)), "props": len(W.props)},
    }
    json.dump(manifest, open(os.path.join(out, "world.json"), "w"), separators=(",", ":"))
    log(f"  manifest: {os.path.join(out, 'world.json')}")


def _group(xz):
    keys = np.floor(np.asarray(xz) / TILE).astype(np.int64)
    k = keys[:, 0] * 100000 + keys[:, 1]
    order = np.argsort(k, kind="stable")
    ks = k[order]
    cuts = np.nonzero(np.diff(ks))[0] + 1
    for grp in np.split(order, cuts):
        if len(grp):
            yield (int(keys[grp[0], 0]), int(keys[grp[0], 1])), grp


def _far(W, out, log):
    """Every building as a simplified prism, for the distant skyline (uint16, 0.25 m)."""
    rp, pts, info, col = [], [], [], []
    for b in W.buildings:
        r = simplify_ring(b.rings[0], 1.2)
        if len(r) > 14:
            r = simplify_ring(b.rings[0], 3.0)
        q = np.clip(np.round((r + 200) * 4), 0, 65535).astype(np.uint16)
        rp.append((len(pts) // 2, len(r)))
        pts.extend(q.ravel().tolist())
        gx, gz = b.centroid
        g = getattr(b, "ground", None)
        if g is None:
            g = float(W.ground(gx, gz))
        info.append((b.h, g, b.mh, b.roof_h if b.roof else 0.0))
        col.append((b.facade, b.roof_col, b.style | (b.roof << 8)))
    data = pack({"v": 3, "offset": -200, "scale": 0.25},
                {"ring": np.asarray(rp, np.int32), "pt": np.asarray(pts, np.uint16),
                 "info": np.asarray(info, np.float32), "col": np.asarray(col, np.int64).astype(np.int32)})
    open(os.path.join(out, "far.bin"), "wb").write(data)
    log(f"  far LOD: {len(rp)} buildings, {len(data) / 1e6:.2f} MB")


def _terrain(W, out, log):
    blocks, arrays = [], {}
    for i, hb in enumerate(W.heights):
        base = float(np.floor(hb.data.min()))
        arrays[f"h{i}"] = np.round((hb.data - base) * 100).astype(np.int32).clip(0, 65535).astype(np.uint16).ravel()
        blocks.append({"x0": hb.x0, "z0": hb.z0, "step": hb.step, "w": hb.w, "n": hb.n, "base": base, "a": f"h{i}"})
    data = pack({"v": 3, "blocks": blocks, "unit": 0.01}, arrays)
    open(os.path.join(out, "terrain.bin"), "wb").write(data)
    log(f"  terrain: {len(blocks)} blocks, {len(data) / 1e6:.2f} MB")
