/* GPX tracks in time (78-track-time.js) in the page: the ⏱ button, the bar, the
   shared clock, the trail, and that nothing of it reaches the saved layer.
   The arithmetic is in tests/tracktime.js. The page's clock is virtual: ×1 must
   be real time, and a machine under load must not change the answer.       */
import fs from "node:fs";
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER TRACK TIME TESTS OK");
const T0 = Date.parse("2026-09-12T07:00:00Z");
/* `n` points heading east from `lng`, one every 10 s, starting at `from` seconds */
const trk = (name, lat, lng, n, from, times = true) => `<trk><name>${name}</name><trkseg>`
  + Array.from({ length: n }, (_, i) => `<trkpt lat="${lat}" lon="${(lng + i * 0.0005).toFixed(6)}"><ele>1200</ele>`
    + (times ? `<time>${new Date(T0 + (from + i * 10) * 1000).toISOString()}</time>` : "") + "</trkpt>").join("") + "</trkseg></trk>";
const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">`
  + trk("Ana", 40.80, -3.98, 61, 0) + trk("Luis", 40.81, -3.98, 61, 300) + trk("Sin horas", 40.82, -3.98, 5, 0, false) + "</gpx>";

const browser = await launch();
const srv = await serve(READABLE, 9043);
const { ctx, page, errors } = await openApp(browser, srv.url);
await page.evaluate(t => handleDroppedFiles([new File([t], "salida.gpx")]), GPX);
await page.evaluate(async () => {
  const file = [...document.querySelectorAll("#tree li")].find(x => x._name === "salida.gpx");
  await ensureMaterialized(file);
  window.row = name => [...document.querySelectorAll("#tree li")].find(x => x._name === name);
  window.press = name => row(name).querySelector(":scope > .node-row .time-btn").click();
  window.saved = name => JSON.stringify(serializeNode(row(name)));
  map.setView([40.805, -3.965], 14, { animate: false });
  /* What our canvas has painted: how many pixels, and from which x to which (CSS px) */
  window.ink = (y0 = 0, y1 = 1e9) => {
    const cv = document.querySelector(".track-time-canvas");
    if (!cv || cv.hidden) return null;
    const { data, width, height } = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height), r = width / cv.clientWidth;
    let n = 0, min = 1e9, max = -1;
    for (let y = Math.max(0, Math.floor(y0 * r)); y < Math.min(height, y1 * r); y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) { n++; min = Math.min(min, x / r); max = Math.max(max, x / r); }
    }
    return { n, min, max };
  };
  window.xy = (lat, lng) => { const p = map.latLngToContainerPoint([lat, lng]); return { x: p.x, y: p.y }; };
  /* Is the original line painted by Leaflet at this place? */
  window.original = (lat, lng) => {
    const p = xy(lat, lng);
    return [...document.querySelectorAll(".leaflet-pane canvas")].some(cv => {
      const b = cv.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(), r = cv.width / b.width;
      const d = cv.getContext("2d").getImageData((p.x + m.left - b.left) * r - 2, (p.y + m.top - b.top) * r - 2, 5, 5).data;
      return d.some((v, i) => i % 4 === 3 && v > 100);
    });
  };
});
const state = () => page.evaluate(() => trackTime && { t: (trackTime.t - trackTime.start) / 1000, end: (trackTime.end - trackTime.start) / 1000,
  playing: trackTime.playing, complete: trackTime.complete, names: trackTime.items.map(i => i.li._name), bar: !document.getElementById("time-bar").hidden });
const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const click = async id => { await page.click("#" + id); await settle(); };
const slide = async f => {
  await page.evaluate(v => { const s = document.getElementById("time-slider"); s.value = v; s.dispatchEvent(new Event("input", { bubbles: true })); }, Math.round(f * 1000));
  await settle();
};

/* ---------- The button and the bar ---------- */
ok(await page.evaluate(() => !!row("Ana").querySelector(".time-btn") && !row("Sin horas").querySelector(".time-btn")),
  "only the tracks with hours have the ⏱ button");
const before = await page.evaluate(() => saved("Ana"));
await page.evaluate(() => press("Ana"));
await settle();
let s = await state();
ok(s && s.bar && s.complete && !s.playing && s.end === 600, "opens with the whole track shown and stopped: " + JSON.stringify(s));
ok(await page.evaluate(() => ink() === null && original(40.80, -3.955)), "Leaflet paints the whole line");
ok(await page.evaluate(() => {
  const b = document.getElementById("time-bar").getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
  return b.left >= m.left && b.right <= m.right && b.top >= m.top
    && [...document.querySelectorAll(".leaflet-top .leaflet-control")].every(c => { const r = c.getBoundingClientRect(); return !r.width || r.right <= b.left || r.left >= b.right || r.top >= b.bottom; });
}), "the bar is inside the map and covers none of its buttons");

await slide(0.5);
s = await state();
ok(!s.complete && s.t === 300, "the slider goes to a moment: " + JSON.stringify(s));
let r = await page.evaluate(() => ({ ink: ink(), here: xy(40.80, -3.965).x, start: xy(40.80, -3.98).x, ahead: original(40.80, -3.955), behind: original(40.80, -3.975) }));
ok(!r.ahead && !r.behind && Math.abs(r.ink.min - r.start) < 5 && Math.abs(r.ink.max - r.here) < 10, "only what has been travelled is seen: " + JSON.stringify(r));

/* Rotated, zoomed and moved, the canvas goes with the map */
await page.evaluate(() => { map.setBearing(90); map.setZoom(15, { animate: false }); map.panBy([40, 25], { animate: false }); });
await settle();
r = await page.evaluate(() => {
  const p = xy(40.80, -3.965), cv = document.querySelector(".track-time-canvas"), k = cv.width / cv.clientWidth;
  return { p, on: cv.getContext("2d").getImageData(p.x * k, p.y * k, 1, 1).data[3], size: map.getSize() };
});
ok(r.p.x > 0 && r.p.x < r.size.x && r.p.y > 0 && r.p.y < r.size.y && r.on === 255, "the position stays on its place in a rotated map: " + JSON.stringify(r));
await page.evaluate(() => { map.setBearing(0); map.setView([40.805, -3.965], 14, { animate: false }); });

/* ---------- The clock ---------- */
await page.clock.install({ time: new Date("2026-12-29T10:00:00Z") });
await page.clock.pauseAt(new Date("2026-12-29T10:00:01Z"));
const run = async (speed, ms) => {
  await page.selectOption("#time-speed", String(speed));
  const a = (await state()).t;
  await page.clock.runFor(ms);
  return (await state()).t - a;
};
await page.click("#time-stop");
ok((await state()).t === 0 && !(await state()).complete, "stop goes back to the start");
await page.click("#time-play");
ok((await state()).playing && await page.evaluate(() => document.getElementById("time-play").title === "Pausa"), "play, and the button turns into pause");
for (const [speed, ms, want] of [[1, 4000, 4], [0.5, 4000, 2], [2, 4000, 8], [5, 4000, 20], [10, 4000, 40], [60, 2000, 120], [300, 500, 150]]) {
  const got = await run(speed, ms);
  ok(Math.abs(got - want) <= speed * 0.04, `×${speed}: ${ms} ms are ${want} s of track: ${got}`);
}
await page.click("#time-play");
const paused = (await state()).t;
await page.clock.runFor(3000);
s = await state();
ok(!s.playing && s.t === paused, "pause holds the moment");
await page.click("#time-play");
await page.click("#time-start");
s = await state();
ok(s.playing && s.t < 5, "start goes back and keeps playing");
await page.clock.runFor(4000);
s = await state();
ok(s.complete && !s.playing && await page.evaluate(() => ink() === null), "at the end it stops with the whole track shown: " + JSON.stringify(s));
await page.click("#time-play");
s = await state();
ok(s.playing && s.t < 5, "play from the end starts again");
await page.click("#time-end");
ok((await state()).complete && !(await state()).playing, "end shows it complete");
await page.clock.resume();

/* ---------- Two at once, with a trail ---------- */
await page.evaluate(() => { clearSelection(); selectNode(row("Ana"), true); selectNode(row("Luis"), true); });
ok(await page.evaluate(() => selection.size === 2), "two rows selected");
await page.evaluate(() => press("Luis"));
await settle();
s = await state();
ok(s.names.join() === "Ana,Luis" && s.end === 900 && s.complete, "both under one clock, from the first start to the last end: " + JSON.stringify(s));
await slide(400 / 900);
r = await page.evaluate(() => {
  const a = xy(40.80, 0).y, l = xy(40.81, 0).y;
  return { ana: ink(a - 5, a + 5).max, luis: ink(l - 5, l + 5).max, anaAt: xy(40.80, -3.96).x, luisAt: xy(40.81, -3.975).x };
});
ok(Math.abs(r.ana - r.anaAt) < 10 && Math.abs(r.luis - r.luisAt) < 10, "each one at its own position: " + JSON.stringify(r));
await slide(200 / 900);
ok(await page.evaluate(() => { const l = xy(40.81, 0).y; return ink(l - 12, l + 12).n === 0; }), "one that has not started yet is not seen");

await slide(500 / 900);
await page.selectOption("#time-trail", "120");
await settle();
r = await page.evaluate(() => {
  const y = xy(40.80, 0).y, cv = document.querySelector(".track-time-canvas"), k = cv.width / cv.clientWidth, i = ink(y - 5, y + 5);
  const alpha = lng => cv.getContext("2d").getImageData(xy(40.80, lng).x * k, y * k, 1, 1).data[3];
  return { min: i.min, from: xy(40.80, -3.98 + 38 * 0.0005).x, old: alpha(-3.98 + 39 * 0.0005), mid: alpha(-3.98 + 44 * 0.0005), recent: alpha(-3.98 + 48 * 0.0005) };
});
ok(Math.abs(r.min - r.from) < 6, "the trail is only its last 2 minutes: " + JSON.stringify(r));
ok(r.old > 0 && r.old < r.mid && r.mid < r.recent, "and fades with age: " + JSON.stringify(r));

/* ---------- What happens to the layers meanwhile ---------- */
await page.evaluate(() => { clearSelection(); const c = nodeCheckbox(row("Luis")); c.checked = false; c.dispatchEvent(new Event("change")); });
await settle();
ok(await page.evaluate(() => { const l = xy(40.81, 0).y; return ink(l - 12, l + 12).n === 0 && trackTime.items.length === 2; }), "one switched off is not drawn, and stays in the bar");
await page.evaluate(() => deleteNode(row("Luis")));
await page.waitForFunction(() => trackTime && trackTime.items.length === 1);
ok((await state()).names.join() === "Ana", "a deleted one leaves the clock");
await page.click("#time-close");
ok(await page.evaluate(b => trackTime === null && document.getElementById("time-bar").hidden && !document.querySelector(".track-time-canvas")
  && saved("Ana") === b && !Object.hasOwn(trackPathOf(nodeLayer(row("Ana"))), "_updatePath"), before), "closing leaves the layer as it was, saved data included");
await settle();
ok(await page.evaluate(() => original(40.80, -3.955)), "and painted whole");

/* ---------- Editing points: the hours follow them ---------- */
await page.evaluate(() => press("Ana"));
await settle();
r = await page.evaluate(() => {
  const li = row("Ana"), path = () => trackPathOf(nodeLayer(li)), times = () => path().feature.properties.coordTimes, was = path().feature;
  const s = document.getElementById("time-slider"); s.value = 300; s.dispatchEvent(new Event("input"));
  clearSelection(); selectNode(li, true);
  openStyleDialog(li);
  const full = trackTime.complete, first = times();
  vertexEdit.rings[0].splice(10, 1);
  applyVertexEditRings();
  const del = times();
  vertexEdit.rings[0].splice(5, 0, L.latLng(40.7999, -3.9777));
  applyVertexEditRings();
  const ins = times();
  closeStyleDialog(false);
  return { full, untouched: was.properties.coordTimes.length, del: [del.length, del[9] === first[9], del[10] === first[11]],
    ins: [ins.length, ins[5], ins[6] === first[5]], back: JSON.stringify(times()) === JSON.stringify(first) };
});
ok(r.full, "opening the editor shows the whole track");
ok(r.del.join() === "60,true,true" && r.untouched === 61, "deleting a point takes its hour away, on a new Feature: " + JSON.stringify(r));
ok(r.ins[0] === 61 && r.ins[1] === null && r.ins[2], "a new point has no hour and shifts nobody's: " + JSON.stringify(r));
ok(r.back, "Cancelar brings the hours back");
await slide(0.5);
ok((await state()).t === 300, "and the edited track can still be played");

/* ---------- 3D, and the map redone by undo ---------- */
await page.evaluate(() => { trackPlay(true); trackTimeIn3d(true); });
s = await state();
ok(!s.playing && !s.bar, "the 3D view pauses it and hides the bar");
await page.evaluate(() => trackTimeIn3d(false));
ok((await state()).bar, "which comes back with the map");
const size = page.viewportSize();
await page.evaluate(() => document.documentElement.classList.add("phone-layout"));
await page.setViewportSize({ width: 390, height: 760 });
await page.waitForFunction(() => getComputedStyle(document.getElementById("time-bar")).visibility === "hidden");
await page.click("#nav-toggle");
await page.waitForFunction(() => { const b = document.getElementById("time-bar"), r = b.getBoundingClientRect(); return getComputedStyle(b).visibility === "visible" && r.left > 0 && r.right < 390; });
ok(true, "on a phone the bar is only there with the map in view, and fits");
await page.evaluate(() => document.documentElement.classList.remove("phone-layout"));
await page.setViewportSize(size);
await page.evaluate(() => { pushUndo("x"); deleteNode(row("salida.gpx")); });
await page.waitForFunction(() => trackTime === null && document.getElementById("time-bar").hidden);
ok(true, "with no track left the bar closes");

/* ---------- A KML with <gx:Track>, and the column of hours in the list of points ---------- */
const KML = fs.readFileSync(new URL("../fixtures/vuelo-gx-track.kml", import.meta.url), "utf8");
await page.evaluate(t => handleDroppedFiles([new File([t], "vuelo.kml")]), KML);
r = await page.evaluate(async () => {
  const all = () => [...document.querySelectorAll("#tree li")];
  await ensureMaterialized(all().find(x => x._name === "Apagada"));
  const one = n => { const f = trackPathOf(nodeLayer(row(n))).toGeoJSON(); return { type: f.geometry.type, props: f.properties, n: f.geometry.coordinates.length, btn: !!row(n).querySelector(".time-btn") }; };
  return { a: one("EC-ABC"), x: one("EC-XYZ"), color: trackPathOf(nodeLayer(row("EC-ABC"))).options.color, said: document.getElementById("nav-msg").textContent };
});
ok(r.a.type === "LineString" && r.a.n === 3 && r.a.btn && r.a.props.matricula === "EC-ABC" && r.a.props.coordTimes.join().replace(/2026-09-12T|:00Z/g, "") === "07:00,07:02,07:03" && r.color === "#ff0000",
  "<gx:Track>: a line with its style, data and hours; a point with no place goes with its hour: " + JSON.stringify(r));
ok(/1 punto de un track sin coordenadas/.test(r.said), "and the summary says so: " + r.said);
ok(r.x.type === "MultiLineString" && r.x.n === 2 && r.x.btn && r.x.props.coordTimes[1][1] === null, "<gx:MultiTrack>, switched off: one line of several stretches, with its button: " + JSON.stringify(r.x));
await page.evaluate(() => { clearSelection(); press("EC-ABC"); });
await settle();
await slide(0.5);
s = await state();
ok(s.names.join() === "EC-ABC" && s.end === 180 && s.t === 90, "and it plays: " + JSON.stringify(s));

const list = () => page.evaluate(() => document.getElementById("points-text").value.split("\n").map(l => l.split("\t")));
const accept = async text => { await page.fill("#points-text", text.map(l => l.join("\t")).join("\n")); await page.click("#points-accept"); };
await page.evaluate(() => { openStyleDialog(row("EC-ABC")); openPointsDialog(row("EC-ABC")); });
let rows = await list();
ok(rows[0].join() === "Lat,Lon,Alt,Hora" && rows[2][3] === "2026-09-12T07:00:00Z" && !await page.evaluate(() => document.getElementById("points-time-hint").hidden), "the list shows the hour of each point as the file has it: " + JSON.stringify(rows));
rows[3][3] = "mañana";
await accept(rows);
ok(await page.evaluate(() => !document.getElementById("points-dialog").hidden && /línea 4 \(hora no válida/.test(document.getElementById("points-error").textContent)), "an hour that is not one is pointed out with its line");
rows[3][3] = "2026-09-12T07:01:30Z";
await accept(rows);
const hours = () => page.evaluate(() => trackPathOf(nodeLayer(row("EC-ABC"))).feature.properties.coordTimes.map(t => t && t.slice(11, 19)).join());
ok(await hours() === "07:00:00,07:01:30,07:03:00", "a corrected hour is kept: " + await hours());
await page.evaluate(() => openPointsDialog(row("EC-ABC")));
rows = await list();
await accept(rows.filter((l, i) => i !== 3).map(l => l.slice(0, 3)));
ok(await hours() === "07:00:00,07:03:00", "a list pasted without the column: the points that are still there keep theirs: " + await hours());
await page.evaluate(() => { closeStyleDialog(true); openPointsDialog(row("Sin horas") || row("EC-XYZ")); });
rows = await list();
ok(rows.some(l => l.length === 1 && l[0] === "") && rows.at(-1)[3] === "", "a missing hour is a blank: " + JSON.stringify(rows));
await page.click("#points-cancel");

ok(errors.length === 0, "no page errors: " + errors.join(" | "));
ok((await page.evaluate(() => window.__csp)).length === 0, "no CSP violations");
await ctx.close(); await browser.close();
srv.close();
done();
