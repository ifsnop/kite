/* The aerial photograph on the roofs of the 3D view (83-view3d-roofs.js) in the page: real
   buildings of the Cadastre (the Puerta del Sol) over terrain at 650 m, and photograph
   tiles of four colours, one per quarter, to know which pixel has landed where.

   Checks: nothing asked with nothing touched; the setting of Propiedades, only with the
   Cadastre, Cancel and the credit; every roof with ITS pixels, at the height of its
   building (also with the relief exaggerated) and the walls without them; the limit
   of floors; the colour by use next to it; a photograph that fails, told once and asked again;
   leaving cancels what is on its way; the setting after a reload.
   The pure part is in tests/view3droofs.js.                                  */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { launchOptions, serve, openApp, waitAppReady, reporter, READABLE } from "./_browser.mjs";
import { flatTile, colourTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER VIEW 3D ROOFS TESTS OK");
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const real = fs.readFileSync(path.join(FIX, "catastro-edificios-madrid.xml")), none = fs.readFileSync(path.join(FIX, "catastro-edificios-none.xml"));
const uses = fs.readFileSync(path.join(FIX, "catastro-usos-madrid.xml"));
const SOL = [40.4166, -3.7038], BLOCK = "64187/49422";

const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9049);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 1000, height: 700 } });
page.setDefaultTimeout(30000);
const cors = { "Access-Control-Allow-Origin": "*" };
const serveWith = (re, contentType, body) => ctx.route(re, r => r.fulfill({ status: 200, contentType, headers: cors, body: typeof body === "function" ? body(r.request().url()) : body }));
await serveWith(/tile\.openstreetmap\.org/, "image/png", colourTile(() => [0, 0, 0]));
/* The coarser terrain says something else, as the real one does: a roof at THAT height is lost */
const ground = flatTile(650), coarse = flatTile(600);
await serveWith(/elevation-tiles-prod/, "image/png", url => (/\/14\/\d+\/\d+\.png/.test(url) ? ground : coarse));
/* Only the block of the centre has buildings: the others are the sea */
await serveWith(/wfsBU\.aspx/, "text/xml", url => (!/bbox=40\.415587,-3\.705139/.test(url) ? none : /bu:Building&/.test(url) ? uses : real));
const QUARTERS = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
const photo = colourTile((x, y) => QUARTERS[(x >= 128 ? 1 : 0) + (y >= 128 ? 2 : 0)]);
const asked = [];
let mode = "ok"; /* ok | fail | hang */
await ctx.route(/tms-pnoa-ma/, r => {
  asked.push(r.request().url());
  if (mode === "hang") return undefined; /* until the page gives up */
  return r.fulfill(mode === "fail" ? { status: 404, headers: cors, body: "" } : { status: 200, contentType: "image/png", headers: cors, body: photo });
});

const enter = async () => {
  await page.click("#view3d-toggle");
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.gl.loaded(), null, { timeout: 60000 });
};
const settled = () => page.waitForFunction(() => view3d.buildings.want.length && !view3d.buildings.jobs.size && !view3dBuildingsPending(view3d.buildings).length && view3d.gl.loaded());
const sources = async f => {
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-sources");
  await f();
};
const messages = () => page.evaluate(() => msgLog.filter(m => /foto de los tejados/.test(m.text)).length);
const credit = () => page.evaluate(() => /PNOA/.test(document.querySelector("#map3d .maplibregl-ctrl-attrib").textContent));

/* Looks straight down and, at each point of a grid, compares what is painted with what should be:
   on a building under the limit, the quarter of the photograph where that point of its ROOF is */
const compare = () => page.evaluate(async quarters => {
  const gl = view3d.gl, w = gl.getContainer().clientWidth, h = gl.getContainer().clientHeight;
  await new Promise(r => { gl.once("idle", r); gl.triggerRepaint(); });
  const px = await new Promise(r => { gl.once("render", () => {
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const c2 = cv.getContext("2d"); c2.drawImage(gl.getCanvas(), 0, 0, w, h);
    r(c2.getImageData(0, 0, w, h).data);
  }); gl.triggerRepaint(); });
  const out = { right: 0, wrong: 0, plain: 0, photoOnPlain: 0, seen: new Set() }, c = gl.getCenter(), x = view3dExaggeration;
  const eye = gl.transform.getCameraAltitude() - 650 * x, close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 30);
  const world = 2 ** 19 * 256;
  for (let py = 100; py < h - 40; py += 11) for (let pxx = 40; pxx < w - 60; pxx += 11) {
    const f = view3dBuildingAt(pxx, py);
    /* the whole neighbourhood on the same part: not on an edge or a wall */
    if (!f || [[-5, 0], [5, 0], [0, -5], [0, 5]].some(([a, b]) => view3dBuildingAt(pxx + a, py + b) !== f)) continue;
    const g = gl.unproject([pxx, py]), up = f.properties.floors * 3 * x / eye;
    const lng = g.lng + (c.lng - g.lng) * up, lat = g.lat + (c.lat - g.lat) * up;
    const X = (lng + 180) / 360 * world % 256, Y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world % 256;
    const at = (py * w + pxx) * 4, rgb = [...px.slice(at, at + 3)];
    const isPhoto = quarters.some(q => close(q, rgb));
    if (f.properties.floors > CFG.BUILDING_ROOF_FLOORS) { out[isPhoto ? "photoOnPlain" : "plain"]++; continue; }
    if ([X, Y].some(v => Math.min(v % 128, 128 - v % 128) < 8)) continue; /* next to the change of colour */
    const q = (X >= 128 ? 1 : 0) + (Y >= 128 ? 2 : 0);
    out.seen.add(q);
    out[close(quarters[q], rgb) ? "right" : "wrong"]++;
  }
  return { ...out, seen: out.seen.size };
}, QUARTERS);

/* ---------- Off, and the setting ---------- */
await page.evaluate(p => { elevSources.mdt = null; map.setView(p, 18, { animate: false }); }, SOL);
await page.evaluate(() => { buildingSource = "osm"; });
await sources(async () => {
  ok(await page.isDisabled("#props-building-roofs"), "only with the Cadastre");
  await page.selectOption("#props-src-buildings", "catastro");
  ok(await page.isEnabled("#props-building-roofs") && !await page.isChecked("#props-building-roofs"), "off to begin with");
  await page.click("#props-accept");
});
await enter();
await page.evaluate(() => view3d.gl.jumpTo({ zoom: 18, pitch: 0, bearing: 0 }));
await settled();
ok(asked.length === 0 && !await credit(), "off, nothing is asked of the PNOA and it is not credited: " + asked.length);
await sources(async () => { await page.check("#props-building-roofs"); await page.click("#props-cancel"); });
ok(await page.evaluate(() => !buildingRoofs && !view3d.roofLayers.length), "Cancel puts it back");
await settled();
await sources(async () => { await page.check("#props-building-roofs"); await page.click("#props-accept"); });
await settled();
ok(await page.evaluate(b => [...view3d.buildings.roofs.keys()].join() === b && view3d.roofLayers.length === 1, BLOCK), "one photograph, of the one block with buildings");
ok(asked.length > 0 && asked.every(u => /\/19\/2567\d\d\/3265\d\d\.jpeg$/.test(u)) && new Set(asked).size <= 36, "its tiles, with the rows from the bottom: " + asked.slice(0, 2));
await page.waitForFunction(() => /PNOA/.test(document.querySelector("#map3d .maplibregl-ctrl-attrib").textContent));
ok(await page.evaluate(() => view3dUi.buildings.textContent) === "", "nothing left to say");

/* ---------- Each pixel in its place ---------- */
await page.waitForFunction(() => Math.abs(view3d.gl.queryTerrainElevation(view3d.gl.getCenter()) - 650) < 2);
await page.evaluate(() => { const f = buildingTiles.get("64187/49422").find(x => x.id === "0444101VK4704C_part4"); view3d.gl.jumpTo({ center: [(f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2], zoom: 18 }); });
await settled();
const flat = await compare();
ok(flat.right > 35 && flat.wrong === 0 && flat.seen >= 3, "each roof has its own pixels of the photograph: " + JSON.stringify(flat));
await page.selectOption("#map3d-exaggeration", "3");
await settled();
const tall = await compare();
ok(tall.right > 35 && tall.wrong <= 2, "and with the relief ×3 they go up with their buildings: " + JSON.stringify(tall));
await page.selectOption("#map3d-exaggeration", "1");
await page.evaluate(() => setTunable("BUILDING_ROOF_FLOORS", 4));
await settled();
const limited = await compare();
ok(limited.plain > 5 && limited.photoOnPlain === 0, "over the limit of floors, the plain colour: " + JSON.stringify(limited));
await page.evaluate(() => setTunable("BUILDING_ROOF_FLOORS", 10));
const before = asked.length;

/* Tilted, a wall has no photograph: the colours of the tiles are only on the top faces */
const walls = await page.evaluate(async quarters => {
  const gl = view3d.gl;
  gl.jumpTo({ pitch: 75, zoom: 18.5 });
  await new Promise(r => gl.once("idle", r));
  const shot = () => new Promise(r => { gl.once("render", () => { const c = gl.painter.context.gl, W = c.drawingBufferWidth, H = c.drawingBufferHeight, p = new Uint8Array(W * H * 4); c.readPixels(0, 0, W, H, c.RGBA, c.UNSIGNED_BYTE, p); r(p); }); gl.triggerRepaint(); });
  const p = await shot(), out = { photo: 0, walls: 0 };
  for (let i = 0; i < p.length; i += 4) {
    if (quarters.some(q => q.every((v, k) => Math.abs(v - p[i + k]) < 30))) out.photo++;
    else if (p[i] > 80 && p[i] - p[i + 2] > 5 && p[i] - p[i + 2] < 60) out.walls++;
  }
  return out;
}, QUARTERS);
ok(walls.photo > 2000 && walls.walls > 2000, "the walls keep their colour: " + JSON.stringify(walls));

/* ---------- With the colour by use ---------- */
await sources(async () => { await page.selectOption("#props-building-colour", "use"); await page.click("#props-accept"); });
await settled();
ok(await page.evaluate(b => buildingTold.has(b) && view3d.roofLayers.length === 1, BLOCK) && asked.length === before, "the use colours the walls, and the photographs are not asked again");

/* ---------- One that fails, and leaving ---------- */
mode = "fail";
await page.evaluate(() => { view3d.buildings.roofs.clear(); view3dRoofsSync(); view3dBuildingsLoad(); });
await settled();
ok(await messages() === 1 && await page.evaluate(() => !view3d.roofLayers.length && !!view3d.gl.getLayer("buildings")), "a photograph that does not come is told once, and the buildings stay: " + await messages());
await page.evaluate(() => view3dBuildingsLoad());
await settled();
ok(await messages() === 1, "it is not asked again at once");
mode = "ok";
await page.evaluate(() => { for (const k of view3d.buildings.failed.keys()) view3d.buildings.failed.set(k, -1e9); view3dBuildingsLoad(); });
await settled();
ok(await page.evaluate(() => view3d.roofLayers.length) === 1, "later, when the camera moves, it is");
mode = "hang";
await page.evaluate(() => { view3d.buildings.roofs.clear(); view3dBuildingsLoad(); });
await page.waitForFunction(() => view3d.buildings.jobs.size === 1);
ok(/falta la foto de los tejados de 1 zona…/.test(await page.evaluate(() => view3dUi.buildings.textContent)), "the bar says what is left: " + await page.evaluate(() => view3dUi.buildings.textContent));
const jobs = await page.evaluateHandle(() => [...view3d.buildings.jobs.values()]);
await page.click("#map3d-back");
ok(await jobs.evaluate(list => list.every(j => j.gone && j.ctl.signal.aborted)) && await messages() === 1, "leaving cancels it, with no message");
mode = "ok";

/* ---------- Kept ---------- */
let kept = false;
for (let i = 0; i < 100 && !kept; i++) kept = await page.evaluate(() => dbLoadBuildingRoofs());
ok(kept, "saved on Accept");
await page.reload();
await waitAppReady(page);
ok(await page.evaluate(() => buildingRoofs === true), "and there after a reload");
await page.evaluate(() => openDb().then(db => new Promise(res => {
  const tx = db.transaction(DB_TREE, "readwrite");
  tx.objectStore(DB_TREE).put({ v: 1, on: "yes" }, BUILDING_ROOFS_KEY);
  tx.oncomplete = res;
})));
ok(await page.evaluate(() => dbLoadBuildingRoofs()) === false, "anything but a yes reads as off");

ok(errors.filter(e => !/404/.test(e)).length === 0, "no errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
