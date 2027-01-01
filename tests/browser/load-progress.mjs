/* The line that says how much of the view is loaded, in a real browser with the
   servers held back: tiles that wait for the suite to let them go.

   In 2D: the fraction that is painted against the requests
   that have been answered, the label with the time left, a layer switched off half way,
   a server that fails. In 3D: the tiles of the map, the terrain and the blocks of the
   Cadastre in the same count, a tile that is not there, and leaving half way.
   The arithmetic is in tests/loadprogress.js.                               */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { launchOptions, serve, openApp, reporter, READABLE } from "./_browser.mjs";
import { flatTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER LOAD PROGRESS TESTS OK");
const none = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "catastro-edificios-none.xml"));
const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9051);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 900, height: 600 } });
page.setDefaultTimeout(60000);
const BLANK = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/+L1fwAIfgN/f1c1QQAAAABJRU5ErkJggg==", "base64");
const cors = { "Access-Control-Allow-Origin": "*" };

/* A server that keeps what it is asked for until `free(n)` lets n go */
const server = (type, body) => {
  const s = { held: [], hold: false, status: () => 200 };
  s.reply = r => r.fulfill({ status: s.status(r.request().url()), contentType: type, headers: cors, body }).catch(() => {});
  s.handler = r => (s.hold ? void s.held.push(r) : s.reply(r));
  s.free = (n = s.held.length) => Promise.all(s.held.splice(0, n).map(s.reply));
  return s;
};
const osm = server("image/png", BLANK), dem = server("image/png", flatTile(650)), blocks = server("text/xml", none);
await ctx.route(/tile\.openstreetmap\.org/, osm.handler);
await ctx.route(/elevation-tiles-prod/, dem.handler);
await ctx.route(/wfsBU\.aspx/, blocks.handler);
await page.evaluate(() => { elevSources.mdt = null; buildingSource = null; });

const line = () => page.evaluate(() => {
  const box = document.getElementById("load-bar"), l = view3d ? view3d.loads : loads2d, r = box.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
  return { hidden: box.hidden, value: Number(box.getAttribute("aria-valuenow")), width: box.firstElementChild.style.width, text: box.lastElementChild.textContent,
    done: [...l.kinds.values()].reduce((n, k) => n + k.done, 0), pending: l.pending.size,
    placed: r.left === m.left && r.top === m.top && r.width === m.width, color: getComputedStyle(box.firstElementChild).backgroundColor };
});
const shown = () => page.waitForFunction(() => !document.getElementById("load-bar").hidden);
const gone = () => page.waitForFunction(() => document.getElementById("load-bar").hidden && !(view3d ? view3d.loads : loads2d).open);
const until = (f, arg) => page.waitForFunction(f, arg);
const go = (lat, lng, zoom) => page.evaluate(([a, b, z]) => { map.setView([a, b], z, { animate: false }); }, [lat, lng, zoom]);

/* ---------- 1. The 2D map ---------- */
await gone();
osm.hold = true;
await go(41, -4, 12);
await shown();
let at = await line();
const total = at.pending;
ok(total >= 6 && at.done === 0 && at.value === 0, "every tile of the view is waited for: " + JSON.stringify(at));
ok(at.placed && at.color === "rgb(140, 233, 154)", "a light-green line along the top of the viewer: " + JSON.stringify(at));
ok(await page.evaluate(() => getComputedStyle(document.getElementById("load-bar")).pointerEvents) === "none", "the mouse goes through it");
await osm.free(3);
await until(p => Number(document.getElementById("load-bar").getAttribute("aria-valuenow")) === p, Math.round(300 / total));
at = await line();
ok(at.done === 3 && at.pending === total - 3 && at.width === at.value + "%", "answered out of all: " + JSON.stringify(at));
await until(() => document.querySelector("#load-bar span").textContent);
at = await line();
ok(new RegExp(`^Cargando la vista: 3 de ${total} · quedan unos \\d+ s$`).test(at.text), "when it takes long it says how much and how long: " + at.text);
await osm.free();
await gone();
ok((await line()).text === "", "all in: the line and the label go");

/* A server that answers with an error has answered; a layer switched off is not waited for */
osm.status = () => 500;
await go(42, -5, 12);
await shown();
await osm.free();
await gone();
osm.status = () => 200;
await go(43, -6, 12);
await shown();
await page.evaluate(() => { for (const [, st] of baseState) if (st.on && st.layer) map.removeLayer(st.layer); });
await gone();
ok(osm.held.length > 0, "a layer that is taken away leaves the count, with its tiles still on the way");
await page.evaluate(() => { for (const [, st] of baseState) if (st.on && st.layer) map.addLayer(st.layer); });
osm.hold = false;
await osm.free();
await gone();

/* ---------- 2. The 3D view ---------- */
osm.hold = dem.hold = blocks.hold = true;
await page.evaluate(() => { buildingSource = "catastro"; map.setView([40.4166, -3.7038], 17, { animate: false }); });
await page.click("#view3d-toggle");
await until(() => view3d && ["dem", BLOCKS()].every(k => [...view3d.loads.pending.values()].includes(k)) && [...view3d.loads.pending.values()].some(k => k.startsWith("base-")),
  await page.evaluate(() => { window.BLOCKS = () => LOAD_BLOCKS; }));
await shown();
const kinds = () => page.evaluate(() => { const n = {}; for (const k of view3d.loads.pending.values()) n[k] = (n[k] || 0) + 1; return n; });
const first = await kinds();
ok(first.blocks === await page.evaluate(() => view3dBuildingsPending(view3d.buildings).length) && first.blocks > 3,
  "the blocks still to be asked for count too, not only the three on the way: " + JSON.stringify(first));
ok(await page.evaluate(() => { const b = document.getElementById("load-bar"), r = b.getBoundingClientRect(); return Number(getComputedStyle(b).zIndex) > Number(getComputedStyle(document.getElementById("map3d")).zIndex) && r.width > 400; }),
  "the line is over the 3D view");

/* The terrain and its shading ask for the same tile: it is one request */
const demAsked = new Set(dem.held.map(r => r.request().url())).size;
ok(first.dem === demAsked, `one per tile of terrain: ${first.dem} for ${demAsked} requests`);
osm.hold = dem.hold = false;
let missing = 0;
osm.status = () => (missing++ ? 200 : 404); /* a tile that is not there says nothing in MapLibre */
await Promise.all([osm.free(), dem.free()]);
await until(() => ![...view3d.loads.pending.values()].some(k => k !== LOAD_BLOCKS));
ok(missing > 0 && !(await line()).hidden, "the map is in, a missing tile included, and the blocks are still awaited");
const before = await line();
await blocks.free(1);
await until(n => [...view3d.loads.pending.values()].length < n, before.pending);
ok((await line()).value >= before.value, "it only goes forward: " + before.value + " → " + (await line()).value);
await until(() => /quedan unos/.test(document.querySelector("#load-bar span").textContent));

ok(await page.evaluate(() => {
  const a = document.querySelector("#load-bar span").getBoundingClientRect(), b = document.getElementById("map3d-bar").getBoundingClientRect();
  return a.height > 10 && a.top >= b.bottom;
}), "the label does not cover the bar of the 3D view");

/* Leaving half way: the count of the 3D view goes with it */
await page.click("#map3d-back");
await until(() => !view3d && document.getElementById("load-bar").hidden);
await blocks.free();
await page.click("#view3d-toggle");
await until(() => view3d && view3d.overlay && view3d.loads.pending.size);
blocks.hold = false;
for (let i = 0; i < 40 && !(await page.evaluate(() => view3d.loads.open === false && view3d.gl.areTilesLoaded())); i++) {
  await blocks.free();
  await page.waitForTimeout(250);
}
await gone();
ok(await page.evaluate(() => view3d.buildings.want.every(k => buildingTiles.has(k))), "with all the blocks in, the line goes");
/* Far away there are no blocks to wait for */
await page.evaluate(() => view3d.gl.jumpTo({ zoom: 12 }));
await gone();

ok(!errors.filter(e => !/404|500|Failed to load resource|wasm|WebAssembly/i.test(e)).length, "no errors: " + errors.slice(0, 3));
await browser.close();
srv.close();
done();
process.exit(0);
