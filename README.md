# Datapolis

A 3D city adventure where you learn data science by solving citizens' problems with real analysis: Bayes' rule, Bayesian updating, the bootstrap, regression and gradient descent, model validation, and clustering.

## Run

```bash
npm install
npm run dev        # local dev server
npm run build      # builds dist/game.js and packages artifact/ (index.html + game.js)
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
| `src/page/` | Page markup and styles |
| `archive/datapolis-v1.html` | The original single-file prototype |

The mission and UI layer talks to the 3D world only through `World` in `src/world/index.ts`.

## Controls

WASD to walk, Shift to run, Space to jump, drag to look, E to talk, M for the map, J for the journal, F3 for the performance overlay.

See `CHANGES.md` for the v0.2 engine rebuild and `THIRD_PARTY_LICENSES.md` for dependencies.
