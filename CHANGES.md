# Datapolis v0.2: engine rebuild

28 Nov 2026. This release follows option C from the engine decision doc: the content and mission layers are kept, and only the engine layer behind the `World` interface is rebuilt.

## Audit of v0.1 (before)

| Area | v0.1 |
| --- | --- |
| Engine | three.js r128 global script from cdnjs, one 193 KB HTML file, no build step |
| Rendering | Lambert materials, one directional shadow, no tone mapping or environment light |
| Movement | Hand-written push-out from about 400 boxes; no slopes, steps or jumping |
| Camera | Orbit that snapped to the player; ray clamp against walls |
| Characters | Cylinders and spheres with procedural leg swing |
| City | Instanced boxes with one window texture; flat road strips |
| Performance | About 66 draw calls, 19,000 triangles |

## What changed

### Phase 0: foundation

- Vite 8.1.7, TypeScript 5.9.3, three.js 0.186.1 and Rapier 0.20.0, all pinned.
- `engine.js`, `cases.js` and `uikit.js` moved across with only import and export lines added; the case content and scoring are unchanged.
- `scripts/package-artifact.mjs` packages the build as a Claude artifact: `index.html` plus `game.js`.

### Phase 1: movement

- Rapier kinematic character controller (capsule) with step climbing, ground snapping, 45° slope limit and jumping (Space).
- Fixed 60 Hz simulation with interpolated rendering.
- Third-person camera rig with damped follow and sphere-cast collision. It pulls in fast at walls and eases back out.
- City colliders are generated from the same layout data the minimap uses.

### Phase 2: look

- sRGB output, ACES tone mapping, a physical sky with environment lighting regenerated as the sun moves, and stars at night.
- The shadow camera follows the player and snaps to whole shadow texels so edges do not shimmer.
- PBR materials with procedural textures for brick, stucco, office, glass curtain wall, stone, shopfronts, asphalt, paving, roof gravel, roof tiles and water normals. Nothing is downloaded.
- Building archetypes:
  - downtown towers with setbacks
  - mid-rise blocks with shopfronts, awnings and 32 invented shop signs
  - terraces with gable roofs, chimneys and front doors
  - stone civic buildings
- Streets have raised pavements with kerbs, lane and centre markings, zebra crossings and stop lines at every junction, and traffic lights on a cycle.
- Street furniture includes lamps with warm light pools at night, benches, bins, bollards and hydrants, plus trees with three-lobed crowns.
- Landmarks:
  - Bureau HQ glass tower
  - a data sculpture whose bars show each district's health
  - Harbour Savings bank with columns
  - a quay arcade, and a pier with a lighthouse whose beam turns at night
  - a courthouse with a pediment
  - construction gates with tower cranes for the boroughs still to come
- City geometry is merged per material into a 3×3 grid of chunks, so off-screen chunks are culled. Ground layers are merged city-wide.

### Phase 3: people

- Code-built 13-bone skinned humanoids with varied skin tones, hair styles, builds, clothing, skirts and jackets.
- Idle, walk, run, talk and wave clips, crossfaded through `AnimationMixer`.
- Citizens turn and look at you, and wave the first time you approach. They gesture while you are in their case file.
- Pedestrians walk the pavements and step aside for you. Bank customers queue, and pairs chat in the squares.
- Cars drive on the left and stop for you. They are instanced.
- Distant characters animate less often, and only characters within 26 m cast shadows.

### Phase 4: feel

- Talking: press E (or Talk) and the camera moves into an over-the-shoulder conversation shot before the case file opens.
- Case closed: the camera circles the district, confetti flies, a "Case Closed" stamp shows your stars, and the change to the city appears while you watch.
- Navigation: a yellow beam over the next citizen, an objective marker that clamps to the screen edge, and nameplates over nearby citizens.
- Doors open as you approach at Bureau HQ, the bank, the arcade and the courthouse.
- Twelve collectible Data Cards, each a dated moment in the history of statistics. They have a new Journal tab.
- Procedural audio: city hum, birds by day, crickets by night, water near the quay, footsteps, and cues for doors, notifications, collecting and closing a case. There is a mute button and a volume control.
- HUD:
  - restyled with a rank progress bar
  - a heading-up circular minimap showing building footprints, an objective ring and nearby cards
  - a case tracker card and animated notifications
  - a performance overlay (F3)
- Graphics presets: High, Medium and Low.

## Performance (measured headless with a software renderer)

| View | Quality | Draw calls | Triangles | CPU per frame |
| --- | --- | --- | --- | --- |
| Widest street view, Chance Market | High | 153 | 192k | 2.8 ms |
| Cluster Cove towards plaza | High | 134 | 178k | 2.1 ms |
| Bayes Bay quay | High | 83 | 130k | 1.8 ms |
| Same view | Low | 51 | 74k | 1.6 ms |

The worst High view is 3 calls over the 150 target. Medium cuts the crowd to 12 and halves the shadow map, and Low turns shadows off. Frame rate was not measurable here because the tests run on a CPU renderer; it needs checking on a real integrated GPU.

## Checks run

- All six cases play through to the debrief, including talking with E, with no console errors other than blocked web fonts in the sandbox.
- The page boots in the Claude artifact viewer, and Rapier's WebAssembly runs there.
- The phone layout has no horizontal scroll at 390 px.

## Known limits

- Characters are built in code. A Quaternius CC0 GLB can replace `buildBody` without changing the state machine.
- Interiors are lit facades behind opening doors, not walkable rooms.
- The bundle is 3.7 MB, mostly Rapier's embedded WebAssembly.
