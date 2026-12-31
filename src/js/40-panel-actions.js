/* ================= Acciones del panel de navegación ================= */

/* ---------- Búsqueda entre capas y carpetas ----------
   Parcial (dentro de las palabras) y sin distinguir mayúsculas ni tildes.
   Teclear FILTRA el árbol (45-tree-filter.js: solo se ve lo que coincide, y
   las carpetas sin desplegar se cuentan sin construirse); Intro, Mayús+Intro
   y las flechas ↑ ↓ saltan de una coincidencia a otra, y highlightNode
   despliega las carpetas necesarias.                                    */
const searchBox = document.getElementById("search-box");
const searchCount = document.getElementById("search-count");
const searchClear = document.getElementById("search-clear");
let searchIdx = -1;

/* Texto comparable: sin tildes ni mayúsculas. «Parcela» encuentra «parcéla»
   y «PARC». La clave de una fila o de un registro se calcula una vez y se
   guarda junto al nombre con el que se calculó (si se renombra, se rehace):
   buscar en 60 000 registros no puede normalizar 60 000 cadenas por tecla. */
const normSearch = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function rowKey(li) {
  const n = li._name;
  return li._nk && li._nk.s === n ? li._nk.k : (li._nk = { s: n, k: normSearch(n) }).k;
}
const recKeys = new WeakMap(); /* aparte, no un campo del registro: los registros son datos y no se les mezcla nada propio */
function recKey(rec) {
  const n = rec.name;
  let e = recKeys.get(rec);
  if (!e || e.s !== n) recKeys.set(rec, e = { s: n, k: normSearch(n) });
  return e.k;
}

/* Several words, matched along the path. The typed text splits into words
   (normalized, no repeats, at most SEARCH_MAX_TOKENS: one bit each in a mask).
   A node's mask says which words ITS OWN name holds; a node matches when it
   holds at least one and, together with its ancestors' names, all of them:
   «madrid parcela» finds «Parcela 3» inside the folder «Madrid». With one
   word this is the plain «the name contains it» of always.                 */
const SEARCH_MAX_TOKENS = 8;
function searchTokens(raw) {
  const out = [];
  for (const w of normSearch(raw).split(/\s+/)) if (w && !out.includes(w)) out.push(w);
  return out.slice(0, SEARCH_MAX_TOKENS);
}
function tokenMask(key, tokens) {
  let m = 0;
  for (let i = 0; i < tokens.length; i++) if (key.includes(tokens[i])) m |= 1 << i;
  return m;
}
const tokensAll = tokens => (1 << tokens.length) - 1;
const maskMatches = (self, inh, all) => self !== 0 && (self | inh) === all;

/* Where each word falls in a name as the user wrote it, as merged
   [start, end) ranges over the ORIGINAL string (the match runs on the
   normalized one: «Cañada» for «cana» must mark «Caña»). Each original
   character is normalized on its own, which keeps the two indexes aligned
   (accents drop out, a character may become none or several).             */
function highlightRanges(name, tokens) {
  let norm = "";
  const starts = [], ends = [];
  for (let i = 0; i < name.length;) {
    const cp = name.codePointAt(i);
    const len = cp > 0xffff ? 2 : 1;
    const piece = normSearch(name.slice(i, i + len));
    for (let k = 0; k < piece.length; k++) { starts.push(i); ends.push(i + len); }
    norm += piece;
    i += len;
  }
  const found = [];
  for (const t of tokens) {
    if (!t) continue;
    for (let at = norm.indexOf(t); at !== -1; at = norm.indexOf(t, at + 1)) {
      found.push([starts[at], ends[at + t.length - 1]]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const r of found) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push(r);
  }
  return out;
}

/* Recorre TODO el árbol -- filas ya materializadas MÁS registros dentro
   de carpetas pendientes (li._pending), sin materializar nada todavía --
   devolviendo lo que cumpla `matchLi`/`matchRec`. Cada coincidencia
   pendiente lleva su "chain", la secuencia de registros ancestros hasta
   llegar a ella, que resolveMatch recorre materializando un nivel cada
   vez, solo cuando de verdad hace falta alcanzarla. Generaliza lo que
   antes era solo el buscador del panel (por nombre): resolver desde qué
   fila real corresponde una capa concreta (por identidad) o encontrar
   una capa de un tipo dado que ya esté en rootGroup son el MISMO
   recorrido con un predicado distinto — ver resolveRecordLi y
   resolveLayerLi.                                                     */
function findMatches(matchLi, matchRec, mask = null) {
  const out = [];
  /* `mask` ({ li, rec }: a node's own word mask) makes the walk carry the OR
     of the ancestors' masks and hand it to the predicates as `inh`: it is
     what lets a name match through the folders above it (searchTokens). The
     other callers pass none and the predicates ignore the argument. */
  const maskLi = mask ? mask.li : null;
  const maskRec = mask ? mask.rec : null;
  /* `path` es UNA pila compartida: solo se copia al encontrar algo (antes se
     copiaba la cadena entera por cada registro, 29 ms con una letra). */
  const scanRecords = (records, startLi, path, inh) => {
    for (const rec of records) {
      path.push(rec);
      if (matchRec(rec, inh)) out.push({ startLi, chain: path.slice() });
      if (rec.children) scanRecords(rec.children, startLi, path, maskRec ? inh | maskRec(rec) : 0);
      path.pop();
    }
  };
  const scanLi = (li, inh) => {
    if (matchLi(li, inh)) out.push({ li });
    const down = maskLi && li._name !== undefined ? inh | maskLi(li) : inh;
    if (li._pending) scanRecords(li._pending, li, [], down);
    const ul = nodeUl(li);
    if (ul) for (const child of ul.children) scanLi(child, down);
  };
  if (rootUl) for (const li of rootUl.children) scanLi(li, 0);
  return out;
}
function searchMatches() {
  const tokens = searchTokens(searchBox.value.trim());
  if (!tokens.length) return [];
  const all = tokensAll(tokens);
  const liMask = li => (li._name === undefined ? 0 : tokenMask(rowKey(li), tokens));
  const recMask = rec => tokenMask(recKey(rec), tokens);
  return findMatches(
    (li, inh) => maskMatches(liMask(li), inh, all),
    (rec, inh) => maskMatches(recMask(rec), inh, all),
    { li: liMask, rec: recMask }
  );
}
/* Materializa la cadena de una coincidencia pendiente hasta obtener su
   <li> real. `startLi`, el ancestro real más cercano cuyo _pending
   contiene el primer eslabón, viaja aparte porque el propio chain solo
   tiene registros (sin referencia a él). ensureMaterialized en un nodo
   ya materializado es un no-op, así que recorrer el chain entero
   llamándolo en cada paso es seguro aunque varios eslabones ya
   estuvieran abiertos (se cascadearon solos en la misma pasada).      */
async function resolveMatch(match, partial = false) {
  if (match.li) return match.li;
  let li = match.startLi;
  for (const rec of match.chain) {
    /* `partial` (saltar entre coincidencias con el filtro puesto): cada
       eslabón de la cadena coincide o contiene una coincidencia, así que
       basta construir lo que el filtro quiere de cada nivel y no la
       carpeta entera (6,9 s con 20 000 capas). Sin filtro, todo, como siempre. */
    const parent = li;
    await (partial && treeFilterWanted ? materializeMatching(parent, treeFilterWanted) : ensureMaterialized(parent));
    li = rec._li;
    /* The filter's flags can be older than the typed text (the pause before
       filtering has not run yet): a link it does not know is built whole. */
    if (!li && partial) { await ensureMaterialized(parent); li = rec._li; }
    if (!li) return null; /* defensivo: no debería ocurrir */
  }
  return li;
}

/* Resuelve un registro de capa concreto a su <li> real, materializando
   la cadena de carpetas ancestras si hace falta. Es lo que necesita
   clicar/pasar el ratón sobre una capa en el mapa cuando su fila
   todavía es pendiente: buscar por IDENTIDAD del registro en vez de por
   nombre es el mismo findMatches que ya usa searchMatches.             */
async function resolveRecordLi(rec) {
  if (rec._li) return rec._li; /* ya materializada: sin recorrer nada */
  const matches = findMatches(() => false, r => r === rec);
  return matches.length ? resolveMatch(matches[0]) : null; /* defensivo: no debería ocurrir */
}

/* La capa de Leaflet que un registro pendiente tiene en el mapa: la de
   una capa, ortofoto o cuadrícula (`_layer`) o el grupo de una medición
   (`_m.group`). Null si el tipo no tiene (nada que acertar con el clic). */
const recMapLayer = rec => recLayerPending(rec) ? null : (rec._layer || (rec._m && rec._m.group) || null);

/* El <li> de una CAPA de Leaflet, materializando la cadena de carpetas
   ancestras si todavía es un registro pendiente (lo que cuesta construir
   las filas de la carpeta, como al pasar el ratón por una capa pendiente
   o buscarla). Null si ningún registro ni fila la reclama: una capa que
   no es del árbol.                                                    */
async function resolveLayerLi(layer) {
  if (layer._li) return layer._li;
  const found = findMatches(() => false, rec => recMapLayer(rec) === layer);
  return found.length ? resolveMatch(found[0]) : null;
}

/* Engancha clic/hover en el momento de construir una capa "layer"
   (buildKmlRecords/buildGeoJsonRecords/buildRecordsFromStorage), antes
   de que tenga fila real: resolveRecordLi materializa lo necesario la
   primera vez que se disparan. Los handlers de espera se guardan en
   rec._pendingHandlers para que materializeRecords los retire en
   cuanto engancha los definitivos (ver su rama "layer") — si no, la
   capa se quedaría con dos listeners para siempre y un clic resaltaría
   el nodo dos veces.                                                  */
function wirePendingLayerEvents(rec) {
  const onClick = async () => {
    if (clickPicksPoint()) return; /* that click fixes a vertex or a centre, it doesn't highlight the layer */
    const li = await resolveRecordLi(rec); if (li) highlightNode(li);
  };
  const onHover = async () => { const li = await resolveRecordLi(rec); if (li) showLayerInfo(li, { focus: false }); };
  /* Doesn't need resolveRecordLi: only acts on whatever is already open. Its
     OWN function, not scheduleLayerInfoHide itself: makeNode registers that
     very function when the row is built, Leaflet ignores a listener that is
     already there, and the `off` of this one in materializeRecords then took
     the only copy away. Every layer that came out of a never-expanded folder
     lost its mouseout, so the card never heard the pointer leave it. */
  const onLeave = () => scheduleLayerInfoHide();
  rec._layer.on("click", onClick).on("mouseover", onHover).on("mouseout", onLeave);
  rec._pendingHandlers = { onClick, onHover, onLeave };
}
function updateSearchCount(total) {
  searchCount.textContent = !searchBox.value.trim() ? ""
    : searchIdx >= 0 ? `${searchIdx + 1}/${total}` : String(total);
}
async function gotoMatch(dir) {
  const matches = searchMatches(); /* recalculado: el árbol puede cambiar */
  if (!matches.length) { searchIdx = -1; updateSearchCount(0); return; }
  /* con el índice sin estrenar, "anterior" debe caer en la última ocurrencia */
  if (searchIdx === -1 && dir === -1) searchIdx = 0;
  searchIdx = ((searchIdx + dir) % matches.length + matches.length) % matches.length;
  const li = await resolveMatch(matches[searchIdx], true);
  if (li) highlightNode(li);
  updateSearchCount(matches.length);
}
/* Filtra en vivo mientras se teclea: con pausa (SEARCH_DEBOUNCE_MS, no se
   recorre el árbol en cada tecla) y solo a partir de SEARCH_MIN_CHARS letras
   (una o dos coinciden con medio árbol y no enseñan nada). Con menos, se
   quita el filtro que hubiera: el árbol no se queda a medias con un término
   que ya no está escrito. Intro es una acción explícita y filtra con
   cualquier longitud; si el filtro ya corresponde a lo escrito, salta a la
   siguiente coincidencia (Mayús+Intro, a la anterior), como los botones ↑ ↓.
   Teclear NO salta, selecciona ni despliega nada por su cuenta: el árbol
   filtrado ya enseña lo que hay.                                         */
let searchTimer = null;

async function clearSearch() {
  clearTimeout(searchTimer);
  searchBox.value = "";
  searchIdx = -1;
  searchCount.textContent = "";
  syncSearchClear();
  await clearTreeFilter();
}
function syncSearchClear() {
  searchClear.hidden = !searchBox.value;
  searchBox.classList.toggle("filtering", !!treeFilter);
}
async function runLiveSearch() {
  const raw = searchBox.value.trim();
  searchIdx = -1;
  if (raw.length < CFG.SEARCH_MIN_CHARS) {
    searchCount.textContent = "";
    if (treeFilter) await clearTreeFilter();
    syncSearchClear();
    return;
  }
  await applyTreeFilter(raw);
  syncSearchClear();
}
searchBox.addEventListener("input", () => {
  syncSearchClear();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runLiveSearch, CFG.SEARCH_DEBOUNCE_MS);
});
searchBox.addEventListener("keydown", async e => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(searchTimer);
    const raw = searchBox.value.trim();
    if (!raw) { await clearSearch(); return; }
    if (!treeFilter || treeFilter.raw !== raw) { searchIdx = -1; await applyTreeFilter(raw); syncSearchClear(); }
    else gotoMatch(e.shiftKey ? -1 : 1);
  } else if (e.key === "Escape" && searchBox.value) {
    /* Con texto, Escape es «borrar la búsqueda» y no llega al Escape global
       (52-measure.js), que limpiaría la selección y la herramienta. Con el
       campo vacío sigue haciendo lo de siempre. */
    e.preventDefault();
    e.stopPropagation();
    await clearSearch();
  }
});
searchClear.addEventListener("click", async () => { await clearSearch(); searchBox.focus(); });
document.getElementById("search-next").addEventListener("click", () => gotoMatch(1));
document.getElementById("search-prev").addEventListener("click", () => gotoMatch(-1));

/* ---------- Búsqueda de lugares (Nominatim) ----------
   Geocoding against the public Nominatim service. Its usage policy caps
   automated traffic at about one request per second, so the search only
   fires on Enter or on the button — never on every keystroke — and asks
   for at most five results. Picking one drops a marker with the default
   marker style at the returned coordinates.                            */
const PLACE_LIMIT = 5;
const PLACES_SECTION = tr("Lugares");
const placeBox = document.getElementById("place-box");
const placeResults = document.getElementById("place-results");
const placeStatus = document.getElementById("place-status");
const placeList = document.getElementById("place-list");
let placeSeq = 0; /* discards responses of superseded searches */

/* Top-level section holding user-created nodes (searched places, pins).
   Reused across restores: the tree comes back from storage as plain file
   nodes, so the section is located by name instead of by reference.    */
/* Siguiente nombre libre de una familia autonumerada ("Línea 3").
   Se deduce de los nombres que YA hay en el árbol, no de un contador en
   memoria: una línea o un polígono dibujados se restauran por el camino
   genérico t:"layer", que no sabe que los creó esta herramienta, así
   que un contador se reiniciaría en cada recarga y volvería a repetir
   "Línea 1" — justo lo que esto debe evitar. Las mediciones sí podían
   llevar contador porque tienen su propio tipo de registro y lo
   resincronizaban al restaurar; ahora comparten este mecanismo para que
   una medición y una línea dibujada tampoco puedan llamarse igual.
   Se barre el árbol entero, no solo la sección de destino, porque los
   nodos se pueden mover a cualquier carpeta. Cuesta lo que una búsqueda
   del panel y solo ocurre al crear una forma, nunca en un bucle.
   Cuenta también los registros PENDIENTES (li._pending) de las carpetas
   nunca desplegadas: esos nodos existen aunque no tengan fila.
   Admite un sufijo « — …» tras el número: las capas de elevación lo
   llevan («Elevación 3 — MDT25 + MDS (IGN)», ver elevNodeName), y sin
   contarlas la siguiente volvería a ser la 1.                        */
function nextNumberedName(base) {
  const re = new RegExp(`^${base} (\\d+)(?: — .*)?$`);
  let max = 0;
  const consider = name => {
    const m = re.exec(name == null ? "" : String(name));
    if (m && Number(m[1]) > max) max = Number(m[1]);
  };
  const walkRecords = recs => {
    for (const r of recs) {
      consider(r.name);
      if (r.children) walkRecords(r.children);
    }
  };
  for (const li of treeEl.querySelectorAll("li")) {
    consider(li._name);
    if (li._pending) walkRecords(li._pending);
  }
  return `${base} ${max + 1}`;
}

function ensureNamedSection(name) {
  const ul = ensureRootUl();
  for (const li of ul.children) {
    if (li.classList.contains("file") && li._name === name) {
      /* Una sección guardada antes de que se marcaran (o de un árbol
         ajeno) la recibe aquí, la próxima vez que se usa; el cambio que
         la usa ya programa el guardado.                               */
      if (!li._appSection) { li._appSection = true; li.classList.add("app-section"); }
      return nodeUl(li);
    }
  }
  const li = makeNode({ name, isFile: true, appSection: true });
  ul.appendChild(li);
  return nodeUl(li);
}

function hidePlaceResults() {
  placeResults.hidden = true;
  placeList.innerHTML = "";
  placeStatus.textContent = "";
}

let placeAbort = null; /* petición en vuelo, para poder cancelarla */

/* Traduce el fallo a algo accionable en vez de "error de red" */
function describeHttp(status) {
  if (status === 404) return tr("la dirección no existe (HTTP 404)");
  if (status === 401) return tr("hace falta autenticación (HTTP 401)");
  if (status === 429) return tr("el servicio ha limitado las consultas; espere unos segundos");
  if (status === 403) return tr("el servicio ha rechazado la consulta");
  if (status >= 500) return tr("el servicio no est\u00E1 disponible (HTTP {status})", { status });
  return tr("respuesta inesperada del servicio (HTTP {status})", { status });
}

async function searchPlaces(query) {
  const seq = ++placeSeq;
  /* Cancela la consulta anterior: sus resultados ya no interesan y la
     conexión debe liberarse, no quedarse en vuelo                    */
  if (placeAbort) placeAbort.abort();
  const ctrl = placeAbort = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), CFG.PLACE_TIMEOUT);

  placeResults.hidden = false;
  placeList.innerHTML = "";
  placeStatus.textContent = tr("Buscando\u2026");
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2"
    + `&limit=${PLACE_LIMIT}&q=${encodeURIComponent(query)}`;
  let results;
  try {
    const resp = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
    if (!resp.ok) throw new Error(describeHttp(resp.status));
    results = await resp.json();
    if (!Array.isArray(results)) throw new Error(tr("respuesta con un formato inesperado"));
  } catch (err) {
    if (seq !== placeSeq) return; /* cancelada por otra búsqueda: sin ruido */
    const why = err.name === "AbortError"
      ? tr("el servicio ha tardado m\u00E1s de {seconds} s en responder", { seconds: CFG.PLACE_TIMEOUT / 1000 })
      : err.message;
    placeStatus.textContent = tr("No se pudo consultar el servicio de b\u00FAsqueda.");
    navMessage(tr("Error al buscar el lugar: {reason}.", { reason: err instanceof TypeError ? netFailText(why) : why }));
    return;
  } finally {
    clearTimeout(timer);
    if (placeAbort === ctrl) placeAbort = null;
  }
  if (seq !== placeSeq) return; /* a newer search is already on screen */
  if (!results.length) {
    placeStatus.textContent = tr("Sin resultados para \u00AB{query}\u00BB.", { query });
    return;
  }
  placeStatus.textContent = tr("{length} resultado(s) \u2014 elija uno", { length: results.length });
  for (const r of results) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.textContent = r.display_name;
    b.title = r.display_name;
    b.addEventListener("click", () => addPlaceMarker(r));
    li.appendChild(b);
    placeList.appendChild(li);
  }
}

/* A marker in «Lugares» at the given point. `ensureMarkerDefaults` gives it
   the default style (Leaflet pin, #1b5e97), the same one imported markers
   get. Shared by a chosen search result and by typed coordinates.        */
function createPlaceMarker(name, lat, lon) {
  pushUndo(tr("añadir un lugar"));
  const layer = L.marker([lat, lon]).addTo(rootGroup);
  const li = makeNode({ name, layer, style: { color: DEFAULT_MARKER_STYLE.color } });
  ensureNamedSection(PLACES_SECTION).appendChild(li);
  refreshAncestorChecks(li);
  ensureMarkerDefaults(li);
  hidePlaceResults();
  placeBox.value = "";
  scheduleSave();
}

function addPlaceMarker(r) {
  const lat = Number(r.lat), lon = Number(r.lon);
  if (!isFinite(lat) || !isFinite(lon)) { navMessage(tr("El resultado no trae coordenadas v\u00E1lidas.")); return; }
  createPlaceMarker(r.name || String(r.display_name).split(",")[0], lat, lon);

  /* Choosing a search result IS asking to go there, so this is the one
     case where the app moves the view on its own                       */
  const bb = r.boundingbox && r.boundingbox.map(Number);
  if (bb && bb.length === 4 && bb.every(isFinite)) {
    map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { padding: [30, 30] });
  } else {
    map.setView([lat, lon], Math.max(map.getZoom(), CFG.PLACE_ZOOM));
  }
}

/* A pin dropped where the user clicked (the toolbar's one-click tool, or the
   context menu's «Pin») and opened straight into the style dialog, where its
   icon, text, size and position can still be changed. Cancelling there
   removes it again (see `styleIsNew`). Without a point it falls back to the
   centre of the view: nothing calls it that way any more, but a pin without
   a place makes no sense.                                                */
const PINS_SECTION = tr("Marcadores");
function createPin(latlng = map.getCenter()) {
  pushUndo(tr("crear marcador"));
  const marker = L.marker(latlng).addTo(rootGroup);
  /* Autonumerado como las formas dibujadas y las mediciones: con un
     nombre fijo, veinte pines se llamaban todos "Marcador" y no había
     forma de distinguirlos en el árbol.                              */
  const li = makeNode({
    name: nextNumberedName(tr("Marcador")), layer: marker, style: { color: DEFAULT_MARKER_STYLE.color }
  });
  ensureNamedSection(PINS_SECTION).appendChild(li);
  refreshAncestorChecks(li);
  ensureMarkerDefaults(li);
  scheduleSave();
  openStyleDialog(li, { isNew: true });
}

/* Unas coordenadas escritas se resuelven aquí, sin red y ANTES que
   Nominatim. Como elegir un resultado, pedirlas es pedir ir allí: crea un
   marcador en «Lugares» (llamado como lo escrito) y la aplicación mueve la
   vista sola, centrada en él. Una búsqueda de lugar en vuelo ya no
   interesa.                                                              */
function goToCoordinates(at, text) {
  placeSeq++;
  if (placeAbort) { placeAbort.abort(); placeAbort = null; }
  createPlaceMarker(text, at.lat, at.lng);
  map.setView([at.lat, at.lng], CFG.COORD_SEARCH_ZOOM);
}

function runPlaceSearch() {
  const q = placeBox.value.trim();
  if (!q) { navMessage(tr("Escriba un lugar o unas coordenadas.")); return; }
  const at = parsePlaceCoordinates(q);
  if (at) { goToCoordinates(at, q); return; }
  searchPlaces(q);
}
document.getElementById("place-btn").addEventListener("click", runPlaceSearch);
placeBox.addEventListener("keydown", e => { if (e.key === "Enter") runPlaceSearch(); });
document.getElementById("place-close").addEventListener("click", () => {
  placeSeq++;
  if (placeAbort) { placeAbort.abort(); placeAbort = null; } /* libera la conexión */
  hidePlaceResults();
});

/* New folder: hangs from the cursor. If the cursor is a folder, the new
   one goes INSIDE it as the last item, expanding it first if it was
   collapsed (same "always insert inside" rule the external-file-drop
   handler already follows, kept consistent here). Otherwise it lands
   right after the cursor as a sibling, or at the tree root with no
   cursor. Returns the new <li>.                                        */
async function createFolderNode(cur, name) {
  let ul, intoFolder = false;
  /* Nada va DENTRO de un servicio ArcGIS: la carpeta cuelga tras él */
  const host = cur && arcgisServiceOf(cur);
  if (host) cur = host;
  if (cur && !host && nodeUl(cur)) {
    intoFolder = true;
    if (cur.classList.contains("collapsed")) {
      cur.classList.remove("collapsed");
      syncExpanded(cur);
      await ensureMaterialized(cur);
    }
    ul = nodeUl(cur);
  } else {
    ul = cur ? cur.parentElement : ensureRootUl();
  }
  const li = makeNode({ name, isFolder: true });
  if (!intoFolder && cur && cur.nextSibling) ul.insertBefore(li, cur.nextSibling);
  else ul.appendChild(li);
  refreshAncestorChecks(li);
  return li;
}

/* It used to always land at the tree root and was not undoable.        */
const newFolderName = document.getElementById("new-folder-name");
document.getElementById("new-folder-btn").addEventListener("click", async () => {
  const name = newFolderName.value.trim();
  if (!name) { navMessage(tr("Escriba un nombre para la carpeta.")); return; }
  const cur = isRow(selCursor) && selCursor.isConnected ? selCursor : null;
  pushUndo(tr("crear carpeta"));
  const li = await createFolderNode(cur, name);
  newFolderName.value = "";
  moveCursorTo(li, false);
  scheduleSave();
});
newFolderName.addEventListener("keydown", e => {
  if (e.key === "Enter") document.getElementById("new-folder-btn").click();
});

/* Seleccionar / deseleccionar todo: cambia visibilidad de todas las
   capas sin alterar qué carpetas están desplegadas o colapsadas. Cede el
   hilo por lotes igual que cascadeVisibility: es el mismo barrido a
   escala de árbol completo.                                            */
/* Recorrido recursivo (no querySelectorAll plano) por la MISMA razón que
   cascadeVisibility: hay que alcanzar también los registros pendientes
   de cualquier carpeta nunca desplegada, en cualquier punto del árbol,
   no solo las filas ya materializadas.                                */
async function setPendingChecked(records, state, counter) {
  for (const rec of records) {
    rec.checked = state;
    if (rec.children) await setPendingChecked(rec.children, state, counter);
    else if (state || !recLayerPending(rec)) setLayerVisible(rec._layer, state); /* apagar una capa aún sin construir no hace nada */
    if (++counter.n % CASCADE_BATCH === 0) await yieldFrame();
  }
}
async function setAllChecked(state) {
  const counter = { n: 0 };
  const walk = async li => {
    const chk = li.querySelector(":scope > .node-row > input[type=checkbox]");
    if (chk) {
      chk.checked = state;
      applyVisibility(chk);
      if (++counter.n % CASCADE_BATCH === 0) await yieldFrame();
    }
    const ul = nodeUl(li);
    if (ul) for (const child of [...ul.children]) await walk(child);
    if (li._pending) await setPendingChecked(li._pending, state, counter);
  };
  if (rootUl) for (const li of [...rootUl.children]) await walk(li);
  scheduleSave();
}
document.getElementById("activate-all").addEventListener("click", () => setAllChecked(true));
document.getElementById("deactivate-all").addEventListener("click", () => setAllChecked(false));
document.getElementById("collapse-all").addEventListener("click", () => collapseDescendants(treeEl));

/* ================= Teclado del panel de navegación =================
   Se comporta como un árbol de Windows: las flechas mueven el cursor y
   la selección le sigue; con Shift se extiende el rango desde el ancla;
   derecha/izquierda despliegan y colapsan; Inicio/Fin van a los extremos
   de la carpeta actual; espacio activa o desactiva; Ctrl+X/C/V mueven y
   copian ramas; Alt+Intro abre las propiedades.                       */

/* Hermanos visibles del nodo: lo que recorren Inicio y Fin, que trabajan
   dentro de la carpeta actual y no sobre la lista entera             */
const siblingRows = li => childRows(li ? li.parentElement : rootUl);

/* Mueve el cursor a `to`. Con Shift arrastra el rango desde el ancla;
   sin Shift, la selección pasa a ser solo ese nodo (las flechas
   "olvidan" la selección anterior, como se pidió).                    */
function moveCursorTo(to, extend) {
  if (!to) return;
  if (extend) selectRange(to);
  else {
    for (const li of [...selection]) setSelected(li, false);
    selectNode(to, true);
  }
  nodeRow(to).scrollIntoView({ block: "nearest" });
}

/* Despliega, o entra en el primer hijo si ya estaba desplegada. Si el
   primer despliegue encuentra la carpeta pendiente, materializarla es
   asíncrono: una segunda pulsación de flecha derecha, si llega antes de
   que termine, simplemente no encuentra hijos todavía y no hace nada —
   se resuelve sola en cuanto la materialización acaba.                */
async function expandOrEnter(li, extend) {
  if (!nodeUl(li)) return;
  /* Abierta solo por el filtro no cuenta como colapsada: se entra en su primer hijo visible */
  if (li.classList.contains("collapsed") && !li.classList.contains("filter-open")) {
    li.classList.remove("collapsed");
    syncExpanded(li);
    scheduleSave();
    await expandFolder(li);
    return;
  }
  const first = childRows(nodeUl(li))[0];
  if (first) moveCursorTo(first, extend);
}

/* Colapsa, o sube a la carpeta madre si ya estaba colapsada */
function collapseOrLeave(li, extend) {
  if (li.classList.contains("filter-open")) { closeFilterOpen(li); return; }
  if (nodeUl(li) && !li.classList.contains("collapsed")) {
    li.classList.add("collapsed");
    syncExpanded(li);
    scheduleSave();
    return;
  }
  const parent = li.parentElement && li.parentElement.closest("li");
  if (parent) moveCursorTo(parent, extend);
}

/* Espacio: alterna la visibilidad de lo seleccionado (o del cursor) */
function toggleVisibility(li) {
  const targets = selection.has(li) && selection.size > 1 ? topLevelSelection() : [li];
  const chk = nodeRow(targets[0]).querySelector("input[type=checkbox]");
  if (!chk) return;
  const on = !chk.checked;
  for (const n of targets) {
    const c = nodeRow(n).querySelector("input[type=checkbox]");
    if (c && c.checked !== on) c.click(); /* reutiliza toda la lógica en cascada */
  }
}

/* ---------- Portapapeles interno ----------
   Se guardan los MISMOS registros con los que se serializa el árbol, así
   que pegar no es más que reconstruirlos. Cortar no borra nada hasta que
   se pega: si el usuario cambia de idea, no ha perdido su rama.       */
let clipboard = null; /* { nodes, cut: [li], move: bool } */

/* ---------- Y el portapapeles DEL SISTEMA ----------
   El interno de arriba no cruza a otra pestaña, y menos a otro dominio.
   Al copiar se escribe ADEMÁS el mismo envoltorio `.kite.json` que usa
   guardar una carpeta, como texto: así pegar en otra instancia de KITE
   —servida desde donde sea— cuesta lo mismo que importar ese archivo, y
   las comprobaciones de versión que ya existen valen igual.

   Escribir exige activación transitoria del usuario, y Ctrl+C la tiene.
   LEER no se puede: `navigator.clipboard.readText()` está tras un
   permiso que hay que conceder (y Firefox no lo expone a la página),
   así que pegar va por el evento `paste`, que entrega el contenido sin
   pedir nada. De ahí que copiar y pegar no sean simétricos aquí.

   El portapapeles del sistema es del USUARIO, no del origen: no hace
   falta CORS, ni postMessage, ni que las dos instancias se conozcan. */

/* Lo último que ESTA pestaña escribió en el portapapeles del sistema.
   Sirve para reconocer nuestra propia copia al pegarla: ver el escucha
   de `paste`, donde se decide entre el portapapeles interno y el del
   sistema.                                                            */
let clipboardText = null;

function copyToSystemClipboard(all) {
  if (!navigator.clipboard || !navigator.clipboard.writeText) return;
  /* Una ortofoto COG no viaja a otra instancia (sus bytes están en el
     almacén de ESTA): el interno sí la lleva, el del sistema no.    */
  const { nodes, left } = withoutCogNodes(all);
  if (left.length) {
    navMessage(trn(left.length, "Las ortofotos COG solo se pueden pegar en esta pestaña: {names} no va al portapapeles del sistema.",
      "Las ortofotos COG solo se pueden pegar en esta pestaña: {names} no van al portapapeles del sistema.",
      { names: left.map(n => `\u00AB${n}\u00BB`).join(", ") }), { tone: "info" });
  }
  if (!nodes.length) return;
  const txt = JSON.stringify(treeExportDoc(nodes));
  /* Un árbol grande serializado son decenas de MB: escribirlo bloquea y
     el navegador puede rechazarlo. El portapapeles interno sigue
     funcionando dentro de esta pestaña, así que se avisa y se sigue. */
  if (txt.length > CFG.CLIPBOARD_MAX) {
    navMessage(tr("La selección ocupa {size} y no cabe en el portapapeles del "
      + "sistema: se podrá pegar en esta pestaña, pero no en otra. Use el botón 💾 para "
      + "llevarla a otra instancia.", { size: fmtBytes(txt.length) }));
    return;
  }
  /* Se anota ANTES de escribir, no en el `then`: un Ctrl+V inmediato no
     puede quedarse esperando a que resuelva la promesa. Si la escritura
     falla, el portapapeles del sistema no tendrá ese texto y no habrá
     nada que reconocer, así que anotarlo de más no hace daño.        */
  clipboardText = txt;
  navigator.clipboard.writeText(txt).catch(err => {
    navMessage(tr("No se pudo copiar al portapapeles del sistema ({reason}): "
      + "se podrá pegar en esta pestaña, pero no en otra.",
      { reason: err && err.message ? err.message : tr("permiso denegado") }));
  });
}

function copySelection(cut) {
  const picked = movableSelection();
  if (!picked.length) { navMessage(tr("No hay nada seleccionado que copiar.")); return; }
  const nodes = picked.flatMap(serializeNode);
  clipboard = { nodes, cut: cut ? picked : [], move: cut };
  copyToSystemClipboard(nodes);
  for (const li of treeEl.querySelectorAll(".node-row.cut")) li.classList.remove("cut");
  if (cut) for (const li of picked) nodeRow(li).classList.add("cut");
  navMessage(cut ? tr("{n} nodo(s) cortado(s).", { n: picked.length }) : tr("{n} nodo(s) copiado(s).", { n: picked.length }),
    { tone: "info" });
}

/* Respaldo pendiente de Ctrl+V: lo arma el keydown y lo cancela el
   evento `paste` si trae un árbol de fuera. Ver los dos sitios.     */
let pasteFallback = null;

/* Pega dentro de la carpeta del cursor, o a continuación de él si el
   cursor no es una carpeta                                            */
/* `foreign` son nodos llegados del portapapeles del sistema (otra
   pestaña, quizá de otro dominio). Nunca MUEVEN: cortar allí no puede
   borrar nada aquí, así que pegar lo de fuera es siempre copiar.    */
async function pasteClipboard(foreign = null) {
  const source = foreign ? { nodes: foreign, cut: [], move: false } : clipboard;
  if (!source) { navMessage(tr("El portapapeles est\u00E1 vac\u00EDo.")); return; }
  /* Lo pegado tampoco entra en un servicio ArcGIS: va a continuación de él */
  const host = selCursor && arcgisServiceOf(selCursor);
  const cur = host || selCursor;
  const intoFolder = cur && !host && nodeUl(cur) && !cur.classList.contains("collapsed");
  const ul = intoFolder ? nodeUl(cur) : (cur ? cur.parentElement : ensureRootUl());
  pushUndo(tr("pegar"));
  const before = new Set(ul.children);
  try {
    /* Un servicio ArcGIS que llega de otra pestaña entra apagado */
    const foreignInfo = foreign ? { hosts: new Set() } : null;
    const records = await buildRecordsFromStorage(source.nodes, null, foreignInfo ? { foreign: foreignInfo } : {});
    await materializeRecords(records, ul);
    if (foreignInfo) arcgisForeignNotice(foreignInfo);
  } catch (err) {
    navMessage(tr("No se pudo pegar: {message}", { message: err.message }));
    return;
  }
  const added = [...ul.children].filter(n => !before.has(n));
  if (!intoFolder && cur && cur.nextSibling) {
    for (const n of added) ul.insertBefore(n, cur.nextSibling);
  }
  if (source.move) {
    for (const li of source.cut) if (li.isConnected) deleteNode(li);
    clipboard = null; /* mover es una sola vez; copiar se puede repetir */
  }
  if (added.length) moveCursorTo(added[0], false);
  scheduleSave();
}

/* Alt+Intro: propiedades de lo seleccionado */
function openPropertiesOfSelection() {
  const picked = topLevelSelection().filter(n => !nodeUl(n) && !n._fixed);
  if (!picked.length) { navMessage(tr("Seleccione una o varias capas para editar sus propiedades.")); return; }
  openStyleDialog(picked[0]);
}

document.addEventListener("keydown", e => {
  const t = e.target;
  /* Los campos de texto se quedan con todas las teclas */
  if (t.matches && t.matches("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
  /* With the viewer focused (2D or 3D) the arrows pan the map and the rest of
     the tree's keys do not apply. Undo and redo DO, as they belong to the whole
     workspace and not to the selected row, unless a drawing tool is on: halfway
     through a shape, a Ctrl+Z that reverted the last tree operation would be a
     surprise. (Supr is not here: 41-selection.js, everywhere.)          */
  if (t.closest && t.closest("#map, #map3d")) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !activeTool) {
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); undoLast(); }
      else if (k === "y") { e.preventDefault(); redoLast(); }
    }
    return;
  }

  /* Sin listas: el cursor y sus vecinos se buscan en local */
  const cur = isRow(selCursor) && selCursor.isConnected ? selCursor : null;

  /* Atajos con Ctrl / Alt primero, para que no los pise la navegación */
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === "c") { e.preventDefault(); copySelection(false); return; }
    if (k === "x") { e.preventDefault(); copySelection(true); return; }
    if (k === "v") {
      /* NO se pega aquí, y NO se llama a preventDefault: el navegador
         todavía tiene que disparar el evento `paste`, que puede traer
         un árbol copiado en OTRA pestaña, y preventDefault lo
         cancelaría. Se deja pendiente un tic; si ese evento llega y
         trae algo nuestro, cancela este respaldo. El orden está
         garantizado: `paste` es la acción por defecto de esta misma
         pulsación, así que ocurre antes que un setTimeout(0).       */
      clearTimeout(pasteFallback);
      pasteFallback = setTimeout(() => { pasteFallback = null; pasteClipboard(); }, 0);
      return;
    }
    if (k === "z") { e.preventDefault(); undoLast(); return; }
    if (k === "y") { e.preventDefault(); redoLast(); return; }
    if (k === "f") { e.preventDefault(); searchBox.focus(); searchBox.select(); return; }
    if (k === "a") { e.preventDefault(); selectAllStep(cur); return; }
    if (e.shiftKey) return; /* Ctrl+Shift+click se maneja en el ratón */
  }
  if (e.key === "F2" && cur) { e.preventDefault(); startRename(cur); return; }
  if (e.key === "?" || (e.key === "/" && e.shiftKey)) { e.preventDefault(); toggleShortcuts(); return; }
  if (e.altKey && e.key === "Enter") { e.preventDefault(); openPropertiesOfSelection(); return; }

  switch (e.key) {
    case "ArrowDown":
      e.preventDefault();
      moveCursorTo(cur ? stepRows(cur, 1) : firstRow(), e.shiftKey);
      return;
    case "ArrowUp":
      e.preventDefault();
      moveCursorTo(cur ? stepRows(cur, -1) : lastRow(), e.shiftKey);
      return;
    case "PageDown":
      e.preventDefault();
      moveCursorTo(cur ? stepRows(cur, CFG.PAGE_STEP) : firstRow(), e.shiftKey);
      return;
    case "PageUp":
      e.preventDefault();
      moveCursorTo(cur ? stepRows(cur, -CFG.PAGE_STEP) : lastRow(), e.shiftKey);
      return;
    case "Home": case "End": {
      e.preventDefault();
      /* Extremos de la CARPETA actual, no de la lista entera */
      const sibs = siblingRows(cur || firstRow());
      if (!sibs.length) return;
      moveCursorTo(e.key === "Home" ? sibs[0] : sibs[sibs.length - 1], e.shiftKey);
      return;
    }
    case "ArrowRight":
      if (!cur) return;
      e.preventDefault();
      expandOrEnter(cur, e.shiftKey);
      return;
    case "ArrowLeft":
      if (!cur) return;
      e.preventDefault();
      collapseOrLeave(cur, e.shiftKey);
      return;
    case " ": case "Spacebar":
      if (!cur) return;
      e.preventDefault();
      toggleVisibility(cur);
      return;
  }

});


/* ---------- Pegar desde el portapapeles del sistema ----------
   Es la mitad de LEER del copiar/pegar entre instancias. Va por el
   evento `paste` y no por `navigator.clipboard.readText()` a propósito:
   readText está tras un permiso que el usuario tiene que conceder y que
   Firefox ni siquiera ofrece a la página, mientras que este evento
   entrega el contenido sin pedir nada — es el usuario quien lo ha
   provocado con Ctrl+V.

   Si lo pegado no es un árbol de KITE (texto cualquiera, una imagen),
   no se toca nada y el respaldo que armó el keydown pega el
   portapapeles interno, que es el comportamiento de siempre.        */
document.addEventListener("paste", e => {
  const t = e.target;
  /* SOLO se importa si el pegado ocurre EN EL ÁRBOL. En cualquier otro
     sitio el navegador pega como siempre y la aplicación no interpreta
     nada: si alguien pega un árbol en la lista de puntos de un
     polígono, se le queda el JSON en el cuadro de texto y es cosa suya
     arreglarlo. Acotarlo así es lo que hace que "pegar aquí importa"
     sea una regla que el usuario puede tener en la cabeza.
     Ojo con el guardia: NO vale descartar todo `input`. Al pulsar una
     fila el foco pasa a SU CASILLA, que es un <input type=checkbox>
     dentro del árbol, o sea justo el estado normal desde el que se
     pega — descartarlo dejaba el pegado entre pestañas sin funcionar
     nunca (comprobado). El único campo de texto que vive dentro del
     árbol es el de renombrar.                                        */
  if (!t || !t.closest || !t.closest("#tree")) return;
  if (t.matches("input.rename-input")) return;
  if (!e.clipboardData) return;
  const texto = e.clipboardData.getData("text/plain") || "";

  /* Si es EXACTAMENTE lo que esta pestaña acaba de copiar, manda el
     portapapeles INTERNO. No es una optimización: el interno es el
     único que sabe si aquello fue un CORTE, y tratarlo como ajeno
     convertía cada Ctrl+X en una copia — las carpetas de origen se
     quedaban marcadas como cortadas para siempre y su contenido
     aparecía duplicado en el mapa. Se resuelve aquí y no dejando correr
     el respaldo del keydown porque un pegado puede llegar sin
     pulsación (el menú del navegador), y entonces no habría respaldo
     que lo recogiera.                                                */
  if (clipboard && texto === clipboardText) {
    e.preventDefault();
    clearTimeout(pasteFallback);
    pasteFallback = null;
    pasteClipboard();
    return;
  }

  const doc = parseTreeExport(texto);
  if (!doc) return; /* no es nuestro: que siga el respaldo del keydown */

  e.preventDefault();
  clearTimeout(pasteFallback);
  pasteFallback = null;

  /* Las mismas dos comprobaciones de versión que al importar un
     archivo: dos instancias de builds distintos no se entienden, y es
     mejor decirlo que reconstruir a medias.                         */
  const format = doc.format === undefined ? 0 : doc.format;
  if (format !== EXPORT_FORMAT) {
    navMessage(tr("Lo pegado es de un formato de archivo v{format}, incompatible con el actual "
      + "v{current}. Actualice las dos instancias de KITE Local a la misma versión.", { format, current: EXPORT_FORMAT }));
    return;
  }
  if (doc.schema !== TREE_SCHEMA) {
    navMessage(tr("Lo pegado usa un formato de árbol v{schema}, incompatible con el actual "
      + "v{current}. Actualice las dos instancias de KITE Local a la misma versión.", { schema: doc.schema, current: TREE_SCHEMA }));
    return;
  }
  if (!doc.nodes.length) { navMessage(tr("Lo pegado no contiene ning\u00FAn nodo.")); return; }

  pasteClipboard(doc.nodes).then(() => {
    navMessage(tr("Pegado(s) {length} nodo(s) desde el portapapeles.", { length: doc.nodes.length }), { tone: "info" });
  });
});
