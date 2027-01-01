---
title: "Buildings are coloured by use or age with a second request per block, and what has not arrived stays neutral instead of grey"
author: Diego
date: 2027-01-01
branch: feat/view3d-building-colours
cost: { minutes: 19, tokens: 271686 }
id: l-07710738
scope: repo
status: active
src: agent
touches:
  - docs/pendientes-y-propuestas-kite-local.md
  - docs/plan-real-roofs/PLAN.md
  - src/js/80-view3d-buildings.js
  - tests/view3dbuildings.js
  - tests/browser/view3d-buildings.mjs
  - docs/img/propiedades-fuentes.png
---

## Decided
With the user: the buildings of the Cadastre can be coloured by main use or by age, off to begin with. The age is the year of the last work, not the original one, so every text says «construcción o última reforma». The use and the year come in another feature type of the same service, which refuses both types in one request: a second request per block, made only with a colour chosen and after every shape is in, through the same queue and limits.
A building whose data have not come, or failed, keeps the neutral colour; grey is only for what the Cadastre itself does not say or says wrong (a shop in the Puerta del Sol is dated in the year 979). Mixing the two would make a failure of the network look like a gap in the register.

In the code: `buildingColourPaint`, `parseBuildingFacts` and `view3dBuildingsTell` in `src/js/80-view3d-buildings.js`; the setting is `buildingColour`.

## Tried and ruled out
- A lightness ramp of one hue for the ages, as the chart guides ask: the map shades the walls of each building, so lightness alone cannot tell two classes apart. The ramp goes from dark to light and changes hue too.
- The well known six-colour palettes: two of their colours were too close for people who do not see green. The palette came out of a search that measures every pair, the grey included.

## Watch out
- Adding to the map source a feature whose id is there replaces it: that is how a block is repainted. A test reads it back from the map's own source, because joined updates once lost whole blocks in silence.
- Each block takes about twice as long: 8 s more in the centre of Madrid. The bar says how many blocks are waiting for their colour.
- Changing one colour means measuring all the pairs again.
