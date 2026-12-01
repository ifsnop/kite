---
title: "A KML legend (ScreenOverlay) is a node of its own, drawn under the map controls and over the coordinates box"
author: Diego
date: 2026-12-01
branch: feat/kml-screen-overlay
cost: { minutes: 1, tokens: 5020 }
id: l-68b1f4f6
scope: repo
status: active
src: agent
touches:
  - tests/elevtest.js
---

## Decided
A <ScreenOverlay> (a legend) used to be dropped without a word. It is now a node of its own, `screenOverlay` (TREE_SCHEMA 10; a v9 tree is read as it is, chosen by the user over a variant of imageOverlay with an optional box). It is an L.Layer whose element is a child of the map container, not of a pane, so it neither drags nor turns with the map. z-index 700: under the zoom/tool buttons and the attribution (a licence credit a legend must never hide), but over the coordinates box, whose corner is lowered to 690: the usual place of a legend is bottom left and the readout hid its last two lines (seen in a capture, no test would have). The image is read only from inside the KMZ, never from an address; no SVG.

## Watch out
A file between 52 and 60 in the build manifest is run WITHOUT Leaflet by tests/elevtest.js: it cannot use L at load time, so this one lives after 64-cog.js.

In the code: src/js/64-screen-overlay.js, tests/browser/screen-overlay.mjs.
