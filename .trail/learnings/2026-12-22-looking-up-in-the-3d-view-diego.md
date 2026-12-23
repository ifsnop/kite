---
title: "Looking up in the 3D view shifts and opens the lens past the end of the tilt, instead of tilting further"
author: Diego
date: 2026-12-22
branch: feat/view3d-look-up
cost: { minutes: 21, tokens: 276493 }
id: l-f9284ffe
scope: repo
status: active
replaces: l-d8602ec3
src: agent
touches:
  - src/js/72-view3d.js
  - src/js/76-view3d-sky.js
  - docs/img/vista-3d-estrellas.png
  - docs/img/vista-3d.png
  - fetch-stars.js
  - tools/capturas.mjs
---

## Decided
The user asked to see the sky without being stuck to the ground. Tilting orbits the centre, so it lowers the camera. The tilt now ends at 84 degrees instead of 88 (three times higher above the ground) and the same drag goes on by shifting the lens (top padding) and opening it from 36.87 to 55 degrees: about 36 degrees of sky, with some ground always in view. It is one reversible movement, so there is no new button or mode to learn. A drag that never reaches the end stays entirely MapLibre's.

Stars follow their magnitude in size and brightness with a floor, and only the some twenty brightest have a halo. All at full brightness gave equal dots; strict proportion left the faint ones invisible.

In the code: `view3dAim`, `view3dTilt`, `view3dSyncLens` in src/js/72-view3d.js; `skyLensShift`, `skyStarLook` in src/js/76-view3d-sky.js.
The user reported constellations lighting up that had nothing to do with the star. The drawing code was right; the data and the rule were not. The constellation now comes from the IAU limits, and its figure is drawn only when no other figure is nearer to the star. Otherwise the label names the constellation and nothing is drawn.

In the code: `placeInConstellations` in fetch-stars.js, `skyLightsFigure` in src/js/76-view3d-sky.js.
The user found the 3D compass unreadable when tilted. The compass now only turns, and a separate button under it shows the camera from the side with its degrees. A click on it looks straight down, which the compass used to do without saying so.

In the code: `View3dTiltControl` and `view3dGaze` in src/js/72-view3d.js.

## Tried and ruled out
- A higher maximum pitch: MapLibre treats anything past 89.25 as 89.25, and the camera ends at ground level.
- Making the lens a function of the pitch alone: the whole effect would fit in about a dozen pixels of drag.
- Animating the lens together with MapLibre's own easeTo: with terrain each frame restores the old field of view. The look comes down first, then the ease starts.
- Lighting only the stars that are part of the drawing: more than half of the stars would light nothing, even in the middle of their own figure.
- Trusting the constellation in the star lists: they keep historical names (the star once called 10 UMa lies in the Lynx).
MapLibre's `visualizePitch`: it shows the tilt by flattening the needle, so near the horizon it no longer points anywhere.

## Watch out
- deck.gl copies MapLibre's padding but not its field of view: the volumes come loose from the terrain unless it gets a view with the same `fovy`.
- `jumpTo` cancels the gesture under way, so the rest of that drag has to be handled by us.
- The browser suites run with reduced motion, so the animated path was only checked by hand.
- The zenith is out of reach this way; it would need a sky-only mode.
- The limits run along parallels and meridians: test them on the RA/Dec plane. With great-circle edges, Peacock falls outside Pavo.
- The limits file is slightly rounded, so a star within 0.2 degrees of a limit keeps its listed constellation (N Velorum).
Right after moving the camera MapLibre still answers that all tiles are loaded. A picture taken then has a black foreground: wait for a frame first (`settle3d` in tools/capturas.mjs).
