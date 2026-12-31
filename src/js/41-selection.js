/* ---------- Ctrl+A en dos pasos ----------
   Primero la carpeta actual; si ya estaba entera seleccionada, todo el
   árbol. Es lo que hace el explorador con contenedores anidados.    */
function selectAllStep(cur) {
  const sibs = siblingRows(cur || firstRow());
  const all = [];
  for (let n = firstRow(); n; n = nextRow(n)) all.push(n);
  const already = sibs.length && sibs.every(n => selection.has(n));
  const target = already ? all : sibs;
  if (!target.length) return;
  for (const li of [...selection]) setSelected(li, false);
  for (const li of target) setSelected(li, true);
  setSelCursor(target[target.length - 1]);
  selAnchor = target[0];
  navMessage(already
    ? tr("Seleccionado todo el \u00E1rbol ({n} nodos).", { n: target.length })
    : tr("Seleccionada la carpeta actual ({n} nodos). Ctrl+A otra vez para todo.", { n: target.length }),
    { tone: "info" });
}

/* Supr borra el vértice seleccionado de una ruta o un polígono, con
   PRIORIDAD sobre el borrado de nodos del árbol de abajo — "seleccionar
   vértice" es un concepto más fino que "seleccionar nodo", y Supr debe
   entenderse primero como referido a él. Ver 43-points-editor.js.
   `stopImmediatePropagation` (no basta con no actuar) porque
   deleteSelectedVertex ya deja `vertexSelHandle` en null al borrar: sin
   cortar aquí, el SEGUNDO listener de más abajo volvería a comprobar la
   selección de vértice DESPUÉS de que esta ya no exista y, al no
   encontrar ninguna, borraría también el nodo del árbol en la misma
   pulsación — justo lo que "prioridad" pretende evitar.               */
document.addEventListener("keydown", e => {
  if (e.key !== "Delete" || !vertexOwner || !vertexSelHandle) return;
  if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
  deleteSelectedVertex();
  e.stopImmediatePropagation();
});
/* Supr borra toda la selección de golpe (fuera de campos de texto) */
document.addEventListener("keydown", e => {
  if (e.key !== "Delete" || !selection.size) return;
  if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
  /* Supr es "borrar vértice" mientras se dibuja — un polígono usa
     polyDraft; una ruta ya NO (ver routeDraft/routeMeasurement,
     52-measure.js: crear una ruta se comporta como editarla).          */
  if (activeTool === "polygon" && polyDraft) return;
  if (activeTool === "route" && (routeDraft || routeMeasurement)) return;
  const items = movableSelection();
  if (!items.length) return;
  const next = cursorAfterDelete(isRow(selCursor) ? selCursor : items[0], items);
  pushUndo(tr("borrar {n} nodo(s)", { n: items.length }));
  for (const s of items) deleteNode(s, { pruneSelection: false });
  clearSelection();
  if (next) selectNode(next, true);
});

/* ================= Estilos de capa (marcadores y polígonos) =================
   Each layer node may carry two style records:
   - li._style  : Leaflet path options for polygons/lines (already persisted).
   - li._mstyle : marker style { icon, color, size, textSize, textColor,
                  textAlways }, persisted as `mstyle` in the tree.
   The palette button on a row opens the style dialog. Editing is DEFERRED:
   the dialog works on a draft and nothing reaches the map until "Aceptar";
   "Cancelar" simply throws the draft away. When the row is part of a
   multi-selection the accepted changes apply to every selected layer (the
   selection rule guarantees they all share the same kind).               */

/* The Leaflet drop pin. It is a raster image, not an SVG, so `color` has no
   effect on it. An imported KML marker keeps the colour, size and shape (dot,
   square, star, triangle) of its <IconStyle> (kmlMarkerToMstyle); the image
   itself is never loaded, so a Google Earth pushpin or any other picture
   becomes a circle of its colour, or this pin when the style has no colour. */
const LEAFLET_PIN = "leaflet-pin";
const LEAFLET_PIN_URL = "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png";
const LEAFLET_PIN_SHADOW = "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png";
const LEAFLET_PIN_RATIO = 25 / 41; /* native size of the image: 25 × 41 px */
/* «Ninguno»: un marcador SIN icono, para ver solo su texto (p. ej. los
   aeródromos de un servicio, que ya traen su nombre). No es una imagen: el
   marcador sigue ahí, con una caja transparente de NO_ICON_HIT px para poder
   pulsarlo, medirlo y que el clic derecho lo encuentre. Sin "Mostrar el
   nombre siempre" no se ve NADA (el nombre sale al pulsar el hueco).  */
const NO_ICON = "none";
const NO_ICON_HIT = 20;

const DEFAULT_MARKER_STYLE = {
  icon: LEAFLET_PIN, color: "#1b5e97", size: 41, /* 41 px = native pin height */
  textSize: 13, textColor: "#2b2b28", textAlways: false
};

/* Icon catalogue offered by the picker (Google Earth-like pushpins).
   All names but LEAFLET_PIN are Material Design Icons served by Iconify. */
const MDI_ICONS = [
  ["Leaflet", [LEAFLET_PIN]],
  [tr("Sin icono"), [NO_ICON]],
  [tr("Banderas"), ["flag", "flag-outline", "flag-checkered", "flag-variant",
    "flag-variant-outline", "flag-triangle"]],
  [tr("Estrellas"), ["star", "star-outline", "star-four-points",
    "star-four-points-outline", "star-circle", "star-circle-outline", "star-face"]],
  [tr("C\u00EDrculos numerados"), ["numeric-0-circle", "numeric-1-circle",
    "numeric-2-circle", "numeric-3-circle", "numeric-4-circle", "numeric-5-circle",
    "numeric-6-circle", "numeric-7-circle", "numeric-8-circle", "numeric-9-circle",
    "numeric-9-plus-circle"]],
  [tr("N\u00FAmeros en caja"), ["numeric-0-box", "numeric-1-box", "numeric-2-box",
    "numeric-3-box", "numeric-4-box", "numeric-5-box", "numeric-6-box",
    "numeric-7-box", "numeric-8-box", "numeric-9-box"]],
  [tr("Aviaci\u00F3n"), ["airplane", "airplane-takeoff", "airplane-landing",
    "airport", "helicopter", "radar", "parachute"]],
  [tr("Barco"), ["ferry", "sail-boat", "anchor", "submarine", "ship-wheel",
    "lighthouse", "compass"]],
  [tr("Transporte"), ["car", "car-side", "bus", "bus-stop", "train",
    "subway-variant", "tram", "truck", "motorbike", "bike", "taxi", "rocket"]],
  [tr("Figuras geom\u00E9tricas"), ["circle", "circle-outline", "square",
    "square-outline", "triangle", "triangle-outline", "hexagon", "pentagon",
    "rhombus", "octagon"]],
  [tr("Se\u00F1ales"), ["sign-caution", "sign-direction", "sign-pole", "sign-text",
    "traffic-light", "road-variant", "alert", "alert-octagon", "map-marker-alert"]],
  /* The "W" of the Wikipedia markers (67-wikipedia.js); also offered in the picker */
  [tr("Informaci\u00F3n"), ["wikipedia"]]
];

/* Un nombre que la tabla no conozca (un árbol guardado con un catálogo
   distinto) cae en la gota de Leaflet, que no depende de la tabla: es
   preferible un marcador con otro icono a un marcador invisible.      */
const knownIcon = name => name === LEAFLET_PIN || name === NO_ICON || !!MDI_ICON_BODIES[name];

/* SVG completo de un icono MDI, a partir del cuerpo empotrado. El
   cuerpo se dibuja con `currentColor`; sin `color` se deja tal cual
   (lo colorea el CSS de .mdi-pin en el mapa) y con `color` se
   sustituye, que es lo que necesita una vista previa suelta en un
   `<img>`, donde no hay CSS que herede.                              */
/* `size` da al SVG un tamaño intrínseco. Hace falta en una vista previa
   suelta (`#icon-preview` es `height:28px; width:auto`, y `auto` sin
   proporción intrínseca no tiene de dónde salir); en el marcador del
   mapa no, porque .mdi-pin lo estira al 100% de su envoltorio.       */
function mdiSvg(name, color = null, size = null) {
  const body = MDI_ICON_BODIES[name];
  if (!body) return null;
  const dim = size ? ` width="${size}" height="${size}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg"${dim} viewBox="${MDI_VIEWBOX}">`
    + (color ? body.replace(/currentColor/g, color) : body) + "</svg>";
}

/* Preview URL of an icon. Los MDI son un data: URI construido aquí
   mismo —sin red, sin espera y sin depender de un servicio ajeno—; la
   gota de Leaflet sigue siendo su PNG.                               */
const iconUrl = (name, color, size) => name === LEAFLET_PIN
  ? LEAFLET_PIN_URL
  : name === NO_ICON
    ? "data:image/svg+xml," + encodeURIComponent(noIconSvg(color, size))
    : "data:image/svg+xml," + encodeURIComponent(mdiSvg(name, color, size) || "");

/* La muestra de «Ninguno» en el selector y en la vista previa del diálogo:
   un círculo tachado (⊘), en el color elegido, para que se vea que es una
   opción y no un hueco que no ha cargado.                              */
function noIconSvg(color, size) {
  const c = color || "currentColor", d = size || 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round">`
    + '<circle cx="12" cy="12" r="8"/><path d="M6.3 6.3l11.4 11.4"/></svg>';
}

const escapeHtml = s => String(s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Leaflet layer behind a tree node (null for folders and files) */
function nodeLayer(li) {
  const chk = li.querySelector(":scope > .node-row > input[type=checkbox]");
  return chk ? chk._layer : null;
}

/* properties de un GeoJSON importado, si las tiene: L.geoJSON(feature,...)
   deja `.feature.properties` en la subcapa, y ese properties sobrevive
   íntegro el ciclo guardar/restaurar (toGeoJSON / L.geoJSON de nuevo).
   Capas KML sin <ExtendedData> (marker/polyline directos, sin .feature)
   devuelven null: su información va por li._desc, no por aquí. Con
   <ExtendedData> sí tienen `.feature.properties`, y entonces una capa de
   KML tiene tabla de atributos igual que una de GeoJSON (la <description>
   sigue mandando en la ficha: baseInfoHtml).                          */
/* The hours of a line are not an attribute to show on their own: with nothing else, it keeps its basic card */
const ownProperties = props => (props && typeof props === "object" && Object.keys(props).some(k => k !== "coordTimes") ? props : null);
function layerProperties(layer) {
  if (!layer || typeof layer.getLayers !== "function") return null;
  const sub = layer.getLayers()[0];
  return ownProperties(sub && sub.feature && sub.feature.properties);
}
/* Lo mismo para un registro pendiente. Si su capa aún no existe (ver
   defineLazyLayer), las properties salen de su GeoJSON, que es de donde
   las tomaría la capa: la tabla de atributos de una carpeta de 60 000
   capas no las construye una a una.                                    */
function recProperties(rec) {
  if (!recLayerPending(rec)) return layerProperties(rec._layer);
  const first = rec.geo && rec.geo.features && rec.geo.features[0];
  return ownProperties(first && first.properties);
}

/* null/undefined se muestran vacíos; objetos/arrays anidados, como JSON;
   el resto, tal cual. A diferencia del picker de la Fase 1 (que trunca
   la vista previa), aquí se muestra el valor completo: es una ventana
   de consulta, no una lista compacta de opciones.                    */
function stringifyPropValue(v) {
  if (v == null) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/* Las properties son siempre clave/valor, o sea DOS columnas fijas, y
   por eso el reparto entre ellas se puede mover: hay nombres cortos con
   valores larguísimos y al revés, y ningún reparto fijo sirve para los
   dos casos.

   El tirador va en un envoltorio con `position: relative` y no dentro de
   una celda: tiene que abarcar la ALTURA ENTERA de la tabla, y una celda
   solo abarca su fila. El envoltorio mide lo que la tabla, así que un
   hijo absoluto con `top: 0; bottom: 0` la cubre de arriba abajo y
   scrollea con ella.

   Lleva clase propia (`props`) a propósito: en esta misma ficha puede
   haber tablas que vengan de la <description> de un KML, que son HTML
   del archivo y pueden tener las columnas que quieran. Imponerles un
   reparto de dos columnas sería estropearles el suyo.               */
/* Un valor que es una dirección web se puede partir tras cada «/» (con
   `overflow-wrap: anywhere` solo, se parte donde toca, a media palabra). */
const valueCellHtml = v => {
  const text = escapeHtml(stringifyPropValue(v));
  return /^https?:\/\//i.test(text) ? text.replace(/\//g, "/<wbr>") : text;
};
/* La columna de las claves mide lo que su clave más larga (con tope), no un
   porcentaje fijo: el resto de la tabla es para el valor. ~1,25 ch por
   carácter, que son mayúsculas y guiones bajos; el reparto que elige el
   usuario con el separador (`--props-key`) manda sobre esto.            */
const PROPS_KEY_CHARS_MAX = 22;
function propsKeyAutoWidth(keys) {
  const n = Math.min(PROPS_KEY_CHARS_MAX, Math.max(5, ...keys.map(k => String(k).length)));
  return `calc(${(n * 1.25).toFixed(1)}ch + 14px)`;
}
function propertiesTableHtml(props) {
  const rows = Object.entries(props)
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${valueCellHtml(v)}</td></tr>`)
    .join("");
  return `<div class="props-wrap" style="--props-key-auto: ${propsKeyAutoWidth(Object.keys(props))}">`
    + `<table class="props">${rows}</table>`
    + '<div class="props-grip" role="separator" aria-orientation="vertical"'
    + ` title="${tr("Arrastre para repartir el ancho entre clave y valor")}"></div></div>`;
}

/* Ficha propia de la capa: la KML si la tiene, si no la tabla de
   properties de GeoJSON si las tiene, si no null.                   */
function baseInfoHtml(li) {
  if (li._desc) return sanitizeHtml(li._desc);
  /* Un servicio ArcGIS: su dirección y lo que trae, SOLO para consultar
     (para cambiarla se borra el servicio y se añade otro) */
  if (li._arcgis) return propertiesTableHtml(arcgisInfoProps(li));
  /* A radar coverage: what its file says about the radar (the model is read when its dialog opens) */
  if (li._screening) return propertiesTableHtml(scrInfoProps(li));
  const props = layerProperties(nodeLayer(li));
  return props ? propertiesTableHtml(props) : null;
}

/* Basic card of a layer with geometry and nothing of its own to show (a pin,
   a drawn shape, a measurement): its name, its kind and where it is or what it
   measures, in the units and coordinate format of Properties. Reported as a
   bug: with a polygon that had attributes and three pins inside it, «Ir al
   nodo» and «Editar propiedades» listed all four layers and «Mostrar
   atributos» only the polygon, because the pins had no description and no
   properties. Hovering still opens only a layer's OWN card (showLayerInfo
   asks baseInfoHtml), or crossing any pin would open a window. Built when
   shown: a static reading, like the distance of a Wikipedia card. */
const BASIC_CARD_KINDS = new Set(["marker", "polygon", "measure"]);
function basicInfoProps(li) {
  if (!li._basicInfo || !BASIC_CARD_KINDS.has(styleKind(li))) return null;
  const kind = styleKind(li);
  const props = { [tr("Nombre")]: li._name };
  if (kind === "measure") {
    const v = measurementValues(li._measure);
    props[tr("Tipo")] = v.route ? tr("Ruta") : tr("Círculo");
    if (v.route) {
      props[tr("Distancia total")] = fmtUnitDist(v.dist, measureUnit);
      props[tr("Tramos")] = String(v.legs ? v.legs.length : 0);
    } else {
      props[tr("Radio")] = fmtUnitDist(v.dist, measureUnit);
      props[tr("Latitud")] = formatCoord(v.center.lat, true, coordFormat);
      props[tr("Longitud")] = formatCoord(v.center.lng, false, coordFormat);
      props[tr("Área")] = fmtUnitArea(v.area, measureUnit);
    }
    return props;
  }
  if (kind === "marker") {
    const m = soleMarker(li);
    if (!m) return props; /* several markers in one layer: no single position to give */
    const ll = m.getLatLng();
    props[tr("Tipo")] = tr("Marcador");
    props[tr("Latitud")] = formatCoord(ll.lat, true, coordFormat);
    props[tr("Longitud")] = formatCoord(ll.lng, false, coordFormat);
    if (Number.isFinite(ll.alt)) props[tr("Altitud")] = fmtHeight(ll.alt, altitudeUnit);
    return props;
  }
  const pm = polygonMeasures(li);
  if (!pm) return props;
  props[tr("Tipo")] = pm.open ? tr("Línea") : tr("Polígono");
  props[pm.open ? trc("de una línea", "Longitud") : tr("Perímetro")] = fmtUnitDist(pm.perim, measureUnit);
  if (pm.area != null) props[tr("Área")] = fmtUnitArea(pm.area, measureUnit);
  return props;
}
function basicInfoHtml(li) {
  const props = basicInfoProps(li);
  return props ? propertiesTableHtml(props) : null;
}

/* HTML a mostrar en el panel de información de la capa: su ficha propia
   (or, without one, its basic card) más, con la iluminación real activa y
   un único marcador, las horas del sol y crepúsculos (sunInfoHtmlFor,
   61-daynight.js). null = nada que mostrar.                          */
function infoHtmlFor(li) {
  const base = baseInfoHtml(li) ?? basicInfoHtml(li);
  const sun = sunInfoHtmlFor(li);
  return base == null && !sun ? null : (base || "") + sun;
}

/* ¿Tiene ficha? Versión barata de `infoHtmlFor(li) != null`, sin
   construir el HTML: decide si se ve el botón ℹ de la fila. `_basicInfo`
   is decided by makeActions (a layer that can have a basic card). */
function hasInfo(li, layer = nodeLayer(li)) {
  return !!(li._desc || li._hasInfo || li._basicInfo || layerProperties(layer) || (dayNightOn && soleMarkerOfLayer(layer)));
}

/* Al activar/desactivar la iluminación cambia qué marcadores tienen
   ficha: se reajustan los ℹ de las filas ya construidas (las que se
   construyan después lo deciden solas en makeActions).               */
function refreshInfoButtons() {
  for (const b of document.querySelectorAll(".actions .info-btn")) {
    const li = b.closest("li");
    if (li) b.hidden = !hasInfo(li);
  }
}

