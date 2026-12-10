/* A PREDICT screening file (.scr) as a radar coverage, end to end in the browser.

   Uses the REAL file of BERTA's reference case (tests/fixtures/sesolles_EGM96_k.scr.gz,
   Sesolles, 720 azimuths). The pure part (parser, crossings, rings) is in
   tests/screening.js; here:

   1. dropping the .scr makes ONE row «Cobertura …» of its own kind, with its
      polygon drawn at FL125 (the default), the file in the `rasters` store and
      a summary notice;
   2. the properties dialog has the level field (and slider), the cone and the
      two panel buttons; changing the level redraws at once and Cancel puts
      everything back;
   3. the two panels open, draw, follow their sliders and the units of
      Propiedades, and close with × and Escape;
   4. it is saved and comes back after a reload with its level; a tree v10 is
      read as it is and a v12 is refused;
   5. what cannot be read warns with its line and leaves no node and no blob;
   6. a .kite.json export and the system clipboard leave it out, naming it.   */
import fs from "node:fs";
import zlib from "node:zlib";
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER SCREENING TESTS OK");
const FIXTURE = new URL("../fixtures/sesolles_EGM96_k.scr.gz", import.meta.url);
const SCR_B64 = fs.readFileSync(FIXTURE).toString("base64");

const browser = await launch();
const srv = await serve(READABLE, 8984);
const { page, errors } = await openApp(browser, srv.url, { viewport: { width: 1280, height: 800 } });

/* Builds the File in the page (gunzip there: the 7.4 MB would be a huge array to send) and drops it */
const soltar = (name = "sesolles_EGM96_k.scr", text) => page.evaluate(async ([n, b64, txt]) => {
  let blob;
  if (txt !== undefined) blob = new Blob([txt]);
  else {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    blob = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).blob();
  }
  await handleDroppedFiles([new File([blob], n)]);
}, [name, SCR_B64, text]);
const filas = () => page.evaluate(() => [...document.querySelectorAll("#tree li")].map(x => x._name));
const ultimo = () => page.evaluate(() => msgLog[msgLog.length - 1].text);
const liSel = nombre => `[...document.querySelectorAll("#tree li")].find(x => x._name === ${JSON.stringify(nombre)})`;
let NAME = "";
/* Polls: the layer is filled asynchronously once the model is read */
async function hasta(fn, what, arg) {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(fn, arg)) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  ok(false, "timeout waiting for " + what);
  return false;
}
const anillos = () => page.evaluate(`(() => { const li = ${liSel(NAME)}; const L2 = nodeLayer(li); return L2 ? L2.getLatLngs().length : -1; })()`);

/* ---------- 1. The file becomes a row ---------- */
await soltar();
const names = await filas();
const nombreReal = names.find(n => /^Cobertura/.test(n));
ok(!!nombreReal, "a «Cobertura …» row exists: " + names);
NAME = nombreReal || "";
ok(await page.evaluate(`styleKind(${liSel(NAME)}) === "screening"`), "its kind is «screening»");
ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 125`), "it shows FL125 by default");
ok(/azimuts/.test(await ultimo()), "the summary names the azimuths: " + await ultimo());
await hasta(`(() => { const li = ${liSel(NAME)}; return nodeLayer(li).getLatLngs().length > 0; })()`, "the polygon at FL125");
const rings125 = await anillos();
ok(rings125 >= 1, "FL125 has at least one ring: " + rings125);
ok(await page.evaluate(`nodeLayer(${liSel(NAME)})._map === map`), "it is on the map");
const ids = await page.evaluate(async () => { const k = await dbRasterKeys(); return k.length; });
ok(ids === 1, "the file is one blob in the store: " + ids);
ok(!errors.length, "no page errors: " + errors.join(" | "));

/* ---------- 2. Properties dialog ---------- */
await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
ok(await page.evaluate(() => !document.getElementById("style-screening").hidden), "the dialog shows the screening section");
ok(await page.evaluate(() => document.getElementById("ss-fl").value === "125" && document.getElementById("ss-fl-range").value === "125"), "level field and slider at 125");
await hasta(() => /SESOLLES|Radar/.test(document.getElementById("ss-info").textContent), "the info line");
const coords = () => page.evaluate(`(() => { const L2 = nodeLayer(${liSel(NAME)}); return JSON.stringify(L2.getLatLngs()); })()`);
const before = await coords();
await page.fill("#ss-fl", "50");
await hasta(`(() => ${liSel(NAME)}._screening.fl === 50)()`, "live preview of FL50");
await hasta(`(() => JSON.stringify(nodeLayer(${liSel(NAME)}).getLatLngs()))()`, "ring recomputed");
await new Promise(r => setTimeout(r, 400));
const lower = await coords();
ok(lower !== before, "FL50 draws something else than FL125");
await page.fill("#ss-cone", "20");
await new Promise(r => setTimeout(r, 400));
ok(await page.evaluate(`${liSel(NAME)}._screening.cone === 20`), "the cone is live too");
await page.click("#style-cancel");
ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 125 && ${liSel(NAME)}._screening.cone === 0`), "Cancel restores level and cone");
await new Promise(r => setTimeout(r, 400));
ok((await coords()) === before, "and the polygon is the one it was");
await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
await page.fill("#ss-fl", "200");
await page.click("#style-accept");
ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 200`), "Accept keeps FL200");


/* ---------- 2b. Range, colours and opacities ---------- */
{
  const st = () => page.evaluate(`JSON.stringify(${liSel(NAME)}._screening)`).then(JSON.parse);
  const opts = () => page.evaluate(`(() => { const o = nodeLayer(${liSel(NAME)}).options; return { color: o.color, fillColor: o.fillColor, opacity: o.opacity, fillOpacity: o.fillOpacity }; })()`);
  const extent = () => page.evaluate(`(() => { const b = nodeLayer(${liSel(NAME)}).getBounds(); return b.getEast() - b.getWest(); })()`);
  await page.evaluate(() => setMeasureUnit("nm"));
  await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  ok(await page.evaluate(() => /NM/.test(document.getElementById("ss-range-label").textContent) && document.getElementById("ss-range").value === "" && document.getElementById("ss-range").placeholder === "250"), "the range field is in the unit of Propiedades; empty (showing the file's 250) is the file's");
  const wide = await extent();
  await page.fill("#ss-range", "100");
  await hasta(`(() => Math.abs(${liSel(NAME)}._screening.range - 185200) < 1)()`, "100 NM becomes 185200 m");
  await new Promise(r => setTimeout(r, 500));
  const narrow = await extent();
  ok(narrow < wide * 0.6, `a shorter range draws a smaller coverage (${wide.toFixed(2)}° → ${narrow.toFixed(2)}° wide)`);
  await page.fill("#ss-range", "99999");
  await hasta(`(() => ${liSel(NAME)}._screening.range === ${2000 * 1852})()`, "a huge range is capped");
  await new Promise(r => setTimeout(r, 500));
  ok(Math.abs((await extent()) - wide) < 0.01, "and never goes beyond the file's range");
  await page.fill("#ss-range", "");
  await hasta(`(() => ${liSel(NAME)}._screening.range === 0)()`, "an empty field is the file's range again");
  /* colours and opacities of the outline and of the fill, each on its own */
  await page.evaluate(() => {
    setColorButton(document.getElementById("ss-color"), "#ff0000");
    setColorButton(document.getElementById("ss-fill-color"), "#0000ff");
    const so = document.getElementById("ss-stroke-opacity"); so.value = "0.5"; so.dispatchEvent(new Event("input", { bubbles: true }));
    const fo = document.getElementById("ss-fill-opacity"); fo.value = "0.7"; fo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await hasta(`(() => nodeLayer(${liSel(NAME)}).options.fillColor === "#0000ff")()`, "the fill colour is live");
  const o = await opts();
  ok(o.color === "#ff0000" && o.fillColor === "#0000ff" && o.opacity === 0.5 && o.fillOpacity === 0.7, "outline and fill have their own colour and opacity: " + JSON.stringify(o));
  await page.click("#style-cancel");
  await new Promise(r => setTimeout(r, 300));
  const c = await opts();
  ok(c.color === "#2e7d32" && c.fillColor === "#2e7d32" && c.opacity === 1 && c.fillOpacity === 0.25, "Cancel gives them back: " + JSON.stringify(c));
  await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  await page.fill("#ss-range", "150");
  await page.evaluate(() => {
    setColorButton(document.getElementById("ss-fill-color"), "#ffaa00");
    const so = document.getElementById("ss-stroke-opacity"); so.value = "0.4"; so.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.click("#style-accept");
  const a = await st();
  ok(Math.abs(a.range - 150 * 1852) < 1 && a.fillColor === "#ffaa00" && a.strokeOpacity === 0.4 && a.color === "#2e7d32", "Accept keeps them: " + JSON.stringify(a));
  /* a tampered record falls back to the defaults */
  const bad = await page.evaluate(() => scrValidState({ rasterId: "a".repeat(32), range: -5, color: "red", fillColor: "x", strokeOpacity: 7 }));
  ok(bad.range === 0 && bad.color === "#2e7d32" && bad.fillColor === "#2e7d32" && bad.strokeOpacity === 1, "a foreign record gets the defaults: " + JSON.stringify(bad));
}

/* ---------- 3. The two panels ---------- */
await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
await page.click("#ss-open-az");
await hasta(() => !!document.querySelector("#scr-az-chart svg .scr-line"), "the azimuth chart");
ok(await page.evaluate(() => document.querySelectorAll("#scr-az-chart svg .scr-line").length >= 1), "the horizon curve is drawn");
ok(await page.evaluate(() => /m|ft|NM|km|mi/.test(document.getElementById("scr-az-dist-val").textContent)), "the distance reads in the units of Propiedades");
const antesDist = await page.evaluate(() => document.querySelector("#scr-az-chart svg").innerHTML.length);
await page.evaluate(() => { const r = document.getElementById("scr-az-dist"); r.value = String(Math.round(r.max / 4)); r.dispatchEvent(new Event("input", { bubbles: true })); });
await new Promise(r => setTimeout(r, 300));
ok(await page.evaluate(`(() => { const r = document.getElementById("scr-az-dist"); return ${liSel(NAME)}._screening.dist === Number(r.value) && Math.abs(Number(r.value) - Number(r.max) / 4) <= Number(r.step); })()`), "the slider is the distance, and it is kept in the node");
await page.evaluate(() => document.getElementById("ss-open-rad").click()); /* the azimuth panel floats over it: it is movable */
await hasta(() => !!document.querySelector("#scr-rad-chart svg .scr-line"), "the radial chart");
ok(await page.evaluate(() => !!document.querySelector("#scr-rad-chart svg .scr-level")), "the flight level line is drawn");
ok(await page.evaluate(() => document.querySelectorAll("#scr-rad-chart svg .scr-covered").length >= 1), "the covered stretches are drawn");
ok(await page.evaluate(() => /Azimut/.test(document.getElementById("scr-rad-info").textContent)), "the info line names the azimuth");
ok(await page.evaluate(() => !!document.querySelector("#scr-rad-dialog:not([hidden]) #scr-rad-title")), "both panels at once");
const azText = () => page.evaluate(() => document.getElementById("scr-rad-info").textContent);
const infoBefore = await azText();
await page.evaluate(() => { const r = document.getElementById("scr-rad-az"); r.value = "90"; r.dispatchEvent(new Event("input", { bubbles: true })); });
await new Promise(r => setTimeout(r, 300));
ok((await azText()) !== infoBefore && /90/.test(await azText()), "the azimuth slider changes the sight line: " + await azText());
ok(await page.evaluate(() => !!map._layers && [...Object.values(map._layers)].some(l => l.options && l.options.dashArray === "6 4")), "the azimuth is drawn on the map");
/* units: altitude in metres changes the axis text */
const ticksFt = await page.evaluate(() => [...document.querySelectorAll("#scr-rad-chart .scr-label")].map(t => t.textContent).join("|"));
await page.evaluate(() => setAltitudeUnit("m"));
await new Promise(r => setTimeout(r, 300));
const ticksM = await page.evaluate(() => [...document.querySelectorAll("#scr-rad-chart .scr-label")].map(t => t.textContent).join("|"));
ok(ticksFt !== ticksM && /\(m\)/.test(ticksM), "the altitude axis follows the unit of Propiedades: " + ticksFt + " → " + ticksM);
await page.evaluate(() => setAltitudeUnit("ft"));
await page.click("#scr-az-close");
ok(await page.evaluate(() => document.getElementById("scr-az-dialog").hidden), "the × closes the azimuth panel");
await page.keyboard.press("Escape");
ok(await page.evaluate(() => document.getElementById("scr-rad-dialog").hidden), "Escape closes the other");
ok(await page.evaluate(() => ![...Object.values(map._layers)].some(l => l.options && l.options.dashArray === "6 4")), "and the azimuth leaves the map");
await page.click("#style-cancel").catch(() => {});

/* ---------- 4. Saved, reload, versions ---------- */
await page.evaluate(() => saveTree());
await page.reload();
await (await import("./_browser.mjs")).waitAppReady(page);
const back = (await filas()).find(n => /^Cobertura/.test(n));
ok(!!back, "after reloading it is still a row: " + (await filas()));
ok(await page.evaluate(`${liSel(back)}._screening.fl === 200`), "with its level");
ok(await page.evaluate(`(() => { const s = ${liSel(back)}._screening; return Math.abs(s.range - 150 * 1852) < 1 && s.fillColor === "#ffaa00" && s.strokeOpacity === 0.4; })()`), "and its range, colours and opacities");
await hasta(`(() => nodeLayer(${liSel(back)}).getLatLngs().length > 0)()`, "the polygon redrawn from the stored file");
const versions = await page.evaluate(async () => {
  const doc = JSON.parse(JSON.stringify(treeExportDoc([{ name: "Carpeta", checked: true, t: "file", collapsed: false, children: [] }])));
  const out = {};
  for (const v of [10, 9, 12]) {
    try { doc.schema = v; await importTreeExport(doc); out[v] = "ok"; } catch (e) { out[v] = e.message; }
  }
  return out;
});
ok(versions[10] === "ok" || /nodo/.test(versions[10]), "a v10 tree is not refused for its version: " + JSON.stringify(versions));
ok(/incompatible/.test(versions[12]), "a v12 tree is refused: " + JSON.stringify(versions));

/* ---------- 5. What cannot be read ---------- */
const nodesBefore = (await filas()).length;
const keysBefore = await page.evaluate(async () => (await dbRasterKeys()).length);
await soltar("malo.scr", "esto no es un screening\n");
ok(/No se pudo cargar/.test(await ultimo()) && /malo\.scr/.test(await ultimo()), "a bad file warns: " + await ultimo());
ok(/L[ií]nea 1/.test(await ultimo()), "and says the line: " + await ultimo());
ok((await filas()).length === nodesBefore, "no node");
ok((await page.evaluate(async () => (await dbRasterKeys()).length)) === keysBefore, "and no blob in the store");

/* ---------- 6. Export and clipboard leave it out ---------- */
const exported = await page.evaluate(`(() => {
  const li = ${liSel(back)};
  const { nodes, left } = withoutCogNodes(serializeNode(li));
  return { n: nodes.length, left };
})()`);
ok(exported.n === 0 && exported.left.length === 1, "the export drops it and names it: " + JSON.stringify(exported));
ok(await page.evaluate(`JSON.stringify(serializeNode(${liSel(back)})).includes('"t":"screening"')`), "but the tree serialization carries it");

ok(!errors.length, "no page errors at the end: " + errors.join(" | "));
await browser.close();
srv.close();
done();
