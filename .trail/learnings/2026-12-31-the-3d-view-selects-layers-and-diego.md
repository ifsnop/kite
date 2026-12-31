---
title: "The 3D view selects layers and changes base maps with the 2D map's own panel, but still edits no geometry"
author: Diego
date: 2026-12-31
branch: feat/view3d-select
cost: { minutes: 41, tokens: 686056 }
id: l-49a87a3d
scope: repo
status: active
src: agent
touches:
  - tests/browser/track-hours.mjs
  - CLAUDE.md
  - DEVELOPMENT.md
  - README.md
  - docs/estudio-seguridad-kite-local.md
  - docs/img/capturas.json
  - docs/img/propiedades-fuentes.png
  - docs/img/vista-3d-edificios-catastro.png
  - docs/img/vista-3d-edificios.png
  - docs/img/vista-3d-estrellas.png
---

## Decided
- With the user: a click in the 3D view selects the row and highlights the layer (a list when several overlap), the right button offers only going to the row, attributes and properties, and base maps are changed without leaving. Drawing, measuring and moving points stay in 2D.
- The base-map list is not a second list: the same element of the 2D map moves into the 3D view while it is open and goes back on leaving. One state, one place for user layers, catalogues and saving.
- What is drawn leads to its row through a number per row, filled in only when the 3D view asks for the tree; an ordinary save pays nothing.
- The highlight follows the tree's selection, whoever made it, except for the layers in the open properties dialog: the mark would hide the colour being chosen.
- Supr deletes the selected layer with the focus in the 3D view too, because it does so on the 2D map (Ctrl+Z brings it back).
- In the code: `81-view3d-select.js`, `View3dBasesControl` and `view3dBasesSync` in `72-view3d.js`, `serializeTree(origins)` in `32-geojson.js`.

## Tried and ruled out
- Finding the row by its name: repeated names are common. By the identity of its geometry: a pasted copy may share it.
- A new number for each refresh of the scene: the geometries on the ground are swapped in a worker, so a click in between could select another layer.
- The blink of the 2D menu: it switches the 2D layer, which is not seen in 3D.

## Watch out
- deck.gl's multiple pick counts pieces (face, walls, edges), not layers: ask for more depth than layers expected and remove repeats.
- In software WebGL the first hit test after a camera move waits for the frame, seconds with a big window: the browser suite uses a small one on purpose.
- Every layer that lies on the terrain must come before the circles in the style: the highlight line after the points made each frame four times slower, even with nothing selected. No test failed by itself; comparing the frame time with main showed it.
- The list of a click has to wait for a possible double click, or the second click lands on it.
- With a small window the open base-map list covers the middle of the view: a test that clicks «outside» has to click far to the left.
