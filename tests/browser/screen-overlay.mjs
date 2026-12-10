/* The legend of a KML (<ScreenOverlay>), end to end in the browser.

   Prompted by a KMZ (BERTA-300) whose legend Google Earth showed and KITE
   dropped without a word. The suite builds its own KMZ in the page (with the
   application's own JSZip) around the REAL element of that file and its real
   image (tests/fixtures/leyenda-300.png, 286 x 132 px), and checks:

   1. it becomes ONE row «Leyenda» of its own kind, with 🎨 and without 🔍
      (it has no place on the map), and its image sits where the KML says: 10 px
      from the left and 40 px from the bottom of the viewer, at its own size;
   2. it belongs to the SCREEN: it is not inside the map's panes, so turning the
      map, dragging it or resizing the viewer does not move it (the anchor holds);
   3. the checkbox, the opacity of the properties dialog, undo;
   4. it is saved (the image goes to the segments, not to the skeleton) and
      comes back after a reload, also from a folder that was never opened;
   5. what cannot be drawn warns and leaves nothing: no image in the KMZ, an
      address instead of a file, a format that is not an image;
   6. a foreign record is validated, a v9 tree is read as it is (TREE_SCHEMA 11),
      a KML export names it as left out and a .kite.json carries it.
   The pure part is in tests/groundoverlaytest.js.                           */
import fs from "node:fs";
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER SCREEN OVERLAY TESTS OK");
const LEYENDA = [...fs.readFileSync(new URL("../fixtures/leyenda-300.png", import.meta.url))];

const browser = await launch();
const srv = await serve(READABLE, 8982);
const { page, errors } = await openApp(browser, srv.url, { viewport: { width: 1280, height: 800 } });

/* The element of the real 300.kmz */
const REAL = `<ScreenOverlay>
    <name>Leyenda</name>
    <Icon><href>leyenda.png</href></Icon>
    <overlayXY x="0" y="0" xunits="fraction" yunits="fraction"/>
    <screenXY x="10" y="40" xunits="pixels" yunits="pixels"/>
    <size x="-1" y="-1" xunits="pixels" yunits="pixels"/>
  </ScreenOverlay>`;
const kmlOf = body => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Doc</name><open>1</open>${body}</Document></kml>`;
const PM = `<Placemark><name>Punto</name><Point><coordinates>-3.7,40.4,0</coordinates></Point></Placemark>`;

/* Builds the KMZ in the page and drops it: `files` = { name: bytes } inside the zip */
const soltar = (nombre, kml, files = { "leyenda.png": LEYENDA }) => page.evaluate(async ([n, k, f]) => {
  const zip = new JSZip();
  zip.file("doc.kml", k);
  for (const [name, bytes] of Object.entries(f)) zip.file(name, new Uint8Array(bytes));
  const blob = await zip.generateAsync({ type: "uint8array" });
  await handleDroppedFiles([new File([blob], n)]);
}, [nombre, kml, files]);
const ultimo = () => page.evaluate(() => msgLog[msgLog.length - 1].text);
const msgs = () => page.evaluate(() => msgLog.map(m => m.text));
const filas = () => page.evaluate(() => [...document.querySelectorAll("#tree li")].map(x => x._name));
const liSel = nombre => `[...document.querySelectorAll("#tree li")].find(x => x._name === ${JSON.stringify(nombre)})`;
const botones = nombre => page.evaluate(`(() => { const li = ${liSel(nombre)};
  return [...li.querySelectorAll(":scope > .node-row button")].map(b => b.title); })()`);

/* Where the overlay's image is, measured against the map container */
const geo = () => page.evaluate(() => {
  const w = document.querySelector(".kite-screen-overlay");
  const img = w && w.querySelector("img");
  if (!img) return null;
  const c = map.getContainer().getBoundingClientRect(), r = img.getBoundingClientRect();
  return { left: r.left - c.left, bottom: c.bottom - r.bottom, w: r.width, h: r.height,
    natural: [img.naturalWidth, img.naturalHeight], opacity: img.style.opacity,
    direct: w.parentElement === map.getContainer(), inPane: !!w.closest(".leaflet-pane"), count: document.querySelectorAll(".kite-screen-overlay").length };
});
/* The preview of the dialog is applied once per frame: wait for it, do not read at once */
const esperaOpacidad = v => page.waitForFunction(v => { const i = document.querySelector(".kite-screen-overlay img"); return i && i.style.opacity === v; }, v);
const casilla = nombre => `${liSel(nombre)}.querySelector(":scope > .node-row > input[type=checkbox]")`;
const cerca = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

/* ---------- 1. The real legend becomes a row, drawn where the KML says ---------- */
await soltar("300.kmz", kmlOf(REAL + PM));
ok((await filas()).includes("Leyenda") && (await filas()).includes("Punto"), "the legend and the placemark are rows: " + (await filas()));
ok(await page.evaluate(`styleKind(${liSel("Leyenda")}) === "screenOverlay"`), "its kind is «screenOverlay»");
ok(/2 elemento\(s\) cargado\(s\); tipos: .*screenOverlay/.test(await ultimo()), "the summary counts it and names its kind: " + await ultimo());
const titulos = await botones("Leyenda");
ok(titulos.includes("Editar propiedades") && !titulos.some(t => /Centrar la vista/.test(t)),
  "it has 🎨 and no 🔍 (no place on the map): " + JSON.stringify(titulos));
let g = await geo();
ok(g && g.count === 1, "ONE image in the viewer");
ok(g.natural[0] === 286 && g.natural[1] === 132 && cerca(g.w, 286) && cerca(g.h, 132), "at its own size, 286 × 132: " + JSON.stringify(g));
ok(cerca(g.left, 10) && cerca(g.bottom, 40), "10 px from the left and 40 px from the bottom, as the KML says: " + JSON.stringify(g));
ok(g.direct && !g.inPane, "a child of the map container, in no pane (it is not dragged nor turned): " + JSON.stringify(g));
ok(await page.evaluate(() => getComputedStyle(document.querySelector(".kite-screen-overlay")).pointerEvents) === "none",
  "it never takes the pointer");
ok(!errors.length, "no page errors: " + errors.join(" | "));

/* ---------- 2. It belongs to the screen ---------- */
const antes = JSON.stringify(g);
await page.evaluate(() => map.setBearing(30));
ok(JSON.stringify(await geo()) === antes, "turning the map 30° does not move it");
await page.evaluate(() => { map.setBearing(0); map.panBy([180, 90], { animate: false }); map.setZoom(map.getZoom() + 1, { animate: false }); });
ok(JSON.stringify(await geo()) === antes, "nor does dragging or zooming the map");
await page.setViewportSize({ width: 900, height: 600 });
await page.evaluate(() => map.invalidateSize());
g = await geo();
ok(g && cerca(g.left, 10) && cerca(g.bottom, 40) && cerca(g.w, 286), "nor does resizing the viewer: the anchor holds: " + JSON.stringify(g));
await page.setViewportSize({ width: 1280, height: 800 });
await page.evaluate(() => map.invalidateSize());

/* ---------- 3. Checkbox, opacity, undo ---------- */
await page.evaluate(`${casilla("Leyenda")}.click()`);
ok((await geo()) === null, "unticked, the image leaves the viewer");
await page.evaluate(`${casilla("Leyenda")}.click()`);
ok((await geo()) && (await geo()).count === 1, "ticked again, it is back (once)");
await page.evaluate(`openStyleDialog(${liSel("Leyenda")})`);
ok(await page.evaluate(() => !document.getElementById("style-imageoverlay").hidden), "the dialog shows the opacity section");
await page.evaluate(() => {
  const r = document.getElementById("io-opacity");
  r.value = "0.4"; r.dispatchEvent(new Event("input", { bubbles: true }));
});
await esperaOpacidad("0.4");
ok((await geo()).opacity === "0.4", "the opacity is applied live");
await page.click("#style-cancel");
ok((await geo()).opacity === "1", "Cancel gives it back: " + (await geo()).opacity);
await page.evaluate(`openStyleDialog(${liSel("Leyenda")})`);
await page.evaluate(() => {
  const r = document.getElementById("io-opacity");
  r.value = "0.4"; r.dispatchEvent(new Event("input", { bubbles: true }));
});
await esperaOpacidad("0.4");
await page.click("#style-accept");
ok((await geo()).opacity === "0.4" && await page.evaluate(`${liSel("Leyenda")}._screenOverlay.opacity === 0.4`), "Accept keeps it in the layer and in the node");

/* ---------- 4. Saved, and back after a reload (also from a folder never opened) ---------- */
await page.evaluate(() => saveTree());
const guardado = await page.evaluate(() => new Promise((res, rej) => {
  const rq = indexedDB.open("visor-kml");
  rq.onerror = () => rej(rq.error);
  rq.onsuccess = () => {
    const g = rq.result.transaction("tree").objectStore("tree").get("root");
    g.onsuccess = () => {
      const hall = [];
      const walk = l => (l || []).forEach(n => { if (n.t === "screenOverlay") hall.push(n); walk(n.children); });
      walk(g.result && g.result.nodes);
      rq.result.close();
      res({ v: g.result && g.result.v, n: hall.map(h => ({ hasData: "dataUrl" in h, p: Array.isArray(h.p), opacity: h.opacity, screen: h.screen })) });
    };
  };
}));
ok(guardado.v === 11, "the tree is saved as v11: " + guardado.v);
ok(guardado.n.length === 1 && !guardado.n[0].hasData && guardado.n[0].p, "the image is in the segments, not in the skeleton: " + JSON.stringify(guardado.n));
ok(guardado.n[0].opacity === 0.4 && guardado.n[0].screen.s.x === 10 && guardado.n[0].screen.s.yu === "pixels", "its opacity and its points are saved: " + JSON.stringify(guardado.n[0]));
await page.reload();
await page.waitForFunction(() => typeof map !== "undefined" && rootUl && rootUl.children.length >= 1);
g = await geo();
ok(g && g.count === 1 && g.opacity === "0.4" && cerca(g.left, 10) && cerca(g.bottom, 40) && g.natural[0] === 286,
  "after a reload it is drawn again, with its opacity and in its place: " + JSON.stringify(g));
ok(await page.evaluate(`styleKind(${liSel("Leyenda")}) === "screenOverlay"`), "and its row is of the same kind");

/* Delete and undo (the image comes from the node, not from a memory of the import) */
await page.evaluate(`${liSel("Leyenda")}.querySelector(".node-row button.delete").click()`);
ok((await geo()) === null && !(await filas()).includes("Leyenda"), "deleting it takes the row and the image");
await page.evaluate(() => undoLast());
await page.waitForFunction(new Function(`return !!(${liSel("Leyenda")})`));
g = await geo();
ok(g && g.count === 1 && g.opacity === "0.4", "undo brings it back as it was: " + JSON.stringify(g));

/* ---------- 5. A legend inside a folder that is never opened ---------- */
await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
await page.evaluate(() => saveTree());
await soltar("carpeta.kmz", kmlOf(`<Folder><name>Cerrada</name>${REAL}${PM}</Folder>`));
ok(await page.evaluate(() => { const f = [...document.querySelectorAll("#tree li")].find(x => x._name === "Cerrada");
  return !!f && f.classList.contains("collapsed") && !!f._pending; }), "the folder is closed and its content pending (no rows built)");
g = await geo();
ok(g && g.count === 1, "its legend is on screen all the same: " + JSON.stringify(g));
await page.evaluate(() => saveTree());
await page.reload();
await page.waitForFunction(() => typeof map !== "undefined" && rootUl && rootUl.children.length >= 1);
g = await geo();
ok(g && g.count === 1 && cerca(g.left, 10), "and after a reload, with the folder still closed: " + JSON.stringify(g));
ok(await page.evaluate(() => { const f = [...document.querySelectorAll("#tree li")].find(x => x._name === "Cerrada"); return !!f._pending; }),
  "the folder was not opened to draw it");
/* Unticking the folder takes the legend away, ticking brings it back (cascade over a pending record) */
await page.evaluate(() => [...document.querySelectorAll("#tree li")].find(x => x._name === "Cerrada").querySelector(":scope > .node-row > input[type=checkbox]").click());
ok((await geo()) === null, "unticking the closed folder switches the legend off");
await page.evaluate(() => [...document.querySelectorAll("#tree li")].find(x => x._name === "Cerrada").querySelector(":scope > .node-row > input[type=checkbox]").click());
ok((await geo()) && (await geo()).count === 1, "and ticking it, on");

/* ---------- 6. What cannot be drawn warns and leaves nothing ---------- */
await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
const avisos0 = (await msgs()).length;
await soltar("sinimagen.kmz", kmlOf(REAL + PM), {});
ok(/«Leyenda»: la imagen «leyenda\.png» no está disponible/.test((await msgs()).slice(avisos0).join("\n")),
  "a KMZ without the image says so: " + (await msgs()).slice(avisos0).join(" | "));
ok(!(await filas()).includes("Leyenda") && (await geo()) === null, "and leaves no node nor image");
/* An address is never fetched: the KMZ has no file by that name, and no request leaves for it */
{
  const pedidas = [];
  page.on("request", r => { if (/example\.com/.test(r.url())) pedidas.push(r.url()); });
  const n0 = (await msgs()).length;
  await soltar("malo.kmz", kmlOf(REAL.replace("leyenda.png", "https://example.com/leyenda.png") + PM), {});
  ok(/la imagen «https:\/\/example\.com\/leyenda\.png» no está disponible/.test((await msgs()).slice(n0).join("\n")),
    "an address instead of a file in the KMZ is not available: " + (await msgs()).slice(n0).join(" | "));
  ok(!(await filas()).includes("Leyenda") && (await geo()) === null, "an address: no node, no image");
  ok(pedidas.length === 0, "and nothing was requested from it: " + JSON.stringify(pedidas));
  await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
}
/* A file in the KMZ that is not an image of the web is not drawn either (the extension decides) */
for (const [href, re, que] of [["leyenda.tiff", /formato de imagen no reconocido \(tiff\)/, "a format that is not an image of the web"],
  ["leyenda.svg", /formato de imagen no reconocido \(svg\)/, "svg (it can carry script)"]]) {
  const n0 = (await msgs()).length;
  await soltar("malo.kmz", kmlOf(REAL.replace("leyenda.png", href) + PM), { [href]: LEYENDA });
  ok(re.test((await msgs()).slice(n0).join("\n")), `${que}: ` + (await msgs()).slice(n0).join(" | "));
  ok(!(await filas()).includes("Leyenda") && (await geo()) === null, `${que}: no node, no image`);
  await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
}
{
  const n0 = (await msgs()).length;
  await soltar("rot.kmz", kmlOf(REAL.replace("</ScreenOverlay>", `<rotation>30</rotation><screenXY x="zzz" y="1" xunits="pixels" yunits="pixels"/></ScreenOverlay>`) + PM));
  const m = (await msgs()).slice(n0).join("\n");
  ok(/rotación de 30° en el KML; se muestra sin rotar/.test(m), "a rotation is reported, not applied: " + m);
  ok((await filas()).includes("Leyenda") && (await geo()), "and the legend is drawn all the same");
  await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
}
/* An invisible legend is a row, not an image; visibility is read like for any element */
await soltar("oculta.kmz", kmlOf(REAL.replace("<name>Leyenda</name>", "<name>Leyenda</name><visibility>0</visibility>") + PM));
ok((await filas()).includes("Leyenda") && (await geo()) === null && await page.evaluate(`!${casilla("Leyenda")}.checked`),
  "<visibility>0</visibility>: the row exists, unticked, with no image");
await page.evaluate(`${casilla("Leyenda")}.click()`);
ok((await geo()) && (await geo()).count === 1, "ticking it draws it");
await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });

/* ---------- 7. Foreign records, TREE_SCHEMA 11, export ---------- */
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const rec = (over = {}) => ({ t: "screenOverlay", name: "Ajena", checked: true, dataUrl: PNG, opacity: 1,
  screen: { o: { x: 0, y: 0, xu: "fraction", yu: "fraction" }, s: { x: 5, y: 5, xu: "pixels", yu: "pixels" }, z: { x: 50, y: 50, xu: "pixels", yu: "pixels" } }, ...over });
const salida = await page.evaluate(async recs => {
  const out = await buildRecordsFromStorage(recs);
  const names = out.map(r => r.name);
  out.forEach(r => { if (r._layer && r._layer._map) r._layer.remove(); });
  return names;
}, [rec(), rec({ name: "mala1", dataUrl: "javascript:alert(1)" }), rec({ name: "mala2", dataUrl: "data:image/svg+xml;base64,AAAA" }),
  rec({ name: "mala3", screen: { o: null, s: null, z: null } }), rec({ name: "mala4", screen: { ...rec().screen, z: { x: "50", y: 50, xu: "pixels", yu: "pixels" } } })]);
ok(JSON.stringify(salida) === JSON.stringify(["Ajena"]), "a tampered record is dropped, a good one stays: " + JSON.stringify(salida));

/* A .kite.json: the legend travels in it, and v9 (and older) trees are read as they are */
await soltar("exp.kmz", kmlOf(REAL + PM));
const exp = await page.evaluate(`(() => { const li = ${liSel("Leyenda")};
  const doc = treeExportDoc(serializeNode(li));
  return { schema: doc.schema, types: doc.nodes.map(n => n.t), data: typeof doc.nodes[0].dataUrl, s: doc.nodes[0].screen && doc.nodes[0].screen.s }; })()`);
ok(exp.schema === 11 && exp.types.join() === "screenOverlay" && exp.data === "string" && exp.s.x === 10,
  "the .kite.json carries the legend, in schema 11: " + JSON.stringify(exp));
const kmlOut = await page.evaluate(`(() => { const out = recordsToKml(serializeNode(${liSel("Leyenda")})); return { n: out.count, skipped: out.skipped.map(s => s.name) }; })()`);
ok(kmlOut.n === 0 && kmlOut.skipped.join() === "Leyenda", "a KML export names it as left out: " + JSON.stringify(kmlOut));
await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
for (const schema of [10, 9, 8, 7]) {
  const r = await page.evaluate(async s => {
    const doc = { app: EXPORT_KIND, format: EXPORT_FORMAT, db: DB_VERSION, schema: s, nodes: [{ t: "folder", name: "V" + s, checked: true, collapsed: true, children: [] }] };
    try { await importTreeExport(doc, "v.kite.json"); return { names: [...document.querySelectorAll("#tree li")].map(x => x._name) }; }
    catch (e) { return { error: e.message }; }
  }, schema);
  ok(r.names && r.names.includes("V" + schema), `a v${schema} tree is read as it is: ` + JSON.stringify(r));
}
const r12 = await page.evaluate(async () => {
  const doc = { app: EXPORT_KIND, format: EXPORT_FORMAT, db: DB_VERSION, schema: 12, nodes: [{ t: "folder", name: "V12", checked: true, children: [] }] };
  try { await importTreeExport(doc, "v.kite.json"); return "accepted"; } catch (e) { return e.message; }
});
ok(/incompatible/.test(r12), "a tree from a NEWER version is refused: " + r12);
/* Saved in the database itself: a v9 root is read at start-up */
await page.evaluate(() => { while (rootUl && rootUl.firstChild) deleteNode(rootUl.firstChild); });
await page.evaluate(() => saveTree());
await page.evaluate(() => new Promise((res, rej) => {
  const rq = indexedDB.open("visor-kml");
  rq.onsuccess = () => {
    const tx = rq.result.transaction("tree", "readwrite");
    tx.objectStore("tree").put({ v: 9, nodes: [{ t: "folder", name: "Guardada v9", checked: true, collapsed: true, children: [] }] }, "root");
    tx.oncomplete = () => { rq.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}));
await page.reload();
await page.waitForFunction(() => typeof map !== "undefined" && rootUl && rootUl.children.length >= 1);
ok((await filas()).includes("Guardada v9"), "a v9 root saved in the database is read at start-up: " + (await filas()));

ok(!errors.length, "no page errors in the whole suite: " + errors.join(" | "));
await browser.close();
srv.close();
done();
