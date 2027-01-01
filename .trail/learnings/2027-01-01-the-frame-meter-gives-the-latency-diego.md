---
title: "The frame meter gives the latency of each frame and its means over one and five seconds, and only says something while the map moves"
author: Diego
date: 2027-01-01
branch: feat/frame-meter
cost: { minutes: 6, tokens: 98501 }
id: l-32ff5278
scope: repo
status: active
src: agent
touches:
  - CLAUDE.md
  - DEVELOPMENT.md
  - README.md
  - build.js
  - docs/estudio-seguridad-kite-local.md
  - docs/img/capturas.json
  - docs/img/propiedades-fuentes.png
  - docs/img/vista-3d-edificios-tejados.png
  - docs/manual-usuario-kite-local.md
  - docs/pendientes-y-propuestas-kite-local.md
---

## Decided
- The user asked for a graph with the latency of each frame and two smoothed values («5 and 10, for example; use the usual ones»), behind an advanced preference, off. The means are over 1 s and 5 s, the usual ones of a frame counter.
- It measures the time between two animation frames, in 2D and 3D alike, so it includes the graphics card.
- FPS comes from the mean latency; averaging the FPS of each frame hides the slow ones.

In the code: `src/js/84-frame-meter.js`, `FRAME_METER` in `src/js/04-tunables.js` (the first setting that is on or off, `bool: true`).

## Tried and ruled out
- Means over 5 and 10 frames: almost the same line as the instant one, a sixth of a second at 60 FPS.
- The top left corner of the map itself: it covered the toolbar; only the figure of the manual showed it.

## Watch out
- With the map still, nothing is drawn and it says 60 FPS whatever is on screen. And it never goes below the latency of the screen: two options that both reach 60 FPS look the same.
