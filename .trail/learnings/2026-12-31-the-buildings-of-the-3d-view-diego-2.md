---
title: "The buildings of the 3D view come from OpenStreetMap by default, and from the Spanish Cadastre when it is chosen"
author: Diego
date: 2026-12-31
branch: feat/view3d-buildings
cost: { minutes: 22, tokens: 277779 }
id: l-7a6a53cc
scope: repo
status: active
replaces: l-3a79628e
src: agent
touches:
  - src/js/80-view3d-buildings.js
  - src/js/72-view3d.js
  - src/js/32-geojson.js
  - tests/browser/view3d-buildings.mjs
---

## Decided
The user wanted both sources to choose from in the settings, with OpenStreetMap on from the start. It comes from OpenFreeMap's vector tiles: no key, no quota, 2-4 s for central Madrid. «None» is saved as such and is not the default.
The Cadastre stays as the detailed choice for Spain: its live service, block by block, floors x 3 m. Every height is written as approximate.
In the code: `src/js/80-view3d-buildings.js`, `BUILDING_SOURCES`, `BUILDING_SOURCE_DEFAULT`.

## Tried and ruled out
- Overpass for OpenStreetMap: a community service with quotas, not a place to send every user by default.
- The Cadastre's download files: no cross-origin permission, and Madrid alone is 117 MB.
- MapLibre's `promoteId` with `updateData` (5.24.1): joined updates lose it and whole blocks vanish without an error. Each feature has its own `id`.
- MapLibre's `queryRenderedFeatures` for the pointer: it ignores the terrain for extrusions and names a building over an empty square. We use a ray of our own.
- Saying «get closer» for the default source too: the notice was always there for anyone looking at an airspace from far away.

## Watch out
- In those tiles a height of 5 m means that nobody has written one; the label says so.
- A tile joins all the buildings of one height in a single feature. Take them apart before asking for the ground under each.
- Six tiles of Madrid are 29,000 buildings: read one tile per task, or the first move of the mouse stops the page.
- Any other test that opens the 3D view has to set the source to none, or it goes out to the network.
- The Cadastre answers "no records" as an error with HTTP 200 for the sea, the Basque Country and Navarre: an empty block, not a failure.
