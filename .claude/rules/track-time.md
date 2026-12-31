---
description: GPX and KML tracks played in time (⏱) — user decisions, the shared clock, how the line is hidden and drawn on its own canvas, the trail, the hours that follow edited points, and «Poner horas…» for any line.
paths:
  - "src/js/78-track-time.js"
  - "src/js/79-track-hours.js"
  - "src/js/36-gpx-import.js"
  - "tests/tracktime.js"
  - "tests/trackhours.js"
  - "tests/trackfiles.js"
  - "tests/fixtures/tracks/**"
  - "tests/browser/track-time.mjs"
  - "tests/browser/track-hours.mjs"
---

## Tracks in time (`78-track-time.js`)

Asked for by the user (2026-12-29). **Decided with the user**: the whole track
is shown by default; ×1 is REAL time, with ×0.5, 2, 5, 10, 60 and 300; stop goes
back to the start, end shows it complete; a slider to jump to a moment; a trail
of selectable size whose oldest plots fade; several tracks at once. Left out:
playback in 3D, waypoints by time, skipping long stops. **Second request, same
day**: tracks of a KML (`gx:Track`, see `import-parsing.md`) and a column with the
hour in the list of points, to check the hours of the imported file.

- **Nothing is saved and no geometry is touched.** The hours were already in the
  tree (`properties.coordTimes`, one list per line), so there is no new
  `TREE_SCHEMA`. While the clock runs the original line gets an own
  `_updatePath`/`_containsPoint` that paint nothing; `trackHideOriginal(path, false)`
  deletes them. Never `setLatLngs` nor take the layer off the map: both reach
  saving, export or the checkbox.
- **Its own canvas** (`.track-time-canvas`), child of the map CONTAINER and not of
  a pane: the application shares ONE canvas for every layer and repainting it per
  frame would cost the whole tree. `trackTransform` takes the pan, zoom and
  bearing from three points, so there is nothing to reposition. 100,000 points:
  about 2 ms per frame.
- **`trackTime.complete` is the state «whole track»**: our canvas hides and Leaflet
  paints as always. Every order of the bar goes through `trackGoTo`.
- **The bar is outside `#map`**: the map takes the arrow keys of whatever is inside
  it, and the slider needs them. At the top because the bottom has the
  coordinates, the scale and the attribution.
- **The tree changes underneath**: `scheduleSave` → `trackTouched` → `trackSync`
  drops the tracks that are gone and reads again the edited ones. The layer's
  `remove` event alone is not enough: a track that was switched off is not on the
  map, so deleting it says nothing. One switched off STAYS in the bar.
- **Dirty hours** (`buildTrackTimeline`): the longest non-decreasing run is kept
  (`longestNonDecreasing`), so one point a year ahead loses its own hour and not
  all that follow; the rest are shared out by distance. `coordTimes` from any
  GeoJSON is taken too, and is hostile: other lengths or not dates → not playable.
- **An hour is READ with `trackMs`, never with `Date.parse`**: real files write
  offsets without minutes (`-05`), which `Date.parse` refuses, and the whole track
  lost its hours. What is stored stays the string of the file.
- **Test files are REAL ones** (asked for by the user): `tests/fixtures/tracks`,
  with origin, licence and what was cut in its README. Never one written here to
  stand for what a program does; inline strings only for borderline cases.
- **Which points have a plot is fixed for the whole track** (`trackPlotPoints`: one
  every few pixels of the way from its start, for a whole zoom and a trail length,
  cached in the timeline; the cap too is one for the whole track). Never by what the
  trail holds at that moment: that is what made dozens blink with a real ski track
  (reported 2026-12-31). Nor by distance from the head: all would dance at every frame.
- **The hour column of the points list** (`pointsToText(rings, hours)`,
  `textToPoints(text, known)`): the string of the file AS IT IS, never converted or
  reformatted, because it is there to be checked against the file. Only for a line
  whose `coordTimes` match its points. What the file already had is accepted back
  whatever its form; a new one must be ISO (`Date.parse` reads «12/09/2026» as
  December). A list with no hour at all (pasted without the column) keeps each
  point's own through `keepTrackTimes`.
- **Editing points**: `keepTrackTimes(path, newRings)` BEFORE every `setLatLngs`
  that edits a path (map editing and the list): a moved point keeps its hour, a
  new one gets `null`. Always a new Feature. Cancel brings the list back from the
  snapshot (`times`).

## Hours for any line («Poner horas…», `79-track-hours.js`)

Asked for by the user (2026-12-31): how to make a track with hours from the
interface. **Decided**: no new tree category nor drawing tool; a line gets hours
from its context menu or its properties. **Hours are typed in the time zone of the
BROWSER, the window says which one, and they are stored in UTC** (user's decision;
the same holds for an hour written without a zone in the list of points,
`trackHourToUtc`). What a file brought is never converted.

- A start, plus a constant speed or an arrival; hours are shared out by distance
  (`map.distance`, the length the properties show). The jump between two lines of a
  track takes no time. The speed starts EMPTY: a made-up one would be accepted
  without looking.
- **They are calculated, not recorded**, and the window says so: once stored nothing
  tells them apart.
- A **measured route** has nowhere to keep hours (`_measure`): a new line «Track N»
  in «Polígonos» gets its points and colour, and the route is not touched.
- A line drawn here is the layer itself, with no `feature` and no group around it:
  `trackPathOf` and `setTrackTimes` allow for both.
- **`trackTimesChanged(li)` after ANY change of hours outside an undo**: it adds or
  removes the ⏱ of the row (made with the row, `trackTimeButton`), drops the cached
  geometry and saves.
- Cancel in the properties undoes the hours put from there, like the list of points
  (`restoreVertexSnapshot`).
- In the list of a line WITHOUT hours, a fourth column counts as hours only if some
  value has a date with its hour (`readPointsList`): «1200» is a valid year for
  `TRACK_ISO_RE`, and lists from elsewhere bring speeds or names there.
- `coordTimes` alone is not an attribute to show (`ownProperties`,
  `41-selection.js`): such a line keeps its basic card.
