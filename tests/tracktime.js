/* Tracks in time (78-track-time.js): the pure part. The clock's timeline out of
   hours that a real receiver writes badly, the position between points, the
   plots of the trail, and the hours that follow the points after an edit.
   The bar and the canvas are in tests/browser/track-time.mjs.              */
const { between, constDecl } = require("./_extract");
const T = new Function(constDecl("trackIso") + constDecl("trackMs") + between("/* ===== Track time: pure part ===== */", "/* ===== Track time: layers and drawing ===== */")
  + "\nreturn { trackTimeLists, longestNonDecreasing, buildTrackTimeline, trackIndexAt, trackPositionAt, trackTrailPlots, trackPlotPoints, alignTrackTimes, TRACK_SPEEDS, TRACK_PLOTS_MAX, TRACK_PLOT_GAP_PX };")();
let failed = false;
const ok = (c, m) => { if (!c) { failed = true; console.error("FAIL: " + m); process.exitCode = 1; } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const T0 = Date.parse("2026-09-12T07:00:00Z");
const iso = s => new Date(T0 + s * 1000).toISOString();
const line = (...lngs) => lngs.map(lng => ({ lat: 0, lng }));
const secs = tl => [...tl.t].map(t => Math.round((t - T0) / 1000));
const lngOf = p => Math.round((p.x / 256 * 360 - 180) * 1e6) / 1e6;

eq(T.TRACK_SPEEDS, [0.5, 1, 2, 5, 10, 60, 300], "the speeds that were asked for");

/* ---------- The timeline ---------- */
let tl = T.buildTrackTimeline([line(0, 1, 2)], [iso(0), iso(10), iso(20)]);
eq(secs(tl), [0, 10, 20], "one line, flat list");
eq([tl.start, tl.end], [T0, T0 + 20000], "its range");
eq([...tl.first], [1, 0, 0], "one start of line");

tl = T.buildTrackTimeline([line(0, 1, 4)], [iso(0), null, iso(40)]);
eq(secs(tl), [0, 10, 40], "a point with no hour takes one by distance");
tl = T.buildTrackTimeline([line(0, 0, 0)], [iso(0), null, iso(40)]);
eq(secs(tl), [0, 0, 40], "standing still there is no distance to share, and no NaN");
tl = T.buildTrackTimeline([line(0, 1, 2, 3)], [null, iso(10), iso(20), null]);
eq(secs(tl), [10, 10, 20, 20], "with no hour at the ends: the nearest known one");

tl = T.buildTrackTimeline([line(0, 1, 2, 3, 4)], [iso(0), iso(9e6), iso(20), iso(30), iso(40)]);
eq(secs(tl), [0, 10, 20, 30, 40], "one hour far ahead does not spoil what follows");
tl = T.buildTrackTimeline([line(0, 1, 2, 3, 4)], [iso(0), iso(10), iso(-500), iso(30), iso(40)]);
eq(secs(tl), [0, 10, 20, 30, 40], "nor does one that goes back");

tl = T.buildTrackTimeline([line(5, 6), line(0, 1)], [[iso(100), iso(110)], [iso(0), iso(10)]]);
eq([secs(tl), [...tl.first]], [[0, 10, 100, 110], [1, 0, 1, 0]], "lines go in the order of their hours, not of the file");
tl = T.buildTrackTimeline([line(0, 1), line(2, 3), line(4, 5)], [[iso(0), iso(10)], [null, null], [iso(50), iso(60)]]);
ok(secs(tl).every((t, i, a) => i === 0 || t >= a[i - 1]) && secs(tl)[2] === 10, "a line with no hours goes with the one before: " + secs(tl));

tl = T.buildTrackTimeline([line(0, 1, 2)], [["2026-09-12T02:00:00-05", "2026-09-12T02:00:10-0500", "2026-09-12T02:00:20.0-05:00"]]);
eq(secs(tl), [0, 10, 20], "an offset without its minutes or its colon is still an hour");

/* What cannot be played, or comes wrong from outside */
for (const [why, rings, times] of [
  ["no hours", [line(0, 1)], [null, null]], ["all the same hour", [line(0, 1)], [iso(5), iso(5)]],
  ["not a list", [line(0, 1)], "2026"], ["fewer hours than points", [line(0, 1, 2)], [iso(0), iso(1)]],
  ["other number of lines", [line(0, 1)], [[iso(0), iso(1)], [iso(2)]]], ["not dates", [line(0, 1)], ["x", {}]],
  ["numbers", [line(0, 1)], [1, 2]], ["empty", [], []]]) ok(T.buildTrackTimeline(rings, times) === null, "nothing to play: " + why);

/* The longest run, against brute force */
let seed = 7;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
for (let k = 0; k < 200; k++) {
  const v = Array.from({ length: 1 + rnd(9) }, () => rnd(6));
  const kept = v.filter((_, i) => T.longestNonDecreasing(v)[i]);
  let best = 0;
  for (let mask = 1; mask < 1 << v.length; mask++) {
    const sub = v.filter((_, i) => mask >> i & 1);
    if (sub.every((x, i) => !i || x >= sub[i - 1])) best = Math.max(best, sub.length);
  }
  if (kept.length !== best || !kept.every((x, i) => !i || x >= kept[i - 1])) { ok(false, `longest run of ${v}: ${kept}`); break; }
}

/* ---------- The position ---------- */
tl = T.buildTrackTimeline([line(0, 1, 2), line(10, 11)], [[iso(0), iso(10), iso(20)], [iso(100), iso(110)]]);
const at = s => T.trackPositionAt(tl, T0 + s * 1000);
ok(at(-1) === null, "nothing before the start");
eq([at(0), at(5), at(10), at(19)].map(lngOf), [0, 0.5, 1, 1.9], "between two points, in proportion");
eq([at(60), at(100), at(105), at(999)].map(lngOf), [2, 10, 10.5, 11], "between two lines it waits, and at the end it stays");
eq(T.trackIndexAt(tl, T0 + 20000), 2, "the last point reached");

/* ---------- The trail ---------- */
const many = 2000;
tl = T.buildTrackTimeline([line(...Array.from({ length: many }, (_, i) => i / 1000))], Array.from({ length: many }, (_, i) => iso(i)));
const plots = (s, span, scale) => T.trackTrailPlots(tl, T0 + s * 1000, span * 1000, scale);
let p = plots(1000, 10, 1e6);
eq(p.map(x => x.i), [991, 992, 993, 994, 995, 996, 997, 998, 999, 1000], "with room, every point of the last 10 s");
ok(p[9].age === 0 && Math.abs(p[0].age - 0.9) < 1e-9 && p.every((x, i) => !i || x.age < p[i - 1].age), "the older, the more age");
const px = 256 / 360 / 1000, scale = 1 / px; /* one pixel between points */
p = plots(1000, 600, scale);
const step = p[1].i - p[0].i;
ok(step >= T.TRACK_PLOT_GAP_PX && step <= 2 * T.TRACK_PLOT_GAP_PX && p.every((x, k) => !k || x.i - p[k - 1].i === step), "crowded: evenly, one every few pixels: " + step);
/* Played frame by frame, a plot comes in at the head and leaves at the tail, and never blinks in between */
const blinks = (t, span, sc, stepMs) => {
  let prev = null, n = 0;
  for (let at = t.start; at <= t.end + span; at += stepMs) {
    const now = new Set(T.trackTrailPlots(t, at, span, sc).map(x => x.i));
    if (prev) {
      for (const i of prev) if (t.t[i] > at - span && !now.has(i)) n++;
      for (const i of now) if (t.t[i] <= at - stepMs && !prev.has(i)) n++;
    }
    prev = now;
  }
  return n;
};
/* a stop, a slow climb and a fast descent, again and again: what made them blink */
const pace = Array.from({ length: 4000 }, (_, i) => [0, 0.3, 1, 9, 2][Math.floor(i / 97) % 5]);
let run = 0;
const uneven = T.buildTrackTimeline([line(...pace.map(d => (run += d) / 1000))], pace.map((_, i) => iso(i)));
for (const k of [0.1, 0.5, 1, 4]) eq(blinks(uneven, 300000, scale * k, 1000), 0, "no plot blinks as it plays, at scale " + k);
eq(T.trackPlotPoints(uneven, 300000, 2 ** 12 * 0.8), T.trackPlotPoints(uneven, 300000, 2 ** 12 * 1.3), "nor changes while zooming, around the same whole zoom");
/* The cap is one for the whole track, so it does not make them blink either */
const dense = T.buildTrackTimeline([line(...Array.from({ length: 9000 }, (_, i) => i / 1000))], Array.from({ length: 9000 }, (_, i) => iso(i)));
const most = Math.max(...[1000, 4000, 8000].map(s => T.trackTrailPlots(dense, T0 + s * 1000, 3600000, 1e9).length));
ok(most <= T.TRACK_PLOTS_MAX && most > T.TRACK_PLOTS_MAX / 2 && blinks(dense, 3600000, 1e9, 7000) === 0, "with a cap, and still: " + most);
eq(plots(-5, 60, scale), [], "no trail before the start");
eq(T.trackTrailPlots(tl, T0 + 1e7, 60000, scale), [], "nor long after the end");

/* ---------- The hours after an edit ---------- */
const P = line(0, 1, 2, 3, 4), H = ["a", "b", "c", "d", "e"];
const align = (...lngs) => T.alignTrackTimes(P, H, line(...lngs)).map(x => x || "-").join("");
eq(align(0, 1, 2, 3, 4), "abcde", "nothing changed");
eq(align(0, 1, 2.5, 3, 4), "abcde", "a point that moves keeps its hour");
eq(align(9, 8, 7, 6, 5), "abcde", "and all of them");
eq(align(0, 1, 3, 4), "abde", "a deleted point takes its own away");
eq(align(1, 2, 3, 4), "bcde", "the first one too");
eq(align(0, 1, 1.5, 2, 3, 4), "ab-cde", "a new one has none");
eq(align(0, 1, 2, 3, 4, 5), "abcde-", "nor at the end");
eq(align(0, 2, 3, 3.5, 4), "acd-e", "one deleted and one added: as many points, and none shifted");
eq(align(0.0000009, 1, 2, 4), "abce", "the rounding of the list editor is the same point");
eq(align(7), "-", "nothing in common");

if (!failed) console.log("TRACK TIME TESTS OK");
