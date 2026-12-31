/* ---------- Registro de avisos ----------
   Ventana al `msgLog` de la sesión (ver navMessage). Existe porque un
   aviso transitorio se va a los MSG_TIMEOUT y antes no quedaba rastro
   de él.                                                              */
const logDialog = document.getElementById("log-dialog");
const logBox = logDialog.querySelector(".dlg-box");

/* Se busca el botón por id en cada llamada, no con una constante de
   módulo: navMessage llama aquí y hay un aviso a nivel de módulo en un
   archivo ANTERIOR (el de aceleración por hardware), cuando una `const`
   de este archivo estaría todavía en su zona muerta temporal.        */
function refreshLogButton() {
  const btn = document.getElementById("log-btn");
  if (!btn) return;
  btn.classList.toggle("unseen", msgLogUnseen > 0);
  btn.title = msgLogUnseen
    ? tr("Registro de avisos ({n} sin ver)", { n: msgLogUnseen })
    : tr("Registro de avisos");
}

function renderLog() {
  const list = document.getElementById("log-list");
  list.textContent = "";
  if (!msgLog.length) {
    const p = document.createElement("p");
    p.className = "log-empty";
    p.textContent = tr("No hay avisos en esta sesión.");
    list.appendChild(p);
    return;
  }
  /* Orden cronológico, lo más reciente al final: se lee como un fichero
     de log, y como el propio panel, donde los avisos nuevos se añaden
     debajo de los anteriores.                                         */
  for (const e of msgLog) {
    const row = document.createElement("div");
    row.className = `log-row ${e.tone}`;
    const time = document.createElement("time");
    time.className = "log-time";
    time.textContent = msgStamp(e.first);
    const mark = document.createElement("span");
    mark.className = "log-mark";
    if (e.sticky) { mark.textContent = "!"; mark.title = tr("Exigía confirmación"); }
    const text = document.createElement("span");
    text.className = "log-text";
    text.textContent = e.text;
    if (e.count > 1) {
      const rep = document.createElement("span");
      rep.className = "log-rep";
      rep.textContent = " " + tr("×{count}, última {last}", { count: e.count, last: msgStamp(e.last) });
      text.appendChild(rep);
    }
    row.append(time, mark, text);
    list.appendChild(row);
  }
}

function toggleLog() {
  if (!logDialog.hidden) { logDialog.hidden = true; releaseFocus(); return; }
  renderLog();
  msgLogUnseen = 0;
  refreshLogButton();
  logDialog.hidden = false;
  fitInViewport(logBox);
  focusDialog(logBox);
  /* Con lo más reciente abajo, hay que bajar el scroll o habría que
     desplazarse a mano justo a lo que se viene a consultar.          */
  const list = document.getElementById("log-list");
  list.scrollTop = list.scrollHeight;
}
document.getElementById("log-btn").addEventListener("click", toggleLog);
document.getElementById("log-close").addEventListener("click", toggleLog);
document.getElementById("log-clear").addEventListener("click", () => {
  msgLog.length = 0;
  msgLogUnseen = 0;
  refreshLogButton();
  renderLog();
});
document.getElementById("log-copy").addEventListener("click", () => {
  const txt = logText();
  if (!txt) { navMessage(tr("El registro está vacío."), { tone: "info" }); return; }
  navigator.clipboard.writeText(txt)
    .then(() => navMessage(tr("Registro copiado al portapapeles."), { tone: "info" }))
    .catch(() => navMessage(tr("No se pudo copiar al portapapeles.")));
});

/* ---------- Añadir contenido desde una dirección (URL) ----------
   Dos pasos, y son dos a propósito: lo que llega de una dirección
   arbitraria puede ser cualquier cosa —una página de error, un HTML, un
   formato que no entendemos—, así que primero se descarga y se dice QUÉ
   ha llegado, y solo entonces el usuario decide meterlo en el árbol. Es
   la misma edición diferida del resto de diálogos: hasta «Añadir al
   árbol» no se toca nada.

   Lo descargado se envuelve en un `File` y se entrega a
   handleDroppedFiles, así que no se duplica ni una línea del camino de
   importación: mismos formatos, mismos diálogos (etiquetas HTML,
   propiedad-nombre, duplicados), mismo informe y mismo guardado.

   VA AQUÍ, por encima del registro de diálogos del final del archivo:
   `urlBox` se usa en ese bucle, que corre al EVALUAR el archivo, y
   declararlo por debajo reventaría al cargar por zona muerta temporal
   —el mismo tropiezo que ya costó una tarde con `descBody`—.        */

const urlDialog = document.getElementById("url-dialog");
const urlBox = urlDialog.querySelector(".dlg-box");
const urlInput = document.getElementById("url-input");
const urlStatus = document.getElementById("url-status");
const urlFetchBtn = document.getElementById("url-fetch");
const urlAddBtn = document.getElementById("url-add");

let urlAbort = null;   /* descarga en vuelo, para poder cancelarla     */
let urlSeq = 0;        /* descarta respuestas superadas, como placeSeq */
let urlReady = null;   /* el borrador: { file, kind, size } —o, de un servicio
                          ArcGIS, { arcgis: { cat, base }, kind, size }— o null */

/* Un único punto que mueve TODOS los controles: nadie toca `disabled`
   ni `hidden` por su cuenta, que es como se acaba con un botón activo
   en un estado que no lo admite.                                     */
function setUrlState(state, text = "", bad = false) {
  const descargando = state === "descargando";
  urlInput.disabled = descargando;
  /* Durante la descarga el botón primario CAMBIA DE PAPEL en vez de
     deshabilitarse: esperar a que venza el tope de 20 s no es una
     salida aceptable para quien acaba de pegar una dirección enorme. */
  urlFetchBtn.textContent = descargando ? tr("Cancelar descarga") : tr("Descargar");
  urlFetchBtn.dataset.mode = descargando ? "cancel" : "fetch";
  /* Con el resultado ya en la mano, volver a descargar la MISMA
     dirección no hace nada que no esté hecho: quedan las dos salidas
     que sí significan algo, añadirlo o cerrar. Y no es un callejón:
     tocar la dirección invalida ese resultado y devuelve el diálogo al
     estado inicial, con «Descargar» otra vez activo.                 */
  urlFetchBtn.disabled = state === "listo";
  urlAddBtn.hidden = state !== "listo";
  urlStatus.hidden = !text;
  urlStatus.textContent = text;
  urlStatus.classList.toggle("sh-bad", bad);
}

/* Aborta lo que haya en vuelo. `motivo` viaja al `catch` para poder
   distinguir el tope de tiempo de una cancelación del usuario.       */
function abortUrlFetch(motivo) {
  urlSeq++;
  if (urlAbort) { urlAbort.abort(motivo); urlAbort = null; }
}

function closeUrlDialog() {
  /* Cerrar aborta: una descarga cuyo resultado ya no tiene dónde
     mostrarse solo ocupa conexión.                                   */
  abortUrlFetch("cerrado");
  urlReady = null;
  urlDialog.hidden = true;
  releaseFocus();
}

function openUrlDialog() {
  urlReady = null;
  setUrlState("inicial");
  urlDialog.hidden = false;
  fitInViewport(urlBox);
  focusDialog(urlBox);
  urlInput.focus();
  /* Seleccionado, no borrado: lo normal al reabrir es corregir una
     errata de la dirección anterior.                                 */
  urlInput.select();
}

/* La descarga. Devuelve los bytes o lanza con un mensaje ya redactado.

   La petición es deliberadamente SIMPLE: sin cabeceras propias y sin
   credenciales. Cualquier cabecera no simple obliga al navegador a un
   preflight OPTIONS que la mayoría de los alojamientos estáticos no
   contesta, y convertiría en fallo lo que ahora funciona; y las cookies
   del usuario no tienen nada que hacer en una descarga hacia un tercero.
   Es justo el cambio «inocente» que alguien haría más adelante.      */
async function fetchRemoteFile(url, signal, onBytes, max = CFG.URL_MAX_BYTES) {
  const resp = await fetch(url, { signal, credentials: "omit", redirect: "follow" });
  if (!resp.ok) throw new Error(tr("No se pudo descargar: {why}.", { why: describeHttp(resp.status) }));

  /* Lo que el servidor DICE que ocupa, antes de traerse nada: es la
     comprobación barata y evita empezar una descarga condenada.      */
  const declarado = Number(resp.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > max) {
    throw new Error(tr("El archivo ocupa {size} y supera el tope de {max}.",
      { size: fmtBytes(declarado), max: fmtBytes(max) }));
  }

  /* Y lo que ocupa DE VERDAD, mientras llega: content-length puede
     faltar (respuesta troceada) o mentir. Leer por trozos es además lo
     que hace que cancelar surta efecto en el acto y lo que permite ir
     diciendo cuánto lleva descargado.                                */
  if (!resp.body || !resp.body.getReader) {
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > max) {
      throw new Error(tr("La descarga ocupa {size} y supera el tope de {max}.",
        { size: fmtBytes(buf.byteLength), max: fmtBytes(max) }));
    }
    return new Uint8Array(buf);
  }
  const reader = resp.body.getReader();
  const trozos = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      reader.cancel();
      throw new Error(tr("La descarga ya supera el tope de {max} y se ha interrumpido.",
        { max: fmtBytes(max) }));
    }
    trozos.push(value);
    if (onBytes) onBytes(total);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const t of trozos) { out.set(t, pos); pos += t.length; }
  return out;
}

/* Paso 1: descargar y reconocer. No toca el árbol. */
async function runUrlFetch() {
  /* Se quitan TODOS los blancos, no solo los de los extremos: una
     dirección no puede llevarlos, y copiarla de un correo o de un PDF
     arrastra saltos de línea con una facilidad pasmosa. Antes eso daba
     un «no parece una dirección válida» que el usuario no entendía,
     porque lo que él veía pegado estaba bien.                        */
  const url = urlInput.value.replace(/\s+/g, "");
  if (!url) { setUrlState("error", tr("Escriba la dirección del archivo que quiere descargar."), true); return; }
  let parsed;
  try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    setUrlState("error", tr("«{url}» no parece una dirección válida. Debe empezar por http:// o https://.", { url }), true);
    return;
  }
  /* La CSP admite https: y nada más. Sin este aviso, el rechazo llega
     como el mismo TypeError sin detalle que un fallo de CORS y el
     usuario se pondría a buscar por donde no es.                     */
  if (parsed.protocol === "http:" && location.protocol === "https:") {
    setUrlState("error", tr("La dirección usa http://. Desde una página servida por https "
      + "solo se pueden descargar direcciones https://."), true);
    return;
  }

  /* Un servicio ArcGIS (…/MapServer) no es un archivo: se lee su catálogo
     (`?f=json`) y pasa a ser un nodo con una fila por capa. */
  const svc = arcgisServiceBase(url);
  if (svc && svc.error) {
    setUrlState("error", svc.error === "https"
      ? tr("La dirección de un servicio de mapas debe empezar por https://.")
      : tr("La dirección lleva usuario y contraseña, que no se admiten."), true);
    return;
  }
  abortUrlFetch("reemplazada");
  urlReady = null;
  const seq = ++urlSeq;
  const ctrl = urlAbort = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), CFG.URL_TIMEOUT);
  setUrlState("descargando", tr("Descargando…"));
  try {
    const bytes = await fetchRemoteFile(svc ? svc.base + "?f=json" : url, ctrl.signal,
      n => { if (seq === urlSeq) setUrlState("descargando", tr("Descargando… {size}", { size: fmtBytes(n) })); },
      svc ? ARCGIS_JSON_MAX : CFG.URL_MAX_BYTES);
    if (seq !== urlSeq) return; /* superada o cancelada: no pinta nada */
    if (!bytes.length) { setUrlState("error", tr("La descarga ha llegado vacía (0 bytes)."), true); return; }
    if (svc) {
      let cat;
      try { cat = parseArcgisCatalog(JSON.parse(new TextDecoder("utf-8").decode(bytes))); }
      catch { cat = { error: tr("la respuesta no es la de un servicio de mapas ArcGIS") }; }
      if (cat.error) { setUrlState("error", tr("El servicio no se puede usar: {why}.", { why: cat.error }), true); return; }
      urlReady = { arcgis: { cat, base: svc.base }, kind: "arcgis", size: bytes.length };
      setUrlState("listo", tr("Servicio de mapas ArcGIS «{name}»: {n} capa(s), {data} con datos que se pueden traer. "
        + "Pulse «Añadir al árbol» para insertarlo.", { name: arcgisServiceName(svc.base), n: cat.count, data: cat.dataCount }));
      urlAddBtn.focus();
      return;
    }

    /* Los bytes primero (un zip no se decodifica), el texto después */
    let texto = "";
    try { texto = new TextDecoder("utf-8").decode(bytes); } catch { texto = ""; }
    const kind = sniffContentKind(bytes, texto);
    if (kind === "html") {
      setUrlState("error", tr("Lo descargado es una página web (HTML), no un archivo de datos. "
        + "Compruebe que la dirección apunta al archivo en crudo (en GitHub, el enlace «Raw»)."), true);
      return;
    }
    if (!kind) {
      setUrlState("error", tr("No se reconoce el contenido descargado ({size}). Formatos admitidos: {formats}.",
        { size: fmtBytes(bytes.length), formats: IMPORT_FORMATS }), true);
      return;
    }
    const name = downloadFileName(url, kind);
    urlReady = { file: new File([bytes], name), kind, size: bytes.length };
    setUrlState("listo", tr("«{name}» — {kind}, {size}. Pulse «Añadir al árbol» para insertarlo en una carpeta nueva.",
      { name, kind: URL_KIND_LABEL[kind], size: fmtBytes(bytes.length) }));
    urlAddBtn.focus();
  } catch (err) {
    if (seq !== urlSeq) return;
    /* Cancelar NO es un fallo: no se pinta en rojo ni se registra. El
       tope de tiempo sí, y llega por el mismo camino, así que se
       distinguen por el motivo del abort.                            */
    if (err.name === "AbortError") {
      if (ctrl.signal.reason === "timeout") {
        setUrlState("error", tr("El servidor ha tardado más de {seconds} s en responder.", { seconds: CFG.URL_TIMEOUT / 1000 }), true);
      } else {
        setUrlState("inicial", tr("Descarga cancelada."));
      }
      return;
    }
    /* Un fallo de red llega como TypeError SIN ningún detalle: el
       navegador no le cuenta a la página por qué. Con diferencia, la
       causa más frecuente es que el servidor no mande cabeceras CORS,
       así que el mensaje lo dice y ofrece la salida que siempre
       funciona en vez de dejar al usuario mirando «Failed to fetch». */
    const msg = svc && err instanceof TypeError
      ? (isOffline() ? tr("No hay conexión a la red: no se puede consultar el servicio ahora.")
        : tr("No se ha podido conectar con el servicio. Lo más probable es que no autorice consultas "
          + "desde otra página (CORS); el navegador no da más detalle. También puede ser que la "
          + "dirección no exista o que no haya conexión."))
      : err instanceof TypeError && isOffline()
      ? tr("No hay conexión a la red: no se puede descargar ahora. Si tiene el archivo en el "
        + "equipo, arrástrelo al recuadro.")
      : err instanceof TypeError
      ? tr("No se ha podido conectar. Lo más probable es que el servidor no autorice la "
        + "descarga desde otra página (CORS); el navegador no da más detalle. También "
        + "puede ser que la dirección no exista o que no haya conexión. Si puede abrir "
        + "el archivo en el navegador, descárguelo y arrástrelo al recuadro.")
      : err.message;
    setUrlState("error", msg, true);
    navMessage(tr("No se pudo descargar «{url}»: {msg}", { url, msg }));
  } finally {
    clearTimeout(timer);
    if (urlAbort === ctrl) urlAbort = null;
  }
}

document.getElementById("url-btn").addEventListener("click", openUrlDialog);
document.getElementById("url-close").addEventListener("click", closeUrlDialog);
urlFetchBtn.addEventListener("click", () => {
  /* El mismo botón hace las dos cosas según el estado: descargar, o
     cancelar lo que esté descargando.                                */
  if (urlFetchBtn.dataset.mode === "cancel") {
    abortUrlFetch("cancelada");
    setUrlState("inicial", tr("Descarga cancelada."));
    urlInput.focus();
    return;
  }
  runUrlFetch();
});
/* Todo lo descargado cuelga de UNA sección «Descargas», como «Lugares»,
   «Marcadores», «Polígonos» o «Elevaciones»: se localiza por nombre con
   ensureNamedSection, así que se reutiliza entre descargas y sobrevive a
   la restauración sin enganche especial.

   Y dentro, cada descarga en su propia «Descarga N», numerada con el
   mismo nextNumberedName que las formas dibujadas, las mediciones y los
   pines: deduce el número de los nombres que ya hay en el árbol
   —pendientes incluidos—, así que sobrevive a una recarga y manda el
   máximo, no la cuenta. Es exactamente la forma de «Elevaciones» con sus
   «Elevación N» dentro.

   La carpeta hace falta: sin ella el resultado depende del formato —un
   GeoJSON crea su envoltorio y un KML vuelca su jerarquía tal cual—, de
   modo que dos descargas se mezclarían dentro de la sección sin saberse
   cuál trajo qué.

   Lo comparten el botón «Añadir al árbol» de este diálogo y «Traer como
   datos» de una capa de un servicio ArcGIS (66-arcgis.js).            */
async function importIntoNewDownload(file, undoLabel, after = null) {
  pushUndo(undoLabel);
  const seccion = ensureNamedSection(tr("Descargas"));
  const carpeta = await createFolderNode(seccion.parentElement,
    nextNumberedName(tr("Descarga")));
  await handleDroppedFiles([file], null, nodeUl(carpeta));
  /* `after(carpeta)`: lo que quiera hacer quien llama con lo recién importado */
  if (after) await after(carpeta);
  /* El conjunto de hijos de la carpeta nueva ha cambiado: su casilla
     tiene que recalcularse, como en cualquier importación dentro de
     una carpeta.                                                     */
  refreshAncestorChecks(carpeta);
  scheduleSave();
}
urlAddBtn.addEventListener("click", async () => {
  if (!urlReady) return;
  if (urlReady.arcgis) {
    const { cat, base } = urlReady.arcgis;
    closeUrlDialog();
    try { await addArcgisServiceNode(cat, base); }
    catch (err) { navMessage(tr("No se pudo añadir el servicio: {message}", { message: err.message })); }
    return;
  }
  const { file } = urlReady;
  /* Se cierra ANTES de importar: la importación abre sus propios
     modales (etiquetas HTML, propiedad-nombre, duplicados) y no deben
     apilarse sobre este. Del resumen, el progreso y el guardado se
     encarga ya handleDroppedFiles, como con cualquier archivo.       */
  closeUrlDialog();
  await importIntoNewDownload(file, tr("añadir desde una dirección"));
});
/* Editar la dirección invalida una descarga ya lista: si no, se podría
   descargar A, escribir B y pulsar «Añadir» insertando A.           */
urlInput.addEventListener("input", () => {
  if (urlReady) { urlReady = null; setUrlState("inicial"); }
});
urlInput.addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  /* Enter dispara la acción primaria VISIBLE */
  if (!urlAddBtn.hidden) urlAddBtn.click(); else urlFetchBtn.click();
});

/* ---------- Diálogo de la credencial de Copernicus ----------
   Edición diferida como el resto: se escribe en la caja y solo
   «Aceptar» la guarda y rearma la capa.                              */
const shDialog = document.getElementById("sh-creds");
const shBox = shDialog.querySelector(".dlg-box");
const shInput = document.getElementById("sh-instance");
const shErrorEl = document.getElementById("sh-error");

function closeShCredsDialog() {
  shDialog.hidden = true;
  releaseFocus();
}
function openShCredsDialog() {
  shInput.value = shInstanceId || "";
  shErrorEl.hidden = true;
  shDialog.hidden = false;
  fitInViewport(shBox);
  focusDialog(shBox);
  shInput.focus();
  shInput.select();
}
document.getElementById("sh-cancel").addEventListener("click", closeShCredsDialog);
document.getElementById("sh-clear").addEventListener("click", () => {
  /* Borrar actúa sobre el campo, no sobre el diálogo: cerrarlo obligaría
     a reabrirlo para escribir otra credencial, que es justo lo que se
     suele querer hacer después.                                        */
  setInstanceId(null);
  shInput.value = "";
  shErrorEl.hidden = true;
  shInput.focus();
  navMessage(tr("Credencial de Copernicus borrada."), { tone: "info" });
});
document.getElementById("sh-accept").addEventListener("click", () => {
  const txt = shInput.value.trim();
  if (!validInstanceId(txt)) {
    /* No cerrar con un valor inválido: mismo criterio que las
       coordenadas del diálogo de estilos.                            */
    shErrorEl.textContent = tr("El instance ID debe ser un UUID como "
      + "12345678-90ab-cdef-1234-567890abcdef.");
    shErrorEl.hidden = false;
    shInput.focus();
    return;
  }
  setInstanceId(txt);
  closeShCredsDialog();
});

/* ---------- User base layer dialog: add (＋) or edit (⚙) ----------
   One dialog for both types. Adding, the user picks the type and the help
   below the address is that type's; editing, the type is fixed (another
   type is another layer) and name and address come filled in. Deferred
   like the Copernicus credential just above: only «Aceptar» saves, and it
   does not close with an address that cannot be used.                  */
const userBaseDialog = $id("user-base");
const userBaseBox = userBaseDialog.querySelector(".dlg-box");
const userBaseNameInput = $id("user-base-name");
const userBaseUrlInput = $id("user-base-url");
const userBaseTmsInput = $id("user-base-tms");
const userBaseErrorEl = $id("user-base-error");
const userBaseTypeInputs = [...userBaseBox.querySelectorAll('input[name="user-base-type"]')];
let userBaseEditing = null; /* id of the layer being edited, or null when adding */

function userBaseType() {
  const on = userBaseTypeInputs.find(i => i.checked);
  return on ? on.value : "tiles";
}
/* What depends on the type: its help paragraphs and the row-order box
   (`data-ub-type`), and the example address. The examples are fictitious
   hosts (security study, Annex A).                                      */
function showUserBaseType(type) {
  for (const el of userBaseBox.querySelectorAll("[data-ub-type]")) el.hidden = el.dataset.ubType !== type;
  userBaseUrlInput.placeholder = type === "wms" ? "https://mi-servidor.ejemplo.org/wms"
    : "https://mi-cache.ejemplo.org/tiles/";
  userBaseErrorEl.hidden = true;
}
for (const input of userBaseTypeInputs) input.addEventListener("change", () => showUserBaseType(userBaseType()));

function openUserBaseDialog(id) {
  const st = id ? baseState.get(id) : null;
  const rec = st && st.def.user;
  userBaseEditing = rec ? rec.id : null;
  $id("user-base-title").textContent = rec ? tr("Modificar capa base") : tr("Nueva capa base");
  for (const input of userBaseTypeInputs) {
    input.checked = input.value === (rec ? rec.type : "tiles");
    input.disabled = !!rec;
  }
  userBaseNameInput.value = rec ? rec.name : "";
  userBaseUrlInput.value = rec ? rec.url : "";
  userBaseTmsInput.checked = !!(rec && rec.tms);
  $id("user-base-accept").textContent = rec ? tr("Aceptar") : tr("Añadir");
  showUserBaseType(userBaseType());
  userBaseDialog.hidden = false;
  fitInViewport(userBaseBox);
  focusDialog(userBaseBox);
  (rec ? userBaseNameInput : userBaseUrlInput).focus();
}
function closeUserBaseDialog() {
  userBaseDialog.hidden = true;
  userBaseEditing = null;
  releaseFocus();
}
$id("user-base-cancel").addEventListener("click", closeUserBaseDialog);
$id("user-base-accept").addEventListener("click", () => {
  const type = userBaseType();
  const problem = userBaseUrlProblem(type, userBaseUrlInput.value);
  if (problem) {
    userBaseErrorEl.textContent = problem;
    userBaseErrorEl.hidden = false;
    userBaseUrlInput.focus();
    return;
  }
  const input = { type, name: userBaseNameInput.value, url: userBaseUrlInput.value, tms: userBaseTmsInput.checked };
  const editing = userBaseEditing;
  closeUserBaseDialog();
  if (editing) updateUserBase(editing, input);
  else createUserBase(input);
});
/* Enter in a field accepts, as in the other short dialogs */
for (const input of [userBaseNameInput, userBaseUrlInput]) {
  input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $id("user-base-accept").click(); } });
}

/* ---------- Deleting a user base layer asks first ----------
   Base maps have no undo (they are not in the tree), so a slip would lose
   the address for good.                                                */
const userBaseDeleteDialog = $id("user-base-delete");
const userBaseDeleteBox = userBaseDeleteDialog.querySelector(".dlg-box");
let userBaseDeleting = null;

function openUserBaseDeleteConfirm(id) {
  const st = baseState.get(id);
  if (!st || !st.def.user) return;
  userBaseDeleting = id;
  /* textContent: the name is the user's */
  $id("user-base-delete-text").textContent = tr("Se eliminará la capa base «{name}» y se olvidará su dirección. No se puede deshacer.",
    { name: st.def.name });
  userBaseDeleteDialog.hidden = false;
  fitInViewport(userBaseDeleteBox);
  focusDialog(userBaseDeleteBox);
}
function closeUserBaseDeleteConfirm() {
  userBaseDeleteDialog.hidden = true;
  userBaseDeleting = null;
  releaseFocus();
}
$id("user-base-delete-cancel").addEventListener("click", closeUserBaseDeleteConfirm);
$id("user-base-delete-accept").addEventListener("click", () => {
  const id = userBaseDeleting;
  closeUserBaseDeleteConfirm();
  if (id) removeUserBase(id);
});

const descDialog = document.getElementById("desc-dialog");
const descBox = descDialog.querySelector(".dlg-box");
const descTitle = document.getElementById("desc-title");
const descBody = document.getElementById("desc-body");
const descEditBtn = document.getElementById("desc-edit");
let descLayer = null; /* capa cuya ficha se muestra ahora */
const descPinBtn = document.getElementById("desc-pin");
const descStack = document.getElementById("desc-stack");
const descStackLabel = document.getElementById("desc-stack-label");
const descStackList = document.getElementById("desc-stack-list");
/* A card opened by hovering stays while the pointer is ON it (to read it, to
   reach its link or a tab, or because it opened over the layer) and acts soon
   after the pointer leaves it; see scheduleLayerInfoHide. A tab chosen with a
   click stays chosen when the pointer leaves the card. */
descBox.addEventListener("mouseenter", () => { cancelLayerInfoHide(); pauseInfoStack(true); });
descBox.addEventListener("mouseleave", () => {
  pauseInfoStack(false);
  scheduleLayerInfoHide();
});
function infoSelectionInCard() {
  const sel = document.getSelection();
  return !!sel && !sel.isCollapsed && descBox.contains(sel.anchorNode);
}
/* The deferred close waited for a selection in the card (infoHideHeld, set in
   scheduleLayerInfoHide): once it is gone, with the pointer away, it goes on. */
document.addEventListener("selectionchange", () => {
  if (!infoHideHeld || infoSelectionInCard()) return;
  infoHideHeld = false;
  if (descDialog.hidden || descBox.matches(":hover")) return;
  scheduleLayerInfoHide();
});
/* From the read-only card to editing the same layer: hides the card and opens
   the properties dialog (Styles tab). The stack is kept: the user is moving on
   to edit, not done with the cards. */
function editFromInfoCard(li) {
  hideLayerInfo({ dismiss: true, clear: false });
  if (li) openStyleDialog(li);
}
descEditBtn.addEventListener("click", () => editFromInfoCard(descLayer));
/* A mouse click on a tab or on the header pin must not move the focus into
   the card: with the focus inside, the deferred close stays the user's call
   (an explicit open), so after one click the card never shrank again when
   the pointer left the layers. The keyboard still reaches them with Tab. */
const keepFocusOnClick = e => e.preventDefault();
descPinBtn.addEventListener("mousedown", keepFocusOnClick);
descPinBtn.addEventListener("click", () => toggleInfoPin(descLayer));

/* ---------- Position and size of the card, kept across reloads ----------
   (storage: INFO_BOX_KEY, 32-geojson.js). Read from the inline styles, which
   only the user sets: makeDialogMovable writes left/top when the title is
   dragged, the resize handle writes width/height. Saved after a drag (the
   pointerup on the title) and after a resize (ResizeObserver; it also fires
   when the content changes the height, so nothing is written unless the
   inline values changed), a moment later so a resize gesture writes once. */
const INFO_BOX_SAVE_MS = 400;
const inlinePx = v => (v ? parseFloat(v) : null);
/* The place the USER chose (a drag of the title, or the saved one restored at
   boot), kept apart from the inline left/top: fitInViewport moves the card
   inside a window smaller than when it was saved, and that forced place must
   not overwrite the chosen one, or a bigger window later would not get it
   back. */
let infoBoxPlace = null; /* { left, top } | null */
const infoBoxGeometry = () => ({
  left: infoBoxPlace ? infoBoxPlace.left : null, top: infoBoxPlace ? infoBoxPlace.top : null,
  width: inlinePx(descBox.style.width), height: inlinePx(descBox.style.height)
});
let infoBoxSaved = null;
let infoBoxSaveTimer = null;
function saveInfoBoxSoon() {
  clearTimeout(infoBoxSaveTimer);
  infoBoxSaveTimer = setTimeout(() => {
    const g = infoBoxGeometry();
    if (JSON.stringify(g) === JSON.stringify(infoBoxSaved)) return;
    infoBoxSaved = g;
    dbSaveInfoBox(g).catch(() => { /* not kept: the next change tries again */ });
  }, INFO_BOX_SAVE_MS);
}
descBox.querySelector("h2").addEventListener("pointerup", () => {
  if (descBox.style.left) infoBoxPlace = { left: inlinePx(descBox.style.left), top: inlinePx(descBox.style.top) };
  saveInfoBoxSoon();
});
/* A size change: the user's resize handle (saved), or the content growing as
   the card follows another layer (nothing to save). Either way the card must
   stay whole inside the window: when only its top is fixed, a taller card
   would hang below the bottom edge. */
new ResizeObserver(() => {
  if (descDialog.hidden) return;
  fitInViewport(descBox);
  if (descBox.style.width || descBox.style.height) saveInfoBoxSoon();
}).observe(descBox);
/* The card back at the user's place and then fitted into the window: when it
   opens and when the browser is resized, so a window that grows again gives
   back the place a smaller one had forced. */
function placeInfoBox() {
  if (infoBoxPlace) {
    descBox.style.left = `${infoBoxPlace.left}px`;
    descBox.style.top = `${infoBoxPlace.top}px`;
  }
  fitInViewport(descBox);
}
/* At boot (99-boot.js): the same inline styles makeDialogMovable and the
   resize handle would have written */
function applyInfoBox(g) {
  infoBoxSaved = g;
  if (g.left !== null) {
    infoBoxPlace = { left: g.left, top: g.top };
    descBox.style.position = "fixed";
    descBox.style.margin = "0";
    descBox.style.left = `${g.left}px`;
    descBox.style.top = `${g.top}px`;
  }
  if (g.width !== null) descBox.style.width = `${g.width}px`;
  if (g.height !== null) descBox.style.height = `${g.height}px`;
}

/* ---------- Tabs of the stack of recent cards (state: 32-geojson.js) ----------
   One line of tabs under the title, scrolling sideways when they do not fit
   (the wheel scrolls it too). The first tab is the live layer (the one under
   the pointer or opened on purpose), the rest the recent cards, newest first,
   a pin glyph on the pinned ones. ONE card at a time, in the body below the
   strip: a CLICK on a tab shows its card there and outlines its layer
   (Enter or Space with the tab focused, ← and → move between tabs). Hovering
   a tab does nothing (decided with the user: switching on hover, even after
   a short rest, changed the card while the pointer travelled to the text or
   to another tab). The chosen card stays when the pointer leaves the card;
   the first tab goes back to the live layer, and a new live layer (the
   pointer resting on another layer, an explicit open) or closing the card
   ends the choice. The strip is above the body and the title never wraps
   (#desc-title), so switching cards never moves a tab under the pointer.
   Replaced an accordion (one row per card, opening under its name) that took
   too much room (decided with the user). A phone has no hover and no room
   for it: no stack there (mobile-view.md). */
function infoStackActive() {
  return !document.documentElement.classList.contains("phone-layout");
}
/* Shows `li`'s card in the body; the live layer's tab just goes back to it */
function peekInfoTab(li) {
  const live = liveInfo && liveInfo.li;
  infoPeek = li === live ? null : li;
  setInfoHalo(infoPeek);
  paintLayerInfo(infoPeek || live || null);
}
function clearInfoPeek() {
  if (!infoPeek && !infoHalo) return;
  infoPeek = null;
  setInfoHalo(null);
  if (!descDialog.hidden) paintLayerInfo(liveInfo ? liveInfo.li : null);
}
/* The wheel scrolls the strip sideways when it overflows */
descStack.addEventListener("wheel", e => {
  if (descStack.scrollWidth <= descStack.clientWidth || !e.deltaY) return;
  e.preventDefault();
  descStack.scrollLeft += e.deltaY;
}, { passive: false });
/* ← and → move the focus between tabs; Enter or Space chooses one (a click) */
descStackList.addEventListener("keydown", e => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const tabs = [...descStackList.querySelectorAll(".info-tab-btn")];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  const next = tabs[Math.min(tabs.length - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1)))];
  next.focus();
});
/* The pin of each tab: a classic pushpin (cap, body, flared base, needle)
   tilted 45° (requested: the upright one did not read as a pin), hollow when
   unpinned and filled when pinned (CSS). The header pin in index.html is the
   same drawing. */
const PIN_ICON_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><g transform="rotate(45 8 8)">'
  + '<path class="pin-head" d="M5.5 1.5h5a.75.75 0 0 1 0 1.5h-.9v3.6l2.4 2.4H4l2.4-2.4V3h-.9a.75.75 0 0 1 0-1.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<path d="M8 9v5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></g></svg>';
/* One element per layer, reused across repaints: re-creating them would replay
   the entry animation of every tab each time one changes. A tab is two
   buttons side by side (a button cannot hold another): the tab itself, whose
   click shows its card, and its small pin, which pins or unpins it (it never
   expires and, on screen, the card stays on it: see infoCardLocked) without
   switching the card. Neither takes the focus on a mouse click. */
const infoTabEls = new WeakMap();
function makeInfoTab(li) {
  const item = document.createElement("li");
  item.className = "info-tab";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "info-tab-btn";
  btn.setAttribute("role", "tab");
  btn.setAttribute("aria-controls", "desc-body");
  const swatch = document.createElement("span");
  swatch.className = "info-tab-swatch";
  const name = document.createElement("span");
  name.className = "info-tab-name";
  btn.append(swatch, name);
  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "info-tab-pin";
  pin.innerHTML = PIN_ICON_SVG;
  item.append(btn, pin);
  btn.addEventListener("mousedown", keepFocusOnClick);
  btn.addEventListener("click", () => peekInfoTab(li));
  pin.addEventListener("mousedown", keepFocusOnClick);
  pin.addEventListener("click", () => toggleInfoPin(li));
  return item;
}
function paintInfoTab(item, li, { live, pinned, expiring }) {
  const [btn, pin] = item.children;
  const [swatch, name] = btn.children;
  const treeSwatch = li.querySelector(":scope > .node-row > .swatch");
  swatch.hidden = !treeSwatch;
  if (treeSwatch) swatch.style.background = treeSwatch.style.background;
  name.textContent = li._name;
  /* The first tab is the layer under the pointer; it says so on hover (a dot
     next to the colour swatch read as two swatches) */
  btn.title = live ? tr("{name} (bajo el cursor)", { name: li._name })
    : pinned ? tr("{name} (fijada)", { name: li._name }) : li._name;
  pin.setAttribute("aria-pressed", String(pinned));
  const pinLabel = pinned ? tr("Soltar esta ficha") : tr("Fijar esta ficha");
  pin.title = pinLabel;
  pin.setAttribute("aria-label", pinLabel);
  const selected = li === descLayer;
  btn.setAttribute("aria-selected", String(selected));
  item.classList.toggle("selected", selected);
  item.classList.toggle("pinned", pinned);
  item.classList.toggle("live", live);
  item.classList.toggle("expiring", !selected && expiring);
}
function renderInfoStack() {
  const now = infoStackClock(); /* frozen with the pointer on the card: no tab starts dimming */
  const compact = !descLayer;
  const live = liveInfo && liveInfo.li;
  descBox.classList.toggle("info-compact", compact);
  if (infoPeek && !infoStack.some(r => r.li === infoPeek)) { infoPeek = null; setInfoHalo(null); }
  const others = infoStack.filter(r => r.li !== live);
  descStackLabel.textContent = tr("Fichas recientes ({n})", { n: infoStack.length });
  descPinBtn.hidden = !infoStackActive();
  descPinBtn.style.visibility = compact ? "hidden" : "";
  const pinned = !compact && infoStack.some(r => r.li === descLayer && r.pinned);
  descPinBtn.setAttribute("aria-pressed", String(pinned));
  descPinBtn.title = pinned ? tr("Soltar la ficha (F)") : tr("Fijar la ficha (F)");
  descPinBtn.setAttribute("aria-label", pinned ? tr("Soltar la ficha") : tr("Fijar la ficha"));
  /* The live layer's tab goes first once there is something else to choose,
     or when it is pinned (its pin must stay reachable); `others` leaves it
     out, so a pinned live layer is not repeated */
  const tabs = live && (others.length || infoStack.some(r => r.li === live))
    ? [{ li: live, live: true, pinned: infoStack.some(r => r.li === live && r.pinned), expiring: false }, ...others.map(r => ({ li: r.li, live: false, pinned: r.pinned, expiring: infoStackExpiring(r, now) }))]
    : others.map(r => ({ li: r.li, live: false, pinned: r.pinned, expiring: infoStackExpiring(r, now) }));
  /* No tab (no recent card, the live layer not pinned): no strip, just the card */
  descStack.hidden = !tabs.length;
  let cursor = descStackList.firstElementChild;
  for (const tab of tabs) {
    let item = infoTabEls.get(tab.li);
    if (!item) { item = makeInfoTab(tab.li); infoTabEls.set(tab.li, item); }
    paintInfoTab(item, tab.li, tab);
    if (item === cursor) cursor = cursor.nextElementSibling;
    else descStackList.insertBefore(item, cursor);
  }
  while (cursor) { const next = cursor.nextElementSibling; cursor.remove(); cursor = next; }
}

/* Outline of the layer whose tab is being looked at: a ring round a point, a
   dashed box round anything bigger. Static (no blink: hovering rows would make
   the map flicker, and it stays readable with reduced motion), on the map and
   NOT in rootGroup, so it is neither saved nor hit by the context menu, and
   never moves the view. Map content, so it is not themed (theme.md): white
   under orange reads on light and dark maps alike. */
const INFO_HALO_COLOR = "#e65100";
let infoHalo = null;
function setInfoHalo(li) {
  if (infoHalo) { infoHalo.remove(); infoHalo = null; }
  if (!li) return;
  const b = subtreeBounds(li);
  if (!b.isValid()) return;
  const sw = map.latLngToContainerPoint(b.getSouthWest());
  const ne = map.latLngToContainerPoint(b.getNorthEast());
  const point = Math.abs(sw.x - ne.x) < 24 && Math.abs(sw.y - ne.y) < 24;
  const base = { interactive: false, fill: false };
  const under = { ...base, color: "#ffffff", weight: 6, opacity: 0.9 };
  const over = { ...base, color: INFO_HALO_COLOR, weight: 3, dashArray: point ? null : "6 5" };
  infoHalo = point
    ? L.layerGroup([L.circleMarker(b.getCenter(), { ...under, radius: 20 }),
                    L.circleMarker(b.getCenter(), { ...over, radius: 20, fill: true, fillColor: INFO_HALO_COLOR, fillOpacity: 0.12 })])
    : L.layerGroup([L.rectangle(b.pad(0.08), under), L.rectangle(b.pad(0.08), over)]);
  infoHalo.addTo(map);
}
document.getElementById("desc-close").addEventListener("click", () => {
  hideLayerInfo({ dismiss: true });
});
/* ---------- Separador de las dos columnas de la ficha ----------
   Las properties son siempre clave/valor, así que la tabla tiene DOS
   columnas y el reparto entre ellas se puede mover: hay nombres cortos
   con valores larguísimos y al revés.

   VIVE AQUÍ, no junto a showLayerInfo, por una razón de ORDEN: el
   listener se registra al evaluar el archivo y `descBody` se declara
   en ESTE, que carga después de 32-geojson.js. Registrarlo allí
   reventaba por zona muerta temporal al cargar la página —y sin
   ruido: lo que se veía era que `escapeHtml`, de un archivo
   posterior, «no estaba inicializado»—. `node --check` no lo
   detecta. Ver el punto 10 del checklist.

   Se guarda como FRACCIÓN, no en píxeles: la ficha se redimensiona, y
   un ancho en píxeles quedaría desproporcionado en cuanto la ventana
   cambiara de tamaño. NO persiste: es un ajuste de la sesión (decidido con
   el usuario), y la vista de partida ya reparte bien.                  */
/* `null` = AUTOMÁTICO: cada tabla pone a la clave lo que mide su clave más
   larga (`--props-key-auto`, ver propertiesTableHtml) y el resto es del
   valor. Con un 38 % fijo, una URL se partía en cuatro líneas en una
   ventana en la que sobraba la mitad de la columna de las claves. Solo
   cuando el usuario arrastra el separador pasa a ser una fracción FIJA,
   que vale hasta recargar la página.                                   */
let propsKeyFrac = null;
const PROPS_MIN_FRAC = 0.12; /* que ninguna de las dos columnas desaparezca */

/* Dos cuerpos comparten el reparto: la ficha y la pestaña «Atributos»
   del diálogo de propiedades. Se declara aquí (no más abajo) por el orden:
   `applyPropsSplit` se llama al abrir cualquiera de los dos.           */
const styleAttrsBody = document.getElementById("style-attrs-body");
function applyPropsSplit() {
  for (const body of [descBody, styleAttrsBody]) {
    if (propsKeyFrac === null) body.style.removeProperty("--props-key");
    else body.style.setProperty("--props-key", (propsKeyFrac * 100).toFixed(2) + "%");
  }
}

/* El reparto elegido vale mientras la página siga abierta (también al
   cambiar de capa o de ventana), pero NO se guarda en IndexedDB: se
   decidió que no merece una clave del almacén, y el reparto automático
   ya acierta casi siempre.                                             */
function setPropsSplit(frac) {
  propsKeyFrac = Math.min(1 - PROPS_MIN_FRAC, Math.max(PROPS_MIN_FRAC, frac));
  applyPropsSplit();
}

/* Delegado en el cuerpo de la ficha, no atado a cada tabla: el HTML se
   reemplaza entero cada vez que se abre otra capa, y un listener por
   tabla habría que volver a poner en cada apertura.
   Eventos de PUNTERO, como el arrastre de los diálogos: valen igual
   para ratón, lápiz y dedo.                                          */
function wirePropsGrip(container) {
  container.addEventListener("pointerdown", e => {
    const grip = e.target.closest && e.target.closest(".props-grip");
    if (!grip) return;
    const wrap = grip.parentElement;
    e.preventDefault();
    grip.classList.add("dragging");
    /* La captura mantiene los eventos aquí aunque el puntero se salga de
       la ficha, que es lo que evita que el arrastre se quede pegado.  */
    grip.setPointerCapture(e.pointerId);
    const onMove = ev => {
      const r = wrap.getBoundingClientRect();
      if (!r.width) return;
      setPropsSplit((ev.clientX - r.left) / r.width);
    };
    const onUp = () => {
      grip.removeEventListener("pointermove", onMove);
      grip.removeEventListener("pointerup", onUp);
      grip.removeEventListener("pointercancel", onUp);
      grip.classList.remove("dragging");
    };
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onUp);
  });
}
wirePropsGrip(descBody);
wirePropsGrip(styleAttrsBody);


/* colorPicker is NOT in this list: it is a popover anchored to whichever
   button opened it (see openColorPicker/positionColorPicker), not a
   draggable window with its own dialog role — that separate-window
   treatment is exactly what the popover replaced.                    */
for (const box of [styleBox, iconBox, descBox, shortcutsBox, ktpBox, kdpBox, gnpBox, propsBox, shBox, userBaseBox, userBaseDeleteBox, pointsBox, logBox, urlBox, restoreBox]) makeDialogMovable(box);
setupDialog(styleBox, { modal: false }); /* flotante: el mapa sigue vivo */
setupDialog(iconBox, { modal: true });
setupDialog(descBox, { modal: false });
setupDialog(shortcutsBox, { modal: true });
setupDialog(ktpBox, { modal: true });
setupDialog(kdpBox, { modal: true });
setupDialog(gnpBox, { modal: true });
setupDialog(propsBox, { modal: true });
setupDialog(shBox, { modal: true });
setupDialog(userBaseBox, { modal: true });
setupDialog(userBaseDeleteBox, { modal: true });
setupDialog(pointsBox, { modal: true });
setupDialog(logBox, { modal: true });
setupDialog(urlBox, { modal: true });
setupDialog(restoreBox, { modal: true });
window.addEventListener("resize", () => {
  /* a moved window stays whole inside the browser window (hidden ones are
     fitted when they open: their size cannot be measured now) */
  for (const box of floatingBoxes) if (box === descBox) placeInfoBox(); else fitInViewport(box);
  /* the popover's anchor button may have moved too; closing is simpler
     and less confusing than reclamping a stale position              */
  if (!colorPicker.hidden) closeColorPicker();
});
let styleTargets = [];    /* nodes being edited */
let styleKindOpen = null; /* "marker" | "polygon" */
let styleDraft = null;    /* working copy shown by the controls */
let pendingIcon = null;   /* icon highlighted in the picker, not yet accepted */
let posMarker = null;     /* sole marker whose position is being edited */
let posOriginal = null;   /* its position when the dialog opened */
let styleIsNew = false;   /* pin just created: cancelling removes it again */
/* Con varios nodos seleccionados casi nada tiene por qué coincidir. Dos
   conjuntos llevan la cuenta: `styleMixed` son las propiedades que NO
   valen lo mismo en todos (el diálogo lo enseña y NO las aplica si el
   usuario no las toca, o pulsar Aceptar igualaría en silencio lo que
   solo se estaba mirando), y `styleTouched` las que el usuario ha movido
   de verdad, que son las únicas que se aplican en bloque. Con un solo
   nodo `styleMixed` queda vacío y todo se aplica como siempre.        */
let styleMixed = new Set();
let styleTouched = new Set();
/* Vista previa EN VIVO: los cambios llegan al mapa al momento y «Cancelar»
   los deshace. `styleSnapshot` guarda, por nodo, el estilo que tenía al
   abrir (los estilos se SUSTITUYEN, nunca se mutan, así que basta la
   referencia). `styleLivePreview` son las propiedades que un selector
   (color, icono) está probando ahora mismo sin haberlas aceptado: se
   aplican como si estuvieran tocadas, pero sin marcarlas de verdad, para
   que cancelar el selector no deje una propiedad mezclada igualada.   */
let styleSnapshot = null;
let styleLivePreview = new Set();
let previewFrame = null;
let stylePreviewed = false; /* algo llegó a la capa: Cancelar debe re-guardar */

/* Único punto de verdad de "¿se puede mover/insertar/borrar algo de
   este nodo ahora mismo?" — un vértice de un polígono o una ruta, o el
   centro/borde de un círculo. BUG reportado: hasta ahora un polígono
   se podía editar con solo tenerlo seleccionado en el árbol, y una
   ruta o un círculo SIEMPRE, sin ningún diálogo de por medio. La
   respuesta es siempre esta misma pregunta — que el diálogo de
   estilos esté abierto mostrando EXACTAMENTE este nodo, no una
   selección múltiple ni otro nodo — usada directamente por el círculo
   (`attachCircleHandleDrag`, 52-measure.js) y, para ruta/polígono, indirectamente
   a través de `vertexOwner` (`syncVertexOwnerForDialog`,
   43-points-editor.js, que la sincroniza una sola vez al abrir/cerrar
   el diálogo en vez de repetirla en cada gesto).                      */
function styleDialogShows(li) {
  return !!li && !styleDialog.hidden && styleTargets.length === 1 && styleTargets[0] === li;
}

/* Qué propiedad del borrador toca cada control. Sirve para lo mismo en
   los dos sentidos: marcar el control cuando los nodos no coinciden y
   anotar lo que el usuario toca. `pg-mode` vale por DOS propiedades
   (stroke y fill), así que viaja con nombre propio.                   */
/* What the properties of a coverage edit (the draft, the mixed marks and what is applied) */
const SCREENING_PROPS = ["flSteps", "fl", "flEnd", "flStep", "cone", "range", "mode", "color", "strokeOpacity", "fillColor", "fillOpacity"];
const CONTROL_PROP = {
  "mk-color": "color", "mk-size": "size", "mk-text-size": "textSize",
  "mk-text-color": "textColor", "mk-text-always": "textAlways",
  "pg-mode": "mode", "pg-weight": "weight", "pg-color": "color", "pg-opacity": "opacity",
  "pg-fill-color": "fillColor", "pg-fill-opacity": "fillOpacity",
  "pg-text-always": "textAlways",
  "ms-weight": "weight", "ms-color": "color", "ms-fill-color": "fillColor",
  "ms-fill-opacity": "fillOpacity", "ms-show-labels": "showLabels",
  "io-opacity": "opacity",
  "ss-steps": "flSteps", "ss-fl": "fl", "ss-fl-end": "flEnd", "ss-fl-step": "flStep", "ss-cone": "cone", "ss-range": "range", "ss-mode": "mode", "ss-color": "color", "ss-stroke-opacity": "strokeOpacity",
  "ss-fill-color": "fillColor", "ss-fill-opacity": "fillOpacity"
};

const dlgRowOf = el => el.closest(".dlg-row");
/* The «Estilo» select (outline and fill, one of them, none) switches off what
   it does not draw: with «Solo contorno» the fill controls are grey and the
   other way round; «Ninguno» switches off both. A mixed selection (the nodes
   disagree and the select was not touched) leaves everything on, as nobody
   knows yet what will be drawn. Used by every dialog with such a select. */
function syncModeControls(modeId, outlineIds, fillIds, mixed = dlgRowOf($id(modeId)).classList.contains("mixed")) {
  const mode = $id(modeId).value;
  const set = (ids, on) => {
    for (const id of ids) {
      const el = $id(id);
      el.disabled = !on;
      dlgRowOf(el).classList.toggle("dim", !on);
    }
  };
  set(outlineIds, mixed || mode === "both" || mode === "stroke");
  set(fillIds, mixed || mode === "both" || mode === "fill");
}
function markMixedRow(el, mixed) {
  const row = dlgRowOf(el);
  if (row) row.classList.toggle("mixed", mixed);
}
/* Un número puede quedarse vacío, y es lo más honesto: sin valor común
   no hay número que enseñar. Lo dice su marcador de posición.        */
function setNumberControl(el, value, mixed) {
  el.value = mixed ? "" : value;
  el.placeholder = mixed ? "varios" : "";
  markMixedRow(el, mixed);
}
/* Un rango y un selector no pueden quedarse en blanco, así que enseñan
   el valor del primero y la marca de la fila avisa de que no es el de
   todos.                                                             */
function setValueControl(el, value, mixed) {
  el.value = value;
  markMixedRow(el, mixed);
}
/* Una casilla sí tiene tercer estado, y es exactamente este: el mismo
   guion nativo con el que una carpeta del árbol dice "unos sí y otros
   no".                                                               */
function setCheckControl(el, on, mixed) {
  el.checked = !!on;
  el.indeterminate = mixed;
  markMixedRow(el, mixed);
}
function setColorControl(btn, hex, mixed) {
  setColorButton(btn, hex);
  markMixedRow(btn, mixed);
}

/* Tocar un control lo saca de la mezcla: deja de estar marcado y, desde
   ese momento, su valor se aplicará a TODOS los nodos. Se registra por
   delegación para que un control nuevo no dependa de acordarse de
   añadirlo aquí; los colores no pasan por `input` y avisan a mano
   desde el selector de color, y el icono desde su selector.          */
function touchControl(el) {
  if (!el || !styleDraft) return;
  const prop = CONTROL_PROP[el.id];
  if (!prop) return;
  styleTouched.add(prop);
  if (el.type === "checkbox") el.indeterminate = false;
  if (el.placeholder) el.placeholder = "";
  markMixedRow(el, false);
}
/* Lo que de verdad se escribe en cada nodo: una propiedad que no era
   igual en todos y que nadie ha tocado se queda como estaba en CADA
   uno. Con un solo nodo (o con varios que ya coincidían) esto devuelve
   el borrador entero, que es el comportamiento de siempre.           */
function draftProps(props) {
  const out = {};
  for (const k of props) {
    if (!styleMixed.has(k) || styleTouched.has(k) || styleLivePreview.has(k)) out[k] = styleDraft[k];
  }
  return out;
}
/* Las propiedades en las que los nodos NO coinciden. `read` saca el
   valor comparable de cada nodo; se compara con === porque todas son
   números, cadenas o booleanos.                                      */
function mixedProps(values, props) {
  const out = new Set();
  for (const k of props) {
    if (values.some(v => v[k] !== values[0][k])) out.add(k);
  }
  return out;
}

/* Nombres de varios nodos en una sola línea. Un árbol puede traer
   nombres larguísimos —los de un KML llegan a tener cientos de
   caracteres— y el campo es estrecho, así que se van juntando mientras
   quepan y el resto se resume contándolo.                            */
const NAMES_PREVIEW_MAX = 40;
function joinNames(names, max = NAMES_PREVIEW_MAX) {
  const clip = s => (s.length > max ? s.slice(0, max - 1) + "…" : s);
  const out = [];
  let len = 0;
  for (const n of names) {
    const add = (out.length ? 2 : 0) + Math.min(n.length, max);
    if (out.length && len + add > max) break;
    out.push(clip(n));
    len += add;
  }
  const rest = names.length - out.length;
  return rest ? tr("{list} y {rest} más", { list: out.join(", "), rest }) : out.join(", ");
}

/* Pestañas del diálogo de propiedades. Mismo patrón que la chuleta
   (`shTabs`, 43-points-editor.js): un mapa en vez de booleanos sueltos. */
const styleTabs = {
  styles: [$id("style-tab-btn-styles"), $id("style-tab-styles")],
  screening: [$id("style-tab-btn-screening"), $id("style-tab-screening")],
  attrs: [$id("style-tab-btn-attrs"), $id("style-tab-attrs")]
};
function showStyleTab(tab) {
  for (const [key, [btn, panel]] of Object.entries(styleTabs)) {
    const active = key === tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    panel.hidden = !active;
  }
}
for (const key of Object.keys(styleTabs)) styleTabs[key][0].addEventListener("click", () => showStyleTab(key));

/* Pestaña «Atributos»: la MISMA ficha que «Mostrar atributos»
   (`infoHtmlFor`, ya saneada), de solo lectura. Es de UNA capa, como la
   posición de un marcador: con varias seleccionadas la pestaña sigue ahí
   y dice por qué no aplica, en vez de desaparecer.                      */
function renderStyleAttrs() {
  const hint = $id("style-attrs-empty");
  let html = null;
  let why = "";
  if (styleTargets.length !== 1) why = tr("Los atributos son de cada capa: deje seleccionada una sola para verlos.");
  else {
    html = infoHtmlFor(styleTargets[0]);
    if (html == null) why = tr("Esta capa no tiene atributos.");
  }
  styleAttrsBody.innerHTML = html == null ? "" : html;
  hint.textContent = why;
  hint.hidden = !why;
  applyPropsSplit(); /* el reparto elegido sobrevive al cambio de capa */
}

/* `focus: false` cuando lo abre un clic en el VISOR (la ruta que se
   está creando): el foco se queda en el mapa, o sus teclas (desplazar,
   zoom, R) dejarían de llegar a mitad del dibujo.                   */
/* The editable state of an orthophoto (KMZ or COG), of an ArcGIS service
   or of a KML legend (screenOverlay): they only have opacity, and the
   dialog treats them the same.                                        */
const rasterState = t => t._imageOverlay || t._cog || t._arcgis || t._screenOverlay || null;
/* The kinds that show the opacity section of the dialog (the same list) */
const RASTER_KINDS = new Set(["imageOverlay", "cog", "arcgis", "screenOverlay"]);

function openStyleDialog(li, { isNew = false, focus = true } = {}) {
  /* The dialog is not modal, so another row's button may be pressed while
     it is open: that cancels the edit in progress before retargeting    */
  if (!styleDialog.hidden) closeStyleDialog(false);
  /* El panel de información (hover) es igual de flotante y puede quedar
     justo en el mismo sitio, tapando este diálogo sin ningún aviso de
     que hay algo debajo: se cierra antes de mostrar el de edición.    */
  hideLayerInfo();
  const kind = styleKind(li);
  if (kind !== "marker" && kind !== "polygon" && kind !== "measure" && kind !== "screening" && !RASTER_KINDS.has(kind)) {
    navMessage(tr("Esta capa no tiene estilos editables."));
    return;
  }
  /* Como borrar o arrastrar: actuar sobre un nodo seleccionado actúa
     sobre toda la selección. Ya se puede seleccionar de todo, así que
     aquí es donde se comprueba que la mezcla sea editable en bloque. */
  const inSelection = selection.has(li) && selection.size > 1;
  styleTargets = inSelection ? topLevelSelection().filter(n => !nodeUl(n)) : [li];
  const kinds = new Set(styleTargets.map(styleKind));
  if (kinds.size > 1) {
    const names = new Intl.ListFormat(uiLang, { type: "conjunction" }).format([...kinds].map(k => KIND_LABEL[k] || k));
    navMessage(tr("La selecci\u00F3n mezcla {names}: los nodos de distinto tipo no se"
      + " pueden editar de forma conjunta. Deje seleccionados solo los del mismo tipo.", { names }),
      { sticky: true });
    styleTargets = [];
    return;
  }
  styleKindOpen = kind;
  styleIsNew = isNew;
  $id("style-title").textContent = styleTargets.length > 1
    ? tr("Propiedades de {n} capas", { n: styleTargets.length }) : tr("Propiedades: {name}", { name: li._name });
  syncStyleTools();
  $id("style-marker").hidden = kind !== "marker";
  $id("style-polygon").hidden = kind !== "polygon";
  $id("style-measure").hidden = kind !== "measure";
  $id("style-screening").hidden = kind !== "screening";
  $id("style-tab-btn-screening").hidden = kind !== "screening";
  /* A KMZ orthophoto, a COG, an ArcGIS service and a KML legend only have opacity: same section */
  $id("style-imageoverlay").hidden = !RASTER_KINDS.has(kind);
  const single = styleTargets.length === 1;
  styleMixed = new Set();
  styleTouched = new Set();
  /* El nombre es propio de cada nodo, pero con varios el campo NO se
     deja en blanco: enseña los que hay, en gris y cursiva porque no es
     un valor sino una lista de lo que hay dentro. Va de marcador de
     posición y no de valor a propósito — así "no lo he tocado" es
     exactamente "el campo está vacío", sin ninguna bandera que
     mantener, y aceptar sin escribir no puede renombrarlo todo con el
     resumen.                                                          */
  $id("name-row").hidden = false;
  $id("mk-name").value = single ? styleTargets[0]._name : "";
  $id("mk-name").placeholder = single ? "" : joinNames(styleTargets.map(t => t._name));
  markMixedRow($id("mk-name"), !single);

  /* The draft starts from the first target: with a multi-selection its
     style is the one offered as the common starting point             */
  if (kind === "marker") {
    const mstyles = styleTargets.map(t => ({ ...DEFAULT_MARKER_STYLE, ...(t._mstyle || {}) }));
    styleDraft = { ...mstyles[0] };
    styleMixed = mixedProps(mstyles,
      ["icon", "color", "size", "textSize", "textColor", "textAlways"]);
    setColorControl($id("mk-color"), styleDraft.color, styleMixed.has("color"));
    setNumberControl($id("mk-size"), styleDraft.size, styleMixed.has("size"));
    setNumberControl($id("mk-text-size"), styleDraft.textSize, styleMixed.has("textSize"));
    setColorControl($id("mk-text-color"), styleDraft.textColor, styleMixed.has("textColor"));
    setCheckControl($id("mk-text-always"), styleDraft.textAlways, styleMixed.has("textAlways"));
    markMixedRow($id("icon-preview-btn"), styleMixed.has("icon"));
    $id("icon-preview").src = iconUrl(styleDraft.icon, styleDraft.color, 20);

    /* Text and position only apply to a single marker, so those rows stay
       hidden for multi-selections and for layers with several markers    */
    /* Con varios nodos no hay nombre ni posición que editar: son propios
       de cada uno. Lo demás (color, tamaños, texto) sí va en bloque.  */
    posMarker = styleTargets.length === 1 ? soleMarker(styleTargets[0]) : null;
    $id("mk-single").hidden = !posMarker;
    if (posMarker) {
      posOriginal = posMarker.getLatLng();
      styleDraft.lat = posOriginal.lat;
      styleDraft.lng = posOriginal.lng;
      renderCoords();
      /* Dragging is live by nature: it moves the marker right away and
         feeds the inputs. "Cancelar" puts it back where it was.        */
      setMarkerDraggable(posMarker, true);
      posMarker.on("drag", onMarkerDragged);
      /* A hidden layer has no icon on the map, so there is nothing to drag */
      $id("mk-drag-hint").hidden = !posMarker._map;
    }
  } else if (kind === "polygon") {
    const styles = styleTargets.map(t => normalizePathStyle(t._style));
    styleDraft = { ...styles[0] };
    styleMixed = mixedProps(styles,
      ["weight", "color", "opacity", "fillColor", "fillOpacity", "textAlways"]);
    /* El modo son DOS booleanos en un solo selector: la mezcla se
       calcula sobre lo que el selector muestra, no sobre cada uno.   */
    if (styles.some(s => polygonModeOf(s) !== polygonModeOf(styles[0]))) styleMixed.add("mode");
    /* Una forma abierta solo puede tener contorno. Las opciones con
       relleno y los controles del relleno se DESHABILITAN, no se
       esconden: en gris se ve que existen y que aquí no aplican, que es
       más explicativo que hacerlas desaparecer. El modo queda además
       fijado en "stroke" para que readPolygonControls no pueda devolver
       fill:true aunque algo se saltara la interfaz.                   */
    const openOnly = styleTargets.every(isOpenOnly);
    for (const opt of $id("pg-mode").options) {
      if (opt.value !== "stroke") opt.disabled = openOnly;
    }
    $id("pg-fill-color").disabled = openOnly;
    $id("pg-fill-opacity").disabled = openOnly;
    $id("pg-fill-color-row").classList.toggle("dim", openOnly);
    $id("pg-fill-opacity-row").classList.toggle("dim", openOnly);
    setValueControl($id("pg-mode"), openOnly ? "stroke" : polygonModeOf(styleDraft),
      !openOnly && styleMixed.has("mode"));
    syncModeControls("pg-mode", ["pg-weight", "pg-color", "pg-opacity"], ["pg-fill-color", "pg-fill-opacity"]);
    setNumberControl($id("pg-weight"), styleDraft.weight, styleMixed.has("weight"));
    setColorControl($id("pg-color"), styleDraft.color, styleMixed.has("color"));
    setValueControl($id("pg-opacity"), styleDraft.opacity, styleMixed.has("opacity"));
    setColorControl($id("pg-fill-color"), styleDraft.fillColor, styleMixed.has("fillColor"));
    setValueControl($id("pg-fill-opacity"), styleDraft.fillOpacity, styleMixed.has("fillOpacity"));
    setCheckControl($id("pg-text-always"), styleDraft.textAlways, styleMixed.has("textAlways"));

    /* Solo con un único nodo (geometría propia de cada uno, igual que la
       posición de un marcador) y solo si hay de verdad un polígono cerrado */
    polyMeasures = single ? polygonMeasures(styleTargets[0]) : null;
    $id("pg-measures").hidden = !polyMeasures;
    if (polyMeasures) renderPolyMeasures();
    /* La lista de puntos es la geometría de UN nodo, como la posición de
       un marcador: no tiene sentido en bloque, y con varios
       seleccionados NO se puede abrir. Pero la fila ya no desaparece:
       el resto del diálogo resuelve este mismo caso al revés
       —deshabilitar en gris, que se vea que la opción está y que aquí
       no aplica—, y esconderla dejaba al usuario sin saber siquiera si
       existe. El botón dice además POR QUÉ, que es la mitad que un gris
       a secas no cuenta: son dos motivos distintos y el usuario no
       tiene por qué adivinar cuál le toca.                            */
    const pointsWhy = !single
      ? tr("Los puntos son la geometría de cada capa: deje seleccionada una sola para editarlos.")
      : (solePath(styleTargets[0])
        ? ""
        : tr("Esta capa tiene varios trazos: el editor trabaja sobre uno solo."));
    $id("pg-points-row").hidden = false;
    $id("pg-points-row").classList.toggle("dim", !!pointsWhy);
    $id("pg-points").disabled = !!pointsWhy;
    $id("pg-points").title = pointsWhy;
    $id("pg-hours-row").hidden = !(single && trackLineOf(styleTargets[0]));
    /* La edición interactiva de vértices (arrastrar/borrar/seleccionar
       en el mapa) la activa justamente ESTE diálogo: se enciende al
       final de la función (`syncVertexOwnerForDialog`, en
       43-points-editor.js) y se apaga en `closeStyleDialog` — sin él
       abierto, ningún vértice se puede tocar (bug reportado: antes
       bastaba con la selección del árbol). `refreshOpenPolygonDialog`
       mantiene el perímetro/área en vivo mientras se edita.           */
  } else if (kind === "measure") {
    const styles = styleTargets.map(t => normalizePathStyle(t._style));
    styleDraft = { ...styles[0] };
    styleMixed = mixedProps(styles, ["weight", "color", "fillColor", "fillOpacity", "showLabels"]);
    /* Solo un círculo encierra superficie: para una línea el relleno no
       existe. Se DESHABILITA, no se esconde, igual que en las formas
       abiertas del diálogo de polígonos. Con una selección mixta manda
       el caso restrictivo: basta una línea para que no haya relleno que
       editar en bloque.                                               */
    const noFill = !styleTargets.every(t => t._measure && t._measure.type === "circle");
    $id("ms-fill-color").disabled = noFill;
    $id("ms-fill-opacity").disabled = noFill;
    $id("ms-fill-color-row").classList.toggle("dim", noFill);
    $id("ms-fill-opacity-row").classList.toggle("dim", noFill);
    setNumberControl($id("ms-weight"), styleDraft.weight, styleMixed.has("weight"));
    setColorControl($id("ms-color"), styleDraft.color, styleMixed.has("color"));
    setColorControl($id("ms-fill-color"), styleDraft.fillColor, styleMixed.has("fillColor"));
    setValueControl($id("ms-fill-opacity"), styleDraft.fillOpacity, styleMixed.has("fillOpacity"));
    setCheckControl($id("ms-show-labels"), styleDraft.showLabels, styleMixed.has("showLabels"));
    /* Los puntos son la geometría de UNA medición, como la posición de un
       marcador: no tiene sentido en bloque (a diferencia de un polígono,
       aquí no hay "varios trazos en la capa" que distinguir).          */
    $id("ms-points-row").classList.toggle("dim", !single);
    $id("ms-points").disabled = !single;
    $id("ms-points").title = single ? "" : tr("Deje seleccionada una sola medición para editar sus puntos.");
    /* Las medidas son de UNA medición, como la posición de un marcador */
    msMeasures = single ? measurementValues(styleTargets[0]._measure) : null;
    $id("ms-values").hidden = !msMeasures;
    if (msMeasures) renderMeasureValues();
    /* Perfil: de UNA ruta ya creada (mientras se dibuja aún no es una
       ruta terminada). «Mostrar perfil» si ya lo tiene (sin red); si no,
       «Obtener perfil», deshabilitado con el motivo en el title.     */
    const route = single && !isNew && styleTargets[0]._measure.type === "route";
    $id("ms-profile-row").hidden = $id("ms-hours-row").hidden = !route;
    if (route) {
      const item = routeProfileCtxItem(styleTargets[0]);
      const why = item.disabled();
      $id("ms-profile").textContent = item.label;
      $id("ms-profile").disabled = !!why;
      $id("ms-profile").title = why || (item.shown
        ? tr("Mostrar el perfil ya descargado de esta ruta")
        : tr("Descargar las alturas MDT y MDS a lo largo de la ruta y dibujar su perfil"));
    }
  } else if (kind === "screening") {
    const sts = styleTargets.map(t => ({ flSteps: t._screening.flSteps, fl: t._screening.fl, flEnd: t._screening.flEnd,
      flStep: t._screening.flStep, cone: t._screening.cone, range: t._screening.range, mode: t._screening.mode,
      color: t._screening.color, strokeOpacity: t._screening.strokeOpacity,
      fillColor: t._screening.fillColor, fillOpacity: t._screening.fillOpacity }));
    styleDraft = { ...sts[0] };
    styleMixed = mixedProps(sts, SCREENING_PROPS);
    setCheckControl($id("ss-steps"), styleDraft.flSteps, styleMixed.has("flSteps"));
    setNumberControl($id("ss-fl"), styleDraft.fl, styleMixed.has("fl"));
    setNumberControl($id("ss-fl-end"), styleDraft.flEnd, styleMixed.has("flEnd"));
    setNumberControl($id("ss-fl-step"), styleDraft.flStep, styleMixed.has("flStep"));
    applyScreeningLevelMode();
    setNumberControl($id("ss-cone"), styleDraft.cone, styleMixed.has("cone"));
    /* The range is shown in the distance unit of Propiedades, and is never empty or 0 */
    screeningRangeMax = SCR_RANGE_MAX;
    $id("ss-range").max = +(screeningRangeMax / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
    $id("ss-range-label").textContent = tr("Alcance ({unit})", { unit: POLY_UNIT_LABEL[measureUnit] });
    setNumberControl($id("ss-range"), +(styleDraft.range / POLY_UNIT_FACTOR[measureUnit]).toFixed(3), styleMixed.has("range"));
    setValueControl($id("ss-mode"), styleDraft.mode, styleMixed.has("mode"));
    syncModeControls("ss-mode", ["ss-color", "ss-stroke-opacity"], ["ss-fill-color", "ss-fill-opacity"]);
    setColorControl($id("ss-color"), styleDraft.color, styleMixed.has("color"));
    setValueControl($id("ss-stroke-opacity"), styleDraft.strokeOpacity, styleMixed.has("strokeOpacity"));
    setColorControl($id("ss-fill-color"), styleDraft.fillColor, styleMixed.has("fillColor"));
    setValueControl($id("ss-fill-opacity"), styleDraft.fillOpacity, styleMixed.has("fillOpacity"));
    /* The panels belong to ONE coverage */
    $id("ss-panels-row").hidden = !single;
    describeScreening(single ? styleTargets[0] : null);
  } else {
    const ops = styleTargets.map(t => ({ opacity: rasterState(t).opacity }));
    styleDraft = { ...ops[0] };
    styleMixed = mixedProps(ops, ["opacity"]);
    setValueControl($id("io-opacity"), styleDraft.opacity, styleMixed.has("opacity"));
  }
  styleSnapshot = new Map(styleTargets.map(t => [t, {
    mstyle: t._mstyle, style: t._style,
    opacity: rasterState(t) ? rasterState(t).opacity : undefined,
    screening: t._screening ? { ...t._screening } : undefined
  }]));
  view3dSelectionChanged(); /* what is being edited is seen there in its own colours */
  styleLivePreview = new Set();
  stylePreviewed = false;
  renderStyleAttrs();
  showStyleTab("styles"); /* siempre abre en Estilos, no recuerda la última */
  styleDialog.hidden = false;
  fitInViewport(styleBox);
  focusDialog(styleBox, focus);
  /* Última: styleTargets/styleKindOpen ya están fijados y el diálogo ya
     está visible, que es justo lo que styleDialogShows comprueba.     */
  syncVertexOwnerForDialog();
  /* Foto para que Cancelar pueda revertir (ver closeStyleDialog). */
  vertexEditSnapshot = captureVertexSnapshot();
  /* Aspecto/cursor "editable" de los manejadores PERMANENTES de una
     ruta o un círculo (los de un polígono ya nacen así, ver
     beginVertexEdit): solo con un único nodo mostrado, igual que exige
     styleDialogShows para todo lo demás — con selección múltiple ningún
     gesto de vértice va a funcionar, así que tampoco deben parecerlo.  */
  if (kind === "measure" && single) setMeasureHandlesEditable(li._measure, true);
}

/* ---------- Ir a la capa (🔍) y Borrar (×), como en su fila del árbol ----------
   Ya existen: `focusOnNode` y el borrado de `makeActions` (ahora
   `deleteItemsFromUi`); aquí solo se cablean desde este diálogo, que además
   puede tener VARIAS capas: la lupa encuadra el conjunto (`focusOnNodes`) y
   borrar pide confirmación (`#delete-confirm`). Con una sola, borra sin
   preguntar, como el × de su fila.                                       */
const styleFocusBtn = $id("style-focus");
const styleDeleteBtn = $id("style-delete");
const deleteConfirmDialog = $id("delete-confirm");
const deleteConfirmBox = deleteConfirmDialog.querySelector(".dlg-box");
setupDialog(deleteConfirmBox, { modal: true });
makeDialogMovable(deleteConfirmBox);
let deleteConfirmItems = [];

/* Se llama al abrir el diálogo: los títulos (el de la lupa lleva el zoom, así
   que no puede ir literal en el HTML estático), la lupa deshabilitada si
   ninguna capa tiene geometría que enfocar y Borrar oculto en una capa
   RECIÉN CREADA (un pin, una ruta: Cancelar ya la borra).                 */
function syncStyleTools() {
  const set = (btn, text) => { btn.title = text; btn.setAttribute("aria-label", text); };
  const several = styleTargets.length > 1;
  const hasGeometry = styleTargets.some(t => subtreeBounds(t).isValid());
  styleFocusBtn.disabled = !hasGeometry;
  set(styleFocusBtn, hasGeometry ? tr("Centrar la vista aqu\u00ED y acercar (zoom {zoom})", { zoom: CFG.FOCUS_ZOOM })
    : several ? tr("Estas capas no tienen geometr\u00EDa que enfocar.") : tr("Esta capa no tiene geometr\u00EDa que enfocar."));
  set(styleDeleteBtn, tr("Borrar"));
  styleDeleteBtn.hidden = styleIsNew;
}
/* Las capas del diálogo que siguen en el árbol y se pueden borrar (las filas de
   un servicio ArcGIS son fijas: el panel tampoco deja borrarlas por separado) */
const deletableStyleTargets = () => styleTargets.filter(t => t.isConnected && !t._fixed);

styleFocusBtn.addEventListener("click", () => {
  const items = styleTargets.filter(t => t.isConnected);
  if (items.length) focusOnNodes(items);
});
styleDeleteBtn.addEventListener("click", () => {
  const items = deletableStyleTargets();
  if (!items.length) return;
  if (items.length > 1) openDeleteConfirm(items); else deleteFromStyleDialog(items);
});
/* PRIMERO se cierra el diálogo como un Cancelar (`closeStyleDialog(false)`:
   revierte la vista previa, retira manejadores y deja el estado limpio) y
   DESPUÉS se borra, así el `pushUndo` del borrado guarda el estilo ORIGINAL
   de las capas y Ctrl+Z las devuelve como estaban, no como se previsualizaban. */
function deleteFromStyleDialog(items) {
  const several = items.length > 1;
  const label = several ? tr("borrar {n} nodo(s)", { n: items.length }) : tr("borrar \u00AB{name}\u00BB", { name: items[0]._name });
  closeStyleDialog(false);
  deleteItemsFromUi(items, label, several);
}
function openDeleteConfirm(items) {
  deleteConfirmItems = items;
  const names = items.slice(0, 5).map(t => `\u00AB${t._name}\u00BB`).join(", ")
    + (items.length > 5 ? " " + tr("y {n} m\u00E1s", { n: items.length - 5 }) : "");
  /* textContent: los nombres vienen del archivo */
  $id("delete-confirm-text").textContent = tr("Se borrar\u00E1n {n} capas: {names}. Se puede deshacer con Ctrl+Z.", { n: items.length, names });
  deleteConfirmDialog.hidden = false;
  fitInViewport(deleteConfirmBox);
  focusDialog(deleteConfirmBox);
}
function closeDeleteConfirm() {
  deleteConfirmDialog.hidden = true;
  deleteConfirmItems = [];
  releaseFocus();
}
$id("delete-cancel").addEventListener("click", closeDeleteConfirm);
$id("delete-accept").addEventListener("click", () => {
  const items = deleteConfirmItems.filter(t => t.isConnected);
  closeDeleteConfirm();
  if (items.length) deleteFromStyleDialog(items);
});

/* `commit` false = cancel: the dragged position goes back and a pin that
   was created just to open this dialog is removed again.               */
function closeStyleDialog(commit = false) {
  /* Cerrar el diálogo de una ruta TODAVÍA EN DIBUJO (routeMeasurement,
     52-measure.js) tiene que salir de ese modo pase lo que pase —
     Aceptar guarda la ruta (isNew deja de importar, como cualquier
     nodo ya aceptado), Cancelar la borra (isNew, ver más abajo)—, y
     los dos casos deben terminar con `activeTool` de vuelta a `null`.
     Reportado: cerrar con los botones del propio diálogo (a diferencia
     de Escape, que ya lo hacía aparte) dejaba `routeMeasurement`
     colgando y la herramienta activa, así que el siguiente click seguía
     intentando añadir waypoints a un nodo ya borrado o ya terminado.
     Se captura ANTES de que nada de lo de abajo toque `styleTargets`.  */
  const closingLiveRoute = typeof routeMeasurement !== "undefined"
    && routeMeasurement && styleTargets[0] && styleTargets[0]._measure === routeMeasurement;
  /* Primero: sin esto, un polígono/ruta en edición se quedaría con sus
     manejadores del mapa vivos después de cerrar el diálogo que los
     activó — exactamente el bug reportado. Incondicional (cancelar o
     aceptar): la edición ya es en vivo, no hay nada que revertir aquí,
     solo retirar los manejadores temporales.                          */
  teardownVertexOwner();
  if (previewFrame) { cancelAnimationFrame(previewFrame); previewFrame = null; }
  if (!commit) restoreStyleSnapshot();
  /* Revierte mover/insertar/borrar un vértice, o arrastrar el
     centro/borde de un círculo, hecho mientras el diálogo estuvo
     abierto — mismo patrón que posMarker/posOriginal, un poco más
     abajo. Se lee ANTES de limpiar styleTargets/styleKindOpen.        */
  if (!commit) restoreVertexSnapshot(vertexEditSnapshot);
  vertexEditSnapshot = null;
  if (styleKindOpen === "measure" && styleTargets[0] && styleTargets[0]._measure) {
    setMeasureHandlesEditable(styleTargets[0]._measure, false);
  }
  if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = null; }
  if (posMarker) {
    posMarker.off("drag", onMarkerDragged);
    setMarkerDraggable(posMarker, false);
    if (!commit && posOriginal) { posMarker.setLatLng(posOriginal); invalidateGeo(styleTargets[0]); }
  }
  if (!commit && styleIsNew && styleTargets.length) deleteNode(styleTargets[0]);
  const wasOpen = !styleDialog.hidden;
  styleDialog.hidden = true;
  styleAttrsBody.innerHTML = ""; /* no retener el HTML de la capa cerrada */
  /* El círculo no pasa por vertexOwner (teardownVertexOwner, arriba, ya
     lo cubre para polígono/ruta): con styleDialog ya oculto,
     anyEditModeActive deja de contar su arrastre como "en edición". */
  refreshDoubleClickZoom();
  iconPicker.hidden = true;
  /* Guarded: closeColorPicker() itself pops a focusReturn entry, and it
     would be the wrong one if the popover was already closed.        */
  if (!colorPicker.hidden) closeColorPicker();
  if (wasOpen) releaseFocus();
  styleTargets = [];
  view3dSelectionChanged();
  styleKindOpen = null;
  styleDraft = null;
  pendingIcon = null;
  posMarker = null;
  posOriginal = null;
  styleIsNew = false;
  polyMeasures = null;
  msMeasures = null;
  styleMixed = new Set();
  styleTouched = new Set();
  styleSnapshot = null;
  styleLivePreview = new Set();
  /* setTool(null) sees routeMeasurement already null and skips its own
     "cancel the in-progress route" branch (52-measure.js), so no
     recursive call back into closeStyleDialog happens here.           */
  if (closingLiveRoute) { routeMeasurement = null; setTool(null); }
}

/* ---------- Position controls ----------
   El formato (decimal o GMS) ya no es un toggle propio de este diálogo:
   sigue el ajuste GLOBAL `coordFormat` (panel Propiedades → Preferencias,
   43-points-editor.js), el mismo que ya usan el centro de un círculo y
   el editor de puntos de un polígono — antes era `posFormat`, un ⇅
   propio de este diálogo, de sesión y sin persistir; unificado a
   petición explícita, para que la notación se decida en un solo sitio.*/
function renderCoords() {
  $id("mk-lat").value = formatCoord(styleDraft.lat, true, coordFormat);
  $id("mk-lon").value = formatCoord(styleDraft.lng, false, coordFormat);
  markCoordValidity();
}
/* Flags out-of-range or unreadable text without blocking typing */
function markCoordValidity() {
  const lat = parseCoord($id("mk-lat").value, true);
  const lon = parseCoord($id("mk-lon").value, false);
  $id("mk-lat").classList.toggle("bad", !isFinite(lat));
  $id("mk-lon").classList.toggle("bad", !isFinite(lon));
  return { lat, lon };
}
/* El evento "drag" de Leaflet se dispara a la misma cadencia que
   mousemove; formatear y escribir en el DOM en cada evento repite el
   problema que ya se evitó en el cuadro de coordenadas del mapa. Mismo
   patrón aquí: una sola pintura por fotograma. invalidateGeo es una
   simple asignación y se queda fuera del rAF, sin esperar al frame.  */
let dragFrame = null;
function onMarkerDragged() {
  invalidateGeo(styleTargets[0]); /* la posición forma parte de la geometría */
  if (dragFrame) return;
  dragFrame = requestAnimationFrame(() => {
    dragFrame = null;
    if (!posMarker || !styleDraft) return; /* el diálogo pudo cerrarse antes de que llegara el frame */
    const p = posMarker.getLatLng();
    styleDraft.lat = p.lat;
    styleDraft.lng = p.lng;
    renderCoords();
  });
}
for (const id of ["mk-lat", "mk-lon"]) {
  $id(id).addEventListener("input", () => { if (styleDraft && posMarker) markCoordValidity(); });
}

/* Un campo VACÍO no es un valor: con varios nodos es la marca de "no
   coinciden", y leerlo como un cero o como el valor por defecto metería
   en el borrador algo que nadie ha escrito. Se conserva lo que hubiera. */
const numOr = (el, fallback) => (el.value === "" ? fallback : Number(el.value) || fallback);

/* Controls only touch the draft; the preview reflects it immediately */
function readMarkerControls() {
  Object.assign(styleDraft, {
    color: colorOf($id("mk-color")),
    size: numOr($id("mk-size"), styleDraft.size || DEFAULT_MARKER_STYLE.size),
    textSize: numOr($id("mk-text-size"), styleDraft.textSize || DEFAULT_MARKER_STYLE.textSize),
    textColor: colorOf($id("mk-text-color")),
    textAlways: $id("mk-text-always").checked
  });
  $id("icon-preview").src = iconUrl(styleDraft.icon, styleDraft.color, 20);
}
function readPolygonControls() {
  const mode = $id("pg-mode").value;
  Object.assign(styleDraft, {
    weight: numOr($id("pg-weight"), styleDraft.weight || 1),
    color: colorOf($id("pg-color")),
    opacity: Number($id("pg-opacity").value),
    /* "none" apaga las dos: ni contorno ni relleno, solo queda el nombre si
       se pide siempre a la vista. Con `!==` saldría true/true.            */
    stroke: mode === "both" || mode === "stroke",
    fill: mode === "both" || mode === "fill",
    fillColor: colorOf($id("pg-fill-color")),
    fillOpacity: Number($id("pg-fill-opacity").value),
    /* El nombre siempre a la vista, como el texto de un marcador: aquí
       es un tooltip permanente en vez del globo que sale al hacer
       click. Viaja dentro del estilo del trazo y se guarda con él.   */
    textAlways: $id("pg-text-always").checked
  });
}
function readMeasureControls() {
  /* `fill` no se lee de ningún control: no hay selector de modo. Sale
     del estilo de la medición (un círculo se rellena, una línea no) y
     se vuelve a decidir POR CAPA al aceptar, porque la selección puede
     mezclar líneas y círculos.                                        */
  Object.assign(styleDraft, {
    weight: numOr($id("ms-weight"), styleDraft.weight || 1),
    color: colorOf($id("ms-color")),
    opacity: 1, /* la medición no edita la opacidad del contorno: siempre opaco */
    fillColor: colorOf($id("ms-fill-color")),
    fillOpacity: Number($id("ms-fill-opacity").value),
    showLabels: $id("ms-show-labels").checked
  });
}
/* Un único punto de reparto de "vuelca los controles en el borrador":
   el selector de color y el botón Aceptar tenían cada uno el suyo, y
   añadir un tipo de nodo obligaba a acordarse de tocar los dos.      */
function readStyleControls() {
  if (styleKindOpen === "marker") readMarkerControls();
  else if (styleKindOpen === "polygon") readPolygonControls();
  else if (styleKindOpen === "measure") readMeasureControls();
  else if (styleKindOpen === "screening") readScreeningControls();
  else readImageOverlayControls();
}
for (const id of ["mk-size", "mk-text-size", "mk-text-always"]) { /* colours: openColorPicker */
  $id(id).addEventListener("input", () => { if (styleDraft) { readMarkerControls(); schedulePreview(); } });
}
for (const id of ["pg-weight", "pg-opacity", "pg-fill-opacity"]) { /* colours: openColorPicker */
  $id(id).addEventListener("input", () => { if (styleDraft) { readPolygonControls(); schedulePreview(); } });
}
for (const id of ["ms-weight", "ms-fill-opacity"]) { /* colours: openColorPicker */
  $id(id).addEventListener("input", () => { if (styleDraft) { readMeasureControls(); schedulePreview(); } });
}
$id("pg-mode").addEventListener("change", () => {
  if (!styleDraft) return;
  readPolygonControls();
  syncModeControls("pg-mode", ["pg-weight", "pg-color", "pg-opacity"], ["pg-fill-color", "pg-fill-opacity"], false);
  schedulePreview();
});
$id("pg-text-always").addEventListener("input", () => { if (styleDraft) { readPolygonControls(); schedulePreview(); } });
$id("ms-show-labels").addEventListener("input", () => { if (styleDraft) { readMeasureControls(); schedulePreview(); } });

/* Qué ha tocado el usuario, por delegación sobre la caja entera: así un
   control nuevo queda cubierto con solo aparecer en CONTROL_PROP, sin
   depender de acordarse de añadirle su escucha. Los colores y el icono
   no disparan `input` y avisan desde sus propios selectores.         */
for (const ev of ["input", "change"]) {
  styleBox.addEventListener(ev, e => touchControl(e.target), true); /* capture: antes que cada control */
}

/* ---------- Perímetro y área (solo lectura) ---------- */
/* Unidad de TODA medida de distancia y área: el perímetro y el área de
   un polígono, las medidas de una medición y las etiquetas que la
   medición pinta en el visor y en su fila del árbol. Arranca en millas
   náuticas, que es la unidad de trabajo en navegación aérea y marítima.
   Es un ajuste GLOBAL con un único control (panel Propiedades →
   Preferencias, 43-points-editor.js) y SÍ persiste entre sesiones
   (`dbSaveMeasureUnit`/`dbLoadMeasureUnit`, `32-geojson.js`) — antes
   era una preferencia de sesión suelta, con un <select> repetido en
   cada diálogo de polígono/medición; unificada a petición explícita.  */
let measureUnit = "nm";
/* Unidad de las ALTITUDES, independiente de la de distancias (pedido
   expreso: en aeronáutica la distancia va en NM y la altura en pies).
   Manda en las cifras de las cuadrículas de elevación, su lectura en el
   cuadro de coordenadas y el eje vertical del perfil de una ruta. Por
   defecto pies, lo que ya proponía la calculadora para alturas con la
   distancia en NM. Persistente (`dbSaveAltitudeUnit`).               */
let altitudeUnit = "ft";
/* Longitud máxima de una ruta para obtener su perfil, en metros: acota
   la descarga y, sobre todo, lo que el perfil deja guardado en el árbol
   (una celda por cada una que recorre). Por defecto 10 NM. En metros
   escritos a mano (1852 por NM): METERS_PER_NM vive en 51-geodesy.js,
   que carga DESPUÉS (zona muerta temporal).                          */
const PROFILE_MAX_DEFAULT = 10 * 1852;
const PROFILE_MAX_MIN = 100;
const PROFILE_MAX_MAX = 100 * 1852;
let profileMaxM = PROFILE_MAX_DEFAULT;
/* Frequency (MHz) of the Fresnel ellipsoid of a route profile
   (63-route-profile.js): a global setting, in the «Elevación y perfil» tab
   of Propiedades. 1090 MHz by default. It lives here and not in the
   profile's file because Propiedades (43) reads it and the profile loads
   AFTER (temporal dead zone).                                           */
const FRESNEL_FREQ_DEFAULT = 1090;
const FRESNEL_FREQ_MIN = 1, FRESNEL_FREQ_MAX = 300000;
let fresnelFreqMHz = FRESNEL_FREQ_DEFAULT;
let polyMeasures = null;   /* {area, perim} en m/m² del polígono abierto, o null */
function renderPolyMeasures() {
  if (!polyMeasures) return;
  /* Una línea tiene LONGITUD; solo un contorno cerrado tiene perímetro */
  $id("pg-perim-label").textContent = polyMeasures.open ? trc("de una línea", "Longitud") : tr("Perímetro");
  $id("pg-perimeter").textContent = fmtUnitDist(polyMeasures.perim, measureUnit);
  /* area === null: anillo sin cerrar (algunos JSON), no hay área que mostrar */
  $id("pg-area-row").hidden = polyMeasures.area === null;
  if (polyMeasures.area !== null) {
    $id("pg-area").textContent = fmtUnitArea(polyMeasures.area, measureUnit);
  }
}
/* Refresca el diálogo de propiedades EN VIVO mientras se arrastra,
   borra o inserta un vértice de ESTE polígono — el mismo patrón que
   refreshOpenMeasureDialog usa para una medición. Llamado desde
   applyVertexEditRings en cada cambio; sin esto, editar un vértice con
   el diálogo abierto solo se vería en el mapa hasta cerrarlo y volver a
   abrirlo. No hace nada si el diálogo está cerrado, mostrando otro
   nodo, o una selección múltiple (el perímetro/área es de cada uno).  */
function refreshOpenPolygonDialog(li) {
  if (styleDialog.hidden || styleTargets.length !== 1 || styleTargets[0] !== li) return;
  polyMeasures = polygonMeasures(li);
  $id("pg-measures").hidden = !polyMeasures;
  if (polyMeasures) renderPolyMeasures();
}
/* Ajuste GLOBAL (panel de Propiedades, 43-points-editor.js), ya no un
   <select> repetido en cada diálogo — reportado: aunque la preferencia
   ya era única por debajo, tenerla en dos sitios distintos sugería que
   cada uno tenía la suya. Repinta al momento lo que esté a la vista
   (el propio diálogo de polígono/medición, si está abierto, y las
   etiquetas del visor): es una PREVISUALIZACIÓN en vivo del panel de
   Propiedades, que decide si de verdad se persiste al pulsar Aceptar
   (ver renderPropsPrefsTab/togglePropsDialog).                        */
function setMeasureUnit(unit) {
  measureUnit = unit;
  renderPolyMeasures();
  renderMeasureValues();
  refreshMeasureLabels();
  refreshProfileChart(); /* eje de distancias del perfil, si está abierto */
  refreshScreeningPanels();
}

/* Igual que setMeasureUnit, para las altitudes: previsualización en vivo
   desde Propiedades, que decide al Aceptar si se guarda.              */
function setAltitudeUnit(unit) {
  altitudeUnit = unit;
  refreshElevCells();
  refreshProfileChart();
  refreshScreeningPanels();
}

/* ---------- Medidas de una medición (solo lectura) ---------- */
let msMeasures = null; /* {circle, route, dist, area, brg, legs} de la medición abierta, o null */

/* Refresca el diálogo de propiedades EN VIVO mientras se arrastra un
   extremo/waypoint de la medición que tiene abierta —el mismo patrón
   que applyVertexEditRings ya usa para el perímetro/área de un
   polígono—. Llamado desde updateMeasurement en cada recálculo; sin
   esto, arrastrar con el diálogo abierto solo se veía en el mapa,
   nunca en las cifras de la propia ventana, hasta cerrarla y volver a
   abrirla. No hace nada si el diálogo no está mostrando ESTA medición
   (cerrado, mostrando otro nodo, o una selección múltiple — la
   posición no se edita en bloque, así que ahí tampoco hay nada vivo
   que mostrar).                                                       */
function refreshOpenMeasureDialog(m) {
  if (styleDialog.hidden || styleTargets.length !== 1 || styleTargets[0]._measure !== m) return;
  msMeasures = measurementValues(m);
  renderMeasureValues();
}

function renderMeasureValues() {
  if (!msMeasures) return;
  /* Un círculo se describe por su RADIO, una ruta por su TOTAL, una
     línea por su distancia sin más.                                  */
  $id("ms-dist-label").textContent = msMeasures.circle ? tr("Radio") : msMeasures.route ? tr("Distancia total") : tr("Distancia");
  $id("ms-dist").textContent = fmtUnitDist(msMeasures.dist, measureUnit);
  /* Centro del círculo, pedido explícitamente: en el formato global de
     coordenadas (Propiedades), igual que la posición de un marcador.  */
  $id("ms-center-row").hidden = !msMeasures.circle;
  if (msMeasures.circle) {
    $id("ms-center").textContent = `${formatCoord(msMeasures.center.lat, true, coordFormat)}, `
      + formatCoord(msMeasures.center.lng, false, coordFormat);
  }
  /* Solo el círculo tiene perímetro propio: la ruta ya enseña su
     «Distancia total» en la primera fila.                              */
  $id("ms-perim-row").hidden = !msMeasures.circle;
  if (msMeasures.circle) $id("ms-perim").textContent = fmtUnitDist(msMeasures.perim, measureUnit);
  $id("ms-area-row").hidden = msMeasures.area === null;
  if (msMeasures.area !== null) {
    $id("ms-area").textContent = fmtUnitArea(msMeasures.area, measureUnit);
  }
  /* La orientación de un círculo es el rumbo centro → borde (el punto
     que se arrastra para cambiar el radio). Va SIEMPRE en grados: no es
     una distancia y la unidad elegida no le afecta. Una ruta no tiene un
     único rumbo: esa fila se oculta y en su lugar se desglosa por tramo,
     más abajo.                                                         */
  $id("ms-bearing-row").hidden = msMeasures.brg === null;
  if (msMeasures.brg !== null) $id("ms-bearing").textContent = `${msMeasures.brg.toFixed(1)}°`;
  $id("ms-legs-row").hidden = !msMeasures.route;
  if (msMeasures.route) {
    const legs = $id("ms-legs");
    legs.textContent = "";
    msMeasures.legs.forEach((leg, i) => {
      const row = document.createElement("div");
      row.className = "dlg-note";
      row.textContent = tr("Tramo {n}: {dist} · {brg}°", { n: i + 1, dist: fmtUnitDist(leg.dist, measureUnit), brg: leg.brg.toFixed(1) });
      legs.appendChild(row);
    });
  }
}
/* The largest range the dialog takes: 250 NM, or the file's if it has less
   (known once its model is read).                                          */
let screeningRangeMax = 0; /* set when the dialog opens: 74-screening-layer.js loads after this file */
function screeningRangeBound(M) {
  screeningRangeMax = Math.min(SCR_RANGE_MAX, M.rangeM);
  $id("ss-range").max = +(screeningRangeMax / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
  if (styleDraft && styleDraft.range > screeningRangeMax) {
    styleDraft.range = screeningRangeMax;
    if (!styleMixed.has("range")) $id("ss-range").value = +(screeningRangeMax / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
  }
}

/* Single mode: the end and the step are grey, and the end copies the start */
function applyScreeningLevelMode() {
  const steps = $id("ss-steps").checked && !$id("ss-steps").indeterminate;
  $id("ss-fl-end").disabled = $id("ss-fl-step").disabled = !steps;
  if (!steps && !styleMixed.has("flEnd")) $id("ss-fl-end").value = $id("ss-fl").value;
}
/* What the fields say once the draft has been cleaned (an end below the start,
   a step that would draw more than SCR_LEVELS_MAX levels, a range out of its bounds) */
function showScreeningFields() {
  $id("ss-fl").value = styleDraft.fl;
  $id("ss-fl-end").value = styleDraft.flSteps ? styleDraft.flEnd : styleDraft.fl;
  $id("ss-fl-step").value = styleDraft.flStep;
  $id("ss-range").value = +(styleDraft.range / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
}
/* A unit changed in Propiedades with the dialog open: the range field and the table follow */
function refreshScreeningDialogUnits() {
  if (styleDialog.hidden || styleKindOpen !== "screening" || !styleDraft) return;
  $id("ss-range-label").textContent = tr("Alcance ({unit})", { unit: POLY_UNIT_LABEL[measureUnit] });
  $id("ss-range").max = +(screeningRangeMax / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
  if (!styleMixed.has("range")) $id("ss-range").value = +(styleDraft.range / POLY_UNIT_FACTOR[measureUnit]).toFixed(3);
  renderStyleAttrs();
}

/* A level, a step or a range that is not a number is not a value: the field
   falls back to what the draft has (numOr).                                */
function readScreeningControls() {
  /* not numOr: it reads a 0 as empty, and a cone of 0° (none) is a value */
  const read = (el, fallback) => (el.value !== "" && Number.isFinite(Number(el.value)) ? Number(el.value) : fallback);
  const level = (el, fallback) => Math.min(SCR_FL_MAX, Math.max(0, Math.round(read(el, fallback))));
  styleDraft.flSteps = $id("ss-steps").checked;
  styleDraft.fl = level($id("ss-fl"), styleDraft.fl);
  if (styleDraft.flSteps) {
    styleDraft.flEnd = Math.max(styleDraft.fl, level($id("ss-fl-end"), styleDraft.flEnd));
    styleDraft.flStep = Math.min(SCR_FL_MAX, Math.max(1, Math.round(read($id("ss-fl-step"), styleDraft.flStep))));
    const span = styleDraft.flEnd - styleDraft.fl;
    if (span / styleDraft.flStep + 1 > SCR_LEVELS_MAX) styleDraft.flStep = Math.ceil(span / (SCR_LEVELS_MAX - 1));
  } else {
    styleDraft.flEnd = styleDraft.fl;
  }
  styleDraft.cone = Math.min(SCR_CONE_MAX, Math.max(0, read($id("ss-cone"), styleDraft.cone)));
  /* the range is never 0: an empty or zero field keeps the one the draft has */
  const typed = read($id("ss-range"), 0) * POLY_UNIT_FACTOR[measureUnit];
  if (typed > 0) styleDraft.range = Math.min(screeningRangeMax, typed);
  if (SCR_MODES.includes($id("ss-mode").value)) styleDraft.mode = $id("ss-mode").value;
  styleDraft.color = colorOf($id("ss-color"));
  styleDraft.strokeOpacity = Number($id("ss-stroke-opacity").value);
  styleDraft.fillColor = colorOf($id("ss-fill-color"));
  styleDraft.fillOpacity = Number($id("ss-fill-opacity").value);
}
for (const id of ["ss-fl", "ss-fl-end", "ss-fl-step", "ss-cone", "ss-range", "ss-stroke-opacity", "ss-fill-opacity"]) {
  $id(id).addEventListener("input", () => {
    if (!styleDraft) return;
    if (id === "ss-fl") applyScreeningLevelMode(); /* in single mode the end follows the start */
    readScreeningControls();
    if (id === "ss-fl" && !styleDraft.flSteps) styleTouched.add("flEnd");
    schedulePreview();
  });
  /* leaving a field shows what was kept of it */
  $id(id).addEventListener("change", () => { if (styleDraft) { readScreeningControls(); showScreeningFields(); } });
}
$id("ss-mode").addEventListener("change", () => {
  if (!styleDraft) return;
  readScreeningControls();
  syncModeControls("ss-mode", ["ss-color", "ss-stroke-opacity"], ["ss-fill-color", "ss-fill-opacity"], false);
  schedulePreview();
});
$id("ss-steps").addEventListener("change", () => {
  if (!styleDraft) return;
  $id("ss-steps").indeterminate = false;
  styleTouched.add("flEnd"); styleTouched.add("flStep");
  applyScreeningLevelMode();
  readScreeningControls();
  showScreeningFields();
  schedulePreview();
});
/* The two panels open on the (single) coverage of the dialog; the dialog stays */
$id("ss-open-az").addEventListener("click", () => { if (styleTargets.length === 1) openScreeningAzimuth(styleTargets[0]); });
$id("ss-open-rad").addEventListener("click", () => { if (styleTargets.length === 1) openScreeningRadial(styleTargets[0]); });
function readImageOverlayControls() {
  styleDraft.opacity = Number($id("io-opacity").value);
}
$id("io-opacity").addEventListener("input", () => { if (styleDraft) { readImageOverlayControls(); schedulePreview(); } });

$id("style-cancel").addEventListener("click", () => closeStyleDialog(false));
/* Extraída del listener de "Aceptar" para que finishRoute (52-measure.js)
   pueda reutilizarla tal cual al terminar una ruta con doble click: debe
   comportarse exactamente como pulsar este botón, no como un Cancelar. */
function acceptStyleDialog() {
  if (!styleDraft) return;
  /* El nombre se aplica sea cual sea el tipo del nodo. Con varios, el
     campo va vacío y solo renombra si el usuario escribe algo: lo que
     se ve entonces es su marcador de posición, el resumen de los
     nombres que hay, y aceptar sin tocarlo no puede convertirlo en el
     nombre de todos.                                                 */
  const nombre = $id("mk-name").value.trim();
  if (styleTargets.length === 1) {
    setNodeName(styleTargets[0], nombre || styleTargets[0]._name);
  } else if (nombre) {
    for (const t of styleTargets) setNodeName(t, nombre);
  }
  readStyleControls();
  if (styleKindOpen === "marker" && posMarker) {
    const { lat, lon } = markCoordValidity();
    if (!isFinite(lat) || !isFinite(lon)) {
      navMessage(tr("Coordenadas no v\u00E1lidas: revise la latitud y la longitud."));
      return; /* keep the dialog open so the value can be fixed */
    }
    styleDraft.lat = lat;
    styleDraft.lng = lon;
    posMarker.setLatLng([lat, lon]);
    invalidateGeo(styleTargets[0]);
  }
  applyDraftToTargets();
  scheduleSave();
  closeStyleDialog(true);
}

/* Vuelca el borrador en cada nodo. Lo usan Aceptar y la vista previa en
   vivo: los cambios de estilo se ven en el mapa AL MOMENTO y Cancelar los
   deshace desde `styleSnapshot` (`restoreStyleSnapshot`). lat/lng viven en
   el borrador solo para el diálogo; son geometría, no estilo, y nunca
   llegan a `_mstyle`. Lo que no coincidía entre los nodos y nadie ha
   tocado se queda como estaba en cada uno (draftProps).                */
function applyDraftToTargets() {
  stylePreviewed = true;
  /* Base = estilo con el que se abrió el diálogo, no el que dejó la vista
     previa anterior: lo que deja de aplicarse (un selector cancelado sobre
     una propiedad mezclada) vuelve así solo al valor de cada nodo.     */
  if (styleKindOpen === "marker") {
    const pick = draftProps(["icon", "color", "size", "textSize", "textColor", "textAlways"]);
    for (const t of styleTargets) {
      t._mstyle = { ...DEFAULT_MARKER_STYLE, ...(styleSnapshot.get(t).mstyle || {}), ...pick };
      applyMarkerStyle(t);
    }
  } else if (styleKindOpen === "polygon") {
    const pick = draftProps(["weight", "color", "opacity", "fillColor", "fillOpacity", "textAlways"]);
    /* El modo son dos booleanos que viajan juntos: o se aplican los dos
       o no se toca ninguno. Con el modo mezclado y sin tocar, cada nodo
       conserva el suyo (un «Ninguno» no se le iguala a quien no lo pidió). */
    if (!styleMixed.has("mode") || styleTouched.has("mode")) {
      pick.stroke = styleDraft.stroke;
      pick.fill = styleDraft.fill;
    }
    for (const t of styleTargets) {
      t._style = { ...normalizePathStyle(styleSnapshot.get(t).style), ...pick };
      applyPolygonStyle(t);
    }
  } else if (styleKindOpen === "measure") {
    const pick = draftProps(["weight", "color", "fillColor", "fillOpacity", "showLabels"]);
    for (const t of styleTargets) {
      /* El relleno se decide por capa, no en el diálogo: una selección
         puede mezclar líneas y círculos, y un trazo abierto relleno
         obliga a Leaflet a cerrarlo por su cuenta (misma regla que
         clearFillOnOpenPaths aplica en la propia capa).              */
      t._style = { ...normalizePathStyle(styleSnapshot.get(t).style), ...pick,
        fill: t._measure.type === "circle" && styleDraft.fill !== false };
      applyPolygonStyle(t); /* una medición es un trazo más: mismo camino */
      t._measure.style = t._style; /* el registro pendiente lo serializa desde aquí */
      setMeasureLabelsVisible(t._measure, t._style.showLabels);
    }
  } else if (styleKindOpen === "screening") {
    const pick = draftProps(SCREENING_PROPS);
    for (const t of styleTargets) {
      Object.assign(t._screening, styleSnapshot.get(t).screening, pick);
      nodeLayer(t).update();
    }
  } else {
    const pick = draftProps(["opacity"]);
    for (const t of styleTargets) {
      const op = "opacity" in pick ? pick.opacity : styleSnapshot.get(t).opacity;
      rasterState(t).opacity = op;
      const layer = nodeLayer(t);
      if (layer) layer.setOpacity(op);
    }
  }
}

/* Una repintada por fotograma: un deslizador o el arrastre en el espectro
   de color disparan decenas de eventos por segundo, y aplicar el estilo
   reconstruye iconos y tooltips.                                       */
function schedulePreview() {
  if (previewFrame || !styleDraft) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = null;
    if (!styleDraft) return;
    applyDraftToTargets();
    scheduleView3dRefresh(); /* the preview does not go through scheduleSave */
  });
}

/* Cancelar: cada nodo vuelve al estilo con el que se abrió el diálogo,
   por el mismo camino que la vista previa (los `apply*`). */
function restoreStyleSnapshot() {
  if (!styleSnapshot || !stylePreviewed) return;
  for (const [t, snap] of styleSnapshot) {
    if (styleKindOpen === "marker") {
      t._mstyle = snap.mstyle;
      applyMarkerStyle(t);
    } else if (styleKindOpen === "polygon") {
      t._style = snap.style;
      applyPolygonStyle(t);
    } else if (styleKindOpen === "measure") {
      t._style = snap.style;
      applyPolygonStyle(t);
      t._measure.style = t._style;
      setMeasureLabelsVisible(t._measure, normalizePathStyle(t._style).showLabels !== false);
    } else if (styleKindOpen === "screening") {
      Object.assign(t._screening, snap.screening);
      nodeLayer(t).update();
    } else {
      rasterState(t).opacity = snap.opacity;
      const layer = nodeLayer(t);
      if (layer) layer.setOpacity(snap.opacity);
    }
  }
  /* un guardado automático pudo coincidir con la vista previa */
  scheduleSave();
}

/* Vista previa de un selector de color del diálogo (lo llama
   `defaultColorPreview`, incluida la restitución al cancelar el
   popover): el color llega al mapa, y la propiedad cuenta como probada
   mientras difiera del original — así un selector cancelado sobre una
   propiedad mezclada devuelve a CADA nodo su propio valor. */
function previewColorControl(btn, hex) {
  if (!styleDraft) return;
  const prop = CONTROL_PROP[btn.id];
  if (prop) {
    if (hex === colorOriginal && !styleTouched.has(prop)) styleLivePreview.delete(prop);
    else styleLivePreview.add(prop);
  }
  readStyleControls();
  schedulePreview();
}
$id("style-accept").addEventListener("click", acceptStyleDialog);

/* ---------- Icon picker (Google Earth-like palette) ----------
   Rebuilt on each open so the previews use the colour currently in the
   dialog; MDI previews are coloured SVGs from the Iconify REST API and
   the Leaflet pin is its own PNG. Clicking only highlights an icon: it
   reaches the draft on "Aceptar" and the map on accepting the style.  */
function buildIconGrid(color) {
  const grid = $id("icon-grid");
  grid.innerHTML = "";
  for (const [group, names] of MDI_ICONS) {
    const h = document.createElement("h3");
    h.textContent = group;
    grid.appendChild(h);
    const box = document.createElement("div");
    box.className = "icons";
    for (const name of names) {
      const b = document.createElement("button");
      b.className = "icon-opt" + (name === pendingIcon ? " chosen" : "");
      /* «Ninguno» se llama por su nombre en la interfaz, no por su clave */
      b.title = name === NO_ICON ? tr("Ninguno (solo se ve el texto)") : name;
      const img = document.createElement("img");
      img.src = iconUrl(name, color, 24);
      img.height = 24;
      if (name !== LEAFLET_PIN) img.width = 24; /* the pin keeps its 25:41 */
      img.alt = b.title;
      b.appendChild(img);
      b.addEventListener("click", () => {
        pendingIcon = name;
        for (const other of grid.querySelectorAll(".icon-opt")) {
          other.classList.toggle("chosen", other === b);
        }
        previewIcon(name);
      });
      box.appendChild(b);
    }
    grid.appendChild(box);
  }
}
/* El icono también se ve en el mapa al pulsarlo en la rejilla; cancelar el
   selector devuelve el que había al abrirlo (`iconOriginal`).          */
let iconOriginal = null;
/* Sin icono y sin el texto fijo no se vería NADA del marcador: al elegir
   «Ninguno» se marca «Mostrar el texto siempre» si no lo estaba, y se
   desmarca de nuevo si luego se elige otro icono o se cancela el selector
   (`textAutoOn` recuerda que fue cosa nuestra, no del usuario).         */
let textAutoOn = false;
function syncTextForIcon(name) {
  const ta = $id("mk-text-always");
  if (name === NO_ICON && !ta.checked) {
    ta.checked = true; ta.indeterminate = false; textAutoOn = true;
  } else if (name !== NO_ICON && textAutoOn) {
    ta.checked = false; textAutoOn = false;
  }
  readMarkerControls();
}
function previewIcon(name) {
  if (!styleDraft) return;
  syncTextForIcon(name);
  styleDraft.icon = name;
  styleLivePreview.add("icon");
  $id("icon-preview").src = iconUrl(name, colorOf($id("mk-color")), 20);
  schedulePreview();
}
$id("icon-preview-btn").addEventListener("click", () => {
  if (!styleDraft) return;
  iconOriginal = styleDraft.icon;
  pendingIcon = styleDraft.icon;
  buildIconGrid(colorOf($id("mk-color")));
  iconPicker.hidden = false;
  fitInViewport(iconBox);
  focusDialog(iconBox);
});
function cancelIconPicker() {
  if (styleDraft && iconOriginal) {
    syncTextForIcon(iconOriginal);
    styleDraft.icon = iconOriginal;
    styleLivePreview.delete("icon");
    $id("icon-preview").src = iconUrl(iconOriginal, colorOf($id("mk-color")), 20);
    schedulePreview();
  }
  iconPicker.hidden = true;
  pendingIcon = null;
  releaseFocus();
}
$id("icon-cancel").addEventListener("click", cancelIconPicker);
$id("icon-accept").addEventListener("click", () => {
  if (styleDraft && pendingIcon) {
    styleDraft.icon = pendingIcon;
    /* El icono tampoco pasa por un control con `input`: se anota aquí,
       que es donde el usuario lo elige de verdad.                    */
    styleTouched.add("icon");
    if (textAutoOn) touchControl($id("mk-text-always")); /* el texto fijo que «Ninguno» necesita */
    textAutoOn = false;
    markMixedRow($id("icon-preview-btn"), false);
    $id("icon-preview").src = iconUrl(pendingIcon, colorOf($id("mk-color")), 20);
  }
  iconPicker.hidden = true;
  pendingIcon = null;
});

