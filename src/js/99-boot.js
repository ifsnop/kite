/* ================= Arranque: restaurar el árbol guardado ================= */
(async () => {
  /* El tema antes que nada: con «Automático» el CSS ya acertó sin JS,
     pero quien lo fuerza contra el sistema vería un destello del otro
     tema mientras se lee lo demás.                                    */
  try {
    const theme = await dbLoadUiTheme();
    if (theme !== null) applyUiTheme(theme);
  } catch { /* automático */ }

  /* The settings tunable in Propiedades (04-tunables.js), early: the rest
     of the boot (messages, the tree, the info card) already reads them. */
  try {
    Object.assign(CFG, await dbLoadTunables());
    frameMeterSync();
  } catch { /* the defaults */ }
  try {
    advancedPrefs = await dbLoadAdvancedPrefs();
  } catch { /* advanced tabs hidden */ }
  /* The openrouteservice key (69-routing.js): without it the itinerary
     entries of the context menu are disabled with the reason. */
  try {
    orsKey = await dbLoadOrsKey();
  } catch { /* no key */ }

  /* En un móvil, el aviso de «mejor desde un ordenador» (o lo que se
     eligió la vez anterior): antes que nada para que no se vea el panel
     de 400 px desbordado mientras se lee el resto.                     */
  try {
    initPhoneLayout(await dbLoadMobileView());
  } catch { initPhoneLayout(null); }

  /* La vista primero: así el mapa aparece donde se dejó mientras el
     árbol, que puede tardar, se reconstruye por detrás. Un enlace a una
     vista (`#map=…`) manda sobre la guardada, y su ancla se quita en el
     acto para que recargar no la vuelva a aplicar.                    */
  const viewLink = parseViewHash(location.hash);
  if (location.hash.startsWith("#map=")) clearViewHash();
  try {
    const view = await dbLoadView();
    if (view) map.setView([view.lat, view.lng], view.zoom, { animate: false });
  } catch { /* sin vista guardada se queda la de por defecto */ }
  if (viewLink) {
    map.setView([viewLink.lat, viewLink.lng], viewLink.zoom, { animate: false });
    map.setBearing(viewLink.bearing);
  }
  viewRestoring = false;
  /* Los `moveend` del propio enlace llegaron con `viewRestoring` aún
     puesto y no se guardaron: lo que se abrió es lo que se recuerda.   */
  if (viewLink) scheduleViewSave();

  /* Tope de vértices editables interactivamente: depende del hardware
     de quien lo usa (ver VERTEX_EDIT_MAX_DEFAULT, 43-points-editor.js),
     así que sin valor guardado se queda con ese valor de partida.     */
  try {
    const max = await dbLoadVertexEditMax();
    if (max !== null) vertexEditMax = max;
  } catch { /* tope por defecto */ }
  try {
    const n = await dbLoadArcSegments();
    if (n !== null) arcSegments = n;
  } catch { /* segmentos por defecto */ }

  /* Unidad de medida y formato de coordenadas: ajustes globales, ahora
     persistentes (panel de Propiedades, ver "Persistencia (IndexedDB)"
     en CLAUDE.md).                                                    */
  try {
    const unit = await dbLoadMeasureUnit();
    if (unit !== null) measureUnit = unit;
  } catch { /* unidad por defecto (NM) */ }
  try {
    const unit = await dbLoadAltitudeUnit();
    if (unit !== null) altitudeUnit = unit;
  } catch { /* altitudes por defecto (pies) */ }
  try {
    const m = await dbLoadProfileMax();
    if (m !== null) profileMaxM = m;
  } catch { /* límite del perfil por defecto (10 NM) */ }
  try {
    const f = await dbLoadFresnelFreq();
    if (f !== null) fresnelFreqMHz = f;
  } catch { /* frecuencia de Fresnel por defecto (1090 MHz) */ }
  try {
    const mb = await dbLoadKmzMax();
    if (mb !== null) kmzMaxUncompressedMB = mb;
  } catch { /* tope de KMZ descomprimido por defecto (500 MB) */ }
  try {
    const step = await dbLoadElevFont();
    if (step !== null) elevFontStep = step;
  } catch { /* tamaño de las cifras por defecto */ }
  try {
    const g = await dbLoadInfoBox();
    if (g) applyInfoBox(g);
  } catch { /* the info card where it opens by default */ }
  try {
    const fmt = await dbLoadCoordFormat();
    if (fmt !== null) coordFormat = fmt;
  } catch { /* formato por defecto (decimal) */ }
  /* Solo la ELECCIÓN de fuentes: ningún servicio se consulta hasta la
     primera «Consultas › Elevación» (ver makeElevationSource).      */
  try {
    const sel = await dbLoadElevSources();
    if (sel !== null) elevSources = sel;
  } catch { /* fuentes por defecto (IGN) */ }
  try {
    buildingSource = await dbLoadBuildingSource();
    buildingInfo = await dbLoadBuildingInfo();
    buildingColour = await dbLoadBuildingColour();
    buildingRoofs = await dbLoadBuildingRoofs();
  } catch { /* the default source, without its data, its colours or its roofs */ }

  /* La credencial de Copernicus antes que los mapas base: sin ella la
     capa no puede ni construir su URL (ver shWmsUrl).                */
  try {
    const sh = await dbLoadSh();
    if (sh && validInstanceId(sh.instanceId)) shInstanceId = sh.instanceId.trim();
  } catch { /* sin credencial guardada la capa pedirá configurarla */ }

  /* The user's own base layers, before the saved state of the base maps:
     `applySavedBases` must find their ids to give back their order,
     opacity and the chosen WMS layer.                                  */
  try {
    for (const rec of await dbLoadUserBases()) addUserBaseLayer(rec);
  } catch { /* without the list, only the fixed layers */ }

  /* Color de fondo del mapa: antes de pintar el panel de mapas base,
     cuya primera fila lo muestra. Sin valor guardado se queda con el
     de por defecto (MAP_BG_DEFAULT, el mismo que ya trae el CSS).    */
  try {
    const bg = await dbLoadMapBackground();
    if (bg) setMapBackground(bg);
  } catch { /* color por defecto */ }

  /* Mapas base: primero lo guardado, luego se pintan y se encienden */
  try { applySavedBases(await dbLoadBases()); } catch { /* valores por defecto */ }
  /* Los mapas del enlace mandan sobre los guardados, y se guardan como
     lo que el usuario está viendo (scheduleBaseSave tras pintar).      */
  if (viewLink && viewLink.bases) setLinkBases(viewLink.bases, false);
  /* Una capa que exige credencial no puede quedarse encendida sin
     ella: se apaga en vez de fallar tesela a tesela.                 */
  for (const [id, st] of baseState) {
    const src = dynSource(st.def);
    if (st.on && src && src.blocked && src.blocked()) st.on = false;
  }
  renderBasePanel();
  for (const id of baseState.keys()) applyBaseLayer(id);
  if (viewLink && viewLink.bases) scheduleBaseSave();
  /* Capas dinámicas guardadas como encendidas: se valida la capa
     restaurada contra el catálogo real en cuanto llegue (puede haber
     dejado de publicarse), sin esperar a que se abra el panel.       */
  for (const st of baseState.values()) {
    const src = dynSource(st.def);
    /* A user tile layer has no catalog to discover (its source brings no
       `ensure`): `applyBaseLayer` already built it above.              */
    if (st.on && src && src.ensure) src.ensure();
  }

  let nodes = null, treeRead = false;
  try { nodes = await dbLoadTree(); treeRead = true; } catch { nodes = null; }
  if (nodes && nodes.length) await restoreTree(nodes);
  /* Wikipedia markers saved earlier still need their CC BY-SA credit (67-wikipedia.js) */
  if (nodes && wikipediaInRecords(nodes)) ensureWikipediaAttribution();
  if (nodes && routesInRecords(nodes)) ensureRouteAttribution(); /* itineraries: openrouteservice and OSM credit */
  /* Ortofotos COG que ya no nombra nadie (borradas en otra sesión): solo
     si el árbol se leyó de verdad; con un fallo de lectura, borrar
     sería tirar las de un árbol que sigue ahí.                       */
  if (treeRead) cleanOrphanRasters().catch(() => {});
  /* Hasta aquí el panel decía «Inicializando…». Ahora sí se sabe si no
     hay nada que enseñar. Se mira `rootUl`, no `nodes`: si el usuario
     ha soltado un archivo mientras se leía IndexedDB, ensureRootUl ya
     sustituyó el aviso y borrarlo dejaría su importación colgando de un
     <ul> desconectado.                                                */
  if (!rootUl) showEmptyMessage();
  /* What changed since the version the user last ran: once the tree is
     on screen, so the window is not shown over «Inicializando…».      */
  showWhatsNewAtBoot().catch(() => {});

  refreshStorageUsage();
  /* La memoria cambia sin que el árbol se toque, así que lleva su
     propio temporizador; el almacenamiento viaja con cada guardado. */
  refreshMemoryUsage();
  /* Sin cifra que refrescar —file://, o un navegador sin
     performance.memory— no se arma el temporizador: no hay nada que
     actualizar cada cinco segundos.                                 */
  if (memoryUsageText() !== null) setInterval(refreshMemoryUsage, MEMORY_REFRESH_MS);

  /* Pedir almacenamiento persistente: reduce el riesgo de que el
     navegador borre los datos si necesita liberar espacio          */
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  /* Lo último: el uso sin conexión es una mejora que no debe competir
     con el arranque (ni con la lectura de IndexedDB) por la red.     */
  initOfflineIndicator();
  registerOfflineWorker();
})();
