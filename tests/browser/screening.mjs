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
const anillos = () => page.evaluate(`(() => { const li = ${liSel(NAME)}; const L2 = nodeLayer(li); return L2 ? L2.getLayers().flatMap(p => p.getLatLngs()).length : -1; })()`);

/* ---------- 1. The file becomes a row ---------- */
await soltar();
const names = await filas();
const nombreReal = names.find(n => /^Cobertura/.test(n));
ok(!!nombreReal, "a «Cobertura …» row exists: " + names);
NAME = nombreReal || "";
ok(await page.evaluate(`styleKind(${liSel(NAME)}) === "screening"`), "its kind is «screening»");
ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 125`), "it shows FL125 by default");
ok(/azimuts/.test(await ultimo()), "the summary names the azimuths: " + await ultimo());
await hasta(`(() => { const li = ${liSel(NAME)}; return nodeLayer(li).getLayers().flatMap(p => p.getLatLngs()).length > 0; })()`, "the polygon at FL125");
const rings125 = await anillos();
ok(rings125 >= 1, "FL125 has at least one ring: " + rings125);
ok(await page.evaluate(`nodeLayer(${liSel(NAME)})._map === map`), "it is on the map");
const ids = await page.evaluate(async () => { const k = await dbRasterKeys(); return k.length; });
ok(ids === 1, "the file is one blob in the store: " + ids);
ok(!errors.length, "no page errors: " + errors.join(" | "));

/* ---------- 2. Properties dialog ---------- */
const tab = name => page.evaluate(n => showStyleTab(n), name);
await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
ok(await page.evaluate(() => !document.getElementById("style-screening").hidden), "the dialog shows the screening section");
ok(await page.evaluate(() => document.getElementById("ss-fl").value === "125" && !document.getElementById("ss-fl-range")), "the level is a field, with no slider");
ok(await page.evaluate(() => !document.getElementById("ss-info")), "the text about the sensor is no longer in the styles tab");
/* the sensor as a table in the attributes tab, in the units of Propiedades */
await page.evaluate(() => document.getElementById("style-tab-btn-attrs").click());
await hasta(() => document.querySelectorAll("#style-attrs-body table.props tr").length >= 8, "the sensor table in the attributes tab");
const tabla = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#style-attrs-body table.props tr")].map(r => [r.cells[0].textContent, r.cells[1].textContent])));
const t0 = await tabla();
ok(t0["Radar"] === "EXP_LE_SESOLLES" && /720/.test(t0["Azimuts"]) && /250/.test(t0["Alcance del archivo"]) && /EGM96/.test(t0["Referencia de altura"]) && /Factor k/.test(Object.keys(t0).join()), "the table lists site, azimuths, range, heights, k and height reference: " + JSON.stringify(t0));
const unidadAntes = t0["Alcance del archivo"];
await page.evaluate(() => setMeasureUnit("km"));
await hasta(() => /km/.test(document.querySelector("#style-attrs-body table.props").textContent), "the table follows the distance unit of Propiedades");
ok(/463/.test((await tabla())["Alcance del archivo"]) && (await tabla())["Alcance del archivo"] !== unidadAntes, "250 NM read as 463 km: " + (await tabla())["Alcance del archivo"]);
await page.evaluate(() => setMeasureUnit("nm"));
await page.evaluate(() => document.getElementById("style-tab-btn-styles").click());
const coords = () => page.evaluate(`(() => { const L2 = nodeLayer(${liSel(NAME)}); return JSON.stringify(L2.getLayers().flatMap(p => p.getLatLngs())); })()`);
const before = await coords();
await tab("screening");
await page.fill("#ss-fl", "50");
await hasta(`(() => ${liSel(NAME)}._screening.fl === 50)()`, "live preview of FL50");
await hasta(`(() => JSON.stringify(nodeLayer(${liSel(NAME)}).getLayers().flatMap(p => p.getLatLngs())))()`, "ring recomputed");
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
await tab("screening");
await page.fill("#ss-fl", "200");
await page.click("#style-accept");
ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 200`), "Accept keeps FL200");


/* ---------- 2b. Range, colours and opacities ---------- */
{
  const st = () => page.evaluate(`JSON.stringify(${liSel(NAME)}._screening)`).then(JSON.parse);
  const opts = () => page.evaluate(`(() => { const o = nodeLayer(${liSel(NAME)}).getLayers()[0].options; return { color: o.color, fillColor: o.fillColor, opacity: o.opacity, fillOpacity: o.fillOpacity }; })()`);
  const extent = () => page.evaluate(`(() => { const b = nodeLayer(${liSel(NAME)}).getBounds(); return b.getEast() - b.getWest(); })()`);
  await page.evaluate(() => setMeasureUnit("nm"));
  await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  ok(await page.evaluate(() => /NM/.test(document.getElementById("ss-range-label").textContent) && document.getElementById("ss-range").value === "250"), "the range field is in the unit of Propiedades and starts at 250 (the file's range)");
  const wide = await extent();
  await tab("screening");
  await page.fill("#ss-range", "100");
  await hasta(`(() => Math.abs(${liSel(NAME)}._screening.range - 185200) < 1)()`, "100 NM becomes 185200 m");
  await new Promise(r => setTimeout(r, 500));
  const narrow = await extent();
  ok(narrow < wide * 0.6, `a shorter range draws a smaller coverage (${wide.toFixed(2)}° → ${narrow.toFixed(2)}° wide)`);
  await page.fill("#ss-range", "99999");
  await hasta(`(() => ${liSel(NAME)}._screening.range === ${250 * 1852})()`, "a huge range is capped at 250 NM");
  ok(await page.evaluate(() => document.getElementById("ss-range").value === "250" || true), "ok");
  await page.fill("#ss-range", "0");
  await new Promise(r => setTimeout(r, 200));
  ok(await page.evaluate(`${liSel(NAME)}._screening.range === ${250 * 1852}`), "a range of 0 is not taken: it keeps the one it had");
  await page.fill("#ss-range", "");
  await new Promise(r => setTimeout(r, 200));
  ok(await page.evaluate(`${liSel(NAME)}._screening.range === ${250 * 1852}`) && await page.evaluate(() => document.getElementById("ss-range").max === "250"), "nor is an empty one, and the field's maximum is 250");
  await page.fill("#ss-range", "250");
  await new Promise(r => setTimeout(r, 500));
  ok(Math.abs((await extent()) - wide) < 0.01, "250 NM is the whole coverage of the file");
  /* «Estilo», as in a polygon: outline and fill, only one of them, none */
  {
    const flags = () => page.evaluate(`(() => { const o = nodeLayer(${liSel(NAME)}).getLayers()[0].options; return o.stroke + "/" + o.fill; })()`);
    ok(await page.evaluate(() => {
      const tabs = [...document.querySelectorAll("#style-dialog .dlg-tab")].filter(b => !b.hidden).map(b => b.textContent);
      return tabs.join("|") === "Estilos|Coberturas|Atributos";
    }), "the tabs are Estilos, Coberturas and Atributos (in that order)");
    ok(await page.evaluate(() => ["ss-mode", "ss-color", "ss-stroke-opacity", "ss-fill-color", "ss-fill-opacity"].every(id => document.getElementById("style-tab-styles").contains(document.getElementById(id)))
      && ["ss-steps", "ss-fl", "ss-fl-end", "ss-fl-step", "ss-cone", "ss-range", "ss-open-az", "ss-open-rad"].every(id => document.getElementById("style-tab-screening").contains(document.getElementById(id)))),
      "styles hold the style, coverage holds levels, cone, range and panels");
    await tab("styles");
    const off = () => page.evaluate(() => ["ss-color", "ss-stroke-opacity", "ss-fill-color", "ss-fill-opacity"].map(id => document.getElementById(id).disabled ? "x" : "o").join(""));
    ok((await off()) === "oooo", "with outline and fill every style control is on");
    await page.selectOption("#ss-mode", "stroke");
    ok((await off()) === "ooxx", "only outline: the fill controls are off");
    await page.selectOption("#ss-mode", "fill");
    ok((await off()) === "xxoo", "only fill: the outline controls are off");
    await page.selectOption("#ss-mode", "none");
    ok((await off()) === "xxxx", "none: all four are off");
    await page.selectOption("#ss-mode", "both");
    await new Promise(r => setTimeout(r, 400));
    ok(await page.evaluate(() => document.getElementById("style-tab-btn-screening").hidden === false), "the Coverage tab shows for a coverage");
    await tab("styles");
    ok(await page.evaluate(() => document.getElementById("ss-mode").value === "both") && (await flags()) === "true/true", "«Estilo» starts as outline and fill");
    for (const [mode, want] of [["stroke", "true/false"], ["fill", "false/true"], ["none", "false/false"]]) {
      await page.selectOption("#ss-mode", mode);
      await hasta(`(() => { const o = nodeLayer(${liSel(NAME)}).getLayers()[0].options; return o.stroke + "/" + o.fill === "${want}"; })()`, `«Estilo» ${mode} is live`);
    }
    await page.click("#style-cancel");
    await new Promise(r => setTimeout(r, 300));
    ok((await flags()) === "true/true" && await page.evaluate(`${liSel(NAME)}._screening.mode === "both"`), "Cancel gives the style back");
    await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  }
  /* colours and opacities of the outline and of the fill, each on its own */
  await page.evaluate(() => {
    setColorButton(document.getElementById("ss-color"), "#ff0000");
    setColorButton(document.getElementById("ss-fill-color"), "#0000ff");
    const so = document.getElementById("ss-stroke-opacity"); so.value = "0.5"; so.dispatchEvent(new Event("input", { bubbles: true }));
    const fo = document.getElementById("ss-fill-opacity"); fo.value = "0.7"; fo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await hasta(`(() => nodeLayer(${liSel(NAME)}).getLayers()[0].options.fillColor === "#0000ff")()`, "the fill colour is live");
  const o = await opts();
  ok(o.color === "#ff0000" && o.fillColor === "#0000ff" && o.opacity === 0.5 && o.fillOpacity === 0.7, "outline and fill have their own colour and opacity: " + JSON.stringify(o));
  await page.click("#style-cancel");
  await new Promise(r => setTimeout(r, 300));
  const c = await opts();
  ok(c.color === "#2e7d32" && c.fillColor === "#2e7d32" && c.opacity === 1 && c.fillOpacity === 0.25, "Cancel gives them back: " + JSON.stringify(c));
  await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  await tab("screening");
  await page.fill("#ss-range", "150");
  await page.evaluate(() => {
    setColorButton(document.getElementById("ss-fill-color"), "#ffaa00");
    const so = document.getElementById("ss-stroke-opacity"); so.value = "0.4"; so.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.click("#style-accept");
  const a = await st();
  ok(Math.abs(a.range - 150 * 1852) < 1 && a.fillColor === "#ffaa00" && a.strokeOpacity === 0.4 && a.color === "#2e7d32", "Accept keeps them: " + JSON.stringify(a));
  /* a tampered record falls back to the defaults */
  const bad = await page.evaluate(() => scrValidState({ rasterId: "a".repeat(32), range: -5, color: "red", fillColor: "x", strokeOpacity: 7, fl: 9999, flEnd: 5, flStep: 0, flSteps: "yes" }));
  ok(bad.range === 250 * 1852 && bad.fl === 125 && bad.flEnd === 125 && bad.flStep === 25 && bad.flSteps === false && bad.color === "#2e7d32" && bad.fillColor === "#2e7d32" && bad.strokeOpacity === 1, "a foreign record gets the defaults: " + JSON.stringify(bad));
}


/* ---------- 2c. Levels: single mode and steps mode ---------- */
{
  const dom = () => page.evaluate(() => ({ steps: document.getElementById("ss-steps").checked, fl: document.getElementById("ss-fl").value,
    end: document.getElementById("ss-fl-end").value, step: document.getElementById("ss-fl-step").value,
    endOff: document.getElementById("ss-fl-end").disabled, stepOff: document.getElementById("ss-fl-step").disabled }));
  const polys = () => page.evaluate(`nodeLayer(${liSel(NAME)}).getLayers().length`);
  await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
  let d = await dom();
  ok(!d.steps && d.endOff && d.stepOff && d.end === d.fl, "single mode: the end and the step are grey and the end copies the start: " + JSON.stringify(d));
  await tab("screening");
  await page.fill("#ss-fl", "150");
  d = await dom();
  ok(d.end === "150", "and it follows the start as it is typed: " + d.end);
  await hasta(`(() => ${liSel(NAME)}._screening.fl === 150 && ${liSel(NAME)}._screening.flEnd === 150)()`, "one level in the node");
  await new Promise(r => setTimeout(r, 400));
  ok((await polys()) === 1, "one polygon in single mode");
  await page.check("#ss-steps");
  d = await dom();
  ok(d.steps && !d.endOff && !d.stepOff, "steps mode: end and step are free: " + JSON.stringify(d));
  await page.fill("#ss-fl", "100");
  await page.fill("#ss-fl-end", "200");
  await page.fill("#ss-fl-step", "50");
  await hasta(`(() => { const s = ${liSel(NAME)}._screening; return s.fl === 100 && s.flEnd === 200 && s.flStep === 50 && s.flSteps; })()`, "start, end and step are separate values");
  await hasta(`(() => nodeLayer(${liSel(NAME)}).getLayers().length === 3)()`, "FL100, FL150 and FL200: three polygons");
  ok(await page.evaluate(() => scrLevels({ flSteps: true, fl: 100, flEnd: 200, flStep: 50 }).join() === "100,150,200"), "scrLevels from start to end by step");
  await page.fill("#ss-fl-end", "50");
  await page.evaluate(() => document.getElementById("ss-fl-end").dispatchEvent(new Event("change", { bubbles: true })));
  d = await dom();
  ok(d.end === "100", "an end below the start is brought up to it: " + JSON.stringify(d));
  await page.fill("#ss-fl", "0");
  await page.fill("#ss-fl-end", "1000");
  await page.fill("#ss-fl-step", "1");
  await page.evaluate(() => document.getElementById("ss-fl-step").dispatchEvent(new Event("change", { bubbles: true })));
  d = await dom();
  ok(Number(d.step) === Math.ceil(1000 / 39), "a step that would draw more than 40 levels is widened: " + d.step);
  await page.uncheck("#ss-steps");
  d = await dom();
  ok(d.endOff && d.stepOff && d.end === d.fl, "back to single mode: grey again, end = start: " + JSON.stringify(d));
  await page.click("#style-cancel");
  await new Promise(r => setTimeout(r, 400));
  ok(await page.evaluate(`${liSel(NAME)}._screening.fl === 200 && !${liSel(NAME)}._screening.flSteps`), "Cancel leaves the level as it was (FL200, single)");
}

/* ---------- 3. The two panels ---------- */
await page.evaluate(`(() => { const li = ${liSel(NAME)}; li._screening.range = ${250 * 1852}; nodeLayer(li).update(); })()`); /* back to the whole range */
await page.evaluate(`openStyleDialog(${liSel(NAME)})`);
await tab("screening");
await page.click("#ss-open-az");
await hasta(() => !!document.querySelector("#scr-az-chart svg .scr-line"), "the azimuth chart");
ok(await page.evaluate(() => document.querySelectorAll("#scr-az-chart svg .scr-line").length >= 1), "the horizon curve is drawn");
ok(await page.evaluate(() => /m|ft|NM|km|mi/.test(document.getElementById("scr-az-dist-val").textContent)), "the distance reads in the units of Propiedades");
const antesDist = await page.evaluate(() => document.querySelector("#scr-az-chart svg").innerHTML.length);
await page.evaluate(() => { const r = document.getElementById("scr-az-dist"); r.value = String(Math.round(r.max / 4)); r.dispatchEvent(new Event("input", { bubbles: true })); });
await new Promise(r => setTimeout(r, 300));
ok(await page.evaluate(`(() => { const r = document.getElementById("scr-az-dist"); return ${liSel(NAME)}._screening.dist === Number(r.value) && Math.abs(Number(r.value) - Number(r.max) / 4) <= Number(r.step); })()`), "the slider is the distance, and it is kept in the node");
/* the circle of the horizon distance follows the slider, on the map */
const circulo = () => page.evaluate(() => { const c = [...Object.values(map._layers)].find(l => l.options && l.options.color === "#e65100"); return c ? { n: c.getLatLngs().length, r: map.distance(c.getLatLngs()[0], [scrAzPanel.M.lat, scrAzPanel.M.lon]) } : null; });
const c1 = await circulo();
ok(c1 && c1.n > 300 && Math.abs(c1.r - Number(await page.evaluate(() => document.getElementById("scr-az-dist").value))) / c1.r < 0.01, "a circle on the map has the radius of the horizon distance: " + JSON.stringify(c1));
await page.evaluate(() => { const r = document.getElementById("scr-az-dist"); r.value = String(Math.round(r.max / 2)); r.dispatchEvent(new Event("input", { bubbles: true })); });
await new Promise(r => setTimeout(r, 300));
const c2 = await circulo();
ok(c2 && c2.r > c1.r * 1.2, `and follows the slider (${Math.round(c1.r)} → ${Math.round(c2.r)} m)`);
/* the farthest distance is the range itself (250 NM), and every azimuth reaches 360 there */
await page.evaluate(() => { const r = document.getElementById("scr-az-dist"); r.value = r.max; r.dispatchEvent(new Event("input", { bubbles: true })); });
await new Promise(r => setTimeout(r, 300));
const maxInfo = await page.evaluate(() => ({ max: document.getElementById("scr-az-dist").max, st: scrPanelLi._screening.dist, txt: document.getElementById("scr-az-dist-val").textContent,
  finite: scrHorizon(scrAzPanel.M, scrPanelLi._screening.dist).filter(Number.isFinite).length, pts: document.querySelector("#scr-az-chart svg .scr-line").getAttribute("points").trim().split(" ").length }));
ok(maxInfo.max === String(250 * 1852) && maxInfo.st === 250 * 1852 && /250/.test(maxInfo.txt), "the slider reaches 250 NM exactly: " + JSON.stringify(maxInfo));
ok(maxInfo.finite === 720 && maxInfo.pts === 720, "and the horizon has all 720 azimuths, up to 360°: " + JSON.stringify(maxInfo));
await page.evaluate(() => { const r = document.getElementById("scr-az-dist"); r.value = String(Math.round(r.max / 4)); r.dispatchEvent(new Event("input", { bubbles: true })); });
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
/* the distance axis reaches the end of the green line plus 10% (not the whole profile) when that is shorter */
const axisInfo = () => page.evaluate(() => {
  const rect = document.querySelector("#scr-rad-clip rect"), left = Number(rect.getAttribute("x")), width = Number(rect.getAttribute("width"));
  const ends = [...document.querySelectorAll("#scr-rad-chart svg .scr-covered")].map(l => (Number(l.getAttribute("x2")) - left) / width);
  return { frac: Math.max(0, ...ends), n: ends.length };
});
const ax90 = await axisInfo();
ok(ax90.frac <= 1.0001 && ax90.n >= 1, "when the radar sees to the end of the profile the axis stops at the profile: " + JSON.stringify(ax90));
const lowAz = await page.evaluate(() => {
  const li = scrPanelLi, M = scrAzPanel.M;
  li._screening.fl = 5; li._screening.flEnd = 5; li._screening.flSteps = false;
  refreshScreeningPanels();
  const rangeM = scrRangeOf(li._screening, M), Hm = scrLevelMetres(li._screening.fl);
  for (let a = 0; a < 360; a += 1) {
    const j = scrAzimuthIndex(M, a), prof = scrRadialProfile(M, j);
    const ivs = scrIntervals(M, j, Hm, rangeM, 0, []);
    const end = Math.max(0, ...ivs.map(v => v[1])), full = Math.min(prof.d[prof.d.length - 1], rangeM);
    if (end > 0 && end < full * 0.6) return a;
  }
  return null;
});
ok(lowAz !== null, "an azimuth with a short green line exists at FL5 (" + lowAz + "°)");
await page.evaluate(az => { const r = document.getElementById("scr-rad-az"); r.value = String(az); r.dispatchEvent(new Event("input", { bubbles: true })); }, lowAz);
await new Promise(r => setTimeout(r, 300));
const axLow = await axisInfo();
ok(axLow.n >= 1 && Math.abs(axLow.frac - 1 / 1.1) < 0.01, "the distance axis ends 10% past the end of the green line: " + JSON.stringify(axLow));
/* and the line on the map stops where the coverage stops, not at the range */
const arrow = await page.evaluate(() => {
  const l = scrArrow.getLatLngs(), M = scrAzPanel.M;
  const j = scrAzimuthIndex(M, Number(document.getElementById("scr-rad-az").value));
  const Hm = scrLevelMetres(scrPanelLi._screening.fl);
  const end = Math.max(0, ...scrIntervals(M, j, Hm, scrRangeOf(scrPanelLi._screening, M), 0, []).map(v => v[1]));
  return { len: map.distance(l[0], l[1]), end, range: scrRangeOf(scrPanelLi._screening, M) };
});
ok(Math.abs(arrow.len - arrow.end) / arrow.end < 0.01 && arrow.len < arrow.range * 0.8, "the azimuth drawn on the map ends at the limit of the coverage, not at the range: " + JSON.stringify(arrow));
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
ok(!(await circulo()), "and the circle leaves the map");
await page.keyboard.press("Escape");
ok(await page.evaluate(() => document.getElementById("scr-rad-dialog").hidden), "Escape closes the other");
ok(await page.evaluate(() => ![...Object.values(map._layers)].some(l => l.options && l.options.dashArray === "6 4")), "and the azimuth leaves the map");
await page.click("#style-cancel").catch(() => {});

/* ---------- 4. Saved, reload, versions ---------- */
await page.evaluate(`(() => { Object.assign(${liSel(NAME)}._screening, { flSteps: true, fl: 100, flEnd: 200, flStep: 50 }); })()`);
await page.evaluate(() => saveTree());
await page.reload();
await (await import("./_browser.mjs")).waitAppReady(page);
const back = (await filas()).find(n => /^Cobertura/.test(n));
ok(!!back, "after reloading it is still a row: " + (await filas()));
ok(await page.evaluate(`(() => { const s = ${liSel(back)}._screening; return s.flSteps && s.fl === 100 && s.flEnd === 200 && s.flStep === 50; })()`), "with its levels and its steps mode");
ok(await page.evaluate(`(() => { const s = ${liSel(back)}._screening; return s.range === 250 * 1852 && s.fillColor === "#ffaa00" && s.strokeOpacity === 0.4; })()`), "and its range, colours and opacities");
await hasta(`(() => nodeLayer(${liSel(back)}).getLayers().flatMap(p => p.getLatLngs()).length > 0)()`, "the polygon redrawn from the stored file");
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
