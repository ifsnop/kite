/* ================= Terrain of the 3D view (77-view3d-dem.js) =================
   MapLibre builds the relief from a `raster-dem` source: PNG tiles in which the
   colour carries the height ("Terrarium": h = R*256 + G + B/256 - 32768 m).
   Until now they came straight from AWS Terrain Tiles (~30 m, worldwide). This
   module puts a `kitedem://{z}/{x}/{y}` PROTOCOL in front of them: for each tile
   MapLibre asks for, it picks the IGN model that matches the zoom (MDT200, MDT25
   or MDT05, never finer than the MDT chosen in Propiedades), asks the existing
   WCS client for that box resampled to 256 x 256 cells, and hands MapLibre the
   same kind of PNG. Anything the IGN does not give (outside Spain, a failure, no
   MDT selected) comes from AWS, so there are never holes.

   Two details measured against the real service (December 2026): a tile inside
   the coverage box but outside Spain (Portugal, the sea) comes back as a valid
   grid of exact zeros, not as «no data», and a tile fully outside the box is an
   OGC error. So cells at exactly 0 are filled from the AWS tile where it says
   there is land (> 1 m), which also hides the Spanish border.

   Layout: a PURE core (between the markers: model by zoom, Terrarium encoding,
   grid to heights, merging with AWS; tested in Node by tests/view3d.js) and the
   loader, which needs the WCS client (60-elevation.js) and a browser.        */

/* dem:pure begin */
/* From coarse to fine, as the catalogue of 60-elevation.js names them */
const DEM_MODELS = [
  { id: "ign-mdt200", cell: 200 },
  { id: "ign-mdt25", cell: 25 },
  { id: "ign-mdt05", cell: 5 }
];
const DEM_MIN_ZOOM = 9;       /* above this ground size a tile is hundreds of km: AWS */
const DEM_TILE = 256;
const DEM_PX_Z0 = 156543.03392804097; /* Web Mercator metres per pixel at zoom 0 (256 px tiles) */

/* Ground metres per pixel of a 256 px tile at that zoom and latitude */
const demPixelMeters = (z, lat) => DEM_PX_Z0 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);

/* The model for a tile: the COARSEST one whose cell is not coarser than the tile's
   pixel (a finer one would be thrown away by the resampling, a coarser one would
   blur the picture), among those the user allows: `capId` is the finest allowed.
   When even the finest allowed is coarser than the pixel, that one. `null` = use
   AWS (no cap, an id that is not an IGN MDT, or a zoom too far out).          */
function view3dDemModel(z, lat, capId) {
  const cap = DEM_MODELS.find(m => m.id === capId);
  if (!cap || z < DEM_MIN_ZOOM) return null;
  const px = demPixelMeters(z, lat), allowed = DEM_MODELS.filter(m => m.cell >= cap.cell);
  return (allowed.find(m => m.cell <= px) || allowed[allowed.length - 1]).id;
}

/* Terrarium: height (m) <-> [R, G, B] */
function demEncode(h) {
  const v = Math.min(65535.99, Math.max(0, h + 32768));
  const r = Math.floor(v / 256), g = Math.floor(v) - r * 256, b = Math.floor((v - Math.floor(v)) * 256);
  return [r, g, b];
}
const demDecode = (r, g, b) => r * 256 + g + b / 256 - 32768;

/* The grid of the WCS client (`values[row][col]` north to south, `null` = no data,
   `xll`/`yll` the lower-left corner and `cellX`/`cellY` in the metres of the box)
   sampled at the centre of each pixel of the tile: Float32Array of size*size,
   row 0 at the top; NaN where the grid has nothing.                           */
function demGridHeights(grid, box, size) {
  const out = new Float32Array(size * size).fill(NaN);
  if (!grid || !grid.values || !(grid.cellX > 0) || !(grid.cellY > 0)) return out;
  const top = grid.yll + grid.rows * grid.cellY;
  for (let r = 0; r < size; r++) {
    const y = box.y1 - (r + 0.5) / size * (box.y1 - box.y0);
    const gr = Math.floor((top - y) / grid.cellY);
    if (gr < 0 || gr >= grid.rows) continue;
    const row = grid.values[gr];
    for (let c = 0; c < size; c++) {
      const x = box.x0 + (c + 0.5) / size * (box.x1 - box.x0);
      const gc = Math.floor((x - grid.xll) / grid.cellX);
      if (gc < 0 || gc >= grid.cols) continue;
      const v = row[gc];
      if (v !== null && v !== undefined && Number.isFinite(v)) out[r * size + c] = v;
    }
  }
  return out;
}

/* Cells the IGN did not give: missing (NaN) or exactly 0 (what it answers outside
   Spain inside its box, and over the sea). Where the AWS tile shows land they take
   its height; where it shows sea, or there is no AWS tile, they stay at 0.
   Returns how many cells were not from the IGN.                              */
const DEM_LAND_M = 1;
function demFill(heights, aws) {
  let filled = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (!(Number.isNaN(h) || h === 0)) continue;
    const a = aws ? aws[i] : NaN;
    if (Number.isFinite(a) && (a > DEM_LAND_M || Number.isNaN(h))) heights[i] = a;
    else if (Number.isNaN(h)) heights[i] = 0;
    else continue;
    filled++;
  }
  return filled;
}
const demHasZeros = heights => heights.some(h => h === 0 || Number.isNaN(h));

/* Heights -> RGBA bytes (opaque) of a Terrarium tile */
function demToRgba(heights) {
  const out = new Uint8ClampedArray(heights.length * 4);
  for (let i = 0; i < heights.length; i++) {
    const [r, g, b] = demEncode(Number.isFinite(heights[i]) ? heights[i] : 0);
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255;
  }
  return out;
}
/* RGBA bytes of a Terrarium tile -> heights */
function demFromRgba(rgba) {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = demDecode(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return out;
}

/* Parts of `kitedem://z/x/y` */
function demParseUrl(url) {
  const m = /^kitedem:\/\/(\d+)\/(\d+)\/(\d+)/.exec(String(url));
  return m ? { z: +m[1], x: +m[2], y: +m[3] } : null;
}

/* A map that keeps the most recent `max` entries (insertion order = age) */
function demCacheSet(cache, key, value, max) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > max) cache.delete(cache.keys().next().value);
}
/* dem:pure end */

/* ---------- The loader ---------- */

const DEM_CACHE_MAX = 300;      /* tiles kept (a PNG is ~100-150 KB) */
const demTiles = new Map();     /* key -> { promise, waiters, ctl } */
let view3dDemRegistered = false;
let view3dDemWarned = false;    /* one warning per time the 3D view is open */

async function demFetchAws(z, x, y, signal) {
  const r = await fetch(VIEW3D_DEM_TILES.replace("{z}", z).replace("{x}", x).replace("{y}", y), { signal });
  if (!r.ok) throw Object.assign(new Error(describeHttp(r.status)), { status: r.status });
  return r.arrayBuffer();
}

async function demDecodePng(buf) {
  const bmp = await createImageBitmap(new Blob([buf], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const cv = new OffscreenCanvas(bmp.width, bmp.height), ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return demFromRgba(ctx.getImageData(0, 0, cv.width, cv.height).data);
}

async function demEncodePng(heights, size) {
  const cv = new OffscreenCanvas(size, size);
  cv.getContext("2d").putImageData(new ImageData(demToRgba(heights), size, size), 0, 0);
  return (await cv.convertToBlob({ type: "image/png" })).arrayBuffer();
}

/* A tile of the IGN model, as a Terrarium PNG; falls back to AWS (and says so once) */
async function demBuildTile(z, x, y, modelId, signal) {
  const box = (([x0, y0, x1, y1]) => ({ x0, y0, x1, y1 }))(tileBbox3857(x, y, z, DEM_TILE));
  const aws = () => demFetchAws(z, x, y, signal);
  if (!modelId) return aws();
  try {
    const grid = await sourceClient(modelId).tile(box, DEM_TILE, signal);
    if (!grid) return aws(); /* outside the coverage, or the service cannot do it */
    const heights = demGridHeights(grid, box, DEM_TILE);
    if (demHasZeros(heights)) {
      /* the AWS tile only to fill what the IGN does not know; if it fails the
         zeros stay (a flat patch at the border is better than no tile at all) */
      let low = null;
      try { low = await demDecodePng(await aws()); } catch (err) { if (signal.aborted) throw err; }
      demFill(heights, low);
    }
    return demEncodePng(heights, DEM_TILE);
  } catch (err) {
    if (signal.aborted || err.name === "AbortError") throw err;
    if (!view3dDemWarned) {
      view3dDemWarned = true;
      navMessage(tr("Terreno 3D: el IGN no respondió a alguna tesela ({why}); se usa el terreno de AWS en esa zona.",
        { why: err.message || String(err) }));
    }
    return aws();
  }
}

/* The protocol handler. Both raster-dem sources (terrain and hillshade) ask for the
   same tile, so a tile in flight or done is shared; if every asker gives up (the
   camera moved on) the request is cancelled and forgotten.                       */
function view3dDemLoad(params, abortController) {
  const t = demParseUrl(params.url);
  if (!t) return Promise.reject(new Error("kitedem: bad url " + params.url));
  const [, y0, , y1] = tileBbox3857(t.x, t.y, t.z, DEM_TILE);
  const lat = map.options.crs.unproject(L.point(0, (y0 + y1) / 2)).lat;
  const model = view3dDemModel(t.z, lat, elevSources.mdt);
  const key = `${model || "aws"}/${t.z}/${t.x}/${t.y}`;
  let entry = demTiles.get(key);
  if (!entry) {
    const ctl = new AbortController(), made = { waiters: 0, done: false, ctl, promise: null };
    made.promise = demBuildTile(t.z, t.x, t.y, model, ctl.signal);
    made.promise.catch(() => { if (demTiles.get(key) === made) demTiles.delete(key); });
    demCacheSet(demTiles, key, made, DEM_CACHE_MAX);
    entry = made;
  }
  entry.waiters++;
  const sig = abortController.signal;
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      if (--entry.waiters === 0 && !entry.done) { entry.ctl.abort(); if (demTiles.get(key) === entry) demTiles.delete(key); }
      reject(sig.reason || new DOMException("aborted", "AbortError"));
    };
    if (sig.aborted) { onAbort(); return; }
    sig.addEventListener("abort", onAbort, { once: true });
    entry.promise.then(buf => {
      entry.done = true;
      sig.removeEventListener("abort", onAbort);
      resolve({ data: buf.slice(0) }); /* MapLibre may transfer the buffer: hand over a copy */
    }, err => { sig.removeEventListener("abort", onAbort); reject(err); });
  });
}

/* Called when the 3D map is about to be created (72-view3d.js) */
function view3dDemRegister(maplibre) {
  view3dDemWarned = false;
  if (view3dDemRegistered) return;
  maplibre.addProtocol("kitedem", view3dDemLoad);
  view3dDemRegistered = true;
}

/* What the attribution of the relief says: AWS always (it is the base and the
   fallback), and the IGN when an IGN MDT may be used.                       */
function view3dDemCredit() {
  const src = elevSourceById(elevSources.mdt);
  return VIEW3D_DEM_CREDIT + (src && DEM_MODELS.some(m => m.id === src.id) ? " · " + src.attrib : "");
}
