# claude.md — Guía de desarrollo de KITE Local

**KITE Local** = *KML Interactive Tree Explorer*.

Instrucciones para seguir añadiendo funcionalidades a `kitelocal.html`
(el producto es KITE Local; el archivo se llamó `kitelocal.html` en
versiones anteriores) manteniendo los principios acordados durante el
desarrollo del proyecto.

## Este archivo es un ÍNDICE

Este documento pesaba antes ~3300 líneas y se cargaba entero en cada
conversación. Se ha repartido en `.claude/rules/`, un archivo por
subsistema, cada uno con una cabecera `paths` que le dice al agente
CUÁNDO cargarlo: solo al leer o tocar archivos que casen esos patrones.
Así, trabajar en `60-elevation.js` ya no carga las 400 líneas del
selector de color o las de Copernicus.

**`.claude/rules/00-principles.md` no lleva `paths` y se carga
siempre**: ahí viven los principios no negociables del proyecto, el
vocabulario, la lista de pendientes y el checklist para añadir una
funcionalidad. Léelo primero si es tu primera vez en este repositorio.

Si tocas algo que no está claramente cubierto por ninguna de las reglas
de abajo, revisa igualmente `00-principles.md` (los principios generales
aplican siempre) y usa el juicio: probablemente falte documentar un caso
nuevo, no que la regla no exista.

## Mapa de reglas (`.claude/rules/`)

| Archivo | Contenido | Se carga al tocar |
|---|---|---|
| `00-principles.md` | Principios no negociables, vocabulario, pendientes, checklist | **siempre** |
| `architecture.md` | Orden y dependencias del manifiesto de `src/js` | `src/js/**`, `build.js` |
| `import-parsing.md` | Parseo KML/KMZ/GeoJSON (con los tracks `gx:Track`), shapefile y GPX (piezas, `.prj`, ED50, codificación), namespaces, estilos, tolerancias, duplicados | `20-kml-geom.js`, `32-geojson.js`, `33-kml-import.js`, `34-shp-import.js`, `36-gpx-import.js` |
| `build-and-release.md` | `build.js`, minificado, SRI, versión y proceso de release | `build.js`, `package.json`, `src/index.html`, `scripts/hooks/**`, `fetch-icons.js`, `.github/workflows/**` |
| `tree-navigation-selection.md` | Árbol: visibilidad, checkbox de tres estados, teclado, selección, exportar/importar carpetas, arrastrar y soltar, deshacer/rehacer | `30-tree-walk.js`, `31-tree-node.js`, `35-export-formats.js`, `40-panel-actions.js`, `41-selection.js`, `70-view-controls.js` |
| `multi-edit-clipboard.md` | Editar varios nodos a la vez, portapapeles interno y del sistema | `44-dialogs.js`, `41-selection.js`, `40-panel-actions.js` |
| `style-dialogs-ui.md` | Diálogo de estilos de capa, selector de color propio, mecánica de ventanas, ficha de información, tabla de atributos | `44-dialogs.js`, `43-points-editor.js`, `54-attr-table.js`, `55-attr-style.js` |
| `dialog-close-button.md` | Regla: TODO diálogo lleva una × arriba a la derecha (como la de cálculos geodésicos): equivale a Cancelar o, sin cancelar, a Cerrar; sin pie si su único botón sería Cerrar | `src/index.html`, `src/styles.css`, `43-points-editor.js`, `44-dialogs.js` |
| `measurements-drawing-vertex-editing.md` | Mediciones (ruta/círculo), dibujo de formas, edición interactiva de vértices, anillos de alcance y sectores | `52-measure.js`, `43-points-editor.js`, `53-range-rings.js` |
| `marker-icons.md` | Iconos MDI empotrados sin red, cómo ampliar el catálogo | `05-mdi-icons.js`, `fetch-icons.js` |
| `units-coordinates-properties-panel.md` | Unidades de distancia y de altitud, formato de coordenadas, límite del perfil, panel Propiedades | `44-dialogs.js`, `43-points-editor.js` |
| `tunables.md` | Tunable settings of Propiedades (`TUNABLES`/`CFG`): what may become a setting, bounds that keep the protections, saving only what differs, the advanced tabs (red, shown by «Preferencias avanzadas»), «Restaurar», how to add one | `04-tunables.js`, `43-points-editor.js`, `32-geojson.js`, `99-boot.js`, `tests/tunables.js`, `tests/browser/tunables.mjs` |
| `geocalc.md` | Calculadora geodésica (botón 📐): pestañas (elevación con cono y corrección por presión, vector GPS), cálculo inmediato, unidades copiadas de Propiedades (distancia y altitud), modelos de Tierra | `62-geocalc.js` |
| `elevation-dem.md` | Elevaciones MDT/MDS por WCS: catálogo por conjunto de datos (IGN MDT05/25/200 y MDS, Digital Earth Africa), consulta puntual desde el menú contextual, carpeta por sesión, ASCII/GeoTIFF, reintentos, unidad de altitud, perfil de una ruta | `60-elevation.js`, `63-route-profile.js` |
| `mobile-view.md` | Aviso «Mejor desde un ordenador» en un móvil, solo el mapa si se insiste, diseño de móvil (panel a pantalla completa), elección recordada | `50-splitter.js`, `99-boot.js`, `index.html`, `styles.css` |
| `motion.md` | Movimiento y respuesta (criterios de apple-design): respuesta al pulsar, entradas ancladas sin rebote y cerrar inmediato, toda `animation:` con su anulación en movimiento reducido, separador con Pointer Events, materiales, tema suave; por qué no `@starting-style` | `styles.css`, `50-splitter.js`, `70-view-controls.js`, `43-points-editor.js`, `tests/browser/motion.mjs` |
| `theme.md` | Tema claro/oscuro de la interfaz: tokens `light-dark()`, `data-theme`, ajuste Tema de Propiedades, qué se tematiza (el cromo) y qué no (el contenido del mapa) | `styles.css`, `index.html`, `43-points-editor.js`, `99-boot.js` |
| `arcgis.md` | Servicios ArcGIS (MapServer) como nodo del árbol: dirección pegada en 🔗, teselas sobre `/export`, casillas = `layers=show:`, contenedor con capa propia, filas fijas, lo ajeno llega apagado, `TREE_SCHEMA` 9 | `66-arcgis.js`, `44-dialogs.js`, `31-tree-node.js`, `30-tree-walk.js`, `32-geojson.js` |
| `cog.md` | Ortofotos COG: almacén `rasters` (Blob nativo), validación antes de copiar, CRS admitidos, `GridLayer` reproyectada por malla, niveles, limpieza al arrancar, lo que no se exporta | `64-cog.js`, `32-geojson.js`, `99-boot.js` |
| `offline.md` | Uso sin conexión: service worker `sw.js` (generado desde `src/sw.js`), qué guarda y qué deja pasar, lista de librerías mandada por la página, indicador «Sin conexión», `netFailText` | `src/sw.js`, `06-offline.js`, `07-lazy-libs.js`, `99-boot.js`, `build.js` |
| `i18n.md` | Idiomas de la interfaz (español, inglés, y cómo añadir otro): el texto en español es la clave, `tr()`/`trn()`/`trc()`/`N_()`, diccionarios, preferencia, HTML estático, `i18n-tool.js`, pruebas | `src/js/**`, `src/index.html`, `src/styles.css`, `i18n-tool.js`, `tests/i18n.js`, `tests/browser/i18n.mjs`, `tests/_extract.js` |
| `accessibility.md` | ARIA del árbol y de los diálogos | `src/js/**`, `src/index.html` |
| `persistence-indexeddb.md` | `DB_VERSION`/`TREE_SCHEMA`, serialización del árbol, guardado en dos niveles (esqueleto + segmentos), claves del almacén | `src/js/**` |
| `external-network.md` | Disciplina de peticiones de red externa (tope, tiempo por intento, reintentos de lo pasajero) | `40-panel-actions.js`, `60-elevation.js`, `63-route-profile.js`, `65-cadastre.js`, `12-copernicus.js` |
| `base-maps.md` | Base layers, dynamic sources, the user's own base layers (add, edit, delete: tile and WMS servers), background colour, stacking | `10-map.js`, `11-base-panel.js`, `12-copernicus.js` |
| `cadastre.md` | Parcela catastral desde el menú contextual: RCCOOR + WFS INSPIRE del Catastro, GML en ISO-8859-1, orden de ejes, validación de lo recibido, capa normal del árbol, repetidas | `65-cadastre.js` |
| `routing.md` | Itinerarios entre dos puntos con openrouteservice (HeiGIT): clave del usuario en Preferencias, entradas del menú contextual, diálogo «Calcular itinerario», petición simple y su validación, errores sin reintentar la cuota, capa en «Itinerarios» y su atribución | `69-routing.js`, `70-view-controls.js`, `52-measure.js`, `tests/routing.js`, `tests/browser/routing.mjs` |
| `view3d.md` | 3D view (MapLibre GL + deck.gl), no geometry editing: decisions, camera, what draws what, altitude reading, selecting a layer, base maps (changed from the view) and terrain, the buildings (OpenStreetMap or the Spanish Cadastre) and their photographed roofs, the clouds, the CSP exception, traps | `72-view3d.js`, `80-view3d-buildings.js`, `81-view3d-select.js`, `82-view3d-clouds.js`, `83-view3d-roofs.js`, `07-lazy-libs.js`, `tests/view3d.js`, `tests/view3dbuildings.js`, `tests/view3droofs.js`, `tests/browser/view3d.mjs`, `tests/browser/view3d-buildings.mjs`, `tests/browser/view3d-select.mjs`, `tests/browser/view3d-roofs.mjs` |
| `load-progress.md` | The light-green line that says how much of the view is loaded, in 2D and 3D: what counts, when it shows, the time left by kind of request | `09-load-progress.js`, `tests/loadprogress.js`, `tests/browser/load-progress.mjs` |
| `screening.md` | PREDICT screening files (.scr v2) as single-radar coverage: user decisions, the pure core (parser, crossings, rings, Vincenty), traps from BERTA, what is tested against its values, what is still to do | `73-screening.js`, `tests/screening.js`, `docs/screening-predict/**` |
| `track-time.md` | GPX and KML tracks played in time (⏱), the hour column of the points list: user decisions, shared clock, the line hidden and drawn on its own canvas, trail, dirty hours, the hours that follow edited points, «Poner horas…» for any line or route (typed in the browser's zone, stored in UTC) | `78-track-time.js`, `79-track-hours.js`, `36-gpx-import.js`, `tests/tracktime.js`, `tests/browser/track-time.mjs` |
| `wikipedia.md` | Artículos de Wikipedia cercanos desde el menú contextual: geosearch + extracts de la API de MediaWiki, errores dentro de un 200, texto hostil, marcadores «W» en una carpeta numerada, crédito CC BY-SA | `67-wikipedia.js` |
| `url-import.md` | Botón 🔗, descarga de una URL en dos pasos | `40-panel-actions.js`, `src/index.html` |
| `context-menu.md` | Menú contextual del visor, hit-testing por geometría | `42-hittest.js`, `70-view-controls.js` |
| `map-rotation.md` | Rotación del mapa (código propio derivado de leaflet-rotate): qué se conservó y qué no, pellizco, fallos del plugin corregidos, brújula, botón central, tecla R, «una sola Tierra» girada, etiquetas horizontales, retícula, día/noche, consulta de elevación, PNG | `08-map-rotation.js`, `10-map.js`, `42-hittest.js`, `60-elevation.js`, `61-daynight.js`, `70-view-controls.js` |
| `view-controls-map.md` | Vista guardada, uso de almacenamiento/memoria, una sola Tierra, teclado y rueda del visor (flechas, Re/Av Pág y rueda continuos; el foco se queda en el visor), zoom sobre teselas, cuadro de coordenadas y atribución | `10-map.js`, `70-view-controls.js`, `99-boot.js` |
| `performance.md` | Reglas de rendimiento nacidas de medir | `src/js/**` |
| `browser-tests.md` | Suites de Playwright (`tests/browser`) | `tests/browser/**` |
| `static-checks.md` | Comprobaciones estáticas sobre `kitelocal.html` | `tests/statics.js`, `tests/minified.js`, `tests/attribution.js` |
| `whats-new.md` | «Novedades» window at startup: the `WHATS_NEW` texts (one plain line per user-visible change in `"next"`, renamed to the version at release), when it shows, «don't show again» kept until a new version, the one-button footer exception | `68-whats-new.js`, `tests/whatsnew.js`, `tests/browser/whats-new.mjs`, `package.json` |
| `docs-maintenance.md` | Mantenimiento obligatorio de `docs/` (incluida la lista única de pendientes e ideas) y del `README.md` y `DEVELOPMENT.md`: cuándo hay captura (cambio de aspecto Y funcionalidad nueva), `npm run capturas`, qué vigila `tests/docs.js`, exenciones y cadencia de revisión | `docs/**`, `README.md`, `DEVELOPMENT.md`, `tools/capturas.mjs`, `tests/docs.js` |

**Al reorganizar `.claude/rules/` en el futuro**: la fuente de verdad de
cada regla es su propio archivo, no este índice. Si se añade, renombra o
retira un archivo de reglas, actualizar esta tabla es parte del mismo
cambio — igual que el resto de documentación complementaria del
proyecto (ver `docs-maintenance.md`).
