---
description: Árbol de navegación — visibilidad, checkbox de tres estados, teclado, selección múltiple, exportar/importar carpetas, arrastrar y soltar, deshacer/rehacer.
paths:
  - "src/js/30-tree-walk.js"
  - "src/js/31-tree-node.js"
  - "src/js/35-export-formats.js"
  - "src/js/40-panel-actions.js"
  - "src/js/41-selection.js"
  - "src/js/70-view-controls.js"
---

## Reglas de comportamiento acordadas

- **Visibilidad**: una capa se muestra si y solo si SU checkbox está
  marcado. El checkbox de una carpeta/archivo es solo un interruptor
  masivo en cascada; no filtra por sí mismo.
- **La casilla de un contenedor tiene TRES estados**: marcada, sin
  marcar e **indeterminada** (`indeterminate` nativo, dibujado como
  guion; `aria-checked="mixed"` para lector de pantalla) cuando unas
  capas de dentro están activas y otras no.
- **`containerState` mira SOLO a los hijos directos.** Válido porque el
  invariante se mantiene de abajo arriba: un hijo contenedor cuenta
  como «entero» solo si está marcado y NO indeterminado, así que su
  estado ya resume su rama. `refreshAncestorChecks` sube por los
  ancestros a coste profundidad × hermanos (no recorrido del árbol) y
  **corta en cuanto un ancestro no cambia**. Medido en el peor caso
  (carpeta de 5.000 hermanos, 5 niveles): 5,4 ms/clic, dentro de un
  fotograma.
- **El disparador no es solo «se tocó una casilla»: también «cambió el
  conjunto de hijos».** Con la carpeta colapsada no hay fila para
  activar un descendiente, pero SÍ se le pueden añadir hijos sin
  desplegarla (soltar un archivo encima, `ensureNamedSection` en una
  carpeta colapsada) — y sin refrescar, una sección apagada seguía
  diciendo «apagada» tras recibir un pin visible. Por eso
  `refreshAncestorChecks` se llama también al importar dentro de una
  carpeta, pegar, crear pin/lugar/polígono/medición/elevación y crear
  carpeta; y `refreshChecksFrom` al borrar, con el `<ul>` capturado
  ANTES de quitar la fila (después ya no tiene padre).
- **Mover cambia ese conjunto en los DOS extremos.** Arrastrar no crea
  ni borra nodos, solo los reubica, así que nadie refrescaba origen ni
  destino. El `drop` de `wireDrag` recalcula ahora el destino y **los
  contenedores de origen, capturados en un `Set` ANTES de mover nada**
  (después los nodos cuelgan ya del destino). Pegar ya lo cubría:
  `materializeRecords` recalcula el destino al terminar su lote y
  `deleteNode` el origen al retirar lo cortado.
- **Vaciar una carpeta a medias le quita el guion.** Sin hijos,
  `containerState` devuelve `null` y la casilla se deja como esté (una
  carpeta recién creada y vacía la marca quien la crea) — el
  indeterminado no puede afirmar «mezcla» de una carpeta sin nada
  dentro. Se da al sacar el último hijo de una carpeta mixta.
- **Los hijos pueden estar en DOS sitios a la vez.** Una carpeta
  colapsada restaurada de IndexedDB llega con 0 filas y sus hijos como
  registros `_pending`; si además se le suelta un archivo dentro,
  conviven filas y registros. `containerState` mira los dos.
  `materializeRecords` recalcula también la casilla de la carpeta que
  se queda pendiente (sus hijos nunca llegan a ser filas). El estado
  agregado se memoriza en `rec._state` (rama colapsada con miles de
  nodos); `cascadeVisibility` lo invalida al tocar `checked`.
- **Un registro pendiente necesita su icono de marcador ya aplicado a
  la capa cruda, no prestado de una fila que puede no llegar a
  existir.** `cascadeVisibility` enciende un marcador colapsado vía
  `setLayerVisible(rec._layer, checked)` — la misma capa `L.geoJSON`
  que `buildRecordsFromStorage` construyó sin `pointToLayer` (icono
  Leaflet nativo). El icono personalizado (`mstyle`) se aplicaba antes
  solo al construir la FILA, así que un marcador con icono MDI,
  desactivado dentro de una carpeta nunca desplegada, volvía a la gota
  de Leaflet al activarlo tras recargar. Arreglo:
  `buildRecordsFromStorage` aplica el icono a la capa cruda en el
  momento de construirla (`styleMarkerIcon`, extraído de
  `applyMarkerStyle` en `42-hittest.js` para poder llamarlo sin `<li>`)
  — antes de mirar si está marcada, y sin coste si la fila SÍ llega a
  construirse después (`setIcon` con el mismo icono no hace nada). Este
  camino es compartido por restaurar de IndexedDB, deshacer/rehacer,
  pegar e importar `.kite.json`: el arreglo cubre los cuatro.
- **Desplegar y marcar a la vez no puede repartirse entre pasadas.**
  `materializeRecords` (construye filas que faltan) y
  `cascadeVisibility` (enciende/apaga) son dos pasadas sobre el mismo
  subárbol; si cada una mira su propia foto, la cascada llega antes de
  que `_pending` se vacíe del todo y las filas que faltan nacen con su
  estado guardado en vez del pedido (medido con 466 capas: 150
  encendidas, 316 apagadas, carpeta en indeterminado al pedir «marcar
  todo»). Arreglo por los dos extremos: `walkLi` espera la
  materialización EN VUELO de ese nodo antes de mirar a sus hijos, y la
  cascada **repite la pasada** mientras `materializingNow`/
  `materializeSeq` indiquen que el conjunto sigue moviéndose (gratis:
  la pasada es idempotente; `yieldFrame` evita girar en vacío).
- **La cascada limpia el indeterminado a su paso**: deja la rama
  uniforme; lo que puede cambiar además es el estado de los ancestros
  de la carpeta tocada.
- **Estado inicial desde KML**: `<visibility>` hereda hacia abajo;
  `syncSubtree` marca después cada carpeta según tenga o no capas
  visibles. `<open>` decide el colapso inicial (ausente = 0 =
  colapsada). Los GeoJSON arrancan colapsados.
- **La vista del usuario es sagrada**: cargar archivos NUNCA cambia
  zoom/encuadre; el primer doble click en una fila solo hace `panTo`
  al centro de sus capas, sin tocar el zoom (para encuadrar está el
  botón de autoescalar).
- **Botón 🔍 de enfoque** (`focusOnNode`, `FOCUS_ZOOM`): centra y fija
  el zoom siempre igual, sin depender de la vista previa — más fiable
  que el doble click, que encadena escalones. **Excepción**: un
  polígono o medición (`styleKind` "polygon"/"measure") se encuadran
  enteros con margen (`fitBoundsFramed`, 20%) en vez de zoom fijo, para
  no cortar una ruta ancha. El doble click sobre esas filas sigue la
  escalera normal; solo cambió el botón 🔍. **Con la fila en una selección
  múltiple, la lupa encuadra el CONJUNTO** (`focusOnNodes`: la unión de
  `subtreeBounds` con `fitBoundsFramed`, o el zoom de trabajo si todo cae en el
  mismo punto), igual que el × borra toda la selección y el 🎨 abre las
  propiedades de todas; fuera de la selección, o con una sola, la fila sola. No
  cambia la selección (el `click` de la fila sale en cuanto cae en `.actions`) y
  usa `topLevelSelection()`, no `movableSelection()`: enfocar no mueve nada y
  las capas de un servicio ArcGIS no se dejan fuera. Probado en
  `tests/browser/focus-zoom.mjs`. **Una capa de elevación
  (`elevGrid`) también lleva 🔍** (pedido) aunque no tenga 🎨: `makeNode`
  acepta `focusable` (por defecto, `styleable`), que pasan
  `makeElevGridNode` y la rama `elevGrid` de `materializeRecords`; se
  encuadra igual que un polígono (al zoom fijo, 14, no se vería).
- **El nombre de la fila NO activa la casilla** (sin `htmlFor` en el
  `<label>`): pinchar el nombre selecciona la fila; doble click sobre
  él alternaba visibilidad a medias. La casilla se pulsa aparte;
  espacio hace lo mismo desde teclado.
- **Escalera de zoom del doble click**: si la vista YA está centrada en
  ese nodo (`isCenteredOn`, comparación en PÍXELES, no grados), sube
  por peldaños fijos 5 → 9 → zoom máximo → 3 → 5… (`nextZoomStep`),
  cíclico a propósito para no dejar al usuario atrapado arriba. Se arma
  en cada llamada (el máximo depende del mapa base activo) y descarta
  peldaños duplicados. Excepción: un resultado del buscador de lugares
  encuadra su `boundingbox` (o centra sus coordenadas) directamente.
- **Buscador de lugares, con coordenadas** (`runPlaceSearch`, `40-panel-actions.js`): ANTES de preguntar a Nominatim se pregunta a `parsePlaceCoordinates` (`43-points-editor.js`, pura: decimales con punto o con coma decimal, y GMS con letras N/S/E/W/O en cualquier orden —la letra manda—, vía `parseCoord`, el mismo de los campos de coordenadas). Si lo escrito son coordenadas, `goToCoordinates` crea un marcador en «Lugares» (`createPlaceMarker`, el mismo que usa un resultado de Nominatim, llamado como lo escrito y con la caja vaciada) y va allí a `COORD_SEARCH_ZOOM` = 17 con `map.setView`, SIN petición; antes iba a zoom 9 y no creaba marcador; el usuario lo dio por un fallo (nov 2026) y pidió marcador y zoom 17; cancela una búsqueda de lugar en vuelo (`placeSeq++` + `abort`) para que su respuesta tardía no repinte. Es una de las pocas veces que la aplicación mueve la vista sola (pedirlo es ir allí, como elegir un resultado). Lo que no encaja del todo (una palabra de más, latitud > 90°) NO son coordenadas y se busca como un lugar; no se «arregla» dando la vuelta al orden. UTM y MGRS no se reconocen (ver `docs/pendientes-y-propuestas-kite-local.md`). Probado en `tests/placecoords.js` y `tests/browser/place-coords.mjs`.
- **Buscador de lugares**: consulta Nominatim, hasta 5 resultados; la
  lista vive en la cabecera y empuja el árbol hacia abajo (se cierra
  con «×»). Elegir un resultado crea un marcador por defecto en
  «Lugares» (`ensureNamedSection`, localiza secciones existentes por
  nombre). `placeSeq` descarta respuestas de búsquedas ya superadas.
- **Gestos del visor**: Shift+arrastre = box-zoom de Leaflet (reservado);
  ni un vértice de ruta/polígono ni el centro/borde de un círculo de
  medición exigen ya Ctrl: se arrastran sin más (ver «Selección de
  vértice»); herramienta de medición activa: el círculo y el arco dibujan ARRASTRANDO (pan desactivado), el polígono y la ruta no (clic por vértice; el pan sigue activo, ver `measurements-drawing-vertex-editing.md`;
  mover un vértice ya puesto durante el dibujo es arrastre SIN Ctrl,
  mismo motivo que quitó el Ctrl a la edición post-creación). **Mover,
  insertar o borrar un vértice, o el centro/borde de un círculo, exige
  además tener abierto el diálogo de propiedades de ESE nodo**
  (`styleDialogShows`): sin él, ninguno de estos gestos hace nada.
  **Mayús+clic tiene DOS significados**: selección múltiple de nodos en
  el panel, o (visor, diálogo de ruta/polígono abierto) insertar un
  vértice — nunca ambos a la vez. La tecla **Insertar** hace lo mismo
  sin ratón.
- **Gestos de la navegación**: Shift+click = selección múltiple
  (`topLevelSelection()` excluye nodos ya contenidos en otro
  seleccionado); Supr borra la selección; Escape cierra diálogos
  abiertos o, si no hay ninguno, limpia herramienta y selección; doble
  click en una fila lleva la vista a sus capas. «Activar/Desactivar» =
  checkboxes; «seleccionar» = selección múltiple.
- **Teclado del panel, como un árbol de Windows**: ↑↓ mueven cursor y
  selección (olvidando la anterior); → despliega y, si ya estaba
  abierta, entra en el primer hijo; ← colapsa y, si ya cerrada, sube a
  la carpeta madre; Av/Re Pág saltan `PAGE_STEP` filas; **Inicio/Fin
  van a los extremos de la carpeta actual** (`siblingRows`), no de la
  lista entera; espacio activa/desactiva lo seleccionado; Escape limpia
  selección y cancela un corte pendiente; Supr borra; Ctrl+C/X/V
  copian/cortan/pegan; Alt+Intro abre propiedades.
- **Moverse cuesta O(profundidad), no O(nodos)**: `nextRow`, `prevRow`,
  `stepRows`, `selectRange` navegan por hermanos/hijos/madre, nunca
  listan todas las filas visibles (con eso: ~7 ms → 0,08 ms con 10.000
  nodos). No reintroducir barridos globales en el camino del teclado.
- **El click lleva el cursor donde se pulsa** y deja ese nodo como
  única selección, salvo si cae en un botón de fila (actúan sobre la
  selección existente sin cambiarla) o en la **casilla de una fila que
  ya forma parte de una selección múltiple**: esa casilla aplica el
  estado que se acaba de elegir a TODA la selección (`propagateCheck`,
  `31-tree-node.js`: gana el estado de la pulsada, no se invierte cada
  una, y reutiliza el `change` de cada casilla —cascada, mapa, guardado—)
  y no la deshace. La casilla de una fila FUERA de la selección sigue
  siendo la de siempre: solo esa, y pasa a ser la única seleccionada.
  **Trampa del orden de eventos**: el `click` de la casilla sube a la
  fila ANTES de que se dispare su `change`; sin cortar ahí el manejador
  de la fila, la selección ya se había reducido a esa fila cuando la
  casilla miraba a quién aplicarse. El mismo orden hacía que el Espacio
  (`toggleVisibility`, que pulsa cada casilla con `.click()`) activase
  todas las seleccionadas pero dejase como selección solo la última.
- **Los botones de fila aparecen solo con el ratón encima** — ni la
  fila del cursor ni `:focus-within` (el foco pasa a la casilla al
  pulsar, y `:focus-within` los dejaría fijos sin ratón). No son
  alcanzables con Tab; el camino de teclado son los atajos.
- **Teclas estilo Windows**: F2 renombra; Ctrl+A selecciona la carpeta
  actual y, repetido, todo el árbol; Ctrl+F al buscador; Ctrl+Z/Ctrl+Y
  deshacen/rehacen; `?` abre la chuleta. Sin escritura anticipada (el
  buscador del panel ya cubre esa necesidad).
- **Renombrar es F2 o el diálogo de propiedades** (fila «Nombre», solo
  con un nodo seleccionado, cualquier tipo de capa). No hay botón lápiz
  por fila.
- **El texto de una fila NO siempre es su nombre**: una medición
  muestra «Nombre — 85,18 km / 46,0 NM · 89,7°», repintado por
  `updateMeasurement` desde `_onRename`. Por eso `startRename` devuelve
  la etiqueta TAL CUAL (no `li._name`, que borraría la medida). Toda
  fila cuyo texto no sea el nombre a secas depende de esto.
- **Ancla y rangos**: Shift (teclado o click) selecciona todo entre
  ancla y destino, reemplazando la selección; Ctrl+Shift+click
  marca/desmarca un solo nodo sin arrastrar los intermedios.
  `selAnchor` solo lo mueven las acciones sin Shift.
- **Ya no se exige que la selección sea del mismo tipo**: el diálogo de
  propiedades comprueba la mezcla y avisa si no se puede editar en
  bloque. Con varios nodos no se edita posición (es de cada uno); el
  resto va en bloque (ver «Editar varios a la vez»).
- **El estado de colapso es de cada nodo**: colapsar una carpeta no
  toca el de sus hijas. No introducir colapso "heredado".
- **Botones de selección de carpeta**: en cada fila contenedora, ☑
  selecciona de golpe todas las capas de la rama
  (`selectFolderLayers`), ☐ quita la selección (= Escape). Solo caben
  capas del mismo tipo: manda el tipo de la primera encontrada y se
  avisa por `navMessage` de cuántas quedan fuera.

- **El borrado de la interfaz es UNO** (`deleteItemsFromUi(items, label, multi)`, `31-tree-node.js`): el × de una fila (borra toda la selección si el nodo forma parte de ella, SIN confirmación) y el × del diálogo de propiedades (borra SUS capas; con varias pide confirmación antes, ver `style-dialogs-ui.md`) pasan por él: `pushUndo`, el cursor que no desaparece y la selección. Supr (`41-selection.js`) tiene su propio camino, con su etiqueta de deshacer.
- **Contenedor con capa propia y filas fijas (servicio ArcGIS, ver `arcgis.md`)**: el nodo `arcgis` es un contenedor cuya casilla lleva además una capa de Leaflet (`chk._layer`): `applyContainerState`, `cascadeVisibility` (también sobre registros pendientes), `removeRecordsFromMap` y `extendBoundsFromRecords` la tratan. Sus filas hijas son `_fixed`: no se mueven, copian, cortan, borran ni renombran (`movableSelection()` las deja fuera y AVISA), y nada se suelta ni se pega dentro (`arcgisServiceOf`).

## Filtro del árbol (buscador del panel)

Pedido del usuario: teclear en el buscador deja en el árbol SOLO lo que coincide, sin distinguir mayúsculas ni tildes y dentro de las palabras, y una × para volver al árbol entero. Después (2026-11-19, decidido con el usuario): una carpeta que coincide enseña lo que contiene, se admiten varias palabras a lo largo de la ruta y se marca lo escrito. **Sin librería** (Fuse, FlexSearch o MiniSearch son búsqueda difusa o indexada y exigirían CDN con SRI, `LAZY_LIBS`, lista del service worker y CSP): es `includes` sobre `normalize("NFD")` sin diacríticos (`normSearch`). Motor en `45-tree-filter.js`; medidas en `performance.md`.

- **Cuándo**: pausa de 150 ms y a partir de 3 letras (`SEARCH_MIN_CHARS`); con menos de 3 se QUITA el filtro (el árbol no se queda con un término que ya no está escrito). **Intro** filtra con cualquier longitud; si el filtro ya es lo escrito, Intro / Mayús+Intro y los botones ↑ ↓ saltan a la siguiente / anterior (`gotoMatch`). **Teclear ya no selecciona, desplaza ni abre carpetas** (antes saltaba solo a la primera coincidencia, y con una carpeta de 20 000 capas eso construía las 20 000 filas).
- **×** (`#search-clear`) y **Escape con texto** borran la búsqueda y el filtro (`clearSearch`); el Escape NO llega al global de `52-measure.js` (que limpia selección y herramienta). Con el campo vacío, Escape sigue haciendo lo de siempre.
- **Clearing the filter keeps the selection in view** (`foldersToKeepOpen`, `clearTreeFilter`): a row the user selected among the results (or a selected folder the filter was showing open) would vanish when its folder went back to its saved `collapsed`, so the folders the FILTER had open (`filter-open`) that hold a selected row, or that are selected themselves, are made really open (`collapsed` removed, `syncExpanded`, `scheduleSave()`: it is what is serialized) and the cursor row is scrolled into view. Only what the filter opened counts: a folder the user closed by hand with the filter on (`filterClosed`) stays closed, and what was not selected goes back as it was. Opening a partial folder completes it (the loop that follows), so revealing a result inside a 20 000-layer folder costs what opening it by hand costs. Clearing happens from the ×, Escape, and deleting letters under the minimum.
- **What is matched (several words, along the path)**: the typed text splits into words (`searchTokens`: normalized, no repeats, at most `SEARCH_MAX_TOKENS` = 8, one bit each). A node's mask (`tokenMask`) says which words ITS OWN `li._name` holds (never the label text: a measurement appends «— 85 km»); the OR of its ancestors' masks travels down as `inh`, and it **matches** when `maskMatches(self, inh, all)`: at least one word in its own name and, together with its folders', all of them. «madrid parcela» finds «Parcela 3» inside «Madrid», and «Madrid» alone is only the path. With ONE word it is the plain «the name contains it» of before. The masks cost nothing extra: `rowKey`/`recKey` are cached.
- **What is seen**: the matching rows and their ancestors, plus **the content of a matching folder** (see «Scope» below). Mensaje «Ninguna coincidencia con «x»» (`#tree-filter-empty`, FUERA de `#tree` porque `showTreePlaceholder` lo reescribe). The counter is the number of MATCHES (rows and pending records), never what is only shown inside a matching folder; `i/n` after jumping, and Enter / ↑ ↓ jump between matches only (`searchMatches` carries the same masks through `findMatches`).
- **Scope: a folder that matches shows what it holds, one level deep** (decided with the user; before, a folder that matched by name but whose children did not was shown alone). The folder is drawn open (`filter-open`, `collapsed` untouched). Inside it **nothing is hidden** (`inScope` in `filterPass`, for the whole subtree) and each subfolder stays as the user left it (`collapsed`), unless a match is inside it, which opens it as before. The rows' `li._fscope` (set by `filterPass`: the row matched or is inside a matching folder) makes `expandFolder` build the folder WHOLE when the user opens it; any other folder opened with the filter on builds only what matches, without a cap, as before.
- **Highlight of the typed words**: CSS Custom Highlight API (`CSS.highlights`, one `Highlight` named `kite-search` with a `Range` per word over the label's text node; `::highlight(kite-search)` with the token `--search-hl`, light and dark). **No DOM is written**, so the `MutationObserver`, a rename and `updateMeasurement` are not disturbed and nothing is serialized. `highlightRanges` (PURA) maps the match back to the ORIGINAL name character by character (the match runs on the accent-less string: «cana» marks «Caña»). Only visible rows whose own name holds a word, at most `FILTER_HIGHLIGHT_MAX` (1000). Without the API (`canHighlight`) nothing is marked and everything else works. Cleared with the filter.
- **El filtro no toca lo guardado**: lo oculto es `li.hidden`; una carpeta colapsada con coincidencias dentro se VE abierta con la clase `filter-open`, que anula `li.collapsed > ul.node-list` en el CSS. **Nunca se cambia `collapsed`** (es lo que se serializa; `highlightNode` sí lo cambia y persiste, y por eso el filtro no lo usa). Probado: `serializeTree()` idéntico con filtro, sin él y tras quitarlo. El caret de una carpeta `filter-open` solo la cierra A LA VISTA (`closeFilterOpen`, `filterClosed` recuerda el cierre hasta quitar el filtro); un segundo clic la abre de verdad. «Colapsar todo» también quita `filter-open` (`collapseDescendants`).
- **`isRow` excluye `li.hidden` y `isOpen` cuenta `filter-open`** (`30-tree-walk.js`): flechas, Mayús+rango, Ctrl+A, Inicio y Fin pasan todos por ahí y saltan lo oculto sin más cambios, manteniendo O(profundidad). **`tests/navtest.js` lleva COPIAS de `isRow`/`isOpen`** (y stubs de `expandFolder`/`closeFilterOpen`): al cambiar los de `30-tree-walk.js`, también esos. Al aplicar el filtro, lo oculto pierde la selección (`dropHiddenSelection`): Supr, cortar o arrastrar no pueden actuar sobre lo que no se ve. «Activar/Desactivar todo» y el resto de acciones masivas siguen actuando sobre TODO el árbol, también lo oculto (se documenta en el manual).
- **Carpetas sin desplegar** (`li._pending`): the filter PLANS first (`planRows`/`planRecs`, 45-tree-filter.js: one walk over rows AND pending records, 7 ms with 20 000; flags each record `F_MATCH`/`F_BELOW` in a `WeakMap`) and builds in two phases under ONE global budget, `FILTER_BUILD_MAX` (300; global and not per folder, so it is predictable): **(1)** the matches and the path to them (`materializeMatching(li, recWanted)`: «lo que coincide o lleva una coincidencia dentro») if the pending matches in all fit; over the budget NOTHING is built and the folder comes out closed with «(n)» (`.filter-count`, `pendingMatches`); **(2)**, planned AGAIN (the folders phase 1 built are rows now), what each matching folder shows (`filterScope`, `recInScope`), in document order while budget is left. A folder that does not fit (`filterNoFit`) comes out closed and is built whole when opened, so one huge matching folder cannot keep the small matches elsewhere from being seen (tested: «cuarto», a 2 000-layer folder next to a one-layer match). Opening with the filter on (`expandFolder`: caret and →) follows the scope rule above. `arcgis`/`arcgisLayer` nunca se parten: coincidir construye el servicio entero (sus filas reflejan el catálogo).
- **Construcción parcial** (`materializeMatching`, `splitPending`, `placementAnchor`, `partialFolders`; reglas en `persistence-indexeddb.md`): `li._pending` se PARTE en dos conjuntos disjuntos, lo elegido pasa a filas y el resto queda pendiente, aunque la carpeta no esté colapsada. Al quitar el filtro, una carpeta ABIERTA a medias se completa (`ensureMaterialized`: una abierta con solo parte de sus hijas sería un árbol incorrecto) y una cerrada se completa al desplegarla. **Completar una carpeta NO completa las hijas que quedaron a medias** (cada una está en `partialFolders`). `ensureMaterialized` espera a una construcción parcial en vuelo y construye entonces su resto; una completa en vuelo sigue sin esperarse (como antes).
- **Lo que nazca con el filtro puesto** (importar, pegar, un pin, deshacer/rehacer, renombrar) se filtra solo: un único `MutationObserver` sobre `#tree`, solo mientras hay filtro, que ignora lo que el propio filtro escribe (las insignias) y la pasada en curso. Una fila nueva que no coincida con lo escrito se OCULTA (el campo resaltado avisa de que hay un filtro).
- **Trampas ya pisadas**: la regex de tildes `[\u0300-\u036f]` debe llegar al archivo con UNA barra (escribiéndola desde Python con una cadena normal, `\\u0300`); una pasada del filtro abandonada por otra más reciente (`filterGen`) no debe dejar `filterApplying` a medias, y la que gana lo apaga; con el disco sin espacio, un script que reescribe un archivo lo deja TRUNCADO (le pasó a `build.js`): escribir a un temporal, `fsync` y `rename`.
- Probado en `tests/treefilter.js` (lo puro: palabras, máscara, resaltado y el plan), `tests/lazytree.js` (construcción parcial, guardado y `searchMatches` con varias palabras) y `tests/browser/tree-filter.mjs` (de punta a punta, con teclado y ratón reales; secciones 13-15: palabras, ámbito de carpeta y presupuesto). **`tests/lazytree.js` y `tests/treefilter.js` extraen funciones por NOMBRE**: un ayudante nuevo se añade a su lista (`searchTokens`, `tokenMask`, `tokensAll`, `maskMatches` en las dos; `highlightRanges`, `planRecs`, `pendingMatches`, `recWanted` en la segunda); `tests/statics.js` lleva `WeakSet` y `Highlight` en `GLOBALS`.

## Secciones que crea la aplicación (azul pastel)

- Las secciones de primer nivel que CREA LA APLICACIÓN —`ensureNamedSection` (Lugares, Marcadores, Descargas, Elevaciones, Servicios de mapas, Polígonos, Catastro, Perfiles) y `ensureMeasureSection` (Mediciones)— llevan `makeNode({ …, appSection: true })`: `li._appSection` y la clase `app-section`, que `styles.css` pinta con `--section-bg`/`--section-border` (azul pastel; `theme.md`). Motivo: el gris de un archivo (`li.file > .node-row`, `var(--bg)`) es el mismo que toma cualquier fila con el ratón encima (`.node-row:hover`) y no se distinguían.
- **Se guarda** (`sec: true` en el registro de un archivo; `serializeNode`, `serializePendingRecords`, `buildRecordsFromStorage`, `materializeRecords`): al volver de IndexedDB el nombre queda en el idioma del momento (`i18n.md`, regla 8) y no se puede reconocer por él. Campo opcional añadido: NO sube `TREE_SCHEMA`. Entrada ajena: solo vale `true` exacto y solo en un `file`. Un árbol anterior, sin la marca, la recibe la próxima vez que `ensureNamedSection` encuentra la sección por nombre (sin migración, principio 4).
- Un archivo importado o una carpeta del usuario NO la llevan. Probado en `tests/browser/app-sections.mjs`.

## Exportar e importar carpetas

- El botón 💾 de una carpeta, un archivo **o una capa suelta** (`sortable || layer`
  en `makeActions`) abre un minimenú (`openExportMenu`, `35-export-formats.js`,
  con el aspecto de `.ctx-menu` pero independiente del menú del visor: aquel
  devuelve el foco al mapa) con tres formatos. Se cierra con un clic fuera,
  Escape (que no llega al árbol), desplazamiento de un panel, cambiar de
  ventana (el `blur` de la VENTANA) o volviendo
  a pulsar 💾 (`exportMenuOwner`), o al SALIR el ratón de la zona fila + menú
  (`mouseleave` de las dos, con `EXPORT_MENU_LEAVE_MS` = 300 ms de margen para
  cruzar el hueco entre ambas; solo cuenta si el ratón no está sobre ninguna
  de las dos, `:hover`). Mientras está abierto, la fila lleva `.menu-open`
  (`styles.css`) y SUS BOTONES se quedan a la vista aunque el cursor haya
  pasado al menú, para poder volver a ellos; al cerrar se van los dos a la
  vez. Es una zona, no dos: ir de la fila al menú, y de vuelta, no cierra
  nada. **Mover el ratón DENTRO de esa zona NO lo cierra.** Trampa ya pisada: un oyente de `blur` en `window` CON captura recibe también el
  `blur` de cualquier ELEMENTO, y los botones de una fila solo se ven con el
  ratón encima: al ir del 💾 a una entrada, la fila deja de estar bajo el
  cursor, el 💾 (que tiene el foco) se oculta, pierde el foco y su `blur`
  cerraba el menú justo antes de poder elegir. El de `window` va SIN captura
  (`listen(window, "blur", …, false)`); el `scroll` sí con captura (el de un
  panel, no el del propio menú). Con `.click()` de JavaScript no se ve nunca:
  se prueba con el ratón real (`tests/browser/export-menu.mjs`). Toda descarga
  pasa por `downloadBlob` (`32-geojson.js`): blob, `<a download>`, revocación
  a los 60 s y el aviso «Descargado».
  - **«Archivo de KITE»** descarga el subárbol como `<nombre>.kite.json`: mismo
    formato de registros que el guardado (`serializeNode`), envuelto en
    `{ app, db, schema, exported, nodes }`.
  - **KML y GeoJSON** (`recordsToKml`, `recordsToGeoJson`, PURAS) trabajan sobre
    los registros serializados, no sobre las filas: una carpeta nunca desplegada
    se exporta sin construir una fila. KML: `Folder` anidadas (`<visibility>0`
    si está desmarcada, `<open>1` si no está colapsada), un `Placemark` por NODO
    (varias geometrías = `MultiGeometry`), `Style` compartidos por contenido,
    colores `aabbggrr`, altitud solo si es finita, `properties` en
    `ExtendedData`. GeoJSON: FeatureCollection plana, carpeta en
    `properties.folder`, estilo en claves simplestyle (las que lee
    `geojsonStyle`); un `name`/`description`/`folder` que ya traía el archivo y
    difiere del del nodo no se pierde: pasa a `<clave>_orig` (`putProp`).
    Una ruta → LineString; un círculo → polígono geodésico de 120 lados
    (`arcPoints`, no el `L.circle` de pantalla); si cruza ±180° las longitudes
    quedan continuas (>180), sin partir el anillo. Lo que no cabe (`elevGrid`,
    `imageOverlay`, `screenOverlay`, `cog`) se NOMBRA en un aviso (`skippedMessage`), nunca en
    silencio. Una entidad con coordenadas no finitas se deja fuera.
    Un color que no sea hexadecimal (nombre CSS de un simplestyle ajeno) cae al
    azul por defecto en KML.
- El envoltorio declara tres versiones: `format` (`EXPORT_FORMAT`),
  `schema` (`TREE_SCHEMA`) y `db` (`DB_VERSION`). Al importar se
  comprueban las dos primeras; cualquier discrepancia se rechaza con
  mensaje claro — no se migra.
- Al soltar un `.json` se mira su CONTENIDO, no la extensión:
  `parseTreeExport` reconoce el envoltorio; si no lo es, sigue como
  GeoJSON.
- Lo importado siempre se AÑADE: nunca sustituye ni fusiona.
- **Una ortofoto COG no se exporta** (`withoutCogNodes` en `exportNode`,
  con aviso que la nombra): sus bytes están en el almacén `rasters` de
  este navegador, no en el árbol (ver `cog.md`).

## Arrastrar y soltar

- **No se usa el arrastre nativo de HTML5.** Una sesión de arrastre
  nativa es un bucle de eventos ANIDADO del navegador: mientras dura,
  la página no recibe temporizadores, fotogramas ni entrada — un
  arrastre empezado sin querer congela la app sin ejecutar código
  propio (medido en producción: cuelgues de 27–33 s, memoria plana, sin
  eventos). Acotar el asa (prohibir empezar sobre caret/casilla/
  botones, exigir 350 ms de pulsación) no basta: el temblor normal de
  un click ya dispara el drag nativo. Única solución robusta: ningún
  `draggable` en el árbol.
- **A cambio**: el gesto se cancela con Escape, no puede quedar
  colgado (puntero capturado), cuesta una escucha por fila en vez de
  cinco más dos globales, y se puede probar con ratón real de punta a
  punta (ningún cliente de automatización abre la sesión de drag del
  navegador).
- **El destino se resuelve por GEOMETRÍA** (`elementFromPoint`), no por
  `e.target`: con el puntero capturado todos los eventos apuntan al
  árbol.
- Al probarlo con ratón real: una fila fuera de vista no está bajo
  ningún píxel (`elementFromPoint` da el panel) — desplazarla a la
  vista y medir el destino con el arrastre YA empezado.
- Las franjas de destino van en PÍXELES, no porcentaje (filas de
  24 px): 6 px arriba/abajo reordena entre hermanos, el resto de una
  carpeta mete dentro.
- La marca de destino la lleva UNA SOLA fila (`dropMarked`); barrer el
  árbol con `querySelectorAll` en cada movimiento iba a tirones.
- **Soltar un archivo EXTERNO sobre una carpeta SÍ es arrastre nativo**
  (los archivos llegan del SO, no hay otra vía): camino distinto
  (`navPanel`, `folderDropTarget`), no abre sesión de arrastre de la
  página.

## Deshacer y rehacer

- `pushUndo(etiqueta)` guarda una instantánea del árbol antes de cada
  operación destructiva (borrar, pegar, mover, ordenar) o de CREACIÓN
  (marcador, lugar del buscador, polígono/línea dibujados, ruta o
  círculo de medición — `tests/browser/undo-create.mjs`). Barato porque
  la geometría se cachea y las instantáneas la COMPARTEN en vez de
  clonarla.
- Toda operación nueva que destruya, reordene o CREE un nodo debe
  llamar a `pushUndo` ANTES de tocar nada — reportado como bug: crear
  un marcador o una medición no era deshacible porque ningún camino de
  creación llamaba a `pushUndo`. Se llama en el momento en que la
  mutación queda comprometida (mismo instante que `scheduleSave()`),
  no dentro de «Aceptar»/«Cancelar» de un diálogo de estilos abierto
  después: crear ya es una acción completa por sí misma, independiente
  de lo que se decida luego sobre el estilo del nodo recién creado.
- Ctrl+Y rehace: `undoLast` guarda el presente en `redoStack` antes de
  retroceder. Una acción nueva vacía esa pila (la historia se bifurca).
