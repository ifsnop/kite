/* «Poner horas…» (79-track-hours.js) in the page: a line drawn here and a measured
   route become tracks that can be played, from the context menu and from the
   properties; the browser's time zone in and UTC out; undo, removing, saving and
   coming back; and hours pasted in the list of points of a line that had none.
   The arithmetic is in tests/trackhours.js.                                */
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER TRACK HOURS TESTS OK");
const browser = await launch();
const srv = await serve(READABLE, 9045);
const { ctx, page, errors } = await openApp(browser, srv.url, { timezoneId: "Europe/Madrid" });
page.setDefaultTimeout(8000);
const setup = () => page.evaluate(() => {
  window.row = name => [...document.querySelectorAll("#tree li")].find(x => x._name === name);
  window.hours = name => { const p = trackPathOf(nodeLayer(row(name))); return (p.feature && p.feature.properties.coordTimes) || null; };
  window.playable = name => !!row(name).querySelector(":scope > .node-row .time-btn");
  map.setView([40.8, -3.95], 14, { animate: false });
});
await setup();
const at = (lat, lng) => page.evaluate(([a, b]) => { const p = map.latLngToContainerPoint([a, b]), r = map.getContainer().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, [lat, lng]);
const field = (id, value) => page.evaluate(([i, v]) => { const el = document.getElementById(i); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, [id, value]);
const form = () => page.evaluate(() => Object.fromEntries(["th-zone", "th-dist", "th-duration", "th-result-label", "th-result", "th-utc", "th-status", "th-note", "th-title"]
  .map(i => [i.slice(3), document.getElementById(i).hidden ? null : document.getElementById(i).textContent])
  .concat([["open", !document.getElementById("hours-dialog").hidden], ["ok", !document.getElementById("th-accept").disabled], ["remove", !document.getElementById("th-remove").hidden],
    ["start", document.getElementById("th-start").value], ["arrival", document.getElementById("th-arrival").value], ["mode", document.getElementById("th-mode").value]])));
const menu = async (lat, lng, label) => {
  const p = await at(lat, lng);
  await page.mouse.click(p.x, p.y, { button: "right" });
  await page.waitForFunction(() => document.querySelector("#map-ctxmenu .ctx-menu-item"));
  return page.evaluate(l => { const b = [...document.querySelectorAll("#map-ctxmenu .ctx-menu-item")].find(x => x.textContent.trim() === l); if (b) b.click(); return !!b; }, label);
};
const draw = async (tool, pts) => {
  await page.evaluate(t => setTool(t), tool);
  const ps = [];
  for (const [lat, lng] of pts) ps.push(await at(lat, lng));
  for (const p of ps) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(350); /* not a double click */ }
};

/* ---------- A line drawn here ---------- */
await draw("polygon", [[40.80, -3.97], [40.80, -3.96]]);
const end = await at(40.80, -3.93);
await page.mouse.dblclick(end.x, end.y);
await page.waitForFunction(() => row("Línea 1") || row("Línea"));
const LINE = await page.evaluate(() => (row("Línea 1") ? "Línea 1" : "Línea"));
ok(await page.evaluate(n => !playable(n) && hours(n) === null, LINE), "a line drawn here has no hours and no ⏱");
await page.evaluate(() => { clearSelection(); hideLayerInfo({ dismiss: true }); });
ok(await menu(40.80, -3.945, "Poner horas…"), "the context menu of a line offers «Poner horas…»");
let f = await form();
ok(f.open && !f.ok && /velocidad/.test(f.status) && !f.remove && f.title.includes(LINE), "it opens with no speed made up, and says what is missing: " + JSON.stringify(f));
ok(/Europe\/Madrid \(UTC\+[12]\)/.test(f.zone), "it says whose time it is: " + f.zone);
await field("th-start", "2026-07-01T09:00:00");
await field("th-unit", "kmh");
await field("th-speed", "10");
f = await form();
ok(f.ok && f.status === null && f.zone.includes("UTC+2") && f["result-label"] === "Llegada" && f.result.startsWith("2026-07-01 09:") && f.result.endsWith("(UTC+2)")
  && f.utc.startsWith("2026-07-01 07:00:00 → 2026-07-01 07:"), "summer time: local, and its UTC beside: " + JSON.stringify(f));
await field("th-mode", "arrival");
await field("th-arrival", "2026-07-01T08:59:00");
f = await form();
ok(!f.ok && /después/.test(f.status), "an arrival before the start is not accepted: " + f.status);
await field("th-arrival", "2026-07-01T09:40:00");
f = await form();
ok(f.ok && f["result-label"] === "Velocidad media" && / km\/h$/.test(f.result) && f.duration === "40 min", "with the arrival, the speed comes out: " + JSON.stringify(f));
await page.click("#th-accept");
let h = await page.evaluate(n => hours(n), LINE);
ok(h && h.length === 3 && h[0] === "2026-07-01T07:00:00Z" && h[2] === "2026-07-01T07:40:00Z", "stored in UTC: " + JSON.stringify(h));
ok(Math.abs((Date.parse(h[1]) - Date.parse(h[0])) / 2400000 - 0.25) < 0.02, "the middle point, at a quarter of the way: " + h[1]);
ok(await page.evaluate(n => playable(n), LINE), "its row has the ⏱ now");
await page.evaluate(n => row(n).querySelector(".time-btn").click(), LINE);
ok(await page.evaluate(() => trackTime && trackTime.items.length === 1 && trackTime.end - trackTime.start === 2400000), "and it plays");

/* Undo and redo */
await page.evaluate(() => undoLast());
/* The bar notices a task later (trackTouched), not within the undo */
const closed = await page.waitForFunction(() => !trackTime, null, { timeout: 5000 }).then(() => true, () => false);
ok(closed && await page.evaluate(n => !playable(n) && hours(n) === null, LINE), "undo takes the hours away, the ⏱ and the bar");
await page.evaluate(() => redoLast());
ok(await page.evaluate(n => playable(n) && hours(n).length === 3, LINE), "redo brings them back");

/* ---------- Again, from the properties, and removing them ---------- */
await page.evaluate(n => openStyleDialog(row(n)), LINE);
ok(await page.evaluate(() => !document.getElementById("pg-hours-row").hidden), "the properties of a line have the button");
await page.click("#pg-hours");
f = await form();
ok(f.mode === "arrival" && f.start === "2026-07-01T09:00" + (f.start.length > 16 ? ":00" : "") && f.arrival.startsWith("2026-07-01T09:40") && f.remove && /sustituyen/.test(f.note), "it opens with the hours it has and warns that they are replaced: " + JSON.stringify(f));
await page.keyboard.press("Escape");
ok(await page.evaluate(() => document.getElementById("hours-dialog").hidden && !styleDialog.hidden), "Escape closes this window only");
await page.click("#pg-hours");
await page.click("#th-remove");
ok(await page.evaluate(n => !playable(n) && hours(n) === null, LINE), "«Quitar horas» takes them away, and the ⏱");
await page.click("#style-cancel");
ok(await page.evaluate(n => playable(n) && hours(n)[0] === "2026-07-01T07:00:00Z", LINE), "Cancel in the properties brings them back, like any edit made from there");

/* ---------- Saved, and back ---------- */
await page.evaluate(async () => { await saveTree(); });
await page.reload();
await page.waitForFunction(() => document.querySelector("#tree li"));
await setup();
await page.evaluate(async () => { for (const li of [...document.querySelectorAll("#tree li")]) await ensureMaterialized(li); });
ok(await page.evaluate(n => playable(n) && hours(n)[2] === "2026-07-01T07:40:00Z", LINE), "the hours survive a reload");
ok(await page.evaluate(n => { const t = infoHtmlFor(row(n)); return !t.includes("coordTimes") && t.includes(n); }, LINE), "and its card is still the basic one, not a list of hours");

/* ---------- Pasted in the list of points ---------- */
await page.evaluate(n => { const li = row(n); removeTrackTimes(trackPathOf(nodeLayer(li))); trackTimesChanged(li); openPointsDialog(li); }, LINE);
ok(await page.evaluate(() => { const t = document.getElementById("points-time-hint"); return !t.hidden && t.textContent.includes("Europe/Madrid"); }), "the list of a line without hours says that they can be added, and whose they are");
const paste = async text => { await page.evaluate(t => { document.getElementById("points-text").value = t; }, text); await page.click("#points-accept"); };
await paste("40.80\t-3.97\t0\t1200\n40.80\t-3.93\t0\trápido");
ok(await page.evaluate(n => hours(n) === null && document.getElementById("points-dialog").hidden, LINE), "a fourth column that is not hours is ignored, as always");
await page.evaluate(n => openPointsDialog(row(n)), LINE);
await paste("40.80\t-3.97\t0\t2026-01-10 09:00:00\n40.80\t-3.95\t0\n40.80\t-3.93\t0\tmal");
ok(await page.evaluate(() => /línea 3/.test(document.getElementById("points-error").textContent)), "among hours, one that is not is pointed out with its line");
await paste("40.80\t-3.97\t0\t2026-01-10 09:00:00\n40.80\t-3.95\t0\n40.80\t-3.93\t0\t2026-01-10T09:30:00Z");
h = await page.evaluate(n => hours(n), LINE);
ok(JSON.stringify(h) === JSON.stringify(["2026-01-10T08:00:00Z", null, "2026-01-10T09:30:00Z"]) && await page.evaluate(n => playable(n), LINE), "this computer's hour goes to UTC, one with a Z stays, and the ⏱ appears: " + JSON.stringify(h));

/* ---------- A measured route ---------- */
await draw("route", [[40.81, -3.97], [40.81, -3.95]]);
const last = await at(40.81, -3.95);
await page.mouse.dblclick(last.x, last.y);
await page.evaluate(() => { if (!styleDialog.hidden) closeStyleDialog(true); setTool(null); });
const ROUTE = await page.evaluate(() => [...document.querySelectorAll("#tree li")].find(x => x._measure)._name);
const before = await page.evaluate(n => JSON.stringify(serializeNode(row(n))), ROUTE);
await page.evaluate(() => { clearSelection(); });
ok(await menu(40.81, -3.954, "Poner horas…"), "a route offers it too");
f = await form();
ok(/línea nueva/.test(f.note) && !f.remove, "it says that a new line is created: " + f.note);
await field("th-start", "2026-07-01T09:00:00");
await field("th-mode", "speed");
await field("th-unit", "kt");
await field("th-speed", "60");
await page.click("#th-accept");
const TRACK = await page.evaluate(() => [...document.querySelectorAll("#tree li")].map(x => x._name).find(n => /^Track/.test(n)));
ok(TRACK && await page.evaluate(([t, r, was]) => playable(t) && hours(t).length === 2 && JSON.stringify(serializeNode(row(r))) === was, [TRACK, ROUTE, before]), "a new line with hours, and the route as it was: " + TRACK);
await page.evaluate(() => undoLast());
ok(await page.evaluate(([t, r]) => !row(t) && !!row(r), [TRACK, ROUTE]), "one undo takes the new line away and leaves the route");

/* ---------- What has no hours ---------- */
await page.evaluate(() => handleDroppedFiles([new File(['<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Zona</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-3.97,40.78 -3.93,40.78 -3.93,40.79 -3.97,40.78</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>'], "zona.kml")]));
ok(await page.evaluate(async () => {
  for (const li of [...document.querySelectorAll("#tree li")]) await ensureMaterialized(li);
  const li = [...document.querySelectorAll("#tree li")].find(x => nodeLayer(x) && solePath(x) instanceof L.Polygon);
  const no = !canPutHours(li);
  openStyleDialog(li);
  const hidden = document.getElementById("pg-hours-row").hidden;
  closeStyleDialog(false);
  return no && hidden;
}), "a polygon does not offer it");

ok(errors.length === 0, "no page errors: " + errors.join(" | "));
ok((await page.evaluate(() => window.__csp)).length === 0, "no CSP violations");
await ctx.close(); await browser.close();
srv.close();
done();
