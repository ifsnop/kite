/* The progress of what the view is loading (09-load-progress.js), the pure part, on the
   DELIVERED code: what counts, when the line shows, that it does not go backwards and
   the estimate of the time left. The two maps, with real requests held back, are in
   browser/load-progress.mjs.                                               */
const { between } = require("./_extract");

const v = new Function(between("/* loads:pure begin */", "/* loads:pure end */")
  + "\nreturn { LOAD_SHOW_MS, LOAD_SETTLE_MS, LOAD_LABEL_MS, loadsNew, loadStart, loadEnd, loadSync, loadLeft, loadState, loadLeftText };")();

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)}`);
const start = (l, n, kind = "tile", now = 0, from = 0) => { for (let i = 0; i < n; i++) v.loadStart(l, kind + (i + from), kind, now); };

/* ---------- 1. Answered out of all ---------- */
let l = v.loadsNew();
ok(v.loadState(l, 0) === null, "nothing asked for, nothing to show");
start(l, 4);
same(v.loadState(l, v.LOAD_SHOW_MS - 1), { shown: false }, "what is quick does not show");
v.loadEnd(l, "tile0", 400);
let st = v.loadState(l, 500);
same([st.shown, st.done, st.total, st.ratio], [true, 1, 4, 0.25], "one of four");
v.loadStart(l, "tile1", "tile", 500);
ok(v.loadState(l, 500).total === 4, "the same request asked for twice is one");
v.loadEnd(l, "other", 500);
ok(v.loadState(l, 500).done === 1, "an answer nobody waited for does not count");

/* More requests on the way: the count is the true one, the line does not go back */
start(l, 12, "tile", 600, 10);
st = v.loadState(l, 700);
same([st.done, st.total, st.ratio], [1, 16, 0.25], "more are asked for: the count says so and the line waits");

/* What the camera leaves behind goes out of the total and is not an answer */
for (let i = 10; i < 22; i++) v.loadEnd(l, "tile" + i, 800, false);
st = v.loadState(l, 800);
same([st.done, st.total], [1, 4], "what is no longer wanted leaves the total");

/* ---------- 2. The end ---------- */
for (const k of ["tile1", "tile2", "tile3"]) v.loadEnd(l, k, 1000);
ok(v.loadState(l, 1000 + v.LOAD_SETTLE_MS - 1).ratio === 1, "all in: full for a moment");
ok(v.loadState(l, 1000 + v.LOAD_SETTLE_MS) === null && !l.open, "and then nothing");
start(l, 2, "tile", 5000);
st = v.loadState(l, 5400);
same([st.done, st.total, st.ratio], [0, 2, 0], "the next load starts from zero");

/* All in before the line was due: it must not come up, full, while it waits to be sure */
l = v.loadsNew();
start(l, 3);
for (const k of ["tile0", "tile1", "tile2"]) v.loadEnd(l, k, v.LOAD_SHOW_MS - 50);
same(v.loadState(l, v.LOAD_SHOW_MS + 50), { shown: false }, "a quick load does not flash at the end");
v.loadStart(l, "tile3", "tile", v.LOAD_SHOW_MS + 60);
ok(v.loadState(l, v.LOAD_SHOW_MS + 70).shown, "and if it goes on, it is shown");

/* Tiles that ask for more tiles: a gap shorter than the wait is the same load */
l = v.loadsNew();
start(l, 1);
v.loadEnd(l, "tile0", 1000);
v.loadStart(l, "tile9", "tile", 1200);
same([v.loadState(l, 1300).done, v.loadState(l, 1300).total], [1, 2], "a short gap does not end the load");

/* ---------- 3. The time left, by kind ---------- */
l = v.loadsNew();
start(l, 10);
start(l, 4, "blocks");
ok(v.loadLeft(l, 1000) === null, "with no answer there is no telling");
for (let i = 0; i < 9; i++) v.loadEnd(l, "tile" + i, 1000);
ok(v.loadLeft(l, 1000) === null, "nor while the slow ones have not given any");
v.loadEnd(l, "blocks0", 5000);
ok(v.loadLeft(l, 5000) === 15, "one block in 5 s and three to go: 15 s, however fast the tiles were: " + v.loadLeft(l, 5000));
for (const k of ["blocks1", "blocks2", "blocks3"]) v.loadEnd(l, k, 5000);
ok(Math.abs(v.loadLeft(l, 9000) - 1) < 1e-9, "only the kinds with something pending: " + v.loadLeft(l, 9000));
v.loadEnd(l, "tile9", 9000);
ok(v.loadLeft(l, 9000) === 0, "nothing pending, nothing left");
l = v.loadsNew();
start(l, 60);
for (let i = 0; i < 40; i++) v.loadEnd(l, "tile" + i, 100);
for (let i = 40; i < 50; i++) v.loadEnd(l, "tile" + i, 100 + (i - 39) * 1000);
ok(v.loadLeft(l, 10100) === 10, "the pace is that of the last ones, not of forty that were in the cache: " + v.loadLeft(l, 10100));
same([null, 0.4, 1.2, 9.1, 12, 13, 88, 120, 170].map(v.loadLeftText),
  ["", "", "quedan unos 2 s", "quedan unos 10 s", "quedan unos 10 s", "quedan unos 15 s", "quedan unos 90 s", "quedan unos 2 min", "quedan unos 3 min"], "the text");

/* ---------- 4. A list of what is pending (the blocks of the Cadastre) ---------- */
l = v.loadsNew();
const answered = new Set();
const sync = (keys, now) => v.loadSync(l, "blocks", keys, k => answered.has(k), now);
v.loadStart(l, "t", "tile", 0);
sync(["a", "b", "c"], 0);
answered.add("a");
sync(["b", "c"], 1000);
st = v.loadState(l, 1000);
same([st.done, st.total], [1, 4], "one that is no longer pending was answered");
sync(["c", "d"], 2000);
st = v.loadState(l, 2000);
same([st.done, st.total], [1, 4], "one left behind goes out, one new comes in, and the tiles are not touched");
sync([], 3000);
same([v.loadState(l, 3000).done, v.loadState(l, 3000).total], [1, 2], "leaving the place drops them all");

if (failed) { console.error(`${failed} comprobación(es) fallidas`); process.exit(1); }
console.log("LOAD PROGRESS TESTS OK");
