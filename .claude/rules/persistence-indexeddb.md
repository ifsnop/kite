---
description: IndexedDB — DB_VERSION/TREE_SCHEMA, serialización del árbol, claves del almacén (nombres GeoJSON, tope de vértices, unidad, formato de coordenadas).
paths:
  - "src/js/**"
---

## Persistencia (IndexedDB)

- Base `visor-kml` (nombre heredado, no se cambia: rompería el árbol/
  vista ya guardados de cualquier usuario). `DB_VERSION` versiona los
  almacenes (hoy **5**: `tree`, `rasters` y `segments`, lista
  `DB_STORES`); `TREE_SCHEMA` versiona el formato del árbol serializado
  (`{ v, nodes }` bajo la clave `root`). Actual: **11** — nuevo tipo de nodo
  `screening` (la cobertura de un radar de PREDICT, ver `screening.md`; la 10 trajo
  `screenOverlay` (la leyenda de un KML, ver `import-parsing.md`; la 9 trajo
  `arcgis`/`arcgisLayer`, un servicio ArcGIS y sus capas, ver
  `arcgis.md`; la 8 trajo `cog`, ver `cog.md`; la 7, `waypoints` en las
  mediciones)). Lista completa por versión en el comentario de la propia
  constante; anotar ahí la siguiente subida.
- **Subir `DB_VERSION` YA NO vacía la base** (cambio de regla en la v4):
  `onupgradeneeded` crea los almacenes de `DB_STORES` que falten y borra
  los que no estén en la lista, sin tocar los que siguen. Antes se
  borraba todo, y añadir el almacén `rasters` habría tirado el árbol de
  todo el mundo a cambio de nada. `tests/browser/cog.mjs` abre la app
  sobre una base v3 con un árbol v7 y comprueba que lo conserva.
- **`TREE_SCHEMA` 11 acepta un árbol v10 (y v9, v8, v7) TAL CUAL** (`dbLoadTree`, `importTreeExport`): sexta excepción, la misma forma que las anteriores — solo se AÑADE un tipo de nodo, `screening` — decidida con el usuario. El archivo `.scr` va al almacén `rasters` como `Blob` (como un COG) y el nodo guarda `{ rasterId, fl, cone, az, dist, color, weight, fillOpacity }`, validado al leer (`scrValidState`: un id o valor ajeno se descarta o vuelve a su valor por defecto). `orphanRasterIds` también conserva sus ids; no viaja en `.kite.json` ni en el portapapeles del sistema (`withoutCogNodes`). Probado en `tests/browser/screening.mjs`.
- **`TREE_SCHEMA` 10 acepta un árbol v9 (y v8, v7) TAL CUAL** (`dbLoadTree`, `importTreeExport`): quinta excepción, misma forma que las dos siguientes — solo se AÑADE un tipo de nodo, `screenOverlay` — decidida con el usuario (se eligió un nodo propio frente a una variante de `imageOverlay`, que habría hecho opcional `box`). Se subió para que una instancia ANTERIOR rechace un árbol con leyendas en vez de leer un nodo que no conoce. Su `dataUrl` va a los segmentos como el de una ortofoto de KMZ (`HEAVY_FIELDS`, `joinPayloads`, rama explícita en `serializePendingRecords`). El pegado entre pestañas sigue exigiendo la misma versión. Probado en `tests/browser/screen-overlay.mjs` (un `root` v9 en la propia base y los `.kite.json` v9, v8 y v7; uno v12 se rechaza).
- **`TREE_SCHEMA` 9 acepta un árbol v8 (y v7) TAL CUAL** (`dbLoadTree`,
  `importTreeExport`): cuarta excepción, misma forma que la siguiente —
  solo se AÑADEN tipos de nodo—, y se subió para que una instancia
  ANTERIOR rechace un árbol con servicios ArcGIS en vez de leer un `arcgis`
  con hijos como una carpeta. Probado en `tests/browser/arcgis.mjs`.
- **`TREE_SCHEMA` 8 acepta un árbol v7 TAL CUAL** (`dbLoadTree`,
  `importTreeExport`): segunda excepción a «sin compatibilidad hacia
  atrás», y sin transformar nada — la 8 solo AÑADE un tipo de nodo, así
  que un v7 ya es un v8 válido. Se subió igualmente para que una
  instancia ANTERIOR rechace un árbol/`.kite.json` con el tipo nuevo.
  El pegado entre pestañas (`40-panel-actions.js`) sigue exigiendo la
  misma versión.
- **Guardado en dos niveles** (`DB_VERSION` 5, `32-geojson.js`, «Guardado
  en dos niveles»): el `root` guardado es un ESQUELETO; la parte pesada de
  cada hoja (`layer` → `geo`+`desc`, `elevGrid` → `cells`+`profile`,
  `imageOverlay` y `screenOverlay` → `dataUrl`; `HEAVY_FIELDS`) va al almacén `segments`, y
  la hoja lleva `p: [segmento, índice]`. Cada guardado escribe como mucho
  UN segmento nuevo con lo nuevo o cambiado (bitácora); al arrancar,
  `segmentPlan` borra los muertos y funde los pequeños o medio muertos,
  **en la misma transacción que la lectura** (`dbLoadTree`): fuera de
  ella, un archivo soltado al arrancar podría perder sus segmentos.
  `TREE_SCHEMA` NO cambia: memoria, deshacer, portapapeles y `.kite.json`
  siguen con todo en línea; el reparto vive solo en `dbSaveTree`/
  `dbLoadTree`.
  - **Qué ha cambiado se sabe por IDENTIDAD** (`payloadsKnown`: `WeakMap`
    objeto pesado → (ficha/perfil → ref), más un `Map` para las cadenas
    `dataUrl`): la geometría cacheada (`li._geo`, `rec.geo`) nunca se
    modifica en el sitio. **REGLA**: todo código que altere una geometría
    tiene que pasar por `invalidateGeo` (o crear un objeto nuevo); si la
    mutara en el sitio, el guardado la daría por escrita y el cambio se
    perdería al recargar. Lo mismo para `cells`/`profile`.
  - **Auto-reparación entre pestañas**: cada guardado lista las claves de
    `segments` (pocas) y reescribe lo conocido cuyo segmento ya no está
    (otra pestaña lo limpió al arrancar). Lo que aun así falte al leer se
    quita del árbol con aviso sticky (`joinPayloads`).
  - **Por qué segmentos y no una clave por capa**, medido con 22k capas:
    una clave por capa tardaba 9,4 s en el primer guardado y 1,16 s en
    leerse (frente a 0,24 s del `root` único). Pocos registros grandes.
  - **TERCERA excepción** a «sin compatibilidad hacia atrás», decidida con
    el usuario: un `root` v8 con todo en línea (anterior a v5) se lee TAL
    CUAL (`joinPayloads` deja pasar las hojas sin `p`) y el primer
    guardado lo reparte. Una instancia anterior no puede abrir una base v5.
  - Pruebas: `tests/splitsave.js` (lo puro) y `tests/browser/split-save.mjs`
    (disco = memoria tras cada operación, 200 al azar, fusión, dos
    pestañas, subida desde v4).
- **Restaurar no construye la capa de Leaflet de lo apagado** (`buildRecordsFromStorage`, ver «Capas Leaflet PEREZOSAS» en `performance.md`): un registro `layer` sin marcar, sin `mstyle`, sin marcadores y de este navegador (no `foreign`) se queda con su `geo` y su capa se construye al leerla. Es lo que hace que un árbol de 62 673 capas apagadas arranque en 5 s y 1,5 GB en vez de 15 s y 3,1 GB. No cambia lo que se guarda ni `TREE_SCHEMA`: el registro serializado es el mismo, con `geo` ya hecho.
- **Borrar toda la base** (`wipeAllData`, `32-geojson.js`; Propiedades › «Restaurar», ver `units-coordinates-properties-panel.md`): `dbWiped = true` → `clearTimeout(saveTimer)` → espera `saveChain` → cierra NUESTRA conexión (`dbPromise`; si no, `deleteDatabase` se queda bloqueada por ella) → `indexedDB.deleteDatabase(DB_NAME)` → `location.reload()`. Recargar es lo que lo hace seguro: el estado en memoria (árbol, deshacer, portapapeles) no puede reescribir lo borrado. **Guardia `dbWiped`**: `openDb()` rechaza con `restoring` y `scheduleSave`/`saveTree` no hacen nada, así que un guardado tardío (la vista del mapa, un autoguardado) no puede recrear la base entre el borrado y la recarga; todos los que llaman a `openDb` ya capturan el rechazo. `onblocked` (otra pestaña con la base abierta) avisa y espera; un error vuelve a `dbWiped = false` con aviso. Solo IndexedDB: `localStorage` (idioma) y el service worker no se tocan.
- **Almacén `rasters`** (`64-cog.js`): clave = id aleatorio de 32 hex
  (`newStoreId`, el mismo generador que el de los segmentos), valor = `{ blob, name, size }` con el `Blob`/`File`
  NATIVO (nada de base64: Chromium lo guarda aparte, y uno ya en el
  almacén de blobs lo referencia sin copiarlo — 362 MB en 31 ms). El
  nodo `cog` guarda `{ rasterId, box, opacity }`, validado al leer
  (`validCogRecord`). **Limpieza**: al arrancar, con el árbol leído de
  verdad (`treeRead`), `cleanOrphanRasters` borra los ids que no nombra
  ni el árbol actual (`serializeTree()`, que cubre lo soltado mientras
  se leía) ni las pilas de deshacer/rehacer ni el portapapeles interno.
  En sesión no se borra nada: deshacer un borrado tiene que poder
  devolver la ortofoto.
- **Primera excepción a «sin compatibilidad hacia atrás»** (principio
  nº4; la segunda es la de v7 de arriba): `dbLoadTree`/`importTreeExport` reconocen un árbol/archivo v6 y
  lo suben en silencio con `upgradeMeasuresV6`, en vez de descartarlo.
  NO se aplica al pegado entre pestañas del portapapeles del sistema,
  que exige misma versión ahora mismo.
- **`sec: true` en un registro `file`** (sección creada por la aplicación, ver `tree-navigation-selection.md`): campo opcional añadido, no sube `TREE_SCHEMA`; solo se acepta `=== true` y solo en `file`.
- **`style` es un saco ABIERTO** (`opacity`, la opacidad del contorno de un polígono, entró así: un árbol anterior no la trae y se lee como 1): añadirle una clave NO sube
  `TREE_SCHEMA`. `normalizePathStyle` completa valores por defecto para
  lo que falte (`fill`, `stroke`, `fillColor`, `textAlways`…), así que
  un árbol anterior sigue funcionando. Sube la versión solo cambiar la
  FORMA del registro: tipo de nodo nuevo, campo que desaparece, campo
  que cambia de significado.
- **Hijos en dos sitios a la vez** (`serializeChildren`, `32-geojson.js`): una
  carpeta puede tener filas Y registros pendientes (el filtro construye solo lo
  que coincide, `materializeMatching`, y el resto sigue en `li._pending`; antes
  ya ocurría al soltar un archivo en una carpeta colapsada, y se PERDÍA uno de
  los dos conjuntos al guardar). Se fusionan por la posición original de cada
  registro (`rec._pos`, su índice antes de partir el nivel, asignado una vez
  por `ensurePos`; la fila lo hereda en `li._pos`): sin ella, las coincidentes
  pasarían al principio de la carpeta tras guardar y recargar. Si el usuario
  reordenó a mano las filas construidas, van como están y los pendientes
  detrás; una fila creada después (sin `_pos`) va al final. Son conjuntos
  DISJUNTOS —un registro que se construye sale de `_pending`—, por eso lo que
  ya miraba filas y registros a la vez (`containerState`, `cascadeVisibility`…)
  no cuenta nada dos veces. `_pos` no se serializa. Probado en
  `tests/lazytree.js` y `tests/browser/tree-filter.mjs` (disco = memoria y
  recargar).
- `serializeNode(li)` serializa un nodo y sus hijos (`serializeNodes`);
  `serializeTree()` es esa pasada sobre la raíz — consumida por el
  guardado automático y la exportación de carpeta. Cada tipo de nodo
  guarda lo necesario para reconstruirse (geometría como GeoJSON vía
  `layer.toGeoJSON()`, estilo de trazo en `style`, estilo de marcador en
  `mstyle` si se personalizó, mediciones como tipo+waypoints,
  contenedores con `collapsed`+`children`). `restoreTree()` reconstruye
  y reaplica `mstyle`.
- Una sola conexión (`dbPromise`), con `onversionchange`/`onclose` para
  soltarla si otra pestaña actualiza el esquema.
- Los guardados se serializan en una cadena de promesas (`saveChain`):
  lo que queda en disco es siempre el estado más reciente aunque se
  encadenen mutaciones rápidas.
- **Toda mutación del panel debe llamar a `scheduleSave()`** (debounce
  400 ms) — parte del cambio, no un extra. Los cambios de estilo
  también son mutaciones del árbol.
- Cambiar el formato serializado → sube `TREE_SCHEMA`; cambiar los
  almacenes → sube `DB_VERSION`. En ambos casos lo viejo se descarta.
- **Nombres de GeoJSON recordados** (`geojsonNameProps`, `GNP_SCHEMA`; la huella puede llevar un ORIGEN delante, `arcgis:<servicio>#<capa>\n[...claves]`, una asociación por capa descargada de un servicio ArcGIS: ver `import-parsing.md` y `arcgis.md`):
  mapa de huella de `properties` (`propsFingerprint`) → ARRAY ORDENADO
  de claves elegidas para componer el nombre (`GNP_SCHEMA` 2; la v1
  guardaba una sola clave y se descarta al leer; `dbLoadGnp` ignora
  además entradas cuyo valor no sea un array no vacío de strings). Ver
  `import-parsing.md`.
- **Segmentos de un arco** (`arcSegments`, `ARC_SEGMENTS_SCHEMA`): entero en [`ARC_SEGMENTS_MIN`, `ARC_SEGMENTS_MAX`] (2–720), validado al leer; clave propia del mismo almacén. Un arco ya dibujado es una ruta y no guarda nada de esto.
- **Fuentes de elevación** (`elevSources`, `ELEV_SOURCES_SCHEMA`): `{ v, mdt, mds }` con un id del catálogo `ELEV_SOURCES` o `null` («Ninguna»); `dbLoadElevSources` lo pasa por `validElevSources` (id retirado o de otro tipo → el de por defecto; así cae también el antiguo `ign-mdt`, hoy `ign-mdt05`). Restaurado en `99-boot.js`. Las celdas de una capa `elevGrid` omiten la clave `mdt`/`mds` del modelo no consultado: JSON lo conserva tal cual, NO sube `TREE_SCHEMA` (ver `elevation-dem.md`). La capa de un **perfil de ruta** lleva además un campo opcional `profile` (`{ key, total, vertices, mdt, mds }`, curvas compactas `[d, v]`): campo añadido y opcional, tampoco sube `TREE_SCHEMA`; se valida al leer con `validRouteProfile` en `buildElevGridRecord` (entrada ajena: un perfil inválido se descarta y la capa queda como cuadrícula normal). Viaja por `serializeNode`, `serializePendingRecords` y `materializeRecords`.
- **Campos opcionales del `profile` de un perfil: `obstacles` y `towers`** (ver `elevation-dem.md`, «Obstáculos y torres guardadas»): `validRouteProfile` los valida con `validProfileObstacles`/`validProfileTowers` (uno malo se descarta; el perfil sigue). No suben `TREE_SCHEMA`. Cambiar las torres sustituye el objeto `profile` (`persistProfileEdit`) y lo escribe en `li._elevGrid.profile` (con fila) o en `rec.profile` (registro pendiente): el guardado se entera por IDENTIDAD. **Miembro `kiteAlt` del Feature** de un polígono (modo de altitud, ver `import-parsing.md`): va dentro del GeoJSON guardado (`geo`), también opcional; **cambiarlo = Feature NUEVO** (`{ ...feature, kiteAlt }`), nunca mutar el que hay.
- **User base layers** (`USER_BASES_KEY` = `"userBases"`, `USER_BASES_SCHEMA` 1, `{ v, list }` with `{ id, type, name, url, tms? }` per layer; read through `validUserBases`, foreign input: ids `u` + 12 hex, type `tiles`/`wms`, a usable address, name capped, `tms` only `true` on a tile layer, at most `USER_BASES_MAX`): own key of the `tree` store, saved by `saveUserBases` (`11-base-panel.js`) after adding, editing or deleting, loaded in `99-boot.js` BEFORE `applySavedBases` (the saved `bases` key them by id). Never serialized with the tree nor in a `.kite.json`. It replaced the keys `customTilesUrl`/`customWmsUrl` of the two fixed «Custom» layers, which are NOT migrated (decided with the user): `dbLoadUserBases` deletes them in the same transaction. No `DB_VERSION` or `TREE_SCHEMA` bump. See `base-maps.md`.
- **«Novedades» window** (`WHATS_NEW_KEY` = `"whatsNew"`, `WHATS_NEW_SCHEMA` 1, `{ v, shownFor, since, dismissed }`, read through `validWhatsNewRecord`: both versions `x.y.z`, `dismissed` a boolean): own key of the `tree` store, written when a new version decides to show the window and when it is closed with the box ticked; read at the end of the boot (`showWhatsNewAtBoot`). No `DB_VERSION` or `TREE_SCHEMA` bump. See `whats-new.md`.
- **Tunable settings** (`TUNABLES_KEY` = `"tunables"`, `TUNABLES_SCHEMA` 1, `{ v, values }` with ONLY the values that differ from their default, so a future change to a default reaches whoever never touched it; read through `validTunables`: foreign input, an unknown id or a value outside `[min, max]` (or not an integer where required) is dropped on its own): own key of the `tree` store, saved on Accept of Propiedades, applied to `CFG` early in `99-boot.js` (right after the theme). No `DB_VERSION` or `TREE_SCHEMA` bump. «Restaurar» needs no code: wiping the database brings every default back. See `tunables.md`.
- **openrouteservice key** (`ORS_KEY_KEY` = `"orsKey"`, `ORS_KEY_SCHEMA` 1, `{ v, key }`, read through `validOrsKey`): the user's own API key for itineraries (`routing.md`); own key of the `tree` store, like `shCreds`: never in the tree nor a `.kite.json`, saved on Accept of Propiedades and REMOVED (`dbDeleteOrsKey`) when the field is emptied, loaded in `99-boot.js`. No `DB_VERSION` or `TREE_SCHEMA` bump. An itinerary layer's Feature carries `kiteSrc: "ors"` inside its saved `geo` (optional own member, like `kiteAlt`).
- **Source of the buildings of the 3D view** (`BUILDING_SOURCE_KEY` = `"buildingSource"`, `BUILDING_SOURCE_SCHEMA` 1, `{ v, id }`; null is «Ninguna»; nothing saved, or an id that is not in `BUILDING_SOURCES`, reads as the default, OpenStreetMap): own key of the `tree` store, saved on Accept of Propiedades, loaded in `99-boot.js`. No `DB_VERSION` or `TREE_SCHEMA` bump. The buildings themselves are never saved. See `view3d.md`.
- **Data of the buildings under the pointer** (`BUILDING_INFO_KEY` = `"buildingInfo"`, `BUILDING_INFO_SCHEMA` 1, `{ v, on }`; anything but `on: true` reads as hidden): own key of the `tree` store, saved on Accept of Propiedades, loaded in `99-boot.js`. No `DB_VERSION` or `TREE_SCHEMA` bump.
- **Colour of the buildings** (`BUILDING_COLOUR_KEY` = `"buildingColour"`, `BUILDING_COLOUR_SCHEMA` 1, `{ v, id }`; an id that is not in `BUILDING_COLOURS` reads as null, the neutral one): the same way.
- **Photographed roofs of the buildings** (`BUILDING_ROOFS_KEY` = `"buildingRoofs"`, `BUILDING_ROOFS_SCHEMA` 1, `{ v, on }`; anything but `on: true` reads as off): the same way.
- **«Preferencias avanzadas»** (`ADVANCED_PREFS_KEY` = `"advancedPrefs"`, `ADVANCED_PREFS_SCHEMA` 1, `{ v, on }`; anything but `on: true` reads as hidden): whether Propiedades shows its advanced tabs; own key of the `tree` store, saved on Accept, loaded in `99-boot.js`. No `DB_VERSION` or `TREE_SCHEMA` bump. See `tunables.md`.
- **Position and size of the info card** (`INFO_BOX_KEY` = `"infoBox"`, `INFO_BOX_SCHEMA` 1, `{ v, left, top, width, height }` in px, each `null` if the user never touched it; `validInfoBox`: finite, left and top together, sizes in [`INFO_BOX_MIN_PX`, `INFO_BOX_MAX_PX`] = 120–20000): own key of the `tree` store, saved by `saveInfoBoxSoon` (`44-dialogs.js`) after a drag of its title or a resize, restored early in `99-boot.js` (`applyInfoBox`, the same inline styles `makeDialogMovable` and the resize handle write). The saved place is kept apart from the inline left/top (`infoBoxPlace`, `44-dialogs.js`): `placeInfoBox` puts the card back there and `fitInViewport` moves it inside a window smaller than when it was saved, WITHOUT saving that forced place (a bigger window gives the saved one back). Only a drag of the title changes the saved place. No `DB_VERSION` or `TREE_SCHEMA` bump. Tested in `tests/toolstest.js` (validation) and `tests/browser/info-stack.mjs` (drag, resize, reload).
- **Tamaño de las cifras de las celdas de elevación** (`elevFontStep`, `ELEV_FONT_KEY` = `"elevFont"`, `ELEV_FONT_SCHEMA`, `{ v, step }`, `validElevFont`: entero dentro de `ELEV_FONT_STEPS`): clave propia del almacén `tree`, restaurada en `99-boot.js`. No sube `DB_VERSION` ni `TREE_SCHEMA`. Ver `elevation-dem.md`.
- **Tamaño máximo descomprimido de un KMZ** (`kmzMaxUncompressedMB`, `KMZ_MAX_KEY` = `"kmzMaxUncompressed"`, `KMZ_MAX_SCHEMA`, `{ v, mb }`, `validKmzMax`: entero en [`KMZ_MAX_UNCOMPRESSED_MIN_MB`, `KMZ_MAX_UNCOMPRESSED_MAX_MB`] = 1–4096): clave propia del almacén `tree`, restaurada en `99-boot.js`. No sube `DB_VERSION` ni `TREE_SCHEMA`. Ver `import-parsing.md`.
- **Unidad de altitud** (`altitudeUnit`, `ALTITUDE_UNIT_SCHEMA`, `validAltitudeUnit`: una de `MEASURE_UNITS`) y **longitud máxima de un perfil** (`profileMax`, `PROFILE_MAX_SCHEMA`, `{ v, m }` en metros, `validProfileMax`: finito y en [`PROFILE_MAX_MIN`, `PROFILE_MAX_MAX`]): claves propias del almacén `tree`, restauradas en `99-boot.js`. Ver `units-coordinates-properties-panel.md`.
- **Frecuencia de Fresnel** (`fresnelFreqMHz`, `FRESNEL_FREQ_KEY` = `"fresnelFreq"`, `FRESNEL_FREQ_SCHEMA`, `{ v, f }` en MHz, `validFresnelFreq`: finito y en [`FRESNEL_FREQ_MIN`, `FRESNEL_FREQ_MAX`]): clave propia del almacén `tree`, como `profileMax`; restaurada en `99-boot.js`. No sube `DB_VERSION` ni `TREE_SCHEMA`. Ver `units-coordinates-properties-panel.md`.
- **Tope de vértices editables** (`vertexEditMax`, `VERTMAX_SCHEMA`):
  número simple, validado al leer (`Number.isInteger` y `> 0`, para que
  no se cuele un tope de 0). Ver `measurements-drawing-vertex-editing.md`.
- **Vista de móvil** (`mobileView`, `MOBILE_VIEW_KEY` = `"mobileView"`, `MOBILE_VIEW_SCHEMA`, `{ v, choice }`, `choice` uno de `MOBILE_VIEWS` = `map|nav`): qué se eligió ante el aviso «Mejor desde un ordenador»; clave propia del almacén `tree`, validada al leer, restaurada lo primero en `99-boot.js` (`initPhoneLayout`). No sube `DB_VERSION` ni `TREE_SCHEMA`. Ver `mobile-view.md`.
- **Idioma de la interfaz NO está aquí**: vive en `localStorage` (`kite.uiLang`, `"auto"` o el código de un idioma registrado) porque hace falta de forma síncrona antes de ejecutar nada; es la única excepción a «los ajustes van en IndexedDB». Sin `UI_LANG_SCHEMA` (un valor desconocido se ignora) ni subida de `DB_VERSION`/`TREE_SCHEMA`. Ver `i18n.md`.
- **Tema de la interfaz** (`uiTheme`, `UI_THEME_KEY` = `"uiTheme"`, `UI_THEME_SCHEMA`, `{ v, theme }`, `theme` uno de `UI_THEMES` = `auto|light|dark`): clave propia del almacén `tree`, como `coordFormat`; `dbLoadUiTheme` valida contra la lista y devuelve `null` si no cuadra. Restaurada lo primero en `99-boot.js`. No sube `DB_VERSION` ni `TREE_SCHEMA`. Ver `theme.md`.
- **Unidad de medida y formato de coordenadas** (`measureUnit`,
  `coordFormat`): claves `MEASURE_UNIT_KEY`/`MEASURE_UNIT_SCHEMA` y
  `COORD_FORMAT_KEY`/`COORD_FORMAT_SCHEMA`, validadas contra la lista de
  valores posibles (cinco unidades; `"dec"`/`"dms"`). Editables en el
  panel Propiedades, restauradas en `99-boot.js`. Ver
  `units-coordinates-properties-panel.md`.
