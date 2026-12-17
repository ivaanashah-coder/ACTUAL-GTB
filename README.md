# Grand Theft Brookline

A 3D open-world game set in Brookline, Massachusetts, built on the real street map.

Open the site and pick a version on the start screen:

- **Ivaan's version** – the original game, unchanged (`public/classic/`; also kept on the `ivaans-version` branch).
- **New version** – the rebuild: Three.js PBR graphics with shadows, an always-daytime clock (8 AM to 5:30 PM, then the next morning) and weather, Rapier car physics,
  a shop on the I key (cars, upgrades, paint, clothes, ammo, shotgun, sniper rifle, RPG and more), multiplayer, and a
  high-detail zone around the start at Coolidge Corner with the real shops' names. Buildings take damage, and
  a building whose base is hit hard enough (RPG, grenades, tank shells, sustained fire) collapses into rubble (ramming one hard enough, above all in the tank, does it too);
  in multiplayer everyone in the session sees it fall.
- **Character animation** – the player walks, runs, crouches, jumps and lands with a stride driven by real movement speed, hips that turn into the direction of travel and a body that leans into turns. Every gun is held with both hands on its own grip (rifles to the shoulder, pistols two-handed, the RPG on the shoulder, the minigun at the hip), with recoil, reloads, a shotgun pump, boxing punches and bat swings. Other players animate the same way. Stand still for a while and your character looks around, checks their watch or rolls their neck.
- **People on the streets** – up to 72 pedestrians (by graphics quality) walk the pavements, stop at shop windows, talk on the phone, stop to text and stand chatting in pairs, jump out of the way of fast cars, shout at bad drivers and run from gunfire and explosions. They can be shot, punched, run over or blown up, and often drop cash when they go down.
- **Traffic you can steal** – cars drive the real street network in their lanes, keep to one-way streets, slow for corners, brake for people and cars, and pull round stopped ones. Walk up to one and press F to drag the driver out and take it; they run off shouting.
- **Wanted level and police** – stealing a car always brings the police: a parked car's alarm goes off, and a driver you drag out calls it in. Shooting or running people over, or hitting a police car, gets you stars if police see it or someone calls it in. Cruisers come with sirens along the streets, ram your car, and from two stars officers get out and shoot. Stay out of sight and the stars blink while the police comb a blue search area on the map; get out of it to lose them faster, and switching to a car they never saw or buying new clothes while hidden throws them off. At one star, standing still beside an officer gets you busted and fined.
- **Shops and robberies** – walk up to a shop, café, bar, market or pharmacy door (orange ring) and press E to go in. Point a gun at the clerk to empty the register; the clerk hits a silent alarm, so the police are waiting when you leave. Registers refill after five minutes. Cash machines outside banks break open if you shoot them or blow them up. At the counter you can also buy food, coffee or a first aid kit to get health back.
- **Sudsy's respray** – drive into Sudsy's Car Wash on Tappan Street and stop: for $250 the car is repaired and repainted, and the police lose your description unless they watched you go in.
- **Taxi jobs** – yellow Brookline Cabs drive around in traffic. Take one and press J: a fare waves you down on a nearby pavement. Stop next to them, then get them to their street before the meter runs out. Fast, clean driving pays more, and fares in a row build a streak bonus.
- **Car radio** – three stations play whenever you're in a car: Coolidge FM (lo-fi beats), WGTB (night drive synthwave) and Emerald Necklace (piano). Q changes the station or turns it off. The music is made live in the browser, so every drive sounds a little different.
- **Export yard** – a buyer on School Street wants three kinds of car (blue on the map). Steal one, drive it through the gate and stop on the blue ring to get paid; rare cars like a police cruiser pay more, and damage cuts the price. Deliver all three for a $500 bonus and a new list.
- **Street races** – three pink race starts with a chequered banner are marked on the map. Stop under the banner in any car to start the countdown, then drive through each pink checkpoint (the finish is white). Gold, silver and bronze times pay $600, $350 and $200, and beating your best time adds $100.
- **Stunt jumps** – seven steel ramps sit at the kerb of long straight streets (orange on the map). Hit one fast and land on your wheels: the jump pays by distance, and the first landing on each ramp adds a $500 bonus.
- **Muggings** – aim a gun at someone on the street (right mouse) and they freeze with their hands up. Keep it on them for a couple of seconds and they drop their wallet; look away and they run. A witness can call it in for one star.
- **Cash trucks** – every few minutes an armored cash truck from Beacon Vault & Trust (a made-up company) does its rounds near you and shows in gold on the map. Shoot it, ram it or blow it up until the back doors give, then grab the cash bags off the road. The truck's alarm brings two stars at once.
- **Vigilante calls** – in a police cruiser press J and dispatch sends you after a suspect fleeing in a car nearby (red on the map). Pin them until they stop for a clean arrest, or ram them until the car gives up. Each arrest raises the level: faster cars, bigger rewards, less time.
- **Water and swimming** – Jamaica Pond, the reservoirs, Leverett Pond and the Muddy River are real water now: walk in and you wade, deeper in you tread water, and moving you swim the front crawl (W W to swim faster). You can't shoot or jump while swimming, and a fall into deep water doesn't hurt. The water ripples and reflects the sky, is lighter in the shallows with foam along the shore, ripples in the rain and freezes over in the snow. Cars that drive into deep water slow to a crawl. Other players see you wade and swim too. Hands splash as they go in, the kick churns behind you, ripples spread around you, and jumping in makes a splash.
- **The edge of the map** – concrete barriers and construction fencing run all the way round, and every street that leads out ends at a ROAD CLOSED block with barricades and cones. Beyond them the city carries on: paved blocks and buildings like the ones nearby, and the streets going on into the distance.
- **Snow** – when it snows, ploughed snow banks build up along the kerbs.
- **Bridges** – streets that cross water rise into stone arch bridges like the Olmsted ones on the Muddy River, two to three metres over the water, with ramps on both banks, stone parapets you can't drive through, an open span above the water and piers under long spans. Traffic and people use them like any street.
- **Parachutes** – bail out of the helicopter or plane (F) or drop off anything high, then press Space to open a parachute. A and D steer, W dives faster, S flares for a soft landing. Fall without one and it hurts.
- **Crash damage** – cars crumple where they hit: a head-on crash folds the bumper and bonnet, a side hit caves in the doors, the car you hit is crushed on the side you struck, explosions bend the panels facing the blast and bullets leave dents. A hard hit cracks the windows. The respray shop puts it all back.
- **Gang hangouts** – the Purple Caps, a made-up street crew in purple caps, hang out on four corners around town (purple on the map). Walk up and they open fire; drop the whole crew for a bounty, and the corner stays quiet for a while before they come back.
- **Motorbikes** – sport bikes ride in traffic (steal one with F) or buy your own in the shop (Vehicles) and call it with V. They are quick off the line, lean into every corner with the rider tucked over the tank, and a hard crash throws you over the handlebars. The sport bike costs $7,500 from level 1. Space hops it off the ground; in the air hold S to backflip, W to frontflip and A/D to spin, and land on your wheels to get paid (backflip $250, frontflip $300, 360 $150, combos pay more). Land on your head and you bail.
- **Your garage** – a carport in the Centre Street lot (white on the map). Take any car you like, stop in one of its bays and press E to keep it, up to 8 cars. Press V anywhere to bring the vehicle you last rode right next to you; press V twice to choose one of your cars, bought or kept; scrap the ones you no longer want from the same list.
- **Firefighter calls** – fire engines turn up in traffic (or buy one in the shop). Hold Click to spray water from the deck gun wherever you look, and press J for firefighter calls: dumpster, trash and pallet fires around town, more fires and more pay every level. Fires flicker, glow, smoke and hiss into steam as you knock them down; don't walk into them.
- **Food delivery** – on a Street Bike press J to start a delivery shift. Ride to the lit restaurant or cafe, stop outside to pick up the order (a delivery box goes on the back), then get it to the customer's door before it goes cold. Crashes spill the food and cost you the tip; back-to-back runs build a streak.
- **Go to the movies** – walk in under the Coolidge Corner Theatre marquee. Get popcorn at the counter, then stand in a row and press E to buy a $12 ticket and sit down to watch the film on the big screen. Your health comes back while you sit, and walking stands you up.
- **Barbers and salons** – walk into any salon and stand by a barber chair: E for a new haircut, G for a new hair colour, B to grow or shave a beard. A real mirror shows the result, and a new look helps you slip the police while they are searching for you.
- **Gyms** – walk into a gym, stand at a dumbbell rack and tap E to do reps. Every set of 12 raises your fitness (up to 10): you sprint faster, punch harder, your arms fill out and you leave at full health. Fitness is saved between sessions.
- **Paramedic calls** – ambulances drive in traffic (steal one with F) or buy one in the shop. Press H for the siren and J for a call: people lie hurt on the pavement nearby (red crosses on the map). Stop next to each one to load them, then rush them to Longwood Emergency on Longwood Avenue and stop in the red bay. Each level adds a patient, up to three, and pays more; hard knocks hurt them. A timer at the top of the screen counts down, and it now shows for taxi fares and vigilante calls too.
- **Health** – the shop (I) has a Health tab: bandages (+35), first aid kits (full health) and body armor. Heal on the spot, or carry some and press K to use the smallest one that does the job.
- **Playing together** – the menu (Esc) lists everyone else in your city, where they are and how far away, with a Teleport button to land right beside them. Everyone who opens the game joins the same public city, with no account or setup: the game connects through Lovable Cloud when that copy has its settings, and always through free public relays too, so every copy meets. Anything sent online (your name, where you are, chat) can be seen by anyone, so don't type personal details in chat.
- **Bag snatchers** – every few minutes a thief grabs someone's bag nearby and runs. Knock them down (on foot or with a car) and the bag drops: take it back to its owner for a reward, or keep the cash inside.
- **People** – pedestrians come in different builds and clothes: winter coats, hoodies, jackets and tees, jeans, shorts and skirts, long hair, buns, ponytails, curls, buzz cuts and beards. Faces have eyelids, lashes, arched brows and shaped lips.
- **Ragdolls** – people hit by a car or shot go limp: they tumble, bend at the knees and elbows, slide to a stop and settle naturally on the ground, kerbs and slopes. A car that drives into a body shoves it along. When you're wasted, your own body falls the same way.
- **GPS waypoints** – open the map (M) and right-click, or press G, to drop a waypoint. A purple route along the streets shows on the map and the minimap, updates as you drive, and clears when you arrive (right-click the pin again to remove it). With no waypoint set, a yellow route leads you to whatever you're working on: a taxi fare or drop-off, a vigilante suspect, or the next race checkpoint.
- **Wet streets** – in rain the roads and pavements turn dark and glossy under a grey sky, and at night street lamps, shop windows and headlights shine back off the wet road in long streaks. Crosswalks and road paint now pick up the lamp light too.
- **Light** – the game stays in daytime, but the lighting code is kept: street lamps, car headlights and lit shop windows throw pools of light on the pavement and walls at night, and shop fronts have proper sidewalks with curbs.
- **Ride the Green Line** – two-car B, C, D and E branch trains run on the real tracks and stop at the real stops (Coolidge Corner, Washington Square, Brookline Village and the rest). Walk up to a stopped train and press E to ride for $2, and press E at a stop to get off, or F to jump off. Trains ring the bell and stop for anything on the tracks. While riding, press J to take the controls: W for power, S to brake, and stop with the front of the train on the platform mark to pick up riders. The closer you stop to the mark, the more they pay; run past a stop and they are left waiting.
- **Street cred, like Ivaan's version** – near misses with other cars, close calls with people who jump clear, hits and drifts build a combo (8 x the combo count each); the combo pays out after 3 seconds without a new one, and a crash loses it.
- **Tank** – buy the main battle tank in the shop (Vehicles), call it with V and get in with F. It drives on animated
  tracks and can turn on the spot; the turret follows the mouse and a click fires the main gun (3 s reload).
- **Shop you can walk into** – a green ring with a $ sign on the sidewalk by the start (also on the map). Step
  into it to open the shop; I still opens it anywhere.
- **Helicopter** – buy it in the shop (Vehicles), call it with V and get in with F. The rotor spins up in a few seconds; Space climbs, Shift descends and with neither it holds its height. W and S fly forward and back, A and D turn. Get out in the air and it falls.
- **Light aircraft** – buy it in the shop (Vehicles), call it with V on a long straight road such as Beacon Street
  and get in with F. Hold W for full power, press Space to lift off past about 100 km/h, A/D bank and turn, Space pulls
  up and Shift pushes the nose down. The altitude shows where the ammo count usually is.

You start where Ivaan's version starts: Beacon Street at Coolidge Corner, by the S.S. Pierce Building.

## Run it

```
npm install
npm run dev        # game at http://localhost:8080
npm run server     # optional multiplayer server on ws://localhost:8787
npm test
npm run build      # static site in dist/
```

Without a server the game runs in single-player. See `docs/ARCHITECTURE.md` and `docs/DATA.md`,
`public/models/CREDITS.md` for downloaded models, and `public/textures/README.md` to add photo textures.

play here
https://grand-theft-brookline.lovable.app
