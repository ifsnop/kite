const { fn, between, constDecl } = require("./_extract");
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); process.exitCode = 1; } };

/* ---------- Elegir la propiedad-nombre (Fase 1) ---------- */
const nameSrc = between("const GEOJSON_TYPES = new Set(", "async function buildGeoJsonRecords");
const { geojsonFeatures, needsNamePicker, propsFingerprint, splitFingerprint, composeFeatureName, resolveFeatureName } =
  new Function(fn("stringifyPropValue") + "\n" + nameSrc
    + "\nreturn {geojsonFeatures, needsNamePicker, propsFingerprint, splitFingerprint, composeFeatureName, resolveFeatureName};")();

// geojsonFeatures
ok(geojsonFeatures({ type: "FeatureCollection", features: [{ type: "Feature" }] }).length === 1,
  "FeatureCollection: devuelve su array de features");
ok(geojsonFeatures({ type: "FeatureCollection" }).length === 0,
  "FeatureCollection sin features: array vacío, no lanza");
ok(geojsonFeatures({ type: "Feature", properties: {} })[0].type === "Feature",
  "Feature suelto: se envuelve en un array de un elemento");
ok(geojsonFeatures({ type: "Point", coordinates: [0, 0] })[0].geometry.type === "Point",
  "geometría suelta: se envuelve como Feature con properties vacío");
let threw = false;
try { geojsonFeatures({ type: "Bogus" }); } catch { threw = true; }
ok(threw, "tipo desconocido: lanza");
threw = false;
try { geojsonFeatures(null); } catch { threw = true; }
ok(threw, "no es un objeto: lanza");

// needsNamePicker: ya no se asume name/title, basta con que haya claves
ok(needsNamePicker({}) === false, "properties vacío: no hace falta preguntar");
ok(needsNamePicker({ name: "x" }) === true, "con name también se pregunta: no se asume");
ok(needsNamePicker({ title: "x" }) === true, "con title también se pregunta: no se asume");
ok(needsNamePicker({ ref: "A-04" }) === true, "con claves: hace falta preguntar");
ok(needsNamePicker(null) === false, "no-objeto: no hace falta preguntar");

// propsFingerprint
ok(propsFingerprint({ a: 1, b: 2 }) === propsFingerprint({ b: 99, a: "x" }),
  "mismas claves en distinto orden: misma huella");
ok(propsFingerprint({ a: 1 }) !== propsFingerprint({ b: 1 }),
  "claves distintas: huella distinta");
ok(propsFingerprint({}) === "[]", "sin claves: huella estable");

// con ORIGEN: cada capa de un servicio tiene su propia asociación aunque comparta campos
const campos = { OBJECTID: 1, NAME_TXT: "x", TYPE_CODE: "A" };
const capa10 = propsFingerprint(campos, "arcgis:https://s.example.org/rest/services/S/MapServer#10");
const capa6 = propsFingerprint(campos, "arcgis:https://s.example.org/rest/services/S/MapServer#6");
const otroServicio = propsFingerprint(campos, "arcgis:https://t.example.org/rest/services/S/MapServer#10");
ok(capa10 !== capa6 && capa10 !== otroServicio && capa6 !== otroServicio, "mismos campos, otra capa u otro servicio: otra clave");
ok(capa10 !== propsFingerprint(campos), "y distinta de la de un archivo cualquiera con esos campos");
ok(propsFingerprint(campos, "") === propsFingerprint(campos) && propsFingerprint(campos, null) === propsFingerprint(campos),
  "sin origen (o vacío) es la huella de siempre: lo ya guardado sigue valiendo");
ok(propsFingerprint({ b: 1, a: 2 }, "o") === propsFingerprint({ a: 9, b: 9 }, "o"), "con origen, el orden de las claves tampoco cuenta");
// splitFingerprint
let sp = splitFingerprint(capa10);
ok(sp.scope === "arcgis:https://s.example.org/rest/services/S/MapServer#10" && sp.keys.join() === "NAME_TXT,OBJECTID,TYPE_CODE",
  "splitFingerprint deshace una huella con origen: " + JSON.stringify(sp));
sp = splitFingerprint(propsFingerprint({ ref: 1, mun: 2 }));
ok(sp.scope === "" && sp.keys.join() === "mun,ref", "y una sin origen: " + JSON.stringify(sp));
sp = splitFingerprint('["a\\nb","c"]');
ok(sp.scope === "" && sp.keys.join("|") === "a\nb|c", "un salto de línea dentro de una clave va escapado en el JSON y no se confunde con el separador");
sp = splitFingerprint("esto no es una huella");
ok(sp.scope === "" && sp.keys.join() === "esto no es una huella", "una huella ilegible se enseña tal cual, sin lanzar");
sp = splitFingerprint("origen\nno json");
ok(sp.scope === "origen" && sp.keys.join() === "no json", "con origen pero claves ilegibles tampoco lanza");

// composeFeatureName
ok(composeFeatureName({ ref: "A-04", mun: "Madrid" }, ["ref", "mun"]) === "A-04 / Madrid",
  "une los valores con « / » en el orden elegido");
ok(composeFeatureName({ ref: "A-04", mun: "Madrid" }, ["mun", "ref"]) === "Madrid / A-04",
  "el orden de las claves manda, no el de las properties");
ok(composeFeatureName({ ref: "A-04" }, ["ref", "mun"]) === "A-04",
  "clave ausente: se omite, sin separador colgando");
ok(composeFeatureName({ ref: "  ", mun: "Madrid" }, ["ref", "mun"]) === "Madrid",
  "valor vacío o en blanco: se omite");
ok(composeFeatureName({ n: 7, o: { a: 1 } }, ["n", "o"]) === '7 / {"a":1}',
  "números y objetos se muestran como en la tabla de properties");
ok(composeFeatureName({ ref: "x" }, ["otra"]) === "", "ninguna presente: cadena vacía");
ok(composeFeatureName({ ref: "x" }, null) === "" && composeFeatureName(null, ["ref"]) === "",
  "sin selección o sin properties: cadena vacía, no lanza");

// resolveFeatureName
ok(resolveFeatureName({ ref: "A-04" }, 0, ["ref"]) === "A-04",
  "usa la propiedad elegida cuando está presente");
ok(resolveFeatureName({ tipo: "urbano" }, 2, ["ref"]) === "Elemento 3",
  "si el feature no tiene la clave elegida, cae en Elemento N");
ok(resolveFeatureName({ name: "Casa" }, 0, ["ref"]) === "Elemento 1",
  "sin respaldo a name: no se asume como nombre");
ok(resolveFeatureName({ name: "Casa" }, 0, null) === "Elemento 1",
  "sin selección, name tampoco se usa");
ok(resolveFeatureName({}, 4, null) === "Elemento 5",
  "sin nada, Elemento N (1-based)");

/* ---------- Tabla de properties (Fase 3) ---------- */
const propSrc = between("const escapeHtml = s =>", "function infoHtmlFor");
const { stringifyPropValue, propertiesTableHtml } =
  new Function(propSrc + "\nreturn {stringifyPropValue, propertiesTableHtml};")();

ok(stringifyPropValue(null) === "" && stringifyPropValue(undefined) === "",
  "null/undefined se muestran vacíos");
ok(stringifyPropValue({ a: 1 }) === '{"a":1}', "objeto anidado: JSON.stringify");
ok(stringifyPropValue([1, 2]) === "[1,2]", "array anidado: JSON.stringify");
ok(stringifyPropValue(42) === "42" && stringifyPropValue(true) === "true",
  "número/booleano: String(v)");

let tableHtml = propertiesTableHtml({ ref: "A-04", tipo: "urbano" });
ok((tableHtml.match(/<tr>/g) || []).length === 2, "una fila por propiedad");
ok(tableHtml.includes("<td>ref</td>") && tableHtml.includes("<td>A-04</td>"),
  "clave y valor en la fila: " + tableHtml);
tableHtml = propertiesTableHtml({ mal: "<script>alert(1)</script>" });
ok(!tableHtml.includes("<script>"), "escapa entrada hostil en el valor: " + tableHtml);
tableHtml = propertiesTableHtml({ "<b>": "x" });
ok(!tableHtml.includes("<b>"), "escapa entrada hostil en la clave: " + tableHtml);

/* ---------- Menú contextual con varias capas (Fase 4) ---------- */
/* CTX_MENU_ITEMS y layerCtxItems/ctxItemsFor NO son contiguos en el
   archivo (entre medias hay creación de DOM: ctxMenuEl, closeCtxMenu…),
   así que se extraen por separado.                                    */
const ctxSrc = between("const CTX_MENU_ITEMS = [", "const ctxMenuEl")
  + fn("goToNodeAndBlink") + fn("showLayerInfoAndBlink") + fn("editPropertiesAndBlink")
  + constDecl("STYLE_EDITABLE_KINDS")
  /* aquí ninguna capa es una ruta: el ítem del perfil no llega a pedirse */
  + constDecl("isRouteLi") + constDecl("hoursCtxItem")
  + fn("layerCtxItems") + fn("ctxItemsFor");
global.infoHtmlFor = li => li._info || null; /* stub: evita depender de DOM/Leaflet */
/* Se stubea lo que NO se está probando —highlightNode, showLayerInfo,
   openStyleDialog, styleKind y el parpadeo en sí, que necesitan
   nodeLayer/setLayerVisible sobre <li> reales y aquí los "li" son
   objetos sueltos {_name,_info,_kind}— pero las tres envolturas del
   menú se extraen DE VERDAD: lo que se comprueba es el enrutado (qué
   capa le llega a cada acción) y que las tres hagan parpadear la capa,
   que es lo único que dice CUÁL de las que hay bajo el cursor se ha
   elegido.                                                            */
/* These loose objects are never a single marker: no «Itinerario» entry (69-routing.js) */
global.soleMarker = () => null;
/* «Poner horas…» (79-track-hours.js): only for the ones marked as a line here */
global.canPutHours = li => !!li._line;
global.hoursCalls = [];
global.openHoursDialog = li => { global.hoursCalls.push(li); };
global.highlightCalls = [];
global.showInfoCalls = [];
global.editCalls = [];
global.blinkCalls = [];
const api = new Function(
  "infoHtmlFor", "showLayerInfo", "highlightNode", "openStyleDialog", "styleKind", "blinkLayer",
  ctxSrc + "\nreturn {CTX_MENU_ITEMS, ctxItemsFor};"
)(global.infoHtmlFor,
  li => { global.showInfoCalls.push(li); },
  li => { global.highlightCalls.push(li); },
  li => { global.editCalls.push(li); },
  li => li._kind || null,
  li => { global.blinkCalls.push(li); });
const { CTX_MENU_ITEMS, ctxItemsFor } = api;

// 0 hits: el menú genérico del mapa, sin cambios
ok(ctxItemsFor([]) === CTX_MENU_ITEMS, "sin capas bajo el cursor: se usa CTX_MENU_ITEMS tal cual");

// «Poner horas…»: only over lines; one, directly; several, one entry each by name
{
  const a = { _name: "A", _line: true }, b = { _name: "B", _line: true }, z = { _name: "Zona" };
  const hours = hits => ctxItemsFor(hits).filter(i => i.label === "Poner horas…");
  ok(hours([z]).length === 0 && hours([a]).length === 1 && !hours([a])[0].items, "offered over a line and not over anything else");
  hours([z, b])[0].action();
  ok(global.hoursCalls.length === 1 && global.hoursCalls[0] === b, "a line under other layers: directly for that line");
  const many = hours([a, z, b]);
  ok(many.length === 1 && many[0].items.map(i => i.label).join() === "A,B", "several lines: a submenu by name");
  many[0].items[0].action();
  ok(global.hoursCalls[1] === a, "and each entry is about its line");
}

// 1 hit: ítems directos de esa capa, sin submenú
const liSolo = { _name: "Parcela A", _info: null };
let items = ctxItemsFor([liSolo]);
ok(items[0].label === "Ir al nodo en el panel" && !items[0].items,
  "1 capa: 'Ir al nodo' actúa directo, sin submenú");
ok(items[1].separator === true, "1 capa sin info: separador tras 'Ir al nodo'");
ok(items[items.length - 1] === CTX_MENU_ITEMS[CTX_MENU_ITEMS.length - 1],
  "1 capa: CTX_MENU_ITEMS va al final");
const liConInfo = { _name: "Parcela B", _info: "<table></table>" };
items = ctxItemsFor([liConInfo]);
ok(items.some(it => it.label === "Mostrar atributos" && !it.items),
  "1 capa con info: aparece 'Mostrar atributos' directo");
ok(!items.some(it => it.label === "Editar propiedades"),
  "sin _kind editable: 'Editar propiedades' no aparece");
const liEditable = { _name: "Parcela E", _info: null, _kind: "polygon" };
items = ctxItemsFor([liEditable]);
ok(items.some(it => it.label === "Editar propiedades" && !it.items),
  "1 capa de tipo editable: aparece 'Editar propiedades' directo, distinto de 'Mostrar atributos'");

// 2+ hits: submenú con una entrada por capa
const liA = { _name: "Parcela A", _info: null };
const liB = { _name: "Parcela B", _info: "<table></table>", _kind: "polygon" };
const liC = { _name: "Parcela C", _info: "<table></table>" };
items = ctxItemsFor([liA, liB, liC]);
const goTo = items.find(it => it.label === "Ir al nodo en el panel");
ok(goTo && goTo.items && goTo.items.length === 3,
  "varias capas: 'Ir al nodo' es un submenú con una entrada por capa");
const showInfo = items.find(it => it.label === "Mostrar atributos");
ok(showInfo && showInfo.items.length === 2,
  "varias capas: 'Mostrar atributos' solo lista las que tienen info");
const editProps = items.find(it => it.label === "Editar propiedades");
ok(editProps && editProps.items.length === 1 && editProps.items[0].label === "Parcela B",
  "varias capas: 'Editar propiedades' solo lista las de tipo editable");
ok(items[items.length - 1] === CTX_MENU_ITEMS[CTX_MENU_ITEMS.length - 1],
  "varias capas: CTX_MENU_ITEMS también va al final");

global.editCalls.length = 0;
global.blinkCalls.length = 0;
editProps.items[0].action();
ok(global.editCalls[0] === liB, "el submenú de 'Editar propiedades' pasa la capa correcta");
ok(global.blinkCalls[0] === liB, "y hace parpadear ESA capa");

// invocar una entrada del submenú llama a la función correcta con la capa correcta
global.highlightCalls.length = 0;
global.blinkCalls.length = 0;
goTo.items[1].action();
ok(global.highlightCalls[0] === liB, "el submenú de 'Ir al nodo' pasa la capa correcta");
ok(global.blinkCalls[0] === liB, "y hace parpadear ESA capa, no otra");
global.showInfoCalls.length = 0;
global.blinkCalls.length = 0;
showInfo.items[0].action();
ok(global.showInfoCalls[0] === liB, "el submenú de 'Mostrar atributos' pasa la capa correcta");
/* Lo pedido: con varias capas superpuestas, la ficha sale con un nombre
   y unos datos que no dicen cuál de ellas es. El parpadeo sí.        */
ok(global.blinkCalls[0] === liB,
  "y la hace parpadear igual que 'Ir al nodo': es lo único que identifica cuál se eligió");

/* Con UNA sola capa el ítem es directo, y parpadea lo mismo: la regla
   es la misma para los dos caminos, no una para cada uno.            */
global.showInfoCalls.length = 0;
global.blinkCalls.length = 0;
ctxItemsFor([liConInfo]).find(it => it.label === "Mostrar atributos").action();
ok(global.showInfoCalls[0] === liConInfo && global.blinkCalls[0] === liConInfo,
  "con una sola capa, 'Mostrar atributos' también parpadea");

// ninguna capa con info: no aparece "Mostrar atributos"
items = ctxItemsFor([liA, { _name: "Parcela D", _info: null }]);
ok(!items.some(it => it.label === "Mostrar atributos"),
  "varias capas, ninguna con info: 'Mostrar atributos' no aparece");

if (!process.exitCode) console.log("GEOJSON NAME PICKER / CTX MENU TESTS OK");
