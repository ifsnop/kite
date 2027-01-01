---
title: "Performance is compared with a test that makes the same minute of 3D flight over Madrid, and the frame meter's means are over 5 and 15 seconds"
author: Diego
date: 2027-01-01
branch: feat/performance-test
cost: { minutes: 39, tokens: 571705 }
id: l-3c138ba2
scope: repo
status: active
replaces: l-32ff5278
src: agent
touches:
  - DEVELOPMENT.md
  - README.md
  - build.js
  - docs/estudio-seguridad-kite-local.md
  - docs/img/capturas.json
  - docs/img/medidor-fotogramas.png
  - docs/manual-usuario-kite-local.md
  - kitelocal.html
  - kitelocal.min.html
  - src/index.html
---

## Decided
- The user could not make the same movement twice by hand, so the two options were never compared fairly. They asked for the meter to show the instant latency and its means over 5 and 15 seconds (they were 1 and 5), and for a box that runs a test: camera in Madrid, 60 seconds turning, then the average FPS.
- The box is an order and not a setting: it is never saved, comes unticked and acts on Accept, so options are changed and measured in one go. The runs of the session stay in a table with the options each one had.
- A first turn downloads everything along the same way; only the second part is measured. The camera goes by the clock, so a slow machine makes the same journey.
- The 3D view now keeps 32 blocks with photographed roofs instead of 20: turning on the spot needs up to 31, and they were asked for again at every turn.
- FPS is frames over time (or 1000 / mean latency), never the average of the FPS of each frame, which hides the slow ones.

In the code: `src/js/85-perf-test.js` (`PERF`, `perfStop`, `perfLate`), `FRAME_MEANS` in `src/js/84-frame-meter.js`, `ROOFS_KEEP` in `src/js/83-view3d-roofs.js`.

## Tried and ruled out
- A circle of 150 m at zoom 16.8 and 60 degrees: 26 blocks in a wide window but 53 in a narrow one, more than what is kept, so the second turn downloaded again. 80 m, zoom 17 and 50 degrees need 31 at most in five shapes of window.
- Waiting only at the corners of the route: the map tiles seen half way came while measuring.
- «Something is pending» to say that a run was spoilt: MapLibre reads again tiles that it already has, some in every frame, so it was always true. Each request is timed on its own.
- A `jumpTo` per frame: each one ends a movement and the buildings are worked out again.

## Watch out
- Two things at once on the machine more than double the frame time: close everything else while measuring.
- In a headless browser without a graphics card a frame takes 0.3 to 1 s: it says that the test works, nothing about which option is cheaper.
- The frame meter says 60 FPS with the map still, and neither goes above the refresh rate of the screen.
