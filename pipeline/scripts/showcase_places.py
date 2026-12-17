# Fetch real business names around Coolidge Corner from Overture Maps places (public S3, no key needed).
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, json, sys
sys.path.insert(0, __import__('os').path.join(__import__('os').path.dirname(__file__), '..'))
from gtb_pipeline.geo import lonlat_to_local
s3=fs.S3FileSystem(anonymous=True,region="us-west-2")
d=ds.dataset("overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/",filesystem=s3,format="parquet")
x0,y0,x1,y1=-71.1300,42.3385,-71.1140,42.3470
f=(pc.field("bbox","xmin")<x1)&(pc.field("bbox","xmax")>x0)&(pc.field("bbox","ymin")<y1)&(pc.field("bbox","ymax")>y0)
t=d.to_table(columns=["names","basic_category","taxonomy","operating_status","confidence","addresses","bbox","brand"],filter=f).to_pylist()
out=[]
for r in t:
    n=(r["names"] or {}).get("primary"); c=r["basic_category"] or ((r["taxonomy"] or {}).get("primary"))
    if r.get("operating_status") not in (None,"open"): continue
    if not n: continue
    lon=(r["bbox"]["xmin"]+r["bbox"]["xmax"])/2; lat=(r["bbox"]["ymin"]+r["bbox"]["ymax"])/2
    x,z=lonlat_to_local(lon,lat); a=(r["addresses"] or [{}])[0] if r["addresses"] else {}
    out.append({"n":n,"c":c,"x":round(float(x),1),"z":round(float(z),1),"conf":round(r["confidence"] or 0,2),"addr":a.get("freeform")})

print(len(out))

# ---- keep street-level businesses near the start and write public/world/showcase.json
import math, re, os
CENTER = (5281.3, 1599.2)   # Coolidge Corner (Beacon St and Harvard St); the game starts beside it
RADIUS = 300
SHOP = {"restaurant": "food", "casual_eatery": "food", "fast_food_restaurant": "food", "cafe": "cafe", "coffee_shop": "cafe", "bar": "bar",
        "smoothie_juice_bar": "cafe", "non_alcoholic_beverage_venue": "cafe", "food_and_beverage_store": "market", "pharmacy_and_drug_store": "pharmacy",
        "bank_or_credit_union": "bank", "fashion_and_apparel_store": "shop", "electronics_store": "shop", "books_music_and_video_store": "shop",
        "flowers_and_gifts_store": "shop", "second_hand_store": "shop", "shopping": "shop", "arts_crafts_and_hobby_store": "shop",
        "hardware_home_and_garden_store": "shop", "winery": "market", "personal_or_beauty_service": "salon", "laundry_service": "service",
        "movie_theater": "theatre", "gym": "fitness", "fitness_studio": "fitness", "train_station": "transit", "hotel": "hotel",
        "shipping_or_delivery_service": "service", "travel_service": "service", "vision_or_eye_care_clinic": "service", "art_gallery": "shop"}
keep, seen = [], []
for q in sorted(out, key=lambda q: -q["conf"]):
    if math.hypot(q["x"] - CENTER[0], q["z"] - CENTER[1]) > RADIUS or q["conf"] < 0.6: continue
    k = SHOP.get(q["c"] or "")
    if not k or re.search(r"(ste|suite|#|unit|floor)\s*\w", q["addr"] or "", re.I): continue
    if any(math.hypot(q["x"] - s["x"], q["z"] - s["z"]) < 4 or s["n"].lower() == q["n"].lower() for s in keep): continue
    keep.append({"n": q["n"], "k": k, "x": q["x"], "z": q["z"]})
root = os.path.join(os.path.dirname(__file__), "..", "..", "public", "world", "showcase.json")
json.dump({"_comment": "Real businesses around Coolidge Corner from Overture Maps places (release 2026-11-18). Used for storefront signs in the start area. Regenerate with python3 -I pipeline/scripts/showcase_places.py.",
           "center": {"x": CENTER[0], "z": CENTER[1]}, "radius": RADIUS, "places": keep}, open(root, "w"), indent=0)
print("showcase places", len(keep))
