/* ================= Buildings of the 3D view =================
   The buildings around what the camera looks at, raised over the terrain, from
   the source chosen in Propiedades › Fuentes de datos:

   - OPENSTREETMAP (the default, asked for by the user), from the vector tiles of
     OpenFreeMap: no key, no quota, the whole world. MapLibre asks for them and
     draws them by itself. Their height is `render_height`: the one tagged, or
     floors × 3.66 m, or 5 m when nobody has written either.
   - THE SPANISH CADASTRE, from its INSPIRE WFS: the ATOM files of the same data
     have no CORS header and weigh over 100 MB for one city. It has the floors of
     every part of every building, and NO HEIGHT: the one drawn is floors ×
     CFG.BUILDING_FLOOR_M.

   Whatever shows a height says «≈». The rest of this comment is the Cadastre's.

   Coloured by use or by age, if Propiedades says so: both are in another type of
   its service (`bu:Building`), which refuses to give the two in one request. So it
   is a second one per block, made only when a colour is chosen and after the
   shapes, which wait in the neutral colour.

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
  { id: "osm", label: tr("OpenStreetMap (todo el mundo)"), base: "https://tiles.openfreemap.org/planet", minZoom: 14, tiles: true,
    attrib: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> '
      + '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> '
      + '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' },
  { id: "catastro", label: tr("Catastro (España)"), base: "https://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx", minZoom: 15, attrib: CADASTRE_ATTRIB }
];
const BUILDING_SOURCE_DEFAULT = "osm";
const BUILDINGS_NO_HEIGHT_M = 5; /* what OpenMapTiles writes for a building without height or floors */
const BUILDINGS_TILE_ZOOM = 17;
const BUILDINGS_MAX_TILES = 16;   /* wanted at once: about 1 km² around the centre */
const BUILDINGS_KEEP_TILES = 48;  /* kept, drawn or not: some 30 000 parts at most */
const BUILDINGS_PARALLEL = 3;
const BUILDINGS_TIMEOUT = 45000;  /* per attempt: the service takes its time with a dense block */
const BUILDINGS_RETRY_MS = 30000; /* a block that failed is not asked again before this */
const BUILDINGS_MAX_VERTICES = 200000; /* per block; the densest of Madrid has some 15 000 */
const BUILDINGS_MAX_FLOORS = 200;
const BUILDINGS_SIGHT_M = 5000;   /* how far a building is pointed at against the sky */

const BUILDINGS_MIN_YEAR = 1000;  /* the Cadastre says 979 of a shop in the Puerta del Sol */
const BUILDING_NO_DATA = "#a3a3a3";

/* What the buildings can be coloured by. Whoever does not see red or green tells apart
   any two colours of a list, and the grey of «no data» too (8 or more in OKLab with
   the Machado simulation); the ages also go from dark to light.
   A use is the beginning of its code in the INSPIRE list (`4_2_retail`), and
   an age, its first year                                                  */
const BUILDING_COLOURS = [
  { id: "use", label: tr("Por uso"), title: tr("Uso principal del edificio"), classes: [
    { from: "1_", color: "#f09a04", label: tr("Vivienda") },
    { from: "4_2_", color: "#853d2c", label: tr("Comercio") },
    { from: "4_1_", color: "#14cafb", label: tr("Oficinas") },
    { from: "4_3_", color: "#3362bd", label: tr("Servicio público") },
    { from: "3_", color: "#c564fb", label: tr("Industria") },
    { from: "2_", color: "#2b8c05", label: tr("Agrario") }] },
  { id: "age", label: tr("Por antigüedad"), title: tr("Año de construcción o de la última reforma"), classes: [
    { from: BUILDINGS_MIN_YEAR, color: "#2b3478", label: tr("Antes de {year}", { year: 1900 }) },
    { from: 1900, color: "#6c45a0", label: "1900-1939" },
    { from: 1940, color: "#b04a86", label: "1940-1959" },
    { from: 1960, color: "#e0705a", label: "1960-1979" },
    { from: 1980, color: "#f5a94c", label: "1980-1999" },
    { from: 2000, color: "#f9e46b", label: tr("Desde {year}", { year: 2000 }) }] }
];

const buildingColourById = id => BUILDING_COLOURS.find(c => c.id === id) || null;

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
function buildingsUrl(base, key, type = "BuildingPart") {
  const b = buildingTileBox(key);
  return `${base}?service=WFS&version=2.0.0&request=GetFeature&typenames=bu:${type}&srsname=EPSG::4326`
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

/* The elements of one type in the answer for one block. «No records» (the sea, the Basque
   Country and Navarre, which have cadastres of their own) comes as an exception with
   HTTP 200, and is an answer: a block without buildings.                   */
function buildingElements(doc, type) {
  const refused = owsError(doc);
  if (refused) {
    if (/no records/i.test(refused.message)) return [];
    throw refused;
  }
  if (!/(^|:)FeatureCollection$/.test(doc.documentElement.nodeName)) throw new Error(tr("respuesta con un formato inesperado"));
  return elsByTag(doc, type);
}

function parseBuildings(doc, key) {
  const budget = { left: BUILDINGS_MAX_VERTICES }, byId = new Map();
  for (const el of buildingElements(doc, "BuildingPart")) {
    let f = null;
    try { f = parseBuildingPart(el, budget); } catch { /* one bad part does not take the block with it */ }
    if (f && buildingHome(f.bbox) === key) byId.set(f.id, f);
  }
  return [...byId.values()];
}

/* Cadastral reference → { use, year } of the buildings of one block: the use as the `from`
   of its class ("" when it is none of them) and the year, 0 when it cannot be right.
   The year is that of `end`, the last work, and not of `beginning`, the oldest part
   (decided by the user: a building of 1920 rebuilt in 2016 is of 2016)     */
function parseBuildingFacts(doc, now = new Date().getFullYear()) {
  const facts = new Map(), uses = buildingColourById("use").classes;
  for (const el of buildingElements(doc, "Building")) {
    const code = text(el, "currentUse") || "", year = Number((/^\s*(\d{1,4})-/.exec(text(el, "end") || "") || [])[1]);
    facts.set(buildingRef(el.getAttribute("gml:id") || ""), { use: uses.find(u => code.trim().startsWith(u.from))?.from || "",
      year: year >= BUILDINGS_MIN_YEAR && year <= now ? year : 0 });
  }
  return facts;
}

/* The cadastral reference in the id of a building or of one of its parts */
const buildingRef = id => id.replace(/^ES\.SDGC\.BU\./, "").replace(/_part\w*$/, "");

/* The class a building is in, or null: no data */
const buildingClass = (colour, { use, year }) => (colour.id === "use" ? colour.classes.find(c => c.from === use)
  : colour.classes.findLast(c => c.from <= year)) || null;

/* The colour of each building, as MapLibre wants it. One without `use` is still
   waiting for its data: the neutral colour, that goes by its floors        */
function buildingColourPaint(colour, floors) {
  const neutral = ["interpolate", ["linear"], floors, 1, "#ddd6c9", 8, "#c9bfae", 25, "#a99d8b"];
  if (!colour) return neutral;
  const classes = colour.classes;
  return ["case", ["!", ["has", "use"]], neutral, colour.id === "use"
    ? ["match", ["get", "use"], ...classes.flatMap(c => [c.from, c.color]), BUILDING_NO_DATA]
    : ["step", ["get", "year"], BUILDING_NO_DATA, ...classes.flatMap(c => [c.from, c.color])]];
}

/* The first part that a ray meets, or null. `cam` is { lng, lat, alt } in metres
   above sea level, `dir` a unit vector (east, north, up), `reach` how far it goes
   (the ground behind the pointer), `ground(feature)` the altitude of the terrain
   it stands on (slow to ask: only for the parts the ray crosses) and `rise(feature)`
   its [base, top] over it. Seen from above, the ray is a line that goes in and out
   of each footprint; it meets the part if, somewhere inside, it is under its roof
   and not under its base (a bridge between two towers).
   Our own because MapLibre's queryRenderedFeatures ignores the terrain for an
   extrusion: in Madrid it looked for the buildings 650 m under where they are. */
function buildingAtRay(features, cam, dir, reach, rise, ground) {
  const ky = 111320, kx = ky * Math.cos(cam.lat * Math.PI / 180);
  const dx = dir[0] || 1e-9, dy = dir[1], dz = dir[2]; /* straight down it is still a line */
  const flat = p => [(p[0] - cam.lng) * kx, (p[1] - cam.lat) * ky];
  const side = ([x, y]) => dx * y - dy * x;
  const crossed = [];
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
    if (cuts.length && cuts[cuts.length - 1] >= 0 && cuts[0] < reach) crossed.push({ f, cuts });
  }
  /* The nearest first: the ground of what is behind the one it meets is not asked */
  crossed.sort((a, b) => a.cuts[0] - b.cuts[0]);
  let best = null, far = reach;
  for (const { f, cuts } of crossed) {
    if (cuts[0] >= far) break;
    const [base, top] = rise(f), stands = ground(f), roof = stands + top;
    const under = base > 0 ? stands + base : -Infinity; /* on the ground there is no underneath */
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const into = Math.max(0, cuts[i]), out = cuts[i + 1];
      if (out < 0) continue;
      const alt = cam.alt + into * dz; /* when it comes in: still over the roof, or under the base? */
      const at = alt > roof ? (dz < 0 ? into + (roof - alt) / dz : Infinity)
        : alt < under ? (dz > 0 ? into + (under - alt) / dz : Infinity) : into;
      if (at <= out && at < far) { best = f; far = at; }
    }
  }
  return best;
}

/* [base, top] of a building in metres over its ground */
const buildingRise = (p, floorM) => (p.floors ? [0, p.floors * floorM] : [Number(p.render_min_height) || 0, Number(p.render_height) || 0]);

/* One feature of a vector tile → its buildings, each with its box. The tiles join
   into a single feature all the buildings of the same height, and each one stands
   on its own piece of ground                                               */
const buildingsOfFeature = ({ geometry, properties }) => (!/Polygon$/.test(geometry.type) ? []
  : buildingPolygons(geometry).map(coordinates => {
    const alone = { type: "Polygon", coordinates };
    return { geometry: alone, properties, bbox: buildingBox(alone) };
  }));

/* What the pointer says: the height is an estimate and is written as one. OpenStreetMap's
   tiles bring no name or reference, and their 5 m mean that nobody knows. With
   `facts`, also its use and its year, in another line, if they have come    */
function buildingName({ id, floors, render_height: height, use, year }, floorM, facts = false) {
  if (!floors) {
    return Number(height) === BUILDINGS_NO_HEIGHT_M ? tr("Edificio sin altura en OpenStreetMap (se dibuja a {m} m)", { m: BUILDINGS_NO_HEIGHT_M })
      : tr("Edificio (≈ {m} m)", { m: Number(height) || 0 });
  }
  const rc = buildingRef(id), m = Math.round(floors * floorM), kind = facts && buildingClass(buildingColourById("use"), { use });
  const more = [kind && kind.label, facts && year && tr("construido o reformado en {year}", { year })].filter(Boolean).join(" · ");
  return trn(floors, "Edificio de {n} planta (≈ {m} m) · {rc}", "Edificio de {n} plantas (≈ {m} m) · {rc}", { m, rc }) + (more && "\n" + more);
}
/* buildings:pure end */

let buildingSource = BUILDING_SOURCE_DEFAULT; /* an id of BUILDING_SOURCES, or null: none */
let buildingInfo = false; /* the pointer says the data of a building (Propiedades) */
let buildingColour = null; /* an id of BUILDING_COLOURS, or null: the neutral one */
const buildingTiles = new Map(); /* block → its features, for the session; the last used, at the end */
const buildingTold = new Set();  /* the blocks of those whose features have their use and year */
/* A job asks for the shapes of a block; with one of these before its key, for something else of it */
const BUILDING_FACTS = "facts:"; /* the use and year of its buildings */
const BUILDING_ROOF = "roof:";   /* the photograph of its roofs (83-view3d-roofs.js) */
const buildingJobBlock = job => job.replace(/^\w+:/, "");

/* `view3d.buildings`: what lives as long as the view is open. `ground` is the
   terrain under the parts pointed at, forgotten when the map is drawn again
   (another camera brings terrain of another detail). `source` is the one that is
   drawn, `photo` whether with photographed roofs, and `read` the buildings of each
   vector tile in sight.                                                    */
const view3dBuildingsNew = (source = null, photo = false) => ({ source, photo, roofs: new Map(), read: new Map(), reading: 0, want: [], jobs: new Map(), drawn: new Set(), ground: new Map(), failed: new Map(), warned: false });

/* What the buildings on screen are coloured by, or null. Only the Cadastre knows */
const view3dBuildingsColour = (source = view3d.buildings.source) => (source && !source.tiles ? buildingColourById(buildingColour) : null);

/* The heights of the layer, exaggerated like the terrain, and its colour, as MapLibre wants them */
const view3dBuildingsPaint = source => (source.tiles ? {
  "fill-extrusion-color": buildingColourPaint(null, ["/", ["coalesce", ["get", "render_height"], 0], 3.66]),
  "fill-extrusion-base": ["*", ["coalesce", ["get", "render_min_height"], 0], view3dExaggeration],
  "fill-extrusion-height": ["*", ["coalesce", ["get", "render_height"], 0], view3dExaggeration]
} : {
  "fill-extrusion-color": buildingColourPaint(view3dBuildingsColour(source), ["get", "floors"]),
  "fill-extrusion-height": ["*", ["get", "floors"], CFG.BUILDING_FLOOR_M * view3dExaggeration]
});

/* An outline whose parts are drawn on their own would swallow them */
const VIEW3D_BUILDINGS_FILTER = ["!=", ["get", "hide_3d"], true];

/* The map has been drawn: reads the buildings of the tiles that are new, for the
   pointer. One tile per task: the six of the centre of Madrid have 29 000
   buildings, and all at once was a pause on the first move of the mouse. `tile`
   is what MapLibre adds to each feature it gives                          */
function view3dBuildingsDrawn() {
  const { gl, buildings: b } = view3d;
  b.ground.clear();
  if (!b.source?.tiles || !gl.getLayer("buildings")) return;
  const tiles = new Map();
  for (const f of gl.querySourceFeatures("buildings", { sourceLayer: "building", filter: VIEW3D_BUILDINGS_FILTER })) {
    const key = `${f.tile.z}/${f.tile.x}/${f.tile.y}`;
    if (tiles.has(key)) tiles.get(key).push(f); else tiles.set(key, [f]);
  }
  for (const key of b.read.keys()) if (!tiles.has(key)) b.read.delete(key);
  const left = [...tiles].filter(([key]) => !b.read.has(key));
  const next = () => {
    if (!left.length) return;
    const [key, features] = left.shift();
    b.read.set(key, features.flatMap(buildingsOfFeature));
    b.reading = setTimeout(next);
  };
  clearTimeout(b.reading);
  b.reading = setTimeout(next);
}

/* Puts in the view what the setting says. Called when the style is ready and when
   the source, the colour, the metres per floor or the exaggeration change.        */
function view3dBuildingsSync() {
  if (!view3d || !view3d.overlay) return;
  const { gl } = view3d, source = buildingSourceById(buildingSource), photo = view3dRoofsOn(source);
  /* With photographs it is another source: the credit of a source cannot be changed */
  if (view3d.buildings.source !== source || view3d.buildings.photo !== photo) {
    view3dBuildingsStop();
    if (gl.getLayer("buildings")) { gl.removeLayer("buildings"); gl.removeSource("buildings"); }
    view3d.buildings = view3dBuildingsNew(source, photo);
  }
  view3dBuildingsLegend();
  view3dRoofsSync();
  if (!source) { view3dBuildingsStatus(); return; }
  const paint = view3dBuildingsPaint(source);
  if (gl.getLayer("buildings")) {
    for (const [name, value] of Object.entries(paint)) gl.setPaintProperty("buildings", name, value);
  } else {
    /* `minzoom`: a tilted camera asks for tiles of the horizon at lower levels, that
       have no buildings and weigh the same. Our own `attribution`, and not the HTML
       that the server sends                                                  */
    gl.addSource("buildings", source.tiles ? { type: "vector", url: source.base, minzoom: 13, attribution: source.attrib }
      : { type: "geojson", tolerance: 0, attribution: photo ? `${source.attrib} | ${PNOA_CREDIT}` : source.attrib, data: { type: "FeatureCollection", features: [] } });
    /* Before deck.gl's layers: they write no depth, so what is drawn after a
       translucent volume would cover it even from behind                    */
    const order = gl.getLayersOrder();
    gl.addLayer({ id: "buildings", type: "fill-extrusion", source: "buildings", minzoom: source.minZoom,
      ...(source.tiles && { "source-layer": "building", filter: VIEW3D_BUILDINGS_FILTER }), paint }, order[order.indexOf("drape-point") + 1]);
  }
  view3dBuildingsLoad();
}

/* What each colour means, over the view: without it they say nothing */
function view3dBuildingsLegend() {
  const colour = view3dBuildingsColour(), box = view3dUi.legend;
  box.hidden = !colour;
  if (!colour) return;
  const title = document.createElement("strong");
  title.textContent = colour.title;
  box.replaceChildren(title, ...[...colour.classes, { color: BUILDING_NO_DATA, label: tr("Sin datos") }].map(c => {
    const row = document.createElement("span"), swatch = document.createElement("i");
    swatch.style.background = c.color;
    row.append(swatch, c.label);
    return row;
  }));
}

/* The camera has stopped: what it looks at now. The tiles, MapLibre asks for */
function view3dBuildingsLoad() {
  if (!view3d || !view3d.gl.getLayer("buildings")) return;
  const { gl, buildings: b } = view3d;
  if (b.source.tiles) { view3dBuildingsStatus(); return; }
  const box = gl.getBounds();
  b.want = gl.getZoom() < b.source.minZoom ? [] : buildingTilesFor(gl.getCenter(),
    { west: box.getWest(), east: box.getEast(), south: box.getSouth(), north: box.getNorth() });
  const asks = view3dBuildingsPending(b);
  for (const [key, job] of b.jobs) if (!asks.includes(key)) view3dBuildingsDrop(key, job);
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
  clearTimeout(view3d.buildings.reading);
  for (const [key, job] of view3d.buildings.jobs) view3dBuildingsDrop(key, job);
}

/* What a job brings has come */
const view3dBuildingsCame = (b, job) => (job.startsWith(BUILDING_FACTS) ? buildingTold : job.startsWith(BUILDING_ROOF) ? b.roofs : buildingTiles)
  .has(buildingJobBlock(job));

/* What is left to ask, in order: the shapes of the blocks wanted and then, of those that
   have any building, the photographs and the use and year, if the settings say so */
function view3dBuildingsPending(b) {
  const built = b.want.filter(key => !b.failed.has(key) && buildingTiles.get(key)?.length !== 0);
  return [...b.want, ...(b.photo ? built : []).map(key => BUILDING_ROOF + key),
    ...(view3dBuildingsColour(b.source) ? built : []).map(key => BUILDING_FACTS + key)]
    .filter(job => !view3dBuildingsCame(b, job) && !b.failed.has(job));
}

function view3dBuildingsPump() {
  const b = view3d.buildings;
  const going = photo => [...b.jobs.keys()].filter(job => job.startsWith(BUILDING_ROOF) === photo).length;
  for (const job of view3dBuildingsPending(b)) {
    /* The photographs are of another server: they do not wait for the Cadastre */
    const photo = job.startsWith(BUILDING_ROOF);
    if (b.jobs.has(job) || going(photo) >= (photo ? ROOFS_PARALLEL : BUILDINGS_PARALLEL)) continue;
    if (job === buildingJobBlock(job) || buildingTiles.has(buildingJobBlock(job))) view3dBuildingsFetch(job); /* the rest, with its shapes in */
  }
  view3dBuildingsStatus();
}

/* What a job asks for, and puts in its place once it has come */
async function view3dBuildingsAsk(key, signal) {
  const b = view3d.buildings, block = buildingJobBlock(key), ask = type =>
    cadastreGet(buildingsUrl(b.source.base, block, type), { signal, timeout: BUILDINGS_TIMEOUT });
  if (key.startsWith(BUILDING_ROOF)) {
    const frame = roofFrame(block, buildingTiles.get(block)), photo = await roofPhoto(frame, signal);
    return () => view3dRoofsAdd(block, frame, photo);
  }
  if (key.startsWith(BUILDING_FACTS)) {
    const facts = parseBuildingFacts(await ask("Building"));
    return () => { view3dBuildingsTell(block, facts); view3dBuildingsDraw(block); };
  }
  const parts = parseBuildings(await ask("BuildingPart"), block);
  return () => { buildingTiles.set(block, parts); view3dBuildingsDraw(block); };
}

async function view3dBuildingsFetch(key) {
  const b = view3d.buildings, job = { ctl: new AbortController(), gone: false };
  b.jobs.set(key, job);
  try {
    const put = await view3dBuildingsAsk(key, job.ctl.signal);
    if (job.gone) return;
    put();
  } catch (err) {
    if (job.gone) return;
    b.failed.set(key, performance.now());
    if (!b.warned) {
      b.warned = true;
      const roof = key.startsWith(BUILDING_ROOF), reason = cadastreWhy(err, roof ? ROOF_TIMEOUT : BUILDINGS_TIMEOUT);
      navMessage(roof ? tr("Edificios de la vista 3D: no ha llegado la foto de los tejados (PNOA) de alguna zona ({reason}). Se volverá a pedir al mover la cámara.", { reason })
        : key.startsWith(BUILDING_FACTS) ? tr("Edificios de la vista 3D: el Catastro no ha dado el uso y el año de alguna zona ({reason}). Se volverán a pedir al mover la cámara.", { reason })
        : tr("Edificios de la vista 3D: el Catastro no ha dado alguna zona ({reason}). Se volverá a pedir al mover la cámara.", { reason }));
    }
  }
  b.jobs.delete(key);
  view3dBuildingsPump();
}

/* Writes in each part the use and year of its building, and has the block drawn again:
   adding a feature whose `id` is there already puts it in place of the old one */
function view3dBuildingsTell(key, facts) {
  for (const f of buildingTiles.get(key)) Object.assign(f.properties, facts.get(buildingRef(f.id)) || { use: "", year: 0 });
  buildingTold.add(key);
  view3d.buildings.drawn.delete(key);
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
    buildingTold.delete(old);
    b.roofs.delete(old);
    if (b.drawn.delete(old) && gone.length) source.updateData({ remove: gone.map(f => f.id) });
  }
}

/* A tile, or the index of all of them, did not come: told once */
function view3dBuildingsTileError() {
  const b = view3d.buildings;
  if (b.warned || !b.source) return;
  b.warned = true;
  navMessage(tr("Edificios de la vista 3D: no han llegado los de OpenStreetMap (el servidor de OpenFreeMap no responde). Se piden de nuevo al volver a abrir la vista."));
}

/* The buildings that are drawn. One over the edge of two tiles comes in pieces, a
   piece in each: for a ray it is the same                                  */
function view3dBuildingsSeen() {
  const { gl, buildings: b } = view3d;
  if (!b.source || gl.getZoom() < b.source.minZoom) return [];
  return b.source.tiles ? [...b.read.values()].flat() : [...b.drawn].flatMap(key => buildingTiles.get(key));
}

/* The building under the pointer (pixels of the 3D box), or null */
function view3dBuildingAt(x, y) {
  const { gl, buildings: b } = view3d, features = view3dBuildingsSeen();
  if (!features.length) return null;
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
  const rise = f => buildingRise(f.properties, CFG.BUILDING_FLOOR_M).map(m => m * view3dExaggeration);
  return buildingAtRay(features, { lng: eye.lng, lat: eye.lat, alt }, dir, reach, rise, ground);
}

/* A line in the bar: why there are no buildings yet, or no more of them. Only for
   the Cadastre, which was chosen: the tiles come with nobody asking, and «get closer»
   would always be there for who looks at an airspace from far away         */
function view3dBuildingsStatus() {
  const b = view3d.buildings, pending = view3dBuildingsPending(b);
  const roofs = pending.filter(job => job.startsWith(BUILDING_ROOF)), blocks = pending.filter(job => !job.startsWith(BUILDING_ROOF));
  const left = blocks.filter(job => job === buildingJobBlock(job)).length, came = job => b.failed.has(job) || view3dBuildingsCame(b, job);
  loadNote(now => { loadSync(view3d.loads, LOAD_BLOCKS, blocks, came, now); loadSync(view3d.loads, LOAD_ROOFS, roofs, came, now); });
  view3dUi.buildings.textContent = !b.source || b.source.tiles ? ""
    : view3d.gl.getZoom() < b.source.minZoom ? tr("Edificios: hay que acercarse más")
    : left ? trn(left, "Edificios: falta {n} zona…", "Edificios: faltan {n} zonas…")
    : roofs.length ? trn(roofs.length, "Edificios: falta la foto de los tejados de {n} zona…", "Edificios: falta la foto de los tejados de {n} zonas…")
    : blocks.length ? trn(blocks.length, "Edificios: falta el color de {n} zona…", "Edificios: falta el color de {n} zonas…")
    : b.want.every(key => buildingTiles.has(key) && !buildingTiles.get(key).length) ? tr("Edificios: el Catastro no tiene datos aquí")
    : "";
}
