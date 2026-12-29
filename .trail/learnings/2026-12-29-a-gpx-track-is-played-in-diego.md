---
title: "A GPX track is played in time on a canvas of its own, without touching the layer, and its hours follow the points when they are edited"
author: Diego
date: 2026-12-29
branch: feat/gpx-time
cost: { minutes: 10, tokens: 346967 }
id: l-2264d9f1
scope: repo
status: active
src: agent
touches:
  - src/js/43-points-editor.js
  - src/js/32-geojson.js
  - src/js/20-kml-geom.js
  - src/js/35-export-formats.js
  - ".claude/rules/import-parsing.md"
---

## Decided
With the user: the whole track by default, x1 is real time (x0.5 to x300), a slider, a trail whose oldest plots fade, and several tracks on one shared clock.
The original line is hidden by giving that one layer an own `_updatePath` and `_containsPoint`, and a canvas in the map container draws the part travelled, because the application shares one canvas for all layers and repainting it per frame would cost the whole tree. A track of 100,000 points draws in about 2 ms per frame. Nothing is saved and no geometry changes.
Editing points used to leave the hours misaligned with the points (one extra or one missing), and the track could not be played: `keepTrackTimes` now runs before every edit of a path.
`<gx:Track>` is read into the same place a GPX leaves its hours, so the playback, the trail and the point editing work on it with no change. A `<gx:MultiTrack>` is ONE line of several parts, because all of those work on a node with a single path.
The user asked for the hour in the points list to check the imported file, so it is shown as the file wrote it, never converted to local time or reformatted.
A track goes out to KML as `<gx:Track>` only if every point has its hour; otherwise as a plain line with the hours as data, as before.

## Tried and ruled out
- Knowing that a track was deleted from its layer's `remove` event: fails for a track that is switched off, because its layer is not on the map and says nothing. `scheduleSave` is the place every change of the tree goes through.
- Putting the bar inside the map: the map takes the arrow keys of whatever is within it, and the slider needs them.
- Plain fading dots for the trail: on a detailed base map they were lost among its symbols (an orange trail over orange labels looked missing). A thin white outline makes them readable.
- Searching each placemark's whole subtree for tracks: a subtree search per placemark is what makes a large KML slow to import. Only direct children are looked at.
- Letting the browser read any date typed in the list: it takes «12/09/2026» as 9 December. A new hour has to be ISO; one the file already had is accepted whatever its form, or accepting an untouched list would fail.
- Joining loose points that carry a date into a track: it means guessing which ones belong together. Left in the pending list.

## Watch out
- Real receivers write one hour far ahead, or go back. Dropping whatever is lower than the maximum so far throws away everything after one bad point; keeping the longest non-decreasing run loses only the bad one.
- Trail plots are thinned by index, not by distance from the head: otherwise they all jump at every frame.
- On a phone with the panel open there is only a strip of map, so the bar hides itself.
A track's point with bad coordinates must take its hour with it, or every later hour moves to the wrong point.
The layer that is on and the one that is off are built by two different paths that must give identical text; `tests/browser/lazy-layers.mjs` compares them.
