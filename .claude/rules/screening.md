---
description: PREDICT screening files (.scr v2) as a single-radar coverage: decisions taken with the user, the pure core, the geometry that must not be simplified, what is tested against BERTA's values, what is still to do.
paths:
  - "src/js/73-screening.js"
  - "tests/screening.js"
  - "docs/screening-predict/**"
---

## PREDICT screening coverage (`73-screening.js`)

The plan, written by the BERTA project, is `docs/screening-predict/PLAN.md` (read it
before touching the geometry: every formula and pitfall is there). Where it and
a KITE rule disagree, the KITE rule wins. The reference values are
`docs/screening-predict/sesolles-golden.json`; the screening itself is
`tests/fixtures/sesolles_EGM96_k.scr.gz`.

### Decisions taken with the user (2026-12-09)

- **Azimuth panel**: the quantity is the minimum visible altitude at a chosen
  ground distance `d*` (a field, following the cursor of the radial panel), not
  several distances at once and not a lowest covered level.
- **Persistence**: a new node type `screening`; the original bytes are kept as a
  `Blob` and parsed again on load; `TREE_SCHEMA` 10 → 11 reading v10 AS IS (only a
  type is added, like `cog`, `arcgis`, `screenOverlay`). Level, cone angle,
  selected azimuth, `d*`, range override and style are saved per node. Done.
- **Cone of silence**: off by default (0° = none), a half-angle from the vertical
  set by the user.
- **Levels**: integer FL only (0–450 on the slider, the field accepts more).

### The pure core (done, phase 1)

One file, no DOM, no Leaflet, nothing at load time, so a test can extract it
(`between("/* ===== PREDICT screening files", "/* ===== end of PREDICT screening files")`)
and run it in Node. It needs only `tr()` and `METERS_PER_FOOT` (`51-geodesy.js`,
passed as a parameter by the test). Placed after `72-view3d.js`, outside the
`52`–`60` range that `elevtest.js` extracts. Every name starts with `scr`/`SCR_`
(the static check refuses a name declared twice).

- `parseScreening(text)`: rejects the whole file with the LINE number and its
  content (never skips a bad azimuth: the coverage would look right and be
  wrong); caps `SCR_MAX_BYTES`, `SCR_MAX_AZIMUTHS`, `SCR_MAX_NODES`.
- `scrPrepare` → the model: flat typed arrays with per-azimuth offsets.
- `scrCoverage(M, H, { rangeM, coneDeg })` → intervals per azimuth;
  `scrRings` + `scrRingsLatLng` → the outline to draw as ONE polygon (even-odd);
  `scrMinAltitude`; `scrDirect`/`scrInverse` (Vincenty).

### Traps (all from BERTA; the tests fail if any comes back)

- **Never `destPoint`/`EARTH_R` here**: radius `k·Rdir(α)` per azimuth and WGS84
  for positions, both, or the edge moves up to 0.8 km at 250 NM.
- Block index ≠ degrees (`az = j · 360 / count`); header keys are matched at the
  START of the record (`CentralAngle k_factor` contains `k_factor`).
- Classify each point once as inside/outside the level's circle (`scrSegCross`),
  no epsilon; one crossing takes the smaller root when entering and the larger
  when leaving.
- Range is SLANT; the cone angle is from the vertical and 0 means none.
- The nodes are the visibility profile, not terrain: no shadow pass.
- A level without coverage draws nothing (no empty ring).
- Our deviation from the plan: the wall of a profile cut short is skipped when
  `αmax ≥ π/2` (the range line would have a negative slope). Never reached by a
  real file.

### Measured (Chromium-less, Node, sesolles)

Parse 270 ms (7.4 MB); a level over the 720 azimuths 20–40 ms; the rings of a
level 9 ms (1 ring, 1,478 vertices). `tests/screening.js` asserts a level under
500 ms.

### The layer, the node and the panels (done, phase 2; `74-screening-layer.js`)

- **Node**: `screening`, a leaf with `li._screening = { rasterId, fl, cone, az, dist, color, weight, fillOpacity }`
  (`scrValidState` validates a foreign record; defaults FL125, cone 0, `dist` 100 NM). Added by dropping a `.scr`
  (`handleDroppedFiles` → `addScreeningNode`): size cap, parse BEFORE copying, quota check, blob to `rasters`, then
  the node. A bad file leaves no node and no blob. `ScreeningLayer` (`L.Polygon`) rebuilds its rings through
  `scrCoverage` → `scrRings` → `scrRingsLatLng` when the level or the cone change (`update()`), with the model cached
  per `rasterId` (`scrModelFor`).
- **Properties** (🎨): three tabs, Estilos (`#style-screening`: «Estilo», colours and opacities), **Coberturas** (`#style-tab-screening`, only shown for a coverage: levels, cone, range and the two panel buttons) and Atributos; the style select greys what it does not draw (`syncModeControls`, see `style-dialogs-ui.md`). The coverage fields (`#style-tab-screening`): «Modo pasos» checkbox and the start, end and step of the flight levels
  (integer fields, no slider, up to `SCR_FL_MAX`; single mode: end and step disabled and the end copies the start;
  steps mode: `scrLevels` = start, start+step… ≤ end, at most `SCR_LEVELS_MAX` = 40, a step that would draw more is
  widened; end below start is raised to it), cone field (0–89°), range (in the distance unit of Propiedades; never
  0, at most 250 NM or the file's if smaller: `st.range` in slant metres, `scrRangeOf`, field bound by
  `screeningRangeBound`), outline colour/opacity and fill colour/opacity (`color`, `strokeOpacity`,
  `fillColor`, `fillOpacity`), two buttons for the panels. Same draft, live preview and Cancel snapshot
  as the other styles; several selected coverages edit together.
- **Panels** (`#scr-az-dialog`, `#scr-rad-dialog`, floating, × and Escape): «Horizonte por azimut» (elevation in
  degrees against azimuth, slider = distance `st.dist`) and «Línea de vista» (altitude against distance along one
  azimuth, slider = `st.az`, with the level line, the covered intervals, the range and cone limits, and a red dashed
  line on the map). Units follow `measureUnit`/`altitudeUnit` (`refreshScreeningPanels` from `setMeasureUnit` /
  `setAltitudeUnit`). The pure helpers are in `73`: `scrElevationAngle`, `scrHorizon`, `scrRadialProfile`,
  `scrAzimuthIndex`.
- **The layer is a `L.FeatureGroup`** with one polygon per level (highest first, so the lower ones sit on top and the
  contours read nested); `_key` (levels, cone, range) lets a change of colour or opacity only restyle.
- **The sensor table**: the file's data (site, position, azimuths, file range, antenna, tower and terrain heights, k,
  height reference) is NOT in the styles tab but in the «Atributos» tab, through `baseInfoHtml` → `scrInfoProps`
  (sync, from `scrModelsReady`; `describeScreening` loads the model when the dialog opens and re-renders the tab),
  in the units of Propiedades (`refreshScreeningDialogUnits` on a unit change).
- **Line-of-sight panel**: the distance axis ends at the farthest covered point of any level plus `SCR_RADIAL_MARGIN` (10%), capped at the profile/range (nothing covered: the whole profile), and the red azimuth on the map stops at that same limit of the coverage, not at the range. The y axis fits what is inside the zoomed x range.
- **«Estilo»** (`ss-mode`, `st.mode`: `both|stroke|fill|none`, read through `SCR_MODES`) is the polygon's «Estilo» select: it only sets Leaflet's `stroke`/`fill` in `scrPathOptions`.
- **Horizon panel**: the distance slider goes up to the range of the coverage and draws a circle on the map
  (`scrShowCircle`). A profile ends where the SLANT range is reached, 0.1–0.6 NM short of that ground distance, so
  `scrElevationAngle` reads the end of the profile up to `SCR_END_SLACK` (1 NM) past it and never past the range:
  without it, asking exactly 250 NM lost 143 of the 720 azimuths of Sesolles (they stopped at 297°).
- **Not exported**: like a COG, `withoutCogNodes` leaves it out of `.kite.json` and the system clipboard; same
  tab copy/paste works.
- **Traps**: `44-dialogs.js` loads BEFORE `74`, so nothing there can read `SCR_*` at load time (a `let x = SCR_…` at the top level is a TDZ error that `node --check` and `tests/statics.js` do not see); the PREDICT «wall» (a nearly vertical last chord, `SCR_WALL_LIMIT`) must stay out of the Y range of
  the line-of-sight chart or the curve is squashed; `numOr` treats 0 as empty, so the cone field has its own reader
  (0° is a value); an `async refresh()` method shorthand trips the static «undeclared call» check, hence
  `refresh: async function () {}`.
- Tested in `tests/screening.js` (pure) and `tests/browser/screening.mjs` (everything above, end to end).

### Still to do

The automated comparison of the outline with `tests/fixtures/sesolles_1000ft.tif` (IoU ≥ 0.995), adding a `.scr` from an address, and the other items of `docs/pendientes-y-propuestas-kite-local.md` (1.18).
