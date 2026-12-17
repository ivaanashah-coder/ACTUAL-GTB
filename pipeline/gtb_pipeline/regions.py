"""Stand-alone regions outside the streamed map (Boston 3D tiles far from Brookline).

A region is one GTB3 file with real building meshes and the tile's terrain mesh, plus the
tile's ground photo as the terrain texture. The client loads it when the player travels there.
"""
from __future__ import annotations
import os, zipfile
import numpy as np
from .binfmt import pack


def write_boston_tile(Wt, out, rid, label, log=print):
    os.makedirs(os.path.join(out, "regions"), exist_ok=True)
    T = Wt.boston_terrain[0]
    tv, tf, ft = T["v"], T["f"], T["ft"]
    c = tv[:, [0, 2]].mean(0)
    base = float(tv[:, 1].min())
    # planar UVs over the 5000 ft tile the ground photo covers
    x0, y0 = np.floor(ft.min(0) / 5000) * 5000
    uv = np.c_[(ft[:, 0] - x0) / 5000, (ft[:, 1] - y0) / 5000]
    tpos = np.c_[tv[:, 0] - c[0], tv[:, 1] - base, tv[:, 2] - c[1]]
    mv, mi, mb, names = [], [], [], {}
    for k, b in enumerate(Wt.buildings):
        v, f = b.mesh
        vv = v.astype(np.float64).copy()
        vv[:, 0] -= c[0]
        vv[:, 2] -= c[1]
        vv[:, 1] += b.base_elev - base
        mb.append((len(mv) // 3, len(v), len(mi), f.size, b.style, b.facade))
        mv.extend(vv.astype(np.float32).ravel().tolist())
        mi.extend(f.ravel().tolist())
        if b.name:
            names[str(k)] = b.name
    tex_name = None
    if T.get("tex"):
        tex_name = f"{rid}_ground.jpg"
        with zipfile.ZipFile(T["zip"]) as Z:
            open(os.path.join(out, "regions", tex_name), "wb").write(Z.read(T["tex"]))
    data = pack({"v": 3, "id": rid, "label": label, "center": [float(c[0]), float(c[1])], "baseElev": base,
                 "texture": tex_name, "names": names},
                {"t_v": tpos.astype(np.float32).ravel(), "t_uv": uv.astype(np.float32).ravel(),
                 "t_i": tf.astype(np.uint32).ravel(), "m_b": np.asarray(mb, np.int32).ravel(),
                 "m_v": np.asarray(mv, np.float32), "m_i": np.asarray(mi, np.uint32)})
    fn = f"{rid}.bin"
    open(os.path.join(out, "regions", fn), "wb").write(data)
    log(f"  region {label}: {len(mb)} structures, terrain {len(tv)} vertices, {len(data) / 1e6:.2f} MB")
    return {"id": rid, "label": label, "f": "regions/" + fn, "center": [float(c[0]), float(c[1])],
            "buildings": len(mb)}
