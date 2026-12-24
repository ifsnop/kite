---
title: "To see more sky in the 3D view, shift the lens with camera padding instead of tilting further"
author: Diego
date: 2026-12-22
branch: main
cost: { minutes: 2, tokens: 97274 }
id: l-d8602ec3
scope: repo
status: active
src: agent
touches:
  - src/js/72-view3d.js
  - src/js/76-view3d-sky.js
---

## Decided
Nothing is implemented yet: this was proposed to the user on 2026-12-22, after a prototype, and is waiting for an answer. Tilting more is the wrong lever, because tilting also lowers the camera towards the ground and the top of the screen still reaches only some 16 degrees above the horizon. Padding the top of the camera moves the horizon down the screen with the camera staying high, and the terrain still renders correctly.

In the code: MapLibre `jumpTo({ padding: { top } })` in src/js/72-view3d.js; the sky in src/js/76-view3d-sky.js must apply the same shift (NDC y offset = -top / viewHeight) to the background shader, stars, constellation lines and the pointer pick. `setVerticalFieldOfView(60)` adds more sky: pitch 80 with top = 0.8 * height shows about 36 degrees.

Stars look like identical dots because every one is drawn at full brightness with a narrow size range and a saturating core. A first magnitude-graded try looked more natural but left faint stars too dim.

In the code: `skyStarLook` and `SKY_STAR_FRAG` in src/js/76-view3d-sky.js.

## Tried and ruled out
A higher maximum pitch: already ruled out, see the view3d rule.

## Watch out
The prototype had no layers loaded: deck.gl drawing, pointer picking and the zoom/rotate pivot under padding are unverified. Lens shift does not reach the zenith; that would need a sky-only mode that hides the terrain.
