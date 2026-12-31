# Real track files

Tracks recorded by real programs and receivers, downloaded on 2026-12-29 from
public repositories, to check that KITE reads what the world writes. **None was
made for KITE.** They are cut to a few dozen points: only whole elements were
removed (points, stretches, tracks, waypoints; in a `<gx:Track>`, also the n-th entry of the
arrays that go with its points). Every line that is left is as it was in the
original, in its order.

Used by `tests/trackfiles.js` and `tests/browser/track-time.mjs`. To add one: a
free licence, its row here, its text in `licenses/` and its line in `FILES`.

| File | Written by | From (repository, commit, path) | Licence | What was kept |
|---|---|---|---|---|
| `garmin-mapsource-3-tracks.gpx` | Garmin MapSource 6.13.7 | [placemark/togeojson](https://github.com/placemark/togeojson) `d53a4e1`, `test/data/multitrackgpx.gpx` | BSD-2-Clause | Three `<trk>`, 12 of their points each |
| `expertgps-9-segments.gpx` | ExpertGPS 1.1.1 (GPX 1.0) | [placemark/togeojson](https://github.com/placemark/togeojson) `d53a4e1`, `test/data/blue_hills.gpx` | BSD-2-Clause | One `<trk>` of nine `<trkseg>` (one with a single point), up to 5 points each, and 2 waypoints |
| `strava-heart-rate.gpx` | Strava | [placemark/togeojson](https://github.com/placemark/togeojson) `d53a4e1`, `test/data/run_gpxtpx.gpx` | BSD-2-Clause | 20 points, with the heart rate in Garmin's extensions |
| `gpsbabel-with-and-without-hours.gpx` | GPSBabel (GPX 1.0) | [tkrajina/gpxpy](https://github.com/tkrajina/gpxpy) `f8a8a9c`, `test_files/korita-zbevnica.gpx` | Apache-2.0 | A `<trk>` with no points, one with no hours and two with them, 10 points each |
| `gpsbabel-same-hour.gpx` | GPSBabel (GPX 1.0) | [tkrajina/gpxpy](https://github.com/tkrajina/gpxpy) `f8a8a9c`, `test_files/Mojstrovka.gpx` | Apache-2.0 | 12 points, all of them at the same hour of 1901: a receiver with no clock |
| `my-tracks-multitrack.kml` | Google My Tracks (Android) | [hallahan/LeafletPlayback](https://github.com/hallahan/LeafletPlayback) `c37eb52`, `data/kml/mt-washington.kml` | BSD-2-Clause | One `<gx:MultiTrack>`: its first 5 `<gx:Track>` of 25, up to 10 points each |
| `my-tracks-coord-first.kml` | Google My Tracks (Android) | [placemark/togeojson](https://github.com/placemark/togeojson) `d53a4e1`, `test/data/multitrack.kml` | BSD-2-Clause | Whole: each `<gx:coord>` is written before its `<when>` |
| `opentracks-pause.kml` | OpenTracks (debug build) | [OpenTracksApp/OpenTracks](https://github.com/OpenTracksApp/OpenTracks) `3c23a9f`, `src/androidTest/res/raw/legacy_kml22_statistics_marker.kml` | Apache-2.0 | Whole: two stretches with a pause, and a marker at latitude 100. Its coordinates look changed on purpose by its authors |
| `opentracks-empty-coords.kml` | OpenTracks | [GPSBabel/gpsbabel](https://github.com/GPSBabel/gpsbabel) `6b0822b`, `reference/track/opentracks.kml` | GPL-2.0-or-later | Whole: `<gx:coord/>` with no coordinates where recording starts and stops |
| `flights-minneapolis.kml` | Flight tracks of Minneapolis–Saint Paul airport (macnoise.com) | [openlayers/ol2](https://github.com/openlayers/ol2) `76657c6`, `examples/kml-track.kml` | BSD-2-Clause | Four flights: one with no track, one whole (6 points) and two of 12 points. All the `<when>` first, offsets without minutes (`-05`), `<extrude>` |
