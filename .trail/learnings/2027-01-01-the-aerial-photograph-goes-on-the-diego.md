---
title: "The aerial photograph goes on the roofs of the Cadastre's buildings at the very height of each building, up to ten floors, and off to begin with"
author: Diego
date: 2027-01-01
branch: feat/view3d-pnoa-roofs
cost: { minutes: 50, tokens: 386715 }
id: l-f77e2f61
scope: repo
status: active
src: agent
touches:
  - DEVELOPMENT.md
  - README.md
  - docs/estudio-seguridad-kite-local.md
  - docs/img/capturas.json
  - docs/img/propiedades-fuentes.png
  - docs/img/vista-3d-edificios-antiguedad.png
  - docs/img/vista-3d-edificios-uso.png
  - docs/manual-usuario-kite-local.md
  - docs/pendientes-y-propuestas-kite-local.md
  - docs/plan-real-roofs/PLAN.md
---

## Decided
- The user asked for the real roofs of Madrid before the IGN's 3D cities, so phase 3 of the plan was done before phase 2. The photograph is a setting, off to begin with, only for the Cadastre's buildings and up to 10 floors (a setting too), because in Madrid the photograph is not a true orthophoto and a tall roof appears displaced.
- deck.gl draws one flat layer per block with a small shader that looks up the photograph; the walls stay with MapLibre. Measured in the Puerta del Sol without a graphics card: +18 % per frame (the limit agreed was +30 %), 109 MB for 16 blocks.
- The roof goes at exactly the height where MapLibre ends the building, with a depth bias only for rounding.

In the code: `src/js/83-view3d-roofs.js`, `tests/view3droofs.js`, `tests/browser/view3d-roofs.mjs`, rule `.claude/rules/view3d.md`.

## Tried and ruled out
- Laying the roof some centimetres higher, so that it never sinks: fails because the plain colour shows along every edge.
- A small depth bias alone: with the relief at x3 half of the roofs were missing. The real causes were two differences of height between the libraries, below.
- Asking the ground with `queryTerrainElevation`: right, but a hundred times slower (5 s for 9,000 parts).
- Measuring the cost by taking the layers out and putting them back: it gave 9 % LESS with roofs, because they were not drawn again at once. Hide them with `visible`, and check that pixels are painted.

## Watch out
- MapLibre's `getElevationForLngLatZoom` reads the terrain one level UNDER the zoom it is given: asked for the last level, heights were up to 0.8 m off in Madrid and roofs floated or sank. Ask for the last level plus one.
- deck.gl turns metres into its units with the latitude of each point and MapLibre with that of the centre of the view: centimetres at 2,000 m, enough to lose a roof.
- A flat test terrain hides both faults. The browser suite gives another height to the coarser tiles, and looks at the relief x3.
- luma.gl reads a uniform block line by line: two uniforms in one line and it refuses the layer.
- The rows of the PNOA tiles are counted from the bottom, and a wrong row answers 200 with a blank image.
