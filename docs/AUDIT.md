# Datapolis technical audit (v0.8)

Audit of `main` at `24668f8` (v0.8), done before the visual-foundation work. Measurements were taken
with `test/perf.py` (added with this audit) in headless Chromium on SwiftShader, a software renderer:
draw calls and triangles are exact, CPU times are only comparable with each other.

## 1. Architecture

| Layer | Files | Notes |
| --- | --- | --- |
| Build | `vite.config.ts`, `scripts/package-artifact.mjs` | Vite library build to one ES module (`dist/game.js`, 4.1 MB unminified-size). GLB assets are base64-wrapped as `*.glb.js` because the artifact host cannot serve `.glb`. |
| Entry | `src/main.ts` | `World.prepare().then(boot)`. |
| 3D engine | `src/world/*.ts` (3,300 lines, strict TypeScript) | Vanilla three.js 0.186 + Rapier 0.20. Not React / React Three Fiber; there is no Zustand store. |
| Engine boundary | `src/world/index.ts` (`World`) | The only object the game layer touches: `init`, `teleport`, `focusTalk`, `celebrate`, `applyConsequence`, `setQuality`, driving, doors, character swap, debug helpers. |
| Game / UI layer | `src/legacy/*.js` (1,400 lines) | Case flow, scoring, journal, minimap, HUD, saves (`app.js`); case data (`cases.js`); maths (`engine.js`); widgets and charts (`uikit.js`). |
| Tests | `test/play.py`, `test/run.sh`, `test/stage.sh` | One headless Playwright run that plays all six cases. |

The engine/game split is sound and should be kept: new systems (missions, progression, mini-games)
belong in the game layer and talk to the engine through `World`.

## 2. Playable content

- **Six cases**, in order: The Bank Alert (Bayes' rule), claw machine (Bayesian updating), Bootstrap Bazaar
  (bootstrap), Rent by the River (regression, gradient descent, validation), camera case, docks (clustering, DBSCAN).
  Each has brief, frame, explore, decide and debrief steps with scoring, hints and a written justification.
- **12 Data Cards** (collectibles), a codex, a daily streak and an "Analyst Pass" preview in the journal.
- **Character picker** with eight characters. Only Alex is built from public assets; the other seven are
  Mixamo models that are not in the public repository (see section 9).
- **Driving**: ten vehicle models, drivable parked cars, rail-based traffic.
- **Bureau office**: a walkable interior with furniture and working NPCs, but no gameplay yet.
- v0.8 districts (Westbrook, City Hospital, Westfield Park, University Quarter, Northgate) are walkable scenery
  with no cases or cards.

## 3. Visual quality (see the baseline screenshots in the PR)

What is good: physical sky, PMREM sky lighting, ACES tone mapping, day/night cycle with lamp pools and lit
windows, procedural facades with window emissive maps, Kenney buildings tinted per lot, consistent low-poly style.

Limitations observed:
- **Daytime is washed out**: exposure, fog and very light pavements leave the frame low in contrast; trees and
  paving read as pastel. Low (no environment map) is flatter still.
- **Night is too dark** away from lamps; facades and streets lose their shape.
- Pavements, plazas and lots are all near-white, so streets lack hierarchy (kerb, footway, road).
- The sun shadow only covers 72 m around the player (fine for a third-person camera).
- Trees are three flat-shaded icospheres; no grass detail, no wet/dirty road variation.

## 4. City

`src/world/layout.ts` is the single source of truth (districts, road grid, neighbourhoods, landmarks, card
and citizen positions); the minimap draws from it, so map and world agree. `city.ts` builds roads, pavements,
markings, crossings, buildings (code-built facades or Kenney kit), landmarks, furniture and doors into
material x 74 m chunk batches. Street props are instanced.

## 5. Characters, NPCs, vehicles

- Player and named citizens: Quaternius Universal Base Characters (CC0) with code-built clothes, retargeted
  clips; optional Mixamo characters for citizens and player choices.
- Crowd: one shared instanced mesh per body type with baked vertex-animation textures (walk, idle, talk, sit,
  type, sitTalk, phone). Walkers, queues, bench sitters and café guests are all slots in it.
- Vehicles: one instanced mesh per kind (`Fleet`), traffic on fixed rails, drivable cars with Rapier character
  control. Wheels are part of the model and do not turn.

## 6. Performance baseline (1280x720, Chance Market street view, `test/perf.py`)

| Quality | Draw calls | Triangles (incl. shadow pass) | Programs |
| --- | ---: | ---: | ---: |
| High | 167 | 1.91 M | 45 |
| Medium | 168 | 1.70 M | 45 |
| Low | 112 | 0.72 M | 32 |

The README's "192k triangles" figure is out of date since v0.5 (real characters) and v0.8 (bigger city).
Colour-pass triangles by source, High, same view (`World.debugTris()`):

| Source | Triangles | Why |
| --- | ---: | --- |
| Crowd (77 slots x ~6.5k) | 505k | Every slot is drawn; hidden members are scaled to zero but still run the vertex shader. |
| Vehicles (all instances) | ~200k | `frustumCulled = false`, every car in the city is drawn. |
| Street props, trees | 144k | Instanced citywide with `frustumCulled = false`. |
| Kenney buildings | ~95k | Six citywide merged meshes, so they are never culled and all cast shadows. |
| Everything else | ~25k | Chunked city batches (already culled per chunk). |

Bottlenecks, in order: (1) vertex work on instances that are off screen or far away, about 85% of all
triangles; (2) the shadow pass draws the same set again; (3) Medium differs from High only in shadow-map size
and pixel ratio, so it saves little. CPU per frame is low (1.5-2 ms after warm-up), so the GPU vertex load
is what an integrated-graphics laptop will feel.

## 7. Reusable systems

`World` boundary, `layout.ts`, `ChunkedBatches`/`Batch`/`mergeParts`, procedural textures (`textures.ts`),
`KitCity`, the crowd VAT system, `Fleet`/`Car`, `CameraRig` scripted shots, Rapier `Physics`, procedural audio,
the `Progress` save repository, `Plot` charts and the case step framework in `cases.js`.

## 8. Missing systems

- Gameplay in the office and the v0.8 districts; a mission/quest model beyond the six linear cases.
- XP, skills and achievements on top of the existing save (the save already has cases, codex, streak, finds).
- Instance culling and draw-distance control (section 6), level of detail for buildings.
- Weather, ambient soundscape per district, accessibility options beyond reduced motion.
- Unit tests for the maths engine and save migration; a lint step; CI.

## 9. Problems found

| Problem | Impact | Status |
| --- | --- | --- |
| Without the Mixamo files (any public clone), the crowd baked the missing work clips and crashed on boot (`clipAction` of `undefined`). | Public build did not start | Fixed in this PR: missing clips fall back to built-in ones. |
| `test/stage.sh` copied the Mixamo files unconditionally, and `test/play.py` always picked Kate (a Mixamo model). | Tests could not run on a public clone | Fixed in this PR. |
| `test/play.py` read the rent plot position while the dossier was still sliding in (slow renderers). | Rent step failed on SwiftShader | Fixed in this PR: waits for the slide-in animation to finish. |
| Regression after these fixes (public clone, SwiftShader) | | All six cases complete: bank 100, claw 87, boot 95, rent 94, camera 96, docks 96; phone layout fits (390 px). Remaining console errors are 404s for the optional Mixamo files. |
| Vehicle model provenance unrecorded (`THIRD_PARTY_LICENSES.md`). | Blocks commercial release | Open: needs the source and licence of each model. |
| Seven of eight player characters need Mixamo files that are not in the repo. | Public build offers characters whose models are missing | Open: hide unavailable choices or replace with CC0 models. |
| README says interiors are facades; v0.7 added a walkable office. | Docs | Open. |

Asset licences: three.js (MIT), Rapier (Apache-2.0), Quaternius (CC0), Kenney (CC0), Google Fonts (OFL) are fine
for commercial use. Mixamo is allowed inside the game but not as standalone files. Vehicles: unknown.

## 10. New source assets (added to `assets-src/` after this audit started)

All CC0 and recorded in `THIRD_PARTY_LICENSES.md`; none are in the game yet.

| Pack | Useful contents | Planned use |
| --- | --- | --- |
| Kenney Nature Kit | 60+ trees (oak, detailed, fat, pine, plateau, each with dark and autumn variants), bushes, flowers, grass tufts, rocks, stone paths, stumps, logs | Replace the three-icosphere trees; planting in parks, the quad and verges (Phase 1) |
| Kenney City Kit (Suburban) | 21 houses (`building-type-a`..`u`), fences, driveways, paths, planters, two trees | Westbrook houses instead of tinted commercial blocks (Phase 1/2) |
| Kenney City Kit (Roads) | Road, junction, bridge, light and sign pieces | Bridges over the river, bus stops (Phase 2) |
| Kenney City Kit (Industrial) | Factories, warehouses, chimneys, tanks | An industry district (Phase 2) |
| NOX Sound selection | Ambience loops (birds, rain, river, neon hum, traffic), car door, horn, wooden door, footsteps on rock, grass and wood | Ambient sound and footsteps (Phase 7), converted to OGG |
| Kenney Digital Audio | 63 interface and reward sounds | UI and reward feedback (Phase 5/6) |

The suburban and nature kits use one shared colour-map texture per kit, so each kit can be one material and
instanced per model, like the existing street props.

## 11. Plan

Phases follow the project specification; sizes are for one reviewable PR each unless stated.

| Phase | Scope | Size | Main risk |
| --- | --- | --- | --- |
| 0 (this PR) | Audit, public-clone boot fix, test harness, `test/perf.py` | S | None |
| 1a Visual foundation: rendering | Instance culling and draw distance per preset (crowd, vehicles, props), chunked Kenney buildings, day/dusk/night light and colour balance, street material hierarchy, presets that differ meaningfully | M | Pop-in at the draw distance; must keep all six cases passing |
| 1b Visual foundation: assets | `nature.glb` and `suburban.glb` build scripts; Nature Kit trees, bushes and flowers on streets and in parks; suburban houses in Westbrook | M | Triangle budget of detailed trees; colliders for new props |
| 2 City expansion | Bridges, bus stops, industry district, more pedestrian routes | L | Layout changes must keep minimap and case positions in step (`layout.ts`) |
| 3 Characters and vehicles | Hide unavailable player choices or replace with CC0 models, vehicle provenance, junction-aware traffic, turning wheels | M | Licence answers depend on the owner |
| 4 Building interactions | Generalise the Bureau office into an interior system; university, bank, library interiors | L | Content design time |
| 5 Exploration | Side quests and mini-games in the v0.8 districts, more Data Cards | L | Content design time |
| 6 Progression | XP, skills, achievements derived from the existing save (no new save key; versioned migration) | M | Save compatibility |
| 7 Atmosphere | Weather, district soundscapes and footsteps from the new audio | M | Performance on integrated GPUs |
| 8 Release readiness | Unit tests for `engine.js`, lint, CI running `test/play.py` and `test/perf.py`, `THIRD_PARTY_ASSETS.md` | M | SwiftShader run time in CI |
