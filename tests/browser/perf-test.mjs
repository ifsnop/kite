/* The performance test (85-perf-test.js) in the page, shortened to a few seconds: started with
   its box in Propiedades, together with the options that are to be measured; the whole
   area asked for before the first measured frame and nothing after it; the journey (two
   turns, the clock and not the frames); a row per run with its options; Cancel, Escape,
   a hidden tab and the view closed half way; and the view of the user left as it
   was, in 2D and in 3D. The arithmetic is in tests/perftest.js.             */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { launchOptions, serve, openApp, reporter, READABLE } from "./_browser.mjs";
import { flatTile, colourTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER PERF TEST TESTS OK");
const none = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "catastro-edificios-none.xml"));
const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9055);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 860, height: 460 } });
page.setDefaultTimeout(40000);
let blocks = 0;
const serveWith = (re, contentType, body, seen = () => {}) => ctx.route(re, r => { seen(); return r.fulfill({ status: 200, contentType, headers: { "Access-Control-Allow-Origin": "*" }, body }); });
await serveWith(/tile\.openstreetmap\.org/, "image/png", colourTile(() => [200, 200, 200]));
await serveWith(/elevation-tiles-prod/, "image/png", flatTile(650));
await serveWith(/wfsBU\.aspx/, "text/xml", none, () => blocks++);

/* The journey, as seen from outside: the camera at each frame of the measure */
await page.evaluate(() => {
  elevSources.mdt = null;
  buildingSource = null;
  PERF.seconds = 12; /* one leg per second: without a graphics card a frame takes a third of it */
  map.setView([43.3, -8.4], 9, { animate: false });
  window.seen = [];
  const measure = perfMeasure;
  perfMeasure = (run, ui) => {
    const at = { pending: run.view.loads.pending.size, bearings: [], left: [] };
    seen.push(at);
    const watch = () => { at.bearings.push(run.view.gl.getBearing()); };
    new MutationObserver(() => { const n = /quedan (\d+) s/.exec(ui.text.textContent); if (n) at.left.push(+n[1]); }).observe(ui.text, { childList: true });
    run.view.gl.on("render", watch);
    if (window.stuck) run.view.loads.pending.set("late", "blocks");
    return measure(run, ui);
  };
});
const idle = () => page.waitForFunction(() => !perfRun);
const rows = () => page.evaluate(() => [...document.querySelectorAll("#perf-body tr")].map(tr => [...tr.children].map(c => c.textContent)));
const view2d = () => page.evaluate(() => [map.getCenter().lat, map.getCenter().lng, map.getZoom(), map.getBearing()].map(v => +v.toFixed(6)).join());
const start = async (change = async () => {}) => {
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-prefs");
  await page.check("#props-advanced");
  await change();
  await page.click("#props-tab-btn-ui");
  await page.check("#props-perf-test");
  await page.click("#props-accept");
};

/* ---------- Nothing without asking ---------- */
await page.click("#gnp-editor-btn");
await page.click("#props-tab-btn-prefs");
await page.check("#props-advanced");
await page.click("#props-tab-btn-ui");
ok(!await page.isChecked("#props-perf-test"), "the box comes unticked");
await page.check("#props-perf-test");
await page.click("#props-cancel");
ok(await page.evaluate(() => !perfRun && !view3d && !view3dLoading), "Cancel starts nothing");

/* ---------- From 2D, with the options of the same Accept ---------- */
const before = await view2d();
await start(async () => { await page.click("#props-tab-btn-sources"); await page.selectOption("#props-src-buildings", "catastro"); });
await page.waitForFunction(() => view3d && /descargando la zona/.test(document.getElementById("perf-text").textContent));
ok(await page.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + 150).id; }) === "perf-run", "meanwhile nothing can be touched");
ok(await page.evaluate(() => document.activeElement.id) === "perf-stop", "and the keyboard is on Cancelar");
await page.waitForFunction(() => seen.length === 1);
const asked = blocks;
await idle();
let seen = await page.evaluate(() => window.seen[0]), list = await rows();
ok(asked >= 16 && blocks === asked && seen.pending === 0, `the whole area was asked for before measuring, and nothing after: ${asked}, ${blocks}`);
const turned = seen.bearings.slice(1).reduce((n, b, i) => n + ((b - seen.bearings[i] + 540) % 360 - 180), 0);
ok(turned > 540 && turned < 725, "two turns in the time of the test, whatever the frames: " + turned.toFixed(0));
/* Not «it reaches 1»: a frame of over a second, as on a slow machine, goes past a number */
ok(seen.left[0] === 12 && seen.left.at(-1) <= 4 && seen.left.every((n, i) => !i || n < seen.left[i - 1]), "it counts down what is left: " + seen.left.join());
ok(list.length === 1 && /^[\d.,]+ FPS$/.test(list[0][1]) && /^[\d.,]+ ms$/.test(list[0][2]) && /^[\d.,]+ FPS$/.test(list[0][3]), "one row, with its figures: " + JSON.stringify(list));
ok(/^Edificios: Catastro \(España\) · relieve ×1 · cielo: Tiempo real · .*px$/.test(list[0][4]) && !/repite/.test(list[0][4]), "and what was on: " + list[0][4]);
const figures = await page.evaluate(() => perfResults[0].result);
ok(figures.frames * figures.ms > 11900 && figures.frames * figures.ms < 16000 && figures.slow >= figures.ms, "the frames add up to the time of the test: " + JSON.stringify(figures));
ok(await page.evaluate(() => !view3d) && await view2d() === before, "the 3D view is closed again and the map has not moved: " + await view2d());

/* ---------- Again, from its window, with the 3D view open ---------- */
await page.click("#perf-close");
await page.click("#view3d-toggle");
await page.waitForFunction(() => view3d && view3d.overlay && view3d.gl.loaded());
await page.evaluate(() => { PERF.settle = 200; PERF.seconds = 4; view3dAim(0.4, { center: [-5.5, 42], zoom: 11, pitch: 80, bearing: 33 }); buildingSource = null; view3dBuildingsSync(); window.stuck = true; });
const camera = () => page.evaluate(() => { const g = view3d.gl, c = g.getCenter(); return [c.lng, c.lat, g.getZoom(), g.getPitch(), g.getBearing(), view3d.look].map(v => +v.toFixed(4)).join(); });
const at3d = await camera();
await start();
await page.waitForFunction(() => perfResults.length === 2 && !perfRun);
list = await rows();
ok(list.length === 2 && /^Sin edificios/.test(list[1][4]) && list.map(r => r[0]).join() === "1,2", "the runs of the session, one under the other: " + JSON.stringify(list));
ok(/repite la prueba$/.test(list[1][4]), "and the one that measured with something on its way says so: " + list[1][4]);
ok(await camera() === at3d, `the view goes back to where it was: ${await camera()} and ${at3d}`);
ok(await page.evaluate(() => { const r = document.querySelector("#perf-dialog .dlg-box").getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + 10).closest("#perf-dialog") !== null; }), "the results are over the 3D view");

/* ---------- Cut short ---------- */
await page.evaluate(() => { PERF.seconds = 30; window.stuck = false; view3d.loads.pending.delete("late"); });
const measuring = n => page.waitForFunction(k => seen.length === k, n);
const messages = () => page.evaluate(() => msgLog.filter(m => /^Prueba de rendimiento/.test(m.text)).length);
await page.click("#perf-again");
await measuring(3);
ok(await page.isHidden("#perf-dialog"), "the results make way for the test");
await page.click("#perf-stop");
await idle();
ok(await camera() === at3d && await page.isHidden("#perf-run") && await page.isHidden("#perf-dialog"), "Cancelar ends it and puts the view back: " + await camera());
await start();
await measuring(4);
await page.keyboard.press("Escape");
await idle();
ok(await camera() === at3d && await messages() === 0, "and so does Escape, with nothing to say: " + await camera());
await start();
await measuring(5);
await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); delete document.hidden; });
await idle();
ok(await messages() === 1, "a hidden tab ends it, and why is told: " + await page.evaluate(() => JSON.stringify(msgLog.map(m => m.text))));
await start();
await measuring(6);
await page.evaluate(() => leaveView3d());
await idle();
ok(await page.evaluate(() => !view3d && document.getElementById("perf-run").hidden && perfResults.length === 2), "with the view closed half way there is no result");

ok(errors.length === 0, "no errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
