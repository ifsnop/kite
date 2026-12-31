/* ================= Selecting in the 3D view =================
   What the pointer hits in the 3D view leads back to its row in the tree, and
   what is selected there (from either side) is highlighted here. The view edits
   no geometry: the menu of a layer has only what makes sense without the 2D map
   (its row, its attributes, its properties).                              */
const VIEW3D_MARK_COLOR = "#ffd60a";
const VIEW3D_MARK_EXTRA_PX = 3;  /* a selected line is this much wider */
const VIEW3D_MARK_RADIUS = 9;    /* a selected point, over the usual 6 px */
const VIEW3D_MARK_ALPHA = 130;   /* a selected face is at least this opaque (of 255) */
/* Pieces looked at under the pointer, not layers: a volume is a face, its walls
   and its edges. Each one is a drawing pass of deck.gl.                   */
const VIEW3D_PICK_DEPTH = 16;
const VIEW3D_LIST_WAIT_MS = 300; /* the list of a click waits to know it is not a double click */

/* view3dselect:pure begin */
/* A face half way to the mark's colour: its own is still recognised */
function view3dMarkFill(fill) {
  const mark = view3dRgba(VIEW3D_MARK_COLOR, 1);
  return [0, 1, 2].map(i => Math.round((fill[i] + mark[i]) / 2)).concat(Math.max(fill[3], VIEW3D_MARK_ALPHA));
}

/* Which draped geometries the `pick-*` layers of the style draw */
function view3dMarkFilter(id, nodes) {
  return ["all", [id === "pick-point" ? "==" : "!=", ["geometry-type"], "Point"], ["in", ["get", "node"], ["literal", nodes]]];
}

/* The nodes whose row is selected. An origin is a row or a pending record, whose
   row (`_li`) exists once its folder has been opened.                      */
function view3dMarkedNodes(origins, selected) {
  const out = new Set();
  origins.forEach((o, i) => { if (selected.has(o.nodeType ? o : o._li)) out.add(i); });
  return out;
}
/* view3dselect:pure end */

/* The number of a row (or pending record) while the view is open. It never changes
   on a refresh: the draped geometries are swapped in a worker, and a click in
   between must not land on another layer.                                 */
function view3dNodeId(origin) {
  const { ids, origins } = view3d;
  if (!ids.has(origin)) ids.set(origin, origins.push(origin) - 1);
  return ids.get(origin);
}

/* The draped geometries around a point, top first. getLayer, not isStyleLoaded:
   the latter is false while any tile is still coming, and the draped names went
   missing after every move.                                               */
function view3dDrapedAt(x, y) {
  const { gl } = view3d, r = VIEW3D_HIT_PX;
  if (!gl.getLayer("drape-fill")) return [];
  return gl.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: ["drape-point", "drape-line", "drape-fill"] });
}

/* Every layer under a point, nearest first and each one once. Like the name under
   the pointer: a building hides what is draped behind it.                 */
function view3dNodesAt(x, y) {
  if (!view3d.overlay) return [];
  const hits = view3d.overlay.pickMultipleObjects({ x, y, radius: VIEW3D_HIT_PX, depth: VIEW3D_PICK_DEPTH }).map(p => p.object);
  if (!view3dBuildingAt(x, y)) hits.push(...view3dDrapedAt(x, y).map(f => f.properties));
  return [...new Set(hits.filter(Boolean).map(h => h.node))];
}

/* Their rows, building those of a folder never opened. One deleted meanwhile is left out. */
async function view3dRowsAt({ x, y }) {
  const origins = view3dNodesAt(x, y).map(n => view3d.origins[n]);
  const rows = await Promise.all(origins.map(o => (o.nodeType ? o : resolveRecordLi(o))));
  return view3d ? rows.filter(li => li && li.isConnected) : [];
}

/* A click selects the row; with several layers there, a list asks which one. Not at
   once: it opens under the pointer, and the second click of a double click (which
   zooms in) would land on it.                                             */
async function view3dClick(e) {
  const turn = ++view3d.clicks, { clientX, clientY, detail } = e.originalEvent;
  if (detail > 1) return;
  const start = performance.now(), rows = await view3dRowsAt(e.point);
  if (rows.length === 1) { highlightNode(rows[0]); return; }
  if (!rows.length) return;
  setTimeout(() => {
    if (!view3d || view3d.clicks !== turn) return;
    showCtxMenu(rows.map(li => ({ label: li._name, action: () => highlightNode(li) })), null, clientX, clientY);
  }, Math.max(0, VIEW3D_LIST_WAIT_MS - (performance.now() - start)));
}

/* MapLibre keeps this event back while the right button turns the camera */
async function view3dContextMenu(e) {
  const { clientX, clientY } = e.originalEvent, rows = await view3dRowsAt(e.point);
  if (rows.length) showCtxMenu(view3dCtxItems(rows), null, clientX, clientY);
}

/* The same rows as the 2D menu, without what needs the 2D map. Being selected says
   which layer it is, where the 2D map blinks it; a multiple selection it is part
   of is kept (the properties dialog edits them all).                      */
function view3dCtxItems(rows) {
  const mark = li => { if (!selection.has(li)) highlightNode(li); };
  const entries = [
    [tr("Ir al nodo en el panel"), () => true, highlightNode],
    [tr("Mostrar atributos"), li => infoHtmlFor(li) != null, li => { mark(li); showLayerInfo(li); }],
    [tr("Editar propiedades"), li => STYLE_EDITABLE_KINDS.has(styleKind(li)), li => { mark(li); openStyleDialog(li); }]
  ];
  return entries.map(([label, applies, act]) => {
    const items = rows.filter(applies).map(li => ({ label: li._name, action: () => act(li) }));
    return rows.length === 1 ? items[0] && { ...items[0], label } : items.length && { label, items };
  }).filter(Boolean);
}

/* Called for every row whose selection changes: once per frame is enough */
function view3dSelectionChanged() {
  if (!view3d || view3d.markFrame) return;
  view3d.markFrame = requestAnimationFrame(() => {
    if (!view3d) return;
    view3d.markFrame = 0;
    view3dMark();
  });
}

/* Not the ones in the properties dialog: the mark would hide the colour being chosen */
function view3dMark() {
  if (!view3d.overlay) return;
  view3d.marked = view3dMarkedNodes(view3d.origins, new Set([...selection].filter(li => !styleTargets.includes(li))));
  for (const id of ["pick-line", "pick-point"]) view3d.gl.setFilter(id, view3dMarkFilter(id, [...view3d.marked]));
  view3dDrawOverlay();
}
