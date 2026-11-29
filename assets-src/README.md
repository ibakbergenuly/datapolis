# Source assets

The original files the game's web assets are built from, stored as ordinary files (each is under GitHub's 100 MB limit).

| Folder | What | Licence | Built into |
| --- | --- | --- | --- |
| `characters/` | Quaternius Universal Base Characters (Standard), the parts the build uses: bodies (glTF for Godot/UE) and textures, and the head-bone-rigged hairstyles. The Unity and "origin at 0" copies are left out to stay under the size limit | CC0 | `public/people.glb`: unzip both into one folder, then `node scripts/build-people.mjs "<folder>/Universal Base Characters[Standard]"` |
| `animations/` | Quaternius Universal Animation Library (Standard): 43 animations on the same 65-bone rig as the characters | CC0 | `public/people.glb`: pass `UAL1_Standard.glb` as the second argument to `scripts/build-people.mjs` |
| `city/` | Kenney City Kit (Commercial): 26 buildings as OBJ/MTL | CC0 | `public/citykit.glb` via `node scripts/build-city-kit.mjs <unzipped folder>` |
| `city/` | Kenney City Kit (Suburban): 40 houses, fences, driveways and trees (GLB, FBX, OBJ) | CC0 | Not built into the game yet. Planned for Westbrook (Phase 1 of the plan) |
| `city/` | Kenney City Kit (Industrial): 37 factories, warehouses, chimneys and tanks (GLB, FBX, OBJ) | CC0 | Not built into the game yet. Planned for the Industrial district (Phase 3) |
| `city/` | Kenney City Kit (Roads): 95 road, junction, bridge, light and sign pieces (GLB, FBX, OBJ) | CC0 | Not built into the game yet. Planned for bridges and bus stops (Phases 1 and 3) |
| `nature/` | Kenney Nature Kit: 329 trees, plants, rocks, flowers, paths and camping props (GLB, FBX, OBJ) | CC0 | 23 trees and plants built into `public/nature.glb` (`node scripts/build-nature-kit.mjs "<kit>/Models/GLTF format"`); street and park trees use five tree species |
| `audio/` | `Datapolis_Sounds_NOX.zip`: 20 WAV files picked from NOX Sound's Essentials Series. Ambience loops (birds, rain, river, neon hum, car drive), car door, horn and button sounds, a wooden door, footsteps on rock, grass and wood. Plus the series README. The zip was made on Windows, so its paths use backslashes (`footsteps\...`); unzip with a tool that handles them, or convert | CC0 (stated in the README PDF) | Not built into the game yet. Planned for Phase 7 (audio); convert to OGG or MP3 before shipping |
| `audio/` | `Kenney_Digital_Audio.zip`: 63 OGG sci-fi and interface sounds (zaps, tones, power-ups, beeps) | CC0 | Not built into the game yet. Candidates for interface and reward sounds |
| `furniture/` | Kenney Furniture Kit: 140 models | CC0 | `public/furniture.glb` via `node scripts/build-furniture.mjs "<unzipped>/Models/GLTF format"` |
| `vehicles/` | Ten vehicle models | Supplied by the project owner, terms not recorded | `public/vehicles.glb` via `scripts/build-vehicles.mjs assets-src/vehicles` |

## Mixamo work animations (not stored here)

The office and plaza use Mixamo animations: Typing, Sitting Talking, Talking, Arguing, Talking On Phone, Clapping, Pointing, Shaking Hands and a water-cooler idle, downloaded as FBX without skin. Like the citizens, they stay out of the public repository. To rebuild, convert the FBX files to one `.glb` with `scripts/dev/fbxanims2glb.py`, then run `node scripts/build-workanims.mjs <that.glb>`.

## Mixamo citizens (not stored here)

Three Mixamo characters (Ch07, Ch17, Ch22, downloaded as FBX with skin) play three case citizens. Adobe's terms allow them inside the game but not as standalone files in a public repository, so neither the FBX files nor `public/citizens.glb` are committed. To rebuild:

1. Put the FBX files under `scratch-view/fbx/` and serve the repo root: `python3 -m http.server 8799`.
2. Convert them: `python3 scripts/dev/fbx2glb.py <out> Ch22=/scratch-view/fbx/character.fbx Ch07=/scratch-view/fbx/character_1_.fbx Ch17=/scratch-view/fbx/character_2_.fbx`.
3. Build: `node scripts/build-citizens.mjs <out>/Ch07.glb <out>/Ch17.glb <out>/Ch22.glb`.

Without the file the game uses the standard characters for every citizen.

Player characters (Kate, the doctor, two students) are built the same way, one file each:
`node scripts/build-citizens.mjs --each public/characters <out>/kate.glb <out>/doctor.glb <out>/girl_student.glb <out>/black_student.glb`.
Their portraits for the picker are rendered by the game: stage it (`./test/stage.sh`, serve `test/www` on 8765) and run `python3 scripts/dev/portraits.py`.
