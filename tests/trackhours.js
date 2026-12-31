/* «Poner horas…» (79-track-hours.js): the pure part. The hours shared out by
   distance, what the form accepts, and the browser's time zone in and UTC out,
   across a change to summer time. The dialog is in tests/browser/track-hours.mjs. */
process.env.TZ = "Europe/Madrid"; /* before the first Date: the zone is what is tested */
const { between, constDecl } = require("./_extract");
const H = new Function("tr", constDecl("trackIso") + constDecl("trackMs") + constDecl("TRACK_ISO_RE")
  + between("/* ===== Track time: pure part ===== */", "/* ===== Track time: layers and drawing ===== */").replace(/const TRACK_ISO_RE.*\n/, "")
  + between("/* ===== Track hours: pure part ===== */", "/* ===== Track hours: layers ===== */")
  + "\nreturn { TRACK_ISO_RE, TRACK_SPEED_UNITS, trackUtc, trackHourToUtc, trackHoursByDistance, trackHoursPlan, trackZoneOffset, buildTrackTimeline, trackMs };")(s => s);
let failed = false;
const ok = (c, m) => { if (!c) { failed = true; console.error("FAIL: " + m); process.exitCode = 1; } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
ok(new Date("2026-07-01T12:00:00").getTimezoneOffset() === -120, "this machine knows the zone of the test");

const T0 = Date.parse("2026-09-12T07:00:00Z");
const line = (...xs) => xs.map(x => ({ lat: 0, lng: x }));
const dist = (a, b) => Math.abs(a.lng - b.lng) * 1000; /* 1 unit = 1 km */

/* ---------- Shared out by distance ---------- */
eq(H.trackHoursByDistance([line(0, 1, 4)], T0, T0 + 40000, dist), [["2026-09-12T07:00:00Z", "2026-09-12T07:00:10Z", "2026-09-12T07:00:40Z"]], "each point at its distance, in UTC");
eq(H.trackHoursByDistance([line(0, 1), line(9, 10)], T0, T0 + 20000, dist), [["2026-09-12T07:00:00Z", "2026-09-12T07:00:10Z"], ["2026-09-12T07:00:10Z", "2026-09-12T07:00:20Z"]], "the jump between two lines takes no time");
eq(H.trackHoursByDistance([line(0, 1, 3)], T0, T0 + 1000, dist)[0][1], "2026-09-12T07:00:00.333Z", "milliseconds only when there are any");
eq(H.trackHoursByDistance([line(0, 0, 2)], T0, T0 + 1000, dist)[0].slice(0, 2), ["2026-09-12T07:00:00Z", "2026-09-12T07:00:00Z"], "a repeated point takes no time");
eq(H.trackHoursByDistance([line(3, 3)], T0, T0 + 1000, dist), null, "no length, nothing to share");
/* What it writes is what the clock plays: the ends are exact and nothing goes back */
const long = [line(...Array.from({ length: 5000 }, (_, i) => i / 7)), line(...Array.from({ length: 300 }, (_, i) => 900 + i / 3))];
const lists = H.trackHoursByDistance(long, T0, T0 + 3600000, dist), tl = H.buildTrackTimeline(long, lists);
ok(tl.start === T0 && tl.end === T0 + 3600000 && lists.flat().every(t => H.TRACK_ISO_RE.test(t)) && lists.flat().every((t, i, a) => !i || H.trackMs(a[i - 1]) <= H.trackMs(t)), "the clock plays it from start to end");

/* ---------- What the form asks for ---------- */
const plan = (o, total = 36000) => H.trackHoursPlan({ start: T0, mode: "speed", speed: 36, unit: "kmh", arrival: NaN, ...o }, total);
eq(plan({}), { start: T0, end: T0 + 3600000, speed: 10 }, "36 km at 36 km/h: one hour");
eq(plan({ speed: 10, unit: "ms" }).end, T0 + 3600000, "the same in m/s");
eq(plan({ speed: 60, unit: "kt" }, 1852).end, T0 + 60000, "60 kt: one mile a minute");
eq(plan({ speed: 60, unit: "mph" }, 1609.344).end, T0 + 60000, "and 60 mph");
eq(plan({ mode: "arrival", arrival: T0 + 7200000, speed: NaN }), { start: T0, end: T0 + 7200000, speed: 5 }, "with the arrival, the speed comes out");
for (const [o, total, re, why] of [
  [{ start: NaN }, 36000, /salida/, "no start"], [{ speed: 0 }, 36000, /velocidad/, "speed 0"], [{ speed: -5 }, 36000, /velocidad/, "a negative speed"],
  [{ speed: NaN }, 36000, /velocidad/, "no speed"], [{ mode: "arrival" }, 36000, /llegada/, "no arrival"], [{ mode: "arrival", arrival: T0 }, 36000, /después/, "arrival at the start"],
  [{ mode: "arrival", arrival: T0 - 1 }, 36000, /después/, "arrival before the start"], [{}, 0, /mismo sitio/, "no distance"], [{ speed: 1e12 }, 1, /no dura/, "so fast that it lasts nothing"],
  [{ speed: 1e-9 }, 36000, /calendario/, "so slow that it leaves the calendar"], [{ start: Date.UTC(500, 0, 1) }, 36000, /calendario/, "a year 500"]
]) ok(re.test(plan(o, total).why || ""), `${why}: ${JSON.stringify(plan(o, total))}`);

/* ---------- The browser's zone in, UTC out ---------- */
eq(H.trackHourToUtc("2026-07-01T09:00:00"), "2026-07-01T07:00:00Z", "summer time in Madrid");
eq(H.trackHourToUtc("2026-01-01T09:00"), "2026-01-01T08:00:00Z", "winter time, without seconds");
for (const t of ["2026-07-01T09:00:00Z", "2026-07-01T09:00:00-05", "2026-07-01T09:00:00+02:00", "2026-07", "2026-07-01"]) eq(H.trackHourToUtc(t), t, "with its zone, or with no hour, it is left alone");
eq([Date.UTC(2026, 6, 1), Date.UTC(2026, 0, 1)].map(H.trackZoneOffset), ["UTC+2", "UTC+1"], "the offset said is the one of that date");
/* Across the change to summer time, an hour of travel is an hour */
const night = new Date("2026-03-29T01:30:00").getTime();
eq(H.trackHoursByDistance([line(0, 1)], night, plan({ start: night }).end, dist)[0], ["2026-03-29T00:30:00Z", "2026-03-29T01:30:00Z"], "leaving half an hour before the change");

if (!failed) console.log("TRACK HOURS TESTS OK");
