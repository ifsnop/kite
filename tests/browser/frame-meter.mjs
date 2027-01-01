/* The frame meter (84-frame-meter.js) in the page: off to begin with, and then no frame is
   asked for; switched on in the advanced preferences, seen at once, Cancel and Accept;
   a frame held back on purpose, seen in the figures and in the graph; its place in 2D
   and under the bar of the 3D view, also with the panel folded; the mouse goes
   through it; kept after a reload. The arithmetic is in tests/framemeter.js.  */
import { chromium } from "playwright";
import { launchOptions, serve, openApp, waitAppReady, reporter, READABLE } from "./_browser.mjs";
import { flatTile, colourTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER FRAME METER TESTS OK");
const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9053);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 1000, height: 700 } });
page.setDefaultTimeout(30000);
const serveWith = (re, body) => ctx.route(re, r => r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body }));
await serveWith(/tile\.openstreetmap\.org/, colourTile(() => [200, 200, 200]));
await serveWith(/elevation-tiles-prod/, flatTile(650));

const state = () => page.evaluate(() => {
  const box = document.getElementById("frame-meter"), r = box.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(), bar = document.getElementById("map3d-bar").getBoundingClientRect();
  return { hidden: box.hidden, on: !!frameMeter, cfg: CFG.FRAME_METER, rows: [...box.querySelectorAll(":scope > div > div")].map(d => [...d.children].slice(1).map(c => c.textContent)),
    left: r.left - m.left, top: r.top - m.top, underBar: r.top - bar.bottom, inMap: map.getContainer().contains(box), mouse: getComputedStyle(box).pointerEvents };
});
const told = () => page.waitForFunction(() => frameMeter && frameMeter.told && document.querySelector("#frame-meter b").textContent);
const openIt = async () => {
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-prefs");
  await page.check("#props-advanced");
  await page.click("#props-tab-btn-ui");
};

/* ---------- Off ---------- */
let s = await state();
ok(s.hidden && !s.on && s.cfg === 0, "off to begin with: " + JSON.stringify(s));
await openIt();
ok(await page.getAttribute("#tunable-FRAME_METER", "type") === "checkbox" && !await page.isChecked("#tunable-FRAME_METER"), "a checkbox, not ticked");
ok(/desactivado/.test(await page.evaluate(() => document.getElementById("tunable-FRAME_METER").closest(".dlg-row").title)), "and its row says how it comes");

/* ---------- On at once, and Cancel ---------- */
await page.check("#tunable-FRAME_METER");
await told();
s = await state();
ok(!s.hidden && await page.evaluate(() => document.getElementById("tunable-FRAME_METER").closest(".dlg-row").classList.contains("changed")), "ticked, it is seen at once");
await page.click("#props-cancel");
s = await state();
ok(s.hidden && !s.on && s.cfg === 0, "Cancel takes it away: " + JSON.stringify(s));
const asked = await page.evaluate(async () => {
  let n = 0;
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = f => { if (f === frameMeterTick) n++; return raf(f); };
  await new Promise(r => setTimeout(r, 300));
  window.requestAnimationFrame = raf;
  return n;
});
ok(asked === 0, "and no frame is asked for: " + asked);

/* ---------- Accept: what it says ---------- */
await openIt();
await page.check("#tunable-FRAME_METER");
await page.click("#props-accept");
await told();
s = await state();
ok(s.rows.map(r => r[0]).join() === "Inmediata,Media de 5 s,Media de 15 s" && s.rows.every(r => /^[\d.,]+ ms$/.test(r[1]) && /^[\d.,]+ FPS$/.test(r[2])), "the three, in ms and in FPS: " + JSON.stringify(s.rows));
ok(!s.inMap && s.mouse === "none" && s.left === 54 && s.top === 10, "in the corner of the viewer, out of what is exported, and the mouse goes through: " + JSON.stringify(s));
ok(await page.evaluate(() => {
  const r = document.getElementById("frame-meter").getBoundingClientRect();
  return [...document.querySelectorAll(".leaflet-control")].every(c => { const b = c.getBoundingClientRect(); return b.right <= r.left || b.left >= r.right || b.top >= r.bottom || b.bottom <= r.top; });
}), "and it covers no control of the map");
const held = await page.evaluate(async () => {
  const frame = () => new Promise(r => requestAnimationFrame(r));
  await frame();
  const t0 = performance.now();
  while (performance.now() - t0 < 400); /* a frame held back */
  await frame(); await frame();
  const { graph } = frameMeter.frames, worst = Math.max(...graph.map(g => g[0])), i = graph.findIndex(g => g[0] === worst);
  const c = document.querySelector("#frame-meter canvas"), k = c.width / FRAME_GRAPH, at = FRAME_GRAPH - graph.length + i;
  const px = c.getContext("2d").getImageData(Math.floor((at + .5) * k), Math.floor(c.height * .5), 1, 1).data;
  return { worst, mean: graph[i][1], top: framesTop(frameMeter.frames), blue: px[2] > 150 && px[3] === 255 };
});
ok(held.worst >= 395 && held.worst < 2000, "a frame of 400 ms is seen as such: " + JSON.stringify(held));
ok(held.mean < held.worst && held.top >= 500 && held.blue, "it goes up in the graph and the mean softens it: " + JSON.stringify(held));
const gap = await page.evaluate(async () => {
  const before = frameMeter.last;
  document.dispatchEvent(new Event("visibilitychange"));
  return [before > 0, frameMeter.last];
});
ok(gap[0] && gap[1] === 0, "the time the tab was hidden is not a slow frame: " + gap);
const cost = await page.evaluate(() => { const t0 = performance.now(); for (let i = 0; i < 200; i++) frameMeterDraw(frameMeter); return (performance.now() - t0) / 200; });
ok(cost < 3, "drawing it takes little: " + cost.toFixed(2) + " ms");

/* ---------- In 3D, and with the panel folded ---------- */
await page.evaluate(() => { elevSources.mdt = null; buildingSource = null; map.setView([40.4, -3.7], 12, { animate: false }); });
await page.click("#view3d-toggle");
await page.waitForFunction(() => view3d && view3d.overlay && view3d.gl.loaded(), null, { timeout: 60000 });
await page.waitForFunction(() => document.getElementById("frame-meter").getBoundingClientRect().top >= document.getElementById("map3d-bar").getBoundingClientRect().bottom);
s = await state();
ok(!s.hidden && s.underBar >= 4 && s.left === 24 && await page.evaluate(() => { const r = document.getElementById("frame-meter").getBoundingClientRect(); return +getComputedStyle(document.getElementById("frame-meter")).zIndex > +getComputedStyle(document.getElementById("map3d")).zIndex && r.width > 200; }), "over the 3D view, under its bar: " + JSON.stringify(s));
await page.click("#map3d-back");
await page.click("#nav-toggle");
await page.waitForFunction(() => Math.abs(document.getElementById("frame-meter").getBoundingClientRect().left - map.getContainer().getBoundingClientRect().left - 54) < 1 && map.getContainer().getBoundingClientRect().left < 50);
await page.waitForFunction(() => document.getElementById("frame-meter").getBoundingClientRect().top - map.getContainer().getBoundingClientRect().top === 10);

/* ---------- Kept ---------- */
let kept = null;
for (let i = 0; i < 100 && !kept; i++) kept = await page.evaluate(() => dbLoadTunables().then(t => t.FRAME_METER));
ok(kept === 1, "saved on Accept: " + kept);
await page.reload();
await waitAppReady(page);
await told();
ok((await state()).on, "and there after a reload");

ok(errors.length === 0, "no errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
