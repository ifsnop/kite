---
title: "Volumetric clouds live in the sky behind the 3D map, and the loading line counts requests by kind so the slowest decides the time left"
author: Diego
date: 2026-12-31
branch: feat/view3d-clouds-progress
cost: { minutes: 52, tokens: 762231 }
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
- Altitude on export: the application reads an altitude without a mode as above sea level, but the KML standard reads it as clamped to the ground, so Google Earth flattened what was exported. It is now written as absolute, piece by piece, unless there is no altitude or it is all zeros. Decided when writing, never stored in the layer.
- Clouds: the user found them not fluid and asked for half as many. Done, and besides, only a third of the pixels are painted while the camera moves, all of them 150 ms after it stops. Side by side the difference hardly shows.

## Tried and ruled out
- One average pace for every request: a block of the Cadastre takes some fifty times as long as a tile, so it said one second with forty to go. Averaging since the start also failed: the first tiles come from the cache and dilute it.
- Enlarging the small cloud picture with a single sample: the dither showed as a saw edge. Four samples in the sky shader fix it.
- Blaming the clouds for a first 3D frame of 7 to 15 seconds without a graphics card: it is the same by night, it is the map library.
- Only halving the clouds: the same time per picture (58 to 55 ms), because each ray walks the same through blue sky.
- Skipping the blue in long steps and reusing texture reads: identical picture, no gain on average (32 to 31 ms). Pixels are worked out in groups that wait for the slowest one.
- Writing the mode into the layer when the points window is accepted: opening and accepting must not add what the file did not say, and it would miss GeoJSON, GPX and tracks.

## Watch out
- MapLibre fires no event for a tile that does not exist (404): without asking whether all tiles are loaded, the line stays for ever.
- In a shader with loops, sample textures with an explicit level: with implicit gradients Direct3D unrolls the loops and compiling takes seconds.
- A check that reads the sky right after changing its time must wait for the cloud program, which compiles without blocking.
- Not measured on a machine with a graphics card.
In the code: `src/js/82-view3d-clouds.js`, `src/js/76-view3d-sky.js`, `src/js/09-load-progress.js`; suites `tests/browser/view3d-clouds.mjs` and `tests/browser/load-progress.mjs`; pin the clouds with `view3dCloudWeather = cloudWeather(5)`.
- A KML that came without a mode and with altitudes also goes out as absolute, so Google Earth shows it differently from the original file.
- The two sea-floor modes are stored as one, so a clamped one comes out as relative.
- Fluidity was measured only with software drawing, never with a graphics card.
In the code: `kmlAltTags` in `src/js/35-export-formats.js`; `CLOUD_COVER`, `CLOUD_DRAFT` in `src/js/82-view3d-clouds.js`.
