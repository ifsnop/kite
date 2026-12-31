---
title: "The buildings of the 3D view come from the Cadastre's block-by-block service, off by default, with a height estimated from floors"
author: Diego
date: 2026-12-31
branch: feat/view3d-buildings
cost: { minutes: 1, tokens: 0 }
id: l-3a79628e
scope: repo
status: active
src: agent
touches:
  - src/js/72-view3d.js
  - src/js/65-cadastre.js
---

## Decided
The user asked for buildings with their heights in the 3D view, pointing at the INSPIRE download of the Spanish Cadastre, with a new setting under data sources. They come from the Cadastre's live service instead of that download, one block of some 230 m at a time, nearest first, three in flight and sixteen at most. Off until a source is chosen, because it is heavy traffic to a server that is not ours.
The Cadastre publishes floors, never metres above ground. The height is floors times 3 m (adjustable), and every place that shows it says it is approximate. 3 m is what the Cadastre itself counts for each floor under the ground.
In the code: `src/js/80-view3d-buildings.js`, `BUILDING_SOURCES`, `CFG.BUILDING_FLOOR_M`, service `wfsBU.aspx`.

## Tried and ruled out
- The download files: no cross-origin permission, so a page cannot read them, and the city of Madrid alone is 117 MB.
- One request for the whole view: 1 km² of central Madrid is 29 MB and took 80 s; asked in blocks the first ones are on screen in 6 s and the whole in 40.
- MapLibre's `promoteId` with `updateData`: version 5.24.1 drops it when it joins two updates still waiting, all the features end up with the same key and only one survives. Two blocks of sixteen vanished without any error. Each feature now carries its own `id`.
- MapLibre's `queryRenderedFeatures` for the name under the pointer: for extrusions it ignores the terrain, so in Madrid (650 m) it named a building while pointing at an empty square. The pointer is a ray of our own against the footprints (`buildingAtRay`).

## Watch out
- The service answers "no records" as an error document with HTTP 200 for the sea, the Basque Country and Navarre. It means an empty block, not a failure.
- A part of a building comes in every block it touches; it is drawn by the one that holds the centre of its box.
- Count what is drawn against what was downloaded when something is added to a MapLibre source: the lost blocks looked like a gap in the city, not like a fault.
