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
| Ten vehicle models (saloon, sports car, SUV, taxi, police car, pickup, ambulance, school bus, city bus, fire engine) | Supplied by the project owner | Not recorded. Confirm the terms of the tool or source they came from before selling the game | `public/vehicles.glb` |

CC0 needs no attribution; the credit is given anyway.

Development only: vite (MIT), typescript (Apache-2.0), @types/three (MIT), @gltf-transform/core, functions, extensions (MIT), meshoptimizer (MIT), sharp (Apache-2.0).

No code or assets were copied from the reference projects (3merillon/React-Three-Fiber-Character-Controller, iwolski99/ThreeJS-Game-Template, prnthh/react-three-game-starter). Their patterns informed the design; all code here was written for Datapolis. Apart from the Quaternius characters and the vehicle models above, every texture, model, sound and dataset is generated in code.
