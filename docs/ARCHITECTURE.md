# How the game is put together

- `index.html` – start screen: choose **Ivaan's version** (`public/classic/`, unchanged) or **New version** (`play.html`).
- `src/game.ts` – the game loop: player, cars, weapons, shop (I key; the game keeps running), HUD, travel menu (Esc).
- `src/world/streamer.ts` + `meshWorker.ts` – streams 2 km² tiles of buildings, ground, roads, fences and trees,
  building meshes in web workers with LOD. The area within 260 m of Coolidge Corner also gets modelled window
  surrounds, sills, lintels, belt courses and storefront frames.
- `src/world/showcase.ts` – the detail zone (300 m around Coolidge Corner): real business signs, the Coolidge Corner
  Theatre marquee, street trees, lamps, benches, meters, bins, bike racks and hydrants, lights at night.
- `src/world/homes.ts` – hand-built, walk-around house models (`public/world/home-details.json`).
- `src/render/` – renderer (Three.js, PBR, sun shadows, AgX tone mapping, SSAO, bloom, SMAA), the facade and ground
  shaders, day/night, weather, photo-texture drop-in (`public/textures/`).
- `src/vehicles/` – Rapier ray-cast vehicle physics, damage, lights; procedural bodies plus downloaded glTF models (`glbCars.ts`).
- `src/net/net.ts` – casual multiplayer. Everyone enters the same public city (up to eight players); there are no separate rooms. Messages go over every link that is up: Lovable Cloud Realtime when the build has its settings, plus public MQTT relays (`src/net/mqtt.ts`, no key needed), and duplicates are dropped by message id. Movement packets keep the roster, with Cloud presence as extra. Each browser owns its local player and local profile.
- `server/` – legacy optional Node + WebSocket server used by `tests/server.test.ts`; the browser game no longer depends on it.
- Testing: `npm test` (server), `npm run typecheck`. `play.html?offline&capture` gives a scripted mode for screenshots.
