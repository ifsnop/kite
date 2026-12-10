/* ---------- Hit-testing propio para el menú contextual ----------
   Leaflet solo resuelve UNA capa por click en su renderizador de
   lienzo (comprobado en el propio Canvas.js de Leaflet 1.9.4:
   _handleClick/_handleMouseHover siempre devuelven como mucho una capa,
   la de más arriba en ese píxel; no hay bubbling real a las de abajo).
   Por eso, para poder ofrecer varias capas superpuestas en el menú
   contextual, se recorre a mano.

   Antes esto probaba los trazos por CAJA ENVOLVENTE, como simplificación
   deliberada. Era incorrecto y se notaba: la caja de una línea diagonal
   cubre todo el rectángulo entre sus extremos, así que el menú ofrecía
   mediciones y polígonos a cientos de metros del cursor (medido en la
   reproducción: un punto a 226 px de una diagonal la "acertaba"), y un
   polígono cóncavo se acertaba en su escotadura, donde no hay nada
   dibujado. Ahora se prueba la geometría de verdad; la caja queda solo
   como criba barata previa.

   Todo se mide en PÍXELES de contenedor, no en grados: un margen en
   grados vale distancias muy distintas según la latitud y el zoom (la
   misma razón por la que isCenteredOn compara en píxeles).            */

/* Distancia AL CUADRADO de un punto a un segmento: se evita la raíz
   comparando contra el cuadrado de la tolerancia.                     */
function segDistSq(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  /* Segmento degenerado (los dos extremos iguales): es un punto */
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = a.x + t * dx - p.x, ey = a.y + t * dy - p.y;
  return ex * ex + ey * ey;
}

/* ¿Hay algún segmento de la polilínea a menos de `tol` del punto?
   `closed` añade el lado de cierre (último → primero): getLatLngs() de
   un L.Polygon NO repite el punto inicial (Leaflet lo quita al
   construirse), así que sin esto el último lado del anillo no se
   probaría y un click sobre él no acertaría.                          */
function nearPolyline(p, pts, tol, closed) {
  const tol2 = tol * tol;
  for (let i = 1; i < pts.length; i++) {
    if (segDistSq(p, pts[i - 1], pts[i]) <= tol2) return true;
  }
  if (closed && pts.length > 2 && segDistSq(p, pts[pts.length - 1], pts[0]) <= tol2) return true;
  /* Un "anillo" de un solo punto no tiene segmentos que recorrer */
  return pts.length === 1 && segDistSq(p, pts[0], pts[0]) <= tol2;
}

/* Ray-casting clásico: cuenta los cruces de una semirrecta horizontal.
   La comparación asimétrica de las latitudes (`>` en una y `<=` en la
   otra) es lo que evita contar dos veces un vértice que cae justo a la
   altura del rayo.                                                     */
function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i].y, yj = ring[j].y;
    if ((yi > p.y) !== (yj > p.y)) {
      const x = ring[i].x + (p.y - yi) / (yj - yi) * (ring[j].x - ring[i].x);
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

/* Un polígono se acierta dentro de su área o cerca de su contorno, que
   es lo que hace el propio renderizador de Leaflet: así el menú ofrece
   lo mismo que la capa captura en un click normal. Un punto dentro de
   un agujero queda fuera, salvo que esté pegado al borde del agujero. */
function pointInRings(p, rings, tol) {
  if (rings.some(ring => nearPolyline(p, ring, tol, true))) return true;
  const [outer, ...holes] = rings;
  return !!outer && pointInRing(p, outer) && !holes.some(h => pointInRing(p, h));
}

/* Los vértices de un trazo, proyectados a píxeles de contenedor */
function ringToPoints(ring) {
  return ring.map(ll => map.latLngToContainerPoint(ll));
}

/* Tolerancia de un trazo: nunca menos de PATH_HIT_PX, pero un contorno
   grueso debe poder acertarse en todo su ancho.                       */
function pathTolerance(sub) {
  const w = (sub.options && sub.options.weight) || 0;
  return Math.max(CFG.PATH_HIT_PX, w / 2 + 4);
}

/* Criba barata: la caja envolvente en píxeles, ensanchada por la
   tolerancia. Cuesta dos proyecciones por capa y evita proyectar todos
   los vértices de las que ni se acercan. Medido con 2002 capas en
   rootGroup: 7,2 ms por click derecho, imperceptible en una acción
   puntual (no es un bucle de fotograma). Sin esta criba habría que
   proyectar cada vértice de cada capa visible.                        */
function nearBounds(sub, containerPoint, tol) {
  let b;
  try { b = sub.getBounds(); } catch { return false; }
  if (!b || !b.isValid()) return false;
  /* Las CUATRO esquinas, no dos: con el mapa rotado la caja geográfica
     es un rombo en pantalla, y noroeste/sureste ya no son sus extremos
     (con dos, un polígono a 45° quedaba fuera de su propia criba).
     Medido con 2002 capas, en el mismo equipo: 1,5 → 2,9 ms por clic
     derecho; sigue siendo una acción puntual, no un bucle de fotograma. */
  const pts = [b.getNorthWest(), b.getNorthEast(), b.getSouthEast(), b.getSouthWest()]
    .map(ll => map.latLngToContainerPoint(ll));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return containerPoint.x >= Math.min(...xs) - tol && containerPoint.x <= Math.max(...xs) + tol
      && containerPoint.y >= Math.min(...ys) - tol && containerPoint.y <= Math.max(...ys) + tol;
}

/* El despacho es POR CLASE, no por "tiene este método". Con duck typing
   un L.Circle entraba por la rama de getLatLng —lo hereda de
   L.CircleMarker— y se probaba como un punto de 20 px en su centro, sin
   mirar jamás su radio: una medición circular de kilómetros solo se
   podía acertar en el centro. El orden importa además porque L.Polygon
   extiende L.Polyline.                                                */
function subHitTest(sub, latlng, containerPoint) {
  if (sub instanceof L.Marker) {
    return map.latLngToContainerPoint(sub.getLatLng()).distanceTo(containerPoint) <= CFG.MARKER_HIT_PX;
  }
  if (sub instanceof L.Circle) {
    /* En metros, que es como L.Circle define su radio. La tolerancia se
       pasa de píxeles a metros midiendo sobre el propio mapa, para que
       valga igual en cualquier latitud y zoom.                        */
    const tol = pathTolerance(sub);
    const metersPerPx = map.distance(map.containerPointToLatLng(containerPoint),
      map.containerPointToLatLng(containerPoint.add([1, 0])));
    return map.distance(sub.getLatLng(), latlng) <= sub.getRadius() + tol * metersPerPx;
  }
  if (sub instanceof L.Polyline) {
    const tol = pathTolerance(sub);
    if (!nearBounds(sub, containerPoint, tol)) return false;
    const closed = sub instanceof L.Polygon;
    const latlngs = sub.getLatLngs();
    if (!latlngs.length) return false;
    if (closed) {
      return polygonParts(latlngs).some(part =>
        pointInRings(containerPoint, [part.outer, ...part.holes].map(ringToPoints), tol));
    }
    /* Una polilínea puede ser multiparte: anida un nivel */
    const parts = Array.isArray(latlngs[0]) ? latlngs : [latlngs];
    return parts.some(part => nearPolyline(containerPoint, ringToPoints(part), tol));
  }
  /* Cualquier otro overlay anclado a un punto (la etiqueta L.Tooltip de
     una medición): sigue valiendo la distancia en píxeles.            */
  if (typeof sub.getLatLng === "function") {
    return map.latLngToContainerPoint(sub.getLatLng()).distanceTo(containerPoint) <= CFG.MARKER_HIT_PX;
  }
  return false;
}

function layerHitTest(layer, latlng, containerPoint) {
  const subs = typeof layer.getLayers === "function" ? layer.getLayers() : [layer];
  return subs.some(sub => subHitTest(sub, latlng, containerPoint));
}

/* Solo capas VISIBLES: rootGroup ya contiene exactamente esas, porque
   applyVisibility añade/quita de rootGroup al marcar/desmarcar la
   casilla.                                                           */
function layersAtPoint(latlng, containerPoint) {
  const hits = [];
  rootGroup.eachLayer(layer => {
    if (layer._li && layerHitTest(layer, latlng, containerPoint)) hits.push(layer._li);
  });
  return hits;
}

/* Las CAPAS DE LEAFLET bajo el cursor, con fila o sin ella. Una capa cuya
   carpeta no se ha desplegado nunca (tras recargar, cualquiera que se
   guardara colapsada) sigue dibujada en rootGroup pero todavía no tiene
   `_li`: `layersAtPoint` no la ve, y el menú contextual salía sin ella
   —sin «Ir al nodo», sin «Editar propiedades» y, en una ruta, sin «Mostrar
   perfil». Aquí entran todas; `resolveLayerLi` (40-panel-actions.js)
   materializa lo que haga falta para darles fila.                      */
function layerHitsAtPoint(latlng, containerPoint) {
  const hits = [];
  rootGroup.eachLayer(layer => {
    if (layerHitTest(layer, latlng, containerPoint)) hits.push(layer);
  });
  return hits;
}

/* "marker" wins over "polygon" on mixed geometries: points sit on top and
   the marker panel is the useful one there. Split out of styleKind so a
   freshly-built KML/GeoJSON layer can be classified for the import report
   BEFORE it has an <li> (pending-record materialization, see
   materializeRecords) — styleKind still owns the li-level cases (measure/
   elevGrid/imageOverlay/group) and the per-node cache.                   */
function layerKind(layer) {
  if (!layer) return "group";
  let hasMarker = false, hasPath = false;
  const scan = l => {
    if (l instanceof L.Marker) hasMarker = true;
    else if (l instanceof L.Path) hasPath = true;
    if (l.eachLayer) l.eachLayer(scan);
  };
  scan(layer);
  return hasMarker ? "marker" : hasPath ? "polygon" : null;
}

/* Node kind, used by the style dialog AND by the same-kind selection rule.
   The result is cached because the geometry of a layer never changes
   after creation.                                                        */
function styleKind(li) {
  if (li._kind !== undefined) return li._kind;
  let kind;
  if (li._measure) kind = "measure";
  else if (li._elevGrid) kind = "elevGrid";
  else if (li._imageOverlay) kind = "imageOverlay";
  else if (li._screenOverlay) kind = "screenOverlay";
  else if (li._cog) kind = "cog";
  else if (li._screening) kind = "screening";
  else if (li._arcgis) kind = "arcgis";
  else if (li._arcgisLayer) kind = "arcgisLayer";
  else kind = layerKind(nodeLayer(li));
  li._kind = kind;
  return kind;
}

/* Glyphs that are only a bare letter or shape (the Wikipedia "W"): on a dark
   base map, an orthophoto or shaded terrain a dark glyph with no background
   disappears, so they get their own round badge (light, or dark when the
   glyph colour is light) and keep their contrast on any base. Keyed by the
   icon name, so it also holds for a marker restored from storage. */
const BADGED_ICONS = new Set(["wikipedia"]);
function markerBadgeBackground(color) {
  const m = /^#([0-9a-f]{6})$/i.exec(color || "");
  if (!m) return "#fff";
  const n = parseInt(m[1], 16);
  const luma = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return luma > 0.6 ? "#202122" : "#fff";
}

/* Leaflet icon + text offset for a marker style. The two icon families
   anchor differently: the Leaflet pin points at its tip (bottom centre,
   as in stock Leaflet), while MDI glyphs are symmetric and sit centred
   on the coordinate, like Google Earth pushpins.                        */
function buildMarkerIcon(s, svg) {
  if (s.icon === NO_ICON) {
    /* Solo el texto: una caja transparente para poder pulsarlo, y el nombre
       CENTRADO sobre el punto (con el icono real va encima de él).        */
    return {
      icon: L.divIcon({
        className: "mdi-pin no-icon",
        html: "",
        iconSize: [NO_ICON_HIT, NO_ICON_HIT],
        iconAnchor: [NO_ICON_HIT / 2, NO_ICON_HIT / 2]
      }),
      textOffset: L.point(0, 0)
    };
  }
  if (s.icon === LEAFLET_PIN || !svg) {
    const h = s.size, w = Math.round(h * LEAFLET_PIN_RATIO);
    return {
      icon: L.icon({
        iconUrl: LEAFLET_PIN_URL,
        shadowUrl: LEAFLET_PIN_SHADOW,
        iconSize: [w, h],
        iconAnchor: [Math.round(w / 2), h],
        shadowSize: [h, h],
        shadowAnchor: [Math.round(h * 12 / 41), h] /* stock proportions */
      }),
      textOffset: L.point(0, -h)
    };
  }
  /* divIcon with the SVG embedded inline, coloured via CSS currentColor */
  return {
    icon: L.divIcon({
      className: "mdi-pin",
      html: BADGED_ICONS.has(s.icon)
        ? `<span class="icon-badge" style="color:${s.color};background:${markerBadgeBackground(s.color)};width:${s.size}px;height:${s.size}px">${svg}</span>`
        : `<span style="color:${s.color};display:block;width:${s.size}px;height:${s.size}px">${svg}</span>`,
      iconSize: [s.size, s.size],
      iconAnchor: [s.size / 2, s.size / 2]
    }),
    textOffset: L.point(0, -s.size / 2)
  };
}

/* Sets a marker layer's ICON only (not its text/tooltip, which needs a
   node name, or the tree swatch, which needs a row) \u2014 split out of
   applyMarkerStyle so a RAW layer can be styled before any <li> exists
   for it. See buildRecordsFromStorage: a marker inside a collapsed
   folder that never gets expanded can still go straight from "pending"
   to "visible" through a folder-level checkbox cascade
   (cascadeVisibility's walkRecords), which only calls setLayerVisible on
   rec._layer and never builds a row \u2014 so the icon has to already be
   right on that raw layer, not wait for a row that may never come.
   S\u00CDNCRONA desde que los iconos van empotrados (MDI_ICON_BODIES): no
   hay red que esperar, as\u00ED que tampoco hace falta el contador de
   secuencia que descartaba aplicaciones obsoletas durante la edici\u00F3n
   en vivo, ni el aviso de "no se pudo cargar el icono". Un icono
   desconocido (un \u00E1rbol guardado con otro cat\u00E1logo) devuelve null y
   buildMarkerIcon cae en la gota de Leaflet.                         */
function styleMarkerIcon(layer, s, name) {
  const svg = s.icon === LEAFLET_PIN || s.icon === NO_ICON ? null : mdiSvg(s.icon);
  const { icon, textOffset } = buildMarkerIcon(s, svg);
  const each = l => {
    if (l instanceof L.Marker) {
      l.setIcon(icon);
      /* a raw layer (no row yet) still gets its accessible name; see nameMarkerIcon */
      if (name) nameMarkerIcon(l, name);
    }
    if (l.eachLayer) l.eachLayer(each);
  };
  each(layer);
  return textOffset;
}
/* Apply icon + text + tree swatch of a marker-styled node. */
function applyMarkerStyle(li) {
  const s = li._mstyle;
  const layer = nodeLayer(li);
  if (!s || !layer) return;
  const textOffset = styleMarkerIcon(layer, s);
  applyMarkerText(li, textOffset);
  const sw = li.querySelector(":scope > .node-row > .swatch");
  if (sw) sw.style.background = s.color;
}

/* Leaflet makes every marker icon a keyboard-focusable role="button" and gives
   it no name, so a screen reader hears "button" a hundred times. The name goes
   on the icon element, which Leaflet recreates when the layer is added to the
   map or the icon changes, so it is also (re)applied on "add". `aria-label`
   rather than `title`: no native tooltip over the hover card. */
function nameMarkerIcon(marker, name) {
  const set = () => { if (marker._icon) marker._icon.setAttribute("aria-label", name); };
  if (marker._kiteNamer) marker.off("add", marker._kiteNamer);
  marker._kiteNamer = set;
  marker.on("add", set);
  set();
}

/* Bind the layer name to each marker as a compact text box: a permanent
   tooltip when "always visible", a click popup otherwise. Both use the
   "compacto" classes so the box shrink-wraps to the text.               */
function applyMarkerText(li, offset) {
  const s = li._mstyle;
  const layer = nodeLayer(li);
  if (!s || !layer) return;
  bindMarkerText(layer, s, li._name, offset);
}

/* The same binding on a layer with no row: `name` replaces `li._name`. */
function bindMarkerText(layer, s, name, offset) {
  const html = `<span style="font-size:${s.textSize}px;color:${s.textColor}">${escapeHtml(name)}</span>`;
  if (!offset) offset = buildMarkerIcon(s, null).textOffset;
  /* Sin icono el nombre va CENTRADO en el punto; el globo, sobre su caja */
  const noIcon = s.icon === NO_ICON;
  const popupOffset = noIcon ? L.point(0, -NO_ICON_HIT / 2) : offset;
  /* Leaflet's unbindPopup() does NOT close a popup that is already open
     (they stay up, autoClose is off): with the permanent label added
     next, the name would show twice — the closable popup and the
     tooltip. Turning "always show text" on replaces what was showing.  */
  if (s.textAlways) layer.closePopup();
  layer.unbindPopup(); /* drop the group-level popup bound at creation */
  const each = l => {
    if (l instanceof L.Marker) {
      if (name) nameMarkerIcon(l, name);
      if (s.textAlways) l.closePopup();
      l.unbindPopup();
      l.unbindTooltip();
      if (s.textAlways) {
        l.bindTooltip(html, { permanent: true, direction: noIcon ? "center" : "top",
                              className: "compacto", offset });
      } else {
        l.bindPopup(html, { className: "compacto", autoClose: false,
                            closeOnClick: false, offset: popupOffset });
      }
    }
    if (l.eachLayer) l.eachLayer(each);
  };
  each(layer);
}

/* Icon AND text on a RAW layer, before any row exists. A marker in a folder
   that is never expanded is drawn without ever getting a row, and a row is
   what used to bind the text: a «Ninguno» marker whose name is its whole
   content (a label-only KML point) showed nothing at all until the folder was
   opened. Binding again when the row is built is harmless (it unbinds first). */
function styleRawMarker(layer, s, name) {
  const offset = styleMarkerIcon(layer, s, name);
  bindMarkerText(layer, s, typeof name === "string" ? name : "", offset);
}

/* A marker with no style of its own (a KML point whose style has no IconStyle,
   a GeoJSON point) starts with the Leaflet drop pin in the default colour.
   KML points that do have one arrive with `mstyle` already (buildKmlRecords).  */
function ensureMarkerDefaults(li) {
  if (li._mstyle || styleKind(li) !== "marker") return;
  li._mstyle = { ...DEFAULT_MARKER_STYLE };
  applyMarkerStyle(li);
}

/* Push li._style into every path of the layer and refresh the swatch */
/* Lo que Leaflet pinta cuando un estilo NO trae una clave. `setStyle` solo
   AÑADE las que recibe: un estilo importado (`geojsonStyle`, un KML) no
   lleva `stroke`, `fill`, `opacity` ni `fillColor` hasta que el usuario los
   toca, así que devolverlo tal cual tras una vista previa dejaba puesto lo
   previsualizado. Medido: «Solo relleno» (o la opacidad del contorno) sobre
   un GeoJSON importado y Cancelar dejaba `stroke:false, opacity:.3`. Con
   «Ninguno» sería un polígono invisible tras cancelar. Son los valores de
   `L.Path`, los mismos con los que se creó la capa cuando faltaban.       */
const PATH_STYLE_DEFAULTS = { stroke: true, color: "#3388ff", weight: 3, opacity: 1,
  fill: true, fillColor: undefined, fillOpacity: 0.2 };

function applyPolygonStyle(li) {
  const layer = nodeLayer(li);
  if (!layer || !li._style) return;
  layer.setStyle({ ...PATH_STYLE_DEFAULTS, ...li._style }); /* group.setStyle only reaches paths; safe */
  clearFillOnOpenPaths(layer);
  applyPolygonText(li);
  const sw = li.querySelector(":scope > .node-row > .swatch");
  if (sw) sw.style.background = li._style.fillColor || li._style.color;
}

/* El nombre del trazo siempre a la vista, como el texto de un marcador:
   un tooltip permanente en la misma caja ajustada al texto en vez del
   globo que sale al hacer click. Leaflet lo coloca en el centro de la
   primera geometría del grupo, que es donde ya salía el globo.
   Apagado NO se toca nada: quien nunca haya usado la opción conserva
   exactamente el globo que le ató la importación —un KML sin <name> no
   tenía ninguno—, y solo al apagarla desde el diálogo se repone el
   globo, que es de donde se viene.                                    */
function applyPolygonText(li) {
  const layer = nodeLayer(li);
  if (!layer || li._measure) return;  /* una medición ya pinta su medida */
  const always = !!(li._style && li._style.textAlways);
  const tip = layer.getTooltip && layer.getTooltip();
  if (always) {
    layer.closePopup(); /* an open one would stay up next to the label */
    layer.unbindPopup();
    layer.unbindTooltip();
    layer.bindTooltip(escapeHtml(li._name),
      { permanent: true, direction: "center", className: "compacto" });
  } else if (tip && tip.options.permanent) {
    layer.unbindTooltip();
    layer.bindPopup(escapeHtml(li._name), COMPACT_POPUP);
  }
}

/* An open path can never be filled: Leaflet would close it on its own to
   paint the surface, drawing a side the user never traced. Enforced on
   the layer, not just in the dialog, because one style object is shared
   by every geometry of a KML placemark — a polygon and a line together
   there means the polygon legitimately wants fill and the line must not
   get it.                                                              */
function clearFillOnOpenPaths(layer) {
  const scan = l => {
    if (l instanceof L.Polyline && !(l instanceof L.Polygon)) l.setStyle({ fill: false });
    if (l.eachLayer) l.eachLayer(scan);
  };
  scan(layer);
}

/* Fill in defaults so every dialog control has a concrete value. The
   outline opacity is editable (`opacity`, Leaflet's own key); anything
   missing or out of range is a fully opaque outline.                  */
function normalizePathStyle(s) {
  s = { color: "#3388ff", weight: 2, fillOpacity: 0.35, ...(s || {}) };
  if (!s.fillColor) s.fillColor = s.color;
  s.fill = s.fill !== false; /* Leaflet default: filled */
  s.stroke = s.stroke !== false; /* Leaflet default: outlined */
  s.opacity = Number.isFinite(s.opacity) && s.opacity >= 0 && s.opacity <= 1 ? s.opacity : 1;
  s.showLabels = s.showLabels !== false; /* default: shown, current behaviour */
  return s;
}

/* Maps the two independent booleans to the dialog's single four-way
   selector. "none" (neither outline nor fill) draws nothing at all: it is
   how a polygon's NAME is shown without the polygon — together with
   "Mostrar el nombre siempre", whose tooltip does not depend on the
   path's style. A KML <outline>0</outline><fill>0</fill> or a simplestyle
   feature with every opacity at 0 arrives in this state as well.       */
function polygonModeOf(s) {
  if (s.stroke === false && s.fill === false) return "none";
  if (s.stroke === false) return "fill";
  if (s.fill === false) return "stroke";
  return "both";
}

/* Perímetro de UN anillo: distancia geodésica (map.distance, la misma
   que usan las mediciones) entre cada vértice y el siguiente. Cerrado
   incluye el tramo último→primero; abierto lo mide tal cual viene, sin
   ese tramo final (un polígono ABC sin cerrar: A→B + B→C, sin C→A).    */
function ringPerimeter(ring, closed) {
  let d = 0;
  const edges = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < edges; i++) d += map.distance(ring[i], ring[(i + 1) % ring.length]);
  return d;
}

/* Anillos de una geometría GeoJSON EN CRUDO, tal como venían en el
   archivo original (antes de que Leaflet los reescriba). Hace falta
   comprobar el cierre ahí y no en getLatLngs(): CUALQUIER L.Polygon
   quita el punto de cierre duplicado al construirse —lo trajera el
   archivo original o no—, así que una vez construida la capa ya no se
   puede distinguir un anillo que llegó cerrado de uno que no (verificado
   contra el código fuente de Leaflet 1.9.4: Polygon._convertLatLngs
   hace ring.pop() si el primer punto y el último son iguales, tanto si
   el anillo venía plano como anidado). layer.feature conserva el
   GeoJSON íntegro de origen (lo mismo que usa layerProperties para la
   ficha), así que solo existe para capas importadas de GeoJSON.       */
function rawPolygonRings(geometry) {
  if (!geometry) return null;
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return null;
}

