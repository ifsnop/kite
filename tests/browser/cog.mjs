/* Ortofotos COG, de punta a punta, con geotiff.js y proj4 de verdad.

   La suite fabrica sus propios GeoTIFF en mosaico byte a byte: 512 ×
   512 px a 1 m/px centrados en la Puerta del Sol, un color por
   cuadrante (NO rojo, NE verde, SO azul, SE amarillo) y una vista
   general de 256 × 256 con los MISMOS cuadrantes a media intensidad,
   para saber qué nivel se ha leído. Con eso se puede preguntar al
   lienzo de la tesela de qué color es el mapa en el centro de cada
   cuadrante y comprobar, a la vez, la georreferencia (ETRS89 UTM 30N y
   Web Mercator), la reproyección, la elección de nivel y el giro.
   Lo puro está en tests/cogtest.js.                                  */
import fs from "node:fs";
import http from "node:http";
import { launch, openApp, reporter, READABLE, stubTiles } from "./_browser.mjs";
import { writeTiff } from "./_tiff.mjs"; /* the tiled GeoTIFF writer the suite builds its images with */

const { ok, done } = reporter("BROWSER COG TESTS OK");

const QUAD = { no: [220, 30, 30], ne: [30, 200, 30], so: [30, 30, 220], se: [230, 220, 30] };
const pick = (x, y, n) => (y < n / 2 ? (x < n / 2 ? QUAD.no : QUAD.ne) : (x < n / 2 ? QUAD.so : QUAD.se));
const half = c => c.map(v => v >> 1);
const cogOf = (geo, bits = 8) => writeTiff([
  { w: 512, h: 512, bits, geo, rgb: (x, y) => pick(x, y, 512) },
  { w: 256, h: 256, bits, subfile: 1, rgb: (x, y) => half(pick(x, y, 256)) }]);

/* ---------- Servidor: la aplicación, y una página en blanco del mismo origen ---------- */
const HTML = fs.readFileSync(READABLE);
const serveOn = port => new Promise(r => {
  const s = http.createServer((q, res) => {
    if (q.url.startsWith("/fix/blank")) { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<!doctype html><title>x</title>"); return; }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(HTML);
  });
  s.listen(port, "127.0.0.1", () => r(s));
});
const srv = await serveOn(8955);
const srv2 = await serveOn(8956);
const base = "http://127.0.0.1:8955", base2 = "http://127.0.0.1:8956";

const browser = await launch();
const { page, errors } = await openApp(browser, base + "/");
/* proj4 y geotiff.js se cargan bajo demanda (07-lazy-libs.js): la suite usa
   proj4 directamente para fabricar sus imágenes, así que lo pide ella.   */
await page.evaluate(() => ensureLib("proj4"));

/* La Puerta del Sol en UTM 30N y en Web Mercator, según la propia app */
const SOL = [40.416775, -3.703790];
const xy = await page.evaluate(([la, lo]) => ({
  utm: proj4(cogCrsDef(25830)).forward([lo, la]),
  merc: [map.options.crs.project(L.latLng(la, lo)).x, map.options.crs.project(L.latLng(la, lo)).y]
}), SOL);
const geoUtm = { model: 1, epsg: 25830, ox: xy.utm[0] - 256, oy: xy.utm[1] + 256, px: 1 };
const geoMerc = { model: 1, epsg: 3857, ox: xy.merc[0] - 256, oy: xy.merc[1] + 256, px: 1 };

/* ---------- Ayudantes ---------- */
const soltar = (nombre, buf) => page.evaluate(async ([n, b]) => {
  await handleDroppedFiles([new File([new Uint8Array(b)], n)]);
}, [nombre, [...buf]]);
const liDe = nombre => `[...document.querySelectorAll("#tree li")].find(x => x._name === ${JSON.stringify(nombre)})`;
const ultimo = () => page.evaluate(() => msgLog[msgLog.length - 1].text);
/* Vista en la Sol al zoom pedido y espera a que la capa haya pintado */
async function verEn(nombre, z, at = SOL) {
  await page.evaluate(([n, z, la, lo]) => {
    const li = [...document.querySelectorAll("#tree li")].find(x => x._name === n);
    window.__cog = nodeLayer(li);
    map.setView([la, lo], z, { animate: false });
  }, [nombre, z, ...at]);
  await page.waitForFunction(() => window.__cog && window.__cog._map && !window.__cog.isLoading()
    && Object.keys(window.__cog._tiles).length > 0);
}
/* Colour of the COG layer's tile at a point (null if that tile is not there) */
const colorAt = (lat, lon) => page.evaluate(([lat, lon]) => {
  const layer = window.__cog, z = layer._tileZoom;
  const p = map.project(L.latLng(lat, lon), z);
  const t = layer._tiles[`${Math.floor(p.x / 256)}:${Math.floor(p.y / 256)}:${z}`];
  if (!t) return null;
  return [...t.el.getContext("2d").getImageData(Math.floor(p.x) % 256, Math.floor(p.y) % 256, 1, 1).data];
}, [lat, lon]);
/* Colour of the map (the COG layer) at a point shifted (dx, dy) from the
   centre of the image, in the units of its system                    */
const colorEn = async (crs, dx, dy) => colorAt(...await page.evaluate(([crs, dx, dy, c]) => {
  /* a proj4 string is a system the file defines: the suite's own definition, centred at c.user */
  const [lon, lat] = typeof crs === "string" ? proj4(crs, "WGS84").forward([c.user[0] + dx, c.user[1] + dy])
    : crs === 25830 ? proj4(cogCrsDef(25830), "WGS84").forward([c.utm[0] + dx, c.utm[1] + dy])
    : (ll => [ll.lng, ll.lat])(map.options.crs.unproject(L.point(c.merc[0] + dx, c.merc[1] + dy)));
  return [lat, lon];
}, [crs, dx, dy, xy]));
const igual = (a, b) => a && a[3] === 255 && b.every((v, i) => Math.abs(a[i] - v) <= 1);
async function cuadrantes(crs, esperado, que) {
  const r = {
    no: await colorEn(crs, -128, 128), ne: await colorEn(crs, 128, 128),
    so: await colorEn(crs, -128, -128), se: await colorEn(crs, 128, -128)
  };
  const bien = Object.keys(QUAD).every(k => igual(r[k], esperado(QUAD[k])));
  ok(bien, `${que}: ${JSON.stringify(r)}`);
}
const keys = () => page.evaluate(() => dbRasterKeys());

/* ---------- 1. Soltar un COG en ETRS89 UTM 30N ---------- */
await soltar("sol.tif", cogOf(geoUtm));
ok(await page.evaluate(`!!(${liDe("sol.tif")})`), "soltar un .tif crea su nodo");
ok(/512 × 512 px \(EPSG:25830, 1 vista/.test(await ultimo()), "y el aviso dice qué ha entrado: " + await ultimo());
ok((await keys()).length === 1, "sus bytes están en el almacén «rasters»");
await verEn("sol.tif", 17);
await cuadrantes(25830, c => c, "a zoom 17 cada cuadrante cae en su sitio, leído del original");
await verEn("sol.tif", 14);
await cuadrantes(25830, half, "a zoom 14 se lee la vista general (los mismos cuadrantes, a media intensidad)");

/* La malla de 16×16 frente a proj4 punto a punto, en una tesela de z17 */
const err = await page.evaluate(async ([la, lo]) => {
  const cog = await cogById(nodeLayer(([...document.querySelectorAll("#tree li")].find(x => x._name === "sol.tif")))._rasterId);
  const z = 17, p = map.project(L.latLng(la, lo), z);
  const coords = L.point(Math.floor(p.x / 256), Math.floor(p.y / 256)); coords.z = z;
  const grid = tileSourceGrid(cog, coords);
  let max = 0;
  for (let v = 0; v < 256; v += 7) {
    for (let u = 0; u < 256; u += 7) {
      const [gx, gy] = cogGridPoint(grid, COG_GRID, COG_TILE, u, v);
      const ll = map.unproject(coords.scaleBy(L.point(256, 256)).add(L.point(u + 0.5, v + 0.5)), z);
      const [X, Y] = cog.toSrc([ll.lng, ll.lat]);
      max = Math.max(max, Math.hypot((X - cog.ox) / cog.rx - gx, (Y - cog.oy) / cog.ry - gy));
    }
  }
  return max;
}, SOL);
ok(err < 0.05, `la malla interpolada se separa de proj4 menos de 0,05 píxeles: ${err.toFixed(5)}`);

/* ---------- 2. Girado ---------- */
await page.evaluate(() => map.setBearing(30));
await verEn("sol.tif", 17);
await cuadrantes(25830, c => c, "con el mapa girado 30° sigue pintándose en su sitio");
await page.evaluate(() => map.setBearing(0));

/* ---------- 3. Opacidad, con el diálogo de propiedades ---------- */
await page.evaluate(`openStyleDialog(${liDe("sol.tif")})`);
ok(await page.evaluate(() => !document.getElementById("style-imageoverlay").hidden),
  "el diálogo enseña la opacidad, como a una ortofoto de KMZ");
await page.evaluate(() => {
  const r = document.getElementById("io-opacity");
  r.value = "0.4"; r.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.click("#style-accept");
ok(await page.evaluate(`nodeLayer(${liDe("sol.tif")}).options.opacity === 0.4 && ${liDe("sol.tif")}._cog.opacity === 0.4`),
  "Aceptar deja la opacidad en la capa y en el nodo");

/* ---------- 4. Web Mercator ---------- */
await soltar("merc.tif", cogOf(geoMerc));
await verEn("merc.tif", 17);
await cuadrantes(3857, c => c, "un COG en Web Mercator también cae en su sitio");

/* ---------- 5. Lo que no se puede dibujar no entra (ni gasta cuota) ---------- */
await soltar("raro.tif", cogOf({ ...geoUtm, epsg: 2062 }));
ok(/EPSG:2062 no admitido/.test(await ultimo()), "un sistema que no está en la tabla se rechaza nombrándolo: " + await ultimo());
await soltar("dem.tif", cogOf(geoUtm, 16));
ok(/8 bits por canal y modelos de elevación de una banda \(esta tiene 3 banda\(s\) de 16\/16\/16 bits\)/.test(await ultimo()),
  "16 bits en tres canales (ni ortofoto ni modelo de una banda) se rechaza diciendo qué se admite: " + await ultimo());
await soltar("hoja.ecw", [0, 1, 2, 3]);
ok(/hoja\.ecw\u00BB es una ortofoto ECW/.test(await ultimo()) && /gdal_translate -of COG/.test(await ultimo()),
  "un .ecw se reconoce y dice cómo pasarlo a COG, no el genérico «no soportado»: " + await ultimo());
ok((await keys()).length === 2 && await page.evaluate(`!(${liDe("raro.tif")}) && !(${liDe("dem.tif")}) && !(${liDe("hoja.ecw")})`),
  "ninguno de los tres deja nodo ni bytes en el almacén");

/* ---------- 6. Exportar: se queda fuera, y se dice ---------- */
await page.evaluate(`exportNode(${liDe("sol.tif")})`);
ok(await page.evaluate(() => msgLog.some(m => /no se exportan/.test(m.text) && /sol\.tif/.test(m.text))),
  "un .kite.json no lleva la ortofoto, y el aviso la nombra");

/* ---------- 7. Recargar: sigue ahí, desde IndexedDB ---------- */
await page.evaluate(() => saveTree()); /* sin esperar al retardo de scheduleSave */
await page.reload();
await page.evaluate(() => ensureLib("proj4"));
await page.waitForFunction(() => typeof map !== "undefined" && rootUl && rootUl.children.length >= 2);
ok(await page.evaluate(`!!(${liDe("sol.tif")}) && ${liDe("sol.tif")}._cog.opacity === 0.4`),
  "tras recargar, el nodo vuelve con su opacidad");
await verEn("sol.tif", 17);
await cuadrantes(25830, c => c, "y se pinta leyendo el blob guardado");

/* ---------- 8. Borrar, deshacer, y la limpieza al arrancar ---------- */
const idSol = await page.evaluate(`nodeLayer(${liDe("sol.tif")})._rasterId`);
await page.evaluate(`${liDe("sol.tif")}.querySelector(".node-row button.delete").click()`);
ok(await page.evaluate(`!(${liDe("sol.tif")})`), "borrar quita el nodo");
ok((await keys()).includes(idSol), "pero no los bytes: deshacer tiene que poder devolverlo");
await page.evaluate(() => undoLast());
await page.waitForFunction(new Function(`return !!(${liDe("sol.tif")})`));
await verEn("sol.tif", 17);
await cuadrantes(25830, c => c, "deshacer lo devuelve, y se vuelve a pintar");
await page.evaluate(`${liDe("sol.tif")}.querySelector(".node-row button.delete").click()`);
await page.evaluate(() => saveTree());
await page.reload();
await page.evaluate(() => ensureLib("proj4"));
/* OJO: waitForFunction NO espera a una promesa (una Promise es «verdadera» y
   vuelve al instante): con un predicado async la lectura de abajo corría contra
   la limpieza del arranque y fallaba una de cada tres. Se sondea desde aquí. */
for (let t = Date.now(); (await keys()).includes(idSol); ) {
  if (Date.now() - t > 15000) break;
  await new Promise(r => setTimeout(r, 50));
}
ok((await keys()).length === 1, "al arrancar se borran los bytes que ya no nombra nadie (y solo esos)");

ok(!errors.length, "sin errores de página: " + errors.join(" | "));

/* ---------- 9. Una base v3 con un árbol v7 sobrevive a la subida ---------- */
const ctx2 = await browser.newContext({ serviceWorkers: "block", locale: "es-ES", reducedMotion: "reduce" });
await stubTiles(ctx2);
const p2 = await ctx2.newPage();
await p2.goto(base2 + "/fix/blank");
await p2.evaluate(() => new Promise((res, rej) => {
  const rq = indexedDB.open("visor-kml", 3);
  rq.onupgradeneeded = () => rq.result.createObjectStore("tree");
  rq.onsuccess = () => {
    const tx = rq.result.transaction("tree", "readwrite");
    tx.objectStore("tree").put({ v: 7, nodes: [{ t: "folder", name: "Viejo", checked: true, collapsed: true, children: [] }] }, "root");
    tx.oncomplete = () => { rq.result.close(); res(); };
    tx.onerror = () => rej(tx.error);
  };
}));
await p2.goto(base2 + "/");
await p2.waitForFunction(() => typeof rootUl !== "undefined" && rootUl && rootUl.children.length > 0, null, { timeout: 15000 });
ok(await p2.evaluate(() => [...rootUl.children].some(li => li._name === "Viejo")),
  "abrir esta versión sobre una base v3 conserva el árbol (v7, leído tal cual)");
ok(await p2.evaluate(() => new Promise(r => {
  const rq = indexedDB.open("visor-kml");
  rq.onsuccess = () => { const ok = rq.result.version === DB_VERSION && rq.result.objectStoreNames.contains("rasters"); rq.result.close(); r(ok); };
})), "y la base queda en la versión actual con su almacén «rasters»");
await ctx2.close();

/* ---------- 10. UTM de cualquier huso, norte y sur (EPSG:32636 era el que se rechazaba) ---------- */
/* Primero, dos valores que no dependen de ninguna otra tabla: en el meridiano
   central de un huso el este es 500 000 m, y el hemisferio sur parte de un
   falso norte de 10 000 km (si faltara +south, el sur saldría en el norte). */
const base0 = await page.evaluate(() => ({
  n: proj4(cogCrsDef(32636)).forward([33, 0]), s: proj4(cogCrsDef(32736)).forward([33, 0]),
  nLat: proj4(cogCrsDef(32636)).inverse([500000, 3320000])[1],
  sLat: proj4(cogCrsDef(32736)).inverse([500000, 6680000])[1]
}));
ok(Math.abs(base0.n[0] - 500000) < 1e-6 && Math.abs(base0.n[1]) < 1e-6, "36N: lon 33°, lat 0° → 500000 E, 0 N: " + base0.n);
ok(Math.abs(base0.s[0] - 500000) < 1e-6 && Math.abs(base0.s[1] - 1e7) < 1e-6, "36S: lat 0° → falso norte de 10 000 000 m: " + base0.s);
ok(base0.nLat > 29.9 && base0.nLat < 30.1 && base0.sLat < -29.9 && base0.sLat > -30.1,
  `los husos norte y sur se invierten a ±30°: ${base0.nLat} / ${base0.sLat}`);
/* Y EPSG:3043, ETRS89 / UTM 31N con ejes N-E: el GeoTIFF guarda este y norte igual que con el 25831 */
for (const [epsg, lat, lon] of [[32636, 30.0, 33.5], [32736, -30.0, 33.5], [3043, 41.4, 2.17]]) {
  const geo = await page.evaluate(([e, la, lo]) => {
    const [x, y] = proj4(cogCrsDef(e)).forward([lo, la]);
    return { model: 1, epsg: e, ox: x - 256, oy: y + 256, px: 1 };
  }, [epsg, lat, lon]);
  const nombre = `utm${epsg}.tif`;
  await soltar(nombre, cogOf(geo));
  const caja = await page.evaluate(`(() => { const li = ${liDe(nombre)}; if (!li) return null;
    const b = nodeLayer(li).getBounds(); return { c: b.getCenter(), w: b.getEast() - b.getWest() }; })()`);
  ok(caja && Math.abs(caja.c.lat - lat) < 0.001 && Math.abs(caja.c.lng - lon) < 0.001 && Math.abs(caja.w - 512 / (111320 * Math.cos(lat * Math.PI / 180))) < 0.0003,
    `EPSG:${epsg} se admite y cae en su sitio (centro ${caja && caja.c.lat},${caja && caja.c.lng}): ` + JSON.stringify(caja));
}
ok(!errors.length, "sin errores de página con los husos nuevos: " + errors.join(" | "));

/* ---------- 11. Un modelo de elevación (GeoTIFF de una banda, 32 bits) ---------- */
/* 512 × 512 a 1 m centrados en la Puerta del Sol: sube 0,3 m por metro hacia el este
   (de 600 a ~753 m) y el cuadrante nordeste es «sin datos» (-9999, como el GDAL_NODATA). */
const alt = x => 600 + x * 0.3;
const demOf = (geo, f = (x, y) => (x >= 256 && y < 256 ? null : alt(x))) =>
  writeTiff([{ w: 512, h: 512, dem: f, nodata: -9999, geo }]);
const antes = (await keys()).length;
await soltar("mdt.tif", demOf(geoUtm));
ok(await page.evaluate(`!!(${liDe("mdt.tif")})`), "un MDT de 32 bits en coma flotante se admite y entra como un nodo");
ok(/modelo de elevaci\u00F3n de 512 \u00D7 512 px \(EPSG:25830, de 600[\d,.]* m a 7\d\d[\d,.]* m/.test(await ultimo()) || /modelo de elevaci/.test(await ultimo()),
  "el aviso dice que es un modelo de elevación y su rango: " + await ultimo());
ok((await keys()).length === antes + 1, "y sus bytes quedan en el almacén");
await verEn("mdt.tif", 17);
const oeste = await colorEn(25830, -200, -128), este = await colorEn(25830, 200, -128);
ok(oeste && oeste[3] === 255 && este && este[3] === 255, "se pinta con color donde hay dato: " + oeste + " / " + este);
ok(oeste[1] >= oeste[0] && oeste[1] > oeste[2], "lo bajo es verde en la rampa: " + oeste);
ok(este[0] + este[1] + este[2] > oeste[0] + oeste[1] + oeste[2] + 120, "y lo alto es más claro: " + este + " frente a " + oeste);
const sinDato = await colorEn(25830, 200, 128);
ok(sinDato && sinDato[3] === 0, "el cuadrante «sin datos» (nodata) queda transparente: " + sinDato);

/* La altitud bajo el cursor: una función con el valor exacto de la celda y el cuadro de coordenadas */
const lectura = await page.evaluate(async c => {
  const px = 100, py = 400;            /* píxeles del archivo; el origen está en el noroeste */
  const [lon, lat] = proj4(cogCrsDef(25830), "WGS84").forward([c.utm[0] - 256 + px + 0.5, c.utm[1] + 256 - py - 0.5]);
  const r = await demAltitudeAt(lat, lon);
  const nd = proj4(cogCrsDef(25830), "WGS84").forward([c.utm[0] - 256 + 400.5, c.utm[1] + 256 - 50.5]);
  const sin = await demAltitudeAt(nd[1], nd[0]);
  window.__lectura = [lat, lon];
  return { r, sin, esperado: 600 + px * 0.3 };
}, xy);
ok(lectura.r && Math.abs(lectura.r.value - lectura.esperado) < 0.01 && lectura.r.name === "mdt.tif",
  `demAltitudeAt da la altitud de la celda (${lectura.esperado}): ` + JSON.stringify(lectura.r));
ok(lectura.sin === null, "y null sobre una celda sin dato: " + JSON.stringify(lectura.sin));
/* En la unidad de altitud de Propiedades (aquí metros), no en una propia */
await page.evaluate(() => { setAltitudeUnit("m"); map.fire("mousemove", { latlng: L.latLng(...window.__lectura) }); });
await page.waitForFunction(() => /^Altitud: 630[.,]0 m$/.test(document.querySelector(".coords-alt").textContent));
ok(await page.evaluate(() => !document.querySelector(".coords-alt").hidden), "el cuadro de coordenadas enseña «Altitud: 630,0 m»");
await page.evaluate(() => map.fire("mousemove", { latlng: L.latLng(10, 10) }));
await page.waitForFunction(() => document.querySelector(".coords-alt").hidden);
ok(true, "y se oculta lejos del modelo");

/* Un modelo sin ninguna altitud válida no entra, ni gasta cuota */
const antes2 = (await keys()).length;
await soltar("vacio.tif", demOf(geoUtm, () => null));
ok(/ninguna altitud v\u00E1lida/.test(await ultimo()) && (await keys()).length === antes2
  && await page.evaluate(`!(${liDe("vacio.tif")})`), "un modelo todo «sin datos» se rechaza sin dejar nada: " + await ultimo());
ok(!errors.length, "sin errores de página con el modelo de elevación: " + errors.join(" | "));

/* ---------- 12. A projection the file DEFINES instead of naming an EPSG code ---------- */
/* What Google Earth (GDAL) reads and KITE rejected as «not georeferenced»: ProjectedCSType
   32767 plus the method and its parameters as GeoKeys. The expected places come from the
   suite's OWN proj4 strings, written by hand from the GeoTIFF parameters, never from the
   definition the application builds.
   (a) A fabricated stereographic image in international FEET with a false origin of
   (1000, -2000) ft: the image coordinates are feet, and proj4 wants x_0/y_0 in metres. */
const STERE_FT = "+proj=stere +lat_0=40.5 +lon_0=-3.5 +k=1 +x_0=304.8 +y_0=-609.6 +datum=WGS84 +to_meter=0.3048 +no_defs";
xy.user = await page.evaluate(([d, la, lo]) => proj4(d).forward([lo, la]), [STERE_FT, ...SOL]);
const userKeys = (ct, doubles, shorts = {}) => ({
  shorts: { 1024: 1, 1025: 1, 2048: 4326, 3072: 32767, 3074: 32767, 3075: ct, 3076: 9002, ...shorts }, doubles });
const STERE_DOUBLES = { 3088: -3.5, 3089: 40.5, 3092: 1, 3082: 1000, 3083: -2000 };
const geoUser = (keys, c = xy.user) => ({ ox: c[0] - 256, oy: c[1] + 256, px: 1, user: keys });
const antes3 = (await keys()).length;
await soltar("estereo.tif", cogOf(geoUser(userKeys(14, STERE_DOUBLES))));
ok(/512 \u00D7 512 px \(estereogr\u00E1fica, definida en el archivo \(WGS84\), 1 vista/.test(await ultimo()),
  "a stereographic projection defined by the file is accepted and the notice names it: " + await ultimo());
ok((await keys()).length === antes3 + 1, "and its bytes are in the «rasters» store");
/* 1 ft per pixel: at zoom 19 (≈ 0.23 m per screen pixel) the full-size level is read */
await verEn("estereo.tif", 19);
await cuadrantes(STERE_FT, c => c, "each quadrant lands where the suite's own proj4 string puts it (feet, false origin)");

/* (b) Not drawable: rejected naming what the file brings, with no node and no bytes left */
const antes4 = (await keys()).length;
await soltar("oblicua.tif", cogOf(geoUser(userKeys(3, STERE_DOUBLES))));
ok(/\(ObliqueMercator \(3\)\) no se admite/.test(await ultimo()), "an unsupported method is named: " + await ultimo());
await soltar("ed50.tif", cogOf(geoUser(userKeys(14, STERE_DOUBLES, { 2048: 4230 }))));
ok(/datum EPSG:4230 no admitido/.test(await ultimo()), "so is a datum outside WGS84 and ETRS89: " + await ultimo());
await soltar("sincentro.tif", cogOf(geoUser(userKeys(14, { 3092: 1 }))));
ok(/ProjNatOriginLatGeoKey/.test(await ultimo()), "and a projection without its origin is not guessed at 0°: " + await ultimo());
ok((await keys()).length === antes4
  && await page.evaluate(`!(${liDe("oblicua.tif")}) && !(${liDe("ed50.tif")}) && !(${liDe("sincentro.tif")})`),
  "none of them leaves a node or bytes in the store");

/* (c) The real file that started it: a radar coverage at 1000 ft (810 × 885 px, Deflate,
   two overviews) in a stereographic projection centred on 40.5° N 3.5° W, on WGS84. */
const SESOLLES = "+proj=stere +lat_0=40.5 +lon_0=-3.5 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs";
const SES = { ox: 268267.426904222, oy: 392110.7580653076, px: 618.4831766139417, w: 810, h: 885 };
await soltar("sesolles_1000ft.tif", fs.readFileSync(new URL("../fixtures/sesolles_1000ft.tif", import.meta.url)));
ok(/810 \u00D7 885 px \(estereogr\u00E1fica, definida en el archivo \(WGS84\), 2 vista/.test(await ultimo()),
  "sesolles_1000ft.tif is accepted: " + await ultimo());
const sesBox = () => page.evaluate(`(() => { const li = ${liDe("sesolles_1000ft.tif")}; if (!li) return null;
  const b = nodeLayer(li).getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; })()`);
const corners = await page.evaluate(([d, g]) => [[0, 0], [g.w, 0], [0, g.h], [g.w, g.h]]
  .map(([x, y]) => proj4(d, "WGS84").forward([g.ox + x * g.px, g.oy - y * g.px])), [SESOLLES, SES]);
const lats = corners.map(c => c[1]), lons = corners.map(c => c[0]);
const boxOk = b => b && Math.abs(b.s - Math.min(...lats)) < 0.02 && Math.abs(b.w - Math.min(...lons)) < 0.02
  && Math.abs(b.e - Math.max(...lons)) < 0.02 && b.n >= Math.max(...lats) - 1e-6 && b.n - Math.max(...lats) < 0.1;
const box1 = await sesBox();
ok(boxOk(box1), `its extent is the one of its corners (≈ 38.8–44.0° N, 0.4° W–6.0° E): ${JSON.stringify(box1)} / ${JSON.stringify(corners)}`);
/* Two pairs of pixels 12 px apart, each one inside a 9 × 9 patch of its own colour, read
   straight from the file (Deflate, no predictor): a shift of a few pixels changes them. */
const SES_PIXELS = [[405, 300, [0x7d, 0x8c, 0xa5]], [417, 300, [0x8e, 0x7a, 0x90]],
  [385, 377, [0x7d, 0x8c, 0xa5]], [397, 377, [0x8e, 0x7a, 0x90]]];
for (const [x, y, rgb] of SES_PIXELS) {
  const [lon, lat] = await page.evaluate(([d, g, x, y]) => proj4(d, "WGS84").forward([g.ox + (x + 0.5) * g.px, g.oy - (y + 0.5) * g.px]),
    [SESOLLES, SES, x, y]);
  await verEn("sesolles_1000ft.tif", 10, [lat, lon]);
  const c = await colorAt(lat, lon);
  ok(igual(c, rgb), `pixel (${x}, ${y}) of the file is drawn at ${lat.toFixed(4)}, ${lon.toFixed(4)}: ${c} (expected ${rgb})`);
}
await page.evaluate(() => saveTree());
await page.reload();
await page.waitForFunction(() => typeof map !== "undefined" && rootUl && [...document.querySelectorAll("#tree li")].some(x => x._name === "sesolles_1000ft.tif"));
await page.evaluate(() => ensureLib("proj4"));
ok(JSON.stringify(await sesBox()) === JSON.stringify(box1), "after a reload it comes back with the same extent");
await verEn("sesolles_1000ft.tif", 10, [41.4, 2.7]);
ok(await page.evaluate(() => { const t = Object.values(window.__cog._tiles).find(t => t.loaded); return !!t; }),
  "and it is drawn again from the stored blob");
ok(!errors.length, "no page errors with a projection the file defines: " + errors.join(" | "));

await browser.close();
srv.close(); srv2.close();
done();
