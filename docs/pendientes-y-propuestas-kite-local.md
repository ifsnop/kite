# KITE Local — pendientes y propuestas

### Lo que se sabe que falta y las ideas para desarrollar

Este documento reúne en un solo sitio lo que **está pendiente** en KITE Local y las **ideas** que se han propuesto para seguir desarrollándolo. Antes estaba repartido entre las reglas del proyecto, el README y notas de varias conversaciones; aquí es la única lista. Quien quiera saber qué hace hoy la aplicación debe leer el [manual de usuario](manual-usuario-kite-local.md); quien quiera saber en qué se apoya la confianza en sus datos, el [estudio de seguridad](estudio-seguridad-kite-local.md).

- **Last reviewed:** 2 January 2027 (application version 3.6.0).
- **Cómo se mantiene:** lo que se hace **se borra** de este documento en el mismo cambio que lo hace (y se cuenta en el manual y el README, si lo ve el usuario); una idea que se descarta pasa a «Descartado» con su motivo, para no volver a proponerla sin un caso nuevo. Una idea se convierte en pendiente cuando alguien decide hacerla. Ver `.claude/rules/docs-maintenance.md`.
- **Qué NO es:** no es un compromiso de calendario. Hay ideas que quizá no se hagan nunca.

## Índice

1. [Pendientes conocidos](#1-pendientes-conocidos)
2. [Hecho a medias](#2-hecho-a-medias)
3. [Ideas para desarrollar](#3-ideas-para-desarrollar)
4. [Descartado a propósito](#4-descartado-a-propósito)

---

## 1. Pendientes conocidos

Lo que se sabe que no está bien o no está hecho, y que no es una idea nueva sino una deuda. Ordenado por lo que más puede afectar al usuario.

### 1.1 Antimeridiano incompleto

El punto medio de una medición y las propias mediciones cruzan ±180° bien, y los anillos de alcance también (sus longitudes pueden pasar de 180). **Todavía no**: el encuadre automático de lo cargado y la retícula de paralelos y meridianos. Además, otros formatos rechazarían esas longitudes como fuera de rango (un anillo que cruza el antimeridiano no se exportaría igual a todos).

### 1.2 Dos placemarks a distinta altura se fusionan como duplicados

`findDuplicatePlacemarks` compara solo latitud y longitud. Es el único punto del recorrido de los datos donde la altitud, que se conserva en todo lo demás (importar, guardar, exportar), no se tiene en cuenta: dos marcadores en la misma posición y a distinta altura se pueden fusionar sin querer, aunque el usuario siempre responde antes a la pregunta de «Marcadores duplicados».

### 1.3 Preguntar por archivo al filtrar etiquetas HTML

Hoy el diálogo «Etiquetas en los nombres» sale **una vez por archivo** (KML `<name>` y propiedades de GeoJSON): cincuenta archivos son cincuenta preguntas. Alternativas si molesta: recordar la respuesta durante la sesión, recordarla por huella de archivo, o quitar la pregunta y dejar constancia en el resumen de la carga. Sin decidir.

### 1.4 `reorderPaintOrder` está por medir, no por arreglar

Se dispara desde `scheduleSave()` en cualquier mutación del árbol (también las que no cambian el orden de pintado) y recorre todas las casillas. No es cuadrático, pero nadie ha medido su coste con miles de capas. **No se toca sin medir antes** con `performance.now()` alrededor de la llamada (ver `.claude/rules/performance.md`).

### 1.5 Memoria de la pestaña sobre `file://`

El indicador «Memoria de la pestaña» funciona por `http(s)`; abierto con doble clic como archivo local, Chromium congela `performance.memory` y la línea se oculta. No hay arreglo conocido: la API normalizada exige aislamiento de origen cruzado (COOP/COEP), que ni un archivo local ni GitHub Pages pueden dar.

### 1.6 Soporte táctil

La navegación del árbol con teclado está hecha, pero **no tiene equivalente táctil** (arrastrar filas, selección múltiple, botones que solo aparecen al pasar el ratón). En un teléfono la aplicación avisa de que es mejor desde un ordenador y ofrece solo el mapa, pero una tableta con la interfaz completa sigue siendo incómoda. La accesibilidad más allá de las etiquetas ARIA existentes tampoco está auditada.

### 1.7 Una copia de la aplicación sin librerías desde Internet

Leaflet y JSZip siguen cargándose desde una red de distribución al abrir la página (el service worker las guarda tras la primera visita, y proj4, geotiff.js y html2canvas se piden solo cuando hacen falta). Para un despliegue controlado sin red hay que vendorizar esas librerías (el README lo menciona). El código no lo impide, pero no hay un modo de construcción que lo haga.

### 1.8 Resource limits that are still fixed

Most import limits, timeouts and retries are tunable in Propiedades since the tunable-settings tabs (`04-tunables.js`). Still constants in the code, on purpose for now: the entities fetched from an ArcGIS service (100,000, `ARCGIS_MAX_FEATURES`) and its catalogue limits, the response caps of the Cadastre and Wikipedia, and how many matches the tree filter builds at once (300, `FILTER_BUILD_MAX`). Anything copied at load time (`MAX_ZOOM`, `ELEV_WINDOW`, the refresh intervals) cannot become a setting without rebuilding what holds the copy.

### 1.8b The build does not fail when the JavaScript cannot be minified

Found while adding the itineraries (2026-11-16): a source that the browser cannot parse (a literal line separator inside a regular expression) still produced `kitelocal.html`, and `kitelocal.min.html` came out with the JavaScript unminified (4 % smaller instead of 52 %) without any error. `build.js` should stop with the parse error instead; today only the percentage printed by `npm run build` and the browser suites give it away.

### 1.9 Cuadro de límites del manual contrastado con el código

Fase 4 de `tests/docs.js`: un cuadro de límites y valores por defecto del manual (300 MB, 100 000 elementos, 10 NM, 15 s…) con el nombre de su constante y una prueba que extraiga esas constantes y las compare. Mientras no exista, la revisión semestral (`.claude/rules/docs-maintenance.md`, C.1) las comprueba a mano.

### 1.10 Un KML de cientos de MB sigue costando ~13 s al importar y ~5 s al arrancar

Medido con un KML real de 309 MB (62 673 placemarks, 9,66 M de vértices, todos apagados; 4,2 GB de heap, Chromium sin GPU): importar 13 s, recargar 5,3 s, heap máximo 1,1–1,5 GB. Antes de las capas perezosas (`.claude/rules/performance.md`) eran 21 s, 15 s y 3,1 GB, y con un heap de 3 GB un guardado de 67 s. Lo que queda, de mayor a menor:

- **Leer el XML es UNA tarea de ~4,3 s** (`DOMParser` 3,3 s + búsqueda de duplicados 0,8 s): el navegador no lo puede partir y un worker no tiene `DOMParser`. Solo un lector XML en streaming lo evitaría.
- **El primer guardado escribe un segmento de ~0,6 GB** (clon síncrono del `put`, 3,3 s): partirlo en varios segmentos con transacciones separadas toca `segmentPlan`/`commitPayloads` y la regla «como mucho un segmento por guardado» (`persistence-indexeddb.md`).
- **Leer el árbol al arrancar son 2,5 s** de deserialización de esos 0,6 GB.
- **Encender de golpe una carpeta de decenas de miles de capas las construye todas** (9,66 M de `LatLng`, ~1,1 GB): es lo que se pide, pero con un heap pequeño es el camino que sigue pudiendo ahogar la pestaña.
- **Desplegar una carpeta construye las capas de sus filas** (`materializeRecords` → `makeNode`), no solo la fila. Con el filtro del buscador puesto solo se construyen las que coinciden (5 ms con 38 coincidencias en una carpeta de 20 000, frente a ≈ 6,9 s).
- **Con decenas de miles de filas ya construidas, construir más cuesta más**: 400 filas tardaron 213 ms en una página que ya tenía 20 000 y 18 ms en una limpia. Causa sin investigar.

### 1.11 Obstáculos del perfil: lo que no se hace

Los polígonos con altitud como obstáculos de un perfil (apartado 7.9 del manual) tienen límites que se dejaron a propósito:

- **El perfil no usa `<extrude>`** (se lee y la vista 3D lo dibuja): todo obstáculo es un bloque del terreno al techo, y un polígono en AMSL «flotante» (a 300 m de altitud sobre un valle) cuenta igual, aunque en la realidad deje pasar por debajo.
- **AGL con el terreno del cruce, no el de los vértices**: la altura relativa al terreno se suma al terreno de la propia ruta en cada punto del tramo (el que el perfil ya descargó), no al de los vértices del polígono, que pueden estar lejos de la ruta y habría que pedir aparte. En un polígono muy grande sobre un terreno muy distinto en cada extremo, el techo sigue el relieve de la ruta y no el del polígono.
- **The two sea-floor modes** (`relativeToSeaFloor`, `clampToSeaFloor`) are stored as one and both come out as `relativeToSeaFloor` in an exported KML. For a geometry that was `clampToSeaFloor` and has altitudes that is a change: Google Earth would lift it from the sea floor by them. Telling them apart needs a fifth value of `ALT_MODES` and another entry in the list of points.
- **Un placemark con varios polígonos** (`MultiGeometry`) conserva el modo de cada uno al importar y el perfil los usa, pero el selector «Modo de altitud» de la lista de puntos solo vale para una capa con UN polígono (como el resto de esa ventana).
- **Las alturas de un polígono dibujado a mano son 0** (la lista de puntos escribe 0 donde no hay altitud y, al aceptar, deja ese 0 en la capa), así que ese polígono no puede ser un obstáculo hasta que se le escriban altitudes.
- **Un obstáculo es una fotografía** del momento de obtener el perfil (o de «Actualizar obstáculos»): si después se edita el polígono, el perfil guardado no cambia.


---

### 1.12 El texto de ayuda de la lupa describe solo el caso de una fila

La lupa 🔍 de una fila que forma parte de una selección múltiple encuadra el conjunto, pero su texto de ayuda («Centrar la vista aquí y acercar (zoom 14)») sigue describiendo solo el caso de una fila. Se dejó así para no añadir textos nuevos a las dos lenguas; el manual (apartados 3.1 y 3.4) sí lo explica.

### 1.13 Recent cards: what the first version leaves out

The info card's stack of recent cards (manual 6.5) keeps one tab per layer the pointer rested on. Left on purpose, to revisit on user feedback:

- **A layer out of view gets no hint.** Hovering its tab outlines it on the map without moving the view, so a layer outside the current view shows nothing; a small arrow at the edge pointing at it (or clicking the tab to frame it) would fix it.
- **Undo empties the stack.** Undo and redo rebuild every tree row, and the tabs of the stack point at the old ones, so they go. Keeping them would mean finding each layer again in the rebuilt tree (by identity of its record).
- **A short glance still closes.** A layer the pointer did not rest on (under ~0.4 s) leaves no tab, so its card closes 200 ms after the pointer leaves it, as before: its link is only reachable by resting on it, or with ℹ or «Mostrar atributos».
- **Timings and caps are fixed** (intent 250 ms on the map, dwell 400 ms, 30 s, 6 unpinned rows and 6 pinned ones), not preferences.
- **Many tabs scroll.** With the 6 recent cards and up to 6 pinned ones the strip can be wider than the card: it scrolls sideways (wheel and ← →) and long names are cut with an ellipsis (the whole name on hover). A tab out of sight is not brought into view on its own: doing it while the pointer is on the strip would move the tabs under it.

### 1.14 Two browser suites depend on the live IGN service

`tests/browser/dialogs.mjs` and `tests/browser/user-bases.mjs` open the base-layer panel, which asks `https://www.ign.es/wms/pnoa-historico?…GetCapabilities` for real: nothing simulates it. On 24 November 2026 both failed in the CI of PR #101 with «blocked by CORS policy» (an error answer from the IGN carries no `Access-Control-Allow-Origin`); the service answered 200 with the header minutes later, and re-running the failed job passed. Until those two routes are stubbed (`ctx.route`, as `tests/browser/_fakes.mjs` does for the elevation services), a red CI on a change that has nothing to do with base maps should be re-run before it is investigated.

### 1.15 GeoTIFF with a projection the file defines: what is left out

A GeoTIFF that defines its own projection (no EPSG code) is read from a closed list: eleven methods (transverse Mercator, Mercator, Lambert conformal conic 1SP/2SP, Lambert azimuthal equal-area, Albers, azimuthal equidistant, stereographic, polar and oblique stereographic, equirectangular) on WGS84 or ETRS89, in metres or feet. Left out on purpose until a real file needs it, each rejected with a notice that names it: other methods (oblique Mercator, Cassini, polyconic…), other datums (NAD83, ED50 outside Spain, a datum the file defines with its own ellipsoid and `TOWGS84`), a projection named by its EPSG projection code in `ProjectionGeoKey` (16001…, e.g. a UTM zone) without its parameters, and other linear units. Separately, an orthophoto with no alpha and no mask (like the radar coverage that prompted this, with a black background) is drawn opaque: making one colour transparent would be a new option of the style dialog.

### 1.16 KML legends (`ScreenOverlay`): what is left out

A `<ScreenOverlay>` is drawn where the file puts it, at its size, fixed to the viewer (see the manual, 7.1). Left out on purpose, until a real file needs it: `<rotation>` and `<rotationXY>` (reported, not applied, like the GroundOverlay's); an image that is an ADDRESS instead of a file inside the KMZ (never fetched: the CSP only allows https images and the server would be the file author's); moving or resizing the legend by hand (the file decides); and a legend over the coordinates box, which lies under it on purpose when the legend sits bottom left (the usual place), see `64-screen-overlay.js`. Found while doing it, not fixed: `buildImageOverlayRecord` (the GroundOverlay restored from a saved tree) does not validate its `box` as a foreign record, unlike every other node type; a hostile `.kite.json` with a broken box would throw at load.

### 1.17 3D view: what the first version leaves out

The 3D view (manual 7.19, `.claude/rules/view3d.md`) draws geometries over the terrain and lets the user select them, without editing any. Left out or not verified:

- **Not drawn**: orthophotos (COG and KMZ ground overlays), ArcGIS services, elevation cells, KML legends (all counted in a notice), the graticule, day/night, marker icons (circles instead) and labels.
- **Data with real Z that was sampled on the ground** (a GPX track) is read as above sea level and can dip under the terrain model in places, which hides it. A «clamp to ground» switch in the view would cover it.
- **Extrude is editable only on polygons** (a checkbox in their points list, also for one drawn in KITE); a line or a route keeps what its KML said and cannot be given walls from the interface.
- **Lines and points imported before the view existed** have no altitude mode stored: re-import the file. The points editor only lets the user change the mode of a polygon.
- **A base map whose server does not allow CORS cannot be used in 3D** (a notice says so).
- **Selecting in 3D**: no selection by area or adding with Ctrl; the menu leaves out what needs the 2D map (profile, hours, itinerary, coordinates of the point); the name list does not say which of two layers with the same name is which until one is picked.
- **No Earth curvature.** The terrain is the IGN MDT chosen in Propiedades (MDT200/MDT25/MDT05 by zoom, AWS Terrain Tiles where the IGN does not cover or fails), so it is the model of the elevation query only inside Spain and only at the matching zoom; neighbouring tiles of different models show small steps, and the datums differ by about 1 m (not corrected).
- **3D terrain cost**: a first view asks the IGN for some 60 tiles (about 590 KB each as ASCII, 15 s at the shared 4 requests per second), and the cache lives only in memory. Left for later if it proves slow: 512 px tiles (a quarter of the requests), GeoTIFF instead of ASCII (131 KB), or keeping the tiles in IndexedDB.
- **Nothing measured on a machine with a GPU** (only software WebGL): the performance test of the advanced preferences is there for that, and what each option costs (buildings, roofs, relief, clouds) is still to be known. No timing of a large tree inside the application; the scene is rebuilt from scratch on every change of the tree.
- **No test of the path without WebGL 2.**
- **The zenith cannot be seen.** Looking up shifts and opens the lens, which reaches some 36° above the horizon; further than that it would deform the picture. The way to go is a sky-only mode that hides the terrain (the sky is painted with our own camera, so it can look anywhere). Offered to the user on 2026-12-22, not asked for yet.
- **The sky canvas is drawn at one pixel per CSS pixel**, so on a high-density screen the stars are scaled up and look softer.
- **Clouds**: only in the sky, never between the camera and the ground, and their look is random, not the real weather. Seen from above the layer (from very far up) they are still painted over the horizon. They were not fluid on the user's computer (2027-01-01): there are now half as many, and a third of the pixels while the camera moves. If that is not enough, the next steps are fewer steps along each ray, or a switch to turn them off.
- **Later phases**: coverage volumes (floor and ceiling in the rings and sectors dialog, and how to export a floor to KML), the profile's line of sight and Fresnel ellipsoid in 3D, and the glTF models of a KMZ.
- **Buildings: the height is an estimate.** The Cadastre gives the floors of each part, not metres, so a church, a hall with a high ceiling or a pitched roof come out wrong. The IGN's surface model minus its terrain (MDS − MDT, already read for elevation queries) could correct them; the 5 m cell is coarse for a narrow part. The Basque Country and Navarre have services of their own, not looked at. In OpenStreetMap many buildings have neither height nor floors and are drawn at 5 m; choosing the source by itself (the Cadastre in Spain, OpenStreetMap elsewhere) would give the best of both.
- **Buildings are only looked at**: they are not obstacles of a route profile and are kept in memory only (a block of central Madrid weighs 2 MB as GML, so each session asks again). Those of the Cadastre follow the centre of the camera, 16 blocks: towards the horizon there are none.

### 1.18 Radar coverage (`.scr`): what the first version leaves out

The coverage of a PREDICT screening file (manual 7.20, `.claude/rules/screening.md`) is one radar at one flight level, or at several in steps.

- **Only by drag and drop**: a `.scr` is not added from an address (🔗), and it is not drawn in the 3D view nor exported with a folder or the system clipboard (like a COG).
- **One radar at a time**: no combination of several radars (maximum coverage, multiple coverage).
- **The panels are not exported**: no PNG or CSV of the horizon or of the line of sight (`toCsv` could serve both).
- **No comparison with a GeoTIFF**: the plan's test of the outline against `tests/fixtures/sesolles_1000ft.tif` (IoU ≥ 0.995) is not automated; the pure core is checked against BERTA's intervals instead.
- **The style dialog and the two panels can overlap** on a small window: all three move and can be closed.

---

## 2. Hecho a medias

No confundir con pendiente: está hecho lo principal y queda un cabo.

- **Navegación del árbol con teclado:** hecha (flechas, Inicio/Fin, Re/Av Pág, espacio, Supr, F2, Ctrl+A/C/X/V/Z/Y/F, Alt+Intro). Falta el soporte táctil (1.6).
- **Comprobaciones estáticas:** las seis automatizadas (SRI, guardián de Leaflet, `BUILD`, sin bytes NUL, `$id`/`getElementById` válido, toda función llamada declarada). Nada más pendiente salvo lo que vaya apareciendo.
- **Exportar:** KML, GeoJSON y `.kite.json` están; faltan KMZ y GPX (3.1). Una ortofoto COG nunca se exporta (sus bytes viven en un almacén del navegador).

---

## 3. Ideas para desarrollar

Propuestas, de más a menos prioritaria según lo que más ayudaría a quien usa la aplicación. Ninguna está decidida. Las que ya se hicieron (exportar a KML y GeoJSON, importar GPX, anillos de alcance y sectores, enlace compartible de la vista, tabla de atributos y estilo por atributo, exportar el perfil, parcela catastral, servicios ArcGIS) están descritas en el manual y se han borrado de aquí.

### 3.1 Exportar también a KMZ y a GPX

Hoy lo que se dibuja, mide o importa sale como `.kite.json`, KML o GeoJSON. Falta **KMZ** (el KML con sus imágenes, para llevar ground overlays a Google Earth) y **GPX** (rutas y mediciones para un GPS). Se añaden al botón 💾 de la fila, sin red ni librerías nuevas (JSZip ya está). Un GPX solo admite puntos, rutas y tracks: lo que no cabe (polígonos, anillos) se nombra en un aviso, como ya hace la exportación a KML y GeoJSON.

### 3.2 Importar un CSV de puntos

Es lo que se suele recibir de una hoja de cálculo: columnas latitud/longitud, o X/Y con un EPSG elegido. Un diálogo para elegir columnas, del estilo de «Elegir nombre»; reproyección con proj4 (ya se carga bajo demanda para los shapefile) y detección de separador y codificación (como la del `.dbf`). Entraría por `addFileNode` como un GeoJSON ya construido, igual que un GPX o un shapefile, y heredaría el resumen, los duplicados y deshacer.

### 3.3 Mapa de visibilidad desde un punto (cobertura radar o de radioenlace)

Se pulsa un punto, se da la altura de antena y el alcance, y se pinta qué celdas del MDT/MDS se ven y cuáles quedan tapadas. Es la extensión natural del perfil de una ruta, que ya calcula línea de vista, curvatura 4/3 y elipsoide de Fresnel, pero solo entre dos puntos. Una entrada nueva en «Consultas» del menú contextual, con la misma descarga por trozos del perfil y la misma disciplina de red (`.claude/rules/external-network.md`). Es el trabajo más grande de la lista y el que más encaja con el uso aeronáutico de la aplicación.

### 3.4 MGRS y UTM en el buscador

El buscador ya entiende latitud y longitud (decimales o en grados, minutos y segundos, con letras de hemisferio) y crea un marcador en «Lugares» y va allí a zoom 17 sin consultar nada. Faltan las referencias **MGRS** y las coordenadas **UTM** («30T 440610 4473779»), que hoy solo se leen en el cuadro de coordenadas del visor. Ayudaría a quien trabaja con coordenadas dictadas o impresas. Se resolvería en `parsePlaceCoordinates` (`43-points-editor.js`), y la calculadora geodésica ganaría un conversor.

### 3.5 Agrupar marcadores cuando son miles

Con miles de marcadores el visor se ralentiza, y está medido: 10 000 marcadores tardan unos 236 ms por fotograma en rasterizado por software (ver `.claude/rules/performance.md`: no se ha medido en un equipo con GPU). Agrupar los cercanos a un zoom bajo lo resolvería. Hay que decidir si es una opción por capa o automática, y qué pasa con el hit-testing propio del menú contextual (`42-hittest.js`), que hoy trabaja sobre geometría.

### 3.6 Capas con fecha: `TimeSpan` y `TimeStamp` de KML

Tracks with hours, from a GPX or a `gx:Track`, can already be played in time (manual, 7.21). Loose dates are still ignored:

- **A folder of points with a `<TimeStamp>` each**, the way some trackers write a route: joining them into one track means guessing which points belong together and in what order, so it should be asked for and not automatic.
- **A layer with a period** (`TimeSpan`, `TimeStamp`): showing only what is valid at a date touches the data model and the performance with many layers, and serves fewer users.
- Also left out of the playback: the 3D view (which shows the whole track), waypoints that appear at their hour, and skipping long stops.
- **«Poner horas…» works with one speed for the whole line**: stops and a speed for each leg are typed point by point in the list. Hours worked out are not marked as such in the tree nor in an exported file.
- **What Google Earth does with a track that lacks an hour is not known.** KITE exports that point with an empty `<when/>`, as it comes in such a file, and reads it back; Google's reference allows every element of a track to be empty except `<when>`. To be tried with a real file.

### 3.7 Leer GeoPackage y proyectos de QGIS

**GeoPackage** (`.gpkg`, an SQLite database): almost every modern project points to it, and reading it would need an SQLite library in the browser, loaded on demand like the others. **QGIS project** (`.qgz`/`.qgs`): it would be dropped together with its files, like the pieces of a shapefile; it would read the group tree, the order, the visibility and the names, the single-symbol styles and, now that styling by attribute exists, the categorized ones, and the project's WMS/XYZ layers as user base layers (the base map panel already lets the user add tile and WMS servers, `11-base-panel.js`). It goes after GeoPackage because without it it would only serve projects of shapefiles, KML or GeoJSON.

### 3.8 KML más completo

Más allá de los atributos (`ExtendedData`, ya leídos y exportados): `NetworkLink` solo descargaría **una vez**, a petición, con la misma confirmación en dos pasos que el botón 🔗. El tiempo (`TimeSpan`, `TimeStamp`, `gx:Track`) está en la propuesta 3.6. Del estilo de un marcador (`IconStyle`, ya leído: color, tamaño y forma por el nombre de la imagen, que nunca se descarga) falta que un `LabelStyle` con escala distinta de 0 muestre el nombre siempre, como hace Google Earth, y que se lean su color y su tamaño; y las imágenes sin equivalente (chinchetas, «paddles») salen como un círculo y se nombran en el aviso de la importación, a la espera de decidir cuáles merecen un icono propio. Siguen fuera de alcance a propósito los tours; los modelos 3D de un KMZ quedan para una fase posterior de la vista 3D (1.17).

### 3.9 Operaciones geométricas

Con Turf.js por CDN y bajo demanda (como proj4): zona de influencia (buffer) de un punto, una ruta o un polígono; unión, intersección y diferencia de polígonos; simplificar; centroide. El resultado sería un nodo nuevo del árbol, con deshacer, como el de los anillos de alcance. Hay que decidir hasta dónde llegar sin convertir KITE en un SIG (para eso está QGIS: ver el README).

### 3.10 «Mi ubicación»

Con la API de geolocalización del navegador: centrar el mapa en la posición, con su círculo de precisión, y un seguimiento opcional que deje un track grabable. Va al final porque el producto está pensado para trabajar con archivos y no en campo, y porque obliga a tratar un dato sensible (la posición del usuario) con cuidado: nada saldría del navegador, pero habría que decirlo.

### 3.11 Wikipedia: what the first version leaves out

«Artículos de Wikipedia en la vista» searches from the clicked point out to the farthest corner of the current view, and asks for the 100 nearest geotagged articles, in the Wikipedia of the interface language (Spanish, or English for any other). The service only accepts a radius between 10 m and 10 km (`gsradius`; `gsbbox` has the same kind of limit), so a view wider than that is searched up to 10 km and a notice says so. In a city centre the 100 nearest fit within a few hundred metres, so the radius is rarely the limit that applies there, and the notice says so. Decided on purpose for the first version (one click, no settings) and recorded here so they are not lost:

- **Limit and language are fixed.** Possible: a limit chosen by the user (the API allows up to 500 results per request), a Wikipedia language independent of the interface (and showing it in the card), and not repeating articles that an earlier folder already holds (needs the page id kept with each marker). A view wider than 10 km cannot be covered by a single query; covering it would take several queries around different points, and the 100-article limit would stay.
- **Overlap of 100 glyphs in a dense centre.** Overlapping is geometry, not design; the real answer is marker clustering (3.5), and this is the first case that asks for it. (The glyph does keep its contrast: the «W» sits on a round badge, see `marker-icons.md`.)
- **Touch.** There is no hover on a touch screen and a tap on a marker only shows its name, so the summary and the link are reached through the ℹ of the tree row, which the phone layout hides until the panel is opened. Putting the summary link in the marker's popup is the fix; it belongs with the touch support of 1.6.
- **The card's distance is static text**: changing the distance unit later does not update a card that already exists, as with any imported description.
- **Credit after an import or a paste.** The CC BY-SA credit is added on the first query and at start-up when the saved tree holds Wikipedia markers; a `.kite.json` or a paste from another tab that brings them does not add it until the next reload.
- **No progress or cancel.** A query is up to 6 sequential requests (one geosearch and five of summaries) and a busy service can add several seconds of retries to each; only the wait cursor shows it. A transient «Consultando Wikipedia…» notice, or cancelling with Escape, would help.
- **Folders say nothing about where the query was made** («Wikipedia 3»). The clicked coordinates in the folder's description would tell them apart; a place name would need a Nominatim call and was rejected.

### 3.12 Tree search: what the first version leaves out

The panel search matches the NAME of a node, along the path (several words, a folder that matches shows what it holds, the typed words marked). Left out on purpose and recorded here so they are not lost:

- **Searching the attributes or the description.** Possible, behind a box next to the search field (off by default). It means reading the saved card of every layer, and those are the heavy part of a real tree (39 MB of cards in the one measured), so it needs an index built once and kept up to date on rename, import and delete, or it will cost seconds per keystroke on a large tree. The attribute table (`54-attr-table.js`) already filters by value inside one folder; this would be the whole tree.
- **Selecting all the matches** (a button, or Ctrl+A in the search field) to feed what already exists: zoom with 🔍, switch on with Space, edit several at once, delete. Needs a decision on the matches nobody has built yet (a folder over the 300-row budget): select what is built, or build them.
- **Operators**: `-word` to exclude and quotes for an exact phrase. Today «a b» means both words anywhere in the name or its path, not the phrase.
- **Only the first eight words count** (`SEARCH_MAX_TOKENS`, one bit each in a mask) and **at most 1,000 rows are marked** (`FILTER_HIGHLIGHT_MAX`, one `Range` each); the rows past it are still found, just not marked.
- **A matching folder over the build budget** (300 rows in all, shared with the matches) comes out closed and is built whole when opened; its content is not counted next to its name like the matches inside a closed folder are («(n)»).

### 3.13 Real roofs in the 3D view

Planned and decided with the user: [the plan](plan-real-roofs/PLAN.md). Its phases 1 (the colour by use or age) and 3 (the PNOA on the roofs of the Cadastre's buildings) are done. Left: the cities the IGN already publishes in 3D with their roofs and facades (31 today, Madrid not among them), and with them no limit of floors for the photograph where the PNOA is a true orthophoto; and, perhaps, windows drawn without images. Roofs for the buildings of OpenStreetMap are left out too: their tiles join all those of one height, and the Cadastre covers the same ground better in Spain.

---

## 4. Descartado a propósito

Para no volver a proponerlo sin un caso nuevo.

- **Web Workers para el análisis de archivos.** El tamaño objetivo no los justifica, y un worker no tiene `DOMParser` ni Leaflet, así que el trabajo habría que partirlo de forma forzada.
- **Migrar el almacenamiento o los `.kite.json` de otra versión.** El almacenamiento está versionado y lo que no corresponde a la versión actual se **borra**, no se migra; la versión solo se sube cuando un cambio lo exige y el usuario recibe un aviso si se descarta un espacio de trabajo. Hay excepciones puntuales, decididas con el usuario, cuando solo se añaden tipos de nodo.
- **Un plugin de ArcGIS (esri-leaflet) en vez de código propio.** Choca con el mapa girado y con «una sola Tierra», y pinta los vectores fuera del árbol. Ver `.claude/rules/arcgis.md`.
- **Leer ortofotos ECW.** No hay decodificador en JavaScript y el del fabricante es propietario; se rechazan con la receta para convertirlas a COG.
- **Más idiomas de la interfaz por ahora.** Español e inglés están hechos; el francés es solo una puerta abierta (`.claude/rules/i18n.md`), y los idiomas de derecha a izquierda no se contemplan.
- **Arrastre nativo de HTML5 en el árbol.** Un arrastre empezado sin querer congelaba la aplicación 30 segundos; el arrastre es propio (`.claude/rules/tree-navigation-selection.md`).
- **A dedicated pass to translate the existing Spanish comments, rules and documents into English.** Decided on 2026-11-09: everything NEW that other collaborators may read is written in English (principle 3 of `.claude/rules/00-principles.md`), and a comment or paragraph is rewritten in English whenever a change modifies it, but there is no bulk translation. About 3,300 comment lines are in Spanish (a lower bound: it only counts lines starting with `/*`, `*`, `//` or `<!--`), plus the rule files and `tests/README.md`; translating them all at once would be a huge diff with no behavioural effect and would bury the history under noise.
