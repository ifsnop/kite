/* ================= Performance test (85-perf-test.js) =================
   The same minute of 3D view every time, to compare options: asked for by the user,
   because nobody can move the camera twice in the same way. It is started from the
   advanced preferences of Propiedades (a box that acts on «Aceptar», so that the options are
   changed and measured in one go) or repeated from its own results.

   1. The 3D view is opened, if it was not, over the Puerta del Sol in Madrid.
   2. A first turn, waiting at each stop until nothing is left to download: what is measured
      is drawing, not the network. It goes the same way and not from stop to stop, or the map
      tiles that are only seen half way would come while measuring.
   3. Sixty seconds turning, two whole turns while the centre goes round a circle. The camera
      goes by the clock and not by frames: on a slow machine it makes the same journey.
   4. The view goes back to how it was, and a row is added to the results of the session.

   The legs are `easeTo`, one every few seconds, and not a `jumpTo` per frame: each of those
   ends a movement, which makes the buildings be worked out again, and nobody who drags
   the map does that sixty times per second.

   The pure part is tested in tests/perftest.js. No DOM is touched when this file loads. */

/* perf:pure begin */
const PERF_CENTRE = [-3.7038, 40.4168];
/* Chosen so that a turn needs 31 blocks of buildings at most, whatever the shape of the window
   (measured with five): BUILDINGS_KEEP_TILES and ROOFS_KEEP hold them. With 150 m, 16.8 and 60
   degrees a narrow window needed 53, and the second turn asked for them again       */
const PERF_RADIUS_M = 80;
const PERF_ZOOM = 17;
const PERF_PITCH = 50;
const PERF_LAP = 6;        /* stops of a turn */

/* The camera at a stop. After a whole turn they are the same again, so six are enough to
   have everything downloaded                                               */
function perfStop(k) {
  const a = k * 2 * Math.PI / PERF_LAP, deg = PERF_RADIUS_M / 111320;
  return { center: [PERF_CENTRE[0] + deg * Math.sin(a) / Math.cos(PERF_CENTRE[1] * Math.PI / 180), PERF_CENTRE[1] + deg * Math.cos(a)],
    zoom: PERF_ZOOM, pitch: PERF_PITCH, bearing: (k * 360 / PERF_LAP) % 360 };
}

/* What a run gives, from the time of each frame. The mean of FPS is frames over time. The
   slowest 1 %, the usual companion of it: two runs with the same mean are not the same
   if one of them stutters                                                  */
function perfResult(frames) {
  const total = frames.reduce((n, ms) => n + ms, 0);
  const slow = [...frames].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(frames.length / 100)));
  return { frames: frames.length, ms: total / frames.length, slow: slow.reduce((n, ms) => n + ms, 0) / slow.length };
}
/* perf:pure end */

/* What the suites shorten */
const PERF = { seconds: 60, legs: PERF_LAP * 2, settle: 800 /* ms from a stop to the next, downloading */, load: 300000 /* ms, for all of it */,
  lateMs: 2000, lateFrames: 5 /* one request taking as long as both, and the result says so: see perfLate */ };

const perfResults = []; /* of the session: { text, result, note } */
let perfRun = null;     /* { view, stopped } while it goes */
let perfUiCache = null;

function perfUi() {
  if (perfUiCache) return perfUiCache;
  const dialog = $id("perf-dialog"), box = dialog.querySelector(".dlg-box");
  setupDialog(box, { modal: false });
  makeDialogMovable(box);
  $id("perf-close").addEventListener("click", closePerfResults);
  $id("perf-again").addEventListener("click", startPerfTest);
  $id("perf-stop").addEventListener("click", stopPerfTest);
  /* The test wants the page for itself: the keyboard stays on its button */
  $id("perf-run").addEventListener("keydown", e => { if (e.key === "Tab") e.preventDefault(); });
  perfUiCache = { dialog, box, body: $id("perf-body"), run: $id("perf-run"), text: $id("perf-text") };
  return perfUiCache;
}
const isPerfResultsOpen = () => !!perfUiCache && !perfUiCache.dialog.hidden;

function closePerfResults() {
  if (!isPerfResultsOpen()) return;
  perfUiCache.dialog.hidden = true;
  releaseFocus();
}

/* «Cancelar» and Escape */
function stopPerfTest() {
  if (perfRun) perfRun.stopped = "user";
}
function perfHidden() {
  if (document.hidden && perfRun) perfRun.stopped = tr("Prueba de rendimiento anulada: la pestaña ha dejado de verse y el navegador deja entonces de dibujar.");
}

/* Waits, and throws if the test has to end: cancelled, the tab hidden or the view closed */
async function perfUntil(run, ready, ms) {
  const end = performance.now() + ms;
  for (;;) {
    perfCheck(run);
    if (ready()) return true;
    if (performance.now() >= end) return false;
    await new Promise(r => setTimeout(r, 50));
  }
}
function perfCheck(run) {
  if (run.stopped || (run.view && view3d !== run.view)) throw run;
}

async function startPerfTest() {
  if (perfRun) return;
  const ui = perfUi(), opened = !view3d;
  closePerfResults();
  const run = perfRun = { view: null, stopped: "" };
  ui.text.textContent = tr("Prueba de rendimiento: abriendo la vista 3D…");
  ui.run.hidden = false;
  focusDialog(ui.run);
  document.addEventListener("visibilitychange", perfHidden);
  const was = view3d && { look: view3d.look, camera: { center: view3d.gl.getCenter(), zoom: view3d.gl.getZoom(), pitch: view3d.gl.getPitch(), bearing: view3d.gl.getBearing() } };
  let done = false;
  try {
    if (opened && !view3dLoading) await toggleView3d(); /* if it cannot, it says why */
    if (!view3d && !view3dLoading) throw run;
    if (!await perfUntil(run, () => view3d, 60000)) throw run;
    run.view = view3d;
    $id("perf-stop").focus(); /* the view took it when it opened */
    if (!await perfUntil(run, () => run.view.overlay, 60000)) throw run;
    const complete = await perfLoad(run, ui);
    const { frames, late } = await perfMeasure(run, ui);
    perfResults.push({ text: perfOptions(), result: perfResult(frames), partial: !complete || late });
    done = true;
  } catch (err) {
    if (err !== run) navMessage(tr("No se pudo completar la prueba de rendimiento: {message}", { message: err.message }));
    else if (run.stopped && run.stopped !== "user") navMessage(run.stopped);
  } finally {
    document.removeEventListener("visibilitychange", perfHidden);
    perfRun = null;
    ui.run.hidden = true;
    releaseFocus();
    /* As it was: the test moves nothing of the user's */
    if (view3d && view3d === run.view) {
      view3d.gl.stop();
      if (opened) leaveView3d();
      else view3dAim(was.look, was.camera);
    } else if (opened && view3dLoading) leaveView3d();
  }
  if (done) openPerfResults();
}

/* One turn, waiting at each stop for all of it. False if something never came */
async function perfLoad(run, ui) {
  const { gl, loads, buildings } = run.view, end = performance.now() + PERF.load;
  let complete = true;
  view3dAim(0, perfStop(0));
  for (let k = 0; k <= PERF_LAP; k++) {
    ui.text.textContent = tr("Prueba de rendimiento: descargando la zona ({n} de {total})…", { n: k + 1, total: PERF_LAP + 1 });
    if (k) gl.easeTo({ ...perfStop(k), duration: PERF.settle, easing: v => v, essential: true });
    const from = performance.now();
    complete = await perfUntil(run, () => performance.now() - from >= PERF.settle && !gl.isMoving() && !loads.open && !loads.pending.size && gl.loaded(), Math.max(0, end - from)) && complete;
  }
  return complete && !buildings.failed.size;
}

/* Whether a request has been on its way for too long, asked once per frame. One by one and not
   «something is pending»: on the move MapLibre reads again tiles that it has, some in every
   frame, and there is always something. Each takes a few frames, seconds on a slow machine */
function perfLate(since, pending, now) {
  for (const key of since.keys()) if (!pending.has(key)) since.delete(key);
  let late = false;
  for (const key of pending.keys()) {
    const s = since.get(key) || { at: now, frames: 0 };
    since.set(key, s);
    late ||= ++s.frames > PERF.lateFrames && now - s.at > PERF.lateMs;
  }
  return late;
}

/* The journey: the time of each frame, and whether something was being downloaded */
function perfMeasure(run, ui) {
  const { gl, loads } = run.view, leg = PERF.seconds * 1000 / PERF.legs;
  return new Promise((resolve, reject) => {
    const frames = [], since = new Map();
    let late = false, start = 0, last = 0, k = 0, told = -1;
    const tick = now => {
      try {
        perfCheck(run);
      } catch (err) {
        reject(err);
        return;
      }
      if (!start) start = now;
      else frames.push(now - last);
      if (perfLate(since, loads.pending, now)) late = true;
      last = now;
      const t = now - start, left = Math.ceil(PERF.seconds - t / 1000);
      if (left <= 0) { resolve({ frames, late }); return; }
      if (t >= k * leg) {
        k = Math.floor(t / leg) + 1; /* on a very slow machine a leg may be skipped: the clock rules */
        gl.easeTo({ ...perfStop(k), duration: Math.max(1, k * leg - t), easing: v => v, essential: true });
      }
      if (left !== told) ui.text.textContent = tr("Prueba de rendimiento: quedan {n} s", { n: told = left });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/* What was on, to tell one run from another */
function perfOptions() {
  const source = buildingSourceById(buildingSource), colour = view3dBuildingsColour(source), ui = view3dUi;
  const size = view3d.gl.getCanvas();
  return [
    source ? tr("Edificios: {name}", { name: source.label }) : tr("Sin edificios"),
    colour && colour.label,
    view3dRoofsOn(source) && tr("tejados con foto"),
    tr("relieve ×{n}", { n: view3dExaggeration }),
    tr("cielo: {name}", { name: ui.sky.selectedOptions[0].textContent }),
    ...view3dBases().map(b => b.name),
    `${size.width} × ${size.height} px`
  ].filter(Boolean).join(" · ");
}

function openPerfResults() {
  const ui = perfUi(), cell = (row, text, tag = "td") => row.appendChild(document.createElement(tag)).textContent = text;
  ui.body.replaceChildren(...perfResults.map(({ text, result, partial }, i) => {
    const row = document.createElement("tr"), mean = framesText(result.ms), slow = framesText(result.slow);
    cell(row, i + 1, "th");
    cell(row, mean.fps);
    cell(row, mean.ms);
    cell(row, slow.fps);
    cell(row, text + (partial ? " · " + tr("parte de la zona no estaba descargada: repite la prueba") : ""));
    return row;
  }));
  ui.dialog.hidden = false;
  fitInViewport(ui.box);
  focusDialog(ui.box);
  ui.body.lastElementChild.scrollIntoView({ block: "nearest" });
}
