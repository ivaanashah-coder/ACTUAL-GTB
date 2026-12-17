"""Assign detail tiers and resolve the hand-built house sites."""
from __future__ import annotations
import json
import numpy as np
from .geo import lonlat_to_local
from .world import World, TIER_HOME, TIER_HIGH


def apply(W: World, cfg_path: str, log=print):
    cfg = json.load(open(cfg_path))
    cents = np.array([b.centroid for b in W.buildings])
    places = {p["n"]: (p["x"], p["z"]) for p in (W.pois.get("places") or [])}
    zones = []
    for z in cfg.get("high", []):
        if z.get("place") in places:
            x, zz = places[z["place"]]
        elif "lon" in z:
            x, zz = lonlat_to_local(z["lon"], z["lat"])
        else:
            continue
        zones.append({"label": z["label"], "x": float(x), "z": float(zz), "r": z["radius"]})
        d = np.hypot(cents[:, 0] - x, cents[:, 1] - zz)
        for i in np.nonzero(d < z["radius"])[0]:
            W.buildings[i].tier = max(W.buildings[i].tier, TIER_HIGH)
    W.detail_zones = zones
    sites = []
    for h in cfg.get("homes", []):
        bi = None
        if "lon" in h:
            x, z = (float(v) for v in lonlat_to_local(h["lon"], h["lat"]))
        elif bi is not None:
            x, z = W.buildings[bi].centroid
        elif h.get("street_start"):
            names = W.streets["streets"]
            ids = {i for i, s in enumerate(names) if s["n"] == h["street_start"]}
            e = next(e for e in W.streets["edges"] if e[2] in ids)
            pts = np.array(e[3:]).reshape(-1, 2)
            x, z = float(pts[0, 0]), float(pts[0, 1])
        else:
            continue
        if bi is None:
            d = np.hypot(cents[:, 0] - x, cents[:, 1] - z)
            bi = int(d.argmin())
        b = W.buildings[bi]
        b.tier = TIER_HOME
        # everything in the site radius gets the high kit
        d = np.hypot(cents[:, 0] - x, cents[:, 1] - z)
        for i in np.nonzero(d < h["radius"])[0]:
            W.buildings[i].tier = max(W.buildings[i].tier, TIER_HIGH)
        bx, bz = b.centroid
        sites.append({"id": h["id"], "x": round(x, 2), "z": round(z, 2), "radius": h["radius"],
                      "building": {"x": round(bx, 2), "z": round(bz, 2), "h": round(b.h, 2),
                                   "style": b.style, "roof": b.roof, "roof_h": round(b.roof_h, 2), "floors": b.floors,
                                   "facade": b.facade, "roof_col": b.roof_col,
                                   "ring": np.round(b.rings[0], 2).tolist(),
                                   "roof_rects": [[round(v, 3) for v in r] for r in b.roof_rects],
                                   "ground": round(float(W.ground(bx, bz)), 2)}})
        log(f"  house site {h['id']}: building at ({bx:.0f}, {bz:.0f}), {b.h:.1f} m")
    W.home_sites = sites
    nh = sum(1 for b in W.buildings if b.tier == TIER_HIGH)
    log(f"  detail: {len(zones)} high-detail districts, {nh} high-detail buildings, {len(sites)} house sites")
    return W
