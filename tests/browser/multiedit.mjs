/* Editar VARIOS nodos a la vez, y el nombre siempre a la vista de un
   trazo. Las dos cosas son de interfaz: lo que se prueba aquí es que el
   diálogo enseñe que un valor no es el mismo en todos, que aceptar sin
   tocarlo no lo iguale por detrás, y que la etiqueta permanente aparezca
   —y desaparezca— en la capa. Las funciones puras que deciden qué se
   aplica están en tests/multiedit.js.                                 */
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER MULTI-EDIT TESTS OK");
const browser = await launch();
const srv = await serve(READABLE, 8846);
const { page, errors } = await openApp(browser, srv.url);

await page.evaluate(() => {
  window.__limpiar = () => {
    document.getElementById("tree").innerHTML = "";
    rootUl = null;
    rootGroup.clearLayers();
    return ensureRootUl();
  };
  window.__poly = (ul, nombre, style) => {
    const capa = L.geoJSON({ type: "Feature", properties: {}, geometry: { type: "Polygon",
      coordinates: [[[-3.7, 40.4], [-3.6, 40.4], [-3.6, 40.5], [-3.7, 40.4]]] } }, { style });
    capa.addTo(rootGroup);
    const li = makeNode({ name: nombre, layer: capa, style });
    ul.appendChild(li);
    applyPolygonStyle(li);
    return li;
  };
  window.__abrir = nodos => {
    clearSelection();
    for (const n of nodos) setSelected(n, true);
    setSelCursor(nodos[0]);
    openStyleDialog(nodos[0]);
  };
  window.__mixta = id => document.getElementById(id).closest(".dlg-row").classList.contains("mixed");
  /* Mover un control como lo movería el usuario: el valor y su evento */
  window.__tocar = (id, valor) => {
    const el = document.getElementById(id);
    if (el.type === "checkbox") el.checked = valor;
    else el.value = valor;
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  };
  window.__tocarColor = (id, hex) => {
    /* El camino del selector de color: escribe en el botón y avisa */
    setColorButton(document.getElementById(id), hex);
    touchControl(document.getElementById(id));
    readStyleControls();
  };
  window.__tip = li => {
    const t = nodeLayer(li).getTooltip();
    return t && t.options.permanent ? t.getContent() : null;
  };
});

/* ---------- Lo que no coincide se ve, y no se aplica solo ---------- */
const abierto = await page.evaluate(() => {
  const ul = __limpiar();
  /* Mismo relleno, distinto contorno y distinto grosor */
  const base = { fillColor: "#ff0000", fillOpacity: 0.35 };
  window.__n = [
    __poly(ul, "Zona A", { ...base, color: "#ff0000", weight: 2 }),
    __poly(ul, "Zona B", { ...base, color: "#00ff00", weight: 5 })
  ];
  __abrir(__n);
  return {
    nombreValor: document.getElementById("mk-name").value,
    nombrePlaceholder: document.getElementById("mk-name").placeholder,
    nombreVisible: !document.getElementById("name-row").hidden,
    pesoValor: document.getElementById("pg-weight").value,
    pesoPlaceholder: document.getElementById("pg-weight").placeholder,
    pesoMixto: __mixta("pg-weight"),
    colorMixto: __mixta("pg-color"),
    rellenoMixto: __mixta("pg-fill-color"),
    opacidadMixta: __mixta("pg-fill-opacity")
  };
});
ok(abierto.nombreVisible, "con varios nodos el campo del nombre YA no se esconde");
ok(abierto.nombreValor === "" && abierto.nombrePlaceholder === "Zona A, Zona B",
  "va vacío y enseña los nombres que hay: " + JSON.stringify(abierto));
ok(abierto.pesoValor === "" && abierto.pesoPlaceholder === "varios",
  "un número que no coincide se queda en blanco y lo dice: "
  + JSON.stringify([abierto.pesoValor, abierto.pesoPlaceholder]));
ok(abierto.pesoMixto && abierto.colorMixto,
  "grosor y color van marcados como mezclados");
ok(!abierto.rellenoMixto && !abierto.opacidadMixta,
  "y lo que sí coincide en todos, no: " + JSON.stringify([abierto.rellenoMixto, abierto.opacidadMixta]));

/* La pestaña Atributos es de UNA capa: con varias sigue ahí y dice por qué */
const atributos = await page.evaluate(() => {
  document.getElementById("style-tab-btn-attrs").click();
  return {
    visible: !document.getElementById("style-tab-attrs").hidden,
    aviso: document.getElementById("style-attrs-empty").textContent,
    cuerpo: document.getElementById("style-attrs-body").innerHTML
  };
});
ok(atributos.visible && /una sola/.test(atributos.aviso) && atributos.cuerpo === "",
  "con varias capas, Atributos pide dejar una sola: " + JSON.stringify(atributos));
await page.evaluate(() => showStyleTab("styles"));

/* ---------- Tocar uno lo desmarca al momento ---------- */
const desmarcado = await page.evaluate(() => {
  __tocarColor("pg-color", "#0000ff");
  return { color: __mixta("pg-color"), peso: __mixta("pg-weight") };
});
ok(!desmarcado.color && desmarcado.peso,
  "tocar el color lo saca de la mezcla y deja el resto como estaba");

/* ---------- Aceptar: solo lo tocado viaja a todos ---------- */
const aplicado = await page.evaluate(() => {
  __tocar("pg-text-always", true);
  document.getElementById("style-accept").click();
  return __n.map(li => ({ nombre: li._name, color: li._style.color, weight: li._style.weight,
    siempre: !!li._style.textAlways, tip: __tip(li) }));
});
ok(aplicado.every(n => n.color === "#0000ff"),
  "el color tocado se aplica a todos: " + JSON.stringify(aplicado.map(n => n.color)));
ok(aplicado[0].weight === 2 && aplicado[1].weight === 5,
  "y el grosor, que no se tocó, sigue siendo el de cada uno: "
  + JSON.stringify(aplicado.map(n => n.weight)));
ok(aplicado.every(n => n.siempre), "la casilla nueva se aplica a los dos");
ok(aplicado[0].tip === "Zona A" && aplicado[1].tip === "Zona B",
  "y cada trazo enseña SU nombre, no el del primero: "
  + JSON.stringify(aplicado.map(n => n.tip)));
/* El nombre iba vacío y nadie escribió: no puede haber renombrado nada */
ok(aplicado[0].nombre === "Zona A" && aplicado[1].nombre === "Zona B",
  "aceptar sin escribir el nombre no renombra: " + JSON.stringify(aplicado.map(n => n.nombre)));

/* ---------- Pero escribirlo sí renombra todos ---------- */
const renombrado = await page.evaluate(() => {
  __abrir(__n);
  __tocar("mk-name", "Zona única");
  document.getElementById("style-accept").click();
  return __n.map(li => ({ nombre: li._name, tip: __tip(li),
    fila: li.querySelector(":scope > .node-row > label").textContent }));
});
ok(renombrado.every(n => n.nombre === "Zona única" && n.fila === "Zona única"),
  "escribir un nombre con varios seleccionados los renombra todos: "
  + JSON.stringify(renombrado));
ok(renombrado.every(n => n.tip === "Zona única"),
  "y la etiqueta permanente se repinta con él: " + JSON.stringify(renombrado.map(n => n.tip)));

/* ---------- Los puntos no se editan en bloque ----------
   Ya no se podían —la fila se escondía y el botón estaba guardado—,
   pero esconderla dejaba al usuario sin saber si la opción existe. Se
   comprueba lo que importa de las dos formas: que el editor NO abra, y
   que la fila se vea deshabilitada y diciendo por qué.               */
const puntos = await page.evaluate(() => {
  const btn = document.getElementById("pg-points");
  const mira = () => {
    const v = { fila: !document.getElementById("pg-points-row").hidden,
      desactivado: btn.disabled, porQue: btn.title,
      opacidad: getComputedStyle(btn).opacity };
    btn.click();
    v.abre = !document.getElementById("points-dialog").hidden;
    if (v.abre) closePointsDialog();
    return v;
  };
  __abrir([__n[0]]);
  const uno = mira();
  closeStyleDialog(false);
  __abrir(__n);
  const varios = mira();
  closeStyleDialog(false);
  return { uno, varios };
});
ok(puntos.uno.abre && !puntos.uno.desactivado,
  "con un polígono el editor de puntos abre: " + JSON.stringify(puntos.uno));
ok(!puntos.varios.abre, "con varios NO abre, ni pulsándolo a propósito");
ok(puntos.varios.fila && puntos.varios.desactivado,
  "y la fila se VE, deshabilitada, en vez de desaparecer: " + JSON.stringify(puntos.varios));
ok(Number(puntos.varios.opacidad) < 0.5,
  "el botón se nota apagado: sin regla de :disabled se vería igual que uno vivo — opacidad "
  + puntos.varios.opacidad);
ok(/una sola/.test(puntos.varios.porQue),
  "y dice por qué, que es lo que un gris a secas no cuenta: " + puntos.varios.porQue);

/* ---------- Con UN nodo, todo sigue igual que siempre ---------- */
const uno = await page.evaluate(() => {
  const ul = __limpiar();
  const li = __poly(ul, "Sola", { color: "#ff0000", weight: 2, fillColor: "#ff0000", fillOpacity: 0.35 });
  __abrir([li]);
  const visto = { nombre: document.getElementById("mk-name").value,
    peso: document.getElementById("pg-weight").value,
    marcados: document.querySelectorAll("#style-dialog .dlg-row.mixed").length };
  __tocar("pg-weight", "6");
  document.getElementById("style-accept").click();
  return { visto, weight: li._style.weight, nombre: li._name };
});
ok(uno.visto.nombre === "Sola" && uno.visto.peso === "2",
  "con un solo nodo los controles traen su valor: " + JSON.stringify(uno.visto));
ok(uno.visto.marcados === 0, "y no hay nada marcado como mezclado: " + uno.visto.marcados);
ok(uno.weight === 6 && uno.nombre === "Sola", "aceptar aplica lo editado: " + JSON.stringify(uno));

/* ---------- La casilla usa el TERCER estado cuando no coinciden ---------- */
const tercero = await page.evaluate(() => {
  const ul = __limpiar();
  const base = { color: "#ff0000", weight: 2, fillColor: "#ff0000", fillOpacity: 0.35 };
  const a = __poly(ul, "Con", { ...base, textAlways: true });
  const b = __poly(ul, "Sin", { ...base, textAlways: false });
  __abrir([a, b]);
  const chk = document.getElementById("pg-text-always");
  const antes = { indeterminado: chk.indeterminate, marcada: __mixta("pg-text-always") };
  /* No se toca: cada uno tiene que conservar la suya */
  document.getElementById("style-accept").click();
  return { antes, a: !!a._style.textAlways, b: !!b._style.textAlways,
    tipA: __tip(a), tipB: __tip(b) };
});
ok(tercero.antes.indeterminado && tercero.antes.marcada,
  "la casilla sale con el guion, como una carpeta a medias del árbol");
ok(tercero.a === true && tercero.b === false,
  "y sin tocarla cada uno conserva la suya: " + JSON.stringify([tercero.a, tercero.b]));
ok(tercero.tipA === "Con" && tercero.tipB === null,
  "solo uno enseña su nombre: " + JSON.stringify([tercero.tipA, tercero.tipB]));

/* ---------- Apagarla repone el globo de click ---------- */
const apagada = await page.evaluate(() => {
  const li = [...document.querySelectorAll("#tree > ul > li")].find(x => x._name === "Con");
  __abrir([li]);
  __tocar("pg-text-always", false);
  document.getElementById("style-accept").click();
  const layer = nodeLayer(li);
  return { tip: __tip(li), popup: layer.getPopup() ? layer.getPopup().getContent() : null };
});
ok(apagada.tip === null && apagada.popup === "Con",
  "al apagarla vuelve el globo de siempre: " + JSON.stringify(apagada));

/* ---------- Y sobrevive a guardar y restaurar ---------- */
const vuelta = await page.evaluate(async () => {
  const ul = __limpiar();
  const li = __poly(ul, "Etiquetada", { color: "#ff0000", weight: 2,
    fillColor: "#ff0000", fillOpacity: 0.35, textAlways: true });
  const guardado = serializeTree();
  __limpiar();
  const recs = await buildRecordsFromStorage(guardado, null);
  await materializeRecords(recs, ensureRootUl());
  const nuevo = document.querySelector("#tree > ul > li");
  return { enDisco: guardado[0].style.textAlways, tip: __tip(nuevo), nombre: li._name };
});
ok(vuelta.enDisco === true, "la opción se serializa con el estilo del trazo");
ok(vuelta.tip === "Etiquetada",
  "y al restaurar el trazo recupera su etiqueta: " + JSON.stringify(vuelta.tip));

/* ---------- Marcadores: la misma regla ---------- */
const marcadores = await page.evaluate(() => {
  const ul = __limpiar();
  window.__m = [["A", "star", 24], ["B", "airplane", 41]].map(([n, icon, size]) => {
    const li = makeNode({ name: "Punto " + n, layer: L.marker([40, -3]).addTo(rootGroup),
      style: { color: "#1b5e97" } });
    ul.appendChild(li);
    li._mstyle = { ...DEFAULT_MARKER_STYLE, icon, size };
    applyMarkerStyle(li);
    return li;
  });
  __abrir(__m);
  const antes = { icono: __mixta("icon-preview-btn"), tam: __mixta("mk-size"),
    color: __mixta("mk-color"), texto: __mixta("mk-text-always") };
  __tocar("mk-text-size", "20");
  document.getElementById("style-accept").click();
  return { antes, tras: __m.map(li => ({ icon: li._mstyle.icon, size: li._mstyle.size, textSize: li._mstyle.textSize })) };
});
ok(marcadores.antes.icono && marcadores.antes.tam,
  "icono y tamaño dispares salen marcados: " + JSON.stringify(marcadores.antes));
ok(!marcadores.antes.color && !marcadores.antes.texto,
  "lo que coincide, no: " + JSON.stringify(marcadores.antes));
ok(marcadores.tras.every(m => m.textSize === 20),
  "el tamaño del texto tocado va a los dos: " + JSON.stringify(marcadores.tras));
ok(marcadores.tras[0].icon === "star" && marcadores.tras[1].icon === "airplane"
  && marcadores.tras[0].size === 24 && marcadores.tras[1].size === 41,
  "y cada uno conserva su icono y su tamaño: " + JSON.stringify(marcadores.tras));

/* ---------- Activar «mostrar texto siempre» retira el globo que ya estuviera abierto ---------- */
const globos = await page.evaluate(async () => {
  /* Un globo cerrado se desvanece 200 ms antes de salir del DOM: se espera a que
     el recuento llegue al esperado (con tope), no un tiempo fijo.              */
  const abiertos = async esperado => {
    for (let t = Date.now(); Date.now() - t < 2000; ) {
      if (document.querySelectorAll(".leaflet-popup").length === esperado) break;
      await new Promise(r => setTimeout(r, 25));
    }
    return document.querySelectorAll(".leaflet-popup").length;
  };
  const ul = __limpiar();
  const r = {};
  /* Un trazo con el globo de siempre abierto (lo que deja un clic sobre él) */
  const t = __poly(ul, "Zona", { color: "#ff0000", weight: 2, fillColor: "#ff0000", fillOpacity: 0.35 });
  nodeLayer(t).bindPopup("Zona", COMPACT_POPUP);
  nodeLayer(t).openPopup(L.latLng(40.45, -3.65));
  r.trazoAntes = await abiertos(1);
  t._style.textAlways = true;
  applyPolygonStyle(t);
  r.trazoDespues = await abiertos(0);
  r.trazoEtiqueta = __tip(t);
  /* Un marcador con el suyo abierto */
  const m = makeNode({ name: "Punto", layer: L.marker([40.5, -3.6]).addTo(rootGroup), style: { color: "#1b5e97" } });
  ul.appendChild(m);
  m._mstyle = { ...DEFAULT_MARKER_STYLE };
  applyMarkerStyle(m);
  nodeLayer(m).openPopup();
  r.marcadorAntes = await abiertos(1);
  m._mstyle.textAlways = true;
  applyMarkerStyle(m);
  r.marcadorDespues = await abiertos(0);
  r.marcadorEtiqueta = !!nodeLayer(m).getTooltip();
  /* Apagarla NO abre nada por su cuenta */
  m._mstyle.textAlways = false;
  applyMarkerStyle(m);
  r.apagado = await abiertos(0);
  return r;
});
ok(globos.trazoAntes === 1 && globos.trazoDespues === 0 && globos.trazoEtiqueta === "Zona",
  "trazo: al activar el texto siempre se cierra el globo abierto y queda solo la etiqueta permanente: " + JSON.stringify(globos));
ok(globos.marcadorAntes === 1 && globos.marcadorDespues === 0 && globos.marcadorEtiqueta,
  "marcador: igual, sin la etiqueta doble: " + JSON.stringify(globos));
ok(globos.apagado === 0, "y apagarla no deja ningún globo abierto");

/* ---------- «Ninguno»: ni contorno ni relleno, solo los nombres ---------- */
const ninguno = await page.evaluate(async () => {
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const modo = li => polygonModeOf(li._style);
  /* Lo que se pinta de verdad: las opciones de Leaflet de cada trazo */
  const pintado = li => nodeLayer(li).getLayers().map(p => [p.options.stroke !== false, p.options.fill !== false].join());
  const ul = __limpiar();
  /* El estilo de un archivo importado: SIN `stroke`, `fill`, `opacity` ni `fillColor` */
  const base = { color: "#ff0000", weight: 2, fillOpacity: 0.35 };
  const A = __poly(ul, "Zona A", { ...base });
  const B = __poly(ul, "Zona B", { ...base });
  const C = __poly(ul, "Zona C", { ...base });
  const r = {};
  r.opciones = [...document.getElementById("pg-mode").options].map(o => o.value + ":" + o.textContent).join();

  /* 1. Tres capas, «Ninguno» + nombre siempre: cambian las tres, en vivo */
  __abrir([A, B, C]);
  __tocar("pg-mode", "none");
  __tocar("pg-text-always", true);
  await frames();
  r.vivo = [A, B, C].map(pintado).join("|");
  r.rotulos = [A, B, C].map(__tip).join();
  /* «Estilo» apaga lo que no dibuja: contorno / relleno / ninguno / los dos */
  const apagados = () => ["pg-weight", "pg-color", "pg-opacity", "pg-fill-color", "pg-fill-opacity"]
    .map(id => document.getElementById(id).disabled ? "x" : "o").join("");
  r.apagadosNinguno = apagados();
  __tocar("pg-mode", "stroke"); r.apagadosContorno = apagados();
  __tocar("pg-mode", "fill"); r.apagadosRelleno = apagados();
  __tocar("pg-mode", "both"); r.apagadosAmbos = apagados();
  __tocar("pg-mode", "none");
  /* 2. Cancelar lo devuelve todo */
  closeStyleDialog(false);
  await frames();
  r.cancelado = [A, B, C].map(pintado).join("|");
  r.sinRotulos = [A, B, C].map(__tip).join();
  /* 3. Aceptar lo deja, y es lo que se guarda */
  __abrir([A, B, C]);
  __tocar("pg-mode", "none");
  __tocar("pg-text-always", true);
  document.getElementById("style-accept").click();
  await frames();
  r.aceptado = [A, B, C].map(modo).join();
  r.pintadoAceptado = [A, B, C].map(pintado).join("|");
  r.guardado = [A, B, C].map(li => { const st = serializeNode(li)[0].style; return [st.stroke, st.fill].join(); }).join("|");
  r.rotulosAceptados = [A, B, C].map(__tip).join();
  /* El diálogo los vuelve a enseñar como «Ninguno» */
  __abrir([A, B, C]);
  r.reabierto = document.getElementById("pg-mode").value + (__mixta("pg-mode") ? "+mixto" : "");
  closeStyleDialog(false);
  /* Sigue siendo un trazo con geometría: el clic derecho lo encuentra */
  map.setView([40.45, -3.65], 11, { animate: false });
  const ll = L.latLng(40.42, -3.62);
  r.clicDerecho = layerHitTest(nodeLayer(A), ll, map.latLngToContainerPoint(ll));
  /* Ida y vuelta por GeoJSON y KML: la combinación sobrevive */
  const gj = JSON.parse(recordsToGeoJson(serializeNode(A)).text);
  r.geojson = polygonModeOf(geojsonStyle(gj.features[0].properties));
  const kml = recordsToKml(serializeNode(A)).text;
  r.kml = /<fill>0<\/fill><outline>0<\/outline>/.test(kml);
  return r;
});
ok(ninguno.apagadosNinguno === "xxxxx" && ninguno.apagadosContorno === "oooxx" && ninguno.apagadosRelleno === "xxxoo" && ninguno.apagadosAmbos === "ooooo",
  "el estilo apaga los controles que no dibuja (ninguno, contorno, relleno, ambos): " + JSON.stringify([ninguno.apagadosNinguno, ninguno.apagadosContorno, ninguno.apagadosRelleno, ninguno.apagadosAmbos]));
ok(ninguno.opciones === "both:Contorno y relleno,stroke:Solo contorno,fill:Solo relleno,none:Ninguno",
  "el selector ofrece cuatro opciones, «Ninguno» la última: " + ninguno.opciones);
ok(ninguno.vivo === "false,false|false,false|false,false" && ninguno.rotulos === "Zona A,Zona B,Zona C",
  "«Ninguno» + nombre siempre: las TRES capas quedan sin contorno ni relleno, en vivo, y solo con su nombre: " + JSON.stringify([ninguno.vivo, ninguno.rotulos]));
ok(ninguno.cancelado === "true,true|true,true|true,true" && ninguno.sinRotulos === ",,", "Cancelar devuelve las tres: " + JSON.stringify([ninguno.cancelado, ninguno.sinRotulos]));
ok(ninguno.aceptado === "none,none,none" && ninguno.pintadoAceptado === "false,false|false,false|false,false" && ninguno.rotulosAceptados === "Zona A,Zona B,Zona C",
  "Aceptar las deja así: " + JSON.stringify([ninguno.aceptado, ninguno.pintadoAceptado]));
ok(ninguno.guardado === "false,false|false,false|false,false", "y lo guardado es stroke:false, fill:false en cada una: " + ninguno.guardado);
ok(ninguno.reabierto === "none", "el diálogo las vuelve a enseñar como «Ninguno», sin mezcla: " + ninguno.reabierto);
ok(ninguno.clicDerecho === true, "un polígono sin dibujar se sigue encontrando con el clic derecho (la geometría no mira el estilo)");
ok(ninguno.geojson === "none" && ninguno.kml, "y exportar a GeoJSON y a KML conserva «Ninguno»: " + JSON.stringify([ninguno.geojson, ninguno.kml]));

/* Cancelar devuelve lo PREVISUALIZADO aunque el estilo importado no traiga la clave:
   `setStyle` solo añade, así que sin los valores por defecto de Leaflet el contorno
   y su opacidad se quedaban como la vista previa los dejó (applyPolygonStyle). */
const cancelar = await page.evaluate(async () => {
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const ul = __limpiar();
  const P = __poly(ul, "Zona P", { color: "#ff0000", weight: 2, fillOpacity: 0.35 });
  const o = () => { const p = nodeLayer(P).getLayers()[0].options; return [p.stroke, p.fill, p.opacity, p.fillColor || "-"].join(); };
  const r = { antes: o() };
  __abrir([P]);
  __tocar("pg-mode", "fill");
  __tocar("pg-opacity", "0.3");
  await frames();
  r.vivo = o();
  closeStyleDialog(false);
  await frames();
  r.despues = o();
  return r;
});
ok(cancelar.antes === "true,true,1,-" && cancelar.vivo === "false,true,0.3,#ff0000" && cancelar.despues === cancelar.antes,
  "Cancelar devuelve el contorno y su opacidad a un polígono con estilo importado: " + JSON.stringify(cancelar));

/* Modos MEZCLADOS: sin tocar el selector cada una conserva el suyo; tocarlo las iguala */
const mezcla = await page.evaluate(async () => {
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const modo = li => polygonModeOf(li._style);
  const ul = __limpiar();
  const base = { color: "#ff0000", weight: 2, fillColor: "#ff0000", fillOpacity: 0.35 };
  const A = __poly(ul, "Zona A", { ...base });
  const B = __poly(ul, "Zona B", { ...base, stroke: false });
  const C = __poly(ul, "Zona C", { ...base, fill: false });
  const D = __poly(ul, "Zona D", { ...base, stroke: false, fill: false });
  const r = { antes: [A, B, C, D].map(modo).join() };
  __abrir([A, B, C, D]);
  r.mixto = __mixta("pg-mode");
  __tocar("pg-text-always", true);          /* solo el nombre */
  document.getElementById("style-accept").click();
  await frames();
  r.sinTocar = [A, B, C, D].map(modo).join();
  r.nombres = [A, B, C, D].map(__tip).join();
  __abrir([A, B, C, D]);
  __tocar("pg-mode", "none");               /* ahora sí */
  document.getElementById("style-accept").click();
  await frames();
  r.tocado = [A, B, C, D].map(modo).join();
  return r;
});
ok(mezcla.antes === "both,fill,stroke,none" && mezcla.mixto, "cuatro modos distintos: el diálogo marca «(varios)»: " + JSON.stringify(mezcla));
ok(mezcla.sinTocar === "both,fill,stroke,none" && mezcla.nombres === "Zona A,Zona B,Zona C,Zona D",
  "cambiar solo el nombre NO iguala el modo de ninguna: " + JSON.stringify([mezcla.sinTocar, mezcla.nombres]));
ok(mezcla.tocado === "none,none,none,none", "tocar el selector las iguala a todas: " + mezcla.tocado);

/* Una línea abierta no admite «Ninguno» (gris), un polígono sí */
const abierta = await page.evaluate(() => {
  const ul = __limpiar();
  const capa = L.geoJSON({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[-3.7, 40.4], [-3.6, 40.5]] } }, { style: { color: "#00f", weight: 2 } });
  capa.addTo(rootGroup);
  const li = makeNode({ name: "Línea", layer: capa, style: { color: "#00f", weight: 2 } });
  ul.appendChild(li);
  __abrir([li]);
  const sel = document.getElementById("pg-mode");
  const r = { valor: sel.value, gris: [...sel.options].map(o => o.value + (o.disabled ? ":gris" : ":libre")).join() };
  closeStyleDialog(false);
  const P = __poly(ul, "Polígono", { color: "#f00", weight: 2 });
  __abrir([P]);
  r.poligono = [...document.getElementById("pg-mode").options].map(o => o.disabled ? "x" : "ok").join();
  closeStyleDialog(false);
  return r;
});
ok(abierta.valor === "stroke" && abierta.gris === "both:gris,stroke:libre,fill:gris,none:gris", "una línea abierta solo admite «Solo contorno»: «Ninguno» sale en gris: " + JSON.stringify(abierta));
ok(abierta.poligono === "ok,ok,ok,ok", "un polígono cerrado tiene las cuatro libres");

/* ---------- La casilla de una fila seleccionada vale para TODA la selección ----------
   Antes pulsar la casilla de una de varias filas seleccionadas solo cambiaba
   esa y además DESHACÍA la selección: el `click` llega a la fila antes que el
   `change` de la casilla, y el manejador de la fila deja «esta fila» como única
   seleccionada. Con ratón y teclado de verdad, porque el fallo ES el orden de
   los eventos y un `.click()` de JavaScript no lo ve igual.                  */
await page.setViewportSize({ width: 1280, height: 900 });
await page.evaluate(() => {
  clearSelection();
  const ul = __limpiar();
  const marcador = nombre => {
    const li = makeNode({ name: nombre, layer: L.marker([40.4, -3.7]), checked: false });
    ul.appendChild(li);
    return li;
  };
  for (const n of ["A", "B", "C", "D"]) marcador(n);
  const f = makeNode({ name: "F", isFolder: true, checked: false });
  ul.appendChild(f);
  for (const n of ["F1", "F2"]) {
    const h = makeNode({ name: n, layer: L.marker([40.5, -3.6]), checked: false });
    nodeUl(f).appendChild(h);
  }
  marcador("E");
  window.__li = n => [...document.querySelectorAll("#tree li")].find(l => l._name === n);
  window.__estado = () => [...document.querySelectorAll("#tree li")].filter(l => l._name !== undefined).map(l => {
    const c = l._row.querySelector("input");
    return l._name + "=" + (c.checked ? 1 : 0) + (c._layer && rootGroup.hasLayer(c._layer) ? "m" : "");
  }).join(" ");
  window.__sel = () => [...selection].map(l => l._name).sort().join("") || "-";
});
const centro = (n, que) => page.evaluate(([n, que]) => {
  const r = __li(n)._row.querySelector(que).getBoundingClientRect();
  return { x: r.left + Math.min(8, r.width / 2), y: r.top + r.height / 2 };
}, [n, que]);
const clic = async (n, que, mods = []) => {
  const p = await centro(n, que);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of mods.reverse()) await page.keyboard.up(m);
};
const estado = () => page.evaluate(() => __estado());
const sel = () => page.evaluate(() => __sel());

await clic("A", "label");
await clic("C", "label", ["Shift"]);
ok(await sel() === "ABC", "A, B y C seleccionadas con Mayús+clic: " + await sel());
await clic("B", "input");
ok(/A=1m B=1m C=1m D=0 /.test(await estado()), "la casilla de B activa A, B y C, y las tres se ven en el mapa; D no: " + await estado());
ok(await sel() === "ABC", "y la selección sigue siendo A, B y C (antes quedaba solo B): " + await sel());
await clic("B", "input");
ok(/A=0 B=0 C=0 D=0 /.test(await estado()), "otro clic las apaga a las tres y las quita del mapa: " + await estado());
ok(await sel() === "ABC", "con la selección intacta");

/* gana el estado de la casilla pulsada: no se invierte cada una */
await page.evaluate(() => { const c = __li("A")._row.querySelector("input"); c.checked = true; applyVisibility(c); });
await clic("B", "input");
ok(/A=1m B=1m C=1m /.test(await estado()), "con A ya marcada, pulsar B (sin marcar) deja las tres MARCADAS, no A apagada: " + await estado());
await page.evaluate(() => { const c = __li("A")._row.querySelector("input"); c.checked = false; applyVisibility(c); });
await clic("B", "input");
ok(/A=0 B=0 C=0 /.test(await estado()), "y si lo pulsado pasa a desmarcado, las tres quedan desmarcadas: " + await estado());

/* Espacio: lo mismo, y ya NO colapsa la selección (cada casilla pulsada por dentro subía a la fila) */
await page.keyboard.press(" ");
ok(/A=1m B=1m C=1m D=0 /.test(await estado()), "Espacio activa las tres seleccionadas: " + await estado());
ok(await sel() === "ABC", "y conserva la selección (antes quedaba solo la última): " + await sel());
await page.keyboard.press(" ");
ok(/A=0 B=0 C=0 /.test(await estado()), "otro Espacio las apaga");

/* una casilla FUERA de la selección se queda como siempre: solo esa, y pasa a ser la única seleccionada */
await clic("D", "input");
ok(/A=0 B=0 C=0 D=1m /.test(await estado()), "la casilla de D (fuera de la selección) solo activa D: " + await estado());
ok(await sel() === "D", "y D pasa a ser la única seleccionada: " + await sel());

/* una carpeta y una capa seleccionadas: la casilla de la capa cascadea también la carpeta */
await clic("F", "label");
await clic("E", "label", ["Control", "Shift"]);
ok(await sel() === "EF", "carpeta F y capa E seleccionadas con Ctrl+Mayús+clic: " + await sel());
await clic("E", "input");
await page.waitForFunction(() => !cascadingNodes.size);
ok(/F=1 F1=1m F2=1m E=1m/.test(await estado()), "la casilla de E activa también la carpeta F y sus capas: " + await estado());
ok(await sel() === "EF", "con la selección intacta");

ok(errors.length === 0, "sin errores de página: " + JSON.stringify(errors));

await browser.close();
srv.close();
done();
