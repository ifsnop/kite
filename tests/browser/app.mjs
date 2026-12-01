/* La aplicación arranca y funciona — en LOS DOS artefactos.

   Las mismas comprobaciones se pasan sobre `kitelocal.html` y sobre
   `kitelocal.min.html`, así que esta suite ES la comprobación de
   paridad que hasta ahora estaba documentada como «manual y
   obligatoria al tocar el minificado». Si terser rompiera algo, aquí se
   ve: el legible pasaría y el minificado no.

   Lo que se prueba es justo lo que Node no puede decir: que el mapa se
   construye, que el panel pasa por «Inicializando…» y concluye, que los
   iconos empotrados se PINTAN (no solo que estén en una tabla), que un
   icono se aplica a un marcador, que una medición escribe su etiqueta y
   su diálogo, que la casilla de una carpeta se pone indeterminada, y
   que la escala y la atribución están donde deben.                    */
import { launch, serve, openApp, reporter, READABLE, MINIFIED } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER APP TESTS OK");
const browser = await launch();

for (const [nombre, archivo, puerto] of [["legible", READABLE, 8821], ["minificado", MINIFIED, 8822]]) {
  const srv = await serve(archivo, puerto);
  const { ctx, page, errors } = await openApp(browser, srv.url);
  const et = m => `[${nombre}] ${m}`;

  const r = await page.evaluate(async () => {
    const out = {};
    const st = li => {
      const c = nodeCheckbox(li);
      return c.indeterminate ? "gris" : (c.checked ? "on" : "off");
    };

    /* --- Arranque: sin capas guardadas concluye que no hay nada --- */
    out.avisoInicial = (document.querySelector("#tree .empty") || {}).textContent || null;

    /* --- Escala y atribución --- */
    out.escala = [...document.querySelectorAll(".leaflet-control-scale div")].map(d => d.textContent);
    const attr = document.querySelector(".leaflet-control-attribution");
    out.version = (attr.textContent.match(/v\d+\.\d+\.\d+ \(\d{12}\)/) || [])[0] || null;
    out.enlaceGitHub = !!attr.querySelector('a[href*="github.com"]');
    /* La escala va ENCIMA de la atribución, en su misma esquina */
    out.escalaEncima = document.querySelector(".leaflet-control-scale")
      .getBoundingClientRect().bottom <= attr.getBoundingClientRect().top;
    /* KITE's block (version and GitHub) always fits, at the far right: with a
       credit far wider than the map, the sources are cut and the block is not */
    const LONG = "Crédito larguísimo de prueba " + "x".repeat(600);
    map.attributionControl.addAttribution(LONG);
    await new Promise(res => requestAnimationFrame(res));
    const kite = attr.querySelector(".attr-kite"), sources = attr.querySelector(".attr-sources");
    const mapBox = map.getContainer().getBoundingClientRect(), kb = kite.getBoundingClientRect();
    out.bloqueKite = { ultimo: attr.lastElementChild === kite, entero: kite.scrollWidth <= kite.clientWidth + 0.5,
      dentro: kb.left >= mapBox.left && kb.right <= mapBox.right + 0.5,
      version: /v\d+\.\d+\.\d+ \(\d{12}\)/.test(kite.textContent), github: !!kite.querySelector('a[href*="github.com"]'),
      fuentesCortadas: sources.scrollWidth > sources.clientWidth, titulo: sources.title.includes("Crédito larguísimo") };
    map.attributionControl.removeAttribution(LONG);

    /* --- Un pin y un icono MDI empotrado --- */
    createPin();
    const pin = [...document.querySelectorAll("#tree li")].find(x => x._mstyle);
    pin._mstyle = { ...pin._mstyle, icon: "airplane", color: "#c62828", size: 32 };
    applyMarkerStyle(pin);
    const el = nodeCheckbox(pin)._layer.getElement();
    out.iconoAplicado = !!(el && el.querySelector("svg path"));

    /* --- La rejilla del selector: los 80 iconos se PINTAN --- */
    document.getElementById("icon-preview-btn").click();
    const imgs = [...document.querySelectorAll("#icon-grid .icon-opt img")];
    await Promise.all(imgs.map(i => i.complete ? null : new Promise(res => {
      i.addEventListener("load", res, { once: true });
      i.addEventListener("error", res, { once: true });
    })));
    out.iconos = `${imgs.filter(i => i.naturalWidth > 0).length}/${imgs.length}`;
    document.getElementById("icon-cancel").click();
    document.getElementById("style-accept").click();

    /* --- Una medición: etiqueta y diálogo, en la misma unidad ---
       Una ruta de 2 waypoints es la línea de siempre (la herramienta
       de arrastre se retiró: ver el comentario junto a MeasureControl
       en 52-measure.js). */
    const m = buildRouteMeasurement([{ lat: 40, lng: -3 }, { lat: 40, lng: -2 }]);
    finalizeRouteMeasurement(m);
    out.etiquetaMedida = m.legLabels[0].getContent();
    const mli = [...document.querySelectorAll("#tree li")].find(x => x._measure);
    openStyleDialog(mli);
    out.dlgMedida = document.getElementById("ms-dist").textContent;
    /* Una ruta no tiene área: la fila debe estar REALMENTE oculta
       (display: none), no solo marcada con la propiedad `hidden` sin
       efecto visual — ver ".dlg-row[hidden]" en styles.css. */
    out.areaOculta = getComputedStyle(document.getElementById("ms-area-row")).display === "none";
    document.getElementById("style-cancel").click();

    /* --- Tercer estado: una carpeta a medias --- */
    const ul = ensureRootUl();
    const f = makeNode({ name: "Carpeta", isFolder: true });
    ul.appendChild(f);
    const hojas = [];
    for (let i = 0; i < 2; i++) {
      const mk = L.marker([41 + i * 0.01, -3]).addTo(rootGroup);
      const li = makeNode({ name: "C" + i, layer: mk, style: { color: "#1b5e97" } });
      nodeUl(f).appendChild(li);
      hojas.push(li);
    }
    refreshAncestorChecks(hojas[0]);
    out.carpetaEntera = st(f);
    const c = nodeCheckbox(hojas[1]);
    c.checked = false;
    c.dispatchEvent(new Event("change", { bubbles: true }));
    out.carpetaAMedias = st(f);
    out.aria = f.getAttribute("aria-checked");

    out.csp = window.__csp;
    return out;
  });

  ok(r.avisoInicial === "No hay capas cargadas.", et("el panel concluye el arranque: " + r.avisoInicial));
  ok(r.escala.length === 2, et("la escala pinta sus dos barras: " + JSON.stringify(r.escala)));
  ok(/^v\d+\.\d+\.\d+ \(\d{12}\)$/.test(r.version || ""),
    et("la atribución lleva la versión delante del build: " + r.version));
  ok(r.enlaceGitHub, et("y el enlace al repositorio"));
  ok(r.escalaEncima, et("con la escala por encima de ella"));
  ok(Object.values(r.bloqueKite).every(Boolean),
    et("con créditos más anchos que el mapa, versión y GitHub siguen enteros a la derecha y se cortan las fuentes: " + JSON.stringify(r.bloqueKite)));
  ok(r.iconoAplicado, et("un icono MDI empotrado llega al marcador"));
  ok(/^(\d+)\/\1$/.test(r.iconos) && r.iconos !== "0/0",
    et("todos los iconos del selector se pintan: " + r.iconos));
  ok(/NM · \d/.test(r.etiquetaMedida), et("la medición se etiqueta en NM: " + r.etiquetaMedida));
  ok(r.dlgMedida.endsWith("NM"), et("y el diálogo dice lo mismo: " + r.dlgMedida));
  ok(r.areaOculta, et("y la fila de área, sin sentido en una ruta, está REALMENTE oculta"));
  ok(r.carpetaEntera === "on", et("carpeta con todo activo: " + r.carpetaEntera));
  ok(r.carpetaAMedias === "gris", et("y a medias queda indeterminada: " + r.carpetaAMedias));
  ok(r.aria === "mixed", et("con aria-checked=mixed: " + r.aria));
  ok(r.csp.length === 0, et("sin violaciones de CSP: " + JSON.stringify(r.csp)));

  /* Ortofoto de Madrid: capa WMS sin capa elegible, con la cita que exigen
     las condiciones del Ayuntamiento y acotada a su caja de cobertura */
  const madrid = await page.evaluate(() => {
    const st = baseState.get("madrid-orto");
    if (!st) return null;
    const capa = st.def.layer();
    const o = capa.options;
    const cobertura = L.latLngBounds(o.bounds);   /* Leaflet solo la normaliza al añadir la capa */
    return { url: capa._url, capa: o.layers, formato: o.format, version: o.version,
      credito: o.attribution, bounds: cobertura.toBBoxString(), dentro: cobertura.contains([40.42, -3.70]),
      fuera: cobertura.contains([41.38, 2.17]), apagada: st.on === false };
  });
  ok(madrid !== null, et("existe la capa base «madrid-orto»"));
  ok(madrid.url.startsWith("https://servpub.madrid.es/georaster/ORTOFOTOS/ORTOFOTO_MADRID/ows"),
    et("Madrid: apunta al WMS del Ayuntamiento: " + madrid.url));
  ok(madrid.capa === "ORTOFOTO_MADRID" && madrid.formato === "image/png" && madrid.version === "1.3.0",
    et("Madrid: capa, formato y versión del GetCapabilities: " + JSON.stringify(madrid)));
  ok(madrid.credito === "Origen de los datos: Ayuntamiento de Madrid",
    et("Madrid: atribución exigida por sus condiciones: " + madrid.credito));
  ok(madrid.dentro && !madrid.fuera, et("Madrid: solo pide teselas dentro de su cobertura: " + madrid.bounds));
  ok(madrid.apagada, et("Madrid: apagada por defecto"));
  /* Las teselas de OpenStreetMap de las pruebas no salen a la red (stubTiles, _browser.mjs):
     una real pesa kilobytes, la de mentira, 67 bytes. */
  const tesela = await page.evaluate(async () => (await (await fetch("https://tile.openstreetmap.org/0/0/0.png")).arrayBuffer()).byteLength);
  ok(tesela < 200, et("las teselas de OpenStreetMap son de mentira, no de la red: " + tesela + " bytes"));
  /* Nor do the CDN libraries: they come from a local copy of the CDN's own bytes (_cdn.mjs) */
  const copia = await page.evaluate(async () => (await fetch("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js")).headers.get("x-kite-cdn-copy"));
  ok(copia === "1", et("Leaflet llega de la copia local de las pruebas, no del CDN: " + copia));
  ok(errors.length === 0, et("sin errores de página: " + JSON.stringify(errors)));

  await ctx.close();
  srv.close();
}

await browser.close();
done();
