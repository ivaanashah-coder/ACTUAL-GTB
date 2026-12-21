"""Download the real-world house data the pipeline uses to shape houses, porches and driveways.

  MassGIS Property Tax Parcels (Brookline, TOWN_ID 46): parcel outlines with the assessor's
      building style (Colonial, Cape, Victorian, Decker, Tudor, Ranch...), number of stories,
      year built and units. Owner names and sale data are not kept.
  OpenStreetMap (api.openstreetmap.org): mapped driveways (highway=service + service=driveway),
      and building tags (garage/shed, roof:shape, building:levels) for buildings in the map.

Writes data/realdata/parcels.json and data/realdata/osm.json in the game's local frame (metres).
Run from pipeline/:  python3 scripts/fetch_realdata.py
"""
from __future__ import annotations
import json, os, subprocess, sys, time, urllib.parse, xml.etree.ElementTree as ET
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from gtb_pipeline.geo import lonlat_to_local, local_to_lonlat

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "realdata")
PARCELS = ("https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/"
           "Massachusetts_Property_Tax_Parcels/FeatureServer/0/query")
FIELDS = "LOC_ID,USE_CODE,STYLE,STORIES,YEAR_BUILT,UNITS"


def get(url, tries=3):
    for i in range(tries):
        r = subprocess.run(["curl", "-s", "-m", "180", "-A", "GTB-world-builder/1.0", url], capture_output=True)
        if r.returncode == 0 and r.stdout:
            return r.stdout
        time.sleep(3)
    raise RuntimeError("download failed: " + url[:120])


def ring_local(coords):
    a = np.asarray(coords, dtype=np.float64)
    x, z = lonlat_to_local(a[:, 0], a[:, 1])
    return [[round(float(u), 1), round(float(v), 1)] for u, v in zip(x, z)]


def fetch_parcels():
    by, off = {}, 0
    while True:
        q = dict(where="TOWN_ID=46", outFields=FIELDS, outSR="4326", f="geojson", resultOffset=off,
                 resultRecordCount=2000, orderByFields="OBJECTID")
        fs = json.loads(get(PARCELS + "?" + urllib.parse.urlencode(q))).get("features", [])
        for f in fs:
            g = f.get("geometry")
            if not g:
                continue
            polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            p = f["properties"]
            # condos repeat the parcel once per unit: keep the outline once, with every unit's record
            e = by.setdefault(p["LOC_ID"], {"id": p["LOC_ID"], "rings": [ring_local(poly[0]) for poly in polys], "recs": []})
            e["recs"].append([p["STYLE"], p["STORIES"], p["YEAR_BUILT"], p["UNITS"], p["USE_CODE"]])
        print(f"  parcels {off + len(fs)}", flush=True)
        if len(fs) < 2000:
            return list(by.values())
        off += 2000


def fetch_osm(bounds):
    lon0, lat1 = local_to_lonlat(bounds[0], bounds[1]); lon1, lat0 = local_to_lonlat(bounds[2], bounds[3])
    nodes, ways = {}, {}
    step = 0.01
    lo = float(lon0)
    while lo < lon1:
        la = float(lat0)
        while la < lat1:
            url = f"https://api.openstreetmap.org/api/0.6/map?bbox={lo:.4f},{la:.4f},{lo + step:.4f},{la + step:.4f}"
            root = ET.fromstring(get(url))
            for e in root:
                if e.tag == "node":
                    nodes[e.get("id")] = (float(e.get("lon")), float(e.get("lat")))
                elif e.tag == "way":
                    t = {x.get("k"): x.get("v") for x in e.iter("tag")}
                    if "building" in t or t.get("service") == "driveway":
                        ways[e.get("id")] = (t, [n.get("ref") for n in e.iter("nd")])
            print(f"  osm {lo:.3f},{la:.3f}: {len(ways)} ways", flush=True)
            la += step; time.sleep(1)
        lo += step
    drives, builds = [], []
    for wid, (t, refs) in ways.items():
        pts = [nodes[r] for r in refs if r in nodes]
        if len(pts) < 2:
            continue
        line = ring_local(pts)
        if t.get("service") == "driveway":
            drives.append({"id": wid, "line": line, "surface": t.get("surface")})
        elif len(pts) >= 4 and (t.get("building", "yes") != "yes" or "roof:shape" in t or "building:levels" in t):
            keep = {k: t[k] for k in ("building", "roof:shape", "building:levels", "roof:levels") if k in t}
            c = np.mean(np.asarray(line[:-1]), 0)
            builds.append({"id": wid, "c": [round(float(c[0]), 1), round(float(c[1]), 1)], "tags": keep})
    return drives, builds


def main():
    os.makedirs(OUT, exist_ok=True)
    wj = json.load(open(os.path.join(ROOT, "public", "classic", "world.json")))
    print("MassGIS parcels (Brookline)")
    P = fetch_parcels()
    json.dump({"source": "MassGIS Property Tax Parcels, FY2027, Brookline (TOWN_ID 46)", "parcels": P},
              open(os.path.join(OUT, "parcels.json"), "w"), separators=(",", ":"))
    print("OpenStreetMap driveways and building tags")
    D, B = fetch_osm(wj["bounds"])
    json.dump({"source": "OpenStreetMap contributors (ODbL), api.openstreetmap.org", "driveways": D, "buildings": B},
              open(os.path.join(OUT, "osm.json"), "w"), separators=(",", ":"))
    print(f"done: {len(P)} parcels, {len(D)} driveways, {len(B)} tagged buildings")


if __name__ == "__main__":
    main()
