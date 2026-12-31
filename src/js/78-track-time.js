/* ================= Tracks in time (GPX, and <gx:Track> of a KML) =================
   A track keeps the hour of each of its points (`properties.coordTimes`:
   36-gpx-import.js, 20-kml-geom.js). The ⏱ button of its row opens a bar that plays it: only the
   part already travelled is drawn, with a dot at the current position, or a
   TRAIL (the last seconds or minutes, as plots that fade with age). Several
   tracks share one clock.

   Nothing here is saved and no geometry is touched: while the clock is running
   the original line is simply not painted (an own `_updatePath` on that layer)
   and a canvas of ours paints the part that applies. At the end, or with the
   bar closed, Leaflet paints the whole line again, as always.

   See .claude/rules/track-time.md.                                         */

/* ===== Track time: pure part ===== */

const TRACK_SPEEDS = [0.5, 1, 2, 5, 10, 60, 300]; /* 1 = real time */
const TRACK_TRAILS = [0, 30, 60, 120, 300, 600, 1800, 3600]; /* seconds; 0 = the whole path so far */
/* An hour as KML and GPX write it (a year, a month or a day are valid in KML) */
const TRACK_ISO_RE = /^\d{4}(-\d\d(-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?)?)?$/;
const TRACK_PLOT_GAP_PX = 5;   /* plots closer than this would melt into a line */
const TRACK_PLOTS_MAX = 1500;  /* per track, in the busiest stretch of its trail */
const TRACK_FRAME_MS_MAX = 1000; /* a longer gap is a sleeping tab, not time that was seen */

/* One list of times per line of the track, or null if they do not match its
   points: a GeoJSON from outside can say anything in `coordTimes`.         */
function trackTimeLists(coordTimes, rings) {
  if (!Array.isArray(coordTimes) || !rings.length) return null;
  const lists = coordTimes.some(Array.isArray) ? coordTimes : [coordTimes];
  return lists.length === rings.length && lists.every((l, i) => Array.isArray(l) && l.length === rings[i].length) ? lists : null;
}

/* Which entries of `v` belong to its longest non-decreasing run (as a
   subsequence). A receiver that jumps (one point a year ahead, a clock put
   right midway) loses those points' hours, not everything after them.      */
function longestNonDecreasing(v) {
  const n = v.length, keep = new Uint8Array(n);
  let sorted = true;
  for (let i = 1; i < n && sorted; i++) sorted = v[i] >= v[i - 1];
  if (sorted) return keep.fill(1);
  const tails = new Int32Array(n), prev = new Int32Array(n);
  let len = 0;
  for (let i = 0; i < n; i++) {
    let lo = 0, hi = len;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[tails[m]] <= v[i]) lo = m + 1; else hi = m; }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
    if (lo === len) len++;
  }
  for (let i = tails[len - 1]; i >= 0; i = prev[i]) keep[i] = 1;
  return keep;
}

/* Lines and times → what the clock needs, or null if there is nothing to play.
   `t` never decreases; x, y are Web Mercator at zoom 0 (what map.project gives);
   `first` marks where a line starts, which is not joined to the one before.
   A point with no hour takes one between its neighbours', by distance.     */
function buildTrackTimeline(rings, coordTimes) {
  const lists = trackTimeLists(coordTimes, rings);
  if (!lists) return null;
  const segs = rings.map((ring, i) => {
    const t = Float64Array.from(lists[i], trackMs);
    return { ring, t, at: t.find(Number.isFinite) };
  }).filter(s => s.ring.length);
  /* A line with no hour at all goes with the one before it in the file */
  let last = segs.map(s => s.at).find(Number.isFinite);
  if (last === undefined) return null;
  for (const s of segs) { if (s.at === undefined) s.at = last; last = s.at; }
  segs.sort((a, b) => a.at - b.at);

  const n = segs.reduce((k, s) => k + s.ring.length, 0);
  const t = new Float64Array(n), x = new Float64Array(n), y = new Float64Array(n), first = new Uint8Array(n);
  let k = 0;
  for (const s of segs) {
    first[k] = 1;
    s.ring.forEach((p, i) => {
      const sin = Math.sin(Math.max(-85.0511287798, Math.min(85.0511287798, p.lat)) * Math.PI / 180);
      x[k] = (p.lng + 180) / 360 * 256;
      y[k] = 128 - Math.log((1 + sin) / (1 - sin)) * 64 / Math.PI;
      t[k++] = s.t[i];
    });
  }
  const known = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(t[i])) known.push(i);
  const keep = longestNonDecreasing(Float64Array.from(known, i => t[i]));
  known.forEach((i, j) => { if (!keep[j]) t[i] = NaN; });

  let before = t.find(Number.isFinite); /* the hour of the last known point */
  for (let a = 0; a < n;) {
    if (Number.isFinite(t[a])) { before = t[a++]; continue; }
    let b = a; /* [a, b): points of one line with no hour */
    while (b < n && !Number.isFinite(t[b]) && (b === a || !first[b])) b++;
    const inside = !first[a], after = b < n && !first[b] ? t[b] : NaN;
    if (inside && Number.isFinite(after)) {
      const d = [];
      let sum = 0;
      for (let i = a; i <= b; i++) d.push(sum += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]));
      for (let i = a; i < b; i++) t[i] = before + (after - before) * (sum ? d[i - a] / sum : 0);
    } else {
      t.fill(Number.isFinite(after) ? after : before, a, b);
    }
    a = b;
  }
  return t[n - 1] > t[0] ? { n, t, x, y, first, start: t[0], end: t[n - 1] } : null;
}

/* The last point reached at `time`, -1 before the start */
function trackIndexAt(tl, time) {
  let lo = 0, hi = tl.n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tl.t[m] <= time) lo = m + 1; else hi = m; }
  return lo - 1;
}

/* Where it is at `time` (between two points, in proportion), or null before the
   start. Between two lines it waits at the end of the first one.           */
function trackPositionAt(tl, time) {
  const i = trackIndexAt(tl, time);
  if (i < 0) return null;
  if (i === tl.n - 1 || tl.first[i + 1]) return { i, x: tl.x[i], y: tl.y[i] };
  const f = (time - tl.t[i]) / (tl.t[i + 1] - tl.t[i]);
  return { i, x: tl.x[i] + (tl.x[i + 1] - tl.x[i]) * f, y: tl.y[i] + (tl.y[i + 1] - tl.y[i]) * f };
}

/* Which points of the track have a plot in a trail of `span` ms at this zoom:
   one every few pixels of the way, counted from the START of the track. They
   depend on nothing that changes while it plays: choosing them by what the trail
   holds at each moment made dozens of plots blink every time it got denser or
   sparser (a real ski track, with its lifts and stops). `scale`: pixels per
   unit, taken to the nearest whole zoom so that they hold while zooming.     */
function trackPlotPoints(tl, span, scale) {
  const zoom = Math.round(Math.log2(scale));
  if (tl.plots && tl.plots.zoom === zoom && tl.plots.span === span) return tl.plots.list;
  const gap = TRACK_PLOT_GAP_PX / 2 ** zoom;
  let list = [];
  for (let i = 0, last = 0; i < tl.n; i++) {
    if (!tl.first[i] && Math.hypot(tl.x[i] - tl.x[last], tl.y[i] - tl.y[last]) < gap) continue;
    list.push(i);
    last = i;
  }
  let most = 0;
  for (let k = 0, from = 0; k < list.length; k++) {
    while (tl.t[list[k]] - tl.t[list[from]] >= span) from++;
    most = Math.max(most, k - from + 1);
  }
  const every = Math.ceil(most / TRACK_PLOTS_MAX);
  if (every > 1) list = list.filter((_, k) => k % every === 0);
  tl.plots = { zoom, span, list };
  return list;
}

/* The plots of the trail at `time`: those of the last `span` ms, with their age
   (0 now, 1 the oldest)                                                     */
function trackTrailPlots(tl, time, span, scale) {
  const list = trackPlotPoints(tl, span, scale), out = [];
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tl.t[list[m]] <= time - span) lo = m + 1; else hi = m; }
  for (; lo < list.length && tl.t[list[lo]] <= time; lo++) out.push({ i: list[lo], age: (time - tl.t[list[lo]]) / span });
  return out;
}

/* The hours of a track after its points were edited: each point that is still
   there keeps its own, one that only moved too (as many points as before
   between two that did not change), and a new one has none (null).
   Points are {lat, lng}; the list editor rounds them, hence the tolerance. */
const TRACK_SAME_POINT_DEG = 2e-6;
const TRACK_MATCH_AHEAD = 1000;
function alignTrackTimes(oldPts, times, newPts) {
  const same = (a, b) => Math.abs(a.lat - b.lat) <= TRACK_SAME_POINT_DEG && Math.abs(a.lng - b.lng) <= TRACK_SAME_POINT_DEG;
  const n = oldPts.length, m = newPts.length, out = Array.from({ length: m }, () => null);
  let head = 0, tail = 0;
  while (head < n && head < m && same(oldPts[head], newPts[head])) { out[head] = times[head]; head++; }
  while (tail < n - head && tail < m - head && same(oldPts[n - 1 - tail], newPts[m - 1 - tail])) { out[m - 1 - tail] = times[n - 1 - tail]; tail++; }
  const oEnd = n - tail, mEnd = m - tail;
  let o0 = head, m0 = head; /* start of the stretch that is still unmatched */
  const close = (o, k) => { if (o - o0 === k - m0) for (let i = 0; i < k - m0; i++) out[m0 + i] = times[o0 + i]; };
  for (let k = head; k < mEnd; k++) {
    for (let o = o0; o < Math.min(oEnd, o0 + TRACK_MATCH_AHEAD); o++) {
      if (!same(oldPts[o], newPts[k])) continue;
      close(o, k);
      out[k] = times[o];
      o0 = o + 1; m0 = k + 1;
      break;
    }
  }
  close(oEnd, mEnd);
  return out;
}

/* ===== Track time: layers and drawing ===== */

/* A line drawn here is the layer itself; an imported one comes inside a group */
const trackPathOf = layer => (layer && typeof layer.getLayers === "function" ? layer.getLayers()[0] : layer);

/* The ⏱ of a row: made with the row, or when its line is given hours */
function trackTimeButton(li) {
  const b = document.createElement("button");
  b.className = "time-btn";
  b.textContent = "\u23F1\uFE0E";
  b.title = tr("Recorrer en el tiempo (con varios tracks seleccionados, todos a la vez)");
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", e => { e.preventDefault(); toggleTrackTime(li); });
  return b;
}

/* Does this layer get the ⏱ button? Cheap: it is asked for every row built */
function hasTrackTimes(layer) {
  const p = trackPathOf(layer);
  return p instanceof L.Polyline && !(p instanceof L.Polygon)
    && !!(p.feature && p.feature.properties && Array.isArray(p.feature.properties.coordTimes));
}

/* Before an edit changes the points of `path`: its hours follow them. A NEW
   Feature, never the same one modified (persistence-indexeddb.md).         */
function keepTrackTimes(path, newRings) {
  const props = path.feature && path.feature.properties;
  if (!props || !Array.isArray(props.coordTimes)) return;
  const { rings } = pathRings(path);
  const lists = trackTimeLists(props.coordTimes, rings);
  if (!lists) return;
  const points = newRings.map(r => r.map(p => (Array.isArray(p) ? { lat: p[0], lng: p[1] } : p)));
  const flat = alignTrackTimes(rings.flat(), lists.flat(), points.flat());
  let k = 0;
  putTrackTimes(path, lists, points.map(r => flat.slice(k, k += r.length)));
}
/* One list per line; nothing is written if they are the ones it had */
function putTrackTimes(path, was, lists) {
  if (JSON.stringify(was) !== JSON.stringify(lists)) setTrackTimes(path, lists.length === 1 ? lists[0] : lists);
}
function setTrackTimes(path, coordTimes) {
  const { feature } = path; /* a line drawn here has none */
  path.feature = { type: "Feature", ...feature, properties: { ...(feature && feature.properties), coordTimes } };
}

/* { items: [{ li, path, latlngs, times, tl }], t, start, end, playing, complete } while the bar is open */
let trackTime = null;
let trackSpeed = 1, trackTrail = 0; /* kept while the page is open */
let trackCanvas = null, trackFrame = null, trackFrameAt = 0;

const trackBar = $id("time-bar"), trackSlider = $id("time-slider");
const TRACK_SLIDER_MAX = 1000;

/* The original line is painted by Leaflet, or by nobody (our canvas shows the
   part that applies) and then it does not answer to the pointer either.   */
function trackHideOriginal(path, on) {
  if (on === Object.hasOwn(path, "_updatePath")) return;
  if (on) {
    path._updatePath = trackRequestDraw;
    path._containsPoint = () => false;
  } else {
    delete path._updatePath;
    delete path._containsPoint;
  }
  if (path._map) path.redraw();
}

function trackAddItem(li) {
  const path = trackPathOf(nodeLayer(li));
  const tl = hasTrackTimes(nodeLayer(li)) ? buildTrackTimeline(pathRings(path).rings, path.feature.properties.coordTimes) : null;
  if (!tl) return false;
  trackTime.items.push({ li, path, latlngs: path.getLatLngs(), times: path.feature.properties.coordTimes, tl });
  path.on("add remove", trackTouched);
  return true;
}
function trackDropItem(item) {
  trackTime.items.splice(trackTime.items.indexOf(item), 1);
  item.path.off("add remove", trackTouched);
  trackHideOriginal(item.path, false);
  trackMarkButton(item.li, false);
}
function trackMarkButton(li, on) {
  const b = li.querySelector(":scope > .node-row .time-btn");
  if (!b) return;
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
}

/* The tree may have changed under the bar: a track that is gone leaves it, and
   one that was edited is read again and shown whole. One switched off stays:
   it is just not drawn (a blink on the map also switches it off and on).  */
function trackSync() {
  let edited = false;
  for (const item of [...trackTime.items]) {
    const { li, path } = item;
    if (li.isConnected && trackPathOf(nodeLayer(li)) === path
        && path.getLatLngs() === item.latlngs && path.feature.properties.coordTimes === item.times) continue;
    trackDropItem(item);
    if (li.isConnected && trackAddItem(li)) { edited = true; trackMarkButton(li, true); }
  }
  if (!trackTime.items.length) { closeTrackTime(); return false; }
  trackRange();
  if (edited) trackShowAll();
  return true;
}
/* Called by scheduleSave (any change of the tree) and when a layer comes in or
   out of the map. Later, not now: the change may still be halfway.       */
let trackTouchedTimer = null;
function trackTouched() {
  if (!trackTime || trackTouchedTimer) return;
  trackTouchedTimer = setTimeout(() => { trackTouchedTimer = null; if (trackTime) trackDraw(); }, 0);
}

function trackRange() {
  const tls = trackTime.items.map(i => i.tl);
  trackTime.start = Math.min(...tls.map(x => x.start));
  trackTime.end = Math.max(...tls.map(x => x.end));
  if (trackTime.complete) trackTime.t = trackTime.end;
  trackTime.t = Math.max(trackTime.start, Math.min(trackTime.end, trackTime.t));
}

function trackRequestDraw() {
  if (!trackFrame && trackTime) trackFrame = requestAnimationFrame(trackTick);
}
function trackTick(now) {
  trackFrame = null;
  if (!trackTime) return;
  if (trackTime.playing) {
    trackTime.t += Math.max(0, Math.min(TRACK_FRAME_MS_MAX, now - trackFrameAt)) * trackSpeed;
    trackFrameAt = now;
    if (trackTime.t >= trackTime.end) { trackShowAll(); return; }
  }
  trackDraw();
  if (trackTime && trackTime.playing) trackRequestDraw();
}

/* World (zoom 0) → pixels of the container, whatever the zoom and the bearing:
   three points give the whole transform, without rounding to pixels.      */
function trackTransform() {
  const s = map.options.crs.scale(map.getZoom()) / 256, o = map.getPixelOrigin();
  const at = (x, y) => map.layerPointToContainerPoint(L.point(x, y));
  const p0 = at(0, 0), px = at(1000, 0), py = at(0, 1000);
  const a = (px.x - p0.x) / 1000 * s, b = (px.y - p0.y) / 1000 * s, c = (py.x - p0.x) / 1000 * s, d = (py.y - p0.y) / 1000 * s;
  const ex = p0.x - (a * o.x + c * o.y) / s, ey = p0.y - (b * o.x + d * o.y) / s;
  return { s, x: (x, y) => a * x + c * y + ex, y: (x, y) => b * x + d * y + ey };
}

function trackDraw() {
  if (!trackSync()) return;
  const T = trackTime;
  for (const { path } of T.items) trackHideOriginal(path, !T.complete);
  trackPaintBar();
  trackCanvas.hidden = T.complete;
  if (T.complete) return;
  const size = map.getSize(), dpr = window.devicePixelRatio || 1;
  const w = Math.round(size.x * dpr), h = Math.round(size.y * dpr);
  if (trackCanvas.width !== w || trackCanvas.height !== h) {
    trackCanvas.width = w; trackCanvas.height = h;
    trackCanvas.style.width = size.x + "px"; trackCanvas.style.height = size.y + "px";
  }
  const ctx = trackCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size.x, size.y);
  if (map._animatingZoom) return; /* Leaflet moves its panes with CSS meanwhile */
  const at = trackTransform();
  const shown = T.items.filter(i => map.hasLayer(i.path));
  for (const { path, tl } of shown) {
    const pos = trackPositionAt(tl, T.t);
    if (pos) (trackTrail ? trackDrawTrail : trackDrawPath)(ctx, at, tl, pos, path.options, T.t);
  }
  ctx.globalAlpha = 1;
  for (const { li, path, tl } of shown) { /* the positions, over every line */
    const pos = T.t <= tl.end ? trackPositionAt(tl, T.t) : null;
    if (pos) trackDrawPosition(ctx, at.x(pos.x, pos.y), at.y(pos.x, pos.y), path.options.color, T.items.length > 1 ? li._name : "");
  }
}

function trackDrawPath(ctx, at, tl, pos, style) {
  ctx.beginPath();
  let lx = 0, ly = 0;
  for (let i = 0; i <= pos.i; i++) {
    const x = at.x(tl.x[i], tl.y[i]), y = at.y(tl.x[i], tl.y[i]);
    if (tl.first[i]) ctx.moveTo(x, y);
    else if (Math.abs(x - lx) + Math.abs(y - ly) < 1 && i < pos.i) continue; /* nothing to see: 100,000 points on a screen */
    else ctx.lineTo(x, y);
    lx = x; ly = y;
  }
  ctx.lineTo(at.x(pos.x, pos.y), at.y(pos.x, pos.y));
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.weight || 3;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke();
}

function trackDrawTrail(ctx, at, tl, pos, style, time) {
  ctx.fillStyle = style.color;
  ctx.strokeStyle = "#fff"; /* on a detailed map a bare dot is lost among its symbols */
  ctx.lineWidth = 1;
  const size = map.getSize();
  for (const { i, age } of trackTrailPlots(tl, time, trackTrail * 1000, at.s)) {
    const x = at.x(tl.x[i], tl.y[i]), y = at.y(tl.x[i], tl.y[i]);
    if (x < -6 || y < -6 || x > size.x + 6 || y > size.y + 6) continue;
    ctx.globalAlpha = 1 - 0.8 * age;
    ctx.beginPath();
    ctx.arc(x, y, 4.5 - 2 * age, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
}

function trackDrawPosition(ctx, x, y, color, name) {
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  if (!name) return;
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.strokeText(name, x + 10, y - 8);
  ctx.fillStyle = "#222";
  ctx.fillText(name, x + 10, y - 8);
}

/* ===== Track time: the bar ===== */

function trackPaintBar() {
  const T = trackTime, set = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  const time = msgStamp(T.t);
  set($id("time-now"), "textContent", time);
  set($id("time-now"), "title", tr("Hora de este equipo. En UTC: {utc}", { utc: new Date(T.t).toISOString().slice(0, 19).replace("T", " ") }));
  set($id("time-name"), "textContent", T.items.length === 1 ? T.items[0].li._name : tr("{n} tracks a la vez", { n: T.items.length }));
  set($id("time-name"), "title", T.items.map(i => i.li._name).join("\n"));
  const v = String(Math.round((T.t - T.start) / (T.end - T.start) * TRACK_SLIDER_MAX));
  if (trackSlider.value !== v) trackSlider.value = v;
  const said = T.complete ? tr("Track completo") : time;
  if (trackSlider.getAttribute("aria-valuetext") !== said) trackSlider.setAttribute("aria-valuetext", said);
  const play = $id("time-play");
  if (play.dataset.mode !== (T.playing ? "pause" : "play")) {
    play.dataset.mode = T.playing ? "pause" : "play";
    play.title = T.playing ? tr("Pausa") : tr("Reproducir");
    play.setAttribute("aria-label", play.title);
  }
}

/* Every order of the bar ends in one of these three */
function trackGoTo(time) {
  trackTime.complete = time >= trackTime.end;
  trackTime.t = time;
  if (trackTime.complete) trackTime.playing = false;
  trackDraw();
}
function trackShowAll() { trackGoTo(trackTime.end); }
function trackPlay(on) {
  if (on && trackTime.complete) trackGoTo(trackTime.start);
  if (!trackTime) return;
  trackTime.playing = on;
  trackFrameAt = performance.now();
  trackDraw();
  if (on) trackRequestDraw();
}

/* Beside the map and not inside it: the map takes the arrow keys of whatever is
   within (70-view-controls.js), and the slider needs them. At the top, between
   the two columns of buttons: the bottom has the coordinates and the scale. */
function trackPlaceBar() {
  const r = map.getContainer().getBoundingClientRect();
  trackBar.style.left = r.left + r.width / 2 + "px";
  trackBar.style.top = r.top + 10 + "px";
  trackBar.style.maxWidth = r.width - 128 + "px";
  /* On a phone the open panel leaves a strip of map: no room for the bar */
  trackBar.style.visibility = r.width < TRACK_BAR_MAP_MIN ? "hidden" : "";
}

const TRACK_BAR_MAP_MIN = 300;
const TRACK_MAP_EVENTS = "move zoom viewreset resize rotate zoomanim zoomend";
function openTrackTime() {
  trackTime = { items: [], t: 0, start: 0, end: 0, playing: false, complete: true };
  trackCanvas = document.createElement("canvas");
  trackCanvas.className = "track-time-canvas";
  trackCanvas.hidden = true;
  map.getContainer().appendChild(trackCanvas);
  map.on(TRACK_MAP_EVENTS, trackMapMoved);
}
function trackMapMoved(e) {
  if (e.type === "resize") trackPlaceBar();
  if (!trackTime.complete) trackDraw();
}
function closeTrackTime() {
  if (!trackTime) return;
  for (const item of [...trackTime.items]) trackDropItem(item);
  trackTime = null;
  cancelAnimationFrame(trackFrame);
  trackFrame = null;
  map.off(TRACK_MAP_EVENTS, trackMapMoved);
  trackCanvas.remove();
  trackBar.hidden = true;
}

/* The rows a press on `li`'s ⏱ is about: itself, or every track of the
   selection it belongs to, folders included.                              */
async function trackTargets(li) {
  if (!selection.has(li) || selection.size < 2) return [li];
  const out = [];
  const walk = async row => {
    if (hasTrackTimes(nodeLayer(row))) out.push(row);
    await ensureMaterialized(row);
    for (const child of (nodeUl(row) || { children: [] }).children) if (isRow(child)) await walk(child);
  };
  for (const row of topLevelSelection()) await walk(row);
  return out;
}

/* ⏱: puts the track (or the selected ones) under the clock; if all of them were
   already there, takes them out. With the bar open it adds to what it has. */
async function toggleTrackTime(li) {
  const rows = await trackTargets(li);
  const has = row => !!trackTime && trackTime.items.some(i => i.li === row);
  if (rows.every(has)) {
    for (const item of trackTime.items.filter(i => rows.includes(i.li))) trackDropItem(item);
    trackDraw();
    return;
  }
  if (!trackTime) openTrackTime();
  const bad = [];
  for (const row of rows.filter(r => !has(r))) {
    if (!trackAddItem(row)) { bad.push(row._name); continue; }
    trackMarkButton(row, true);
    const chk = nodeCheckbox(row);
    if (chk && !chk.checked) { chk.checked = true; chk.dispatchEvent(new Event("change")); } /* asked to see it */
  }
  if (bad.length) {
    navMessage(tr("Sin horas suficientes en sus puntos para recorrerlo en el tiempo: {names}.",
      { names: bad.slice(0, 3).join(", ") + (bad.length > 3 ? "…" : "") }));
  }
  if (!trackSync()) return;
  trackBar.hidden = false;
  trackPlaceBar();
  trackDraw();
}

/* The 3D view shows the whole tracks and covers the bar */
function trackTimeIn3d(on) {
  if (!trackTime) return;
  if (on) trackPlay(false);
  if (trackTime) trackBar.hidden = on;
}
/* Its points are about to be edited on the map: they have to be seen */
function trackTimeEditing(li) {
  if (trackTime && !trackTime.complete && trackTime.items.some(i => i.li === li)) trackShowAll();
}

{
  const trailName = s => (!s ? tr("Todo el recorrido") : s < 60 ? s + " s" : s < 3600 ? s / 60 + " min" : s / 3600 + " h");
  const speed = $id("time-speed"), trail = $id("time-trail");
  for (const s of TRACK_SPEEDS) speed.add(new Option("×" + s.toLocaleString(uiLang), s));
  for (const s of TRACK_TRAILS) trail.add(new Option(trailName(s), s));
  speed.value = trackSpeed;
  trail.value = trackTrail;
  speed.addEventListener("change", () => { trackSpeed = Number(speed.value); });
  trail.addEventListener("change", () => { trackTrail = Number(trail.value); if (trackTime) trackDraw(); });
  $id("time-start").addEventListener("click", () => trackGoTo(trackTime.start));
  $id("time-play").addEventListener("click", () => trackPlay(!trackTime.playing));
  $id("time-stop").addEventListener("click", () => { trackTime.playing = false; trackGoTo(trackTime.start); });
  $id("time-end").addEventListener("click", trackShowAll);
  $id("time-close").addEventListener("click", () => { closeTrackTime(); map.getContainer().focus({ preventScroll: true }); });
  trackSlider.max = TRACK_SLIDER_MAX;
  trackSlider.addEventListener("input", () =>
    trackGoTo(trackTime.start + (trackTime.end - trackTime.start) * trackSlider.value / TRACK_SLIDER_MAX));
}
