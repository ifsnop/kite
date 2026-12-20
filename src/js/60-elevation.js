/* ---------- Retícula fija de peticiones ----------
   Cada consulta pide la tesela de la retícula que contiene el punto
   pulsado, no una ventana centrada en él: así dos consultas sobre la
   misma zona piden exactamente lo mismo (y se reconocen como repetidas,
   ver elevQueryKey), y las de zonas vecinas encajan sin huecos ni
   solapes. Cada petición se ajusta (`snapTile`) al mosaico de teselas
   de 2×ELEV_WINDOW, con origen y tamaño fijos para toda la vida de la
   página.
   El tamaño real en metros de una tesela varía con la latitud (Web
   Mercator la estira, y en el sistema geográfico la longitud se
   estrecha), así que se fija una única latitud de referencia en vez de
   recalcular con la del punto: el error resultante ENSANCHA la ventana
   pedida fuera de esa latitud, nunca la estrecha, así que no deja
   huecos, solo pide un poco más de lo estrictamente necesario. 40°N cae
   cerca del centro de España (Tarifa ~36°N, cornisa cantábrica ~43,8°N):
   las Canarias (~28°N) quedan con una ventana algo más ancha de lo
   necesario, el lado inofensivo del error.                            */
const ELEV_LATTICE_REF_LAT = 40;
const ELEV_TILE_WEB = 2 * webMercatorHalf(ELEV_LATTICE_REF_LAT, ELEV_WINDOW);
const ELEV_TILE_GEO = (() => {
  const d = degHalf(ELEV_LATTICE_REF_LAT);
  return { lat: 2 * d.lat, lon: 2 * d.lon };
})();

/* Centro de la tesela de tamaño `size` (origen 0) que contiene `value`.
   Con origen y tamaño fijos, un mismo punto cae siempre en la misma
   tesela y las teselas vecinas nunca se solapan.                     */
const snapTile = (value, size) => Math.floor(value / size) * size + size / 2;

/* Clave de la tesela Web Mercator que contiene un punto: dos consultas
   con la misma clave piden exactamente la misma ventana. Pura, con las
   coordenadas ya proyectadas, para probarla sin mapa.                 */
const latticeKey = (x, y) =>
  `${snapTile(x, ELEV_TILE_WEB).toFixed(2)}:${snapTile(y, ELEV_TILE_WEB).toFixed(2)}`;

/* ---------- Formato de la respuesta ----------
   De todos los formatos que ofrezca el servicio se prefiere la rejilla
   ASCII: es texto plano, legible sin librerías y sin ambigüedad de tipo
   de dato. Solo si el servicio no la ofrece se pide GeoTIFF, que lee
   geotiff.js (Digital Earth Africa, por ejemplo, solo sirve GeoTIFF y
   NetCDF). Los nombres varían entre servidores (el IGN publica el ASCII
   como `ArcGrid` y `application/asc`), así que se busca por patrón, no
   por igualdad, y en orden de preferencia.                           */
const ELEV_FORMATS = [
  { kind: "ascii", re: /arcgrid/i }, { kind: "ascii", re: /(^|\/)asc$/i },
  { kind: "ascii", re: /aaigrid/i }, { kind: "ascii", re: /ascii/i },
  { kind: "ascii", re: /^text\/plain$/i }, { kind: "ascii", re: /^text\//i },
  { kind: "geotiff", re: /^image\/geotiff$/i }, { kind: "geotiff", re: /^image\/tiff$/i },
  { kind: "geotiff", re: /^geotiff$/i }
];
function pickElevFormat(formats) {
  for (const { kind, re } of ELEV_FORMATS) {
    const name = (formats || []).find(f => re.test(f));
    if (name) return { name, kind };
  }
  return null;
}

/* Del DescribeCoverage sale todo lo necesario para pedir bien: sistema
   de referencia, nombres de los ejes, extensión válida y tamaño de
   celda. El eje se identifica por su NOMBRE, nunca por su orden: hay
   servicios que los declaran `x y`, otros `N E` y otros `latitude
   longitude`, y suponerlo produce un ExtentError.                    */
function parseCoverageDescription(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  if (parserErrorText(doc)) return null;
  /* Digital Earth Africa declara la extensión con una dimensión de
     tiempo (`EnvelopeWithTimePeriod`): mismo contenido espacial.      */
  const env = firstByTag(doc, "Envelope") || firstByTag(doc, "EnvelopeWithTimePeriod");
  if (!env) return null;

  /* `axisLabels` es un ATRIBUTO del <Envelope>, no un elemento */
  const labels = (env.getAttribute("axisLabels") || text(doc, "axisLabels") || "")
    .trim().split(/\s+/).filter(Boolean);
  const lower = (text(env, "lowerCorner") || "").trim().split(/\s+/).map(Number);
  const upper = (text(env, "upperCorner") || "").trim().split(/\s+/).map(Number);
  if (labels.length < 2 || lower.length < 2 || upper.length < 2) return null;

  const isEast = l => /^(x|e|east|easting|lon|long)/i.test(l);
  let ix = labels.findIndex(isEast);
  let iy = labels.findIndex(l => !isEast(l));
  if (ix < 0 || iy < 0 || ix === iy) { ix = 0; iy = 1; }

  const srs = env.getAttribute("srsName") || "";
  const epsg = Number((srs.match(/(\d{4,5})(?:\D*)$/) || [])[1]);
  const geographic = epsg === 4326 || epsg === 4258;
  let zone = null;
  if (!geographic) {
    if (epsg >= 25828 && epsg <= 25838) zone = epsg - 25800;      /* ETRS89 / UTM */
    else if (epsg >= 32601 && epsg <= 32660) zone = epsg - 32600; /* WGS84 / UTM  */
    else zone = 30;
  }
  const box = {
    minX: Math.min(lower[ix], upper[ix]), maxX: Math.max(lower[ix], upper[ix]),
    minY: Math.min(lower[iy], upper[iy]), maxY: Math.max(lower[iy], upper[iy])
  };
  return {
    axisX: labels[ix], axisY: labels[iy], geographic, zone, ...box,
    cellMeters: coverageCellMeters(doc, labels, ix, iy, box, geographic)
  };
}

/* Tamaño de celda de una cobertura, en METROS, para poder comparar
   coberturas en sistemas distintos y quedarse con la más fina. Se lee
   de la malla, no del nombre: `offsetVector` de una RectifiedGrid (el
   paso de cada eje) o, si solo hay una Grid con sus límites, extensión
   entre número de celdas. En grados se pasa a metros en la latitud
   media de la extensión. De dos ejes distintos manda el más grueso: es
   el detalle que de verdad se puede distinguir. `null` si la
   descripción no dice nada de la malla.                              */
function coverageCellMeters(doc, labels, ix, iy, box, geographic) {
  let dx = NaN, dy = NaN;
  const vectors = elsByTag(doc, "offsetVector")
    .map(el => el.textContent.trim().split(/\s+/).map(Number));
  if (vectors.length >= 2) {
    dx = Math.max(...vectors.map(v => Math.abs(v[ix] || 0)));
    dy = Math.max(...vectors.map(v => Math.abs(v[iy] || 0)));
  } else {
    const low = (text(doc, "low") || "").trim().split(/\s+/).map(Number);
    const high = (text(doc, "high") || "").trim().split(/\s+/).map(Number);
    /* La malla puede nombrar sus ejes en otro orden que la extensión */
    const grid = firstByTag(doc, "Grid") || firstByTag(doc, "RectifiedGrid");
    const gridLabels = ((grid && text(grid, "axisLabels")) || "").trim().split(/\s+/).filter(Boolean);
    const at = name => { const i = gridLabels.indexOf(name); return i >= 0 ? i : labels.indexOf(name); };
    const gx = at(labels[ix]), gy = at(labels[iy]);
    const count = i => high[i] - low[i] + 1;
    if (gx >= 0 && gy >= 0 && count(gx) > 0 && count(gy) > 0) {
      dx = (box.maxX - box.minX) / count(gx);
      dy = (box.maxY - box.minY) / count(gy);
    }
  }
  if (!(dx > 0) || !(dy > 0)) return null;
  if (geographic) {
    const midLat = (box.minY + box.maxY) / 2;
    dx *= 111320 * Math.max(0.05, Math.cos(toRad(midLat)));
    dy *= 111320;
  }
  return Math.max(dx, dy);
}

/* Los servicios OGC devuelven los errores como XML y a veces con HTTP
   200: sin mirarlos, un ExtentError se leería como "sin datos".      */
function parseOwsException(txt) {
  if (!/ExceptionReport/.test(txt)) return null;
  const doc = new DOMParser().parseFromString(txt, "text/xml");
  if (parserErrorText(doc)) return null;
  const el = firstByTag(doc, "ExceptionText") || firstByTag(doc, "Exception");
  const code = firstByTag(doc, "Exception");
  return {
    code: (code && code.getAttribute("exceptionCode")) || "",
    msg: el ? el.textContent.trim() : tr("error del servicio")
  };
}

/* Pedir fuera del área cubierta no es un error del servicio sino una
   respuesta legítima: «ahí no hay dato». Cada servidor lo dice a su
   manera: el IGN con `ExtentError`, Digital Earth Africa con un HTTP
   404 y `InvalidSubsetting` («los recortes pedidos no devuelven
   datos»). Confundirlo con un rechazo haría abandonar para siempre una
   vía de petición que sí funciona.                                   */
const isOutOfCoverage = err =>
  /extent|InvalidSubsetting/i.test((err && err.owsCode) || "");

/* Rejilla ASCII de ESRI completa: cabecera de "clave valor" y luego la
   matriz de valores, por filas de norte a sur. Se devuelve entera —no
   solo un valor— porque además de leer la altitud hay que dibujar la
   cuadrícula sobre el mapa, y para colocarla hacen falta `xllcorner`,
   `yllcorner` y `cellsize`.                                          */
function parseAsciiGrid(txt) {
  const head = {};
  for (const m of String(txt).matchAll(/^\s*([A-Za-z_]+)\s+(-?[\d.eE+]+)\s*$/gm)) {
    head[m[1].toLowerCase()] = Number(m[2]);
  }
  const cols = head.ncols, rows = head.nrows;
  /* Celdas RECTANGULARES: la rejilla ASCII declara `cellsize` solo si
     son cuadradas; si no, `dx` y `dy` por separado. Exigir `cellsize`
     hacía descartar entera la respuesta del MDT, que al pedir una
     ventana cuadrada en metros devuelve celdas de distinta anchura y
     altura (5x4 celdas frente a las 4x4 del MDS).                   */
  const cellX = Number.isFinite(head.cellsize) ? head.cellsize : head.dx;
  const cellY = Number.isFinite(head.cellsize) ? head.cellsize : head.dy;
  if (!Number.isFinite(cols) || !Number.isFinite(rows)
      || !Number.isFinite(cellX) || !Number.isFinite(cellY)) return null;
  const nodata = Number.isFinite(head.nodata_value) ? head.nodata_value : -9999;

  /* Cuerpo: las líneas que no son cabecera. `xllcenter`/`yllcenter` son
     la variante centrada en la celda, no en su esquina.             */
  const body = String(txt).split(/\r?\n/)
    .filter(l => !/^\s*[A-Za-z_]+\s+-?[\d.eE+]/.test(l))
    .join(" ");
  const tokens = body.match(/-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g) || [];
  if (tokens.length < cols * rows) return null;

  const values = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(elevValue(Number(tokens[r * cols + c]), nodata));
    values.push(row);
  }
  /* Sin esquina no se puede DIBUJAR, pero los valores siguen valiendo
     para la lectura: se devuelve la rejilla marcada como no ubicable
     en vez de descartarla entera.                                  */
  const xll = Number.isFinite(head.xllcorner) ? head.xllcorner
    : Number.isFinite(head.xllcenter) ? head.xllcenter - cellX / 2 : NaN;
  const yll = Number.isFinite(head.yllcorner) ? head.yllcorner
    : Number.isFinite(head.yllcenter) ? head.yllcenter - cellY / 2 : NaN;
  const located = Number.isFinite(xll) && Number.isFinite(yll);

  return { cols, rows, cellX, cellY, xll, yll, located, values };
}

/* Fuera de rango, NaN o NODATA son huecos, no altitudes: la fosa
   marina más honda y el Everest acotan lo que puede ser un dato real
   de tierra firme con margen de sobra.                               */
const elevValue = (v, nodata) =>
  !Number.isFinite(v) || v === nodata || v <= -500 || v >= 9000 ? null : v;

/* La misma rejilla que parseAsciiGrid, a partir de un ráster ya
   decodificado (GeoTIFF): origen = esquina SUPERIOR izquierda y
   resolución con la y negativa, como los da geotiff.js. Pura, para
   probarla en Node sin la librería.                                  */
function gridFromRaster({ width, height, origin, resolution, data, nodata }) {
  if (!(width > 0) || !(height > 0) || !data || data.length < width * height) return null;
  const cellX = Math.abs(resolution[0]), cellY = Math.abs(resolution[1]);
  if (!(cellX > 0) || !(cellY > 0)) return null;
  const values = [];
  for (let r = 0; r < height; r++) {
    const row = [];
    for (let c = 0; c < width; c++) row.push(elevValue(Number(data[r * width + c]), nodata));
    values.push(row);
  }
  const xll = origin[0], yll = origin[1] - height * cellY;
  return {
    cols: width, rows: height, cellX, cellY, xll, yll,
    located: Number.isFinite(xll) && Number.isFinite(yll), values
  };
}

/* GeoTIFF → rejilla, con geotiff.js (CDN, bajo demanda: 07-lazy-libs.js). Sin
   Pool de workers: decodificar unas pocas celdas no lo justifica, y la
   CSP (default-src 'none') bloquearía sus workers de `blob:`.         */
async function readGeoTiffGrid(buf) {
  await ensureLib("geotiff"); /* bajo demanda, ver 07-lazy-libs.js */
  const tiff = await GeoTIFF.fromArrayBuffer(buf);
  const image = await tiff.getImage();
  const data = await image.readRasters({ interleave: true, samples: [0] });
  const nodata = image.getGDALNoData();
  return gridFromRaster({
    width: image.getWidth(), height: image.getHeight(),
    origin: image.getOrigin(), resolution: image.getResolution(),
    data, nodata: Number.isFinite(nodata) ? nodata : -9999
  });
}

/* Esquinas de una celda en coordenadas del sistema de la rejilla. Las
   filas van de norte a sur, así que la fila 0 es la de arriba.       */
function gridCellBounds(grid, r, c) {
  const x0 = grid.xll + c * grid.cellX;
  const y0 = grid.yll + (grid.rows - r - 1) * grid.cellY;
  return { x0, y0, x1: x0 + grid.cellX, y1: y0 + grid.cellY };
}

/* ---------- Detalle de las peticiones (registro del perfil) ----------
   Quien pide puede pasar `trace(kind, texto)` y ver cada petición tal
   como sale y lo que vuelve: la dirección entera, el intento, el estado
   HTTP, el tipo y tamaño de la respuesta, el tiempo y la rejilla leída.
   Lo usa el diálogo del perfil mientras descarga (pedido). Puras, para
   probarlas en Node.                                                  */
const fmtTraceBytes = n => n < 1024 ? `${n} B`
  : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

function describeTraceGrid(grid) {
  if (!grid) return tr("la respuesta no es una rejilla de alturas legible");
  let empty = 0, lo = Infinity, hi = -Infinity;
  for (const row of grid.values) {
    for (const v of row) {
      if (v === null) empty++;
      else { if (v < lo) lo = v; if (v > hi) hi = v; }
    }
  }
  /* con dx/dy separados, iguales salvo por el último decimal: una sola cifra */
  const cx = `${+grid.cellX.toPrecision(6)}`, cy = `${+grid.cellY.toPrecision(6)}`;
  const cell = cx === cy ? cx : `${cx} × ${cy}`;
  const parts = [tr("rejilla de {cols} × {rows} celdas de {cell}", { cols: grid.cols, rows: grid.rows, cell }),
    tr("{n} sin dato", { n: empty })];
  if (lo <= hi) parts.push(tr("alturas {lo}–{hi} m", { lo: lo.toFixed(1), hi: hi.toFixed(1) }));
  if (!grid.located) parts.push(tr("sin esquina: no se puede situar"));
  return parts.join(" · ");
}

/* Un intento fallido; `attempt` cuenta desde 0. Dice si se reintenta y
   cuándo, con los mismos criterios que withElevRetries.             */
function describeTraceError(err, attempt, timeoutMs) {
  const why = err.name === "TimeoutError" ? tr("sin respuesta en {seconds} s", { seconds: Math.round(timeoutMs / 1000) })
    : err.name === "AbortError" ? tr("cancelada")
    : err.name === "TypeError" ? netFailText(tr("error de red, o el servicio no admite consultas desde el navegador (CORS)"))
    : err.owsCode ? tr("excepción del servicio {code}: {message}", { code: err.owsCode, message: err.message })
    : err.status ? tr("HTTP {status}: {message}", { status: err.status, message: err.message }) : err.message;
  const out = isOutOfCoverage(err) ? " " + tr("(fuera de cobertura: no es un error)") : "";
  const again = attempt < CFG.ELEV_RETRIES && isRetryableElevError(err)
    ? " · " + tr("se reintenta en {seconds} s", { seconds: ELEV_RETRY_DELAYS[Math.min(attempt, ELEV_RETRY_DELAYS.length - 1)] / 1000 }) : "";
  return why + out + again;
}

/* ---------- Cliente WCS de elevaciones ----------
   El mismo para todas las fuentes del catálogo: solo cambian la
   dirección y qué coberturas son candidatas. Nada del servicio se
   supone: cobertura, formato, sistema de referencia, ejes, extensión y
   tamaño de celda salen de su GetCapabilities y su DescribeCoverage.

   Ese descubrimiento se hace UNA vez por fuente y sesión (carga de
   página), en su primera consulta —nunca al arrancar—, y lo elegido se
   anota en el registro de avisos: con varias coberturas o formatos
   posibles, quien lee una altura tiene que poder saber de qué malla
   salió. Un fallo de red no cuenta: se reintenta en la siguiente
   consulta, porque no llegó a elegirse nada.                         */
const ELEV_MAX_CANDIDATES = 8; /* DescribeCoverage como mucho, por fuente */

/* Cuántas teselas base (2·ELEV_WINDOW = 40 m) mide la de una fuente:
   las suficientes para que quepan unas dos celdas de su malla. 5 m → 1
   (8×8 celdas), 25-31 m → 2, 200 m → 10. Sin celda conocida, 1.      */
const elevTileFactor = cellMeters =>
  Math.max(1, Math.ceil((cellMeters > 0 ? cellMeters : 0) / ELEV_WINDOW));

/* ---------- Malla de salida fija ----------
   El servicio no devuelve sus celdas: REPROYECTA las suyas (UTM en el
   MDS del IGN) a una rejilla que fabrica para cada petición, con origen
   en la esquina de la caja pedida y tamaño de celda = ancho / un número
   entero que elige él. Comprobado contra el IGN y Digital Earth Africa
   (octubre de 2026): mover la caja 2,3 m mueve la rejilla 2,3 m, y una
   caja de 40 m da celdas de 6,667 m y una de 1000 m, de 6,80 m. Así,
   la tesela de una consulta y los trozos de un perfil (que empiezan
   donde caiga la ruta) no encajaban entre sí.
   Arreglo: una malla FIJA por fuente, con origen 0 y celda propia; cada
   caja se ajusta hacia fuera a esa malla y se pide con `scaleSize` (el
   número de celdas por eje), que los dos servicios respetan. Toda
   rejilla de una fuente comparte entonces la misma malla.
   La celda es la del modelo en metros reales pasada al sistema pedido
   con la latitud de su FRANJA de ELEV_BAND_DEG (Web Mercator estira la
   escala con 1/cos φ): fija dentro de la franja, así que dos peticiones
   de la misma zona caen en la misma malla. Redondeada al centímetro (o
   a 1e-7°), lo mismo que se escribe en la petición: las esquinas salen
   idénticas en cualquier caja. La celda del modelo va al decímetro: el
   MDT05 (de su cobertura geográfica) y el MDS (5,004 m) comparten así
   la misma malla.                                                    */
const ELEV_BAND_DEG = 1;
const elevBandLat = lat => (Math.floor(lat / ELEV_BAND_DEG) + 0.5) * ELEV_BAND_DEG;
function elevOutputCell(cellMeters, lat) {
  if (!(cellMeters > 0) || !Number.isFinite(lat)) return null;
  const m = Math.max(0.1, Math.round(cellMeters * 10) / 10);
  const c = Math.max(0.05, Math.cos(toRad(elevBandLat(lat))));
  return {
    web: Math.round(m / c * 100) / 100,
    lat: Math.round(m / 111320 * 1e7) / 1e7,
    lon: Math.round(m / (111320 * c) * 1e7) / 1e7
  };
}

/* Un eje de la tesela de una consulta puntual, [a, b] con el punto `p`
   dentro, llevado a la malla: cada borde a la línea MÁS CERCANA (dos
   teselas vecinas comparten borde, así que redondean igual y no se
   solapan ni dejan hueco), pero sin dejar fuera la celda del punto.  */
function tileToCells(a, b, p, cell) {
  const k = Math.floor(p / cell);
  return { a: Math.min(Math.round(a / cell), k) * cell, b: Math.max(Math.round(b / cell), k + 1) * cell };
}

/* Un eje de la caja ajustado hacia fuera a la malla de paso `cell`
   (origen 0): extremos y número de celdas, al menos una.            */
function snapToCells(a, b, cell) {
  const i0 = Math.floor(a / cell + 1e-9);
  const i1 = Math.max(i0 + 1, Math.ceil(b / cell - 1e-9));
  return { a: i0 * cell, b: i1 * cell, n: i1 - i0 };
}

/* La señal de UN intento: su propio tiempo máximo y, si la hay, la
   cancelación de quien pide (el diálogo del perfil). Sin AbortSignal.any
   (navegadores anteriores a 2024) manda solo el tiempo.              */
function elevAttemptSignal(timeout, signal) {
  const t = AbortSignal.timeout(timeout);
  return signal && typeof AbortSignal.any === "function" ? AbortSignal.any([t, signal]) : t;
}

function makeElevationSource(source) {
  const { base, label, pickCoverage } = source;
  const timeout = source.timeout || CFG.ELEV_TIMEOUT;
  let config = null, discovering = null;

  const url = (params, extra = []) => {
    const q = new URLSearchParams({ service: "WCS", version: "2.0.1", ...params });
    for (const [k, v] of extra) q.append(k, v);
    return `${base}?${q}`;
  };

  /* `binary`: se espera un GeoTIFF. Los servicios OGC explican el fallo
     en el CUERPO aunque devuelvan un 400 o un 404, y en XML: quedarse
     en el código HTTP, o leer ese XML como imagen, tira el dato que
     sirve. Cada intento lleva su propio tiempo máximo (ver
     withElevRetries: lo pasajero se reintenta, lo contestado no).     */
  function request(params, { signal = null, extra = [], binary = false, trace = null } = {}) {
    const u = url(params, extra);
    return withElevRetries(async attempt => {
      const t0 = performance.now();
      if (trace) trace("req", tr("{request}, intento {n}: {url}", { request: params.request, n: attempt + 1, url: u }));
      try {
        const r = await fetch(u, { signal: elevAttemptSignal(timeout, signal) });
        const type = r.headers.get("content-type") || "";
        const got = bytes => trace && trace("res", tr("HTTP {status} · {type} · {size} · {ms} ms",
          { status: r.status, type: type || tr("sin tipo"), size: fmtTraceBytes(bytes), ms: Math.round(performance.now() - t0) }));
        const xml = /xml|text\/plain/i.test(type);
        if (binary && r.ok && !xml) {
          const buf = await r.arrayBuffer();
          got(buf.byteLength);
          return buf;
        }
        const txt = await r.text();
        got(txt.length);
        const ex = parseOwsException(txt);
        if (ex) throw Object.assign(new Error(ex.msg), { owsCode: ex.code });
        if (!r.ok) throw Object.assign(new Error(describeHttp(r.status)), { status: r.status });
        return txt;
      } catch (err) {
        if (trace) trace("err", describeTraceError(err, attempt, timeout));
        throw err;
      }
    }, { signal });
  }

  /* `io` = { signal, trace }, los dos opcionales */
  async function fetchGrid(cfg, params, extra, { signal = null, trace = null } = {}) {
    const geotiff = cfg.format.kind === "geotiff";
    const body = await request({
      request: "GetCoverage", coverageId: cfg.coverageId, format: cfg.format.name, ...params
    }, { signal, extra, binary: geotiff, trace });
    const grid = geotiff ? await readGeoTiffGrid(body) : parseAsciiGrid(body);
    if (trace) trace("info", describeTraceGrid(grid));
    return grid;
  }

  /* `trace` solo ve las peticiones si es él quien descubre: hecho ya (o
     en marcha para otro), se dice lo elegido.                       */
  function discover(trace = null) {
    if (config || discovering) {
      if (trace) trace("info", config ? tr("descubrimiento ya hecho en esta sesión: {choice}", { choice: describeElevChoice(source, config) })
        : tr("descubrimiento en marcha para otra consulta: se espera"));
      return config ? Promise.resolve(config) : discovering;
    }
    discovering = (async () => {
      const caps = parseWcsCapabilities(await request({ request: "GetCapabilities" }, { trace }));
      if (!caps) throw new Error(tr("{label}: el servicio no declara coberturas", { label }));
      const candidates = pickCoverage(caps.coverages).slice(0, ELEV_MAX_CANDIDATES);
      if (!candidates.length) throw new Error(tr("{label}: sin cobertura utilizable", { label }));
      const format = pickElevFormat(caps.formats.length ? caps.formats
        : ["ArcGrid", "application/asc"]);
      if (!format) throw new Error(tr("{label}: no ofrece rejilla ASCII ni GeoTIFF", { label }));
      /* Todas las candidatas a la vez: es una espera, no varias */
      if (trace) trace("info", tr("coberturas candidatas: {list} · formato {name}", { list: candidates.join(", "), name: format.name }));
      const described = await Promise.all(candidates.map(id =>
        request({ request: "DescribeCoverage", coverageId: id }, { trace })
          .then(parseCoverageDescription, () => null)));
      const best = pickFinestCoverage(candidates.map((id, i) => ({ id, desc: described[i] })));
      if (!best) throw new Error(tr("{label}: no se pudo leer la descripción", { label }));
      config = {
        coverageId: best.id, format,
        webCrs: pickWebMercator(caps.crs),
        geoCrs: pickGeoCrs(caps.crs),
        wgs84: caps.bboxes[best.id] || null,
        ...best.desc
      };
      navMessage(describeElevChoice(source, config), { tone: "info" });
      if (trace) trace("info", describeElevChoice(source, config));
      /* El conjunto de datos del catálogo, contra lo que el servicio dice
         publicar (INSPIRE SpatialDataSetIdentifier). Si no lo declara se
         sigue igual —la cobertura sí existe—, pero se avisa: el nombre
         que llevan las capas podría no corresponder ya a lo descargado. */
      if (caps.datasets.length && !caps.datasets.includes(source.dataset)) {
        navMessage(tr("{label}: el servicio ya no declara el conjunto de datos {dataset}.", { label, dataset: source.dataset }));
      }
      return config;
    })().catch(err => { discovering = null; throw err; });
    return discovering;
  }

  /* La rejilla viaja con el sistema en que se pidió: sin saberlo no se
     pueden convertir sus esquinas a latitud y longitud para dibujarla */
  const tag = (grid, crs) => (grid ? { ...grid, crs } : null);

  /* La caja ajustada a la malla fija de la fuente y pedida con
     `scaleSize` (ver «Malla de salida fija»). Los ejes de `scaleSize`
     se llaman como los de `subset`: el IGN rechaza mezclar nombres
     («The axis with the name 'Long' corresponds to the same axis as the
     subset with the name 'x'»). Si el servicio no entiende `scaleSize`
     (una excepción que no es fuera de cobertura ni pasajera), se anota
     para toda la sesión y se pide la caja tal cual, como antes: sin
     malla común, pero con datos.                                     */
  async function fetchAligned(cfg, params, [axX, axY], box, cell, digits, io = {}) {
    const scaled = !!cell && cfg.scaleSize !== false;
    const xs = scaled ? snapToCells(box.x0, box.x1, cell.x) : { a: box.x0, b: box.x1 };
    const ys = scaled ? snapToCells(box.y0, box.y1, cell.y) : { a: box.y0, b: box.y1 };
    const extra = [
      ["subset", `${axX}(${xs.a.toFixed(digits)},${xs.b.toFixed(digits)})`],
      ["subset", `${axY}(${ys.a.toFixed(digits)},${ys.b.toFixed(digits)})`]
    ];
    if (scaled) extra.push(["scaleSize", `${axX}(${xs.n}),${axY}(${ys.n})`]);
    try {
      return await fetchGrid(cfg, params, extra, io);
    } catch (err) {
      if (!scaled || isOutOfCoverage(err) || isRetryableElevError(err) || err.name === "AbortError") throw err;
      cfg.scaleSize = false;
      if (io.trace) io.trace("info", tr("el servicio no acepta scaleSize: se pide la caja tal cual (sin malla fija) el resto de la sesión"));
      return fetchAligned(cfg, params, [axX, axY], box, null, digits, io);
    }
  }

  /* Vía preferida: Web Mercator, el sistema del visor. `box` en metros
     Web Mercator. Salir de la cobertura es respuesta legítima y un tiempo
     agotado no dice nada de la vía: solo se abandona (`useWeb = false`)
     si el servicio no entiende la petición. `undefined` = vía no
     disponible, para que quien llama pruebe la siguiente.            */
  async function fetchWebBox(cfg, box, lat, io = {}) {
    if (!cfg.webCrs || cfg.useWeb === false) return undefined;
    const cell = elevOutputCell(cfg.cellMeters, lat);
    try {
      return tag(await fetchAligned(cfg, { subsettingCrs: cfg.webCrs }, [cfg.axisX, cfg.axisY],
        box, cell && { x: cell.web, y: cell.web }, 2, io), "web");
    } catch (err) {
      if (isOutOfCoverage(err) || isRetryableElevError(err) || err.name === "AbortError") throw err;
      cfg.useWeb = false;
      if (io.trace) io.trace("info", tr("el servicio no acepta recortes en Web Mercator: se pasa a geográficas el resto de la sesión"));
      return undefined;
    }
  }

  /* Respaldo: latitud y longitud. Si la cobertura es geográfica sus ejes
     ya tienen nombre (`latitude`/`longitude` en Digital Earth Africa);
     si no, los del IGN para el subsettingCrs geográfico.              */
  async function fetchGeoBox(cfg, { west, south, east, north }, io = {}) {
    if (!cfg.geoCrs || cfg.useGeo === false) return undefined;
    const ax = cfg.geographic ? cfg.axisX : "Long", ay = cfg.geographic ? cfg.axisY : "Lat";
    const cell = elevOutputCell(cfg.cellMeters, (south + north) / 2);
    try {
      return tag(await fetchAligned(cfg, { subsettingCrs: cfg.geoCrs }, [ax, ay],
        { x0: west, y0: south, x1: east, y1: north }, cell && { x: cell.lon, y: cell.lat }, 7, io), "geo");
    } catch (err) {
      if (isOutOfCoverage(err) || isRetryableElevError(err) || err.name === "AbortError") throw err;
      cfg.useGeo = false;
      if (io.trace) io.trace("info", tr("el servicio tampoco acepta recortes en geográficas"));
      return undefined;
    }
  }

  const outsideWgs84 = (cfg, lat, lon) => {
    const w = cfg.wgs84;
    return !!w && (lat < w.south || lat > w.north || lon < w.west || lon > w.east);
  };

  async function fetchValue(lat, lon) {
    const cfg = await discover();
    /* La extensión se comprueba ANTES de pedir: una petición fuera de
       la cobertura está condenada a fallar.                          */
    if (outsideWgs84(cfg, lat, lon)) return null;

    /* La ventana se ajusta a la retícula fija (ELEV_TILE_WEB/GEO), no al
       punto: así dos peticiones sobre la misma zona piden exactamente
       lo mismo. Una malla gruesa pide teselas MÚLTIPLO de la base
       (elevTileFactor): sin eso, 40 m de ventana sobre celdas de 200 m
       no llegan a un píxel y el IGN responde «out of memory» (medido
       con MDT200). Con el mismo origen, la tesela gruesa contiene a la
       fina del mismo punto, así que las dos mallas se solapan.        */
    const k = elevTileFactor(cfg.cellMeters);
    const tileWeb = ELEV_TILE_WEB * k;
    const p = toWebMercator(lat, lon);
    const cx = snapTile(p.x, tileWeb), cy = snapTile(p.y, tileWeb);
    const half = tileWeb / 2;
    /* Bordes a la malla de salida (ver «Malla de salida fija»): el resto
       del ajuste lo hace fetchAligned, que aquí ya no mueve nada.    */
    const cell = elevOutputCell(cfg.cellMeters, lat);
    const onCells = (a, b, v, c) => (c ? tileToCells(a, b, v, c) : { a, b });
    const wx = onCells(cx - half, cx + half, p.x, cell && cell.web);
    const wy = onCells(cy - half, cy + half, p.y, cell && cell.web);
    const web = await fetchWebBox(cfg, { x0: wx.a, y0: wy.a, x1: wx.b, y1: wy.b }, lat);
    if (web !== undefined) return web;

    const tileLon = ELEV_TILE_GEO.lon * k, tileLat = ELEV_TILE_GEO.lat * k;
    const tlon = snapTile(lon, tileLon), tlat = snapTile(lat, tileLat);
    const halfLon = tileLon / 2, halfLat = tileLat / 2;
    const gx = onCells(tlon - halfLon, tlon + halfLon, lon, cell && cell.lon);
    const gy = onCells(tlat - halfLat, tlat + halfLat, lat, cell && cell.lat);
    const geo = await fetchGeoBox(cfg, { west: gx.a, south: gy.a, east: gx.b, north: gy.b });
    if (geo !== undefined) return geo;

    /* Respaldo: coordenadas nativas de la cobertura */
    const n = cfg.geographic
      ? { x: lon, y: lat, half: k * ELEV_WINDOW / 111320 }
      : (() => {
          const u = latLngToUtm(lat, lon, cfg.zone);
          return u ? { x: u.easting, y: u.northing, half: k * ELEV_WINDOW } : null;
        })();
    if (!n) return null;
    /* El rechazo por extensión mira el punto CRUDO: si se mirara el
       ajustado a tesela, un punto cerca del borde de cobertura podría
       rechazarse por error aunque el punto real sí esté dentro.       */
    if (n.x < cfg.minX || n.x > cfg.maxX || n.y < cfg.minY || n.y > cfg.maxY) return null;

    /* Esta rejilla no llega a dibujarse (gridToLatLng no sabe situar el
       CRS nativo), pero se ajusta a la misma retícula por consistencia
       con las otras dos vías y para no romper su caché por cobertura. */
    const tileSize = n.half * 2;
    const tx = snapTile(n.x, tileSize), ty = snapTile(n.y, tileSize);
    return tag(await fetchGrid(cfg, {}, [
      ["subset", `${cfg.axisX}(${(tx - n.half).toFixed(1)},${(tx + n.half).toFixed(1)})`],
      ["subset", `${cfg.axisY}(${(ty - n.half).toFixed(1)},${(ty + n.half).toFixed(1)})`]
    ]), cfg.geographic ? "geo" : "native");
  }

  /* El caché guarda REJILLAS y se busca en él por COBERTURA: una rejilla
     sirve si contiene el punto pedido (indexar por celdas dejaba huecos
     donde la celda ya estaba "resuelta" pero la rejilla no llegaba). */
  const grids = [];   /* rejillas recientes, la más nueva al final     */

  /* Las zonas SIN datos sí se indexan por celda: no hay rejilla que
     delimite su extensión, y así no se pregunta por ellas sin parar */
  const emptyAt = new Set();
  const emptyKey = (lat, lon) => {
    const u = latLngToUtm(lat, lon);
    return u ? `${u.zone}/${Math.round(u.easting / ELEV_CELL)}/${Math.round(u.northing / ELEV_CELL)}` : null;
  };

  /* Un fallo que ha agotado sus intentos, en palabras del usuario */
  const failText = err => {
    const why = err.name === "TimeoutError" ? tr("el servicio no responde")
      : err.name === "TypeError"
        ? netFailText(tr("el servicio no admite consultas desde el navegador (CORS) o no está disponible"))
        : err.message;
    return err.attempts > 1 ? tr("{why} (tras {attempts} intentos)", { why, attempts: err.attempts }) : why;
  };

  return {
    source,
    discover,
    /* `undefined` = no se pudo consultar; `null` = sin dato ahí */
    async value(lat, lon) {
      for (let i = grids.length - 1; i >= 0; i--) {
        if (gridCovers(grids[i], lat, lon)) return grids[i];
      }
      const ek = emptyKey(lat, lon);
      if (ek && emptyAt.has(ek)) return null;
      if (!demRateOk()) {
        demError("rate", tr("demasiadas consultas seguidas, espera un momento"));
        return undefined;
      }
      try {
        const g = await fetchValue(lat, lon);
        if (g && g.located) {
          grids.push(g);
          while (grids.length > CFG.ELEV_CACHE_MAX) grids.shift();
        } else if (ek) {
          emptyAt.add(ek); /* sin rejilla utilizable en esta zona */
        }
        return g;
      } catch (err) {
        if (isOutOfCoverage(err)) {
          if (ek) emptyAt.add(ek);
          return null;
        }
        demError(source.id, `${label}: ${failText(err)}`);
        return undefined;
      }
    },
    /* Una tesela de mapa (el terreno de la vista 3D): la caja en metros Web
       Mercator, REMUESTREADA por el servidor a `size` × `size` celdas con
       `scaleSize` (medido con el IGN: devuelve exactamente la caja pedida, con la
       esquina en `xllcorner`/`yllcorner`, en 0,1-0,3 s). A diferencia de `area` no
       se ajusta a la malla fija de la fuente: una tesela de mapa quiere un
       número fijo de píxeles, no las celdas del modelo. `grid` es una rejilla,
       `null` = ahí no hay cobertura, `undefined` = esta fuente no sabe pedir
       así (sin Web Mercator, o sin `scaleSize`); un fallo se LANZA, para que
       quien llama decida el respaldo. Comparte con todo lo demás el tope de
       peticiones por segundo y cada intento lleva su tiempo máximo.       */
    async tile(box, size, signal) {
      const cfg = await discover();
      if (!cfg.webCrs || cfg.useWeb === false || cfg.scaleSize === false) return undefined;
      const w = cfg.wgs84;
      if (w) {
        const sw = map.options.crs.unproject(L.point(box.x0, box.y0)), ne = map.options.crs.unproject(L.point(box.x1, box.y1));
        if (ne.lat < w.south || sw.lat > w.north || ne.lng < w.west || sw.lng > w.east) return null;
      }
      await demRateWait(signal);
      const ax = cfg.axisX, ay = cfg.axisY;
      const extra = [
        ["subset", `${ax}(${box.x0.toFixed(2)},${box.x1.toFixed(2)})`],
        ["subset", `${ay}(${box.y0.toFixed(2)},${box.y1.toFixed(2)})`],
        ["scaleSize", `${ax}(${size}),${ay}(${size})`]
      ];
      try {
        return tag(await fetchGrid(cfg, { subsettingCrs: cfg.webCrs }, extra, { signal }), "web");
      } catch (err) {
        if (isOutOfCoverage(err)) return null;
        throw err;
      }
    },
    /* Una zona entera (perfil de una ruta): caja en lat/lng, pedida tal
       cual —sin retícula— por Web Mercator o, si no, en geográficas. No
       pasa por la caché: son rejillas grandes que solo sirven a ese
       perfil. Mismos tres estados que `value`, y un fallo se devuelve en
       `error` en vez de avisar: el perfil lo cuenta él al terminar.
       `trace` (opcional) recibe el detalle de cada petición.          */
    async area({ south, west, north, east }, signal, trace = null) {
      const cfg = await discover();
      const w = cfg.wgs84;
      if (w && (north < w.south || south > w.north || east < w.west || west > w.east)) {
        if (trace) trace("info", tr("fuera de la cobertura que declara el servicio: no se pide"));
        return { grid: null };
      }
      await demRateWait(signal);
      const io = { signal, trace };
      try {
        const a = toWebMercator(south, west), b = toWebMercator(north, east);
        const web = await fetchWebBox(cfg, {
          x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y)
        }, (south + north) / 2, io);
        if (web !== undefined) return { grid: web };
        const geo = await fetchGeoBox(cfg, { west, south, east, north }, io);
        if (geo !== undefined) return { grid: geo };
        return { grid: undefined, error: tr("{label}: el servicio no admite recortes en Web Mercator ni en geográficas", { label }) };
      } catch (err) {
        if (isOutOfCoverage(err)) return { grid: null };
        if (signal && signal.aborted) throw err;
        return { grid: undefined, error: `${label}: ${failText(err)}` };
      }
    }
  };
}

/* Del GetCapabilities se sacan coberturas (con su caja WGS84, para no
   pedir fuera de ella), formatos y sistemas.                         */
function parseWcsCapabilities(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  if (parserErrorText(doc)) return null;
  const coverages = elsByTag(doc, "CoverageId").map(el => el.textContent.trim()).filter(Boolean);
  if (!coverages.length) return null;
  const bboxes = {};
  for (const sum of elsByTag(doc, "CoverageSummary")) {
    const id = (text(sum, "CoverageId") || "").trim();
    const bb = firstByTag(sum, "WGS84BoundingBox");
    if (!id || !bb) continue;
    /* WGS84BoundingBox va siempre en orden longitud latitud */
    const lo = (text(bb, "LowerCorner") || "").trim().split(/\s+/).map(Number);
    const hi = (text(bb, "UpperCorner") || "").trim().split(/\s+/).map(Number);
    if (lo.length < 2 || hi.length < 2 || ![...lo, ...hi].every(Number.isFinite)) continue;
    bboxes[id] = { west: lo[0], south: lo[1], east: hi[0], north: hi[1] };
  }
  /* Conjuntos de datos que el servicio dice publicar (extensión INSPIRE:
     el IGN declara MDT05, MDT25… o MDS; Digital Earth Africa, ninguno).
     No dicen qué cobertura es cuál: eso lo decide `pickCoverage`.    */
  const datasets = elsByTag(doc, "SpatialDataSetIdentifier")
    .map(el => (text(el, "Code") || "").trim()).filter(Boolean);
  return {
    coverages, bboxes, datasets,
    formats: elsByTag(doc, "formatSupported").map(el => el.textContent.trim()).filter(Boolean),
    crs: elsByTag(doc, "crsSupported").map(el => el.textContent.trim()).filter(Boolean)
  };
}

/* De las candidatas descritas, la de celda MÁS FINA; a igualdad, la de
   sistema geográfico (se puede preguntar en latitud/longitud sin
   convertir nada) y, después, el orden de la propia fuente. Sin tamaño
   de celda conocido cuenta como la peor. Las que no se pudieron
   describir se descartan.                                           */
function pickFinestCoverage(described) {
  const usable = described.filter(c => c.desc);
  if (!usable.length) return null;
  const size = c => (c.desc.cellMeters > 0 ? c.desc.cellMeters : Infinity);
  return usable.reduce((best, c) => {
    const d = size(c) - size(best);
    /* medio metro de tolerancia: 5 m en grados y en UTM no dan
       exactamente el mismo número al pasarlos a metros           */
    if (d < -0.5) return c;
    if (d > 0.5) return best;
    return (c.desc.geographic && !best.desc.geographic) ? c : best;
  });
}

/* Lo elegido en el descubrimiento, en una línea para el registro de
   avisos. Pura, para probar el texto sin servicio.                  */
const ELEV_KIND_LABEL = { mdt: tr("MDT (terreno)"), mds: tr("MDS (superficie)") };
function describeElevChoice(source, cfg) {
  const fmt = cfg.format.kind === "ascii"
    ? tr("{name} (rejilla ASCII)", { name: cfg.format.name })
    : tr("{name} (el servicio no ofrece rejilla ASCII)", { name: cfg.format.name });
  const cell = cfg.cellMeters > 0
    ? tr("celda ≈ {m} m", { m: cfg.cellMeters < 10 ? cfg.cellMeters.toFixed(1) : Math.round(cfg.cellMeters) })
    : tr("tamaño de celda no declarado");
  return tr("{kind} · {label}: conjunto {dataset}, cobertura {coverage}, formato {format}, {cell}.",
    { kind: ELEV_KIND_LABEL[source.kind], label: source.label, dataset: source.dataset, coverage: cfg.coverageId, format: fmt, cell });
}

/* El MDT del IGN se publica en varias mallas y sistemas:
   `Elevacion<EPSG>_<paso>` (5, 25, 200, 500 y 1000 m; EPSG 4258, 4326,
   25830 o 4083). Cada conjunto de datos del catálogo (MDT05, MDT25,
   MDT200) es UNA malla: se queda con las coberturas de su paso, las
   geográficas primero, y entre esas decide pickFinestCoverage con lo
   que digan sus descripciones (dentro de una misma malla, el sistema). */
const mdtCoverages = step => ids => {
  const geo = new Set([4326, 4258]);
  return ids
    .map(id => ({ id, m: /^Elevacion(\d+)_(\d+)$/i.exec(id) }))
    .filter(x => x.m && Number(x.m[2]) === step)
    .sort((a, b) => (geo.has(Number(b.m[1])) ? 1 : 0) - (geo.has(Number(a.m[1])) ? 1 : 0))
    .map(x => x.id);
};

/* El MDS del IGN publica además coberturas "normalizadas" (mdsn_*), que
   dan la altura sobre el suelo y no la altitud: no sirven para comparar. */
function pickMdsCoverage(ids) {
  const absolute = ids.filter(id => !/mdsn|norm/i.test(id));
  return absolute.length ? absolute : ids.slice();
}

/* Digital Earth Africa publica decenas de coberturas (cultivos, agua,
   reflectancia…); de elevación, tres. Copernicus DEM es un modelo de
   SUPERFICIE (radar: edificios y vegetación incluidos), el que toca
   comparar con un MDT; SRTM y NASADEM son más antiguos y no aportan
   resolución.                                                       */
const pickDeaDemCoverage = ids => ids.filter(id => id === "dem_cop_30");

/* ---------- Catálogo de fuentes ----------
   Cada fuente es un servicio WCS 2.0 que da un modelo (`kind`): MDT
   (terreno) o MDS (superficie). El usuario elige una de cada tipo, o
   ninguna (Propiedades → Fuentes de datos, que se rellena desde esta
   lista). Añadir una fuente es añadir una entrada: `pickCoverage`
   filtra qué coberturas del servicio son candidatas, y del resto
   —formato, sistema, ejes, celda— se encarga el descubrimiento.     */
const IGN_MDT_BASE = "https://servicios.idee.es/wcs-inspire/mdt";
const IGN_MDT_ATTRIB = dataset => `${dataset} PNOA © <a href="https://www.ign.es">IGN</a> (CC BY 4.0)`;
/* `dataset` es el código con que el servicio publica el conjunto
   (INSPIRE SpatialDataSetIdentifier, comprobado en su GetCapabilities:
   MDT05, MDT25, MDT200… y MDS en el IGN); Digital Earth Africa no
   declara ninguno y se usa el nombre del producto. Con el proveedor,
   da nombre a las capas descargadas (elevNodeName). `timeout`, si lo
   hay, sustituye a ELEV_TIMEOUT por intento: Digital Earth Africa tarda
   17-33 s en la primera petición a una zona (medido, octubre de 2026). */
const ELEV_SOURCES = [
  {
    id: "ign-mdt05", kind: "mdt", label: tr("IGN — MDT05 (España, 5 m)"), dataset: "MDT05", provider: "IGN",
    base: IGN_MDT_BASE, pickCoverage: mdtCoverages(5), attrib: IGN_MDT_ATTRIB("MDT05")
  },
  {
    id: "ign-mdt25", kind: "mdt", label: tr("IGN — MDT25 (España, 25 m)"), dataset: "MDT25", provider: "IGN",
    base: IGN_MDT_BASE, pickCoverage: mdtCoverages(25), attrib: IGN_MDT_ATTRIB("MDT25")
  },
  {
    /* `coarse`: malla tan gruesa (200 m) que ni una ruta de 100 NM deja
       más de ~900 celdas en el árbol; el límite de longitud de un perfil
       (profileMaxM) existe para mallas finas y con ella como única fuente
       no se aplica (profileLimitApplies, 63-route-profile.js).          */
    id: "ign-mdt200", kind: "mdt", label: tr("IGN — MDT200 (España, 200 m)"), dataset: "MDT200", provider: "IGN",
    coarse: true,
    base: IGN_MDT_BASE, pickCoverage: mdtCoverages(200), attrib: IGN_MDT_ATTRIB("MDT200")
  },
  {
    id: "ign-mds", kind: "mds", label: tr("IGN — MDS (España, 5 m)"), dataset: "MDS", provider: "IGN",
    base: "https://wcs-mds.idee.es/mds", pickCoverage: pickMdsCoverage,
    attrib: 'MDS PNOA © <a href="https://www.ign.es">IGN</a> (CC BY 4.0)'
  },
  {
    id: "dea-cop30", kind: "mds",
    label: tr("Digital Earth Africa — Copernicus DEM 30 m (África, Canarias y sur peninsular)"),
    dataset: "COP-DEM GLO-30", provider: "Digital Earth Africa", timeout: 40000,
    base: "https://ows.digitalearth.africa/wcs", pickCoverage: pickDeaDemCoverage,
    attrib: 'Copernicus DEM © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018 '
      + '(Copernicus, UE/ESA), vía <a href="https://www.digitalearthafrica.org">Digital Earth Africa</a>'
  }
];
const ELEV_SOURCE_DEFAULT = { mdt: "ign-mdt05", mds: "ign-mds" };
/* Lo elegido ahora: id del catálogo, o null = «Ninguna» (no se pide) */
let elevSources = { ...ELEV_SOURCE_DEFAULT };

const elevSourceById = id => ELEV_SOURCES.find(s => s.id === id) || null;

/* Valida lo leído de IndexedDB contra el catálogo ACTUAL: un id que ya
   no existe (fuente retirada del código) o de otro tipo vuelve a la de
   por defecto; `null` es una elección legítima («Ninguna»). Devuelve
   null si el registro no tiene forma de elección.                    */
function validElevSources(r) {
  if (!r || typeof r !== "object") return null;
  const out = {};
  for (const kind of ["mdt", "mds"]) {
    const v = r[kind];
    const s = v === null ? null : elevSourceById(v);
    out[kind] = v === null ? null : (s && s.kind === kind ? s.id : ELEV_SOURCE_DEFAULT[kind]);
  }
  return out;
}

/* Un cliente por fuente, construido en su primera consulta y vivo toda
   la sesión: con él vive su descubrimiento (una sola vez) y su caché. */
const elevClients = new Map();
function sourceClient(id) {
  if (!elevClients.has(id)) elevClients.set(id, makeElevationSource(elevSourceById(id)));
  return elevClients.get(id);
}

/* Sufijo del nombre de una capa: de qué conjunto de datos y de qué
   proveedor sale cada modelo, «MDT25 + MDS (IGN)» o, con proveedores
   distintos, «MDT05 (IGN) + COP-DEM GLO-30 (Digital Earth Africa)».
   Pura: recibe las fuentes ya resueltas (null = no consultado).      */
function elevSourcesLabel(sources) {
  const used = sources.filter(Boolean);
  if (!used.length) return "";
  const providers = [...new Set(used.map(s => s.provider))];
  return providers.length === 1
    ? `${used.map(s => s.dataset).join(" + ")} (${providers[0]})`
    : used.map(s => `${s.dataset} (${s.provider})`).join(" + ");
}
const elevNodeName = (base, sources) => {
  const label = elevSourcesLabel(sources);
  return label ? `${base} — ${label}` : base;
};

/* ---------- Cuadrícula de elevaciones ----------
   Se dibuja lo que ha devuelto el servicio, celda por celda y en su
   sitio: la cabecera de la rejilla trae esquina y tamaño de celda. Cada
   celda muestra el terreno (MDT), la superficie (MDS) y su diferencia,
   o solo lo que se consultó si una de las dos fuentes está en
   «Ninguna». Cada consulta es una capa del árbol («Elevación N»).    */
const GRID_FILL_OPACITY = 0.4;   /* se ve la cartografía por debajo   */
/* A partir del zoom 21 las celdas ya son grandes en pantalla y el texto
   de 10 px se queda pequeño: crece un punto por nivel. Es un tamaño
   PROPORCIONAL A LA CELDA, no absoluto, así que la etiqueta debe
   recalcularse al cambiar el zoom, no solo al llegar datos.         */
const GRID_FONT_BASE = 10;   /* px, hasta el zoom umbral            */
const GRID_FONT_FROM = 21;   /* zoom a partir del cual crece        */
const GRID_FONT_MAX = 22;    /* tope, para que quepa en la celda    */

/* Por debajo del zoom 19 la celda es demasiado pequeña para tres líneas
   de texto legibles: se deja de escribir número y la propia celda se
   colorea como aviso. En el 19 cabe justo una línea, así que se muestra
   solo la diferencia (lo que de verdad importa: MDS por encima del MDT
   sugiere algo construido o vegetación). A partir del 20 caben las tres
   líneas de siempre.                                                 */
const ELEV_ZOOM_MINI = 18;      /* <=: sin texto, solo aviso de relleno */
const ELEV_ZOOM_DIFF_ONLY = 19; /* ==: una sola línea (la diferencia)  */
                                 /* >=20: las tres líneas, como siempre */
const GRID_ALERT_FILL = "#ff8a80"; /* rojo pastel, relleno de aviso a zoom bajo */

/* El tamaño de las cifras lo elige el usuario con los botones A− / A+ de la
   esquina inferior derecha (ver ElevFontControl): un escalón de
   ELEV_FONT_STEPS multiplica el tamaño de partida (y su tope). Se guarda
   (clave `elevFont`, ver 32-geojson.js).                                */
const ELEV_FONT_STEPS = [0.7, 0.85, 1, 1.2, 1.45, 1.75, 2.1, 2.5];
const ELEV_FONT_DEFAULT_STEP = 2; /* 1 */
let elevFontStep = ELEV_FONT_DEFAULT_STEP;
const elevFontScale = () => ELEV_FONT_STEPS[elevFontStep];

const gridFontSize = (zoom, scale = elevFontScale()) =>
  Math.round(Math.min(GRID_FONT_MAX, GRID_FONT_BASE + Math.max(0, Math.round(zoom) - GRID_FONT_FROM + 1)) * scale);

/* Banda de contenido según el zoom, ver comentario arriba. Pura: se
   prueba en Node sin necesitar un mapa real.                        */
function elevZoomBand(zoom) {
  const z = Math.round(zoom);
  if (z <= ELEV_ZOOM_MINI) return "mini";
  if (z === ELEV_ZOOM_DIFF_ONLY) return "diff";
  return "full";
}

/* Las bandas de arriba y el tamaño de letra están medidos para celdas de
   5 m (la malla de referencia). Una celda más gruesa (MDT25: 25 m; MDT200:
   200 m; Copernicus: 30 m) mide el doble en píxeles cada nivel de zoom
   antes, así que su texto cabe en un zoom MENOR: con la absoluta, una
   celda de 200 m no mostraba nada hasta el 19 —donde ya mide unos 870 px
   y su centro cae fuera de la pantalla— y el usuario la veía vacía aunque
   el cuadro de coordenadas sí leyera su altura. `elevCellZoomUp` es
   cuántos niveles se adelanta una celda: log2(metros / 5) por abajo,
   con un cuarto de nivel de tolerancia (una de 5,004 m es de 5), y 0 para
   las más finas (su comportamiento no cambia). Son metros de SUELO: la
   altura de la celda en latitud, que no depende de la proyección.     */
const ELEV_REF_CELL_M = 5;
const METERS_PER_DEGREE_LAT = 111195;
function elevCellZoomUp(cell) {
  const m = (cell.ne[0] - cell.sw[0]) * METERS_PER_DEGREE_LAT;
  if (!(m > ELEV_REF_CELL_M)) return 0;
  return Math.max(0, Math.floor(Math.log2(m / ELEV_REF_CELL_M) + 0.25));
}

/* El aviso se decide siempre en METROS, con independencia de la unidad
   de visualización: es un umbral físico fijo, no una comodidad de
   pantalla.                                                          */
const isElevAlert = cell => typeof cell.diff === "number" && cell.diff > CFG.ELEV_ALERT_DIFF;

/* La caja de la etiqueta acompaña al texto: tres líneas más margen */
const gridIconSize = font => [Math.round(font * 5.4), Math.round(font * 3.6)];
/* Una capa por consulta guardada en el árbol: refreshElevCells debe
   recalcular relleno y texto de todas ellas, y el cuadro de
   coordenadas busca en ellas la celda bajo el cursor. Es además la
   lista VIVA de cuadrículas del árbol (findRouteProfile busca aquí el
   perfil de una ruta), así que una capa que sale del árbol sale de la
   lista: su propio borrado, el de una carpeta que la contenga
   (removeSubtreeFromMap/removeRecordsFromMap) y deshacer
   (applySnapshot, que la vacía antes de reconstruir).               */
const elevGridGroups = [];
function forgetElevGridGroup(group) {
  const i = elevGridGroups.indexOf(group);
  if (i >= 0) elevGridGroups.splice(i, 1);
  syncElevFontControl(); /* sin cuadrículas en el mapa, A− / A+ se esconden */
}

/* Esquinas de la rejilla a latitud/longitud según el sistema en que se
   pidió. Web Mercator lo deshace Leaflet con su propia proyección; el
   geográfico ya son grados. El sistema nativo (UTM) no se dibuja: no
   tenemos la conversión inversa y preferimos no colocar mal la malla. */
function gridToLatLng(grid, x, y) {
  if (grid.crs === "web") {
    const p = map.options.crs.unproject(L.point(x, y));
    return [p.lat, p.lng];
  }
  if (grid.crs === "geo") return [y, x];
  return null;
}

/* Una celda lleva la clave `mdt`/`mds` solo si ESE modelo se consultó;
   `null` dentro de la clave es «se consultó y no hay dato». Lo guardado
   antes de poder elegir fuentes trae siempre las dos claves.          */
const hasMdt = cell => "mdt" in cell;
const hasMds = cell => "mds" in cell;

/* En la unidad de altitud de Propiedades (altitudeUnit), que es
   independiente de la de distancias                                  */
const fmtCell = v => v === null || v === undefined ? "—" : fmtHeightValue(v, altitudeUnit);
const fmtDiff = d => d === null || d === undefined ? "—"
  : (d >= 0 ? "+" : "") + fmtHeightValue(d, altitudeUnit);

/* Contenido de una celda según la banda de zoom (ver elevZoomBand):
   sin texto por debajo del 19, una sola línea en el 19, todas a partir
   del 20. Con un solo modelo consultado no hay diferencia que dar: la
   línea única es su valor. El aviso (`.alert`) va SIEMPRE en la
   diferencia cuando supera ELEV_ALERT_DIFF, sea cual sea la banda.  */
function elevCellTexts(cell, band) {
  if (band === "mini") return [];
  const t = hasMdt(cell), s = hasMds(cell);
  if (!(t && s)) return t ? [{ cls: "ec-t", text: fmtCell(cell.mdt) }] : s ? [{ cls: "ec-s", text: fmtCell(cell.mds) }] : [];
  const diff = { cls: "ec-d" + (isElevAlert(cell) ? " alert" : ""), text: fmtDiff(cell.diff) };
  if (band === "diff") return [diff];
  return [{ cls: "ec-t", text: fmtCell(cell.mdt) }, { cls: "ec-s", text: fmtCell(cell.mds) }, diff];
}
function elevCellHtml(cell, band) {
  return elevCellTexts(cell, band).map(x => `<span class="${x.cls}">${x.text}</span>`).join("");
}

/* Lo que mide una celda EN PÍXELES al zoom (real) dado: la longitud es
   lineal en grados; la latitud se estira por 1/cos(φ) en Web Mercator.  */
function elevCellPx(cell, zoom) {
  const pxPerDeg = 256 * 2 ** zoom / 360;
  const lat = (cell.sw[0] + cell.ne[0]) / 2;
  return { w: (cell.ne[1] - cell.sw[1]) * pxPerDeg,
           h: (cell.ne[0] - cell.sw[0]) * pxPerDeg / Math.cos(lat * Math.PI / 180) };
}

/* La banda que una celda MUESTRA de verdad: la de su zoom, salvo que sus
   cifras no quepan dentro de ella, y entonces la de «mini» (sin texto y con
   el relleno de aviso: rojo si el MDS supera al MDT, blanco si no), que es
   lo que ya se ve con poco zoom. Se mide con la caja del texto: la fuente
   es monoespaciada (un carácter ≈ 0,6 em) y las líneas miden 1,15 em
   (`.elev-cell` en styles.css). Lo hace depender del tamaño de las cifras
   que el usuario elija: más grandes, antes se pasa a «mini».          */
const ELEV_CHAR_EM = 0.602, ELEV_LINE_EM = 1.15;
function elevCellBand(cell, zoom, scale = elevFontScale()) {
  const z = zoom + elevCellZoomUp(cell);
  const band = elevZoomBand(z);
  if (band === "mini") return band;
  const texts = elevCellTexts(cell, band);
  if (!texts.length) return band;
  const font = gridFontSize(z, scale), px = elevCellPx(cell, zoom);
  const w = Math.max(...texts.map(x => x.text.length)) * font * ELEV_CHAR_EM;
  const h = texts.length * font * ELEV_LINE_EM;
  return w <= px.w && h <= px.h ? band : "mini";
}

/* El relleno del rectángulo solo avisa en la banda "mini": ahí es la
   ÚNICA señal visible (no hay texto), así que si MDS supera al MDT en
   más de ELEV_ALERT_DIFF se colorea en rojo pastel; el resto de bandas
   siempre llevan el blanco translúcido de siempre.                   */
function renderElevRect(rect, cell, zoom) {
  const mini = elevCellBand(cell, zoom) === "mini";
  rect.setStyle({ fillColor: (mini && isElevAlert(cell)) ? GRID_ALERT_FILL : "#ffffff" });
}

function cellIcon(html, font) {
  const [w, h] = gridIconSize(font);
  return L.divIcon({
    className: "elev-cell",
    html: `<span style="font-size:${font}px">${html}</span>`,
    iconSize: [w, h], iconAnchor: [w / 2, h / 2]
  });
}

/* Recalcula el aspecto de todas las celdas (relleno + texto): al cambiar
   el zoom (banda de contenido, tamaño de letra) y la unidad de altitud
   (setAltitudeUnit, Propiedades). La geometría de la cuadrícula no
   depende de ninguno de los dos, y volver a pedir datos sería absurdo:
   todo se recalcula a partir de `l._cell`, los valores crudos que ya
   guarda cada capa.                                                  */
function refreshElevCells() {
  const zoom = map.getZoom();
  for (const g of elevGridGroups) {
    for (const rect of g._rects) {
      renderElevRect(rect, rect._cell, zoom);
      if (rect._label) rect._label.setIcon(elevLabelIcon(rect._cell, zoom));
    }
  }
}

/* El icono de la cifra de una celda: banda y letra según su zoom EFECTIVO */
function elevLabelIcon(cell, zoom) {
  return cellIcon(elevCellHtml(cell, elevCellBand(cell, zoom)), gridFontSize(zoom + elevCellZoomUp(cell)));
}

/* Las cifras son marcadores DOM, y Leaflet recoloca CADA UNO en cada
   zoom aunque esté fuera de la vista: con el perfil de 10 NM a 5 m
   (4335 celdas) eso costaba 110-130 ms por paso de zoom, frente a unos
   50 ms solo con los rectángulos y 17-37 ms sin la capa (medido en
   Chromium headless). Así que solo existen las de las celdas A LA VISTA
   (con margen) y a partir del zoom 19, que es cuando se escribe algo;
   se crean y retiran al moverse. Una capa oculta no lleva ninguna.
   Con esto, el mismo perfil: 43-67 ms por paso de zoom (lo de los
   rectángulos) y 36 ms al pasar al zoom 20, antes 216-233 ms.        */
const ELEV_LABEL_PAD = 0.25; /* margen alrededor de la vista, en fracción */
/* Una celda mucho mayor que su cifra (MDT200 de cerca: cientos de
   píxeles) puede tener el centro fuera de la pantalla y estar tapándola
   entera: su cifra va entonces en el centro de lo que se VE de la celda
   (`elevLabelAnchor`, pura) y se recoloca al moverse. Las pequeñas, en
   su centro, como siempre.                                           */
const ELEV_BIG_CELL_LABELS = 3; /* una celda es «grande» desde tantas cifras de ancho */
function elevLabelAnchor(cell, plain, padded, big) {
  if (!big) return padded.contains(cell.center) ? cell.center : null;
  if (plain.contains(cell.center)) return cell.center;
  const s = Math.max(cell.sw[0], plain.getSouth()), n = Math.min(cell.ne[0], plain.getNorth());
  const w = Math.max(cell.sw[1], plain.getWest()), e = Math.min(cell.ne[1], plain.getEast());
  return s < n && w < e ? [(s + n) / 2, (w + e) / 2] : null;
}

function syncElevLabels() {
  const zoom = map.getZoom();
  const plain = map.getBounds(), padded = plain.pad(ELEV_LABEL_PAD);
  const pxPerDeg = 256 * 2 ** zoom / 360; /* en longitud, la proyección es lineal */
  for (const g of elevGridGroups) {
    const shown = rootGroup.hasLayer(g) && padded.intersects(g.getBounds());
    for (const rect of g._rects) {
      const cell = rect._cell;
      const z = zoom + elevCellZoomUp(cell);
      let at = null;
      if (shown && elevZoomBand(z) !== "mini") {
        const big = (cell.ne[1] - cell.sw[1]) * pxPerDeg > ELEV_BIG_CELL_LABELS * gridIconSize(gridFontSize(z))[0];
        at = elevLabelAnchor(cell, plain, padded, big);
        /* Lo caro (formatear las cifras) solo para las que están a la vista */
        if (at && elevCellBand(cell, zoom) === "mini") at = null;
      }
      if (at && !rect._label) {
        rect._label = L.marker(at, { interactive: false });
        rect._label._cell = cell;
        rect._label.setIcon(elevLabelIcon(cell, zoom));
        g.addLayer(rect._label);
      } else if (at) {
        if (at !== cell.center) rect._label.setLatLng(at); /* solo las grandes se mueven */
      } else if (rect._label) {
        g.removeLayer(rect._label);
        rect._label = null;
      }
    }
  }
}
map.on("moveend", syncElevLabels);
map.on("zoomend", refreshElevCells);

/* A− / A+ encima de la escala: el tamaño de las cifras de las celdas. Solo
   se ve mientras haya una cuadrícula de elevaciones (o un perfil) en el
   mapa. Cambiar el tamaño repinta las cifras y puede pasar celdas a «mini»
   (cuando ya no caben) o devolverlas a su banda. Va añadido DESPUÉS de la
   escala y la atribución (10-map.js): Leaflet pone cada control nuevo de
   una esquina inferior arriba de los anteriores.                         */
let elevFontBar = null;
function syncElevFontControl() {
  if (!elevFontBar) return;
  elevFontBar.hidden = !elevGridGroups.some(g => rootGroup.hasLayer(g));
  elevFontBar.querySelector(".ef-minus").classList.toggle("disabled", elevFontStep <= 0);
  elevFontBar.querySelector(".ef-plus").classList.toggle("disabled", elevFontStep >= ELEV_FONT_STEPS.length - 1);
}
function stepElevFont(dir) {
  const next = Math.max(0, Math.min(ELEV_FONT_STEPS.length - 1, elevFontStep + dir));
  if (next === elevFontStep) return;
  elevFontStep = next;
  refreshElevCells();
  syncElevLabels();
  syncElevFontControl();
  dbSaveElevFont(next).catch(() => {});
}
const ElevFontControl = L.Control.extend({
  options: { position: "bottomright" },
  onAdd() {
    const bar = elevFontBar = L.DomUtil.create("div", "leaflet-bar elev-font-bar");
    bar.hidden = true;
    const button = (cls, text, title, dir) => {
      const a = L.DomUtil.create("a", cls, bar);
      a.href = "#"; a.textContent = text; a.title = title;
      a.setAttribute("role", "button"); a.setAttribute("aria-label", title);
      a.addEventListener("click", e => {
        e.preventDefault(); stepElevFont(dir);
        /* `.leaflet-bar a:focus` pinta el fondo oscuro del hover: sin devolver el
           foco al visor el botón se quedaba «pulsado» tras el clic (y las teclas
           del visor, flechas y Re/Av Pág, tienen que seguir llegando).        */
        map.getContainer().focus({ preventScroll: true });
      });
    };
    button("ef-minus", "A\u2212", tr("Reducir el tamaño de las cifras de las celdas de elevación"), -1);
    button("ef-plus", "A+", tr("Aumentar el tamaño de las cifras de las celdas de elevación"), 1);
    L.DomEvent.disableClickPropagation(bar);
    return bar;
  }
});
map.addControl(new ElevFontControl());

/* Cálculo puro: convierte un par de rejillas (MDT/MDS) en registros de
   celda autocontenidos (esquinas en lat/lng + valores), sin construir
   nada de Leaflet. La malla MÁS FINA manda en la geometría (a igualdad,
   el terreno); de la otra se toma el valor de la celda que contiene el
   centro de cada una, que puede no existir (donde no llega NO se
   inventa ni se interpola). Con MDT25 o MDT200 y el MDS de 5 m, las
   celdas son las de 5 m y cada una lleva el MDT de la celda gruesa que
   la contiene: si mandara la gruesa, su centro caería casi siempre
   fuera de la tesela del MDS y la superficie saldría vacía. `kinds`
   dice qué modelos se consultaron: el que no, no aporta clave a la
   celda (ver hasMdt).                                                */
function buildElevCells(terrain, surface, kinds = { mdt: true, mds: true }) {
  const usable = g => (g && g.located ? g : null);
  const t = usable(terrain), s = usable(surface);
  const grid = t && s && s.crs === t.crs && s.cellX * s.cellY < t.cellX * t.cellY * 0.99 ? s : (t || s);
  if (!grid || !gridToLatLng(grid, grid.xll, grid.yll)) return null;

  /* Las dos mallas pueden no empezar en el mismo punto, así que el valor
     de la otra se busca por POSICIÓN, no por índice de celda.        */
  const sampleAt = (g, x, y) => {
    if (!g || !g.located || g.crs !== grid.crs) return null;
    const c = Math.floor((x - g.xll) / g.cellX);
    const r = g.rows - 1 - Math.floor((y - g.yll) / g.cellY);
    return (r >= 0 && r < g.rows && c >= 0 && c < g.cols) ? g.values[r][c] : null;
  };

  const cells = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const b = gridCellBounds(grid, r, c);
      const sw = gridToLatLng(grid, b.x0, b.y0);
      const ne = gridToLatLng(grid, b.x1, b.y1);
      if (!sw || !ne) continue;

      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      const mdt = terrain === grid ? grid.values[r][c] : sampleAt(terrain, cx, cy);
      const mds = surface === grid ? grid.values[r][c] : sampleAt(surface, cx, cy);
      const cell = { sw, ne, center: [(sw[0] + ne[0]) / 2, (sw[1] + ne[1]) / 2] };
      if (kinds.mdt) cell.mdt = mdt;
      if (kinds.mds) cell.mds = mds;
      cell.diff = (kinds.mdt && kinds.mds && typeof mdt === "number" && typeof mds === "number")
        ? mds - mdt : null;
      cells.push(cell);
    }
  }
  return { grid, role: terrain === grid ? "terrain" : "surface", cells };
}

/* El rectángulo de UNA celda; su cifra la pone syncElevLabels solo si
   está a la vista. Compartido entre una consulta nueva y la
   reconstrucción de una capa guardada (buildElevGridGroup), para que
   ambas se vean idénticas.                                          */
function makeElevCellRect(cell, zoom) {
  const rect = L.rectangle([cell.sw, cell.ne], {
    color: "#1b5e97", weight: 1, opacity: 0.8,
    fillColor: "#ffffff", fillOpacity: GRID_FILL_OPACITY,
    interactive: false
  });
  rect._cell = cell;
  rect._label = null;
  renderElevRect(rect, cell, zoom);
  return rect;
}

/* Construye una capa completa a partir de registros de celda ya
   calculados: se usa tanto al terminar una consulta como al restaurar
   una capa guardada desde IndexedDB. `_rects` guarda los rectángulos
   (las cifras entran y salen del grupo, ver syncElevLabels). Al entrar
   en el mapa (casilla marcada) pone las cifras de lo que se vea.
   Debe ser un L.featureGroup, no un L.layerGroup: subtreeBounds (usado
   por "Autoescalar", la lupa y el doble click) necesita getBounds(),
   que L.LayerGroup no tiene en Leaflet 1.9.4.                         */
function buildElevGridGroup(cells) {
  const group = L.featureGroup();
  const zoom = map.getZoom();
  group._rects = cells.map(cell => makeElevCellRect(cell, zoom));
  for (const rect of group._rects) group.addLayer(rect);
  group.on("add", syncElevLabels);
  /* A− / A+ solo con cuadrículas a la vista. Al salir, Leaflet dispara
     «remove» ANTES de quitarla de rootGroup (hasLayer sigue diciendo que sí):
     se mira un tic después.                                             */
  group.on("add", syncElevFontControl);
  group.on("remove", () => setTimeout(syncElevFontControl, 0));
  return group;
}

/* ---------- Lectura de una rejilla en un punto ---------- */

/* Posición de un punto en las coordenadas de una rejilla concreta */
function gridPoint(grid, lat, lon) {
  if (!grid || !grid.located) return null;
  if (grid.crs === "web") {
    const p = map.options.crs.project(L.latLng(lat, lon));
    return { x: p.x, y: p.y };
  }
  if (grid.crs === "geo") return { x: lon, y: lat };
  return null; /* nativo: sin conversión inversa, no se puede situar */
}

/* Valor de la rejilla bajo un punto.
   `undefined` = el punto queda FUERA (o no se puede situar);
   `null`      = dentro, pero sin dato en esa celda.                  */
function gridSample(grid, lat, lon) {
  const p = gridPoint(grid, lat, lon);
  if (!p) return undefined;
  const c = Math.floor((p.x - grid.xll) / grid.cellX);
  const r = grid.rows - 1 - Math.floor((p.y - grid.yll) / grid.cellY);
  if (r < 0 || r >= grid.rows || c < 0 || c >= grid.cols) return undefined;
  return grid.values[r][c];
}

const gridCovers = (grid, lat, lon) => gridSample(grid, lat, lon) !== undefined;

/* Punto-en-rectángulo sobre un registro de celda ya guardado (sw/ne en
   lat/lng): la lectura del cuadro de coordenadas no tiene la rejilla
   WCS original, solo las celdas de cada capa.                        */
function pointInCell(cell, lat, lng) {
  const loLat = Math.min(cell.sw[0], cell.ne[0]), hiLat = Math.max(cell.sw[0], cell.ne[0]);
  const loLng = Math.min(cell.sw[1], cell.ne[1]), hiLng = Math.max(cell.sw[1], cell.ne[1]);
  return lat >= loLat && lat <= hiLat && lng >= loLng && lng <= hiLng;
}

/* Celda descargada bajo el cursor, en las capas de elevaciones VISIBLES
   (las que están en rootGroup: casilla marcada), o null. Es lo que
   enseña el cuadro de coordenadas, sin red. Barrido lineal de los
   rectángulos: una consulta trae del orden de cien celdas y se lanza
   a mano, así que aun con decenas de consultas son pocos miles de
   comparaciones por fotograma; las capas ocultas ni se recorren.    */
function elevCellAt(lat, lng) {
  for (let i = elevGridGroups.length - 1; i >= 0; i--) {
    const g = elevGridGroups[i];
    if (!rootGroup.hasLayer(g)) continue;
    let found = null;
    g.eachLayer(l => {
      if (!found && l instanceof L.Rectangle && l._cell && pointInCell(l._cell, lat, lng)) found = l._cell;
    });
    if (found) return found;
  }
  return null;
}

/* ---------- Consulta puntual (menú contextual del visor) ----------
   «Consultas › Elevación» pide a las fuentes elegidas la tesela de
   la retícula que contiene el punto pulsado y la convierte en una capa
   del árbol. Todo lo descargado en una carga de página cuelga de UNA
   carpeta «Sesión AAAA-MM-DD HH:MM» dentro de la sección «Elevaciones»,
   una capa por consulta, para poder ocultar o borrar cada una aparte.
   La carpeta se recuerda por REFERENCIA, no por nombre: dos sesiones
   pueden llamarse igual (mismo minuto) y una sesión anterior restaurada
   de IndexedDB no es esta. Si se borra (o un deshacer reconstruye el
   árbol), la siguiente consulta crea otra.                          */
let elevSessionLi = null;
/* Tesela ya consultada en esta sesión CON LAS MISMAS FUENTES → su capa:
   repetirla no pide nada, señala la que ya hay. Las fuentes van en la
   clave: tras cambiar el MDS en Propiedades, la misma tesela es otra
   consulta (otro modelo, otra malla).                                */
const elevSessionKeys = new Map();
const elevInFlight = new Set();
const elevAttribDone = new Set();

const ALT_ROTATED_WHY = tr("La consulta de elevación no está disponible con el mapa rotado: "
  + "pulsa R o la brújula para poner el norte arriba.");
const ELEV_NO_SOURCES_WHY = tr("Sin fuentes de elevación: elígelas en Propiedades → Fuentes de datos.");

/* La atribución de cada fuente que ha respondido, una vez por sesión
   (CC BY 4.0 y la licencia de Copernicus lo exigen)                   */
function addElevAttribution(id) {
  if (elevAttribDone.has(id)) return;
  elevAttribDone.add(id);
  map.attributionControl.addAttribution(elevSourceById(id).attrib);
}

/* Sin aviso de «consultando» en el registro (el usuario lo pidió así),
   la única señal de que hay una consulta en marcha es el cursor de
   espera sobre el mapa: una primera petición puede tardar medio minuto
   con sus reintentos.                                                */
const syncElevBusy = () => map.getContainer().classList.toggle("elev-busy", elevInFlight.size > 0);

/* Motivo por el que la entrada del menú está deshabilitada, o false */
function elevQueryDisabled() {
  if (isMapRotated()) return ALT_ROTATED_WHY;
  if (!elevSources.mdt && !elevSources.mds) return ELEV_NO_SOURCES_WHY;
  return false;
}

/* «AAAA-MM-DD HH:MM» en hora local: nombre de la carpeta de sesión */
function sessionStamp(d) {
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const elevQueryKey = (latlng, ids) => {
  const p = toWebMercator(latlng.lat, latlng.lng);
  return `${ids.mdt || "-"}|${ids.mds || "-"}|${latticeKey(p.x, p.y)}`;
};

async function ensureElevSessionFolder() {
  if (elevSessionLi && elevSessionLi.isConnected) return elevSessionLi;
  const section = ensureNamedSection(tr("Elevaciones")).parentElement;
  elevSessionLi = await createFolderNode(section, tr("Sesión {stamp}", { stamp: sessionStamp(new Date()) }));
  return elevSessionLi;
}

/* Una capa normal del árbol: persistente, con casilla, borrable. La de
   un perfil de ruta lleva además sus curvas (`profile`, ver
   63-route-profile.js), también en el grupo: así la encuentra
   findRouteProfile aunque su fila no exista aún.                     */
function makeElevGridNode(name, cells, profile = null) {
  /* En la lista ANTES de entrar en el mapa: al entrar pone sus cifras
     (syncElevLabels), y solo recorre las capas de la lista.          */
  const group = buildElevGridGroup(cells);
  group._profile = profile;
  elevGridGroups.push(group);
  group.addTo(rootGroup);
  const li = makeNode({
    name, layer: group, styleable: false, focusable: true,
    onDelete: () => forgetElevGridGroup(group)
  });
  li._elevGrid = { cells, profile };
  return li;
}

async function queryElevationAt(latlng) {
  const why = elevQueryDisabled();
  if (why) { navMessage(why); return; }
  const ids = { mdt: elevSources.mdt, mds: elevSources.mds };
  const key = elevQueryKey(latlng, ids);
  const prev = elevSessionKeys.get(key);
  if (prev && prev.isConnected) {
    highlightNode(prev);
    blinkLayer(prev);
    navMessage(tr("Esa celda ya está descargada en esta sesión: «{name}».", { name: prev._name }), { tone: "info" });
    return;
  }
  if (elevInFlight.has(key)) return;
  elevInFlight.add(key);
  syncElevBusy();
  try {
    const ask = id => (id ? sourceClient(id).value(latlng.lat, latlng.lng) : Promise.resolve(null));
    const [terrain, surface] = await Promise.all([ask(ids.mdt), ask(ids.mds)]);

    for (const [id, got] of [[ids.mdt, terrain], [ids.mds, surface]]) {
      if (id && got !== undefined) addElevAttribution(id);
    }

    const built = buildElevCells(terrain || null, surface || null, { mdt: !!ids.mdt, mds: !!ids.mds });
    if (!built || !built.cells.length) {
      /* Una fuente que falló (`undefined`) ya avisó por su cuenta
         (demError); «sin datos» solo si alguna de las ELEGIDAS respondió
         de verdad —la que está en «Ninguna» no cuenta como respuesta. */
      const answered = (ids.mdt && terrain !== undefined) || (ids.mds && surface !== undefined);
      if (answered) {
        navMessage(tr("Elevación: sin datos en ese punto (fuera de la cobertura de las fuentes elegidas)."),
          { tone: "info" });
      }
      return;
    }

    pushUndo(tr("consultar elevación"));
    const folder = await ensureElevSessionFolder();
    const name = elevNodeName(nextNumberedName(tr("Elevación")),
      [elevSourceById(ids.mdt), elevSourceById(ids.mds)]);
    const li = makeElevGridNode(name, built.cells);
    nodeUl(folder).appendChild(li);
    refreshAncestorChecks(li);
    scheduleSave();
    elevSessionKeys.set(key, li);
  } finally {
    elevInFlight.delete(key);
    syncElevBusy();
  }
}

/* Reconstruye una capa de elevaciones guardada (usado al restaurar el
   árbol), como registro pendiente. Sigue el patrón de las capas
   normales (t === "layer"): se construye desconectada y solo se añade a
   rootGroup si está marcada; el DOM lo pone materializeRecords después. */
function buildElevGridRecord(n) {
  const group = buildElevGridGroup(n.cells);
  /* Entrada ajena (.kite.json, portapapeles): un perfil mal formado se
     descarta y la capa queda como cuadrícula normal.                 */
  group._profile = n.profile === undefined ? null : validRouteProfile(n.profile);
  elevGridGroups.push(group);
  if (n.checked) group.addTo(rootGroup);
  const rec = { t: "elevGrid", name: n.name, checked: !!n.checked, cells: n.cells,
                profile: group._profile, _layer: group };
  /* Mientras la fila no exista, quien cambie el perfil (las torres, los
     obstáculos: 63-route-profile.js) lo escribe aquí; con fila, en la fila */
  group._rec = rec;
  return rec;
}

/* Reconstruye una ortofoto guardada (usado al restaurar el árbol), como
   registro pendiente. Sigue el patrón de las capas normales
   (t === "layer"): se construye desconectada y solo se añade a
   rootGroup si está marcada; el DOM lo pone materializeRecords después. */
function buildImageOverlayRecord(n) {
  const bounds = L.latLngBounds([n.box.south, n.box.west], [n.box.north, n.box.east]);
  const layer = L.imageOverlay(n.dataUrl, bounds, { opacity: n.opacity });
  if (n.checked) layer.addTo(rootGroup);
  return { t: "imageOverlay", name: n.name, checked: !!n.checked, box: n.box, dataUrl: n.dataUrl, opacity: n.opacity, _layer: layer };
}
