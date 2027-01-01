/* Capturas del manual de usuario (docs/manual-usuario-kite-local.md).

   Uso:
     npm run capturas                    todas
     npm run capturas perfil-ruta ...    solo esas (con o sin «.png»)
     npm run capturas -- --lista         qué escenarios hay
     npm run capturas -- --sin-fondo     sin red: teselas de relleno liso

   Una captura = un escenario: arranca la aplicación limpia (contexto
   nuevo, IndexedDB vacía), prepara el estado con los datos de
   docs/ejemplos/ y los servicios simulados, y fotografía. Así cualquier
   cambio de interfaz se regenera con un comando y la figura nunca
   describe una interfaz que ya no existe. Funcionalidad nueva con algo
   que ver = escenario nuevo en el MISMO cambio (ver
   .claude/rules/docs-maintenance.md).

   Fijo para que dos ejecuciones den lo mismo: ventana de 1440×900, es-ES,
   tema claro, las horas visibles (ver `stamps`), y sin el aviso de falta de aceleración por
   hardware (esta máquina no tiene GPU; el manual no debe enseñar ese
   aviso). El fondo es OpenStreetMap real: hace falta red, salvo con
   --sin-fondo.

   Escribe docs/img/capturas.json (versión, build, fecha y sha256 de cada
   imagen) que vigila tests/docs.js: una captura tocada a mano, o sin
   regenerar al subir de versión, hace fallar las pruebas.            */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { launch, READABLE } from "../tests/browser/_browser.mjs";
import { ignFakes, IGN_ROUTE } from "../tests/browser/_fakes.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const IMG = path.join(ROOT, "docs", "img");
const EJEMPLOS = path.join(ROOT, "docs", "ejemplos");
const FIXTURES = path.join(ROOT, "tests", "fixtures");
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const MANIFEST = path.join(IMG, "capturas.json");
/* Imágenes que NO se regeneran (no caben en el repositorio) */
const EXTERNAL = { "ortofoto-cog.png": "Sentinel-2 de 362 MB: no se puede versionar ni regenerar" };

const args = process.argv.slice(2);
const NO_BG = args.includes("--sin-fondo");
const ONLY = args.filter(a => !a.startsWith("--")).map(a => a.replace(/\.png$/, ""));
const PORT = 8951;
/* 10:30 en Madrid (CET, UTC+1) */
const NOW = new Date("2026-10-29T09:30:00Z");
const VIEW = { width: 1440, height: 900 };
/* Madrid, el centro de la escena de ejemplo */
const CENTER = [40.405, -3.69];
const ZOOM = 14;

const ejemplo = n => fs.readFileSync(path.join(EJEMPLOS, n), "utf8");
const fixture = n => fs.readFileSync(path.join(FIXTURES, n));

/* ---------------- Servidores: la aplicación y el «remoto.kml» ---------------- */
/* Dos puertos son dos orígenes distintos: la segunda instancia hace de destino
   de «copiar y pegar entre instancias» (apartado 7.5).                    */
const html = fs.readFileSync(READABLE);
const servers = [PORT, PORT + 1].map(port => {
  const srv = http.createServer((q, s) => {
    if (q.url.startsWith("/remoto.kml")) {
      s.writeHead(200, { "Content-Type": "application/vnd.google-earth.kml+xml" });
      return s.end(ejemplo("remoto.kml"));
    }
    s.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    s.end(html);
  });
  return new Promise(r => srv.listen(port, "127.0.0.1", () => r(srv)));
});
const [server, server2] = await Promise.all(servers);
const APP = `http://127.0.0.1:${PORT}/`;
const APP2 = `http://127.0.0.1:${PORT + 1}/`;

/* Una teselita lisa (PNG 1×1 gris claro) para --sin-fondo */
const BLANK_TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/+L1fwAIfgN/f1c1QQAAAABJRU5ErkJggg==", "base64");

/* Las teselas se piden UNA vez por ejecución, aunque cada escenario sea un
   contexto nuevo: son unas decenas y la política de uso de OpenStreetMap
   pide no repetirlas. Con un User-Agent que dice quién las pide.         */
const tileCache = new Map();
async function tileRoute(route) {
  /* Una tesela pedida cuando el escenario ya cerró su contexto (la vista
     inicial a zoom 6) lanza al servirla: no es un fallo de la captura.  */
  try {
    if (NO_BG) return await route.fulfill({ status: 200, contentType: "image/png", body: BLANK_TILE });
    const url = route.request().url();
    if (!tileCache.has(url)) {
      const r = await route.fetch({ headers: { ...route.request().headers(),
        "user-agent": `KITE-Local-capturas/${PKG.version} (+https://github.com/ifsnop/kite)` } });
      tileCache.set(url, { status: r.status(), headers: r.headers(), body: await r.body() });
    }
    const t = tileCache.get(url);
    return await route.fulfill({ status: t.status, headers: t.headers, body: t.body });
  } catch { /* contexto cerrado */ }
}

const browser = await launch();

/* ---------------- Utilidades ---------------- */

/* Abre la aplicación con el estado de partida fijo y devuelve la página.
   `opts`: viewport, colorScheme, locale, route(page) para simular servicios. */
async function openApp(opts = {}) {
  const ctx = await browser.newContext({
    viewport: opts.viewport || VIEW, locale: opts.locale || "es-ES", timezoneId: "Europe/Madrid",
    colorScheme: opts.colorScheme || "light", serviceWorkers: opts.serviceWorkers || "block",
    /* Movimiento reducido: las ventanas y el menú ENTRAN con una animación de
       120-160 ms (motion.md) y una figura debe enseñar el estado final, no la
       caja a medio escalar; de paso los spinners no salen en un ángulo al azar. */
    reducedMotion: "reduce",
    deviceScaleFactor: 1, hasTouch: !!opts.touch, isMobile: !!opts.touch,
    permissions: ["clipboard-read", "clipboard-write"]
  });
  const page = await ctx.newPage();
  page.on("pageerror", e => console.error("  pageerror:", e.message));
  /* Sin el aviso de falta de aceleración por hardware (ver arriba) */
  await page.addInitScript(() => {
    const orig = WebGLRenderingContext.prototype.getParameter;
    WebGLRenderingContext.prototype.getParameter = function (p) {
      return p === 0x9246 || p === 0x1F01 ? "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)" : orig.call(this, p);
    };
  });
  /* Without the «Novedades» window at startup (68-whats-new.js), except in
     its own figure (`whatsNew: true`) */
  if (!opts.whatsNew) await page.addInitScript(() => { window.__kiteSkipWhatsNew = true; });
  await page.route(/tile\.openstreetmap\.org|tms-pnoa|server\.arcgisonline|ows\.terrestris/, tileRoute);
  if (opts.route) await opts.route(page);
  await page.goto(opts.url || APP);
  await page.waitForFunction(() => typeof map === "object" && map && typeof map.getZoom === "function"
    && (document.querySelector("#tree ul.node-list") || (document.querySelector("#tree .empty")
      && document.querySelector("#tree .empty").textContent !== "Inicializando…")));
  return { ctx, page };
}

/* Espera a que las teselas del mapa hayan llegado y el dibujo se asiente */
async function settle(page, { ms = 250, tiles = true } = {}) {
  if (tiles) {
    /* Hay teselas del zoom actual y todas han llegado: sin lo primero se
       daba por buena la vista con las del zoom anterior, aún sin cambiar. */
    await page.waitForFunction(() => {
      /* OpenStreetMap no pasa del nivel 19: por encima, Leaflet amplía esas teselas */
      const z = Math.min(map.getZoom(), 19);
      const t = [...document.querySelectorAll("#map img.leaflet-tile")].filter(i => i.src.includes(`/${z}/`));
      return t.length > 0 && t.every(i => i.complete && i.naturalWidth > 0) && !document.querySelector("#map .leaflet-tile-loading");
    }, null, { timeout: 40000 });
  }
  /* The loading line stays a moment at 100 % before it goes */
  if (tiles) await page.waitForFunction(() => document.getElementById("load-bar").hidden, null, { timeout: 40000 });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(ms);
}

const view = (page, center = CENTER, zoom = ZOOM) =>
  page.evaluate(([c, z]) => map.setView(c, z, { animate: false }), [center, zoom]);

/* Las fechas y horas que enseña la interfaz (avisos, carpeta de la sesión de
   elevaciones) son las del reloj de quien ejecuta el script: se sustituyen
   por la fecha fija NOW justo antes de fotografiar, para que dos ejecuciones
   den la misma imagen. No se fija el reloj de la página: el fundido de las
   teselas de Leaflet lo mide con Date y se quedaría a medias.             */
const stamps = page => page.evaluate(([date, time]) => {
  const re = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?/g;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    if (re.test(n.nodeValue)) { re.lastIndex = 0; n.nodeValue = n.nodeValue.replace(re, (m, sec) => `${date} ${sec ? time : time.slice(0, 5)}`); }
    re.lastIndex = 0;
  }
}, [NOW.toISOString().slice(0, 10), "10:30:00"]);

/* Suelta un archivo como si se arrastrara del escritorio. Un GeoJSON abre
   «Elegir nombre»: se elige «name» y se acepta, salvo con `keepPicker`.  */
async function drop(page, name, text, { pick = ["name"], keepPicker = false } = {}) {
  await page.evaluate(([n, t]) => { window.__drop = handleDroppedFiles([new File([t], n)]); }, [name, text]);
  if (/\.geojson$/.test(name)) {
    await page.waitForFunction(() => !document.getElementById("geojson-name-picker").hidden);
    if (keepPicker) return;
    for (const k of pick) await page.click(`#gnp-list .gnp-row[data-key="${k}"] input`);
    await page.click("#gnp-accept");
  }
  await page.evaluate(() => window.__drop);
}

/* La escena de casi todas las figuras: «Operación Sierra» y los sensores.
   `sensores: false` deja fuera el GeoJSON; `expand` despliega su carpeta. */
async function sierra(page, { sensores = true, expandSensores = false, accept = false } = {}) {
  await drop(page, "operacion-sierra.kml", ejemplo("operacion-sierra.kml"));
  if (sensores) await drop(page, "sensores.geojson", ejemplo("sensores.geojson"));
  await view(page);
  if (sensores && expandSensores) await expandNode(page, "sensores.geojson");
  if (accept) await page.click(".nav-msg-ok").catch(() => {});
  await settle(page);
}

/* Fila del árbol por nombre (el nombre del nodo, no el texto de la fila) */
const rowRect = (page, name) => page.evaluate(n => {
  const li = [...document.querySelectorAll("#tree li")].find(x => x._name === n);
  const r = li.querySelector(":scope > .node-row").getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}, name);
/* Despliega una carpeta sin pulsar su flecha (el clic dejaría la fila marcada como «actual») */
const expandNode = (page, name) => page.evaluate(async n => {
  const li = [...document.querySelectorAll("#tree li")].find(x => x._name === n);
  li.classList.remove("collapsed");
  syncExpanded(li);
  await ensureMaterialized(li);
  await new Promise(r => setTimeout(r, 150));
}, name);
/* Posición en la PÁGINA de un punto geográfico (para clics y el ratón) */
const pt = (page, lat, lng) => page.evaluate(([la, ln]) => {
  const p = map.latLngToContainerPoint([la, ln]);
  const b = map.getContainer().getBoundingClientRect();
  return { x: b.x + p.x, y: b.y + p.y };
}, [lat, lng]);
/* Ejecuta `fn(li, arg)` en la página sobre la fila con ese nombre */
const onRow = (page, name, fn, arg) => page.evaluate(([n, f, a]) => {
  const li = [...document.querySelectorAll("#tree li")].find(x => x._name === n);
  if (!li) throw new Error(`no hay fila «${n}»`);
  return new Function("li", "arg", "return (" + f + ")(li, arg)")(li, a);
}, [name, fn.toString(), arg]);
const clickRow = (page, name, opts = {}) => rowRect(page, name)
  .then(r => page.mouse.click(r.x + 90, r.y + r.height / 2, opts));

/* Captura una región, recortada a la ventana */
const clip = (x, y, width, height) => ({ x, y, width, height });
/* El árbol, de la primera fila a la última y a lo ancho del panel (sin el mapa) */
const treeShot = async (page, file) => {
  await page.evaluate(() => getSelection().removeAllRanges());
  await stamps(page);
  const b = await page.locator("#tree ul.node-list").first().boundingBox();
  const w = (await page.locator("#nav-panel").boundingBox()).width;
  return page.screenshot({ path: file, clip: clip(0, Math.max(0, b.y - 8), w, b.height + 16) });
};
const dialog = async (page, file, id) => { await stamps(page); return page.locator(`#${id} .dlg-box`).screenshot({ path: file }); };
const fullShot = async (page, file) => { await stamps(page); return page.screenshot({ path: file }); };

/* ---------------- Escenarios ---------------- */
const SCENARIOS = []; /* { file, section, run(out) } */
/* `extra`: las demás imágenes que escribe el mismo escenario */
const scenario = (file, section, run, extra = []) => SCENARIOS.push({ file, section, run, extra });

/* ===== 1. Idea general ===== */
scenario("vista-general.png", "1", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 2.1 Cabecera ===== */
scenario("cabecera-panel.png", "2.1", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await stamps(page);
  const b = await page.locator("#nav-panel header").boundingBox();
  await page.screenshot({ path: out, clip: clip(0, 0, b.width, b.y + b.height) });
  await ctx.close();
});


/* vista general: con el ratón sobre el mapa, para que el cuadro de coordenadas tenga datos */
SCENARIOS.find(x => x.file === "vista-general.png").run = async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  const q = await pt(page, 40.4125, -3.7);
  await page.mouse.move(q.x, q.y);
  await page.waitForTimeout(200);
  await fullShot(page, out);
  await ctx.close();
};

/* ===== 2.1 Cabecera: buscador de lugares, registro, Propiedades, cálculos ===== */
scenario("buscador-lugares.png", "2.1", async out => {
  const { ctx, page } = await openApp({ route: p => p.route(/nominatim\.openstreetmap\.org/, r => r.fulfill({
    status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify([
      { lat: "39.8567775", lon: "-4.0244759", name: "Toledo", display_name: "Toledo, Castilla-La Mancha, España",
        boundingbox: ["39.8284", "39.8885", "-4.0733", "-3.9863"] },
      { lat: "39.8628316", lon: "-4.0273231", name: "Toledo", display_name: "Toledo, Comarca de Toledo, Castilla-La Mancha, España",
        boundingbox: ["39.6", "40.1", "-4.4", "-3.7"] }]) })) });
  await sierra(page);
  await page.fill("#place-box", "Toledo, España");
  await page.press("#place-box", "Enter");
  await page.waitForSelector("#place-list li");
  await stamps(page);
  const b = await page.locator("#place-results").boundingBox();
  await page.screenshot({ path: out, clip: clip(0, 0, 400, b.y + b.height + 70) });
  await ctx.close();
});

scenario("registro-avisos.png", "2.1", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.click("#log-btn");
  await page.waitForSelector("#log-dialog:not([hidden])");
  await dialog(page, out, "log-dialog");
  await ctx.close();
});

scenario("propiedades-preferencias.png", "2.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1300 } });
  await page.click("#gnp-editor-btn");
  await page.waitForSelector("#props-dialog:not([hidden])");
  /* The box is resizable (resize: both): taller, to see every row down to
     «Preferencias avanzadas» */
  await page.evaluate(() => { document.querySelector("#props-dialog .dlg-box").style.height = "1060px"; });
  await page.waitForTimeout(200);
  await dialog(page, out, "props-dialog");
  await ctx.close();
});

/* One of the advanced tabs (shown with «Preferencias avanzadas», in red),
   with one value changed (its label in bold) */
scenario("propiedades-ajustes.png", "2.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1100 } });
  await page.click("#gnp-editor-btn");
  await page.waitForSelector("#props-dialog:not([hidden])");
  await page.check("#props-advanced");
  await page.click("#props-tab-btn-files");
  await page.fill("#tunable-SHP_MAX_BYTES", "600");
  await page.dispatchEvent("#tunable-SHP_MAX_BYTES", "change");
  await page.evaluate(() => { document.querySelector("#props-dialog .dlg-box").style.height = "820px"; });
  await page.waitForTimeout(200);
  await dialog(page, out, "props-dialog");
  await ctx.close();
});

scenario("propiedades-fuentes.png", "2.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1380 } });
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-sources");
  /* taller, to show the buildings and the itineraries' block (key and address) under the elevation sources */
  await page.evaluate(() => { document.querySelector("#props-dialog .dlg-box").style.height = "1240px"; });
  /* a key of the right shape that is not real: the field stays hidden and the line under it tells how it ends */
  await page.fill("#props-ors-key", "5b3ce3597851110001cf6248abcdefabcdefabcdefabcdef12345678");
  await page.waitForTimeout(200);
  await dialog(page, out, "props-dialog");
  await ctx.close();
});

scenario("propiedades-restaurar.png", "2.1", async out => {
  const { ctx, page } = await openApp();
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-restore");
  await dialog(page, out, "props-dialog");
  await ctx.close();
});

scenario("restaurar-confirmar.png", "2.1", async out => {
  const { ctx, page } = await openApp();
  await page.click("#gnp-editor-btn");
  await page.click("#props-tab-btn-restore");
  await page.click("#props-restore-btn");
  await page.waitForSelector("#restore-confirm:not([hidden])");
  await dialog(page, out, "restore-confirm");
  await ctx.close();
});

scenario("calculos-geodesicos.png", "2.1", async out => {
  const { ctx, page } = await openApp();
  await page.click("#geocalc-btn");
  await page.waitForSelector("#geocalc-dialog:not([hidden])");
  await page.selectOption("#geocalc-h1-unit", "m");
  await page.fill("#geocalc-h1", "24.21");
  await page.selectOption("#geocalc-h2-unit", "ft");
  await page.fill("#geocalc-h2", "45000");
  await page.selectOption("#geocalc-d-unit", "nm");
  await page.fill("#geocalc-d", "12.2");
  await page.waitForFunction(() => document.getElementById("geocalc-elev-result").textContent.trim().length > 0);
  await dialog(page, out, "geocalc-dialog");
  await ctx.close();
});

/* ===== 2.2-2.4 Pie del panel: zona de soltar, buscador del árbol y cifras ===== */
scenario("pie-panel.png", "2.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await page.fill("#search-box", "zona");
  await page.waitForFunction(() => treeFilter && !filterApplying && /\d/.test(document.getElementById("search-count").textContent));
  await stamps(page);
  const d = await page.locator("#dropzone").boundingBox();
  await page.screenshot({ path: out, clip: clip(0, d.y - 8, 400, VIEW.height - d.y + 8) });
  await ctx.close();
});

/* ===== 2.3 El árbol filtrado por el buscador ===== */
scenario("filtro-arbol.png", "2.3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await page.click("#search-box");
  await page.keyboard.type("zona");
  await page.waitForFunction(() => treeFilter && !filterApplying);
  await stamps(page);
  await page.screenshot({ path: out, clip: clip(0, 0, 400, VIEW.height) });
  await ctx.close();
});

/* ===== 2.3 A folder that matches shows what it holds ===== */
scenario("filtro-arbol-carpeta.png", "2.3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await page.click("#search-box");
  await page.keyboard.type("puntos");
  await page.waitForFunction(() => treeFilter && !filterApplying && treeFilter.raw === "puntos");
  await stamps(page);
  await page.screenshot({ path: out, clip: clip(0, 0, 400, VIEW.height) });
  await ctx.close();
});

/* ===== 3. El árbol ===== */
scenario("arbol-estructura.png", "3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await treeShot(page, out);
  await ctx.close();
});

scenario("checkbox-indeterminado.png", "3.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await onRow(page, "Zona B", li => li.querySelector(":scope > .node-row input[type=checkbox]").click());
  await page.waitForTimeout(300);
  await treeShot(page, out);
  await ctx.close();
});

scenario("fila-seleccionada.png", "3.3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await clickRow(page, "Zona A");
  const r = await rowRect(page, "Zona A");
  await page.mouse.move(r.x + r.width - 120, r.y + r.height / 2);
  await page.waitForTimeout(200);
  await treeShot(page, out);
  await ctx.close();
});

scenario("seleccion-multiple.png", "3.4", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await clickRow(page, "Base");
  await page.keyboard.down("Shift");
  await clickRow(page, "Punto de control");
  await page.keyboard.up("Shift");
  await page.mouse.move(700, 700);
  await treeShot(page, out);
  await ctx.close();
});

/* ===== 4. El visor ===== */
scenario("novedades.png", "1", async out => {
  const { ctx, page } = await openApp({ whatsNew: true });
  await page.waitForSelector("#whats-new:not([hidden])");
  await dialog(page, out, "whats-new");
  await ctx.close();
});

scenario("mapas-base.png", "4.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1200 } });
  await sierra(page);
  await page.click(".base-toggle");
  await page.waitForSelector(".base-list:not([hidden])");
  await page.waitForTimeout(300);
  await stamps(page);
  const b = await page.locator(".base-box").boundingBox();
  await page.screenshot({ path: out, clip: clip(b.x - 330, b.y - 6, b.width + 336, b.height + 14) });
  await ctx.close();
});

/* The bottom of the base-map list: «+ Añadir capa…» and the 💾 that saves the
   whole configuration to a file (with a user layer in the list, to show what
   travels) */
scenario("mapas-base-guardar.png", "4.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1200 } });
  await sierra(page);
  /* switched off: the example address answers nothing and would show «(sin respuesta)» */
  await page.evaluate(() => {
    const id = createUserBase({ type: "tiles", name: "Caché de OpenStreetMap", url: "https://mi-cache.ejemplo.org/tiles/" });
    baseState.get(id).on = false;
    applyBaseLayer(id);
    renderBasePanel();
  });
  await page.click(".base-toggle");
  await page.waitForSelector(".base-list:not([hidden])");
  await page.evaluate(() => { const l = document.querySelector(".base-list"); l.scrollTop = l.scrollHeight; });
  await page.locator(".base-save").hover();
  await page.waitForTimeout(400);
  const b = await page.locator(".base-box").boundingBox();
  await page.screenshot({ path: out, clip: clip(b.x - 6, b.y + b.height - 260, b.width + 12, 266) });
  await ctx.close();
});

scenario("capa-base-propia.png", "4.1", async out => {
  const { ctx, page } = await openApp();
  await page.click(".base-toggle");
  await page.click(".base-add");
  await page.waitForSelector("#user-base:not([hidden])");
  await page.fill("#user-base-name", "Caché de OpenStreetMap");
  await page.fill("#user-base-url", "https://mi-cache.ejemplo.org/tiles/");
  await dialog(page, out, "user-base");
  await ctx.close();
});

scenario("barra-herramientas.png", "4.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await stamps(page);
  /* Down to the last button, whatever the bars hold */
  const end = await page.locator("#view3d-toggle").boundingBox();
  await page.screenshot({ path: out, clip: clip(410, 4, 50, Math.ceil(end.y + end.height) + 4) });
  await ctx.close();
});

scenario("mapa-girado.png", "4.4", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.evaluate(() => map.setBearing(32));
  await settle(page);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 5. Menú contextual ===== */
scenario("menu-contextual.png", "5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.mouse.move(1000, 100);
  await page.mouse.click(1000, 100, { button: "right" });
  await page.waitForSelector("#map-ctxmenu:not([hidden])");
  await fullShot(page, out);
  await ctx.close();
});

scenario("menu-consultas.png", "5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.mouse.move(1000, 100);
  await page.mouse.click(1000, 100, { button: "right" });
  await page.waitForSelector("#map-ctxmenu:not([hidden])");
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Consultas" }).hover();
  await page.waitForTimeout(300);
  await fullShot(page, out);
  await ctx.close();
});

scenario("menu-copiar.png", "5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.mouse.move(1000, 100);
  await page.mouse.click(1000, 100, { button: "right" });
  await page.waitForSelector("#map-ctxmenu:not([hidden])");
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Copiar" }).hover();
  await page.waitForSelector(".ctx-menu:not(#map-ctxmenu)");
  await page.waitForTimeout(200);
  await fullShot(page, out);
  await ctx.close();
});

scenario("menu-contextual-submenu.png", "5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  const q = await pt(page, 40.401, -3.708);
  await page.mouse.move(q.x, q.y);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.waitForSelector("#map-ctxmenu:not([hidden])");
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Ir al nodo en el panel" }).hover();
  await page.waitForTimeout(300);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 6. Estilos de capa ===== */
scenario("estilo-marcador.png", "6.1", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await onRow(page, "Base", li => openStyleDialog(li));
  await page.waitForSelector("#style-dialog:not([hidden])");
  await dialog(page, out, "style-dialog");
  await ctx.close();
});

scenario("selector-iconos.png", "6.1", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1500 } });
  await sierra(page);
  await onRow(page, "Base", li => openStyleDialog(li));
  await page.click("#icon-preview-btn");
  await page.waitForSelector("#icon-picker:not([hidden])");
  await page.waitForTimeout(400);
  await dialog(page, out, "icon-picker");
  await ctx.close();
});

scenario("estilo-poligono.png", "6.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await onRow(page, "Zona A", li => openStyleDialog(li));
  await page.waitForSelector("#style-dialog:not([hidden])");
  await dialog(page, out, "style-dialog");
  await ctx.close();
});

scenario("editor-puntos.png", "6.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await onRow(page, "Zona A", li => openStyleDialog(li));
  await page.click("#pg-points");
  await page.waitForSelector("#points-dialog:not([hidden])");
  await dialog(page, out, "points-dialog");
  await ctx.close();
});

/* Una ruta de verdad, de la Base al Punto de control (1,92 NM a 108,2°) */
async function rutaBaseControl(page) {
  await page.evaluate(() => {
    setTool("route");
    addRouteVertex(L.latLng(40.415, -3.71));
    addRouteVertex(L.latLng(40.405, -3.67));
  });
  await page.waitForSelector("#style-dialog:not([hidden])");
  await page.evaluate(() => finishRoute());
  await page.waitForFunction(() => document.getElementById("style-dialog").hidden);
  await page.waitForTimeout(200);
}

scenario("estilo-medicion.png", "6.3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await rutaBaseControl(page);
  await onRow(page, "Ruta 1", li => openStyleDialog(li)).catch(async () => {
    /* el nombre de la fila lleva la medida: «Ruta 1 — 1.92 NM · 108.2°» */
    await page.evaluate(() => openStyleDialog([...document.querySelectorAll("#tree li")].find(x => /^Ruta 1/.test(x._name))));
  });
  await page.waitForSelector("#style-dialog:not([hidden])");
  await dialog(page, out, "style-dialog");
  await ctx.close();
});

scenario("editar-varios.png", "6.4", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await clickRow(page, "Zona A");
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await clickRow(page, "Zona B");
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
  await page.keyboard.press("Alt+Enter");
  await page.waitForSelector("#style-dialog:not([hidden])");
  await dialog(page, out, "style-dialog");
  await ctx.close();
});

/* Borrar varias capas desde su diálogo de propiedades: la confirmación, con el recuento y los nombres */
scenario("borrar-capas.png", "6.4", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await clickRow(page, "Zona A");
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await clickRow(page, "Zona B");
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
  await page.keyboard.press("Alt+Enter");
  await page.waitForSelector("#style-dialog:not([hidden])");
  await page.click("#style-delete");
  await page.waitForSelector("#delete-confirm:not([hidden])");
  await dialog(page, out, "delete-confirm");
  await ctx.close();
});

scenario("ficha-propiedades.png", "6.5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await onRow(page, "Sensor 1", li => showLayerInfo(li));
  await page.waitForSelector("#desc-dialog:not([hidden])");
  await dialog(page, out, "desc-dialog");
  await ctx.close();
});

/* The stack of recent cards: the live card of «Sensor 1» (first tab) and, as
   tabs under the title, the layers the pointer rested on before it, one
   pinned. Set directly (what a real mouse would leave behind;
   tests/browser/info-stack.mjs drives the mouse). */
/* Three more stations (the example scene has only two layers with a card),
   dropped here so the other figures keep the scene as it is. */
const ESTACIONES = JSON.stringify({ type: "FeatureCollection", features: [
  ["Estación Navacerrada", "Lluvia", 8, -4.01, 40.79], ["Estación Cotos", "Nieve", 10, -3.96, 40.82],
  ["Estación La Barranca", "Viento", 15, -4.04, 40.76]
].map(([name, categoria, altura_m, lng, lat]) => ({ type: "Feature", properties: { name, categoria, altura_m, estado: "activo" },
  geometry: { type: "Point", coordinates: [lng, lat] } })) });
scenario("ficha-pila.png", "6.5", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  /* Same properties as sensores.geojson: the saved name choice applies with no
     picker, so not through drop(), which waits for one */
  await page.evaluate(t => handleDroppedFiles([new File([t], "estaciones.geojson")]), ESTACIONES);
  await expandNode(page, "estaciones.geojson");
  await page.evaluate(() => {
    const row = n => [...document.querySelectorAll("#tree li")].find(li => li._name === n);
    const now = Date.now();
    infoStack = [["Estación Cotos", false], ["Sensor 2", true], ["Estación Navacerrada", false]]
      .map(([n, pinned]) => ({ li: row(n), pinned, t: now }));
    showLayerInfo(row("Sensor 1"), { focus: false });
  });
  await page.waitForSelector("#desc-dialog:not([hidden])");
  await dialog(page, out, "desc-dialog");
  await ctx.close();
});

/* ===== 7. Tareas ===== */
scenario("elegir-nombre.png", "7.1", async out => {
  const { ctx, page } = await openApp();
  await drop(page, "sensores.geojson", ejemplo("sensores.geojson"), { keepPicker: true });
  await page.click('#gnp-list .gnp-row[data-key="name"] input');
  await page.click('#gnp-list .gnp-row[data-key="categoria"] input');
  await dialog(page, out, "geojson-name-picker");
  await ctx.close();
});

scenario("duplicados.png", "7.1", async out => {
  const { ctx, page } = await openApp();
  const pm = n => `<Placemark><name>${n}</name><Point><coordinates>-3.70,40.41,0</coordinates></Point></Placemark>`;
  await page.evaluate(t => { window.__drop = handleDroppedFiles([new File([t], "repetidos.kml")]); },
    `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Repetidos</name>${pm("Antena 1")}${pm("Antena 1")}${pm("Antena 2")}</Document></kml>`);
  await page.waitForSelector("#kml-dup-picker:not([hidden])");
  await dialog(page, out, "kml-dup-picker");
  await ctx.close();
});

/* The legend of a KMZ (<ScreenOverlay>): the real legend of the KMZ that prompted it
   (tests/fixtures/leyenda-300.png), over the example scene, bottom left as the KML says */
scenario("leyenda-kml.png", "7.1", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { sensores: false });
  await page.evaluate(async bytes => {
    const zip = new JSZip();
    zip.file("doc.kml", `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Leyenda del mapa</name><open>1</open>`
      + `<ScreenOverlay><name>Leyenda</name><Icon><href>leyenda.png</href></Icon>`
      + `<overlayXY x="0" y="0" xunits="fraction" yunits="fraction"/><screenXY x="10" y="40" xunits="pixels" yunits="pixels"/>`
      + `<size x="-1" y="-1" xunits="pixels" yunits="pixels"/></ScreenOverlay></Document></kml>`);
    zip.file("leyenda.png", new Uint8Array(bytes));
    await handleDroppedFiles([new File([await zip.generateAsync({ type: "uint8array" })], "leyenda.kmz")]);
  }, [...fixture("leyenda-300.png")]);
  await page.click(".nav-msg-ok").catch(() => {});
  await settle(page);
  await fullShot(page, out);
  await ctx.close();
});

scenario("etiquetas-html.png", "7.1", async out => {
  const { ctx, page } = await openApp();
  await page.evaluate(t => { window.__drop = handleDroppedFiles([new File([t], "etiquetas.kml")]); },
    `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Con etiquetas</name>` +
    `<Placemark><name>&lt;b&gt;Antena 1&lt;/b&gt;</name><Point><coordinates>-3.70,40.41,0</coordinates></Point></Placemark>` +
    `<Placemark><name>&lt;i&gt;Antena 2&lt;/i&gt;</name><Point><coordinates>-3.69,40.41,0</coordinates></Point></Placemark></Document></kml>`);
  await page.waitForSelector("#kml-tags-picker:not([hidden])");
  await dialog(page, out, "kml-tags-picker");
  await ctx.close();
});

scenario("anadir-url.png", "7.1", async out => {
  const { ctx, page } = await openApp();
  await page.click("#url-btn");
  await page.waitForSelector("#url-dialog:not([hidden])");
  await page.fill("#url-input", `${APP}remoto.kml`);
  await page.click("#url-fetch");
  await page.waitForFunction(() => !document.getElementById("url-add").disabled);
  await dialog(page, out, "url-dialog");
  await ctx.close();
});

scenario("medicion-mapa.png", "7.2", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  await rutaBaseControl(page);
  const q = await pt(page, 40.395, -3.665);
  await page.mouse.move(q.x, q.y);
  await fullShot(page, out);
  await ctx.close();
});

scenario("dibujar-poligono.png", "7.3", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await page.evaluate(() => setTool("polygon"));
  const pts = [[40.4285, -3.700], [40.4300, -3.672], [40.4245, -3.652], [40.4185, -3.664]];
  for (const [la, ln] of pts) {
    const q = await pt(page, la, ln);
    await page.mouse.click(q.x, q.y);
  }
  const next = await pt(page, 40.4185, -3.690);
  await page.mouse.move(next.x, next.y, { steps: 4 });
  await page.waitForTimeout(250);
  await fullShot(page, out);
  await ctx.close();
});


scenario("copiar-origen.png", "7.5", async out => {
  /* Dos instancias en orígenes distintos (dos puertos) y el portapapeles del
     sistema: Ctrl+C en la primera, Ctrl+V en la segunda, como en la vida real. */
  const A = await openApp();
  await sierra(A.page);
  await clickRow(A.page, "Zonas");
  await A.page.evaluate(() => document.getElementById("tree").focus());
  await A.page.keyboard.press("Control+C");
  await A.page.waitForTimeout(400);
  await A.page.mouse.move(900, 700);
  await treeShot(A.page, out);
  const B = await openApp({ url: APP2 });
  await B.page.evaluate(() => document.getElementById("tree").focus());
  await B.page.keyboard.press("Control+V");
  await B.page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(li => li._name === "Zonas"));
  await B.page.waitForTimeout(500);
  await B.page.mouse.move(900, 700);
  await treeShot(B.page, path.join(path.dirname(out), "pegar-destino.png"));
  await A.ctx.close(); await B.ctx.close();
}, ["pegar-destino.png"]);

/* ===== 7.6 Guardar a un archivo ===== */
scenario("menu-exportar.png", "7.6", async out => {
  const { ctx, page } = await openApp();
  await sierra(page, { expandSensores: true });
  const r = await rowRect(page, "Zona A");
  await page.mouse.move(r.x + r.width - 120, r.y + r.height / 2);
  await page.waitForTimeout(200);
  await onRow(page, "Zona A", li => li.querySelector(':scope > .node-row button[aria-label^="Guardar a un archivo"]').click());
  await page.waitForSelector(".ctx-menu:not(#map-ctxmenu)");
  await stamps(page);
  const m = await page.locator(".ctx-menu:not(#map-ctxmenu)").boundingBox();
  const top = Math.max(0, r.y - 24);
  await page.screenshot({ path: out, clip: clip(0, top, m.x + m.width + 12, m.y + m.height + 16 - top) });
  await ctx.close();
});

/* ===== 7.8 Elevaciones ===== */
const ignRoute = fake => page => page.route(IGN_ROUTE, fake.handler);
const TERESA = [40.4153, -3.7038]; /* CL Paz 11, Madrid */

scenario("consulta-elevacion.png", "7.8", async out => {
  const fake = ignFakes();
  const { ctx, page } = await openApp({ route: ignRoute(fake) });
  await view(page, TERESA, 20);
  await settle(page);
  const q = await pt(page, ...TERESA);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Consultas" }).click();
  await page.locator(".ctx-menu:not(#map-ctxmenu) .ctx-menu-item", { hasText: "Elevación" }).click();
  await page.waitForFunction(() => elevGridGroups.length > 0, null, { timeout: 30000 });
  await settle(page, { ms: 500 });
  /* El ratón sobre una celda: el cuadro de coordenadas lee MDT, MDS y su diferencia */
  await page.mouse.move(q.x - 30, q.y + 14, { steps: 3 });
  await page.waitForTimeout(300);
  await fullShot(page, out);
  await page.mouse.move(q.x - 29, q.y + 14);
  await page.waitForTimeout(200);
  await stamps(page);
  const b = await page.locator(".coords-box").boundingBox();
  await page.screenshot({ path: path.join(path.dirname(out), "coordenadas-elevacion.png"),
    clip: clip(b.x - 4, b.y - 4, b.width + 8, b.height + 8) });
  await ctx.close();
}, ["coordenadas-elevacion.png"]);

/* La ruta de los dos ejemplos del perfil: una ruta de 40 km con cinco vértices */
const dest = ([lat, lng], bearing, meters) => {
  const R = 6371000, d = meters / R, b = bearing * Math.PI / 180, p1 = lat * Math.PI / 180, l1 = lng * Math.PI / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 * 180 / Math.PI, l2 * 180 / Math.PI];
};
const RUTA40 = (() => {
  const pts = [[40.30, -4.00]];
  for (const [b, m] of [[90, 9000], [82, 12500], [96, 11500], [88, 7000]]) pts.push(dest(pts.at(-1), b, m));
  return pts.map(([lat, lng]) => ({ lat, lng }));
})();

scenario("perfil-ruta.png", "7.9", async out => {
  /* Relieve de ejemplo (no de un servicio real) a lo largo de la ruta, de oeste a este */
  const fake = ignFakes();
  const X0 = 6378137 * (-4.0 * Math.PI / 180);
  fake.terrain = (x, mds) => {
    const d = (x - X0) * 0.7625, T = 2 * Math.PI;
    return 620 + 170 * Math.sin(T * d / 5200 + 0.6) + 110 * Math.sin(T * d / 2100 + 1.1) + 60 * Math.sin(T * d / 9500)
      + (mds ? 6 + 8 * Math.abs(Math.sin(d / 410)) : 0);
  };
  const { ctx, page } = await openApp({ route: ignRoute(fake) });
  await page.evaluate(wps => {
    setMeasureUnit("km"); setAltitudeUnit("m");
    profileMaxM = 100 * 1852;
    const m = buildRouteMeasurement(wps);
    finalizeRouteMeasurement(m);
    map.fitBounds(m.group.getBounds(), { animate: false, padding: [60, 60] });
  }, RUTA40);
  await settle(page);
  await page.evaluate(() => {
    const li = [...document.querySelectorAll("#tree li")].find(x => x._measure && x._measure.type === "route");
    demTimes.length = 0;
    openStyleDialog(li);
    document.getElementById("ms-profile").click();
    document.getElementById("style-cancel").click();
  });
  await page.waitForFunction(() => document.getElementById("profile-close").title === "Cerrar" && !profileChart.hidden,
    null, { timeout: 120000 });
  /* Línea inicio–fin, elipsoide de Fresnel y curvatura; torres de 25 y 40 m (la final, en el último vértice) */
  await page.evaluate(() => {
    const box = document.querySelector("#profile-dialog .dlg-box");
    box.style.width = "980px"; box.style.height = "600px";
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); e.dispatchEvent(new Event("input", { bubbles: true })); };
    document.getElementById("pf-los").click();
    document.getElementById("pf-fresnel").click();
    set("pf-tower-a", "25");
    set("pf-tower-b", "40");
    const b = document.getElementById("pf-tower-b-at"); set("pf-tower-b-at", b.options[b.options.length - 1].value);
    set("pf-curve", "classic");
  });
  await page.waitForTimeout(600);
  /* El cursor sobre el vértice del medio: la lectura se llena */
  const at = await page.evaluate(() => {
    const r = document.querySelector("#profile-chart svg").getBoundingClientRect();
    return { x: r.x + profileLayout.xOf(profileData.vertices[2]), y: r.y + 180 };
  });
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.waitForTimeout(400);
  await dialog(page, out, "profile-dialog");
  await ctx.close();
});

/* Dos polígonos de un KML sobre la ruta de 40 km: una antena en altitud sobre el nivel del mar que
   sobrepasa la línea inicio–fin y una torre en altura sobre el terreno que sigue el relieve */
const kmlObstaculo = (name, { lat, lng }, half, alt, mode) => {
  const dLat = half / 111320, dLng = half / (111320 * Math.cos(lat * Math.PI / 180));
  const c = [[lng - dLng, lat - dLat], [lng + dLng, lat - dLat], [lng + dLng, lat + dLat], [lng - dLng, lat + dLat], [lng - dLng, lat - dLat]];
  return `<Placemark><name>${name}</name><Polygon><altitudeMode>${mode}</altitudeMode><outerBoundaryIs><LinearRing><coordinates>`
    + c.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)},${alt}`).join(" ") + `</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
};

scenario("perfil-obstaculos.png", "7.9", async out => {
  const fake = ignFakes();
  const X0 = 6378137 * (-4.0 * Math.PI / 180);
  fake.terrain = (x, mds) => {
    const d = (x - X0) * 0.7625, T = 2 * Math.PI;
    return 620 + 170 * Math.sin(T * d / 5200 + 0.6) + 110 * Math.sin(T * d / 2100 + 1.1) + 60 * Math.sin(T * d / 9500)
      + (mds ? 6 + 8 * Math.abs(Math.sin(d / 410)) : 0);
  };
  const { ctx, page } = await openApp({ route: ignRoute(fake) });
  const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Obstáculos de ejemplo</name>`
    + kmlObstaculo("Antena del Cerro", RUTA40[2], 160, 1100, "absolute")
    + kmlObstaculo("Torre de la vaguada", (([lat, lng]) => ({ lat, lng }))(dest([RUTA40[3].lat, RUTA40[3].lng], 88, 2000)), 500, 60, "relativeToGround")
    + `</Document></kml>`;
  await page.evaluate(async ({ wps, kml }) => {
    setMeasureUnit("km"); setAltitudeUnit("m");
    profileMaxM = 100 * 1852;
    const m = buildRouteMeasurement(wps);
    finalizeRouteMeasurement(m);
    map.fitBounds(m.group.getBounds(), { animate: false, padding: [60, 60] });
    await handleDroppedFiles([new File([kml], "obstaculos.kml")]);
  }, { wps: RUTA40, kml });
  await settle(page);
  await page.evaluate(() => {
    const li = [...document.querySelectorAll("#tree li")].find(x => x._measure && x._measure.type === "route");
    demTimes.length = 0;
    openStyleDialog(li);
    document.getElementById("ms-profile").click();
    document.getElementById("style-cancel").click();
  });
  await page.waitForFunction(() => document.getElementById("profile-close").title === "Cerrar" && !profileChart.hidden,
    null, { timeout: 120000 });
  await page.evaluate(() => {
    const box = document.querySelector("#profile-dialog .dlg-box");
    box.style.width = "980px"; box.style.height = "620px";
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); e.dispatchEvent(new Event("input", { bubbles: true })); };
    document.getElementById("pf-los").click();
    set("pf-tower-a", "25");
    set("pf-tower-b", "40");
    const b = document.getElementById("pf-tower-b-at"); set("pf-tower-b-at", b.options[b.options.length - 1].value);
  });
  await page.waitForTimeout(600);
  /* El cursor sobre la antena: la lectura da su techo y el despeje */
  const at = await page.evaluate(() => {
    const o = profileData.obstacles.find(x => x.name === "Antena del Cerro");
    const sp = o.spans[0], d = (sp[0][0] + sp[sp.length - 1][0]) / 2;
    const r = document.querySelector("#profile-chart svg").getBoundingClientRect();
    return { x: r.x + profileLayout.xOf(d), y: r.y + 180 };
  });
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.waitForTimeout(400);
  await dialog(page, out, "profile-dialog");
  await ctx.close();
});

scenario("menu-ruta-perfil.png", "7.9", async out => {
  const fake = ignFakes();
  const { ctx, page } = await openApp({ route: ignRoute(fake) });
  await sierra(page);
  await rutaBaseControl(page);
  const q = await pt(page, 40.41, -3.69);
  await page.mouse.move(q.x, q.y);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.waitForSelector("#map-ctxmenu:not([hidden])");
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 7.11 Sin conexión ===== */
scenario("sin-conexion.png", "7.11", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await ctx.setOffline(true);
  await page.waitForSelector("#offline-badge:not([hidden])");
  await page.waitForTimeout(300);
  await stamps(page);
  const b = await page.locator("#nav-panel header").boundingBox();
  await page.screenshot({ path: out, clip: clip(0, 0, 400, b.y + b.height) });
  await ctx.close();
});

/* ===== 7.12 Parcela catastral ===== */
const catastroRoute = page => page.route(/ovc\.catastro\.meh\.es/, route => {
  const u = new URL(route.request().url());
  const body = /OVCCoordenadas/.test(u.pathname) ? fixture("catastro-rccoor-madrid.xml") : fixture("catastro-parcela-madrid.xml");
  return route.fulfill({ status: 200, contentType: "text/xml; charset=utf-8", body, headers: { "access-control-allow-origin": "*" } });
});

scenario("parcela-catastral.png", "7.12", async out => {
  const { ctx, page } = await openApp({ route: catastroRoute });
  await view(page, [40.41538, -3.7038], 19);
  await settle(page);
  const q = await pt(page, 40.4153, -3.7038);
  await page.mouse.move(q.x, q.y);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Consultas" }).click();
  await page.locator(".ctx-menu:not(#map-ctxmenu) .ctx-menu-item", { hasText: "Parcela catastral" }).click();
  await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(li => /^Parcela /.test(li._name)));
  await settle(page, { ms: 900 });
  await page.mouse.move(VIEW.width - 300, 120);
  await fullShot(page, out);
  await page.evaluate(() => showLayerInfo([...document.querySelectorAll("#tree li")].find(li => /^Parcela /.test(li._name))));
  await page.waitForSelector("#desc-dialog:not([hidden])");
  await dialog(page, path.join(path.dirname(out), "parcela-ficha.png"), "desc-dialog");
  await ctx.close();
}, ["parcela-ficha.png"]);

/* ===== 7.17 Wikipedia articles within the current view ===== */
/* The REAL answers of the Spanish Wikipedia (tests/fixtures): the geosearch around the
   Puerta del Sol and the summaries of the 20 nearest articles. The other pages get a
   placeholder summary: only the nearest ones are looked at in the figures.        */
const wikipediaRoute = page => page.route(/\.wikipedia\.org/, route => {
  const u = new URL(route.request().url());
  const json = body => route.fulfill({ status: 200, contentType: "application/json; charset=utf-8",
    body: JSON.stringify(body), headers: { "access-control-allow-origin": "*" } });
  const geo = JSON.parse(fixture("wikipedia-geosearch-madrid.json"));
  if (u.searchParams.get("list") === "geosearch") return json(geo);
  const real = new Map(JSON.parse(fixture("wikipedia-extracts-madrid.json")).query.pages.map(p => [p.pageid, p]));
  const titles = new Map(geo.query.geosearch.map(r => [r.pageid, r.title]));
  const ids = u.searchParams.get("pageids").split("|").map(Number);
  return json({ batchcomplete: true, query: { pages: ids.map(id => real.get(id)
    || { pageid: id, ns: 0, title: titles.get(id) || "", extract: "Resumen de ejemplo del artículo." }) } });
});

scenario("wikipedia.png", "7.17", async out => {
  const { ctx, page } = await openApp({ route: wikipediaRoute });
  await view(page, [40.4169, -3.7035], 17);
  await settle(page);
  const q = await pt(page, 40.4169, -3.7035);
  await page.mouse.move(q.x, q.y);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Consultas" }).click();
  await page.locator(".ctx-menu:not(#map-ctxmenu) .ctx-menu-item", { hasText: "Artículos de Wikipedia" }).click();
  await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].filter(li => li._mstyle && li._mstyle.icon === "wikipedia").length >= 100);
  /* the folder arrives collapsed and highlighted; the figure shows it opened, as the user would */
  const caret = await page.evaluate(() => {
    const r = [...document.querySelectorAll("#tree li")].find(li => li._name === "Wikipedia 1").querySelector(":scope > .node-row .caret").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(caret.x, caret.y);
  await settle(page, { ms: 900 });
  await page.mouse.move(VIEW.width - 300, 120);
  await fullShot(page, out);
  await page.evaluate(() => showLayerInfo([...document.querySelectorAll("#tree li")].find(li => li._name === "Puerta del Sol")));
  await page.waitForSelector("#desc-dialog:not([hidden])");
  await dialog(page, path.join(path.dirname(out), "wikipedia-ficha.png"), "desc-dialog");
  await ctx.close();
}, ["wikipedia-ficha.png"]);

/* ===== 7.18 Itinerario entre dos puntos (openrouteservice) ===== */
/* openrouteservice simulated: a walk from the Puerta del Sol to Cibeles along
   the Calle de Alcalá, in the documented GeoJSON format (no key or network). */
const ORS_ROUTE = { type: "FeatureCollection", features: [{ type: "Feature",
  properties: { summary: { distance: 1124.6, duration: 809.7 }, way_points: [0, 6] },
  geometry: { type: "LineString", coordinates: [[-3.70379, 40.416775], [-3.70275, 40.41705], [-3.7019, 40.4175], [-3.6995, 40.4183],
    [-3.6968, 40.4189], [-3.6948, 40.41905], [-3.6931, 40.4192]] } }] };
const orsRoute = page => page.route(/api\.heigit\.org/, route => route.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify(ORS_ROUTE), headers: { "access-control-allow-origin": "*" } }));
scenario("itinerario.png", "7.18", async out => {
  const { ctx, page } = await openApp({ route: orsRoute });
  const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Madrid centro</name><open>1</open>`
    + `<Placemark><name>Puerta del Sol</name><Point><coordinates>-3.70379,40.416775,0</coordinates></Point></Placemark>`
    + `<Placemark><name>Cibeles</name><Point><coordinates>-3.6931,40.4192,0</coordinates></Point></Placemark></Document></kml>`;
  await drop(page, "madrid-centro.kml", KML);
  await page.evaluate(() => { orsKey = "5b3ce3597851110001cf6248abcdefabcdefabcdefabcdef12345678"; });
  await view(page, [40.4182, -3.6985], 16);
  await settle(page);
  const pick = (name, label) => page.evaluate(({ name, label }) => {
    const li = [...document.querySelectorAll("#tree li")].find(x => x._name === name);
    openCtxMenu(soleMarker(li).getLatLng(), 700, 400, [li]);
    [...document.querySelectorAll("#map-ctxmenu .ctx-menu-item")].find(x => x.textContent === "Itinerario ▸").click();
    [...document.querySelectorAll(".ctx-menu:not(#map-ctxmenu) .ctx-menu-item")].find(x => x.textContent === label).click();
    closeCtxMenu();
  }, { name, label });
  await pick("Puerta del Sol", "Desde este marcador");
  await pick("Cibeles", "Hasta este marcador");
  await page.selectOption("#route-profile", "foot-walking");
  await page.click("#route-calc");
  await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(li => /^Itinerario 1/.test(li._name)));
  await settle(page, { ms: 900 });
  await page.mouse.move(VIEW.width - 300, 120);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 7.16 Servicio de mapas ArcGIS (MapServer) ===== */
/* El catálogo es el REAL de un servicio de ENAIRE (tests/fixtures), servido bajo
   una dirección de ejemplo; las imágenes de /export se piden una vez por
   ejecución al servicio de verdad (como las teselas de OpenStreetMap) y, con
   --sin-fondo, se sustituyen por una imagen vacía.                          */
const ARCGIS_HOST = "https://mi-servidor.ejemplo.org";
const ARCGIS_BASE = `${ARCGIS_HOST}/insignias/rest/services/INSIGNIA_VIGOR/Aero_APP_VIGOR_Airspace_V_5/MapServer`;
const ARCGIS_REAL = "https://servais.enaire.es/insignias/rest/services/INSIGNIA_VIGOR/Aero_APP_VIGOR_Airspace_V_5/MapServer";
const arcgisCache = new Map();
const arcgisRoute = page => page.route(`${ARCGIS_HOST}/**`, async route => {
  const u = new URL(route.request().url());
  const headers = { "access-control-allow-origin": "*" };
  try {
    /* El catálogo es el fixture; lo demás (imágenes de /export, ficha de una capa, recuento y
       entidades de /query) se pide al servicio de verdad, una vez por ejecución */
    if (u.pathname.endsWith("/MapServer")) {
      return await route.fulfill({ status: 200, contentType: "application/json", headers, body: fixture("arcgis-mapserver.json") });
    }
    const isImage = u.pathname.endsWith("/export");
    if (NO_BG && isImage) return await route.fulfill({ status: 200, contentType: "image/png", headers, body: BLANK_TILE });
    const key = u.pathname + u.search;
    if (!arcgisCache.has(key)) {
      const r = await route.fetch({ url: ARCGIS_REAL + u.pathname.slice(u.pathname.indexOf("/MapServer") + "/MapServer".length) + u.search,
        headers: { "user-agent": `KITE-Local-capturas/${PKG.version} (+https://github.com/ifsnop/kite)` } });
      arcgisCache.set(key, { type: r.headers()["content-type"] || "application/json", body: await r.body() });
    }
    const hit = arcgisCache.get(key);
    return await route.fulfill({ status: 200, contentType: hit.type, headers, body: hit.body });
  } catch { /* contexto cerrado */ }
});

/* Pega la dirección en 🔗, lee el catálogo (y fotografía el diálogo si se pide) y lo añade */
async function arcgisAdd(page, dialogShot = null) {
  await view(page, [40.4, -3.7], 8);
  await settle(page);
  await page.click("#url-btn");
  await page.fill("#url-input", ARCGIS_BASE);
  await page.click("#url-fetch");
  await page.waitForFunction(() => /Servicio de mapas ArcGIS/.test(document.getElementById("url-status").textContent));
  if (dialogShot) await dialog(page, dialogShot, "url-dialog");
  await page.click("#url-add");
  await page.waitForFunction(() => !!document.querySelector("#tree li.arcgis-service"));
}
/* Marca o desmarca capas del servicio por nombre */
const arcgisToggle = (page, names) => page.evaluate(ns => {
  for (const n of ns) {
    const li = [...document.querySelectorAll("#tree li.arcgis-service li")].find(l => l._name === n);
    li.querySelector(":scope > .node-row > input[type=checkbox]").click();
  }
}, names);
/* Espera a que todas las teselas del servicio hayan llegado */
const arcgisSettled = page => page.waitForFunction(() => {
  const l = [...arcgisLayersOnMap][0];
  const t = l ? Object.values(l._tiles) : [];
  return t.length > 0 && t.every(x => x.el.complete);
}, null, { timeout: 40000 });

scenario("servicio-arcgis.png", "7.16", async out => {
  const { ctx, page } = await openApp({ route: arcgisRoute });
  await arcgisAdd(page, path.join(path.dirname(out), "url-arcgis.png"));
  /* Las capas del servidor que se enseñan: las visibles de partida más el CTR y su rótulo */
  await arcgisToggle(page, ["CTR", "CTR_texto"]);
  await arcgisSettled(page);
  await settle(page, { ms: 600 });
  /* El ratón sobre una capa con datos: se ve su botón ⤓ */
  const r = await rowRect(page, "CTR");
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await fullShot(page, out);
  await ctx.close();
}, ["url-arcgis.png"]);

scenario("servicio-arcgis-atributos.png", "7.16", async out => {
  const { ctx, page } = await openApp({ route: arcgisRoute });
  await arcgisAdd(page);
  /* Propiedades del servicio → pestaña «Atributos»: la dirección que se pegó, solo para consultarla */
  await page.evaluate(() => openStyleDialog(document.querySelector("#tree li.arcgis-service")));
  await page.click("#style-tab-btn-attrs");
  await page.waitForFunction(() => document.querySelector("#style-attrs-body table.props"));
  await dialog(page, out, "style-dialog");
  await ctx.close();
});

scenario("servicio-arcgis-datos.png", "7.16", async out => {
  const { ctx, page } = await openApp({ route: arcgisRoute });
  await arcgisAdd(page);
  await arcgisSettled(page);
  /* ⤓ sobre TMA_CTA_texto, una capa de rótulos: lo que trae entra por el camino normal (pregunta de
     las etiquetas HTML) y, como el servidor la rotula con un campo, sus nombres se ven siempre */
  await page.evaluate(() => [...document.querySelectorAll("#tree li.arcgis-service li")]
    .find(l => l._name === "TMA_CTA_texto").querySelector(".arcgis-data").click());
  await page.waitForFunction(() => !document.getElementById("kml-tags-picker").hidden, null, { timeout: 40000 });
  await page.click("#ktp-accept");
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-tooltip.compacto").length > 5, null, { timeout: 40000 });
  /* El servicio plegado y apagado, para ver solo lo traído, ya como capas normales */
  await page.evaluate(() => {
    const svc = document.querySelector("#tree li.arcgis-service");
    svc.querySelector(":scope > .node-row > input[type=checkbox]").click();
    svc.classList.add("collapsed");
    syncExpanded(svc);
  });
  await settle(page, { ms: 600 });
  await page.mouse.move(VIEW.width - 300, 120);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== Tema oscuro y aviso de móvil ===== */
/* ===== 7.13 Anillos de alcance y sectores ===== */
scenario("anillos-dialogo.png", "7.13", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await view(page, CENTER, 12);
  await settle(page);
  const q = await pt(page, 40.405, -3.69);
  await page.mouse.click(q.x, q.y, { button: "right" });
  await page.locator("#map-ctxmenu .ctx-menu-item", { hasText: "Crear" }).click();
  await page.locator(".ctx-menu:not(#map-ctxmenu) .ctx-menu-item", { hasText: "Anillos de alcance" }).click();
  await page.waitForSelector("#range-dialog:not([hidden])");
  await page.fill("#rg-radii", "1, 2, 3, 4");
  await page.fill("#rg-radials", "45");
  await page.waitForFunction(() => rangePreview && rangePreview.getLayers().length === 5);
  await page.waitForTimeout(250);
  await dialog(page, out, "range-dialog");
  /* Aceptar, y un sector (de 300° a 60°, por el norte) al lado */
  await page.click("#rg-accept");
  await page.evaluate(() => {
    openRangeDialog("sector", { lat: 40.405, lng: -3.69 });
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("input")); };
    set("rg-az1", "300"); set("rg-az2", "60"); set("rg-rout", "6"); set("rg-rin", "5");
  });
  await page.waitForFunction(() => rangePreview && rangePreview.getLayers().length === 1);
  await page.click("#rg-accept");
  await settle(page);
  await page.mouse.move(VIEW.width - 300, 120);
  await fullShot(page, path.join(path.dirname(out), "anillos-resultado.png"));
  await ctx.close();
}, ["anillos-resultado.png"]);

/* ===== 7.15 Tabla de atributos ===== */
scenario("tabla-atributos.png", "7.15", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await onRow(page, "sensores.geojson", li => li.querySelector(':scope > .node-row button[aria-label^="Tabla de atributos"]').click());
  await page.waitForSelector("#attr-dialog:not([hidden])");
  /* Ordenada por la segunda columna, para que se vea la flecha del orden */
  await page.click("#attr-head th:nth-child(2)");
  await page.waitForTimeout(250);
  await dialog(page, out, "attr-dialog");
  await ctx.close();
});

scenario("estilo-atributo.png", "7.15", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await onRow(page, "sensores.geojson", li => li.querySelector(':scope > .node-row button[aria-label^="Tabla de atributos"]').click());
  await page.waitForSelector("#attr-dialog:not([hidden])");
  await page.click("#attr-style");
  await page.waitForSelector("#attrstyle-dialog:not([hidden])");
  await page.selectOption("#as-attr", "categoria");
  await page.waitForTimeout(300);
  await dialog(page, out, "attrstyle-dialog");
  await page.click("#as-cancel");
  await ctx.close();
});

scenario("tema-oscuro.png", "2.1", async out => {
  /* «Según el sistema» con un sistema en oscuro: cambia el cromo, no el mapa */
  const { ctx, page } = await openApp({ colorScheme: "dark" });
  await sierra(page);
  const q = await pt(page, 40.4125, -3.7);
  await page.mouse.move(q.x, q.y);
  await page.waitForTimeout(200);
  await fullShot(page, out);
  await ctx.close();
});

scenario("aviso-movil.png", "4", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 390, height: 780 }, touch: true });
  await page.waitForSelector("#mobile-notice:not([hidden])");
  await page.waitForTimeout(300);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 8. Chuleta ===== */
scenario("atajos.png", "8", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1440, height: 1000 } });
  await page.click("#help-btn");
  await page.waitForSelector("#shortcuts:not([hidden])");
  await page.waitForTimeout(300);
  await dialog(page, out, "shortcuts");
  await ctx.close();
});

/* The tiles of the 3D view after moving its camera. Right after the move MapLibre still
   says «all loaded» (it has not asked for the new ones yet), and the picture came out
   with a black foreground: wait for a frame first.                                   */
async function settle3d(page) {
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => view3d.gl.areTilesLoaded() && !view3d.gl.isMoving(), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
}

/* ===== 4.6 How much of the view is loaded ===== */
/* The real PNOA; from the 7th tile on they are held back, one every now and then, and
   the picture is taken when the label tells the time left                  */
scenario("carga-vista.png", "4.6", async out => {
  let n = 0;
  const { ctx, page } = await openApp({ route: page => page.route(/tms-pnoa/, async route => {
    const wait = Math.max(0, ++n - 6);
    if (wait) await new Promise(r => setTimeout(r, wait * 1500));
    return tileRoute(route);
  }) });
  await view(page, [40.4168, -3.7038], 16);
  await settle(page);
  await page.click(".base-toggle");
  await page.locator("#base-pnoa").check();
  await page.waitForFunction(() => /quedan/.test(document.querySelector("#load-bar span").textContent), null, { timeout: 60000 });
  await stamps(page);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 4.7 The frame meter ===== */
/* With the map in motion: still, every frame would take the same */
scenario("medidor-fotogramas.png", "4.7", async out => {
  const { ctx, page } = await openApp();
  await sierra(page);
  await settle(page);
  await page.evaluate(() => {
    CFG.FRAME_METER = 1;
    frameMeterSync();
    return new Promise(r => {
      let n = 0;
      const step = () => { map.panBy([n < 160 ? 3 : -3, 0], { animate: false }); if (++n < 320) requestAnimationFrame(step); else r(); };
      step();
    });
  });
  await stamps(page);
  await fullShot(page, out);
  await ctx.close();
});

/* Real runs, shortened: here a frame takes a third of a second. OpenStreetMap's buildings */
scenario("prueba-rendimiento.png", "4.7", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1000, height: 560 }, route: page => page.route(/elevation-tiles-prod/, tileRoute) });
  page.setDefaultTimeout(150000);
  await page.evaluate(async () => {
    elevSources.mdt = null;
    PERF.seconds = 15;
    buildingSource = null;
    await startPerfTest();
    buildingSource = "osm";
    await startPerfTest();
  });
  await dialog(page, out, "perf-dialog");
  await ctx.close();
});

/* ===== 7.19 3D view ===== */
/* Real terrain and OpenStreetMap; headless Chromium draws WebGL 2 in software */
async function airspace3d(pitch) {
  const { ctx, page } = await openApp({ route: page => page.route(/elevation-tiles-prod/, tileRoute) });
  await page.evaluate(() => { elevSources.mdt = null; }); /* the figure uses the AWS tile: reproducible, no IGN */
  const ring = (coords, z) => coords.map(([x, y]) => `${x},${y},${z}`).join(" ");
  const zona = [[-4.06, 40.80], [-3.94, 40.82], [-3.90, 40.75], [-4.02, 40.73], [-4.06, 40.80]];
  const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Espacio aéreo Guadarrama</name><open>1</open>`
    + `<Style id="z"><LineStyle><color>ff0050e0</color><width>2</width></LineStyle><PolyStyle><color>662070f0</color></PolyStyle></Style>`
    + `<Style id="c"><LineStyle><color>ff9000c0</color><width>4</width></LineStyle></Style>`
    + `<Placemark><name>Zona de pruebas, techo 3000 m</name><styleUrl>#z</styleUrl><Polygon><extrude>1</extrude><altitudeMode>absolute</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${ring(zona, 3000)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`
    + `<Placemark><name>Corredor a 3500 m</name><styleUrl>#c</styleUrl><LineString><altitudeMode>absolute</altitudeMode><coordinates>-4.12,40.74,3500 -4.00,40.79,3500 -3.92,40.85,3500 -3.82,40.86,3500</coordinates></LineString></Placemark>`
    + `<Placemark><name>Globo A</name><Point><altitudeMode>relativeToGround</altitudeMode><coordinates>-3.90,40.79,1500</coordinates></Point></Placemark>`
    + `<Placemark><name>Globo B</name><Point><altitudeMode>relativeToGround</altitudeMode><coordinates>-4.09,40.80,1200</coordinates></Point></Placemark></Document></kml>`;
  await drop(page, "espacio-aereo.kml", KML);
  await page.click(".nav-msg-ok").catch(() => {});
  await view(page, [40.80, -3.97], 12);
  await settle(page);
  await page.click("#view3d-toggle");
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.scene, null, { timeout: 60000 });
  await page.waitForFunction(() => view3d.gl.areTilesLoaded() && view3d.gl.isStyleLoaded(), null, { timeout: 90000 });
  await page.waitForTimeout(3000);
  /* The sky shows only with the camera tilted towards the horizon; forced day and a fixed clock so the clouds are the same every time */
  await page.evaluate(() => {
    view3dSkyClock = () => new Date("2026-06-21T11:00:00Z");
    view3dCloudWeather = cloudWeather(5); /* each session has its own clouds: here, always these */
    const sel = document.getElementById("map3d-sky");
    sel.value = "day"; sel.dispatchEvent(new Event("change"));
  });
  await page.evaluate(p => view3d.gl.jumpTo({ pitch: p }), pitch);
  await settle3d(page);
  await stamps(page);
  return { ctx, page };
}
scenario("vista-3d.png", "7.19", async out => {
  const { ctx, page } = await airspace3d(78);
  await fullShot(page, out);
  await ctx.close();
});

/* A layer picked with the right button: highlighted, and its menu */
scenario("vista-3d-nubes.png", "7.19", async out => {
  const { ctx, page } = await airspace3d(78);
  await page.evaluate(() => view3dAim(0.8, { pitch: VIEW3D_MAX_PITCH, bearing: 330 }));
  await settle3d(page);
  await page.waitForFunction(() => view3d.sky.cloudy, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await fullShot(page, out);
  await ctx.close();
});
scenario("vista-3d-seleccion.png", "7.19", async out => {
  const { ctx, page } = await airspace3d(60);
  const at = await page.evaluate(() => {
    highlightNode([...document.querySelectorAll("#tree li")].find(li => /^Zona/.test(li._name || "")));
    const r = view3d.gl.getCanvas().getBoundingClientRect();
    const [x, y] = view3d.overlay._deck.getViewports()[0].project([-3.98, 40.775, 3000]); /* on its roof */
    return { x: r.left + x, y: r.top + y };
  });
  await page.waitForTimeout(1500);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.waitForFunction(() => !ctxMenuEl.hidden, null, { timeout: 30000 });
  await page.locator(".ctx-menu-item").nth(2).hover();
  await page.waitForTimeout(500);
  await fullShot(page, out);
  await ctx.close();
});

/* The list of base maps, open in the 3D view, with the orthophoto just switched on */
scenario("vista-3d-mapas-base.png", "7.19", async out => {
  const { ctx, page } = await airspace3d(60);
  await page.click("#map3d .base-toggle");
  await page.locator("#base-pnoa").check();
  await page.waitForFunction(() => view3d.gl.getLayer("base-pnoa"));
  await settle3d(page);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 7.19 3D view: a star under the pointer ===== */
/* Night with a fixed clock; the brightest named star that has a constellation and is in the sky while looking up */
scenario("vista-3d-estrellas.png", "7.19", async out => {
  const { ctx, page } = await openApp({ route: page => page.route(/elevation-tiles-prod/, tileRoute) });
  await page.evaluate(() => { elevSources.mdt = null; }); /* the figure uses the AWS tile: reproducible, no IGN */
  await view(page, [40.80, -3.97], 12);
  await settle(page);
  await page.click("#view3d-toggle");
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.scene, null, { timeout: 60000 });
  await page.waitForFunction(() => view3d.gl.areTilesLoaded() && view3d.gl.isStyleLoaded(), null, { timeout: 90000 });
  const star = await page.evaluate(() => {
    view3dSkyClock = () => new Date("2026-12-16T21:30:00Z");
    const sel = document.getElementById("map3d-sky");
    sel.value = "night"; sel.dispatchEvent(new Event("change"));
    const s = view3d.sky, cv = s.canvas, r = cv.getBoundingClientRect();
    let best = null;
    for (let bearing = 0; bearing < 360; bearing += 5) {
      view3dAim(0.8, { bearing, pitch: VIEW3D_MAX_PITCH });
      view3dSkyDraw();
      const w = cv.clientWidth, h = cv.clientHeight, basis = skyCameraBasis(bearing, VIEW3D_MAX_PITCH), shift = skyLensShift(view3d.gl.getPadding(), h), tan = Math.tan(skyFovDeg(view3d.gl) * SKY_RAD / 2);
      for (let i = 0; i < s.r.stars.n && !(best && i > best.i); i++) {
        const info = skyParseInfo(SKY_STARS.info[i]);
        if (!info.con || !info.proper) continue;
        const v = [s.r.vectors[i * 3], s.r.vectors[i * 3 + 1], s.r.vectors[i * 3 + 2]];
        if (v[2] < 0.06) continue;
        const n = skyProject(v, basis, tan, w / h, shift);
        if (!n) continue;
        const x = (n[0] + 1) / 2 * w, y = (1 - n[1]) / 2 * h;
        if (x > 120 && x < w - 160 && y > 120 && y < h * 0.55) { best = { i, bearing, x: r.left + x, y: r.top + y, info }; break; }
      }
    }
    if (best) view3dAim(0.8, { bearing: best.bearing, pitch: VIEW3D_MAX_PITCH });
    return best;
  });
  if (!star) throw new Error("no named star with a constellation in view");
  await settle3d(page);
  await page.mouse.move(star.x - 30, star.y + 40);
  await page.mouse.move(star.x + 2, star.y + 1);
  await page.waitForFunction(() => !document.getElementById("map3d-tip").hidden && document.getElementById("map3d-tip").classList.contains("star"), null, { timeout: 10000 });
  await page.waitForTimeout(800);
  await stamps(page);
  await fullShot(page, out);
  await ctx.close();
});

/* ===== 7.19 3D view: the buildings, from each source ===== */
/* The REAL services, around the Puerta del Sol (some 40 s of downloads from the
   Cadastre), the same view with both, and the terrain of AWS                */
async function buildingsShot(out, source, ready, pick, { colour = null, roofs = false } = {}) {
  const { ctx, page } = await openApp({ route: page => page.route(/elevation-tiles-prod/, tileRoute) });
  await page.evaluate(([id, colour, roofs]) => { elevSources.mdt = null; buildingSource = id; buildingInfo = true; buildingColour = colour; buildingRoofs = roofs; }, [source, colour, roofs]);
  await view(page, [40.4172, -3.7035], 17);
  await settle(page);
  await page.click("#view3d-toggle");
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.scene, null, { timeout: 60000 });
  await page.evaluate(() => {
    view3dSkyClock = () => new Date("2026-06-21T11:00:00Z");
    view3d.gl.jumpTo({ pitch: 66, zoom: 16.6, bearing: 25 });
  });
  await page.waitForFunction(ready, null, { timeout: 180000 });
  await settle3d(page);
  if (pick) {
    /* The pointer on the Casa de Correos, the building of the clock, or next to it */
    await page.waitForFunction(pick, null, { polling: 1000 });
    const at = await page.evaluate(pick);
    await page.mouse.move(at[0] - 2, at[1]);
    await page.mouse.move(at[0], at[1]);
    await page.waitForFunction(() => !document.getElementById("map3d-tip").hidden);
  }
  await stamps(page);
  await fullShot(page, out);
  await ctx.close();
}
scenario("vista-3d-edificios.png", "7.19", out => buildingsShot(out, "osm",
  () => view3d.gl.isSourceLoaded("buildings") && view3d.buildings.read.size > 0,
  () => {
    const r = view3d.gl.getContainer().getBoundingClientRect(), lon = -3.7038, lat = 40.4165;
    const on = view3d.gl.project([lon, lat]); /* around it only: the whole screen would be thousands of rays */
    let best = null;
    for (let y = on.y - 48; y <= on.y + 24; y += 12) for (let x = on.x - 48; x <= on.x + 48; x += 12) {
      const f = view3dBuildingAt(x, y), b = f && f.bbox;
      if (!b || f.properties.render_height <= 5) continue;
      const off = Math.hypot((b[0] + b[2]) / 2 - lon, (b[1] + b[3]) / 2 - lat);
      if (!best || off < best.off) best = { off, at: [r.left + x, r.top + y] };
    }
    return best && best.at;
  }));
/* The Cadastre: the pointer, on the Casa de Correos */
const cadastreReady = () => { const b = view3d.buildings; return b.want.length && !b.jobs.size && !view3dBuildingsPending(b).length && !b.failed.size; };
const cadastreShot = (out, colour) => buildingsShot(out, "catastro", cadastreReady,
  () => {
    const box = view3d.gl.getContainer(), r = box.getBoundingClientRect();
    for (let y = 60; y < box.clientHeight; y += 8) for (let x = 20; x < box.clientWidth; x += 8) {
      const f = view3dBuildingAt(x, y);
      if (f && f.id.startsWith("0444101VK4704C") && f.properties.floors > 3) return [r.left + x + 60, r.top + y + 16];
    }
    return null;
  }, { colour });
scenario("vista-3d-edificios-catastro.png", "7.19", out => cadastreShot(out, null));
scenario("vista-3d-edificios-uso.png", "7.19", out => cadastreShot(out, "use"));
scenario("vista-3d-edificios-antiguedad.png", "7.19", out => cadastreShot(out, "age"));
/* The roofs: no pointer, its label would cover some */
scenario("vista-3d-edificios-tejados.png", "7.19", out => buildingsShot(out, "catastro", cadastreReady, null, { roofs: true }));

/* ===== 7.20 Radar coverage (PREDICT .scr) ===== */
/* The real file of the reference case (Sesolles); the properties dialog and the two panels over its coverage at FL125 */
scenario("cobertura-radar.png", "7.20", async out => {
  const { ctx, page } = await openApp({ viewport: { width: 1800, height: 1100 } });
  const b64 = fs.readFileSync(path.join(ROOT, "tests", "fixtures", "sesolles_EGM96_k.scr.gz")).toString("base64");
  await page.evaluate(async b => {
    const bytes = Uint8Array.from(atob(b), c => c.charCodeAt(0));
    const blob = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).blob();
    await handleDroppedFiles([new File([blob], "sesolles_EGM96_k.scr")]);
  }, b64);
  await page.click(".nav-msg-ok").catch(() => {});
  await page.waitForFunction(() => { const li = [...document.querySelectorAll("#tree li")].find(x => /^Cobertura/.test(x._name)); return li && nodeLayer(li).getLayers().length > 0; });
  await page.evaluate(() => {
    const li = [...document.querySelectorAll("#tree li")].find(x => /^Cobertura/.test(x._name));
    map.fitBounds(nodeLayer(li).getBounds(), { animate: false, padding: [30, 30] });
    /* the steps mode: nested coverages from FL100 to FL250 every 50 */
    Object.assign(li._screening, { flSteps: true, fl: 25, flEnd: 100, flStep: 25, dist: 150 * 1852, az: 45 });
    nodeLayer(li).update();
    openStyleDialog(li);
    openScreeningAzimuth(li);
    openScreeningRadial(li);
    showStyleTab("screening");
    const rad = document.getElementById("scr-rad-dialog");
    rad.style.right = "auto"; rad.style.left = "430px"; rad.style.bottom = "20px";
    const az = document.getElementById("scr-az-dialog");
    az.style.bottom = "20px"; az.style.right = "20px";
  });
  await page.waitForFunction(() => document.querySelector("#scr-az-chart svg") && document.querySelector("#scr-rad-chart svg"));
  await settle(page);
  await fullShot(page, out);
  /* the Styles tab, with «Solo contorno»: the fill controls go grey */
  await page.evaluate(() => {
    document.getElementById("scr-az-close").click(); document.getElementById("scr-rad-close").click();
    showStyleTab("styles");
    const m = document.getElementById("ss-mode"); m.value = "stroke"; m.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle(page);
  await dialog(page, path.join(IMG, "cobertura-radar-estilo.png"), "style-dialog");
  /* the sensor as a table in the attributes tab */
  await page.evaluate(() => { document.getElementById("style-tab-btn-attrs").click(); });
  await page.waitForFunction(() => document.querySelectorAll("#style-attrs-body table.props tr").length >= 8);
  await dialog(page, path.join(IMG, "cobertura-radar-atributos.png"), "style-dialog");
  await ctx.close();
}, ["cobertura-radar-estilo.png", "cobertura-radar-atributos.png"]);

/* ===== 7.21 Tracks in time ===== */
scenario("track-tiempo.png", "7.21", async out => {
  const { ctx, page } = await openApp();
  const t0 = Date.parse("2026-09-12T07:00:00Z");
  /* A point every 10 s along a path that winds */
  const trk = (name, from, n, at) => `<trk><name>${name}</name><trkseg>` + Array.from({ length: n }, (_, i) => {
    const [lat, lng] = at(i / n);
    return `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"><time>${new Date(t0 + (from + i * 10) * 1000).toISOString()}</time></trkpt>`;
  }).join("") + "</trkseg></trk>";
  await drop(page, "salida-pedriza.gpx", `<?xml version="1.0"?><gpx version="1.1" creator="KITE" xmlns="http://www.topografix.com/GPX/1/1">`
    + trk("Ana", 0, 540, u => [40.742 + 0.026 * u + 0.004 * Math.sin(u * 9), -3.905 + 0.036 * u + 0.002 * Math.sin(u * 21)])
    + trk("Luis", 900, 540, u => [40.772 - 0.022 * u + 0.003 * Math.sin(u * 12), -3.912 + 0.040 * u]) + "</gpx>");
  await page.click(".nav-msg-ok").catch(() => {});
  await page.evaluate(async () => {
    const rows = () => [...document.querySelectorAll("#tree li")];
    await ensureMaterialized(rows().find(x => x._name === "salida-pedriza.gpx"));
    const [ana, luis] = ["Ana", "Luis"].map(n => rows().find(x => x._name === n));
    nodeLayer(luis).setStyle({ color: "#b5179e" });
    selectNode(ana, true); selectNode(luis, true);
    await toggleTrackTime(ana);
    for (const [id, v, type] of [["time-speed", 60, "change"], ["time-trail", 1800, "change"], ["time-slider", 560, "input"]]) {
      const el = document.getElementById(id);
      el.value = v; el.dispatchEvent(new Event(type));
    }
  });
  await view(page, [40.757, -3.889], 14);
  await settle(page);
  await expandNode(page, "salida-pedriza.gpx");
  const row = await rowRect(page, "Ana");
  await page.mouse.move(row.x + 90, row.y + row.height / 2);
  await fullShot(page, out);
  await page.evaluate(() => { closeTrackTime(); openPointsDialog([...document.querySelectorAll("#tree li")].find(x => x._name === "Ana")); });
  await dialog(page, path.join(IMG, "track-puntos-hora.png"), "points-dialog");
  await ctx.close();
}, ["track-puntos-hora.png"]);

scenario("poner-horas.png", "7.21", async out => {
  const { ctx, page } = await openApp({ timezoneId: "Europe/Madrid" });
  await drop(page, "travesia.kml", `<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Travesía</name><LineString><coordinates>-3.905,40.742 -3.893,40.751 -3.888,40.760 -3.869,40.768</coordinates></LineString></Placemark></kml>`);
  await page.evaluate(async () => {
    const rows = () => [...document.querySelectorAll("#tree li")];
    for (const li of rows()) await ensureMaterialized(li);
    setMeasureUnit("km");
    openHoursDialog(rows().find(x => trackLineOf(x)));
    for (const [id, v] of [["th-start", "2026-09-12T09:00:00"], ["th-speed", "4"]]) {
      const el = document.getElementById(id);
      el.value = v; el.dispatchEvent(new Event("input"));
    }
    document.getElementById("th-speed").focus();
  });
  /* Without `stamps`: these dates come from the ones typed above, and have to add up */
  await page.locator("#hours-dialog .dlg-box").screenshot({ path: out });
  await ctx.close();
});

/* ===== Lanzador ===== */
const wanted = SCENARIOS.filter(s => !ONLY.length || ONLY.includes(s.file.replace(/\.png$/, "")));
if (args.includes("--lista")) {
  for (const s of SCENARIOS) console.log(`${s.file.padEnd(34)} apartado ${s.section}${s.extra.length ? "  (+ " + s.extra.join(", ") + ")" : ""}`);
  await browser.close(); server.close(); server2.close(); process.exit(0);
}
if (ONLY.length && wanted.length !== ONLY.length) {
  const known = SCENARIOS.map(s => s.file.replace(/\.png$/, ""));
  console.error("Escenario desconocido: " + ONLY.filter(n => !known.includes(n)).join(", ") + "\nLos hay: " + known.join(", "));
  await browser.close(); server.close(); server2.close(); process.exit(1);
}

fs.mkdirSync(IMG, { recursive: true });
let failed = 0;
for (const s of wanted) {
  const t0 = Date.now();
  try {
    await s.run(path.join(IMG, s.file));
    console.log(`✓ ${s.file} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.error(`✗ ${s.file}: ${e.message.split("\n")[0]}`);
  }
}
await browser.close();
server.close();
server2.close();

/* ---------------- Manifiesto ---------------- */
/* Cada imagen lleva la versión y el build con que se generó: una pasada
   parcial (`npm run capturas perfil-ruta`) no puede dar por buenas las que
   no tocó.                                                              */
const sha = f => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const old = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : { images: {} };
const build = /const BUILD = "(\d+)"/.exec(fs.readFileSync(path.join(ROOT, "src", "js", "10-map.js"), "utf8"))?.[1] || null;
const regenerated = new Set(wanted.flatMap(s => [s.file, ...s.extra]));
const sectionOf = Object.fromEntries(SCENARIOS.flatMap(s => [s.file, ...s.extra].map(f => [f, s.section])));
const images = {};
for (const f of fs.readdirSync(IMG).filter(n => n.endsWith(".png")).sort()) {
  const prev = old.images?.[f] || {};
  const fresh = regenerated.has(f);
  images[f] = {
    sha256: sha(path.join(IMG, f)),
    section: sectionOf[f] || prev.section || null,
    version: fresh ? PKG.version : prev.version || null,
    build: fresh ? build : prev.build || null
  };
  if (EXTERNAL[f]) images[f].externa = EXTERNAL[f];
}
fs.writeFileSync(MANIFEST, JSON.stringify({
  generado: NOW.toISOString().slice(0, 10), fondo: NO_BG ? "liso (--sin-fondo)" : "OpenStreetMap", images
}, null, 2) + "\n");
console.log(failed ? `\n${failed} escenario(s) con error.` : `\n${wanted.length} captura(s) en docs/img/ y manifiesto al día.`);
process.exit(failed ? 1 : 0);
