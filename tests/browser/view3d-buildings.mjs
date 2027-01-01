/* Buildings of the 3D view (80-view3d-buildings.js) in the page, with the tiles of
   OpenStreetMap and the Cadastre served from here: real answers of tests/fixtures (the
   Puerta del Sol) for their place, the same buildings of the Cadastre moved to its
   other blocks, and terrain at 650 m, as in Madrid.

   Checks: OpenStreetMap with nothing touched, its pointer, its credit and its failure;
   the Cadastre, chosen in Propiedades, is not asked before; the nearest
   blocks first and three at a time; every building that arrives is drawn (joined
   updates once lost whole blocks); the pointer says the building that is SEEN,
   over the terrain; the height per floor and the exaggeration; the colour by use or by age:
   one more request per block, after its shapes and only if it is chosen, every part
   repainted, its legend, and what fails stays neutral; Cancel; a block that
   fails is told once and asked again later; leaving cancels what is on its way;
   too far, nothing is asked; no data here; the choice, «Ninguna» included, survives a reload.
   The pure part is in tests/view3dbuildings.js.                              */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { launchOptions, serve, openApp, waitAppReady, reporter, READABLE } from "./_browser.mjs";
import { flatTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER VIEW 3D BUILDINGS TESTS OK");
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const real = fs.readFileSync(path.join(FIX, "catastro-edificios-madrid.xml"), "latin1");
const uses = fs.readFileSync(path.join(FIX, "catastro-usos-madrid.xml"), "latin1");
const none = fs.readFileSync(path.join(FIX, "catastro-edificios-none.xml"), "latin1");
const SOL = { lat: 40.4166, lng: -3.7038 }, HOME = [40.415587, -3.705139];

const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9047);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 1000, height: 700 } });
page.setDefaultTimeout(30000);
const cors = { "Access-Control-Allow-Origin": "*" };
const BLANK = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/+L1fwAIfgN/f1c1QQAAAABJRU5ErkJggg==", "base64");
await ctx.route(/tile\.openstreetmap\.org/, r => r.fulfill({ status: 200, contentType: "image/png", headers: cors, body: BLANK }));
const tile = flatTile(650);
await ctx.route(/elevation-tiles-prod/, r => r.fulfill({ status: 200, contentType: "image/png", headers: cors, body: tile }));

/* The real buildings, moved to the block that is asked, each with its own reference. Of
   their uses only the references matter: the outline is not read           */
function answer(url) {
  if (/bu:Building&/.test(url)) return moved(url, uses, /ES\.SDGC\.BU\.(\w{14})(?=")/g, "");
  return moved(url, real, /ES\.SDGC\.BU\.(\w+)_part/g, "_part");
}
function moved(url, real, ref, end) {
  const [south, west] = url.split("bbox=")[1].split(",").map(Number);
  const dLat = south - HOME[0], dLon = west - HOME[1];
  if (Math.abs(dLat) < 1e-6 && Math.abs(dLon) < 1e-6) return real;
  const tag = "T" + Math.round(dLat * 1e6) + "x" + Math.round(dLon * 1e6);
  return real.replace(ref, (m, rc) => `ES.SDGC.BU.${rc}${tag.replace(/-/g, "m")}${end}`)
    .replace(/(<gml:posList[^>]*>)([^<]*)/g, (m, open, list) => open + list.trim().split(/\s+/)
      .map((n, i) => (Number(n) + (i % 2 ? dLon : dLat)).toFixed(6)).join(" "));
}
/* The tiles of OpenFreeMap: a real one of Madrid, only its buildings around the
   Puerta del Sol; the others, empty                                        */
const planet = fs.readFileSync(path.join(FIX, "openfreemap-planet.json"), "utf8")
  .replace('"attribution": "', '"attribution": "<img src=x onerror=alert(1)>');
const sol = fs.readFileSync(path.join(FIX, "openfreemap-madrid.pbf"));
const tiles = [];
let tilesFail = false;
await ctx.route(/tiles\.openfreemap\.org/, r => {
  const url = r.request().url();
  tiles.push(url);
  if (url.endsWith("/planet")) return r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: planet });
  if (tilesFail) return r.fulfill({ status: 500, headers: cors, body: "" });
  return r.fulfill({ status: 200, contentType: "application/x-protobuf", headers: cors, body: url.endsWith("/14/8023/6177.pbf") ? sol : Buffer.alloc(0) });
});
const asked = [], askedUses = [];
let usesFail = false;
let now = 0, most = 0, mode = "ok"; /* ok | none | fail | hang */
await ctx.route(/wfsBU\.aspx/, async route => {
  const url = route.request().url(), how = mode;
  (/bu:Building&/.test(url) ? askedUses : asked).push(url);
  most = Math.max(most, ++now);
  if (how === "hang") return; /* until the page gives up */
  await new Promise(r => setTimeout(r, 60));
  now--;
  if (how === "fail" || (usesFail && /bu:Building&/.test(url))) return route.fulfill({ status: 400, headers: cors, body: "no" }).catch(() => {});
  return route.fulfill({ status: 200, contentType: "text/xml", headers: cors, body: Buffer.from(how === "none" ? none : answer(url), "latin1") }).catch(() => {});
});

const enter = async () => {
  await page.click("#view3d-toggle");
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.gl.loaded(), null, { timeout: 60000 });
};
const status = () => page.evaluate(() => view3dUi.buildings.textContent);
const settled = () => page.waitForFunction(() => view3d.buildings.want.length && !view3d.buildings.jobs.size && !view3dBuildingsPending(view3d.buildings).length && view3d.gl.loaded());
const choose = async (value, button) => {
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-sources");
  await page.selectOption("#props-src-buildings", value);
  const said = await page.textContent("#props-src-buildings-url");
  await page.click(button);
  return said;
};
const messages = () => page.evaluate(() => msgLog.filter(m => /Edificios de la vista 3D/.test(m.text)).length);

/* From straight above, what the pointer says and what is painted must agree everywhere */
const agreement = () => page.evaluate(() => {
  const gl = view3d.gl, w = gl.getContainer().clientWidth, h = gl.getContainer().clientHeight, out = { building: 0, ground: 0, wrong: 0 };
  view3d.gl.setPaintProperty("buildings", "fill-extrusion-color", "#ff0000");
  view3d.gl.setLight({ intensity: 0 });
  return new Promise(resolve => gl.once("idle", () => {
    gl.once("render", () => {
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const c2 = cv.getContext("2d"); c2.drawImage(gl.getCanvas(), 0, 0, w, h);
      const px = c2.getImageData(0, 0, w, h).data;
      const red = (x, y) => px[(y * w + x) * 4] > 60 && px[(y * w + x) * 4 + 1] < 40;
      for (let y = 90; y < h - 40; y += 23) {
        for (let x = 40; x < w - 60; x += 23) {
          const here = red(x, y);
          /* not on an outline: a pixel either way is not a fault */
          if ([[-4, 0], [4, 0], [0, -4], [0, 4]].some(([a, b]) => red(x + a, y + b) !== here)) continue;
          out[here ? "building" : "ground"]++;
          if (!!view3dBuildingAt(x, y) !== here) out.wrong++;
        }
      }
      resolve(out);
    });
    gl.triggerRepaint();
  }));
});
const credit = re => page.waitForFunction(r => new RegExp(r).test(document.querySelector("#map3d .maplibregl-ctrl-attrib").textContent), re.source);
const kind = () => page.evaluate(() => view3d.gl.getSource("buildings")?.type);

/* ---------- OpenStreetMap, with nothing touched ---------- */
await page.evaluate(p => { elevSources.mdt = null; map.setView(p, 18, { animate: false }); }, SOL);
await enter();
await page.waitForFunction(() => view3d.buildings.read.has("14/8023/6177"));
ok(tiles.length > 0 && asked.length === 0 && await status() === "", "OpenStreetMap is the one by default, and the Cadastre is not asked: " + tiles.length + ", " + asked.length);
ok(tiles.every(u => /\/planet$|\/1[34]\/\d+\/\d+\.pbf$/.test(u)), "no tiles of the horizon, which bring no buildings: " + tiles);
await credit(/OpenFreeMap.*OpenMapTiles.*OpenStreetMap/);
ok(await page.evaluate(() => !/<script|onerror/.test(document.querySelector("#map3d .maplibregl-ctrl-attrib").innerHTML)), "the credit is ours, not the HTML of the server");
await page.evaluate(() => view3d.gl.jumpTo({ pitch: 0, bearing: 0 }));
await page.waitForFunction(() => view3d.gl.loaded() && Math.abs(view3d.gl.queryTerrainElevation(view3d.gl.getCenter()) - 650) < 2);
const osmAgree = await agreement();
ok(osmAgree.building > 20 && osmAgree.ground > 20 && osmAgree.wrong === 0, "the pointer and the drawing agree over the tiles: " + JSON.stringify(osmAgree));
const names = await page.evaluate(() => {
  const box = view3d.gl.getContainer(), said = new Set();
  for (let y = 90; y < box.clientHeight; y += 15) for (let x = 20; x < box.clientWidth; x += 15) {
    const f = view3dBuildingAt(x, y);
    if (f) said.add(buildingName(f.properties, CFG.BUILDING_FLOOR_M));
  }
  return [...said];
});
ok(names.some(n => /^Edificio \(≈ \d+ m\)$/.test(n)) && names.includes("Edificio sin altura en OpenStreetMap (se dibuja a 5 m)"), "with a height, and without: " + names);
const osmPaint = await page.evaluate(() => { const p = n => view3d.gl.getPaintProperty("buildings", "fill-extrusion-" + n); return JSON.stringify([p("base"), p("height")]); });
await page.selectOption("#map3d-exaggeration", "2");
ok(await page.evaluate(() => { const p = n => view3d.gl.getPaintProperty("buildings", "fill-extrusion-" + n); return JSON.stringify([p("base"), p("height")]); }) === osmPaint.replace(/,1\]/g, ",2]"), "exaggerated like the terrain, base and roof: " + osmPaint);
await page.selectOption("#map3d-exaggeration", "1");
await page.evaluate(() => view3d.gl.jumpTo({ zoom: 13 }));
ok(await status() === "" && await page.evaluate(() => view3dBuildingAt(300, 300)) === null, "from far away there are none, and the bar does not go on about it: " + await status());

/* ---------- The Cadastre instead ---------- */
await page.evaluate(p => view3d.gl.jumpTo({ center: p, zoom: 17, pitch: 60 }), SOL);
const said = await choose("catastro", "#props-accept");
ok(/ovc\.catastro\.meh\.es/.test(said), "Propiedades says who is asked: " + said);
await settled();
await credit(/Dirección General del Catastro/);
ok(await kind() === "geojson" && await page.evaluate(() => !/OpenFreeMap/.test(document.querySelector("#map3d .maplibregl-ctrl-attrib").textContent)), "one source in place of the other, credit included");
const got = await page.evaluate(() => ({ want: view3d.buildings.want, cached: [...buildingTiles].map(([k, f]) => [k, f.length]) }));
ok(got.want[0] === "64187/49422" && asked[0].includes("bbox=40.415587,-3.705139,"), "the block in the centre, first: " + asked[0]);
ok(asked.length === got.want.length && got.want.length > 3, "each block once: " + asked.length + " of " + got.want.length);
ok(most === 3, "three at a time at most: " + most);
ok(got.cached.every(([, n]) => n === 11), "11 buildings in each: " + JSON.stringify(got.cached));
ok(await status() === "", "all in: nothing to say: " + await status());

/* Every one that arrived is in the source: MapLibre once lost whole blocks */
const lost = await page.waitForFunction(async () => {
  const data = await view3d.gl.getSource("buildings").getData(), ids = new Set(data.features.map(f => f.properties.id));
  const all = view3d.buildings.want.flatMap(k => buildingTiles.get(k)).map(f => f.properties.id);
  return all.every(id => ids.has(id)) ? { all: all.length, there: ids.size } : null;
}, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
ok(lost && lost.all === got.want.length * 11, "none is lost on the way to the map: " + JSON.stringify(lost));

/* ---------- The pointer, over terrain at 650 m ---------- */
/* The south front of the Casa de Correos (0444101VK4704C_part4, 5 floors) */
const target = await page.evaluate(() => {
  const f = buildingTiles.get("64187/49422").find(x => x.id === "0444101VK4704C_part4");
  view3d.gl.jumpTo({ center: [(f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2], zoom: 18.5, pitch: 0, bearing: 0 });
  return f.properties.floors;
});
await page.waitForFunction(() => view3d.gl.loaded() && Math.abs(view3d.gl.queryTerrainElevation(view3d.gl.getCenter()) - 650) < 2);
const mid = await page.evaluate(() => { const r = document.getElementById("map3d").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
const agree = await agreement();
ok(agree.building > 20 && agree.ground > 20 && agree.wrong === 0, "the pointer and the drawing agree, from above: " + JSON.stringify(agree));
await page.evaluate(() => view3d.gl.jumpTo({ pitch: 60 }));
await page.waitForFunction(() => view3d.gl.loaded());
const tip = await page.evaluate(async () => {
  const f = buildingTiles.get("64187/49422").find(x => x.id === "0444101VK4704C_part4");
  const gl = view3d.gl, box = gl.getContainer();
  for (let y = 60; y < box.clientHeight; y += 12) {
    for (let x = 20; x < box.clientWidth; x += 12) if (view3dBuildingAt(x, y) === f) return [x, y];
  }
  return null;
});
ok(tip, "tilted, it is still found");
if (tip) {
  const point = async () => {
    await page.mouse.move(mid[0] + tip[0] - 3, mid[1] + tip[1]);
    await page.mouse.move(mid[0] + tip[0], mid[1] + tip[1]);
    await page.waitForFunction(() => view3d.pointer && !view3d.frame); /* the hit test of this move is done */
  };
  /* Asked for by the user: its data are said only with the box of Propiedades ticked */
  await point();
  ok(await page.evaluate(() => !buildingInfo && document.getElementById("map3d-tip").hidden), "with nothing touched the pointer says nothing of a building");
  const box = async (on, button) => {
    await page.click("#gnp-editor-btn");
    await page.click("#props-tab-btn-sources");
    await page.setChecked("#props-building-info", on);
    await page.click(button);
  };
  await box(true, "#props-cancel");
  ok(await page.evaluate(() => !buildingInfo), "Cancel leaves the box as it was");
  await box(true, "#props-accept");
  await point();
  await page.waitForFunction(() => !document.getElementById("map3d-tip").hidden);
  const text = await page.textContent("#map3d-tip");
  ok(text === `Edificio de ${target} plantas (≈ ${target * 3} m) · 0444101VK4704C`, "the name: floors, estimated height and cadastral reference: " + text);
}

/* ---------- Height per floor and exaggeration ---------- */
const factor = () => page.evaluate(() => view3d.gl.getPaintProperty("buildings", "fill-extrusion-height")[2]);
ok(await factor() === 3, "3 m per floor");
await page.evaluate(() => setTunable("BUILDING_FLOOR_M", 3.5));
ok(await factor() === 3.5, "another height per floor is seen at once");
await page.selectOption("#map3d-exaggeration", "2");
ok(await factor() === 7, "exaggerated like the terrain and the rest of the volumes");
await page.selectOption("#map3d-exaggeration", "1");
await page.evaluate(() => setTunable("BUILDING_FLOOR_M", 3));

/* ---------- Colour by use and by age ---------- */
const colour = async (value, button) => {
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-sources");
  await page.selectOption("#props-building-colour", value);
  await page.click(button);
};
const painted = () => page.evaluate(() => JSON.stringify(view3d.gl.getPaintProperty("buildings", "fill-extrusion-color")));
const legend = () => page.evaluate(() => document.getElementById("map3d-legend").hidden ? "" : document.getElementById("map3d-legend").innerText);
const neutral = await painted(), shapes = asked.length;
ok(askedUses.length === 0 && await legend() === "", "in neutral nobody asks for uses or years, and there is no legend: " + askedUses.length);
await colour("use", "#props-accept");
await settled();
const wanted = await page.evaluate(() => view3d.buildings.want.length);
ok(askedUses.length === wanted && asked.length === shapes, `one more request per block and the shapes are not asked again: ${askedUses.length} of ${wanted}, ${asked.length - shapes}`);
ok(most <= 3, "three at a time, of both kinds: " + most);
/* Every part in the SOURCE of MapLibre, not only in our copy: the second update replaces the first */
const told = await page.waitForFunction(async () => {
  const data = await view3d.gl.getSource("buildings").getData(), all = view3d.buildings.want.flatMap(k => buildingTiles.get(k));
  const byId = new Map(data.features.map(f => [f.properties.id, f.properties]));
  return all.every(f => byId.get(f.id) && "use" in byId.get(f.id)) ? { repeated: data.features.length - byId.size, clock: byId.get("0444101VK4704C_part4"), missing: byId.get("0244604VK4704C_part2") } : null;
}, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
ok(told && told.repeated === 0 && told.clock.use === "4_3_" && told.clock.year === 1768, "every part has the use and year of its building: " + JSON.stringify(told));
ok(told && told.missing.use === "" && told.missing.year === 0, "one that the Cadastre does not list is «no data», not waiting for ever: " + JSON.stringify(told && told.missing));
ok(/^Uso principal del edificio\nVivienda\nComercio\nOficinas\nServicio público\nIndustria\nAgrario\nSin datos$/.test(await legend()), "the legend: " + await legend());
/* What is painted on the clock's building is the blue of the legend, and not the neutral */
const pixel = () => page.evaluate(tip => new Promise(resolve => {
  const gl = view3d.gl;
  gl.once("render", () => {
    const cv = document.createElement("canvas"); cv.width = gl.getContainer().clientWidth; cv.height = gl.getContainer().clientHeight;
    const c2 = cv.getContext("2d"); c2.drawImage(gl.getCanvas(), 0, 0, cv.width, cv.height);
    resolve([...c2.getImageData(tip[0], tip[1], 1, 1).data].slice(0, 3));
  });
  gl.triggerRepaint();
}), tip);
await page.waitForFunction(() => view3d.gl.loaded());
const blue = await pixel();
ok(blue[2] > blue[0] * 1.5, "the building is painted as a public service: " + blue);
if (tip) {
  await page.mouse.move(mid[0] + tip[0] - 3, mid[1] + tip[1]);
  await page.mouse.move(mid[0] + tip[0], mid[1] + tip[1]);
  await page.waitForFunction(() => /1768/.test(document.getElementById("map3d-tip").textContent));
  ok(/\nServicio público · construido o reformado en 1768$/.test(await page.textContent("#map3d-tip")), "the pointer says both: " + await page.textContent("#map3d-tip"));
}
const usesSoFar = askedUses.length;
await colour("age", "#props-cancel");
ok(/"use"\]/.test(await painted()) && /^Uso/.test(await legend()), "Cancel leaves the colour and the legend as they were");
await colour("age", "#props-accept");
ok(/"year"\]/.test(await painted()) && /^Año de construcción o de la última reforma\nAntes de 1900\n/.test(await legend()) && askedUses.length === usesSoFar, "by age, with what had already come: " + await legend());
await page.click("#gnp-editor-btn");
await page.click("#props-tab-btn-sources");
ok(await page.isEnabled("#props-building-colour"), "the Cadastre can be coloured");
await page.selectOption("#props-src-buildings", "osm");
ok(await page.isDisabled("#props-building-colour") && await legend() === "", "OpenStreetMap cannot, and its legend goes");
await page.click("#props-cancel");
await settled();
ok(await page.evaluate(() => view3dBuildingsColour()?.id) === "age" && asked.length === shapes, "Cancel brings both back");
/* Uses that fail: the shapes stay, neutral, and it is said once */
usesFail = true;
await page.evaluate(() => view3d.gl.jumpTo({ center: [-3.69, 40.42], zoom: 17, pitch: 0 }));
await settled();
ok(await messages() === 1 && await page.evaluate(() => msgLog.some(m => /el uso y el año de alguna zona/.test(m.text))), "it says that the uses are what is missing: " + await messages());
ok(await page.evaluate(() => view3d.buildings.want.every(k => buildingTiles.get(k).length === 11 && !buildingTiles.get(k).some(f => "use" in f.properties))), "the shapes are there, still waiting for their colour");
usesFail = false;
await page.evaluate(() => { for (const k of view3d.buildings.failed.keys()) view3d.buildings.failed.set(k, -1e9); view3dBuildingsLoad(); });
await settled();
ok(await page.evaluate(() => view3d.buildings.want.every(k => buildingTold.has(k))), "asked again later, they come");
/* Back to neutral in the middle: what was on its way is not wanted any more */
await page.evaluate(() => { view3d.buildings.warned = false; msgLog.length = 0; });
mode = "hang";
await page.evaluate(() => { buildingTold.clear(); view3dBuildingsLoad(); });
await page.waitForFunction(() => view3d.buildings.jobs.size === 3);
ok(/falta el color de \d+ zonas/.test(await status()), "the bar says what is left: " + await status());
await colour("", "#props-accept");
ok(await page.evaluate(() => view3d.buildings.jobs.size) === 0 && await painted() === neutral && await legend() === "" && await messages() === 0, "back to neutral: nothing on its way, no legend, no message");
mode = "ok";
now = 0;
await page.evaluate(p => view3d.gl.jumpTo({ center: p, zoom: 17, pitch: 60 }), SOL);
await settled();

/* ---------- Cancel, and off ---------- */
await choose("", "#props-cancel");
ok(await page.evaluate(() => buildingSource === "catastro" && !!view3d.gl.getLayer("buildings")), "Cancel leaves the buildings");
let before = asked.length;
await page.evaluate(() => view3dBuildingsLoad());
ok(asked.length === before, "what has already come is not asked again");

/* ---------- Too far, and no data ---------- */
await page.evaluate(() => view3d.gl.jumpTo({ zoom: 13 }));
ok(/acercarse más/.test(await status()) && asked.length === before, "from far away nothing is asked, and it says why: " + await status());
mode = "none";
await page.evaluate(() => view3d.gl.jumpTo({ center: [-2.94, 43.26], zoom: 17, pitch: 0 }));
await settled();
ok(/no tiene datos aquí/.test(await status()) && await messages() === 0, "no data is said in the bar and is not a fault: " + await status());

/* ---------- A block that fails ---------- */
mode = "fail";
await page.evaluate(() => view3d.gl.jumpTo({ center: [-3.68, 40.43], zoom: 17 }));
await settled();
ok(await messages() === 1, "several blocks fail and it is told once: " + await messages());
before = asked.length;
mode = "ok";
await page.evaluate(() => view3dBuildingsLoad());
ok(asked.length === before, "it is not asked again at once");
await page.evaluate(() => { for (const k of view3d.buildings.failed.keys()) view3d.buildings.failed.set(k, -1e9); view3dBuildingsLoad(); });
await settled();
ok(asked.length > before && await status() === "", "later, when the camera moves, it is: " + (asked.length - before));

/* ---------- Leaving in the middle ---------- */
mode = "hang";
now = 0;
await page.evaluate(() => view3d.gl.jumpTo({ center: [-3.66, 40.45] }));
await page.waitForFunction(() => view3d.buildings.jobs.size === 3);
ok(/faltan \d+ zonas/.test(await status()), "it says how many are left: " + await status());
const jobs = await page.evaluateHandle(() => [...view3d.buildings.jobs.values()]);
await page.click("#map3d-back");
ok(await jobs.evaluate(list => list.every(j => j.gone && j.ctl.signal.aborted)), "leaving cancels what was on its way");
ok(await messages() === 1, "with no message about it");
mode = "ok";

const csp = await page.evaluate(() => window.__csp);
ok(csp.every(v => v === "script-src ← wasm-eval"), "no CSP violation but deck.gl's wasm probe (see view3d.mjs): " + csp);

/* ---------- Kept ---------- */
const reload = async () => { await page.reload(); await waitAppReady(page); await page.evaluate(() => { elevSources.mdt = null; }); };
await page.waitForFunction(async () => await dbLoadBuildingSource() === "catastro");
await reload();
await page.waitForFunction(() => buildingSource === "catastro");

/* ---------- Back to the tiles, that now fail; and none ---------- */
tilesFail = true;
await page.evaluate(() => map.setView([40.45, -3.60], 17, { animate: false }));
await enter();
ok(await choose("osm", "#props-accept") === "https://tiles.openfreemap.org/planet" && await kind() === "vector", "back to OpenStreetMap");
await page.waitForFunction(() => msgLog.some(m => /Edificios de la vista 3D/.test(m.text)));
await page.waitForFunction(() => view3d.gl.loaded());
ok(await messages() === 1, "several tiles fail and it is told once: " + await messages());
await choose("", "#props-accept");
ok(await page.evaluate(() => !view3d.gl.getLayer("buildings") && !view3d.gl.getSource("buildings") && !/OpenFreeMap/.test(document.querySelector("#map3d .maplibregl-ctrl-attrib").textContent)) && await status() === "", "«Ninguna»: no buildings and no credit");
await page.waitForFunction(async () => await dbLoadBuildingSource() === null);
await page.waitForFunction(async () => await dbLoadBuildingInfo() === true);
await page.evaluate(() => dbSaveBuildingColour("age"));
before = tiles.length; /* only now: with the source on, the view may still ask for a tile */
await reload();
await enter();
ok(await page.evaluate(() => buildingInfo && buildingColour === "age"), "the box of the data and the colour are kept too");
ok(await legend() === "", "and with no buildings there is no legend");
ok(await page.evaluate(() => buildingSource) === null && tiles.length === before, "none is kept as none, not as the default, and nothing is asked: " + await page.evaluate(() => buildingSource) + " " + tiles.slice(before));
await page.click("#map3d-back");
await page.evaluate(() => openDb().then(db => new Promise(res => {
  const tx = db.transaction(DB_TREE, "readwrite");
  tx.objectStore(DB_TREE).put({ v: 1, id: "javascript:alert(1)" }, BUILDING_SOURCE_KEY);
  tx.objectStore(DB_TREE).put({ v: 1, id: "toString" }, BUILDING_COLOUR_KEY);
  tx.oncomplete = res;
})));
ok(await page.evaluate(() => dbLoadBuildingSource()) === "osm", "a saved source that is not in the catalogue is the default one");
ok(await page.evaluate(() => dbLoadBuildingColour()) === null, "…and a saved colour that is not in the list, the neutral one");

ok(errors.filter(e => !/400|500/.test(e)).length === 0, "no errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
