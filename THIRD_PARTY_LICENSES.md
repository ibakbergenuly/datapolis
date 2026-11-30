# Third-party licences

| Package | Version | Licence | Use |
| --- | --- | --- | --- |
| three | 0.186.1 | MIT | Rendering, bundled into game.js |
| @dimforge/rapier3d-compat | 0.20.0 | Apache-2.0 | Physics, bundled into game.js |
| meshoptimizer decoder (via three/examples) | 0.186.1 | MIT | Decodes the compressed character geometry, bundled into game.js |
| Barlow Condensed, Public Sans, JetBrains Mono | Google Fonts | SIL Open Font License 1.1 | Loaded from fonts.googleapis.com |

## Assets

| Asset | Author | Licence | Use |
| --- | --- | --- | --- |
| Universal Base Characters (Standard, free) | Quaternius, quaternius.com | CC0 1.0 (public domain) | Man and woman models, six hairstyles, eyebrows, eyes, textures: `public/people.glb` |
| Universal Animation Library (Standard, free) | Quaternius, quaternius.com | CC0 1.0 (public domain) | Animation clips in `public/people.glb` |
| City Kit (Commercial) | Kenney, kenney.nl | CC0 1.0 (public domain) | Buildings: `public/citykit.glb` |
| City Kit (Suburban), City Kit (Industrial), City Kit (Roads) | Kenney, kenney.nl | CC0 1.0 (public domain) | Source files in `assets-src/city/`; built into `public/suburban.glb`, `industrial.glb` and `roadkit.glb` (Westbrook houses, Harbour Works, street props) |
| Nature Kit | Kenney, kenney.nl | CC0 1.0 (public domain) | Source files in `assets-src/nature/`; 23 trees and plants are built into `public/nature.glb` by `scripts/build-nature-kit.mjs` (street and park trees) |
| Essentials Series (selected sounds) | NOX Sound | CC0 1.0 (public domain), per the series README | Source files in `assets-src/audio/Datapolis_Sounds_NOX.zip`; not yet used in the game |
| Digital Audio | Kenney, kenney.nl | CC0 1.0 (public domain) | Source files in `assets-src/audio/Kenney_Digital_Audio.zip`; not yet used in the game |
| Furniture Kit | Kenney, kenney.nl | CC0 1.0 (public domain) | Bureau office and café terraces: `public/furniture.glb` |
| Mixamo characters: case citizens (Ch07, Ch17, Ch22) and player characters (Kate, the doctor, two students); Mixamo work and meeting animations | Adobe Mixamo | Mixamo terms: royalty-free for use in a game or other project; not to be redistributed as standalone files | Case citizens `public/citizens.glb` and player characters `public/characters/*.glb`, and animations `public/workanims.glb`, shipped only inside the game build and kept out of the public repository; the portraits in `public/portraits/` are renders from the game |
| Fifteen vehicle models: saloon, sports car, SUV, taxi, police car, pickup, ambulance, school bus, city bus, fire engine, minivan, estate car, coupé, double-decker bus, lorry | Mint, mint.gg (free 3D models, cars category) | CC0 1.0 (public domain): commercial use, modification and redistribution allowed, no attribution required. Generic designs, not replicas of real brands | Source files in `assets-src/vehicles/`; built into `public/vehicles.glb` by `scripts/build-vehicles.mjs` |

CC0 needs no attribution; the credit is given anyway.

Development only: vite (MIT), typescript (Apache-2.0), @types/three (MIT), @gltf-transform/core, functions, extensions (MIT), meshoptimizer (MIT), sharp (Apache-2.0).

No code or assets were copied from the reference projects (3merillon/React-Three-Fiber-Character-Controller, iwolski99/ThreeJS-Game-Template, prnthh/react-three-game-starter). Their patterns informed the design; all code here was written for Datapolis. Apart from the assets listed above, every texture, model, sound and dataset is generated in code.
