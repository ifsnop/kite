/* The 3D view, end to end in a real browser (WebGL in software).

   The two libraries come from the local CDN copy (with their SRI), the base
   map is the 1x1 tile of `stubTiles` and the terrain is a flat tile built
   here (a constant 1000 m), so no height depends on the network.

   Checks: nothing is downloaded until it is asked for; entering keeps the 2D
   view and leaving without moving does not touch it; each altitude mode ends
   where it should (draped, above sea level, above ground
   over the 1000 m terrain) and is drawn at that height on screen; a layer
   switched off is not in the scene and appears when switched on; moving in 3D
   comes back to the 2D map; a tree focus moves the 3D camera; the shortcut;
   and no CSP violation (MapLibre's worker is a blob).
   The pure part is in tests/view3d.js.                                     */
import zlib from "node:zlib";
import { chromium } from "playwright";
import { launchOptions, serve, openApp, reporter, READABLE } from "./_browser.mjs";
import { ignFakes, IGN_ROUTE } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER VIEW 3D TESTS OK");
const GROUND = 1000;

/* A 256x256 «terrarium» tile of constant height: h = R*256 + G + B/256 - 32768 */
function flatTile(height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const v = height + 32768;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 256 }, () => [v >> 8, v & 255, 0]).flat())]);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(256, 0); head.writeUInt32BE(256, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(256).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

const square = (lon, lat, z) => [[lon, lat], [lon + 0.01, lat], [lon + 0.01, lat + 0.01], [lon, lat + 0.01], [lon, lat]]
  .map(([x, y]) => `${x},${y},${z}`).join(" ");
const polygon = (name, lon, mode, z, extra = "", visible = true) =>
  `<Placemark><name>${name}</name>${visible ? "" : "<visibility>0</visibility>"}<Polygon>${extra}`
  + `${mode ? `<altitudeMode>${mode}</altitudeMode>` : ""}<outerBoundaryIs><LinearRing>`
  + `<coordinates>${square(lon, 40.40, z)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Vuelo</name><open>1</open>
${polygon("Suelo", -3.75, "clampToGround", 500)}
${polygon("Sobre el suelo", -3.73, "relativeToGround", 300, "<extrude>1</extrude>")}
<Placemark><name>Irregular</name><Polygon><extrude>1</extrude><altitudeMode>relativeToGround</altitudeMode><outerBoundaryIs><LinearRing><coordinates>-3.65,40.40,100 -3.64,40.40,300 -3.64,40.41,500 -3.65,40.41,200 -3.65,40.40,100</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><name>Irregular AMSL</name><Polygon><altitudeMode>absolute</altitudeMode><outerBoundaryIs><LinearRing><coordinates>-3.63,40.40,2100 -3.62,40.40,2300 -3.62,40.41,2500 -3.63,40.41,2200 -3.63,40.40,2100</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
${polygon("Sobre el mar", -3.71, "absolute", 2500)}
${polygon("Apagado", -3.69, "absolute", 2500, "", false)}
${polygon("Muro", -3.67, "absolute", 2500, "<extrude>1</extrude>", false)}
<Placemark><name>Ruta AGL</name><LineString><altitudeMode>relativeToGround</altitudeMode>
<coordinates>-3.74,40.39,200 -3.70,40.39,200</coordinates></LineString></Placemark>
<Placemark><name>Punto alto</name><Point><altitudeMode>absolute</altitudeMode><coordinates>-3.72,40.405,3000</coordinates></Point></Placemark>
</Document></kml>`;

const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 8994);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 1280, height: 800 } });
const asked = [];
page.on("request", r => { if (/maplibre|deck\.gl|elevation-tiles/.test(r.url())) asked.push(r.url()); });
const tile = flatTile(GROUND);
/* MapLibre fetches its tiles, so the stand-in base map needs CORS (the real
   servers send it; the shared stub is for Leaflet's <img>)               */
const BLANK = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/+L1fwAIfgN/f1c1QQAAAABJRU5ErkJggg==", "base64");
await ctx.route(/tile\.openstreetmap\.org/, route => route.fulfill({ status: 200, contentType: "image/png",
  headers: { "Access-Control-Allow-Origin": "*" }, body: BLANK }));
await ctx.route(/elevation-tiles-prod/, route => route.fulfill({ status: 200, contentType: "image/png",
  headers: { "Access-Control-Allow-Origin": "*" }, body: tile }));

/* The terrain of these tests is the flat AWS tile; the IGN has its own block below */
await page.evaluate(() => { elevSources.mdt = null; });
await page.evaluate(async k => { await handleDroppedFiles([new File([k], "vuelo.kml")]); }, KML);
await page.evaluate(() => map.setView([40.40, -3.72], 13, { animate: false }));
const view2d = () => page.evaluate(() => ({ c: map.getCenter(), z: map.getZoom(), b: map.getBearing() }));
const before = await view2d();
ok(asked.length === 0, "nothing of the 3D view is downloaded before asking: " + asked);

/* Ready = style loaded, overlay in place and the heights read with the tiles in */
const ready = () => page.waitForFunction(() => view3d && view3d.overlay && view3d.scene && view3d.gl.loaded(), null, { timeout: 60000 });
await page.click("#view3d-toggle");
await ready();
ok(asked.some(u => /maplibre-gl\.js/.test(u)) && asked.some(u => /deck\.gl/.test(u)), "the libraries arrive on demand");
ok(asked.some(u => /elevation-tiles/.test(u)), "and the terrain tiles are asked");

const state = await page.evaluate(() => ({
  shown: !document.getElementById("map3d").hidden,
  inert: document.getElementById("map").inert,
  pressed: document.getElementById("view3d-toggle").getAttribute("aria-pressed"),
  center: view3d.gl.getCenter(), zoom: view3d.gl.getZoom(), pitch: view3d.gl.getPitch(),
  ground: view3d.gl.queryTerrainElevation([-3.72, 40.40]),
  drape: view3d.scene.drape.map(f => f.properties.name),
  solids: view3d.scene.solids.map(s => s.name),
  paths: view3d.scene.paths.map(s => [s.name, s.rel]),
  points: view3d.scene.points.map(s => [s.name, s.position[2]])
}));
ok(state.shown && state.inert && state.pressed === "true", "the 3D box is up and the 2D map inert: " + JSON.stringify(state));
/* Black behind everything, whatever the 2D map colour is (asked for by the user) */
const black = await page.evaluate(() => ({
  box: getComputedStyle(document.getElementById("map3d")).backgroundColor,
  layer: view3d.gl.getPaintProperty("bg", "background-color"),
  map2d: getComputedStyle(map.getContainer()).backgroundColor
}));
ok(black.box === "rgb(0, 0, 0)" && black.layer === "#000", "the 3D background is black, not the 2D map colour (" + black.map2d + "): " + JSON.stringify(black));
ok(Math.abs(state.center.lat - before.c.lat) < 1e-6 && Math.abs(state.center.lng - before.c.lng) < 1e-6, "same centre");
ok(Math.abs(state.zoom - (before.z - 1)) < 1e-6 && state.pitch > 30, "same scale, tilted: " + state.zoom + " " + state.pitch);
ok(Math.abs(state.ground - GROUND) < 2, "the terrain is the 1000 m of the tile: " + state.ground);
ok(state.drape.join() === "Suelo", "clampToGround is draped: " + state.drape);
ok(state.solids.filter(n => n === "Sobre el suelo").length === 5, "relativeToGround + extrude: a face and four walls, lifted by the ground");
ok(state.solids.includes("Sobre el mar") && !state.solids.includes("Apagado"), "absolute in deck.gl, what is off is not: " + state.solids);
ok(state.paths.some(([n, rel]) => n === "Ruta AGL" && rel), "the line above ground is relative: " + JSON.stringify(state.paths));
ok(JSON.stringify(state.points) === JSON.stringify([["Punto alto", 3000]]), "the high point: " + JSON.stringify(state.points));

/* Heights on screen: what deck draws for the relative line sits at ground + 200 */
const drawn = await page.waitForFunction(() => {
  const layers = view3d.overlay._props.layers;
  const line = layers.find(l => l.id === "paths").props.data.find(d => d.name === "Ruta AGL");
  const solid = layers.find(l => l.id === "solids").props.data.find(d => d.name === "Sobre el mar");
  return line.path[0][2] > 1000 ? { line: line.path[0][2], solid: solid.polygon[0][0][2] } : null;
}, null, { timeout: 30000 }).then(h => h.jsonValue());
ok(Math.abs(drawn.line - 1200) < 2, "200 m above a 1000 m ground: " + drawn.line);
ok(drawn.solid === 2500, "2500 m above sea level stays there: " + drawn.solid);

/* Vertices at different heights are drawn at different heights (it was one cube): 1000 m ground */
const uneven = await page.waitForFunction(() => {
  const solids = view3d.overlay._props.layers.find(l => l.id === "solids").props.data;
  const rel = solids.find(d => d.name === "Irregular").polygon[0].map(p => Math.round(p[2]));
  const abs = solids.find(d => d.name === "Irregular AMSL").polygon[0].map(p => Math.round(p[2]));
  return rel[0] > 1000 ? { rel, abs } : null;
}, null, { timeout: 30000 }).then(h => h.jsonValue());
ok(uneven.rel.join() === "1100,1300,1500,1200,1100", "above ground: ground + the height of each vertex: " + uneven.rel);
ok(uneven.abs.join() === "2100,2300,2500,2200,2100", "above sea level: the height of each vertex: " + uneven.abs);

/* The absolute square is really on the canvas, above its spot on the ground, and pickable */
const picked = await page.waitForFunction(() => {
  const c = view3d.gl.getCanvas();
  for (let y = 0; y < c.clientHeight; y += 8) {
    for (let x = 0; x < c.clientWidth; x += 8) {
      const o = view3d.overlay.pickObject({ x, y, radius: 2 });
      if (o && o.object && o.object.name === "Sobre el mar") return true;
    }
  }
  return false;
}, null, { timeout: 30000, polling: 1000 }).then(() => true, () => false);
ok(picked, "the absolute polygon is drawn and can be picked");

/* Walls are vertical faces: they must have triangles (they once had none) */
await page.evaluate(() => [...document.querySelectorAll("#tree li")].find(x => x._name === "Muro")
  .querySelector(":scope > .node-row input[type=checkbox]").click());
const walls = await page.waitForFunction(() => {
  const layer = view3d.overlay._deck.layerManager.getLayers().find(l => l.id === "solids");
  const data = layer.props.data, t = layer.state.polygonTesselator, starts = Array.from(t.indexStarts);
  const mine = data.map((d, i) => (d.name === "Muro" ? starts[i + 1] - starts[i] : null)).filter(n => n !== null);
  return mine.length ? mine : null;
}, null, { timeout: 10000 }).then(h => h.jsonValue());
ok(walls.length === 5 && walls.every(n => n === 6), "a top face and four walls, two triangles each: " + walls);

/* Switching a layer on reaches the view after the delay */
await page.evaluate(() => [...document.querySelectorAll("#tree li")].find(x => x._name === "Apagado")
  .querySelector(":scope > .node-row input[type=checkbox]").click());
await page.waitForFunction(() => view3d.scene.solids.some(s => s.name === "Apagado"), null, { timeout: 10000 });

/* Leaving without having moved does not touch the 2D view */
ok(await page.evaluate(() => document.getElementById("map3d-back").textContent) === "Cerrar Vista", "the way out says what it does");
await page.click("#map3d-back");
let now = await view2d();
ok(await page.evaluate(() => !view3d && document.getElementById("map3d").hidden && !document.getElementById("map").inert),
  "back in 2D, nothing left over");
ok(now.z === before.z && now.c.lat === before.c.lat && now.c.lng === before.c.lng && now.b === before.b, "the view is untouched: " + JSON.stringify(now));

/* Shortcut, follow a 2D move, and a user move comes back */
await page.keyboard.press("Shift+Digit3");
await ready();
ok(true, "Shift+3 enters");
await page.evaluate(() => map.setView([40.41, -3.70], 14, { animate: false }));
await page.waitForFunction(() => Math.abs(view3d.gl.getCenter().lng + 3.70) < 1e-4 && Math.abs(view3d.gl.getZoom() - 13) < 0.01, null, { timeout: 10000 });
const box = await page.locator("#map3d-canvas").boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2, { steps: 10 });
await page.mouse.up();
await page.waitForFunction(() => view3d.moved && !view3d.gl.isMoving(), null, { timeout: 20000 });
/* The mouse gestures the shortcuts sheet promises in 3D: the drag above moved
   the map; the wheel and a double click zoom in */
const zoomNow = () => page.evaluate(() => view3d.gl.getZoom());
const z0 = await zoomNow();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.wheel(0, -400);
await page.waitForFunction(z => view3d.gl.getZoom() > z + 0.05, z0, { timeout: 20000 });
await page.waitForFunction(() => !view3d.gl.isMoving(), null, { timeout: 20000 });
const z1 = await zoomNow();
ok(z1 > z0, "the wheel zooms in on the 3D view: " + z0 + " → " + z1);
await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForFunction(z => view3d.gl.getZoom() > z + 0.5, z1, { timeout: 20000 });
await page.waitForFunction(() => !view3d.gl.isMoving(), null, { timeout: 20000 });
ok(await zoomNow() > z1 + 0.5, "a double click zooms in on the 3D view");
const there = await page.evaluate(() => view3d.gl.getCenter());
await page.keyboard.press("Shift+Digit3");
now = await view2d();
ok(Math.abs(now.c.lng - there.lng) < 1e-3 && Math.abs(now.c.lat - there.lat) < 1e-3 && now.c.lng !== -3.70,
  "what the user moved comes back to 2D: " + JSON.stringify([now.c, there]));

/* A long name under the pointer near the edges: it once grew the page past the
   window, whose scrollbars resized the whole view again and again          */
await page.evaluate(async () => {
  const ring = "-4.5,39.8 -3,39.8 -3,41 -4.5,41 -4.5,39.8";
  const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Z</name><Placemark>`
    + `<name>Zona restringida de pruebas con un nombre bastante largo para la etiqueta</name><Polygon><outerBoundaryIs>`
    + `<LinearRing><coordinates>${ring}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
  await handleDroppedFiles([new File([kml], "zona.kml")]);
});
await page.keyboard.press("Shift+Digit3");
await ready();
const frame = await page.locator("#map3d").boundingBox();
const size = () => page.evaluate(() => {
  const d = document.documentElement, box = document.getElementById("map3d");
  return [d.scrollWidth, d.scrollHeight, box.offsetWidth, box.offsetHeight].join();
});
const still = await size();
for (const [dx, dy] of [[300, 300], [frame.width - 8, frame.height / 2], [frame.width / 2, frame.height - 40], [frame.width - 8, frame.height - 40]]) {
  const x = frame.x + dx, y = frame.y + dy;
  await page.mouse.move(x - 3, y);
  await page.mouse.move(x, y);
  const tip = await page.waitForFunction(() => {
    const t = document.getElementById("map3d-tip");
    return !t.hidden && { left: t.offsetLeft, top: t.offsetTop, width: t.offsetWidth, height: t.offsetHeight };
  }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
  ok(tip && tip.left >= 0 && tip.top >= 0 && tip.left + tip.width <= frame.width && tip.top + tip.height <= frame.height,
    `the name stays inside the view at ${dx},${dy}: ` + JSON.stringify(tip));
  ok(tip && tip.height < 60, "and is not squeezed into a tall column: " + JSON.stringify(tip));
  ok(await size() === still, "the page does not grow nor the view resize: " + still + " → " + await size());
}

/* Turning the camera: no name in the way */
await page.mouse.move(frame.x + 300, frame.y + 300);
await page.mouse.down({ button: "right" });
await page.mouse.move(frame.x + 450, frame.y + 340, { steps: 8 });
ok(await page.evaluate(() => document.getElementById("map3d-tip").hidden), "no name while the camera is being turned");
await page.mouse.up({ button: "right" });

/* A resize of the window does not take the turned camera back to the 2D one */
await page.waitForFunction(() => !view3d.gl.isMoving(), null, { timeout: 20000 });
const camera = () => page.evaluate(() => [view3d.gl.getBearing(), view3d.gl.getCenter().lng, view3d.gl.getCenter().lat, view3d.gl.getZoom()]);
const turned = await camera();
ok(Math.abs(turned[0]) > 1, "the camera was turned: " + turned);
for (const width of [1230, 1180, 1130, 1080, 1280]) {
  await page.setViewportSize({ width, height: 800 });
  await page.waitForTimeout(300);
}
const after = await camera();
ok(after.every((n, i) => Math.abs(n - turned[i]) < 0.01), "and stays so after resizing: " + JSON.stringify([turned, after]));

/* R puts north up, as in 2D, keeping the tilt, and leaving takes it back to 2D */
await page.evaluate(() => view3d.gl.jumpTo({ bearing: 40 }));
await page.locator("#map3d-canvas canvas").click({ position: { x: 200, y: 200 } });
const tilt = await page.evaluate(() => view3d.gl.getPitch());
await page.keyboard.press("r");
await page.waitForFunction(() => !view3d.gl.isMoving() && Math.abs(view3d.gl.getBearing()) < 0.01, null, { timeout: 10000 });
ok(Math.abs(await page.evaluate(() => view3d.gl.getPitch()) - tilt) < 0.01, "R keeps the tilt");
await page.evaluate(() => map.setBearing(25));
await page.evaluate(() => view3d.gl.jumpTo({ bearing: 40 }));
await page.keyboard.press("R");
await page.waitForFunction(() => !view3d.gl.isMoving() && Math.abs(view3d.gl.getBearing()) < 0.01, null, { timeout: 10000 });
await page.keyboard.press("Shift+Digit3");
ok(Math.abs(await page.evaluate(() => map.getBearing())) < 0.01, "R in 3D counts as the user's move: the 2D map comes back with north up");

/* ---------- The sky (76-view3d-sky.js) ----------
   Only seen when the camera is tilted towards the horizon (pitch 80): at the
   default pitch of 60 the horizon is above the top of the screen. The sky
   canvas is read back in the SAME task that draws it (a WebGL canvas without
   preserveDrawingBuffer is blank afterwards).                              */
await page.keyboard.press("Shift+Digit3");
await ready();
const fov = await page.evaluate(() => view3d.gl.transform.fov);
ok(Math.abs(fov - 36.87) < 0.01, "MapLibre's field of view is the one the sky assumes: " + fov);
const skyUi = await page.evaluate(() => {
  const sel = document.getElementById("map3d-sky"), cv = document.getElementById("map3d-sky-canvas");
  return { options: [...sel.options].map(o => o.value).join(), value: sel.value, hasSky: !!view3d.sky,
    first: document.getElementById("map3d").firstElementChild === cv, events: getComputedStyle(cv).pointerEvents,
    canvases: document.querySelectorAll("#map3d-sky-canvas").length };
});
ok(skyUi.options === "real,day,night" && skyUi.value === "real" && skyUi.hasSky, "the selector: real time, day, night; real time by default: " + JSON.stringify(skyUi));
ok(skyUi.first && skyUi.events === "none" && skyUi.canvases === 1, "the sky canvas is behind MapLibre's and takes no mouse: " + JSON.stringify(skyUi));

const setSky = (mode, when, bearing) => page.evaluate(([m, w, b]) => {
  view3dSkyClock = () => new Date(w);
  const sel = document.getElementById("map3d-sky");
  sel.value = m; sel.dispatchEvent(new Event("change"));
  view3d.gl.jumpTo({ bearing: b, pitch: 80 });
}, [mode, when, bearing]);
const skyPixels = () => page.evaluate(() => {
  view3dSkyDraw();
  const { gl } = view3d.sky.r, c = view3d.sky.canvas, W = c.width, H = c.height, px = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const at = (x, y) => { const i = ((H - 1 - y) * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  const lum = (x, y) => at(x, y).reduce((a, b) => a + b, 0);
  let bright = 0;
  for (let y = 0; y < H * 0.18; y++) for (let x = 0; x < W; x++) if (lum(x, y) > 330) bright++;
  const spread = y => { let lo = 1e9, hi = -1; for (let x = 0; x < W; x++) { const l = lum(x, y); lo = Math.min(lo, l); hi = Math.max(hi, l); } return hi - lo; };
  return { W, H, top: at(W >> 1, 4), bright, spread: Math.max(spread(40), spread(90), spread(Math.floor(H * 0.17))),
    fog: view3d.gl.getSky()["fog-color"], horizonY: Math.round(H * 0.2355) };
});
await page.waitForFunction(() => view3d.gl.isStyleLoaded(), null, { timeout: 20000 });

await setSky("day", "2026-12-16T21:30:00Z", 200);
const dayPx = await skyPixels();
ok(dayPx.top[2] > dayPx.top[0] + 25 && dayPx.top[2] > 130, "forced day: a blue sky: " + dayPx.top);
ok(dayPx.spread > 15, "…with clouds (the brightness changes along a row): " + dayPx.spread);
const night = await (async () => { await setSky("night", "2026-12-16T21:30:00Z", 140); return skyPixels(); })();
ok(night.top.every(c => c < 40), "forced night: a dark sky: " + night.top);
ok(night.bright >= 8, "…with stars: " + night.bright + " bright pixels");
ok(dayPx.fog !== night.fog, "MapLibre's fog takes the colour of the horizon: " + dayPx.fog + " / " + night.fog);
/* Real time follows the clock: the same view at noon and at midnight (Madrid) */
await setSky("real", "2026-06-21T11:00:00Z", 200);
const noon = await skyPixels();
await setSky("real", "2026-12-16T01:00:00Z", 140);
const midnight = await skyPixels();
ok(noon.top[2] > noon.top[0] + 25 && midnight.top.every(c => c < 40) && midnight.bright >= 5,
  "real time: blue at noon, dark with stars at midnight: " + noon.top + " / " + midnight.top + " / " + midnight.bright);
const lowSun = await (async () => { await setSky("real", "2026-06-21T18:20:00Z", 280); return skyPixels(); })();
ok(lowSun.top[2] > 80, "low sun: still a lit sky: " + lowSun.top);

/* ---------- Pointing at a star: its name, its constellation and the lines of the figure ----------
   A night with the clock fixed; the suite looks for a star with a constellation that is
   inside the strip of sky (past the 3D bar and the buttons) and points at it.          */
await setSky("night", "2026-12-16T21:30:00Z", 140);
const findStar = figure => page.evaluate(figure => {
  const s = view3d.sky, cv = s.canvas, r = cv.getBoundingClientRect();
  view3dSkyDraw();
  for (let bearing = 0; bearing < 360; bearing += 10) {
    /* the stars that light no figure are few: looking up there is room to find one */
    view3dAim(figure ? 0 : 1, { bearing, pitch: figure ? 80 : 84 });
    view3dSkyDraw();
    const w = cv.clientWidth, h = cv.clientHeight;
    const basis = skyCameraBasis(view3d.gl.getBearing(), view3d.gl.getPitch()), tan = Math.tan(skyFovDeg(view3d.gl) * SKY_RAD / 2);
    const shift = skyLensShift(view3d.gl.getPadding(), h);
    for (let i = 0; i < s.r.stars.n; i++) {
      const info = skyParseInfo(SKY_STARS.info[i]);
      const v = [s.r.vectors[i * 3], s.r.vectors[i * 3 + 1], s.r.vectors[i * 3 + 2]];
      if (v[2] < 0.08) continue;
      const n = skyProject(v, basis, tan, w / h, shift);
      if (!n) continue;
      const x = (n[0] + 1) / 2 * w, y = (1 - n[1]) / 2 * h;
      if (!(x > 120 && x < w - 100 && y > 70 && y < h * (figure ? 0.2 : 0.6))) continue;
      if (skyLightsFigure(s.r.stars.ra[i], s.r.stars.dec[i], info.con, SKY_CONSTELLATIONS) !== figure) continue;
      /* a layer under the pointer has the tip to itself (the same test as the hover's) */
      const box = [[x + 3 - VIEW3D_HIT_PX, y + 2 - VIEW3D_HIT_PX], [x + 3 + VIEW3D_HIT_PX, y + 2 + VIEW3D_HIT_PX]];
      const layer = view3d.overlay.pickObject({ x: x + 3, y: y + 2, radius: VIEW3D_HIT_PX })
        || (view3d.gl.getLayer("drape-fill") && view3d.gl.queryRenderedFeatures(box, { layers: ["drape-point", "drape-line", "drape-fill"] })[0]);
      if (!layer) return { i, bearing, x: r.left + x, y: r.top + y, info };
    }
  }
  return null;
}, figure);
const star = await findStar(true);
ok(star, "there is a star with a constellation in the strip of sky: " + JSON.stringify(star));
const lumSum = () => page.evaluate(() => {
  view3dSkyDraw();
  const { gl } = view3d.sky.r, c = view3d.sky.canvas, W = c.width, H = c.height, px = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let sum = 0;
  for (let y = 0; y < Math.floor(H * 0.2); y++) for (let x = 0; x < W; x++) { const i = ((H - 1 - y) * W + x) * 4; sum += px[i] + px[i + 1] + px[i + 2]; }
  return sum;
});
await page.mouse.move(100, 400); /* off the map (the tree): nothing */
await page.mouse.move(star.x + 3, star.y + 2);
await page.waitForFunction(() => !document.getElementById("map3d-tip").hidden, null, { timeout: 10000 });
const tip = await page.evaluate(() => ({ text: document.getElementById("map3d-tip").textContent, star: document.getElementById("map3d-tip").classList.contains("star"),
  hover: view3d.sky.hover && { ...view3d.sky.hover }, lines: view3d.sky.lineCount }));
const conName = await page.evaluate(c => SKY_CONSTELLATIONS[c].es, star.info.con);
ok(tip.star && tip.text.includes(star.info.designation) && (!star.info.proper || tip.text.includes(star.info.proper)), "the tip names the star: " + JSON.stringify(tip.text));
ok(tip.text.includes("Constelación " + conName) && /magnitud -?\d\.\d/.test(tip.text), "…and its constellation and magnitude: " + JSON.stringify(tip.text));
ok(tip.text.includes(conName + "* ·") === await page.evaluate(i => skyFigureDistance(view3d.sky.r.stars.ra[i], view3d.sky.r.stars.dec[i], SKY_CONSTELLATIONS[skyParseInfo(SKY_STARS.info[i]).con].lines) > SKY_FIGURE_MARGIN, star.i),
  "…with an asterisk only if the lines do not reach it: " + JSON.stringify(tip.text));
ok(tip.hover && tip.hover.index === star.i && tip.hover.con === star.info.con && tip.lines > 0, "the star and its constellation are marked, with lines: " + JSON.stringify(tip));
const withLines = await lumSum();
await page.mouse.move(100, 400); /* off the map */
await page.waitForFunction(() => document.getElementById("map3d-tip").hidden, null, { timeout: 10000 });
ok(await page.evaluate(() => !view3d.sky.hover && !view3d.sky.lineCount), "moving off the star clears the marks");
const without = await lumSum();
ok(withLines > without, `the lines and the marked star light up the sky: ${withLines} against ${without}`);
/* A star nearer to the figure of another constellation: named, but no figure lights up */
const loose = await findStar(false);
ok(loose, "there is a star away from its figure in the strip of sky: " + JSON.stringify(loose));
await page.mouse.move(loose.x + 1, loose.y + 1);
await page.waitForFunction(i => view3d.sky.hover && view3d.sky.hover.index === i, loose.i, { timeout: 10000 });
const looseTip = await page.evaluate(c => ({ text: document.getElementById("map3d-tip").textContent, lines: view3d.sky.lineCount, con: SKY_CONSTELLATIONS[c].es }), loose.info.con);
ok(looseTip.text.includes("Constelación " + looseTip.con + "* ·") && looseTip.lines === 0, "it says its constellation, with the asterisk of a star that is not in the drawing, and draws no figure: " + JSON.stringify(looseTip));
await page.mouse.move(100, 400);
await page.evaluate(() => view3dAim(0, { pitch: 80 }));
/* By day there are no stars to point at */
await setSky("day", "2026-12-16T21:30:00Z", star.bearing);
await page.mouse.move(star.x + 3, star.y + 2);
await page.mouse.move(star.x + 4, star.y + 2);
await page.waitForTimeout(400);
ok(await page.evaluate(() => document.getElementById("map3d-tip").hidden && !view3d.sky.hover), "by day nothing is offered under the pointer");
await page.mouse.move(100, 400); /* off the map */

/* ---------- Looking up: past the end of the tilt the lens shifts ---------- */
await setSky("night", "2026-12-16T21:30:00Z", 180);
await page.evaluate(() => view3d.gl.jumpTo({ pitch: 70 }));
const aim = () => page.evaluate(() => ({ pitch: view3d.gl.getPitch(), look: view3d.look, top: view3d.gl.getPadding().top,
  fov: view3d.gl.transform.fov, bearing: view3d.gl.getBearing(), lng: view3d.gl.getCenter().lng, lat: view3d.gl.getCenter().lat }));
const level = a => a.look === 0 && a.top === 0 && Math.abs(a.fov - 36.87) < 0.01;
const turn = async (dx, dy) => {
  await page.mouse.move(800, 500);
  await page.mouse.down({ button: "right" });
  /* few steps: with software WebGL each one costs about a second */
  for (let i = 1; i <= 5; i++) { await page.mouse.move(800 + dx * i / 5, 500 + dy * i / 5); await page.waitForTimeout(20); }
  await page.mouse.up({ button: "right" });
  await page.waitForFunction(() => !view3d.gl.isMoving(), null, { timeout: 10000 });
};
const a0 = await aim();
await turn(0, -12);
const a1 = await aim();
ok(a1.pitch > a0.pitch && a1.pitch < 84 && level(a1), "a drag short of the end only tilts: " + JSON.stringify(a1));
await turn(0, -250);
const a2 = await aim();
ok(a2.look === 1 && Math.abs(a2.pitch - 84) < 0.01 && a2.top > 400 && Math.abs(a2.fov - 55) < 0.01, "dragging on looks up: " + JSON.stringify(a2));
ok(Math.abs(a2.lng - a0.lng) < 1e-6 && Math.abs(a2.lat - a0.lat) < 1e-6, "…without moving the centre");
/* deck.gl does not read MapLibre's field of view: the volumes would come loose from the terrain */
const both = await page.evaluate(async () => {
  view3d.gl.triggerRepaint();
  await new Promise(done => view3d.gl.once("render", done));
  const at = view3d.gl.getCenter(), p = [at.lng + 0.01, at.lat + 0.01];
  const deck = view3d.overlay._deck.getViewports()[0].project([...p, view3d.gl.queryTerrainElevation(p)]);
  const own = view3d.gl.transform.locationToScreenPoint(maplibregl.LngLat.convert(p), view3d.gl.terrain);
  return { deck: deck.slice(0, 2), own: [own.x, own.y] };
});
ok(Math.hypot(both.deck[0] - both.own[0], both.deck[1] - both.own[1]) < 2, "deck.gl and MapLibre put the same point at the same pixel: " + JSON.stringify(both));
await turn(100, 0);
ok(Math.abs((await aim()).bearing - a2.bearing) > 5 && (await aim()).look === 1, "sideways it turns and keeps looking up");
await turn(0, 80);
const a3 = await aim();
ok(a3.look > 0.3 && a3.look < 0.7 && Math.abs(a3.pitch - 84) < 0.01, "down: first the look comes down: " + JSON.stringify(a3));
await turn(0, 160);
const a4 = await aim();
ok(level(a4) && a4.pitch < 84, "…then the tilt, with the lens as it was: " + JSON.stringify(a4));
/* The keys do the same */
await page.evaluate(() => view3d.gl.jumpTo({ pitch: 84 }));
await page.focus("#map3d-canvas canvas");
await page.keyboard.press("Shift+ArrowUp");
await page.waitForFunction(() => view3d.look === 0.25, null, { timeout: 5000 });
await page.keyboard.press("Shift+ArrowDown");
await page.waitForFunction(() => view3d.look === 0, null, { timeout: 5000 });
ok((await aim()).pitch > 83.9, "Shift + up looks up and Shift + down undoes it before tilting");
/* A new size keeps the look; the tilt button and a place asked for in 2D end it */
await page.evaluate(() => view3dAim(1));
await page.setViewportSize({ width: 1280, height: 600 });
await page.waitForFunction(() => Math.abs(view3d.gl.getPadding().top - 0.76 * view3d.gl.getContainer().clientHeight) <= 1, null, { timeout: 5000 });
await page.setViewportSize({ width: 1280, height: 800 });
/* The compass is only a compass: it turns the north up, and its needle is never squashed */
const dial = () => page.evaluate(() => ({ needle: document.querySelector("#map3d .maplibregl-ctrl-compass .maplibregl-ctrl-icon").style.transform,
  deg: document.querySelector("#map3d-tilt span").textContent, gaze: document.querySelector("#map3d-tilt .gaze").getAttribute("transform"),
  title: document.getElementById("map3d-tilt").title, name: document.getElementById("map3d-tilt").getAttribute("aria-label") }));
await page.evaluate(() => view3d.gl.jumpTo({ bearing: 40 }));
const d1 = await dial();
ok(d1.needle === "rotate(-40deg)", "tilted to the end the needle only turns: " + d1.needle);
ok(d1.deg === "106°" && d1.gaze === "rotate(-106 7 8)" && d1.title.includes("106°") && d1.name === d1.title, "the indicator points over the horizon: " + JSON.stringify(d1));
await page.click("#map3d .maplibregl-ctrl-compass");
await page.waitForFunction(() => Math.abs(view3d.gl.getBearing()) < 1e-6 && !view3d.gl.isMoving(), null, { timeout: 5000 });
const north = await aim();
ok(north.look === 1 && Math.abs(north.pitch - 84) < 0.01 && Math.abs(north.fov - 55) < 0.01, "the compass leaves the tilt and the look alone: " + JSON.stringify(north));
await page.click("#map3d-tilt");
await page.waitForFunction(() => view3d.gl.getPitch() === 0 && !view3d.gl.isMoving(), null, { timeout: 5000 });
ok(level(await aim()) && (await dial()).deg === "0°", "the indicator's click looks straight down, lens included: " + JSON.stringify(await aim()));
await page.click("#map3d-tilt");
await page.waitForFunction(() => Math.abs(view3d.gl.getPitch() - 60) < 1e-6 && !view3d.gl.isMoving(), null, { timeout: 5000 });
ok((await dial()).deg === "60°", "…and another click tilts again");
await page.evaluate(() => { view3dAim(1, { pitch: 84 }); map.setView([40.41, -3.70], 13, { animate: false }); });
await page.waitForFunction(() => Math.abs(view3d.gl.getCenter().lng + 3.70) < 1e-3 && !view3d.gl.isMoving(), null, { timeout: 5000 });
ok(level(await aim()), "going to a place brings the eyes down: " + JSON.stringify(await aim()));
await page.evaluate(() => { view3dSkySetMode("day"); document.getElementById("map3d-sky").value = "day"; });
await page.mouse.move(100, 400);

/* Leaving takes the sky down with it, and entering again makes ONE */
await page.keyboard.press("Shift+Digit3");
ok(await page.evaluate(() => !view3d && !document.getElementById("map3d-sky-canvas")), "leaving removes the sky canvas");
await page.keyboard.press("Shift+Digit3");
await ready();
ok(await page.evaluate(() => document.querySelectorAll("#map3d-sky-canvas").length === 1 && document.getElementById("map3d-sky").value === "day"),
  "entering again: one sky canvas and the last choice remembered (day)");
/* A browser without WebGL for the sky: the 3D view still works, black behind, no error */
await page.keyboard.press("Shift+Digit3");
await page.evaluate(() => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return this.id === "map3d-sky-canvas" ? null : get.call(this, type, ...rest); };
});
await page.keyboard.press("Shift+Digit3");
await ready();
ok(await page.evaluate(() => !view3d.sky && !document.getElementById("map3d-sky-canvas")), "without WebGL for the sky there is none, and the 3D view goes on");
await page.keyboard.press("Shift+Digit3");

/* The only violation allowed: deck.gl probes WebAssembly inside a try (Long.js)
   and falls back to JavaScript. The CSP stays closed to it on purpose.       */
const csp = await page.evaluate(() => window.__csp);
ok(csp.every(v => v === "script-src ← wasm-eval"), "no CSP violation but the wasm probe: " + csp);
ok(errors.length === 0, "no errors: " + errors.join(" | "));

/* ===== Terrain from the IGN MDT, by zoom, with AWS as the fallback ===== */
const fake = ignFakes();
let ignMode = "ok"; /* ok | fail (a refusal that is not retried) | extent (outside the coverage) */
await ctx.route(IGN_ROUTE, route => {
  if (ignMode === "fail" && route.request().url().includes("GetCoverage")) {
    return route.fulfill({ status: 400, contentType: "text/html", body: "<h1>refused</h1>" });
  }
  if (ignMode === "extent" && route.request().url().includes("GetCoverage")) {
    return route.fulfill({ status: 400, contentType: "text/xml", body: `<?xml version="1.0"?><ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/2.0">`
      + `<ows:Exception exceptionCode="ExtentError"><ows:ExceptionText>out</ows:ExceptionText></ows:Exception></ows:ExceptionReport>` });
  }
  return fake.handler(route);
});
await ctx.route(/elevation-tiles-prod/, route => route.fulfill({ status: 200, contentType: "image/png",
  headers: { "Access-Control-Allow-Origin": "*" }, body: tile }));
fake.terrain = () => 1700; /* a height no other terrain in these tests has */
const covs = () => fake.seen.filter(q => q.request === "GetCoverage").map(q => q.params.get("coverageId"));
const settled = () => page.waitForFunction(() => view3d && view3d.gl.loaded() && view3d.gl.areTilesLoaded(), null, { timeout: 60000 });
async function openIgn(cap, zoom, mode = "ok", heights) {
  ignMode = mode;
  fake.seen.length = 0;
  if (heights) fake.terrain = heights;
  await page.evaluate(([c, z]) => {
    elevSources.mdt = c; demTiles.clear(); msgLog.length = 0;
    map.setView([40.40, -3.72], z, { animate: false });
  }, [cap, zoom]);
  await page.keyboard.press("Shift+Digit3");
  await ready();
  await settled();
  const out = await page.evaluate(() => ({ h: view3d.gl.queryTerrainElevation([-3.72, 40.40]), z: Math.round(view3d.gl.getZoom()),
    said: msgLog.some(m => m.text.includes("Terreno 3D")), credit: document.getElementById("map3d").innerText }));
  return out;
}
const closeIgn = () => page.keyboard.press("Shift+Digit3");

let r = await openIgn("ign-mdt05", 13);
ok(Math.abs(r.h - 1700) < 2, "the relief is the one the IGN returned (1700 m), not the AWS tile: " + r.h);
ok(covs().some(c => /_25$/.test(c)), "at zoom " + r.z + " the MDT25 is used (the nearer tiles of a tilted view may be finer): " + [...new Set(covs())]);
const asks = fake.seen.filter(q => q.request === "GetCoverage").map(q => q.params.get("coverageId") + q.params.getAll("subset").join(""));
ok(new Set(asks).size === asks.length, "one request per tile although terrain and hillshade both ask for it (" + asks.length + ")");
const one = fake.seen.find(q => q.request === "GetCoverage").params;
ok(one.get("scaleSize") === "x(256),y(256)" && /3857/.test(one.get("subsettingCrs")), "the box goes in Web Mercator resampled to 256 x 256: " + one.get("scaleSize"));
ok(await page.evaluate(() => view3d.gl.getMaxPitch() === 84 && (view3d.gl.jumpTo({ pitch: 88 }), Math.abs(view3d.gl.getPitch() - 84) < 0.01)),
  "the tilt ends at 84 degrees (from there on the user looks up)");
ok(/IGN/.test(await page.evaluate(() => document.querySelector("#map3d .maplibregl-ctrl-attrib").innerText)), "the IGN is credited on the map");
await closeIgn();

r = await openIgn("ign-mdt05", 16);
ok(covs().some(c => /_5$/.test(c)), "zoomed in, the MDT05 is asked: " + [...new Set(covs())]);
await closeIgn();

r = await openIgn("ign-mdt25", 16);
ok(covs().length > 0 && covs().every(c => /_(25|200)$/.test(c)), "zoomed in with the MDT25 chosen, the MDT05 is never asked: " + [...new Set(covs())]);
await closeIgn();

r = await openIgn("ign-mdt200", 16);
ok(covs().length > 0 && covs().every(c => /_200$/.test(c)), "the MDT chosen in Propiedades is the finest allowed (MDT200): " + [...new Set(covs())]);
ok(Math.abs(r.h - 1700) < 2, "and its relief is used: " + r.h);
await closeIgn();

r = await openIgn(null, 13);
ok(covs().length === 0 && Math.abs(r.h - GROUND) < 2, "with «Ninguna» the IGN is not asked and the AWS terrain remains: " + r.h);
await closeIgn();

r = await openIgn("ign-mdt05", 13, "fail");
ok(Math.abs(r.h - GROUND) < 2, "a refusal of the IGN falls back to the AWS tile (no hole): " + r.h);
ok(r.said && await page.evaluate(() => msgLog.filter(m => m.text.includes("Terreno 3D")).length === 1), "and it says so, once");
await closeIgn();

r = await openIgn("ign-mdt05", 13, "extent");
ok(Math.abs(r.h - GROUND) < 2 && !r.said, "outside the coverage it is the AWS tile, without a warning: " + r.h);
await closeIgn();

r = await openIgn("ign-mdt05", 13, "ok", () => 0);
ok(Math.abs(r.h - GROUND) < 2, "cells the IGN fills with zeros (Portugal, the sea) take the AWS land height: " + r.h);
await closeIgn();
fake.terrain = null;
await page.evaluate(() => { elevSources.mdt = null; demTiles.clear(); });

/* Every tile failing (no network): the layers are still drawn, and it says why */
await ctx.unroute(/tile\.openstreetmap\.org/);
await ctx.unroute(/elevation-tiles-prod/);
await ctx.route(/tile\.openstreetmap\.org|elevation-tiles-prod/, route => route.abort());
await page.keyboard.press("Shift+Digit3");
const offline = await page.waitForFunction(() => view3d && view3d.overlay && view3d.scene
  && view3d.scene.solids.length && msgLog.some(m => m.text.includes("vista 3D (el servidor")), null, { timeout: 60000 })
  .then(() => true, () => false);
ok(offline, "without any tile the layers are drawn and the base map failure is told");
await browser.close();
srv.close();
done();
