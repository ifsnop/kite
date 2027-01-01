/* The performance test (85-perf-test.js), the pure part, on the DELIVERED code: the route,
   the blocks of buildings that it needs against what the view keeps, and what a run
   gives. The run itself is in browser/perf-test.mjs.                       */
const { script, between } = require("./_extract");

const v = new Function(between("/* perf:pure begin */", "/* perf:pure end */")
  + "\nreturn { PERF_CENTRE, PERF_RADIUS_M, PERF_LAP, perfStop, perfResult };")();

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} and ${b}`);

/* ---------- The route ---------- */
const metres = ([x1, y1], [x2, y2]) => Math.hypot((x2 - x1) * 111320 * Math.cos(40.4168 * Math.PI / 180), (y2 - y1) * 111320);
const stops = Array.from({ length: v.PERF_LAP * 2 + 1 }, (_, k) => v.perfStop(k));
stops.forEach((s, k) => {
  near(metres(v.PERF_CENTRE, s.center), v.PERF_RADIUS_M, 0.1, `stop ${k}, metres from the Puerta del Sol`);
  ok(s.bearing === k * 60 % 360 && s.zoom === stops[0].zoom && s.pitch === stops[0].pitch, `stop ${k}: turning, always as high and as tilted: ${JSON.stringify(s)}`);
});
for (let k = 0; k < v.PERF_LAP; k++) {
  near(metres(stops[k].center, stops[k + v.PERF_LAP].center), 0, 1e-6, `stop ${k} of the second turn is that of the first, already downloaded`);
  near(metres(stops[k].center, stops[k + 1].center), 80, 0.1, `leg ${k}, as long as the others`);
}

/* The blocks of a turn were measured in the page, with five shapes of window: 31 at most */
const keeps = name => Number(script.match(new RegExp(`const ${name} = (\\d+);`))[1]);
ok(keeps("ROOFS_KEEP") >= 31 && keeps("BUILDINGS_KEEP_TILES") >= 31, "the view keeps the blocks of a whole turn: they are not asked for again while measuring");

/* ---------- What a run gives ---------- */
const even = v.perfResult(Array(600).fill(20));
ok(even.frames === 600 && even.ms === 20 && even.slow === 20, "an even run: " + JSON.stringify(even));
const rough = v.perfResult([...Array(198).fill(10), 500, 300]);
near(rough.ms, 2780 / 200, 1e-9, "the mean is time over frames");
ok(rough.slow === 400, "the slowest 1 %: two of two hundred: " + rough.slow);
ok(v.perfResult([30, 40]).slow === 40, "with few frames, the slowest one");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("PERF TEST TESTS OK");
