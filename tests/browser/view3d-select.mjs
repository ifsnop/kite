/* Selecting layers and changing the base maps from the 3D view, end to end in a
   real browser (WebGL in software).

   A click selects the row of what is under it, also in a folder never opened, and
   it is highlighted; with several layers there a list asks which one, two with the
   same name included; the right button opens the short menu and turning the camera
   with it does not; the keys act as on the 2D map; the selection made
   in the tree is highlighted too. The panel of base maps is the one of the 2D map:
   it moves to the 3D view, what is ticked, reordered or faded there is drawn at once,
   and it goes back on leaving.
   The pure part is in tests/view3d.js.                                     */
import { chromium } from "playwright";
import { launchOptions, serve, openApp, reporter, READABLE } from "./_browser.mjs";
import { flatTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER VIEW 3D SELECT TESTS OK");

const square = (lon, r, z) => [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([x, y]) => `${lon + x},${40.4 + y},${z}`).join(" ");
const polygon = (name, lon, r, z, mode) => `<Placemark><name>${name}</name><description>Datos de ${name}</description><Polygon>`
  + `${mode === "absolute" ? "<extrude>1</extrude>" : ""}<altitudeMode>${mode}</altitudeMode><outerBoundaryIs><LinearRing>`
  + `<coordinates>${square(lon, r, z)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
/* "Zona" twice, one over the other, over "Suelo"; the rest are alone */
const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Capas</name><open>1</open>
${polygon("Zona", -3.72, 0.005, 1500, "absolute")}
${polygon("Zona", -3.72, 0.005, 2000, "absolute")}
${polygon("Suelo", -3.72, 0.008, 0, "clampToGround")}
${polygon("Sola", -3.66, 0.005, 1500, "absolute")}
<Folder><name>Cerrada</name>${polygon("Dentro", -3.60, 0.005, 1500, "absolute")}${polygon("Dentro suelo", -3.54, 0.005, 0, "clampToGround")}</Folder>
</Document></kml>`;

const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9049);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 800, height: 460 } });
const BLANK = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/+L1fwAIfgN/f1c1QQAAAABJRU5ErkJggg==", "base64");
const png = body => route => route.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body });
await ctx.route(/tile\.openstreetmap\.org|arcgisonline\.com/, png(BLANK));
await ctx.route(/elevation-tiles-prod/, png(flatTile(1000)));
await page.evaluate(() => { elevSources.mdt = null; buildingSource = null; });
await page.evaluate(async k => { await handleDroppedFiles([new File([k], "capas.kml")]); }, KML);
await page.evaluate(() => map.setView([40.4, -3.72], 14, { animate: false }));
const panelHome = await page.evaluate(() => [...baseControl.getContainer().parentNode.children].indexOf(baseControl.getContainer()));
await page.click("#view3d-toggle");
const still = () => page.waitForFunction(() => view3d && view3d.overlay && view3d.scene && view3d.gl.loaded() && !view3d.gl.isMoving(), null, { timeout: 60000 });
await still();

/* Straight down over a place: whatever its height, it is in the middle of the view */
const over = async (lon, camera = {}) => {
  await page.evaluate(([lng, c]) => view3d.gl.jumpTo({ center: [lng, 40.4], pitch: 0, zoom: 13, ...c }), [lon, camera]);
  await still();
  const b = await page.locator("#map3d-canvas").boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
const selected = () => page.evaluate(() => [...selection].map(li => li._name).join());
const menu = () => page.evaluate(() => (ctxMenuEl.hidden ? null : [...ctxMenuEl.querySelectorAll("button")].map(b => b.textContent)));
const menuOpen = () => page.waitForFunction(() => !ctxMenuEl.hidden, null, { timeout: 60000 });
/* What is highlighted: the volumes by their colour in deck.gl, the draped ones by the filter */
const highlighted = () => page.evaluate(async () => {
  await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)));
  const lines = view3d.overlay._props.layers.find(l => l.id === "paths").props;
  const nodes = view3d.gl.getFilter("pick-line")[2][2][1];
  return { volumes: [...new Set(lines.data.filter(d => lines.getColor(d).join() === "255,214,10,255").map(d => d.name + d.path[0][2]))].join(),
           draped: view3d.scene.drape.filter(f => nodes.includes(f.properties.node)).map(f => f.properties.name).join() };
});

/* ---------- 1. A click selects ---------- */
await page.mouse.click(...await over(-3.66));
await page.waitForFunction(() => selection.size === 1);
ok(await selected() === "Sola", "a click selects the row of the volume under it: " + await selected());
ok(/^Sola/.test((await highlighted()).volumes), "and it is highlighted: " + JSON.stringify(await highlighted()));
ok(await menu() === null, "with only one layer there is no list");
ok(await page.evaluate(() => { const r = nodeRow([...selection][0]).getBoundingClientRect(), t = treeEl.getBoundingClientRect(); return r.top >= t.top - 1 && r.bottom <= innerHeight; }),
  "its row is in view");

/* The viewer has the focus: the arrows pan it and leave the tree's cursor alone. Supr
   deletes what is selected and Ctrl+Z brings it back, as on the 2D map       */
await page.keyboard.press("ArrowDown");
await still();
ok(await selected() === "Sola", "the arrows are not the tree's while the 3D view has the focus: " + await selected());
const drawn = there => page.waitForFunction(t => view3d.scene.solids.some(s => s.name === "Sola") === t, there, { timeout: 60000 });
await page.keyboard.press("Delete");
await drawn(false);
await page.keyboard.press("Control+z");
await drawn(true);
await page.mouse.click(...await over(-3.66));
await page.waitForFunction(() => [...selection][0]?._name === "Sola");
ok(/^Sola/.test((await highlighted()).volumes), "Supr takes it away, Ctrl+Z brings it back and it can be selected again");

/* An empty place leaves the selection as it was, like the 2D map; Escape clears it */
await page.mouse.click(...await over(-3.63));
ok(await selected() === "Sola", "a click on nothing keeps the selection");
await page.keyboard.press("Escape");
ok(await selected() === "" && (await highlighted()).volumes === "", "Escape clears it, and the highlight");

/* ---------- 2. A folder that was never opened ---------- */
ok(await page.evaluate(() => ![...document.querySelectorAll("#tree li")].some(li => li._name === "Dentro")), "the folder has no rows yet");
await page.mouse.click(...await over(-3.60));
await page.waitForFunction(() => selection.size === 1);
ok(await selected() === "Dentro", "its row is built and selected: " + await selected());
ok(/^Dentro/.test((await highlighted()).volumes), "and highlighted without redrawing the scene");
await page.mouse.click(...await over(-3.54));
await page.waitForFunction(() => [...selection][0]?._name === "Dentro suelo");
ok((await highlighted()).draped === "Dentro suelo", "a draped polygon too: " + JSON.stringify(await highlighted()));

/* ---------- 3. Several layers under the pointer ---------- */
const stack = await over(-3.72);
await page.mouse.click(...stack);
await menuOpen();
const list = await menu();
ok(list.length === 3 && list.filter(n => n === "Zona").length === 2 && list[2] === "Suelo", "a list with each layer once, the draped one last: " + list);
await page.locator(".ctx-menu-item").first().click();
ok((await highlighted()).volumes === "Zona2000,Zona0" || (await highlighted()).volumes === "Zona0,Zona2000",
  "the first is the one on top, and not the other with its name: " + JSON.stringify(await highlighted()));
await page.mouse.click(...stack);
await menuOpen();
await page.locator(".ctx-menu-item").nth(1).click();
ok(/Zona1500/.test((await highlighted()).volumes) && !/Zona2000/.test((await highlighted()).volumes), "the second, the one below: " + JSON.stringify(await highlighted()));

/* A double click there zooms in: the list must not come up under the second click */
const zoom = await page.evaluate(() => view3d.gl.getZoom());
await page.mouse.dblclick(...await over(-3.72));
await page.waitForFunction(z => view3d.gl.getZoom() > z + 0.9 && !view3d.gl.isMoving(), zoom, { timeout: 60000 });
await page.waitForTimeout(500);
ok(await menu() === null && /Zona1500/.test((await highlighted()).volumes), "a double click over several layers zooms in, with no list and the selection as it was");

/* ---------- 4. The right button ---------- */
const alone = await over(-3.66);
await page.mouse.click(...alone, { button: "right" });
await menuOpen();
ok((await menu()).join("|") === "Ir al nodo en el panel|Mostrar atributos|Editar propiedades", "only what makes sense without the 2D map: " + await menu());
await page.locator(".ctx-menu-item", { hasText: "Mostrar atributos" }).click();
ok(await page.evaluate(() => !descDialog.hidden && descDialog.textContent.includes("Datos de Sola")) && await selected() === "Sola", "the attributes, over the 3D view, and the layer selected");
await page.keyboard.press("Escape");
await page.mouse.click(...alone, { button: "right" });
await menuOpen();
await page.locator(".ctx-menu-item", { hasText: "Editar propiedades" }).click();
ok(await page.evaluate(() => !styleDialog.hidden && styleTargets.length === 1 && styleTargets[0]._name === "Sola"), "the properties dialog of that layer");
ok((await highlighted()).volumes === "", "while it is open the layer shows its own colours, not the mark");
const lineWidth = () => page.evaluate(() => view3d.scene.paths.find(p => p.name === "Sola").width);
const width0 = await lineWidth();
await page.evaluate(() => { styleDraft.weight = 7; schedulePreview(); });
await page.waitForFunction(() => view3d.scene.paths.find(p => p.name === "Sola").width === 7, null, { timeout: 60000 });
await page.evaluate(() => closeStyleDialog(false));
await page.waitForFunction(w => view3d.scene.paths.find(p => p.name === "Sola").width === w, width0, { timeout: 60000 });
ok(/^Sola/.test((await highlighted()).volumes), "what is tried in it is seen at once, Cancel undoes it and the mark is back");
ok(await page.evaluate(() => document.activeElement === view3d.gl.getCanvas()), "closing it gives the focus back to the 3D view");

/* Turning the camera with the same button opens nothing */
const bearing = await page.evaluate(() => view3d.gl.getBearing());
await page.mouse.move(...alone);
await page.mouse.down({ button: "right" });
await page.mouse.move(alone[0] + 60, alone[1], { steps: 6 });
await page.mouse.up({ button: "right" });
await page.waitForTimeout(400);
ok(await page.evaluate(() => view3d.gl.getBearing()) !== bearing && await menu() === null, "a right drag turns the camera and leaves no menu");
await page.mouse.click(...await over(-3.63), { button: "right" });
await page.waitForTimeout(400);
ok(await menu() === null, "nothing under the pointer: no menu");

/* With several: each action asks which one */
await page.mouse.click(...await over(-3.72, { bearing: 0 }), { button: "right" });
await menuOpen();
ok((await menu()).every(t => t.endsWith("▸")), "with several layers each action has its submenu: " + await menu());
await page.evaluate(() => view3d.gl.jumpTo({ zoom: 13.2 }));
ok(await menu() === null, "moving the camera closes it");

/* ---------- 5. From the tree, and looking up ---------- */
await page.evaluate(() => highlightNode([...document.querySelectorAll("#tree li")].find(li => li._name === "Suelo")));
ok((await highlighted()).draped === "Suelo", "what is selected in the tree is highlighted here: " + JSON.stringify(await highlighted()));
/* With the lens shifted a hit still answers for what is drawn there: the name under
   the pointer and the click must agree                                     */
await page.evaluate(() => { clearSelection(); view3d.gl.jumpTo({ center: [-3.66, 40.39], pitch: 84, zoom: 12.5, bearing: 0 }); view3dLookTo(0.4); });
await page.waitForFunction(() => view3d.look === 0.4);
await still();
const seen = await page.evaluate(() => {
  const r = view3d.gl.getCanvas().getBoundingClientRect();
  const [x, y] = view3d.overlay._deck.getViewports()[0].project([-3.66, 40.395, 1250]); /* the middle of its near wall */
  return x > 0 && x < r.width && y > 0 && y < r.height && [r.left + x, r.top + y];
});
ok(seen, "the volume is on screen while looking up");
if (seen) {
  await page.mouse.click(...seen);
  await page.waitForFunction(() => selection.size === 1 || !ctxMenuEl.hidden, null, { timeout: 60000 });
  ok(await selected() === "Sola" || (await menu())?.includes("Sola"), "and a click there finds it: " + await selected() + " " + await menu());
}
await page.keyboard.press("Escape");

/* ---------- 6. Base maps ---------- */
await over(-3.72);
const bases = () => page.evaluate(() => view3d.gl.getStyle().layers.filter(l => l.id.startsWith("base-")).map(l => [l.id, l.paint?.["raster-opacity"] ?? 1]));
ok(JSON.stringify(await bases()) === '[["base-osm",1]]', "the base map that is on: " + JSON.stringify(await bases()));
await page.click("#map3d .base-toggle");
ok(await page.locator("#map3d .base-list").isVisible() && !(await page.locator("#map3d .base-row-bg").isVisible()),
  "the panel of the 2D map opens in the 3D view, without the background colour (it is black here)");
await page.locator("#base-terrain").check();
await page.waitForFunction(() => view3d.gl.getLayer("base-terrain"));
const order = async () => (await bases()).map(b => b[0]).join();
const wanted = () => page.evaluate(() => [...baseState].filter(([, s]) => s.on).map(([id]) => "base-" + id).join());
ok(await order() === await wanted(), "ticking one draws it at once, in its place: " + await order());
ok(await page.evaluate(() => { const ids = view3d.gl.getStyle().layers.map(l => l.id); return ids.indexOf("shade") > ids.indexOf("base-terrain") && ids.indexOf("bg") === 0; }), "under the relief and the layers");
await page.evaluate(() => { const s = document.getElementById("base-terrain").closest(".base-row").querySelector("input[type=range]"); s.value = 0.4; s.dispatchEvent(new Event("input")); });
await page.waitForFunction(() => view3d.gl.getPaintProperty("base-terrain", "raster-opacity") === 0.4);
const was = await order();
await page.evaluate(() => { const ids = [...baseState.keys()]; moveBaseLayer("osm", ids.indexOf("terrain") > ids.indexOf("osm") ? ids.length : 0); });
await page.evaluate(() => { const ids = [...baseState.keys()], d = ids.indexOf("terrain") - ids.indexOf("osm"); moveBaseLayer("osm", d); });
await page.waitForFunction(w => view3d.gl.getStyle().layers.filter(l => l.id.startsWith("base-")).map(l => l.id).join() !== w, was);
ok(await order() === await wanted() && await order() !== was, "the stacking too: " + was + " → " + await order());
await page.locator("#base-osm").uncheck();
await page.waitForFunction(() => !view3d.gl.getLayer("base-osm") && !view3d.gl.getSource("base-osm"));
ok(await order() === "base-terrain", "and unticking takes it away");
const box = await page.locator("#map3d-canvas").boundingBox();
await page.mouse.click(box.x + 15, box.y + box.height - 40); /* the middle is under the list */
ok(await page.locator("#map3d .base-list").isHidden(), "the list closes on acting outside, as in 2D");

/* Leaving takes it back where it was, with what was chosen */
await page.click("#map3d .base-toggle");
await page.click("#map3d-back");
const back = await page.evaluate(() => ({ inMap: map.getContainer().contains(baseControl.getContainer()), open: !baseControl._list.hidden,
  at: [...baseControl.getContainer().parentNode.children].indexOf(baseControl.getContainer()),
  on: [...baseState].filter(([, s]) => s.on).map(([id]) => id).join(), drawn: map.hasLayer(baseState.get("terrain").layer) }));
ok(back.inMap && !back.open && back.at === panelHome && back.on === "terrain" && back.drawn, "the 2D map has its panel back, closed, and the same base map: " + JSON.stringify(back));
await page.click("#view3d-toggle");
await still();
ok(await order() === "base-terrain" && await page.locator("#map3d .base-toggle").isVisible(), "and entering again takes it along");

ok(errors.length === 0, "no page errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
