/* ---------- «Novedades»: what changed since the version the user last ran ----------
   A window shown at startup with a short, non-technical summary of what
   each release brought (one line per change, grouped by version). It
   lists the releases after the version the user last opened and up to
   the one running now; the first time ever, everything since 2.0. The
   user closes it with «Cerrar» or the ×; ticking «No volver a mostrar…»
   keeps it closed until the next version, which shows it again with its
   own changes.

   WHATS_NEW is the source of those texts, newest first. Rules (see
   .claude/rules/whats-new.md):
   - Every PR that changes something a user sees adds its line to the
     entry "next" (creating it at the top after a release): a sentence for the user, not for a developer (what they
     can now do, or what works better), in Spanish inside N_() and with
     its English in the dictionary.
   - "next" is never shown. When a release is prepared, it is renamed to
     the new version (tests/whatsnew.js fails if package.json's version
     has no entry).                                                     */
const WHATS_NEW = [
  { version: "3.6.0", items: [
    N_("En la vista 3D, los edificios del Catastro se pueden colorear por su uso o por su antigüedad: elige «Color de los edificios» en Propiedades → Fuentes de datos."),
    N_("En la vista 3D, los edificios del Catastro pueden llevar la foto aérea de su tejado: marca «Tejados con la foto aérea (PNOA)» en Propiedades → Fuentes de datos."),
    N_("Un medidor con gráfica enseña cuánto tarda en dibujarse cada imagen del mapa, en 2D y en 3D: se activa en las preferencias avanzadas, pestaña «Interfaz»."),
    N_("Una prueba de rendimiento recorre Madrid en 3D durante un minuto, siempre igual, y da la media de fotogramas por segundo: así se ve cuánto cuesta cada opción. Está en la misma pestaña.")
  ] },
  { version: "3.5.0", items: [
    N_("Un track con horas, de un GPX o de un KML, se puede recorrer en el tiempo con el botón ⏱ de su fila: a la velocidad real o hasta 300 veces más rápido, saltando al momento que quieras."),
    N_("Al recorrer un track se puede ver solo una estela con lo último que ha hecho, de 30 segundos a 1 hora, con los puntos más antiguos más tenues."),
    N_("Se pueden recorrer varios tracks a la vez, cada uno en su sitio a la misma hora: selecciónalos y pulsa ⏱ en uno de ellos."),
    N_("Al añadir o borrar puntos de un track, los demás conservan su hora."),
    N_("Los recorridos con hora de un KML (los tracks de Google Earth) ya se cargan, y un track con horas se exporta a KML de la misma forma. Si a algún punto le falta la hora, KITE avisa al cargarlo."),
    N_("La lista de puntos de un track enseña la hora de cada uno, tal como viene en el archivo, y se puede corregir."),
    N_("Cualquier línea o ruta puede tener horas: con «Poner horas…» dices cuándo sale y a qué velocidad va, o cuándo llega, y ya se puede recorrer en el tiempo."),
    N_("Al señalar una estrella en la vista 3D, un asterisco junto al nombre de la constelación indica que la estrella no forma parte de su dibujo."),
    N_("La vista 3D levanta los edificios al acercarte: los de OpenStreetMap o, en España, los del Catastro, que tiene más detalle (se elige en Propiedades → Fuentes de datos)."),
    N_("Si quieres ver la altura de un edificio de la vista 3D al pasar el ratón, marca «Mostrar datos de la capa de edificios» en Propiedades → Fuentes de datos."),
    N_("En la vista 3D, un clic selecciona una capa y la resalta, y el botón derecho abre sus atributos y propiedades."),
    N_("Los mapas base se pueden cambiar sin salir de la vista 3D."),
    N_("El cielo de la vista 3D tiene de día nubes con volumen, distintas cada vez que abres KITE; se ven al inclinar la cámara hacia el horizonte."),
    N_("Una línea fina verde en lo alto del mapa dice cuánto falta para que la vista esté completa, y si tarda, cuánto tiempo queda."),
    N_("Al exportar a KML una capa con altitud, Google Earth la dibuja a su altura aunque no hayas elegido el modo de altitud; antes la pegaba al suelo.")
  ] },
  { version: "3.4.0", items: [
    N_("En la vista 3D se puede mirar hacia el cielo sin quedar pegado al suelo: con la inclinación al tope, sigue arrastrando hacia arriba (o pulsa Mayús + ↑)."),
    N_("Las estrellas de la vista 3D se ven más naturales: cada una con su brillo y su color, y solo las más brillantes con halo."),
    N_("Al señalar una estrella en la vista 3D ya no se enciende una constelación que no es la suya o que queda lejos de ella."),
    N_("En la vista 3D la brújula señala siempre el norte sin deformarse, y debajo hay un indicador nuevo con la inclinación de la cámara: púlsalo para ver desde arriba."),
    N_("El botón para salir de la vista 3D dice ahora «Cerrar Vista» en lugar de «2D».")
  ] },
  { version: "3.3.0", items: [
    N_("Un .zip con varios KML (o con KML y KMZ mezclados) carga todos, cada uno en la carpeta de su directorio, y un .zip con un solo KML ya no se confunde con los restos de macOS.")
  ] },
  { version: "3.2.0", items: [
    N_("Se puede cargar un .zip que contiene varios KMZ en carpetas, como el que produce berta-web: las carpetas del zip pasan a ser carpetas del árbol y cada KMZ entra en la suya.")
  ] },
  { version: "3.1.0", items: [
    N_("La vista 3D tiene cielo: de día con nubes y calima, de noche con las estrellas reales de la hora y el lugar, el sol y la luna. Se puede forzar día o noche."),
    N_("En la vista 3D, al pasar el ratón por una estrella del cielo de noche aparecen su nombre y su constelación, y se dibujan las líneas de la figura."),
    N_("El terreno de la vista 3D sale del MDT del IGN que hayas elegido en Propiedades, con más detalle cuanto más te acercas, y la cámara se puede inclinar casi hasta el horizonte."),
    N_("El botón que pliega el panel de navegación ya no se mueve al pulsarlo, así que se acierta siempre."),
    N_("Un polígono o una línea extruidos se ven mejor: además de las paredes, baja una línea del color del contorno desde cada vértice."),
    N_("La chuleta de atajos incluye lo que hace el ratón en la vista 3D: arrastrar, la rueda y el doble clic.")
  ] },
  { version: "3.0.0", items: [
    N_("Se puede arrastrar un archivo .scr de PREDICT para ver la cobertura de un radar a uno o varios niveles de vuelo, con dos paneles: el horizonte por azimut y la línea de vista."),
    N_("La cobertura de un radar admite el estilo de un polígono (contorno, relleno, los dos o ninguno) y tiene su propia pestaña «Coberturas»."),
    N_("El estilo de un polígono o de una cobertura deja en gris los controles de lo que no se dibuja."),
    N_("El panel de línea de vista de una cobertura se acerca a lo que cubre."),
    N_("En la lista de puntos de un polígono se puede poner la misma altitud a todos los vértices de una vez."),
    N_("Un polígono se puede extruir hasta el suelo desde su lista de puntos, para que la vista 3D lo pinte como un cubo."),
    N_("Vista 3D (botón «3D» del visor o Mayús+3): las capas activas a su altitud sobre el relieve del terreno, para mirar, sin editar.")
  ] },
  { version: "2.10.0", items: [
    N_("Se ve la leyenda de un KML o KMZ (la imagen fija en la pantalla del visor, un ScreenOverlay), que antes se perdía sin avisar.")
  ] },
  { version: "2.9.0", items: [
    N_("Se pueden ver los GeoTIFF que definen su propia proyección (estereográfica, Lambert, Albers…) en vez de nombrar un código EPSG, como los que abre Google Earth.")
  ] },
  { version: "2.8.2", items: [
    N_("Los itinerarios vuelven a funcionar: openrouteservice ha cambiado su dirección y KITE usa ya la nueva."),
    N_("La clave de openrouteservice tiene un ojo para verla entera y, debajo, una línea que dice cómo termina y cuántos caracteres tiene."),
    N_("Los rótulos de un KML (puntos sin icono, solo con su nombre) se ven aunque su carpeta esté plegada, también al recargar.")
  ] },
  { version: "2.8.1", items: [
    N_("Los marcadores de un KML conservan el color, el tamaño y la forma (punto, cuadrado, estrella o triángulo) de su icono, y no enseñan su nombre si el KML lo oculta."),
    N_("Cuando se acumulan muchos avisos fijos, el botón «Aceptar» se queda siempre a la vista en vez de salirse de la pantalla.")
  ] },
  { version: "2.8.0", items: [
    N_("El buscador del panel enseña lo que hay dentro de una carpeta que coincide, admite varias palabras (también las de las carpetas de arriba) y marca en cada nombre lo que has escrito."),
    N_("Al quitar la búsqueda, lo que hayas seleccionado entre los resultados se queda a la vista, con sus carpetas desplegadas.")
  ] },
  { version: "2.7.0", items: [
    N_("La lista de mapas base sigue abierta al añadir, modificar o borrar una capa propia, también al cancelar."),
    N_("La ficha de información se reduce a sus pestañas aunque se le haya cambiado el tamaño, y lo recupera al volver a enseñar una ficha."),
    N_("La configuración de los mapas base (orden, activación, opacidad, capas propias y color de fondo) se guarda en un archivo con 💾 y se carga arrastrándolo al panel de navegación."),
    N_("La versión y el enlace a GitHub se ven siempre a la derecha de la línea inferior del mapa, aunque los créditos de los mapas no quepan."),
    N_("Itinerarios entre dos puntos en coche, en bicicleta o a pie, con su distancia y su tiempo, desde el menú del botón derecho y con su clave de openrouteservice (HeiGIT)."),
    N_("Las ventanas, y la ficha que recuerda su sitio, se abren siempre enteras dentro del navegador aunque la ventana sea ahora más pequeña."),
    N_("Con la casilla «Preferencias avanzadas» de Propiedades aparecen, en rojo, pestañas para ajustar tiempos, topes y tolerancias que antes eran fijos.")
  ] },
  { version: "2.6.0", items: [
    N_("La ficha de información es más tranquila: al pasar el ratón por muchos elementos ya no cambia con cada uno, y las fichas en las que te detienes quedan como pestañas que puedes volver a mirar y fijar."),
    N_("Todos los marcadores, formas y mediciones tienen su ficha, con su posición o sus medidas, aunque no traigan atributos."),
    N_("La ficha recuerda dónde la dejaste y de qué tamaño."),
    N_("Capas base propias: añade, renombra o elimina tus propios servidores de teselas o WMS desde el panel de mapas base."),
    N_("Esta ventana de novedades, que aparece al abrir una versión nueva.")
  ] },
  { version: "2.5.0", items: [
    N_("Artículos de Wikipedia cercanos: desde el menú del botón derecho, los artículos de la zona aparecen como marcadores con su resumen y un enlace al artículo.")
  ] },
  { version: "2.4.0", items: [
    N_("El buscador del panel filtra el árbol mientras escribes y deja solo lo que coincide, sin distinguir mayúsculas ni tildes."),
    N_("Con varias capas seleccionadas, la casilla y la lupa de una de ellas actúan sobre todas a la vez."),
    N_("La interfaz responde al instante al pulsar y respeta la preferencia del sistema de reducir el movimiento.")
  ] },
  { version: "2.3.0", items: [
    N_("Los polígonos con altura aparecen como obstáculos en el perfil de una ruta, que indica si tapan la línea entre las dos torres."),
    N_("Los archivos KML muy grandes ya no bloquean la página al cargarlos ni al volver a abrir la aplicación."),
    N_("Buscar unas coordenadas deja un marcador en «Lugares» y acerca el mapa a ese punto."),
    N_("El pin, los anillos de alcance y el sector se colocan con un clic en el mapa, y los anillos y el sector tienen su propio botón en la barra."),
    N_("Se puede desplazar el mapa mientras se dibuja un polígono o una ruta."),
    N_("La ventana de propiedades de una capa incluye la lupa para encuadrarla y el botón para borrarla."),
    N_("Botones A− y A+ para cambiar el tamaño de las cifras de elevación."),
    N_("La lista de mapas base se cierra al pulsar fuera de ella."),
    N_("El tamaño máximo de un KMZ se puede ajustar en Preferencias."),
    N_("Las tablas de atributos dejan más sitio a los valores."),
    N_("Los KML exportados ocupan bastante menos cuando las capas llevan fichas con formato.")
  ] },
  { version: "2.2.0", items: [
    N_("El buscador de lugares entiende coordenadas, en grados decimales o en grados, minutos y segundos."),
    N_("Deshacer y rehacer (Ctrl+Z y Ctrl+Y) también funcionan con el mapa seleccionado.")
  ] },
  { version: "2.1.0", items: [
    N_("El CSV del perfil de una ruta incluye las torres, la línea de vista y la zona de Fresnel."),
    N_("Tras recargar, el menú del botón derecho vuelve a ofrecer «Mostrar perfil» sobre una ruta.")
  ] },
  { version: "2.0.1", items: [
    N_("Los CSV del perfil y de la tabla de atributos siguen el idioma de la interfaz, para que la hoja de cálculo los abra bien.")
  ] }
];
/* The first time ever, the window lists everything after this version */
const WHATS_NEW_FIRST = "2.0.0";
const VERSION_RE = /^\d+\.\d+\.\d+$/;

function compareVersions(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

/* The released entries after `since` and up to `current`, newest first.
   "next" (and anything that is not a version) never passes.           */
function whatsNewEntries(list, since, current) {
  return list.filter(e => VERSION_RE.test(e.version)
      && compareVersions(e.version, since) > 0 && compareVersions(e.version, current) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/* What was saved is foreign input (another version, a tampered database) */
function validWhatsNewRecord(r) {
  if (!r || typeof r !== "object") return null;
  if (typeof r.shownFor !== "string" || !VERSION_RE.test(r.shownFor)) return null;
  if (typeof r.since !== "string" || !VERSION_RE.test(r.since)) return null;
  if (typeof r.dismissed !== "boolean") return null;
  return { shownFor: r.shownFor, since: r.since, dismissed: r.dismissed };
}

/* Decides, from what was saved, whether to show the window and from which
   version to list. Same version as last time: the same list, unless the
   user ticked «No volver a mostrar…». A newer version: from the one the
   user last ran, so the changes in between are not lost if they skipped a
   release; nothing saved (or a downgrade): since WHATS_NEW_FIRST. The
   record to keep is returned with it (`fresh`: it has to be saved).    */
function whatsNewPlan(saved, current) {
  if (!VERSION_RE.test(current)) return null;
  if (saved && saved.shownFor === current) return saved.dismissed ? null : { since: saved.since, record: saved, fresh: false };
  const since = saved && compareVersions(saved.shownFor, current) < 0 ? saved.shownFor : WHATS_NEW_FIRST;
  return { since, record: { shownFor: current, since, dismissed: false }, fresh: true };
}

/* DOM, bound the first time it opens (no DOM work when the file loads) */
let whatsNewUiCache = null;
let whatsNewRecord = null; /* the record of what is on screen, to save «No volver a mostrar» */
function whatsNewUi() {
  if (whatsNewUiCache) return whatsNewUiCache;
  const dialog = $id("whats-new");
  const box = dialog.querySelector(".dlg-box");
  setupDialog(box, { modal: true });
  makeDialogMovable(box);
  $id("whats-new-close").addEventListener("click", closeWhatsNew);
  whatsNewUiCache = { dialog, box, body: $id("whats-new-body"), dismiss: $id("whats-new-dismiss") };
  return whatsNewUiCache;
}
const isWhatsNewOpen = () => !!whatsNewUiCache && !whatsNewUiCache.dialog.hidden;

/* Plain text throughout: the texts are ours, but textContent costs nothing */
function renderWhatsNew(ui, entries, since) {
  ui.body.textContent = "";
  const intro = document.createElement("p");
  intro.className = "dlg-hint";
  intro.textContent = tr("Lo nuevo desde la versión {version}:", { version: since });
  ui.body.appendChild(intro);
  for (const entry of entries) {
    const head = document.createElement("h3");
    head.textContent = tr("Versión {version}", { version: entry.version });
    const list = document.createElement("ul");
    for (const item of entry.items) {
      const li = document.createElement("li");
      li.textContent = tr(item);
      list.appendChild(li);
    }
    ui.body.append(head, list);
  }
}

function openWhatsNew(entries, plan) {
  const ui = whatsNewUi();
  whatsNewRecord = plan.record;
  renderWhatsNew(ui, entries, plan.since);
  ui.dismiss.checked = false;
  ui.dialog.hidden = false;
  ui.body.scrollTop = 0;
  fitInViewport(ui.box);
  focusDialog(ui.box);
}

/* «Cerrar», the × and Escape all come here: the box decides whether the
   window comes back at the next start.                                 */
function closeWhatsNew() {
  if (!isWhatsNewOpen()) return;
  const ui = whatsNewUiCache;
  ui.dialog.hidden = true;
  releaseFocus();
  if (ui.dismiss.checked && whatsNewRecord) {
    dbSaveWhatsNew({ ...whatsNewRecord, dismissed: true }).catch(() => { /* not saved: it shows again */ });
  }
  whatsNewRecord = null;
}

/* Called at the end of the boot (99-boot.js). On a phone the «Mejor desde
   un ordenador» notice may be on screen: the window waits for it to close
   instead of stacking on it. The browser tests set `__kiteSkipWhatsNew`
   (tests/browser/_browser.mjs, stubTiles): a window at every start would
   cover what they click; browser/whats-new.mjs asks for it.            */
async function showWhatsNewAtBoot() {
  if (window.__kiteSkipWhatsNew) return;
  let saved = null;
  try { saved = await dbLoadWhatsNew(); } catch { /* nothing saved: as the first time */ }
  const plan = whatsNewPlan(saved, VERSION);
  if (!plan) return;
  const entries = whatsNewEntries(WHATS_NEW, plan.since, VERSION);
  if (!entries.length) return;
  if (plan.fresh) dbSaveWhatsNew(plan.record).catch(() => { /* lists from the same version next time anyway */ });
  const open = () => openWhatsNew(entries, plan);
  if (!mobileDialog.hidden) mobileNoticeThen = open;
  else open();
}
