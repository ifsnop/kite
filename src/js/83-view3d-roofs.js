/* ================= Real roofs of the 3D view =================
   The PNOA orthophoto on the top face of the buildings of the Cadastre (asked for by
   the user; off to begin with). MapLibre has no property for it, so a flat polygon with
   the photograph is laid on each part by deck.gl, in the same WebGL context: the walls
   of other buildings hide it as they should.

   One photograph per block of 80-view3d-buildings.js, put together from the same tiles
   as the base map, and a small shader that turns the position into its pixel. The
   positions go as an offset from the corner of the photograph: in plain degrees, 32 bits
   are 40 cm of latitude, two pixels.

   A roof has to be at the very height where MapLibre ends its building, or it floats or
   sinks: that is the floors over the ground of the CENTRE of the part, taken as it does
   (the average of its vertices).

   In most of Spain the PNOA is not a true orthophoto: a roof appears displaced, the more
   the taller the building (some 4 m with 8 floors, 42 m in a tower of 58). Hence
   CFG.BUILDING_ROOF_FLOORS: over it, the plain colour.

   No DOM is touched when this file loads. The pure part is tested in tests/view3droofs.js. */

/* roofs:pure begin */
const ROOF_ZOOM = 19;       /* the last one of the PNOA: some 23 cm per pixel in Spain */
const ROOF_TILE_PX = 256;
const ROOF_BLOCK_PX = ROOF_TILE_PX * 2 ** (ROOF_ZOOM - BUILDINGS_TILE_ZOOM);
const ROOF_MARGIN_PX = 256; /* how far a photograph goes past its block, for the parts over the edge */

/* What to ask for the photograph of a block: only what its parts take up. `x`, `y`: its corner
   in pixels of the whole world; `origin` and `span`, the same in degrees   */
function roofFrame(key, parts) {
  const [bx, by] = key.split("/").map(n => n * ROOF_BLOCK_PX), far = ROOF_BLOCK_PX + ROOF_MARGIN_PX;
  const xs = parts.flatMap(f => [f.bbox[0], f.bbox[2]]).map(lon => buildingTileX(lon) * ROOF_BLOCK_PX);
  const ys = parts.flatMap(f => [f.bbox[1], f.bbox[3]]).map(lat => buildingTileY(lat) * ROOF_BLOCK_PX);
  const x = Math.max(bx - ROOF_MARGIN_PX, Math.floor(Math.min(...xs))), x2 = Math.min(bx + far, Math.ceil(Math.max(...xs)));
  const y = Math.max(by - ROOF_MARGIN_PX, Math.floor(Math.min(...ys))), y2 = Math.min(by + far, Math.ceil(Math.max(...ys)));
  const world = 2 ** ROOF_ZOOM * ROOF_TILE_PX, tiles = [];
  const lon = px => px / world * 360 - 180, lat = py => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / world))) * 180 / Math.PI;
  for (let ty = Math.floor(y / ROOF_TILE_PX); ty * ROOF_TILE_PX < y2; ty++) {
    for (let tx = Math.floor(x / ROOF_TILE_PX); tx * ROOF_TILE_PX < x2; tx++) tiles.push({ x: tx, y: ty, left: tx * ROOF_TILE_PX - x, top: ty * ROOF_TILE_PX - y });
  }
  return { x, y, width: x2 - x, height: y2 - y, origin: [lon(x), lat(y)], span: [lon(x2) - lon(x), lat(y) - lat(y2)], tiles };
}

/* The rows of this service are counted from the bottom (TMS) */
const roofTileUrl = (template, { x, y }) =>
  template.replace("{z}", ROOF_ZOOM).replace("{x}", x).replace("{y}", 2 ** ROOF_ZOOM - 1 - y);

/* Where MapLibre asks for the ground of a polygon: the average of the vertices of all its
   rings, without the one that closes each of them                          */
function roofCentre(polygon) {
  let lon = 0, lat = 0, n = 0;
  for (const ring of polygon) for (const p of ring.slice(0, -1)) { lon += p[0]; lat += p[1]; n++; }
  return [lon / n, lat / n];
}

/* The top faces of a block: each polygon with the point of its ground */
const roofFaces = parts => parts.flatMap(f => buildingPolygons(f.geometry).map(polygon =>
  ({ polygon, floors: f.properties.floors, centre: roofCentre(polygon) })));

/* The faces with a photograph, in degrees from `origin` and metres above sea level */
const roofPolygons = (faces, [lon, lat], maxFloors, height) => faces.filter(f => f.floors <= maxFloors).map(f => {
  const top = height(f);
  return { polygon: f.polygon.map(ring => ring.map(p => [p[0] - lon, p[1] - lat, top])) };
});
/* deck.gl turns metres of height into its units with the latitude of each point, and MapLibre
   with that of the centre of the view for all of them. At 2,000 m (Madrid with the relief
   ×3) that is some centimetres, enough to sink a roof under the top it lies on. The factor
   that undoes it, for a point `y` degrees from `origin`: [0] + [1] * y        */
function roofRise(originLat, centreLat) {
  const rad = Math.PI / 180, cos = Math.cos(centreLat * rad);
  return [Math.cos(originLat * rad) / cos, -Math.sin(originLat * rad) * rad / cos];
}
/* roofs:pure end */

const ROOFS_PARALLEL = 2;       /* photographs at once… */
const ROOF_TILES_PARALLEL = 6;  /* …and tiles of each */
const ROOF_TIMEOUT = 15000;
const ROOF_TILE_MAX_BYTES = 1024 * 1024;
const ROOFS_KEEP = 32;          /* some 7 MB of graphics memory each. Turning on the spot needs up to 31 blocks: with 20 they were asked for again at every turn */
/* MapLibre reads the terrain one level UNDER the one it is asked for. Asked for the last
   level itself, the roofs took the height of a coarser terrain, up to 0.8 m off in
   Madrid: some floated and others sank under the plain top               */
const ROOF_GROUND_ZOOM = VIEW3D_DEM_MAXZOOM + 1;
const ROOF_SAMPLES = 8;         /* faces asked to know if the ground of a block has changed */

let buildingRoofs = false; /* Propiedades */

/* One photograph. A tile that does not come takes it with it: with a hole it would never be asked again */
async function roofPhoto(frame, signal) {
  const canvas = document.createElement("canvas"), left = [...frame.tiles];
  canvas.width = frame.width;
  canvas.height = frame.height;
  const c2 = canvas.getContext("2d");
  const worker = async () => {
    for (let tile; (tile = left.shift());) {
      const bytes = await withElevRetries(async () => {
        const resp = await fetch(roofTileUrl(PNOA_TILES, tile), { credentials: "omit", signal: AbortSignal.any([signal, AbortSignal.timeout(ROOF_TIMEOUT)]) });
        if (!resp.ok) throw Object.assign(new Error(describeHttp(resp.status)), { status: resp.status });
        return readCapped(resp, ROOF_TILE_MAX_BYTES);
      }, { signal });
      const image = await createImageBitmap(new Blob([bytes]));
      c2.drawImage(image, tile.left, tile.top, ROOF_TILE_PX, ROOF_TILE_PX);
      image.close();
    }
  };
  await Promise.all(Array.from({ length: ROOF_TILES_PARALLEL }, worker));
  return canvas;
}

/* deck.gl's layer of flat polygons, that takes its colour from the photograph. Out of it
   nothing is painted, and the plain colour underneath is seen. Made once, when
   the library is in                                                        */
let roofLayerClass = null;
function roofLayer(deckgl) {
  if (roofLayerClass) return roofLayerClass;
  /* One uniform per line: luma.gl reads the block line by line, and with two in one it refuses the layer */
  const roof = { name: "roof", fs: "uniform sampler2D roofPhoto;", vs: "layout(std140) uniform roofUniforms {\n  vec2 span;\n  vec2 rise;\n} roof;",
    uniformTypes: { span: "vec2<f32>", rise: "vec2<f32>" }, getUniforms: props => props };
  roofLayerClass = class extends deckgl.SolidPolygonLayer {
    getShaders(type) {
      const own = super.getShaders(type);
      return { ...own, modules: [...own.modules, roof], inject: { ...own.inject,
        "vs:#decl": "out vec2 roofAt;",
        "vs:#main-end": "roofAt = vec2(vertexPositions.x, -vertexPositions.y) / roof.span;",
        "vs:DECKGL_FILTER_GL_POSITION": "float rise = geometry.worldPosition.z * (dot(roof.rise, vec2(1.0, geometry.worldPosition.y)) - 1.0); position += project.viewProjectionMatrix * vec4(0.0, 0.0, rise * project.commonUnitsPerMeter.z, 0.0);",
        "fs:#decl": "in vec2 roofAt;",
        "fs:DECKGL_FILTER_COLOR": "vec4 photo = texture(roofPhoto, roofAt); if (photo.a < 0.5 || clamp(roofAt, 0.0, 1.0) != roofAt) discard; color = vec4(photo.rgb, 1.0);" } };
    }
    draw(options) {
      const { photo, span, coordinateOrigin } = this.props;
      if (!photo) return;
      const rise = roofRise(coordinateOrigin[1], this.context.viewport.latitude);
      for (const model of this.getModels()) model.shaderInputs.setProps({ roof: { roofPhoto: photo, span, rise } });
      super.draw(options);
    }
  };
  roofLayerClass.layerName = "KiteRoofLayer";
  roofLayerClass.defaultProps = { photo: { type: "image", value: null, async: true }, span: { type: "array", value: [1, 1] } };
  return roofLayerClass;
}

/* Whether the buildings on screen take their roofs from the PNOA: only those of the Cadastre */
const view3dRoofsOn = source => buildingRoofs && !!source && !source.tiles;

/* A photograph has come: its block is drawn with it, and the ones used longest ago go */
function view3dRoofsAdd(key, frame, photo) {
  const { roofs, want } = view3d.buildings;
  roofs.set(key, { frame, photo, faces: roofFaces(buildingTiles.get(key)), stamp: "", data: [] });
  for (const old of [...roofs.keys()]) {
    if (roofs.size <= ROOFS_KEEP) break;
    if (!want.includes(old)) roofs.delete(old);
  }
  view3dRoofsSync();
}

/* The roofs at the height of their buildings: after a photograph, a setting or, in "idle",
   terrain of another detail. Asking the ground of every part each time would be too
   much, so a few of each block tell whether it has changed.
   Not `queryTerrainElevation`: it works out which tiles are in sight at every call
   (0.6 ms; with 9,000 parts, five seconds). The same value, a hundred times faster */
function view3dRoofsSync() {
  const { gl, maplibre, deckgl, buildings: { roofs }, roofLayers } = view3d;
  if (!roofs.size && !roofLayers.length) return;
  const Roof = roofLayer(deckgl), x = view3dExaggeration, floorM = CFG.BUILDING_FLOOR_M, max = CFG.BUILDING_ROOF_FLOORS;
  const ground = ([lon, lat]) => (gl.terrain && gl.terrain.getElevationForLngLatZoom(new maplibre.LngLat(lon, lat), ROOF_GROUND_ZOOM)) || 0;
  let changed = roofs.size !== roofLayers.length;
  for (const roof of roofs.values()) {
    const step = Math.ceil(roof.faces.length / ROOF_SAMPLES);
    const stamp = [x, floorM, max, ...roof.faces.filter((f, i) => i % step === 0).map(f => ground(f.centre).toFixed(1))].join();
    if (roof.stamp === stamp) continue;
    roof.stamp = stamp;
    roof.data = roofPolygons(roof.faces, roof.frame.origin, max, f => ground(f.centre) + f.floors * floorM * x);
    changed = true;
  }
  if (!changed && [...roofs.keys()].every((key, i) => roofLayers[i].id === "roof-" + key)) return;
  view3d.roofLayers = [...roofs].map(([key, { frame, photo, data }]) => new Roof({ id: "roof-" + key, data, photo, span: frame.span,
    getPolygon: d => d.polygon, filled: true, extruded: false, pickable: false,
    coordinateSystem: "lnglat-offsets", coordinateOrigin: frame.origin,
    /* At the same height as the top of the building, and painted over it: laid some
       centimetres higher, the plain colour showed along every edge. The bias is for the
       rounding of both libraries (some 10 cm seen from close by): with -20, half of the
       roofs were missing at 2,000 m of altitude                              */
    parameters: { depthWriteEnabled: true, cullMode: "none", depthCompare: "less-equal", depthBias: -100, depthBiasSlopeScale: -2 } }));
  view3dSetLayers();
}
