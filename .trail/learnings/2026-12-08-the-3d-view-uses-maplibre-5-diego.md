---
title: "The 3D view uses MapLibre 5 with deck.gl, read-only, and its invisible walls and never-firing load event have specific causes"
author: Diego
date: 2026-12-08
branch: feat/3d-view
cost: { minutes: 1, tokens: 2032 }
id: l-e21768ca
scope: repo
status: active
src: agent
---

## Decided
Chose a read-only 3D look behind a 2D/3D switch, with MapLibre GL + deck.gl loaded on demand, because the user put altitudes/volumes and terrain ahead of buildings and KMZ models, and preferred a switch to a split or separate view. The CSP allows `worker-src blob:` for MapLibre's worker. The `wasm-eval` violation from deck.gl stays blocked on purpose, because the library falls back to JavaScript.

## Tried and ruled out
- MapLibre 6: ships as ES modules with a separate worker file, which a `<script>` with SRI and `file://` cannot load.
- CesiumJS: about 2 MB compressed, workers without SRI, terrain needs an account. Reconsider if Earth curvature matters.
- Adding the overlay on MapLibre's `load` event: it never fires when every tile fails. Use `style.load`, plus `triggerRepaint()` on tile errors.
- `PolygonLayer` for walls (and `cullMode: "none"`, which was not the cause): it does not pass `_full3d` down, so vertical faces get zero triangles with no error. Use `SolidPolygonLayer`.

## Watch out
- A line or point imported without a stored altitude mode is read as above sea level; re-importing the file stores the mode.
- A CSP violation listener registered after the library scripts misses their violations.

In the code: src/js/72-view3d.js, tests/browser/view3d.mjs, .claude/rules/view3d.md (needs `git add -f`: .claude/ is ignored).
