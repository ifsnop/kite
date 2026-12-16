---
description: 3D view (MapLibre GL + deck.gl) — decisions, camera, what draws what, altitude reading, base maps and terrain, the CSP exception and the traps already met.
paths:
  - "src/js/72-view3d.js"
  - "src/js/07-lazy-libs.js"
  - "tests/view3d.js"
  - "tests/browser/view3d.mjs"
---

## 3D view (`72-view3d.js`)

Asked for by the user (2026-12-08): see objects in 3D without giving up the 2D
viewer. Decided with the user: **altitudes/volumes and terrain first**
(buildings and KMZ models later), **MapLibre GL + deck.gl**, and a **2D/3D
switch** in the viewer, with 3D **read-only**. Ruled out: CesiumJS (about 2 MB
compressed, workers and assets without SRI, terrain and buildings need an ion
account; the one to revisit if Earth curvature ever matters), deck.gl alone
(base map, terrain and camera by hand), Leaflet 2.5D plugins (no pitch, clash
with the rotation code), three.js/iTowns by hand.

### How it is put together
- `#map3d` (`index.html`) covers `#map`; Leaflet stays alive underneath
  (`inert`), so leaving rebuilds nothing. No DOM is touched at load time.
- **Camera**: MapLibre zoom = Leaflet zoom − 1 (512 px tiles); MapLibre
  bearing = −Leaflet bearing. The 2D view is written back **only if the user
  moved the 3D camera** (`originalEvent`). A 2D `moveend` (🔍, place search)
  makes the 3D camera follow; a mere resize is ignored.
- **Data**: `view3dScene(serializeTree())`, checked leaves only, via
  `recordFeatures`. No Leaflet layer is built (`performance.md`, lazy layers).
  Refreshed from `scheduleSave` with a delay.
- **Who draws what**: MapLibre draws what is on the ground (`drape`). deck.gl,
  interleaved in the same context, draws everything with an altitude, EACH
  VERTEX at its own height: above sea level as given, above ground
  (`rel`) lifted with `queryTerrainElevation` at that vertex (metres AMSL,
  already exaggerated), redrawn on `idle` only when the heights read have
  changed. Walls hang to sea level or to the ground under each vertex.
  An extruded POLYGON also gets, on each vertex of each ring, an edge down to
  zero in the OUTLINE's colour, opacity and width (`view3dVertexEdges`, a
  `PathLayer` path like the point stems; the closing vertex is not repeated),
  because the walls alone are the translucent fill colour and the cube did not
  read as one (asked for by the user, 2026-12-15). No outline (width 0) = no
  edges. A LINE with `<extrude>` gets the same edge on each vertex, in its own
  colour and width (asked for by the user, 2026-12-15).
  **A first version drew above-ground polygons as a MapLibre fill extrusion,
  which takes ONE height (the highest vertex): a polygon with vertices at
  different heights came out as a flat-topped cube (reported by the user).
  Do not bring it back.**
- **Base maps** come from the live Leaflet layers that are on (`baseState`), so
  user and dynamic layers work too. MapLibre fetches tiles: no CORS, no map.
- **Sky** (`76-view3d-sky.js`, asked for by the user 2026-12-16: gradient by sun
  elevation (A), real stars (B), procedural clouds by day (D1), and a selector
  «Tiempo real / Día / Noche» in `#map3d-bar`). Architecture: a SECOND canvas
  (`#map3d-sky-canvas`, own WebGL, first child of `#map3d`, `pointer-events:
  none`) BEHIND MapLibre's. MapLibre's `setSky` is kept with `sky-color` and
  `horizon-color` at alpha 0, so its canvas is transparent above the horizon
  while its fog (`fog-color` = our horizon colour) still melts the far terrain;
  what is seen above the horizon is ours. One fragment shader paints the
  gradient, sun glow/disc, moon with phase and clouds (fbm on a plane above the
  observer); stars are `gl.POINTS` placed from the embedded catalogue
  (`75-stars-data.js`, Yale BSC5, V ≤ 5.2, 2068 stars, 6 bytes each, public
  domain; `fetch-stars.js` pins its SHA-256 and `--check` compares). No new
  server, works offline. Camera: our own basis from `getBearing`/`getPitch` and
  `transform.fov` (36.87°, asserted in the browser suite). Sky position comes from
  the CENTRE of the view (lat/lng) and the clock (`view3dSkyClock`, replaced by
  tests and captures); it is recomputed every 5 s or after the centre moves
  0.1°. Redraw on MapLibre `render` + a 1 s tick (10 s with reduced motion, and
  clouds then static). Forced day/night keep the real sun's azimuth and set its
  elevation (45° / -30°); the moon's phase is always the real one.
  **Traps**: the sky is only visible past pitch ≈ 72° (at the default 60 the
  horizon is above the top edge): tests and captures must tilt to 78-80°. A
  WebGL canvas without `preserveDrawingBuffer` reads back blank outside the task
  that drew it: tests call `view3dSkyDraw()` and `readPixels` in the same
  `evaluate`. No WebGL for the sky → no canvas, black background as before.
  Software GL timings in the VM say nothing about GPU cost.
- **Background**: black (`VIEW3D_BACKGROUND`, the `bg` layer of the style, and
  `#map3d` in `styles.css`), asked for by the user (2026-12-15): the light 2D
  map colour made the horizon and the empty space past the base maps hard to
  tell from the data. It is NOT the map's background colour any more; it is
  map content, so it is not themed (`theme.md`).
- **Terrain**: AWS Terrain Tiles (terrarium). Two `raster-dem` sources, one for
  terrain and one for the hillshade (sharing one degrades both).
- **Altitude**: `view3dAltKind`. No mode = AMSL (as in the profile), but all
  zeros = on the ground, which is what the points editor writes.

### Traps (all of them met)
- **MapLibre 5, not 6**: 6.x is ESM only with a separate worker file, which
  `ensureLib` (a `<script>` with SRI) and `file://` cannot load.
- **CSP**: `worker-src 'self' blob:` for MapLibre's worker. deck.gl probes
  WebAssembly inside a `try` and falls back to JavaScript: the console shows a
  `wasm-eval` violation. Do NOT add `'wasm-unsafe-eval'`;
  `browser/view3d.mjs` allows that one violation and no other. Register the
  violation listener BEFORE the libraries load, or the test cannot see it.
- **`style.load`, never `load`**, to add the overlay: `load` waits for the
  tiles, and when they all fail nothing repaints and it never fires. For the
  same reason the tile error handler calls `triggerRepaint()`.
- **Walls need `SolidPolygonLayer`**: `PolygonLayer` does not pass `_full3d` to
  the layer that triangulates, so vertical faces got zero triangles with no
  error. Check the index count, not the data, when something is invisible.
- **The name under the pointer once broke the view** (reported by the user): an
  absolute box near the right or bottom edge grew the page, the scrollbars
  resized `#map`, and the whole 3D view was resized on every mouse move; near
  the right edge it was also squeezed into a narrow column. Hence `overflow:
  hidden` on `#map3d`, `width: max-content` on the tip, `view3dTipPlace`, and no
  tip while a button is down. Anything new placed at the pointer needs the same.
- **`isStyleLoaded()` is false while any tile is coming**: to ask whether our
  layers can be queried use `getLayer()`.
- **Test tiles need `Access-Control-Allow-Origin`**: the stub that serves
  Leaflet's `<img>` tiles has none.
- WebGL 2 is checked on the first click (creating a context at boot costs
  everyone), and the button is disabled with its reason from then on.

### Tests
`tests/view3d.js` (pure part), `tests/browser/view3d.mjs` (SwiftShader). The
manual figure is `vista-3d.png` (`tools/capturas.mjs`, real terrain). What is
left out is in `docs/pendientes-y-propuestas-kite-local.md`, 1.17.
