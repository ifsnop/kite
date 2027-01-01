/* ================= Herramientas de medición ================= */

const MEASURE_COLORS = { circle: "#7c3aed", route: "#0ea5e9" };
let measureLi = null;
let activeTool = null; /* null | "circle" | "arc" | "polygon" | "route" | "pin" | "rings" | "sector" | "route-from" | "route-to" */
/* Herramientas de UN CLIC: esperan un clic en el mapa que fija el centro (el
   pin, los anillos de alcance y el sector), abren sus propiedades —donde
   todavía se puede cambiar casi todo antes de guardar— y se sueltan solas.
   Como el círculo o el polígono: se arman con su botón, la cruz es el cursor
   y Escape las cancela.                                                  */
/* «Elegir en el mapa» of the itinerary dialog (69-routing.js) is one too:
   the click fixes the origin or the destination. */
const PLACE_TOOLS = new Set(["pin", "rings", "sector", "route-from", "route-to"]);
/* ¿Un clic sobre el mapa va a fijar un punto (vértice o centro) y no a
   seleccionar la capa que haya debajo? */
const clickPicksPoint = () => activeTool === "polygon" || PLACE_TOOLS.has(activeTool);
let drawing = null;    /* medición en curso durante el arrastre de creación */
let polyDraft = null;  /* polígono en curso: { vertices, handles, poly, group } | null */
/* Crear una ruta se comporta como EDITARLA: no usa polyDraft en absoluto
   (a diferencia de un polígono). Antes del segundo punto no hay todavía
   una medición de verdad —un tramo necesita dos extremos—, así que solo
   hay una vista previa de un único punto (`routeDraft`); desde el
   segundo, `routeMeasurement` es la medición REAL, ya colgada del árbol
   y con su diálogo de propiedades abierto (`openStyleDialog(li,
   {isNew:true})`, el mismo patrón que crear un pin): cada punto nuevo
   se ve al momento en las cifras del propio diálogo, sin esperar a
   terminar el dibujo.                                                  */
let routeDraft = null;       /* { first, previewGroup } antes del 2º punto, o null */
let routeMeasurement = null; /* la ruta real desde el 2º punto en adelante, o null */
/* Los dos últimos clicks del dibujo: ¿añadieron vértice? El dblclick lee
   `prevClickAdded` (el primero de su par) para decidir si termina
   cerrada o abierta. Ver el manejador de "dblclick".                  */
let prevClickAdded = false, lastClickAdded = false;
let toolButtons = {};

/* YYYYMMDD-HHMMSS del reloj local del navegador, en el momento de generar
   el PNG — no BUILD, que es fijo por versión del código, no por momento
   de exportación.                                                     */
function pngTimestamp(d = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
    + `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/* Exporta el contenido del visor (mapa base incluido) como PNG. html2canvas
   es opcional (solo hace falta para esto): se comprueba aquí, no con un
   guardián que bloquee toda la página, igual que JSZip en kmzToKml.
   `useCORS: true` es lo que permite que las teselas de mapa base entren en
   el PNG: todos los proveedores usados (OSM, Esri, IGN, PNOA) envían
   `Access-Control-Allow-Origin: *` (comprobado contra los servicios
   reales), así que html2canvas puede leer sus píxeles sin dejar el canvas
   final "tainted". Si algún proveedor no lo enviara, esa tesela concreta
   sale en blanco (html2canvas aísla el fallo por imagen) en vez de romper
   la exportación entera.                                              */
/* Los controles superpuestos (zoom, barras de herramientas, selector de
   mapas base) son hijos del propio #map, así que html2canvas los
   capturaría también: no aportan información y ocupan espacio en la
   imagen. Se ocultan justo antes de capturar y se restauran siempre,
   incluso si la captura falla. El cuadro de coordenadas y la
   atribución NO se ocultan: el primero sí muestra información del
   punto bajo el cursor, y la segunda es la atribución CC BY que exige
   la licencia del PNOA/IGN. El lienzo de iluminación día/noche y la
   trayectoria/icono de sol y luna (61-daynight.js, `.daynight-canvas`
   y `.dn-celestial-overlay`) también se ocultan: son un efecto del
   momento actual, no parte del contenido del mapa, y html2canvas no
   garantiza capturar bien un canvas WebGL.                           */
const HIDE_FOR_PNG = ".leaflet-control-zoom, .measure-bar, .base-box, .elev-font-bar, .daynight-canvas, .dn-celestial-overlay";

async function exportMapPng() {
  /* Bajo demanda (07-lazy-libs.js): se pide ANTES de ocultar los
     controles, o un fallo de red los dejaría escondidos.            */
  try {
    await ensureLib("html2canvas");
  } catch {
    navMessage(tr("No se pudo cargar el soporte para exportar PNG."));
    return;
  }
  let canvas;
  /* La brújula, en cambio, SÍ sale cuando el mapa está rotado: sin
     ella, una imagen girada no dice dónde está el norte. Con el norte
     arriba no aporta nada y se oculta como el resto de controles.    */
  const hidden = [...document.querySelectorAll(HIDE_FOR_PNG + (isMapRotated() ? "" : ", .compass-box"))];
  const prevDisplay = hidden.map(el => el.style.display);
  hidden.forEach(el => { el.style.display = "none"; });
  try {
    canvas = await html2canvas(document.getElementById("map"), { useCORS: true });
  } catch (err) {
    navMessage(tr("No se pudo generar la imagen: {message}", { message: err.message }));
    return;
  } finally {
    hidden.forEach((el, i) => { el.style.display = prevDisplay[i]; });
  }
  canvas.toBlob(blob => {
    if (!blob) { navMessage(tr("No se pudo generar la imagen.")); return; }
    downloadBlob(blob, `kite-local-${pngTimestamp()}.png`);
  }, "image/png");
}

const MeasureControl = L.Control.extend({
  options: { position: "topleft" },
  onAdd() {
    const bar = L.DomUtil.create("div", "leaflet-bar measure-bar");
    /* La ruta ocupa el sitio de la antigua "Medir l\u00EDnea" (arrastre,
       siempre dos puntos): una ruta de 2 waypoints ES una l\u00EDnea, as\u00ED
       que ya no hace falta una herramienta aparte solo para eso \u2014
       adem\u00E1s, una l\u00EDnea con arrastre no ten\u00EDa ninguna forma de a\u00F1adir
       ni de borrar un punto, algo que la ruta s\u00ED ofrece.              */
    toolButtons.route = makeToolButton(bar, "\u2933",
      tr("Medir: click para cada waypoint, doble click para terminar"), "route");
    toolButtons.circle = makeToolButton(bar, "\u25EF", tr("Medir c\u00EDrculo: arrastra del centro al borde"), "circle");
    /* El arco no es un tipo de medici\u00F3n propio: al terminar de dibujarlo
       se convierte en una ruta (ver finishArc), as\u00ED que solo la
       herramienta vive aqu\u00ED.                                         */
    toolButtons.arc = makeToolButton(bar, "\u25E0",
      tr("Medir arco: arrastra (o haz clic) del centro al inicio del arco, recorre el per\u00EDmetro "
      + "y haz clic donde acaba"), "arc");
    L.DomEvent.disableClickPropagation(bar);
    return bar;
  }
});

/* «Crear», en su propia caja como el submenú «Crear» del menú contextual
   frente a «Medir»: un hueco separa lo que mide de lo que crea.            */
const CreateControl = L.Control.extend({
  options: { position: "topleft" },
  onAdd() {
    const bar = L.DomUtil.create("div", "leaflet-bar measure-bar");
    toolButtons.polygon = makeToolButton(bar, "\u2B20",
      tr("Dibujar: click para cada v\u00E9rtice; doble click sobre el \u00FAltimo v\u00E9rtice cierra el "
      + "pol\u00EDgono, doble click fuera termina la l\u00EDnea sin cerrarla"), "polygon");

    /* Anillos de alcance, sector y pin: herramientas de UN CLIC (PLACE_TOOLS).
       Se arman con el botón, se hace clic en el mapa donde va el CENTRO y
       entonces se abren sus propiedades (el diálogo de anillos y sector con
       su vista previa, el del marcador con `isNew`), donde todavía se puede
       corregir la posición y el resto antes de guardar. Antes nacían en el
       centro de la vista y eso no servía. Mismo orden que «Crear» del menú
       contextual: polígono, anillos, sector, pin.                        */
    toolButtons.rings = makeToolButton(bar, "\u25CE",
      tr("Anillos de alcance: haz clic en el mapa en el centro de los círculos concéntricos"), "rings");
    toolButtons.sector = makeToolButton(bar, "\u25D4",
      tr("Sector: haz clic en el mapa en el centro del sector circular"), "sector");
    toolButtons.sector.classList.add("glyph-lg");
    toolButtons.pin = makeToolButton(bar, "\uD83D\uDCCD", tr("Crear un marcador: haz clic en el mapa donde ponerlo"), "pin");

    L.DomEvent.disableClickPropagation(bar);
    return bar;
  }
});

/* La imagen PNG, en su propia caja: un hueco la separa de las herramientas
   de crear (Leaflet deja 10 px entre controles de la misma esquina). Lleva
   también `.measure-bar`: se oculta en la propia imagen (HIDE_FOR_PNG).    */
const ExportPngControl = L.Control.extend({
  options: { position: "topleft" },
  onAdd() {
    const bar = L.DomUtil.create("div", "leaflet-bar measure-bar");
    const png = L.DomUtil.create("a", "", bar);
    png.href = "#";
    png.textContent = "\uD83D\uDCF7";
    png.title = tr("Exportar el visor como imagen PNG");
    png.addEventListener("click", e => { e.preventDefault(); exportMapPng(); });
    L.DomEvent.disableClickPropagation(bar);
    return bar;
  }
});
function makeToolButton(bar, glyph, title, tool) {
  const a = L.DomUtil.create("a", "", bar);
  a.href = "#";
  a.textContent = glyph;
  a.title = title;
  a.addEventListener("click", e => { e.preventDefault(); setTool(activeTool === tool ? null : tool); });
  return a;
}
map.addControl(new MeasureControl());
map.addControl(new CreateControl());
map.addControl(new ExportPngControl());

function setTool(tool) {
  if (drawing) { rootGroup.removeLayer(drawing.group); drawing = null; }
  if (polyDraft) { rootGroup.removeLayer(polyDraft.group); polyDraft = null; }
  if (arcDraft) { rootGroup.removeLayer(arcDraft.group); arcDraft = null; }
  /* Cambiar de herramienta a mitad de una ruta (antes del 2º punto: solo
     la vista previa; desde el 2º: la medición real con su diálogo
     abierto) cierra ese diálogo como un Cancelar — mismo camino que
     Escape, ver más abajo —, que borra el nodo por ser "isNew".        */
  if (routeDraft) { rootGroup.removeLayer(routeDraft.previewGroup); routeDraft = null; }
  if (routeMeasurement) { routeMeasurement = null; closeStyleDialog(false); }
  prevClickAdded = lastClickAdded = false; /* el historial es de un solo dibujo */
  /* An info panel already open (from a hover right before activating the
     tool) could sit exactly where the user needs to click to fix a
     vertex inside another polygon                                     */
  if ((tool === "polygon" || tool === "route" || PLACE_TOOLS.has(tool)) && !descDialog.hidden) {
    hideLayerInfo({ dismiss: true });
  }
  /* Leaving any drawing tool (route, polygon, or circle): the double
     click / mouseup that ends it lands right where the cursor is,
     almost always on top of some layer. See suppressNextHover above
     for why this doesn't reuse layerInfoDismissed.                   */
  if (activeTool && !tool) {
    suppressNextHover = true;
    setTimeout(() => { suppressNextHover = false; }, TOOL_EXIT_HOVER_GUARD_MS);
  }
  activeTool = tool;
  for (const [t, btn] of Object.entries(toolButtons)) btn.classList.toggle("active", t === tool);
  /* Clase de Leaflet, no estilo en línea: un estilo en línea en el
     contenedor pierde contra el "cursor: pointer" que Leaflet pone en
     cada capa interactiva bajo el ratón (.leaflet-interactive vive en
     el propio elemento de la capa —canvas, icono de marcador…—, un
     descendiente, así que su valor gana a la herencia del contenedor
     sea cual sea su origen). .leaflet-crosshair es la clase que ya trae
     leaflet.css con la regla ".leaflet-crosshair .leaflet-interactive"
     pensada justo para esto: forzar el cursor de una herramienta de
     dibujo también sobre lo que hay debajo.                           */
  map.getContainer().classList.toggle("leaflet-crosshair", !!tool);
  /* Solo el círculo y el arco dibujan ARRASTRANDO: con ellos el arrastre no
     puede ser también un pan. El polígono y la ruta añaden vértices con CLIC,
     así que dejan el pan activo (arrastrar el mapa lo desplaza sin tocar el
     dibujo: el clic que sigue a un arrastre se ignora, ver `clickWasDrag`).
     El doble click de «cerrar polígono» no debe además hacer zoom, en
     ninguno de los casos.                                                */
  if (tool) {
    if (tool === "circle" || tool === "arc") map.dragging.disable(); else map.dragging.enable();
    map.doubleClickZoom.disable();
  }
  /* Al SOLTAR una herramienta, doubleClickZoom no se reactiva a ciegas:
     puede seguir habiendo un polígono/ruta/círculo en edición al mismo
     tiempo (activeTool y vertexOwner NO son excluyentes — se puede abrir
     una herramienta de dibujo con un diálogo de propiedades ya abierto),
     y esa edición tiene el mismo derecho a mantenerlo desactivado.      */
  else { map.dragging.enable(); refreshDoubleClickZoom(); }
}

/* Reportado: insertar dos vértices seguidos (Mayús+clic) mientras se
   edita un polígono hacía zoom — el doble click de "cerrar polígono"
   ya se sabía que no debía hacer zoom DURANTE EL DIBUJO (arriba), pero
   nadie apagaba doubleClickZoom durante la EDICIÓN post-creación de un
   polígono/ruta (vertexOwner) ni la de un círculo (su arrastre no pasa
   por vertexOwner). Una única función que mira TODO lo que puede
   estar activo a la vez, en vez de un apagar/encender independiente en
   cada sitio que se pisaría entre sí (ver el comentario de arriba).    */
function anyEditModeActive() {
  if (activeTool || vertexOwner) return true;
  return styleKindOpen === "measure" && !styleDialog.hidden && styleTargets.length === 1
    && styleTargets[0]._measure && styleTargets[0]._measure.type === "circle";
}
function refreshDoubleClickZoom() {
  if (anyEditModeActive()) map.doubleClickZoom.disable();
  else map.doubleClickZoom.enable();
}
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (perfRun) { stopPerfTest(); return; } /* it covers everything */
  /* Escape closes open dialogs first; otherwise cancels tool/selection */
  if (!ctxMenuEl.hidden) { closeCtxMenu(); return; }
  /* La confirmación de borrar varias capas está encima de todo lo demás */
  if (!deleteConfirmDialog.hidden) { closeDeleteConfirm(); return; }
  if (!shortcutsDialog.hidden) { toggleShortcuts(); return; }
  if (!logDialog.hidden) { toggleLog(); return; }
  if (!urlDialog.hidden) { closeUrlDialog(); return; }
  if (isHoursDialogOpen()) { closeHoursDialog(); return; }
  if (isRangeDialogOpen()) { cancelRangeDialog(); return; }
  /* Picking an end of an itinerary: Escape gives up the pick, not the dialog */
  if (activeTool === "route-from" || activeTool === "route-to") { setTool(null); return; }
  if (isRouteDialogOpen()) { closeRouteDialog(); return; }
  if (isAttrStyleOpen()) { cancelAttrStyleDialog(); return; }
  if (isAttrDialogOpen()) { closeAttrDialog(); return; }
  if (!descDialog.hidden) { hideLayerInfo({ dismiss: true }); return; }
  if (!geocalcDialog.hidden) { toggleGeocalcDialog(); return; }
  if (!profileDialog.hidden) { closeProfileDialog(); return; }
  if (isPerfResultsOpen()) { closePerfResults(); return; }
  if (isScreeningPanelOpen()) { closeScreeningPanels(); return; }
  if (!colorPicker.hidden) { cancelColorPicker(); return; }
  if (!iconPicker.hidden) { cancelIconPicker(); return; }
  if (!mobileDialog.hidden) { closeMobileNotice("nav"); return; }
  if (isWhatsNewOpen()) { closeWhatsNew(); return; }
  if (!ktpDialog.hidden) { closeKtpPicker(false); return; }
  if (!kdpDialog.hidden) { closeKdpPicker(false); return; }
  if (!gnpDialog.hidden) { closeGnpPicker(null); return; }
  if (!restoreDialog.hidden) { closeRestoreConfirm(); return; } /* encima de Propiedades */
  if (!propsDialog.hidden) { cancelPropsDialog(); return; }
  if (!shDialog.hidden) { closeShCredsDialog(); return; }
  if (!userBaseDeleteDialog.hidden) { closeUserBaseDeleteConfirm(); return; }
  if (!userBaseDialog.hidden) { closeUserBaseDialog(); return; }
  if (!pointsDialog.hidden) { closePointsDialog(); return; }
  /* La lista de mapas base, flotando sobre el visor: lo último que se cierra
     antes de tocar herramienta y selección (un diálogo la tapa, no al revés) */
  if (!baseControl._list.hidden) { closeBasePanel(); return; }
  /* Cancelar a medio dibujar una ruta (closeStyleDialog(false) borra el
     nodo por ser "isNew", mismo camino que un pin recién creado, y
     además sale de la herramienta) vive dentro de closeStyleDialog
     mismo, `44-dialogs.js`: cubre así también cerrar con los propios
     botones del diálogo, no solo Escape.                              */
  if (!styleDialog.hidden) { closeStyleDialog(false); return; }
  setTool(null);
  clearSelection();
  /* Un corte sin pegar se cancela: nada se ha movido todavía */
  if (clipboard && clipboard.move) {
    for (const li of clipboard.cut) if (li.isConnected) nodeRow(li).classList.remove("cut");
    clipboard = null;
  }
});

/* Creación con un solo arrastre: mousedown fija el origen y al soltar
   queda fijado el destino, viendo la medición en vivo. Solo el círculo
   sigue este camino — una línea de dos puntos es ahora una ruta más,
   creada por clicks (ver la herramienta "route").                    */
map.on("mousedown", e => {
  if (drawing || activeTool !== "circle") return;
  L.DomEvent.preventDefault(e.originalEvent);
  drawing = buildMeasurement(activeTool, e.latlng, e.latlng);
});
map.on("zoomend", () => coordsControl.updateZoom());
map.on("mousemove", e => {
  if (!drawing) return;
  drawing.mDest.setLatLng(e.latlng);
  updateMeasurement(drawing);
});
L.DomEvent.on(document, "mouseup", () => {
  if (!drawing) return;
  const m = drawing;
  drawing = null;
  setTool(null);
  if (map.distance(m.mOrigin.getLatLng(), m.mDest.getLatLng()) < 1) {
    rootGroup.removeLayer(m.group); /* arrastre de <1 m: click accidental */
    return;
  }
  finalizeMeasurement(m);
});

/* ---------- Arco ----------
   Tres gestos: centro, inicio (el punto del radio, que fija tambi\u00E9n la
   orientaci\u00F3n) y fin, recorriendo el per\u00EDmetro desde el inicio. Los dos
   primeros valen como un arrastre o como dos clics; el \u00FAltimo es un
   clic. El sentido lo da el movimiento del rat\u00F3n (unwrapSweep), as\u00ED que
   caben arcos de m\u00E1s de 180\u00B0 en cualquier sentido. Todo esto es solo una
   vista previa (arcDraft): al terminar se trocea en `arcSegments`
   tramos y se guarda como una RUTA normal, sin recordar centro, radio ni
   apertura.                                                            */
const ARC_COLOR = "#db2777";
const ARC_MIN_RADIUS_M = 1;       /* menos es un clic accidental, no un radio */
const ARC_MIN_SWEEP_DEG = 0.5;    /* menos no es un arco                      */
let arcDraft = null; /* { center, start, phase: "radius"|"sweep", sweep, prevBrg, group, \u2026 } | null */

const arcPreviewDot = ll => L.circleMarker(ll, {
  radius: 5, color: "#fff", weight: 2, fillColor: ARC_COLOR, fillOpacity: 1, interactive: false
});

function startArcDraft(center) {
  const label = L.tooltip({ permanent: true, direction: "top", className: "measure-label" });
  label.setLatLng(center);
  label.setContent("");
  const d = {
    center, start: center, phase: "radius", sweep: 0, prevBrg: 0,
    circle: L.circle(center, { color: ARC_COLOR, weight: 1, fill: false, dashArray: MEASURE_DASH,
      radius: 0.1, interactive: false }),
    radiusLine: L.polyline([center, center], { color: ARC_COLOR, weight: 2, dashArray: MEASURE_DASH,
      interactive: false }),
    arc: L.polyline([], { color: ARC_COLOR, weight: 3, interactive: false }),
    hCenter: arcPreviewDot(center), hStart: arcPreviewDot(center), hEnd: arcPreviewDot(center),
    label
  };
  d.group = L.featureGroup([d.circle, d.radiusLine, d.hCenter, d.hStart, label]).addTo(rootGroup);
  return d;
}

function updateArcDraft(d) {
  const r = map.distance(d.center, d.start);
  const startBrg = bearingDeg(d.center, d.start);
  d.circle.setRadius(Math.max(r, 0.1));
  d.radiusLine.setLatLngs([d.center, d.start]);
  d.hStart.setLatLng(d.start);
  let txt = `${fmtUnitDist(r, measureUnit)} \u00B7 ${startBrg.toFixed(1)}\u00B0`;
  let at = d.start;
  if (d.phase === "sweep") {
    const pts = arcPoints(d.center, r, startBrg, d.sweep, arcSegments);
    d.arc.setLatLngs(pts);
    d.hEnd.setLatLng(pts[pts.length - 1]);
    const endBrg = ((startBrg + d.sweep) % 360 + 360) % 360;
    txt += ` \u2192 ${endBrg.toFixed(1)}\u00B0 (${d.sweep >= 0 ? "+" : "\u2212"}${Math.abs(d.sweep).toFixed(1)}\u00B0)`;
    at = pts[pts.length >> 1];
  }
  d.label.setLatLng(at);
  d.label.setContent(txt);
}

/* Fin del recorrido del radio: a partir de aqu\u00ED el rat\u00F3n barre el arco */
function beginArcSweep(d) {
  d.phase = "sweep";
  d.prevBrg = bearingDeg(d.center, d.start);
  d.group.addLayer(d.arc);
  d.group.addLayer(d.hEnd);
  updateArcDraft(d);
}

/* Etiquetas de tramo APAGADAS al crear: decenas de tooltips permanentes sobre un
   arco de unos pocos kil\u00F3metros lo taparían entero. Se pueden encender
   desde el di\u00E1logo de propiedades de la ruta resultante.            */
function finishArc(d) {
  const r = map.distance(d.center, d.start);
  const pts = arcPoints(d.center, r, bearingDeg(d.center, d.start), d.sweep, arcSegments);
  setTool(null); /* retira la vista previa */
  const m = buildRouteMeasurement(pts.map(p => ({ lat: p.lat, lng: p.lng })),
    { ...defaultMeasureStyle("route"), showLabels: false });
  finalizeRouteMeasurement(m, "arc");
}

map.on("mousedown", e => {
  if (arcDraft || activeTool !== "arc") return;
  L.DomEvent.preventDefault(e.originalEvent);
  arcDraft = startArcDraft(e.latlng);
});
map.on("mousemove", e => {
  const d = arcDraft;
  if (!d) return;
  if (d.phase === "radius") {
    d.start = e.latlng;
  } else {
    const brg = bearingDeg(d.center, e.latlng);
    d.sweep = unwrapSweep(d.sweep, d.prevBrg, brg);
    d.prevBrg = brg;
  }
  updateArcDraft(d);
});
L.DomEvent.on(document, "mouseup", e => {
  const d = arcDraft;
  if (!d || clickOnControl(e.target)) return;
  if (d.phase === "radius") {
    /* Un clic sin arrastre deja el radio a medias (start == center): el
       siguiente clic lo fija. Solo un radio de verdad pasa a la fase 2. */
    if (map.distance(d.center, d.start) >= ARC_MIN_RADIUS_M) beginArcSweep(d);
    return;
  }
  if (Math.abs(d.sweep) < ARC_MIN_SWEEP_DEG) {
    navMessage(tr("Recorre el per\u00EDmetro hasta donde debe acabar el arco y haz clic."));
    return; /* sigue dibujando */
  }
  finishArc(d);
});

/* El punto visible vive en un <span> INTERIOR, no en el <div> raíz del
   propio divIcon: ver el comentario largo de ".measure-handle
   .measure-dot" en styles.css para el porqué (el <div> raíz es el
   mismo elemento que Leaflet posiciona con un transform EN LÍNEA, que
   siempre gana a cualquier transform de hoja de estilos puesto ahí).  */
const MEASURE_DOT_HTML = '<span class="measure-dot"></span>';

/* Manejador de origen/destino: `editable` decide el aspecto inicial
   (círculo blanco pequeño, sin cursor propio; o el círculo grande con
   cursor "move" de siempre) — ver ".vertex-editable" en styles.css y
   `setMeasureHandlesEditable`, que la alterna después según si el
   diálogo de esa medición está abierto. Los manejadores de un polígono
   nacen ya editables porque solo existen mientras se editan; los de una
   ruta o un círculo nacen pasivos, porque son permanentes y arrancan
   sin ningún diálogo abierto.                                          */
function makeHandle(latlng, editable = false) {
  return L.marker(latlng, {
    icon: L.divIcon({
      className: "measure-handle" + (editable ? " vertex-editable" : ""),
      html: MEASURE_DOT_HTML,
      iconSize: [12, 12]
    })
  });
}

/* Estilo de partida de una medición nueva. Una ruta nunca se rellena
   (no encierra ninguna superficie); un círculo sí, muy translúcido para
   no tapar el mapa. A partir de aquí es un estilo de trazo normal y
   corriente, editable desde el diálogo de propiedades como el de
   cualquier polígono, y por eso se guarda con el nodo.               */
/* 0,10 y no 0,08: el control del diálogo va de 0 a 1 a pasos de 0,05, y
   un valor fuera de esa rejilla lo redondea el propio navegador al
   asignarlo, así que abrir el diálogo y aceptar sin tocar nada cambiaba
   la opacidad por su cuenta. La diferencia no se ve; el cambio
   silencioso sí molestaba.                                            */
const defaultMeasureStyle = type => type === "circle"
  ? { color: MEASURE_COLORS.circle, weight: 2, fillOpacity: 0.1 }
  : { color: MEASURE_COLORS.route, weight: 3, fill: false };

/* El guion del trazo de medición no es estilo editable: es lo que lo
   distingue de un trazo dibujado a mano. setStyle no lo toca (Leaflet
   fusiona opciones), así que sobrevive a cualquier cambio del diálogo.
   Lo llevan el círculo y la ruta, por el mismo motivo.               */
const MEASURE_DASH = "6 4";

/* Waypoints de CUALQUIER medición, en la forma en que se guardan
   (array de {lat,lng}): el círculo siempre tiene dos —centro y borde,
   el mismo significado que los antiguos a/b—, una ruta tiene los que
   tenga. Se lee en vivo de los manejadores, nunca se cachea, por lo
   mismo que ya explica serializeNode: son arrastrables
   aunque la fila no exista todavía.                    */
function measureWaypoints(m) {
  const handles = m.type === "route" ? m.handles : [m.mOrigin, m.mDest];
  return handles.map(h => { const p = h.getLatLng(); return { lat: p.lat, lng: p.lng }; });
}

/* Alterna la visibilidad de las etiquetas de distancia/rumbo de una
   medición (style.showLabels) sin destruir los L.Tooltip: se quitan o
   se ponen del propio featureGroup. updateMeasurement/
   updateRouteMeasurement siguen llamando setLatLng/setContent en cada
   recálculo aunque el tooltip no esté añadido al mapa — Leaflet solo
   toca el DOM si el tooltip tiene _map, así que no lanza excepción.   */
function setMeasureLabelsVisible(m, on) {
  const labels = m.type === "route" ? m.legLabels : [m.label];
  for (const t of labels) {
    const has = m.group.hasLayer(t);
    if (on && !has) m.group.addLayer(t);
    else if (!on && has) m.group.removeLayer(t);
  }
}

/* ---------- Vértices editables (arrastrar + borrar) ----------
   Mecánica compartida por el borrador de dibujo/ruta (polyDraft) y por
   la edición de una medición o un polígono YA creados. Sin estado
   propio: cada llamador decide qué significa "moverse" (onMove) y qué
   hacer al soltar (onDrop).
   - Durante el dibujo, `requireCtrl` es false: el mapa ya tiene
     dragging.disable() mientras una herramienta está activa (setTool),
     así que un arrastre normal sobre un manejador no compite con hacer
     pan y no hace falta ningún modificador.
   - `requireCtrl` true exigiría Ctrl+arrastre para empezar. Era el
     gesto de editar una forma YA creada; hoy ningún llamador lo pide:
     tras terminar, mover un vértice (o el centro/borde de un círculo)
     es un arrastre sin más, con el diálogo de propiedades de ESE nodo
     abierto.
   - `canStart`, opcional: comprobado ANTES de capturar nada, así un
     Ctrl+clic sin owner activo no llega a deshabilitar `map.dragging`
     ni a dejar el gesto a medias. Un polígono no lo necesita —sus
     manejadores solo existen mientras hay owner, así que ya están
     gateados por pura existencia—; una ruta sí, porque los suyos son
     permanentes (ver `wireRouteHandle`, más abajo).                   */
function attachVertexDrag(handle, requireCtrl, onMove, onDrop, canStart) {
  handle.on("mousedown", ev => {
    const oe = ev.originalEvent;
    if (requireCtrl && !oe.ctrlKey && !oe.metaKey) return; /* sin Ctrl, el mapa hace pan */
    if (canStart && !canStart()) return;
    L.DomEvent.stop(oe);
    /* Gestionar map.dragging es independiente de si hace falta Ctrl para
       EMPEZAR el gesto. Se apaga durante el arrastre SOLO si el pan está
       activo (`enabled()`): con el círculo o el arco armados setTool ya lo
       desactivó para toda la sesión y reactivarlo aquí lo dejaría encendido
       a mitad de dibujo al soltar el vértice; con el polígono, la ruta o sin
       herramienta (edición de una forma ya creada) está activo y nadie más
       lo gestiona, así que hace falta aquí — sin esto el mapa competiría por
       el mismo gesto, y ese arrastre-de-mapa a medias es lo que suprimía el
       "dblclick" que seguía (reportado como "doble click no hace zoom en
       modo edición").                                                      */
    const manageDragging = map.dragging.enabled();
    if (manageDragging) map.dragging.disable();
    const move = e => { handle.setLatLng(e.latlng); onMove(e.latlng); };
    const up = () => {
      map.off("mousemove", move);
      L.DomEvent.off(document, "mouseup", up);
      if (manageDragging) map.dragging.enable();
      if (onDrop) onDrop();
    };
    map.on("mousemove", move);
    L.DomEvent.on(document, "mouseup", up);
  });
}

/* La única medición de dos puntos que queda es el círculo: una línea
   de dos puntos es ahora una ruta de dos waypoints (ver buildRouteMeasurement). */
function buildMeasurement(type, a, b, style = null) {
  const s = normalizePathStyle(style || defaultMeasureStyle(type));
  const mOrigin = makeHandle(a);
  const mDest = makeHandle(b);
  const geom = L.circle(a, { ...s, radius: Math.max(map.distance(a, b), 0.1) });
  const label = L.tooltip({ permanent: true, direction: "top", className: "measure-label" });

  const m = { type, geom, label, mOrigin, mDest, style: s, treeLabel: null, treeName: null };
  /* La etiqueta debe tener posición y contenido ANTES de ir al mapa */
  updateMeasurement(m);
  m.group = L.featureGroup([geom, label, mOrigin, mDest]).addTo(rootGroup);
  setMeasureLabelsVisible(m, s.showLabels);
  return m;
}

function finalizeMeasurement(m) {
  attachCircleHandleDrag(m, m.mOrigin, true);
  attachCircleHandleDrag(m, m.mDest, false);
  addMeasureNode(m);
}

/* Arrastrar el centro o el borde de un círculo YA NO exige Ctrl —por
   uniformidad con un vértice de ruta o de polígono, que perdieron esa
   exigencia antes (ver "Selección de vértice" en CLAUDE.md); reportado
   explícitamente para que el gesto sea el mismo en los tres casos: un
   arrastre sin más. El borde cambia el radio; el centro traslada el
   círculo completo conservando radio y rumbo. Como una ruta o un
   polígono, sigue exigiendo tener el diálogo de propiedades de ESTA
   medición abierto (bug reportado en su día: antes se podía mover
   siempre, sin ningún diálogo) — un círculo no tiene "vértices"
   plurales que gestionar con un `vertexOwner`, así que aquí basta
   comprobar `styleDialogShows` directamente, en vez de pasar por
   `attachVertexDrag` como sí hacen ruta y polígono.
   NO se delega en `attachVertexDrag`: su `move` ya reposiciona el
   propio `handle` (`handle.setLatLng(e.latlng)`) ANTES de llamar a su
   `onMove`, y la foto `saved` (rumbo+distancia del círculo) tiene que
   tomarse en el `mousedown`, con la posición TODAVÍA sin tocar — si se
   calculara dentro de `onMove` ya leería una posición desplazada desde
   el primer movimiento, y el centro/radio saldrían mal en ese primer
   gesto. Se mantiene el propio mousedown/mousemove/mouseup, solo
   copiando de `attachVertexDrag` el desacople de `map.dragging` de la
   tecla modificadora (`manageDragging = !activeTool`, en vez de
   `map.dragging.disable()` incondicional): sin él, el mapa competiría
   por el mismo gesto de arrastre y se perdería el siguiente doble
   click (zoom) — la misma trampa ya documentada y resuelta para
   ruta/polígono al quitarles Ctrl.                                    */
function attachCircleHandleDrag(m, handle, isOrigin) {
  handle.on("mousedown", ev => {
    const oe = ev.originalEvent;
    if (!styleDialogShows(m.treeLabel && m.treeLabel.closest("li"))) return;
    L.DomEvent.stop(oe);
    const manageDragging = map.dragging.enabled();
    if (manageDragging) map.dragging.disable();

    const translateCircle = isOrigin && m.type === "circle";
    const saved = translateCircle ? {
      brg: bearingDeg(m.mOrigin.getLatLng(), m.mDest.getLatLng()),
      dist: map.distance(m.mOrigin.getLatLng(), m.mDest.getLatLng())
    } : null;

    const onMove = e => {
      handle.setLatLng(e.latlng);
      if (translateCircle) m.mDest.setLatLng(destPoint(e.latlng, saved.brg, saved.dist));
      updateMeasurement(m);
    };
    const onUp = () => {
      map.off("mousemove", onMove);
      L.DomEvent.off(document, "mouseup", onUp);
      if (manageDragging) map.dragging.enable();
      scheduleSave();
    };
    map.on("mousemove", onMove);
    L.DomEvent.on(document, "mouseup", onUp);
  });
  /* Un círculo no borra nada con clic derecho (no hay "vértice" que
     quitar, solo centro y borde): siempre debe abrir el menú
     contextual normal, con o sin diálogo abierto — a diferencia de un
     manejador de ruta/polígono, que sí tiene un borrado que hacer.    */
  handle.on("contextmenu", openCtxMenuFromMouseEvent);
}

/* Recalcula geometría y etiqueta (distancia geodésica + rumbo). Único
   punto de paso de todo recálculo de una medición (círculo aquí, ruta
   vía updateRouteMeasurement), así que es también el sitio
   correcto para refrescar su diálogo de propiedades si está abierto
   mostrando ESTA medición — ver refreshOpenMeasureDialog más abajo:
   sin esto, arrastrar un extremo con el diálogo abierto solo se veía
   reflejado en el mapa, no en las cifras del propio diálogo, hasta
   cerrarlo y volver a abrirlo.                                        */
function updateMeasurement(m) {
  if (m.type === "route") { updateRouteMeasurement(m); refreshOpenMeasureDialog(m); return; }
  const a = m.mOrigin.getLatLng(), b = m.mDest.getLatLng();
  const dist = map.distance(a, b); /* haversine sobre la esfera terrestre */
  const brg = bearingDeg(a, b);
  /* En la unidad que el usuario tenga elegida en el diálogo de
     propiedades (measureUnit), no en métrico Y náutico a la vez: la
     etiqueta del visor y la fila del árbol dicen lo mismo que el
     diálogo. El rumbo va siempre en grados.                          */
  const txt = `${fmtUnitDist(dist, measureUnit)} \u00B7 ${brg.toFixed(1)}\u00B0`;

  m.geom.setLatLng(a);
  m.geom.setRadius(Math.max(dist, 0.1));
  m.label.setLatLng(a);
  m.label.setContent(txt);
  if (m.treeLabel) m.treeLabel.textContent = `${m.treeName} \u2014 ${txt}`;
  refreshOpenMeasureDialog(m);
}

/* Ruta: una l\u00ednea de N waypoints, con distancia y rumbo por TRAMO \u2014no
   solo el total\u2014 y una etiqueta por tramo, exactamente igual que la de
   una l\u00ednea de dos puntos, en el punto medio geod\u00e9sico de ESE tramo. */
function updateRouteMeasurement(m) {
  const pts = m.handles.map(h => h.getLatLng());
  m.geom.setLatLngs(pts);
  let total = 0;
  m.legs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dist = map.distance(pts[i], pts[i + 1]);
    const brg = bearingDeg(pts[i], pts[i + 1]);
    total += dist;
    m.legs.push({ dist, brg });
    m.legLabels[i].setLatLng(midPoint(pts[i], pts[i + 1]));
    /* El n\u00famero de tramo, primero: para poder correlacionar de un
       vistazo con el desglose del di\u00e1logo de propiedades
       (renderMeasureValues, 44-dialogs.js, que ya numera igual).      */
    m.legLabels[i].setContent(tr("Tramo {n}: {dist} \u00b7 {brg}\u00b0", { n: i + 1, dist: fmtUnitDist(dist, measureUnit), brg: brg.toFixed(1) }));
  }
  m.totalDist = total;
  if (m.treeLabel) {
    m.treeLabel.textContent = trn(m.legs.length,
      "{name} \u2014 {dist} total, {n} tramo", "{name} \u2014 {dist} total, {n} tramos",
      { name: m.treeName, dist: fmtUnitDist(total, measureUnit) });
  }
}

/* Repinta la etiqueta de TODAS las mediciones tras cambiar la unidad en
   el diálogo de propiedades. Alcanza también los registros pendientes
   (li._pending) de las carpetas nunca desplegadas: su capa está en el
   mapa con su etiqueta aunque no tenga fila —la visibilidad no depende
   del panel—, así que sin esto quedarían escritas en la unidad anterior
   hasta que alguien las desplegara. Mismo barrido que nextNumberedName,
   y por el mismo motivo.                                              */
function refreshMeasureLabels() {
  const walkRecords = recs => {
    for (const r of recs) {
      if (r.children) walkRecords(r.children);
      else if (r.t === "measure") updateMeasurement(r._m);
    }
  };
  for (const li of treeEl.querySelectorAll("li")) {
    if (li._measure) updateMeasurement(li._measure);
    if (li._pending) walkRecords(li._pending);
  }
}

/* Sección "Mediciones" y nodo de cada medición en la navegación */
function ensureMeasureSection() {
  if (measureLi && measureLi.isConnected) return nodeUl(measureLi);
  measureLi = makeNode({ name: tr("Mediciones"), isFile: true, appSection: true });
  ensureRootUl().appendChild(measureLi);
  return nodeUl(measureLi);
}

function makeMeasureLi(m) {
  const li = makeNode({
    name: m.treeName,
    layer: m.group,
    /* Sí tiene diálogo de propiedades: color, grosor, relleno del
       círculo y la lectura de sus medidas (ver openStyleDialog). El
       estilo va al nodo, que es quien lo serializa.                  */
    style: m.style,
    onRename: v => { m.treeName = v; updateMeasurement(m); },
    onDelete: () => {
      if (measureLi && !nodeUl(measureLi).children.length) deleteNode(measureLi);
    }
  });
  li._measure = m; /* para serializar la medición (tipo + origen + destino) */
  m.treeLabel = li.querySelector(":scope > .node-row > label");
  return li;
}

/* `kind` es lo que el usuario cree que ha creado: un arco ES una ruta
   (m.type), pero se nombra y se deshace como arco.                    */
const MEASURE_NAMES = { circle: tr("C\u00EDrculo"), route: tr("Ruta"), arc: tr("Arco") };
const MEASURE_UNDO = { circle: tr("crear c\u00EDrculo"), route: tr("crear ruta"), arc: tr("crear arco") };

function addMeasureNode(m, kind = m.type) {
  pushUndo(MEASURE_UNDO[kind]);
  const ul = ensureMeasureSection();
  m.treeName = nextNumberedName(MEASURE_NAMES[kind]);
  const mli = makeMeasureLi(m);
  ul.appendChild(mli);
  refreshAncestorChecks(mli);
  updateMeasurement(m); /* rellena el texto del árbol */
  scheduleSave();
}

/* Reconstruye una medición guardada (usado al restaurar el árbol), como
   registro pendiente: construye la geometría Leaflet y decide su alta en
   rootGroup (independiente del panel), pero no toca el DOM todavía —
   ver materializeRecords, que hace `makeMeasureLi(rec._m)` cuando la
   fila llega a existir de verdad.                                      */
function buildMeasureRecord(n) {
  /* Una "línea" guardada antes de retirar esa herramienta se restaura
     como ruta de 2 waypoints — son la misma geometría por debajo, y así
     hereda sin más las capacidades nuevas (seleccionar, insertar,
     borrar). El mtype devuelto ya es "route": la próxima vez que se
     guarde, la conversión queda hecha, sin tocar TREE_SCHEMA (la forma
     del registro, `{mtype, waypoints}`, no cambia en absoluto).       */
  const mtype = n.mtype === "line" ? "route" : n.mtype;
  let m;
  if (mtype === "route") {
    m = buildRouteMeasurement(n.waypoints, n.style);
    for (const h of m.handles) wireRouteHandle(m, h);
  } else {
    m = buildMeasurement(mtype, L.latLng(n.waypoints[0].lat, n.waypoints[0].lng),
      L.latLng(n.waypoints[1].lat, n.waypoints[1].lng), n.style);
    attachCircleHandleDrag(m, m.mOrigin, true);
    attachCircleHandleDrag(m, m.mDest, false);
  }
  m.treeName = n.name;
  if (!n.checked) rootGroup.removeLayer(m.group); /* buildMeasurement/buildRouteMeasurement la añaden siempre */
  /* Sin waypoints propios en el registro: los manejadores son
     arrastrables directamente sobre el mapa aunque la
     fila siga pendiente (no hace falta el diálogo de estilos ni
     ninguna fila para editar una medición), así que la posición se lee
     siempre en vivo de _m (ver serializePendingRecords) en vez de
     cachearse aquí y arriesgarse a quedar obsoleta.                   */
  return { t: "measure", name: n.name, checked: !!n.checked, mtype,
           style: m.style, _m: m, _layer: m.group };
}

/* Lo que el diálogo de propiedades enseña de una medición. Un círculo
   tiene radio, perímetro, área y orientación; una ruta, el total y el desglose por tramo
   (m.legs, ya recalculado por updateRouteMeasurement). Se lee en vivo
   de los manejadores, que son arrastrables con Ctrl mientras el
   diálogo está abierto.                                              */
function measurementValues(m) {
  if (m.type === "route") {
    return { circle: false, route: true, dist: m.totalDist, area: null, brg: null, legs: m.legs };
  }
  const dist = map.distance(m.mOrigin.getLatLng(), m.mDest.getLatLng());
  /* El centro, para poder verlo en el diálogo (pedido explícitamente):
     es literalmente la posición del manejador de origen. La orientación
     es el rumbo centro → borde, el mismo que ya enseña la etiqueta del
     mapa; el perímetro, el del círculo menor sobre la esfera.          */
  return { circle: true, dist, area: capArea(dist), perim: circlePerimeter(dist),
           brg: bearingDeg(m.mOrigin.getLatLng(), m.mDest.getLatLng()),
           center: m.mOrigin.getLatLng() };
}

/* ================= Dibujo de polígono a mano =================
   Click añade cada vértice, doble click lo cierra. El navegador compone
   un doble click como dos "click" seguidos de un "dblclick": el segundo
   click de ese par también dispara el listener de "click" de más abajo,
   pero como su objetivo es (casi siempre) el propio manejador recién
   creado por el primer click —o uno ya existente, si se cierra haciendo
   doble click sobre el último vértice—, el guardia ".measure-handle" de
   ese listener ya lo descarta sin añadir nada: no hace falta (ni se debe)
   quitar ningún vértice al recibir "dblclick". Quitar el último a ciegas
   fue justo el bug reportado: si las dos pulsaciones del doble click
   caían sobre un manejador ya existente, ninguna añadía vértice nuevo, y
   aun así se borraba el último real, el que se quería conservar al
   cerrar. A diferencia de las mediciones, no es un nuevo tipo de
   registro serializado: al cerrar se convierte en un L.polygon normal
   con estilo propio, así que reutiliza el camino genérico t:"layer"
   (geo + style) sin cambios en la persistencia.                       */
/* Preview as a POLYLINE, not a polygon: the shape is only closed if the
   user finishes on a vertex, so a filled preview drawing the closing
   edge would promise a closed ring the gesture may never produce.     */
const POLY_PREVIEW_STYLE = { color: "#16a34a", weight: 2, dashArray: "6 4" };
const POLYGONS_SECTION = tr("Polígonos");

function addPolyVertex(latlng) {
  if (activeTool === "route") { addRouteVertex(latlng); return; }
  if (!polyDraft) {
    const poly = L.polyline([latlng], POLY_PREVIEW_STYLE);
    polyDraft = { vertices: [latlng], handles: [], poly, group: L.featureGroup([poly]).addTo(rootGroup) };
  } else {
    polyDraft.vertices.push(latlng);
  }
  const h = makeHandle(latlng, true);
  h.on("contextmenu", ev => { L.DomEvent.stop(ev.originalEvent); removePolyVertex(h); });
  /* Mover un vértice ANTES de cerrar: sin Ctrl. attachVertexDrag apaga el
     pan del mapa mientras dura el arrastre del vértice (con el polígono
     el mapa SÍ se puede desplazar, ver setTool), así que no compite. El
     índice se busca en el momento del arrastre, no se captura aquí:
     borrar un vértice de en medio desplaza los que le siguen.        */
  attachVertexDrag(h, false, ll => {
    const i = polyDraft.handles.indexOf(h);
    if (i === -1) return;
    polyDraft.vertices[i] = ll;
    polyDraft.poly.setLatLngs(polyDraft.vertices);
  }, null);
  polyDraft.handles.push(h);
  polyDraft.group.addLayer(h);
  polyDraft.poly.setLatLngs(polyDraft.vertices);
}

/* Crear una ruta se comporta como editarla (ver el comentario de
   routeDraft/routeMeasurement, arriba): desde el 2º punto, cada click
   añade un waypoint a la medición REAL con `insertRouteWaypoint`, la
   misma función que ya usa Mayús+clic al editar una ruta existente — el
   diálogo de propiedades, abierto desde ese 2º punto, repinta sus
   cifras al momento porque `updateMeasurement` ya llama a
   `refreshOpenMeasureDialog`, sin nada nuevo que cablear aquí.         */
function addRouteVertex(latlng) {
  if (routeMeasurement) {
    /* Defensa ante un cierre externo del diálogo (p.ej. abrir el de otra
       capa desde su botón 🎨, que cancela el que estuviera abierto): si
       el nodo ya no cuelga del árbol, la medición está muerta y este
       click debe tratarse como el primero de una ruta nueva.           */
    const li = routeMeasurement.treeLabel && routeMeasurement.treeLabel.closest("li");
    if (!li || !li.isConnected) routeMeasurement = null;
  }
  if (routeMeasurement) {
    insertRouteWaypoint(routeMeasurement, routeMeasurement.handles[routeMeasurement.handles.length - 1], latlng);
    return;
  }
  if (routeDraft) {
    const m = buildRouteMeasurement([
      { lat: routeDraft.first.lat, lng: routeDraft.first.lng },
      { lat: latlng.lat, lng: latlng.lng }
    ]);
    rootGroup.removeLayer(routeDraft.previewGroup);
    routeDraft = null;
    routeMeasurement = m;
    finalizeRouteMeasurement(m);
    openStyleDialog(m.treeLabel.closest("li"), { isNew: true, focus: false });
    return;
  }
  /* Primer punto: solo una vista previa, sin medición todavía — un tramo
     necesita dos extremos, así que no hay nada real que editar aún.    */
  const h = makeHandle(latlng, true);
  routeDraft = { first: latlng, previewGroup: L.featureGroup([h]).addTo(rootGroup) };
}

/* Click derecho sobre un vértice (o Supr, ver el keydown más abajo) lo
   quita del borrador en curso.                                        */
function removePolyVertex(handle) {
  if (!polyDraft) return;
  const i = polyDraft.handles.indexOf(handle);
  if (i === -1) return;
  polyDraft.handles.splice(i, 1);
  polyDraft.vertices.splice(i, 1);
  polyDraft.group.removeLayer(handle);
  if (!polyDraft.vertices.length) { rootGroup.removeLayer(polyDraft.group); polyDraft = null; return; }
  polyDraft.poly.setLatLngs(polyDraft.vertices);
}

/* `closed` decides the shape: finishing ON a vertex closes the ring
   (L.polygon), finishing on empty map leaves it open (L.polyline). An
   open shape needs only two vertices, the same threshold an imported
   <LineString> uses; a ring still needs three.
   Una ruta (medición) nunca se cierra en anillo en esta primera
   versión: `closed` se ignora y siempre termina abierta, sea cual sea
   el punto donde caiga el doble click.                                */
function finishPolygon(closed) {
  const min = closed ? 3 : 2;
  if (polyDraft.vertices.length < min) {
    navMessage(closed
      ? tr("Faltan vértices para cerrar el polígono (mínimo 3).")
      : tr("Faltan vértices para terminar la línea (mínimo 2)."));
    return; /* sigue dibujando: no se descarta lo ya puesto */
  }
  pushUndo(closed ? tr("crear polígono") : tr("crear línea"));
  /* Solo contorno, sin relleno: se ve el mapa debajo nada más cerrarlo;
     el relleno es cosa del diálogo de estilos si hace falta.          */
  const style = normalizePathStyle({ fill: false });
  /* Sin punto de cierre duplicado: L.Polygon lo quitaría de todos modos
     al construirse (Leaflet nunca lo conserva). Una forma cerrada aquí
     lo está por construcción; una abierta NO, y por eso polygonMeasures
     distingue ahora ambos casos en vez de darlo por cerrado.          */
  const layer = (closed ? L.polygon : L.polyline)(polyDraft.vertices, style).addTo(rootGroup);
  const li = makeNode({ name: nextNumberedName(closed ? tr("Polígono") : tr("Línea")), layer, style });
  ensureNamedSection(POLYGONS_SECTION).appendChild(li);
  refreshAncestorChecks(li);
  rootGroup.removeLayer(polyDraft.group);
  polyDraft = null;
  setTool(null);
  scheduleSave();
  highlightNode(li); /* deja el foco de la navegación en el nodo recién creado */
}

/* Terminar una ruta ya NO construye nada aquí: desde el 2º punto la
   medición real y su nodo ya existen (`addRouteVertex`), con su diálogo
   de propiedades abierto y en vivo. Terminar con doble click se
   comporta como pulsar "Aceptar" en ese mismo diálogo: guarda el
   estilo/nombre del borrador y CIERRA, dando una señal visual clara de
   que la edición ha terminado (antes se quedaba abierto sin más,
   reportado como confuso). Invariante: mientras `routeMeasurement` no
   es null, el diálogo está SIEMPRE abierto mostrando exactamente esta
   ruta (`closeStyleDialog` los mantiene sincronizados ante cualquier
   cierre anticipado), así que `acceptStyleDialog` siempre encuentra
   `styleKindOpen === "measure"` desde aquí.                            */
function finishRoute() {
  if (!routeMeasurement) {
    navMessage(tr("Faltan waypoints para terminar la ruta (mínimo 2)."));
    return; /* sigue dibujando: no se descarta lo ya puesto (solo hay un punto) */
  }
  acceptStyleDialog();
}

/* Construye una ruta a partir de sus waypoints: un manejador por punto
   y UN TOOLTIP POR TRAMO (no uno solo), cada uno etiquetado igual que
   una línea de dos puntos, en su propio punto medio geodésico.       */
function buildRouteMeasurement(waypoints, style = null) {
  const s = normalizePathStyle(style || defaultMeasureStyle("route"));
  const pts = waypoints.map(w => L.latLng(w.lat, w.lng));
  /* OJO: `pts.map(makeHandle)` pasaría el ÍNDICE de cada punto como
     segundo argumento (editable), truthy a partir del 1 — de ahí la
     función flecha explícita.                                         */
  const handles = pts.map(p => makeHandle(p));
  const geom = L.polyline(pts, { ...s, dashArray: MEASURE_DASH });
  const legLabels = pts.slice(1).map(() =>
    L.tooltip({ permanent: true, direction: "top", className: "measure-label" }));
  const m = { type: "route", geom, handles, legLabels, style: s,
              legs: [], totalDist: 0, treeLabel: null, treeName: null };
  updateMeasurement(m); /* posiciona y rellena las etiquetas ANTES de ir al mapa */
  m.group = L.featureGroup([geom, ...legLabels, ...handles]).addTo(rootGroup);
  setMeasureLabelsVisible(m, s.showLabels);
  return m;
}

/* Cablea cada waypoint (mover arrastrando, en vivo — igual que
   el círculo; borrar con clic derecho) y cuelga el nodo del árbol.   */
function finalizeRouteMeasurement(m, kind = "route") {
  for (const h of m.handles) wireRouteHandle(m, h);
  addMeasureNode(m, kind);
}

/* A diferencia de un polígono —cuyos manejadores solo EXISTEN mientras
   hay owner activo, así que están gateados por pura existencia—, los
   de una ruta son permanentes: viven mientras la medición exista y
   esté marcada, es su propio modelo de datos (`updateRouteMeasurement`
   lee las posiciones de `m.handles` en vivo). Por eso arrastre, clic
   derecho y clic normal necesitan aquí un guardia explícito, que un
   polígono no necesita: sin él, los tres seguían funcionando SIEMPRE,
   sin ningún diálogo de por medio — el bug reportado. `owns()` compara
   por referencia contra `vertexOwner.m`, sin tocar el DOM.
   Mover un waypoint ya NO exige Ctrl (antes sí, para no competir con el
   pan del mapa): `attachVertexDrag` gestiona `map.dragging` él solo
   mientras dura CADA arrastre (ver su comentario), así que el mapa no
   compite por el gesto aunque no haga falta pulsar nada.               */
function wireRouteHandle(m, handle) {
  const owns = () => vertexOwner && vertexOwner.kind === "route" && vertexOwner.m === m;
  attachVertexDrag(handle, false, () => updateMeasurement(m), scheduleSave, owns);
  /* Con el diálogo abierto, clic derecho borra el waypoint al momento,
     sin menú (atajo, confirmado). SIN el diálogo abierto no hay nada
     que borrar ahí, así que el clic derecho debe comportarse como en
     cualquier otro punto del mapa: abre el menú contextual normal
     (openCtxMenuFromMouseEvent, 70-view-controls.js) — sin esto,
     Leaflet se limita a tragarse el evento (ver esa función).         */
  handle.on("contextmenu", ev => {
    if (!owns()) { openCtxMenuFromMouseEvent(ev); return; }
    L.DomEvent.stop(ev.originalEvent);
    removeRouteWaypoint(m, handle);
  });
  handle.on("click", () => { if (owns()) selectVertex(handle); });
}

/* Aspecto/cursor de los manejadores PERMANENTES de una medición (ruta o
   círculo, ver makeHandle): alterna la clase "vertex-editable" al abrir
   y cerrar el diálogo de propiedades de ESA medición (44-dialogs.js,
   mismos dos puntos que ya llaman a syncVertexOwnerForDialog). Un
   polígono no la necesita: sus manejadores solo existen mientras se
   editan (nacen ya "editable", ver beginVertexEdit/insertVertexEditPoint
   en 43-points-editor.js).
   `setIcon`, no `classList.toggle`: reportado como bug, apagar y
   encender la visibilidad de la capa (`setLayerVisible` →
   `rootGroup.removeLayer`/`addLayer` sobre `m.group`) hace que Leaflet
   reconstruya el `<div>` del icono desde las OPCIONES originales del
   marcador en cuanto vuelve a añadirse al mapa — una clase mutada solo
   en el DOM vivo no sobrevive esa reconstrucción y el manejador volvía
   a verse/comportarse como pasivo aunque el diálogo siguiera abierto.
   `setIcon` dejar la clase en las propias opciones del `divIcon`, que
   es lo que Leaflet relee, así que sobrevive a cualquier reconstrucción.*/
function setMeasureHandlesEditable(m, on) {
  const handles = m.type === "circle" ? [m.mOrigin, m.mDest] : m.handles;
  const className = "measure-handle" + (on ? " vertex-editable" : "");
  for (const h of handles) h.setIcon(L.divIcon({ className, html: MEASURE_DOT_HTML, iconSize: [12, 12] }));
}

/* Borrar un waypoint YA CREADO: mismo gesto (clic derecho) y mismo
   mínimo (2) que durante el dibujo, pero en vivo —con scheduleSave—,
   no diferido a ningún diálogo, igual que arrastrar un extremo del
   círculo.                                                            */
function removeRouteWaypoint(m, handle) {
  const i = m.handles.indexOf(handle);
  if (i === -1) return;
  if (m.handles.length <= 2) {
    /* Una ruta que se está CREANDO no se queda atascada en 2 puntos: el
       otro vuelve a ser la vista previa (ver revertRouteToPreview).      */
    if (routeMeasurement === m) { revertRouteToPreview(m, handle); return; }
    navMessage(tr("Faltan waypoints para seguir siendo una ruta (mínimo 2)."));
    return;
  }
  if (vertexSelHandle === handle) clearVertexSelection();
  m.handles.splice(i, 1);
  m.group.removeLayer(handle);
  m.group.removeLayer(m.legLabels.pop()); /* el conteo de tramos baja en uno; da igual cuál se retire */
  updateMeasurement(m);
  scheduleSave();
}

/* Quitar uno de los DOS waypoints de una ruta que se está creando. Desde el
   2.º punto la ruta es una medición REAL (nodo en el árbol y diálogo abierto)
   y una medición no puede tener menos de 2 waypoints, así que antes se
   rechazaba con un aviso y no había forma de rectificar el punto; el polígono
   en curso, que sigue siendo un borrador, no tiene ese mínimo. Ahora se
   DESHACE la medición y vuelve la vista previa de UN punto (el que queda),
   con la herramienta todavía armada: el clic siguiente la crea otra vez. Se
   cancela como lo haría Escape —el nodo `isNew` se borra con el diálogo,
   `closeStyleDialog(false)`— y, por si el diálogo ya no mostraba esta ruta,
   se borra el nodo aparte. Una ruta YA terminada no pasa por aquí.        */
function revertRouteToPreview(m, removed) {
  const keep = m.handles.find(h => h !== removed);
  if (!keep) return;
  const at = keep.getLatLng();
  const li = m.treeLabel && m.treeLabel.closest("li");
  closeStyleDialog(false); /* cancelar: borra el nodo isNew, sale de la herramienta */
  if (li && li.isConnected) deleteNode(li);
  routeMeasurement = null;
  setTool("route");
  const h = makeHandle(at, true);
  routeDraft = { first: L.latLng(at.lat, at.lng), previewGroup: L.featureGroup([h]).addTo(rootGroup) };
  navMessage(tr("Se ha deshecho la ruta: vuelve a quedar solo su primer punto."), { tone: "info" });
}

/* Inserta un waypoint nuevo justo después de `handle` (o al final si
   `handle` es null: sin selección previa, se añade al final de la
   ruta). Añade además la etiqueta de tramo que falta —un waypoint más
   siempre significa un tramo más— y devuelve el manejador nuevo, ya
   seleccionable.                                                      */
function insertRouteWaypoint(m, handle, latlng) {
  const i = handle ? m.handles.indexOf(handle) : -1;
  const at = i === -1 ? m.handles.length : i + 1;
  /* Inserción solo posible con el diálogo de esta ruta ya abierto (ver
     vertexOwner): el manejador nuevo nace ya "editable".               */
  const h = makeHandle(latlng, true);
  wireRouteHandle(m, h);
  m.handles.splice(at, 0, h);
  const label = L.tooltip({ permanent: true, direction: "top", className: "measure-label" });
  m.legLabels.push(label);
  /* updateMeasurement ANTES de ir al mapa: un L.Tooltip recién creado no
     tiene `_latlng` todavía, y añadirlo sin posición lanzaba
     "Cannot read properties of undefined (reading 'lat')" dentro de
     este mismo `addLayer` — antes de llegar aquí abajo, así que el
     tramo nuevo se quedaba sin dibujar y sin etiqueta hasta que otro
     gesto (arrastrar un vértice) volviera a llamar updateMeasurement.
     Mismo orden que ya usa buildRouteMeasurement.                      */
  updateMeasurement(m);
  m.group.addLayer(h);
  if (m.style.showLabels) m.group.addLayer(label); /* respeta el estado de "Mostrar etiquetas" */
  scheduleSave();
  return h;
}

/* Un control (el propio botón ⬠, cualquier otro botón de la barra, el
   selector de mapas base…) marca sus elementos con
   L.DomEvent.disableClickPropagation, que en Leaflet 1.9.4 SOLO detiene
   mousedown/dblclick/contextmenu (ver su código fuente): el "click"
   simple sigue subiendo por el DOM tal cual, y un listener puesto a mano
   en el contenedor —como los de aquí abajo— lo recibe igual. Sin este
   filtro, pulsar el propio botón de la herramienta (que activa el modo
   en su propio "click", ANTES de que el evento llegue al contenedor)
   creaba el primer vértice justo encima del botón. Se replica el mismo
   criterio que usa el propio Leaflet internamente (_isClickDisabled):
   subir desde el objetivo del click marcando cualquier ascendiente con
   _leaflet_disable_click, hasta el contenedor del mapa.               */
function clickOnControl(el) {
  const container = map.getContainer();
  for (; el && el !== container; el = el.parentNode) {
    if (el._leaflet_disable_click) return true;
  }
  return false;
}

/* Escuchados en el CONTENEDOR del mapa, no con map.on(...): un click
   dentro de un polígono importado ya tiene su propio manejador ("click"
   → resaltar su nodo en el árbol, ver makeNode), y el despacho interno
   de Leaflet no deja llegar el evento sintético del mapa cuando el
   punto cae sobre una capa con su propio "click" — así que aquí no se
   pierde pase lo que pase con ese despacho. mouseEventToLatLng es la
   misma conversión pública que usa Leaflet internamente.              */
/* ¿El clic que llega es el final de un ARRASTRE? Con el pan activo mientras se
   dibuja, soltar tras desplazar el mapa dispara también un `click`, que no
   debe añadir un vértice. Se compara dónde se pulsó (mousedown, en captura:
   un manejador de vértice lo detiene después) con dónde se suelta, con la
   misma tolerancia que Leaflet (`clickTolerance`, 3 px: un clic con algo de
   temblor sigue siendo un clic). Sin pulsación previa (un clic sintético, el
   de un teclado) no hay arrastre. Se consume en cada clic.               */
let drawMouseDown = null;
map.getContainer().addEventListener("mousedown", e => { drawMouseDown = { x: e.clientX, y: e.clientY }; }, true);
function clickWasDrag(e) {
  const d = drawMouseDown;
  drawMouseDown = null;
  return !!d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > (map.options.clickTolerance || 3);
}
/* Una herramienta de UN CLIC: el clic fija el centro, abre las propiedades y la
   herramienta se suelta ANTES (así el diálogo no nace con una herramienta
   armada detrás). Un clic sobre cualquier cosa vale, también sobre un
   manejador o una capa: aquí no se «añade nada ahí encima».               */
function placeWithTool(tool, latlng) {
  setTool(null);
  if (tool === "pin") createPin(latlng);
  else if (tool === "route-from" || tool === "route-to") pickRouteEndAt(tool, latlng);
  else openRangeDialog(tool, latlng);
}
map.getContainer().addEventListener("click", e => {
  const dragged = clickWasDrag(e);
  if (!activeTool || clickOnControl(e.target)) return;
  /* El final de un arrastre no cuenta ni como vértice ni en el historial
     del doble clic (prevClickAdded/lastClickAdded, justo debajo)        */
  if (dragged) return;
  if (PLACE_TOOLS.has(activeTool)) { placeWithTool(activeTool, map.mouseEventToLatLng(e)); return; }
  if (activeTool !== "polygon" && activeTool !== "route") return;
  /* Un click sobre un manejador de vértice (propio o de una medición ya
     terminada) no añade un vértice ahí encima                        */
  const onHandle = !!(e.target.closest && e.target.closest(".measure-handle"));
  /* Historial de los dos últimos clicks: el "dblclick" que sigue
     necesita saber si el PRIMERO de su par añadió un vértice.        */
  prevClickAdded = lastClickAdded;
  lastClickAdded = !onHandle;
  if (onHandle) return;
  addPolyVertex(map.mouseEventToLatLng(e));
});
map.getContainer().addEventListener("dblclick", e => {
  if (activeTool === "route") {
    if (!routeDraft && !routeMeasurement) return;
    finishRoute();
    return;
  }
  if (activeTool !== "polygon" || !polyDraft) return;
  /* No se quita ningún vértice aquí: el último debe conservarse tanto si
     lo creó el propio doble click (sobre mapa vacío: el guardia
     ".measure-handle" del listener de "click" ya evita que el segundo
     click añada un duplicado) como si el doble click cayó sobre un
     vértice ya existente (ninguno de los dos clicks añade nada nuevo,
     y el vértice sobre el que se hizo doble click sigue siendo el
     último; no hay nada que descartar en ese caso tampoco).           */
  /* Abierta o cerrada según DÓNDE cayó el doble click, mirando si su
     PRIMER click añadió vértice. No vale mirar `e.target`: comprobado
     en Chrome, el dblclick se despacha sobre el objetivo del segundo
     click, y en el caso "mapa vacío" ese segundo click cae sobre el
     manejador que acaba de crear el primero, así que `e.target` es un
     `.measure-handle` en los DOS casos y no los distingue.            */
  finishPolygon(!prevClickAdded);
});
/* Supr borra el último vértice mientras se dibuja un polígono, o el
   último waypoint de una ruta en curso (o su único punto de vista
   previa, antes del 2º) — sin necesitar seleccionarlo antes, a
   diferencia de Supr sobre una ruta YA creada (ver deleteSelectedVertex,
   41-selection.js, con prioridad sobre este mismo listener). El de Supr
   que borra la selección del árbol (más abajo) se guarda de actuar
   también en este caso, ver esa sección.                              */
document.addEventListener("keydown", e => {
  if (e.key !== "Delete") return;
  if (activeTool === "polygon") {
    if (!polyDraft) return;
    removePolyVertex(polyDraft.handles[polyDraft.handles.length - 1]);
  } else if (activeTool === "route") {
    if (routeMeasurement) {
      removeRouteWaypoint(routeMeasurement, routeMeasurement.handles[routeMeasurement.handles.length - 1]);
    } else if (routeDraft) {
      rootGroup.removeLayer(routeDraft.previewGroup);
      routeDraft = null;
    }
  }
});

/* Mayús+clic FUERA de un manejador (y fuera de una herramienta de
   dibujo activa: mientras se dibuja, el click de siempre ya añade
   vértices) inserta uno nuevo en la ruta o el polígono cuyos vértices
   se pueden seleccionar/insertar/borrar ahora mismo (`vertexOwner`, ver
   43-points-editor.js): después del vértice seleccionado, o al final
   si no hay ninguno seleccionado.                                     */
map.getContainer().addEventListener("click", e => {
  if (activeTool || !vertexOwner || !e.shiftKey || clickOnControl(e.target)) return;
  if (e.target.closest && e.target.closest(".measure-handle")) return;
  insertVertexAfterSelected(map.mouseEventToLatLng(e));
});
/* Tecla Insertar: mismo resultado que Mayús+clic — inserta en la
   posición ACTUAL DEL RATÓN sobre el mapa (`coordsPending`, la misma
   última posición conocida que ya usa PageUp/PageDown para el zoom al
   cursor, `70-view-controls.js`), después del vértice seleccionado, o
   al final si no hay ninguno. Reportado como bug: insertaba en la
   posición del propio vértice base (un duplicado justo encima), no en
   la del ratón. Sin ningún `mousemove` todavía sobre el mapa (foco
   llegado por Tab, sin haber movido el ratón) no hay posición conocida
   y se cae al vértice base, como antes.                               */
document.addEventListener("keydown", e => {
  if (e.key !== "Insert" || !vertexOwner) return;
  const base = vertexSelHandle || vertexOwner.lastHandle();
  if (!base) return;
  insertVertexAfterSelected(coordsPending || base.getLatLng());
});
/* Cursor de "insertar" mientras se mantiene Mayús con un owner activo:
   flecha con un pequeño signo de suma, para saber de antemano que
   Mayús+clic va a añadir un vértice. Clase de Leaflet, no un estilo en
   línea — mismo motivo que leaflet-crosshair en setTool: el
   "cursor: pointer" que Leaflet aplica a cada capa interactiva bajo el
   ratón gana a un cursor puesto solo en el contenedor (ver styles.css). */
document.addEventListener("keydown", e => {
  if (e.key === "Shift" && vertexOwner) map.getContainer().classList.add("vertex-insert-cursor");
});
document.addEventListener("keyup", e => {
  if (e.key === "Shift") map.getContainer().classList.remove("vertex-insert-cursor");
});

/* Clicking inside an existing named layer while a drawing tool is active
   fires Leaflet's own bound-popup-on-click for that layer (see the click
   listener above: Leaflet's internal dispatch swallows the map-level
   click when it lands on a layer with its own "click" handler, but that
   layer's own click handling — including auto-opening its bound popup —
   still runs, independently of our layer.on("click", ...) above, which
   already no-ops in this case). Leaflet registers its own popup-opening
   "click" listener at bindPopup time (import time), before ours, and
   listeners for the same event on the same layer always all run in
   registration order — stopping propagation inside a later listener
   cannot undo an earlier one that already ran. Reacting to popupopen and
   closing it right away is simpler and more robust than unbinding/
   rebinding every layer's popup while a tool is active.                */
map.on("popupopen", e => { if (activeTool) e.popup.close(); });

/* ================= Elevaciones (MDT y MDS por WCS) =================
   Los dos modelos se consultan por el MISMO camino: WCS 2.0, la misma
   ventana y el mismo recorte. Antes el terreno venía de teselas
   Terrain-RGB y la superficie de un WCS, y comparar sus valores —o
   restarlos para saber qué hay construido— no era fiable: distinto
   muestreo, distinta interpolación y distinto redondeo.

   Qué servicio da cada modelo lo elige el usuario (Propiedades →
   Fuentes de datos, catálogo ELEV_SOURCES en 60-elevation.js), y cada
   consulta la pide él desde el menú contextual del visor, para la
   tesela bajo el puntero: mover el ratón no pide nada.                */
const ELEV_WINDOW = 20;      /* m: media ventana pedida alrededor del punto.
                                Más ancha que las celdas del modelo (5 m),
                                para que una consulta cubra varias celdas */
const ELEV_CELL = 25;        /* m: tamaño de la celda cacheada              */
const ELEV_STATUS_QUIET = 20000;
/* Reintentos de una petición que falla por algo PASAJERO, con espera
   creciente entre intentos. Medido contra Digital Earth Africa (octubre
   de 2026): la primera petición a una zona tarda 17-33 s y la misma,
   repetida, 1-5 s; el usuario tenía que repetir la consulta a mano. */
const ELEV_RETRY_DELAYS = [1000, 2000, 4000];

const demTimes = [];
const demErrorAt = new Map(); /* clave (fuente) → último aviso de error */

/* Tope de peticiones por segundo, compartido por todas las fuentes: el
   descubrimiento de la primera consulta encadena varias peticiones
   contra el mismo servicio, y cada consulta pide a todas a la vez.    */
function demRateOk() {
  const now = Date.now();
  while (demTimes.length && now - demTimes[0] > 1000) demTimes.shift();
  if (demTimes.length >= CFG.ELEV_MAX_RPS) return false;
  demTimes.push(now);
  return true;
}

/* Un aviso de error por racha Y POR FUENTE: un servicio caído fallaría
   igual en cada consulta seguida, y repetirlo no dice nada nuevo; pero
   que falle el MDS no debe callar que el MDT tampoco responde.        */
function demError(key, detail) {
  const now = Date.now();
  if (now - (demErrorAt.get(key) || 0) < ELEV_STATUS_QUIET) return;
  demErrorAt.set(key, now);
  navMessage(tr("Elevación: {detail}.", { detail }));
}

/* Lo mismo que demRateOk, pero ESPERANDO turno en vez de rendirse: un
   perfil encadena decenas de peticiones que el usuario ya ha pedido,
   y descartar la que no cabe dejaría un hueco en la gráfica.          */
async function demRateWait(signal) {
  while (!demRateOk()) await elevSleep(1000 / CFG.ELEV_MAX_RPS, signal);
}

/* Espera cancelable: abortar (cerrar el diálogo del perfil) no tiene
   que esperar a que venza la pausa entre reintentos.                 */
function elevSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(signal.reason); return; }
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });
}

/* Qué fallos merecen otro intento: los PASAJEROS. Tiempo agotado, red
   caída (`TypeError`, también el CORS de un 403 de CloudFront, que no se
   distingue), límite del servicio (429) y errores del servidor (5xx).
   No se reintenta lo que el servicio CONTESTA: una excepción OGC (fuera
   de cobertura es una respuesta, no un fallo), el resto de 4xx, ni la
   cancelación del propio usuario.                                     */
function isRetryableElevError(err) {
  if (!err || err.owsCode) return false;
  if (err.name === "TimeoutError" || err.name === "TypeError") return true;
  const s = err.status;
  return s === 429 || (s >= 500 && s <= 599);
}

/* `attempt(i)` hace UN intento (i = 0, 1…). Pura salvo la espera, que
   se inyecta para probarla en Node sin relojes.                       */
async function withElevRetries(attempt, { signal = null, retries = CFG.ELEV_RETRIES,
                                          delays = ELEV_RETRY_DELAYS, sleep = elevSleep } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await attempt(i);
    } catch (err) {
      if (i >= retries || !isRetryableElevError(err) || (signal && signal.aborted)) {
        err.attempts = i + 1;
        throw err;
      }
      await sleep(delays[Math.min(i, delays.length - 1)], signal);
    }
  }
}

/* ---------- Lectura de las respuestas del servicio ---------- */

/* Pedir en latitud/longitud evita convertir coordenadas por nuestra
   cuenta y, con ello, toda una clase de errores. Solo se usa si el
   servicio declara admitir un CRS geográfico. Los servicios lo
   escriben de dos maneras: como URL (`…/EPSG/0/4326`, el IGN) o en
   forma corta (`EPSG:4326`, Digital Earth Africa).                    */
const ELEV_GEO_CRS = [/EPSG(\/0\/|:)4326$/, /EPSG(\/0\/|:)4258$/];
const pickGeoCrs = list =>
  ELEV_GEO_CRS.reduce((found, re) => found || (list || []).find(c => re.test(c)), null) || null;

/* Web Mercator, la misma proyección en la que se dibuja el visor. Se
   prefiere a las geográficas: así lo que se consulta está en el mismo
   sistema que lo que se ve. La conversión la hace Leaflet con su propia
   proyección (`map.options.crs.project`), sin cálculos nuestros.     */
const pickWebMercator = list => (list || []).find(c => /EPSG(\/0\/|:)3857$/.test(c)) || null;

/* Metros Web Mercator de una posición, exactamente como los calcula el
   visor para colocar las teselas                                      */
function toWebMercator(lat, lon) {
  const p = map.options.crs.project(L.latLng(lat, lon));
  return { x: p.x, y: p.y };
}

/* Media ventana en metros Web Mercator equivalente a `metros` reales.
   La proyección estira la escala con la latitud: sin corregirlo, la
   ventana sería demasiado pequeña en el norte.                       */
const webMercatorHalf = (lat, metros) => metros / Math.max(0.05, Math.cos(toRad(lat)));

/* Media ventana en grados equivalente a ELEV_WINDOW metros. Antes vivía
   dentro de makeElevationSource; sube a ámbito de módulo porque la
   retícula fija de peticiones (más abajo) también la necesita.       */
const degHalf = lat => ({
  lat: ELEV_WINDOW / 111320,
  lon: ELEV_WINDOW / (111320 * Math.max(0.05, Math.cos(toRad(lat))))
});

