---
description: The light-green line along the top of the viewer that says how much of the view is loaded (2D tiles; in 3D base maps, terrain and buildings) and the time left - what counts, when it shows, how the time is estimated.
paths:
  - "src/js/09-load-progress.js"
  - "tests/loadprogress.js"
  - "tests/browser/load-progress.mjs"
---

## Progress of what the view is loading (`09-load-progress.js`)

Asked for by the user (2026-12-31): PNOA tiles or the Cadastre's buildings take a while
and nothing said so. A thin light-green horizontal line, requests answered / requests
needed, and a warning of the time left. Done in both views, because the tiles of a base
map are as slow in 2D.

- **Two counts**, `loads2d` and `view3d.loads`; the line shows the one in sight.
- **2D**: an init hook on `L.TileLayer` (base maps, WMS, ArcGIS services), so the file goes
  BEFORE `10-map.js`. A COG is a `GridLayer` of our own that asks nobody: not counted.
- **3D**: MapLibre's `dataloading`/`data`/`error`/`dataabort` with a `tile`, except of
  GeoJSON sources (cut in a worker, no request). Terrain and hillshade ask for the same tile:
  one key. The blocks of the Cadastre come from `view3dBuildingsStatus` (`loadSync`), with
  the ones still in the queue: only three are asked for at a time. The photographs of the
  roofs come the same way, as a kind of their own (`LOAD_ROOFS`): another server, another pace.
- **A tile that is not there (404) fires no event in MapLibre**: `loadTick` asks
  `areTilesLoaded()`, or the line would stay for ever.
- **What is no longer wanted leaves the total**, it is not counted as answered.
- **The line does not go backwards** when tiles ask for more tiles (`floor`), until the
  camera moves; the label gives the true count.
- **Time left by KIND**: a block takes fifty times as long as a tile, so an average of all
  would say «1 s» with 40 s to go. The slowest kind decides, and there is no figure until it
  has given one answer. The pace is that of the last 10 answers: the first ones often come
  from the cache.
- Nothing before 300 ms (and nothing at all if everything is in by then: it used to flash, already full, for the 400 ms of the wait), no label before 2 s; it ends 400 ms after the last answer (terrain
  tiles bring others). Outside `#map`, so it is never in the exported PNG; `pointer-events: none`.
- The colour is over the map, so it is the same in both themes (`theme.md`: map content).
