# World data

| Source | Used for | Notes |
|---|---|---|
| Ivaan's original game (`public/classic/`) | street map, 15,588 building footprints and heights, lots, terrain height, trees | converted by `pipeline/gtb_pipeline/sources/legacy.py` |
| Overture Maps (release 2026-11-18.0, anonymous S3) | building parts and heights, addresses, places | places near Coolidge Corner give the 164 real business names and positions on the signs (`pipeline/scripts/showcase_places.py` → `public/world/showcase.json`) |
| City of Boston 3D model, tile O_7 (`data/boston3d/`) | loaded as its own region | tile O_7 is **Georges Island** in Boston Harbor, not Brookline. The Boston 3D model only covers the City of Boston, so it has no Brookline buildings. The OBJ files are used; the SketchUp `.skp` zip was not converted because no SketchUp converter runs on Linux, and the OBJ holds the same geometry. |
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
