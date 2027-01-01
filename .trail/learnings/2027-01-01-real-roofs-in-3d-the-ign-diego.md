---
title: "Real roofs in 3D: the IGN already serves whole cities as 3D models, and the aerial photograph only fits the footprints where it is a true orthophoto"
author: Diego
date: 2027-01-01
branch: docs/plan-real-roofs
id: l-73d01f63
scope: repo
status: active
src: agent
touches:
  - docs/pendientes-y-propuestas-kite-local.md
---

## Decided
The plan for real roofs (asked for by the user) puts three sources in order: colour by use or year from the Cadastre, then the 3D cities the IGN already publishes, and only then the aerial photograph on the top of each block. It waits for the user's answers; nothing is built. In the code: `docs/plan-real-roofs/PLAN.md`.
The IGN's 3D Tiles (`servicios3d.idee.es/pnoa-ma/json/tileset.json`) allow other pages to read them, need no key, and the deck.gl already loaded draws them (`Tile3DLayer`) with no new library. Their heights are above sea level although the format says ellipsoid: street at 10 m and the Giralda at 97 m in Sevilla.

## Tried and ruled out
- Trusting that the aerial photograph is exact: drawn under the Cadastre's outlines it matches in Sevilla (a true orthophoto), is 4 m off in the centre of Madrid and 42 m off in a tower of 58 floors. It cannot be corrected by formula, because no service tells where each photograph was taken from.
- MapLibre's pattern for facades: it is scaled in screen pixels per zoom level, not in metres, so windows double in size while zooming; it also covers the roof and replaces the colour.
- Textures from Poliigon: its terms do not allow open source projects. ambientCG and Poly Haven are CC0.
- One request for buildings and their parts: the Cadastre refuses two types at once, so use and year cost a second request per block (+27 % in the centre of Madrid).

## Watch out
- The 3D service covers a list of cities that grows, and it does not include every big one: read its index, never copy the list.
- The Cadastre has impossible years (979 in the centre of Madrid) and two dates for rebuilt buildings.
- The aerial photograph's tiles count rows from the bottom (TMS). Asked for the other way the server answers 200 with a blank image, not an error.
