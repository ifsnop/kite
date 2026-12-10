/* ===== PREDICT screening: the node, its layer and the two panels (runtime) =====

   The pure core is `73-screening.js` (parser, coverage, rings). This file puts
   it on the map: a `screening` node whose file is kept as a Blob in the
   `rasters` store (like a COG, see 64-cog.js), a Leaflet polygon that redraws
   when the flight level or the cone change, and the two floating panels (the
   horizon by azimuth and the sight line along one azimuth). Rules and
   decisions: .claude/rules/screening.md.

   Names start with `scr`/`SCR_` like the core (the static check refuses a name
   declared twice).                                                          */

const SCR_FL_DEFAULT = 125;       /* what a new coverage shows (requested)      */
const SCR_FL_MAX = 1000;          /* ... but even the field has a bound         */
const SCR_CONE_MAX = 89;          /* half-angle from the vertical               */
const SCR_DIST_DEFAULT = 100 * SCR_NM;
const SCR_DIST_MAX = 2000 * SCR_NM;
const SCR_ID_RE = /^[0-9a-f]{32}$/;
const SCR_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SCR_QUOTA_MARGIN = 0.95;
const SCR_RANGE_MAX = 250 * SCR_NM; /* the largest range a coverage takes (and the default) */
const SCR_LEVELS_MAX = 40;          /* levels drawn at once in steps mode        */
const SCR_STEP_DEFAULT = 25;
const SCR_MODES = ["both", "stroke", "fill", "none"];
const SCR_STYLE_DEFAULT = { mode: "both", color: "#2e7d32", fillColor: "#2e7d32", weight: 2, strokeOpacity: 1, fillOpacity: 0.25 };

/* The editable state of a coverage, from what was saved or dropped. It is
   foreign input (IndexedDB, a pasted tree): a bad id drops the node, a bad
   value falls back to its default. PURE.                                   */
function scrValidState(n) {
  if (!n || typeof n.rasterId !== "string" || !SCR_ID_RE.test(n.rasterId)) return null;
  const num = (v, lo, hi, dflt) => (Number.isFinite(v) && v >= lo && v <= hi ? v : dflt);
  const lvl = v => Number.isInteger(v) && v >= 0 && v <= SCR_FL_MAX;
  const fl = lvl(n.fl) ? n.fl : SCR_FL_DEFAULT;
  const flSteps = n.flSteps === true;
  const flEnd = lvl(n.flEnd) && n.flEnd >= fl ? n.flEnd : fl;
  return {
    rasterId: n.rasterId,
    fl, flSteps, flEnd: flSteps ? flEnd : fl,
    flStep: Number.isInteger(n.flStep) && n.flStep >= 1 && n.flStep <= SCR_FL_MAX ? n.flStep : SCR_STEP_DEFAULT,
    cone: num(n.cone, 0, SCR_CONE_MAX, 0),
    /* slant metres, never 0: the most the field takes unless the file has less */
    range: Number.isFinite(n.range) && n.range > 0 && n.range <= SCR_RANGE_MAX ? n.range : SCR_RANGE_MAX,
    az: num(n.az, 0, 360, 0) % 360,
    dist: num(n.dist, 0, SCR_DIST_MAX, SCR_DIST_DEFAULT),
    mode: SCR_MODES.includes(n.mode) ? n.mode : SCR_STYLE_DEFAULT.mode,
    color: SCR_HEX_RE.test(n.color) ? n.color : SCR_STYLE_DEFAULT.color,
    fillColor: SCR_HEX_RE.test(n.fillColor) ? n.fillColor : SCR_STYLE_DEFAULT.fillColor,
    strokeOpacity: num(n.strokeOpacity, 0, 1, SCR_STYLE_DEFAULT.strokeOpacity),
    weight: num(n.weight, 0.5, 10, SCR_STYLE_DEFAULT.weight),
    fillOpacity: num(n.fillOpacity, 0, 1, SCR_STYLE_DEFAULT.fillOpacity)
  };
}

/* Leaflet path options of a coverage: `color`/`strokeOpacity` are the outline,
   `mode` is the «Estilo» of a polygon (outline and fill, only one, none).  */
const scrPathOptions = st => ({
  color: st.color, weight: st.weight, opacity: st.strokeOpacity, fillColor: st.fillColor,
  fillOpacity: st.fillOpacity, stroke: st.mode === "both" || st.mode === "stroke",
  fill: st.mode === "both" || st.mode === "fill"
});

/* The range a coverage uses (slant metres): the one the user set, never
   beyond what the file has profiles for.                                    */
const scrRangeOf = (st, M) => Math.min(st.range, M.rangeM);

/* The flight levels a coverage shows: one, or from the first to the last
   by the step (at most SCR_LEVELS_MAX). PURE.                              */
function scrLevels(st) {
  if (!st.flSteps) return [st.fl];
  const out = [];
  for (let fl = st.fl; fl <= st.flEnd && out.length < SCR_LEVELS_MAX; fl += st.flStep) out.push(fl);
  return out;
}
/* «FL125» or «FL100–FL250» */
const scrLevelsLabel = st => (st.flSteps && st.flEnd > st.fl ? `FL${st.fl}–FL${st.flEnd}` : `FL${st.fl}`);

/* ---------- The model of a file, once per session and id ---------- */
const scrModels = new Map();
/* The same models once read, for the code that cannot wait (the attributes tab) */
const scrModelsReady = new Map();
function scrModelFor(id) {
  let p = scrModels.get(id);
  if (!p) {
    p = (async () => {
      const rec = await dbGetRaster(id);
      if (!rec || !rec.blob) throw new Error(tr("el archivo ya no está en el almacenamiento del navegador"));
      const M = scrPrepare(parseScreening(await rec.blob.text()));
      scrModelsReady.set(id, M);
      return M;
    })();
    p.catch(() => scrModels.delete(id));
    scrModels.set(id, p);
  }
  return p;
}

/* ---------- The layer ----------
   A group with one polygon per flight level (each holding all the rings of
   its level: the canvas fills with the even-odd rule, so the holes come out
   right). The highest level goes first, so the lower ones are drawn over it
   and the nested coverages read like contours. It starts EMPTY: the model is
   read from the store when the layer reaches the map, and again whenever the
   levels, the cone or the range change; a change of colours or opacities only
   restyles (`_key` is what the rings depend on). `_st` is shared with the tree
   row (`li._screening`), so the dialog edits one object.                    */
const ScreeningLayer = L.FeatureGroup.extend({
  initialize(st) {
    L.FeatureGroup.prototype.initialize.call(this, []);
    this._st = st;
    this._seq = 0;
    this._box = null;
    this._key = null;
  },
  onAdd(map) {
    L.FeatureGroup.prototype.onAdd.call(this, map);
    this.refresh();
  },
  /* An empty level has no polygon: the box of its range still lets the
     magnifier and «Ir al nodo» find the radar.                          */
  getBounds() {
    const b = L.FeatureGroup.prototype.getBounds.call(this);
    return b.isValid() || !this._box ? b : this._box;
  },
  refresh: async function () {
    if (!this._map) return;
    const seq = ++this._seq, st = this._st;
    let M;
    try {
      M = await scrModelFor(st.rasterId);
    } catch (err) {
      if (seq === this._seq && !this._warned) {
        this._warned = true;
        navMessage(tr("No se pudo leer la cobertura «{name}»: {message}",
          { name: this._name || tr("Cobertura"), message: err.message }), { sticky: true });
      }
      return;
    }
    if (seq !== this._seq || !this._map) return;
    const levels = scrLevels(st), rangeM = scrRangeOf(st, M);
    const key = `${levels.join(",")}|${st.cone}|${rangeM}`;
    this._box = scrRangeBox(M);
    if (key !== this._key) {
      const polys = [];
      for (let i = levels.length - 1; i >= 0; i--) {
        const rings = scrRingsLatLng(scrRings(scrCoverage(M, scrLevelMetres(levels[i]), { coneDeg: st.cone, rangeM })), M);
        if (rings.length) polys.push(L.polygon(rings, scrPathOptions(st)));
        if (levels.length > 1) {
          await new Promise(r => setTimeout(r));  /* let a typed value or a slider move on */
          if (seq !== this._seq || !this._map) return;
        }
      }
      this.clearLayers();
      for (const poly of polys) this.addLayer(poly);
      this._key = key;
    }
    this.setStyle(scrPathOptions(st));
    scrAfterRefresh(this, M);
  },
  /* A style or a level changed: redraw from the shared state */
  update() { this.refresh(); }
});

/* The square that holds the range circle of the radar (for the magnifier) */
function scrRangeBox(M) {
  const dLat = M.rangeM / 111320;
  const dLon = dLat / Math.max(0.01, Math.cos(M.lat * Math.PI / 180));
  return L.latLngBounds([M.lat - dLat, M.lon - dLon], [M.lat + dLat, M.lon + dLon]);
}

/* ---------- The record and the node ---------- */

/* A `screening` record from what was saved (or null if it is not valid) */
function buildScreeningRecord(n) {
  const st = scrValidState(n);
  if (!st) return null;
  const layer = new ScreeningLayer(st);
  layer._name = String(n.name || tr("Cobertura"));
  if (n.checked) layer.addTo(rootGroup);
  return { t: "screening", name: layer._name, checked: !!n.checked, st, _layer: layer };
}

/* The serialized form of a node or of a pending record */
const scrSerialize = st => ({ rasterId: st.rasterId, fl: st.fl, flEnd: st.flEnd, flStep: st.flStep, flSteps: st.flSteps,
  cone: st.cone, range: st.range, az: st.az, dist: st.dist, mode: st.mode,
  color: st.color, fillColor: st.fillColor, strokeOpacity: st.strokeOpacity, weight: st.weight, fillOpacity: st.fillOpacity });

/* A .scr dropped on the panel: it is parsed BEFORE copying anything (a file
   that cannot be read uses no quota and leaves no node), then copied to the
   store and added as one more node, undoable.                              */
async function addScreeningNode(file, insertBefore, dropTargetUl) {
  try {
    return await addScreeningNodeSteps(file, insertBefore, dropTargetUl);
  } finally {
    progress.hide();
  }
}
async function addScreeningNodeSteps(file, insertBefore, dropTargetUl) {
  if (file.size > SCR_MAX_BYTES) {
    throw new Error(tr("pesa {size} y el tope es {max}", { size: fmtBytes(file.size), max: fmtBytes(SCR_MAX_BYTES) }));
  }
  progress.indet(tr("Comprobando {name}…", { name: file.name }));
  await yieldFrame();
  const M = scrPrepare(parseScreening(await file.text()));
  if (navigator.storage && navigator.storage.estimate) {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    if (quota && usage + file.size > quota * SCR_QUOTA_MARGIN) {
      throw new Error(tr("no cabe en el almacenamiento del navegador (ocupa {size}; quedan unos {left})",
        { size: fmtBytes(file.size), left: fmtBytes(Math.max(0, quota * SCR_QUOTA_MARGIN - usage)) }));
    }
  }
  progress.indet(tr("Guardando {name} en el navegador…", { name: file.name }));
  await yieldFrame();
  const id = newStoreId();
  try {
    await dbPutRaster(id, { blob: file, name: file.name, size: file.size });
  } catch (err) {
    const full = err && err.name === "QuotaExceededError";
    throw new Error(full ? tr("no cabe en el almacenamiento del navegador")
      : tr("no se pudo guardar en el navegador ({reason})", { reason: err && err.message || err }));
  }
  scrModels.set(id, Promise.resolve(M));
  scrModelsReady.set(id, M);

  pushUndo(tr("añadir cobertura de radar"));
  const ul = dropTargetUl || ensureRootUl();
  const before = new Set(ul.children);
  const stem = file.name.replace(/\.[^.]*$/, "");
  const rec = buildScreeningRecord({ name: tr("Cobertura {site}", { site: M.site || stem }), checked: true, rasterId: id });
  await materializeRecords([rec], ul);
  const li = rec._li;
  if (insertBefore && insertBefore.parentElement === ul && !before.has(li)) ul.insertBefore(li, insertBefore);
  refreshAncestorChecks(li);

  const txt = tr("«{name}»: radar {site}, {az} azimuts, alcance {range}, antena a {alt}; se muestra {fl}. Guardada en el navegador ({size}).",
    { name: file.name, site: M.site || "?", az: M.count, range: fmtUnitDist(M.rangeM, measureUnit),
      alt: fmtHeight(M.hA, altitudeUnit), fl: scrLevelsLabel(rec.st), size: fmtBytes(file.size) });
  if (M.warnings.length) navMessage(tr("{txt} Atención: {notes}.", { txt, notes: M.warnings.join("; ") }), { sticky: true });
  else navMessage(txt, { tone: "info" });
  return li;
}

/* What the file says about the radar, as the rows of the «Atributos» tab
   (the same table as any layer's card), in the units of Propiedades. The model
   is read from the store if it is not in memory yet: until then, a note.    */
function scrInfoProps(li) {
  const M = scrModelsReady.get(li._screening.rasterId);
  if (!M) return { [tr("Nombre")]: li._name, [tr("Estado")]: tr("leyendo el archivo…") };
  return {
    [tr("Nombre")]: li._name,
    [tr("Radar")]: M.site || "?",
    [tr("Latitud")]: formatCoord(M.lat, true, coordFormat),
    [tr("Longitud")]: formatCoord(M.lon, false, coordFormat),
    [tr("Azimuts")]: tr("{n} (cada {step}°)", { n: M.count, step: String(+M.step.toFixed(4)) }),
    [tr("Alcance del archivo")]: fmtUnitDist(M.rangeM, measureUnit),
    [tr("Altura de la antena")]: fmtHeight(M.hA, altitudeUnit),
    [tr("Altura de la torre")]: fmtHeight(M.tower, altitudeUnit),
    [tr("Altura del terreno")]: fmtHeight(M.terrain, altitudeUnit),
    [tr("Factor k")]: String(+M.k.toFixed(4)),
    [tr("Referencia de altura")]: "EGM96"
  };
}

/* Loads the model for the dialog of `li`: fills the table of the attributes tab,
   and the field of the range gets its largest value (the file's, or 250 NM).  */
async function describeScreening(li) {
  if (!li) return;
  try {
    const M = await scrModelFor(li._screening.rasterId);
    if (styleTargets[0] !== li || styleKindOpen !== "screening") return; /* the dialog moved on */
    screeningRangeBound(M);
    renderStyleAttrs();
  } catch (err) {
    navMessage(tr("No se pudo leer el archivo: {message}", { message: err.message }));
  }
}

/* ---------- Panels: what they have in common ----------
   Both are floating windows like the route profile (63-route-profile.js): an
   SVG chart that fills the box and is redrawn at its size, a slider under it,
   and the units of Propiedades (distance and altitude, independent). Only one
   coverage at a time feeds them (`scrPanelLi`): opening them from another
   node retargets them.                                                     */
let scrPanelLi = null;
const scrChartMargin = { l: 58, r: 18, t: 14, b: 38 };

const scrSvg = (tag, attrs, text) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (text !== undefined) el.textContent = text;
  return el;
};

/* Ticks of an axis with their text, in the unit's factor */
function scrAxisTicks(min, max, n, factor) {
  const { ticks, step } = niceTicks(min / factor, max / factor, n);
  const dec = tickDecimals(step);
  return ticks.map(t => ({ v: t * factor, text: t.toFixed(dec) }));
}

/* The state of a panel: its chart box, its model and what it needs to redraw.
   `draw(ctx)` does the work with {svg, W, H, M, st, plot}.                */
function scrMakePanel(ids, drawFn) {
  const dlg = document.getElementById(ids.dialog), box = dlg.querySelector(".dlg-box");
  const chart = document.getElementById(ids.chart);
  makeDialogMovable(box);
  setupDialog(box, { modal: false });
  const panel = { dlg, box, chart, M: null, frame: null };
  panel.redraw = () => {
    if (panel.frame || dlg.hidden) return;
    panel.frame = requestAnimationFrame(() => { panel.frame = null; panel.paint(); });
  };
  panel.paint = () => {
    if (dlg.hidden || !panel.M || !scrPanelLi || !scrPanelLi._screening) return;
    const W = chart.clientWidth, H = chart.clientHeight;
    if (W < 120 || H < 80) return;
    const svg = scrSvg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img" });
    drawFn(svg, W, H, panel.M, scrPanelLi._screening, panel);
    chart.replaceChildren(svg);
  };
  new ResizeObserver(panel.redraw).observe(chart);
  document.getElementById(ids.close).addEventListener("click", () => panel.close());
  panel.close = () => {
    if (dlg.hidden) return;
    dlg.hidden = true;
    if (panel.onClose) panel.onClose();
    releaseFocus();
  };
  panel.open = async li => {
    scrPanelLi = li;
    panel.M = null;
    dlg.hidden = false;
    document.getElementById(ids.title).textContent = tr("{what}: {name}", { what: ids.what(), name: li._name });
    fitInViewport(box);
    focusDialog(box);
    try {
      panel.M = await scrModelFor(li._screening.rasterId);
    } catch (err) {
      navMessage(tr("No se pudo leer la cobertura «{name}»: {message}", { name: li._name, message: err.message }));
      panel.close();
      return;
    }
    if (panel.onModel) panel.onModel(panel.M, li._screening);
    panel.redraw();
  };
  return panel;
}

/* Axis frame shared by both charts: returns the plot box and scale functions,
   draws the grid, the axes and their labels.                                */
function scrDrawFrame(svg, W, H, xr, yr, xt, yt, xLabel, yLabel) {
  const m = scrChartMargin, pw = W - m.l - m.r, ph = H - m.t - m.b;
  const sx = x => m.l + (x - xr[0]) / (xr[1] - xr[0]) * pw;
  const sy = y => m.t + ph - (y - yr[0]) / (yr[1] - yr[0]) * ph;
  for (const t of xt) {
    const x = sx(t.v);
    svg.appendChild(scrSvg("line", { x1: x, y1: m.t, x2: x, y2: m.t + ph, class: "scr-grid" }));
    svg.appendChild(scrSvg("text", { x, y: m.t + ph + 15, class: "scr-tick", "text-anchor": "middle" }, t.text));
  }
  for (const t of yt) {
    const y = sy(t.v);
    svg.appendChild(scrSvg("line", { x1: m.l, y1: y, x2: m.l + pw, y2: y, class: "scr-grid" }));
    svg.appendChild(scrSvg("text", { x: m.l - 6, y: y + 4, class: "scr-tick", "text-anchor": "end" }, t.text));
  }
  svg.appendChild(scrSvg("rect", { x: m.l, y: m.t, width: pw, height: ph, class: "scr-axis", fill: "none" }));
  svg.appendChild(scrSvg("text", { x: m.l + pw / 2, y: H - 6, class: "scr-label", "text-anchor": "middle" }, xLabel));
  const ly = scrSvg("text", { x: 12, y: m.t + ph / 2, class: "scr-label", "text-anchor": "middle",
    transform: `rotate(-90 12 ${m.t + ph / 2})` }, yLabel);
  svg.appendChild(ly);
  return { sx, sy, pw, ph, left: m.l, top: m.t };
}

const scrPolyline = (pts, cls) => scrSvg("polyline", { points: pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" "), class: cls, fill: "none" });

/* Breaks a series at its holes (NaN) and draws each run */
function scrDrawRuns(svg, xs, ys, sx, sy, cls) {
  let run = [];
  const flush = () => { if (run.length > 1) svg.appendChild(scrPolyline(run, cls)); run = []; };
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(ys[i])) run.push([sx(xs[i]), sy(ys[i])]); else flush();
  }
  flush();
}

/* ---------- Panel 1: the horizon by azimuth ----------
   X azimuth (degrees), Y elevation angle (degrees above the radar's local
   horizontal) of the lowest point visible at the ground distance of the
   slider. A gap is where the profile ends before that distance.            */
function scrDrawAzimuth(svg, W, H, M, st, panel) {
  const hz = scrHorizon(M, st.dist);
  const az = Array.from({ length: M.count }, (_, j) => j * M.step);
  const finite = Array.from(hz).filter(Number.isFinite);
  let lo = finite.length ? Math.min(...finite) : -1, hi = finite.length ? Math.max(...finite) : 1;
  const pad = Math.max(0.1, (hi - lo) * 0.08);
  lo = Math.min(lo, 0) - pad; hi = Math.max(hi, 0) + pad;
  const f = scrDrawFrame(svg, W, H, [0, 360], [lo, hi], scrAxisTicks(0, 360, Math.max(4, W / 80), 1),
    scrAxisTicks(lo, hi, Math.max(3, (H - 52) / 36), 1), tr("Azimut (°)"), tr("Elevación (°)"));
  svg.appendChild(scrSvg("line", { x1: f.left, y1: f.sy(0), x2: f.left + f.pw, y2: f.sy(0), class: "scr-zero" }));
  scrDrawRuns(svg, az, hz, f.sx, f.sy, "scr-line");
  scrShowCircle(M, st.dist);
  /* the azimuth chosen in the other panel */
  const x = f.sx(st.az);
  svg.appendChild(scrSvg("line", { x1: x, y1: f.top, x2: x, y2: f.top + f.ph, class: "scr-cursor" }));
}

/* ---------- Panel 2: the sight line along one azimuth ----------
   X ground distance (the distance unit), Y altitude AMSL (the altitude
   unit). The curve is the lowest visible altitude; the covered stretches of
   the flight level are drawn on its line, with the limits of range and of the
   cone of silence.                                                          */
let scrArrow = null;
const SCR_RADIAL_MARGIN = 0.1;   /* the axis goes 10% past the end of the covered line */
function scrDrawRadial(svg, W, H, M, st, panel) {
  const j = scrAzimuthIndex(M, st.az);
  const prof = scrRadialProfile(M, j);
  const rangeM = scrRangeOf(st, M);
  const levels = scrLevels(st), Hs = levels.map(scrLevelMetres);
  const Hlo = Hs[0], Hhi = Hs[Hs.length - 1];
  const fx = POLY_UNIT_FACTOR[measureUnit], fy = POLY_UNIT_FACTOR[altitudeUnit];
  /* The covered stretches of every level, before the axes: they say how far
     the axis has to go. */
  const cones = Hs.map(Hm => scrConeRadius(M.hA, Hm, st.cone));
  const ivsAll = Hs.map((Hm, i) => scrIntervals(M, j, Hm, rangeM, cones[i], []));
  /* The x axis reaches the end of the green line (the farthest covered point
     of any level) plus SCR_RADIAL_MARGIN, so a short sight line is zoomed in
     on; with nothing covered it keeps the whole profile, up to the range. The
     y axis fits what is inside and leaves out the wall PREDICT closes a short
     profile with (it would squash everything else). The curve itself is
     clipped by the frame.                                                    */
  const full = Math.max(Math.min(prof.d[prof.d.length - 1], rangeM), 1);
  const covEnd = Math.max(0, ...ivsAll.flat().map(iv => iv[1]));
  const dMax = covEnd > 0 ? Math.min(full, Math.max(1, covEnd * (1 + SCR_RADIAL_MARGIN))) : full;
  const inside = prof.h.filter((h, i) => prof.d[i] <= dMax && h < SCR_WALL_LIMIT);
  let lo = Math.min(...inside, M.hA, Hlo), hi = Math.max(...inside, M.hA, Hhi);
  const pad = Math.max(10, (hi - lo) * 0.08);
  lo -= pad; hi += pad;
  const xr = [0, dMax];
  const f = scrDrawFrame(svg, W, H, xr, [lo, hi], scrAxisTicks(0, dMax, Math.max(3, W / 90), fx),
    scrAxisTicks(lo, hi, Math.max(3, (H - 52) / 36), fy),
    tr("Distancia ({unit})", { unit: POLY_UNIT_LABEL[measureUnit] }), tr("Altitud ({unit})", { unit: POLY_UNIT_LABEL[altitudeUnit] }));
  const clip = scrSvg("clipPath", { id: "scr-rad-clip" });
  clip.appendChild(scrSvg("rect", { x: f.left, y: f.top, width: f.pw, height: f.ph }));
  svg.appendChild(clip);
  const g = scrSvg("g", { "clip-path": "url(#scr-rad-clip)" });
  svg.appendChild(g);
  /* terrain-free profile: area under it, then the line */
  const pts = prof.d.map((d, i) => [f.sx(d), f.sy(prof.h[i])]);
  g.appendChild(scrSvg("polygon", { points: [[f.left, f.top + f.ph], ...pts, [pts[pts.length - 1][0], f.top + f.ph]]
    .map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" "), class: "scr-fill" }));
  g.appendChild(scrPolyline(pts, "scr-line"));
  /* each level, with what is covered on it */
  let firstIvs = [];
  Hs.forEach((Hm, i) => {
    const y = f.sy(Hm);
    g.appendChild(scrSvg("line", { x1: f.left, y1: y, x2: f.left + f.pw, y2: y, class: "scr-level" }));
    const cone = cones[i], ivs = ivsAll[i];
    if (i === 0) firstIvs = ivs;
    for (const [a, b] of ivs) g.appendChild(scrSvg("line", { x1: f.sx(a), y1: y, x2: f.sx(b), y2: y, class: "scr-covered" }));
    /* the limits of the first and of the last level: range along it and the cone of silence */
    if (i === 0 || i === Hs.length - 1) {
      const maxC = scrMaxAngle(M.R[j], M.hA, Hm, rangeM) * M.R[j];
      if (maxC > 0) g.appendChild(scrSvg("line", { x1: f.sx(maxC), y1: f.top, x2: f.sx(maxC), y2: f.top + f.ph, class: "scr-limit" }));
      if (cone > 0) g.appendChild(scrSvg("line", { x1: f.sx(cone), y1: f.top, x2: f.sx(cone), y2: f.top + f.ph, class: "scr-limit" }));
    }
  });
  /* the antenna */
  svg.appendChild(scrSvg("circle", { cx: f.sx(0), cy: f.sy(M.hA), r: 4, class: "scr-antenna" }));
  scrUpdateRadialInfo(M, st, j, Hlo, firstIvs);
  /* the line on the map goes to the limit of the coverage, not to the range;
     with nothing covered, as far as the chart goes */
  scrShowArrow(M, j, covEnd > 0 ? covEnd : full);
}

function scrUpdateRadialInfo(M, st, j, Hm, ivs) {
  const el = document.getElementById("scr-rad-info");
  const covered = ivs.length
    ? ivs.map(([a, b]) => `${fmtUnitDist(a, measureUnit)} – ${fmtUnitDist(b, measureUnit)}`).join("; ")
    : tr("sin cobertura");
  const az = (j * M.step).toFixed(2).replace(/\.?0+$/, "");
  el.textContent = st.flSteps && st.flEnd > st.fl
    ? tr("Azimut {az}° · {levels}, cada {step} · cubierto en FL{fl}: {covered}",
      { az, levels: scrLevelsLabel(st), step: `FL${st.flStep}`, fl: st.fl, covered })
    : tr("Azimut {az}° · {fl} ({alt}) · cubierto: {covered}",
      { az, fl: scrLevelsLabel(st), alt: fmtHeight(Hm, altitudeUnit), covered });
}

/* The azimuth drawn on the map (an arrow-less line from the radar to the
   limit of the coverage along it), added to the map and not to the tree: it is not a layer of the user */
function scrShowArrow(M, j, rangeM) {
  const az = j * M.step, end = scrDirect(M.lat, M.lon, az, rangeM);
  const pts = [[M.lat, M.lon], end];
  if (scrArrow) scrArrow.setLatLngs(pts);
  else scrArrow = L.polyline(pts, { color: "#d50000", weight: 2, dashArray: "6 4", interactive: false }).addTo(map);
}
/* The circle of the distance of the horizon, drawn on the map around the radar
   (like the azimuth of the other panel: on the map, not in the tree) */
let scrCircle = null;
function scrShowCircle(M, d) {
  const pts = [];
  for (let a = 0; a <= 360; a += 1) pts.push(scrDirect(M.lat, M.lon, a, d));
  if (scrCircle) scrCircle.setLatLngs(pts);
  else scrCircle = L.polyline(pts, { color: "#e65100", weight: 2, dashArray: "6 4", interactive: false }).addTo(map);
}
function scrHideCircle() {
  if (scrCircle) { scrCircle.remove(); scrCircle = null; }
}

function scrHideArrow() {
  if (scrArrow) { scrArrow.remove(); scrArrow = null; }
}

/* ---------- The two dialogs ---------- */
let scrAzPanel = null, scrRadPanel = null;
function scrPanels() {
  if (scrAzPanel) return;
  scrAzPanel = scrMakePanel({ dialog: "scr-az-dialog", chart: "scr-az-chart", close: "scr-az-close", title: "scr-az-title",
    what: () => tr("Horizonte por azimut") }, scrDrawAzimuth);
  scrRadPanel = scrMakePanel({ dialog: "scr-rad-dialog", chart: "scr-rad-chart", close: "scr-rad-close", title: "scr-rad-title",
    what: () => tr("Línea de vista") }, scrDrawRadial);
  scrRadPanel.onClose = scrHideArrow;
  scrAzPanel.onClose = scrHideCircle;
  scrWireSliders();
}

/* The slider of the azimuth panel is the distance; the one of the radial
   panel is the azimuth. Each one writes the state of the node (it is saved)
   and redraws the other panel as well: the azimuth marks the first and the
   distance has no effect on the second.                                     */
function scrWireSliders() {
  const dist = document.getElementById("scr-az-dist"), distOut = document.getElementById("scr-az-dist-val");
  const azs = document.getElementById("scr-rad-az"), azOut = document.getElementById("scr-rad-az-val");
  dist.addEventListener("input", () => {
    const st = scrPanelLi && scrPanelLi._screening;
    if (!st) return;
    st.dist = Number(dist.value);
    distOut.textContent = fmtUnitDist(st.dist, measureUnit);
    scrAzPanel.redraw();
    scheduleSave();
  });
  azs.addEventListener("input", () => {
    const st = scrPanelLi && scrPanelLi._screening;
    if (!st) return;
    st.az = Number(azs.value);
    azOut.textContent = `${st.az.toFixed(2).replace(/\.?0+$/, "")}°`;
    scrRadPanel.redraw();
    scrAzPanel.redraw();
    scheduleSave();
  });
}

/* The sliders' ranges depend on the model: distance up to the range of the
   coverage (so the range itself can be asked), azimuth over the 360 degrees
   in steps of the file's.                                                   */
function scrSyncSliders(M, st) {
  const dist = document.getElementById("scr-az-dist"), azs = document.getElementById("scr-rad-az");
  const dmax = Math.max(1, Math.round(scrRangeOf(st, M)));
  dist.min = "0"; dist.max = String(dmax); dist.step = String(Math.max(1, Math.round(dmax / 1000)));
  if (st.dist > dmax) st.dist = dmax;
  dist.value = String(st.dist);
  azs.min = "0"; azs.max = String(360 - M.step); azs.step = String(M.step);
  azs.value = String(st.az);
  document.getElementById("scr-az-dist-val").textContent = fmtUnitDist(Number(dist.value), measureUnit);
  document.getElementById("scr-rad-az-val").textContent = `${st.az.toFixed(2).replace(/\.?0+$/, "")}°`;
}

function openScreeningAzimuth(li) {
  scrPanels();
  scrAzPanel.onModel = (M, st) => scrSyncSliders(M, st);
  scrAzPanel.open(li);
}
function openScreeningRadial(li) {
  scrPanels();
  scrRadPanel.onModel = (M, st) => scrSyncSliders(M, st);
  scrRadPanel.open(li);
}

/* Called by a layer when it has just been redrawn: the panels showing it
   follow the level and the cone.                                           */
function scrAfterRefresh(layer, M) {
  if (!scrAzPanel) return;
  if (scrPanelLi && scrPanelLi._screening === layer._st) {
    if (scrAzPanel.M) scrSyncSliders(scrAzPanel.M, layer._st); /* the range may have changed */
    scrAzPanel.redraw(); scrRadPanel.redraw();
  }
}

/* A unit changed in Propiedades: the open panels redraw */
function refreshScreeningPanels() {
  refreshScreeningDialogUnits(); /* the properties dialog, if it is open on a coverage */
  if (!scrAzPanel) return;
  if (!scrAzPanel.dlg.hidden && scrPanelLi && scrPanelLi._screening && scrAzPanel.M) {
    document.getElementById("scr-az-dist-val").textContent = fmtUnitDist(scrPanelLi._screening.dist, measureUnit);
  }
  scrAzPanel.redraw();
  scrRadPanel.redraw();
}

/* Closes the panels (a deleted node, Escape) */
function closeScreeningPanels() {
  if (scrAzPanel) scrAzPanel.close();
  if (scrRadPanel) scrRadPanel.close();
}
const isScreeningPanelOpen = () => !!(scrAzPanel && !scrAzPanel.dlg.hidden) || !!(scrRadPanel && !scrRadPanel.dlg.hidden);

/* ===== end of PREDICT screening runtime ===== */
