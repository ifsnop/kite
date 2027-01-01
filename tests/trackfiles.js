/* Tracks recorded by REAL programs and receivers (tests/fixtures/tracks, whose
   README says where each one comes from): Garmin MapSource, ExpertGPS, GPSBabel,
   Strava, My Tracks, OpenTracks and an airport's flight tracks. What KITE reads
   is compared with a second reading of the raw text, by regular expression, so
   that the importer is not its own judge; the literals below were copied from
   the files by hand. Then each track is played and exported, and read back.
   The same files go through the page in tests/browser/track-time.mjs.      */
const fs = require("fs");
const path = require("path");
const { DOMParser } = require("@xmldom/xmldom");
const { fn, between, constDecl } = require("./_extract");
let failed = false;
const ok = (c, m) => { if (!c) { failed = true; console.error("FAIL: " + m); process.exitCode = 1; } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const L = { latLng: (lat, lng) => ({ lat, lng }) };
const K = new Function("L", "DOMParser", [
  constDecl("LEAFLET_PIN"), constDecl("NO_ICON"), constDecl("DEFAULT_MARKER_STYLE"), constDecl("MAX_REPORT_DETAIL"),
  constDecl("GPX_TEXT_FIELDS"), constDecl("EARTH_R"), constDecl("toRad"), constDecl("toDeg"),
  between("/* Nombre sin prefijo", "/* Crea las capas Leaflet de un placemark"), constDecl("GEO_ROUND"), constDecl("geoNum"), constDecl("geoPos"), fn("buildPlacemarkGeo"),
  "const parseKmlDocument = text => ({ xml: new DOMParser({ onError() {} }).parseFromString(text, 'text/xml'), repaired: [] });",
  fn("makeImportReport"), fn("gpxPosition"), fn("gpxTime"), fn("gpxProps"), fn("gpxLine"), fn("gpxToGeoJson"),
  between("/* ===== Track time: pure part ===== */", "/* ===== Track time: layers and drawing ===== */"),
  fn("destPoint"), fn("arcPoints"), fn("normalizePathStyle"), fn("stringifyPropValue"),
  between("const EXPORT_PATH_SEP", "/* ---------- Descarga"),
  "return { gpxToGeoJson, makeImportReport, parseKmlDocument, elsByTag, directChildText, buildStyleIndex, placemarkStyle, placemarkGeomEls, buildPlacemarkGeo, buildTrackTimeline, trackPositionAt, recordsToKml, recordsToGeoJson };"
].join("\n"))(L, DOMParser);

/* A file as KITE reads it → { tracks: [Feature with its hours or lines], others, report } */
function read(name, text) {
  const report = K.makeImportReport(name);
  let features;
  if (name.endsWith(".gpx")) features = K.gpxToGeoJson(text, report).features;
  else {
    const { xml } = K.parseKmlDocument(text), index = K.buildStyleIndex(xml);
    features = K.elsByTag(xml, "Placemark").flatMap(pm => {
      const els = K.placemarkGeomEls(pm), style = K.placemarkStyle(pm, index);
      const { geo } = K.buildPlacemarkGeo(pm, style, report, els);
      return (geo ? geo.features : []).map(f => ({ ...f, name: K.directChildText(pm, "name"), color: style.color }));
    });
  }
  return { tracks: features.filter(f => f.geometry && /LineString$/.test(f.geometry.type)), others: features.length, report };
}
const load = name => { const text = fs.readFileSync(path.join(__dirname, "fixtures", "tracks", name), "utf8"); return { text, ...read(name, text) }; };
/* A layer keeps six decimals (some 10 cm), as Leaflet writes them */
const six = v => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === "number" ? Math.round(x * 1e6) / 1e6 : x));
const lines = g => (g.type === "LineString" ? [g.coordinates] : g.coordinates);
const hours = f => { const t = f.properties.coordTimes; return t === undefined ? null : f.geometry.type === "LineString" ? [t] : t; };
const timeline = f => K.buildTrackTimeline(lines(f.geometry).map(l => l.map(([lng, lat]) => ({ lat, lng }))), f.properties.coordTimes);

/* The second reading: every stretch of the raw text as [[lng, lat, alt], hour], in order */
const rawGpx = text => [...text.matchAll(/<trkseg>(.*?)<\/trkseg>/gs)].map(s => [...s[1].matchAll(/<trkpt\b([^>]*)>(.*?)<\/trkpt>/gs)].map(([, at, body]) => [
  [+at.match(/lon="([^"]*)"/)[1], +at.match(/lat="([^"]*)"/)[1], +body.match(/<ele>(.*?)<\/ele>/)[1]], (body.match(/<time>(.*?)<\/time>/) || [])[1] || null]));
const rawKml = text => [...text.matchAll(/<gx:Track>(.*?)<\/gx:Track>/gs)].map(t => {
  const when = [...t[1].matchAll(/<when>(.*?)<\/when>/g)].map(m => m[1]);
  return [...t[1].matchAll(/<gx:coord(?:\s*\/>|>(.*?)<\/gx:coord>)/g)].map((m, i) => [m[1] ? m[1].split(" ").map(Number) : null, when[i]]).filter(p => p[0]);
});

/* name, [points of each stretch] of each track, hours it lasts (s; null: not playable), notes the import gives */
const FILES = {
  "garmin-mapsource-3-tracks.gpx": [["Tag 1", [12], 112], ["Tag 2", [12], 142], ["Tag 3", [12], 78]],
  "expertgps-9-segments.gpx": [["BIG LOOP", [5, 5, 5, 3, 2, 3, 5, 5], 9753]],
  "strava-heart-rate.gpx": [["Greeting SF with a dumb, dumb route", [20], 19]],
  "gpsbabel-with-and-without-hours.gpx": [["03-OCT-10 #2", [10], null], ["ACTIVE LOG", [10], 859], ["ACTIVE LOG #2", [10], 1154]],
  "gpsbabel-same-hour.gpx": [[undefined, [12], null]],
  "my-tracks-multitrack.kml": [["6/15/2013 9:30am", [8, 2, 2, 2, 10], 812]],
  "my-tracks-coord-first.kml": [["8/8/2013 17:20", [16], 16]],
  "opentracks-pause.kml": [["2020-11-28 18:06", [3, 3], 58.469]],
  "opentracks-empty-coords.kml": [["Wurmlinger Kapelle", [2], 11052.022]],
  "flights-minneapolis.kml": [["E170", [12], 51], ["B752", [6], 20], ["TEX2", [12], 50]]
};
const dir = path.join(__dirname, "fixtures", "tracks");
eq(fs.readdirSync(dir).filter(f => /\.(gpx|kml)$/.test(f)).sort(), Object.keys(FILES).sort(), "every file of the folder is tested");
const origins = fs.readFileSync(path.join(dir, "README.md"), "utf8");

const got = {};
for (const [name, want] of Object.entries(FILES)) {
  const r = got[name] = load(name);
  ok(origins.includes("`" + name + "`"), name + ": its origin and licence are in the README");
  eq(r.tracks.map(f => [f.name || f.properties.name, lines(f.geometry).map(l => l.length)]), want.map(w => [w[0], w[1]]), name + ": tracks and points");

  /* Point by point, hour by hour, against the raw text (a stretch of one point is not a line) */
  const raw = (name.endsWith(".gpx") ? rawGpx : rawKml)(r.text).filter(s => s.length > 1);
  eq(six(r.tracks.flatMap(f => lines(f.geometry))), six(raw.map(s => s.map(p => p[0]))), name + ": every coordinate and altitude");
  eq(r.tracks.flatMap(f => hours(f) || lines(f.geometry).map(l => l.map(() => null))), raw.map(s => s.map(p => p[1])), name + ": every hour, as the file writes it");

  r.tracks.forEach((f, i) => {
    const tl = timeline(f), secs = want[i][2];
    ok(secs === null ? tl === null : tl && (tl.end - tl.start) / 1000 === secs, `${name}, ${want[i][0]}: it lasts ${secs} s: ${tl && (tl.end - tl.start) / 1000}`);
    if (tl) ok(tl.t.every((t, k) => Number.isFinite(t) && (!k || t >= tl.t[k - 1])) && K.trackPositionAt(tl, (tl.start + tl.end) / 2), `${name}, ${want[i][0]}: it can be played`);
  });

  /* Out to KML and back, and to GeoJSON: the same points at the same moments */
  const recs = r.tracks.map((f, i) => ({ t: "layer", name: "T" + i, checked: true, style: null, geo: { type: "FeatureCollection", features: [f] } }));
  const moments = f => (!hours(f) ? null : hours(f).map(l => l.map(t => (t ? Date.parse(t.replace(/(T[^+-]*[+-]\d\d)$/, "$1:00")) : null))));
  const back = read(name.replace(/gpx$/, "kml"), K.recordsToKml(recs).text).tracks;
  const whole = f => [lines(f.geometry), moments(f), f.kiteAlt, f.kiteExt];
  /* An altitude without a mode (any GPX) goes out as the absolute it is read as */
  const told = f => ({ ...f, kiteAlt: f.kiteAlt || (lines(f.geometry).flat().some(p => p[2]) ? "abs" : undefined) });
  eq(six(back.map(whole)), six(r.tracks.map(told).map(whole)), name + ": out to KML and back");
  eq(JSON.parse(K.recordsToGeoJson(recs).text).features.map(f => [f.geometry, f.properties.coordTimes]), r.tracks.map(f => [f.geometry, f.properties.coordTimes]), name + ": out to GeoJSON");
}

/* ---------- What is particular to each one ---------- */
const one = (name, i = 0) => got[name].tracks[i];
eq(one("garmin-mapsource-3-tracks.gpx").geometry.coordinates[0], [8.1783223, 48.2805591, 258.7319336], "MapSource: lat before lon in the file, lon first here");
eq(one("garmin-mapsource-3-tracks.gpx").properties.coordTimes[0], "2008-07-12T09:58:23Z", "MapSource: its first hour, and not that of <metadata>");
ok(got["expertgps-9-segments.gpx"].others === 3, "ExpertGPS: its two waypoints come in with the track");
ok(!/gpxtpx|111/.test(JSON.stringify(one("strava-heart-rate.gpx").properties)), "Strava: the heart rate of the extensions is not taken for anything else");
eq(new Set(one("gpsbabel-same-hour.gpx").properties.coordTimes.map(t => t.slice(0, 19))).size, 1, "GPSBabel: one same hour for all, kept, with nothing to play");
eq(one("my-tracks-coord-first.kml").properties.coordTimes.slice(0, 2), ["2013-08-08T15:24:47.000Z", "2013-08-08T15:24:48.000Z"], "My Tracks: <gx:coord> written before its <when>");
eq(["my-tracks-multitrack.kml", "my-tracks-coord-first.kml", "opentracks-pause.kml"].map(n => one(n).kiteAlt), ["abs", "abs", "abs"], "My Tracks and OpenTracks: the <altitudeMode> written once, in the <gx:MultiTrack>");
eq(got["opentracks-empty-coords.kml"].report.badTrackPoints, 2, "OpenTracks: the empty <gx:coord/> of a pause are counted");
eq(one("opentracks-empty-coords.kml").properties.coordTimes, ["2021-03-02T09:30:41.890Z", "2021-03-02T12:34:53.912Z"], "and take their hours with them");
const flight = one("flights-minneapolis.kml");
eq([flight.properties.coordTimes[1], flight.kiteAlt, flight.kiteExt, flight.color], ["2010-05-01T13:00:04-05", "abs", true, "#ff0000"], "a flight: offset without minutes, absolute altitude, wall and style");
eq(new Date(timeline(flight).start).toISOString(), "2010-05-01T18:00:00.000Z", "and that offset counts: 13:00 -05 is 18:00 UTC");

/* ---------- A real track that loses an hour: noticed, worked out to play it, and never written ---------- */
{
  const name = "my-tracks-multitrack.kml", { text } = got[name], gone = "2013-06-15T16:30:27.000Z"; /* the 6th point of the first stretch */
  ok(text.split(`<when>${gone}</when>`).length === 2, "the hour to take away is there once");
  for (const empty of ["<when/>", "<when></when>"]) {
    const r = read(name, text.replace(`<when>${gone}</when>`, empty)), f = r.tracks[0], first = f.properties.coordTimes[0];
    eq([r.report.untimedTrackPoints, first[5], first[4], first[6]], [1, null, "2013-06-15T16:30:11.000Z", "2013-06-15T16:30:32.724Z"], "only that point is without its hour, and it is counted: " + empty);
    /* By distance between the one before and the one after, worked out here on the plane (some metres) */
    const l = f.geometry.coordinates[0], d = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos(44.5494 * Math.PI / 180), a[1] - b[1]);
    const from = Date.parse(first[4]), to = Date.parse(first[6]), want = from + (to - from) * d(l[4], l[5]) / (d(l[4], l[5]) + d(l[5], l[6]));
    const tl = timeline(f);
    ok(Math.abs(tl.t[5] - want) < 50, `to play it, its hour goes by distance: ${tl.t[5] - want} ms off`);
    const out = K.recordsToKml([{ t: "layer", name: "T", checked: true, style: null, geo: { type: "FeatureCollection", features: [f] } }]).text;
    ok(out.split("<when/>").length === 2 && !out.includes(new Date(tl.t[5]).toISOString()), "saved without it, as it came");
    eq(read(name, out).tracks[0].properties.coordTimes, f.properties.coordTimes, "and read back the same");
  }
  eq(Object.keys(got).filter(n => got[n].report.untimedTrackPoints), [], "no notice for files with all their hours");
}

if (!failed) console.log("REAL TRACK FILES TESTS OK");
