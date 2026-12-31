/* ================= Buildings of the 3D view =================
   The buildings around what the camera looks at, raised over the terrain, from
   the source chosen in Propiedades › Fuentes de datos (none by default: it is
   heavy traffic to a foreign server). Today, the INSPIRE WFS of the Spanish
   Cadastre: the ATOM files of the same data have no CORS header and weigh over
   100 MB for one city.

   THE CADASTRE GIVES NO HEIGHT, only the floors above ground of each part of a
   building: the height drawn is floors × CFG.BUILDING_FLOOR_M, and whatever
   shows it says «≈».

   Asked by blocks (zoom 17 tiles, some 230 m wide in Spain), the nearest first and
   a few at a time: a block of central Madrid weighs 2 MB and takes 5 s, and
   1 km² in one single request took 80 s. A block stays for the session.

   MapLibre draws them (fill-extrusion): one flat roof per part is all there is
   to know, and it stands each part on the terrain by itself. The volumes of the
   user, with a height per vertex, are deck.gl's (see view3d.md).

   No DOM is touched when this file loads. The pure part is tested in
   tests/view3dbuildings.js.                                              */

/* buildings:pure begin */
const BUILDING_SOURCES = [
  { id: "catastro", label: tr("Catastro (España)"), base: "https://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx", attrib: CADASTRE_ATTRIB }
];
const BUILDINGS_TILE_ZOOM = 17;
const BUILDINGS_MIN_ZOOM = 15;    /* MapLibre's: farther away it would be dozens of blocks */
const BUILDINGS_MAX_TILES = 16;   /* wanted at once: about 1 km² around the centre */
const BUILDINGS_KEEP_TILES = 48;  /* kept, drawn or not: some 30 000 parts at most */
const BUILDINGS_PARALLEL = 3;
const BUILDINGS_TIMEOUT = 45000;  /* per attempt: the service takes its time with a dense block */
const BUILDINGS_RETRY_MS = 30000; /* a block that failed is not asked again before this */
const BUILDINGS_MAX_VERTICES = 200000; /* per block; the densest of Madrid has some 15 000 */
const BUILDINGS_MAX_FLOORS = 200;
const BUILDINGS_SIGHT_M = 5000;   /* how far a building is pointed at against the sky */

const buildingSourceById = id => BUILDING_SOURCES.find(s => s.id === id) || null;

const buildingTileX = lon => (lon + 180) / 360 * 2 ** BUILDINGS_TILE_ZOOM;
const buildingTileY = lat =>
  (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** BUILDINGS_TILE_ZOOM;
const buildingTileKey = (lon, lat) => `${Math.floor(buildingTileX(lon))}/${Math.floor(buildingTileY(lat))}`;

/* The box of a block, in degrees */
function buildingTileBox(key) {
  const [x, y] = key.split("/").map(Number), n = 2 ** BUILDINGS_TILE_ZOOM;
  const lon = i => i / n * 360 - 180;
  const lat = j => Math.atan(Math.sinh(Math.PI * (1 - 2 * j / n))) * 180 / Math.PI;
  return { west: lon(x), east: lon(x + 1), north: lat(y), south: lat(y + 1) };
}

/* The blocks to have for a camera: those in sight, the nearest to the centre
   first, and no more than the cap. `view` is a box in degrees (a tilted camera
   sees up to the horizon: hence the cap).                                 */
function buildingTilesFor(center, view, max = BUILDINGS_MAX_TILES) {
  const cx = buildingTileX(center.lng), cy = buildingTileY(center.lat), reach = Math.ceil(Math.sqrt(max));
  const found = [];
  for (let x = Math.floor(cx) - reach; x <= cx + reach; x++) {
    for (let y = Math.floor(cy) - reach; y <= cy + reach; y++) {
      const key = `${x}/${y}`, b = buildingTileBox(key);
      if (b.east < view.west || b.west > view.east || b.north < view.south || b.south > view.north) continue;
      found.push({ key, far: Math.hypot(x + 0.5 - cx, y + 0.5 - cy) });
    }
  }
  return found.sort((a, b) => a.far - b.far).slice(0, max).map(t => t.key);
}

/* In EPSG:4326 the box of this WFS goes «lat,lon» */
function buildingsUrl(base, key) {
  const b = buildingTileBox(key);
  return `${base}?service=WFS&version=2.0.0&request=GetFeature&typenames=bu:BuildingPart&srsname=EPSG::4326`
    + `&bbox=${[b.south, b.west, b.north, b.east].map(v => v.toFixed(6)).join(",")}`;
}

/* One part of a building → a GeoJSON feature, or null when it has nothing above
   ground (a cellar, a yard) or cannot be trusted. Without knowing the order of
   the axes nothing is placed.                                             */
function parseBuildingPart(el, budget) {
  const id = (el.getAttribute("gml:id") || "").replace(/^ES\.SDGC\.BU\./, "");
  const floors = Number(text(el, "numberOfFloorsAboveGround") || NaN);
  if (!/^[\w.-]{1,80}$/.test(id) || !Number.isInteger(floors) || floors < 1 || floors > BUILDINGS_MAX_FLOORS) return null;
  const surface = firstByTag(el, "Surface");
  if (!surface || !/4326$/.test(surface.getAttribute("srsName") || "")) return null;
  const polygons = elsByTag(surface, "PolygonPatch").map(patch =>
    [firstByTag(patch, "exterior"), ...elsByTag(patch, "interior")].map(r => parsePosList(firstByTag(r, "posList"), budget)));
  if (!polygons.length) return null;
  const geometry = polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0] }
    : { type: "MultiPolygon", coordinates: polygons };
  return { type: "Feature", id, properties: { id, floors }, bbox: buildingBox(geometry), geometry };
}

const buildingPolygons = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

function buildingBox(geometry) {
  let w = 180, e = -180, s = 90, n = -90;
  for (const [lon, lat] of buildingPolygons(geometry).flatMap(p => p[0])) {
    w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  return [w, s, e, n];
}

/* The block a part belongs to: the one with the centre of its box. The service
   gives a part to every block it touches, so this is what keeps it from being
   drawn twice without having to remember who brought it.                   */
const buildingHome = ([w, s, e, n]) => buildingTileKey((w + e) / 2, (s + n) / 2);

/* The answer for one block. «No records» (the sea, the Basque Country and Navarre,
   which have cadastres of their own) comes as an exception with HTTP 200, and is
   an answer: a block without buildings.                                    */
function parseBuildings(doc, key) {
  const refused = owsError(doc);
  if (refused) {
    if (/no records/i.test(refused.message)) return [];
    throw refused;
  }
  if (!/(^|:)FeatureCollection$/.test(doc.documentElement.nodeName)) throw new Error(tr("respuesta con un formato inesperado"));
  const budget = { left: BUILDINGS_MAX_VERTICES }, byId = new Map();
  for (const el of elsByTag(doc, "BuildingPart")) {
    let f = null;
    try { f = parseBuildingPart(el, budget); } catch { /* one bad part does not take the block with it */ }
    if (f && buildingHome(f.bbox) === key) byId.set(f.id, f);
  }
  return [...byId.values()];
}

/* The first part that a ray meets, or null. `cam` is { lng, lat, alt } in metres
   above sea level, `dir` a unit vector (east, north, up), `reach` how far it goes
   (the ground behind the pointer), `ground(feature)` the altitude of the terrain
   it stands on (slow to ask: only for the parts the ray crosses). Seen from above, the ray is a line that goes in and out of each
   footprint; it meets the part if, somewhere inside, it is under its roof.
   Our own because MapLibre's queryRenderedFeatures ignores the terrain for an
   extrusion: in Madrid it looked for the buildings 650 m under where they are. */
function buildingAtRay(features, cam, dir, reach, floorM, ground) {
  const ky = 111320, kx = ky * Math.cos(cam.lat * Math.PI / 180);
  const dx = dir[0] || 1e-9, dy = dir[1], dz = dir[2]; /* straight down it is still a line */
  const flat = p => [(p[0] - cam.lng) * kx, (p[1] - cam.lat) * ky];
  const side = ([x, y]) => dx * y - dy * x;
  let best = null, far = reach;
  for (const f of features) {
    const [w, s, e, n] = f.bbox, a = flat([w, s]), b = flat([e, n]);
    const sides = [a, b, [a[0], b[1]], [b[0], a[1]]].map(side);
    if (Math.min(...sides) > 0 || Math.max(...sides) < 0) continue;
    const cuts = [];
    for (const ring of buildingPolygons(f.geometry).flat()) {
      for (let i = 1; i < ring.length; i++) {
        const p = flat(ring[i - 1]), q = flat(ring[i]), sp = side(p), sq = side(q);
        if ((sp > 0) === (sq > 0)) continue;
        const t = sp / (sp - sq);
        cuts.push(((p[0] + (q[0] - p[0]) * t) * dx + (p[1] + (q[1] - p[1]) * t) * dy) / (dx * dx + dy * dy));
      }
    }
    cuts.sort((x, y) => x - y);
    if (!cuts.length || cuts[cuts.length - 1] < 0 || cuts[0] >= far) continue;
    const roof = ground(f) + f.properties.floors * floorM;
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const into = Math.max(0, cuts[i]), out = cuts[i + 1];
      if (out < 0) continue;
      const over = cam.alt + into * dz - roof; /* still over the roof when it comes in */
      const at = over <= 0 ? into : dz < 0 ? into + over / -dz : Infinity;
      if (at <= out && at < far) { best = f; far = at; }
    }
  }
  return best;
}

/* What the pointer says: the height is an estimate and is written as one */
function buildingName({ id, floors }, floorM) {
  const rc = id.replace(/_part\w*$/, ""), m = Math.round(floors * floorM);
  return trn(floors, "Edificio de {n} planta (≈ {m} m) · {rc}", "Edificio de {n} plantas (≈ {m} m) · {rc}", { m, rc });
}
/* buildings:pure end */

let buildingSource = null;       /* an id of BUILDING_SOURCES, or null: none */
const buildingTiles = new Map(); /* block → its features, for the session; the last used, at the end */

/* `view3d.buildings`: what lives as long as the view is open. `ground` is the
   terrain under the parts pointed at, forgotten when the map is drawn again
   (another camera brings terrain of another detail).                      */
const view3dBuildingsNew = () => ({ want: [], jobs: new Map(), drawn: new Set(), ground: new Map(), failed: new Map(), warned: false });

const view3dBuildingsHeight = () => ["*", ["get", "floors"], CFG.BUILDING_FLOOR_M * view3dExaggeration];

/* Puts in the view what the setting says. Called when the style is ready and when
   the source, the metres per floor or the exaggeration change.                    */
function view3dBuildingsSync() {
  if (!view3d || !view3d.overlay) return;
  const { gl } = view3d, source = buildingSourceById(buildingSource), there = !!gl.getLayer("buildings");
  if (!source) {
    view3dBuildingsStop();
    if (there) { gl.removeLayer("buildings"); gl.removeSource("buildings"); }
    view3d.buildings = view3dBuildingsNew();
    view3dBuildingsStatus();
    return;
  }
  if (there) {
    gl.setPaintProperty("buildings", "fill-extrusion-height", view3dBuildingsHeight());
  } else {
    gl.addSource("buildings", { type: "geojson", tolerance: 0, attribution: source.attrib,
      data: { type: "FeatureCollection", features: [] } });
    /* Before deck.gl's layers: they write no depth, so what is drawn after a
       translucent volume would cover it even from behind                    */
    const order = gl.getLayersOrder();
    gl.addLayer({ id: "buildings", type: "fill-extrusion", source: "buildings", paint: {
      "fill-extrusion-color": ["interpolate", ["linear"], ["get", "floors"], 1, "#ddd6c9", 8, "#c9bfae", 25, "#a99d8b"],
      "fill-extrusion-height": view3dBuildingsHeight() } }, order[order.indexOf("drape-point") + 1]);
  }
  view3dBuildingsLoad();
}

/* The camera has stopped: what it looks at now */
function view3dBuildingsLoad() {
  if (!view3d || !view3d.gl.getLayer("buildings")) return;
  const { gl, buildings: b } = view3d;
  const box = gl.getBounds();
  b.want = gl.getZoom() < BUILDINGS_MIN_ZOOM ? [] : buildingTilesFor(gl.getCenter(),
    { west: box.getWest(), east: box.getEast(), south: box.getSouth(), north: box.getNorth() });
  for (const [key, job] of b.jobs) if (!b.want.includes(key)) view3dBuildingsDrop(key, job);
  for (const [key, at] of b.failed) if (performance.now() - at > BUILDINGS_RETRY_MS) b.failed.delete(key);
  for (const key of b.want) if (buildingTiles.has(key)) view3dBuildingsDraw(key);
  view3dBuildingsPump();
}

function view3dBuildingsDrop(key, job) {
  job.gone = true; /* noted here and not read from the abort: see the arcgis learning */
  job.ctl.abort();
  view3d.buildings.jobs.delete(key);
}

function view3dBuildingsStop() {
  for (const [key, job] of view3d.buildings.jobs) view3dBuildingsDrop(key, job);
}

const view3dBuildingsPending = b => b.want.filter(key => !buildingTiles.has(key) && !b.failed.has(key));

function view3dBuildingsPump() {
  const b = view3d.buildings;
  for (const key of view3dBuildingsPending(b)) {
    if (b.jobs.size >= BUILDINGS_PARALLEL) break;
    if (!b.jobs.has(key)) view3dBuildingsFetch(key);
  }
  view3dBuildingsStatus();
}

async function view3dBuildingsFetch(key) {
  const b = view3d.buildings, job = { ctl: new AbortController(), gone: false };
  b.jobs.set(key, job);
  try {
    const doc = await cadastreGet(buildingsUrl(buildingSourceById(buildingSource).base, key),
      { signal: job.ctl.signal, timeout: BUILDINGS_TIMEOUT });
    if (job.gone) return;
    buildingTiles.set(key, parseBuildings(doc, key));
    view3dBuildingsDraw(key);
  } catch (err) {
    if (job.gone) return;
    b.failed.set(key, performance.now());
    if (!b.warned) {
      b.warned = true;
      navMessage(tr("Edificios de la vista 3D: el Catastro no ha dado alguna zona ({reason}). Se volverá a pedir al mover la cámara.",
        { reason: cadastreWhy(err, BUILDINGS_TIMEOUT) }));
    }
  }
  b.jobs.delete(key);
  view3dBuildingsPump();
}

/* Adds a block to the scene, and takes out the ones used longest ago */
function view3dBuildingsDraw(key) {
  const { gl, buildings: b } = view3d, source = gl.getSource("buildings");
  const features = buildingTiles.get(key);
  buildingTiles.delete(key);
  buildingTiles.set(key, features);
  if (!b.drawn.has(key)) {
    b.drawn.add(key);
    /* Each feature carries its own `id`. NOT `promoteId`: MapLibre 5.24 forgets
       it when it joins two updates still waiting, all the features end up
       with the same key and whole blocks vanished without an error         */
    if (features.length) source.updateData({ add: features });
  }
  for (const [old, gone] of buildingTiles) {
    if (buildingTiles.size <= BUILDINGS_KEEP_TILES) break;
    if (b.want.includes(old)) continue;
    buildingTiles.delete(old);
    if (b.drawn.delete(old) && gone.length) source.updateData({ remove: gone.map(f => f.id) });
  }
}

/* The building under the pointer (pixels of the 3D box), or null */
function view3dBuildingAt(x, y) {
  const { gl, buildings: b } = view3d;
  if (!b.drawn.size) return null;
  const box = gl.getContainer(), h = box.clientHeight, tan = Math.tan(gl.transform.fov * Math.PI / 360);
  const { right, up, fwd } = skyCameraBasis(gl.getBearing(), gl.getPitch());
  const nx = (2 * x - box.clientWidth) / h * tan, ny = (1 - 2 * y / h - skyLensShift(gl.getPadding(), h)) * tan;
  const v = fwd.map((c, i) => c + right[i] * nx + up[i] * ny), len = Math.hypot(...v), dir = v.map(c => c / len);
  const eye = gl.transform.getCameraLngLat(), alt = gl.transform.getCameraAltitude();
  /* What is behind a hill is not pointed at: the ray ends in the ground (5 m more, for the rounding) */
  const end = dir[2] < 0 ? gl.unproject([x, y]) : null;
  const height = (lon, lat) => gl.queryTerrainElevation([lon, lat]) || 0; /* already exaggerated */
  const reach = end ? Math.hypot(eye.distanceTo(end), alt - height(end.lng, end.lat)) + 5 : BUILDINGS_SIGHT_M;
  const ground = f => {
    if (!b.ground.has(f)) b.ground.set(f, height((f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2));
    return b.ground.get(f);
  };
  return buildingAtRay([...b.drawn].flatMap(key => buildingTiles.get(key)), { lng: eye.lng, lat: eye.lat, alt }, dir,
    reach, CFG.BUILDING_FLOOR_M * view3dExaggeration, ground);
}

/* A line in the bar: why there are no buildings yet, or no more of them */
function view3dBuildingsStatus() {
  const b = view3d.buildings, left = view3dBuildingsPending(b).length;
  view3dUi.buildings.textContent = !buildingSource ? ""
    : !b.want.length ? tr("Edificios: hay que acercarse más")
    : left ? trn(left, "Edificios: falta {n} zona…", "Edificios: faltan {n} zonas…")
    : b.want.every(key => buildingTiles.has(key) && !buildingTiles.get(key).length) ? tr("Edificios: el Catastro no tiene datos aquí")
    : "";
}
