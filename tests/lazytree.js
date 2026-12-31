const { parseHTML } = require("linkedom");
const { fn, constDecl } = require("./_extract");

const { document } = parseHTML("<div id='tree'></div>");
global.document = document;
const treeEl = document.getElementById("tree");
const rootUl = document.createElement("ul");
treeEl.appendChild(rootUl);

/* rootGroup mock: records every add/remove by layer tag, in order, and
   tracks membership (hasLayer).                                        */
let calls = [];
const inMap = new Set();
const rootGroup = {
  addLayer(l) { calls.push(["add", l.tag]); inMap.add(l); },
  removeLayer(l) { calls.push(["remove", l.tag]); inMap.delete(l); },
  hasLayer(l) { return inMap.has(l); }
};

let yieldCount = 0;
const yieldFrame = () => { yieldCount++; return Promise.resolve(); };
const PROGRESS_BATCH = 3; /* small on purpose: exercise the yield path with a manageable tree */

let saveCalls = 0;
const scheduleSave = () => { saveCalls++; };
let navCalls = [];
const navMessage = (txt, opts) => { navCalls.push({ txt, opts }); };
const showEmptyMessage = () => {};
const syncExpanded = () => {};
let measureLi = null;
const selection = new Set();
const searchBox = { value: "" };
let highlightCalls = [];
const highlightNode = li => highlightCalls.push(li);
const showLayerInfo = () => {};
const scheduleLayerInfoHide = () => {};

/* Mock Leaflet layer: just enough .on()/.off() bookkeeping to verify
   wirePendingLayerEvents wires listeners and materializeRecords removes
   the pending ones once the "real" makeNode-wired ones exist (the leak
   this fix specifically guards against).                              */
function mockLayer(tag) {
  const listeners = {};
  return {
    tag,
    on(evt, f) { (listeners[evt] = listeners[evt] || []).push(f); return this; },
    off(evt, f) { if (listeners[evt]) listeners[evt] = listeners[evt].filter(x => x !== f); },
    count(evt) { return (listeners[evt] || []).length; },
    async trigger(evt) { for (const f of (listeners[evt] || []).slice()) await f(); }
  };
}

/* Minimal L: enough for layerKind (a mock leaf layer is never instanceof
   Marker/Path, so ensureMarkerDefaults's "styleKind !== marker" branch
   returns immediately without ever reaching applyMarkerStyle — which is
   why applyMarkerStyle/DEFAULT_MARKER_STYLE don't need to be extracted:
   free-variable references in unreached code never get resolved) and
   latLngBounds (subtreeBounds tests: a tiny real accumulator, not a
   Leaflet LatLngBounds, but extend()-compatible with what extendBounds
   feeds it).                                                          */
global.L = {
  Marker: class {}, Path: class {},
  latLngBounds: (sw, ne) => {
    const pts = [];
    return { sw, ne, extend(v) { if (v) pts.push(v); }, points: pts };
  }
};

/* Minimal row factory: real <li>/<ul> structure (enough for nodeUl,
   serializeNode, subtreeBounds, deleteNode...) without the full UI
   machinery (buttons, drag wiring, icons) makeNode itself pulls in —
   same "supply a stand-in via the Function's parameter list" approach
   navtest.js already uses for nodeUl/scheduleSave/etc.                */
function makeNode({ name, layer = null, isFolder = false, isFile = false, checked = true, desc = null, style = null }) {
  const li = document.createElement("li");
  if (isFile) li.className = "file";
  li._name = name;
  li._isContainer = isFolder || isFile;
  li._cascadeGen = 0;
  li._desc = desc;
  li._style = style;
  const row = document.createElement("div");
  row.className = "node-row";
  const chk = document.createElement("input");
  chk.type = "checkbox";
  chk.checked = checked;
  chk._layer = layer;
  row.appendChild(chk);
  li.appendChild(row);
  if (isFolder || isFile) {
    const ul = document.createElement("ul");
    ul.className = "node-list";
    li.appendChild(ul);
  }
  return li;
}

const src = [
  "const nodeUl = li => li.querySelector(':scope > ul.node-list');",
  "const nodeRow = li => li._row || li.querySelector(':scope > .node-row');",
  "let selCursor = null; let selAnchor = null; const view3dSelectionChanged = () => {}; const withOrigin = rec => rec;",
  fn("setSelected"), fn("clearSelection"), fn("setSelCursor"),
  fn("layerKind"), fn("styleKind"), fn("nodeLayer"), fn("setLayerVisible"), fn("ensureMarkerDefaults"),
  fn("materializeRecords"), fn("ensureMaterialized"), fn("materializeSubtree"), fn("selectFolderLayers"),
  fn("serializeNode"), "const serializeNodes = ul => [...ul.children].flatMap(serializeNode);",
  fn("serializePendingRecords"),
  /* carpetas a medio construir (32-geojson.js, 31-tree-node.js) */
  fn("ensurePos"), fn("splitPending"), fn("placementAnchor"), fn("serializeChildren"),
  fn("runMaterialize"), fn("materializeMatching"), "const partialFolders = new Set();",
  /* el criterio del filtro: la búsqueda lo usa para comparar sin tildes (40-panel-actions.js) */
  constDecl("normSearch"), fn("rowKey"), "const recKeys = new WeakMap();", fn("recKey"),
  constDecl("SEARCH_MAX_TOKENS"), fn("searchTokens"), fn("tokenMask"), constDecl("tokensAll"), constDecl("maskMatches"),
  "let treeFilterWanted = null;",
  fn("extendBounds"), fn("extendBoundsFromRecords"), fn("subtreeBounds"),
  fn("findMatches"), fn("searchMatches"), fn("resolveMatch"),
  fn("resolveRecordLi"), fn("wirePendingLayerEvents"),
  fn("blinkLayer"),
  fn("removeRecordsFromMap"), fn("removeSubtreeFromMap"), fn("deleteNode"),
  /* capas perezosas (32-geojson.js): se prueban abajo */
  fn("defineLazyLayer"), constDecl("recLayerPending"), fn("recGeoBounds"),
  /* materializeRecords y deleteNode recalculan el estado de los
     contenedores de arriba (tercer estado de la casilla); este test no
     construye casillas, así que solo hace falta que exista.          */
  "function refreshChecksFrom() {}", "function applyContainerState() {}",
  /* deleteNode retira el owner de vértice de ruta/polígono activo si el
     nodo borrado era el suyo (43-points-editor.js); no es lo que este
     test prueba —eso lo cubre tests/browser/vertex-select.mjs de punta a
     punta—, así que basta con que exista sin hacer nada.              */
  "let vertexOwner = null;", "function teardownVertexOwner() {}",
  /* Las dos cuentas que ensureMaterialized lleva para que una cascada
     en curso sepa que todavía se están construyendo filas (ver
     cascadeVisibility). Aquí no hay cascada, pero sí se comprueba que
     las mueva: dejarlas descuadradas haría que una cascada repitiera
     su pasada para siempre.                                        */
  "let materializingNow = 0; let materializeSeq = 0;"
].join("\n");

const api = new Function(
  "rootGroup", "yieldFrame", "PROGRESS_BATCH", "scheduleSave", "navMessage", "showEmptyMessage",
  "syncExpanded", "measureLi", "selection", "searchBox", "treeEl", "rootUl", "makeNode",
  "highlightNode", "showLayerInfo", "scheduleLayerInfoHide", "BLINK_STEPS", "BLINK_INTERVAL_MS", "activeTool", "clickPicksPoint",
  src + `\nreturn {
    materializeRecords, ensureMaterialized, serializeNode, serializeNodes, serializePendingRecords,
    materializeMatching, partialFolders, serializeChildren, splitPending,
    subtreeBounds, findMatches, searchMatches, resolveMatch, resolveRecordLi,
    wirePendingLayerEvents, blinkLayer, deleteNode, selectFolderLayers,
    clearSelection, defineLazyLayer, recLayerPending, recGeoBounds, removeRecordsFromMap,
    cuentas: () => ({ enVuelo: materializingNow, terminadas: materializeSeq })
  };`
)(rootGroup, yieldFrame, PROGRESS_BATCH, scheduleSave, navMessage, showEmptyMessage,
  syncExpanded, measureLi, selection, searchBox, treeEl, rootUl, makeNode,
  highlightNode, showLayerInfo, scheduleLayerInfoHide, 4 /* BLINK_STEPS, igual que en producción */, 2 /* BLINK_INTERVAL_MS: mínimo, para que el test no espere */,
  null /* activeTool: la herramienta de dibujo no interviene en este test */,
  () => false /* clickPicksPoint: ninguna herramienta armada que fije un punto */);
const {
  materializeRecords, ensureMaterialized, serializeNode, serializeNodes,
  subtreeBounds, findMatches, searchMatches, resolveMatch, resolveRecordLi,
  wirePendingLayerEvents, blinkLayer, deleteNode, selectFolderLayers,
  clearSelection, defineLazyLayer, recLayerPending, recGeoBounds, removeRecordsFromMap, serializePendingRecords,
  materializeMatching, partialFolders, serializeChildren, splitPending
} = api;

const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); process.exitCode = 1; } };
let tag = 0;
const layerRec = (name, checked = true) =>
  ({ t: "layer", name, checked, style: null, geo: { fake: true }, _layer: { tag: "L" + (++tag), getLatLng: () => ({ lat: tag, lng: -tag }) } });
const folderRec = (name, collapsed, children) => ({ t: "folder", name, checked: children.some(c => c.checked), collapsed, children });

(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* Wait for a CONDITION, up to a generous bound, never a fixed time: a slow
     machine only makes the answer arrive later. The blink used to be checked
     after a fixed 38 ms, which failed about one run in five with the machine
     busy (its four steps are four chained timers). */
  const waitFor = async (cond, ms = 3000) => {
    const end = Date.now() + ms;
    while (!cond()) { if (Date.now() > end) return false; await sleep(2); }
    return true;
  };

  /* ---------- test diferencial: el formato serializado no cambia ----------
     El mismo árbol construido dos veces: una vez con TODO abierto (ruta
     materializada de siempre) y otra con una subcarpeta colapsada (ruta
     _pending) debe serializar IGUAL — es la garantía central de todo
     Fix 2: TREE_SCHEMA no cambia porque el formato persistido no cambia. */
  const buildTree = () => [
    layerRec("suelto"),
    folderRec("sub", false, [layerRec("a"), layerRec("b", false)])
  ];

  const openUl = document.createElement("ul");
  await materializeRecords(buildTree(), openUl);

  const collapsedTree = buildTree();
  collapsedTree[1].collapsed = true; /* la subcarpeta arranca colapsada esta vez */
  const pendingUl = document.createElement("ul");
  await materializeRecords(collapsedTree, pendingUl);
  const subLi = [...pendingUl.children].find(li => li._name === "sub");
  ok(!!subLi._pending, "la subcarpeta colapsada queda pendiente (sin materializar)");
  ok(subLi.querySelector(":scope > ul.node-list").children.length === 0,
     "y su <ul> real está vacío mientras siga pendiente");

  /* "collapsed" en la subcarpeta es justo lo que se varía a propósito
     entre las dos rutas (por eso una queda pendiente y la otra no): se
     normaliza antes de comparar, porque lo que hay que probar es que el
     CONTENIDO (sus hijos, la geometría, los estilos) es idéntico, no que
     el flag de colapso lo sea — ese ya se sabe que difiere.           */
  const stripCollapsed = v => JSON.parse(JSON.stringify(v).replace(/"collapsed":(true|false)/g, '"collapsed":null'));
  const openOut = JSON.stringify(stripCollapsed(serializeNodes(openUl)));
  const pendingOut = JSON.stringify(stripCollapsed(serializeNodes(pendingUl)));
  ok(openOut === pendingOut, "serializar da EXACTAMENTE lo mismo abierto que pendiente (aparte del propio flag collapsed):\n  "
    + openOut + "\n  " + pendingOut);

  /* ---------- ensureMaterialized: lotes, cascada a abiertas, diferido en colapsadas ---------- */
  const manyLeaves = Array.from({ length: PROGRESS_BATCH * 3 - 1 }, (_, i) => layerRec("leaf" + i));
  const openChild = folderRec("open-child", false, [layerRec("oc1")]);
  const collapsedChild = folderRec("collapsed-child", true, [layerRec("cc1")]);
  const bigTree = [...manyLeaves, openChild, collapsedChild];

  const li = makeNode({ name: "big", isFolder: true, checked: true });
  li._pending = bigTree;
  rootUl.appendChild(li);

  yieldCount = 0;
  await ensureMaterialized(li);
  ok(!li._pending, "tras materializar, li._pending queda vacío");
  const ul = li.querySelector(":scope > ul.node-list");
  ok(ul.children.length === bigTree.length, "todas las filas del nivel directo se crean: " + ul.children.length);
  ok(yieldCount >= Math.floor(bigTree.length / PROGRESS_BATCH),
     "cede el hilo varias veces para un lote grande: " + yieldCount);
  const openChildLi = [...ul.children].find(c => c._name === "open-child");
  ok(openChildLi.querySelector(":scope > ul.node-list").children.length === 1,
     "una subcarpeta ABIERTA se materializa en cascada en la misma pasada");
  const collapsedChildLi = [...ul.children].find(c => c._name === "collapsed-child");
  ok(!!collapsedChildLi._pending && collapsedChildLi.querySelector(":scope > ul.node-list").children.length === 0,
     "una subcarpeta COLAPSADA solo recibe su propio _pending, no se materializa de más");

  /* ---------- llamada re-entrante: no duplica filas ---------- */
  const li2 = makeNode({ name: "reentrant", isFolder: true, checked: true });
  li2._pending = [layerRec("x"), layerRec("y")];
  rootUl.appendChild(li2);
  const p1 = ensureMaterialized(li2);
  const p2 = ensureMaterialized(li2); /* dispara antes de que p1 termine */
  await Promise.all([p1, p2]);
  ok(li2.querySelector(":scope > ul.node-list").children.length === 2,
     "una segunda llamada mientras la primera está en marcha no duplica filas");
  /* Las cuentas que mira una cascada en curso tienen que quedar
     cuadradas: si `materializingNow` se quedara por encima de cero,
     una cascada repetiría su pasada indefinidamente esperando a un
     trabajo que ya terminó. Y la reentrante no puede contar dos veces,
     porque solo una construye de verdad.                            */
  ok(api.cuentas().enVuelo === 0,
     "sin materializaciones en vuelo al terminar: " + api.cuentas().enVuelo);
  ok(api.cuentas().terminadas > 0,
     "y las terminadas se cuentan, que es lo que avisa a la cascada: " + api.cuentas().terminadas);

  /* ---------- subtreeBounds: mismo resultado pendiente que materializado ---------- */
  const boundsTree = [layerRec("p1"), folderRec("nested", true, [layerRec("p2")])];
  const materializedLi = makeNode({ name: "bounds-open", isFolder: true, checked: true });
  rootUl.appendChild(materializedLi);
  await materializeRecords(JSON.parse(JSON.stringify(boundsTree)).map((r, idx) =>
    ({ ...r, _layer: boundsTree[idx]._layer, children: r.children && r.children.map((c, j) =>
      ({ ...c, _layer: boundsTree[idx].children[j]._layer })) })
  ), materializedLi.querySelector(":scope > ul.node-list"));
  // fully materialize the nested folder too, for a fair comparison
  const nestedLi = [...materializedLi.querySelectorAll("li")].find(n => n._name === "nested");
  if (nestedLi && nestedLi._pending) await ensureMaterialized(nestedLi);

  const pendingBoundsLi = makeNode({ name: "bounds-pending", isFolder: true, checked: true });
  pendingBoundsLi._pending = boundsTree;
  rootUl.appendChild(pendingBoundsLi);

  const bOpen = subtreeBounds(materializedLi);
  const bPending = subtreeBounds(pendingBoundsLi);
  ok(JSON.stringify(bOpen.points.slice().sort()) === JSON.stringify(bPending.points.slice().sort()),
     "subtreeBounds ve las mismas coordenadas materializada o pendiente: "
     + JSON.stringify(bOpen.points) + " vs " + JSON.stringify(bPending.points));
  ok(bPending.points.length === 2, "y encuentra las DOS capas (una directa, una dentro de una subcarpeta pendiente)");

  /* ---------- searchMatches/resolveMatch: encuentra dentro de lo pendiente ---------- */
  searchBox.value = "needle";
  const searchLi = makeNode({ name: "search-root", isFolder: true, checked: true });
  searchLi._pending = [
    layerRec("otra cosa"),
    folderRec("carpeta-anidada", true, [layerRec("needle-aquí")])
  ];
  rootUl.appendChild(searchLi);
  const matches = searchMatches();
  ok(matches.length === 1, "encuentra la única coincidencia dentro de una carpeta pendiente: " + matches.length);
  const resolved = await resolveMatch(matches[0]);
  ok(!!resolved && resolved._name === "needle-aquí", "resolveMatch materializa la cadena y devuelve el <li> real");
  ok(!searchLi._pending, "materializar para llegar al resultado también resuelve el nivel superior");
  searchBox.value = "";

  /* ---------- several words match along the path, pending records included ---------- */
  const pathLi = makeNode({ name: "path-root", isFolder: true, checked: true });
  pathLi._pending = [
    folderRec("Madrid", true, [layerRec("Parcela 3"), folderRec("Sub", true, [layerRec("Parcela 4")])]),
    layerRec("Parcela 9")
  ];
  rootUl.appendChild(pathLi);
  searchBox.value = "madrid parcela";
  const byPath = searchMatches().map(m => m.chain.map(r => r.name).join(" > "));
  ok(JSON.stringify(byPath) === JSON.stringify(["Madrid > Parcela 3", "Madrid > Sub > Parcela 4"]),
     "«madrid parcela» finds the layers INSIDE «Madrid» (any depth) and not «Parcela 9»: " + JSON.stringify(byPath));
  searchBox.value = "parcela";
  ok(searchMatches().length === 3, "one word is the plain «the name holds it»: " + searchMatches().length);
  searchBox.value = "madrid";
  ok(searchMatches().length === 1, "a folder that matches alone is one match, not its contents: " + searchMatches().length);
  searchBox.value = "";
  rootUl.removeChild(pathLi);

  /* ---------- serializeNode sobre pendiente: no crea DOM ---------- */
  const untouched = makeNode({ name: "untouched", isFolder: true, checked: true });
  untouched._pending = [layerRec("z1"), layerRec("z2")];
  rootUl.appendChild(untouched);
  const rec = serializeNode(untouched)[0];
  ok(rec.children.length === 2 && rec.t === "folder", "serializeNode devuelve los 2 hijos pendientes: " + JSON.stringify(rec));
  ok(untouched.querySelector(":scope > ul.node-list").children.length === 0,
     "y no ha construido ninguna fila para conseguirlo");

  /* ---------- deleteNode: quita del mapa las capas de una carpeta pendiente ---------- */
  const delLi = makeNode({ name: "borrar", isFolder: true, checked: true });
  const delLeaf = layerRec("oculta-pero-marcada");
  delLi._pending = [delLeaf, folderRec("nested-del", true, [layerRec("nested-oculta")])];
  rootUl.appendChild(delLi);
  calls = [];
  deleteNode(delLi);
  ok(calls.some(c => c[0] === "remove" && c[1] === delLeaf._layer.tag),
     "borrar una carpeta pendiente quita del mapa la capa marcada que escondía");
  ok(calls.length === 2, "y también la del nivel anidado dentro: " + calls.length);
  ok(!delLi.isConnected, "la fila desaparece del panel");

  /* ---------- resolveRecordLi/wirePendingLayerEvents: clic sobre una
     capa pendiente resalta el nodo real, y el listener de espera se
     retira al materializar (no se queda disparando por duplicado)  ---------- */
  const clickOuter = makeNode({ name: "click-outer", isFolder: true, checked: true });
  rootUl.appendChild(clickOuter);
  const clickLayer = mockLayer("clickable");
  const clickRec = { t: "layer", name: "clickable-leaf", checked: true, style: null, _layer: clickLayer };
  wirePendingLayerEvents(clickRec);
  ok(clickLayer.count("click") === 1 && clickLayer.count("mouseover") === 1 && clickLayer.count("mouseout") === 1,
     "wirePendingLayerEvents engancha un clic, un hover y un mouseout de espera");
  clickOuter._pending = [clickRec];

  highlightCalls = [];
  await clickLayer.trigger("click");
  ok(!clickOuter._pending, "el clic sobre la capa pendiente materializa su carpeta");
  ok(highlightCalls.length === 1 && highlightCalls[0]._name === "clickable-leaf",
     "y resalta el <li> real recién creado: " + JSON.stringify(highlightCalls.map(l => l && l._name)));
  ok(clickLayer.count("click") === 0 && clickLayer.count("mouseover") === 0 && clickLayer.count("mouseout") === 0,
     "materializeRecords retira los listeners de espera (si no, quedarían disparando por duplicado para siempre): "
     + clickLayer.count("click") + "/" + clickLayer.count("mouseover") + "/" + clickLayer.count("mouseout"));

  /* llamar otra vez, ya materializada: resuelve por rec._li sin recorrer nada */
  highlightCalls = [];
  const liAgain = await resolveRecordLi(clickRec);
  ok(liAgain === clickRec._li, "una segunda resolución usa rec._li directamente, sin nuevo recorrido");

  /* ---------- selectFolderLayers: el botón ☑ de una carpeta ----------
     Selecciona de una vez todas las capas de la rama, incluidas las de
     una subcarpeta nunca desplegada (materializeSubtree se encarga),
     y no avisa del recuento (el aviso «N nodos seleccionados» se retiró). */
  const sflTree = [folderRec("multi", false, [
    layerRec("x"), layerRec("y"),
    folderRec("inner", true, [layerRec("z")]) /* colapsada: sigue pendiente */
  ])];
  const sflUl = document.createElement("ul");
  await materializeRecords(sflTree, sflUl);
  const multiLi = [...sflUl.children].find(li => li._name === "multi");

  navCalls = [];
  await selectFolderLayers(multiLi);
  ok(selection.size === 3,
     "selecciona las tres capas, incluida la de la subcarpeta colapsada: " + selection.size);
  ok(navCalls.length === 0, "y no avisa con el recuento: " + JSON.stringify(navCalls));
  clearSelection();

  /* ---------- blinkLayer: parpadeo de identificación ---------- */
  /* Only for the NEGATIVE check (no second sequence overlaps): waiting longer can
     reveal more calls, never produce a false failure. */
  const BLINK_GRACE = 25;
  const blinkDone = li => () => !li._blinkTimer;

  const blinkTag = { tag: "blink1" };
  const blinkLi = makeNode({ name: "blink-target", checked: true, layer: blinkTag });
  rootGroup.addLayer(blinkTag); /* como si ya estuviera visible (hit-testeada) */
  calls = [];
  blinkLayer(blinkLi);
  ok(await waitFor(blinkDone(blinkLi)), "el parpadeo termina");
  const blinkCalls = calls.filter(c => c[1] === "blink1").map(c => c[0]);
  ok(blinkCalls.join(",") === "remove,add,remove,add",
     "oculta/muestra dos veces, en orden: " + blinkCalls.join(","));
  ok(rootGroup.hasLayer(blinkTag), "termina visible, que es el estado real de su checkbox");

  /* repetir antes de que termine el primero: no se solapan dos secuencias */
  calls = [];
  blinkLayer(blinkLi);
  blinkLayer(blinkLi); /* cancela la anterior y empieza de cero */
  ok(await waitFor(blinkDone(blinkLi)), "el parpadeo repetido termina");
  await sleep(BLINK_GRACE);
  const restartCalls = calls.filter(c => c[1] === "blink1");
  ok(restartCalls.length === 4, "un parpadeo repetido cancela el anterior en vez de solaparse: " + restartCalls.length);

  /* si el checkbox cambia mientras parpadea, el estado final es el suyo, no "visible" a ciegas */
  blinkLayer(blinkLi);
  blinkLi.querySelector(":scope > .node-row > input").checked = false;
  ok(await waitFor(blinkDone(blinkLi)), "el parpadeo con el checkbox cambiado termina");
  ok(!rootGroup.hasLayer(blinkTag),
     "si se desactiva el checkbox mientras parpadea, termina oculta (el estado real), no visible a la fuerza");

  /* ---------- capas perezosas: la capa de Leaflet se construye al leerla ----------
     Un registro apagado y sin marcadores guarda solo su GeoJSON; tocarlo
     para apagar, quitar, guardar o encuadrar NO debe construir su capa
     (en un KML de 62 000 placemarks eso eran 9 s y 1,1 GB), y leerla la
     construye UNA vez, con sus manejadores.                              */
  let built = 0;
  const lazyGeo = { type: "FeatureCollection", features: [
    { type: "Feature", properties: { ref: "A" }, geometry: { type: "Polygon", coordinates: [[[10, 20], [12, 20], [12, 23], [10, 20]]] } },
    { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[-5, 40], [-4, 41]] } }] };
  const lazyRec = name => {
    const rec = { t: "layer", name, checked: false, style: null, geo: lazyGeo };
    defineLazyLayer(rec, () => { built++; return mockLayer("lazy-" + name); });
    return rec;
  };

  const lz = lazyRec("perezosa");
  ok(recLayerPending(lz) && lz._built === false && built === 0, "recién creada: pendiente y sin construir");
  ok(!recLayerPending({ t: "layer", _layer: {} }) && !recLayerPending({ t: "folder", children: [] }), "un registro normal no es perezoso");

  const ser = serializePendingRecords([lz]);
  ok(built === 0 && ser[0].geo === lazyGeo && ser[0].checked === false, "guardar usa su geo y no la construye");

  const bnd = recGeoBounds(lz);
  ok(built === 0 && JSON.stringify(bnd.sw) === "[20,-5]" && JSON.stringify(bnd.ne) === "[41,12]", "encuadre desde el GeoJSON (sur-oeste/norte-este): " + JSON.stringify([bnd.sw, bnd.ne]));
  ok(recGeoBounds(lz) === bnd, "y se guarda en el registro");
  const lzFolder = makeNode({ name: "lz-bounds", isFolder: true, checked: false });
  lzFolder._pending = [lazyRec("b1")];
  rootUl.appendChild(lzFolder);
  const lzb = subtreeBounds(lzFolder);
  ok(built === 0 && lzb.points.length === 1 && lzb.points[0].ne, "subtreeBounds de una carpeta pendiente con capas perezosas no las construye");
  ok(recGeoBounds({ geo: { type: "FeatureCollection", features: [] } }) === null, "sin posiciones, sin encuadre");

  removeRecordsFromMap([lz, lazyRec("quitar")]);
  ok(built === 0 && calls.every(c => !String(c[1]).startsWith("lazy-")), "quitar del mapa lo que nunca se construyó no lo construye ni lo toca");

  const layer1 = lz._layer;
  ok(built === 1 && layer1.tag === "lazy-perezosa" && lz._built === true && !recLayerPending(lz), "leer _layer la construye una vez");
  ok(lz._layer === layer1 && built === 1, "y la siguiente lectura devuelve la misma sin reconstruir");
  ok(layer1.count("click") === 1 && layer1.count("mouseover") === 1 && lz._pendingHandlers, "con sus manejadores de registro pendiente ya enganchados");
  lz._layer = mockLayer("otra"); /* la asignación sustituye, como en un registro normal */
  ok(lz._layer.tag === "otra" && built === 1, "se puede reasignar");

  /* una carpeta que se despliega construye las capas de SUS filas (y solo de ellas) */
  const open1 = lazyRec("fila1"), open2 = lazyRec("fila2"), quiet = lazyRec("sin-desplegar");
  built = 0;
  const ulLazy = document.createElement("ul");
  await materializeRecords([folderRec("abierta", false, [open1, open2]), folderRec("cerrada", true, [quiet])], ulLazy);
  ok(built === 2 && recLayerPending(quiet) && !recLayerPending(open1),
     "desplegar construye solo las capas de las filas que se crean (2), no las de la carpeta colapsada: " + built);

  /* ---------- carpetas a MEDIO construir (el filtro del panel) ----------
     materializeMatching construye solo lo elegido y deja el resto en
     `_pending`. Lo que tiene que cumplirse, y es lo que se rompe si alguien
     toca el guardado o el orden: serializar da SIEMPRE lo mismo que antes de
     partir (mismo contenido, mismo ORDEN), también tras borrar, renombrar,
     reordenar a mano o crear una fila nueva, y completar lo deja en orden. */
  const nombres = out => out.map(n => n.name);
  const mkPartial = nombre => {
    const kids = [layerRec("a0"), layerRec("a1"), layerRec("a2"), layerRec("a3"), layerRec("a4"),
      folderRec("fx", false, [layerRec("b0"), layerRec("b1"), layerRec("b2")]),
      layerRec("a6"), layerRec("a7"), layerRec("a8"), layerRec("a9")];
    const f = makeNode({ name: nombre, isFolder: true, checked: true });
    f._pending = kids;
    rootUl.appendChild(f);
    return f;
  };
  const filas = f => [...f.querySelector(":scope > ul.node-list").children];
  const onlyHas = txt => rec => rec.name.includes(txt) || (rec.children || []).some(c => c.name.includes(txt));

  const sp = splitPending([layerRec("x1"), layerRec("y"), layerRec("x2")], r => r.name.startsWith("x"));
  ok(nombres(sp.chosen).join() === "x1,x2" && nombres(sp.rest).join() === "y" && sp.chosen[1]._pos === 2,
     "splitPending conserva el orden de cada mitad y anota la posición original");

  const par = mkPartial("parcial");
  const antes = JSON.stringify(serializeNode(par));
  await materializeMatching(par, onlyHas("1"));
  ok(filas(par).map(l => l._name).join() === "a1,fx" && par._pending.length === 8 && partialFolders.has(par),
     "construye solo lo elegido (a1 y la carpeta que contiene b1), en su orden, y lo anota como a medias: " + filas(par).map(l => l._name));
  const fxLi = filas(par)[1];
  ok(filas(fxLi).map(l => l._name).join() === "b1" && fxLi._pending.length === 2,
     "recursa: de la carpeta solo se construye b1 y el resto queda en SU _pending");
  ok(JSON.stringify(serializeNode(par)) === antes,
     "guardar a medio construir da EXACTAMENTE lo mismo que antes (contenido y orden):\n  " + JSON.stringify(serializeNode(par)) + "\n  " + antes);

  await materializeMatching(par, onlyHas("7"));
  ok(filas(par).map(l => l._name).join() === "a1,fx,a7" && JSON.stringify(serializeNode(par)) === antes,
     "una segunda construcción se intercala por su posición original, sin reordenar: " + filas(par).map(l => l._name));

  /* un archivo soltado después (sin posición) va al final, pero ya no se pierde */
  const nuevo = makeNode({ name: "nuevo", layer: { tag: "nuevo", toGeoJSON: () => ({ fake: true }) }, checked: true });
  par.querySelector(":scope > ul.node-list").appendChild(nuevo);
  const conNuevo = serializeNode(par)[0].children;
  ok(nombres(conNuevo).join() === "a0,a1,a2,a3,a4,fx,a6,a7,a8,a9,nuevo",
     "una fila creada después se guarda (antes se perdía con pendientes) y va al final: " + nombres(conNuevo));
  nuevo.remove();

  /* renombrar y borrar una fila construida: el registro ya salió de _pending, no resucita */
  filas(par)[0]._name = "renombrada";
  deleteNode(filas(par)[2]); /* a7 */
  const trasEditar = nombres(serializeNode(par)[0].children).join();
  ok(trasEditar === "a0,renombrada,a2,a3,a4,fx,a6,a8,a9",
     "renombrar y borrar una fila construida se refleja y lo borrado no vuelve: " + trasEditar);

  /* completar: el resto entra en su sitio, no al final */
  await ensureMaterialized(par);
  ok(!par._pending && !partialFolders.has(par), "completar deja _pending vacío y la carpeta ya no está a medias");
  ok(filas(par).map(l => l._name).join() === "a0,renombrada,a2,a3,a4,fx,a6,a8,a9",
     "completar coloca el resto en su sitio original: " + filas(par).map(l => l._name));
  /* Completar una carpeta NO completa las hijas que quedaron a medias: cada una se completa al
     desplegarla (o, abierta, cuando el filtro se quita: partialFolders las recuerda). */
  const fxDentro = filas(par)[5];
  ok(partialFolders.has(fxDentro) && fxDentro._pending.length === 2,
     "la carpeta hija sigue a medias y anotada: completar el padre no la toca");
  await ensureMaterialized(fxDentro);
  ok(filas(fxDentro).map(l => l._name).join() === "b0,b1,b2" && !fxDentro._pending && !partialFolders.has(fxDentro),
     "y al completarla ella, sus hijas quedan en orden: " + filas(fxDentro).map(l => l._name));

  /* orden a mano: sin posición que respetar, las filas van como están y luego los pendientes */
  const man = mkPartial("manual");
  await materializeMatching(man, onlyHas("1"));
  await materializeMatching(man, onlyHas("7"));
  const ulMan = man.querySelector(":scope > ul.node-list");
  ulMan.insertBefore(filas(man)[2], filas(man)[0]); /* a7 antes de a1: el usuario las reordenó */
  const manual = nombres(serializeNode(man)[0].children);
  ok(manual.slice(0, 3).join() === "a7,a1,fx" && manual.length === 10 && new Set(manual).size === 10,
     "reordenadas a mano, van en el orden del DOM y los pendientes detrás, sin perder ni repetir ninguna: " + manual);

  /* una carpeta sin nada que elegir no cambia */
  const quieta = mkPartial("quieta");
  await materializeMatching(quieta, () => false);
  ok(quieta._pending.length === 10 && filas(quieta).length === 0 && !partialFolders.has(quieta),
     "sin coincidencias no se construye nada ni queda anotada");

  if (!process.exitCode) console.log("LAZY TREE TESTS OK");
})();
