"""GTB3 binary container: 'GTB3' magic, uint32 header length, JSON header, 4-byte aligned arrays.

header.arrays = {name: [byteOffset, count, dtype]} relative to the end of the header.
The client reader is src/world/binfmt.ts.
"""
from __future__ import annotations
import json, struct
import numpy as np

MAGIC = 0x33425447  # 'GTB3'
_DT = {np.dtype(np.int16): "int16", np.dtype(np.int32): "int32", np.dtype(np.uint32): "uint32",
       np.dtype(np.uint16): "uint16", np.dtype(np.float32): "float32", np.dtype(np.uint8): "uint8"}


def pack(header: dict, arrays: dict) -> bytes:
    body, meta, off = [], {}, 0
    for k, a in arrays.items():
        a = np.ascontiguousarray(a)
        if a.size == 0:
            continue
        b = a.tobytes()
        meta[k] = [off, int(a.size), _DT[a.dtype]]
        pad = (4 - len(b) % 4) % 4
        body.append(b + b"\0" * pad)
        off += len(b) + pad
    header = dict(header, arrays=meta)
    hj = json.dumps(header, separators=(",", ":")).encode()
    hj += b" " * ((4 - len(hj) % 4) % 4)
    return struct.pack("<II", MAGIC, len(hj)) + hj + b"".join(body)


def unpack(buf: bytes):
    magic, hl = struct.unpack_from("<II", buf, 0)
    assert magic == MAGIC
    H = json.loads(buf[8:8 + hl])
    base = 8 + hl
    inv = {v: k for k, v in _DT.items()}
    A = {k: np.frombuffer(buf, dtype=inv[dt], count=n, offset=base + o) for k, (o, n, dt) in H["arrays"].items()}
    return H, A
