---
title: "Volumetric clouds live in the sky behind the 3D map, and the loading line counts requests by kind so the slowest decides the time left"
author: Diego
date: 2026-12-31
branch: feat/view3d-clouds-progress
cost: { minutes: 35, tokens: 459127 }
id: l-dd7a7654
scope: repo
status: active
src: agent
touches:
  - README.md
  - docs/estudio-seguridad-kite-local.md
  - docs/img/capturas.json
  - docs/img/propiedades-fuentes.png
  - docs/manual-usuario-kite-local.md
  - kitelocal.html
  - kitelocal.min.html
  - src/index.html
  - src/js/04-i18n-en.js
  - src/js/10-map.js
---

## Decided
The user asked for volumetric clouds by day, new ones each session, and a thin light-green line with requests answered out of requests needed plus the time left.
- Clouds are painted in the sky, behind the map, never between the camera and the ground: the tool is for looking at the data, and a layer over the terrain would cover it at the tilt the view opens with. The price is that they are only seen with the horizon in the picture; at the default tilt nothing is painted.
- One random seed per page gives shape, amount and wind; tests and manual figures pin it.
- The line works in the 2D map too, since base map tiles are as slow there.
- Time left is estimated per kind of request (tile, terrain, block of buildings) with the pace of the last ten answers, and the slowest kind decides.

## Tried and ruled out
- One average pace for every request: a block of the Cadastre takes some fifty times as long as a tile, so it said one second with forty to go. Averaging since the start also failed: the first tiles come from the cache and dilute it.
- Enlarging the small cloud picture with a single sample: the dither showed as a saw edge. Four samples in the sky shader fix it.
- Blaming the clouds for a first 3D frame of 7 to 15 seconds without a graphics card: it is the same by night, it is the map library.

## Watch out
- MapLibre fires no event for a tile that does not exist (404): without asking whether all tiles are loaded, the line stays for ever.
- In a shader with loops, sample textures with an explicit level: with implicit gradients Direct3D unrolls the loops and compiling takes seconds.
- A check that reads the sky right after changing its time must wait for the cloud program, which compiles without blocking.
- Not measured on a machine with a graphics card.
In the code: `src/js/82-view3d-clouds.js`, `src/js/76-view3d-sky.js`, `src/js/09-load-progress.js`; suites `tests/browser/view3d-clouds.mjs` and `tests/browser/load-progress.mjs`; pin the clouds with `view3dCloudWeather = cloudWeather(5)`.
