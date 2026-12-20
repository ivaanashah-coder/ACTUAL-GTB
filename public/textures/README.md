# Photo textures (optional)

The game draws its ground, brick, siding and roofs in code. Real photo textures can replace any of these:

1. Put an image in this folder named after its slot: `grass`, `asphalt`, `concrete`, `brick`, `siding`, `shingles`, `wood`,
   `stucco` or `slate`
   (`.jpg`, `.png` or `.webp`). A normal map is optional: `brick_normal.jpg`.
2. Run `npm run textures` (the build does this too). It writes `textures.json`.
3. Reload. A slot with no image keeps the drawn look.

Use seamless (tiling) images with a licence that allows use in a game, for example CC0 texture sites, and add a credit line below.

## Credits
All textures below are CC0 (public domain). Credit is given anyway. The Poly Haven ones are their 2K versions saved as
WebP (normal maps at 1024 px); grass and siding are 1024 px. The siding was turned grey so the game's paint colours tint it.
`mean` in textures.json is each photo's average colour: the city-building shader repaints brick, siding, stucco and roofs
in each building's own colour from it, so every building keeps its look with the photo's detail.

| Slot | Source |
|---|---|
| grass | "Grass 004" by ambientCG (ambientcg.com/a/Grass004), CC0 |
| asphalt | "Asphalt 02" by Poly Haven (polyhaven.com/a/asphalt_02), CC0 |
| concrete | "Concrete Pavement" by Poly Haven (polyhaven.com/a/concrete_pavement), CC0 |
| brick | "Red Brick 03" by Poly Haven (polyhaven.com/a/red_brick_03), CC0 |
| siding | "Wood Siding 009" by ambientCG (ambientcg.com/a/WoodSiding009), CC0 |
| shingles | "Grey Roof 01" by Poly Haven (polyhaven.com/a/grey_roof_01), CC0 |
| wood | "Brown Planks 03" by Poly Haven (polyhaven.com/a/brown_planks_03), CC0 |
| stucco | "White Stucco" by Poly Haven (polyhaven.com/a/white_stucco), CC0 |
| slate | "Roof Slates 02" by Poly Haven (polyhaven.com/a/roof_slates_02), CC0 |
