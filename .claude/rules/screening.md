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
  type is added, like `cog`, `arcgis`, `screenOverlay`). Level, cone angle, range
  override, selected azimuth, `d*` and style are saved per node. Not done yet.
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

### Still to do (phases 2–5 of the plan)

Map layer and node (`.scr` import, level slider, cone field, persistence, the
GeoTIFF IoU test against `tests/fixtures/sesolles_1000ft.tif`), the radial
panel, the azimuth panel, then docs/captures/README/«Novedades». The README,
manual and «Novedades» are untouched until something is visible.
