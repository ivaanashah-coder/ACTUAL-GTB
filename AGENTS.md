# Architecture

- Browser multiplayer uses the generated Lovable Cloud client and Realtime broadcast/presence in `src/net/net.ts`, plus keyless public MQTT relays in `src/net/mqtt.ts` so builds without the Cloud settings still meet everyone; the deployed game must not depend on the Node WebSocket server.
- Keep the `Net` snapshot API consumed by `src/game.ts` so networking stays separate from player, vehicle and rendering logic.
- Size Realtime update frequency by room occupancy and cap rooms at eight players; smooth remote movement by interpolation rather than increasing network frequency.
- Profiles and purchases remain in the existing local profile store during casual Cloud play; live Realtime payloads are ephemeral and are not persistent account data.
