# Model credits

| File | What | Source | Licence |
|---|---|---|---|
| sports-coupe.glb | "Car Concept" by Eric Chadwick, © Darmstadt Graphics Group GmbH (2024) | KhronosGroup/glTF-Sample-Assets, Models/CarConcept | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |
| street/*.glb, street/*.webp | Twelve street cars (Brigadeiro, Fósforo, Lampejo, Pirulito, Rastilho, Cocada, Dengo, Bombom, Jujuba, Pólvora, Rapadura, Pudim) and their HD textures, by Kayque Rotondo | GitHub: kayquer/rally-cars-low-poly-3d-models (models/ and textures_hd/) | CC0 1.0 (public domain; credit given anyway) |

Changes made for the game: the Khronos and 3D Commerce logos, licence plate and steering-wheel emblem were removed,
the tyre-sidewall lettering was flattened, meshes were simplified to about half, textures resized to 1024 px WebP, and
the file was compressed with meshopt (`@gltf-transform`). The car is used for the "Sports Coupe" in the shop.

The street cars are used unchanged for most "Townie Hatchback" cars and half the "Brahmin Wagon" and "Faculty Hybrid" cars in traffic.
The game swaps in their HD textures, drops their flat shadow plane and scales them to the car type's length.
Their names and brands are made up by the author; none is a real car.

To add another model, put a `.glb` here (front facing +z, wheels touching y = 0, wheel nodes named) and list it in
`GLB_FILES` in `src/vehicles/glbCars.ts`. Only use models whose licence allows use in a game (CC0, or CC BY with a line here).
