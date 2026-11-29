# Datapolis

A 3D city adventure where you learn data science by solving citizens' problems with real analysis: Bayes' rule, Bayesian updating, the bootstrap, regression and gradient descent, model validation, and clustering.

## Run

```bash
npm install
npm run dev        # local dev server
npm run build      # builds dist/game.js and packages artifact/ (index.html, game.js, people.glb.js, vehicles.glb.js)
npm run typecheck
```

Regression test (plays all six cases headlessly; needs Python Playwright):

```bash
./test/run.sh
```

## Layout

| Path | What it holds |
| --- | --- |
| `src/legacy/engine.js` | Maths engine (seeded data, Bayes, bootstrap, OLS and gradient descent, ridge, ROC, k-means, DBSCAN). Pure, no UI |
| `src/legacy/cases.js` | The six cases and concept cards, as data |
| `src/legacy/app.js`, `uikit.js` | Case flow, scoring, journal, minimap, HUD, saves |
| `src/legacy/finds.js` | Data Card texts |
| `src/world/` | Engine layer behind the `World` interface: rendering, city, Rapier physics, camera rig, characters, audio |
| `src/world/people.ts` | Character models: loading, clothes, retargeted animation, baked-animation crowd |
| `src/world/citykit.ts` | Kenney City Kit buildings: loading, placing, merged drawing, night windows |
| `src/world/furniture.ts` | Kenney Furniture Kit: the Bureau office interior and the plaza's café terraces |
| `src/world/mixamo.ts` | The case citizens with their own (Mixamo) models, animated from the animation library |
| `src/world/vehicle.ts` | Vehicle models, traffic and parked fleet (instanced), driving physics and handling |
| `public/people.glb` | Quaternius characters (CC0), compressed for the web by `scripts/build-people.mjs` |
| `public/citykit.glb` | Kenney City Kit buildings, converted by `scripts/build-city-kit.mjs` |
| `public/citizens.glb` | Three Mixamo citizens (not in the repository; see `assets-src/README.md`) |
| `public/workanims.glb` | Mixamo work and meeting animations: typing, sitting talk, phone, handshake, clapping (not in the repository) |
| `public/vehicles.glb` | Ten vehicle models, sized and compressed by `scripts/build-vehicles.mjs` |
| `src/page/` | Page markup and styles |
| `archive/datapolis-v1.html` | The original single-file prototype |

The mission and UI layer talks to the 3D world only through `World` in `src/world/index.ts`.

## Characters

People are the Quaternius *Universal Base Characters* (CC0): a man and a woman with six hairstyles. The game dresses them in code (tops, trousers or shorts, shoes, per-person colours and skin tones) and retargets its idle, walk, run, talk and wave animations onto their skeleton. Walkers, the bank queue and chatting pairs are drawn as a baked-animation crowd in four draw calls.

Players choose their character at the start (eight options, `PLAYER_CHOICES` in `src/world/mixamo.ts`); the chosen model loads on demand from `characters/`. People move with clips from the Quaternius *Universal Animation Library* (CC0): idle, walk, sprint, talking, sitting and driving. They are retargeted onto each character at load, along with Mixamo work and meeting animations (typing, sitting talk, phone calls, handshakes, clapping) from `public/workanims.glb`. Three case citizens use Mixamo characters instead (`src/world/mixamo.ts`).

To rebuild `public/people.glb` from the packs (both are in `assets-src/`; unzip them first):

```bash
node scripts/build-people.mjs "path/to/Universal Base Characters[Standard]" "path/to/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb"
```

If the model file is missing, the game falls back to its code-built characters.

## Vehicles

Ten vehicles are parked around the city: saloon, sports car, SUV, taxi, police car, pickup, ambulance, school bus, city bus and fire engine. Traffic uses the same models. To rebuild `public/vehicles.glb` from the source models (one `.glb` per vehicle, with the kind in the file name, such as `red-sports-car.glb`):

```bash
node scripts/build-vehicles.mjs path/to/folder-with-vehicle-glbs
```

If the file is missing, the game draws code-built cars instead.

## Controls

On foot: WASD to walk, Shift to run, Space to jump, drag to look, E to talk (or to go through the Bureau's door), F to get into a vehicle, M for the map, J for the journal, F3 for the performance overlay.

Driving: W/S or the arrow keys to accelerate and brake or reverse, A/D to steer, Space for the handbrake, H for the horn (the siren on emergency vehicles), F to get out.

Driving check (needs the test server from `./test/stage.sh` on port 8765): `python3 test/drive.py`.

See `CHANGES.md` for the engine rebuild, the character upgrade and the vehicles and `THIRD_PARTY_LICENSES.md` for dependencies.
