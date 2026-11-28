# Source assets

The original files the game's web assets are built from, stored as ordinary files (each is under GitHub's 100 MB limit).

| Folder | What | Licence | Built into |
| --- | --- | --- | --- |
| `characters/` | Quaternius Universal Base Characters (Standard), the parts the build uses: bodies (glTF for Godot/UE) and textures, and the head-bone-rigged hairstyles. The Unity and "origin at 0" copies are left out to stay under the size limit | CC0 | `public/people.glb`: unzip both into one folder, then `node scripts/build-people.mjs "<folder>/Universal Base Characters[Standard]"` |
| `animations/` | Quaternius Universal Animation Library (Standard): 43 animations on the same 65-bone rig as the characters | CC0 | not used yet |
| `city/` | Kenney City Kit (Commercial): 26 buildings as OBJ/MTL | CC0 | not used yet |
| `vehicles/` | Ten vehicle models | Supplied by the project owner, terms not recorded | `public/vehicles.glb` via `scripts/build-vehicles.mjs assets-src/vehicles` |
