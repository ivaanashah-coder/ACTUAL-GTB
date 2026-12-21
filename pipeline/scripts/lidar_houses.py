"""Measure every house's roof, porch and driveway from USGS 3DEP aerial lidar.

Source: USGS 3DEP lidar, MA_CentralEastern_1_2021 (public domain), read from the USGS Entwine
point-cloud bucket on AWS (usgs-lidar-public). The points are binned into a 1 m grid over the map:
mean roof height of building returns, mean ground height and laser intensity of ground returns, and a
count of vegetation returns.

For each house footprint:
  roof    fit four shapes to the roof heights over each roof rectangle (flat, gable with the ridge
          along either side, hip) and keep the best: roof type, which way the ridge runs, ridge
          height and pitch all come from the scan
  porch   a low roof (2-4.5 m) along the front wall, inside or just outside the footprint, is a front
          porch; a small one at the middle of the front is an entry portico; none means no porch
For each house lot:
  driveway  asphalt reflects the laser far less than grass, so ground cells on the lot that are
          darker than the street nearby, flat and not under trees, joined to the street side of the
          lot, form the driveway. Where trees hide the lot from the scan, nothing is decided.

Writes data/realdata/lidar.json. Run from pipeline/ (needs laspy, lazrs, opencv, shapely):
  python3 scripts/lidar_houses.py            (downloads ~1 GB once into ../.cache/lidar)
"""
from __future__ import annotations
import glob, json, math, os, subprocess, sys, time
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from gtb_pipeline.geo import lonlat_to_local
from gtb_pipeline.sources import legacy

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, ".cache", "lidar")
OUT = os.path.join(ROOT, "data", "realdata", "lidar.json")
EPT = "https://usgs-lidar-public.s3.us-west-2.amazonaws.com/MA_CentralEastern_1_2021/"
DEPTH = 10   # octree depth: about 5 points per square metre


def merc_to_lonlat(x, y):
    return x / 20037508.34 * 180, np.degrees(2 * np.arctan(np.exp(y / 6378137)) - np.pi / 2)


def curl_json(url):
    return json.loads(subprocess.run(["curl", "-s", "-m", "120", url], capture_output=True).stdout)


# ------------------------------------------------------------------ download and grid
def download(W, outline):
    from shapely.geometry import Polygon
    os.makedirs(os.path.join(CACHE, "data"), exist_ok=True)
    e = curl_json(EPT + "ept.json"); b = e["bounds"]
    area = Polygon(outline).buffer(60)

    def node(k):
        d, x, y, _ = map(int, k.split("-")); w = (b[3] - b[0]) / 2 ** d
        x0, y0 = b[0] + x * w, b[1] + y * w
        return Polygon([lonlat_to_local(*merc_to_lonlat(px, py)) for px, py in [(x0, y0), (x0 + w, y0), (x0 + w, y0 + w), (x0, y0 + w)]])

    H = curl_json(EPT + "ept-hierarchy/0-0-0-0.json"); todo = [k for k, v in H.items() if v == -1]
    while todo:
        k = todo.pop()
        if int(k.split("-")[0]) <= DEPTH and node(k).intersects(area):
            for kk, v in curl_json(EPT + f"ept-hierarchy/{k}.json").items():
                H[kk] = v
                if v == -1 and kk != k:
                    todo.append(kk)
    keys = [k for k, v in H.items() if v > 0 and int(k.split("-")[0]) <= DEPTH and node(k).intersects(area)]
    print(f"  {len(keys)} lidar tiles", flush=True)
    lst = os.path.join(CACHE, "keys.txt"); open(lst, "w").write("\n".join(keys))
    subprocess.run(f"cd {CACHE}/data && cat {lst} | xargs -P 10 -I{{}} sh -c '[ -s {{}}.laz ] || curl -s -m 180 -o {{}}.laz {EPT}ept-data/{{}}.laz'", shell=True)


def grid(W):
    import laspy
    x0, z0, x1, z1 = W.bounds; NX, NZ = int(math.ceil(x1 - x0)), int(math.ceil(z1 - z0)); N = NX * NZ
    bs = np.zeros(N, np.float32); bc = np.zeros(N, np.uint16); gs = np.zeros(N, np.float32); gc = np.zeros(N, np.uint16)
    gi = np.zeros(N, np.float32); vc = np.zeros(N, np.uint16)
    for f in sorted(glob.glob(os.path.join(CACHE, "data", "*.laz"))):
        try:
            L = laspy.read(f)
        except Exception:
            continue
        c = np.asarray(L.classification); keep = (c >= 2) & (c <= 6)
        if not keep.any():
            continue
        lon, lat = merc_to_lonlat(np.asarray(L.x)[keep], np.asarray(L.y)[keep])
        lx, lz = lonlat_to_local(lon, lat); c = c[keep]
        Z = np.asarray(L.z)[keep].astype(np.float32); I = np.asarray(L.intensity)[keep].astype(np.float32)
        ix = np.floor(lx - x0).astype(np.int64); iz = np.floor(lz - z0).astype(np.int64)
        ok = (ix >= 0) & (ix < NX) & (iz >= 0) & (iz < NZ); idx = iz * NX + ix
        m = ok & (c == 6); np.add.at(bs, idx[m], Z[m]); np.add.at(bc, idx[m], 1)
        m = ok & (c == 2); np.add.at(gs, idx[m], Z[m]); np.add.at(gc, idx[m], 1); np.add.at(gi, idx[m], I[m])
        m = ok & (c >= 3) & (c <= 5); np.add.at(vc, idx[m], 1)
    nan = np.float32(np.nan)
    return dict(NX=NX, NZ=NZ, x0=x0, z0=z0,
                bz=np.where(bc > 0, bs / np.maximum(bc, 1), nan).reshape(NZ, NX),
                gz=np.where(gc > 0, gs / np.maximum(gc, 1), nan).reshape(NZ, NX),
                gi=np.where(gc > 0, gi / np.maximum(gc, 1), nan).reshape(NZ, NX),
                vc=vc.reshape(NZ, NX), gc=gc.reshape(NZ, NX))


# ------------------------------------------------------------------ roofs
def fit_roof(u, v, z, A, B, gain=0.9):
    """best of flat / gable (ridge along u) / gable (ridge along v) / hip over a rect of half sizes A (u), B (v)"""
    def ls(x):   # z = a - s*x
        M = np.stack([np.ones_like(x), -x], 1); sol, *_ = np.linalg.lstsq(M, z, rcond=None)
        r = z - M @ sol; return float(np.sqrt(np.mean(r * r))), float(sol[0]), float(sol[1])
    fits = {"flat": (float(np.std(z)), float(np.median(z)), 0.0)}
    fits["gable_u"] = ls(np.abs(v))
    fits["gable_v"] = ls(np.abs(u))
    fits["hip"] = ls(np.maximum(np.abs(v), np.abs(u) - max(0.0, A - B)) if A >= B else np.maximum(np.abs(u), np.abs(v) - (B - A)))
    # a flat roof is one whose heights hardly vary; otherwise the best-fitting pitched shape, even on
    # roofs with dormers and cross gables that no single shape fits closely
    spread = float(np.percentile(z, 90) - np.percentile(z, 10))
    pitched = {k: v for k, v in fits.items() if k != "flat" and v[2] > 0.12}
    if spread < 1.1 or not pitched:
        rmse, a, s = fits["flat"]; return "flat", a, s, rmse
    best = min(pitched, key=lambda k: pitched[k][0] + (0.05 if k == "hip" else 0.0))
    rmse, a, s = pitched[best]
    if rmse > gain * fits["flat"][0]:   # sloping shapes explain the heights no better: a flat roof with things on it
        rmse, a, s = fits["flat"]; return "flat", a, s, rmse
    return best, a, s, rmse


def analyse(W, G, P, O):
    import cv2
    from shapely.geometry import Polygon, Point, LineString, box
    from shapely.strtree import STRtree
    from shapely.ops import unary_union
    NX, NZ, x0, z0 = G["NX"], G["NZ"], G["x0"], G["z0"]
    bz, gz, gi, vc = G["bz"], G["gz"], G["gi"], G["vc"]

    def cells(poly, pad=0):
        mnx, mnz, mxx, mxz = poly.bounds
        i0, i1 = max(0, int(mnx - x0) - pad), min(NX, int(mxx - x0) + 2 + pad)
        j0, j1 = max(0, int(mnz - z0) - pad), min(NZ, int(mxz - z0) + 2 + pad)
        if i1 <= i0 or j1 <= j0:
            return None
        X, Z = np.meshgrid(np.arange(i0, i1) + x0 + 0.5, np.arange(j0, j1) + z0 + 0.5)
        return (slice(j0, j1), slice(i0, i1)), X, Z

    def inside(poly, X, Z):
        from shapely import contains_xy
        return contains_xy(poly, X, Z)

    houses = []
    RES = {"colonial", "victorian", "triple_decker", "mansion", "garage", "brick_apartment"}
    from gtb_pipeline.world import STYLES
    foot = [Polygon(b.rings[0]).buffer(0) for b in W.buildings]
    for i, b in enumerate(W.buildings):
        if STYLES[b.style] not in RES or foot[i].area < 25 or foot[i].area > 1500:
            continue
        f = foot[i]; got = cells(f, 7)
        if got is None:
            continue
        sl, X, Z = got
        inn = inside(f.buffer(-0.4), X, Z); ring = inside(f.buffer(7), X, Z) & ~inside(f.buffer(2), X, Z)
        g = gz[sl][ring]; g = g[np.isfinite(g)]
        r = bz[sl]
        if len(g) < 8 or np.isfinite(r[inn]).sum() < 20:
            continue
        ground = float(np.median(g))
        rects = list(b.roof_rects) or [_minrect(b.rings[0])]
        # roof slopes from the height gradient of the scan, away from the eaves
        rel_ = r - ground
        gzz, gxx = np.gradient(rel_)
        core = inside(f.buffer(-1.0), X, Z) & np.isfinite(gxx) & np.isfinite(gzz)
        if core.sum() < 12:
            core = inn & np.isfinite(gxx) & np.isfinite(gzz)
        if core.sum() < 8:
            continue
        sl_ = np.hypot(gxx, gzz)
        pitched = core & (sl_ > 0.2) & (sl_ < 2.5)
        frac = pitched.sum() / core.sum()
        out_rects, roof, rise = [], None, 0.0
        if frac < 0.45:
            roof = "flat"; out_rects = rects
        else:
            th = np.arctan2(gzz[pitched], gxx[pitched])
            pitch = float(np.median(sl_[pitched]))
            r2 = np.mean(np.exp(2j * th)); r4 = np.mean(np.exp(4j * th))
            axis = float(np.angle(r2) / 2)          # the way the roof faces (down-slope axis)
            ridge = axis + math.pi / 2
            if abs(r2) > 0.35:
                roof = "gabled"
            else:
                roof = "hipped" if abs(r4) > 0.2 or True else "gabled"
            gab_cells = 0
            for (cx, cz, ang, A, B) in rects:
                # each roof rect's own ridge where it has enough of the scan (L-shaped and cross-gabled houses)
                ca, sa = math.cos(ang), math.sin(ang)
                uu = (X - cx) * ca + (Z - cz) * sa; vv = -(X - cx) * sa + (Z - cz) * ca
                mk = pitched & (np.abs(uu) <= A) & (np.abs(vv) <= B)
                rdg = ridge
                if mk.sum() >= 15:
                    t2 = np.mean(np.exp(2j * np.arctan2(gzz[mk], gxx[mk])))
                    if abs(t2) > 0.35:
                        rdg = float(np.angle(t2) / 2) + math.pi / 2; gab_cells += int(mk.sum())
                # turn the rect so its A axis runs along the measured ridge
                d = (ang - rdg + math.pi / 2) % math.pi - math.pi / 2
                if abs(d) > math.pi / 4:
                    out_rects.append((cx, cz, ang + math.pi / 2, B, A))
                else:
                    out_rects.append((cx, cz, ang, A, B))
            if roof != "gabled" and gab_cells > 0.5 * pitched.sum():
                roof = "gabled"
            half = out_rects[0][4]
            if roof == "hipped" and abs(out_rects[0][3] - out_rects[0][4]) < 0.15 * out_rects[0][3]:
                roof = "pyramidal"
            top_ = float(np.nanpercentile(rel_[inn], 95))
            rise = float(min(pitch * half, max(0.6, top_ - 2.4)))
        ridge_h = float(np.nanpercentile(rel_[inn], 95))
        if roof is None:
            continue
        top = float(np.nanpercentile(r[inn] - ground, 95))
        # porch: low roof along the front wall
        porch = 1; fi = next((j for j, fl in enumerate(b.edge_flags) if fl & 2), None)
        if fi is not None:
            p, q = np.asarray(b.rings[0][fi]), np.asarray(b.rings[0][(fi + 1) % len(b.rings[0])])
            L = float(np.hypot(*(q - p)))
            if L > 3:
                ln = LineString([tuple(p), tuple(q)])
                band = ln.buffer(2.6, cap_style=2)
                rel = r - ground
                bm = inside(band, X, Z) & np.isfinite(rel)
                low = bm & (rel > 2.0) & (rel < min(4.8, (ridge_h - rise) * 0.8 if ridge_h else 4.8))
                eave = ridge_h - rise if ridge_h else top
                if bm.sum() >= 6 and low.sum() >= max(5, 0.35 * L * 1.2) and eave > 5:
                    porch = 3
                else:
                    mid = Point(*(p + q) / 2).buffer(1.8)
                    mm = inside(mid, X, Z) & ~inside(f, X, Z) & np.isfinite(rel) & (rel > 2.0) & (rel < 4.5)
                    if mm.sum() >= 2:
                        porch = 2
        houses.append({"i": i, "c": [round(f.centroid.x, 1), round(f.centroid.y, 1)], "roof": roof,
                       "rh": round(float(max(0.0, rise)), 2), "top": round(top, 2), "porch": porch,
                       "rects": [[round(float(x), 3) for x in rc] for rc in out_rects]})

    # ---------------- driveways
    from shapely.geometry import Polygon as Pg
    vv = np.nan_to_num(gi, nan=0).astype(np.float32); ww = np.isfinite(gi).astype(np.float32)
    sm = cv2.blur(vv, (3, 3)) / np.maximum(cv2.blur(ww, (3, 3)), 1e-3)
    road = np.zeros((NZ, NX), np.uint8)
    for t in W.landcover["road"]:
        cv2.fillPoly(road, [np.round((np.asarray(t) - [x0, z0]) * 1).astype(np.int32)], 1)
    rv = np.where((road == 1) & np.isfinite(gi), gi, 0).astype(np.float32); rw = ((road == 1) & np.isfinite(gi)).astype(np.float32)
    ref = cv2.blur(rv, (81, 81)) / np.maximum(cv2.blur(rw, (81, 81)), 1e-3)
    ratio = np.where((ref > 1000) & (cv2.blur(ww, (3, 3)) > 0.3), sm / np.maximum(ref, 1), np.nan)
    canopy = cv2.blur((vc > 2).astype(np.float32), (3, 3)) > 0.5
    btree = STRtree(foot)
    walk = np.zeros((NZ, NX), np.uint8)
    for t in W.landcover.get("walk", []):
        cv2.fillPoly(walk, [np.round(np.asarray(t) - [x0, z0]).astype(np.int32)], 1)
    from shapely.ops import nearest_points
    roads = [Polygon(t) for t in W.landcover["road"]]; roads = [g for g in roads if g.is_valid and g.area > 0.05]
    rtree = STRtree(roads)
    drives, hidden, nodrive = [], [], []
    for p in P:
        if not any(r[0] for r in p["recs"]) or not any(str(r[4] or "").startswith(("101", "102", "104", "105", "106", "108", "109", "013")) for r in p["recs"]):
            continue
        try:
            poly = Pg(p["rings"][0]).buffer(0)
        except Exception:
            continue
        if poly.is_empty or poly.area > 4000:
            continue
        got = cells(poly, 0)
        if got is None:
            continue
        sl, X, Z = got
        lot = inside(poly, X, Z)
        bl = np.zeros_like(lot)
        for k in btree.query(poly):
            bl |= inside(foot[k].buffer(0.5), X, Z)
        open_ = lot & ~bl
        if open_.sum() < 20:
            continue
        # the house on the lot, and which way the street is
        hs = [k for k in btree.query(poly) if poly.contains(foot[k].representative_point())]
        if not hs:
            continue
        hk = max(hs, key=lambda k: foot[k].area); hf = foot[hk]
        c = np.array([hf.centroid.x, hf.centroid.y])
        near = rtree.query(Point(*c).buffer(60))
        if not len(near):
            continue
        rr = min((roads[k] for k in near), key=lambda g: g.distance(Point(*c)))
        q = nearest_points(Point(*c), rr)[1]; n_ = np.array([q.x, q.y]) - c; dist = float(np.hypot(*n_))
        if dist < 3 or dist > 45:
            continue
        n_ /= dist; t_ = np.array([-n_[1], n_[0]])
        hp = np.asarray(hf.exterior.coords); ht = (hp - c) @ t_; hn = (hp - c) @ n_
        lp = np.asarray(poly.exterior.coords); lt = (lp - c) @ t_
        def val(x, z):
            i = (np.floor(x - x0)).astype(int); j = (np.floor(z - z0)).astype(int)
            ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
            out = np.full(len(x), np.nan); i, j = np.clip(i, 0, NX - 1), np.clip(j, 0, NZ - 1)
            v = ratio[j, i]; v[canopy[j, i]] = np.nan; out[ok] = v[ok]; return out
        lawn = ratio[sl][open_ & ~canopy[sl] & np.isfinite(ratio[sl])]
        if len(lawn) < 20:
            hidden.append(p["id"]); continue
        lawn_med = float(np.median(lawn))
        best = None
        for side in (1, -1):
            edge = ht.max() if side > 0 else -ht.min()
            room = (lt.max() if side > 0 else -lt.min()) - edge
            for off in np.arange(0.5 + 1.4, max(0.5 + 1.4, room - 0.6) + 0.01, 0.5):
                tt = side * (edge + off)
                s0, s1 = hn.min() - 8, dist + 0.5          # from behind the house to the street
                ss = np.arange(s0, s1, 0.5)
                vals = []
                for dt in (-1.0, 0.0, 1.0):
                    pts = c + np.outer(ss, n_) + (tt + dt) * t_
                    vals.append(val(pts[:, 0], pts[:, 1]))
                st3 = np.stack(vals); v = np.full(len(ss), np.nan); okc = np.isfinite(st3).any(0); v[okc] = np.nanmedian(st3[:, okc], 0)
                inlot = np.array([poly.contains(Point(*(c + s_ * n_ + tt * t_))) for s_ in ss[::4]]).repeat(4)[:len(ss)]
                front = (ss > hn.max() - 1) & inlot            # the stretch in front of the house's back wall
                seg = v[(ss > hn.min()) & inlot]
                if np.isfinite(seg).sum() < 0.4 * max(1, len(seg)) or np.isfinite(v[front]).sum() < 4:
                    continue
                score = float(np.nanmedian(seg))
                if best is None or score < best[0]:
                    best = (score, tt, ss, v, inlot)
        if best is None:
            hidden.append(p["id"]); continue
        score, tt, ss, v, inlot = best
        if not (score < min(1.0, lawn_med - 0.07)):
            if score > lawn_med - 0.02 and np.isfinite(v[inlot]).mean() > 0.7:
                nodrive.append(p["id"])                         # both side yards seen clearly, and they are lawn
            continue
        # from the street end, follow the dark strip back until it turns to lawn for 3 m
        thr = (score + lawn_med) / 2
        idx = np.where(inlot)[0]
        if not len(idx):
            continue
        end = idx[-1]; k = end; light = 0
        while k > 0:
            x = v[k]
            if np.isfinite(x) and x > thr:
                light += 1
                if light >= 6:
                    break
            else:
                light = 0
            k -= 1
        start = k + light
        length = (end - start) * 0.5
        if length < 5:
            continue
        s_mid = (ss[start] + ss[end]) / 2
        cxy = c + s_mid * n_ + tt * t_
        drives.append({"lot": p["id"], "rect": [round(float(cxy[0]), 2), round(float(cxy[1]), 2),
                       round(float(math.atan2(n_[1], n_[0])), 4), round(length / 2 + 0.25, 2), 1.5]})
    return houses, drives, hidden, nodrive


def _minrect(ring):
    from shapely.geometry import Polygon
    return _rect_of(np.asarray(Polygon(ring).minimum_rotated_rectangle.exterior.coords)[:4])


def _rect_of(pts):
    """(cx, cz, ang, halfA, halfB) of the minimum rotated rectangle around points, A the long side"""
    import cv2
    (cx, cz), (w, h), a = cv2.minAreaRect(np.asarray(pts, np.float32))
    ang = math.radians(a)
    if w < h:
        w, h = h, w; ang += math.pi / 2
    return (float(cx), float(cz), float(ang), float(w / 2 + 0.5), float(h / 2 + 0.5))


def main():
    W = legacy.load(os.path.join(ROOT, "public", "classic"), log=lambda *a: None)
    E = json.load(open(os.path.join(ROOT, "public", "world", "edge.json")))
    o = E["outline"]; outline = o if isinstance(o[0], list) else [(o[i], o[i + 1]) for i in range(0, len(o), 2)]
    t = time.time()
    print("downloading USGS 3DEP lidar"); download(W, outline)
    print(f"gridding ({time.time() - t:.0f}s)"); G = grid(W)
    P = json.load(open(os.path.join(ROOT, "data", "realdata", "parcels.json")))["parcels"]
    O = json.load(open(os.path.join(ROOT, "data", "realdata", "osm.json")))
    print(f"measuring houses and driveways ({time.time() - t:.0f}s)")
    houses, drives, hidden, nodrive = analyse(W, G, P, O)
    json.dump({"source": "USGS 3DEP lidar MA_CentralEastern_1_2021 (public domain), via usgs-lidar-public Entwine",
               "houses": houses, "driveways": drives, "hidden_lots": hidden, "lawn_lots": nodrive}, open(OUT, "w"), separators=(",", ":"))
    from collections import Counter
    print(f"done ({time.time() - t:.0f}s): {len(houses)} houses measured {dict(Counter(h['roof'] for h in houses))}, "
          f"porches {dict(Counter(h['porch'] for h in houses))}, {len(drives)} driveways found, {len(nodrive)} lots with no driveway, {len(hidden)} lots hidden by trees")


if __name__ == "__main__":
    main()
