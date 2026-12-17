"""Coordinate systems.

The game uses a local, flat frame in metres:
  x grows east, z grows south, y is up.
  (0, 0) is the north-west corner of the original map (lat0, lon0).
This matches the frame used by the original game data so old and new data line up.

Boston's 3D model uses NAD83 / Massachusetts Mainland in US survey feet (EPSG:2249).
"""
from __future__ import annotations
import math
import numpy as np

# Frame of the original game (gtb.json); kept identical so data stays compatible.
LAT0 = 42.35655331882465
LON0 = -71.1854024522288
M_PER_DEG_LON = 82386.71057714385
M_PER_DEG_LAT = 111080.21538055436


def lonlat_to_local(lon, lat):
    lon = np.asarray(lon, dtype=np.float64)
    lat = np.asarray(lat, dtype=np.float64)
    return (lon - LON0) * M_PER_DEG_LON, (LAT0 - lat) * M_PER_DEG_LAT


def local_to_lonlat(x, z):
    x = np.asarray(x, dtype=np.float64)
    z = np.asarray(z, dtype=np.float64)
    return LON0 + x / M_PER_DEG_LON, LAT0 - z / M_PER_DEG_LAT


# ---------------------------------------------------------------- EPSG:2249
FT = 0.304800609601219  # US survey foot in metres


class MassStatePlane:
    """EPSG:2249 <-> WGS84 (NAD83 treated as WGS84; < 2 m difference here).

    Uses pyproj when installed; otherwise an exact Lambert Conformal Conic (2SP)
    implementation of the same projection parameters.
    """

    def __init__(self):
        self._t = None
        try:
            from pyproj import Transformer
            self._t = Transformer.from_crs("EPSG:2249", "EPSG:4326", always_xy=True)
        except Exception:  # pragma: no cover - fallback path
            self._t = None
        a = 6378137.0
        f = 1 / 298.257222101
        self.a, self.e = a, math.sqrt(2 * f - f * f)
        p1, p2 = math.radians(42 + 41 / 60), math.radians(41 + 43 / 60)
        p0, self.l0 = math.radians(41.0), math.radians(-71.5)
        self.fe, self.fn = 200000.0, 750000.0  # metres
        e = self.e
        m = lambda p: math.cos(p) / math.sqrt(1 - e * e * math.sin(p) ** 2)
        t = lambda p: math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)
        self.n = (math.log(m(p1)) - math.log(m(p2))) / (math.log(t(p1)) - math.log(t(p2)))
        self.F = m(p1) / (self.n * t(p1) ** self.n)
        self.r0 = a * self.F * t(p0) ** self.n
        self._tfun = t

    def to_lonlat(self, xft, yft):
        xft = np.asarray(xft, dtype=np.float64)
        yft = np.asarray(yft, dtype=np.float64)
        if self._t is not None:
            lon, lat = self._t.transform(xft, yft)
            return np.asarray(lon), np.asarray(lat)
        x = xft * FT - self.fe
        y = self.r0 - (yft * FT - self.fn)
        r = np.sign(self.n) * np.sqrt(x * x + y * y)
        t = (r / (self.a * self.F)) ** (1 / self.n)
        th = np.arctan2(x, y)
        lon = th / self.n + self.l0
        lat = np.pi / 2 - 2 * np.arctan(t)
        for _ in range(8):
            es = self.e * np.sin(lat)
            lat = np.pi / 2 - 2 * np.arctan(t * ((1 - es) / (1 + es)) ** (self.e / 2))
        return np.degrees(lon), np.degrees(lat)

    def to_local(self, xft, yft):
        lon, lat = self.to_lonlat(xft, yft)
        return lonlat_to_local(lon, lat)


def ring_area(pts: np.ndarray) -> float:
    x, z = pts[:, 0], pts[:, 1]
    return 0.5 * float(np.dot(x, np.roll(z, -1)) - np.dot(z, np.roll(x, -1)))


def simplify_ring(pts: np.ndarray, tol: float) -> np.ndarray:
    """Douglas-Peucker on a closed ring (no repeated last point)."""
    n = len(pts)
    if n <= 4:
        return pts
    # split at the two farthest points
    i0 = 0
    d = ((pts - pts[0]) ** 2).sum(1)
    i1 = int(d.argmax())
    def dp(a):
        if len(a) < 3:
            return a
        s, e = a[0], a[-1]
        v = e - s
        L = math.hypot(*v) or 1e-9
        w = a[1:-1] - s
        dist = np.abs(v[0] * w[:, 1] - v[1] * w[:, 0]) / L
        k = int(dist.argmax())
        if dist[k] > tol:
            left = dp(a[: k + 2])
            right = dp(a[k + 1:])
            return np.vstack([left[:-1], right])
        return np.vstack([s, e])
    a = dp(np.vstack([pts[i0:i1 + 1]]))
    b = dp(np.vstack([pts[i1:], pts[:1]]))
    out = np.vstack([a[:-1], b[:-1]])
    return out if len(out) >= 3 else pts
