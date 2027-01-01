/* ================= 3D view =================
   A read-only second look at what the tree has switched on: geometries at
   their altitude over the terrain. MapLibre GL draws the base maps, the
   terrain and what is draped ON the ground; deck.gl, in the same WebGL
   context, draws everything that has an altitude, each vertex at its own
   height (above sea level, or above the ground under it). Both libraries
   load on demand.

   Leaflet stays alive underneath: the 3D box covers it, so leaving rebuilds
   nothing. Editing, measuring and the context menu stay in 2D.

   No DOM is touched when this file loads. The pure part (camera, altitude
   reading, scene, tile sources) is tested in tests/view3d.js.            */

const VIEW3D_DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const VIEW3D_DEM_CREDIT = '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" '
  + 'target="_blank" rel="noopener">Terrain Tiles (Mapzen, AWS Open Data)</a>';
const VIEW3D_DEM_URL = "kitedem://{z}/{x}/{y}"; /* the protocol of 77-view3d-dem.js, which asks the IGN or AWS */
const VIEW3D_DEM_MAXZOOM = 14; /* the IGN MDT05 has a 5 m cell: a 3.6 m pixel (zoom 15) adds nothing */
const VIEW3D_PITCH = 60;
/* Tilting also LOWERS the camera (it orbits the centre), and past the horizon
   MapLibre does not go: 88 was a camera at ground level that still had half the
   screen under the horizon. So the tilt stops here, with the camera three times
   higher than at 88, and from here on the user looks UP (below).           */
const VIEW3D_MAX_PITCH = 84;
/* Looking up: 0 (not at all) to 1. The camera stays where it is and the lens is
   shifted (top padding, as a fraction of the height, which takes the horizon
   down the screen) and opened. At 1 the horizon is at 78 % of the height and the
   top edge some 36 degrees above it; there is always some ground left.     */
const VIEW3D_LOOK_SHIFT = 0.76;
const VIEW3D_LOOK_FOV = 55;
const VIEW3D_PITCH_PER_PX = 0.5;   /* MapLibre's own rate for the tilt */
const VIEW3D_LOOK_PX = 120;        /* dragging this much goes from 0 to 1 */
const VIEW3D_TURN_PER_PX = 0.2;    /* degrees of bearing while looking up */
const VIEW3D_LOOK_KEY_STEP = 0.25; /* one press of Shift + up or down */
const VIEW3D_LOOK_MS = 250;
/* Black behind everything (asked for by the user, 2026-12-15): the 2D map
   background is light and, tilted, it made the horizon and the empty space
   past the base maps hard to tell from the data. Not the map's colour on
   purpose, and the same value as `#map3d` in styles.css.                   */
const VIEW3D_BACKGROUND = "#000";
/* Foreign trees can be huge and every vertex becomes GPU buffers and, with
   walls, several polygons. What does not fit is counted and announced.    */
const VIEW3D_MAX_VERTICES = 500000;
const VIEW3D_REFRESH_MS = 300;
const VIEW3D_EXAGGERATIONS = [1, 2, 3, 5];
const VIEW3D_DEFAULT_COLOR = "#3388ff";
const VIEW3D_WALL_ALPHA = 0.25;
const VIEW3D_HIT_PX = 4;
const VIEW3D_TIP_GAP = 12;

/* ---------- Camera ----------
   Leaflet: 256 px tiles, bearing = clockwise turn of the content.
   MapLibre: 512 px tiles, bearing = compass direction at the top.        */
const view3dBearing = deg => ((-deg % 360) + 360) % 360;
const view3dCamera = (center, zoom, bearing) =>
  ({ center: [center.lng, center.lat], zoom: Math.max(0, zoom - 1), bearing: view3dBearing(bearing) });
const view2dCamera = (center, zoom, bearing) =>
  ({ center: [center.lat, center.lng], zoom: Math.round(zoom + 1), bearing: view3dBearing(bearing) });

/* ---------- Tilt and look ----------
   One single movement for the user: dragging up tilts and, once the tilt is at
   its end, looks up; dragging down undoes it in the opposite order. `up` is in
   pixels, negative downwards.                                             */
function view3dTilt({ pitch, look }, up) {
  const clamp = (x, hi) => Math.min(hi, Math.max(0, x));
  if (up >= 0) {
    const room = (VIEW3D_MAX_PITCH - pitch) / VIEW3D_PITCH_PER_PX, used = Math.min(up, room);
    return { pitch: up >= room ? VIEW3D_MAX_PITCH : pitch + used * VIEW3D_PITCH_PER_PX,
             look: clamp(look + (up - used) / VIEW3D_LOOK_PX, 1) };
  }
  const used = Math.min(-up, look * VIEW3D_LOOK_PX);
  return { pitch: clamp(pitch - (-up - used) * VIEW3D_PITCH_PER_PX, VIEW3D_MAX_PITCH),
           look: clamp(look - used / VIEW3D_LOOK_PX, 1) };
}

/* The lens for a look: top padding in pixels and vertical field of view */
const view3dLens = (look, height, fov) =>
  ({ top: Math.round(look * VIEW3D_LOOK_SHIFT * height), fov: fov + (VIEW3D_LOOK_FOV - fov) * look });

/* Where the centre of the screen looks at: 0 straight down, 90 the horizon, over
   90 the sky. It is the tilt until the lens is shifted (degrees)           */
const view3dGaze = (pitch, top, height, fov) =>
  pitch + Math.atan(top / height * Math.tan(fov * Math.PI / 360)) * 180 / Math.PI;

/* ---------- Altitude ----------
   How the Z of one geometry is read: "ground" (draped on the terrain),
   "abs" (above sea level) or "agl" (above the terrain). Without a mode the
   Z is AMSL (see 20-kml-geom.js), but all zeros means «no altitude»: that
   is what the points editor writes where there is none.                  */
function view3dAltKind(mode, positions) {
  if (mode === "ground" || mode === "sea") return "ground";
  const zs = positions.filter(p => p.length > 2 && Number.isFinite(p[2])).map(p => p[2]);
  if (!zs.length) return "ground";
  if (mode === "abs") return "abs";
  const some = zs.some(z => z !== 0);
  if (!some) return "ground";
  return mode === "agl" ? "agl" : "abs";
}

/* "#rgb" or "#rrggbb" → [r, g, b, a]; anything else, the default blue */
function view3dRgba(css, opacity) {
  let hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(css) ? css.slice(1) : VIEW3D_DEFAULT_COLOR.slice(1);
  if (hex.length === 3) hex = hex.replace(/./g, "$&$&");
  const a = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(Math.round(a * 255));
}

/* Multi geometries and collections → Point, LineString and Polygon */
function view3dParts(g) {
  if (!g) return [];
  if (g.type === "GeometryCollection") return (g.geometries || []).flatMap(view3dParts);
  const multi = /^Multi(Point|LineString|Polygon)$/.exec(g.type);
  if (multi) return (g.coordinates || []).map(coordinates => ({ type: multi[1], coordinates }));
  return ["Point", "LineString", "Polygon"].includes(g.type) ? [g] : [];
}

const view3dZ = p => (p.length > 2 && Number.isFinite(p[2]) ? p[2] : 0);
const view3dPos = p => [p[0], p[1], view3dZ(p)];

/* Vertical faces from each segment down to zero: sea level for "abs" (the
   terrain hides what is below it) and the ground for "agl".             */
function view3dWalls(path) {
  const walls = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    walls.push([a, b, [b[0], b[1], 0], [a[0], a[1], 0], a]);
  }
  return walls;
}

/* The edge that stands on each vertex of an extruded ring or line, from its
   height down to zero (sea level or the ground under it, like the walls). A
   closed ring repeats its first vertex at the end: that one gets a single
   edge (only when it is the very same point, height included).           */
function view3dVertexEdges(path) {
  const last = path[path.length - 1];
  const closed = path.length > 1 && path[0][0] === last[0] && path[0][1] === last[1] && path[0][2] === last[2];
  return (closed ? path.slice(0, -1) : path).map(p => [[p[0], p[1], 0], p]);
}

/* The line, fill and name of a node, as the 2D map paints them */
function view3dLook(rec) {
  const s = normalizePathStyle(rec.style);
  return {
    name: rec.name,
    line: view3dRgba(s.color, s.opacity ?? 1),
    width: s.stroke === false ? 0 : s.weight,
    fill: view3dRgba(s.fillColor, s.fill === false ? 0 : s.fillOpacity),
    css: s,
    marker: view3dRgba(rec.mstyle && rec.mstyle.color, 1)
  };
}

function view3dDrape(scene, geometry, rec, look) {
  const point = geometry.type === "Point";
  scene.drape.push({ type: "Feature", geometry, properties: {
    name: look.name,
    node: look.node,
    line: look.css.color,
    lineWidth: look.width,
    lineOpacity: look.css.opacity ?? 1,
    fill: look.css.fillColor,
    fillOpacity: look.css.fill === false ? 0 : look.css.fillOpacity,
    marker: point ? (rec.mstyle && rec.mstyle.color) || VIEW3D_DEFAULT_COLOR : ""
  } });
}

function view3dAddPoint(scene, g, rec, look, mode) {
  const kind = view3dAltKind(mode, [g.coordinates]);
  if (kind === "ground") { view3dDrape(scene, g, rec, look); return; }
  const rel = kind === "agl", position = view3dPos(g.coordinates);
  scene.points.push({ name: look.name, node: look.node, position, color: look.marker, rel });
  /* The stem that says where on the ground the point stands */
  scene.paths.push({ name: look.name, node: look.node, path: [[position[0], position[1], 0], position], color: look.marker, width: 1, rel });
}

function view3dAddLine(scene, g, rec, look, mode, extrude) {
  const kind = view3dAltKind(mode, g.coordinates);
  if (kind === "ground") { view3dDrape(scene, g, rec, look); return; }
  const rel = kind === "agl", path = g.coordinates.map(view3dPos);
  scene.paths.push({ name: look.name, node: look.node, path, color: look.line, width: look.width, rel });
  if (!extrude) return;
  const fill = look.line.slice(0, 3).concat(Math.round(VIEW3D_WALL_ALPHA * 255));
  for (const polygon of view3dWalls(path)) scene.solids.push({ name: look.name, node: look.node, polygon: [polygon], fill, rel });
  /* The edge on each vertex, in the line's own colour and width, like a polygon's */
  if (look.width) {
    for (const edge of view3dVertexEdges(path)) scene.paths.push({ name: look.name, node: look.node, path: edge, color: look.line, width: look.width, rel });
  }
}

/* Every vertex keeps its own height: above sea level as it says, above
   ground as its Z over the terrain UNDER THAT VERTEX (`rel`, lifted when the
   ground is known). With <extrude> the walls go down to sea level or to the
   ground under each vertex.                                               */
function view3dAddPolygon(scene, g, rec, look, mode, extrude) {
  const kind = view3dAltKind(mode, g.coordinates.flat());
  if (kind === "ground") { view3dDrape(scene, g, rec, look); return; }
  const rel = kind === "agl";
  const rings = g.coordinates.map(r => r.map(view3dPos));
  scene.solids.push({ name: look.name, node: look.node, polygon: rings, fill: look.fill, rel });
  for (const path of rings) {
    if (look.width) scene.paths.push({ name: look.name, node: look.node, path, color: look.line, width: look.width, rel });
    if (extrude) {
      for (const polygon of view3dWalls(path)) scene.solids.push({ name: look.name, node: look.node, polygon: [polygon], fill: look.fill, rel });
      /* The walls are the fill's colour and translucent; the edge on each
         vertex is the OUTLINE's (colour, opacity and width), so the cube
         reads as a cube. With no outline there are no edges.            */
      if (look.width) {
        for (const edge of view3dVertexEdges(path)) scene.paths.push({ name: look.name, node: look.node, path: edge, color: look.line, width: look.width, rel });
      }
    }
  }
}

const VIEW3D_ADD = { Point: view3dAddPoint, LineString: view3dAddLine, Polygon: view3dAddPolygon };
const view3dCount = c => (typeof c[0] === "number" ? 1 : c.reduce((n, x) => n + view3dCount(x), 0));

/* Serialized records (what is saved and exported) → what to draw. Only the
   leaves switched on; no Leaflet layer is built for this. Every piece carries
   the `node` that `nodeOf(record)` gives, so a hit leads back to its row (two
   rows may have the same name).                                          */
function view3dScene(records, maxVertices = VIEW3D_MAX_VERTICES, nodeOf = () => 0) {
  const scene = { drape: [], solids: [], paths: [], points: [], hidden: 0, truncated: 0 };
  let vertices = 0;
  const walk = recs => {
    for (const rec of recs) {
      if (rec.t === "arcgis") { if (rec.checked) scene.hidden++; continue; }
      if (Array.isArray(rec.children)) { walk(rec.children); continue; }
      if (!rec.checked) continue;
      const feats = recordFeatures(rec);
      if (!feats) { scene.hidden++; continue; }
      const look = { ...view3dLook(rec), node: nodeOf(rec) };
      for (const f of feats) {
        for (const g of view3dParts(f.geometry)) {
          const n = view3dCount(g.coordinates);
          if (vertices + n > maxVertices) { scene.truncated++; continue; }
          vertices += n;
          VIEW3D_ADD[g.type](scene, g, rec, look, featureAltMode(f), f.kiteExt === true);
        }
      }
    }
  };
  walk(records);
  return scene;
}

/* Where the name goes: right of and below the pointer, on the other side
   when it would not fit. It never leaves the box.                         */
function view3dTipPlace(x, y, width, height, boxWidth, boxHeight) {
  const side = (at, size, room) =>
    at + VIEW3D_TIP_GAP + size <= room ? at + VIEW3D_TIP_GAP : Math.max(0, at - VIEW3D_TIP_GAP - size);
  return { left: side(x, width, boxWidth), top: side(y, height, boxHeight) };
}

/* ---------- Base maps ----------
   A live Leaflet tile layer → a MapLibre raster source. XYZ/TMS templates
   and WMS (in the tile's own mercator box). Unlike Leaflet's <img>,
   MapLibre fetches tiles, so the server has to allow CORS.               */
function view3dTileSource(layer) {
  const o = layer.options;
  const source = { type: "raster", tileSize: 256, maxzoom: o.maxNativeZoom ?? 19 };
  if (o.attribution) source.attribution = o.attribution;
  if (layer.wmsParams) {
    const params = { ...layer.wmsParams, width: 256, height: 256 };
    params[parseFloat(params.version) >= 1.3 ? "crs" : "srs"] = "EPSG:3857";
    const query = Object.entries(params)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    const url = layer._url;
    source.tiles = [`${url}${url.includes("?") ? "&" : "?"}${query}&bbox={bbox-epsg-3857}`];
    return source;
  }
  let url = layer._url.replace("{r}", "");
  if (o.tms || url.includes("{-y}")) source.scheme = "tms";
  url = url.replace("{-y}", "{y}").replace(/\{(?!z\}|x\}|y\}|s\})(\w+)\}/g, (m, key) => o[key] ?? m);
  const subdomains = [...(o.subdomains || "abc")];
  source.tiles = url.includes("{s}") ? subdomains.map(s => url.replace("{s}", s)) : [url];
  return source;
}

const view3dBaseLayer = b => ({ id: b.id, type: "raster", source: b.id, paint: { "raster-opacity": b.opacity } });

/* What has to change in MapLibre to go from the base maps it draws to the ones
   wanted now: ids to take away and bases to add. One whose address changed
   (another layer of a WMS) is both. Opacity and order are always applied.  */
function view3dBaseChanges(before, after) {
  const same = (a, b) => a.id === b.id && JSON.stringify(a.source) === JSON.stringify(b.source);
  return { remove: before.filter(a => !after.some(b => same(a, b))).map(a => a.id),
           add: after.filter(b => !before.some(a => same(a, b))) };
}

/* The whole style: background, the base maps that are on (bottom first),
   the terrain with its hillshade, and the layers of our own geometries.  */
function view3dStyle(bases, exaggeration, demCredit = VIEW3D_DEM_CREDIT) {
  const dem = { type: "raster-dem", encoding: "terrarium", tileSize: 256,
                maxzoom: VIEW3D_DEM_MAXZOOM, tiles: [VIEW3D_DEM_URL] };
  const empty = () => ({ type: "geojson", data: { type: "FeatureCollection", features: [] } });
  /* Two DEM sources on purpose: sharing one between terrain and hillshade
     degrades both (MapLibre warns about it)                              */
  const sources = { dem: { ...dem, attribution: demCredit }, shade: dem, drape: empty() };
  const layers = [{ id: "bg", type: "background", paint: { "background-color": VIEW3D_BACKGROUND } }];
  for (const b of bases) {
    sources[b.id] = b.source;
    layers.push(view3dBaseLayer(b));
  }
  const get = key => ["get", key];
  layers.push(
    { id: "shade", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.25 } },
    { id: "drape-fill", type: "fill", source: "drape", filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": get("fill"), "fill-opacity": get("fillOpacity") } },
    { id: "drape-line", type: "line", source: "drape", filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": get("line"), "line-width": get("lineWidth"), "line-opacity": get("lineOpacity") } },
    /* The selected ones again, over the rest: view3dMark (81-view3d-select.js) fills the
       filters in. This line goes BEFORE the points: MapLibre paints in one pass what
       lies on the terrain, a circle does not, and a line after one costs another whole
       pass (four times slower per frame, measured)                       */
    { id: "pick-line", type: "line", source: "drape", filter: view3dMarkFilter("pick-line", []),
      paint: { "line-color": VIEW3D_MARK_COLOR, "line-width": ["+", get("lineWidth"), VIEW3D_MARK_EXTRA_PX] } },
    { id: "drape-point", type: "circle", source: "drape", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-color": get("marker"), "circle-radius": 6,
               "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
    { id: "pick-point", type: "circle", source: "drape", filter: view3dMarkFilter("pick-point", []),
      paint: { "circle-color": get("marker"), "circle-radius": VIEW3D_MARK_RADIUS,
               "circle-stroke-color": VIEW3D_MARK_COLOR, "circle-stroke-width": VIEW3D_MARK_EXTRA_PX } });
  return { version: 8, sources, layers, terrain: { source: "dem", exaggeration } };
}

/* ---------- The view ----------
   `view3d` is null in 2D. Everything it creates goes away on leaving.    */
let view3d = null;
let view3dLoading = 0; /* a later toggle abandons an entry still loading */
let view3dExaggeration = 1;
let view3dUi = null;

const view3dSupported = () => !!document.createElement("canvas").getContext("webgl2");

function view3dBases() {
  return [...baseState]
    .filter(([, st]) => st.on && st.layer)
    .sort(([, a], [, b]) => a.zIndex - b.zIndex)
    .map(([id, st]) => ({ id: "base-" + id, source: view3dTileSource(st.layer), opacity: st.opacity, name: st.def.name }));
}

/* The list of base maps changed (applyBaseLayer, scheduleBaseSave): once per frame,
   as the opacity slider calls on every step                              */
function view3dBasesChanged() {
  if (!view3d || view3d.basesFrame) return;
  view3d.basesFrame = requestAnimationFrame(() => {
    if (!view3d) return;
    view3d.basesFrame = 0;
    view3dBasesSync();
  });
}

function view3dBasesSync() {
  if (!view3d || !view3d.overlay) return; /* the style is not there yet: style.load calls this again */
  const { gl, failed } = view3d, bases = view3dBases();
  const { remove, add } = view3dBaseChanges(view3d.bases, bases);
  view3d.bases = bases;
  for (const id of remove) {
    gl.removeLayer(id);
    gl.removeSource(id);
    failed.delete(id); /* switched on again, it says again that it fails */
  }
  for (const b of add) {
    gl.addSource(b.id, b.source);
    gl.addLayer(view3dBaseLayer(b), "shade");
  }
  for (const b of bases) {
    gl.setPaintProperty(b.id, "raster-opacity", b.opacity);
    gl.moveLayer(b.id, "shade"); /* bottom first: each one ends over the previous */
  }
}

/* The panel of base maps of the 2D map, the very same element: it moves here while
   the 3D view is open and goes back on leaving, so there is one list, one state
   and one place where a base map is added, configured or saved.          */
class View3dBasesControl {
  onAdd() {
    const panel = baseControl.getContainer();
    this._home = { parent: panel.parentNode, next: panel.nextSibling };
    this._box = document.createElement("div");
    this._box.className = "maplibregl-ctrl";
    this._box.appendChild(panel);
    return this._box;
  }
  onRemove() {
    closeBasePanel();
    this._home.parent.insertBefore(baseControl.getContainer(), this._home.next);
    this._box.remove();
  }
}

/* ---------- Looking up ----------
   MapLibre does the tilt; this takes over where it ends. A drag that never gets
   there is entirely MapLibre's, inertia included.                         */

/* The one place that moves the lens. `camera` may carry pitch and bearing. */
function view3dAim(look, camera = {}, eventData) {
  const { gl } = view3d;
  const { top, fov } = view3dLens(look, gl.getContainer().clientHeight, view3d.fov);
  view3d.look = look;
  gl.setVerticalFieldOfView(fov, eventData);
  view3dSyncLens();
  gl.jumpTo({ ...camera, padding: { top, bottom: 0, left: 0, right: 0 } }, eventData);
}

/* deck.gl copies MapLibre's centre, tilt and padding but NOT its field of view:
   without this the volumes come loose from the terrain as the lens opens. */
function view3dSyncLens() {
  const { overlay, deckgl, gl } = view3d;
  if (overlay) overlay.setProps({ views: new deckgl.MapView({ id: "mapbox", fovy: gl.transform.fov }) });
}

/* Animated, for what is not a drag (keys, the tilt button, going somewhere else) */
function view3dLookTo(look, done, eventData) {
  cancelAnimationFrame(view3d.lookFrame);
  const from = view3d.look, start = performance.now();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const step = () => {
    if (!view3d) return;
    const t = still || from === look ? 1 : Math.min(1, (performance.now() - start) / VIEW3D_LOOK_MS);
    view3dAim(t === 1 ? look : from + (look - from) * (1 - (1 - t) ** 3), {}, eventData);
    if (t < 1) view3d.lookFrame = requestAnimationFrame(step);
    else if (done) done();
  };
  step();
}

/* The listeners live as long as the box (it is built once) */
function view3dLookEvents(box) {
  let drag = null; /* { x, y, pitch, look, own }: the turning gesture under way */
  const follow = (x, y, active, e) => {
    if (!drag) drag = { x, y, pitch: 0, look: 0, own: false, live: false };
    const dx = x - drag.x, up = drag.y - y;
    Object.assign(drag, { x, y });
    if (!drag.live) {
      if (!active) return;
      /* The pitch is followed here and not read back on each move: over a
         mountain MapLibre holds the camera above the ground and the real one
         may never reach the end                                             */
      Object.assign(drag, { live: true, pitch: view3d.gl.getPitch(), look: view3d.look });
    }
    const was = drag.look;
    Object.assign(drag, view3dTilt(drag, up));
    if (!drag.own && !was && !drag.look) return;
    drag.own = true; /* jumpTo cancels MapLibre's gesture: the rest of this drag is ours */
    cancelAnimationFrame(view3d.lookFrame);
    view3dAim(drag.look, { pitch: drag.pitch, bearing: view3d.gl.getBearing() - dx * VIEW3D_TURN_PER_PX }, { originalEvent: e });
  };
  window.addEventListener("mousemove", e => {
    if (!view3d || !e.buttons) { drag = null; return; }
    follow(e.clientX, e.clientY, view3d.gl.dragRotate.isActive(), e);
  });
  window.addEventListener("mousedown", () => { drag = null; }, true);
  window.addEventListener("mouseup", () => { drag = null; });
  /* Two fingers up or down, MapLibre's own gesture for the tilt */
  box.addEventListener("touchmove", e => {
    if (!view3d || e.touches.length !== 2) { drag = null; return; }
    const [a, b] = e.touches;
    follow(0, (a.clientY + b.clientY) / 2, view3d.gl.touchPitch.isActive(), e);
  }, { passive: true });
  for (const type of ["touchstart", "touchend", "touchcancel"]) {
    box.addEventListener(type, () => { drag = null; }, { passive: true });
  }
  /* Shift + up / down tilts in MapLibre; at the end of the tilt it looks up */
  box.querySelector("#map3d-canvas").addEventListener("keydown", e => {
    if (!view3d || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!dir || !(view3d.look > 0 || (dir > 0 && view3d.gl.getPitch() >= VIEW3D_MAX_PITCH - 0.01))) return;
    e.preventDefault();
    e.stopPropagation();
    view3dLookTo(Math.min(1, Math.max(0, view3d.look + dir * VIEW3D_LOOK_KEY_STEP)), null, { originalEvent: e });
  }, true);
}

/* ---------- Tilt indicator ----------
   The tilt seen from the side: the eye, the horizon and where it looks. MapLibre
   can show the tilt on the compass, but by flattening it: near the horizon the
   needle became a line and no longer said where the north was. So the compass
   only turns, and this button says the tilt. A click looks straight down (what
   the compass did besides), another one tilts again.                      */
class View3dTiltControl {
  onAdd(gl) {
    this._gl = gl;
    this._box = document.createElement("div");
    this._box.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this._box.innerHTML = `<button type="button" id="map3d-tilt"><svg viewBox="0 0 29 27" width="29" height="27" aria-hidden="true">
      <path class="arc" d="M7 24A16 16 0 0 0 22.4 3.6"/><path class="horizon" d="M10 8H26"/>
      <g class="gaze"><path d="M7 8V19"/><path class="tip" d="M3.6 17.5h6.8L7 24z"/></g><circle cx="7" cy="8" r="2.6"/></svg><span></span></button>`;
    this._button = this._box.firstChild;
    this._button.addEventListener("click", e => {
      const flat = !view3d.look && gl.getPitch() < 0.5;
      view3dLookTo(0, () => gl.easeTo({ pitch: flat ? VIEW3D_PITCH : 0 }, { originalEvent: e }), { originalEvent: e });
    });
    this._update = () => {
      const n = Math.round(view3dGaze(gl.getPitch(), gl.getPadding().top, gl.getContainer().clientHeight, gl.transform.fov));
      if (n === this._shown) return;
      this._shown = n;
      this._box.querySelector(".gaze").setAttribute("transform", `rotate(${-n} 7 8)`);
      this._box.querySelector("span").textContent = n + "°";
      const text = n ? tr("Inclinación de la cámara: {n}° (0° mira hacia abajo y 90°, al horizonte). Clic: ver desde arriba", { n })
        : tr("Inclinación de la cámara: 0° (mira hacia abajo). Clic: volver a inclinarla");
      this._button.title = text;
      this._button.setAttribute("aria-label", text);
    };
    gl.on("move", this._update);
    gl.on("resize", this._update);
    this._update();
    return this._box;
  }
  onRemove() {
    this._gl.off("move", this._update);
    this._gl.off("resize", this._update);
    this._box.remove();
  }
}

function view3dBuildUi() {
  if (view3dUi) return view3dUi;
  const box = document.getElementById("map3d");
  const ui = {
    box,
    canvas: box.querySelector("#map3d-canvas"),
    tip: box.querySelector("#map3d-tip"),
    back: box.querySelector("#map3d-back"),
    exaggeration: box.querySelector("#map3d-exaggeration"),
    sky: box.querySelector("#map3d-sky"),
    buildings: box.querySelector("#map3d-buildings"),
    legend: box.querySelector("#map3d-legend")
  };
  for (const x of VIEW3D_EXAGGERATIONS) ui.exaggeration.add(new Option(`×${x}`, x));
  const skyNames = { real: tr("Tiempo real"), day: tr("Día"), night: tr("Noche") };
  for (const mode of SKY_MODES) ui.sky.add(new Option(skyNames[mode], mode));
  ui.sky.value = view3dSkyMode;
  ui.sky.addEventListener("change", () => view3dSkySetMode(ui.sky.value));
  ui.back.addEventListener("click", () => leaveView3d());
  /* R: north up, as in 2D. The 2D container is inert here, so its listener
     never hears it. The tilt stays. Passing the key event as `originalEvent`
     makes it count as the user's move, so leaving takes the bearing back. */
  box.addEventListener("keydown", e => {
    if (!view3d || (e.key !== "r" && e.key !== "R") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    e.preventDefault();
    view3d.gl.resetNorth({}, { originalEvent: e });
  });
  view3dLookEvents(box);
  ui.exaggeration.addEventListener("change", () => {
    view3dExaggeration = Number(ui.exaggeration.value);
    view3dApplyExaggeration();
  });
  /* The 3D box covers the 2D map exactly, whatever the panel does */
  const fit = () => {
    const m = map.getContainer();
    Object.assign(box.style, { left: m.offsetLeft + "px", top: m.offsetTop + "px",
      width: m.offsetWidth + "px", height: m.offsetHeight + "px" });
    if (!view3d) return;
    view3d.gl.resize();
    if (view3d.look) view3dAim(view3d.look); /* the shift is in pixels of the old height */
  };
  new ResizeObserver(fit).observe(map.getContainer());
  ui.fit = fit;
  view3dUi = ui;
  return ui;
}

function view3dSetButton(on) {
  if (view3dButton) {
    view3dButton.classList.toggle("active", on);
    view3dButton.setAttribute("aria-pressed", String(on));
  }
}

async function toggleView3d() {
  if (view3d || view3dLoading) { leaveView3d(); return; }
  if (!view3dSupported()) {
    const why = tr("Este navegador no puede mostrar la vista 3D: no tiene WebGL 2.");
    if (view3dButton) { view3dButton.classList.add("disabled"); view3dButton.title = why; }
    navMessage(why);
    return;
  }
  const attempt = ++view3dLoading;
  view3dSetButton(true);
  try {
    const [maplibre, deckgl] = [await ensureLib("maplibre"), await ensureLib("deckgl")];
    if (attempt !== view3dLoading) return;
    enterView3d(maplibre, deckgl);
  } catch (err) {
    navMessage(tr("No se pudo abrir la vista 3D: {message}", { message: err.message }));
    leaveView3d();
  }
}

function enterView3d(maplibre, deckgl) {
  if (activeTool) setTool(activeTool); /* a drawing cannot go on in 3D */
  const ui = view3dBuildUi();
  ui.box.hidden = false;
  ui.fit();
  map.getContainer().inert = true;
  trackTimeIn3d(true);
  const start = view3dCamera(map.getCenter(), map.getZoom(), map.getBearing());
  const bases = view3dBases();
  view3dDemRegister(maplibre);
  const gl = new maplibre.Map({
    container: ui.canvas, ...start, pitch: VIEW3D_PITCH, maxPitch: VIEW3D_MAX_PITCH,
    style: view3dStyle(bases, view3dExaggeration, view3dDemCredit()),
    attributionControl: false,
    locale: {
      "NavigationControl.ZoomIn": tr("Acercar"),
      "NavigationControl.ZoomOut": tr("Alejar"),
      "NavigationControl.ResetBearing": tr("Poner el norte arriba")
    }
  });
  view3d = { gl, maplibre, deckgl, look: 0, lookFrame: 0, fov: gl.transform.fov, overlay: null, scene: null, sceneLayers: [], roofLayers: [], bases, moved: false, timer: 0, frame: 0,
             buildings: view3dBuildingsNew(), loads: loadsNew(), clicks: 0, ids: new Map(), origins: [], marked: new Set(), heights: "", failed: new Set(), noticed: false, seen: { center: map.getCenter(), zoom: map.getZoom() } };
  view3dLoading = 0;
  loadWatch3d(gl, view3d.loads);
  view3dSkyStart(ui);
  gl.addControl(new maplibre.NavigationControl(), "top-right"); /* the compass stays flat: see View3dTiltControl */
  gl.addControl(new View3dTiltControl(), "top-right");
  gl.addControl(new View3dBasesControl(), "top-right"); /* the last one: its list opens downwards */
  gl.addControl(new maplibre.AttributionControl({ compact: false,
    customAttribution: `v${VERSION} (${BUILD}) | <a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>` }), "bottom-right");
  /* Only what the USER moved goes back to the 2D map */
  gl.on("movestart", e => {
    if (e.originalEvent) view3d.moved = true;
    view3dHideTip();
    closeCtxMenu();
  });
  gl.on("error", e => view3dTileError(e));
  gl.on("idle", () => { view3dBuildingsDrawn(); view3dRoofsSync(); view3dDrawOverlay(); });
  gl.on("moveend", view3dBuildingsLoad);
  gl.on("mousemove", e => view3dHover(e));
  gl.on("mouseout", view3dHideTip);
  gl.on("click", view3dClick);
  gl.on("contextmenu", view3dContextMenu);
  /* Not "load": that one waits for the tiles, and when they all fail (no
     network, no CORS) nothing repaints and it never comes.             */
  gl.once("style.load", () => {
    view3d.overlay = new deckgl.MapboxOverlay({ interleaved: true, layers: [] });
    gl.addControl(view3d.overlay);
    view3dSyncLens();
    view3dBasesSync(); /* what changed while the style was loading */
    refreshView3d();
    view3dBuildingsSync();
  });
  ui.back.focus();
}

function view3dTileError(e) {
  view3d.gl.triggerRepaint(); /* a failed tile repaints nothing by itself: "idle" must still come */
  if (e.sourceId === "buildings") view3dBuildingsTileError();
  const base = view3d.bases.find(b => b.id === e.sourceId);
  if (!base || view3d.failed.has(e.sourceId)) return;
  view3d.failed.add(e.sourceId);
  navMessage(tr("El mapa base «{name}» no se puede usar en la vista 3D (el servidor no responde o no permite pedirlo así).",
    { name: base.name }));
}

function leaveView3d() {
  view3dLoading = 0;
  view3dSetButton(false);
  if (view3dUi) { view3dUi.box.hidden = true; view3dUi.tip.hidden = true; }
  map.getContainer().inert = false;
  trackTimeIn3d(false);
  if (!view3d) return;
  closeCtxMenu(); /* its rows are those of this view */
  const { gl, moved, timer, frame, lookFrame } = view3d;
  const to = view2dCamera(gl.getCenter(), gl.getZoom(), gl.getBearing());
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  cancelAnimationFrame(lookFrame);
  view3dSkyStop();
  view3dBuildingsStop();
  view3d = null;
  gl.remove();
  if (moved) {
    map.setView(to.center, to.zoom, { animate: false });
    map.setBearing(to.bearing);
  }
  map.getContainer().focus();
}

/* Called by scheduleSave: any change of the tree may change what is seen */
function scheduleView3dRefresh() {
  if (!view3d) return;
  clearTimeout(view3d.timer);
  view3d.timer = setTimeout(refreshView3d, VIEW3D_REFRESH_MS);
}

function refreshView3d() {
  if (!view3d || !view3d.overlay) return;
  const origins = new Map(), records = serializeTree(origins);
  const scene = view3dScene(records, undefined, rec => view3dNodeId(origins.get(rec)));
  view3d.scene = scene;
  view3d.heights = "";
  view3d.gl.getSource("drape").setData({ type: "FeatureCollection", features: scene.drape });
  view3dMark();
  if (view3d.noticed) return;
  view3d.noticed = true;
  if (scene.hidden) {
    navMessage(tr("La vista 3D todavía no dibuja ortofotos, servicios de mapas, celdas de elevación ni leyendas: hay {n} capa(s) activas que solo se ven en 2D.",
      { n: scene.hidden }), { tone: "info" });
  }
  if (scene.truncated) {
    navMessage(tr("La vista 3D deja fuera {n} geometría(s): hay demasiados vértices activos. Desactiva capas para verlas.",
      { n: scene.truncated }));
  }
}

/* Heights above ground need the terrain under each vertex, known only once
   its tiles are in: "idle" calls this again, and it redraws only when the
   ground it read or the selection has changed (a redraw ends in another "idle"). */
function view3dDrawOverlay() {
  if (!view3d || !view3d.overlay || !view3d.scene) return;
  const { gl, scene, deckgl, marked } = view3d;
  const x = view3dExaggeration, read = [];
  const lift = (p, rel) => {
    if (!rel) return [p[0], p[1], p[2] * x];
    const ground = gl.queryTerrainElevation([p[0], p[1]]) || 0; /* already exaggerated */
    read.push(Math.round(ground));
    return [p[0], p[1], ground + p[2] * x];
  };
  const solids = scene.solids.map(s => ({ ...s, polygon: s.polygon.map(r => r.map(p => lift(p, s.rel))) }));
  const paths = scene.paths.map(s => ({ ...s, path: s.path.map(p => lift(p, s.rel)) }));
  const points = scene.points.map(s => ({ ...s, position: lift(s.position, s.rel) }));
  const key = `${x}:${[...marked].join()}:${read.join()}`;
  if (view3d.heights === key) return;
  view3d.heights = key;
  const picked = d => marked.has(d.node);
  view3d.sceneLayers = [
    /* SolidPolygonLayer and not PolygonLayer: the latter does not hand
       `_full3d` to the layer that triangulates, and vertical faces (the
       walls) came out with no triangles at all. No face culling: a wall is
       seen from either side. No depth write: translucent faces add up.  */
    new deckgl.SolidPolygonLayer({ id: "solids", data: solids, getPolygon: d => d.polygon, getFillColor: d => picked(d) ? view3dMarkFill(d.fill) : d.fill,
      _full3d: true, pickable: true, parameters: { cullMode: "none", depthWriteEnabled: false } }),
    new deckgl.PathLayer({ id: "paths", data: paths, getPath: d => d.path, getColor: d => picked(d) ? view3dRgba(VIEW3D_MARK_COLOR, 1) : d.color,
      getWidth: d => d.width + (picked(d) ? VIEW3D_MARK_EXTRA_PX : 0), widthUnits: "pixels", billboard: true, pickable: true }),
    new deckgl.ScatterplotLayer({ id: "points", data: points, getPosition: d => d.position, getFillColor: d => d.color,
      getRadius: d => picked(d) ? VIEW3D_MARK_RADIUS : 6, radiusUnits: "pixels", billboard: true, stroked: true,
      getLineColor: d => picked(d) ? view3dRgba(VIEW3D_MARK_COLOR, 1) : [255, 255, 255],
      lineWidthUnits: "pixels", getLineWidth: d => picked(d) ? VIEW3D_MARK_EXTRA_PX : 1.5, pickable: true })
  ];
  view3dSetLayers();
}

/* All that deck.gl draws: the roofs of the buildings (83-view3d-roofs.js) first, because the
   volumes of the user are translucent and are blended with what is painted already */
const view3dSetLayers = () => view3d.overlay.setProps({ layers: [...view3d.roofLayers, ...view3d.sceneLayers] });

function view3dApplyExaggeration() {
  if (!view3d || !view3d.overlay) return;
  const { gl } = view3d;
  gl.setTerrain({ source: "dem", exaggeration: view3dExaggeration });
  view3dBuildingsSync();
  view3dDrawOverlay();
}

function view3dHideTip() {
  if (!view3d) return;
  cancelAnimationFrame(view3d.frame); /* or a pending hit test shows it again */
  view3d.frame = 0;
  view3dUi.tip.hidden = true;
  view3d.gl.getCanvas().style.cursor = "";
  view3dSkyClearHover();
}

/* The name under the pointer, one hit test per frame. None while a button is
   down: the camera is being turned and a label jumping about gets in the way. */
function view3dHover(e) {
  if (!view3d) return;
  if (e.originalEvent.buttons) { view3dHideTip(); return; }
  view3d.pointer = e.point; /* the last one: a frame that is waiting must not answer for where the pointer was */
  if (view3d.frame) return;
  view3d.frame = requestAnimationFrame(() => {
    if (!view3d) return;
    view3d.frame = 0;
    const { gl, overlay } = view3d, { x, y } = view3d.pointer;
    const picked = overlay && overlay.pickObject({ x, y, radius: VIEW3D_HIT_PX });
    /* A building hides the ground behind it: it is asked before what is draped */
    const building = picked?.object ? null : view3dBuildingAt(x, y);
    const layer = picked?.object?.name ?? (building ? undefined : view3dDrapedAt(x, y)[0]?.properties.name);
    const name = layer ?? (building && buildingInfo ? buildingName(building.properties, CFG.BUILDING_FLOOR_M, !!view3dBuildingsColour()) : undefined);
    gl.getCanvas().style.cursor = layer === undefined ? "" : "pointer"; /* a click selects it */
    const tip = view3dUi.tip;
    /* Nothing of the data under the pointer: maybe a star of the sky (two lines). Not
       through a building, which says nothing unless its data were asked for   */
    const star = name || building ? (view3dSkyClearHover(), null) : view3dSkyStarAt(x, y);
    const text = name ?? star;
    tip.hidden = !text;
    tip.classList.toggle("star", !!star);
    tip.classList.toggle("building", layer === undefined && !!name);
    if (!text) return;
    tip.textContent = text;
    const { box } = view3dUi;
    const at = view3dTipPlace(x, y, tip.offsetWidth, tip.offsetHeight, box.clientWidth, box.clientHeight);
    tip.style.left = at.left + "px";
    tip.style.top = at.top + "px";
  });
}

/* Something asked the 2D map to go somewhere (🔍 of a row, a place search,
   a double click in the tree): the 3D camera follows. A mere resize does
   not move centre or zoom and is ignored.                                */
function view3dFollow() {
  if (!view3d) return;
  const { gl, seen } = view3d;
  const center = map.getCenter(), zoom = map.getZoom();
  if (zoom === seen.zoom && map.latLngToContainerPoint(center).distanceTo(map.latLngToContainerPoint(seen.center)) < 2) return;
  view3d.seen = { center, zoom };
  const to = view3dCamera(center, zoom, map.getBearing());
  /* Someone looking at the sky has to see the place they asked for */
  if (view3d.look) view3dLookTo(0, () => gl.easeTo(to));
  else gl.easeTo(to);
  view3d.moved = false;
}
map.on("moveend", view3dFollow);
