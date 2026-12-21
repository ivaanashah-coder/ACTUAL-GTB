# World data

| Source | Used for | Notes |
|---|---|---|
| Ivaan's original game (`public/classic/`) | street map, 15,588 building footprints and heights, lots, terrain height, trees | converted by `pipeline/gtb_pipeline/sources/legacy.py` |
| Overture Maps (release 2026-11-18.0, anonymous S3) | building parts and heights, addresses, places | places near Coolidge Corner give the 164 real business names and positions on the signs (`pipeline/scripts/showcase_places.py` → `public/world/showcase.json`) |
| City of Boston 3D model, tile O_7 (`data/boston3d/`) | loaded as its own region | tile O_7 is **Georges Island** in Boston Harbor, not Brookline. The Boston 3D model only covers the City of Boston, so it has no Brookline buildings. The OBJ files are used; the SketchUp `.skp` zip was not converted because no SketchUp converter runs on Linux, and the OBJ holds the same geometry. |
| MassGIS Property Tax Parcels (FY2027, Brookline assessor; `data/realdata/parcels.json`) | each house's architectural style and number of storeys: roof type and pitch (Colonial and Garrison 8:12 side gable, Cape 12:12, Ranch low hip, Tudor 14:12, Victorian and old-style 9-10:12 front gable, deckers flat or gable-front), the kind of porch (entry portico, full front porch, a porch on every floor), outbuildings as garages | owner names and sales are not kept; the lidar height stays the building's height (`pipeline/gtb_pipeline/sources/realdata.py`) |
| OpenStreetMap API (api.openstreetmap.org; `data/realdata/osm.json`) | 1,384 mapped driveways replace the estimated driveways on those lots; garage/shed tags and mapped roof shapes | refresh both files with `npm run realdata` |
| USGS 3DEP lidar, MA_CentralEastern_1_2021 (public domain; usgs-lidar-public Entwine bucket; `data/realdata/lidar.json`) | measured roofs for 12,569 houses: flat or pitched from the share of sloping roof, ridge direction from the slope directions of each roof rectangle (so L-shaped and cross-gabled houses get each wing right), gable vs hip, pitch from the median slope; front porches from a low roof (2-4.8 m) along the front wall, entry porticos from a small roof at the middle of the front; driveways from laser intensity (asphalt reflects far less than lawn) along each side yard, run from the street back until the pavement ends; lots whose side yards are clearly lawn lose the estimated driveway, lots hidden by trees keep it | `npm run lidar` (downloads ~1 GB once into .cache/lidar) |
| willy's photos | modelling reference (`src/world/homes.ts`, `public/world/home-details.json`) | the photos themselves are **not** in the repo |

Sites that could not be reached when this version was built: OpenStreetMap/Overpass/Nominatim, Poly Haven, ambientCG,
Sketchfab, Kenney, Quaternius, listing and Street View photo sites. Storefront photos therefore could not be used; store
names and kinds come from Overture instead.

Rebuild the tiles with `npm run world` (Python 3.11+, `pip install -r pipeline/requirements.txt`).

`public/world/bridges.json` lists the bridges: every place a street crosses water (water on both sides of it), with the
street centreline, the stretch over the water and the width of the paved deck. `src/world/bridges.ts` raises those
streets into arched decks. Rebuild it with `npm run bridges` after rebuilding the tiles.

`public/world/edge.json` and `backdrop.bin` are the edge of the map: the outline of the area with city data, the
streets that lead out of it (road blocks), and the buildings drawn past it. Rebuild them with `npm run edge`.
