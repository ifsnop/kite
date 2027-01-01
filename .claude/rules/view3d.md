---
description: 3D view (MapLibre GL + deck.gl) — decisions, camera, what draws what, altitude reading, base maps and terrain, the CSP exception and the traps already met.
paths:
  - "src/js/72-view3d.js"
  - "src/js/80-view3d-buildings.js"
  - "src/js/81-view3d-select.js"
  - "src/js/82-view3d-clouds.js"
  - "src/js/83-view3d-roofs.js"
  - "src/js/07-lazy-libs.js"
  - "tests/view3d.js"
  - "tests/view3dbuildings.js"
  - "tests/view3droofs.js"
  - "tests/browser/view3d-buildings.mjs"
  - "tests/browser/view3d-select.mjs"
  - "tests/browser/view3d-clouds.mjs"
  - "tests/browser/view3d-roofs.mjs"
  - "tests/browser/view3d.mjs"
---

## 3D view (`72-view3d.js`)

Asked for by the user (2026-12-08): see objects in 3D without giving up the 2D
viewer. Decided with the user: **altitudes/volumes and terrain first**
(buildings came on 2026-12-31, below; KMZ models later), **MapLibre GL + deck.gl**, and a **2D/3D
switch** in the viewer, with 3D **read-only** (since 2026-12-31 it selects layers and
changes base maps, below; it still edits no geometry). Ruled out: CesiumJS (about 2 MB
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
- **Data**: `view3dScene(serializeTree(origins))`, checked leaves only, via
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
  Do not bring it back** for the user's volumes (a building does have one flat roof).
- **Base maps** come from the live Leaflet layers that are on (`baseState`), so
  user and dynamic layers work too. MapLibre fetches tiles: no CORS, no map.
  **Changed from the view** (asked for by the user, 2026-12-31): the panel is THE
  2D one, the same DOM element, moved into a MapLibre control (`View3dBasesControl`,
  the last one at the top right, because its list opens downwards) and put back on
  leaving. So `baseControl._list` must never be looked for under `#map`. Its first row,
  the background colour, is hidden by CSS (black here). `applyBaseLayer` and
  `scheduleBaseSave` call `view3dBasesChanged` (once per frame), and
  `view3dBaseChanges` compares sources by address: a WMS layer switched to
  another one is taken out and in; opacity and order never reload anything. The ids
  are `base-<id>`, not positions: a failed one is named by its id.
- **Sky** (`76-view3d-sky.js`, asked for by the user 2026-12-16: gradient by sun
  elevation (A), real stars (B), clouds by day (D1, volumetric since 2026-12-31), and a selector
  «Tiempo real / Día / Noche» in `#map3d-bar`). Architecture: a SECOND canvas
  (`#map3d-sky-canvas`, own WebGL, first child of `#map3d`, `pointer-events:
  none`) BEHIND MapLibre's. MapLibre's `setSky` is kept with `sky-color` and
  `horizon-color` at alpha 0, so its canvas is transparent above the horizon
  while its fog (`fog-color` = our horizon colour) still melts the far terrain;
  what is seen above the horizon is ours. One fragment shader paints the
  gradient, sun glow/disc and moon with phase, and puts in the picture of the clouds; stars are `gl.POINTS` placed from the embedded catalogue
  (`75-stars-data.js`, Yale BSC5, V ≤ 5.2, 2068 stars, 6 bytes each, public
  domain; `fetch-stars.js` pins its SHA-256 and `--check` compares). No new
  server, works offline. Camera: our own basis from `getBearing`/`getPitch` and
  `transform.fov` (36.87°, asserted in the browser suite). Sky position comes from
  the CENTRE of the view (lat/lng) and the clock (`view3dSkyClock`, replaced by
  tests and captures); it is recomputed every 5 s or after the centre moves
  0.1°. Redraw on MapLibre `render` + a 1 s tick (10 s with reduced motion, and
  clouds then static). Forced day/night keep the real sun's azimuth and set its
  elevation (45° / -30°); the moon's phase is always the real one.
  **Naming the stars** (asked for 2026-12-18): by night the hover of `view3dHover`
  (`72`) falls back to `view3dSkyStarAt` when no layer is under the pointer (a layer
  always wins), which picks the nearest star within `SKY_PICK_RADIUS_PX` (12) among
  those above 3° (`SKY_PICK_MIN_UP`, where the air has not dimmed them) and only
  when `palette.stars >= 0.3`; the tip gets a second line («Constelación X ·
  magnitud 2.7», `#map3d-tip.star`), the star is redrawn bigger (`uBoost`) and the
  lines of its constellation are drawn with `gl.LINES` (same camera, `w` = depth so
  the GPU clips what is behind, fading under the horizon). Data (`75-stars-data.js`,
  all from `fetch-stars.js`, sources PINNED to a d3-celestial commit with a
  SHA-256 each): `SKY_STARS.info[i]` = «proper|designation|constellation»
  (proper name by position against Hipparcos, 443 of 2068; designation from the
  Yale name field, else «HR n»; constellation by the IAU limits, never empty: the
  lists keep historical names, so HR 3579, the old 10 UMa, lit Ursa Major from the
  middle of the Lynx; one within 0.2° of a limit keeps its listed one because the
  limits are rounded) and `SKY_CONSTELLATIONS` (88: Serpens is one; names in Spanish and
  English, lines as RA/Dec degrees). The name follows `uiLang` (Spanish, else
  English) from the data, NOT through the `tr()` dictionary. d3-celestial is
  BSD-3-Clause: its notice is reproduced in the README (a binary redistribution
  must). Size and brightness follow the magnitude (`skyStarLook`, compressed, with a floor)
  and only the some twenty brightest get a halo: all at full brightness made
  equal dots (reported by the user, 2026-12-22).
  **Which figure lights up** (reported by the user, 2026-12-23: «constellations that
  have nothing to do with the star»): more than half of the stars are not part of
  any drawing, and the lines of their own constellation can be 19° away, beyond
  those of a neighbour. `skyLightsFigure`: own figure only, and only if no other is
  nearer; otherwise the tip names the constellation and nothing is drawn.
  A star that the lines do not reach has an asterisk after the constellation's name in
  the tip, lit figure or not (the user preferred it to a sentence; HR 1205,
  reported 2026-12-31: right constellation, but it looked like a mistake).
  **Traps**: the sky is only visible past pitch ≈ 72° (at the default 60 the
  horizon is above the top edge): tests and captures must tilt to 78° or more, or use `view3dAim`. A
  WebGL canvas without `preserveDrawingBuffer` reads back blank outside the task
  that drew it: tests call `view3dSkyDraw()` and `readPixels` in the same
  `evaluate`. No WebGL for the sky → no canvas, black background as before.
  Software GL timings in the VM say nothing about GPU cost.
- **Clouds** (`82-view3d-clouds.js`, asked for by the user, 2026-12-31: volumetric, new ones
  each session, only by day). Rays walk through a layer 1500 m over the camera, with a 3D
  noise texture (WebGL 2) and the light of the sun through the cloud. `view3dCloudWeather`
  (seed: shape, amount, wind) lasts as long as the page; tests and figures pin it.
  - **They are in the sky, BEHIND MapLibre**, never between the camera and the ground: KITE
    is for looking at the data, and a layer over the terrain would cover them at the
    default tilt. So they are seen only with the horizon in the picture (`skyHorizonY`),
    and cost nothing otherwise.
  - **What costs is how many pixels are painted, not how much cloud there is** (measured,
    2027-01-01, after the user found them not fluid: half the clouds, same time; skipping
    the blue and reusing texture reads, no gain either, because pixels are worked out in
    groups and wait for the slowest). So, besides halving `CLOUD_COVER`, a third of the
    pixels while the view changes (`CLOUD_DRAFT`) and all of them 150 ms after it stops.
  - Painted in a small picture of their own (`CLOUD_COST`; much smaller without a graphics
    card, `hwAccelerated`), enlarged with four samples or the dither shows as a saw edge.
  - `textureLod`, not `texture`: with implicit gradients Direct3D unrolls the loops and
    takes seconds to compile. And the program is not waited for
    (`KHR_parallel_shader_compile`): the sky goes on without clouds until it is ready.
  - They slide with the camera (`cloudShift`): the parallax is what tells the volume. A
    jump to another place is not a slide.
- **Looking up** (asked for by the user, 2026-12-22: to see the sky «without being
  stuck to the ground»). Tilting orbits the centre, so it LOWERS the camera, and
  MapLibre treats anything past 89.25° as 89.25: at the old end of 88° the camera
  was on the ground and half the screen was still under the horizon. Now the tilt
  ends at 84° (`VIEW3D_MAX_PITCH`, three times higher than at 88°) and from there
  the drag moves `view3d.look` (0..1): the camera does not turn, the LENS is
  shifted (MapLibre's top `padding`, which takes the horizon down) and opened
  (36.87° → 55°). At 1 the horizon is at 78 % of the height, with ≈ 36° of sky.
  - `view3dAim(look, camera)` is the ONLY place that moves the lens; `view3dTilt`
    (pure) makes tilt and look one reversible movement. A drag that never reaches
    the end is entirely MapLibre's; past it, `jumpTo` cancels MapLibre's gesture
    and the rest of that drag is ours (mouse, two fingers; keys apart).
  - **deck.gl copies MapLibre's padding but NOT its field of view**: without
    `view3dSyncLens` (a `MapView` with `fovy` and the id `mapbox`) the volumes
    come loose from the terrain. The suite compares both projections.
  - The sky reads the shift from `getPadding()` (`skyLensShift`): the background,
    stars, lines and the pointer pick all need it.
  - The look comes down by itself before the tilt button looks straight down or the 2D
    map asks to go somewhere: the shifted wide lens makes no sense looking down.
  - **Compass and tilt indicator** (asked for by the user, 2026-12-23): no
    `visualizePitch`, which squashes the needle flat near the horizon. The compass
    only turns (click = north up, the tilt and the look stay) and
    `View3dTiltControl` shows the tilt from the side with its degrees
    (`view3dGaze`: over 90 while looking up); its click looks straight down.
  - The 2D view brought back is not affected: the geographic centre never moves.
- **Background**: black (`VIEW3D_BACKGROUND`, the `bg` layer of the style, and
  `#map3d` in `styles.css`), asked for by the user (2026-12-15): the light 2D
  map colour made the horizon and the empty space past the base maps hard to
  tell from the data. It is NOT the map's background colour any more; it is
  map content, so it is not themed (`theme.md`).
- **Terrain** (`77-view3d-dem.js`): two `raster-dem` sources (terrain and
  hillshade: sharing one degrades both) whose tiles are `kitedem://{z}/{x}/{y}`,
  a MapLibre PROTOCOL (`addProtocol`, registered once before the map is made).
  Per tile the handler picks the IGN model that matches the zoom
  (`view3dDemModel`: the coarsest whose cell is not coarser than the tile's
  pixel, MDT200 → MDT25 → MDT05, never finer than the MDT chosen in
  Propiedades; «Ninguna», a source that is not an IGN MDT or z < 9 → AWS),
  asks the WCS client of `60-elevation.js` (`sourceClient(id).tile(box, 256,
  signal)`: the tile box in Web Mercator, resampled by the server with
  `scaleSize`, same discovery, retries, timeout and 4 req/s budget as every
  other consumer) and encodes the grid as a **Terrarium PNG** so MapLibre,
  the hillshade and `queryTerrainElevation` work unchanged. `maxzoom` 14 (the
  MDT05 cell is 5 m). Both sources ask for the same tile: one shared cache
  (`demTiles`, capped, key = model + tile; an abandoned tile is cancelled).
  **Fallback to the AWS Terrain Tiles** (`elevation-tiles-prod`, terrarium,
  ~30 m) when the IGN does not cover the tile (OGC `ExtentError`), cannot do
  Web Mercator, or fails; the failure is told ONCE per opening of the view.
  **Trap, measured against the real service**: inside the coverage box but
  outside Spain (Portugal, the sea) the IGN answers a valid grid of exact
  ZEROS, not «no data», so `demFill` takes the AWS height for the zero cells
  where AWS says land (> 1 m). Real tiles weigh ~590 KB as ASCII (131 KB as
  GeoTIFF) and take 0.1-0.3 s; a first view is ~60 tiles, so about 15 s at the
  shared 4 req/s. Datums differ by ≈ 1 m between models (not corrected).
  Tests: the pure part in `tests/view3d.js` (`dem:pure` markers), the rest in
  `tests/browser/view3d.mjs` with `ignFakes()`; every OTHER 3D test and
  capture pins `elevSources.mdt = null` so its terrain is the flat AWS tile.
- **Altitude**: `view3dAltKind`. No mode = AMSL (as in the profile), but all
  zeros = on the ground, which is what the points editor writes.

### Selecting (`81-view3d-select.js`)
Asked for by the user (2026-12-31): a click selects the row and highlights the layer, a
list when several overlap, and a right-click menu with only what makes sense without the
2D map (row, attributes, properties).
- **From what is drawn to its row**: every piece carries a `node`, a number given to the
  row or pending record it came from (`view3dNodeId`). `serializeTree(origins)` fills
  record → origin only when it is asked for, so a save pays nothing. By NAME it would be
  wrong (repeated names), and by the identity of `geo` too (a copy may share it). The
  number does not change on a refresh, because the draped source is swapped in a worker
  and a click in between would land on another layer.
- **The highlight follows the tree's selection**, whoever made it: `setSelected` calls
  `view3dSelectionChanged`. In deck.gl by colour and width (its key in
  `view3dDrawOverlay` includes the selection); draped, with the `pick-line`/`pick-point`
  layers, whose filter lists the nodes. There is no blink: it switches the Leaflet layer,
  which is not seen here. The layers in the properties dialog are left out of the mark:
  it would hide the colour being chosen, which is previewed live (`schedulePreview`).
- **Order of the style's layers**: everything that lies on the terrain (background, raster,
  hillshade, fill, line) goes BEFORE the circles. MapLibre paints it in one pass; the
  `pick-line` layer after `drape-point` cost a second one, four times slower per frame
  with nothing selected (measured; `tests/view3d.js` watches it).
- **`pickMultipleObjects` counts PIECES** (face, walls, edges), hence the depth of 16 and
  the removal of repeats. A building hides what is draped behind it, as with the name.
- **The list of a click waits 300 ms** (`VIEW3D_LIST_WAIT_MS`): it opens under the
  pointer, so on a double click the second click landed on it instead of zooming in.
- **The right button also turns the camera**: MapLibre's `contextmenu` event is held back
  after a drag, so the menu needs no rule of its own (tested).
- **Keys**: with the focus in `#map3d` the tree's arrows do not apply, as in `#map`; Supr
  does delete the selection, as on the 2D map.

### Buildings (`80-view3d-buildings.js`)
Asked for by the user (2026-12-31), pointing at the INSPIRE ATOM of the Cadastre, with
a new setting in «Fuentes de datos» and a test in Madrid; the same day the user asked for
OpenStreetMap as a second source, **on by default** (`BUILDING_SOURCE_DEFAULT`).
`buildingSource` null is «Ninguna», chosen and saved: it is not the default.
**The pointer says nothing of a building** unless «Mostrar datos de la capa de edificios»
(`buildingInfo`, off by default) is ticked in Propiedades (asked for by the user, 2026-12-31:
neither its size nor its cadastral reference). The hit test is still done: it hides what is
draped behind it, and no star is named through it.

**OpenStreetMap** (`tiles: true`): the vector tiles of OpenFreeMap (`tiles.openfreemap.org`,
OpenMapTiles schema, layer `building`), which MapLibre asks for and draws by itself.
- **Not Overpass**: a community service with quotas is no place to send every user by
  default. OpenFreeMap has no key and no quota and allows this use; its credit is required.
- **Height** (`render_height`): the one tagged, or floors × 3.66, or **5 when there is
  neither**. 5 is therefore read as «no height» and the label says so. `hide_3d` marks the
  outline of a building whose parts come apart: filtered out.
- Measured: central Madrid, 2-4 s and 3 MB (10 tiles); Manhattan, the same.
- **A tile joins all the buildings of one height in ONE feature**: `buildingsOfFeature`
  takes them apart, because each one stands on its own ground. Six tiles of Madrid are
  29,000 buildings: they are read one tile per task after `idle` and kept while in sight
  (`read`); all at once, in the first move of the mouse, was a pause.
- **The bar says nothing about them**: they come with nobody asking, and «get closer» was
  always there for who looks at an airspace from far away. Only the Cadastre reports.
- `minzoom: 13` on the source (tiles of the horizon have no buildings and weigh the same)
  and our own `attribution`, which wins over the HTML of the server's index.

**The Cadastre**:
- **Source**: its INSPIRE **WFS** (`wfsBU.aspx`, `bu:BuildingPart`, EPSG:4326, box
  «lat,lon»). The ATOM files the user gave are of no use to a page: no CORS header, and
  Madrid's ZIP weighs 117 MB.
- **There is no height, only floors** (`numberOfFloorsAboveGround`; `heightBelowGround`
  exists and is always 3 m per floor, hence the default of `CFG.BUILDING_FLOOR_M`).
  Everything that shows a height says «≈».
- **Blocks**: zoom 17 tiles, nearest first, at most 16 wanted and 3 in flight, from
  MapLibre zoom 15 on. Measured (no gzip): 230 × 230 m of central Madrid = 2 MB, 5 s;
  1 km² in one request = 29 MB, 80 s; the 16 of the Puerta del Sol, 8,861 parts in 40 s
  and 12-50 ms of parsing each. Kept for the session (48 blocks).
- **A part belongs to the block with the centre of its box** (`buildingHome`): the
  service gives it to every block it touches.
- **«No records» comes as an OGC exception with HTTP 200**: an empty block, cached.

- **Colour by use or by age** (`buildingColour`, an id of `BUILDING_COLOURS` or null = neutral,
  the default; phase 1 of `docs/plan-real-roofs/PLAN.md`, 2027-01-01). Use and year are in
  `bu:Building`, not in the parts, and the service refuses both types in one request: a second
  one per block, a job with the prefix `BUILDING_FACTS` in the same queue, asked only with a
  colour chosen and after all the shapes. They join by the cadastral reference.
  - **The year is that of `end`, the last work** (the user's decision; the original year had
    been proposed), so every text says «construcción o última reforma».
  - A part WITHOUT the property `use` is still waiting and is drawn neutral; `use: ""` and
    `year: 0` are «no data», grey. Do not mix the two up: what fails would look like no data.
  - Repainting is `updateData({ add })` of the same features: one whose `id` is there replaces
    the old one. Changing the colour asks for nothing that has already come.
  - Colours: measured for colour-blind people against each other and the grey (`dataviz`
    validator, all pairs). Change one and measure again. The walls are shaded by MapLibre, so
    lightness alone cannot tell two classes apart: that is why the ages also change hue.
  - Off with OpenStreetMap: its tiles bring neither.

- **Photographed roofs** (`83-view3d-roofs.js`; `buildingRoofs`, off by default; phase 3 of the
  plan, 2027-01-01). MapLibre has no property for it: deck.gl lays a flat polygon with the
  PNOA on each part, one layer and one photograph per block, a job with the prefix
  `BUILDING_ROOF` in the same queue but with its own limit, because it is another server.
  - **Up to `CFG.BUILDING_ROOF_FLOORS` floors** (the user's decision, 10): the PNOA is not a true
    orthophoto in Madrid and a roof is displaced, 4 m with 8 floors, 42 m in a tower of 58.
  - **The roof must be exactly where MapLibre ends the building**, or it sinks or floats. Three
    things had to match, and each one alone lost roofs: the ground of the CENTRE (average of
    vertices, `roofCentre`); the terrain level (`getElevationForLngLatZoom` reads one level UNDER the
    one asked for, hence `ROOF_GROUND_ZOOM`; 0.8 m off in Madrid without it); and metres to
    units with the latitude of the centre of the VIEW, not of each point (`roofRise`, in the shader).
    What is left is rounding, for the depth bias. Test with the relief at ×3: it shows first there.
  - Not some centimetres higher instead: the plain colour shows along every edge.
  - `queryTerrainElevation` is a hundred times slower for the same value: 5 s for 9,000 parts.
  - luma.gl reads a uniform block line by line: two uniforms in one line and the layer is refused.
  - The rows of the PNOA are TMS, and a wrong one answers 200 with a blank image.
  - The credit of a MapLibre source cannot be changed, so switching the roofs makes another source.
  - Cost, without a graphics card: +18 % per frame. Measure by hiding the layers (`visible`) in
    alternate runs: taking them out and putting them back does not draw them again at once.

**Both**:
- **MapLibre draws them** (`fill-extrusion`, inserted before deck.gl's layers, which
  write no depth): it stands each part on the terrain by itself.
- **Trap: `promoteId` + `updateData` loses features in silence** (MapLibre 5.24.1):
  `updateData` joins the updates that are waiting without passing `promoteId`, so all
  the features share the key `undefined` and one survives. Two blocks of sixteen vanished
  with no error. Each feature carries its own root `id` instead.
- **Trap: `queryRenderedFeatures` ignores the terrain for an extrusion** (it projects it
  at 0 m): in Madrid it named a building in the middle of a square. The pointer is ours:
  `buildingAtRay`, with the ray from the camera (`skyCameraBasis` and the lens shift,
  so it also works looking up) against floors and footprint. `queryTerrainElevation`
  costs 0.5 ms: asked only for the parts the ray crosses and remembered until the map is
  drawn again.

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
`tests/view3d.js` (pure part), `tests/browser/view3d.mjs` (SwiftShader); buildings:
`tests/view3dbuildings.js` and `tests/browser/view3d-buildings.mjs`; roofs:
`tests/view3droofs.js` and `tests/browser/view3d-roofs.mjs`; clouds:
`tests/view3d.js` (5b) and `tests/browser/view3d-clouds.mjs`. The
manual figures are `vista-3d.png`, `vista-3d-nubes.png`, `vista-3d-estrellas.png`,
`vista-3d-edificios.png`, `vista-3d-edificios-catastro.png`, `vista-3d-edificios-uso.png`,
`vista-3d-edificios-antiguedad.png` and `vista-3d-edificios-tejados.png` (`tools/capturas.mjs`, real terrain and
the real services). Every OTHER 3D test pins `buildingSource = null`, or it would go out to the network. What is
left out is in `docs/pendientes-y-propuestas-kite-local.md`, 1.17.
