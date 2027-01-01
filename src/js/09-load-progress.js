/* ================= Progress of what the view is loading (09-load-progress.js) =================
   A thin light-green line along the top of the viewer: requests answered out of all
   those the view needs to be complete, asked for by the user because aerial photos or
   the buildings of the Cadastre take a while and nothing said so. When it takes long,
   a label adds the count and an estimate of the time left.

   What counts: the tiles of every tile layer of the 2D map (base maps and map
   services) and, in the 3D view, its base maps, the terrain, and the buildings (tiles
   of OpenStreetMap or blocks of the Cadastre). Each view has its own count and the
   line shows that of the one in sight.

   It goes before 10-map.js: the hook on `L.TileLayer` has to be there when the first
   layer is made. The pure part is tested in tests/loadprogress.js. No DOM at load time. */

/* loads:pure begin */
const LOAD_SHOW_MS = 300;     /* what comes sooner (from the cache) shows nothing */
const LOAD_SETTLE_MS = 400;   /* with nothing pending for this long, it is complete: tiles ask for more tiles */
const LOAD_LABEL_MS = 2000;   /* and only what takes this long deserves a text */
const LOAD_RECENT = 10;       /* the pace is that of the last answers: the first ones often come from the cache */

/* `pending`: what has been asked for (any key) and its kind. `kinds`: how many of each
   kind have been answered and, in `times`, when it began to be asked for and when the
   last ones came. `floor`: how far the
   line has got, so that it does not go backwards. `seen`: it has been shown.  */
const loadsNew = () => ({ pending: new Map(), kinds: new Map(), open: false, seen: false, start: 0, last: 0, floor: 0 });

function loadStart(l, key, kind, now) {
  if (l.pending.has(key)) return;
  if (!l.open) Object.assign(l, { open: true, seen: false, start: now, floor: 0, kinds: new Map() });
  if (!l.kinds.has(kind)) l.kinds.set(kind, { done: 0, times: [now] });
  l.pending.set(key, kind);
  l.last = now;
}

/* `counted` false: it is no longer wanted (the camera moved on), so it leaves the total */
function loadEnd(l, key, now, counted = true) {
  const kind = l.pending.get(key);
  if (kind === undefined) return;
  l.pending.delete(key);
  if (counted) {
    const k = l.kinds.get(kind);
    k.done++;
    k.times.push(now);
    if (k.times.length > LOAD_RECENT + 1) k.times.shift();
  }
  l.last = now;
}

/* The pending ones of a kind are exactly `keys`: starts the new ones and ends the rest */
function loadSync(l, kind, keys, answered, now) {
  for (const [key, k] of [...l.pending]) if (k === kind && !keys.includes(key)) loadEnd(l, key, now, answered(key));
  for (const key of keys) loadStart(l, key, kind, now);
}

/* Seconds left, or null if there is no telling yet. By kind, because a block of the
   Cadastre takes fifty times as long as a tile: the slowest one decides       */
function loadLeft(l, now) {
  let left = 0;
  for (const [kind, { done, times }] of l.kinds) {
    const n = [...l.pending.values()].filter(k => k === kind).length;
    if (!n) continue;
    if (!done) return null;
    left = Math.max(left, n * (now - times[0]) / (times.length - 1) / 1000);
  }
  return left;
}

/* What there is to show: null, or the count, the fraction (it does not go backwards
   until the view moves) and the seconds left                               */
function loadState(l, now) {
  if (!l.open) return null;
  const done = [...l.kinds.values()].reduce((n, k) => n + k.done, 0), total = done + l.pending.size;
  if (!l.pending.size && now - l.last >= LOAD_SETTLE_MS) { l.open = false; return null; }
  /* All in before its time to be shown: it would come up full, for the wait of LOAD_SETTLE_MS */
  if (!l.seen && (now - l.start < LOAD_SHOW_MS || !l.pending.size)) return { shown: false };
  l.seen = true;
  l.floor = Math.max(l.floor, total ? done / total : 0);
  return { shown: true, done, total, ratio: l.floor, left: loadLeft(l, now), long: now - l.start >= LOAD_LABEL_MS };
}

/* A time that does not dance: to the second up to 10, then by fives, then minutes */
function loadLeftText(seconds) {
  if (seconds === null || seconds < 1) return "";
  if (seconds > 90) return tr("quedan unos {n} min", { n: Math.round(seconds / 60) });
  const s = seconds < 10 ? Math.ceil(seconds) : Math.round(seconds / 5) * 5;
  return tr("quedan unos {n} s", { n: s });
}
/* loads:pure end */

const LOAD_TICK_MS = 150;
const LOAD_LABEL_TOP = 9;
const loads2d = loadsNew();
let loadTimer = 0, loadUi = null;

/* Something was asked for or answered: `f` gets the time, and the line starts to be painted */
function loadNote(f) {
  f(performance.now());
  if (!loadTimer) loadTimer = setTimeout(loadTick, 0);
}
const loadStarted = (l, key, kind) => loadNote(now => loadStart(l, key, kind, now));
const loadEnded = (l, key, counted) => loadNote(now => loadEnd(l, key, now, counted));

/* The tiles of Leaflet. `tileunload` and `tileabort` are of a tile that is taken away:
   if it had not come yet, it is not wanted any more                         */
L.TileLayer.addInitHook(function () {
  this.on({
    tileloadstart: e => loadStarted(loads2d, e.tile, "tile"),
    tileload: e => loadEnded(loads2d, e.tile),
    tileerror: e => loadEnded(loads2d, e.tile),
    tileunload: e => loadEnded(loads2d, e.tile, false),
    tileabort: e => loadEnded(loads2d, e.tile, false)
  });
});

/* The 3D view (72-view3d.js) has just made its map. Its own geometries are also cut
   into tiles, but nobody is asked for them; the terrain and its shading ask for the
   same tile, which is requested once (77-view3d-dem.js).                     */
function loadWatch3d(gl, l) {
  const kind = id => (id === "dem" || id === "shade" ? "dem" : id);
  const key = e => { const c = e.tile.tileID.canonical; return `${kind(e.sourceId)}/${c.z}/${c.x}/${c.y}`; };
  const mine = e => e.tile && e.sourceId && gl.getSource(e.sourceId)?.type !== "geojson";
  gl.on("dataloading", e => { if (mine(e)) loadStarted(l, key(e), kind(e.sourceId)); });
  gl.on("data", e => { if (mine(e) && e.tile.state !== "loading") loadEnded(l, key(e)); });
  gl.on("error", e => { if (mine(e)) loadEnded(l, key(e)); });
  gl.on("dataabort", e => { if (mine(e)) loadEnded(l, key(e), false); });
  gl.on("movestart", () => { l.floor = 0; });
}

function loadTick() {
  loadTimer = 0;
  if (view3d) {
    /* A tile that is not there (404) says nothing: the map itself knows when all are in */
    const { loads } = view3d, now = performance.now();
    if (loads.pending.size && view3d.gl.areTilesLoaded()) {
      for (const [k, kind] of [...loads.pending]) if (kind !== LOAD_BLOCKS && kind !== LOAD_ROOFS) loadEnd(loads, k, now);
    }
  }
  const state = loadState(view3d ? view3d.loads : loads2d, performance.now());
  loadPaint(state && state.shown ? state : null);
  if (state) loadTimer = setTimeout(loadTick, LOAD_TICK_MS);
}
const LOAD_BLOCKS = "blocks"; /* the Cadastre's (80-view3d-buildings.js): they are not MapLibre's */
const LOAD_ROOFS = "roofs";   /* nor are the photographs of the roofs (83-view3d-roofs.js) */

function loadPaint(state) {
  if (!loadUi) {
    const box = document.getElementById("load-bar");
    loadUi = { box, fill: box.firstElementChild, label: box.lastElementChild };
  }
  const { box, fill, label } = loadUi;
  box.hidden = !state;
  if (!state) { fill.style.width = "0"; label.textContent = ""; return; }
  const m = map.getContainer();
  Object.assign(box.style, { left: m.offsetLeft + "px", top: m.offsetTop + "px", width: m.offsetWidth + "px" });
  const bar = view3d && document.getElementById("map3d-bar"); /* the label goes under the bar of the 3D view */
  label.style.top = (bar ? bar.offsetTop + bar.offsetHeight + 6 : LOAD_LABEL_TOP) + "px";
  const percent = Math.round(state.ratio * 100);
  fill.style.width = percent + "%";
  box.setAttribute("aria-valuenow", percent);
  const count = tr("Cargando la vista: {done} de {total}", { done: state.done, total: state.total });
  const left = loadLeftText(state.left);
  label.textContent = state.long && state.done < state.total ? count + (left && " · " + left) : "";
}
