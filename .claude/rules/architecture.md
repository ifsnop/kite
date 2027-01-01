---
description: Orden y dependencias del manifiesto de módulos en src/js.
paths:
  - "src/js/**"
  - "build.js"
---

## Arquitectura (orden de secciones dentro del script)

0. **Idiomas de la interfaz** (`03-i18n.js`, `04-i18n-en.js`,
   `04-i18n-init.js`), lo PRIMERO del manifiesto: `tr()`/`trn()`/
   `trc()`/`N_()`, el registro de idiomas y el traductor del HTML
   estático. Los diccionarios (`04-i18n-xx.js`) van antes de
   `04-i18n-init.js`, que fija el idioma; desde ahí `tr()` vale en el
   nivel superior de cualquier módulo. Sin dependencias. Ver `i18n.md`.
0a. **Tunable settings** (`04-tunables.js`, right after `04-i18n-init.js`):
   `TUNABLES` (the table, labels with `N_()`) and `CFG` (the live values),
   plus pure helpers. Data and functions only, no DOM. It must come before
   every file that reads `CFG.<name>`, including at load time through a
   default parameter evaluated later. See `tunables.md`.
0b. **Parches de Leaflet y cargador**, todos ANTES de crear el mapa:
   - `06-offline.js`: uso sin conexión (lista de lo que guarda el
     service worker, indicador «Sin conexión», `netFailText`); solo
     DECLARA funciones, `99-boot.js` las llama al final. Va antes que
     `07` pero lee `LAZY_LIBS` y `LEAFLET_PIN_URL` al llamarse. El
     worker en sí es `src/sw.js`, fuera del manifiesto. Ver `offline.md`.
   - `07-lazy-libs.js`: html2canvas, geotiff.js y proj4js bajo demanda
     (`LAZY_LIBS`, `ensureLib`); datos y una función, sin dependencias.
     Quien use una de ellas va por `ensureLib`, no por el global.
   - **Rotación del mapa** (`08-map-rotation.js`, derivado de
     leaflet-rotate): parches de prototipo. Ver `map-rotation.md`.
   - `09-leaflet-events.js`: índice de oyentes de `L.Evented` (añadir N
     capas al mapa era O(N²)). Ver `performance.md`.
   - `09-canvas-seamless.js`: `L.Canvas._draw` con «tandas» de polígonos
     de solo relleno compuestas con la opacidad una sola vez (sin
     costuras ni contornos entre vecinos). Ver `style-dialogs-ui.md`.
   - `09-load-progress.js`: the line that says how much of the view is loaded. It hooks
     `L.TileLayer` at load time (hence before `10-map.js`); `72` and `80` report to it and it
     reads `view3d` and `map` at run time only. See `load-progress.md`.
1. **Mapa base**: capas de teselas (OSM, Esri Terrain, PNOA, sin fondo)
   y `rootGroup` (`featureGroup` del que cuelga TODO). Prefijo de
   atribución (versión+repo) y escala aquí: su posición depende del
   orden entre ambas (ver `view-controls-map.md`).
2. **Parseo KML**: estilos (`aabbggrr`→color+opacidad, `StyleMap` par
   *normal*), `<visibility>`, `<open>`, geometrías (MultiGeometry,
   polígonos con agujeros). GeoJSON con estilos simplestyle.
   Las utilidades de estilo KML (`buildStyleIndex`, `parseStyleElement`,
   estilo de marcador…) abren `20-kml-geom.js`; estuvieron al final de
   `12-copernicus.js` solo por el corte del archivo único original.
2b. **Shapefile** (`34-shp-import.js`, detrás de la importación KML):
    agrupa las piezas soltadas (`groupShapefileParts`), lee con la
    librería `shapefile`, reproyecta con proj4 desde el `.prj` y entrega
    un FeatureCollection a `addFileNode` (que acepta el objeto, no solo
    texto). Ver `import-parsing.md`.
2b2. **GPX** (`36-gpx-import.js`): `gpxToGeoJson` pura (waypoints, rutas y
    tracks → FeatureCollection, con el XML tolerante de `33`) e
    `importGpxFile`, que lo entrega a `addFileNode` como un shapefile. Va
    tras `35`; `handleDroppedFiles` (33) lo llama solo en tiempo de
    ejecución. Ver `import-parsing.md`.
2c. **Exportar a KML y GeoJSON** (`35-export-formats.js`, tras la
    importación): registros serializados → texto, PURO y probado en Node
    (`tests/exportformats.js`), más el minimenú de 💾. Usa `arcPoints` y
    `normalizePathStyle`, de archivos posteriores, solo en tiempo de
    ejecución. Ver `tree-navigation-selection.md`, «Exportar e importar
    carpetas».
3. **Árbol de navegación**: `makeNode(...)` es la fábrica ÚNICA de
   filas (caret, checkbox, color, etiqueta, acciones). Toda fila nueva
   se crea con ella. Utilidades: `nodeUl`, `deleteNode`,
   `startRename`, `sortChildren`, `highlightNode`, `wireDrag`.
4. **Persistencia**: serialización del árbol completo a IndexedDB, guardado
   en dos niveles (esqueleto en `root` + segmentos con lo pesado; ver
   `persistence-indexeddb.md`).
5. **Acciones del panel**: búsqueda, buscador de lugares (Nominatim),
   crear carpeta, seleccionar todo, selección masiva con teclado.
5b. **Filtro del árbol** (`45-tree-filter.js`, tras `44-dialogs.js`): el
   motor del buscador del panel (`applyTreeFilter`/`clearTreeFilter`, el
   `MutationObserver` que filtra lo que nazca con el filtro puesto). Lo
   que comparten el árbol y el filtro vive en `31-tree-node.js`
   (`treeFilterWanted`, `expandFolder`, `setFilterOpen`, `partialFolders`,
   `materializeMatching`) y la normalización y las claves, en
   `40-panel-actions.js` (`normSearch`, `rowKey`, `recKey`): todo se
   REFERENCIA solo en tiempo de ejecución, así que el orden entre archivos
   no importa. `30-tree-walk.js` solo sabe de `li.hidden` y `filter-open`
   (`isRow`, `isOpen`). Ver `tree-navigation-selection.md`.
6. **Estilos de capa**: `makeDialogMovable`, selector de color,
   coordenadas (`formatCoord`/`parseCoord`), diálogo de estilos con
   borrador y Cancelar/Aceptar (botón 🎨), catálogo `MDI_ICONS`,
   `buildMarkerIcon`, `applyMarkerStyle`/`applyMarkerText`/
   `ensureMarkerDefaults`, `applyPolygonStyle`, selector de iconos.
7. **Separador redimensionable y toggle** del panel.
8. **Geodesia**: `bearingDeg`, `destPoint`, `fmtDist` — esfera
   (R = 6371 km, igual que Leaflet).
9. **Mediciones**: rutas y círculos, con el diálogo de propiedades
   abierto. Waypoint de ruta y centro/borde de círculo se arrastran sin
   más con su diálogo abierto (el círculo por un mecanismo distinto, sin
   concepto de "vértice"). Botón de crear pin en la misma barra.
10. **Iluminación día/noche**: `subsolarPoint`/`sublunarPoint`/
    `solarElevationDeg` (única parte pura y testeada), un overlay WebGL
    sobre un `<canvas>` superpuesto al mapa que sombrea la parte visible
    según la posición real del sol, y un `<div>` propio (trayectoria
    discontinua + icono de sol y luna) recolocado en cada redibujado con
    `map.latLngToContainerPoint` — NINGUNO de los dos vive dentro de un
    pane de Leaflet (`.leaflet-map-pane` no deshace su transformación de
    arrastre al soltar, ver el comentario de `dnOverlay`). Efecto
    decorativo, sin persistencia. Además aporta a la ficha de un marcador
    las horas del sol y crepúsculos (`sunTimes`/`sunTimesHtml`, puras y
    testeadas; ver `style-dialogs-ui.md`, «Ficha del elemento»).
9b. **Anillos de alcance y sectores** (`53-range-rings.js`, tras `52`):
    diálogo con vista previa y creación de capas normales; usa
    `makeNode`, `ensureNamedSection`, `nextNumberedName` (40) y
    `POLYGONS_SECTION` (52); la geometría pura vive en `51-geodesy.js`.
    **Sin DOM al cargar el archivo**: los elementos se enlazan la primera
    vez que se abre (`rangeDialogUi`). Varias pruebas de Node extraen un
    tramo del script que atraviesa archivos vecinos (`elevtest.js` desde
    mitad de `52` hasta `60`, `polyarea.js` de `51` a `52`) y lo ejecutan:
    un `document.getElementById` a nivel superior lo rompe. `openRangeDialog`
    se llama desde el menú contextual (`70`) solo en tiempo de ejecución.
    Ver `measurements-drawing-vertex-editing.md`.
9c. **Tabla de atributos** (`54-attr-table.js`, tras `53`): ventana de filas
    de las capas de una carpeta con orden, filtro y CSV; lo puro
    (`collectAttrRows`, `attrSort`, `attrFilter`, `toCsv`) se prueba en
    Node y el DOM se enlaza al abrir. Usa `resolveRecordLi` (`40`) y
    `goToNodeAndBlink` (`70`) solo en tiempo de ejecución. `toCsv` lo
    reutilizará el perfil de una ruta. Ver `style-dialogs-ui.md`.
9d. **Estilo por atributo** (`55-attr-style.js`, tras `54`): clasificación
    pura (categorías y graduado) y diálogo modal con vista previa sobre la
    tabla de atributos; usa `layerKind`, `normalizePathStyle`,
    `buildMarkerIcon`, `applyPolygonStyle`/`applyMarkerStyle` (42) y
    `attrState`/`attrIsNumeric`/`attrCell` (54). Sin DOM al cargar. Ver
    `style-dialogs-ui.md`.
11. **Calculadora geodésica** (`62-geocalc.js`): ventana flotante con
    una pestaña por cálculo (ángulo de elevación con cono y corrección
    por presión, vector GPS), recalculadas solas, sin botón; la lógica
    pura vive en `51-geodesy.js`.
    Ver `geocalc.md`.
11b. **Perfil de una ruta** (`63-route-profile.js`): descarga por trozos
    del MDT y el MDS a lo largo de una ruta, gráfica SVG, flecha en el
    mapa y capa de las celdas recorridas (con las curvas, para
    «Mostrar perfil»); lo puro (trozos, muestras, un punto por celda,
    posición en la ruta, clave de la geometría, validación, celdas del
    árbol, marcas de eje) se prueba en Node. Va detrás de la
    calculadora: usa el cliente WCS de `60-elevation.js`; su
    `refreshProfileChart` (desde `setMeasureUnit`/`setAltitudeUnit`),
    `routeProfileCtxItem` (menú contextual, diálogo de la ruta) y
    `validRouteProfile` (`buildElevGridRecord`) se llaman desde archivos
    anteriores solo en tiempo de ejecución. Ver `elevation-dem.md`.
11c. **Ortofotos COG** (`64-cog.js`): almacén `rasters` (bytes como
    `Blob`), `openCog` (validación, niveles y máscaras, CRS de las
    GeoKeys), `CogLayer` (`L.GridLayer` en su pane `kiteCogPane`, dentro
    de `rotatePane`) y `addCogNode`. Al CARGAR crea el pane
    (`map.createPane`), así que va detrás de `10-map.js`; lo puro
    (`cogCrsDef`, `pickOverview`, `tileWindow`, `warpTile`,
    `cogGridPoint`, `orphanRasterIds`, `validCogRecord`) se prueba en
    Node. `buildCogRecord`/`cleanOrphanRasters`/`addCogNode` se llaman
    desde archivos anteriores (32, 33, 99) solo en tiempo de ejecución.
    Ver `cog.md`.
11c2. **Leyenda de un KML** (`64-screen-overlay.js`, tras `64-cog.js`): `ScreenOverlayLayer`
    (una `L.Layer` cuyo elemento cuelga del contenedor del mapa, no de un pane),
    `screenOverlayCss` y `sanitizeScreenOverlay` (PURAS, probadas en Node) y
    `buildScreenOverlayRecord`. **Sin DOM al cargar, pero SÍ usa `L` al cargar** (`L.Layer.extend`): por eso va aquí y no tras `55` (entre `52` y `60` una prueba extrae el script y lo ejecuta sin Leaflet: `tests/elevtest.js`; el primer sitio que tuvo falló con «L is not defined»). Lo usan `20-kml-geom.js`
    (`buildScreenOverlay`), `31-tree-node.js` y `32-geojson.js` solo en tiempo de
    ejecución, así que el orden no importa. Ver `import-parsing.md`.
11d. **Parcela catastral** (`65-cadastre.js`): dos consultas al Catastro
    (referencia por coordenadas y polígono por WFS INSPIRE), validación
    de lo recibido y capa normal del árbol; lo puro (URLs, referencia,
    GML → GeoJSON, bytes con su codificación) se prueba en Node. Va tras
    `64-cog.js` y usa `withElevRetries` (`52`), `describeHttp` (`40`) y
    `makeNode`; el menú contextual (`70`) la llama solo en tiempo de
    ejecución. Ver `cadastre.md`.
11e. **Servicios ArcGIS** (`66-arcgis.js`): un MapServer como nodo del
    árbol (`arcgis`, con una fila `arcgisLayer` por capa). Lo puro
    (`arcgisServiceBase`, `parseArcgisCatalog`, `sanitizeArcgisRecord`,
    `arcgisShowIds`, `tileBbox3857`, `arcgisExportUrl`, errores) se prueba
    en Node; `ArcgisLayer` (`L.TileLayer` en el pane de `64-cog.js`) y la
    sincronización de `show:` (la llama `scheduleSave`, 32) dependen de
    `COG_PANE`, `WORLD_BOUNDS`, `MAX_ZOOM` y `escapeHtml` (41), declarados
    antes o usados solo en tiempo de ejecución. Va tras `65-cadastre.js`;
    lo llaman archivos anteriores (30, 31, 32, 40, 44) solo en tiempo de
    ejecución. Ver `arcgis.md`.
11f. **Artículos de Wikipedia** (`67-wikipedia.js`): dos consultas a la API de
    MediaWiki (geosearch y extracts) y marcadores «W» en una carpeta numerada;
    lo puro (coordenadas, direcciones, lectura de las respuestas, limpieza del
    texto, ficha) se prueba en Node. Va tras `66-arcgis.js` y usa
    `withElevRetries`/`isRetryableElevError` (`52`), `readCapped` (`65`),
    `describeHttp` (`40`), `makeNode`, `applyMarkerStyle`, `fmtUnitDist` y
    `escapeHtml`; el menú contextual (`70`) la llama solo en tiempo de
    ejecución. Ver `wikipedia.md`.
11h. **Itineraries** (`69-routing.js`, after `68`): openrouteservice route
    between two points. The pure part (URL, key check, response, error texts,
    duration, card) is tested in Node; the dialog binds the DOM the first time
    it opens. It uses `withElevRetries` (`52`), `readCapped` (`65`),
    `describeHttp`/`ensureNamedSection`/`nextNumberedName` (`40`),
    `parsePlaceCoordinates`/`soleMarker` (`43`) and `layersAtPoint` (`42`)
    only at run time; `70` (context menu), `52` (pick tool, Escape), `43`
    (Propiedades) and `99` call it at run time. See `routing.md`.
11g. **«Novedades» window** (`68-whats-new.js`): the `WHATS_NEW` texts, the pure
    decision of what to list (`whatsNewPlan`, `whatsNewEntries`,
    `validWhatsNewRecord`, `compareVersions`, tested in Node) and the window,
    bound to the DOM the first time it opens. It reads `VERSION` (`10`) and
    `mobileDialog`/`mobileNoticeThen` (`50`) and uses `setupDialog`/
    `makeDialogMovable`/`$id` (43, 44) only at run time; `99-boot.js` calls
    `showWhatsNewAtBoot` and `52-measure.js` closes it with Escape. See
    `whats-new.md`.
12. **Controles de vista**: autoescala, ES/IC, retícula, coordenadas.
12b. **3D view** (`72-view3d.js`, after `70`): edits no geometry; the pure part (camera,
    altitude, scene, tile sources) is tested in Node. It reads `serializeTree`
    (`32`), `recordFeatures`/`featureAltMode` (`35`, `20`), `baseState` (`11`)
    and `ensureLib` (`07`) at run time only; `scheduleSave` (`32`) and the 3D
    button (`70`) call it. No DOM at load time, but it registers a `moveend`
    listener on `map`. See `view3d.md`.
12b2. **3D sky** (`75-stars-data.js` + `76-view3d-sky.js`, after `74`): `75` is
    GENERATED by `fetch-stars.js` (`npm run stars`), pure data (`SKY_STARS`).
    `76` has a pure core between the `sky:pure` markers (palettes, sidereal time,
    star positions, camera basis; tested in Node) and the WebGL painting; the
    hooks `view3dSkyStart`/`view3dSkySetMode`/`view3dSkyStop` are called from
    `72` at run time. It reads `subsolarPoint`/`sublunarPoint` (`61`) at run
    time only. No DOM at load time. See `view3d.md`.
12b3. **3D terrain** (`77-view3d-dem.js`, after `76`): the `kitedem://` protocol that
    serves Terrarium tiles built from the IGN MDT (or AWS). Pure core between the
    `dem:pure` markers (model by zoom, Terrarium encoding, grid to heights,
    filling; tested in Node); the loader needs `sourceClient` (`60`),
    `tileBbox3857` (`66`) and `VIEW3D_DEM_*` (`72`) at run time only. `72` calls
    `view3dDemRegister` and `view3dDemCredit`. See `view3d.md`.
12b4. **Buildings of the 3D view** (`80-view3d-buildings.js`, after `79`): blocks of the
    Cadastre's building WFS, floors to height, and the building under the pointer. Pure
    core between the `buildings:pure` markers, tested in Node. At load time it only reads
    `CADASTRE_ATTRIB` (`65`) and `tr`; at run time `cadastreGet`/`parsePosList` (`65`),
    `view3d` (`72`) and `skyCameraBasis` (`76`). `72` calls `view3dBuildingsSync`/`Load`/
    `Stop` and `view3dBuildingAt`; `43`, `32` and `99` choose, save and load the source.
    See `view3d.md`.
12b5. **Selecting in the 3D view** (`81-view3d-select.js`, after `80`): click, right click
    and the highlight. Constants and functions only, nothing at load time. `72` calls
    `view3dNodeId`/`view3dMark` and uses the `VIEW3D_MARK_*` constants when the view
    opens; `setSelected` (`30`) calls `view3dSelectionChanged`; it uses `showCtxMenu`
    (`70`), `resolveRecordLi` (`40`) and `serializeTree(origins)` (`32`). In the other
    direction, `applyBaseLayer` (`10`) and `scheduleBaseSave` (`70`) call
    `view3dBasesChanged` (`72`). See `view3d.md`.
12b6. **Clouds of the 3D sky** (`82-view3d-clouds.js`, after `81`): volumetric clouds by day.
    Pure core between the `clouds:pure` markers (weather of the session, noise, slide),
    tested in Node; nothing at load time. `76` calls `view3dCloudsPaint` before painting the
    sky and it uses `skyProgram` (`76`), `hwAccelerated` (`10`) and `view3d` (`72`). See
    `view3d.md`.
12b7. **Photographed roofs of the 3D view** (`83-view3d-roofs.js`, after `82`): the PNOA on the top
    faces of the Cadastre's buildings. Pure core between the `roofs:pure` markers (what to ask
    for a photograph, where each roof falls in it), tested in Node together with the core of `80`, whose
    `buildingTileX`/`Y` and `buildingPolygons` it uses. At load time it reads `BUILDINGS_TILE_ZOOM`
    (`80`) and `VIEW3D_DEM_MAXZOOM` (`72`); at run time `withElevRetries` (`52`), `readCapped` (`65`), `PNOA_TILES`
    (`10`) and `view3d`. `80` calls `roofFrame`/`roofPhoto`/`view3dRoofsAdd`/`Sync`, and `72` the
    last one in `idle`. See `view3d.md`.
12b8. **Frame meter** (`84-frame-meter.js`, after `83`): graph of the latency of each frame over the
    viewer. Pure core between the `frames:pure` markers, tested in Node; nothing at load time.
    `frameMeterSync` is called by `99` once `CFG` is loaded and by `TUNABLE_EFFECTS` (`43`); it
    reads `map` (`10`) and `view3d` (`72`) at run time. See `performance.md`.
12b9. **Performance test** (`85-perf-test.js`, after `84`): a minute of 3D view over Madrid, always the
    same, and its results window. Pure core between the `perf:pure` markers (route, statistics),
    tested in Node; nothing at load time. Called by the Accept of Propiedades (`43`) and by Escape
    (`52`); at run time it uses `43` (dialogs), `72` (`toggleView3d`, `leaveView3d`, `view3dAim`),
    `80`, `83`, the loads of `09` and `framesText` (`84`). See `performance.md`.
12c. **PREDICT screening** (`73-screening.js`, after `72`): the pure core of a
    single-radar coverage from a `.scr` v2 file (parser, per-azimuth model,
    crossings of a flight level, intervals, cone, rings, Vincenty); no DOM, no
    `L`, nothing at load time, tested in Node (`tests/screening.js`) against
    BERTA's values. Uses `tr` and `METERS_PER_FOOT` (`51`). See `screening.md`.
12d. **Coverage layer and panels** (`74-screening-layer.js`, after `73`): the `screening` node (`ScreeningLayer`, an `L.Polygon` that redraws its rings when level or cone change, so it needs `L` at load time and goes after `10-map.js`), `.scr` import (`addScreeningNode`, parsed BEFORE copying the file to the `rasters` store), the properties section, and the two floating panels (horizon by azimuth, line of sight) with their sliders. It reads `niceTicks`/`tickDecimals` (`63`), `dbPutRaster`/`dbGetRaster` (`64`) and `POLY_UNIT_FACTOR`/`measureUnit`/`altitudeUnit` only at run time; `32` (serialize/restore), `33` (drop), `44` (style dialog, units), `52` (Escape) call it at run time. See `screening.md`.
13. **Arranque**: restauración del árbol guardado. Al final, para que
    todo esté definido.

- **«No hay capas cargadas» es una CONCLUSIÓN tras leer IndexedDB, no
  el estado inicial.** El panel arranca en «Inicializando…»
  (`showLoadingMessage`, `30-tree-walk.js`); `99-boot.js`, ya con
  `dbLoadTree()` resuelto, decide si de verdad no hay nada
  (`showTreePlaceholder`, escribe por `textContent`, deja `rootUl` a
  null).
- **El arranque concluye mirando `rootUl`, no `nodes`**
  (`if (!rootUl) showEmptyMessage();`): leer IndexedDB es asíncrono y
  el usuario puede soltar un archivo mientras tanto — para entonces
  `ensureRootUl` ya sustituyó el aviso, y repintarlo dejaría esa
  importación colgando de un `<ul>` desconectado.
