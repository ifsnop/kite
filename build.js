#!/usr/bin/env node
/* Construye kitelocal.html (y su derivada minificada) a partir de src/.

   El producto es UN SOLO archivo que se abre con doble clic: por eso el
   build es una CONCATENACIÓN literal, no un empaquetador. No minifica,
   no envuelve en un IIFE y no transforma nada. Todo el código comparte
   un único ámbito de nivel superior y las pruebas de navegador acceden
   a esos símbolos directamente; envolverlo lo rompería. Los módulos ES
   tampoco valen: Chrome los bloquea por CORS sobre file://.

   Además se escribe kitelocal.min.html, que es lo que sirve GitHub
   Pages. Es una DERIVADA del anterior, nunca una fuente: no se edita, no
   se lee y las suites de extracción no la tocan (borrar los comentarios
   las dejaría sin marcadores). Pages ya envía gzip, y minificar solo HTML y
   CSS apenas lo reduce (~5 %); lo que de verdad reduce la transmisión es
   minificar también el JavaScript: −55 % comprimido (−53 % en disco),
   medido el 2026-11-01. Porcentajes y no bytes: el archivo crece con cada
   función y una cifra absoluta se queda vieja.

   Uso:  node build.js            construye los dos
         node build.js --check    no escribe; falla si lo construido no
                                  coincide con lo que hay en el disco
         node build.js --watch    reconstruye al guardar cualquier fuente
                                  (sin minificar: ver más abajo)
*/
const fs = require("fs");
const path = require("path");
const { minify } = require("html-minifier-terser");

const ROOT = __dirname;
const SRC = path.join(ROOT, "src");
const OUT = path.join(ROOT, "kitelocal.html");
const OUT_MIN = path.join(ROOT, "kitelocal.min.html");
/* El service worker (uso sin conexión) NO es parte del producto de un solo
   archivo: solo importa servido por http(s), y el navegador exige que sea
   un script propio del mismo origen (ni blob: ni data:, ni el propio HTML,
   que se serviría como text/html). Se COPIA tal cual, sin transformar,
   para que `sw.js` en la raíz sea siempre el de src/ (ver offline.md).   */
const SW_SRC = path.join(SRC, "sw.js");
const OUT_SW = path.join(ROOT, "sw.js");

/* ORDEN DE CARGA. No es cosmético: todo comparte un mismo ámbito y hay
   dependencias de orden que ningún `node --check` detecta — una
   variable usada dentro del `onAdd` de un control debe declararse antes
   que ese control o se cae por zona muerta temporal. Antes este
   contrato solo existía como "está más arriba en el scroll"; aquí se
   lee y se revisa en el diff. Al mover un archivo de sitio, pensarlo. */
const JS = [
  "03-i18n.js",           /* idiomas de la interfaz: tr(), trn(), registro de idiomas y
                             traductor del HTML. Sin dependencias; va el primero para
                             que cualquier archivo posterior pueda llamar a tr() en su
                             nivel superior, una vez fijado el idioma (04-i18n-init)  */
  "04-i18n-en.js",        /* diccionario inglés (registerLang). Un idioma nuevo es un
                             archivo igual a este y una línea más aquí, ANTES de init  */
  "04-i18n-init.js",      /* fija el idioma elegido y traduce el HTML estático; va tras
                             todos los diccionarios (necesita saber cuáles hay)       */
  "04-tunables.js",       /* settings the user can tune in Propiedades (CFG): data and
                             pure functions only, after N_() and before every file
                             that reads CFG                                      */
  "05-mdi-icons.js",      /* GENERADO por fetch-icons.js: cuerpos SVG empotrados.
                             Datos puros, sin ninguna dependencia, y antes de
                             todo lo que los use                              */
  "06-offline.js",        /* uso sin conexión: lista del service worker, indicador
                             «Sin conexión» y netFailText; solo DECLARA funciones */
  "07-lazy-libs.js",      /* html2canvas, geotiff.js y proj4js bajo demanda
                             (ensureLib): datos y una función, sin dependencias */
  "08-map-rotation.js",   /* rotación del mapa (derivada de leaflet-rotate):
                             parchea prototipos de Leaflet, así que va
                             ANTES de crear el mapa en 10-map.js          */
  "09-leaflet-events.js", /* índice de oyentes de Leaflet (añadir N capas
                             era O(N²)); parchea Evented, ANTES del mapa */
  "09-canvas-seamless.js",/* polígonos de solo relleno sin costuras (L.Canvas._draw
                             con tandas); parchea Canvas, ANTES del mapa      */
  "09-load-progress.js",  /* the line that says how much of the view is still loading; hooks L.TileLayer,
                             so before the first layer is made */
  "10-map.js",            /* mapa, capas de teselas, constantes globales */
  "11-base-panel.js",     /* panel de mapas base */
  "12-copernicus.js",     /* Copernicus DEM vía Sentinel Hub y grupo raíz del visor */
  "20-kml-geom.js",       /* coordenadas y geometrías KML */
  "30-tree-walk.js",      /* árbol: recorrido nodo a nodo */
  "31-tree-node.js",      /* árbol: fábrica de nodos */
  "32-geojson.js",        /* validación de GeoJSON y TopoJSON */
  "33-kml-import.js",     /* apertura tolerante del XML, importación */
  "34-shp-import.js",     /* shapefiles: agrupar piezas, .prj, a GeoJSON */
  "35-export-formats.js", /* exportar a KML y GeoJSON (registros → texto) y minimenú de 💾 */
  "36-gpx-import.js",     /* importar GPX: waypoints, rutas y tracks a un FeatureCollection */
  "40-panel-actions.js",  /* acciones del panel, buscador de lugares */
  "41-selection.js",      /* selección, Ctrl+A, portapapeles */
  "42-hittest.js",        /* acierto bajo el cursor del menú contextual */
  "43-points-editor.js",  /* lista de puntos editable, diálogos de estilo */
  "44-dialogs.js",        /* diálogos restantes y credenciales */
  "45-tree-filter.js",    /* filtro del árbol: el buscador del panel deja solo lo que coincide */
  "50-splitter.js",       /* separador redimensionable */
  "51-geodesy.js",        /* geodesia y UTM */
  "52-measure.js",        /* herramientas de medición */
  "53-range-rings.js",    /* anillos de alcance y sectores (menú contextual › Crear); sin DOM al cargar */
  "54-attr-table.js",     /* tabla de atributos de una carpeta (botón ▦); sin DOM al cargar */
  "55-attr-style.js",     /* estilo por atributo: categorías y graduado sobre la tabla de atributos; sin DOM al cargar */
  "60-elevation.js",      /* elevaciones: WCS, cuadrícula */
  "61-daynight.js",       /* iluminación real día/noche (efecto WebGL) */
  "62-geocalc.js",        /* calculadora geodésica (ángulo de elevación) */
  "63-route-profile.js",  /* perfil de una ruta (MDS por trozos, gráfica SVG) */
  "64-cog.js",            /* ortofotos COG: almacén "rasters", GridLayer reproyectada */
  "64-screen-overlay.js", /* leyenda de un KML (ScreenOverlay): capa fija al visor, CSS puro y validación; sin DOM al cargar (usa L al cargar: no puede ir entre 52 y 60, que una prueba extrae sin Leaflet) */
  "65-cadastre.js",       /* parcela catastral (menú contextual): RCCOOR + WFS INSPIRE del Catastro */
  "66-arcgis.js",         /* servicios ArcGIS (MapServer) como nodo del árbol: /export por teselas y /query */
  "67-wikipedia.js",      /* artículos de Wikipedia a menos de 5 km (menú contextual): geosearch + extracts */
  "68-whats-new.js",      /* the «Novedades» window at startup: what each release brought */
  "69-routing.js",        /* itineraries with openrouteservice (HeiGIT): pure part,
                             request, dialog and tree; uses 40, 43, 52, 65 at run time */
  "70-view-controls.js",  /* controles de vista y menú contextual */
  "72-view3d.js",         /* read-only 3D view (MapLibre + deck.gl, on demand);
                             uses 20, 32, 35, 42 at run time */
  "73-screening.js",
  "74-screening-layer.js",     /* PREDICT screening (.scr v2): pure core of the single-radar
                             coverage (parser, crossings, rings, Vincenty); no DOM, no L */
  "75-stars-data.js",         /* GENERADO por fetch-stars.js: las estrellas brillantes del
                                 cielo de la vista 3D (datos puros) */
  "76-view3d-sky.js",         /* cielo de la vista 3D: degradado según el sol, sol y luna,
                                 nubes y estrellas reales (WebGL propio detrás del de MapLibre) */
  "77-view3d-dem.js",         /* terreno de la vista 3D: protocolo kitedem:// que sirve teselas
                                 Terrarium del MDT del IGN según el zoom (o de AWS) */
  "78-track-time.js",         /* GPX tracks in time (⏱): clock, trail, its canvas and bar;
                                 uses 30, 31, 41, 43 at run time, and #time-bar */
  "79-track-hours.js",        /* «Poner horas…»: hours for any line or route, shared by distance;
                             uses 42, 43, 51, 52, 69, 78 at run time, and #hours-dialog */
  "80-view3d-buildings.js",   /* buildings of the 3D view: blocks of the Cadastre's WFS, floors → height;
                             uses 65, 72 at run time */
  "81-view3d-select.js",      /* 3D view: click and right click on a layer, and the selection highlighted;
                                 the style of 72 uses its constants, only once it opens */
  "82-view3d-clouds.js",      /* volumetric clouds of the 3D sky, by day; other ones each session */
  "83-view3d-roofs.js",       /* the PNOA orthophoto on the roofs of the Cadastre's buildings (deck.gl);
                             uses 10, 52, 65, 72, 80 at run time */
  "84-frame-meter.js",        /* graph of the latency of each frame, an advanced preference; uses 10, 72 at run time */
  "85-perf-test.js",          /* a minute of 3D view over Madrid, always the same, to compare options; uses 43, 72, 80, 83, 84
                             at run time */
  "99-boot.js"            /* arranque: restaurar el árbol guardado */
];

function read(p) { return fs.readFileSync(p, "utf8"); }

/* Un archivo suelto en src/js que nadie declare en JS se perdería en
   silencio: es el fallo evidente de tener el orden en una lista.     */
function checkManifest() {
  const onDisk = fs.readdirSync(path.join(SRC, "js")).filter(f => f.endsWith(".js")).sort();
  const declared = [...JS].sort();
  const missing = onDisk.filter(f => !declared.includes(f));
  const ghost = declared.filter(f => !onDisk.includes(f));
  if (missing.length) throw new Error(`src/js tiene archivos que no están en el manifiesto de build.js: ${missing.join(", ")}`);
  if (ghost.length) throw new Error(`el manifiesto de build.js nombra archivos que no existen: ${ghost.join(", ")}`);
}

function build() {
  checkManifest();
  const tpl = read(path.join(SRC, "index.html"));
  const css = read(path.join(SRC, "styles.css"));
  const js = JS.map(f => read(path.join(SRC, "js", f))).join("");
  for (const mark of ["{{STYLES}}", "{{SCRIPTS}}"]) {
    if (!tpl.includes(mark)) throw new Error(`src/index.html no tiene el marcador ${mark}`);
  }
  /* La versión semántica es la de package.json, no un valor a mano
     duplicado en el JS: se hornea aquí en un marcador dentro del propio
     texto de 10-map.js, igual que STYLES/SCRIPTS se hornean en la
     plantilla. Sigue siendo determinista (misma entrada, mismo
     resultado) porque package.json es, desde aquí, otra fuente más que
     build.js lee — la comprobación de identidad byte a byte no se ve
     afectada. Al contrario que BUILD (que cambia en cada generación),
     esta solo cambia cuando alguien sube package.json.version a mano,
     al preparar un release (ver «Versión y releases de GitHub»).     */
  /* JSON.parse(read(...)), no require(): require() cachea el módulo, y
     --watch llama a build() una y otra vez sin reiniciar el proceso —
     con require() un cambio de versión mientras watch sigue abierto se
     quedaría sin ver hasta reiniciarlo, justo lo que build() evita para
     el resto de fuentes releyéndolas del disco en cada build().       */
  const pkg = JSON.parse(read(path.join(ROOT, "package.json")));
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) {
    throw new Error(`package.json tiene una versión con forma rara: "${pkg.version}"`);
  }
  if (!js.includes("{{VERSION}}")) throw new Error("src/js/10-map.js no tiene el marcador {{VERSION}}");
  const jsVersioned = js.replace("{{VERSION}}", () => pkg.version);
  /* Se sustituye la LÍNEA entera del marcador (incluido su \n) por el
     contenido, que ya trae el suyo: así la salida no gana ni pierde
     saltos respecto del archivo original.
     El reemplazo va como FUNCIÓN, no como cadena: con una cadena, los
     `$&`, `$1`, `$'`… del contenido insertado se interpretarían como
     patrones de sustitución. No es hipotético — el propio código tiene
     un `.replace(/…/g, "\\$&")` para escapar expresiones regulares, y
     con la forma de cadena salía convertido en el marcador entero.
     Lo cazó la comprobación de identidad byte a byte.                 */
  return tpl.replace("{{STYLES}}\n", () => css).replace("{{SCRIPTS}}\n", () => jsVersioned);
}

/* Opciones del minificado. Dos elecciones deliberadas:

   - `conservativeCollapse` colapsa los espacios a UNO, nunca a cero. Sin
     él, el colapso normal recorta también el espacio entre etiquetas en
     línea y pega dos palabras: hay texto así en los diálogos (ver el
     <strong>latitud, longitud y altitud</strong> de src/index.html).
     Contra gzip, conservar ese espacio no cuesta nada.
   - NO se activan `removeAttributeQuotes` ni `removeRedundantAttributes`
     ni parientes: aquí los atributos son carga útil — cada
     `integrity` con su `crossorigin` (sin SRI el navegador bloquea
     Leaflet y la página queda en blanco) y el <meta> de la CSP.

   `minifyJS` pasa por terser con `mangle.toplevel` en false, su valor
   por defecto: los nombres de nivel superior sobreviven, y de eso
   depende el ámbito global compartido del producto.                  */
const MINIFY_OPTS = {
  collapseWhitespace: true,
  conservativeCollapse: true,
  removeComments: true,
  minifyCSS: true,
  minifyJS: true,
  /* Por defecto el minificador trata `<?…?>` y `<%…%>` como fragmentos de
     plantilla PHP/ASP: los sustituye por un marcador con letras
     ALEATORIAS antes de pasar el script a terser y los devuelve después.
     Aquí `<?xml …?>` es un literal de JS (35-export-formats.js), y esas
     letras entraban en la tabla de frecuencias con la que terser elige
     los nombres cortos: ante un empate, cada ejecución daba un nombre
     distinto y `--check` fallaba una de cada seis sin tocar nada.
     Medido: 3 resultados distintos en 14 ejecuciones del mismo HTML; con
     la lista vacía, 1 en 30. Nada de aquí es una plantilla de servidor. */
  ignoreCustomFragments: []
};
const minifyHtml = html => minify(html, MINIFY_OPTS);

/* El paso de build es la fricción que este reparto introduce; --watch la
   quita casi entera: se deja corriendo y basta recargar el navegador.
   El retardo agrupa el guardado de varios archivos seguidos y evita
   reconstruir a medias.
   AQUÍ NO SE MINIFICA, a propósito: minificar en cada pulsación devuelve
   la fricción que este modo existe para quitar, y lo que se recarga
   mientras se trabaja es el archivo legible. Quien use watch tiene que
   pasar por `npm run build` antes de empujar; si se olvida, lo caza
   `npm run check` —en local y en el CI—, que es para lo que está.    */
if (process.argv.includes("--watch")) {
  let timer = null;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const stamp = new Date().toTimeString().slice(0, 8);
        const out = build();
        fs.writeFileSync(OUT, out);
        console.log(`[${stamp}] ✓ kitelocal.html reconstruido `
          + `(${Buffer.byteLength(out, "utf8")} bytes, sin minificar)`);
      } catch (err) {
        console.error(`✗ ${err.message}`);
      }
    }, 80);
  };
  for (const dir of [SRC, path.join(SRC, "js")]) {
    fs.watch(dir, rebuild);
  }
  rebuild();
  console.log("Vigilando src/ — Ctrl+C para parar");
  console.log("  (no se genera kitelocal.min.html: haz `npm run build` antes de empujar)");
  return;
}

/* minify() es asíncrona, así que a partir de aquí todo va dentro de una
   función async. Un fallo de configuración (manifiesto descuadrado,
   marcador perdido) debe leerse de un vistazo, no como una traza.    */
(async () => {
  let out, min;
  try {
    out = build();
    min = await minifyHtml(out);
  } catch (err) {
    console.error(`✗ ${err.message}`);
    process.exit(2);
  }

  const sw = read(SW_SRC);

  if (process.argv.includes("--check")) {
    /* Se comprueban TODOS y se dice cuál está desfasado: con un solo
       mensaje genérico habría que ir a mirar cuál de ellos falla.    */
    const stale = [[OUT, out], [OUT_MIN, min], [OUT_SW, sw]]
      .filter(([file, built]) => (fs.existsSync(file) ? read(file) : null) !== built)
      .map(([file]) => path.basename(file));
    if (!stale.length) {
      console.log("✓ kitelocal.html, kitelocal.min.html y sw.js están al día respecto de src/");
      process.exit(0);
    }
    console.error(`✗ ${stale.join(" y ")} NO coincide${stale.length > 1 ? "n" : ""} con src/: `
      + "hay cambios sin construir.\n"
      + "  Ejecuta:  npm run build\n"
      + "  (si has editado un archivo generado a mano, ese cambio se perderá: el fuente es src/)");
    process.exit(1);
  }

  fs.writeFileSync(OUT, out);
  fs.writeFileSync(OUT_MIN, min);
  fs.writeFileSync(OUT_SW, sw);
  const b = Buffer.byteLength(out, "utf8"), mb = Buffer.byteLength(min, "utf8");
  console.log(`✓ kitelocal.html generado desde src/ (${JS.length} archivos JS, ${b} bytes)`);
  console.log(`✓ kitelocal.min.html (${mb} bytes, ${(100 - 100 * mb / b).toFixed(0)}% menos) `
    + "— es lo que sirve GitHub Pages");
  console.log(`✓ sw.js copiado de src/sw.js (${Buffer.byteLength(sw, "utf8")} bytes) — uso sin conexión`);
})();
