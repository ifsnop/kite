/* The frame meter (84-frame-meter.js), the pure part, on the DELIVERED code: the two
   means, which are over time and not over a number of frames, the scale of the graph
   and the figures. The setting and the drawing are in browser/frame-meter.mjs.  */
const { between } = require("./_extract");

const v = new Function("uiLang", between("/* frames:pure begin */", "/* frames:pure end */")
  + "\nreturn { FRAME_MEANS, FRAME_GRAPH, framesNew, framesAdd, framesTop, framesText };")("es");

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const near = (a, b, m) => ok(Math.abs(a - b) < 1e-6, `${m}: ${a} and ${b}`);
const run = (f, n, ms) => { for (let i = 0; i < n; i++) v.framesAdd(f, ms); return f.graph.at(-1); };

ok(v.FRAME_MEANS.join() === "5000,15000", "five seconds and fifteen");
let f = v.framesNew();
ok(run(f, 1, 20).join() === "20,20,20", "with one frame, the three say the same");

/* ---------- The means, against the definition done the slow way ---------- */
f = v.framesNew();
const all = [];
let seed = 7;
for (let i = 0; i < 4000; i++) {
  seed = seed * 16807 % 2147483647;
  const ms = i % 97 === 0 ? 400 : 5 + seed % 40;
  all.push(ms);
  v.framesAdd(f, ms);
  const now = f.graph.at(-1);
  if (now[0] !== ms) ok(false, "the instant one is the frame itself");
  v.FRAME_MEANS.forEach((span, k) => {
    let sum = 0, n = 0;
    for (let j = all.length - 1; j >= 0 && sum < span; j--) { sum += all[j]; n++; }
    if (Math.abs(now[k + 1] - sum / n) > 1e-6) ok(false, `frame ${i}, mean of ${span} ms: ${now[k + 1]} and ${sum / n}`);
  });
}
ok(f.graph.length === v.FRAME_GRAPH, "the graph keeps its width: " + f.graph.length);
ok(f.ms.length < 1500, "and only the frames of the longest mean are kept: " + f.ms.length);

/* ---------- Over time: a slow spell shows at once in the short one ---------- */
f = v.framesNew();
run(f, 2000, 10);
const slow = run(f, 50, 100); /* five seconds at 10 FPS */
near(slow[1], 100, "after five seconds at 10 FPS, the mean of five seconds says 10 FPS");
near(slow[2], 15000 / 1050, "and that of fifteen, 1,050 frames in fifteen seconds: 70 FPS, not the 96 of averaging the FPS of each");
const back = run(f, 500, 10);
near(back[1], 10, "five seconds later the short one has forgotten it");
ok(back[2] > 12, "and the long one has not: " + back[2]);
const frozen = run(f, 1, 18000);
ok(frozen[1] === 18000 && frozen[2] === 18000, "a freeze longer than both means is all that they see");

/* ---------- The graph and the figures ---------- */
f = v.framesNew();
run(f, 5, 16);
ok(v.framesTop(f) === 50, "50 ms while all goes well");
run(f, 1, 101);
ok(v.framesTop(f) === 250, "the first round value that holds the slowest one");
run(f, v.FRAME_GRAPH, 16);
ok(v.framesTop(f) === 50, "and back when it has gone past");
run(f, 1, 20000);
ok(v.framesTop(f) === 5000, "with an end");
ok(JSON.stringify(v.framesText(1000 / 60)) === '{"ms":"17 ms","fps":"60 FPS"}', JSON.stringify(v.framesText(1000 / 60)));
ok(JSON.stringify(v.framesText(400)) === '{"ms":"400 ms","fps":"2,5 FPS"}', JSON.stringify(v.framesText(400)));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("FRAME METER TESTS OK");
