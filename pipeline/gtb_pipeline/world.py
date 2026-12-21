"""In-memory world model shared by all pipeline stages."""
from __future__ import annotations
from dataclasses import dataclass, field
import numpy as np

# Building styles (index is stored in the tiles; the client has matching style kits)
STYLES = ["brick_apartment", "triple_decker", "victorian", "colonial", "storefront",
          "institutional", "garage", "office", "mansion"]
ROOFS = ["flat", "gabled", "hipped", "pyramidal", "dome", "spire", "skillion"]
# Height sources
HSRC = ["measured", "floors", "osm_levels", "estimated", "massgis_estimate", "assessor", "boston3d"]
# Land cover kinds, drawn in this order (later on top)
LANDCOVER = ["park", "wood", "golf", "green", "cem", "pitch", "lot", "sand", "path", "rail",
             "platform", "water", "road", "walk"]
# Detail tiers
TIER_NORMAL, TIER_HIGH, TIER_HOME = 0, 1, 2


@dataclass
class Building:
    rings: list            # list of (N,2) float arrays, outer first, local metres
    h: float               # top of walls / roof peak height above ground (m)
    mh: float = 0.0        # min height (for parts / bridges)
    roof_h: float = 0.0    # roof rise above eave
    parapet: float = 0.0
    style: int = 3
    roof: int = 0
    facade: int = 0xB8A48C # sRGB 0xRRGGBB
    roof_col: int = 0x5B5B5B
    roof_rects: list = field(default_factory=list)   # [(cx, cz, ang, halfA, halfB)]
    edge_flags: list = field(default_factory=list)   # per outer-ring edge (storefront etc.)
    floors: int = 0
    seed: float = 0.0
    name: str = ""
    addr: str = ""
    hsrc: int = 0
    tier: int = TIER_NORMAL
    mesh: tuple | None = None   # (vertices (N,3) local m, faces (M,3) int) for imported 3D models
    source: str = "legacy"
    porch: int = 0              # 0 estimated by the client, 1 none, 2 portico/stoop, 3 front porch, 4 porch on every floor

    @property
    def centroid(self):
        p = self.rings[0]
        return float(p[:, 0].mean()), float(p[:, 1].mean())


@dataclass
class HeightBlock:
    x0: float
    z0: float
    step: float
    w: int
    n: int
    data: np.ndarray        # (n, w) metres

    def sample(self, x, z):
        fx = np.clip((np.asarray(x) - self.x0) / self.step, 0, self.w - 1.001)
        fz = np.clip((np.asarray(z) - self.z0) / self.step, 0, self.n - 1.001)
        i, j = fx.astype(int), fz.astype(int)
        u, v = fx - i, fz - j
        d = self.data
        return (d[j, i] * (1 - u) * (1 - v) + d[j, i + 1] * u * (1 - v)
                + d[j + 1, i] * (1 - u) * v + d[j + 1, i + 1] * u * v)

    def contains(self, x, z):
        return (x >= self.x0) & (z >= self.z0) & (x <= self.x0 + (self.w - 1) * self.step) & (z <= self.z0 + (self.n - 1) * self.step)


@dataclass
class World:
    bounds: tuple = (0.0, 0.0, 0.0, 0.0)              # x0, z0, x1, z1
    buildings: list = field(default_factory=list)
    landcover: dict = field(default_factory=dict)      # kind -> (N,3,2) triangles
    curbs: list = field(default_factory=list)          # (N,4) x0 z0 x1 z1
    marks: list = field(default_factory=list)          # (N,5) x0 z0 x1 z1 type
    trees: list = field(default_factory=list)          # (N,4) x z scale kind
    lamps: list = field(default_factory=list)          # (N,3) x z angle
    signals: list = field(default_factory=list)        # (N,4) x z angle armLen
    rails: list = field(default_factory=list)          # (N,4) x0 z0 x1 z1
    parked: list = field(default_factory=list)         # (N,4) x z angle variant
    props: list = field(default_factory=list)          # [(kind, x, z, angle)]
    fences: list = field(default_factory=list)         # [(kind, x0, z0, x1, z1)]
    lot_ground: list = field(default_factory=list)     # [(kind, x0,z0,x1,z1,x2,z2)] triangles
    heights: list = field(default_factory=list)        # [HeightBlock] fine first
    base_elev: float = 0.0
    streets: dict = field(default_factory=dict)        # street graph (names, nodes, edges)
    pois: dict = field(default_factory=dict)           # places, landmarks, stops, shops, areas
    credits: list = field(default_factory=list)
    home_sites: list = field(default_factory=list)

    def ground(self, x, z):
        x = np.asarray(x, dtype=np.float64)
        z = np.asarray(z, dtype=np.float64)
        out = np.zeros(np.broadcast(x, z).shape)
        done = np.zeros(out.shape, dtype=bool)
        for hb in self.heights:
            m = hb.contains(x, z) & ~done
            if m.any():
                out[m] = hb.sample(x[m] if x.shape else x, z[m] if z.shape else z)
                done |= m
        return out
