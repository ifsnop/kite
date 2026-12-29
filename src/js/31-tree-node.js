/* ---------- Fábrica de nodos del árbol ----------
   Crea la fila completa (caret, checkbox, color, etiqueta y acciones
   de renombrar / subir / bajar / borrar) para cualquier tipo de nodo:
   archivo, carpeta, capa (placemark / feature) o medición.            */
/* `sortable` decide los botones de carpeta (☑ ☐ AZ ⊟ ▦): un servicio
   ArcGIS es un contenedor con capa propia que no los quiere. `fixed` es
   una fila que refleja un catálogo ajeno (una capa de un servicio): ni se
   mueve, ni se borra, ni se renombra por separado. `extra` son botones
   propios de ese tipo de fila ({ glyph, title, cls, fn }).             */
function makeNode({ name, layer = null, isFolder = false, isFile = false,
                    style = null, checked = true, desc = null,
                    onDelete = null, onRename = null,
                    styleable = layer !== null, focusable = styleable,
                    sortable = isFolder || isFile, fixed = false, extra = [], info = false,
                    appSection = false }) {
  const li = document.createElement("li");
  if (isFile) li.className = "file";
  /* `appSection`: una sección de primer nivel que CREA LA APLICACIÓN
     (Marcadores, Elevaciones, Descargas…), no el usuario ni un archivo
     importado. Se pinta en azul pastel (styles.css) para no confundirla
     con una fila bajo el ratón, que lleva el mismo gris que un archivo.
     Se guarda (`sec` en el registro): al volver de IndexedDB el nombre
     queda en el idioma del momento y no se podría reconocer por él.     */
  li._appSection = isFile && appSection;
  if (li._appSection) li.classList.add("app-section");
  li._name = name;
  li._fixed = fixed;
  /* `info`: la fila tiene ficha propia que no sale de `_desc` ni de las
     properties de una capa (un servicio ArcGIS, su dirección): decide el
     botón ℹ AQUÍ, antes de que quien llama le ponga su marca de tipo.   */
  li._hasInfo = info;
  li._isContainer = isFolder || isFile; /* evita un querySelector redundante en serializeNode */
  li._cascadeGen = 0; /* ver cascadeVisibility */
  li._cascadeActive = 0; /* ver beginCascadeFeedback/endCascadeFeedback */
  /* La ficha se asigna AQUÍ, antes de crear los botones: al hacerlo
     después, `makeActions` no la veía y el botón ℹ nunca aparecía.  */
  li._desc = desc;
  li._style = style;
  li._onDelete = onDelete;
  li._onRename = onRename;

  const row = document.createElement("div");
  row.className = "node-row" + (isFolder ? " folder" : "");
  /* Semántica de árbol: cada nodo es un treeitem con su estado */
  li.setAttribute("role", "treeitem");
  li.setAttribute("aria-selected", "false");
  li.setAttribute("aria-label", name);
  /* #tree tiene un único tabindex (patrón de foco único de la guía ARIA
     para un tree): la fila "actual" no recibe el foco del DOM, así que
     hace falta un id estable para que aria-activedescendant (ver
     setSelCursor) pueda señalarla.                                    */
  li.id = "node-" + (++nodeSeq);

  if (isFolder || isFile) {
    row.appendChild(makeCaret(li));
  } else {
    const spacer = document.createElement("span");
    spacer.className = "caret-spacer";
    row.appendChild(spacer);
  }

  const chk = document.createElement("input");
  chk.type = "checkbox";
  chk.id = "chk-" + (++nodeSeq);
  chk.checked = checked;
  chk._layer = layer; /* null en carpetas y archivos */
  /* Sin `for` en el <label> (ver más abajo), la casilla se queda sin
     nombre accesible: aria-label la compensa. startRename la mantiene al
     día si el nodo se renombra.                                        */
  chk.setAttribute("aria-label", tr("Activar o desactivar «{name}»", { name }));
  chk.addEventListener("change", () => {
    const ul = li.querySelector(":scope > ul.node-list");
    if (ul) {
      /* Carpeta / archivo: interruptor masivo en cascada, por lotes
         (ver cascadeVisibility) para no bloquear con miles de capas */
      cascadeVisibility(li, chk.checked);
    } else {
      applyVisibility(chk);
      scheduleSave();
    }
    /* Una hoja no cascadea, pero sus carpetas madre pueden pasar a
       indeterminadas; una carpeta ya se ha recalculado por dentro y
       aquí le tocan sus ancestros. Ver refreshAncestorChecks.      */
    if (!ul) refreshAncestorChecks(li);
    /* La casilla de una fila de una selección múltiple vale para TODA la
       selección (como el Espacio): el estado que se acaba de elegir aquí se
       aplica a las demás. Gana el estado de la pulsada, no se invierte cada
       una. Ver propagateCheck.                                            */
    if (!propagatingCheck && selection.size > 1 && selection.has(li)) propagateCheck(li, chk.checked);
  });
  row.appendChild(chk);

  /* Solo los contenedores disparan cascadeVisibility, así que solo ellos
     necesitan el spinner que la sustituye mientras dura (ver
     beginCascadeFeedback/endCascadeFeedback en 30-tree-walk.js): sin
     feedback inmediato, una carpeta con muchos marcadores tarda varios
     fotogramas en mostrar algo y el usuario vuelve a pulsar, dejando la
     rama encendida y apagada de golpe cuando por fin termina.        */
  if (isFolder || isFile) {
    const spin = document.createElement("span");
    spin.className = "spinner";
    spin.hidden = true;
    spin.setAttribute("aria-hidden", "true");
    li._spinner = spin;
    row.appendChild(spin);
  }

  if (style) {
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = style.fillColor || style.color;
    row.appendChild(swatch);
  }

  const label = document.createElement("label");
  /* El nombre NO activa la casilla: pinchar en él selecciona la fila, y
     un doble click acabaría alternando la visibilidad a medias (ese era
     el "se desmarca" al hacer doble click). La casilla se pulsa aparte,
     y el espacio hace lo mismo desde el teclado.                      */
  label.textContent = name;
  label.title = name;
  row.appendChild(label);

  row.appendChild(makeActions(li, sortable, styleable, layer, focusable, { fixed, extra }));

  /* Shift+click toggles multi-selection without touching the checkbox.
     Only same-kind nodes can be selected together (marker layers with
     marker layers, polygon layers with polygon layers…): picking a node
     of a different kind drops the previous selection.                  */
  /* Ratón, como en un gestor de archivos: Shift+click extiende el rango
     desde el ancla; Ctrl+Shift+click marca solo ese nodo sin arrastrar
     los intermedios. Sin modificadores no se toca la selección, para no
     estorbar a los clicks normales sobre casilla, color o botones.    */
  row.addEventListener("click", e => {
    /* Los botones de la fila actúan sobre la selección existente: no
       deben cambiarla al pulsarlos                                   */
    if (e.target.closest(".actions")) return;
    /* La casilla de una fila que YA está en una selección múltiple tampoco la
       deshace: el `click` llega a la fila ANTES que el `change` de la casilla,
       así que sin esto la selección se reducía a esta fila justo antes de que
       la casilla mirase a quién aplicarse.                                 */
    if (e.target === chk && !e.shiftKey && selection.size > 1 && selection.has(li)) return;
    if (e.shiftKey) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) toggleOne(li);
      else selectRange(li);
      return;
    }
    /* Click normal: el cursor se va DONDE se ha pulsado y ese pasa a
       ser el único nodo seleccionado, como en cualquier árbol         */
    moveCursorTo(li, false);
  });
  /* Doble click: llevar la vista a las capas del nodo. El primero solo
     desplaza, sin tocar el zoom (la vista es del usuario). Si ya está
     centrada, los siguientes van subiendo por la escalera de zoom —
     salvo en un nodo de polígono/línea, que no tiene escalera: siempre
     se encuadra entero con margen (ver focusOnNode/fitBoundsFramed).
     Sobre el checkbox NO debe dispararse: una sucesión rápida de
     activar/desactivar no es un gesto de "ir a esta capa".            */
  row.addEventListener("dblclick", e => {
    if (e.target === chk) return;
    const b = subtreeBounds(li);
    if (!b.isValid()) return;
    /* Un nodo de polígono no sigue la escalera: se encuadra entero con
       margen, igual que la lupa (focusOnNode), sin depender de si la
       vista ya estaba centrada.                                       */
    if (styleKind(li) === "polygon") { fitBoundsFramed(b); return; }
    const target = b.getCenter();
    if (isCenteredOn(target)) map.setView(target, nextZoomStep(map.getZoom(), map.getMaxZoom()));
    else map.panTo(target);
  });

  li._row = row; /* referencia directa: evita consultar el DOM por nodo */
  li.appendChild(row);

  if (isFolder || isFile) {
    const ul = document.createElement("ul");
    ul.className = "node-list";
    ul.setAttribute("role", "group"); /* los hijos de un treeitem */
    li.appendChild(ul);
  }

  if (!fixed) wireDrag(li, row);

  /* Click en la capa dentro del visor → resaltarla en la navegación.
     Al pasar el ratón, el panel de información (Ficha KML o properties
     de GeoJSON) se muestra sin robar el foco; showLayerInfo es un no-op
     silencioso si la capa no tiene nada que enseñar. Estos son los
     listeners DEFINITIVOS: una capa "layer" marcada dentro de una
     carpeta nunca desplegada ya tiene, desde que se construyó su
     registro, un par de listeners de espera (wirePendingLayerEvents)
     que resuelven y materializan bajo demanda al primer clic/hover; al
     llegar aquí (materializeRecords) esos se retiran para que solo
     queden estos. Sigue habiendo un hueco menor y aceptado para
     mediciones/elevaciones/ortofotos pendientes (mismo patrón, no
     enganchado por ser casos raros).                                  */
  if (layer) wireLayerEvents(li, layer);

  return li;
}

/* Cablea una capa de trazo/marcador a su nodo: resaltar en el árbol al
   pulsarla en el visor, y el panel de información al pasar el ratón.
   Extraído de `makeNode` para poder re-cablear una capa NUEVA cuando
   `setPathLayerClosed` (43-points-editor.js) sustituye un L.Polygon por
   un L.Polyline o viceversa al cerrar/abrir un trazo durante la edición
   interactiva — Leaflet no puede cambiar la clase de un L.Path en vivo,
   así que la capa se reconstruye entera y necesita el MISMO cableado.  */
function wireLayerEvents(li, layer) {
  layer._li = li; /* back-reference used by the context menu's hit-testing */
  /* While drawing a polygon, a click inside another layer must fix a
     vertex there, not highlight that layer in the tree. And for a
     medición de ruta, `layer` ES el featureGroup que además contiene
     sus manejadores de waypoint: Leaflet reenvía el "click" de un hijo
     al grupo (_propagateEvent), así que sin este guardia, clicar un
     vértice para seleccionarlo (ver wireRouteHandle, 52-measure.js,
     con su diálogo de propiedades ya abierto) también dispararía
     highlightNode, saltando el scroll del árbol a esa fila en cada
     clic sobre el mapa — molesto mientras se está editando ahí
     mismo, aunque ya no invalide el vértice elegido (la selección
     del árbol dejó de tener ninguna relación con vertexOwner).      */
  layer.on("click", e => {
    if (clickPicksPoint()) return;
    const t = e.originalEvent && e.originalEvent.target;
    if (t && t.closest && t.closest(".measure-handle")) return;
    highlightNode(li);
  });
  layer.on("mouseover", () => showLayerInfo(li, { focus: false }));
  layer.on("mouseout", scheduleLayerInfoHide);
}

const nodeUl = li => li.querySelector(":scope > ul.node-list");

/* aria-expanded refleja el colapso; se llama tras cualquier cambio */
function syncExpanded(li) {
  if (nodeUl(li)) li.setAttribute("aria-expanded", String(!li.classList.contains("collapsed")));
}
const syncAllExpanded = () => {
  for (const li of treeEl.querySelectorAll("li[role=treeitem]")) syncExpanded(li);
};

/* Construye las filas reales de una carpeta pendiente (li._pending) la
   primera vez que se despliega. Reutiliza materializeRecords, la misma
   función que ya construye el DOM al importar/restaurar: para ella
   "estos registros van aquí dentro" es el mismo trabajo sea cual sea su
   origen. `li._materializing` evita una segunda pasada si algo dispara
   la materialización dos veces antes de que termine la primera (por
   ejemplo, el buscador y un clic casi a la vez); `li._pending` se limpia
   ANTES de empezar, así que una llamada reentrante ve `_materializing`
   en vez de arrancar otra pasada sobre los mismos registros.           */
async function ensureMaterialized(li) {
  /* Una construcción PARCIAL en vuelo (materializeMatching) deja su resto en
     _pending: se espera a que acabe y entonces se construye ese resto. Una
     completa ya dejó _pending a null, así que aquí no espera: como siempre. */
  if (li._pending && li._materializing) await li._materializing;
  if (!li._pending) return;
  if (li._materializing) return li._materializing;
  const records = li._pending;
  li._pending = null;
  partialFolders.delete(li);
  return runMaterialize(li, records, null);
}

/* Estado que comparten el árbol y el filtro del panel (45-tree-filter.js).
   `treeFilterWanted` es el criterio «este registro, o algo de dentro,
   coincide» MIENTRAS hay un filtro puesto (null si no). Desplegar una
   carpeta con el filtro puesto construye solo eso (expandFolder), igual que
   lo hace el propio filtro; sin él, todo, como siempre.                  */
let treeFilterWanted = null;
const filterClosed = new Set(); /* carpetas que el usuario cerró a mano con el filtro puesto */
function expandFolder(li) {
  /* `_fscope` (set by the filter pass): this folder matched, or sits inside
     one that did, so what it holds is what the user came to see: all of it. */
  return treeFilterWanted && !li._fscope ? materializeMatching(li, treeFilterWanted) : ensureMaterialized(li);
}
/* Una carpeta colapsada (`collapsed`, lo que se guarda) que el filtro enseña
   abierta porque dentro hay coincidencias: clase aparte, que anula el
   `display:none` del CSS. NUNCA se toca `collapsed` desde el filtro. */
function setFilterOpen(li, on) {
  const want = on && li.classList.contains("collapsed");
  if (li.classList.contains("filter-open") === want) return;
  li.classList.toggle("filter-open", want);
  if (want) li.setAttribute("aria-expanded", "true"); else syncExpanded(li);
}
/* Cerrar a mano lo que solo el filtro tenía abierto: no cambia nada guardado
   y el filtro respeta ese cierre hasta que se quita. */
function closeFilterOpen(li) { setFilterOpen(li, false); filterClosed.add(li); }

/* Aplica `on` a las demás casillas de la selección múltiple cuando se pulsa
   la de una de ellas. Recorre los nodos de nivel superior de la selección (lo
   que cuelga de otra carpeta seleccionada ya lo cubre su cascada, igual que
   en el Espacio) y a cada uno le pone el estado y le dispara `change`, así se
   reutiliza TAL CUAL todo lo que ya hace una casilla (cascada de carpetas,
   visibilidad, guardado, estado de los ancestros). `|| c.indeterminate`: una
   carpeta a medias cuyo `checked` ya vale `on` sigue necesitando la cascada.
   El indicador evita que cada `change` disparado aquí vuelva a propagar.  */
let propagatingCheck = false;
function propagateCheck(origin, on) {
  propagatingCheck = true;
  try {
    for (const n of topLevelSelection()) {
      if (n === origin) continue;
      const c = nodeCheckbox(n);
      if (c && (c.checked !== on || c.indeterminate)) {
        c.checked = on;
        c.dispatchEvent(new Event("change"));
      }
    }
  } finally { propagatingCheck = false; }
}

/* Carpetas con filas Y registros pendientes (construidas a medias por el
   filtro). El filtro las completa al quitarse si están abiertas. Un Set de
   <li> a propósito: una carpeta borrada deja de estar conectada y se
   descarta al recorrerlo.                                               */
const partialFolders = new Set();

/* Construye SOLO lo que pide `only` de los registros pendientes de la carpeta
   (el resto sigue en li._pending, en su sitio) y recursa con el mismo
   criterio. Cuesta lo que las coincidencias, no lo que la carpeta: con 20 000
   capas y 38 coincidencias, 5 ms en vez de 6,9 s (performance.md). Sin
   registros pendientes, o sin nada que elegir, no hace nada.            */
async function materializeMatching(li, only) {
  if (li._pending && li._materializing) await li._materializing;
  if (!li._pending || li._materializing) return;
  const { chosen, rest } = splitPending(li._pending, only);
  if (!chosen.length) return;
  li._pending = rest.length ? rest : null;
  if (rest.length) partialFolders.add(li); else partialFolders.delete(li);
  return runMaterialize(li, chosen, only);
}

/* Lo común de las dos: las cuentas que dejan a una cascada en curso saber
   que el conjunto de nodos todavía se está moviendo (ver cascadeVisibility)
   se suman ANTES de arrancar, porque materializeRecords construye su primer
   lote de forma síncrona.                                               */
function runMaterialize(li, records, only) {
  materializingNow++;
  li._materializing = materializeRecords(records, nodeUl(li), only)
    .finally(() => { li._materializing = null; materializingNow--; materializeSeq++; });
  return li._materializing;
}

/* Flecha que colapsa/expande el nodo */
function makeCaret(li) {
  const caret = document.createElement("span");
  caret.className = "caret";
  caret.textContent = "\u25BE";
  caret.title = tr("Colapsar / desplegar");
  caret.addEventListener("click", () => {
    /* Abierta solo por el filtro: se cierra a la vista sin tocar lo guardado */
    if (li.classList.contains("filter-open")) { closeFilterOpen(li); return; }
    const collapsing = !li.classList.contains("collapsed");
    li.classList.toggle("collapsed");
    syncExpanded(li);
    scheduleSave();
    if (!collapsing) expandFolder(li); /* desplegar: construye el DOM diferido, por lotes (solo lo que coincide con el filtro puesto) */
  });
  return caret;
}

/* Row action buttons: sort/collapse (containers), layer styles (layers),
   rename, move up/down and delete */
/* `focusable`: lleva la lupa 🔍 aunque no tenga diálogo de propiedades
   (una cuadrícula de elevación se encuadra, pero no tiene estilos).  */
function makeActions(li, sortable, styleable, layer, focusable = styleable, { fixed = false, extra = [] } = {}) {
  const box = document.createElement("span");
  box.className = "actions";
  const btn = (glyph, title, cls, fn) => {
    const b = document.createElement("button");
    b.textContent = glyph;
    b.title = title;
    b.setAttribute("aria-label", title); /* botones solo con icono */
    if (cls) b.className = cls;
    b.addEventListener("click", e => { e.preventDefault(); fn(b); });
    box.appendChild(b);
  };
  if (sortable) {
    btn("\u2611", tr("Seleccionar todas las capas de esta carpeta"), "", () => selectFolderLayers(li));
    btn("\u2610", tr("Quitar la selecci\u00F3n (igual que Escape)"), "", () => clearSelection());
    btn("AZ", tr("Ordenar alfab\u00E9ticamente (alterna ascendente/descendente)"), "az",
        () => withUndo(tr("ordenar \u00AB{name}\u00BB", { name: li._name }), () => sortChildren(li)));
    btn("\u229F", tr("Colapsar esta carpeta y las interiores"), "", () => collapseDescendants(li));
  }
  /* Carpetas y también capas sueltas: un KML o un GeoJSON de UNA capa es
     un uso corriente (pasarla a QGIS). El menú pregunta el formato.     */
  if (sortable || layer) {
    btn("\uD83D\uDCBE", tr("Guardar a un archivo (KITE, KML o GeoJSON)"), "", b => openExportMenu(b, li));
  }
  if (sortable) btn("\u25A6", tr("Tabla de atributos de esta carpeta"), "", () => openAttrTable(li));
  if (focusable) {
    btn("\uD83D\uDD0D", tr("Centrar la vista aqu\u00ED y acercar (zoom {zoom})", { zoom: CFG.FOCUS_ZOOM }), "", () => {
      /* si el nodo forma parte de la selección, la lupa encuadra el CONJUNTO
         (como el × borra toda la selección y el 🎨 abre las propiedades de
         todas); fuera de ella, solo esta fila                              */
      const multi = selection.has(li) && selection.size > 1;
      focusOnNodes(multi ? topLevelSelection() : [li]);
    });
  }
  if (styleable) btn("\uD83C\uDFA8", tr("Editar propiedades"), "", () => openStyleDialog(li));
  /* A marker, a shape or a measurement always has a card, its basic one at
     least (basicInfoProps, 41-selection.js): decided here from `styleable` and
     the layer's geometry because styleKind cannot be asked yet (li._measure
     and friends are set after makeNode, and styleKind caches its answer).
     Elevation grids are not styleable; image overlays and COGs are neither
     markers nor paths. Any other marker still gets the button, hidden while
     it has no card (with the real lighting on it gets the sun times, and
     refreshInfoButtons shows or hides it without rebuilding the row). */
  const lk = layerKind(layer);
  li._basicInfo = styleable && (lk === "marker" || lk === "polygon");
  if (li._desc || li._hasInfo || li._basicInfo || layerProperties(layer) || lk === "marker") {
    btn("\u2139", tr("Ver informaci\u00F3n de la capa"), "info-btn", () => showLayerInfo(li));
    box.lastChild.hidden = !hasInfo(li, layer);
  }
  if (hasTrackTimes(layer)) {
    btn("\u23F1\uFE0E", tr("Recorrer en el tiempo (con varios tracks seleccionados, todos a la vez)"), "time-btn", () => toggleTrackTime(li));
    box.lastChild.setAttribute("aria-pressed", "false");
  }
  for (const x of extra) {
    btn(x.glyph, x.title, x.cls || "", x.fn);
    if (x.mode) box.lastChild.dataset.mode = x.mode; /* el estado del botón, nunca su texto (i18n.md) */
  }
  if (fixed) return box;
  btn("\u2191", tr("Subir"), "", () => {
    const prev = li.previousElementSibling;
    if (prev) { li.parentElement.insertBefore(li, prev); scheduleSave(); }
  });
  btn("\u2193", tr("Bajar"), "", () => {
    const next = li.nextElementSibling;
    if (next) { li.parentElement.insertBefore(next, li); scheduleSave(); }
  });
  btn("\u00D7", tr("Borrar"), "delete", () => {
    /* si el nodo forma parte de la selección, se borra toda la selección */
    const multi = selection.has(li) && selection.size > 1;
    deleteItemsFromUi(multi ? movableSelection() : [li], tr("borrar \u00AB{name}\u00BB", { name: li._name }), multi);
  });
  return box;
}

/* El borrado de la INTERFAZ, uno solo para el × de una fila y para el × del
   diálogo de propiedades (que borra SUS capas): deshacer, el cursor que no
   desaparece y la selección. `multi`: son varias (la selección entera) y se
   borran sin podar la selección uno a uno (`pruneSelection: false`, se
   vacía una vez al final: O(k), no O(k²)); si no, una sola.              */
function deleteItemsFromUi(items, label, multi) {
  pushUndo(label);
  if (multi) {
    const next = cursorAfterDelete(isRow(selCursor) ? selCursor : items[0], items);
    for (const s of items) deleteNode(s, { pruneSelection: false });
    clearSelection();
    if (next) selectNode(next, true);
  } else {
    /* El cursor no desaparece: se mueve a la fila que ocupe el hueco,
       como en cualquier gestor de archivos.                        */
    const next = cursorAfterDelete(items[0], items);
    deleteNode(items[0]);
    if (next) selectNode(next, true);
  }
}

/* Ordena alfabéticamente los hijos directos de una carpeta o archivo.
   Pulsaciones sucesivas alternan ascendente ↔ descendente. Solo hace
   falta materializar el nivel directo (ensureMaterialized), no la rama
   entera: ordenar no toca nietos.                                     */
async function sortChildren(li) {
  await ensureMaterialized(li);
  const ul = nodeUl(li);
  if (!ul) return;
  const dir = (li._sortAsc = li._sortAsc !== true) ? 1 : -1;
  [...ul.children]
    .filter(c => c._name !== undefined) /* ignora filas de mensaje */
    .sort((a, b) => dir * a._name.localeCompare(b._name, uiLang, { numeric: true, sensitivity: "base" }))
    .forEach(c => ul.appendChild(c));
  scheduleSave();
}

/* La geometría cacheada deja de valer: se recalculará al guardar */
const invalidateGeo = li => { if (li) li._geo = null; };

/* Rename a node from code: updates the label, the marker text and storage */
function setNodeName(li, name) {
  name = String(name).trim();
  if (!name || name === li._name) return;
  li._name = name;
  const label = li.querySelector(":scope > .node-row > label");
  if (label) { label.textContent = name; label.title = name; }
  const chk = li.querySelector(":scope > .node-row > input[type=checkbox]");
  if (chk) chk.setAttribute("aria-label", tr("Activar o desactivar «{name}»", { name }));
  if (li._onRename) li._onRename(name);
  if (li._mstyle) applyMarkerText(li); /* the marker text shows the name */
  /* Y la etiqueta permanente de un trazo, por lo mismo: enseña el
     nombre, así que renombrar tiene que repintarla.                  */
  if (li._style && li._style.textAlways) applyPolygonText(li);
  scheduleSave();
}

/* Renombrado en línea: la etiqueta se sustituye por un input */
function startRename(li) {
  if (li._fixed) return; /* el nombre de la capa de un servicio es el del servidor */
  const label = li.querySelector(":scope > .node-row > label");
  const input = document.createElement("input");
  input.type = "text";
  input.className = "rename-input";
  input.value = li._name;
  label.replaceWith(input);
  input.focus();
  input.select();
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") { input.value = li._name; input.blur(); }
  });
  input.addEventListener("blur", () => {
    const v = input.value.trim() || li._name;
    /* La etiqueta se devuelve TAL CUAL estaba: su texto no siempre es el
       nombre a secas —una medición muestra "Línea 1 — 1,20 km · 45,0°"—
       y reescribirlo con li._name borraba la medida. Se veía al dejar el
       nombre igual (o cancelar con Escape), porque entonces setNodeName
       sale antes de llamar a _onRename, que es quien la vuelve a pintar. */
    input.replaceWith(label);
    setNodeName(li, v);
  });
}

/* Borra un nodo: retira del visor todas las capas de su subárbol */
/* pruneSelection:false lo usan los borrados en lote (× con selección
   múltiple, Supr): purgar la MISMA selection una vez por nodo borrado
   es O(k²); como esos sitios borran la selección entera, basta
   limpiarla una sola vez con clearSelection() al final del lote.     */
/* Recorre registros pendientes quitando sus capas de rootGroup: una capa
   marcada dentro de una carpeta nunca desplegada sigue en el mapa (la
   visibilidad no depende del panel), así que borrar esa carpeta sin
   esto la dejaría huérfana ahí para siempre, inalcanzable ya desde
   ningún checkbox.                                                    */
function removeRecordsFromMap(records) {
  for (const rec of records) {
    /* Una capa perezosa que nunca se construyó no está en el mapa */
    if (recLayerPending(rec)) continue;
    /* Un contenedor con capa propia (un servicio ArcGIS) la quita también */
    if (rec.children && rec._layer) rootGroup.removeLayer(rec._layer);
    if (rec.children) { removeRecordsFromMap(rec.children); continue; }
    if (rec._layer) rootGroup.removeLayer(rec._layer);
    if (rec.t === "elevGrid") forgetElevGridGroup(rec._layer); /* el onDelete que habría tenido */
  }
}
/* Gemela recursiva del barrido anterior para lo YA materializado: cada
   <li> de la rama (incluida la raíz) más, si alguna carpeta de camino
   sigue pendiente, sus registros.                                     */
function removeSubtreeFromMap(li) {
  const chk = li.querySelector(":scope > .node-row > input[type=checkbox]");
  if (chk && chk._layer) rootGroup.removeLayer(chk._layer);
  /* deleteNode solo llama al onDelete de la raíz de la rama: una
     cuadrícula dentro de una carpeta borrada se olvida aquí.         */
  if (li._elevGrid && chk && chk._layer) forgetElevGridGroup(chk._layer);
  const ul = nodeUl(li);
  if (ul) for (const child of ul.children) removeSubtreeFromMap(child);
  if (li._pending) removeRecordsFromMap(li._pending);
}
function deleteNode(li, { pruneSelection = true } = {}) {
  if (pruneSelection) {
    for (const s of [...selection]) {
      if (s === li || li.contains(s)) selection.delete(s);
    }
  }
  /* Borrar directamente por el botón × de la fila no pasa por
     clearSelection/selectNode (pruneSelection quita del Set a mano, sin
     el punto único de setSelCursor), así que si el owner activo era este
     nodo —o colgaba de él— hay que retirarlo aparte: si no, sus
     manejadores (un polígono) quedarían huérfanos en el mapa.          */
  if (vertexOwner && (vertexOwner.li === li || li.contains(vertexOwner.li))) teardownVertexOwner();
  removeSubtreeFromMap(li);
  /* Se guarda el contenedor ANTES de quitarlo: después ya no tiene
     padre, y los hermanos que quedan pueden dejar a la carpeta entera
     o indeterminada.                                                 */
  const parentUl = li.parentElement;
  li.remove();
  refreshChecksFrom(parentUl);
  if (li._onDelete) li._onDelete();
  scheduleSave();
  if (rootUl && !rootUl.children.length) showEmptyMessage();
}

/* Resalta un nodo en la navegación desplegando sus ancestros */
function highlightNode(li) {
  for (let p = li.parentElement; p && p !== treeEl; p = p.parentElement) {
    if (p.tagName === "LI") p.classList.remove("collapsed");
  }
  clearSelection();
  selectNode(li, true);
  nodeRow(li).scrollIntoView({ block: "nearest" });
}

/* ---------- Reordenación arrastrando dentro de la navegación ----------
   Arrastrar una fila sobre otra la coloca antes/después según la mitad
   de la fila; sobre el centro de una carpeta/archivo, la mete dentro.

   NO se usa el arrastre nativo de HTML5, y esa es la decisión
   importante de esta sección. Una sesión de arrastre nativa es un
   BUCLE DE EVENTOS ANIDADO del navegador: mientras dura, la página no
   recibe temporizadores, ni fotogramas, ni entrada. Medido en la
   sesión del usuario con el vigilante de la rama `debug`: bloqueos de
   27 s y 33 s con `durante: {}` —ni una función del visor ni de
   Leaflet—, la memoria plana (236 → 236 MB, tampoco recolección) y un
   hueco de fotogramas de 119 s; la firma en el registro de pulsaciones
   era siempre la misma, un `pointerdown` sobre una fila SIN su `click`.
   O sea: la aplicación parecía muerta sin ejecutar una línea de código
   propio.

   Y el disparador no se puede evitar acotando el asa. Se intentó dos
   veces: primero prohibiendo empezar sobre el caret, la casilla y los
   botones; luego exigiendo mantener pulsado. Un clic normal lleva unos
   píxeles de temblor —que es lo que el navegador toma por principio de
   arrastre— y basta con apretar, pensar un segundo y mover para volver
   a abrir la sesión. La única solución robusta es no usarla.

   Con eventos de puntero no hay bucle anidado, el arrastre se puede
   cancelar con Escape y el coste en escuchas BAJA: una por fila en vez
   de cinco, más dos globales para todo el árbol.                     */

/* Lo que NO es asa: controles que se PULSAN, no se arrastran */
const DRAG_NOT_HANDLE = ".caret, input, button, .actions";
/* CFG.DRAG_THRESHOLD_PX: the pixels to travel for this to be a drag and
   not a shaky click. Below it, the gesture is still a click.        */

let dragPress = null;   /* pulsación en curso que podría ser arrastre */
let dropTarget = null;  /* { row, li, zone } bajo el puntero ahora */

function wireDrag(li, row) {
  row.addEventListener("pointerdown", e => {
    if (e.button !== 0 || (e.target.closest && e.target.closest(DRAG_NOT_HANDLE))) return;
    dragPress = { x: e.clientX, y: e.clientY, li, id: e.pointerId };
  });
}

/* Cancela el arrastre en curso sin mover nada */
function cancelTreeDrag() {
  dragPress = null;
  dropTarget = null;
  dragLi = null;
  dragItems = null;
  treeEl.classList.remove("dragging");
  clearDropMarks();
}

/* Las dos escuchas globales del arrastre: una sola pareja para todo el
   árbol, en vez de repetirlas por fila.                              */
document.addEventListener("pointermove", e => {
  if (!dragPress) return;
  if (!dragItems) {
    if (Math.hypot(e.clientX - dragPress.x, e.clientY - dragPress.y) < CFG.DRAG_THRESHOLD_PX) return;
    /* Arrastrar un nodo seleccionado arrastra toda la selección;
       arrastrar uno no seleccionado la descarta y lo lleva solo.    */
    if (selection.has(dragPress.li)) dragItems = movableSelection();
    else { clearSelection(); dragItems = [dragPress.li]; }
    dragLi = dragPress.li;
    treeEl.classList.add("dragging");
    /* Capturar el puntero es lo que mantiene vivo el gesto aunque el
       cursor salga del árbol o de la ventana: sin esto, soltar fuera
       no traería ningún `pointerup` y el arrastre se quedaría colgado
       —que es justo el estado en el que el arrastre nativo dejaba
       `dragItems` puesto para siempre—.                             */
    try { treeEl.setPointerCapture(dragPress.id); } catch { /* sin captura, se sigue igual */ }
  }
  /* El destino se resuelve por geometría, no por el objetivo del
     evento: con el puntero capturado, todos los eventos apuntan al
     árbol y `e.target` ya no dice nada de dónde está el cursor.    */
  const bajo = document.elementFromPoint(e.clientX, e.clientY);
  const destRow = bajo && bajo.closest ? bajo.closest(".node-row") : null;
  const destLi = destRow && destRow.closest("li[role=treeitem]");
  if (destRow && destLi && validDrop(destLi)) {
    const zone = dropZone(destRow, destLi, e.clientY);
    dropTarget = { row: destRow, li: destLi, zone };
    markDrop(destRow, zone);
  } else {
    dropTarget = null;
    clearDropMarks();
  }
  e.preventDefault(); /* sin esto el gesto selecciona texto por el camino */
});

document.addEventListener("pointerup", async e => {
  const press = dragPress;
  const destino = dropTarget;
  const items = dragItems;
  dragPress = null;
  dropTarget = null;
  if (!press || !items) { cancelTreeDrag(); return; }
  try { treeEl.releasePointerCapture(press.id); } catch { /* ya liberado */ }
  treeEl.classList.remove("dragging");
  clearDropMarks();
  dragLi = null;
  dragItems = null;
  if (!destino) return;   /* soltado fuera de cualquier fila válida */

  pushUndo(tr("mover nodos"));
  /* Los contenedores de ORIGEN, antes de tocar nada: en cuanto los
     nodos se mueven ya cuelgan del destino y no queda desde dónde
     recalcular la rama que los pierde. Un Set porque una selección
     múltiple suele salir toda de la misma carpeta.                  */
  const origins = new Set(items.map(item => item.parentElement));
  const { li, zone } = destino;
  if (zone === "drop-into") {
    /* Si la carpeta destino sigue pendiente, materializarla primero:
       soltar directamente en su <ul> (vacío a propósito) dejaría su
       contenido real escondido para siempre detrás de lo soltado, sin
       que quitar la clase "collapsed" lo trajera de vuelta.          */
    await ensureMaterialized(li);
    const ul = nodeUl(li);
    for (const item of items) ul.appendChild(item);
    li.classList.remove("collapsed");
  } else {
    /* insertar todos manteniendo su orden relativo */
    const ref = zone === "drop-before" ? li : li.nextSibling;
    for (const item of items) li.parentElement.insertBefore(item, ref);
  }
  /* Mover cambia el CONJUNTO de hijos en los DOS extremos, que es el
     otro disparador de la casilla de tres estados: la carpeta que
     pierde nodos puede quedarse apagada o entera, y la que los recibe
     pasar a indeterminada. No se crea ni se borra ningún nodo, solo
     cambian de sitio, así que si no se hace aquí no lo hace nadie.  */
  const destUl = zone === "drop-into" ? nodeUl(li) : li.parentElement;
  for (const ul of origins) if (ul !== destUl) refreshChecksFrom(ul);
  refreshChecksFrom(destUl);
  scheduleSave();
});

/* No se puede soltar un nodo dentro de sí mismo ni de su propia rama */
function validDrop(li) {
  /* Ni dentro de un servicio ArcGIS ni entre sus capas: su contenido es el del servidor */
  if (li._fixed) return false;
  return dragItems && dragItems.every(item => item !== li && !item.contains(li));
}

document.addEventListener("pointercancel", () => cancelTreeDrag());
/* Escape cancela el arrastre, que con el nativo no era posible */
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && dragItems) { e.stopPropagation(); cancelTreeDrag(); }
}, true);

function dropZone(row, li, clientY) {
  const r = row.getBoundingClientRect();
  const y = clientY - r.top;
  /* Franjas en PÍXELES: con un porcentaje, en filas de 24 px el borde
     útil quedaba en 4 px y era imposible acertar. Seis píxeles arriba y
     abajo reordenan; el resto de una carpeta mete dentro.            */
  const edge = Math.min(6, r.height / 3);
  if (y < edge) return "drop-before";
  if (y > r.height - edge) return "drop-after";
  return nodeUl(li) && !li._arcgis ? "drop-into" : (y < r.height / 2 ? "drop-before" : "drop-after");
}
/* La marca de destino la lleva UNA fila cada vez. Barrer el árbol entero
   en cada `dragover` —que se dispara decenas de veces por segundo—
   hacía que arrastrar fuera a tirones en árboles grandes.            */
let dropMarked = null;
function clearDropMarks() {
  if (!dropMarked) return;
  dropMarked.classList.remove("drop-before", "drop-after", "drop-into");
  dropMarked = null;
}
function markDrop(row, zone) {
  if (dropMarked === row && row.classList.contains(zone)) return;
  clearDropMarks();
  row.classList.add(zone);
  dropMarked = row;
}

/* ================= Construcción del árbol desde KML / GeoJSON =================
   Los constructores son asíncronos: con archivos grandes procesan las capas
   por lotes, cediendo el hilo entre lote y lote (la interfaz no se congela)
   y notificando el avance a la barra de progreso vía `prog`.                */

/* Cede el hilo y deja que el navegador pinte un frame */
const yieldFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
/* Cuenta un elemento más de `prog` y cede el hilo (y repinta la barra) si
   lleva más de YIELD_BUDGET_MS desde la última vez.                    */
async function yieldIfDue(prog) {
  prog.done++;
  const now = performance.now();
  if (prog.last === undefined) prog.last = now;
  if (now - prog.last < YIELD_BUDGET_MS) return;
  prog.update(prog.done);
  await yieldFrame();
  prog.last = performance.now();
}

const PROGRESS_BATCH = 150; /* capas construidas entre cesiones del hilo */
/* Las funciones que CONSTRUYEN registros (buildKmlRecords,
   buildRecordsFromStorage) ceden por TIEMPO y no por recuento: 150
   placemarks pueden ser desde 10 ms hasta 1,5 s (un KML real tenía
   placemarks de 21 000 vértices), y cada cesión cuesta un fotograma
   entero (`yieldFrame`, ~17 ms): 418 cesiones fijas eran 6,5 s de pura
   espera en 62 000 placemarks. Medido con KML de 309 MB.            */
const YIELD_BUDGET_MS = 50;
const CASCADE_BATCH = 300; /* casillas conmutadas entre cesiones del hilo en
                               una cascada de visibilidad: cada iteración es
                               más barata que construir una fila (solo un
                               addLayer/removeLayer), de ahí un lote mayor
                               que PROGRESS_BATCH en vez de reutilizarla    */

/* ---------- Informe de importación ----------
   Errors are isolated per entity: a broken placemark or feature is
   skipped, counted and described, and the rest of the file still loads.
   At the end the user gets a summary instead of a silent half-import.  */
const MAX_REPORT_DETAIL = 3; /* distinct causes quoted in the summary */
const ICON_HREFS_SHOWN = 5;  /* KML icon addresses quoted in the notice */

function makeImportReport(fileName) {
  return {
    file: fileName,
    loaded: 0,
    skipped: 0,
    causes: new Map(),
    kinds: new Set(),
    notes: [],
    seaFloor: 0, /* KML polygons with their altitude above the sea floor (one notice) */
    badTrackPoints: 0, /* points of a <gx:Track> left out (one notice) */
    untimedTrackPoints: 0, /* points with no hour in a <gx:Track> that has others (one notice) */
    iconHrefs: new Set(), /* <IconStyle> images with no equivalent (one notice per file) */
    /* Una entidad que no ha entrado */
    warn(why) {
      this.skipped++;
      this.causes.set(why, (this.causes.get(why) || 0) + 1);
    },
    /* Una advertencia que no cuesta ningún elemento (compatibilidad) */
    note(txt) { this.notes.push(txt); },
    /* Hay algo que el usuario debe leer antes de que el aviso se vaya */
    get hasIssues() { return this.skipped > 0 || this.notes.length > 0; },
    /* Human summary: what came in, what did not and why */
    summary() {
      const top = [...this.causes.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_REPORT_DETAIL)
        .map(([why, n]) => `${why} (\u00D7${n})`);
      const parts = [tr("\u00AB{file}\u00BB: {loaded} elemento(s) cargado(s)", { file: this.file, loaded: this.loaded })];
      if (this.kinds.size) parts.push(tr("tipos: {kinds}", { kinds: [...this.kinds].join(", ") }));
      if (this.skipped) parts.push(tr("{skipped} omitido(s)", { skipped: this.skipped }));
      if (top.length) parts.push(tr("causas: {causes}", { causes: top.join(", ") }));
      if (this.causes.size > MAX_REPORT_DETAIL) {
        parts.push(tr("y {n} causa(s) m\u00E1s", { n: this.causes.size - MAX_REPORT_DETAIL }));
      }
      for (const n of this.notes) parts.push(n);
      return parts.join("; ") + ".";
    }
  };
}

/* Recorre Document/Folder y devuelve REGISTROS (la misma forma que
   serializeNode produce), nunca filas del panel: construir la capa
   Leaflet de cada Placemark/GroundOverlay y decidir su alta en
   rootGroup es trabajo independiente de si esa fila llega a existir en
   el DOM del panel — ver materializeRecords, que es quien decide cuánto
   materializar y cuándo (todo de una carpeta abierta, solo el registro
   `_pending` de una colapsada). Un registro de carpeta lleva su propio
   `checked` calculado aquí mismo, bottom-up (marcada solo si algún
   descendiente lo está): sustituye al antiguo recorrido posterior
   `syncSubtree`, que necesitaba DOM real para funcionar y ya no lo hay
   disponible para una carpeta que empieza colapsada.                   */
async function buildKmlRecords(el, styleIndex, inheritedVisible, prog, report, zip = null) {
  const out = [];
  for (const child of el.children) {
    /* El prefijo es irrelevante: <kml:Folder> también es un Folder */
    const tag = bareName(child);
    if (tag === "Folder" || tag === "Document") {
      const visible = inheritedVisible && ownVisibility(child);
      /* <open>: solo desplegada si es 1 (0 o ausente → colapsada) */
      const collapsed = directChildText(child, "open") !== "1";
      const children = await buildKmlRecords(child, styleIndex, visible, prog, report, zip);
      out.push({ t: "folder", name: text(child, "name") || tr("Carpeta"),
                 checked: children.some(c => c.checked), collapsed, children });
    } else if (tag === "Placemark") {
      const name = text(child, "name") || "Placemark";
      try {
        const style = placemarkStyle(child, styleIndex);
        const visible = inheritedVisible && ownVisibility(child);
        const els = placemarkGeomEls(child);
        /* Marker look from IconStyle/LabelStyle (points only; never lazy) */
        const mstyle = els.pointEls.length
          ? kmlMarkerToMstyle(placemarkMarkerStyle(child, styleIndex), report && report.iconHrefs) : null;
        /* La ficha del placemark suele traer una tabla con los datos
           reales del elemento; se guarda para poder consultarla       */
        const desc = text(child, "description") || null;
        let rec;
        if (!visible && !els.pointEls.length && (els.polygonEls.length || els.lineEls.length || els.trackEls.length)) {
          /* Apagado y sin marcadores: solo su GeoJSON, que es lo que se
             guarda. La capa Leaflet (millones de LatLng en un KML grande)
             se construye si alguien la enciende: ver defineLazyLayer.   */
          const { geo, reported } = buildPlacemarkGeo(child, style, report, els);
          if (!geo) {
            if (!reported && report) report.warn(tr("\u00AB{name}\u00BB sin geometr\u00EDa utilizable", { name }));
            continue;
          }
          rec = { t: "layer", name, checked: false, style, desc, geo };
          defineLazyLayer(rec, () => buildRecordLayer(rec));
          if (report) { report.loaded++; report.kinds.add("polygon"); }
        } else {
          const { group: layer, reported } = buildPlacemarkLayer(child, style, report, els);
          if (!layer) {
            /* Ya se cont\u00F3 arriba con una causa concreta (p. ej. "punto sin
               coordenadas v\u00E1lidas"); solo hace falta este gen\u00E9rico cuando
               el placemark no ten\u00EDa ninguna geometr\u00EDa que intentar.      */
            if (!reported && report) report.warn(tr("\u00AB{name}\u00BB sin geometr\u00EDa utilizable", { name }));
            continue;
          }
          if (visible) layer.addTo(rootGroup);
          rec = { t: "layer", name, checked: visible, style, desc, _layer: layer };
          /* On the raw layer too: a marker in a folder that is never expanded
             can be switched on without its row ever being built. */
          if (mstyle) { rec.mstyle = mstyle; styleRawMarker(layer, mstyle, name); }
          wirePendingLayerEvents(rec);
          if (report) { report.loaded++; report.kinds.add(layerKind(layer) || "?"); }
        }
        out.push(rec);
      } catch (err) {
        /* One bad entity must never abort the whole import */
        if (report) report.warn(`\u00AB${name}\u00BB: ${err.message}`);
      }
      if (prog) await yieldIfDue(prog);
    } else if (tag === "GroundOverlay") {
      const name = text(child, "name") || tr("Ortofoto");
      try {
        const overlay = await buildGroundOverlay(child, zip, report, name);
        if (overlay) {
          const visible = inheritedVisible && ownVisibility(child);
          if (visible) overlay.layer.addTo(rootGroup);
          out.push({ t: "imageOverlay", name, checked: visible,
                     box: overlay.box, dataUrl: overlay.dataUrl, opacity: 1, _layer: overlay.layer });
          if (report) { report.loaded++; report.kinds.add("imageOverlay"); }
        }
      } catch (err) {
        /* One bad entity must never abort the whole import */
        if (report) report.warn(`«${name}»: ${err.message}`);
      }
      if (prog) await yieldIfDue(prog);
    } else if (tag === "ScreenOverlay") {
      /* An image fixed to the viewer (a legend): see 64-screen-overlay.js */
      const name = text(child, "name") || tr("Leyenda");
      try {
        const overlay = await buildScreenOverlay(child, zip, report, name);
        if (overlay) {
          const visible = inheritedVisible && ownVisibility(child);
          if (visible) overlay.layer.addTo(rootGroup);
          out.push({ t: "screenOverlay", name, checked: visible, dataUrl: overlay.dataUrl,
                     opacity: 1, screen: overlay.screen, _layer: overlay.layer });
          if (report) { report.loaded++; report.kinds.add("screenOverlay"); }
        }
      } catch (err) {
        /* One bad entity must never abort the whole import */
        if (report) report.warn(`«${name}»: ${err.message}`);
      }
      if (prog) await yieldIfDue(prog);
    }
  }
  return out;
}

/* Estilo simplestyle-spec (mapbox) para features GeoJSON */
function geojsonStyle(props) {
  const style = { color: "#3388ff", weight: 2, fillOpacity: 0.35 };
  if (props["stroke"]) style.color = props["stroke"];
  if (props["stroke-width"] != null) {
    style.weight = Number(props["stroke-width"]);
    /* Ancho 0: un lineWidth de canvas a 0 sigue dibujando (la especificación
       ignora el valor y conserva el anterior), así que hace falta
       stroke:false, igual que con un <width>0</width> de KML. */
    if (style.weight === 0) style.stroke = false;
  }
  /* Su opacidad se ignora (el contorno es siempre 100% opaco), pero 0 es
     la señal de "sin contorno", igual que <outline>0</outline> en KML. */
  if (Number(props["stroke-opacity"]) === 0) style.stroke = false;
  if (props["fill"]) style.fillColor = props["fill"];
  if (props["fill-opacity"] != null) {
    style.fillOpacity = Number(props["fill-opacity"]);
    if (style.fillOpacity === 0) style.fill = false;
  }
  return style;
}

