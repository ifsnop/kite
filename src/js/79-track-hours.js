/* ================= Hours for a line («Poner horas…») =================
   Turns any line into a track that can be played in time (78-track-time.js):
   the user gives when it starts and either a constant speed or when it ends,
   and each point takes the hour that its distance along the line gives it. A
   measured route is not touched: it has nowhere to keep hours, so a new line
   with its points is created.

   Hours are typed in the time zone of the browser, which the dialog names, and
   stored in UTC. They are worked out, not recorded: the dialog says so.

   See .claude/rules/track-time.md.                                         */

/* ===== Track hours: pure part ===== */

const TRACK_SPEED_UNITS = { kt: 1852 / 3600, kmh: 1 / 3.6, mph: 1609.344 / 3600, ms: 1 }; /* m/s in each */
const TRACK_SPEED_LABEL = { kt: "kt", kmh: "km/h", mph: "mph", ms: "m/s" };
const TRACK_HOURS_MIN = Date.UTC(1000, 0, 1), TRACK_HOURS_MAX = Date.UTC(9999, 0, 1); /* four-digit years: TRACK_ISO_RE */

/* An instant as it is stored: UTC, with the milliseconds only if there are any */
const trackUtc = ms => new Date(ms).toISOString().replace(".000Z", "Z");

/* An hour typed without a zone is the browser's; one with it stays as written */
const trackHourToUtc = text => (/T[\d:.]+$/.test(text) ? trackUtc(trackMs(text)) : text);

/* Hours of every point, one list per line, shared out by distance. The jump
   between two lines of the same track is not travelled: the next one starts
   when the one before ends. null if the line has no length.               */
function trackHoursByDistance(rings, start, end, dist) {
  let total = 0;
  const along = rings.map(ring => ring.map((p, i) => (total += i ? dist(ring[i - 1], p) : 0)));
  if (!(total > 0)) return null;
  return along.map(list => list.map(d => trackUtc(Math.round(start + (end - start) * d / total))));
}

/* What the form asks for → { start, end, speed (m/s) }, or { why } not */
function trackHoursPlan({ start, mode, speed, unit, arrival }, total) {
  if (!(total > 0)) return { why: tr("Todos los puntos están en el mismo sitio: no hay recorrido que repartir.") };
  if (!Number.isFinite(start)) return { why: tr("Escribe la fecha y la hora de salida.") };
  let end = arrival;
  if (mode === "arrival") {
    if (!Number.isFinite(arrival)) return { why: tr("Escribe la fecha y la hora de llegada.") };
    if (arrival <= start) return { why: tr("La llegada tiene que ser después de la salida.") };
  } else {
    if (!(speed > 0) || !Number.isFinite(speed)) return { why: tr("Escribe una velocidad mayor que 0.") };
    end = Math.round(start + total / (speed * TRACK_SPEED_UNITS[unit]) * 1000);
    if (end <= start) return { why: tr("Con esa velocidad el recorrido no dura nada.") };
  }
  if (start < TRACK_HOURS_MIN || !(end < TRACK_HOURS_MAX)) return { why: tr("Las fechas se salen del calendario admitido (años 1000 a 9998).") };
  return { start, end, speed: total / ((end - start) / 1000) };
}

/* «UTC+1», «UTC-3:30»: of the browser at that instant (it changes with the season) */
function trackZoneOffset(ms) {
  const min = -new Date(ms).getTimezoneOffset(), abs = Math.abs(min);
  return "UTC" + (min ? (min < 0 ? "-" : "+") + Math.floor(abs / 60) + (abs % 60 ? ":" + String(abs % 60).padStart(2, "0") : "") : "");
}

/* ===== Track hours: layers ===== */

const trackZoneName = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/* The line of a row that can have hours, or null: one line, not a polygon */
function trackLineOf(li) {
  const path = nodeLayer(li) && !li._measure ? solePath(li) : null;
  return path && !(path instanceof L.Polygon) ? path : null;
}
const canPutHours = li => isRouteLi(li) || !!trackLineOf(li);
const hoursCtxItem = li => ({ label: tr("Poner horas…"), action: () => openHoursDialog(li) });

function removeTrackTimes(path) {
  const { coordTimes, ...properties } = (path.feature && path.feature.properties) || {};
  path.feature = { ...path.feature, properties };
}

/* The hours of a line have changed: its row gains or loses the ⏱ button, and
   what was saved of it no longer holds                                    */
function trackTimesChanged(li) {
  const box = li.querySelector(":scope > .node-row .actions"), has = hasTrackTimes(nodeLayer(li));
  const btn = box && box.querySelector(".time-btn");
  if (btn && !has) btn.remove();
  else if (box && !btn && has) {
    const info = box.querySelector(".info-btn");
    box.insertBefore(trackTimeButton(li), info ? info.nextSibling : null);
  }
  invalidateGeo(li);
  scheduleSave();
}

/* ===== Track hours: the dialog ===== */

const hoursDialog = $id("hours-dialog"), hoursBox = hoursDialog.querySelector(".dlg-box");
let hoursTarget = null; /* { li, path (null: a route), rings, total } while it is open */
let hoursSpeed = "", hoursUnit = null; /* the last ones used, while the page is open */

makeDialogMovable(hoursBox);
setupDialog(hoursBox, { modal: true });

/* What a datetime-local control reads and writes is the browser's own time */
const hoursLocal = ms => msgStamp(ms).replace(" ", "T");
const hoursRead = id => { const v = $id(id).value; return v ? new Date(v).getTime() : NaN; };

const hoursPlan = () => trackHoursPlan({ start: hoursRead("th-start"), mode: $id("th-mode").value,
  speed: $id("th-speed").valueAsNumber, unit: $id("th-unit").value, arrival: hoursRead("th-arrival") }, hoursTarget.total);

function renderHours() {
  const byArrival = $id("th-mode").value === "arrival", plan = hoursPlan(), ok = !plan.why;
  $id("th-speed-row").hidden = byArrival;
  $id("th-arrival-row").hidden = !byArrival;
  const start = hoursRead("th-start");
  $id("th-zone").textContent = tr("Las horas son las de este equipo: {zone} ({offset}). Se guardan en UTC.",
    { zone: trackZoneName(), offset: trackZoneOffset(Number.isFinite(start) ? start : Date.now()) });
  $id("th-dist").textContent = fmtUnitDist(hoursTarget.total, measureUnit);
  $id("th-duration").textContent = ok ? fmtDuration((plan.end - plan.start) / 1000) : "—";
  $id("th-result-label").textContent = byArrival ? tr("Velocidad media") : tr("Llegada");
  const unit = $id("th-unit").value;
  $id("th-result").textContent = !ok ? "—"
    : byArrival ? `${(plan.speed / TRACK_SPEED_UNITS[unit]).toFixed(1)} ${TRACK_SPEED_LABEL[unit]}`
    : `${msgStamp(plan.end)} (${trackZoneOffset(plan.end)})`;
  const utc = ms => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
  $id("th-utc").textContent = ok ? `${utc(plan.start)} → ${utc(plan.end)}` : "—";
  $id("th-status").textContent = plan.why || "";
  $id("th-status").hidden = ok;
  $id("th-accept").disabled = !ok;
}

function openHoursDialog(li) {
  const path = trackLineOf(li);
  if (!path && !isRouteLi(li)) return;
  const rings = path ? pathRings(path).rings : measureRings(li._measure).rings;
  /* As with the list of points: no handles on the map while it is open */
  if (vertexOwner && vertexOwner.li === li) teardownVertexOwner();
  hoursTarget = { li, path, rings, total: rings.reduce((d, r) => d + ringPerimeter(r, false), 0) };
  const had = path && hasTrackTimes(nodeLayer(li)) ? buildTrackTimeline(rings, path.feature.properties.coordTimes) : null;
  $id("th-title").textContent = tr("Poner horas a «{name}»", { name: li._name });
  $id("th-start").value = hoursLocal(had ? had.start : Math.floor(Date.now() / 60000) * 60000);
  $id("th-arrival").value = had ? hoursLocal(had.end) : "";
  $id("th-mode").value = had ? "arrival" : "speed";
  $id("th-speed").value = hoursSpeed;
  $id("th-unit").value = hoursUnit || { nm: "kt", mi: "mph", ft: "mph" }[measureUnit] || "kmh";
  $id("th-note").textContent = !path
    ? tr("Se crea una línea nueva con los puntos de la ruta; la medición se queda como está.")
    : had ? tr("Esta línea ya tiene horas: al aceptar se sustituyen todas por las calculadas.") : "";
  $id("th-note").hidden = !!path && !had;
  $id("th-remove").hidden = !(path && hasTrackTimes(nodeLayer(li)));
  hoursDialog.hidden = false;
  renderHours();
  fitInViewport(hoursBox);
  focusDialog(hoursBox);
}

const isHoursDialogOpen = () => !hoursDialog.hidden;
function closeHoursDialog() {
  hoursDialog.hidden = true;
  hoursTarget = null;
  releaseFocus();
  syncVertexOwnerForDialog(); /* the handles come back if the properties are still open */
}

function acceptHoursDialog() {
  const plan = hoursPlan(), { path, rings } = hoursTarget;
  let { li } = hoursTarget;
  if (plan.why || !li.isConnected) return;
  const lists = trackHoursByDistance(rings, plan.start, plan.end, (a, b) => map.distance(a, b));
  if ($id("th-mode").value === "speed") hoursSpeed = $id("th-speed").value;
  hoursUnit = $id("th-unit").value;
  closeHoursDialog();
  if (path) {
    pushUndo(tr("poner horas"));
    putTrackTimes(path, null, lists);
    trackTimesChanged(li);
  } else {
    pushUndo(tr("crear track"));
    const style = normalizePathStyle({ color: li._measure.style.color, weight: li._measure.style.weight, fill: false });
    const line = L.polyline(rings[0].map(p => [p.lat, p.lng]), style);
    putTrackTimes(line, null, lists);
    line.addTo(rootGroup);
    li = makeNode({ name: nextNumberedName(tr("Track")), layer: line, style });
    ensureNamedSection(POLYGONS_SECTION).appendChild(li);
    refreshAncestorChecks(li);
    scheduleSave();
    highlightNode(li);
  }
  navMessage(tr("«{name}» ya tiene horas: pulsa ⏱ en su fila para recorrerlo en el tiempo.", { name: li._name }), { tone: "info" });
}

function removeHours() {
  const { li, path } = hoursTarget;
  closeHoursDialog();
  if (!path || !li.isConnected) return;
  pushUndo(tr("quitar horas"));
  removeTrackTimes(path);
  trackTimesChanged(li);
}

for (const el of hoursBox.querySelectorAll("input, select")) {
  el.addEventListener("input", renderHours);
  el.addEventListener("change", renderHours);
}
$id("th-cancel").addEventListener("click", closeHoursDialog);
$id("th-accept").addEventListener("click", acceptHoursDialog);
$id("th-remove").addEventListener("click", removeHours);
for (const id of ["pg-hours", "ms-hours"]) {
  $id(id).addEventListener("click", () => { if (styleTargets.length === 1) openHoursDialog(styleTargets[0]); });
}
