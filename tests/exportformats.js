/* Exportar a KML y GeoJSON (35-export-formats.js): funciones puras sobre
   los registros serializados, con ida y vuelta por el importador real. */
const { DOMParser } = require("@xmldom/xmldom");
const { fn, between, constDecl } = require("./_extract");
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); process.exitCode = 1; } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const L = { latLng: (lat, lng) => ({ lat, lng }) };
const prelude = [constDecl("EARTH_R"), constDecl("toRad"), constDecl("toDeg"), fn("destPoint"), fn("arcPoints"),
  fn("normalizePathStyle"), fn("stringifyPropValue"), constDecl("ALT_MODES"), constDecl("featureAltMode"), constDecl("LEAFLET_PIN"),
  constDecl("TRACK_ISO_RE"), constDecl("trackIso"), constDecl("trackMs"), fn("trackTimeLists")].join("\n");
const region = between("const EXPORT_PATH_SEP", "/* ---------- Descarga");
const x = new Function("L", `${prelude}\n${region}\n${fn("skippedMessage")}
return { haversineM, geoToFeatures, recordFeatures, exportRoot, simpleStyle, putProp, recordsToGeoJson,
         recordsToKml, xmlEsc, xmlCdata, cssToKmlColor, skippedMessage };`)(L);

/* El importador real, para la ida y vuelta */
const coordsSrc = [constDecl("COORD_EPS"), "let coordClamped = 0;", fn("clampDeg"), fn("clampLatLng")].join("\n");
const imp = new Function(constDecl("LEAFLET_PIN") + constDecl("NO_ICON") + constDecl("DEFAULT_MARKER_STYLE")
  + between("/* Nombre sin prefijo", "/* Crea las capas Leaflet de un placemark")
  + "\nreturn { elsByTag, text, directChildText, ownVisibility, buildStyleIndex, placemarkStyle, parseCoords, parsePolygon, kmlColor, parseExtendedData,"
  + " placemarkMarkerStyle, kmlMarkerToMstyle, placemarkGeomEls, parseKmlTrack };")();
const gj = new Function(coordsSrc + "\n" + fn("geojsonStyle") + "\n"
  + between("const GEOJSON_TYPES = new Set(", "/* Convierte una topología TopoJSON")
  + "\nreturn { geojsonStyle, validGeometry };")();

const parseXml = text => {
  const errors = [];
  const doc = new DOMParser({ onError: (level, msg) => { if (level !== "warning") errors.push(msg); } })
    .parseFromString(text, "text/xml");
  return { doc, errors };
};
const fc = features => ({ type: "FeatureCollection", features });
const feat = (geometry, properties = {}) => ({ type: "Feature", properties, geometry });

const ROOT = "Raíz <&> \"x\"";
const tree = [{
  name: ROOT, checked: true, t: "folder", collapsed: false, children: [
    { name: "Marcador \"A\"", checked: true, t: "layer", style: { color: "#3388ff" },
      mstyle: { icon: "flag", color: "#ff0000", size: 41 }, desc: "<b>hola</b> & adiós",
      geo: fc([feat({ type: "Point", coordinates: [-3.7, 40.4, 650] }, { ref: "A-1", n: 7, name: "orig" })]) },
    { name: "Sub", checked: false, t: "folder", collapsed: true, children: [
      { name: "Línea", checked: true, t: "layer", style: { color: "#00ff00", weight: 5 },
        geo: fc([feat({ type: "LineString", coordinates: [[0, 0], [1, 1], [2, 0]] })]) },
      { name: "Polígono", checked: true, t: "layer",
        style: { color: "#0000ff", weight: 3, fillColor: "#ffff00", fillOpacity: 0.5 },
        geo: fc([feat({ type: "Polygon", coordinates: [
          [[0, 0], [1, 0], [1, 1], [0, 0]], [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.2]]] })]) },
      { name: "Mismo estilo", checked: true, t: "layer", style: { color: "#00ff00", weight: 5 },
        geo: fc([feat({ type: "LineString", coordinates: [[5, 5], [6, 6]] })]) }
    ] },
    { name: "Multi", checked: true, t: "layer", style: { color: "#123456" },
      geo: fc([feat({ type: "Point", coordinates: [1, 1] }), feat({ type: "LineString", coordinates: [[1, 1], [2, 2]] })]) },
    { name: "Ruta", checked: true, t: "measure", mtype: "route", style: { color: "#ff00ff" },
      waypoints: [{ lat: 40, lng: -3 }, { lat: 41, lng: -3 }] },
    { name: "Círculo", checked: true, t: "measure", mtype: "circle", style: { color: "#ff8800" },
      waypoints: [{ lat: 40, lng: -3 }, { lat: 40, lng: -2 }] },
    { name: "Cuadrícula", checked: true, t: "elevGrid", cells: [] },
    { name: "Ortofoto", checked: true, t: "imageOverlay", box: [0, 0, 1, 1], dataUrl: "data:,", opacity: 1 }
  ]
}];

/* ---------- GeoJSON ---------- */
const g = x.recordsToGeoJson(tree);
const out = JSON.parse(g.text);
ok(out.type === "FeatureCollection" && out.name === ROOT, "FeatureCollection con el nombre del nodo exportado");
/* marcador, línea, polígono, mismo estilo, las 2 del multi, ruta y círculo */
ok(g.count === 8 && out.features.length === 8, "8 entidades: " + g.count);
ok(g.skipped.map(s => s.name).join() === "Cuadrícula,Ortofoto", "lo no representable se nombra: " + JSON.stringify(g.skipped));

const byName = n => out.features.filter(f => f.properties.name === n);
const marker = byName("Marcador \"A\"")[0];
ok(marker.geometry.coordinates[2] === 650, "la altitud se conserva");
ok(marker.properties.ref === "A-1" && marker.properties.n === 7, "las properties originales se conservan");
ok(marker.properties.name_orig === "orig", "un `name` distinto del original no lo pisa sin dejar rastro");
ok(marker.properties.description === "<b>hola</b> & adiós", "la ficha va a description");
ok(marker.properties["marker-color"] === "#ff0000" && !("folder" in marker.properties), "marker-color; sin carpeta en el primer nivel");

const line = byName("Línea")[0];
ok(line.properties.folder === "Sub", "la carpeta (relativa al nodo exportado) va en properties.folder");
ok(line.properties.stroke === "#00ff00" && line.properties["stroke-width"] === 5, "estilo de línea en simplestyle");
ok(!("fill" in line.properties), "una línea no lleva relleno");
const poly = byName("Polígono")[0];
ok(poly.properties.fill === "#ffff00" && poly.properties["fill-opacity"] === 0.5, "relleno del polígono");
ok(poly.geometry.coordinates.length === 2, "el agujero del polígono se conserva");

/* Las claves simplestyle son las que lee el importador: ida y vuelta del aspecto */
const back = gj.geojsonStyle(poly.properties);
ok(back.color === "#0000ff" && back.weight === 3 && back.fillColor === "#ffff00" && back.fillOpacity === 0.5,
  "geojsonStyle(exportado) recupera el estilo: " + JSON.stringify(back));
ok(out.features.every(f => gj.validGeometry(JSON.parse(JSON.stringify(f.geometry)))), "toda geometría exportada pasa validGeometry");

/* Mediciones */
const route = byName("Ruta")[0];
ok(route.geometry.type === "LineString" && route.properties.measure === "route", "ruta → LineString");
ok(near(route.properties.length_m, 111195, 100), "longitud de la ruta (1° de meridiano): " + route.properties.length_m);
const circle = byName("Círculo")[0];
const ring = circle.geometry.coordinates[0];
const center = { lat: 40, lng: -3 };
ok(circle.geometry.type === "Polygon" && ring.length === 121, "círculo → polígono de 120 lados");
ok(ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1], "anillo cerrado exacto");
const r = x.haversineM(center, { lat: 40, lng: -2 });
ok(ring.every(([lng, lat]) => near(x.haversineM(center, { lat, lng }), r, r * 1e-3)),
  "cada vértice del círculo está a r del centro (geodésico, ±0,1 %)");
ok(near(circle.properties.radius_m, r, 0.01), "radio en properties");

/* Un nodo suelto (hoja) se exporta tal cual, sin carpeta */
const single = JSON.parse(x.recordsToGeoJson([tree[0].children[0]]).text);
ok(single.name === "Marcador \"A\"" && single.features.length === 1, "una capa suelta: su nombre y su entidad");

/* ---------- KML ---------- */
const k = x.recordsToKml(tree);
const { doc, errors } = parseXml(k.text);
ok(errors.length === 0, "el KML es XML bien formado: " + errors.join("; "));
ok(k.count === 7, "7 Placemark (las dos geometrías de 'Multi' van juntas en una MultiGeometry): " + k.count);
ok(k.skipped.length === 2, "lo no representable se nombra");
ok(imp.text(doc, "name") === ROOT, "el nombre del documento se escapa y se recupera");
const pms = imp.elsByTag(doc, "Placemark");
ok(pms.length === 7, "7 Placemarks en el documento");
ok(imp.elsByTag(doc, "Folder").length === 1, "las carpetas internas son Folder");
const folder = imp.elsByTag(doc, "Folder")[0];
ok(imp.ownVisibility(folder) === false, "una carpeta desmarcada va con <visibility>0");
ok(imp.directChildText(folder, "open") === null, "una carpeta colapsada no lleva <open>");

const idx = imp.buildStyleIndex(doc);
const pmByName = n => pms.find(p => imp.text(p, "name") === n);
const pLine = pmByName("Línea");
const sLine = imp.placemarkStyle(pLine, idx);
ok(sLine.color === "#00ff00" && sLine.weight === 5, "estilo de línea recuperado por el importador: " + JSON.stringify(sLine));
const sPoly = imp.placemarkStyle(pmByName("Polígono"), idx);
ok(sPoly.color === "#0000ff" && sPoly.fillColor === "#ffff00" && near(sPoly.fillOpacity, 0.5, 0.01),
  "estilo de polígono recuperado: " + JSON.stringify(sPoly));
const nStyles = imp.elsByTag(doc, "Style").length;
ok(nStyles === 6, "los estilos iguales se comparten (línea y 'Mismo estilo' un solo Style): " + nStyles);

const pPoint = pmByName("Marcador \"A\"");
ok(imp.text(pPoint, "description") === "<b>hola</b> & adiós", "la ficha HTML va en CDATA y se recupera como texto");
ok(k.text.includes("<description><![CDATA[<b>hola</b> & adiós]]></description>") && !k.text.includes("&lt;b&gt;"),
  "la ficha se escribe tal cual en CDATA, sin escapar");
const pos = imp.parseCoords(imp.text(pPoint, "coordinates"));
ok(pos.length === 1 && pos[0][0] === 40.4 && pos[0][1] === -3.7 && pos[0][2] === 650, "coordenadas y altitud: " + JSON.stringify(pos));
ok(imp.elsByTag(doc, "IconStyle").length === 1, "el color del marcador va en IconStyle");
ok(/<Data name="ref"><value>A-1<\/value>/.test(k.text) && /<Data name="n"><value>7<\/value>/.test(k.text),
  "las properties van a ExtendedData");
/* Y vuelven: el importador lee ExtendedData como properties (siempre texto) */
const back2 = imp.parseExtendedData(pPoint);
ok(back2 && back2.ref === "A-1" && back2.n === "7" && back2.name === "orig", "ida y vuelta de las properties por ExtendedData: " + JSON.stringify(back2));

const pPoly = pmByName("Polígono");
const rings = imp.parsePolygon(imp.elsByTag(pPoly, "Polygon")[0]);
ok(rings && rings.length === 2, "el polígono vuelve con su agujero");
ok(imp.elsByTag(pmByName("Multi"), "MultiGeometry").length === 1, "varias geometrías → MultiGeometry");
ok(imp.ownVisibility(pPoint) === true, "visibilidad por defecto");

/* Colores: aabbggrr */
ok(x.cssToKmlColor("#ff0000") === "ff0000ff", "rojo opaco = ff0000ff");
ok(x.cssToKmlColor("#abc") === "ffccbbaa", "#rgb se expande");
ok(x.cssToKmlColor("#336699", 0.5) === "80996633", "alfa 0,5 = 80");
ok(x.cssToKmlColor("red") === "ffff8833", "un nombre CSS cae al azul por defecto");
ok(imp.kmlColor(x.cssToKmlColor("#12ab34", 1)).color === "#12ab34", "kmlColor deshace cssToKmlColor");

/* Escapes y caracteres de control */
ok(x.xmlEsc("<a href=\"x\">&'") === "&lt;a href=&quot;x&quot;&gt;&amp;&apos;", "xmlEsc");
const dirty = x.recordsToKml([{ name: "Mal\u0001o\u0000", checked: true, t: "layer", style: null,
  geo: fc([feat({ type: "Point", coordinates: [0, 0] })]) }]);
ok(parseXml(dirty.text).errors.length === 0 && !/[\u0000-\u0008]/.test(dirty.text), "se quitan los caracteres de control no válidos en XML 1.0");

/* CDATA: la única secuencia que no cabe es "]]>", que se parte en dos secciones */
ok(x.xmlCdata("a]]>b") === "<![CDATA[a]]]]><![CDATA[>b]]>", "xmlCdata parte el terminador");
for (const desc of ["a]]>b", "]]>x", "x]]>", "]]>]]>", "]]]>", "]]]]>>", "<p class=\"a\">]]> & 'x'</p>", "sin nada raro"]) {
  const r = x.recordsToKml([{ name: "F", checked: true, t: "layer", style: null, desc,
    geo: fc([feat({ type: "Point", coordinates: [1, 2] })]) }]);
  const p = parseXml(r.text);
  ok(p.errors.length === 0, "KML bien formado con la ficha " + JSON.stringify(desc) + ": " + p.errors.join("; "));
  ok(imp.text(imp.elsByTag(p.doc, "Placemark")[0], "description") === desc.trim(),
    "la ficha " + JSON.stringify(desc) + " vuelve idéntica");
}
const dirtyCard = x.recordsToKml([{ name: "F", checked: true, t: "layer", style: null, desc: "<b>Mal\u0001o\u0000</b>",
  geo: fc([feat({ type: "Point", coordinates: [0, 0] })]) }]);
ok(parseXml(dirtyCard.text).errors.length === 0 && !/[\u0000-\u0008]/.test(dirtyCard.text) && dirtyCard.text.includes("<b>Malo</b>"),
  "una ficha con caracteres de control sale limpia y bien formada");

/* Entradas hostiles: no lanzan y no inventan geometría */
const junk = [
  { name: "a", checked: true, t: "layer", geo: null },
  { name: "b", checked: true, t: "layer", geo: fc([feat({ type: "Point", coordinates: [NaN, 1] })]) },
  { name: "c", checked: true, t: "measure", mtype: "route", waypoints: [{ lat: 1, lng: 1 }] },
  { name: "d", checked: true, t: "layer", geo: { type: "FeatureCollection", features: "no" } },
  { name: "e", checked: true, t: "folder", collapsed: false, children: [] }
];
const jk = x.recordsToKml(junk), jg = x.recordsToGeoJson(junk);
ok(jk.count === 0 && JSON.parse(jg.text).features.length === 0, "basura: nada que exportar, sin lanzar");

/* Un servicio ArcGIS tiene hijos pero NO es una carpeta: se deja fuera
   entero y se nombra UNA vez (no una por cada capa del catálogo), tanto
   suelto como dentro de una carpeta, y no arrastra a sus vecinos.       */
const svc = { t: "arcgis", name: "Servicio_5", checked: true, collapsed: false, url: "https://x.example.org/rest/services/S/MapServer",
  children: [{ t: "arcgisLayer", name: "TMA", checked: true, id: 1 }, { t: "arcgisLayer", name: "CTR", checked: true, id: 2 }] };
const pin = { name: "Faro", checked: true, t: "layer", style: null, geo: fc([feat({ type: "Point", coordinates: [1, 2] })]) };
for (const [fmt, out] of [["KML", x.recordsToKml([svc])], ["GeoJSON", x.recordsToGeoJson([svc])]]) {
  ok(out.count === 0 && out.skipped.map(s => s.name).join() === "Servicio_5", fmt + ": un servicio suelto se nombra una vez y no exporta nada: " + JSON.stringify(out.skipped));
}
for (const [fmt, out] of [["KML", x.recordsToKml([{ t: "folder", name: "Carpeta", checked: true, collapsed: false, children: [svc, pin] }])],
  ["GeoJSON", x.recordsToGeoJson([{ t: "folder", name: "Carpeta", checked: true, collapsed: false, children: [svc, pin] }])]]) {
  ok(out.count === 1 && out.skipped.map(s => s.name).join() === "Servicio_5", fmt + ": dentro de una carpeta se deja fuera sin tocar a su vecino: " + JSON.stringify(out.skipped) + " " + out.count);
}

/* Mensaje de lo omitido: plural y tope de nombres */
ok(x.skippedMessage([{ name: "A" }], "KML") === "«A» se queda fuera de KML: solo se exportan capas y mediciones.", "singular");
ok(/se quedan fuera de GeoJSON/.test(x.skippedMessage([{ name: "A" }, { name: "B" }], "GeoJSON")), "plural");
const many = Array.from({ length: 7 }, (_, i) => ({ name: "N" + i }));
ok(/«N4» \+2 se quedan/.test(x.skippedMessage(many, "KML")) && !/N5/.test(x.skippedMessage(many, "KML")), "más de cinco: los cinco primeros y +N");

/* Modo de altitud de un polígono (`kiteAlt`, 20-kml-geom.js): se escribe de vuelta en KML
   (antes de los anillos, y con gx: solo para el fondo marino) y viaja como miembro propio
   del Feature en GeoJSON; un valor que no sea de los cuatro es «sin modo» y no sale. */
const zRing = [[0, 0, 5], [1, 0, 5], [1, 1, 5], [0, 0, 5]];
const withMode = mode => ({ name: "P-" + mode, checked: true, t: "layer", style: null,
  geo: fc([{ ...feat({ type: "Polygon", coordinates: [zRing] }), kiteAlt: mode }]) });
const modeKml = m => x.recordsToKml([withMode(m)]).text;
ok(/<Polygon><altitudeMode>absolute<\/altitudeMode><outerBoundaryIs>/.test(modeKml("abs")), "abs → absolute, antes de los anillos");
ok(/<Polygon><altitudeMode>relativeToGround<\/altitudeMode>/.test(modeKml("agl")), "agl → relativeToGround");
ok(/<Polygon><altitudeMode>clampToGround<\/altitudeMode>/.test(modeKml("ground")), "ground → clampToGround");
ok(/<Polygon><gx:altitudeMode>relativeToSeaFloor<\/gx:altitudeMode>/.test(modeKml("sea")) && /<kml [^>]*xmlns:gx="http:\/\/www\.google\.com\/kml\/ext\/2\.2"/.test(modeKml("sea")),
  "sea → gx:relativeToSeaFloor y declara el espacio de nombres gx");
ok(!/xmlns:gx/.test(modeKml("abs")), "sin el fondo marino no se declara gx");
/* Without a mode KITE reads the Z as AMSL, and a KML with no <altitudeMode> means «on the
   ground»: it is written as absolute, or Google Earth would flatten it         */
ok([undefined, "volando"].every(m => modeKml(m).includes("<Polygon><altitudeMode>absolute</altitudeMode><outerBoundaryIs>")), "no mode, or an unknown one, with altitude: absolute");
{
  const out = (geometry, extra) => x.recordsToKml([{ name: "A", checked: true, t: "layer", style: null, geo: fc([{ ...feat(geometry), ...extra }]) }]).text;
  const ABS = "<altitudeMode>absolute</altitudeMode>", times = (text, what) => text.split(what).length - 1;
  ok(out({ type: "Point", coordinates: [0, 0, 5] }).includes("<Point>" + ABS) && out({ type: "LineString", coordinates: [[0, 0, 0], [1, 0, -3]] }).includes("<LineString>" + ABS), "a point and a line too, also below the sea");
  ok(out({ type: "Polygon", coordinates: [zRing] }, { kiteExt: true }).includes("<Polygon><extrude>1</extrude>" + ABS), "with <extrude>, which on the ground would draw no walls");
  for (const g of [{ type: "Point", coordinates: [0, 0] }, { type: "Point", coordinates: [0, 0, 0] }, { type: "LineString", coordinates: [[0, 0], [1, 0]] },
                   { type: "Polygon", coordinates: [zRing.map(p => [p[0], p[1], 0])] }]) {
    ok(!/altitudeMode/.test(out(g)), "no altitude, or all zeros: no mode, on the ground: " + JSON.stringify(g));
  }
  const mixed = out({ type: "MultiLineString", coordinates: [[[0, 0, 0], [1, 0, 0]], [[0, 1, 7], [1, 1, 7]]] });
  ok(times(mixed, ABS) === 1 && mixed.indexOf(ABS) > mixed.lastIndexOf("<LineString>"), "each piece on its own: only the one with altitude: " + mixed);
  ok(!out({ type: "Polygon", coordinates: [zRing] }, { kiteAlt: "ground" }).includes("absolute"), "a mode that is there is never replaced");
  const track = out({ type: "LineString", coordinates: [[0, 0, 5], [1, 0, 6]] }, { properties: { coordTimes: ["2026-09-12T07:00:00Z", "2026-09-12T07:01:00Z"] } });
  ok(track.includes("<gx:Track>" + ABS + "<when>"), "and a track with hours, like the ones of a GPX: " + track);
}
ok(parseXml(modeKml("sea")).errors.length === 0, "el KML con gx: es XML bien formado");
const multi = { name: "M", checked: true, t: "layer", style: null, geo: fc([{ ...feat({ type: "MultiPolygon", coordinates: [[zRing], [zRing]] }), kiteAlt: "agl" }]) };
ok((x.recordsToKml([multi]).text.match(/<altitudeMode>relativeToGround/g) || []).length === 2, "un MultiPolygon: el modo en cada polígono");
const gjMode = JSON.parse(x.recordsToGeoJson([withMode("agl"), withMode("x"), { ...withMode("abs"), geo: fc([feat({ type: "Polygon", coordinates: [zRing] })]) }]).text).features;
ok(gjMode[0].kiteAlt === "agl" && !("kiteAlt" in gjMode[1]) && !("kiteAlt" in gjMode[2]), "GeoJSON: kiteAlt como miembro del Feature, solo si es válido");
ok(!("kiteAlt" in gjMode[0].properties), "y no en properties (no es un atributo del usuario)");

/* Lines and points carry their mode too, and <extrude> (`kiteExt`) comes before it */
{
  const zLine = [[0, 0, 5], [1, 0, 6]];
  const rec = (geometry, extra) => ({ name: "A", checked: true, t: "layer", style: null, geo: fc([{ ...feat(geometry), ...extra }]) });
  const kml = (geometry, extra) => x.recordsToKml([rec(geometry, extra)]).text;
  for (const [tag, geometry] of [["Point", { type: "Point", coordinates: zLine[0] }], ["LineString", { type: "LineString", coordinates: zLine }],
                                 ["Polygon", { type: "Polygon", coordinates: [zRing] }]]) {
    const text = kml(geometry, { kiteAlt: "agl", kiteExt: true });
    ok(text.includes(`<${tag}><extrude>1</extrude><altitudeMode>relativeToGround</altitudeMode>`), `${tag}: <extrude> and then the mode`);
    ok(parseXml(text).errors.length === 0, `${tag}: the KML is well formed`);
    ok(!/<extrude>/.test(kml(geometry, { kiteExt: "yes" })) && !/<extrude>/.test(kml(geometry, {})), `${tag}: only an exact true writes <extrude>`);
  }
  const gj = JSON.parse(x.recordsToGeoJson([rec({ type: "LineString", coordinates: zLine }, { kiteExt: true }),
                                            rec({ type: "LineString", coordinates: zLine }, { kiteExt: 1 })]).text).features;
  ok(gj[0].kiteExt === true && !("kiteExt" in gj[1]) && !("kiteExt" in gj[0].properties), "GeoJSON: kiteExt as an own member, only when true");
}

/* A track with all its hours goes out as <gx:Track> and comes back the same */
{
  const T = ["2026-09-12T07:00:00Z", "2026-09-12T07:01:00Z", "2026-09-12T07:02:00Z", "2026-09-12T07:03:00Z"];
  const line = [[-3, 40, 100], [-3.1, 40.1, 110]], line2 = [[-3.2, 40.2], [-3.3, 40.3]];
  const kml = (geometry, coordTimes, extra = {}) => x.recordsToKml([{ name: "A", checked: true, t: "layer", style: null,
    geo: fc([{ type: "Feature", properties: { ref: "7", coordTimes }, geometry, ...extra }]) }]).text;
  const back = text => {
    const { doc, errors } = parseXml(text);
    ok(errors.length === 0, "well formed: " + errors);
    return imp.placemarkGeomEls(imp.elsByTag(doc, "Placemark")[0]).trackEls.map(els => els.map(imp.parseKmlTrack));
  };
  let text = kml({ type: "LineString", coordinates: line }, T.slice(0, 2), { kiteAlt: "abs" });
  ok(/xmlns:gx=/.test(text) && text.includes("<gx:Track><altitudeMode>absolute</altitudeMode><when>") && !/LineString|coordTimes/.test(text) && text.includes('name="ref"'),
    "one <gx:Track>, its mode first, and the hours only once: " + text);
  let t = back(text);
  ok(t.length === 1 && JSON.stringify(t[0][0].times) === JSON.stringify(T.slice(0, 2)) && JSON.stringify(t[0][0].pts) === "[[40,-3,100],[40.1,-3.1,110]]", "round trip: " + JSON.stringify(t));
  text = kml({ type: "MultiLineString", coordinates: [line, line2] }, [T.slice(0, 2), T.slice(2)]);
  t = back(text);
  ok(text.includes("<gx:MultiTrack>") && t.length === 1 && t[0].length === 2 && t[0][1].times[1] === T[3] && t[0][1].pts[0].length === 2, "several stretches: one <gx:MultiTrack>: " + JSON.stringify(t));
  ok(kml({ type: "LineString", coordinates: line }, ["Sat, 12 Sep 2026 07:00:00 GMT", T[1]]).includes("<when>2026-09-12T07:00:00.000Z</when>"), "an hour in another form goes out as ISO");
  text = kml({ type: "MultiLineString", coordinates: [line, line2] }, [T.slice(0, 2), T.slice(2)], { kiteAlt: "abs", kiteExt: true });
  ok(text.split("<gx:Track><extrude>1</extrude><altitudeMode>absolute</altitudeMode><when>").length === 3 && !text.includes("LineString"), "<extrude> in each stretch, before the mode as the schema asks: " + text);
  text = kml({ type: "MultiLineString", coordinates: [line, line2] }, [[T[0], null], [null, null]]);
  t = back(text);
  ok(text.split("<when/>").length === 4 && !/coordTimes|LineString/.test(text) && JSON.stringify(t[0].map(s => s.times)) === JSON.stringify([[T[0], null], [null, null]]), "a point with no hour goes with an empty <when/> and comes back without it: " + text);
  for (const [why, times, extra] of [["no hour at all", [null, null]], ["other length", [T[0]]], ["not a date", [T[0], "<x>"]]]) {
    text = kml({ type: "LineString", coordinates: line }, times, extra);
    ok(text.includes("<LineString>") && !text.includes("gx:Track") && text.includes('name="coordTimes"'), "stays a line with its hours as data: " + why);
  }
}

if (!process.exitCode) console.log("EXPORT FORMATS TESTS OK");

/* The marker look makes the round trip too, and the Leaflet pin writes no colour: it is a PNG that cannot take one,
   so its default blue would turn every pin into a blue circle on re-import. */
{
  const rec = (name, mstyle, x) => ({ t: "layer", name, checked: true, mstyle,
    geo: { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [x, 40] } }] } });
  const out = x.recordsToKml([{ t: "file", name: "f", checked: true, children: [
    rec("Gota", { icon: "leaflet-pin", color: "#1b5e97", size: 41 }, 1),
    rec("Circulo", { icon: "circle", color: "#00ff00", size: 21 }, 2),
    rec("Sin icono", { icon: "none", color: "#1b5e97", size: 41 }, 3)] }]);
  const { doc: d2 } = parseXml(out.text);
  const idx2 = imp.buildStyleIndex(d2);
  const look = n => imp.kmlMarkerToMstyle(imp.placemarkMarkerStyle(imp.elsByTag(d2, "Placemark").find(p => imp.text(p, "name") === n), idx2), null);
  ok(look("Gota") && look("Gota").icon === "leaflet-pin" && look("Gota").color === "#1b5e97", "the pin writes no colour: it comes back as the pin in the default colour: " + JSON.stringify(look("Gota")));
  const c = look("Circulo");
  ok(c.icon === "circle" && c.color === "#00ff00" && c.size === 21, "a coloured circle keeps its colour and size on the way back: " + JSON.stringify(c));
  ok(look("Sin icono").icon === "none", "«Ninguno» goes out as scale 0 and comes back as «Ninguno»");
}
