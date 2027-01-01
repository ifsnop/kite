# Pruebas de KITE Local

Los tests **extraen las funciones del propio `kitelocal.html`** y las
ejecutan en Node, de modo que comprueban el código que se entrega, no una
copia que pueda quedarse atrás.

`kitelocal.html` es un archivo **generado** desde `src/` (ver `build.js`).
Por eso `run-all.js` empieza comprobando que corresponde a las fuentes y
falla si no: si no, se probaría una versión vieja y pasarían pruebas que
no dicen nada del código recién escrito. Comprueba, no construye — un
runner que reescribe un archivo del repo ensucia el árbol de trabajo sin
avisar y enmascara justo ese error. Si falla: `npm run build`.

## Ejecutar

```bash
npm install                 # una sola vez (linkedom, @xmldom/xmldom, playwright)
npm run browser             # una sola vez, OPCIONAL: descarga el navegador (~300 MB)
npm run build               # src/ → kitelocal.html + kitelocal.min.html
npm test                    # toda la batería
npm run test:browser        # solo las de navegador
node tests/run-all.js --bench   # además, las mediciones
node tests/navtest.js           # una suite suelta
```

Las pruebas de **navegador** (`tests/browser/`) son opcionales en local
y obligatorias en el CI. `npm install` no descarga ningún navegador: si
no lo hay, esas suites se SALTAN con el comando para habilitarlas y
`npm test` sigue en verde, de modo que la batería funciona en cualquier
entorno. En el CI se instala y `KITE_REQUIRE_BROWSER=1` convierte ese
salto en fallo, para que la cobertura no se pierda en silencio. Si no se
puede descargar Chromium, `KITE_BROWSER=/ruta/al/chrome` usa cualquiera
que ya esté instalado.

Durante el desarrollo, `npm run watch` reconstruye al guardar y basta
con recargar el navegador.

`run-all.js` comprueba primero que `kitelocal.html` está al día
respecto de `src/`, luego hace un `node --check` del script incrustado y
después lanza cada suite. Devuelve un código de salida distinto de cero
si algo falla, así que sirve tal cual en un gancho de git.

## El tiempo en las pruebas

**Una prueba no espera un tiempo fijo y comprueba lo que pasó.** Con la máquina cargada un temporizador llega decenas de milisegundos tarde, o hasta un milisegundo ANTES de que `Date.now()` alcance el momento pedido, y una prueba que dependía de eso fallaba una de cada ocho veces (`toolstest.js`) o cuatro de cada doce con la máquina saturada (`lazytree.js`). Dos formas, según qué se quiera probar:

- **Lo que depende de la aritmética del tiempo** (cuánto le queda a una fila, qué pasa si el reloj avanza entre dos lecturas): un **reloj manual** (`makeClock` en `toolstest.js`). `Date.now`, `setTimeout` y `clearTimeout` se pasan a la función extraída como parámetros, igual que los demás stubs, y `advance(ms)` dispara los temporizadores vencidos en orden. Nada espera y el resultado no depende de la máquina. Admite `early` (los temporizadores disparan antes de tiempo, como pueden hacer Node y los navegadores) y `step` (cada lectura del reloj lo adelanta, el peor caso de dos lecturas a caballo de un milisegundo).
- **Lo que ES cuestión de tiempo en el navegador** (mantener una tecla, lo que pasa entre dos gestos): **tiempo virtual con `page.clock`** (`tests/browser/keyboard-nav.mjs`): `install()` da a la página `Date`, temporizadores, `requestAnimationFrame` y `performance.now` falsos, **`pauseAt()` los congela** (solo con `install` el reloj falso sigue corriendo a velocidad real y entra tiempo de verdad) y `runFor(ms)` los hace pasar, un fotograma de 16,7 ms tras otro; el teclado y el ratón siguen siendo reales. Los umbrales salen del modelo (la integral de `keyPanSpeed`, en `tests/view-keys.js`: 550 px a 1 s), no de un número a ojo.
- **Lo que debe verse con temporizadores REALES** (que una cadena de `setTimeout` llega a su fin): **sondear una condición con un tope generoso** (`waitUntil` en `toolstest.js`, `waitFor` en `lazytree.js`), nunca dormir un tiempo fijo. Una máquina lenta solo retrasa la respuesta, no puede convertir un acierto en fallo. Esperar un poco de más solo se admite en una comprobación NEGATIVA («no se solapan dos secuencias»), donde esperar más puede descubrir más llamadas pero nunca dar un falso fallo.

Comprobado: 150 ejecuciones de `toolstest.js` y 50 de `lazytree.js` con seis procesos de CPU compitiendo en cuatro núcleos, sin ningún fallo (antes, ~1 de cada 8 y 4 de cada 12).

## Qué cubre cada suite

Cada suite tiene aquí dos cosas, para que la salida de `npm test` y
este documento se puedan seguir la pista una a la otra:

- **Salida de `npm test`**: literalmente lo que la batería imprime
  para esa suite, en un bloque de código — primero la línea
  `── texto` con la que `run-all.js` la anuncia, y debajo la salida
  propia de la suite (lo que ella misma escribe con `console.log`,
  tal cual sale por la terminal). Quien vea fallar o pasar una suite
  puede buscar aquí ese mismo texto y encontrar la fila que le
  corresponde, sin adivinar. Dos suites (`repairtest.js`,
  `utmtest.js`) imprimen además una cifra medida en el momento (un
  tiempo en milisegundos, un error máximo): el texto de alrededor es
  fijo, la cifra varía de una ejecución a otra.
- **Qué cubre**: una explicación en prosa de qué comprueba la suite
  por dentro —qué funciones ejercita y qué caso concreto, a menudo un
  fallo real ya corregido, protege cada aserción—, con el detalle que
  la sola línea de cabecera no puede dar. Las de `browser/`
  necesitan un navegador de verdad (ver «Ejecutar»): son las últimas
  en correr y las que se saltan, sin fallar, cuando no hay ninguno.

**Este documento se actualiza en el MISMO cambio que la suite.** Casi
ningún cambio crea una suite desde cero: lo normal es ampliar una ya
existente con aserciones nuevas, y eso también cambia lo que esa suite
prueba. El apartado «Qué cubre» de abajo se actualiza a la vez —y el
bloque «Salida de `npm test`» también, si la salida por consola
cambia—, no en una pasada aparte ni solo si alguien lo pide
expresamente (ver el punto 6 de los principios en `CLAUDE.md`). Un
apartado que describe una suite más vieja que su código deja de servir
para lo que sirve este documento: que alguien pueda leer aquí qué
prueba una suite sin tener que abrirla.

### `kmltest.js`

**Salida de `npm test`:**
```
── Parseo de KML: espacios de nombres, estilos, geometrías
KML PARSER TESTS OK
NAMESPACE VARIANTS OK
POLYGON STROKE/FILL TESTS OK
KML MARKER STYLE TESTS OK
```

**Qué cubre:** Parseo de KML con prefijo, con espacio de nombres por defecto y sin ninguno; cadenas de `StyleMap` con ciclos; polígonos con agujeros; color `aabbggrr`. Y el estilo que recibe Leaflet frente al guardado: `polygonRenderStyle` (solo relleno → contorno de 1 px del color y la opacidad del relleno sin tocar el estilo guardado; contorno y relleno, solo contorno y estilo vacío sin cambios, con los valores por defecto de Leaflet explícitos) y la opacidad del contorno en `normalizePathStyle` (1 si falta o es inválida). `polygonModeOf` traduce los dos booleanos al selector de cuatro opciones: «Contorno y relleno», «Solo contorno», «Solo relleno» y «Ninguno» (ni contorno ni relleno), y sin booleanos o con solo el contorno es el de siempre. **El estilo de marcador** (`IconStyle`/`LabelStyle`): el ejemplo notificado (`StyleMap` → punto verde, escala 0,5, `LabelStyle` de escala 0) da un círculo `#00ff00` de 21 px sin nombre fijo; una `LineStyle` sola o ningún estilo no dicen nada del marcador y el estilo de la línea se sigue resolviendo; un `<Style>` incrustado manda campo a campo sobre el compartido; el tamaño se limita a 12–64 y sin escala es el de por defecto; la forma sale del NOMBRE del archivo (punto o círculo, cuadrado, estrella, triángulo); una imagen sin equivalente se dibuja como círculo del color (o la gota sin color) y su dirección se anota; escala 0 es «Ninguno» (con su nombre, salvo `LabelStyle` de escala 0) y deja el tamaño por defecto; un valor roto se descarta sin lanzar. Y con el **archivo real** `tests/fixtures/msda-lemd-marker-styles.kml` (12 puntos con `styleUrl` sin `#`, una imagen sin equivalente a 1,2 ×, dos rótulos con `<Icon></Icon>` vacío a escala 0 y dos líneas con `<Style>` incrustado): 17 placemarks (15 puntos y 2 líneas), los 12 círculos verdes de 21 px, la gota de 49 px con una sola imagen anotada, los rótulos como «Ninguno» con nombre, los colores `aabbggrr` de las líneas sobre su estilo compartido, ninguna referencia externa; se comprobó que sin la resolución del `styleUrl` sin `#` fallan 17 comprobaciones. Imprime además `KML MARKER STYLE TESTS OK`.

### `repairtest.js`

**Salida de `npm test`:**
```
── Reparación de prefijos XML sin declarar
(KML sintético de 2.2 MB)
  reparación: 8 ms, prefijos: xsi
REPAIR TESTS OK
```

**Qué cubre:** Reparación de prefijos XML sin declarar (el fallo real de un KML de Google Earth), incluido el coste sobre un archivo grande.

### `htmltagstest.js`

**Salida de `npm test`:**
```
── Detección y limpieza de etiquetas tipo HTML en nombres de un KML
HTML-LIKE TAGS TESTS OK
```

**Qué cubre:** Quitar una etiqueta no deja otra hecha de los trozos de alrededor (`<<b>script>`: se repite hasta que no cambia). `hasHtmlLikeTags`/`stripHtmlLikeTags` (regla del usuario: un `<...>` cuenta como etiqueta si tiene alguna letra dentro, para no confundir un "<"/">" usado como comparación) contra un caso real (`A27<_bol><fnt scale="80">    </fnt></_bol>`, restos de un exportador); falso positivo aceptado y documentado (`"A < B and C > D"`); `kmlNamesHaveHtmlTags`/`stripHtmlTagsFromKmlNames` sobre un documento KML completo, incluido el nombre de una carpeta, no solo de un placemark.

### `dupetest.js`

**Salida de `npm test`:**
```
── Fusión de marcadores duplicados: mismo nombre y posición, en KML y en GeoJSON
DUPLICATE MARKER TESTS OK
```

**Qué cubre:** Fusión de marcadores duplicados —mismo nombre y misma posición—, en los DOS caminos de importación. KML (`findDuplicatePlacemarks`/`removeDuplicatePlacemarks`) y GeoJSON (`featureDupName`/`findDuplicateFeatures`/`removeDuplicateFeatures`), que antes no se miraba: un archivo entraba con sus duplicados dentro y sin preguntar. En el lado GeoJSON (el nombre sale de `composeFeatureName` con las claves elegidas, sin respaldo a `name`/`title`), tres trampas propias: las coordenadas van `[lng, lat]` (dos features con los números cambiados de sitio NO son el mismo punto, que es lo que delataría una lectura al revés), sin nombre en las properties no se agrupa —el «Elemento N» de respaldo lo da el índice y no dice nada— y la propiedad elegida en el selector de nombre es la que se compara. Y que el array se filtre EN EL SITIO: quien llamó ya tiene ese mismo array en la mano.

### `clamptest.js`

**Salida de `npm test`:**
```
── Coordenadas: validación y tolerancia de redondeo
CLAMP TESTS OK
```

**Qué cubre:** Validación de coordenadas y tolerancia de redondeo: se ajusta `180.00000044181039`, se rechaza una latitud de 32400.

### `parsecoords.js`

**Salida de `npm test`:**
```
── parseCoords en una sola pasada: idéntico al de siempre (aleatorias, hostiles, \\s carácter a carácter) y no cuadrático
PARSE COORDS TESTS OK
```

**Qué cubre:** `parseCoords` (`20-kml-geom.js`) se reescribió sin `split` para quitar 2,9 s a un KML de 309 MB. La suite lleva copiada la implementación ANTERIOR y exige el mismo resultado (posiciones, `.skipped` y el recuento de coordenadas ajustadas) con 38 entradas fijas (comas de más y de menos, `NaN`, `Infinity`, `0x10`, fuera de rango, espacios Unicode), 40 000 cadenas aleatorias y un anillo realista de 5 000 vértices con 15 decimales. `isSpaceCode` coincide con `/\s/` en los 65 536 códigos del plano básico. Y 800 000 caracteres de tuplas sin coma se leen en menos de 1,5 s (un `indexOf` sobre todo el texto sería cuadrático).

### `utmtest.js`

**Salida de `npm test`:**
```
── Conversión a UTM y husos
error máximo ida y vuelta: 47.086 mm
UTM TESTS OK
```

**Qué cubre:** UTM contra valores publicados, invariante del meridiano central, husos de Noruega y Svalbard, e ida y vuelta sobre una malla mundial.

### `daynight.js`

**Salida de `npm test`:**
```
── Iluminación día/noche: punto subsolar y elevación solar en fechas y puntos de referencia
DAYNIGHT TESTS OK
```

**Qué cubre:** Las funciones puras del efecto de iluminación real (61-daynight.js): `subsolarPoint` contra las declinaciones de referencia de los solsticios (±23,44°) y equinoccios (≈0°) de 2026, y la longitud subsolar cerca de 0° al mediodía UTC; `solarElevationDeg` en el propio punto subsolar (90°), su antípoda (-90°), a 90° de distancia angular sobre el ecuador (0°) y en los polos con el sol sobre el ecuador (0° en ambos); `sublunarPoint` contra el porcentaje de iluminación lunar real publicado por un servicio externo para el 2026-09-25 (luna gibosa creciente, ~97%, derivado aquí de la separación angular entre el punto subsolar y el sublunar) y contra la cota física de la declinación lunar (±~28,6°) en los doce meses de 2026. Y las horas del sol y crepúsculos de la ficha de un marcador (`sunTimes`, `solarNoonMs`, `fmtSunClock`, `utcOffsetLabel`, `sunTimesHtml`): Madrid en el solsticio de junio contra la salida/puesta/mediodía de referencia (comprobados también con el ángulo horario analítico), el orden de los cuatro niveles de crepúsculo, que cada cruce devuelto esté de verdad a la elevación que dice (±0,05°), Wellington (el día solar es el más cercano a `now`, no el de calendario), el sol de medianoche de Tromsø y la noche polar a −78° y −85° (`state` en vez de una hora falsa), el ecuador en el equinoccio, y el formato (redondeo al minuto, `(+1 d)`/`(−1 d)`, `UTC+5:30`). No prueba el shader WebGL ni las trayectorias/iconos que dibuja sobre el mapa (no son funciones puras, se verifican a mano en el navegador).

### `coordfmt.js`

**Salida de `npm test`:**
```
── Formato de coordenadas: decimal, GMS con espacios y GMS compacto
COORDINATE FORMAT TESTS OK
```

**Qué cubre:** Formato de coordenadas: grados decimales, GMS con espacios (campos editables) y GMS compacto en negrita (caja de coordenadas del visor), acarreo de segundos/minutos e ida y vuelta con `parseCoord`.

### `elevtest.js`

**Salida de `npm test`:**
```
── Elevaciones: catálogo de fuentes WCS por conjunto de datos, reintentos, ASCII o GeoTIFF, rejilla, unidades y cálculo del perfil
ELEVATION TESTS OK
```

**Qué cubre:** Cliente WCS de elevaciones y su catálogo de fuentes. Catálogo POR CONJUNTO DE DATOS: el IGN ofrece MDT05, MDT25 y MDT200 (`mdtCoverages(paso)` sobre las 17 coberturas reales deja solo las de su paso, geográficas primero; MDT25 nunca pide las de 5 m), MDS (las absolutas, no las normalizadas) y Digital Earth Africa solo `dem_cop_30`, con su propio tiempo máximo; cada fuente con `dataset` y `provider`, y los conjuntos del catálogo existen en los `SpatialDataSetIdentifier` (INSPIRE) del GetCapabilities real del IGN (Digital Earth Africa no declara ninguno). Nombre de las capas (`elevNodeName`: «Elevación 3 — MDT25 + MDS (IGN)», proveedores distintos cada uno con el suyo, perfil) y `nextNumberedName` contando números con sufijo « — …». Elección de la cobertura de celda más fina con lo que dice su DescribeCoverage (`offsetVector`, o `GridLimits` y extensión; a igualdad, la geográfica). Formato: ASCII antes que GeoTIFF, GeoTIFF solo si no hay ASCII, nunca un GeoTIFF de color. CRS en forma URL y en forma corta. DescribeCoverage REAL de Digital Earth Africa y cajas WGS84 de su GetCapabilities (Tenerife dentro, Madrid fuera). Texto de la elección para el registro (con el conjunto). Validación de la elección guardada (fuente retirada o el id anterior `ign-mdt` → la de por defecto, «Ninguna» legítimo, un tipo en el hueco del otro no se cuela). Reintentos: qué se reintenta (tiempo agotado, red, 429, 5xx) y qué no (excepción OGC, otro 4xx, cancelación); con `fetch` simulado, dos 503 y un acierto dan éxito al tercer intento con espera de 1 s y 2 s, fuera de cobertura es un solo intento y un tiempo agotado perpetuo se rinde tras 4. Preferencias: unidad de altitud y límite del perfil validados al leer (10 NM por defecto). Perfil de una ruta (lo puro): trozos de petición acotados en celdas con su margen y la escala de Mercator; muestras a media celda o menos con los vértices exactamente en la suma de los tramos; un punto por celda recorrida, en la distancia media de su recorrido, con huecos (celda sin dato, zona sin rejilla) fundidos; la lectura bajo el ratón salta huecos; diezmado por columnas que conserva el pico y corta en los huecos; marcas de eje redondas con sus decimales; la clave de la geometría de una ruta (estable, insensible al ruido por debajo de 7 decimales, distinta al mover un vértice); la posición en el mapa de cada distancia de la gráfica (inicio, mitad de tramo, vértice exacto, extremos, ángulo, y cada muestra de la curva en su sitio); malla de salida fija (celda por franja de latitud, al cm y a 1e-7°, MDT05 y MDS en la misma malla, cajas desplazadas que caen en la misma malla, una ya ajustada que no crece, teselas vecinas con borde común y la celda del punto siempre dentro); ventana de la gráfica (zoom con el ancla fija bajo el ratón, topes en la ruta entera y en el tope de zoom, una ruta más corta que el tope no se acerca, desplazar sin cambiar el zoom y parado en los extremos, lo visible más un vecino por lado; zoom del eje de alturas con ancla desde abajo, topes de anchura y sin topes de dominio; decimales de la lectura que distinguen un píxel en km y en NM); curva compacta para guardar; validación de un perfil guardado (basura, vértices decrecientes, sin series, desmesurado → descartado); celdas del árbol de un perfil (la malla que manda, el otro modelo en el centro con su diferencia, solo las recorridas con algún dato, sin la clave del modelo no consultado); el detalle de depuración de la descarga (tamaños legibles, resumen de la rejilla recibida con sus huecos y alturas, y de cada intento fallido su motivo —tiempo agotado, HTTP, excepción OGC con su código, fuera de cobertura sin reintento— y la espera que le toca, que ya no hay agotados los intentos). Excepciones OGC, con `ExtentError` e `InvalidSubsetting` como «sin dato». Rejilla ASCII y desde un ráster GeoTIFF decodificado. Retícula fija y clave de tesela; celdas que solo llevan el modelo consultado (también tras JSON); cifras de la celda en la unidad de altitud (`fmtHeight`, cuatro decimales en km/mi/NM) y nombre de la carpeta de sesión. Límite de longitud del perfil solo con mallas finas (`profileLimitApplies`: MDT05+MDS, MDT25 y Copernicus sí; MDT200 como única fuente no; MDT200+MDS de 5 m sí; solo el MDT200 lleva `coarse`). Curvatura terrestre (`profileCurve`: clásica 0 en las torres, L²/(8·k·R) en el centro —147,1 m a 100 km con k = 4/3—, parábola, negativa fuera de ellas, k = 1 sin refracción; tierra plana, el terreno intacto y la línea baja lo que sube la clásica; desde el inicio, 0 en la torre de inicio y −L²/(2·k·R) en la final; sin curvatura o modo desconocido, todo 0; **el despeje es idéntico en los modos, también fuera de las torres**), torres en vértices (`profileTowerSpan`: por defecto los extremos, orden invertido o igual, fuera de rango o no entero, sin estado) y extremos de la línea inicio–fin (`profileLosEnds`: manda el MDS, cae al MDT, salta los huecos de los extremos, con vértices intermedios toma el dato más cercano a cada uno); `profilePolylines` pasa la distancia a `yOf`. Celdas gruesas: `elevCellZoomUp` (5 m → 0, más finas → 0, 25 y 30 m → 2, 200 m → 5) y las bandas resultantes (MDT200: una línea en el 14, todas en el 15), y `elevLabelAnchor` (pequeña en su centro o sin cifra; grande en su centro o en el centro de lo visible; fuera, nada). Elipsoide de Fresnel (`fresnelRadius`: fórmula cerrada a 1090 MHz —26,2 m en el centro de 10 km—, 0 en los extremos y fuera, simétrico, la mitad con 4× la frecuencia, 0 sin frecuencia o longitud válidas). Frecuencia de Fresnel guardada (`validFresnelFreq`: 1090 MHz por defecto, de 1 a 300 000, extremos incluidos; 0, negativa, desmesurada, no numérica, otra versión o ausente: descartada).

### `arcgistest.js`

**Salida de `npm test`:**
```
── Servicios ArcGIS (MapServer): direcciones pegadas, catálogo real de ENAIRE, grupos y ciclos, extent, caja de tesela, URL de /export, ids de show:, registros ajenos y datos de una capa (/query: ficha real, recuento y páginas)
ARCGIS TESTS OK
```

**Qué cubre:** Lo puro de `66-arcgis.js`, sobre el código entregado y con el `?f=json` REAL de un servicio de ENAIRE como fixture (`tests/fixtures/arcgis-mapserver.json`, octubre de 2026: 28 capas de polígonos con id no contiguos, dos `tables` y `defaultVisibility` distinto por capa). **Direcciones** (`arcgisServiceBase`): la página del servicio, con `?f=json`, con una capa, con `/export` o `/identify` pegadas enteras, con espacios, con `#ancla` o `MAPSERVER` en mayúsculas dan la MISMA base, sin consulta (un `token` pegado no se conserva); `/query`, FeatureServer, ImageServer, WMSServer, otra ruta, texto suelto y vacío NO son un servicio (siguen el camino normal de descarga); http y una dirección con usuario y contraseña son un servicio inutilizable y se dice por qué. **Catálogo** (`parseArcgisCatalog`): las 28 capas del servicio real en el orden de la tabla de contenidos, sin las tablas, marcadas las de `defaultVisibility`, con datos todas (Query y Feature Layer); los hijos de un grupo cuelgan de él, un grupo con un hijo apagado no está entero y no ofrece datos, una capa dentro de un grupo apagado empieza apagada, un ciclo o una capa hija de sí misma se cortan, una huérfana va a la raíz, los id repetidos, no enteros o negativos se ignoran, la profundidad se corta en 10 y el tope es de 2 000 capas; el `{error}` del servicio (también 498/499: hace falta un token), lo que no es un MapServer, sin capacidad `Map`, sin `Query` y teselas de 256 si el servidor admite imágenes pequeñas. **Extent**: Web Mercator (102100 y 3857) a grados, 4326 tal cual, otro CRS sin extent, caja invertida o no numérica sin extent, y recorte al mundo del visor. **Teselas**: `tileBbox3857` da el mundo entero en z0 con 256 px y en z1 con 512 px (sin `zoomOffset`) y una tesela de z2 en su cuadrante; `arcgisExportUrl` con la URL exacta (precisión fija, `bboxSR`, `imageSR`, `size`, `dpi`, `show:`) y HiDPI. **`show:`**: solo las hojas marcadas, en orden del catálogo, nunca el id de un grupo. **Datos de una capa (`/query`)**: las URL de la ficha, el recuento y las páginas (todos los atributos, geometría en WGS84, orden estable por el campo identificador y desplazamiento/tamaño de página, sin filtro espacial ni simplificación, el campo de orden codificado); la ficha REAL de la capa TMA_CTA (`tests/fixtures/arcgis-layer10.json`: nombre, paginación, 2 000 por página y el campo OID sacado de `fields` porque no trae `objectIdField`), nunca más de 2 000 por página aunque el servidor admita más, un `maxRecordCount` absurdo, sin paginación o sin capacidades avanzadas, un campo de orden con forma rara que no se manda, y el campo con el que rotula el servidor (`arcgisLabelField`: `$feature.NAME_TXT` de `TMA_CTA_texto` y `CTR_texto` REALES, el script de Arcade de `TMA_CTA_texto_niveles` —el campo de una condición `isEmpty` no cuenta—, una capa sin regla, la forma `$feature["X"]`, la antigua `[X]`, un campo que no existe en la capa, una expresión sin campos o desmesurada, y basura entre las clases), y el rechazo de un servidor que no sabe GeoJSON (o no declara formatos), sin capacidad Query, un grupo, una capa ráster y un `{error}`; el recuento (válido, cero y los no válidos) y la unión de páginas (en orden, el indicador de corte en lo alto o dentro de `properties`, repetidas por `id` una sola vez, sin `id`, páginas que no son una FeatureCollection contadas sin romper, y sin páginas). **Errores**: texto del `{error}` con sus detalles y su código, acotado, y qué dijo el servidor en lugar de la imagen (`arcgisTileReason`: una imagen no es un fallo, el JSON de error viaja con HTTP 200, HTTP sin JSON, respuesta que no es imagen). **Registro ajeno** (`sanitizeArcgisRecord`): http, dirección con consulta (nunca se guarda un token) o con barra final, credenciales, sin capas, otro tipo, opacidad, extent y tamaño de tesela fuera de rango, atribución larga o que no es texto, id no enteros, negativos, de más de 32 bits o repetidos, hijos de otro tipo o basura, nombres largos, profundidad y diez mil hijos acotados, y un grupo no lleva `data`. Y qué capa es SOLO de rótulos (`arcgisIsLabelLayer`): las tres `*_texto` reales sí (por símbolo invisible o por nombre), una capa de datos con regla de rotulado y símbolos visibles (la «Elementos» de ENAIRE) no y su campo de rotulado sigue disponible para sugerirlo, relleno transparente con contorno visible no, «Contexto»/«Textos»/«Textura» no, y los renderizadores de valores únicos, rangos y grupos.

### `cadastretest.js`

**Salida de `npm test`:**
```
── Parcela catastral: direcciones y referencia validada, RCCOOR y GetParcel reales, agujeros y varias partes, Latin-1, excepciones OGC, entradas hostiles y lectura con tope
CADASTRE TESTS OK
```

**Qué cubre:** Lo puro de `65-cadastre.js`, sobre el código entregado y con respuestas REALES del Catastro capturadas con curl (`tests/fixtures/catastro-*.xml`, octubre de 2026): `Consulta_RCCOOR` de una finca de Madrid y de la calle (código 16, sin parcela) y `GetParcel` de la parcela `0443112VK4704C` (1377 m², 35 puntos) y su excepción OGC con HTTP 200. **Referencia**: `validRefcat` admite 14 caracteres alfanuméricos, normaliza a mayúsculas y rechaza vacíos, otra longitud, espacios, `&`, rutas y no-cadenas, porque es una entrada ajena que acaba dentro de una dirección. **Direcciones**: X es la longitud e Y la latitud, EPSG::4326, y una referencia con caracteres de dirección no llega a la URL. **Geometría**: el GML da «lat lon» y sale `[lon, lat]`; agujeros (anillo interior), varias partes (MultiPolygon), anillo sin cerrar (se cierra), `srsDimension` 3 (la altura se descarta) y los campos que faltan o no se leen (superficie, fecha) dan `null`, nunca NaN. **Hostil**: coordenada no numérica, NaN, infinita, latitud o longitud fuera de rango, `count` que no cuadra, valores impares, anillo de dos puntos, `srsDimension` 4, anillo vacío, sin partes, parte sin exterior, otro CRS (sin el orden de los ejes no se coloca nada), referencia inválida y el tope de vértices (20 000). **Excepción OGC**: lleva el texto del servicio y `owsCode`, que es lo que impide reintentarla. **Bytes**: ISO-8859-1 declarado (tildes y eñes), UTF-8, sin declaración, codificación desconocida y `ArrayBuffer`. **Lectura con tope** (`readCapped`): junta trozos, corta al pasarse aunque no haya `content-length`, cancela la lectura si el `content-length` miente y rechaza el declarado de más sin leer nada.

### `wikipediatest.js`

**Salida de `npm test`:**
```
── Nearby Wikipedia articles: validated coordinates, geosearch and extracts URLs, real responses (Madrid), in-200 API errors and exact transient codes, hostile data, text cleaning, safe card HTML, distance decimals, failure causes, saved-tree check and badge colour
WIKIPEDIA TESTS OK (165 checks)
```

**Qué cubre:** The pure part of `67-wikipedia.js`, on the shipped code and with REAL responses of the Spanish Wikipedia (`tests/fixtures/wikipedia-*.json`, November 2026: a geosearch around Puerta del Sol, the extracts of its first 20 pages and the transient `cirrussearch-too-busy-error` the service returned with HTTP 200). **Coordinates**: `wikipediaCoord` accepts numbers and numeric strings, wraps a longitude beyond ±180 and rejects null, NaN, infinities, empty strings and a latitude beyond ±90. **URLs**: geosearch (a radius of 10 m to 10 km that must be a whole number, anything else never reaches a URL; limit 100, `lat|lon`, `origin=*`, `formatversion=2`) and extracts (chunks of 20, `exintro`, `explaintext`, `exsentences`), for Spanish and English, and an unknown language never reaches a URL. **Responses**: `parseWikipediaGeosearch` keeps the order (nearest first), drops what has no title or no valid coordinates or is out of range, and a body with `error` inside an HTTP 200 raises the service's own text (the busy error is retryable, the others are not). **Hostile data**: HTML in titles and summaries, `javascript:` and quotes in titles, zero-width and control characters, huge texts and non-string values; the card is built with `escapeHtml` and its link comes from the title, encoded. **Distance**: `wikipediaDistance` gives three decimals in km, mi and NM and none in m and ft (17 m is «0.009 NM», not «0.01»), and an unknown unit falls back to metres. **The radius of the view** (`wikipediaRadius`): whole metres rounded up, the ends of the range valid, a view smaller than 10 m asks for the minimum, one wider than 10 km is capped at 10 km and says so, and an impossible reach (NaN, infinite, negative, not a number) is rejected instead of becoming a radius. **Failure causes** (`wikipediaWhy`: time-out, network, the service's text), the **transient codes** matched exactly (a code that merely contains «lag» is not retried), `wikipediaInRecords` (does a saved tree hold Wikipedia markers, for the credit at start-up) and the **badge** colour choice (`markerBadgeBackground`: light for a dark glyph, dark for a light one, light when unreadable).

### `docs.js`

**Salida de `npm test`:**
```
── Documentación: recuentos de suites, versiones, figuras, anclas y manifiesto de capturas; servidores del código frente al Anexo A del estudio y su política de contenido; atajos de la chuleta, menú contextual y ventanas frente al manual; y tests/README.md frente a run-all.js
DOCS TESTS OK
```

**Qué cubre:** La coherencia de `docs/`, del `README.md` de la raíz y de `DEVELOPMENT.md` (solo sus dos cifras, que hoy están en la hoja de ruta de `DEVELOPMENT.md`: «N suites» y «N JavaScript files» frente a `run-all.js` y a `src/js`; si falta una frase, falla), que el README y el manual enlacen `docs/pendientes-y-propuestas-kite-local.md` (la lista única de pendientes) y que exista, y de este documento, con comprobaciones puras sobre texto que además se ejecutan sobre copias ESTROPEADAS a propósito (una comprobación que no encuentra nada podría ser una que no funciona). **Recuentos**: las frases «N conjuntos de pruebas» y «N de N conjuntos» del estudio de seguridad coinciden con las entradas de `run-all.js` (sin `--bench`); si no hay ninguna frase, falla (reescribirla no puede desactivar la prueba). **Versiones**: la de la cabecera del manual y la «versión de la aplicación auditada» del estudio son la de `package.json`. **Figuras**: cada imagen del manual existe en `docs/img`, tiene texto alternativo y un pie «*Figura N.» en la línea siguiente, la numeración es seguida (con letras si dos comparten número) y ninguna imagen queda sin citar ni se cita dos veces. **Enlaces**: las anclas del índice (con la misma regla que GitHub, tildes incluidas) y las referencias «apartado X.Y» llevan a un título existente, en los dos documentos. **Manifiesto** (`docs/img/capturas.json`, lo escribe `npm run capturas`): toda figura está en él, cada imagen tiene el `sha256` anotado y la versión con que se generó (la de `package.json`, salvo las marcadas como externas, que no se regeneran), así que una captura tocada a mano o sin regenerar al subir de versión falla. **`tests/README.md`**: cada suite de `run-all.js` tiene su sección y su línea «── …» igual que la del runner. **Servidores** (Anexo A del estudio): con `acorn` se sacan los servidores de los literales de cadena y las plantillas de `src/js` (menos los iconos y los diccionarios), de `src/sw.js` y de `index.html` sin comentarios; todos tienen que estar en la primera columna de las tablas del Anexo A y ninguno del anexo puede estar sin usar (un comentario con una dirección no cuenta). **Política de contenido**: solo `img-src` y `connect-src` admiten `https:` abierto, ninguna fuente es `*` ni `http:`, todo host de la política está en el anexo y el anexo nombra las dos directivas. **Atajos**: las filas de `#shortcuts` de `index.html` y las tablas del apartado 8 del manual (cabeceras y filas, con las mismas palabras y en el mismo orden); la chuleta manda, es lo que ve el usuario. **Menú contextual**: cada etiqueta `label: tr("…")` de `CTX_MENU_ITEMS`, `layerCtxItems`, `ctxItemsFor` y `routeProfileCtxItem` (con sus submenús) aparece entre « » en el apartado 5 del manual. **Ventanas**: cada `dlg-overlay`/`dlg-float` de `index.html` tiene en `DIALOG_DOC` la frase con que el manual la describe (o una exención con su motivo), y una ventana nueva sin decidir falla. Todas llevan su prueba negativa y se comprobaron además estropeando a propósito cada una sobre los archivos reales (una fila del anexo, un servidor nuevo en un literal, un atajo retocado, una etiqueta sin comillas, una ventana nueva, `https:` en `script-src`, una fila nueva en la chuleta).

### `pnoahisttest.js`

**Salida de `npm test`:**
```
── PNOA histórico: descubrimiento de capas del WMS del IGN
PNOA HISTÓRICO TESTS OK
```

**Qué cubre:** `parseWmsCapabilities` sobre un recorte real del GetCapabilities del PNOA histórico del IGN: agrupa las capas seleccionables bajo sus grupos de título («PNOA anual», «PNOA10»), manda a un grupo «Vuelos históricos» las capas sueltas sin grupo propio, y excluye `infoVuelos` (capa de solo consulta, sin imagen) sin confundir el `<Name>` de un `<Style>` con el de la propia capa. `pnoaHistDefault` elige por defecto el año más reciente; `groupPnoaHistEntries` ordena «PNOA anual» por año descendente, deja «Vuelos históricos» en segundo lugar y coloca un grupo no anticipado («PNOA10») al final sin tenerlo hardcodeado. Un documento sin ninguna capa con `<Name>` devuelve `null`. Y `parseWmsServiceException` distingue el `ServiceExceptionReport` propio de WMS 1.3.0 del `ExceptionReport` de OWS que usa el WCS de elevaciones (mismo problema, dos esquemas de error distintos según el servicio), sin disparar nada ante una respuesta normal.

### `copernicustest.js`

**Salida de `npm test`:**
```
── Copernicus DEM: instance ID de Sentinel Hub y sus capas
COPERNICUS / SENTINEL HUB TESTS OK
```

**Qué cubre:** (también, con el `fetch` resuelto a mano sobre la función real) **cambiar la credencial con una consulta en vuelo**: la respuesta tardía de A no pisa el catálogo de B, ni deja catálogo con B aún en vuelo ni con la credencial borrada; el fallo de A no muestra su error con la credencial B ni suelta la consulta de B (una llamada mientras vuela reutiliza la suya); el error de B, la vigente, sí se guarda y permite reintentar; y si la credencial vuelve a ser A, su respuesta vale. Se comprobó que seis de estas comprobaciones fallan con el código anterior. Capa base de Copernicus DEM por Sentinel Hub: `validInstanceId` (UUID, con espacios alrededor, rechazando truncados y dígitos no hexadecimales); lectura de las capas de una configuración de usuario con `COP_WMS_OPTS` (lista plana, un solo grupo, sin exclusiones, sin confundir el `<Name>` de `<Style>`); y el `Invalid instance id` real del servicio, que llega con HTTP 400 y por tanto solo se puede leer del cuerpo.

### `userbases.js`

**Salida de `npm test`:**
```
── User base layers: addresses that can be used and why not, tile templates, default name and reading what was saved
USER BASE LAYERS TESTS OK
```

**Qué cubre:** The pure pieces behind the user base layers (`11-base-panel.js`). `userBaseUrlProblem`, for both types: only `https://` (no `http:`, other schemes, loose text or empty) and no user or password in the address, each with its reason; for a tile template, the placeholders Leaflet fills in (`{z}`, `{x}`, `{y}`, `{-y}`, `{s}`), in any order and also in the query (a WMTS in KVP form), an unknown one named in the reason, and `{z}`, `{x}` and `{y}` (or `{-y}`) required; in a WMS braces are not a template. `userTilesTemplate`: a base address gets `{z}/{x}/{y}.png` with a single slash (trailing slashes and spaces removed), a full template is kept as written. `userBaseDefaultName`: the server's host, also with a template. `userBaseRecord` (what the dialog and IndexedDB go through): name and address trimmed, a WMS loses its OGC parameters and takes the host as its name, the name capped at 80 characters, `tms` only with an exact `true` and never on a WMS, and an unknown type, an id that is not a user layer's (the fixed ones included) or a bad address give nothing. `validUserBases` (what was saved, foreign input): bad entries and repeated ids dropped in order, anything but a list gives nothing, and no more than `USER_BASES_MAX`.

### `whatsnew.js`

**Salida de `npm test`:**
```
── What's new window: its texts (versions, an entry for package.json, short sentences) and the decision of what to show from what was saved
WHATS NEW TESTS OK
```

**Qué cubre:** The «Novedades» window (`68-whats-new.js`). **Its texts** (`WHATS_NEW`), which a release depends on: every entry is an `x.y.z` version or «next», no repeated versions, «next» only at the top, released entries newest first, an entry for `package.json`'s version (a release without its notes fails: «next» has to be renamed), none above it, and every line a short sentence (trimmed, ≤ 220 characters, ending in a full stop). **What is listed** (`whatsNewEntries`): released entries after the version last run and up to the current one, newest first, never «next», by numbers (2.10 after 2.9). **The decision from what was saved** (`whatsNewPlan`): the first time, since 2.0 and with a record to save; the same version unticked, the same list again; the same version ticked, nothing; a newer version, shown again from the one last run even if it had been ticked; a downgrade, since 2.0; no real version, nothing. **Several versions skipped**: decision and listing together, as at startup: with the real table, last used 2.3.0 and opening 2.6.0 lists 2.6.0, 2.5.0 and 2.4.0; with a table that has 2.7.0, last used 2.4.0 lists 2.7.0, 2.6.0 and 2.5.0, last used 2.6.0 only 2.7.0, and no record everything down to 2.0.1. **A saved record** (`validWhatsNewRecord`) is foreign input: extra fields dropped, broken versions, odd `since` and a `dismissed` that is not a boolean rejected. And `compareVersions`, part by part.

### `tilediag.js`

**Salida de `npm test`:**
```
── Teselas de un servidor propio con error: qué dijo el servidor en lugar de la imagen
TILE DIAGNOSIS TESTS OK
```

**Qué cubre:** `tileFailureReason`, the reason a tile of a user base layer failed: una imagen no es un fallo (ni con parámetros en el tipo); el error OGC que viaja con HTTP 200 se lee del cuerpo (y gana al código HTTP), sin espacios alrededor; una excepción sin mensaje (la del codificador JPEG de GeoServer) lo dice en vez de quedar en blanco; sin excepción, un HTTP de error usa el texto de `describeHttp` (404, 5xx); un 200 con una página o sin tipo dice «respuesta X en vez de una imagen»; y un mensaje largo se corta a 200 caracteres.

### `customwms.js`

**Salida de `npm test`:**
```
── User WMS base layer: address, GetCapabilities and the server's layers
CUSTOM WMS TESTS OK
```

**Qué cubre:** A user WMS base layer (with a catalog): `validCustomWmsUrl` (only `https://`; rejects `http:`, other schemes, loose text, empty and addresses with a user and password); `normalizeCustomWmsBase` (removes spaces, the anchor and the OGC parameters even in capitals or from a whole pasted GetCapabilities/GetMap request, and keeps the server's own); `customWmsCapabilitiesUrl` (on a base with and without its own query, without a second `?`); `wmsCapabilitiesVersion` (1.3.0, 1.1.1 with a `WMT_MS_Capabilities` root, with a namespace prefix and single quotes; anything unknown goes back to 1.3.0); `wmsGetMapFormat` (PNG if `<GetMap>` has it, JPEG if it is all there is, the `image/jpg` alias, parameters and capitals ignored, another operation's formats not counted, PNG by default); `groupWmsEntries` (groups in the server's order) and `collectWmsLayers` with a server whose only layer is published as the root (and a root with children not duplicated).

### `navtest.js`

**Salida de `npm test`:**
```
── Navegación del árbol y selección por rangos
NAV TESTS OK
```

**Qué cubre:** Recorrido del árbol, colapsos anidados, ámbito de Inicio/Fin, rangos con Mayús y flechas laterales. `createFolderNode` ("Nueva carpeta"): sin cursor va a la raíz; sobre una hoja se coloca como hermano justo después; sobre una carpeta ya desplegada entra dentro, al final; sobre una carpeta colapsada la despliega (llamando a `ensureMaterialized`) y entra dentro, al final. `cursorAfterDelete` (borrar con × o Supr): tras borrar una hoja el cursor pasa a la siguiente fila visible; al borrar la última fila cae hacia atrás; al borrar una carpeta entera salta toda su rama en vez de entrar en ella; con varios nodos contiguos salta todos los que desaparecen; al borrar el árbol entero no queda dónde aterrizar (`null`); un ancla que no es una fila tampoco.

### `a11ytreetest.js`

**Salida de `npm test`:**
```
── Accesibilidad del árbol: role=group del <ul> raíz, aria-label de las casillas
A11Y TREE TESTS OK
```

**Qué cubre:** Accesibilidad del árbol (hallazgos de una auditoría con axe-core sobre el navegador real): `ensureRootUl` da `role="group"` al `<ul>` raíz (si no, `#tree` con `role=tree` queda con un hijo sin tipo válido, 3 violaciones en cascada); `setNodeName` mantiene el `aria-label` de la casilla —su único nombre accesible, ya que el `<label>` no lleva `for`— sincronizado al renombrar, incluido un renombrado sin cambios; `setSelCursor` mantiene `aria-activedescendant` de `#tree` apuntando a la fila con el cursor de teclado (único tabindex del árbol) y lo retira al perder el cursor.

### `selcorrect.js`

**Salida de `npm test`:**
```
── Selección: cursor y nodos de nivel superior
SELECTION CORRECTNESS OK
```

**Qué cubre:** Cursor único y `topLevelSelection` (lo contenido viaja con su ancestro). Y que seleccionar NO avisa de nada: ni «N nodos seleccionados» al pasar a dos o más (el aviso, `announceSelectionCount`, se retiró por ruido), ni al deseleccionar.

### `reporttest.js`

**Salida de `npm test`:**
```
── Informe de importación
REPORT TESTS OK
```

**Qué cubre:** Informe de importación: cargados, omitidos, agrupación de causas y cuándo exige lectura.

### `placemarklayertest.js`

**Salida de `npm test`:**
```
── buildPlacemarkLayer: un placemark sin geometría útil cuenta una sola vez; PolyStyle.outline no oculta una línea sin polígono
PLACEMARK LAYER REPORT TESTS OK
```

**Qué cubre:** `buildPlacemarkLayer` devuelve `{ group, reported }`: un placemark con una única geometría inválida avisa UNA vez (no dos, contando también el genérico de `buildKmlRecords`); uno sin geometría alguna deja `reported` en `false` para que ese genérico sí dispare; el caso con una geometría válida no avisa. También: `<PolyStyle><outline>0</outline></PolyStyle>` (`style.polyOutline`) solo se pliega en `stroke` cuando el placemark tiene de verdad un `<Polygon>` — una línea sola con ese mismo `<Style>` compartido no debe quedar con `stroke:false` (invisible sin ningún error; bug real de un KML de rutas aéreas).

### `newfeat.js`

**Salida de `npm test`:**
```
── Saneado de fichas, Ctrl+A y zonas de arrastre
NEW FEATURES OK
```

**Qué cubre:** Saneado del HTML de las fichas, Ctrl+A en dos pasos y zonas de arrastre.

### `topojsontest.js`

**Salida de `npm test`:**
```
── Conversión de TopoJSON a GeoJSON
TOPOJSON TESTS OK
```

**Qué cubre:** `topologyToGeoJson`: une los objetos con nombre de una topología en un único `FeatureCollection` (la conversión de arcos la prueba topojson-client, no nosotros).

### `cogtest.js`

**Salida de `npm test`:**
```
── Ortofotos COG: sistemas admitidos, GeoKeys, nivel y ventana, reparto de la tesela (máscara, nodata, alfa), modelos de elevación (rampa, sombreado, rango), blobs huérfanos y registros ajenos
COG TESTS OK
```

**Qué cubre:** Lo puro de las ortofotos COG (`64-cog.js`): la tabla cerrada de sistemas (`cogCrsDef`: ETRS89 UTM 28–38 (también como EPSG:3040–3050), WGS84 UTM 1–60 norte y sur con `+south`, REGCAN95, ED50 solo en los husos peninsulares, Web Mercator, WGS84, y null fuera de esos rangos); el EPSG de las GeoKeys (`cogEpsg`: el proyectado manda, 32767 no es un código, un modelo proyectado sin código no se toma por geográfico); qué vista general leer (`pickOverview`: la más basta que siga siendo tan fina como la tesela); la ventana con margen, recortada y null fuera de la imagen (`tileWindow`); el reparto de una tesela (`warpTile`: vecino más próximo sin mezclar colores, máscara y nodata transparentes, alfa propio respetado, fuera de la ventana transparente) y que `cogGridPoint` hace la misma cuenta; qué blobs no nombra nadie, contando las instantáneas de deshacer (`orphanRasterIds`); qué registro leído de fuera es válido (`validCogRecord`); qué deja fuera un `.kite.json` (`withoutCogNodes`, a cualquier profundidad); y que un COG dentro de una carpeta nunca desplegada se serializa igual (`serializePendingRecords`). De los modelos de elevación: la rampa de color (extremos, parada central, recorte y NaN), el sombreado (llano = sin(altitud de la luz), más claro hacia el noroeste, más oscuro al sureste, nunca negativo y menos pendiente con celdas mayores), el rango de altitudes válidas (`demRange`) y `warpDemTile` (color, nodata, máscara y vecinos sin dato). **A projection the file defines** (`cogUserCrs`, `cogCrs`; ProjectedCSType 32767 plus the method and its parameters as GeoKeys): the exact keys of the real `tests/fixtures/sesolles_1000ft.tif` give `+proj=stere +lat_0=40.5 +lon_0=-3.5 … +datum=WGS84`; the keys GDAL writes for each of the eleven supported methods (transverse Mercator, Mercator with scale or with a standard parallel, Lambert conformal conic with two parallels on ETRS89 as Lambert-93 and with one, Lambert azimuthal equal-area as EPSG:3035, Albers, azimuthal equidistant, stereographic, polar stereographic variant A as UPS and variant B as EPSG:3031, oblique stereographic → `sterea`, equirectangular) give their proj4 terms; libgeotiff's fallback order (natural origin before centre, the straight vertical pole longitude first, false easting before centre and false origin easting, stereographic reading only the scale at the natural origin); international and US survey feet (`+to_meter`, false origin converted to metres); a user-defined geographic system on the ETRS89 datum and a user-defined GCS on the WGS84 datum. Rejected, naming what the file brings: an unsupported method (by its GeoTIFF name, or its number), ED50 and a datum the file defines, a prime meridian other than Greenwich, angular units other than degrees, kilometres and a missing linear unit, a missing origin (never taken as 0°, as libgeotiff would), a latitude or longitude out of range, a scale of 0, NaN, Lambert 2SP without its second parallel, Mercator off the equator, polar stereographic neither on the pole nor with scale 1, an absurd false easting and a projection named by an EPSG code without parameters; a system with no method, or no GeoKeys, is «not georeferenced»; an EPSG code still goes through the table (`EPSG:25830`, and EPSG:2062 rejected by name).

### `shptest.js`

**Salida de `npm test`:**
```
── Shapefile: agrupar piezas, codificación del .dbf, sin .prj, datum ED50 y reproyección en su sitio
SHP TESTS OK
```

**Qué cubre:** Lo puro de importar un shapefile (`34-shp-import.js`), que llega en varias piezas: `groupShapefileParts` reparte lo soltado en orden de llegada —cada shapefile en el sitio de su `.shp`, piezas juntadas aunque cambien las mayúsculas, una pieza sin su `.shp` como huérfana con aviso, un `.shx` suelto sin aviso, y dentro de un zip la carpeta separa dos capas del mismo nombre—; `cpgEncoding` (UTF-8, 1252, «ANSI 1252», 88591, 65001, una etiqueta que ya entiende `TextDecoder`, y null para lo que no reconoce); `guessDbfEncoding` sin `.cpg` (UTF-8 válido o Windows-1252); `bboxLooksGeographic`, que decide si sin `.prj` las coordenadas pueden ser grados; `prjDatumFix`, que a un ED50 sin parámetros le pone los estándar DENTRO de su `DATUM` y respeta un `TOWGS84` propio o un ETRS89; `reprojectGeometry` en su sitio (polígono con agujero, punto, colección, y NaN para lo que no se proyecta); y las fechas del `.dbf` pasadas a texto. La lectura y la proyección de verdad van por CDN: las prueba `browser/shp-import.mjs`.

### `groundoverlaytest.js`

**Salida de `npm test`:**
```
── Overlays de KML: GroundOverlay (LatLonBox, assets del KMZ) y ScreenOverlay (leer sus tres puntos, CSS de la posición, validar lo ajeno)
GROUND OVERLAY TESTS OK
```

**Qué cubre:** GroundOverlay: `parseLatLonBox` (límites, rotación, tolerancia de redondeo) y `resolveKmzEntry` (ruta exacta y por nombre de archivo suelto dentro del zip). **ScreenOverlay, the legend of a KML** (an image fixed to the viewer; `20-kml-geom.js` and `64-screen-overlay.js`): `parseScreenOverlay` with the REAL element of the `300.kmz` that prompted it (`overlayXY` 0,0 fraction; `screenXY` 10, 40 pixels; `size` −1, −1), the defaults of the official KML schema (`vec2Type`: 1, 1, `fraction`) for a missing attribute and for an absent element, the image's own size when `size` is absent, `insetPixels`, what cannot be read (text, an unknown unit, `1e9`, `Infinity`) replaced by the default and counted, the rotation reported and a prefixed element; `cleanScreenVec` (a valid point passes, extra members do not travel on, and null, a string, a number as text, NaN, Infinity, beyond the bound, an unknown or missing unit and a name of `Object.prototype` are rejected); `screenOverlayCss` (the real legend: `left: 10px; bottom: 40px`, own size; centred and a quarter of the width with the ratio kept; the default anchors; `insetPixels` counted from the opposite edge; `0` keeping the ratio; a negative position); `sanitizeScreenOverlay` (a valid record, only the known members come out, the five image types accepted, and `javascript:`, html, **svg**, a space, a quote, an address, empty, no data, a number and null rejected as `dataUrl`; the size cap; no points, a bad unit, a NaN; an opacity out of range or text is 1 and 0 is valid; no name is «Leyenda»; a long name is cut).

### `bytesfmt.js`

**Salida de `npm test`:**
```
── Formato de tamaños: bytes/KB/MB/GB
BYTE FORMAT TESTS OK
```

**Qué cubre:** `fmtBytes`: las cuatro unidades (bytes/KB/MB/GB) y sus límites de tramo.

### `reordertest.js`

**Salida de `npm test`:**
```
── Orden de pintado: bringLayerToFront por tipo, reorderPaintOrder por árbol
REORDER TESTS OK
```

**Qué cubre:** Orden de pintado: `bringLayerToFront` despacha por forma de la capa (`bringToFront`, `eachLayer` recursivo, `getElement`+`L.DomUtil.toFront`); `reorderPaintOrder` recorre el árbol y trae al frente solo las capas activadas, en su orden, reflejando un reordenamiento del DOM sin pasar por Leaflet real.

### `pngnametest.js`

**Salida de `npm test`:**
```
── Nombre de archivo del PNG exportado: marca de tiempo con zero-padding
PNG FILENAME TESTS OK
```

**Qué cubre:** `pngTimestamp`: `YYYYMMDD-HHMMSS` con zero-padding en cada campo (mes, día, hora, minuto, segundo), medianoche como `000000`, y forma correcta al usar la hora actual por defecto.

### `geojsonnametest.js`

**Salida de `npm test`:**
```
── Propiedad-nombre de GeoJSON, tabla de properties y menú contextual con varias capas
GEOJSON NAME PICKER / CTX MENU TESTS OK
```

**Qué cubre:** («Poner horas…» only over lines, straight for one and as a submenu by name for several.) `geojsonFeatures`/`needsNamePicker`/`propsFingerprint`/`splitFingerprint`/`composeFeatureName`/`resolveFeatureName` (con ORIGEN, la huella de dos capas de un servicio con los mismos campos difiere entre capas y servicios y de la de un archivo cualquiera; sin origen es la de siempre; `splitFingerprint` la deshace, también con una clave con salto de línea o ilegible; elegir y recordar las propiedades que componen el nombre de un GeoJSON: se pregunta siempre que haya claves —no se asume `name`/`title`—, varias claves se unen con « / » en el orden elegido, las ausentes o vacías se omiten y sin ninguna sale «Elemento N»); `stringifyPropValue`/`propertiesTableHtml` (tabla de `properties` del panel de información, con escapado de entrada hostil); `ctxItemsFor` (menú contextual con una, ninguna o varias capas bajo el cursor: ítems directos frente a submenú) y las TRES envolturas que usa (`goToNodeAndBlink`, `showLayerInfoAndBlink`, `editPropertiesAndBlink`), extraídas de verdad y no stubeadas: que cada acción reciba la capa correcta y que las TRES la hagan parpadear, que con varias superpuestas es lo único que dice cuál se eligió. «Editar propiedades» (el acceso directo al diálogo de estilos desde el menú contextual, pedido explícitamente) solo aparece para una capa de tipo editable (`STYLE_EDITABLE_KINDS`, con `styleKind` stubeado por un `_kind` de mentira en el `li`): con una sola capa editable aparece directo y distinto de «Mostrar atributos»; con varias, solo lista las de tipo editable en su submenú. El clic derecho DE VERDAD sobre el mapa, y que abra el diálogo real, se prueba en `tests/browser/context-menu.mjs`.

### `cascadetest.js`

**Salida de `npm test`:**
```
── Cascada de visibilidad por lotes: cesión del hilo, doble toggle rápido, borrado a mitad
CASCADE TESTS OK
```

**Qué cubre:** `cascadeVisibility`/`setAllChecked`: cede el hilo cada `CASCADE_BATCH` casillas en carpetas grandes y no en las pequeñas, un doble toggle rápido sobre la misma carpeta deja el estado de la ÚLTIMA intención y llama a `scheduleSave` una sola vez, una carpeta borrada a mitad de cascada deja de tocar `rootGroup` en vez de resucitar capas, y ambas alcanzan también los registros pendientes (`li._pending`) de una carpeta nunca desplegada, no solo las filas ya materializadas.
También `beginCascadeFeedback`/`endCascadeFeedback` (el feedback inmediato que evita que el usuario, al no ver ningún cambio todavía, vuelva a pulsar la misma casilla): la casilla queda `disabled`+`hidden`, el spinner visible y la fila marcada `.cascading` de forma SÍNCRONA, en el mismo tick que la llamada a `cascadeVisibility` y antes de la primera cesión del hilo; se avisa al visor (`showCascadeStatus`) una sola vez aunque el nodo tenga varias cascadas superpuestas (el doble toggle rápido) y se deja de avisar (`hideCascadeStatus`) solo cuando la ÚLTIMA de ellas termina — verificado con el contador `_cascadeActive`, no con un booleano, que se rompería con la segunda cascada reentrante.

### `lazytree.js`

**Salida de `npm test`:**
```
── Construcción perezosa de filas para carpetas colapsadas (materializeRecords/ensureMaterialized)
LAZY TREE TESTS OK
```

**Qué cubre:** Construcción perezosa de filas para carpetas colapsadas: test diferencial (el mismo árbol construido con todo abierto y con una subcarpeta colapsada serializa exactamente igual); `ensureMaterialized` cede el hilo por lotes, cascada a una subcarpeta ya abierta y difiere una colapsada sin materializarla de más; una llamada reentrante no duplica filas; `subtreeBounds`/`findMatches` (`searchMatches`) + `resolveMatch` alcanzan capas dentro de una carpeta pendiente sin forzar su materialización salvo cuando hace falta llegar hasta una coincidencia; `serializeNode` sobre una carpeta pendiente no construye ninguna fila; `deleteNode` quita del mapa las capas marcadas que una carpeta pendiente escondía; `resolveRecordLi`/`wirePendingLayerEvents` resuelven un clic/hover sobre una capa pendiente a su `<li>` real y retiran el listener de espera al materializar (sin quedarse disparando por duplicado); `blinkLayer` (el parpadeo de identificación de "Ir al nodo en el panel") oculta/muestra la capa dos veces en orden, un parpadeo repetido cancela el anterior en vez de solaparse, y si el checkbox cambia mientras parpadea termina en su estado real en vez de forzarla visible.
**Carpetas a medio construir** (el filtro del panel, `materializeMatching`): `splitPending` conserva el orden de cada mitad y anota la posición original (`_pos`); construir solo lo elegido deja el resto en `_pending` (y recursa en las carpetas de dentro), y guardar da EXACTAMENTE lo mismo que antes de partir, en el mismo orden — también con una segunda construcción que se intercala, tras renombrar y borrar una fila construida, y con una fila creada después, que ya no se pierde y va al final; completar coloca el resto en su sitio (una carpeta hija a medias se completa por separado); si el usuario reordenó las filas a mano van como están y los pendientes detrás, sin perder ni repetir ninguna; sin coincidencias no se construye nada. Se comprobó que **falla sin** la fusión del guardado (5 comprobaciones).
El **parpadeo** de identificación (`blinkLayer`) se espera por CONDICIÓN (`waitFor`: hasta que su temporizador termina, con tope de 3 s) y no 38 ms fijos, que fallaban con la máquina ocupada; solo la comprobación negativa («un parpadeo repetido no se solapa») deja una pequeña espera extra. También `selectFolderLayers` (el botón ☑ de una carpeta): selecciona de una vez las capas de la rama, incluida la de una subcarpeta colapsada que `materializeSubtree` tiene que materializar primero, y no avisa del recuento.

### `treefilter.js`

**Salida de `npm test`:**
```
── Filtro del árbol, lo puro: normalización sin tildes ni mayúsculas, clave de filas y registros con su caché, palabras de la búsqueda y máscara por la ruta, dónde cae lo escrito (el resaltado) y el plan sobre registros pendientes
TREE FILTER TESTS OK
```

**Qué cubre:** Lo puro del filtro del árbol (`.claude/rules/tree-navigation-selection.md`), extraído del archivo entregado: `normSearch` (mayúsculas, tildes y la ñ, una e con tilde combinada o precompuesta, números y vacío, búsqueda dentro de las palabras), `rowKey` y `recKey` (la clave se calcula una vez, se rehace al renombrar y la de un registro no le añade campos), `searchTokens` (espacios de más, repetidas, sin tildes, como mucho ocho palabras), `tokenMask`/`maskMatches` (una palabra por bit; coincide quien lleva al menos una en su nombre y, con las de sus carpetas, todas), `highlightRanges` (dónde cae lo escrito en el nombre ORIGINAL: la ñ, una ñ descompuesta, varias palabras, solapes y contiguos fundidos, un carácter fuera del plano básico) y `planRecs` sobre registros pendientes: qué coincide, qué lleva una coincidencia dentro (`recWanted`) y qué enseñaría una carpeta que coincide, un nivel (lo guardado abierto sí, lo guardado cerrado no, y nada a través de una carpeta que no se ve); el «(n)» de una carpeta sin construir (`pendingMatches`) y que las marcas son de cada pasada. Que el filtro oculte, abra y deje el árbol idéntico lo prueba `tests/browser/tree-filter.mjs`; la construcción parcial y el guardado a medio construir, `tests/lazytree.js` (que también prueba `searchMatches` con varias palabras a través de registros pendientes).

### `pointsedit.js`

**Salida de `npm test`:**
```
── Editor de la lista de puntos: formato TSV, anillos, errores
POINTS EDITOR TESTS OK
```

**Qué cubre:** Editor de la lista de puntos de una capa de trazos: `pointsToText` (cabecera, tabuladores, altitud 0 cuando falta, un bloque por anillo separado por línea en blanco) y `textToPoints` (ida y vuelta, cabecera ignorada aunque venga repetida en medio al pegar dos veces, separación por comas/espacios/punto y coma, líneas en blanco de los extremos sin crear anillos vacíos, errores con su número de línea real, y 1000 puntos como tamaño objetivo). Also the hour column of a track: written as the file has it, read back, a new hour that is not ISO refused with its line.

### `msglog.js`

**Salida de `npm test`:**
```
── Avisos: fusión de repetidos con contador y registro de sesión
MESSAGE LOG TESTS OK
```

**Qué cubre:** Avisos del panel: `msgStamp` (relleno con ceros en todos los campos y medianoche exacta, el fallo que ya se dio en `pngTimestamp`); fusión de un aviso repetido en una sola línea con `×N` y una sola entrada de registro; lo que NO se funde (texto distinto, mismo texto con otro tono, o línea ya expirada); que el repetido reinicia el temporizador, cancela el anterior y no cambia de sitio; que un `sticky` no arma temporizador; que el registro sobrevive a que la línea desaparezca; el tope `MSG_LOG_MAX` perdiendo la más antigua; el contador de entradas sin ver (un repetido no cuenta); y `logText` (orden cronológico, marca completa, tono y `×N` con la marca de la última).

### `naming.js`

**Salida de `npm test`:**
```
── Autonumerado de formas dibujadas y mediciones
NAMING TESTS OK
```

**Qué cubre:** `nextNumberedName`: autonumerado de las formas dibujadas y las mediciones deducido de los nombres existentes (no de un contador, que se reiniciaría al recargar porque una forma vuelve por el camino genérico `t:"layer"`). Cubre la secuencia, que manda el máximo y no la cuenta (huecos), que cada familia va por su cuenta —incluida «Ruta», la medición multi-waypoint, con su propia serie independiente de «Línea»—, que una línea dibujada no reutiliza el número de una medición, el anclaje exacto del patrón (`Mi Línea 9` no cuenta como 9), los registros pendientes de carpetas nunca desplegadas —incluidos los anidados— y los nodos sin nombre.

### `measure.js`

**Salida de `npm test`:**
```
── Mediciones: estilo propio, medidas del diálogo, ruta multi-waypoint y renombrado sin perder la medida
MEASURE TESTS OK
```

**Qué cubre:** Mediciones: `defaultMeasureStyle` (una ruta nunca se rellena, un círculo sí y con relleno muy translúcido; cada tipo conserva su color y el contorno va siempre opaco); `capArea` —el área de un círculo es la del CASQUETE esférico, no πr²— coincidiendo con πr² a 1 km, quedando por debajo a 1000 km y dando medio globo para un cuarto de vuelta; `measurementValues` (un círculo da radio, área y el CENTRO —pedido explícitamente, `center: m.mOrigin.getLatLng()`— y ningún rumbo, una ruta el total y el desglose por tramo sin un único rumbo — la antigua herramienta "línea", de arrastre y siempre dos puntos, se retiró: una ruta de 2 waypoints la sustituye, ver el punto 4 del comentario de cabecera); `fmtUnitDist`/`fmtUnitArea` (las mismas funciones para el diálogo y para las etiquetas del visor; el área con el factor AL CUADRADO, con `METERS_PER_MILE` entre las constantes ahora comprobadas, la quinta unidad —millas terrestres— junto a m/km/ft/NM); `renderMeasureValues` (etiqueta Radio/Distancia total, conversión de unidad, rumbo siempre en grados, filas de área/rumbo/centro que se ocultan solas —el centro solo se muestra para un círculo, formateado con `formatCoord`/`coordFormat`, el mismo ajuste global de Propiedades—, y la fila de tramos de una ruta con un `<div>` por tramo, numerado `Tramo N: …` para poder correlacionarlo con la etiqueta del mismo tramo en el visor, que desaparece de nuevo al volver a un círculo); `updateMeasurement`/`updateRouteMeasurement`, que escriben la etiqueta —o una por tramo, numerada igual que en el diálogo, en una ruta— en la unidad elegida y con el mismo formato que el diálogo (el total de una ruta es la SUMA de los tramos, no la distancia origen-fin) y avisan a `refreshOpenMeasureDialog` en cada recálculo (con un stub que solo registra la llamada; la integración completa contra el diálogo de verdad la prueba `tests/browser/measure-dialog-live.mjs`), y `refreshMeasureLabels`, que al cambiar de unidad repinta tanto las filas del árbol como las mediciones de una carpeta nunca desplegada (`li._pending`), que están en el mapa sin fila; y `startRename` sobre una fila cuyo texto no es el nombre a secas —la regresión reportada: dejar el nombre igual, o cancelar con Escape, borraba la distancia de la fila—, más el caso normal de una capa sin medida. Arco: `circlePerimeter` (2πR·sin(r/R), coincide con 2πr a 1 km y queda por debajo a 1000 km), `arcPoints` (N segmentos son N+1 puntos, todos sobre el círculo, extremos en los rumbos esperados, horario, antihorario y de más de 180°) y `unwrapSweep` (el barrido sigue el movimiento del ratón: cruza el norte sin saltos, acumula más allá de 180° y nunca llega a la vuelta completa). El círculo enseña ahora perímetro y orientación (`measurementValues`/`renderMeasureValues`).

### `schemaupgrade.js`

**Salida de `npm test`:**
```
── Subida silenciosa de TREE_SCHEMA v6 a v7: measure.a/b a measure.waypoints
SCHEMA UPGRADE TESTS OK
```

**Qué cubre:** `upgradeMeasuresV6`, la única excepción a «lo que no corresponda a la versión actual se borra, no se migra»: una medición v6 con `a`/`b` sueltos sube a `waypoints` (array de 2, en el mismo orden) sin dejar los dos formatos a la vez, igual para línea que para círculo (no mira `mtype`); el resto del registro (nombre, `checked`, estilo) no se toca; alcanza mediciones anidadas dentro de carpetas colapsadas a varios niveles; un nodo `t:"layer"` no se altera; un registro que YA tiene `waypoints` (v7, o una ruta con más de 2) se deja tal cual sin inventar `a`/`b`; y un árbol vacío o sin mediciones no rompe nada.

### `splitsave.js`

**Salida de `npm test`:**
```
── Guardado en dos niveles: esqueleto y segmentos, ida y vuelta exacta, solo lo cambiado, copias compartidas, auto-reparación, lo que falta, y qué fundir al arrancar
SPLIT SAVE TESTS OK
```

**Qué cubre:** lo puro del guardado en dos niveles (`DB_VERSION` 5): `splitPayloads` saca la parte pesada de cada hoja (geometría y ficha de una capa, celdas de una cuadrícula, imagen de una superposición) a un segmento y deja un esqueleto sin ningún campo pesado pero con lo ligero intacto (`waypoints`, `mstyle`, `box`, `opacity`); `joinPayloads` lo recompone EXACTO (comparación canónica, tras una copia estructurada como la de IndexedDB) sin inventar una ficha vacía. Un segundo guardado sin cambios no escribe nada pesado; sin confirmar la transacción (`commitPayloads`), lo vuelve a escribir; si el segmento conocido ya no existe (otra pestaña lo limpió), la carga va al segmento nuevo. Una geometría nueva (como deja `invalidateGeo`) o solo una ficha distinta son cargas nuevas, y la ficha viaja con su geometría. Tres nodos con la misma geometría (pegar dos veces) comparten una entrada, y editar una copia la saca al segmento nuevo sin tocar las otras; misma geometría con distinta ficha son dos entradas. Mover una carpeta y borrar una capa solo cambian el esqueleto. Un `root` v8 con todo en línea pasa tal cual y no siembra nada. Una entrada que falta, o que no es de su tipo, quita esa hoja y se cuenta, sin tocar carpetas ni mediciones. Tras leer, el índice sembrado evita reescribir nada en el primer guardado. `segmentPlan` borra lo que nadie nombra, no toca un segmento grande y sano, funde uno con más muertas que vivas y varios pequeños (uno solo se deja), y `compactSegments` mueve solo lo vivo conservando las referencias compartidas.

### `vertexedit.js`

**Salida de `npm test`:**
```
── Edición interactiva de vértices de un polígono: arrastrar, borrar, mínimo por anillo, tope
VERTEX EDIT TESTS OK
```

**Qué cubre:** Las funciones de bajo nivel de la edición interactiva de vértices de un polígono ya creado —`beginVertexEdit`/`endVertexEdit`/`removeVertexEditPoint`/`insertVertexEditPoint`—, ajenas a QUIÉN las dispara (hoy, tener su diálogo de propiedades abierto; ver `tests/browser/vertex-select.mjs` para esa parte), con un Leaflet de mentira mínimo (`L.Polygon`/`L.Polyline` de verdad, para que `instanceof` distinga cerrado de abierto). Cubre: por debajo del tope se construye un manejador por vértice reutilizando `pathRings` (el mismo recorrido de anillos/partes que ya usa el editor de texto); en una geometría con agujero, el mínimo se exige POR ANILLO —el agujero no baja de 3 sin que el borrado del anillo exterior se vea afectado—, y lo mismo para insertar (cae en el anillo del manejador elegido, o al final del primero si no hay ninguno); cada arrastre/borrado/inserción se aplica y se guarda AL MOMENTO (`scheduleSave`, comprobado en cada caso); y por encima del tope configurado (`vertexEditMax`, con `VERTEX_EDIT_MAX_DEFAULT` como punto de partida) no se construye ningún manejador (solo queda el editor de texto) y se avisa una vez, nombrando la capa, cuántos vértices tiene y el tope vigente — comprobado también que el tope es de verdad configurable en caliente (`setVertexEditMax`), no una constante. En un ÚNICO anillo simple, borrar el vértice que dejaría un anillo cerrado por debajo de 3 ya NO bloquea: lo ABRE (pasa a línea, mínimo 2) y el borrado se completa, con aviso del cambio — probado con un sustituto mínimo de `convertVertexEditShape` (cambia la capa fake de clase sin tocar el DOM); el real reconstruye la capa (`setPathLayerClosed`) y el gesto de CERRAR (Mayús+clic en el primer vértice con el último seleccionado), la matriz completa de casos negativos (un polígono de 4 o 5 nunca se abre borrando; uno con agujero tampoco aunque el agujero llegue a 3) y que Cancelar revierte todo esto (antes no era edición diferida; ya lo es) se prueban de punta a punta en `tests/browser/vertex-select.mjs`. Mover un vértice ya NO exige Ctrl (`wireVertexEditHandle` pasa `requireCtrl=false` a `attachVertexDrag`, extraída aquí tal cual): el arnés declara `document`/`L.DomEvent.on`/`off` y `activeTool` de mentira porque el mousedown de prueba ya no se corta en el chequeo de Ctrl y llega hasta el final de la función real — el arrastre de verdad (con `page.mouse`) y que el doble click NO haga zoom en modo edición —ni durante el dibujo ni editando un polígono/ruta/círculo ya creado, ver `anyEditModeActive`/`refreshDoubleClickZoom`— se prueban en `tests/browser/vertex-select.mjs`. Also, on a GPX track, that deleting and inserting points keeps the hour of every other point, on a new Feature.

### `icons.js`

**Salida de `npm test`:**
```
── Iconos MDI empotrados: catálogo y tabla sincronizados, sin red en ejecución
EMBEDDED ICONS TESTS OK
```

**Qué cubre:** Iconos MDI empotrados (`MDI_ICON_BODIES`, generado por `npm run icons`): que el catálogo `MDI_ICONS` y la tabla de cuerpos no se hayan desincronizado en NINGUNO de los dos sentidos —olvidar `npm run icons` tras añadir un icono es el fallo humano que queda—, que todos los cuerpos empiecen por una forma SVG y se dibujen con `currentColor`, y `mdiSvg` en sus tres formas (sin color deja `currentColor` para que lo tiña el CSS de `.mdi-pin`; con color lo sustituye, que es lo que necesita un `<img>` suelto; con tamaño lo escribe en el propio SVG, que es de donde sale el `width:auto` de `#icon-preview`). Además, sobre el archivo ENTREGADO: que no quede ninguna mención a `api.iconify.design` ni resto de `svgCache`/`fetchIconSvg`, y que `applyMarkerStyle` ya no sea `async` ni lleve contador de secuencia. Todo sin tocar la red: el CI no puede depender de que Iconify esté en pie, que es justo lo que este cambio elimina.

### `boot.js`

**Salida de `npm test`:**
```
── Arranque: el panel no concluye «no hay capas» antes de leer IndexedDB
BOOT PLACEHOLDER TESTS OK
```

**Qué cubre:** Aviso del hueco del árbol durante el arranque: `showLoadingMessage`/`showEmptyMessage` escriben cada uno su texto, nunca se apilan dos, dejan `rootUl` a null y usan `textContent` (no `innerHTML`). Y, sobre el archivo ENTREGADO —porque es un contrato de ORDEN DE EJECUCIÓN que ninguna función suelta puede comprobar—: que el árbol arranque en «Inicializando…» y NO haya un `showEmptyMessage()` a nivel de módulo (concluir «no hay capas» antes de leer IndexedDB era lo que hacía salir ese aviso a la vez que la barra «Restaurando capas…»), y que 99-boot.js concluya con `if (!rootUl) showEmptyMessage();` DESPUÉS de `dbLoadTree()` — mirando `rootUl` y no `nodes`, para no borrar el árbol de una importación que el usuario haya soltado mientras se leía.

### `attribution.js`

**Salida de `npm test`:**
```
── Línea inferior del visor: versión, enlace al repositorio y escala
ATTRIBUTION / SCALE TESTS OK
```

**Qué cubre:** Línea inferior del visor: `BUILD` con forma AAAAMMDDHHMM, `REPO_URL` a GitHub, y el prefijo de la atribución mostrando versión + enlace al repositorio (por la constante, sin repetir la URL) + el crédito de Leaflet que su licencia pide, con `target="_blank"` y `rel="noopener"` — abrir en la misma pestaña abandonaría la sesión de trabajo. La escala es `L.control.scale` (la de Leaflet, no una propia) en `bottomright`, con sus valores por defecto, y AÑADIDA DESPUÉS de la atribución: ese orden ES su posición en pantalla, porque Leaflet inserta cada control nuevo de una esquina inferior delante de los que ya hubiera. Y que la escala NO esté en `HIDE_FOR_PNG`: una imagen de un mapa sin escala no se puede medir.

### `minified.js`

**Salida de `npm test`:**
```
── kitelocal.min.html: el minificado que sirve Pages no viene roto del proceso
MINIFIED BUILD TESTS OK
```

**Qué cubre:** `kitelocal.min.html`, la derivada que sirve GitHub Pages y el único artefacto que ninguna otra suite mira (las que extraen del archivo entregado lo hacen por marcadores de comentario, que el minificado no tiene). No prueba comportamiento —es el mismo código— sino que la TRANSFORMACIÓN no se ha llevado nada por delante: que se haya minificado de verdad (más pequeño, sin comentarios de bloque), que su `<script>` parsee (`node --check`), que lleve el mismo `BUILD` que el legible (comparando el VALOR, porque terser puede alinear la constante — es lo que caza un minificado sin regenerar), que sobrevivan los `integrity`/`crossorigin`, la CSP con sus orígenes, el guardián de Leaflet antes del primer `L.map(`, los nombres de nivel superior (fija que dependemos de `mangle.toplevel: false`) y un cuerpo de icono MDI empotrado; y que `index.html` redirija al minificado. Verificado que falla de verdad con una versión desfasada, un `integrity` de menos y un script inválido.

### `statics.js`

**Salida de `npm test`:**
```
── Comprobaciones estáticas: sin bytes NUL, todo id referido existe, toda función llamada está declarada, ningún nombre declarado dos veces y los diálogos de un solo botón lo llevan arriba a la derecha
STATIC CHECKS OK
```

**Qué cubre:** Las tres comprobaciones estáticas que antes se hacían a mano (y por eso casi nunca): que el archivo entregado no contenga ningún byte NUL — encontrado uno real, colado sin querer en un separador de un template literal de `navMessage` (`` `${tone}\0${txt}` `` en vez de un espacio), que no rompía nada en el navegador pero hacía que `grep` sin `-a` tratara el archivo como binario y dejara de encontrar nada en él; que todo `$id`/`getElementById` apunte a un `id` que exista en el HTML; y que TODA FUNCIÓN LLAMADA ESTÉ DECLARADA — un refactor puede borrar un ayudante que sigue en uso y `node --check` no lo ve, porque el archivo sigue siendo válido. La de las funciones exige mirar código y no texto: los comentarios en castellano llenos de paréntesis daban 369 falsos positivos, así que la suite lleva su propio `maskCode` (borra comentarios, cadenas, plantillas y regex conservando posiciones, y recorre los `${…}`, que SÍ contienen código). Cuenta como declarado todo lo que liga un nombre: declaraciones, claves de objeto, métodos abreviados, getters y parámetros; los globales del navegador van en una lista explícita. Verificado que falla con un `id` mal escrito y con un ayudante borrado. Además, la regla de los diálogos de un solo botón (`.claude/rules/dialog-close-button.md`): ningún pie `.dlg-actions` con un único botón, y todo × `.dlg-close` dentro de la cabecera `<h2 class="dlg-head">` de una caja `no-actions`; verificado que falla dejando el registro de avisos con solo «Cerrar». Y que ningún nombre de nivel superior (`function`, `const`, `let`, `class` en la columna 0) se declare dos veces: todo `src/js` comparte un ámbito, y una `function` repetida pisa EN SILENCIO a la anterior — pasó al añadir el COG, cuyo `gridPoint` dejó sin el suyo a la consulta de elevación; verificado que falla volviendo a meter ese nombre. **La × de los diálogos** (`.claude/rules/dialog-close-button.md`): TODO diálogo (`dlg-overlay`/`dlg-float`) lleva exactamente una `.dlg-close` en su `<h2 class="dlg-head">`, con `title` y `aria-label`, y su `data-cancel` apunta a un botón de la MISMA caja; ningún pie de un solo botón y ninguna caja `no-actions` con pie.

### `tristate.js`

**Salida de `npm test`:**
```
── Tercer estado de la casilla: indeterminada cuando la carpeta está a medias
TRI-STATE CHECKBOX TESTS OK
```

**Qué cubre:** Tercer estado de la casilla de un contenedor (`indeterminate` nativo, dibujado como guion): `containerState` sobre los HIJOS DIRECTOS (todos/ninguno/mezcla, contenedor vacío y hoja devuelven null, una fila de mensaje no cuenta), el invariante que permite no bajar más de un nivel —un hijo mixto hace mixto al abuelo—, `aria-checked="mixed"`, que `applyContainerState` diga si cambió algo (es lo que corta la subida), `refreshAncestorChecks` propagando y deshaciendo la mezcla por toda la rama, los registros `_pending` de una carpeta colapsada (solos y conviviendo con filas, que es el estado real tras soltar un archivo dentro), la caché `rec._state` y el borrado recalculando desde el `<ul>` guardado antes de quitar la fila. Más un contrato de orden sobre el archivo entregado: `materializeRecords` recalcula la casilla de la carpeta que se queda pendiente.

### `urlimport.js`

**Salida de `npm test`:**
```
── Reconocer lo descargado de una URL: nombre, tipo por contenido (KMZ o shapefile en zip) y extensión sintetizada
URL IMPORT TESTS OK
```

**Qué cubre:** Las funciones puras que reconocen lo descargado de una dirección: `fileNameFromUrl` (consulta y fragmento fuera, `%20` decodificado, la raíz cae en el host, saneado de lo que no puede ir en un nombre), `isZipSignature`, `zipEntryNames` (los nombres del directorio central de un zip sin descomprimirlo, también con comentario al final, y lista vacía —no una excepción— para un zip truncado), `sniffContentKind` (un zip con `.shp` y sin `.kml` es un shapefile; con `.kml` o sin ninguno de los dos, KMZ), `sniffTextKind` (KML con y sin prefijo de namespace y con BOM, HTML —el diagnóstico de quien pega la página en vez del «Raw»—, GPX y JSON truncado que no cuelan, y los tres tipos JSON por su FORMA) y `downloadFileName`, con el invariante de que la extensión resultante siempre cae en una rama viva de `handleDroppedFiles`: sin él, lo descargado se rechazaría a sí mismo. Y que `URL_KIND_EXT` y `URL_KIND_LABEL` cubran los mismos tipos.

### `multiedit.js`

**Salida de `npm test`:**
```
── Edición en bloque: qué se aplica a todos cuando los nodos no coinciden
MULTI-EDIT TESTS OK
```

**Qué cubre:** Edición en bloque: las tres funciones puras que deciden qué se aplica a todos. `mixedProps` (en qué NO coinciden los nodos: por valor, y `false` frente a `undefined` cuentan como distintos), `draftProps` (una propiedad mezclada y no tocada no se aplica; una tocada sí, aunque valga `false` — el filtro es la presencia de la clave, no si el valor parece vacío) y `joinNames` (los nombres que quepan y el resto contado, con un nombre larguísimo recortado: los de un KML llegan a cientos de caracteres).

### `usage.js`

**Salida de `npm test`:**
```
── Pie del panel: la línea de memoria se esconde si no hay cifra que dar
USAGE INDICATORS TESTS OK
```

**Qué cubre:** La línea de memoria del pie del panel: `memoryUsageText` da cifra servida por http(s) y devuelve null en los dos casos en que no la hay —`file://`, donde Chromium deja `performance.memory` congelada, y un navegador sin esa API, que no está en ninguna norma—, más un `usedJSHeapSize` no finito. `refreshMemoryUsage` ESCONDE la línea cuando no hay cifra en vez de escribir «no disponible» (sería ruido permanente en dos casos raros) y la devuelve al haberla. Y que el arranque no arme el temporizador si no hay nada que refrescar.

### `clipboard.js`

**Salida de `npm test`:**
```
── Portapapeles del sistema: copiar y pegar entre instancias de distinto dominio
SYSTEM CLIPBOARD TESTS OK
```

**Qué cubre:** Copiar y pegar entre instancias de KITE de dominios distintos, por el portapapeles del sistema: que el envoltorio sea el MISMO que el de exportar (`treeExportDoc`, con sus tres versiones) y que `exportNode` lo comparta en vez de duplicarlo; `parseTreeExport` reconociendo lo nuestro y descartando texto suelto, JSON ajeno y un GeoJSON; que lo pegado de fuera nunca MUEVA (cortar en otra pestaña no puede borrar aquí); el orden que evita pegar dos veces —Ctrl+V deja un respaldo con `setTimeout(0)` y NO llama a `preventDefault`, que cancelaría el evento `paste`, y el evento cancela ese respaldo solo si trae algo nuestro—; las dos comprobaciones de versión; y el tope de tamaño, con el fallo de escritura capturado para que no tumbe el portapapeles interno.

### `hittest.js`

**Salida de `npm test`:**
```
── Acierto bajo el cursor: geometría real, no caja envolvente
HIT TEST OK
```

**Qué cubre:** Acierto bajo el cursor del menú contextual, en píxeles de contenedor: `segDistSq` (perpendicular, más allá de los extremos, segmento degenerado), `nearPolyline` (el falso positivo reportado —un punto dentro de la caja envolvente de una diagonal y a 56 px de ella no acierta—, tolerancia inclusiva a tol y no a tol+1, y el LADO DE CIERRE del anillo, que `getLatLngs()` no repite y sin el cual el último lado no se probaba), `pointInRing` (ray-casting: escotadura de un polígono en L, alturas de vértice) y `pointInRings` (agujeros: el centro de uno queda fuera, su borde acierta por cercanía; por fuera del contorno acierta dentro de la tolerancia).

### `openshape.js`

**Salida de `npm test`:**
```
── Formas abiertas: una línea no tiene área ni relleno
OPEN SHAPE TESTS OK
```

**Qué cubre:** Formas abiertas: `isOpenOnly` (una polilínea sí, un polígono no —incluido el orden de comprobación, que importa porque `L.Polygon` extiende `L.Polyline`—, un grupo con línea Y polígono tampoco, y el polígono se encuentra anidado) y `clearFillOnOpenPaths` (quita el relleno a la línea, respeta el del polígono del mismo grupo —el caso del placemark KML que comparte objeto de estilo—, no toca el resto del estilo, y llega a una capa suelta y a través de grupos anidados).

### `polyarea.js`

**Salida de `npm test`:**
```
── Perímetro y área de polígonos: anillos cerrados/sin cerrar, agujeros, multipolígono
POLYGON AREA/PERIMETER TESTS OK
```

**Qué cubre:** Perímetro y área de polígonos (diálogo de propiedades): `ringArea` (fórmula del exceso esférico) contra la aproximación plana de un cuadrado pequeño, invariante al sentido de recorrido, cero con menos de 3 puntos; `ringClosed` (primer y último punto iguales, con tolerancia `COORD_EPS`) distingue un anillo ABC sin repetir el punto de cierre (el caso de algunos JSON) de uno que sí lo repite; `ringPerimeter` con un anillo abierto suma solo los tramos consecutivos (sin el de cierre), con uno cerrado sí lo incluye; `polygonParts` separa exterior/agujeros tanto en un polígono simple como en un multipolígono anidado; área con agujero, calculada a mano y vía `polygonParts`, menor que sin él y próxima a la resta exterior−agujero.

### `geocalc.js`

**Salida de `npm test`:**
```
── Calculadora geodésica: elevación, cono, corrección por presión (ISA) y vector GPS, con su validación
GEOCALC TESTS OK
```

**Qué cubre:** `elevationAngleDeg` en los tres modelos de la calculadora geodésica. Plano: 45° con Δh = d, 0° con alturas iguales, signo negativo al bajar y ±90° con distancia cero. Esfera y esfera con refracción 4/3: con alturas iguales el ángulo es exactamente −(d/R)/2 (R real o R·4/3), la refracción da menos caída que la esfera sola, a 200 m la esfera coincide con el plano, y un objetivo a nivel del mar justo en el horizonte geométrico se ve a −acos(R/(R+h)). `elevationInputError`: rechaza valores no finitos, distancia negativa, distancia cero con alturas iguales (no hay dirección), una altura en el centro de la Tierra y, solo en los modelos esféricos, más de media vuelta; con distancia cero y alturas distintas es válido. `silenceConeDeg`: complementario de la elevación (90° en la vertical → 0°, horizontal → 90°, sin recortar con elevación negativa) y elevación + cono = 90° en un caso realista. **Caso reportado del cono de silencio** (antena 24,21 m, aeronave 45000 ft, 12,2 NM): la oblicua da `asin(Δh/d)` ≈ 37,3° y la distancia de superficie `atan(Δh/d)` ≈ 31,2° (la diferencia con otras aplicaciones era la interpretación de la distancia, no la fórmula), el modelo de Tierra mueve menos de 0,15° y con el modelo por defecto el resultado es 37° de elevación y 53° de cono. `gpsVector` contra una formulación independiente en cartesianas 3D (ángulo entre radios con `atan2(|a×b|, a·b)`, cuerda como norma de la diferencia y acimut con las componentes este/norte del vector en A) en cinco pares —Madrid→Barcelona, Sídney→Tokio, un cruce de ±180°, un trayecto por el polo y una misma vertical—; referencias a mano (1° de longitud en el ecuador, rumbos 0/90/180/270°); la altitud alarga la cuerda pero no la distancia horizontal; misma vertical da la diferencia de altitudes y orientación `null` (no un 0° falso); y puntos a ~1 cm, donde la ley de los cosenos directa perdería cifras. `gpsVectorError`: valores no numéricos, latitud o longitud fuera de rango y altitud en el centro de la Tierra; los polos son válidos. **Distancia oblicua** (`kind = "slant"`, `surfaceFromSlant`): triángulo 3-4-5 en el plano; oblicua = Δh da ±90°; en esfera y con refracción, una distancia de superficie se convierte en cuerda con OTRA fórmula (coordenadas 2D del objetivo) y el ángulo por oblicua coincide con el de superficie, y `surfaceFromSlant` recupera la distancia; cruce con la cuerda y el arco de `gpsVector` (otro camino de código); a 1 cm no se pierden cifras (el `acos` directo las perdería); a 5 km de altura la cuerda de 1 cm corresponde a un arco a nivel del mar algo menor (factor R/(R+h)); sin tipo = superficie. Validación: oblicua menor que Δh es error (con tolerancia al redondeo de unidades, pero no un 0,1 % menos), 0 con alturas iguales no tiene dirección, mayor que el diámetro es imposible en la esfera (π·R lo es aunque como arco cupiera) y el modelo plano no la limita; el ángulo de un caso imposible es NaN, no un número falso. **Corrección de la altitud por presión (atmósfera estándar ISA):** la presión estándar es EXACTAMENTE 1013.25 hPa (no 1013.1) y el exponente barométrico `g·M/(R*·L)` = 5.25588 (inverso 0.190263); la presión a 0, 1, 2, 5, 10, 11, 15 y 20 km contra la tabla publicada de la atmósfera estándar; continuidad de valor y de pendiente en la tropopausa (11 km); la inversa deshace a la directa cada 500 m de −5 a 20 km, en las dos capas; con la presión estándar la altitud no cambia NI UN BIT, incluso fuera del rango ISA; en el nivel del mar la sensibilidad es 8.324 m/hPa = 27.31 ft/hPa (no los 30 de la regla del pulgar) y baja con la altitud (26.4 ft/hPa a 5000 ft, 20.5 a 45000 ft); una fórmula cerrada independiente por capa (troposfera: `(T0/L)(1 − (p0/QNH)^0.190263)`; estratosfera: `alt + Hs·ln(QNH/p0)` con `Hs = R*·T/(g·M)`); QNH mayor sube y menor baja la altitud verdadera, creciente en QNH y sin saltos al cruzar los 11 km; la presión en el avión es la misma en las dos atmósferas (`QNH·f(h) = p0·f(alt)`). `pressureInputError`: presión no numérica o fuera de 800–1100 hPa, altitud fuera de −5 a 20 km (o que la corrección saque de ahí) con otra presión, y ninguna exigencia con la estándar. Probado por mutación: con 1013.1 como presión estándar fallan la constante y toda la tabla.

### `toolstest.js`

**Salida de `npm test`:**
```
── showLayerInfo/setTool: el panel de información no se cuela ni queda pegado al salir de una herramienta de dibujo; espera del ratón y pila de fichas recientes
TOOLS TESTS OK
```

**Qué cubre:** `showLayerInfo`/`setTool`: con el puntero sobre la propia ficha el cierre diferido no la cierra (y sí cuando sale); el panel de información abre por hover salvo con el diálogo de estilos abierto o dibujando un polígono (guardas preexistentes); al salir de polígono —y también de ruta o círculo, mismo bug— se suprime exactamente el siguiente hover residual (no más, no queda pegajoso); la guarda expira sola si no llega ningún hover; el cierre diferido por `mouseout` se cancela si el siguiente hover cae en otra capa (pasar de una a otra no debe cerrar ni parpadear); no hace nada si ya está cerrado; un panel abierto explícitamente (con foco de teclado dentro) no se autocierra.

The stack of recent cards, on a MANUAL clock (see «El tiempo en las pruebas»: `makeClock`, nothing waits and the result does not depend on the machine; the expiry, at `Infinity` by default, arms no timer at all). **The timer edge**, found by a case that failed about one run in eight: with a warning of 20 ms (the timer's own slack) the first re-check lands on the very moment a row expires, so the cases run with timers firing 0, 1 and 3 ms EARLY, with a clock that ticks between the two reads of one cycle (the row must still go: it used to stay listed for ever), and with an expired row left in the list (planning must take it out by its own timer). One smoke case keeps the REAL `setTimeout` (the row joins the stack, expires on its own, and not before half its life), polling instead of sleeping. **Hover intent**: with the card showing A, crossing B and leaving it before the intent delay never shows B; resting on it takes the card over. **Entry**: a layer rested on (`dwell`) joins the stack when the pointer leaves and the card goes compact (title «Fichas recientes», body hidden) instead of closing; a compact card opens a hovered layer at once; an explicit open (ℹ) always counts. **Pins**: F (`pinLiveLayerInfo`) pins the live layer and does nothing with no card; hiding to edit (`clear: false`) keeps every row, the × keeps only the pinned ones; the pin toggles. **Expiry**: an unpinned row expires and the empty card closes, a pinned one stays, nothing expires while the pointer is on the card (`pauseInfoStack`), leaving it does not drop a row whose time ran out meanwhile (its clock was stopped) and the row then expires when the time it had left runs out, not after a fresh lease. **Selection**: with text selected in the card the deferred close neither closes nor changes it. **Locked card**: with the live card pinned, hovering another layer does not change the card and leaving does not shrink it, the layer rested on joins the stack as a tab, F pins the layer under the pointer while the card stays, and unpinning lets the card follow the pointer again. **Explicit open, then hover** (reported bug): with the focus in an explicitly opened card it stays, but once a hovered layer took it over, leaving shrinks it even with the focus still inside (before, that last card stayed for ever). **Queue while paused**: unpinning a row past the cap with the pointer on the card removes nothing; on leaving, first in first out (the row that entered first goes, the one re-entered on unpinning stays). **Saved geometry**: `validInfoBox` returns a valid record without its version, keeps `null` for what the user never touched, and rejects nothing, a non-object, another version, NaN, a string, left without top, too small, absurdly large and infinite values. **Pure helpers**: `infoStackWith` (newest on top; revisiting leaves the row in place with a renewed lease and its place in the queue; eight in, the two first went out; pinned rows do not count against the cap and are never pushed out; the pinned cap returns the same array; nothing pushed out while paused), `infoStackPinned` (unpinning re-enters the queue as its newest entry with a fresh lease; the cap waits while paused), `infoStackResumed` (each unpinned row keeps the time it had left after a pause), `infoStackTrim`, `infoStackAlive` (expired and out-of-tree rows go; nothing expires while paused), `infoStackNextEvent` and `infoStackExpiring`.

### `rotation.js`

**Salida de `npm test`:**
```
── Rotación del mapa: ángulo de la brújula, giro con el botón central, recorte de la retícula y arrastre limitado al mundo con el mapa girado; giro, transform y caja envolvente del código incorporado, y versión de Leaflet fijada
ROTATION TESTS OK
```

**Qué cubre:** Las piezas puras de la rotación del mapa (`08-map-rotation.js`, derivado de leaflet-rotate). `pointerAngleDeg` (ángulo del puntero desde el centro de la brújula con el convenio de rumbo: 0 arriba, sentido horario, nunca negativo) y `dragBearing` (el rumbo durante un arrastre es el de partida más lo que gira el puntero, no su ángulo absoluto —el mapa no salta al primer movimiento—, cruza el norte sin restar 340°, se normaliza a [0, 360) y es libre, sin pasos). `pivotDragBearing` (giro con el botón central: medio grado por píxel en horizontal, derecha = horario, cruza el norte sin negativos, libre). `clipSegmentToRect` (Liang–Barsky: recorte de una línea de la retícula al visor; el primer extremo devuelto es el del lado de `p0`, que es por donde se pone la etiqueta; fuera de la vista → null, incluida una vertical exterior). `clampRotatedDragOffset` (arrastre limitado al mundo con el mapa girado): a 0° coincide con el recorte por ejes de Leaflet, a 90° el tope es el del eje del MAPA y no el de la pantalla, y con la vista más grande que el mundo el centro se queda en medio. Del giro incorporado: `rotateXY` (horario en pantalla, alrededor del pivote, ida y vuelta exacta), `rotatedTransformCss` (posición ya girada + `rotate(…rad)`) y `enclosingBox` (un cuadrado girado 45° mide 100·√2 y queda centrado). Guardián: la versión de Leaflet fijada en el HTML es `LEAFLET_PATCHED` (el código parchea sus internos) y ningún `<script>` carga ya leaflet-rotate.

### `placecoords.js`

**Salida de `npm test`:**
```
── Buscador de lugares: reconocer unas coordenadas escritas (decimales con punto o coma, GMS con letras de hemisferio en cualquier orden) y rechazar lo que no lo es (lugares, direcciones, latitudes imposibles, cifras sueltas)
PLACE COORDINATES TESTS OK
```

**Qué cubre:** `parsePlaceCoordinates` (`43-points-editor.js`), pura, que decide si lo escrito en el buscador son coordenadas. Se reconocen: decimales con punto separados por coma, punto y coma, barra o espacio (`40.4168, -3.7038`), con coma decimal (`40,4168 -3,7038`, `40,4168; -3,7038`), enteros, signo más y menos (también el tipográfico), los límites ±90/±180, y grados-minutos-segundos con letras N/S/E/W/O (`40°25'0.5"N 3°42'13"W`, `N 40 25 0.5, W 3 42 13`, con las letras delante o detrás, minúsculas, `º ′ ″`) donde la letra manda sobre el orden. No lo son —y siguen yendo a Nominatim—: nombres y direcciones, una cifra suelta, un código postal, una latitud o longitud fuera de rango (que no se «arregla» dando la vuelta al orden), dos latitudes o dos longitudes, una palabra de más antes o después, tres números separados por comas, notación científica, direcciones web, HTML y cadenas larguísimas.

### `profileexport.js`

**Salida de `npm test`:**
```
── Exportar el perfil de ruta a CSV: una fila por distancia de cualquier serie, huecos vacíos, unidades de la gráfica, posición de cada punto, torres, línea de vista y Fresnel al 60 %, y sin notación científica
PROFILE EXPORT TESTS OK
```

**Qué cubre:** `profileCsv` (`63-route-profile.js`), pura (la posición de cada punto se le pasa como función). BOM para Excel, CRLF y salto final; cabecera con la unidad de cada columna (`Distancia (NM)`, `MDT (ft)`…); una fila por cada distancia donde ALGUNA serie tiene un punto (las dos mallas pueden ser distintas), en orden y con las dos series en la misma fila si coinciden; la celda vacía donde una serie no tiene punto, y un hueco del servicio (`null`), `NaN`, infinito o texto también vacíos mientras el 0 verdadero sale como 0. Las unidades: 1852 m es 1 NM y 304,8 m son 1000 ft; km con 5 decimales de distancia y 4 de altura. Sin posición, latitud y longitud vacías; sin series, solo la cabecera; ninguna notación científica y 10 000 distancias distintas sin problema. **Torres, línea de vista y Fresnel** (`profileLinkModel` y el `link` de `profileCsv`, con una ruta de 10 km y torres de 10 y 5 m): la columna Torre (1, 2 y 0), las filas añadidas en la distancia exacta de cada torre aunque no haya celda, la recta de 110 a 105 m (107,5 en el centro), Fresnel al 60 % a ± 0,6·r y que en las antenas valga lo mismo que la recta, torres en vértices intermedios (Fresnel vacío fuera, recta prolongada), solo la recta o solo Fresnel (sus columnas), sin ninguno (el CSV de siempre), la misma altitud de la recta en los tres modos de curvatura (con k = 4/3 baja `d²/8kR` a mitad de camino), español con coma decimal y una altitud no finita como hueco. **Dialecto según el idioma** (`csvDialect`): inglés = coma y punto; español, francés y alemán = punto y coma y coma decimal; el mismo contenido en los dos dialectos (cinco campos en cada fila, sin un solo punto decimal en español); solo un número se reescribe (un texto con aspecto de número no) y se entrecomilla el separador del dialecto y no el otro; la defensa de fórmulas sigue igual.

### `profileobstacles.js`

**Salida de `npm test`:**
```
── Polígonos con altitud como obstáculos del perfil: cruces de la ruta con un polígono (interpolación en el lado cortado, agujeros, cóncavos, ruta que empieza dentro), techo AMSL y AGL sobre el terreno del perfil, qué obstáculos tapan la línea inicio–fin y por dónde, modo de altitud del KML y validación de obstáculos y torres guardados
PROFILE OBSTACLES TESTS OK
```

**Qué cubre:** lo puro de «Obstáculos» en `63-route-profile.js` y el modo de altitud de `20-kml-geom.js`, sin navegador (recoger los polígonos visibles, dibujarlos y guardarlos con el perfil lo cubre `browser/elev-profile.mjs`). **Cruces** (`routePolygonSpans`, con coordenadas planas): un cuadrado da un tramo de la entrada a la salida; la altura del cruce se interpola entre los dos vértices del lado cortado (0 y 100 en los extremos del lado, 50 en el cruce; 75 si se corta a tres cuartos); con dos tramos de ruta la distancia suma los anteriores; un agujero parte el tramo en dos; una U cortada por los brazos da dos y por el fondo uno; una ruta que no toca el polígono o corre sobre un lado no cruza; empezar, acabar o ir entera DENTRO da un tramo desde 0 o hasta el total con la altura del contorno más cercano; un cruce justo en un vértice del polígono o del tramo no se cuenta dos veces (la regla del rayo, par de cruces). **Techo** (`obstacleRoof`, `profileObstacleFrom`): AMSL es la recta entrada–salida; AGL suma la altura interpolada al terreno de ESE punto, con un punto por cada uno del terreno dentro del tramo, y sin terreno no se puede (`noterrain`); sin modo, la Z es AMSL; `ground` y `sea` se descartan con su motivo solo si cruzan la ruta; un lado sin altitud en un vértice (`noalt`); un techo bajo el terreno (`buried`); con el terreno todo huecos un AMSL se conserva. **Despeje** (`profileObstructions`, con un enlace simulado): la recta a 150 m con techos de 100 (despeje +50, no tapa) y 160 (−10, tapa el tramo entero); un techo inclinado la cruza en 500 m y tapa desde ahí; fuera de las torres no cuenta y entre ellas solo la parte de dentro; sin recta, nada; con curvatura el despeje resta `lift` (el mismo marco que el del terreno); una recta curvada tapada solo en el centro. **Lo que viene de fuera**: `validProfileObstacles` (forma exacta, un obstáculo malo se descarta y el resto sigue —modo raro, tramo de un solo punto o no creciente, NaN, infinito, distancias fuera de la ruta—, nombre cortado, tope de obstáculos, de tramos y de puntos, copias que no tocan lo recibido), `validProfileTowers` (vértices que existen, inicio antes que final, altura entre 0 y `PF_TOWER_MAX`) y `validRouteProfile` con los dos campos opcionales (un perfil de antes sigue valiendo y uno malo se queda sin ellos). **Modo de altitud del KML** (`kmlAltitudeMode`, `featureAltMode`): `absolute`, `relativeToGround`, `clampToGround` y los dos del fondo marino (con `gx:`, que manda si están los dos), solo de los hijos directos del `<Polygon>` (el `<LookAt>` del mismo placemark no cuenta), con espacios, y un valor desconocido o un nombre de `Object.prototype` es «sin modo».

### `attrstyle.js`

**Salida de `npm test`:**
```
── Estilo por atributo: paletas, rampa, rupturas (iguales y cuantiles), categorías con «Otros» y «sin valor», graduado, y el estilo de un marcador
ATTR STYLE TESTS OK
```

**Qué cubre:** la clasificación pura de `55-attr-style.js`. Paletas: 12 colores categóricos válidos y distintos, los grises de «sin valor» y «Otros» que no se confunden con ninguno, y una rampa que oscurece de principio a fin (se lee sin color). `rampColor`: extremos y paradas exactas, interpolación, acotado fuera de [0, 1] y NaN. `attrNumber`. `breakEdges`: intervalos iguales, todos iguales (tramo degenerado), cuantiles de 1..10, bordes que no se repiten con valores repetidos y negativos. `edgeClass`: un valor en un borde va al tramo de arriba y el máximo al último. Categorías: más frecuentes primero con empates alfabéticos, «sin valor» al final, distingue mayúsculas y recorta espacios, y con más valores de los que caben, 11 + «Otros» (o 10 + «Otros» + «sin valor») con todas las filas clasificadas y los recuentos sumando. Graduado: 5 tramos con sus etiquetas, el tramo de cada fila, lo no numérico en «sin valor», un único valor, ningún número, clases acotadas a 2–9, cuantiles con unas 25 capas por clase y con muchos repetidos (menos clases, ninguna fila perdida). Estilo de un marcador: la gota de Leaflet pasa a un icono coloreable, un icono MDI conserva icono y tamaño, y el estilo de partida no se muta.

### `attrtable.js`

**Salida de `npm test`:**
```
── Tabla de atributos: columnas, orden (numérico, texto, vacíos al final), filtro, CSV con defensa de fórmulas, filas de carpetas sin desplegar y lectura de <ExtendedData> de KML
ATTR TABLE TESTS OK
```

**Qué cubre:** lo puro de `54-attr-table.js` y `parseExtendedData` (`20-kml-geom.js`). Columnas: el nombre primero y la unión de las claves en el orden en que se ven, con tope y aviso. Celdas: nombre, valor como texto, vacío si falta, un objeto anidado como JSON. Orden: una columna es numérica solo si todos sus valores no vacíos lo son (9 antes que 10, coma o punto decimal, notación científica; «12 m» la hace de texto); el texto se ordena entendiendo las cifras y sin distinguir mayúsculas, los vacíos van SIEMPRE al final (también en descendente), los empates son estables y la lista original no se toca. Filtro por nombre y por valor, también dentro de un objeto. CSV: comillas, comas y saltos de línea, y la defensa de fórmulas (`=`, `@`, `+x`, `-x` y tabulador llevan apóstrofo; `-5`, `+3.5` y `-.5` no). **Dialecto según el idioma**: inglés = lo de siempre; español = punto y coma entre campos, entrecomillando el punto y coma y no la coma, con la defensa de fórmulas y las comillas igual; `attrCsvValue` reescribe solo un decimal llano de una columna NUMÉRICA (de punto o de coma, a la marca del idioma) y deja tal cual enteros, ceros a la izquierda, exponentes, vacíos, `1.234.567` y cualquier columna de texto. Filas de un árbol de mentira: registros pendientes y filas, a cualquier profundidad, sin mediciones, cuadrículas, ortofotos ni mensajes, con su `rec` o su `li` para llegar a ellas. `<ExtendedData>`: `Data/value`, `SchemaData/SimpleData` recortado, el primero de un nombre repetido, sin datos es `null`, nombre vacío no cuenta, un `Data` sin `value` es cadena vacía, `__proto__` no es un atributo (`constructor` y `toString` sí, como propios), tope de 200 campos y prefijo de namespace.

### `viewlink.js`

**Salida de `npm test`:**
```
── Enlace a la vista: construir y leer #map=…, qué mapas base viajan, ida y vuelta, giro normalizado y entrada hostil rechazada
VIEW LINK TESTS OK
```

**Qué cubre:** `buildViewHash` y `parseViewHash` (`70-view-controls.js`), puras. Qué mapas base viajan (`linkBaseIds`): los estáticos y sin fuente; a user base layer, Copernicus y PNOA histórico, no. Construir: sin giro no hay cuarto número, con giro sí (y uno negativo se lleva a [0, 360)), `base=` vacío significa «ninguno», 6 decimales en las coordenadas y 2 en el zoom, nunca notación científica. Ida y vuelta de una vista con giro y dos mapas; sin `base` el enlace no habla de mapas (`null`). **Entrada hostil**, con 21 casos rechazados: sin ancla o con otra, sin `map`, faltan o sobran números, texto, exponente, signo `+`, coma decimal, espacios, `NaN`, `Infinity`, zoom 26 o negativo, latitud 86, longitud 181, un número vacío, `<script>`, doble signo y más de 400 caracteres; y `null`, `undefined` o un número en vez de texto. Dentro de un enlace válido, los ids desconocidos, propios, con marcado o repetidos se descartan uno a uno, los parámetros ajenos se ignoran y no se decodifica nada (`%2C` no es una coma).

### `rings.js`

**Salida de `npm test`:**
```
── Anillos de alcance y sectores: vértices a su radio, sentido horario y apertura por el norte, coronas, radiales, antimeridiano, lista de radios y tope de anillos
RINGS TESTS OK
```

**Qué cubre:** la geometría de `51-geodesy.js` y la lista de radios de `53-range-rings.js`. Un anillo son 180 vértices (uno cada 2°, sin repetir el primero), todos a `r` del centro con ±0,1 % por haversine, el primero al norte y en sentido horario. `sectorSweep`: la apertura es de azimut inicial a final en sentido horario (330→30 son 60°, no 300°) y azimutes iguales no dan sector. Un sector es el centro más el arco exterior, con todos sus puntos entre los azimuts pasando por el norte; con radio interior es una corona (arco exterior de ida e interior de vuelta, sin vértices en el centro); uno de 340° sigue siendo un sector. Radiales cada N° desde el centro hasta el radio mayor (también cuando N no divide 360). Un anillo que cruza ±180° deja las longitudes continuas (>180), sin saltos. `parseRadiusList`: separadores (coma, espacio, punto y coma), orden y repetidos, decimales con punto, vacío, ilegible, el tope de 10 000 km y de 40 anillos. La etiqueta de un radio no lleva ceros de relleno y `rangeShapes` junta anillos y radiales o da un sector.

### `gpxtest.js`

**Salida de `npm test`:**
```
── Importar GPX: waypoints, rutas y tracks de varios segmentos, altitud y tiempos, GPX 1.0 y 1.1, con prefijo, entradas hostiles, ajuste de redondeo avisado y cota de puntos
GPX TESTS OK
```

**Qué cubre:** `gpxToGeoJson` (`36-gpx-import.js`) sobre `tests/fixtures/ruta-sierra.gpx` y sobre casos mínimos, con el analizador de `xmldom` (el de verdad, que usa `querySelector`, lo cubre `tests/browser/gpx-import.mjs`). Del ejemplo: dos waypoints, una ruta y un track de dos segmentos; la altitud como tercera coordenada y nunca un 0 inventado, el nombre con sus entidades XML decodificadas, `desc`, `sym`, `type`, `time` y `link` como texto, `coordTimes` alineado con las coordenadas (`null` donde falta la hora, plano con un segmento y por segmento con varios) y las extensiones del fabricante sin volcar. GPX 1.0, 1.1 y con prefijo de namespace. Entradas hostiles: waypoints sin `lat`/`lon`, con latitud fuera de rango o ilegible, una ruta o un track de un solo punto, un punto inválido dentro de un track que sí entra, una hora que no es fecha (no se copia), segmentos cortos, un XML que no es GPX, un GPX vacío y texto suelto. El redondeo en el borde (`90.000001`) se ajusta Y se anota, y la cota de puntos corta un track y lo dice.

### `trackhours.js`

**Output of `npm test`:**
```
── «Poner horas…», pure part: hours shared out by distance, what the form accepts, and the browser's time zone in and UTC out across a change to summer time
TRACK HOURS TESTS OK
```

The pure part of `79-track-hours.js`, with the machine's zone set to Europe/Madrid. **Covers:** each point at its distance, the jump between two lines and a repeated point taking no time, a line with no length; that what is written is what the clock of `78-track-time.js` plays, with exact ends; the end out of a speed in each unit and the speed out of an arrival; every reason for refusing (no start, speed 0 or negative, arrival before the start, dates out of the calendar); an hour typed without a zone going to UTC in summer and in winter, and one with its zone left alone.

### `tracktime.js`

**Output of `npm test`:**
```
── GPX tracks in time, pure part: the timeline out of missing, wrong and hostile hours, the position between points, the plots of the trail and the hours that follow an edit
TRACK TIME TESTS OK
```

The pure part of `78-track-time.js`. **Covers:** missing hours shared out by distance (and standing still, with no `NaN`), one point far ahead or that goes back losing only its own hour, lines sorted by their hours, what cannot be played or comes wrong from outside; the longest non-decreasing run against brute force; the position between two points and between two lines; the plots of the trail, their age, their cap and that, played frame by frame over a track with stops and fast stretches, none blinks between coming in and leaving; an offset without its minutes or its colon; and the hours of each point after moving, deleting and adding points.

### `trackfiles.js`

**Output of `npm test`:**
```
── Real track files (Garmin MapSource, ExpertGPS, GPSBabel, Strava, My Tracks, OpenTracks, an airport): every point and hour against a second reading of the raw text, how long each lasts, and out to KML and GeoJSON and back
REAL TRACK FILES TESTS OK
```

What real programs write, with the files of `tests/fixtures/tracks` (cut to a few dozen points; the README there says where each one comes from, its licence and what was kept: none was made for KITE). **Covers:** GPX of one track, of three, and of nine stretches (GPX 1.0 and 1.1, Garmin's extensions, tracks with no hours or with no points, one with the same hour in all of them), and KML with `<gx:Track>` and `<gx:MultiTrack>` (`<when>` and `<gx:coord>` alternated in either order or in two blocks, empty `<gx:coord/>`, offsets without minutes such as `-05`, the `<altitudeMode>` written once in the `<gx:MultiTrack>`, `<extrude>`). Each file is read a second time with regular expressions and compared point by point and hour by hour; then how long each track lasts, that it can be played, and that out to KML and to GeoJSON and back it is the same (an altitude without a mode comes back from KML as absolute, which is how it is read). A real track that loses one hour: counted for the notice, worked out by distance to play it, and saved without it. It fails if a file of the folder is not in its table or in that README.

### `exportformats.js`

**Salida de `npm test`:**
```
── Exportar a KML y GeoJSON: registros a texto, estilos, altitud, mediciones, ida y vuelta por el importador y lo que se deja fuera
EXPORT FORMATS TESTS OK
```

**Altitude without a mode** goes out as `absolute`, as KITE shows it (point, line, polygon, track with hours, each piece of a multi-geometry on its own), and never with no altitude or all zeros, nor in place of a mode that is there. **Qué cubre:** `35-export-formats.js`, que trabaja sobre los registros serializados (`serializeNode`) y no sobre las filas. GeoJSON: una FeatureCollection plana con el nombre del nodo exportado, la carpeta de cada entidad en `properties.folder`, las `properties` originales intactas (un `name` distinto del original se desplaza a `name_orig` en vez de perderse), la ficha en `description`, el estilo en claves simplestyle que `geojsonStyle` lee de vuelta, la altitud conservada y toda geometría pasando `validGeometry`. Mediciones: una ruta es una LineString con su longitud, y un círculo un polígono geodésico de 120 lados cerrado cuyos vértices están a `r` del centro (±0,1 %). KML: XML bien formado, el nombre del documento escapado y la ficha HTML en CDATA (tal cual, sin escapar; un `]]>` dentro se parte en dos secciones y vuelve idéntico; los caracteres de control se quitan), `Folder` anidadas con `<visibility>0` y sin `<open>` si estaban colapsadas, los estilos iguales compartidos en un solo `Style`, colores `aabbggrr` (`cssToKmlColor`, deshechos por `kmlColor`), el estilo de línea y de polígono recuperado por el importador real (`placemarkStyle`), el agujero de un polígono recuperado por `parsePolygon`, coordenadas y altitud por `parseCoords`, varias geometrías de un nodo como una sola `MultiGeometry` y las `properties` en `ExtendedData`. Lo que no cabe en estos formatos (cuadrícula de elevación, ortofoto) se NOMBRA en `skipped` y su mensaje respeta singular, plural y el tope de cinco nombres. Entradas hostiles (geometría nula, NaN, ruta de un solo punto, `features` que no es una lista, carpeta vacía): no lanza y no inventa nada; y los caracteres de control no válidos en XML 1.0 se quitan. **Modo de altitud** (`kiteAlt`): `abs`, `agl` y `ground` salen como `<altitudeMode>` ANTES de los anillos del `<Polygon>` (en cada polígono de un `MultiPolygon`), `sea` como `<gx:altitudeMode>relativeToSeaFloor` declarando `xmlns:gx` (y sin él, ninguna declaración), un valor desconocido o ninguno no escribe nada, el KML con `gx:` es XML bien formado, y en GeoJSON viaja como miembro del Feature (nunca en `properties`) solo si es válido. A track with all its hours goes out as `<gx:Track>` or `<gx:MultiTrack>` and comes back the same, `<extrude>` included (in each stretch, before the mode); a point with no hour goes with an empty `<when/>` and comes back without it; with no hour at all it stays a line.

### `view-keys.js`

**Salida de `npm test`:**
```
── Teclado y rueda del visor: velocidad de las flechas mantenidas, dirección combinada y nivel final del zoom continuo (teclas y rueda)
VIEW KEYS TESTS OK
```

**Qué cubre:** Las piezas puras del teclado del visor (`70-view-controls.js`). `keyPanSpeed`: una flecha arranca ya a la velocidad base (sin pausa), constante hasta el umbral de aceleración, rampa lineal hasta el tope y nunca por encima; un tiempo negativo (marca de fotograma anterior al keydown) no la frena. **La distancia**, que es la integral de ese perfil y de la que salen los límites de la prueba de navegador: 200 px a los 500 ms, 550 px a 1 s, 1200 px a 1,5 s, y más de seis pasos de un toque en un segundo (el comportamiento antiguo daba uno); y un máximo configurado por debajo de la velocidad base nunca la baja de la base. `keyPanVector`: → es x positiva y ↑ y negativa (pantalla), dos flechas dan diagonal, opuestas se anulan, Mayús multiplica y una tecla que no es flecha no mueve nada. `keyZoomTarget`: un toque es ±1 nivel entero, mantenido sigue hasta el entero siguiente en la dirección del zoom (no vuelve atrás), ya en un entero se queda, desde un zoom fraccionario va al entero vecino (no a ±1 del fraccionario) y no se pasa del máximo ni del mínimo. `wheelLevels`: una muesca hacia arriba (100 px) acerca un nivel y una de 120 px hacia abajo aleja uno, no más; un delta pequeño de panel táctil da una fracción; rueda en modo líneas o páginas, como mucho un nivel por evento; sin delta vertical, nada. `wheelZoomTarget`: acercando va al entero siguiente y alejando al anterior, ya en un entero se queda (tres muescas = tres niveles), subir y bajar lo mismo deja donde estaba (sin el ±1 de las teclas) y no sale de [min, max].

### `basesexport.js`

**Salida de `npm test`:**
```
── Configuración de las capas base en un archivo: lo que lleva (sin credencial), su envoltorio, y la carga como entrada ajena (reutiliza un servidor ya usado, uno nuevo llega apagado, ids traducidos, tope, valores hostiles fuera)
BASES EXPORT TESTS OK
```

**Qué cubre:** La parte pura de guardar y cargar la configuración de las capas base (`11-base-panel.js`). **El archivo** (`basesExportDoc`): envoltorio `kite-local/bases` con versión, el orden de apilado, la activación, la opacidad y la capa WMS elegida, las capas propias y el color de fondo, sin rastro de la credencial de Copernicus; `parseBasesExport` reconoce solo ese envoltorio. **La carga** (`planBasesImport`): sin nada de él en el navegador, las dos capas propias se añaden con su id y el servidor que venía activado llega APAGADO y se nombra; una capa fija conserva su activación; un servidor ya presente (mismo tipo y dirección, otro id) se reutiliza traduciendo el id y conserva la activación del archivo; un id ocupado por otro servidor recibe uno nuevo; por encima del máximo se omiten y se cuentan; valores hostiles (activación que no es booleana, opacidad 5 o −2, una capa WMS desmesurada, ids desconocidos, `__proto__`, orden con repetidos y números, un color que no es `#rrggbb`, una dirección sin https, un id inválido, `null`) fuera; otra versión del formato se rechaza.

### `routing.js`

**Salida de `npm test`:**
```
── Itinerarios con openrouteservice: la petición (modo de la lista, lon,lat, clave), la clave, la respuesta como entrada ajena, los textos de error por estado y código, la duración, la ficha y la marca para la atribución
ROUTING TESTS OK
```

**Qué cubre:** La parte pura de los itinerarios (`69-routing.js`). **La línea bajo la clave** (`orsKeyHint`): «Termina en …5678 · 56 caracteres», sin contar los espacios de alrededor, nada si no hay clave, solo la longitud con menos de 12 caracteres (su final sería media clave), «?» por un carácter que no puede estar en una clave (también uno que cambia el sentido del texto) y nunca el principio. **La petición** (`orsDirectionsUrl`): servidor y ruta `api.heigit.org/openrouteservice/v2/directions/<modo>`, `start`/`end` en orden lon,lat con seis decimales, la clave en `api_key`; solo los tres modos de la lista (otro, o un nombre de `Object.prototype`, se rechaza), y un punto fuera de rango o NaN, o una clave mal formada, no llegan a la dirección. **La clave** (`validOrsKey`): las de HeiGIT valen; corta, con espacios, con `&`, de más de 512 caracteres o que no es texto, no. **La respuesta** (`parseOrsRoute`) sobre el fixture con la forma documentada (`tests/fixtures/ors-route.json`; sustituir por una respuesta real cuando haya una clave a mano) y nueve variantes hostiles (sin features, un punto, un solo vértice, coordenadas NaN, de texto o fuera de rango, resumen negativo o de texto, demasiados vértices); un resumen que omite los ceros se lee como 0. **Los errores** (`orsErrorText`): 401/403 la clave, 429 la cuota, códigos 2009/2010/2004 con frase propia, otro mensaje del servicio tal cual, uno hostil limpio y recortado, y sin cuerpo `describeHttp`. **El resto**: `fmtDuration`, el nombre de un extremo (el del marcador o sus coordenadas), el resumen del nombre del nodo, la ficha, la marca `kiteSrc` del Feature y `routesInRecords`.

### `view3d.js`

**Salida de `npm test`:**
```
── 3D view, pure part: camera between Leaflet and MapLibre, how altitude is read, what is draped, extruded or at height, vertex budget, tile sources and <extrude>
VIEW 3D TESTS OK
```

The pure part of the 3D view (`72-view3d.js`) and `<extrude>`. **Covers:** which stars are off the lines of their constellation (HR 1205, in the Giraffe); tilt and look as one movement undone in the opposite order, and the lens it gives (horizon at 78 % of the height, a star 36° up on screen and picked where it is drawn); star size and brightness by magnitude with a floor; each star in its constellation by the IAU limits, and which ones light its figure (its own vertices always, one nearer to another figure never); an extruded polygon or line gets an edge on each vertex in its outline's colour (none without extrude or without outline); the 3D style has a black background layer under the base maps; the sky (`76-view3d-sky.js`, pure core): sidereal time against the J2000.0 reference, the embedded catalogue (size, brightest first, Sirius and Vega where they should be), star positions (pole star at the latitude, an equatorial star rising due east and crossing the meridian at 90° minus the latitude, about half above the horizon), sun and moon directions and the moon's phase, forced day and night keeping the real azimuth, the palette (continuous, orange horizon at sunset, stars only in the dark), the camera basis and projection and where the horizon falls on the screen; the names of the stars (Sirius, Betelgeuse, designations, constellation of each, the 88 constellations in both languages with sound coordinates, Betelgeuse being a vertex of Orion's lines) and the star under a pixel (10 pixels away still, 13 not, nothing under the horizon or behind the camera, the nearer of two); the camera conversion between Leaflet and MapLibre (one zoom level, opposite bearings); how the altitude of a geometry is read for each mode, with all zeros or no Z; the scene built from serialized records (what is draped, at height (each vertex its own, above sea level or above ground), walls with `<extrude>`, only the leaves switched on, what is not drawn is counted, the vertex budget); the terrain (`77-view3d-dem.js`, pure core): the IGN model chosen by zoom and latitude and capped by the MDT of Propiedades (MDT200, MDT25, MDT05; «Ninguna», another source or a far zoom going to AWS), the Terrarium encoding round trip and its limits, the grid of the WCS client sampled per pixel (north edge first, nulls unknown), the filling of zero or unknown cells from the AWS tile, the tile address and the capped cache; the raster sources built from XYZ, TMS and WMS Leaflet layers; where the name under the pointer goes near the edges; and `kmlExtrude`. The clouds of the day sky (`82-view3d-clouds.js`, pure core): the same seed gives the same weather and each one its own, within the cover allowed; a noise that repeats without a seam; how far they slide with the camera (short way across the antimeridian, no slide for a jump); and the size of their picture.

### `loadprogress.js`

**Salida de `npm test`:**
```
── Progress of what the view is loading, pure part: what counts, a line that does not go backwards, when it shows and ends, and the time left by the slowest kind of request
LOAD PROGRESS TESTS OK
```

The pure part of the line that says how much of the view is loaded (`09-load-progress.js`). **Covers:** requests answered out of all, one key counted once; what is no longer wanted leaving the total; the line never going back when more requests appear, until the view moves; when it shows, when the label does and when it ends; and the time left, by kind of request, from the pace of the last answers, with no figure until the slowest kind has given one. The network and the drawing are in `browser/load-progress.mjs`.

### `framemeter.js`

**Salida de `npm test`:**
```
── Frame meter, pure part: the latency of each frame, the means over five and fifteen seconds, the scale of the graph and the figures
FRAME METER TESTS OK
```

The pure part of the frame meter (`84-frame-meter.js`). **Covers:** the means over five and fifteen seconds against their definition worked out the slow way, frame by frame, with slow ones in between; that they are over time (fifty frames at 10 FPS fill the short one) and that FPS comes from the mean latency; a freeze longer than both; what is kept in memory; the scale of the graph, up and back; and the figures in ms and FPS. The setting and the drawing are in `browser/frame-meter.mjs`.

### `perftest.js`

**Salida de `npm test`:**
```
── Performance test, pure part: the route over Madrid, closed and always the same, the blocks of buildings it needs, and the mean and the slowest frames of a run
PERF TEST TESTS OK
```

The pure part of the performance test (`85-perf-test.js`). **Covers:** the route, closed, around the Puerta del Sol, always as high and as tilted, with the second turn over the first; that the 3D view keeps as many blocks of buildings and roofs as a turn needs; and the mean and the slowest 1 % of a run. The run itself is in `browser/perf-test.mjs`.

### `view3dbuildings.js`

**Salida de `npm test`:**
```
── Buildings of the 3D view, pure part, with a real answer of the Cadastre and the tiles of OpenStreetMap: which blocks a camera needs, floors to height, a part drawn once, hostile data, use and year to colour, and the building under the pointer
VIEW 3D BUILDINGS TESTS OK
```

The pure part of the buildings of the 3D view (`80-view3d-buildings.js`), on `tests/fixtures/catastro-edificios-madrid.xml` (a real block of the Puerta del Sol, 15 of its 504 parts) and `catastro-edificios-none.xml` (the real answer over the sea). **Covers:** the blocks of a camera (the centre first, never more than the cap even if it sees the horizon) and the address (latitude first in the box); floors above ground and not below, courtyards as holes, longitude first, an `id` of its own in each feature; a part that two blocks bring belongs to the one with its centre, and a part with nothing above ground is left out; «No records» is a block without buildings and any other exception an error that is not retried; a part with impossible floors, another reference system, an id with markup or a coordinate out of range is left out on its own; and the pointer: roof, wall, the one behind over a low one, courtyard, behind the camera, a hill in between, up from the street, straight down, and the terrain counted. **OpenStreetMap:** the default source and its credit; the buildings that a tile joins by height, each one apart and on its own ground; base and roof, a bridge with the pointer under it, on its side and on its underside; and the label with a height, without one (5 m) and with nonsense from the network. **Use and year**, on `catastro-usos-madrid.xml` (7 real buildings of the same block) and `catastro-usos-industria.xml` (a real one of San Blas): each part finds its building by its reference; the year of the last work and not of the first; the real year 979, a future one or none, and an unknown use, are «no data»; each year in its class; and the MapLibre expressions give the colour of the legend, with the neutral one for what has not come yet. The network and the drawing are in `browser/view3d-buildings.mjs`.

### `view3droofs.js`

**Salida de `npm test`:**
```
── Roofs of the 3D view, pure part, on real buildings of the Cadastre: what is asked for the photograph of a block, where each roof falls in it and where it asks for its ground
VIEW 3D ROOFS TESTS OK
```

The pure part of the photographed roofs of the 3D view (`83-view3d-roofs.js`), on the same real block of the Puerta del Sol as `view3dbuildings.js`. **Covers:** the photograph of a block holds all its parts, never goes past its margin (a part far bigger than its block is cut), and its tiles cover it all with none twice; the rows counted from the bottom, as the service does; the metres of a pixel; where each roof asks for its ground (the average of all its vertices, the courtyard's too, as MapLibre does); every vertex in its place and inside the photograph; the limit of floors; and the height as MapLibre counts it, to the millimetre. The network and the drawing are in `browser/view3d-roofs.mjs`.

### `screening.js`

**Salida de `npm test`:**
```
── PREDICT screening files, pure core: the parser and each way to reject a file (with its line), radii and Vincenty, covered intervals at seven levels, minimum visible altitude, cone and rings against the values BERTA computed on the same file
SCREENING TESTS OK
```

The pure core of the PREDICT screening coverage (`73-screening.js`), run against `docs/screening-predict/sesolles-golden.json` (what BERTA computed on the same file, kept gzipped in `tests/fixtures/sesolles_EGM96_k.scr.gz`). **Covers:** the parser on the real file (720 azimuths, 342,917 nodes, CRLF) and each rejection with its line number (version 1, `CentralAngle 1`, `HeightReference WGS84`, a missing key, a value out of range, a count of 0, a block out of order, a non-numeric node, decreasing angles, an angle past π/2, a truncated file, records after the last block, and the caps on size, azimuths and nodes); the radius of each azimuth (`k·Rdir`) to 1e-6 m and Vincenty direct to 1e-9° and its inverse as a round trip; the covered intervals at FL 0, 10, 50, 100, 150, 250 and 400 for all 720 azimuths (same intervals within 1 cm from FL50; the covered length within 1 m at FL0 and FL10, where sea nodes sit on the circle) and `αmax`; a smaller range override; the minimum visible altitude at 9 distances for 8 azimuths (null beyond the wall) to 1 mm; the cone (1351.7865 m for FL100 at 45°, 0° is no cone, never below the radar); and the rings (the middle of each interval is inside, a point just beyond its ends is outside, with the even-odd rule; a star, an annulus, no rings without coverage and the subdivision of long radial edges). It also asserts that one level takes under 500 ms.

### `tunables.js`

**Salida de `npm test`:**
```
── Ajustes de Propiedades: el valor de partida de cada uno es el de la constante que sustituye, tabla bien formada, cada ajuste llega al código como CFG, el registro guardado como entrada ajena y solo lo que difiere
TUNABLES TESTS OK
```

**Qué cubre:** La parte pura de los ajustes de Propiedades (`04-tunables.js`). **Valores de partida**: una tabla escrita a mano con el valor que tenía cada constante antes de ser ajuste, comparada uno a uno con `TUNABLES` (y con `CFG` al arrancar): «Restaurar» tiene que devolver exactamente esos y ninguno puede cambiar sin que la prueba lo diga. **Tabla bien formada**: ids únicos, pestaña conocida, el valor de partida dentro de `[min, max]` y válido, enteros donde el código los necesita, rótulo, cada pestaña con algún ajuste y su contenedor en `index.html`. **Llega al código**: no queda ninguna `const <ID>` en `src/js` y el script entregado lee `CFG.<ID>`. **Registro guardado** (`validTunables`, entrada ajena): sin registro, otra versión o `values` que no es un objeto no dan nada; cada valor pasa o no por su cuenta (no entero, por encima del máximo —la disciplina de red se mantiene—, por debajo del mínimo, texto, `NaN`, un id que no es ajuste). **Solo lo que difiere** (`tunableOverrides`). **Lo que enseña el diálogo**: segundos ↔ ms, % ↔ fracción (60 y no 59,999…), MB ↔ bytes enteros, y la ida y vuelta de cada valor de partida.

### `i18n.js`

**Salida de `npm test`:**
```
── Idiomas de la interfaz: cada texto con su traducción al inglés y marcadores iguales, ningún literal en español fuera de tr(), diccionarios en el manifiesto, y el motor (respaldo inglés → español, plurales, contexto, «Automático»)
I18N TESTS OK (804 textos, 1 diccionario(s))
```

**Qué cubre:** Que el contrato de `src/js/03-i18n.js` (el texto en español es la clave) se cumple en TODO el código y no solo donde alguien se acordó de envolver. Con `i18n-tool.js` (acorn sobre `src/js`, y el mismo recorrido del HTML que usa la aplicación sobre `src/index.html`): cada clave —de `tr()`, `trn()`, `trc()`, `N_()` y del HTML— tiene su traducción inglesa, con los mismos `{marcadores}` que el original (en un plural, `{n}` puede faltar); el diccionario no guarda claves huérfanas; los once bloques `data-i18n-html` traen el HTML entero. Ningún literal del código que PAREZCA español (tildes, `¿¡`, palabras corrientes) o que vaya a un sitio de pantalla (`textContent`, `title`, `placeholder`, `navMessage`, `setAttribute("title")`…) se queda fuera de `tr()`; las excepciones deliberadas (créditos de proveedores, el aviso de Leaflet que sale antes del arranque, errores internos de WebGL, la cabecera `Lat\tLon\tAlt`) están en `KEEP` con su motivo. Todo diccionario está en el manifiesto de `build.js` antes de `04-i18n-init.js`, y `03-i18n.js` va el primero. Y el motor con diccionarios de prueba (inglés, francés, ruso): el español devuelve la clave; el inglés traduce e interpola; un valor vacío o ausente cae al español; el francés cae a inglés antes que al español; el plural usa `Intl.PluralRules` con objeto (`one`/`other`, y `few`/`many` en ruso) o con cadena; un texto con contexto («Longitud» de una línea) no cae jamás a la palabra sin contexto; «Automático» toma el primer idioma del navegador que haya registrado (por su código base), salta los que no tiene y, sin ninguno, inglés.

### `browser/app.mjs`

**Salida de `npm test`:**
```
── Navegador: la aplicación arranca y funciona, en los DOS artefactos
BROWSER APP TESTS OK
```

**Qué cubre:** Que la aplicación ARRANQUE y funcione, pasando las mismas comprobaciones sobre `kitelocal.html` Y `kitelocal.min.html` — o sea, ES la comprobación de paridad legible/minificado que antes era manual y obligatoria: si terser rompiera algo, el legible pasaría y el minificado no. Cubre el aviso con que concluye el arranque, las dos barras de la escala y que quede por encima de la atribución, la versión y el enlace al repositorio, aplicar un icono MDI empotrado a un marcador, que los 80 iconos del selector se PINTEN (no solo que estén en una tabla), la etiqueta y el diálogo de una medición en la misma unidad —incluida la fila de área, sin sentido en una ruta, REALMENTE oculta (`display` computado, no solo la propiedad `hidden`)—, el tercer estado de una carpeta con su `aria-checked="mixed"`, la capa base «Ortofoto Madrid» (WMS del Ayuntamiento: capa, formato `image/png`, versión 1.3.0, la cita «Origen de los datos: Ayuntamiento de Madrid», acotada a su caja de cobertura y apagada por defecto), y cero violaciones de CSP y cero errores de página. It also checks that the browser tests' own network stand-ins are in place: Leaflet arrives from the local copy of the CDN libraries (`tests/browser/_cdn.mjs`, header `x-kite-cdn-copy`), not from the live CDN.

### `browser/clipboard.mjs`

**Salida de `npm test`:**
```
── Navegador: copiar y pegar entre instancias de distinto origen, con el portapapeles real
BROWSER CLIPBOARD TESTS OK
```

**Qué cubre:** El viaje que ninguna suite de Node puede dar: copiar con Ctrl+C DE VERDAD en un origen y pegar con Ctrl+V DE VERDAD en otro (dos puertos son dos orígenes), por el portapapeles real del sistema. Comprueba que Ctrl+C deja el envoltorio de KITE en el portapapeles, que el segundo origen recibe la carpeta con sus tres puntos y sus tres capas en el mapa, y que pegar FUERA del árbol —en el editor de puntos— no importa nada y deja el JSON en el cuadro de texto, como se acordó. Y la regresión grave del corte: con teclado REAL, que Ctrl+X + Ctrl+V MUEVA —raíz con solo el destino, sin filas marcadas, 4 capas y no 8— porque al escribir en el portapapeles del sistema Ctrl+V leía de vuelta nuestro propio envoltorio y lo trataba como ajeno, que nunca mueve; más la otra mitad, que copiar siga copiando.

### `browser/info-stack.mjs`

**Salida de `npm test`:**
```
── Navegador: pila de fichas recientes con el ratón real — barrer no reescribe la ficha ni llena la pila, pararse deja una pestaña por capa bajo el título, cada pestaña enseña su ficha (una a la vez) sin mover ninguna pestaña, seleccionar texto para copiarlo no cambia nada, «Mostrar atributos» apila, la cola es FIFO y no reordena, F y el pin fijan, la × deja solo las fijadas y una capa borrada sale
BROWSER INFO STACK TESTS OK
```

**Qué cubre:** The stack of recent cards with a REAL mouse, the only way to get the mouseover/mouseout sequence and timings it depends on (five KML markers from a never-expanded folder, three more out of view). First, a regression: a layer built from a pending record keeps exactly one `mouseout` (the swap of the waiting listeners of `wirePendingLayerEvents` used to remove the only copy, because both were the same function; the card never heard the pointer leave). A fast sweep across the five markers never writes the crossed ones into the card title and leaves no tab; resting on three leaves the live M3 as the first tab (selected) and M2 and M1 as tabs, in a strip BETWEEN the title and the card, and leaving them all shrinks the card to its title and tabs. Resting on a tab changes nothing; clicking the M2 tab shows its card in the body (one at a time), outlines its layer without moving the view, does not take the focus into the card (with it inside, the card would never shrink again) and moves no tab; clicking the M1 tab replaces it; leaving the card keeps the chosen card and its outline; resting on another layer of the map makes it live and ends the choice; leaving everything returns to compact. Selecting the live card's text and dragging up across the tabs switches none and keeps the text, resting on a tab with text selected switches nothing, leaving the card with text selected keeps it as it was, and clearing the selection lets it go on to compact. «Mostrar atributos» from the real context menu on M5 then M2 puts M5 on top of the stack without having rested on it. Eight explicit opens leave the six newest (the first went out) and revisiting a layer leaves it in place in the stack, its tab becoming the live one. With the map focused, F pins the layer under the pointer (and the header pin says so); the × closes and keeps only the pinned card; an ℹ open shows it, with the opening focus on the card and not on the pin or a tab; the header pin pins the card shown, and deleting a layer takes its tab out. With that pinned card on screen, resting on another marker does not change it, leaving does not shrink it and the marker joins as a tab, a click on that tab changes the card, and the tab's own small pin pins and unpins it without switching the card or taking the focus. A tab has room for «MLAT LEPA RX 30», plain and chosen (bold). Dragging the card by its title and resizing it from its corner, then reloading the page, opens it where it was left with the size it was given. Fails without the `mouseout` fix (5 assertions) and when a click on a tab takes the focus (2). **A resized card still folds** to its title and tabs (nothing below the strip, no resizing while folded, the user's inline size kept) and a click on a tab shows its card at that size again (fails without the `.info-compact` rule).

### `browser/sun-times-info.mjs`

**Salida de `npm test`:**
```
── Navegador: horas del sol y crepúsculos en la ficha de un marcador con la iluminación real activa
BROWSER SUN TIMES INFO TESTS OK
```

**Qué cubre:** Lo que se VE y cuándo, activando la iluminación de verdad (☀, WebGL del navegador de pruebas). Apagada, un marcador sin nada tiene su ficha básica (posición) y su ℹ, sin la sección, y uno con descripción no lleva la sección. Activa: el ℹ de un marcador sin nada aparece, la ficha trae salida, puesta y los tres crepúsculos con el desfase UTC, y abre con 9 filas desde el botón real; con ficha propia va primero la suya y detrás la sección; una capa con DOS marcadores no la tiene (ni posición en su ficha básica). Pasar el ratón NO abre la ventana en un marcador sin ficha propia y sí en uno con ella; «Mostrar atributos» aparece en el menú contextual. Al apagar se va la sección y queda la ficha básica, y un marcador importado con la iluminación ya activa nace con su ℹ.

### `browser/geojson-name.mjs`

**Salida de `npm test`:**
```
── Navegador: nombre de GeoJSON con varias claves, selección guardada sin preguntar, cancelar y cambiarla desde Propiedades
BROWSER GEOJSON NAME TESTS OK
```

**Qué cubre:** El flujo completo del selector de nombre, con un archivo que TRAE `name` a propósito para comprobar que no se asume. Aceptar arranca deshabilitado; una casilla por propiedad; cada casilla muestra su número de orden de marcado, desmarcar y volver a marcar renumera, la vista previa muestra la combinación con « / » y omite una clave de valor vacío. Una segunda importación con la misma forma de properties NO pregunta, usa lo guardado y deja constancia en el registro de avisos. Cancelar (botón o Escape) aborta la carga de ESE archivo —no entra en el árbol— con un aviso de cancelación y no de fallo. Desde el panel Propiedades, «Cambiar…» abre el mismo selector con la selección guardada y su orden, el cambio es diferido (Cancelar del panel lo descarta) y tras Aceptar la siguiente importación usa lo nuevo.

### `browser/geojson-html.mjs`

**Salida de `npm test`:**
```
── Navegador: etiquetas tipo HTML en properties de GeoJSON, de punta a punta
BROWSER GEOJSON HTML TESTS OK
```

**Qué cubre:** El fallo reportado, de punta a punta: se suelta un GeoJSON con `<b>` en una property —escrito con los `<` ESCAPADOS como en los archivos reales, que es indistinguible tras `JSON.parse`—, se responde al diálogo y se mira lo que se ve. Comprueba que el diálogo habla de «propiedades» y no de «nombres», que la vista previa del selector de propiedad-nombre YA refleja la respuesta (porque la limpieza ocurre antes de leer `firstProps`), y las dos mitades: con «Eliminarlas» el nombre del árbol y la tabla salen limpios y el resumen dice cuántas propiedades se tocaron; con «Dejarlas» todo queda tal cual. En ambos casos nada se renderiza en negrita, un `<` de comparación no se toca y un número no se estropea.

### `browser/dialogs.mjs`

**Salida de `npm test`:**
```
── Navegador: las ventanas fijan cabecera y pie, y se redimensionan
BROWSER DIALOG LAYOUT TESTS OK
```

**Qué cubre:** Disposición de las ventanas en un viewport corto (1280×620, donde el fallo se reproduce): que `.dlg-actions` quede entera dentro de la caja CON EL SCROLL ARRIBA Y CON EL SCROLL ABAJO —si solo se viera arriba, el fallo seguiría a medias—, que el `<h2>` siga visible (es el asa de arrastre), y que las ventanas con contenido que revelar tengan `resize: both` y las de confirmación no. Una ventana sin pie (su único botón, el de cerrar, es el × de la cabecera: la chuleta) se mide por ese ×, que además tiene que estar arriba a la derecha y dentro del `<h2>`. Además, que el selector de iconos y la chuleta (en su pestaña más larga, «Visor»: sin pie, las otras ya caben) SIGAN desbordando: el arreglo consiste en fijar los bordes, no en hacerlas caber a la fuerza. Y que encoger a mano la ventana de propiedades a 200 px no descuelgue sus botones. Además, el separador móvil de las dos columnas de la ficha de properties, con un arrastre REAL del ratón: `table-layout: fixed` (con el automático el ancho pedido se ignora), que arrastrar ensanche la clave y estreche el valor, que al extremo ninguna columna desaparezca, que el reparto se recuerde al cambiar de capa, y que una tabla venida de una `<description>` de KML NO lleve tirador. Y el mismo arrastre en la pestaña «Atributos» del diálogo de propiedades de una capa (parte del reparto automático, ensancha la clave en lo arrastrado, se conserva al cerrar y volver a abrir), y que NO se guarda: al recargar vuelve el automático y no hay clave `propsSplit` en IndexedDB. Verificado que falla con el pie despegado. **Los cinco botones de la cabecera abren y cierran** (🔗 🏷️ 📐 📋 ?), con el ratón de verdad: el botón abre su diálogo, sigue al alcance del cursor con el diálogo abierto (el fondo de un modal ya no lo tapa), pulsarlo otra vez lo cierra pulsando su Cerrar o su Cancelar (se cuenta el clic en ese botón), y se puede volver a abrir; los modales no se apilan (🏷️ con el registro abierto lo cierra y abre Propiedades); el de cálculos geodésicos, flotante, ni se cierra al abrir el registro ni lo cierra; y con OTRO modal además a la vista el botón sigue tapado. **La × de TODO diálogo** (los 20 de `index.html`): una sola, dentro de la cabecera, con la misma posición (a ±1 px de la esquina superior derecha), el mismo tamaño y el mismo tipo de letra que la de «Cálculos geodésicos», con `title` y `aria-label` («Cancelar», o «Cerrar» en los que no tienen cancelar); y pulsarla llega al botón que dice `data-cancel` y a ningún otro del pie. Además, que sin reparto elegido la columna de las claves mida lo que su clave más larga (menos de 130 px con «Dirección» y «Atribución») y NO crezca al ensanchar la ventana (420 → 900 px), que el valor se quede con el resto, que una dirección de 85 caracteres quepa en UNA línea a 900 px y se parta a 420, y que se parta tras cada «/» (`<wbr>`).
El popover de color, de punta a punta: que no se solape con los botones del diálogo de estilos (ni siquiera con las filas de la notación y de Cancelar/Aceptar añadidas, que lo hicieron más alto), que se abra y se cierre desde el panel de mapas base con un clic real, y que repetir el mismo botón grande cierre cancelando. Sobre todo, la edición DIFERIDA del propio popover: arrastrar por el espectro o teclear un hexadecimal y pulsar Intro solo PREVISUALIZA en vivo sobre el botón (y, para un marcador, su icono) sin tocar el borrador del diálogo de estilos ni cerrar nada — eso solo lo hace su propio «Aceptar», y «Cancelar» restaura el color que había al abrir. El mismo contrato se comprueba en el color de fondo del mapa, que además persiste en IndexedDB SOLO al aceptar (nunca durante la previsualización, y nunca si se cancela). Y las flechas ‹ › que ciclan la notación (Hex/RGB/CMYK/HSV) sin cambiar el color: cuántos campos se ven en cada una (1/3/3/4), escribir el mismo rojo puro campo a campo en RGB y leerlo de vuelta en los cuatro campos de CMYK. Y el cursor de cada zona del espectro: cruz sobre el cuadrado de saturación/valor, mano sobre la rampa de matiz.

### `browser/split-save.mjs`

**Salida de `npm test`:**
```
── Navegador: guardado en dos niveles — plegar, marcar y borrar solo reescriben el esqueleto; disco = memoria tras borrar, mover, ordenar, cortar, pegar, editar una copia, deshacer y 200 operaciones aleatorias; fusión al arrancar, archivo soltado al arrancar, dos pestañas y subida desde la base v4
BROWSER SPLIT SAVE TESTS OK
```

**Qué cubre:** que el guardado en dos niveles NO PIERDA NADA y que quite el coste. Con un espía en `IDBObjectStore.prototype.put`: plegar, desplegar (materializando), marcar una capa o una carpeta en cascada y borrar con × (también una carpeta colapsada con hijos pendientes) escriben SOLO `root`, y el `root` guardado no lleva ningún campo pesado. Tras cada operación, lo que hay en disco recompuesto con `joinPayloads` es idéntico a `serializeTree()`: borrar con Supr una selección múltiple, arrastrar con el ratón de verdad dentro de una carpeta, entre hermanos de otra rama y una carpeta colapsada entera, ordenar AZ, Subir y Bajar, cortar y pegar, copiar y pegar dos veces y mover el marcador de UNA copia (las otras no se mueven y solo esa geometría va a un segmento), cuatro deshacer y dos rehacer, y 200 operaciones al azar con semilla (marcar, plegar, borrar, mover, ordenar, editar una geometría, copiar, deshacer, rehacer). Al recargar, el árbol es el mismo; tres segmentos pequeños vivos se funden en uno nuevo, el disco ya es coherente ANTES de cualquier guardado (si la fusión no reescribiera el `root`, se perderían capas al cerrar sin guardar) y el primer guardado no reescribe nada pesado. Guardar y leer a la vez, como con un archivo soltado mientras arranca, no pierde sus segmentos. Con dos pestañas, cuando una borra al arrancar el segmento que la otra seguía usando, el siguiente guardado de la segunda lo reescribe y al recargar no falta nada. Y una base v4 con un `root` v8 con todo en línea arranca con su árbol, sube a v5 sin perder `rasters`, se reparte en un solo segmento en el primer guardado y recarga igual. Se comprobó que la suite falla quitando la auto-reparación y quitando la reescritura del `root` al fundir.

### `browser/tree-move.mjs`

**Salida de `npm test`:**
```
── Navegador: mover un nodo de rama recalcula la casilla de los dos extremos
BROWSER TREE MOVE TESTS OK
```

**Qué cubre:** Mover un nodo a otra rama recalcula la casilla de TRES ESTADOS de los dos extremos: la carpeta que lo pierde queda apagada y la que lo recibe, indeterminada. El arrastre se hace con eventos de arrastre REALES (`dragstart`/`dragover`/`drop` con su DataTransfer), no moviendo el `<li>` a mano: una primera versión hacía eso y seguía en rojo con el arreglo puesto, porque probaba una reconstrucción del manejador en vez del manejador real. Cubre las dos zonas de soltado (dentro de la carpeta y entre hermanos), varias carpetas de golpe —los contenedores de origen se capturan antes de mover—, y que vaciar una carpeta a medias le quite el guion, que dice «unas activas y otras no» de una carpeta sin hijos. Incluye los dos caminos de PEGAR, que ya recalculaban (`materializeRecords` el destino, `deleteNode` el origen). Y el arrastre entero con el RATÓN de verdad: se comprueba que un clic con tres píxeles de temblor NO arrastre nada, que no quede ningún `draggable` en el árbol y que Escape cancele a mitad.

### `browser/multiedit.mjs`

**Salida de `npm test`:**
```
── Navegador: editar varios nodos a la vez, la casilla de una fila seleccionada vale para toda la selección, y el nombre siempre a la vista de un trazo
BROWSER MULTI-EDIT TESTS OK
```

**Qué cubre:** El diálogo de estilos con VARIOS nodos seleccionados: que lo que no coincide salga marcado —la fila con «(varios)», el número en blanco, la casilla con el guion del árbol—, que tocar un control lo desmarque, y sobre todo que aceptar aplique SOLO lo tocado: el grosor que nadie movió sigue siendo el de cada uno, y cada marcador conserva su icono y su tamaño. El nombre: vacío con el resumen de nombres de marcador de posición, aceptar sin escribir no renombra, escribir renombra todos. Y el nombre siempre a la vista de un trazo, de punta a punta: etiqueta permanente al encenderlo, globo de click al apagarlo, cada trazo con SU nombre, repintada al renombrar y recuperada al restaurar el árbol. Y que el editor de puntos no trabaje en bloque: con varios seleccionados no abre ni pulsándolo a propósito, y la fila se ve deshabilitada —opacidad medida— diciendo por qué. Y que la pestaña «Atributos» del diálogo, que es de una sola capa, siga ahí con varias seleccionadas y pida dejar una sola; y que activar «mostrar el texto siempre» (en un trazo y en un marcador) cierra el globo que ya estuviera abierto, para que no salgan el globo y la etiqueta permanente a la vez, y que apagarla no abre ninguno. **«Ninguno»** (ni contorno ni relleno, para ver solo los nombres): el selector ofrece cuatro opciones; con tres polígonos seleccionados, «Ninguno» más «Mostrar el nombre siempre» los deja a las TRES sin contorno ni relleno, en vivo, y solo con su nombre; Cancelar las devuelve; Aceptar lo deja y lo guardado es `stroke:false, fill:false` en cada una; el diálogo las vuelve a enseñar como «Ninguno»; un polígono sin dibujar se sigue encontrando con el clic derecho; y la combinación sobrevive a la ida y vuelta por GeoJSON y KML. Con cuatro modos MEZCLADOS («(varios)»), cambiar solo el nombre no iguala el modo de ninguna y tocar el selector las iguala. Una línea abierta solo admite «Solo contorno» («Ninguno» sale en gris) y un polígono cerrado tiene las cuatro libres. **Cancelar tras una vista previa** devuelve el contorno y su opacidad a un polígono con estilo importado (sin `stroke` ni `opacity`): `setStyle` solo añade claves, y antes se quedaba lo previsualizado. **La casilla de una fila seleccionada** (con ratón y teclado reales, porque el fallo era el orden de los eventos: el `click` llega a la fila antes que el `change` de la casilla): con A, B y C seleccionadas, la casilla de B activa las tres —también en el mapa— y las apaga con otro clic, sin deshacer la selección (antes quedaba solo B y solo B cambiaba); gana el estado de la pulsada (con A ya marcada, pulsar B deja las tres marcadas, y viceversa); Espacio hace lo mismo y conserva la selección (antes quedaba solo la última); la casilla de una fila FUERA de la selección solo activa esa y la deja como única seleccionada; y con una carpeta y una capa seleccionadas, la casilla de la capa cascadea también la carpeta. Se comprobó que **falla sin** cada una de las dos mitades del arreglo (conservar la selección en el `click` de la fila y propagar en el `change`).

### `browser/live-preview.mjs`

**Salida de `npm test`:**
```
── Navegador: el diálogo de estilos aplica en vivo tamaño, icono y color, y Cancelar los revierte
BROWSER LIVE PREVIEW TESTS OK
```

**Qué cubre:** El diálogo de estilos aplica los cambios al mapa AL MOMENTO y «Cancelar» los deshace. Marcador: el tamaño llega a la capa mientras el diálogo sigue abierto y el marcador sigue siendo arrastrable; el color por el popover se ve al pulsar una muestra, Cancelar del popover lo devuelve, y Cancelar del diálogo deshace incluso un color ya aceptado en el popover; el icono se aplica al pulsarlo en la rejilla, Cancelar del selector lo devuelve y Aceptar lo deja. Polígono: grosor en vivo, revertido al cancelar, persistente al aceptar. Selección mixta: un color tocado llega a todos, y cancelar el popover devuelve a CADA uno el suyo (no el del primero). Y el icono «Ninguno» (solo el texto): el selector tiene su grupo «Sin icono» tras el de Leaflet, elegirlo pone ya en el mapa un icono vacío con caja de 20×20 y el nombre fijo centrado (marca «Mostrar el texto siempre» solo), cancelar o elegir otro icono lo devuelve todo como estaba, Aceptar lo deja, se guarda como `none` y el KML exporta escala 0, al restaurar sigue sin icono, y sin el texto fijo el nombre sale en un globo al pulsar la caja.

### `browser/seam-outline.mjs`

**Salida de `npm test`:**
```
── Navegador: polígonos de solo relleno sin costura ni contorno entre ellos (tandas compuestas con la opacidad una sola vez), coste acotado y opacidad del contorno en Propiedades, sin tocar lo guardado
BROWSER SEAM OUTLINE TESTS OK
```

**Qué cubre:** Dos polígonos de solo relleno que comparten un borde inclinado no dejan costura NI contorno: se mide el alfa del lienzo en una franja alrededor del borde —ninguna fila baja del 95 % del relleno y nada pasa del relleno (0,7 sobre 0,7 daría 0,91, que es el contorno oscuro del primer intento)—, con un control de dos tandas de un solo polígono que SÍ deja costura (se comprobó además que la suite falla sin el parche: 314 de 365 filas). Leaflet recibe «solo relleno» tal cual (`stroke: false`), y `li._style` y lo serializado conservan el color, ancho y opacidad del contorno elegidos; pasar a «contorno y relleno» los devuelve y el contorno se ve en el lienzo. El orden de pintado se conserva (en un solape manda el último pintado). El coste está acotado: con 100 tandas posibles se abren como mucho `SEAMLESS_MAX_RUNS`. El diálogo: el control de opacidad del contorno enseña lo guardado, aplica en vivo, Cancelar lo revierte, Aceptar lo deja en `serializeNode(...).style.opacity`, y elegir «solo relleno» desde el diálogo no pierde el color, el ancho ni la opacidad del contorno. Recargar: el árbol guardado vuelve con el mismo dibujo.

### `browser/lazy-cascade.mjs`

**Salida de `npm test`:**
```
── Navegador: desplegar y marcar una carpeta grande a la vez no la deja a medio encender
BROWSER LAZY CASCADE TESTS OK
```

**Qué cubre:** Desplegar y marcar una carpeta grande casi a la vez, en los dos órdenes y también apagando. Las dos pasadas van por lotes (`materializeRecords` construye filas, `cascadeVisibility` enciende) y cada una miraba su propia foto del árbol, así que se repartían los nodos sin saberlo: medido con un archivo real, 150 encendidas de 466 y la carpeta en indeterminado. La suite usa 400 capas —más que el lote de 150, o no hay carrera que provocar— y comprueba además que ninguna fila diga una cosa y el mapa otra, y que la repetición de la cascada no gire en vacío.
Y el icono de un marcador dentro de una carpeta NUNCA desplegada: `buildRecordsFromStorage` debe dejarlo puesto en la capa cruda desde el momento en que la construye (comprobado con `mstyle.icon: "star"` antes de crear ninguna fila), y ese icono debe sobrevivir a activarlo por la cascada del checkbox de la carpeta sin que la carpeta llegue a desplegarse — el bug que esto prueba: un marcador con icono MDI, desactivado y en una carpeta colapsada, volvía a la gota de Leaflet por defecto al activarlo tras recargar.
Y el feedback inmediato de esa misma cascada, de punta a punta en el navegador real: al pulsar la casilla, EN EL ACTO (sin ningún `await` de por medio) la casilla queda oculta y deshabilitada, su spinner visible, la fila con la clase `.cascading` (el nombre parpadea), `aria-busy="true"` y el aviso «Actualizando capas…» visible sobre el visor; al terminar la cascada, los cinco se restauran. Es la comprobación en navegador de `beginCascadeFeedback`/`endCascadeFeedback`, que `tests/cascadetest.js` ya prueba por dentro con stubs.

### `browser/tree-filter.mjs`

**Salida de `npm test`:**
```
── Navegador: filtro del árbol con teclado y ratón reales — filtra a la 3.ª letra o con Intro, sin tildes ni mayúsculas y dentro de las palabras, y marca lo escrito; no toca lo guardado ni collapsed; carpetas sin desplegar con «(n)» sobre el tope y solo las coincidentes por debajo; desplegar con el filtro construye solo lo que coincide; varias palabras a lo largo de la ruta; una carpeta que coincide enseña lo que contiene (lo guardado abierto abierto, lo cerrado cerrado y entero al desplegarlo) y una enorme no se come el tope de las demás; la × y Escape lo quitan, y lo seleccionado entre los resultados se queda a la vista; el teclado y Ctrl+A saltan lo oculto; lo nuevo se filtra solo; y lo guardado a medio construir es lo mismo, en el mismo orden, también tras recargar
BROWSER TREE FILTER TESTS OK
```

**Qué cubre:** El filtro del árbol de punta a punta, con teclado y ratón reales y con lo que el usuario VE (`offsetParent`), sobre un `.kite.json` con carpetas abiertas, una cerrada con filas y dos sin desplegar de 2 000 capas. **Cuándo filtra**: con dos letras no (se espera más que la pausa de la tecla), con tres sí, con Intro y una sola letra sí, y un segundo Intro salta a la primera coincidencia y a la siguiente; quitar letras por debajo de tres lo quita. **Qué se ve**: las coincidencias y sus ancestros, una carpeta colapsada con coincidencias dentro se ve abierta con `filter-open` sin dejar de estar colapsada, «CANADA» encuentra «Cañada», «nad» la encuentra dentro de la palabra, el contador da el total y sin coincidencias sale el aviso con lo buscado. **Qué NO cambia**: lo guardado es idéntico con el filtro puesto y al quitarlo. **Carpetas sin desplegar**: con 1 004 coincidencias (sobre el tope de 300) no se construye ninguna fila y salen cerradas con «(4)» y «(1000)»; desplegar una con el filtro puesto construye solo sus 4; con pocas coincidencias se construyen solas, sin contador; el caret de una carpeta abierta solo por el filtro la cierra a la vista; al quitar el filtro una carpeta ABIERTA a medias se completa en orden y una cerrada sigue a medias. **Guardado a medio construir**: disco = memoria, los hijos se guardan completos y en su orden original (las coincidentes no pasan al principio) y lo mismo tras RECARGAR. **Quitar el filtro**: la × deja el árbol sin restos, vacío y con el foco; Escape con texto borra la búsqueda y NO llega al Escape global (la selección se conserva), fuera del buscador sigue limpiándola. **Teclado**: ↓ salta las filas ocultas y entra en una carpeta abierta solo por el filtro, Ctrl+A no selecciona lo que no se ve. **Lo que nazca con el filtro** (una fila nueva) se filtra solo. **Varias palabras y ámbito de carpeta** (secciones 13-15, con carpetas nuevas en los datos): «madrid resto» deja «Resto» dentro de «Madrid» con su camino y construye solo eso (el contador cuenta la coincidencia, no el camino; lo escrito se marca en «Madrid» y en «Resto»); «madrid» enseña la carpeta abierta con todas sus hijas aunque ninguna coincida, con la subcarpeta guardada abierta abierta y la guardada cerrada cerrada y sin construir (el contador cuenta 1, lo guardado es idéntico y disco = memoria, los hijos en su orden), Intro salta a la carpeta (1/1) y no a lo que se enseña, y desplegar lo cerrado con el filtro puesto lo construye entero y se ve; «cuarto» con una carpeta de 2 000 capas que coincide: sale cerrada y sin construir mientras la coincidencia pequeña de otra carpeta sí se construye y se ve, y al desplegarla se construye entera. **Al quitar el filtro** (sección 16): un resultado elegido dentro de una carpeta que solo el filtro abría deja esa carpeta desplegada de verdad y guardada (`collapsed` falso en lo serializado) y la fila a la vista; una carpeta elegida que el filtro enseñaba abierta se queda abierta con su contenido; lo que no se eligió vuelve a su estado (una carpeta abierta por el filtro se cierra de nuevo) y lo que el usuario cerró a mano con el filtro puesto sigue cerrado. **El resaltado** (`CSS.highlights`): «Zon» ×3 en las filas que se ven, «Cañada» entera con su ñ, y nada marcado al quitar el filtro. Se comprobó que **falla sin** `!li.hidden` en `isRow` y **sin** la fusión de `serializeChildren`.

### `browser/measure-dialog-live.mjs`

**Salida de `npm test`:**
```
── Navegador: el diálogo de una medición se repinta en vivo al arrastrar, y 🔍 la encuadra con margen
BROWSER MEASURE DIALOG LIVE TESTS OK
```

**Qué cubre:** Dos regresiones reportadas sobre una medición ya creada, comprobadas de punta a punta con eventos de ratón reales (`refreshOpenMeasureDialog` en sí lo prueba `tests/measure.js` con un stub, esto es la integración completa contra el diálogo de verdad). 1) Arrastrar (Ctrl+arrastre) el borde de un círculo o un waypoint intermedio de una ruta con el diálogo de propiedades ABIERTO repinta sus cifras —radio y área, o el desglose de tramos de una ruta— sin cerrar ni volver a abrir el diálogo; antes solo se veía el cambio en la etiqueta del mapa. 2) El botón 🔍 (`focusOnNode`) sobre una medición ya no usa el zoom de trabajo fijo (`FOCUS_ZOOM`): encuadra toda su geometría con margen (`fitBoundsFramed`), igual que ya hacía un polígono — comprobado con una ruta deliberadamente mucho más ancha que alta, el caso que peor encajaría en un zoom centrado fijo.

### `browser/vertex-select.mjs`

**Salida de `npm test`:**
```
── Navegador: seleccionar un vértice, Mayús+clic para insertar y Supr para borrar — en rutas y polígonos, sin diálogo
BROWSER VERTEX SELECT TESTS OK
```

**Qué cubre:** El modelo de selección/inserción/borrado de vértices (`vertexOwner`/`vertexSelHandle`, `43-points-editor.js`) y su puerta única, `styleDialogShows` (`44-dialogs.js`), con eventos de ratón y teclado DE VERDAD — un `.on("click", …)` de Leaflet solo se dispara al recibir el evento nativo, así que las funciones a nivel de `tests/measure.js`/`tests/vertexedit.js` no bastan para esto. Reportado: se podía mover/insertar/borrar un vértice de un polígono o de una ruta, y mover el centro/borde de un círculo, SIN tener el diálogo de propiedades de ese nodo abierto. Sobre un polígono: seleccionarlo en el árbol YA NO activa nada por sí solo (ni siquiera se construyen los manejadores); abrir su diálogo (`openStyleDialog`) sí, y entonces un clic sin Ctrl sobre un manejador lo selecciona (clase `vertex-selected` incluida), con Mayús pulsado el mapa pide el cursor `vertex-insert-cursor` (y lo suelta al soltarlo), Mayús+clic inserta un vértice justo después del seleccionado, y Supr lo borra SIN tocar el nodo del árbol — solo cuando no hay ningún vértice seleccionado Supr vuelve a borrar el nodo, como siempre; cerrar el diálogo retira el owner y los manejadores, y a partir de ahí Supr vuelve a apuntar al nodo. Sobre una ruta —sus manejadores son PERMANENTES, a diferencia de los de un polígono, así que necesitan su propio guardia—: sin el diálogo abierto, ni un clic ni un clic derecho sobre un waypoint hacen nada; con el diálogo abierto, un clic lo selecciona y Supr lo borra; cerrado el diálogo, el clic derecho deja de borrar. Sobre un círculo: Ctrl+arrastre de su borde no mueve nada sin diálogo abierto, y sí con él, como siempre —la excepción más antigua de todas, ahora bajo la misma puerta—. Dos comprobaciones de coherencia añadidas después: el editor de texto de un polígono («Ver y editar…») retira sus manejadores interactivos al abrirse y los restaura al cerrarse, si el diálogo de estilos sigue abierto; y el tope de vértices editables es una preferencia de verdad (no una constante) — se edita desde el diálogo 🏷️, el campo arranca mostrando el valor vigente, cambiarlo persiste en IndexedDB (`dbLoadVertexEditMax`) y activa o inhibe EN EL ACTO la edición del nodo cuyo diálogo ya está abierto, con un aviso que nombra la capa, cuántos vértices tiene y el tope configurado.

Cinco bloques más, para otros tantos bugs encontrados después: **regresión del crash de inserción en ruta** —insertar un waypoint (Mayús+clic) conecta la línea y pone la etiqueta de distancia/rumbo del tramo nuevo AL MOMENTO, sin mover nada más (antes, `insertRouteWaypoint` añadía el tooltip al mapa antes de posicionarlo y lanzaba una excepción ahí mismo, dejando el tramo sin dibujar hasta el siguiente arrastre); **aspecto/cursor pasivo**: un waypoint de ruta o el borde de un círculo, sin su diálogo abierto, no llevan la clase `vertex-editable` y su cursor es el `pointer` de siempre (no `move`), y sí la llevan con el diálogo abierto —comprobado con `getComputedStyle`—; **cerrar un trazo abierto**: Mayús+clic sobre el PRIMER vértice sin el ÚLTIMO seleccionado es un clic normal (lo selecciona, nada más), pero con el último ya seleccionado cierra la forma (pasa a `L.Polygon`, mismo número de vértices, sigue editándose igual después, y se queda cerrada tras Aceptar); **abrir un polígono cerrado**: borrar el vértice que dejaría un triángulo en 2 lo abre (pasa a `L.Polyline`) en vez de bloquear el borrado, con aviso nombrando la capa, y se completa el borrado y se queda como línea tras Aceptar; y **Cancelar revierte** — mover, insertar y borrar en un polígono, en una ruta, y el Ctrl+arrastre de un círculo, hecho todo con el diálogo abierto, deja la geometría EXACTAMENTE como estaba al abrirlo si se pulsa Cancelar (antes no se revertía nada: ahora es edición diferida, como el resto del diálogo).

Otra tanda, sobre los mismos bugs vistos desde otro ángulo: **mover un vértice ya NO exige Ctrl** (arrastre real, sin tecla, mueve un vértice de polígono y un waypoint de ruta) y, junto a eso, **el doble click NO hace zoom mientras se edita un polígono** (`page.mouse.dblclick` real tras el arrastre: el zoom NO sube — reescrito desde la versión anterior de este mismo test, que entonces comprobaba justo lo contrario: en esa tanda el objetivo era solo que el zoom siguiera funcionando con normalidad tras quitar Ctrl; una tanda posterior pidió explícitamente que se DESACTIVE por completo mientras dura cualquier edición, ver `anyEditModeActive`/`refreshDoubleClickZoom`) y que vuelve a hacer zoom en cuanto se cierra el diálogo (`closeStyleDialog(true)`); **tecla Insertar**: con un vértice seleccionado añade uno justo detrás (y lo deja seleccionado); sin selección, añade uno al final — los dos EN LA POSICIÓN DEL RATÓN (`coordsPending`, fijada con un "mousemove" sintético antes de cada pulsación y comparada contra el propio valor leído, para no depender de un redondeo de píxel a la latitud/longitud original ni de dónde quedara el ratón real de otra prueba de este archivo), NO en la del vértice base — reportado como bug: antes duplicaba la posición del vértice, distinto de cómo ya se comportaba Mayús+clic; **matriz de abrir/cerrar con casos NEGATIVOS**, para blindar la regla exacta pedida — un polígono cerrado de 4 y de 5 vértices NUNCA se abre borrando (se queda cerrado, con uno menos, en cada borrado sucesivo); uno de exactamente 3 SÍ se abre borrando CUALQUIERA de los tres, no solo el primero; uno con un agujero nunca se abre aunque el agujero llegue a 3 (el guardia de un único anillo simple lo bloquea, en vez de convertirlo); una línea de 2 vértices no se puede cerrar con Mayús+clic (avisa por qué); y tras abrirse, se sigue editando con normalidad como línea.

Una última tanda, sobre bugs nuevos reportados después: **aspecto/cursor de un manejador PERMANENTE (ruta/círculo) sobrevive a apagar y encender la visibilidad de la capa con su diálogo abierto** — reportado: Leaflet reconstruye el `<div>` del icono desde las OPCIONES del marcador al volver a añadirlo al mapa (`setLayerVisible` → `removeLayer`/`addLayer`), y una clase mutada solo en el DOM vivo (`classList.toggle`) no sobrevivía esa reconstrucción; `setMeasureHandlesEditable` pasó a usar `setIcon`, que sí deja la clase en las opciones. **Menú contextual en un manejador**: clic derecho sobre un waypoint de ruta SIN el diálogo de esa ruta abierto abre el menú contextual normal, con «Editar propiedades» incluido (antes no abría NUNCA nada, ver el bug de fondo en `## Menú contextual del visor`, CLAUDE.md); CON el diálogo abierto, sigue borrando el waypoint al instante, sin menú; un círculo —que nunca borra con clic derecho— siempre abre el menú, con o sin diálogo.

Una tanda más, con tres bugs nuevos: **el punto visible SÍ encoge de verdad en presentación** — reportado: aunque la clase `vertex-editable` ya se aplicaba/retiraba bien (lo que el bloque de "aspecto/cursor pasivo" ya comprobaba), el TAMAÑO nunca cambiaba en pantalla. Causa real: `transform: scale()` vivía en el mismo `<div>` que Leaflet posiciona con un `transform` EN LÍNEA (que siempre gana a cualquier regla de hoja de estilos); se movió a un `<span class="measure-dot">` interior que Leaflet no toca. Este bloque mide ahora `getBoundingClientRect()` del propio `.measure-dot` —no solo la clase— para una ruta y para un círculo, en los tres momentos (antes de abrir el diálogo, con él abierto, y tras cerrarlo), así que una regresión de este tipo sí se detectaría. **Círculo: arrastrar YA NO exige Ctrl** —por uniformidad con ruta/polígono—, comprobado sin diálogo (sigue sin mover nada, con o sin Ctrl), con diálogo abierto (mueve el centro Y el borde sin Ctrl, con `map.dragging` reactivado al soltar) y que un doble click justo después no hace zoom (la misma trampa ya resuelta para ruta/polígono al quitarles Ctrl: sin desacoplar `map.dragging` de la tecla, el mapa competiría por el mismo gesto). Este bloque guarda y restaura la vista del mapa alrededor de sí mismo (`map.setView` con el centro/zoom de antes), porque más abajo hay pruebas que calculan su punto de doble click como una FRACCIÓN de la vista actual — sin restaurarla, el doble click real de este bloque desplaza el centro lo bastante como para dejar esas coordenadas fijas fuera de la vista más adelante (encontrado al escribir esta prueba: los dos bloques de después empezaron a fallar por marcadores fuera de pantalla). **Supr selecciona el VECINO tras borrar, para encadenar** — reportado: no quedaba nada seleccionado tras un borrado, así que borrar varios vértices seguidos exigía volver a hacer clic entre uno y otro; ahora el vecino (el siguiente, o el anterior si era el último) queda seleccionado solo. Comprobado en un polígono de 5 vértices (dos Supr seguidos, sin reseleccionar, hasta el mínimo), en uno CON AGUJERO (el vecino elegido pertenece al MISMO anillo que el borrado) y en una ruta de 4 waypoints (mismo encadenado).

### `browser/route-live-draw.mjs`

**Salida de `npm test`:**
```
── Navegador: crear una ruta se comporta como editarla, con su diálogo abierto y en vivo desde el 2º waypoint
BROWSER ROUTE LIVE DRAW TESTS OK
```

**Qué cubre:** Que crear una ruta se comporte como EDITARLA (pedido explícitamente), con clics de ratón DE VERDAD sobre el contenedor del mapa (el listener que añade waypoints vive ahí, no en un objeto de mentira). El primer punto crea solo una vista previa (`routeDraft`), sin nodo en el árbol ni diálogo — un tramo necesita dos extremos. El segundo construye la medición REAL (`routeMeasurement`), la cuelga del árbol, abre su diálogo de propiedades (`isNew: true`, mismo patrón que un pin recién creado) y dicho diálogo ya muestra un tramo con su cifra (`Tramo 1: …`); un tercer punto añade un segundo tramo y actualiza el diálogo SIN cerrarlo, y `vertexOwner` ya apunta a esta ruta mientras se dibuja —se edita literalmente como cualquier ruta ya terminada—. Escape a medio dibujar borra el nodo recién creado (como cancelar un pin) y sale de la herramienta; terminar con doble click (que además añade un último waypoint en el punto del propio click, comprobado) deja el nodo y su diálogo TAL CUAL, sin cerrarlos. **Quitar el 2.º punto de una ruta en creación** (reportado: no se podía): con solo 2 waypoints, el clic derecho sobre uno —o Supr— deshace la medición y vuelve a la vista previa de UN punto (el que queda), sin nodo en el árbol ni diálogo y con la herramienta armada; el clic siguiente la crea otra vez; con 3 puntos quitar uno deja 2; otro Supr quita el punto de la vista previa; una ruta YA terminada conserva su mínimo de 2 y su aviso.

Un bloque más, para un bug reportado después: **cerrar el diálogo con sus PROPIOS botones también sale del modo dibujo**, no solo Escape — antes solo Escape limpiaba `routeMeasurement`/`activeTool`, así que pulsar «Cancelar» o «Aceptar» dejaba el estado de dibujo colgando y el siguiente click seguía intentando añadir waypoints a una medición ya borrada o ya terminada. Comprobado con un clic real sobre `#style-cancel` (borra el nodo, como Escape) y sobre `#style-accept` (lo GUARDA, con sus waypoints intactos, en vez de borrarlo), los dos saliendo de la herramienta (`activeTool === null`) y cerrando el diálogo.

### `browser/props-panel.mjs`

**Salida de `npm test`:**
```
── Navegador: panel Propiedades — unidad y formato de coordenadas globales, con Cancelar/Aceptar de verdad
BROWSER PROPS PANEL TESTS OK
```

**Qué cubre:** El panel "Propiedades" (antes "gnp-editor", solo nombres recordados de GeoJSON con aplicación inmediata) con su pestaña de Preferencias —la que se ve al abrir, comprobado explícitamente: es la que se toca más a menudo, la de "Índices de GeoJSON" (antes "Nombres de GeoJSON") queda en segundo lugar— y su edición diferida real, contra un círculo cuyo diálogo de propiedades está YA ABIERTO al abrir Propiedades: cambiar la unidad o el formato de coordenadas se previsualiza EN VIVO en ese diálogo ya abierto (el `ms-dist`/`ms-center` cambian al momento, sin pulsar Aceptar), pero Cancelar (`cancelPropsDialog`) revierte `measureUnit`/`coordFormat` a lo que tenían al abrir el panel Y esas mismas cifras vuelven a su valor original; Aceptar, en cambio, deja los valores aplicados Y los persiste de verdad en IndexedDB (`dbLoadMeasureUnit`/`dbLoadCoordFormat` los devuelven tras cerrar). No repite lo que ya prueba `tests/browser/vertex-select.mjs` sobre el tope de vértices (`gnp-vertex-max`, ahora con el mismo Cancelar/Aceptar).

Un bloque más, para un bug reportado después: **el diálogo de un marcador sigue el mismo `coordFormat` global**, ya no tiene su propio botón ⇅ (`posFormat`, retirado del todo: variable, listener y fila del HTML). Comprobado que `#pos-format` ya no existe en el DOM, que sus campos `mk-lat`/`mk-lon` cambian de notación EN VIVO si su diálogo está abierto a la vez que se cambia el formato en Propiedades, y que Cancelar/Aceptar se comportan igual que para el centro de un círculo (revierte / persiste).

### `browser/context-menu.mjs`

**Salida de `npm test`:**
```
── Navegador: menú contextual del visor — «Editar propiedades» abre el diálogo de propiedades (Estilos y Atributos)
BROWSER CONTEXT MENU TESTS OK
```

**Qué cubre:** El ítem nuevo «Editar propiedades» del menú contextual del visor (`layerCtxItems`/`ctxItemsFor`, `70-view-controls.js`), con un clic derecho DE VERDAD sobre el mapa (no una llamada directa a `openCtxMenu`): pasa por el hit-testing real (`layersAtPoint`) y abre el diálogo de estilos real. Pedido explícitamente: acceso directo a las propiedades de un polígono/marcador/medición desde el propio mapa. Comprueba que aparece junto a «Ir al nodo en el panel» (y «Mostrar atributos» si la capa tiene ficha), que pulsarlo abre `#style-dialog` mostrando ESA capa (su nombre en el título) y cierra el menú, que el diálogo tiene dos pestañas (abre en «Estilos»; «Atributos» enseña la ficha de la capa, o dice que no tiene), que el botón 🎨 de la fila se llama «Editar propiedades», que «Mostrar atributos» sigue abriendo solo la ficha, que un clic derecho SIN ninguna capa debajo muestra el menú genérico sin «Editar propiedades», y que ese menú son exactamente cuatro filas sin separadores («Copiar coordenadas», «Consultas ▸», «Medir ▸» y «Crear ▸») sin las entradas que ya tienen botón en el visor (encuadres, retícula, PNG) ni las sueltas de antes; que cada submenú tiene exactamente sus hojas («Consultas»: Elevación, Parcela catastral, Artículos de Wikipedia en la vista, Ruta desde aquí y Ruta hasta aquí; «Medir»: Ruta, Círculo y Arco; «Crear»: Polígono o línea, Anillos de alcance…, Sector… y Pin, en ese orden, el de los botones de la barra de dibujo), que pasar de un disparador a otro cambia de submenú, y que «Arco», «Polígono o línea» y «Pin» hacen lo suyo (herramienta activa, marcador creado) y cierran el menú; y que tras elegir «Mostrar atributos» o «Editar propiedades» con clics reales el foco queda en el visor y vuelve a él al cerrar el diálogo (no al panel de navegación), y lo mismo al cerrar con × la ficha abierta al pasar el ratón o una etiqueta (popup) del visor. La comprobación de que una capa de tipo NO editable (una cuadrícula de elevación) tampoco lo ofrece se queda en `tests/geojsonnametest.js`: sus celdas son `interactive: false` (`60-elevation.js`) y nunca llegan a ser un "hit" de un clic real, así que no hay forma de probarlo con una capa de verdad — solo a nivel de función, con un `_kind` de mentira. Reported bug, with a real right click: a polygon with attributes and three pins inside it (always-visible text): «Ir al nodo», «Mostrar atributos» and «Editar propiedades» list the SAME layers (before, «Mostrar atributos» listed only the polygon: a pin made by hand has no description and no properties); the pin's card is its basic one (kind and position); hovering the pin does not open it. A shape without attributes of its own shows its basic card in the «Atributos» tab. Reproduces the bug without the basic card.

### `xmllookup.js`

**Salida de `npm test`:**
```
── Búsquedas por nombre local en el XML: mismos resultados que antes y sin el recorrido de todos los descendientes por búsqueda vacía
XML LOOKUP TESTS OK
```

**Qué cubre:** `elsByTag`, `firstByTag` y `childrenByTag` (`20-kml-geom.js`) reescritas para no copiar colecciones enteras ni repetir, en cada búsqueda vacía, el recorrido de todos los descendientes. La suite lleva la implementación ANTERIOR copiada (`legacy`) y fija tres cosas. **Equivalencia**: sobre un documento con namespace por defecto, con prefijo declarado, sin namespace y dos DOM simulados sin soporte de namespaces (uno sin `getElementsByTagNameNS` ni `localName`, otro con la consulta rota y el prefijo dentro del `localName`), desde el documento, desde un Placemark y desde una carpeta, y con nombres que existen y que no, las dos devuelven los MISMOS objetos en el mismo orden (más de 400 comparaciones). **Trabajo**, determinista: se cuentan las llamadas a `getElementsByTagName("*")` del patrón de búsquedas por Placemark (`Polygon`, `LineString`, `Point`, `coordinates`, `name`, `MultiGeometry`) sobre 3 000 puntos: 6 000 antes, 1 ahora. **El respaldo sigue vivo donde hace falta**: `mayNeedPrefixFallback` es cierto en los dos DOM simulados, falso en los tres documentos normales, y se recuerda por documento. Se comprobó que FALLA sin el respaldo (con la función devolviendo siempre falso, los dos DOM simulados dan 0 resultados).

### `offline.js`

**Salida de `npm test`:**
```
── Uso sin conexión: qué guarda y qué deja pasar el service worker, qué acepta de la lista de la página, red primero con tope para el HTML y caché primero para las librerías, y la lista que manda la página sobre el HTML entregado
OFFLINE TESTS OK
```

**Qué cubre:** `src/sw.js` (evaluado en un contexto con `self`, Cache API y `fetch` de mentira) y `06-offline.js`. **Una sola fuente**: `sw.js` de la raíz es idéntico al de `src/`. **Qué acepta**: `validPrecacheItem` solo admite `unpkg.com` y `cdnjs.cloudflare.com` por `https:`, con la versión fijada en la ruta y un SRI `sha256/384/512` bien formado (una imagen puede ir sin él); rechaza origen ajeno, un dominio que solo EMPIEZA como uno admitido, `http:`, sin versión y basura. `isPageUrl` solo el HTML del ámbito. **Qué contesta**: navegaciones al HTML y librerías del CDN; deja pasar HEAD (aviso de versión nueva), POST, teselas, Nominatim, WCS, descargas por URL y el propio `sw.js`. **Comportamiento**: con red gana la red y la copia se refresca; sin red, la copia; sin red y sin copia, error de red normal; un 5xx con copia sirve la copia y un 404 se respeta sin pisarla; una librería sin copia va a la red; la precarga pide cada librería con `integrity`, `credentials: "omit"` y modo `cors` (el hash se verifica antes de guardar), ignora lo inválido y lo de otro origen, poda las URL que la página ya no nombra, trae la página que registró el worker y la raíz del ámbito, no vuelve a descargar lo guardado y, sin red, no borra nada. **La lista de la página** (`precacheItems()` con `linkedom` sobre el HTML ENTREGADO): exactamente las etiquetas con integridad, las tres de `LAZY_LIBS` y las dos imágenes del marcador, sin repetidas, y el worker las acepta todas. **`netFailText`/`isOffline`**: «sin conexión a la red» solo con `navigator.onLine === false`. **CSP**: `worker-src 'self'` y `script-src` sigue sin `blob:`. Se comprobó que falla si el worker guarda sin comprobar la respuesta o pide sin SRI.

### `lazylibs.js`

**Salida de `npm test`:**
```
── Librerías bajo demanda: mismo origen, versión y SRI, nadie usa el global sin ensureLib, una sola carga y un fallo que no se queda pegado
LAZY LIBS TESTS OK
```

**Qué cubre:** `07-lazy-libs.js` (html2canvas, geotiff.js y proj4js dejaron de ser `<script>` de bloqueo). **Seguridad intacta**: cada entrada de `LAZY_LIBS` sale de un origen que la CSP admite (`script-src`), con la versión fijada en la URL y un SRI sha384/sha512 cuya longitud decodificada es la que toca; el HTML ya no las carga, y los `<script src>` que quedan siguen con `integrity` y `crossorigin`. **Nadie usa el global suelto**: se mira el CÓDIGO (sin comentarios ni cadenas) de cada archivo de `src/js` y todo el que use `html2canvas(`, `GeoTIFF.` o `proj4(`/`proj4.` pide la suya con `ensureLib`; y todo `ensureLib("x")` nombra una entrada que existe. **`ensureLib` con un DOM de mentira**: dos peticiones a la vez crean UN `<script>`, con la URL, el SRI, `crossorigin="anonymous"` y `no-referrer` de la tabla; una librería ya presente no se vuelve a pedir; un fallo (red o SRI) rechaza con el mensaje de siempre («no se pudo cargar el soporte de …»), retira el `<script>` muerto y NO se queda recordado (el siguiente intento vuelve a probar); un `<script>` que carga sin dejar su global también es un fallo; una librería desconocida se rechaza. **The local copy of the CDN libraries** that the browser suites use instead of the live CDNs (`tests/browser/_cdn.mjs`): every CDN library the shipped HTML declares and the three of `LAZY_LIBS` are on one of the two CDNs it serves and it knows their integrity; bytes match their own sha256, sha384 and sha512, any one of several values is enough, other bytes do not match (they are not kept), and an algorithm SRI does not allow or an empty value never match.

### `browser/perf-markers.mjs`

**Salida de `npm test`:**
```
── Navegador: índice de oyentes de Leaflet — mismo comportamiento con y sin el parche, trabajo y tiempo al añadir miles de marcadores
  añadir al mapa (ms): 2 500 → 197 antes, 148 después; 10 000 → 1473 antes, 573 después
BROWSER MARKER PERF TESTS OK
```

**Qué cubre:** el índice de oyentes de `L.Evented` (`09-leaflet-events.js`), comparando el ANTES y el DESPUÉS en la misma página (`setListenerIndex(false)` devuelve los métodos originales de Leaflet). **Equivalencia**: los mismos escenarios, con y sin el parche, dan el mismo resultado — 120 oyentes (más que el umbral del índice), duplicados rechazados, la misma función con otro contexto sí es otro oyente, quitar uno y volver a ponerlo (una sola vez), quitar algo que no está, `once` (una vez y se puede volver a registrar), quitar con un `fire` en marcha (Leaflet sustituye entonces la lista por una copia y el índice tiene que seguirla), quitar todos y empezar de nuevo, el propio objeto como contexto, y un marcador real que sigue al zoom sin que el mapa acumule oyentes al añadir, quitar y volver a añadir un grupo. **Trabajo**, determinista: cuántos oyentes recorre la búsqueda lineal original al añadir 4 000 marcadores (N²/2 sin el parche; con él, menos de 40·N, más de 100 veces menos). **Tiempo**, con holgura: añadir 10 000 marcadores es al menos un 20 % más rápido con el parche y su coste crece más despacio con N. Se comprobó que FALLA con un índice defectuoso: con `_on` que no actualiza el índice (se registran duplicados) y con una copia de la lista que no hereda el índice. Una `_off` que no actualiza el índice NO falla, y es correcto: un «está» de más cae a la búsqueda real, y solo un «no está» de más es peligroso.

### `browser/offline.mjs`

**Salida de `npm test`:**
```
── Navegador: uso sin conexión — el worker guarda las librerías y la página, recargar sin red arranca con el árbol guardado y las librerías bajo demanda, una red colgada saca la copia, y con red se ve la versión nueva
BROWSER OFFLINE TESTS OK
```

**Qué cubre:** el recorrido de quien tiene una pestaña descartada, con un servidor propio (`serveSite`, `_browser.mjs`: `up`, `down` que corta la conexión y `hang` que no contesta) y con service workers PERMITIDOS (las demás suites los bloquean, ver `browser-tests.md`). **Con red**: el worker se registra, y quedan guardadas todas las librerías de la lista (las del HTML, las tres bajo demanda y las imágenes) y la página, sin ejecutar las bajo demanda. **Sin red** (servidor cortado y `setOffline`): el indicador «Sin conexión» y su aviso aparecen al perderla; se RECARGA y la aplicación arranca controlada por el worker, con el árbol guardado en IndexedDB, el indicador visible, geotiff.js, proj4 y html2canvas se cargan desde lo guardado con su SRI, sin violaciones de la CSP, y un fallo de red se explica como «sin conexión» y no como CORS. **Red colgada** (conexión aceptada y sin respuesta): la página sale con la copia pasado el tope de 4 s, no se queda esperando. **Con red otra vez**: la recarga trae la versión NUEVA del servidor (red primero, no caché primero) y el indicador desaparece. Se repitió 8 veces seguidas sin fallos, también contra `kitelocal.min.html`.

### `browser/lazy-libs.mjs`

**Salida de `npm test`:**
```
── Navegador: html2canvas, geotiff.js y proj4 bajo demanda — el arranque ya no las descarga, una sola petición, el SRI sigue bloqueando y el PNG funciona
  scripts de CDN al arrancar: 254 KB (antes 885 KB; las tres suman 631 KB)
BROWSER LAZY LIBS TESTS OK
```

**Qué cubre:** `ensureLib` end to end, with the CDN's own bytes served from the tests' local copy (`tests/browser/_cdn.mjs`, see `lazylibs.js`). **Antes/después en bytes**: al arrancar no existen `html2canvas`, `GeoTIFF` ni `proj4`, ninguna se pidió al CDN y los scripts de CDN del arranque pesan menos de 300 KB (el «antes» es esa cifra más lo que las tres pesan al pedirlas, medido de lo que responde el CDN: menos del 40 % de lo que se descargaba). **Una sola petición**: dos peticiones simultáneas de proj4, una descarga y un `<script>` con el SRI de la tabla y `crossorigin="anonymous"`; pedirla otra vez ya cargada no descarga nada. **El SRI sigue protegiendo**: con un CDN simulado que sirviera otro contenido para geotiff.js, el navegador lo bloquea (el global NO llega a existir), `ensureLib` rechaza con el mensaje de siempre, no deja un `<script>` muerto ni recuerda el fallo, y con el CDN bueno el siguiente intento funciona. **PNG**: la exportación real carga html2canvas, entrega un `.png` y deja los controles como estaban; con la descarga abortada avisa «No se pudo cargar el soporte para exportar PNG» SIN dejar los controles ocultos.

### `browser/mobile-notice.mjs`

**Salida de `npm test`:**
```
── Navegador: aviso al abrir desde un móvil — «Continuar» deja solo el mapa, el panel cabe y su flecha es alcanzable, se recuerda, y no lo reciben una tableta ni un escritorio estrecho
BROWSER MOBILE NOTICE TESTS OK
```

**Qué cubre:** el aviso «Mejor desde un ordenador» (`50-splitter.js`), con dispositivos EMULADOS de verdad (táctil + `isMobile`). **Quién lo recibe**: un teléfono en vertical (390 × 844) y en horizontal (844 × 390). **Quién no**: una tableta táctil (820 × 1180), una ventana de escritorio de 390 px con ratón y un escritorio normal — sin aviso, sin `phone-layout`, sin nada guardado, y con el panel en sus 400 px de siempre. **El diálogo**: modal y accesible (`role="dialog"`, `aria-modal`, nombre «Mejor desde un ordenador»), cabe entero en la pantalla, el foco entra en él y «Cerrar» queda a la izquierda de lo que confirma. **«Continuar de todos modos»**: el aviso se cierra, el panel se oculta con el MISMO `nav-hidden` del botón ◀, el mapa ocupa los 390 px y Leaflet lo sabe (`invalidateSize`), la flecha ▶ está a la vista y la elección se guarda (`mobileView` = `map`). **Que no sea una trampa**: con el panel mostrado en el móvil, cabe en la pantalla y su flecha también, y con un TOQUE real (`tap`) se alterna panel ↔ mapa. Se comprobó que falla sin el ancho de móvil (la flecha queda fuera de la pantalla y el toque no llega). **Recordar**: al recargar no vuelve a preguntar y se aplica lo elegido. **«Cerrar»** se queda con el panel (ocupando la pantalla, con su flecha) y también se recuerda; **Escape** es «Cerrar», nunca «Continuar».

### `browser/theme.mjs`

**Salida de `npm test`:**
```
── Navegador: tema de la interfaz — automático según el sistema, claro/oscuro forzados, Cancelar/Aceptar y recarga, sin tocar el mapa
BROWSER THEME TESTS OK
```

**Qué cubre:** El tema de la interfaz (`light-dark()` + `data-theme`, ver `.claude/rules/theme.md`) con colores COMPUTADOS en Chromium, no con la hoja de estilos leída como texto. En «Automático» (sin `data-theme`) el panel y el texto siguen a `prefers-color-scheme` y cambian EN VIVO al emularlo, sin recargar; un diálogo, los botones de zoom de Leaflet y la atribución se oscurecen con él (esta última exige `.leaflet-container` delante en el selector: Leaflet pinta la suya con una regla más específica). «Claro» forzado gana a un sistema oscuro y se previsualiza al momento; Cancelar vuelve a automático y no escribe nada en IndexedDB; Aceptar guarda (`dbLoadUiTheme`) y «Oscuro» sobrevive a recargar incluso contra un sistema claro, con `color-scheme: dark` (que es lo que oscurece los controles nativos), y el selector lo refleja al reabrir el panel. Y lo que NO cambia: el fondo del mapa es idéntico en claro y oscuro. No comprueba el contraste de cada color ni el aspecto — eso se mira con capturas.

### `browser/motion.mjs`

**Salida de `npm test`:**
```
── Navegador: movimiento y respuesta — con movimiento reducido nada se anima; sin él el menú y las ventanas entran (120/160 ms, el menú desde el punto pulsado y sin pasarse del borde), cerrar es inmediato, el botón responde al pulsar, el separador va con Pointer Events (agarre, captura, un invalidateSize por fotograma, nada en móvil), el tema se suaviza, la caja de coordenadas es un material y el título lleva tracking negativo
BROWSER MOTION TESTS OK
```

**Qué cubre:** Con el ratón real, el botón que pliega el panel de navegación NO se mueve al pulsarlo (con y sin movimiento reducido): se centra con su propio `transform` y la regla de pulsación se lo quitaba. El movimiento y la respuesta de la interfaz (`.claude/rules/motion.md`), con estilos COMPUTADOS y animaciones reales (`getAnimations()`) en Chromium. **Con `prefers-reduced-motion: reduce`** —lo que piden por defecto TODAS las demás suites desde `openApp`, para medir sin una caja a medio escalar—: el spinner no gira, el menú contextual y las ventanas salen sin animación y a opacidad completa, el botón pulsado no se mueve (pero sí se oscurece: la respuesta se queda) y elegir un tema no lo anima. **Sin esa preferencia**: el menú entra con `enter-menu` en 120 ms y crece desde el PUNTO PULSADO (`--ctx-origin`), también cuando el borde de la pantalla desplaza la caja (el origen sigue en el puntero); la caja desplazada cabe con su margen de 4 px (se mide con la entrada acabada; **falla con el tope calculado con `getBoundingClientRect`**, que lleva la escala de la entrada y dejaba la caja 4,8 px fuera: el tope usa `offsetWidth`/`offsetHeight`). Las ventanas entran con `enter-dialog` en 160 ms sin desplazarse y acaban sin transformación; cerrar es inmediato y sin animación de salida. **Pulsar**: con el botón bajado (sin soltar) ya tiene `scale(.97)` y se oscurece, la ayuda aún no se ha abierto, soltar fuera no acciona nada y al soltar vuelve a su sitio; uno deshabilitado no se hunde. **Separador**: pulsar no hace saltar el borde (se respeta el desfase del agarre), sigue al puntero 1:1 por encima del mapa (captura de puntero), pide como mucho UN `invalidateSize` por fotograma (llamadas ≤ fotogramas + 1), soltar termina el arrastre y con `phone-layout` no escribe `--nav-width`. **Tema**: al arrancar no hay transición; elegirlo en Propiedades pone `theme-switching` 250 ms y la retira. **Material**: la caja de coordenadas y la atribución llevan `backdrop-filter`, y con transparencia reducida (emulada por CDP; se omite si el Chromium no la soporta) la caja es opaca y sin desenfoque; con contraste alto cambia `--border`. El título del panel lleva `letter-spacing` negativo. La regla de que TODA `animation:` del CSS tiene su anulación en movimiento reducido la comprueba `tests/statics.js`. No comprueba cómo SE VE el movimiento ni su fluidez: eso se mira.

### `browser/arcgis.mjs`

**Salida de `npm test`:**
```
── Navegador: servicios ArcGIS (MapServer) como nodo del árbol — alta desde 🔗 leyendo solo el catálogo, filas por capa, layers=show de lo marcado con un solo redibujado, caja de cada tesela frente a Leaflet (también girado), opacidad, «Traer como datos» (páginas, etiquetas HTML, errores, reintento, tope y cancelación), recarga sin catálogo, borrar y deshacer, lo ajeno llega apagado y un servicio que falla se ve
BROWSER ARCGIS TESTS OK
```

**Qué cubre:** Un servicio ArcGIS MapServer, de punta a punta, con un servidor simulado (`ctx.route` sobre un dominio https de mentira; la CSP deja `connect-src`/`img-src` abiertas a https). Pegar en 🔗 una petición `/export` entera con un `token` lee SOLO el catálogo (`?f=json`, sin la consulta ni el token pegados) y el diálogo dice el nombre, las capas (las tablas no cuentan) y cuántas ofrecen datos, sin tocar el árbol hasta «Añadir al árbol». El nodo cuelga de «Servicios de mapas», guarda la dirección sin consulta, tiene una fila por capa en el orden del servidor con las de `defaultVisibility` marcadas, y las filas de las capas no llevan ↑ ↓ ni ×, mientras el servicio sí. Las teselas piden `layers=show:` de lo marcado con `bboxSR`/`imageSR` 3857, 512 px y 96 dpi, y la caja de CADA tesela pedida coincide con la que Leaflet calcula (al cm), también con el mapa girado 30° y sin ninguna fuera del mundo. Marcar dos capas seguidas redibuja UNA vez (no se llega a pedir el estado intermedio); un grupo pide sus hojas y nunca su id; con todas las capas apagadas el servicio queda apagado, sale del mapa y no pide más teselas, y marcarlo entero marca todas. El diálogo de propiedades del servicio solo ofrece la opacidad, con vista previa y Cancelar; su pestaña «Atributos» enseña la dirección tal como se pegó, cuántas capas trae y la atribución, sin ningún campo que editar, y el servicio tiene su botón ℹ mientras las filas de sus capas no. Supr y F2 sobre una capa del servicio no hacen nada y se explica por qué. KML y GeoJSON lo dejan fuera UNA vez, por su nombre; el `.kite.json` lo lleva entero (con el grupo y sus hijas). Tras recargar vuelve con sus capas, su estado y su opacidad SIN volver a pedir el catálogo. Borrar lo quita del mapa y Ctrl+Z lo devuelve con su estado. Un servicio de un `.kite.json` ajeno llega APAGADO, con todas sus capas, y se avisa nombrando el servidor; uno con dirección http no se construye. Un servicio cuyas teselas vienen con un `{error}` y HTTP 200 las deja con contorno rojo y avisa UNA vez con el texto del servidor. **«Traer como datos» (⤓)**: solo las capas con datos llevan el botón (el grupo no) y con su título; pulsarlo pide la ficha y el recuento una vez cada uno y los datos en tres páginas de 2 con orden estable por el OID, WGS84, todos los atributos, GeoJSON y sin filtro espacial; el selector del nombre aparece la primera vez y entran las cinco entidades en «Descargas › Descarga 1» (con la barra de progreso ya oculta y el botón de vuelta a su estado), y Ctrl+Z quita todo, carpeta incluida; una capa con etiquetas HTML en un atributo abre la pregunta de siempre y, respondida «Eliminarlas», el atributo queda sin ellas (y el indicador de corte en lo alto de la respuesta también pagina); un `{error}` del servicio se avisa con su texto, no se reintenta y no deja carpeta; un 503 pasajero se reintenta y sigue (la misma forma de atributos ya no vuelve a preguntar el nombre); más de 100 000 entidades se rechaza sin pedir ninguna página; pulsar el botón (que durante la descarga pasa a cancelar) otra vez cancela en el acto, sin diálogo ni barra; y un servidor sin paginación entrega solo su límite en UNA consulta sin desplazamiento ni orden, con el aviso de cuántas de cuántas. **Rótulos**: la capa que el servidor rotula con un campo (la 23, `$feature.NAME_TXT`) entra con ese campo como nombre SIN preguntarlo, con el nombre siempre a la vista (un rótulo permanente por elemento, el `textAlways` guardado en cada capa y un aviso que dice de qué campo sale); una capa sin regla de rotulado (la 10) no añade ningún rótulo. **Asociación de nombre por capa**: una segunda capa con los MISMOS campos que otra ya descargada vuelve a preguntar el nombre (antes se le aplicaba en silencio el de la primera), quedan tres asociaciones con el servicio y la capa en la clave, «Índices de GeoJSON» las lista por separado con «Servicio_5 · capa N» y volver a traer la misma capa no pregunta. Un servicio dentro de una carpeta NUNCA desplegada (registros pendientes) se serializa igual que uno con filas, su capa está en el mapa, apagar y encender la carpeta apaga y enciende la capa y todas sus hijas y pide el `show:` de las hojas marcadas sin que haya filas, y borrar la carpeta quita la capa. Un árbol guardado en v8 (anterior a los servicios) se lee tal cual con `TREE_SCHEMA` 9. Sin violaciones de CSP. Y que una capa de DATOS con regla de rotulado (una «Hija B» con puntos rojos y `$feature.NAME_TXT`) SÍ abre el selector del nombre, con ese campo ya marcado y la vista previa del nombre, sin dibujar rótulos permanentes, y que la segunda vez usa la asociación guardada sin preguntar.

### `browser/user-bases.mjs`

**Salida de `npm test`:**
```
── Browser: user base layers — add, edit and delete (with confirmation), tile templates and TMS, WMS with its GetCapabilities and own catalog, reload and server errors
BROWSER USER BASE LAYERS TESTS OK
```

**Qué cubre:** The user base layers end to end, with simulated tile and WMS servers (`ctx.route` on fake https domains; the CSP leaves `connect-src`/`img-src` open to https, so it is the same path a real one follows). With none, the list has no delete button and ends in the «+» button, and the two old fixed «Custom» rows are gone. The «+» opens «Nueva capa base» on the tile type with its help and the TMS box; choosing WMS switches the help, hides TMS and changes the example address. An `http://` address, a template with an unknown placeholder (named in the error) or without `{y}` keep the dialog open and send nothing. Adding a tile template puts the layer ON, last in the list (top of the stack, highest z) with gear and ×, and its tiles are requested in the template's order and format. The gear opens «Modificar capa base» with name and address and the type fixed; renaming changes the row without rebuilding the layer, and a base address with TMS rebuilds it with `{z}/{x}/{y}.png` and `tms`. A WMS added with a whole GetCapabilities pasted, and no name, takes the server's host as its name and sends ONE GetCapabilities with the OGC parameters once and its own `map=` kept; the selector offers the server's layers grouped as published; on, it asks `GetMap` of the first layer in the version the server announced (1.1.1 → `srs`), Web Mercator and PNG; changing the layer asks the other one. A second WMS has its own catalog and the first keeps its own and its chosen layer. After a reload the three layers come back with their state, order, chosen layer, TMS and the version rebuilt when the catalog arrives, and the key of the retired «Custom» layer is deleted at boot without migrating it. The × asks for confirmation naming the layer; Cancel and Escape keep it; «Eliminar» removes it and leaves the stack contiguous. A WMS whose GetCapabilities answers an OGC exception shows it in the selector («Servidor en mantenimiento»); one that only announces JPEG gets `GetMap` in `image/jpeg` without `transparent`; one whose `GetMap` answers an exception with HTTP 200 leaves EVERY tile with a visible 2 px red outline, a notice with the server's text naming the layer, and only ONE tile requested again to diagnose. Escape closes the dialog without adding anything. With `USER_BASES_MAX` layers the «+» is disabled and says why, and no more can be created. No CSP violations nor page errors.

### `browser/whats-new.mjs`

**Salida de `npm test`:**
```
── Browser: the what's new window at startup — releases since 2.0, close by button, × or Escape, comes back until the box is ticked, a new version shows it again, and it waits for the phone notice
BROWSER WHATS NEW TESTS OK
```

**Qué cubre:** The «Novedades» window end to end (every other suite keeps it closed through `stubTiles`; this one passes `{ whatsNew: true }`). It opens on its own at startup with the focus inside, titled «Novedades», «desde la versión 2.0.0», one section per released version newest first (the first, the running one) and nothing from «next»; the box starts unticked and the record notes the version and since when it lists. «Cerrar», the × and Escape close it; unticked, it comes back at every reload with the same list. Ticked and closed, the record says so and a reload does not show it. A record from three releases back (ticked) shows it again listing the THREE versions after it, each with all its items (a «latest only» window would fail here), and the new record says so. A tampered record counts as nothing saved (since 2.0). On a phone, the «Mejor desde un ordenador» notice comes first, without the window on top, and closing it opens the window. No page errors nor CSP violations. Expectations are computed from the page's own `VERSION` and `WHATS_NEW`, so a release does not touch the suite.

### `browser/url-import.mjs`

**Salida de `npm test`:**
```
── Navegador: añadir desde una dirección, en dos pasos y con cancelación
BROWSER URL IMPORT TESTS OK
```

**Qué cubre:** Añadir contenido desde una dirección, de punta a punta: que el paso 1 diga qué ha llegado SIN tocar el árbol y que solo «Añadir al árbol» lo toque, colgando todo de una sección «Descargas» que se REUTILIZA —como «Lugares» o «Elevaciones»— con una «Descarga N» numerada por descarga dentro; que con el resultado en la mano «Descargar» quede deshabilitado y que tocar la dirección lo reactive invalidando el resultado; una URL sin extensión reconocida por su contenido; KMZ por la firma del zip; página HTML con la pista del enlace «Raw»; 404; tope de tamaño por `content-length`; y CANCELAR UNA DESCARGA EN VUELO con el botón, que durante la descarga pasa a «Cancelar descarga» —sin esperar al tope de 20 s—, dejando el diálogo abierto y la dirección puesta para reintentar. La suite sirve los ejemplos desde el MISMO origen que la aplicación, porque con `connect-src 'self' https:` otro puerto lo bloquearía la política y no el servidor.

### `browser/cog.mjs`

**Salida de `npm test`:**
```
── Navegador: ortofotos COG — UTM 30N y Web Mercator en su sitio, vista general, malla frente a proj4, giro, opacidad, MDT con altitud bajo el cursor, recargar, deshacer, limpieza de blobs y subida de la base v3
BROWSER COG TESTS OK
```

**Qué cubre:** Ortofotos COG de punta a punta, con geotiff.js y proj4 de verdad. La suite FABRICA sus GeoTIFF en mosaico byte a byte (512 × 512 px a 1 m centrados en la Puerta del Sol, un color por cuadrante, y una vista general de 256 × 256 con los mismos cuadrantes a media intensidad) y lee el color del LIENZO de la tesela en el centro de cada cuadrante: en ETRS89 UTM 30N y en Web Mercator cada uno cae en su sitio; a zoom 14 se lee la vista general; la malla de 16 × 16 se separa de proj4 punto a punto menos de 0,05 px; con el mapa girado 30° sigue en su sitio; el diálogo de propiedades enseña y aplica la opacidad; tras recargar vuelve con su opacidad y se pinta desde el blob guardado; borrar quita el nodo pero no los bytes, deshacer lo devuelve, y al arrancar se borran solo los bytes que ya no nombra nadie; los husos UTM de WGS84 (norte y sur) y de ETRS89, con el este de 500 000 m en el meridiano central, el falso norte del hemisferio sur y la caja de una imagen en 32636 y 32736 en su sitio; un sistema que no está en la tabla (EPSG:2062) y una imagen de 16 bits en tres canales se rechazan sin dejar nodo ni bytes, igual que un `.ecw`, que además se reconoce y da la receta de conversión a COG; un MDT GeoTIFF de 32 bits en coma flotante se admite, se pinta con la rampa (lo bajo verde, lo alto más claro), deja transparente su cuadrante sin dato, da la altitud exacta de la celda con `demAltitudeAt` y en el cuadro de coordenadas (en la unidad de Propiedades), y uno sin ninguna altitud válida se rechaza sin dejar restos; exportar avisa de que la ortofoto se queda fuera; y abrir esta versión sobre una base v3 con un árbol v7 conserva el árbol y deja la base en la versión actual con su almacén `rasters`. **A projection the file defines** (no EPSG code): a fabricated stereographic image in international feet with a false origin of (1000, −2000) ft has each quadrant where the suite's OWN proj4 string puts it, and the notice names the projection; an unsupported method (ObliqueMercator), the ED50 datum and a projection without its origin are rejected by name with no node or bytes left; and the real file that prompted it (`tests/fixtures/sesolles_1000ft.tif`, a radar coverage in a stereographic projection centred on 40.5° N 3.5° W, which Google Earth opened and KITE rejected) is accepted, its extent matches its four corners, four pixels read straight from the file (two pairs 12 px apart, each in a patch of its own colour) are drawn where the projection puts them, and after a reload it comes back with the same extent and is drawn from the stored blob.

### `browser/screening.mjs`

**Salida de `npm test`:**
```
── Browser: PREDICT coverage of a radar end to end — dropping a .scr (parsed before copying, blob kept), the polygon at FL125, the properties dialog with live preview and Cancel/Accept, the two panels (horizon by azimuth, line of sight) with their sliders, units and closing, saving and reloading, trees of schema 10 and 9 read as they are and 12 refused, a bad file rejected with its line, and exporting/copying leaves it out
BROWSER SCREENING TESTS OK
```

**Qué cubre:** The coverage layer of a PREDICT `.scr` file (`74-screening-layer.js`) in the real application. It drops the gunzipped Sesolles fixture and checks the node (kind `screening`, FL125 by default, one blob in `rasters`), the properties dialog (level field and slider kept in sync, live preview of the polygon, Cancel restoring it and Accept keeping it; the levels (single mode with the end and step grey and the end copying the start, steps mode with three separate values, an end below the start raised, a step widened past 40 levels), the sensor as a table in the «Atributos» tab following the distance unit, the range in the unit of Propiedades (never 0, at most 250 NM, shorter draws less), the three tabs (Estilos, Coberturas, Atributos) with each field in its own, the «Estilo» of the outline and the fill (and the controls it greys), the line-of-sight axis that ends 10% past the covered line (and the azimuth on the map that stops at the limit of the coverage), the horizon panel reaching 250 NM with all 720 azimuths and the circle that follows its slider on the map, and the colour and opacity of outline and fill each on their own, with a foreign record falling back to defaults), both panels (the azimuth-horizon curve and the line of sight with its level line and covered intervals, the sliders and the red azimuth line on the map, the unit of distance and altitude following Propiedades, closing with × and Escape), persistence across a reload, a tree of schema 10 or 9 read as it is and one of schema 12 refused, a bad file rejected with its line number and leaving no node or blob, and that exporting a folder or copying to the system clipboard leaves the coverage out.

### `browser/screen-overlay.mjs`

**Salida de `npm test`:**
```
── Navegador: leyenda de un KML (ScreenOverlay) — una fila propia sin lupa, a 10 px y 40 px del visor como dice el KML y a su tamaño, no gira ni se mueve con el mapa, casilla, opacidad, guardar y recargar (también en una carpeta sin abrir), lo que no se puede dibujar avisa, un registro ajeno se valida y un árbol v9 se lee
BROWSER SCREEN OVERLAY TESTS OK
```

**Qué cubre:** The legend of a KML end to end. The suite builds its own KMZ in the page (the application's JSZip) around the REAL `<ScreenOverlay>` of the `300.kmz` that prompted it and its real image (`tests/fixtures/leyenda-300.png`, 286 × 132 px). **One row «Leyenda»** of its own kind (`screenOverlay`), counted in the import summary, with 🎨 and without 🔍; its image is where the KML says (10 px from the left and 40 px from the bottom of the viewer, at its own size), a child of the map container and in no pane, and it never takes the pointer. **It belongs to the screen**: turning the map 30°, dragging and zooming it and resizing the viewer leave it exactly where it was. **Checkbox** (off takes the image away, on brings it back once), **opacity** from the properties dialog (live, Cancel gives it back, Accept keeps it in the layer and the node) and undo after deleting it. **Saved** as v10 with the image in the segments and not in the skeleton, and back after a reload with its opacity and place; also inside a folder that is never opened (the folder stays closed with its content pending, the legend is on screen, switching the folder off and on takes it away and brings it back). **What cannot be drawn warns and leaves nothing**: a KMZ without the image, an ADDRESS instead of a file (nothing is requested from it), a `.tiff` and an `.svg` inside the KMZ, a bad position that is replaced and counted, a rotation that is reported and not applied, and `<visibility>0</visibility>` (the row exists, unticked, with no image). **Foreign records and versions**: tampered `dataUrl`s (`javascript:`, svg), points and a number as text are dropped while a good one stays; the `.kite.json` carries the legend in schema 10; a KML export names it as left out; v9, v8 and v7 trees are read as they are, a v11 one is refused, and a v9 root saved in the database itself is read at start-up.

### `browser/shp-import.mjs`

**Salida de `npm test`:**
```
── Navegador: shapefiles — piezas sueltas, .zip y 🔗, EPSG:25830 en su sitio, codificación, ED50 y huérfanos
BROWSER SHP IMPORT TESTS OK
```

**Qué cubre:** Importar shapefiles de punta a punta, con la librería `shapefile` y proj4 de verdad. La suite fabrica sus `.shp` y `.dbf` byte a byte con coordenadas UTM 30N calculadas por `latLngToUtm` de la propia aplicación, así que sabe dónde debe caer cada cosa: piezas sueltas en desorden y con mayúsculas dan un nodo, y la Puerta del Sol en EPSG:25830 cae a menos de 0,5 m; el `.cpg` UTF-8 se respeta y sin `.cpg` un `.dbf` en Latin-1 se lee bien; polilínea y polígono con agujero; sin `.dbf` entra y el resumen lo dice; una pieza sin su `.shp` se avisa; sin `.prj` y en metros se rechaza sin dejar nada a medias; las mismas cifras con un `.prj` ED50 se desplazan lo que toca (100–200 m) y el resumen lo dice; un `.zip` con dos shapefiles da dos nodos e ignora `__MACOSX`; y por 🔗 el diálogo reconoce el zip como «shapefile comprimido» y lo añade en «Descargas › Descarga N». Sirve el zip desde el mismo origen que la aplicación, por la CSP.

### `browser/oneworld.mjs`

**Salida de `npm test`:**
```
── Navegador: una sola Tierra — sin copias en horizontal, con tope de arrastre y suelo de zoom
BROWSER ONE WORLD TESTS OK
```

**Qué cubre:** Una sola Tierra: que la capa base se cree con `noWrap` y no pida teselas fuera del mundo, que `maxBounds` acote a la franja Mercator (±85,051…, no ±90) con viscosidad 1 y que pedir un centro tres mundos más allá quede dentro, y que el suelo de zoom siga al tamaño de la ventana en LOS DOS SENTIDOS —el mundo llena la vista en ese zoom y no en el anterior—. Lo último es el fallo que tuvo `fitWorldMinZoom`: `getBoundsZoom` acaba en `Math.max(getMinZoom(), …)`, así que el suelo solo subía y tras encoger la ventana ya no se podía alejar; por eso se mide encogiendo DESPUÉS de agrandar.

### `browser/undo-create.mjs`

**Salida de `npm test`:**
```
── Navegador: crear un marcador, un polígono o una medición se puede deshacer y rehacer
BROWSER UNDO CREATE TESTS OK
```

**Qué cubre:** Reportado como bug: crear un marcador (📍), dibujar un polígono (⬠), o crear una medición de ruta (⤳) o de círculo (◯) no llamaba a `pushUndo`, así que Ctrl+Z no las deshacía. La suite crea cada uno de los cuatro con gestos reales (clic/doble clic/arrastre, no llamadas directas a la función interna salvo `createPin`, que no es un gesto de arrastre) y comprueba que `undoLast()` lo quita del árbol y `redoLast()` lo devuelve. `pushUndo` se llama justo ANTES de la mutación en cada camino de creación (mismo patrón que ya usan borrar/mover/pegar), no dentro de «Aceptar»/«Cancelar» del diálogo de estilos: la creación ya es una acción completa y guardada desde el momento en que aparece en el árbol. **Con el foco en el visor** (teclado real): Ctrl+Z deshace la creación de un marcador y Ctrl+Y la rehace sin sacar el foco del mapa; con la herramienta de polígono activa no tocan el árbol, y «z» sola o con Alt tampoco. El marcador y la ruta cierran su diálogo de propiedades con «Aceptar» antes de deshacer, para no mezclar esto con si deshacer debe además cerrar un diálogo abierto sobre el nodo que desaparece — cuestión aparte, no la que prueba esta suite.

### `browser/arc-draw.mjs`

**Salida de `npm test`:**
```
── Navegador: medir un arco — centro, inicio y recorrido del perímetro, guardado como ruta de N tramos
BROWSER ARC DRAW TESTS OK
```

**Qué cubre:** La herramienta «Medir arco» con clics y movimientos de ratón DE VERDAD. Un clic sin arrastre fija el centro y deja el radio a medias; el siguiente fija el inicio y pasa a recorrer el perímetro (arrastrar del centro al inicio también vale). El barrido sigue al ratón: +90° en horario, −190° en antihorario (más de media vuelta). Al terminar sale una RUTA normal (`type "route"`, sin tipo propio) llamada «Arco N», con `arcSegments`+1 waypoints (16 por defecto, el valor de la preferencia al terminar), todos sobre el círculo, empezando en la orientación del inicio y acabando donde se hizo el último clic, con las etiquetas de tramo apagadas y sin abrir diálogo. Un clic sin barrido no crea nada y sigue dibujando; Escape a medias cancela sin dejar nodos; Ctrl+Z deshace; y tras recargar vuelve como la misma ruta. Con las etiquetas de tramo apagadas (nacen así), ni abrir el diálogo ni Cancelar —que restaura los vértices— las vuelven a mostrar, y marcar la casilla sí. Los `mousemove` se espacian 60 ms: Chromium agrupa los que llegan en un mismo fotograma.

### `browser/rotation.mjs`

**Salida de `npm test`:**
```
── Navegador: rotación del mapa — brújula, botón central, R, etiquetas horizontales, detección de capas, consulta de elevación deshabilitada, PNG y bordes del mundo
BROWSER ROTATION TESTS OK
```

**Qué cubre:** La rotación del mapa con ratón y teclado de verdad. La brújula va encima del panel de mapas base (y no aparece ningún control de giro ajeno); arrastrarla 60° en sentido horario gira el mapa 60°, el norte queda en pantalla en esa dirección y la aguja lo señala; un clic sin arrastre y la tecla R con el foco en el visor vuelven a 0, pero una «r» escrita en el buscador no gira nada. La brújula y el botón de capas miden lo mismo y la brújula no lleva texto. Con el botón central, 120 px a la derecha giran 60° en sentido horario sin arrastrar el mapa, el punto pulsado se queda bajo el cursor (a menos de 1,5 px), el cursor es la rosa de los vientos mientras dura y se quita al soltar; un clic central sin mover no hace nada y el botón izquierdo sigue arrastrando sin girar. A 45° las etiquetas (de un polígono y de una medición) siguen horizontales y un clic sobre un polígono estrecho y diagonal lo encuentra (la criba de dos esquinas lo dejaba fuera: comprobado que falla sin el arreglo). Con el mapa girado, «Consultas › Elevación» del menú contextual sale deshabilitada con el motivo y llamarla igualmente no crea capa; con el norte arriba vuelve a estar disponible. El PNG incluye la brújula solo con el mapa girado. A zoom mínimo y 45° el suelo de zoom sube, ninguna esquina cae fuera del mundo y ningún mapa base pide teselas fuera de rango (antes, 400 y aviso falso); arrastrar contra el borde del mundo girado no hace saltar la vista. La iluminación día/noche, leída píxel a píxel del lienzo WebGL a 70°, sombrea donde es de noche de verdad (sin el arreglo del shader, cero).

### `browser/rotation-core.mjs`

**Salida de `npm test`:**
```
── Navegador: giro incorporado — conversiones, marcadores, etiquetas, popups, arrastre, teselas, encuadre y pellizco con el mapa girado
BROWSER ROTATION CORE TESTS OK
```

**Qué cubre:** Lo que antes daba leaflet-rotate y ahora es código propio (`08-map-rotation.js`), sobre el mapa real; los gestos van en `browser/rotation.mjs`. Guardián: `L.version` es `LEAFLET_PATCHED` y existen todos los originales de Leaflet en los que se delega (`leaflet`). `setBearing` normaliza (370° → 10°, −30° → 330°) y dispara `"rotate"`; existen `rotatePane`/`norotatePane`. A 0, 33,3, 45, 90, 180 y 270°: latlng → pantalla → latlng con ≤ 1 px, capa ↔ pantalla inversa exacta y el norte en pantalla hacia el ángulo girado. Marcador, etiqueta permanente y popup siguen pegados a su coordenada (≤ 1 px respecto a su posición con el norte arriba) y derechos (misma caja); el popup también en un segundo mapa CON animación de zoom (el visor de pruebas va sin GPU, sin ella). Arrastrar un marcador a 45° deja la coordenada bajo el puntero. A 0, 45 y 135°, las teselas pedidas y el lienzo cubren las cuatro esquinas de la vista. A 45°: `getBounds` contiene las esquinas, `fitBounds` deja la caja entera a la vista y `panInside` trae un punto de fuera. Pellizco a 60° (eventos sintéticos al manejador): separar los dedos al doble acerca un nivel y el punto entre ellos sigue debajo. Comprobado que fallan sin su arreglo: popup sin animación de zoom, teselas, `panInside` (los tres, fallos de leaflet-rotate 0.2.8 tal cual), arrastre del marcador y pellizco.

### `browser/keyboard-nav.mjs`

**Salida de `npm test`:**
```
── Navegador: teclado y rueda del visor — flechas, Re/Av Pág y rueda continuos, y el foco que se queda en el visor
BROWSER KEYBOARD NAV TESTS OK
```

**Qué cubre:** Flechas y Re/Av Pág con teclas de verdad sobre el visor enfocado. **El tiempo es virtual** (`page.clock`, ver «El tiempo en las pruebas»): con esperas reales fallaban al menos seis comprobaciones distintas con la máquina cargada. Playwright no autorrepite (un `keyboard.down` es un solo keydown, como el primero de una pulsación real antes del retardo de repetición): con el comportamiento anterior, mantener un segundo daba un único paso, y los casos de «mantener» FALLAN sin el cambio (comprobado contra la versión anterior). Flechas: un toque desplaza 80 px; manteniendo, a los 100 ms ya se ha movido y en un segundo recorre ~550 px (entre 520 y 600: la integral del perfil, menos la fase del fotograma); al soltar se para sin seguir ni rebotar; → y ↓ a la vez dan una diagonal; con Mayús va más de 2,2 veces más rápido; contra el borde norte del mundo la vista se queda dentro y quieta; con el mapa a 90°, ↑ desplaza 80 px hacia arriba de la PANTALLA. Tras desplazar sin mover el ratón, las coordenadas son las del punto bajo el cursor (mousemove sintético). Zoom: un toque de Re Pág acerca exactamente un nivel y uno de Av Pág aleja uno; mantenida, a los 350 ms el zoom es fraccionario (continuo), en un segundo sube más de dos niveles y al soltar queda en uno entero, con el punto bajo el cursor quieto (≤ 3 px); en el zoom mínimo, Av Pág no baja de él. Con el foco en el buscador, flechas y Re Pág no mueven el mapa. La chuleta ya no pide «Ctrl + arrastrar» para un círculo de medición y dice que basta con su diálogo de propiedades abierto. Rueda: una muesca va por niveles fraccionarios a los 80 ms y se asienta exactamente un nivel más arriba con el punto bajo el cursor quieto (≤ 2 px); tres muescas seguidas son tres niveles; cinco deltas pequeños de panel táctil (medio nivel) acaban en el entero siguiente; hacia abajo aleja uno; Ctrl+rueda queda anulada (no amplía la página) y la rueda sobre el panel de mapas base no hace zoom. Foco: clicar un marcador deja el foco en el visor (no en su icono) y va igualmente a su nodo; tras un guardado del árbol Re Pág sigue haciendo zoom sin mover el cursor del árbol y R sigue poniendo el norte arriba; un marcador enfocado con Tab conserva el foco cuando se reordena el pintado; al crear una ruta, su diálogo se abre al segundo punto con el foco todavía en el visor, y Re Pág hace zoom. Los once casos de rueda y foco FALLAN sin el arreglo (comprobado quitando cada pieza).

### `browser/elev-sources.mjs`

**Salida de `npm test`:**
```
── Navegador: fuentes de elevación en Propiedades y consulta puntual desde el menú contextual — carpeta por sesión, unidad de altitud, GeoTIFF, MDT25, reintentos y descubrimiento una vez por sesión
BROWSER ELEVATION SOURCES TESTS OK
```

**Qué cubre:** Las fuentes de elevación y la consulta puntual, con los servicios WCS FALSOS (`page.route`): el IGN con rejillas ASCII calculadas del recorte pedido, Digital Earth Africa con un GeoTIFF real de ese servicio (`tests/fixtures/dea-cop30-tenerife.tif`, LZW y float32 con hueco NaN); cada petición queda contada. Ya no hay botón ⛰ ni m/ft. Propiedades → «Fuentes de datos»: MDT05, MDT25 y MDT200 del IGN, los dos MDS y «Ninguna»; MDT05 y MDS del IGN por defecto, la dirección del servicio bajo el selector, Cancelar deshace y abrir el panel no consulta nada. Sin fuentes, la entrada del menú sale deshabilitada con el motivo. Desde el menú, la primera consulta crea «Elevaciones › Sesión AAAA-MM-DD HH:MM › Elevación 1 — MDT05 + MDS (IGN)» con sus 64 celdas (MDT, MDS y diferencia), pidiendo en Web Mercator, en ASCII aunque haya TIFF, y la cobertura de 5 m geográfica; ni «Consultando…» ni «añadida a…» en el registro, y una consulta ya descubierta no deja nada; la segunda va a la MISMA carpeta; GetCapabilities una vez por fuente, DescribeCoverage solo de las candidatas, y la elección (conjunto, cobertura, formato, celda) una sola vez en el registro; repetir la tesela no pide nada y lo dice. Las cifras de las celdas solo existen a la vista y desde el zoom 19 (ninguna a zoom 17). La unidad de ALTITUD las repinta y la de distancia no las toca; con el ratón encima el cuadro de coordenadas lee la celda (en pies, con la diferencia) sin pedir nada; al salir del visor desde encima de la cuadrícula esas filas se ocultan. La capa lleva 🔍 (y no 🎨) y la lupa la encuadra entera. Con el MDS en «Ninguna» no se le pide nada y las celdas no lo llevan. Con Digital Earth Africa, la tesela de Madrid ya pedida al IGN es otra consulta, pero cae fuera de su caja WGS84 y no se llega a pedir; un `InvalidSubsetting` con HTTP 404 es «sin dato» y la siguiente petición sigue en Web Mercator; el GeoTIFF se dibuja (2x2, solo superficie, la altura del ráster), su elección se anota una vez y la atribución de cada fuente aparece. Aceptar guarda la elección y la unidad de altitud; tras recargar siguen, y la consulta abre una carpeta de sesión nueva con la numeración seguida. Con MDT25 solo se describen y piden coberturas de 25 m y la capa lo lleva en el nombre. Dos 503 seguidos del MDS no llegan al usuario: al tercer intento la consulta crea la capa. Una celda de 200 m (solo MDT) lleva cifra desde el zoom 15 (en el 14, a ~27 px, no cabe y queda el relleno), en el 16 y en el 19 a la vista, con la altura recogida, y con el centro fuera de la pantalla la cifra va en lo que se ve de la celda (fallo reportado: no tenía ninguna).

### `browser/zip-docs.mjs`

**Salida de `npm test`:**
```
── Navegador: un .zip con varios KML y KMZ en carpetas — una fila por el zip, una carpeta por directorio (también anidados) y cada documento dentro de la suya, uno roto no frena a los demás (aviso con su ruta), sin ninguno legible no queda fila, el límite descomprimido cuenta todos juntos, y un zip con un solo KML (con o sin restos de macOS) sigue siendo un KMZ
BROWSER ZIP WITH DOCUMENTS TESTS OK
```

**Qué cubre:** a `.zip` built in the page with KML and KMZ files in folders (what berta-web writes), dropped through `handleDroppedFiles`. The tree: one row for the zip without its extension, a folder per directory (nested ones too), the document of the zip root beside them, each document's own Document folder inside its directory, one summary per document, the macOS `__MACOSX` forks ignored and the folders ticked. Several `.kml`, alone or mixed with `.kmz`, are all loaded, and a zip with a single `.kmz` keeps its folder under a row for the zip. A document that cannot be read is told by its path and its zip while the ones on both sides of it load. A zip whose documents are all unreadable leaves no row and says so; a zip with nothing useful names `.kml`, `.kmz` and `.shp`. The declared uncompressed size of all the documents together counts against the limit of Propiedades (each alone fits, together they do not: the first loads in name order, the second is refused with the reason). A zip with ONE `.kml` is still a KMZ with another name (its own tree, no row for the zip), also when a macOS `__MACOSX/._doc.kml` fork comes first in the archive. No errors in the console.

### `browser/kmz-limit.mjs`

**Salida de `npm test`:**
```
── Navegador: tamaño máximo de un KMZ descomprimido en Propiedades — 500 MB de partida, un KMZ que lo supera se rechaza diciendo tamaño y límite, subirlo lo deja entrar, fuera de rango se ajusta, Cancelar no guarda y Aceptar sobrevive a recargar
BROWSER KMZ LIMIT TESTS OK
```

**Qué cubre:** el ajuste «Tamaño máximo de un KMZ descomprimido» de Propiedades › Preferencias, por la interfaz real (campo + Aceptar). De partida 500 MB y el campo enseña sus cotas (1–4096). Con un tope de 1 MB, un KMZ fabricado en la página (~3 MB de relleno aleatorio, que no se comprime y así no topa con la cota de razón de compresión) se rechaza con un aviso que dice el tamaño, el límite y dónde cambiarlo, sin dejar nada en el árbol; con 10 MB, el mismo KMZ entra. Un valor fuera de rango se ajusta al límite (0 → 1, 99999 → 4096) y se avisa del rango, un campo vacío vuelve al vigente y los decimales se redondean a MB enteros. Cancelar deja el valor anterior; Aceptar lo guarda y sobrevive a recargar. `validKmzMax` solo acepta enteros en rango de su versión.

### `browser/elev-font.mjs`

**Salida de `npm test`:**
```
── Navegador: tamaño de las cifras de elevación (A− / A+ encima de la escala) — solo con una cuadrícula visible, se recuerda al recargar, y unas cifras que no caben en su celda se sustituyen por el relleno rojo o blanco del zoom 18
BROWSER ELEVATION FONT TESTS OK
```

**Qué cubre:** con una cuadrícula SINTÉTICA de celdas de 5 m (valores a mano, sin servicios): A− y A+ solo se ven con una cuadrícula en el mapa (se esconden al apagar la capa o borrarla), llevan título y se deshabilitan en los extremos; a zoom 20 con el tamaño de partida las cifras caben y las cajas medidas en el DOM están dentro de su celda; A+ las agranda hasta que no caben y entonces no hay cifras y el relleno es rojo (MDS−MDT > 1 m) o blanco, y A− las devuelve; a zoom 19 las celdas de 5 m (22 px) caen al relleno de aviso, y a zoom 21 vuelven las cifras; el escalón elegido sobrevive a recargar; tras un clic real el foco vuelve al visor y el botón recupera su color claro (no se queda «pulsado» con el fondo del hover); el PNG no incluye los botones. Además, `tests/elevtest.js` prueba lo puro (`gridFontSize` con escala, `elevCellBand`, `validElevFont`).

### `browser/elev-profile.mjs`

**Salida de `npm test`:**
```
── Navegador: perfil de una ruta — MDT y MDS por trozos, dos curvas, lectura con MDS−MDT, × arriba a la derecha, registro de la descarga, «Mostrar perfil» sin red, flecha en el mapa, zoom de cada eje, bloqueo del eje Y, solo segmentos rectos, malla común con la consulta puntual, clic derecho con el perfil debajo, huecos y cancelar
BROWSER ROUTE PROFILE TESTS OK
```

**Qué cubre:** El perfil de una ruta de punta a punta (el CSV descargado, en español con punto y coma y coma decimal y, cambiando el idioma, en inglés con comas y punto decimal, con las mismas cifras; y con la recta, Fresnel y las torres activados, las columnas Torre, Línea de vista y Fresnel 60 % inferior y superior: 1 y 2 en los waypoints extremos, la antena en cada torre y lo mismo que dibuja la gráfica a mitad de ruta), con el MDT y el MDS del IGN FALSOS (`page.route`, el simulador está en `tests/browser/_fakes.mjs` y lo comparte `tools/capturas.mjs`: rejillas ASCII de celdas de ~5 m alineadas a una malla fija, altura en función de la posición, el MDT 10 m por debajo) y una ruta de dos tramos en Madrid (~2 km). «Obtener perfil» existe en una ruta y no en un círculo, habilitado con una sola fuente y deshabilitado con su motivo sin ninguna o con la ruta más larga que el límite de Preferencias; el botón del diálogo de la ruta, igual, y en el de un círculo no aparece. El clic derecho REAL (`layersAtPoint` + `ctxItemsFor`) sobre la ruta sola ofrece «Obtener perfil». La descarga va por trozos y a las dos fuentes (4 a 8 peticiones, no cientos), la barra cuenta las zonas de las dos y llega al 100 %, y el × de la cabecera pasa de «Cancelar la descarga» a «Cerrar». El registro de depuración de la descarga: una línea por cada GetCoverage lanzado, con su dirección entera (con `scaleSize`), y por lo recibido (HTTP 200, tipo, tamaño, tiempo, y la rejilla leída con sus celdas, huecos y alturas), una cabecera por zona con su fuente y su caja, y el descubrimiento; mientras descarga, la ventana no cambia de alto y el registro scrollea por su cuenta, sin gráfica todavía, que aparece al terminar. Con el trozo del MDS que da 500, los cuatro intentos fallidos con su espera («se reintenta en 1 s»…, el último ya no) y la zona perdida. Sin pie: el × está arriba a la derecha dentro del `<h2>`, la gráfica llega hasta abajo de la ventana, el diálogo se llama por su título (no «… Cerrar») y pulsar el × con el ratón real lo cierra sin empezar a arrastrarlo. La gráfica: una cifra en negrita por vértice (inicio, quiebro, final) en km, con el quiebro exactamente en la distancia del primer tramo; la curva del MDT en azul y la del MDS en verde (color calculado), leyenda con cada fuente; un punto por celda recorrida en cada serie; ejes con sus unidades («Altura (m)»), y cambiar la de distancia o la de altitud la redibuja. En el árbol, «Perfil de «Ruta 1» — MDT05 + MDS (IGN)» en la raíz «Perfiles de ruta» (no en «Elevaciones») con SOLO las celdas recorridas, con MDT, MDS y su diferencia, y las curvas guardadas. Con el perfil DEBAJO de la ruta (dos capas bajo el cursor: el fallo real), el clic derecho sigue ofreciendo el perfil, ya como «Mostrar perfil». Mostrar, desde el botón y desde el menú: la gráfica sin ninguna petición ni capa nueva. La lectura: distancia, las dos alturas y su diferencia MDS−MDT con signo (igual a la resta de las dos), en rojo solo por encima de 1 m, en tres líneas que no cruzan la línea roja. La flecha del mapa: con el ratón en el vértice de la gráfica, sobre ese waypoint (≤ 2 px); a mitad del segundo tramo, sobre la línea dibujada y girada hacia el norte; al salir de la gráfica o cerrar, desaparece. Con el ratón REAL (`page.mouse`): la rueda acerca con el quiebro fijo bajo el ratón (menos de 2 m), su cifra sigue en negrita, el tope es exactamente 0,1 m por píxel y la escala de alturas se estrecha a lo visible; con zoom la flecha sigue cayendo en el waypoint y la lectura da 4 decimales en km; arrastrar 100 px desplaza 10 m sin cambiar el zoom (cursor de mano mientras); el botón − de distancia aleja al doble, centrado, y arrastrar se para al final de la ruta; alejar se para en la ruta entera. Eje de alturas: con la gráfica aparece la barra y la altura es automática; la rueda sobre el eje acerca la altura (no la distancia) y bloquea el eje Y; Mayús+rueda también; bloqueado, zoom y arrastre de distancia no cambian la altura y arrastrar 40 px hacia abajo sube la ventana de alturas lo mismo; desmarcar el bloqueo vuelve a lo automático y marcarlo congela lo que se veía; los botones de altura acercan a la mitad y alejan al doble, centrados; «Ver todo» vuelve a la ruta entera con altura automática. Solo segmentos rectos: ningún `<path>`, y cada vértice de cada polilínea es un valor de celda (con la ruta entera, diezmado; con zoom, todos los visibles). Tras recargar la página, «Mostrar perfil» saca las dos curvas de lo guardado, sin pedir nada. Mover un vértice vuelve a «Obtener perfil» y devolverlo, a «Mostrar». Borrar la capa del perfil vuelve a «Obtener» y deshacer el borrado, a «Mostrar», sin cuadrículas sobrantes en la lista viva. Con el MDT en «Ninguna», una sola curva y celdas sin la clave del MDT. Un trozo del MDS que da 500 siempre se dice («MDS: 1 de N zonas sin respuesta … tras 4 intentos») y deja un hueco solo en su curva; cancelar a mitad cierra el diálogo y no deja nada. El simulador hace lo que el servicio real (rejilla con origen en la esquina pedida, `scaleSize` respetado): las celdas del perfil dentro de la tesela de una consulta puntual tienen sus mismas esquinas y valores, todas caen en una sola malla y cada recorte lleva `scaleSize`; un servicio que lo rechaza se prueba una vez y el perfil sale igual sin él. El límite no cuenta con el MDT200 como única fuente (sí con MDT200 + MDS de 5 m) y el campo de Preferencias ajusta a la cota y avisa (150 NM → 100 NM, por debajo del mínimo → 100 m; vacío o ilegible vuelve al vigente; `min`/`max` en la unidad vigente). Casilla «Línea inicio–fin» y desplegable «Curvatura terrestre»: la recta negra (una polilínea) une el primer y el último valor del MDS (del MDT sin MDS) y sigue siendo la misma con zoom; la clásica dibuja el arco y su relleno, eleva el terreno el abultamiento, mete el nivel del mar en la escala, rotula eje y leyenda; la lectura añade «Curvatura» y «Despeje» (recta − terreno elevado); «Ninguna», y desaparece todo. Los tres modos (sin curvatura, tierra plana con el nivel del mar recto y la línea que baja L²/(8kR) en el centro, desde el inicio con la Tierra cayendo L²/(2kR) en el final y la línea recta, clásica) con su eje y su leyenda. Torres en vértices intermedios: un vértice por opción (numerados desde 1, «Inicio» y «Final») con el orden impuesto deshabilitando opciones, la línea continua empieza en la torre de inicio y su prolongación discontinua llega al inicio de la ruta, Fresnel solo entre las torres, la torre se dibuja en su vértice, la torre final en un vértice intermedio deja la prolongación hasta el final, la lectura fuera de las torres (despeje solo con la línea marcada, Fresnel y margen en guiones), y al abrir otra ruta los vértices vuelven a los extremos con la altura conservada. Presentación: el velo solo cubre lo anterior a la torre de inicio, los vértices de las torres llevan tinta y el otro queda apagado, una antena por torre con la altura rotulada solo en la que mide algo, bajo el cursor un punto de 8 px con anillo de 2 px en cada curva y en la recta (y ninguno al salir), las curvas a 2 px, y en oscuro MDT, MDS y Fresnel con sus pasos oscuros. Torres sobre el terreno (suben los extremos de la recta, se dibujan, se reconvierten al cambiar la unidad de altitud, se ajustan al tope con aviso, un campo vacío vuelve al vigente); frecuencia y elipsoide de Fresnel (contorno y zona del 60 % con su relación, radio central de la fórmula, leyenda con la frecuencia, a 4× la frecuencia la mitad, frecuencia 0 → mínimo, también con la curvatura y sin la recta marcada, lectura con radio y margen); y arrastrar la gráfica: horizontal torcido (3 px) no bloquea la altura, 60 px en vertical la bloquea y la desplaza lo mismo. Disposición rediseñada de la ventana: sin botones de zoom ni campo de frecuencia (el zoom es la rueda; Mayús+rueda acerca la altura), línea y elipsoide juntos encima de las torres (cada una con el desplegable de su vértice en su fila), rectángulo de lectura a la derecha y encima de la gráfica con una caja que no cambia entre lectura y reposo (guiones en reposo, filas apagadas atenuadas), pie con Bloquear eje Y, el desplegable Curvatura y Ver todo, casillas pulsables por su etiqueta (≥ 24 px). Propiedades → «Elevación y perfil»: diez pestañas, etiqueta «Frecuencia cálculos de Fresnel», previsualización en vivo en el perfil abierto, ajuste a la cota con aviso, Cancelar la deshace, Aceptar la guarda (IndexedDB) y se restaura al recargar. **Exportar el perfil**: «CSV» baja `Ruta 1-perfil.csv` (descarga real) con BOM, la cabecera en las unidades de la gráfica (`Distancia (km),Latitud,Longitud,MDT (m),MDS (m)`), una fila por distancia, en orden y sin repetir, desde el primer waypoint hasta el último AUNQUE la gráfica tenga zoom (con la distancia total de la ruta), el MDS por encima del MDT y ningún 0 inventado; «PNG» baja `Ruta 1-perfil.png`, un PNG de verdad al doble del tamaño de la gráfica más 30 px de título, que no está en blanco, con fondo, y cuyas curvas MDT y MDS salen en sus colores (los estilos de la hoja de la página, con variables y `light-dark()`, resueltos dentro del SVG), sin tocar la gráfica de la pantalla.

### `browser/elev-obstacles.mjs`

**Salida de `npm test`:**
```
── Navegador: polígonos con altitud como obstáculos del perfil — el modo de altitud del KML se conserva (y avisa una vez por archivo lo del fondo marino), el perfil recoge los visibles que cruzan la ruta (AMSL con su techo, AGL sobre el terreno del perfil sin peticiones nuevas), bloques en la gráfica con la frase de qué tapa la línea, lectura bajo el cursor, obstáculos y torres guardados con el perfil, «Actualizar obstáculos», el modo en la lista de puntos del polígono, y que mover o insertar un vértice con el ratón conserva las altitudes del resto
BROWSER ROUTE PROFILE OBSTACLES TESTS OK
```

**A polygon with altitudes and the mode left as the window opens** is exported to KML as `absolute`. **Qué cubre:** **«Altitud de todos los puntos»** (pone el valor en toda la lista, vacío avisa, Intro aplica, una línea rota impide reescribir, y no llega a la capa hasta el Aceptar del diálogo de estilos). **«Extruir hasta el suelo»** de la lista de puntos de un polígono (una casilla que guarda o quita `kiteExt` en un Feature nuevo, Cancelar no toca nada, la vista 3D pasa a pintar las cuatro paredes y la nota avisa de que sin altitud no hay paredes que pintar). de punta a punta, con el MDT y el MDS del IGN falsos (`page.route`) y la ruta de dos tramos de `elev-profile.mjs`. **Importar**: un KML con un polígono de cada modo (`absolute`, `relativeToGround`, `gx:relativeToSeaFloor` y `gx:clampToSeaFloor`, uno sin altitud y uno apagado) conserva el modo de cada uno en su Feature (`kiteAlt`) —el sin modo ni altitud queda sin marca y sin un 0 inventado—, avisa UNA vez por archivo («2 polígonos con altitud sobre el fondo marino…»), y el KML exportado escribe `<altitudeMode>`/`<gx:altitudeMode>` de vuelta y declara `gx:`. **Obtener el perfil**: solo entran los polígonos visibles con altitud que cruzan la ruta (la Antena AMSL a 700 m y la Torre AGL), no el apagado, ni el sin altitud (que ni se menciona), ni los del fondo marino (que se anotan); el techo AMSL es 700 m y el AGL queda 50 m por encima del terreno DEL PERFIL, sin ninguna petición nueva. **Gráfica**: un bloque por obstáculo con su leyenda «Obstáculos (2)»; sin la línea inicio–fin, la frase que dice cómo comprobarlo; con la línea a ras de terreno, rojo y «Obstáculos que tapan la línea: «Antena AMSL» (−…)»; con torres de 300 m, «Ningún obstáculo tapa la línea»; con el ratón real sobre la Antena, la lectura da «Antena AMSL · 700…» y un despeje positivo. **Referencia del despeje y de Fresnel** (`pf-ref`): por defecto la superficie y las etiquetas lo dicen («Despeje (MDS)», «Margen Fresnel (MDS)»); con el MDT, el despeje sube 10 m (el MDS del simulador va 10 m sobre el MDT) y el margen es siempre despeje − radio de Fresnel; con los obstáculos, el despeje es el del techo de 700 m, «Despeje obstáculo» se atenúa y fuera de un obstáculo queda en guiones; el radio de Fresnel no cambia con la referencia. **Guardado**: el `profile` de la capa y lo serializado llevan obstáculos y torres; tras RECARGAR, «Mostrar perfil» los trae (y las torres de 300 m) sin pedir nada; una torre cambiada tras recargar sobrevive a otra recarga (la capa es un registro o una fila recién hecha); «Actualizar obstáculos» recoge lo visible AHORA (quitada la Antena, queda la Torre) y lo guarda, sin red. **Lista de puntos**: el selector enseña el modo del KML (AGL), Cancelar y la × no cambian nada, Aceptar lo guarda y se vuelve a ver al reabrir; sin modo se enseña AMSL y, con puntos sin altitud, la nota; abrir y aceptar sin tocar no escribe un modo; un GeoJSON con altitud se lee como AMSL; y una ruta no tiene selector. **Mover un vértice conserva las altitudes** (fallo reportado: al arrastrar uno con las alturas cambiadas, todos los vértices volvían a 0 porque `cloneLatLngRings` tiraba la altitud y el primer arrastre volcaba esos anillos a la capa): un polígono de KML con alturas distintas (100, 200, 300, 400) se arrastra con el ratón real, varias veces, y los cuatro conservan la suya —también lo que da `toGeoJSON`—; un vértice insertado entre 100 y 200 queda a 150; Cancelar revierte lo movido sin perder las altitudes (la foto de Cancelar pasa por la misma función); Aceptar deja el vértice movido con ellas. Se comprobó que la prueba FALLA sin el arreglo.

### `browser/base-panel-close.mjs`

**Salida de `npm test`:**
```
── Navegador: la lista de mapas base se cierra al actuar fuera (clic en el mapa, el árbol o la cabecera, o una tecla), no con lo que se hace dentro ni con el selector de color, y Escape cierra antes lo que tenga encima
BROWSER BASE PANEL CLOSE TESTS OK
```

**Qué cubre:** con el ratón y el teclado reales. El botón de capas alterna la lista. **Fuera cierra**: un clic en el mapa, en el panel de navegación, en un botón de la cabecera (que además abre su diálogo), o una tecla pulsada con el foco fuera. **Dentro no**: una casilla, un deslizador de opacidad, una tecla con el foco dentro de la lista, el botón de color de la primera fila y pulsar dentro de su selector de color (que cuelga del `<body>`, fuera de la caja). **Escape** cierra primero lo que tiene encima (el selector de color: la lista sigue abierta) y luego la lista; Tab y las teclas de modificador no la cierran. Se comprobó que las cuatro comprobaciones de «fuera cierra» FALLAN sin los dos oyentes de `document`. **The windows opened from the list are part of it**: typing in «Nueva capa base», its Cancel, its ×, Escape and «Añadir» (with the server faked) leave the list open, and so does cancelling the delete confirmation of a user layer; with them closed, a click on the map still closes it (the mouse and keyboard cases fail without `BASE_PANEL_PARTS`).

### `browser/draw-pan.mjs`

**Salida de `npm test`:**
```
── Navegador: desplazar el mapa arrastrando mientras se dibuja un polígono o una ruta (el clic tras el arrastre no añade vértice), arrastrar un vértice no hace pan, el doble clic sigue cerrando, y el círculo y el arco siguen dibujando al arrastrar
BROWSER DRAW PAN TESTS OK
```

**Qué cubre:** con el ratón real y sin inercia del mapa. **Polígono**: con la herramienta armada el pan sigue activo; con un vértice puesto, arrastrar el mapa lo desplaza y NO añade vértice; el clic siguiente lo añade en la posición NUEVA del mapa; un clic con 2 px de temblor sigue siendo un clic; arrastrar un vértice lo mueve (sin otro vértice) y no desplaza el mapa; el doble clic sobre el último vértice sigue cerrando el polígono. **Ruta**: arrastrar antes del 2.º punto no la crea, el clic siguiente sí, y con la ruta ya creada y su diálogo abierto arrastrar no añade waypoint. **Círculo y arco**: el pan está desactivado, el círculo se dibuja arrastrando sin mover el mapa, y al soltar la herramienta el pan vuelve. Se comprobó que falla sin el cambio (con el código anterior, el pan estaba apagado y el clic tras un arrastre añadía el vértice).

### `browser/click-to-place.mjs`

**Salida de `npm test`:**
```
── Navegador: pin, anillos de alcance y sector son herramientas de un clic: el clic fija el centro y abre sus propiedades (Cancelar no deja nada), Escape y otro botón las cancelan, el «Pin» del menú contextual usa el punto pulsado, arrastrar el mapa no las dispara y no resaltan la capa de debajo
BROWSER CLICK TO PLACE TESTS OK
```

**Qué cubre:** con el ratón real. **Pin**: 📍 arma la herramienta (cruz y botón resaltado) y no crea ni abre nada; el clic crea el marcador EN el punto pulsado (no en el centro de la vista) y abre su diálogo con la herramienta ya soltada; Cancelar lo borra; la posición se corrige en el diálogo y Aceptar lo deja. **Cancelar la herramienta**: Escape antes del clic (y el clic siguiente ya no crea nada), pulsar otro botón de herramienta cambia a esa, pulsar el armado la suelta. **◎ y ◔**: arman la herramienta sin abrir el diálogo; el clic lo abre con el punto pulsado como centro; Cancelar no deja nada; Aceptar crea los anillos centrados en ese punto. **Menú contextual**: «Crear › Pin» lo pone donde se hizo el clic derecho. **Arrastrar** el mapa con la herramienta armada lo desplaza y no crea nada. **Una capa debajo** del punto no se resalta en el árbol ni abre su ficha. Se comprobó que falla sin el cambio. `rings.mjs` se adaptó: ◎ y ◔ ya no abren el diálogo al pulsarse, sino con el clic.

### `browser/style-dialog-actions.mjs`

**Salida de `npm test`:**
```
── Navegador: lupa y Borrar en el diálogo de propiedades — con una capa, igual que las de su fila del árbol (borrar sin preguntar y deshacer devuelve el estilo original); con varias, la lupa encuadra el conjunto y Borrar pide confirmación (Cancelar, × y Escape no borran); un pin nuevo no lleva Borrar; el × del árbol sigue igual
BROWSER STYLE DIALOG ACTIONS TESTS OK
```

**Qué cubre:** con tres marcadores bien separados. **Una capa**: la fila de iconos va bajo el título, antes del nombre, con `title` y `aria-label` (la lupa lleva el zoom); la lupa del diálogo deja la vista igual que `focusOnNode` de la fila (mismo centro y zoom 14) y no cierra el diálogo; con una vista previa en marcha (tamaño 33), Borrar la quita SIN pedir confirmación, cierra el diálogo, y un Ctrl+Z la devuelve con su estilo ORIGINAL (no el previsualizado). **Varias**: el diálogo es de las tres; la lupa deja las tres a la vista con menos zoom que uno solo; Borrar abre la confirmación con el recuento y los nombres, sin borrar nada y con el diálogo de propiedades abierto; Cancelar, la × y Escape la cierran sin borrar (y Borrar la vuelve a pedir); Cancelar a la izquierda y «Borrar» a la derecha; «Borrar» quita las tres, cierra los dos diálogos y UN Ctrl+Z las devuelve. **Un pin recién creado** no enseña Borrar (Cancelar ya lo borra). **El × de la fila del árbol** sigue igual: una capa sin confirmación, y con varias seleccionadas borra todas, también sin confirmación. Se comprobó que la suite falla sin el cambio.

### `browser/cadastre.mjs`

**Salida de `npm test`:**
```
── Navegador: parcela catastral desde el menú contextual — capa y ficha, dos peticiones simples, repetir no pide el polígono, sin parcela, excepción OGC sin reintentos, 503 reintentado con cursor de espera, deshacer, recargar y atribución
BROWSER CADASTRE TESTS OK
```

**Qué cubre:** «Parcela catastral» del menú contextual con el Catastro FALSO (`page.route`, con las respuestas reales de `tests/fixtures`), cada petición contada. Clic derecho real: crea «Catastro › Parcela 0443112VK4704C», con el polígono en el mapa (contiene el punto pulsado, activo, editable como cualquier polígono), sin mover la vista y sin avisos de «consultando» ni de éxito; la ficha lleva referencia, dirección, superficie (1377) y fecha de alta. Dos peticiones, la primera con X = longitud e Y = latitud y la segunda con la referencia y `EPSG::4326`, sin cabeceras propias ni cookies (petición simple, sin *preflight*). Repetir la misma parcela pregunta la referencia pero NO pide el polígono otra vez: la señala y avisa. Un punto sin parcela avisa y no deja nada. Una excepción OGC con HTTP 200 llega como aviso con el texto del servicio y no se reintenta. Un 503 se reintenta y la capa se crea sin aviso, con el cursor de espera mientras dura. La entrada sigue habilitada con el mapa girado; deshacer la quita y se puede volver a pedir; sobrevive a recargar con su ficha; la atribución del Catastro sale una sola vez y no antes de consultar; ni violaciones de la CSP ni errores de consola. La suite espera a que acabe el parpadeo de una fila antes de borrarla: `blinkLayer` puede devolver al mapa la capa de una fila borrada a mitad de su parpadeo de 600 ms (latente, ajeno a este cambio).

### `browser/wikipedia.mjs`

**Salida de `npm test`:**
```
── Browser: nearby Wikipedia articles from the context menu — collapsed, revealed folder of W markers (badge, accessible name) with summary and link, two-phase requests, extracts in chunks, empty result, transient error retried, network failure, unusable rows, repeated click, truncation notice, hostile text escaped, undo and reload with the credit kept
BROWSER WIKIPEDIA TESTS OK
```

**Qué cubre:** «Artículos de Wikipedia en la vista» in the context menu's «Consultas» submenu, with a FAKE Wikipedia (`page.route`, the real fixtures of `tests/fixtures`), every request counted. The radius follows the view: the test works out the reach of the viewer on its own (zoom 15, 18, 9 and 25), the request carries exactly that, a wider view than the service allows asks for 10 km with its notice, a view of a few metres asks for 10 m, and the notices write the reach in the chosen unit. A real right click creates the «Wikipedia» section and a numbered folder with one «W» marker per article (the embedded MDI `wikipedia` icon), each with a card holding the summary, the full-article link (`target=_blank`, `rel=noopener noreferrer`) and the CC BY-SA credit; the two-phase flow (one geosearch, then the extracts in chunks of 20), the attribution added once, the cursor while it waits, a second query that adds a second folder, a query with no articles around (notice, no folder), the transient 503 and the busy error retried (the rest is not), the notice when the 100 nearest were reached, a hostile title and summary shown as text, undo and the hover card of a «W» that sits under the corner where the card opens stays open instead of blinking (real mouse, jitter), closes when the pointer leaves it, and keeps open once the pointer has reached it (the link is under it); a reload that keeps the folder, its badge, its accessible names and the credit on the map. The new folder is collapsed and its row revealed and selected; the card shows the distance with three decimals; the network down (`route.abort`) is explained and releases the cursor; rows the service sent but that are unusable are an error, not «no articles»; a repeated click on the same point is answered. Markers are counted over `serializeTree()` because a collapsed folder comes back with its rows unbuilt. The browser's own console errors for the deliberate 503 and the aborted requests are filtered, as in `cadastre.mjs`.

### `browser/geocalc.mjs`

**Salida de `npm test`:**
```
── Navegador: calculadora geodésica — dos pestañas que se recalculan solas, presión, unidades que convierten, sin crecer y no modal
BROWSER GEOCALC TESTS OK
```

**Qué cubre:** La ventana 📐 de cálculos geodésicos con la interfaz de verdad (clics, teclado, selectores), con los valores esperados calculados aquí aparte con otras fórmulas (vector al objetivo, ley de los cosenos para la oblicua, fórmulas cerradas por capa de la atmósfera).

**Estructura:** el botón va justo detrás de 🏷️ Propiedades y la ventana arranca cerrada; solo dos pestañas («Ángulo de elevación» y «Vector GPS»), sin rastro de la del cono (ni ids ni el texto «blanco») y sin botón «Calcular» (ni pie: su único botón, «Cerrar», es el × de la cabecera); unidades de los campos = las de Propiedades en su orden; partida en pies/pies/NM, esfera + 4/3, distancia oblicua y presión 1013.25 hPa; diálogo no modal con `role` y título.

**Ángulo de elevación, cálculo inmediato:** sin datos no hay resultado ni aviso ni marcas rojas, tampoco con un solo dato; el resultado aparece solo al completar el último, con ángulo Y cono de silencio, y cada cambio (distancia, altura, tipo, modelo) lo actualiza al momento. Caso reportado (24,21 m, 45000 ft, 12,2 NM): 37° / cono 53° como oblicua, 31° como superficie, `asin(Δh/d)` en plano, y el modelo de Tierra mueve menos de 0,15°. Cambiar la unidad convierte el valor y solo el suyo (45000 ft ↔ 13716 m, 12.2 NM ↔ 22.5944 km, ida y vuelta sin restos) sin mover el resultado, ni siquiera un instante.

**Presión:** con la estándar no hay línea de altura corregida; con QNH 1030 a 45000 ft (estratosfera) el resultado y la tercera línea («Altura de destino corregida: … (+341.xx ft)») coinciden con la fórmula cerrada de esa capa, con signo negativo para QNH 1000, en la unidad de la altura de destino; en troposfera (3000 ft) con la suya. El ORIGEN no se corrige: con alturas iguales y presión estándar el ángulo es 0° y con QNH 1030 solo cuenta lo que sube el destino. Errores: 10 hPa avisa con el rango y marca la presión; presión vacía es «faltan datos» (sin aviso); 30 km con la estándar se calcula (sin corrección) y con otra presión avisa señalando la altura de destino y no la presión; oblicua menor que Δh avisa, igual a Δh da 90° y 0° de cono; distancia negativa avisa.

**Vector GPS:** parte en m / m / NM con las opciones de Propiedades; Madrid en A y Barcelona en B en GMS (`40° 25' 00.48" N`…) con altitudes 650 y 12, y el resultado YA está al abrir la pestaña, sin tocar nada, igual al cálculo hecho aquí en cartesianas (distancia, distancia horizontal y orientación); latitud y longitud en la misma línea (misma altura, longitud a la derecha); la unidad del resultado (mi, km) y las de las altitudes actúan al instante, y cambiar una altitud recalcula; el selector GMS/decimal convierte las cuatro coordenadas (`40.416800`…), no toca las altitudes, vuelve exactamente a lo de partida, deja un campo ilegible como está y normaliza uno legible escrito en el otro formato; GMS escrito a mano sin espacios; campo vacío = sin resultado ni aviso ni marcas; mismos lat/lon dan «no definida» y no 0°; latitud 95° avisa y marca el campo.

**Ventana:** el resultado tiene el tamaño de letra de los campos (numéricos y de texto); la caja mide lo mismo vacía, con 2 líneas, con 3 (presión) y con aviso, en las dos pestañas. No es modal (el centro del mapa no queda tapado y no hay `.dlg-overlay`); se arrastra por el título y, ya arrastrada, la pestaña alta deja «Cerrar» a la vista (antes se salía de la pantalla); Escape y «Cerrar» la cierran; al reabrir conserva lo escrito y los resultados ya están calculados.

### `browser/attr-style.mjs`

**Salida de `npm test`:**
```
── Navegador: estilo por atributo — categorías y graduado desde la tabla de una carpeta cerrada, vista previa en vivo, Cancelar y Escape lo devuelven todo, Aceptar sin desplegar con deshacer y recarga, y marcadores
BROWSER ATTR STYLE TESTS OK
```

**Qué cubre:** un KML con cinco polígonos y dos marcadores con `<ExtendedData>`, en una carpeta cerrada. Desde la tabla, «Estilo por atributo…» ofrece los atributos (`tipo`, `n`), abre en categorías con el graduado deshabilitado para `tipo` (no es numérico), una clase por valor con su recuento («3 capas» incluye los marcadores) y «(sin valor)», y dice a cuántas capas se aplica. **En vivo**: las capas del mismo valor comparten color, los distintos no, el color de la clase está en trazo y relleno, la capa sin atributo sale en el gris de «sin valor» y un marcador con la gota de Leaflet pasa a un icono coloreable; sin desplegar la carpeta. Con `n` se habilita el graduado, 2 clases con tramos «1 – 25.5» y «25.5 – 50» y los colores primero y último de la rampa; cuantiles sigue sumando todas las capas. **Cancelar** devuelve polígonos y marcadores a su estilo original, y Escape también (con la tabla debajo aún abierta). **Aceptar** deja los colores, los escribe en el registro de cada capa pendiente (`style.color`, `mstyle.color` y el icono `circle`) sin desplegar la carpeta; Ctrl+Z devuelve todo a su estilo original y Ctrl+Y lo repite; tras recargar siguen los colores, y al desplegar la carpeta la fila lleva su estilo y su muestra de color. Sin errores de página ni violaciones de la CSP.

### `browser/attr-table.mjs`

**Salida de `npm test`:**
```
── Navegador: tabla de atributos de una carpeta — <ExtendedData> de KML, sin desplegar la carpeta, filtro, orden numérico, CSV real (con punto y coma en español y, cambiando el idioma, con comas en inglés) con defensa de fórmulas, ir a una capa, recargar y 5 000 capas con solo las filas visibles
BROWSER ATTR TABLE TESTS OK
```

**Qué cubre:** un KML con `<ExtendedData>` (que el importador no leía) cargado como carpeta cerrada. El botón ▦ abre «Atributos de «Datos»» con las columnas Nombre, ref, pob y uso, cuatro filas (la de solo descripción también) y SIN desplegar la carpeta (sus capas siguen siendo registros pendientes). Filtrar por nombre y por el valor de un atributo, con el contador «1 de 4 capas». Ordenar por población como números (64 000 antes que 513 000), `aria-sort` en la cabecera, invertir y el vacío siempre al final. «Exportar CSV» (descarga real): `Datos.csv`, BOM, cabecera, el orden de la pantalla, `=SUMA(A1)` con apóstrofo y `a, "b"` con comillas. Pulsar una fila materializa y selecciona la capa en el árbol sin cerrar la tabla (no es modal); Escape la cierra. Una carpeta sin atributos enseña solo el nombre y avisa. Tras recargar siguen los atributos del KML (se guardan con la capa). Una carpeta de 5 000 capas pinta menos de 80 filas, al desplazar hasta el final aparece la última (`P4999`), la barra mide las 5 000 filas y filtrar «P42» deja 111. Sin errores de página ni violaciones de la CSP.

### `browser/view-link.mjs`

**Salida de `npm test`:**
```
── Navegador: enlaces a la vista — abrir #map=… manda sobre lo guardado y se quita de la dirección, copiarlo con el portapapeles real, abrirlo en otra pestaña, pegarlo con la aplicación abierta y direcciones manipuladas
BROWSER VIEW LINK TESTS OK
```

**Qué cubre:** abrir la aplicación con `#map=9/40.5/-3.5/30&base=osm,pnoa` fija centro, zoom, giro y exactamente esos mapas, y quita el ancla de la dirección; recargando sin ancla la vista y los mapas siguen (se guardan) pero el giro no (cada arranque sin enlace empieza con el norte arriba). «Copiar ▸ Enlace a esta vista» (clic derecho real, portapapeles real) ofrece «Coordenadas» y el enlace, que lleva la vista entera y no el punto pulsado; con una capa base del usuario encendida no la incluye y el aviso lo explica. Abrir ese enlace en otra pestaña manda sobre la vista y los mapas guardados por la primera. Pegarlo en la misma pestaña (`hashchange`) mueve la vista, deja el norte arriba si no trae giro, cambia los mapas y quita el ancla; sin `base` no toca los mapas. Direcciones manipuladas (texto, zoom 99, latitud 95, exponente, números de menos): no cambian nada y su ancla se quita; un enlace válido con ids inventados, con marcado o propios aplica la vista, descarta los ids y no inyecta nada en la página; un ancla ajena (`#otra`) se deja. Sin errores de página ni violaciones de la CSP.

### `browser/rings.mjs`

**Salida de `npm test`:**
```
── Navegador: anillos de alcance y sectores desde «Crear» — el centro es el punto pulsado, vista previa en vivo, entradas inválidas con su motivo, Cancelar y Escape sin dejar nada, carpeta de anillos a su radio, deshacer, sector entre azimuts, y recargar (también cruzando el antimeridiano)
BROWSER RINGS TESTS OK
```

**Qué cubre:** el recorrido real, con clic derecho sobre el mapa y «Crear ▸» abriendo el submenú. «Crear» ofrece «Anillos de alcance…» y «Sector…»; el diálogo abre con el punto pulsado como centro (a 10⁻⁵°), los radios por defecto en NM y una vista previa que se actualiza al teclear (3 anillos, 2, y 2 más las radiales) sin tocar el árbol. Con un radio ilegible, uno por encima del máximo o una latitud de 95° se deshabilita «Aceptar», se dice el motivo y desaparece la vista previa. Cancelar y Escape no dejan nodos ni vista previa. Aceptar crea la carpeta «Anillos de alcance 1» en «Polígonos» con un nodo por radio («10 NM», «20 NM») y «Radiales cada 90°» (4 líneas), anillos de 180 vértices solo de contorno y cada vértice a 10 NM del centro por `map.distance` (±0,2 %); Ctrl+Z quita la carpeta entera y Ctrl+Y la devuelve. El sector se abre sin los campos de anillos, valida el radio interior y el azimut final distinto del inicial, y queda como un polígono relleno de 62 vértices con la corona entre 5 y 15 NM. Tras recargar siguen las capas, y un anillo en 179,9°E conserva sus 180 vértices con longitudes >180 sin que la restauración lo rechace. Además, los botones de la barra del visor: la barra son tres cajas con hueco entre ellas (medir: ruta, círculo y arco; crear: polígono, ◎, ◔ y pin; y la cámara sola); ◎ y ◔, con su título, abren los mismos diálogos con el CENTRO DE LA VISTA como centro, y el pin es el último de «Crear».

### `browser/gpx-import.mjs`

**Salida de `npm test`:**
```
── Navegador: importar un GPX — waypoints, ruta y track con su <name> sin selector, altitud y tiempos, la pregunta de las etiquetas HTML y el fallo limpio de lo que no es un GPX
BROWSER GPX IMPORT TESTS OK
```

**Qué cubre:** soltar `tests/fixtures/ruta-sierra.gpx` con el analizador de XML REAL del navegador (`parseKmlDocument`, con `querySelector`). Aparece la pregunta de las etiquetas HTML nombrando el archivo (la `<desc>` del ejemplo las trae); con «Eliminarlas» la descripción queda limpia, y el selector de propiedad-nombre NO aparece. Entra como archivo con envoltorio y cuatro nodos con su `<name>` («Cumbre & mirador», «Refugio», «Variante por el collado», «Subida y bajada»), con geometrías Point, Point, LineString y MultiLineString, la altitud como z, la hora del waypoint, los tiempos del track por segmento y un resumen que dice «4 elemento(s) cargado(s)». Un XML que no es GPX y un archivo que ni es XML avisan con su motivo y no dejan un nodo a medias. Sin errores de página ni violaciones de la CSP.

### `browser/export-menu.mjs`

**Salida de `npm test`:**
```
── Navegador: el menú de 💾 — se abre y se cierra (Escape, clic fuera, segunda pulsación), exporta KML, GeoJSON y .kite.json con descarga real, sin desplegar la carpeta, y el KML vuelve a importarse
BROWSER EXPORT MENU TESTS OK
```

**Qué cubre:** el minimenú del botón 💾 con clics y descargas reales sobre «Operación Sierra». Ofrece exactamente «Archivo de KITE (.kite.json)», «KML (.kml)» y «GeoJSON (.geojson)»; se cierra con Escape (y ese Escape no llega al árbol), con un clic fuera y volviendo a pulsar 💾, y abrir el de otra fila sustituye al anterior en vez de apilarse. **Con el ratón de verdad** (no `.click()` de JavaScript): se abre pulsando 💾, ir del 💾 a una entrada en pasos NO lo cierra aunque por el camino los botones de la fila se oculten (el `blur` del 💾 cerraba el menú justo antes de elegir), pulsar la entrada la elige y baja el archivo, las opciones de la fila se quedan a la vista mientras el ratón esté sobre el menú y se puede volver de él a la fila sin que se cierre nada; al sacar el ratón de los dos, el menú y las opciones de la fila se cierran a la vez; y un clic fuera también. Las tres descargas llevan el nombre y la extensión debidos; el KML es XML bien formado con un `Placemark` por capa, el GeoJSON una FeatureCollection con el nombre del nodo y un polígono por entidad, y el `.kite.json` sigue siendo el envoltorio de siempre. Una rama que nadie ha desplegado (un `Document` sin `<open>`) se exporta con la altitud y su carpeta en `properties.folder` SIN construir ni una fila: se lee de los registros pendientes, como el guardado. El KML exportado vuelve a importarse con el importador real y trae sus tres capas, y una capa suelta también lleva 💾. Sin errores de página ni violaciones de la CSP.

### `browser/restore-db.mjs`

**Salida de `npm test`:**
```
── Navegador: Propiedades › Restaurar — la pestaña y su botón solo abren una segunda confirmación, Cancelar, la × y Escape no borran nada (y Escape no cierra Propiedades), la guardia impide que un guardado recree la base, y «Borrar todo» recarga con la base vacía conservando el idioma
BROWSER RESTORE DB TESTS OK
```

**Qué cubre:** Propiedades › «Restaurar» con ratón y teclado reales. Con un árbol (una capa) y un ajuste (`dbSaveMeasureUnit("km")`) guardados de verdad: la pestaña existe y NO es la de apertura; su botón «Borrar todos los datos guardados…» solo abre la segunda confirmación (`#restore-confirm`, Propiedades queda debajo) y no borra nada; «Cancelar», la × y Escape la cierran sin tocar la base (y ese Escape no cierra además Propiedades); Cancelar queda a la izquierda y «Borrar todo» a la derecha. La guardia `dbWiped`: con el borrado en curso `openDb` se niega (`restoring`) y `scheduleSave` no programa nada. Y «Borrar todo»: la página recarga (`load`), la base vuelve sin árbol ni ajuste, el idioma de `localStorage` se conserva, el panel arranca vacío y no queda ningún diálogo abierto. Sin errores de página ni violaciones de la CSP.

### `browser/app-sections.mjs`

**Salida de `npm test`:**
```
── Navegador: las secciones que crea la aplicación (Marcadores, Mediciones…) van en azul pastel, distinto de un archivo y de una fila con el ratón encima, en claro y oscuro; se guardan como sec, sobreviven a recargar, un árbol anterior las recibe al usarlas y sec ajeno solo vale como true exacto en un archivo
BROWSER APP SECTIONS TESTS OK
```

**Qué cubre:** el color de las secciones de primer nivel que crea la aplicación (`ensureNamedSection`, `ensureMeasureSection`: «Marcadores», «Mediciones»…) medido con `getComputedStyle` y el ratón real sobre una fila de dentro. Son azuladas, distintas de un archivo importado (el mismo gris que toma una fila con el ratón encima) y de esa fila, en el tema claro y en el oscuro (que tiene su propio azul). Se guardan como `sec: true` solo en la sección (no en el archivo importado), siguen en azul tras recargar, una sección sin la marca (árbol anterior) la recibe al volver a usarla con `ensureNamedSection`, y como `sec` es entrada ajena solo vale un `true` exacto y solo en un archivo (`"yes"`, `1` y una carpeta con `sec` no). Sin errores de página ni violaciones de la CSP.

### `browser/context-pending.mjs`

**Salida de `npm test`:**
```
── Navegador: el clic derecho sobre una capa de una carpeta nunca desplegada (tras recargar) la materializa y ofrece sus entradas, y una ruta con su perfil ofrece «Mostrar perfil» con «Mediciones» y «Perfiles de ruta» desplegadas o colapsadas
BROWSER CONTEXT PENDING TESTS OK
```

**Qué cubre:** el fallo «tras recargar no sale “Mostrar perfil” en el menú contextual». Una capa de una carpeta que no se ha desplegado nunca (tras recargar, cualquiera que se guardara colapsada) está dibujada en el mapa pero su fila es todavía un registro pendiente, y el hit-testing solo veía capas con fila: el clic derecho no ofrecía ni «Ir al nodo» ni «Editar propiedades» y, en una ruta, ni «Mostrar perfil». Con el clic derecho REAL del ratón: (A) un polígono de un KML dentro de carpetas colapsadas ofrece «Ir al nodo en el panel» y «Editar propiedades», y se materializa la cadena hasta él; (B) una ruta con su perfil (MDT y MDS falsos) con «Mediciones» y «Perfiles de ruta» desplegadas, solo la segunda colapsada, solo la primera, o las dos —la ruta es un registro pendiente tras recargar— ofrece siempre «Mostrar perfil» y sus entradas de capa, y elegirlo abre el perfil guardado sin pedir nada. Comprobado que falla sin la corrección. Sin errores de página ni violaciones de la CSP.

### `browser/kml-marker-style.mjs`

**Salida de `npm test`:**
```
── Navegador: los marcadores de un KML conservan el color, el tamaño y la forma de su IconStyle (el ejemplo notificado, una chincheta con color, sin estilo y «Ninguno»), LabelStyle scale 0 no deja el nombre fijo, la imagen del icono no se pide nunca y se nombra en el aviso, una carpeta sin desplegar ya tiene el icono en su capa, una styleUrl sin «#» (como en un archivo real) resuelve el estilo local, y 30 avisos fijos no sacan «Aceptar» de la ventana (la caja de avisos se desplaza dentro de un tope y el botón sigue pulsable); todo sigue tras guardar y recargar, y un archivo REAL (test.kml: 12 puntos con styleUrl sin «#», una imagen sin equivalente, dos rótulos sin icono y dos líneas) se importa, se enciende y se dibuja (los nombres de los rótulos salen aunque su carpeta esté plegada, también tras recargar), se guarda y recarga igual y se exporta y se vuelve a leer sin tocar la gota ni pedir ninguna imagen
BROWSER KML MARKER STYLE TESTS OK
```

**Qué cubre:** un KML con el estilo que se notificó (un `StyleMap` cuyo «normal» es un punto verde de media escala con `LabelStyle` de escala 0) y otros cuatro puntos: el verde sale como círculo MDI de 21 px y color `#00ff00`, sin nombre fijo y con su globo al pulsar; una chincheta con color, como círculo de ese color; un punto sin estilo de marcador, con la gota de Leaflet; y `IconStyle` de escala 0 con `LabelStyle` de escala 0, como «Ninguno» sin nombre. El aviso de importación nombra la dirección de la chincheta (la forma que se reconoce no se avisa), y **la imagen nunca se pide**: ninguna petición a `maps.google.com` y ninguna violación de la CSP. Un marcador dentro de una carpeta que nunca se despliega ya lleva su icono en la capa cruda y lo conserva al encender la carpeta con su casilla. Tras guardar y recargar los estilos son los mismos. Un placemark con `<styleUrl>error_75</styleUrl>` (sin `#`, como en un archivo real) toma el estilo del documento y no se cuenta como «estilo en archivos externos». Y con 30 avisos fijos seguidos el botón «Aceptar» queda dentro de la ventana (la caja de avisos tiene tope y se desplaza), se pulsa con el ratón real y los limpia todos. Por último, un **archivo real** (`tests/fixtures/msda-lemd-marker-styles.kml`, el `test.kml` de quien lo notificó, sin tocar): 17 placemarks cargados sin omitidos ni estilos «externos» y UN solo icono sin equivalente nombrado (`polygon.png`); los 12 puntos de medida como círculos verdes de 21 px, la gota con escala 1,2 (49 px), los dos rótulos como «Ninguno» con su nombre y las dos líneas con su color incrustado sobre el estilo compartido; encendido el archivo, 12 iconos MDI verdes, 2 cajas sin icono, 1 gota y **solo los dos rótulos con nombre fijo** (también tras recargar, con la carpeta aún plegada: el texto se enlaza en la capa cruda, no al crear la fila); guardar y recargar deja cada registro igual; exportar a KML y leerlo con el importador devuelve los círculos con su color y tamaño, la gota sin teñir y los rótulos, sin nombrar ninguna imagen; y no se pide nada a `maps.google.com` ni salta la CSP.

### `browser/lazy-layers.mjs`

**Salida de `npm test`:**
```
── Navegador: un placemark apagado de polígonos o líneas guarda solo su GeoJSON (igual que toGeoJSON() de Leaflet, con un corpus) y su capa se construye al leerla: guardar, encuadrar, atributos y borrar no la construyen; recargar los deja perezosos; encender los construye
BROWSER LAZY LAYERS TESTS OK
```

**Qué cubre:** el riesgo del cambio es que el GeoJSON que se construye sin pasar por Leaflet (`buildPlacemarkGeo`) difiera del `toGeoJSON()` de la capa de siempre: con Leaflet real, 15 placemarks (anillo cerrado y sin cerrar, agujero, altitud 0 y real, quince decimales y redondeo, cierre a menos y a más de 1e-9, línea, multigeometría, espacios Unicode, geometría mala junto a una buena, fuera de rango, `-0`), cada uno con y sin `ExtendedData`, dan texto idéntico (orden de claves incluido), el mismo `reported` y los mismos avisos. Después, un KML con una carpeta apagada (polígono con atributos, línea y marcador) y otra visible: los apagados sin marcadores quedan sin construir y fuera del mapa, el marcador se construye ya, el resumen cuenta las 4 capas, y guardar, encuadrar, leer atributos y borrar la carpeta no construyen nada; recargando siguen perezosos y conservan atributos y geometría; encender la carpeta construye y pone en el mapa las 3 capas, apagarla las quita, y apagar una capa que nunca se construyó no la construye. El corpus incluye polígonos con modo de altitud (`absolute`, `relativeToGround` con agujero, `clampToGround` solo en uno de dos polígonos con una línea, y un valor desconocido): el miembro `kiteAlt` llega igual por los dos caminos, con el mismo orden de claves, y el desconocido no deja rastro.

### `browser/place-coords.mjs`

**Salida de `npm test`:**
```
── Navegador: unas coordenadas escritas en el buscador crean un marcador en «Lugares» y llevan el mapa allí a zoom 17 sin ninguna petición a Nominatim (con Intro y con el botón), un lugar sigue yendo a Nominatim, y una búsqueda en vuelo no repinta tras unas coordenadas
BROWSER PLACE COORDINATES TESTS OK
```

**Qué cubre:** `40.4168, -3.7038` con Intro crea UN marcador en «Lugares» (llamado como lo escrito, en el punto exacto) y lleva el mapa allí, centrado en él, a zoom 17, sin ninguna petición a Nominatim (falso, que las cuenta), sin lista de resultados y con la caja vaciada; GMS con letras con el botón (suma un segundo marcador); coma decimal con punto y coma; la longitud primero con letras; un lugar («Madrid») sigue yendo a Nominatim con su lista y sin mover la vista, igual que `120, 3` (latitud imposible), y ninguno de los dos crea marcador; una búsqueda de «Valencia» a medias y luego unas coordenadas: las coordenadas ganan, cierran la lista y la respuesta tardía no la repinta; la caja vacía avisa con «Escriba un lugar o unas coordenadas». Sin errores de página ni violaciones de la CSP.

### `browser/focus-zoom.mjs`

**Salida de `npm test`:**
```
── Navegador: la lupa de un marcador centra el visor y acerca al zoom 14, siempre igual, un polígono se encuadra entero sin ese zoom, y la lupa de una fila seleccionada encuadra todo el conjunto
BROWSER FOCUS ZOOM TESTS OK
```

**Qué cubre:** el botón 🔍 de la fila de un marcador (clic real) lo deja centrado en el visor y acerca al zoom 14 (`FOCUS_ZOOM`, antes 9), tanto viniendo de un zoom 4 como de uno 18: es siempre el mismo, no depende de dónde estuviera la vista. El título del botón lo dice («zoom 14»). La lupa de un polígono de 2° NO usa ese zoom: lo encuadra entero con margen (`fitBoundsFramed`), con un zoom menor de 10 y distinto de 14, y las cuatro esquinas caben en el visor. Sin errores de página. **Con una selección múltiple** (ratón real: los botones de una fila solo se ven con el ratón encima): con Faro y Región seleccionadas con Mayús+clic, la lupa de Faro encuadra el CONJUNTO —el visor abarca el marcador y las cuatro esquinas de la región, ni el zoom 14 de Faro ni centrado en él— y la selección sigue siendo la misma; la lupa de una fila FUERA de la selección enfoca solo esa (zoom 14 centrado en ella) sin tocarla; y con UNA sola seleccionada es la de siempre. Se comprobó que **falla sin** el cambio (queda a zoom 14 sobre Faro, tres comprobaciones).

### `browser/i18n.mjs`

**Salida de `npm test`:**
```
── Navegador: idioma de la interfaz — «Automático» según el navegador, español e inglés sin español colado, el ajuste de Propiedades (guarda al Aceptar, vale al recargar) y un idioma nuevo sin tocar código
BROWSER I18N TESTS OK
```

**Qué cubre:** El idioma de verdad, con la aplicación arrancada (dos artefactos, legible y minificado, en lo del español colado). «Automático» con un navegador es-ES da español con el texto de siempre, y con en-US, fr-FR y de-DE, inglés: el HTML estático (atributo `placeholder`, texto, títulos de diálogo y pestañas), lo que crea el código al cargar (los controles del visor) y el texto que pinta el CSS (`--txt-mixed`). Un párrafo con `<strong>` se traduce entero (`data-i18n-html`). **En inglés no queda ningún texto cuya clave española esté en el diccionario** (recorrido del DOM con el propio traductor, con Propiedades abierto) y no hay errores de consola. El ajuste Propiedades → Idioma: el selector ofrece «Automático» y cada idioma registrado con su nombre; Cancelar no guarda nada; Aceptar guarda y avisa (en el idioma de ahora) de que cambia al recargar, sin cambiar nada antes; tras recargar manda lo guardado aunque el navegador diga otra cosa; «Automático» borra la clave; inglés forzado en un navegador en español; una preferencia desconocida se ignora; y sin `localStorage` (lanza al leerlo) arranca igual. Y que un tercer idioma entra solo con `registerLang`: «Automático» lo encuentra, lo que le falta cae a inglés y lo que no tiene ningún idioma, al español.

### `browser/tunables.mjs`

**Salida de `npm test`:**
```
── Navegador: ajustes de Propiedades y ventanas dentro del navegador — «Preferencias avanzadas» enseña u oculta las cinco pestañas avanzadas (en rojo) y las filas avanzadas de «Elevación y perfil», se guarda y «Restaurar» las oculta; un campo por ajuste, cambio en vivo, ajuste al límite con aviso, Cancelar, Aceptar guarda solo lo que difiere y vale al recargar, «Restaurar» los devuelve; la ficha guardada en un sitio que ya no cabe se abre entera dentro sin pisar su sitio, lo recupera en una ventana mayor, cabe con un tamaño mayor que la ventana y arrastrarla sigue siendo libre; una ventana movida se reajusta al encoger el navegador
BROWSER TUNABLES TESTS OK
```

**Qué cubre:** De punta a punta, los ajustes de Propiedades y las ventanas que se abren enteras dentro del navegador. **Preferencias avanzadas**: sin marcar (lo de partida) solo se ven las cinco pestañas de siempre y, en «Elevación y perfil», la frecuencia de Fresnel sin las filas avanzadas; el tope del KMZ sigue en Preferencias; marcada, las diez pestañas, las cinco avanzadas y el rótulo «Avanzadas» en el rojo de `--danger` (las demás no); desmarcarla con una pestaña avanzada a la vista vuelve a «Preferencias»; Cancelar la deja como estaba, Aceptar la guarda y vale al recargar; ocultas, sus valores siguen valiendo; y «Restaurar» las vuelve a ocultar. **Pestañas**: las diez, en orden, que caben en la caja (pasan a una segunda línea); cada ajuste en su pestaña con su valor de partida y el título de la fila que lo dice («30 s»). **Edición diferida**: un cambio se aplica al momento a `CFG` y marca su rótulo; uno fuera de rango se ajusta al límite con aviso (las peticiones de elevación por segundo no pasan de 10); un campo vacío deja el vigente; Cancelar lo devuelve todo. **Guardar**: Aceptar guarda SOLO lo que difiere (`tunables`), y tras recargar los valores siguen, se usan (el registro de avisos se queda en el tope elegido) y el diálogo los enseña marcados. **Restaurar** devuelve todos los valores de partida. **La ficha**: guardada en (1000, 700) se abre entera dentro de una ventana de 800 × 600 sin pisar el sitio guardado; al agrandar la ventana vuelve a él; al encogerla con la ficha abierta sigue dentro; un tamaño guardado de 3000 × 3000 cabe y se conserva; arrastrarla puede dejarla medio fuera. **Otra ventana movida** (la calculadora) queda entera dentro al encoger el navegador.

### `browser/routing.mjs`

**Salida de `npm test`:**
```
── Navegador: itinerarios con openrouteservice — sin clave las entradas salen deshabilitadas con el motivo, la clave y la dirección en Fuentes de datos (Cancelar, rechazo, Aceptar), «Desde este marcador», «Ruta hasta aquí» y «Elegir en el mapa» sobre un marcador, ⇅ y Escape; Calcular hace una petición simple y deja «Itinerarios › Itinerario 1» con su ficha y la atribución sin mover la vista; 403, 2009 y 429 avisan sin reintentar, un 503 se reintenta, cancelar no deja nada; deshacer, recargar y «Restaurar» borra la clave
BROWSER ROUTING TESTS OK
```

**Qué cubre:** Los itinerarios de punta a punta, con openrouteservice SIMULADO (`page.route`, el fixture con la forma documentada), así que no hacen falta clave ni red y cada petición queda contada. **Sin clave**, «Consultas › Ruta desde aquí / Ruta hasta aquí» y, sobre un marcador, «Itinerario › Desde/Hasta este marcador» salen deshabilitadas con el motivo. **La clave** en Propiedades › Fuentes de datos, con la dirección del servicio debajo y nada de ella en Preferencias: Cancelar no la guarda, una mal formada se rechaza con aviso, Aceptar la guarda en IndexedDB y habilita las entradas. **El campo de la clave**: oculto al abrir; el ojo (ratón real) la muestra entera, lo dice en su etiqueta y deja el foco en el campo, y una pulsación más la oculta; la línea de debajo sigue lo que se escribe (clave, valor corto, vaciado); una clave a la vista vuelve a estar oculta al reabrir la ventana; y con el teclado Tab llega al ojo y Espacio lo alterna sin escribir un espacio en la clave. **El diálogo**: «Desde este marcador» lo abre con el nombre del marcador y Calcular deshabilitado con su motivo; «Ruta hasta aquí» pone coordenadas; «Elegir en el mapa» y un clic REAL sobre otro marcador lo toma y suelta la herramienta; ⇅ intercambia; Escape deja de elegir sin cerrar el diálogo; un texto que no son coordenadas se marca en rojo y unas coordenadas escritas valen. **Calcular**: «Itinerarios › Itinerario 1 — A pie · … · 2 min», la vista quieta, un aviso que dice dónde está, UNA petición GET con la clave, origen y destino en lon,lat y el modo, sin cabeceras propias, la ficha con el resumen y la atribución. **Fallos**: 403, 404 con código 2009 y 429 avisan con su frase sin crear nada ni reintentar; un 503 se reintenta y acaba en el itinerario 2; «Cancelar cálculo» corta una petición colgada sin aviso. **Después**: deshacer quita el último; la clave no está en el árbol guardado; tras recargar vuelven la clave, el itinerario y su atribución; «Restaurar» borra la clave. Sin errores de página ni violaciones de la CSP.

### `browser/track-hours.mjs`

**Output of `npm test`:**
```
── Browser: «Poner horas…» — hours for a drawn line and for a measured route, in the browser's time zone and stored in UTC, undo, removing them, a reload, and hours pasted in the list of points
BROWSER TRACK HOURS TESTS OK
```

**Covers:** a line drawn with the mouse, with no ⏱ until it is given hours from the context menu; the window naming the browser's zone, with its offset for the date typed, the result in local time and in UTC, and what is missing; the hours stored in UTC, the ⏱ that appears and plays; undo and redo; from the properties, the hours it has, the warning that they are replaced, Escape, «Quitar horas» and Cancel of the properties bringing them back; a reload, with its basic card and no list of hours in it; in the list of points of a line without hours, a fourth column that is not hours ignored, a bad one among good ones pointed out, and an hour without a zone kept in UTC; a measured route giving a new line and staying as it was; and a polygon not offering it.

### `browser/track-time.mjs`

**Output of `npm test`:**
```
── Browser: GPX tracks in time — the ⏱ button, the whole track by default, every speed against a virtual clock, slider, several tracks at once, the fading trail, a rotated map, edited, switched off and deleted tracks, the files of real programs, the hour column of the points list
BROWSER TRACK TIME TESTS OK
```

GPX tracks in time in the page, with a virtual clock (×1 must be real time). **Covers:** the ⏱ button only where there are hours; the bar opening with the whole track, inside the map and over none of its buttons; what the canvas paints and Leaflet does not, also with the map rotated; every speed, pause, stop, start and end; two tracks at their own positions, one that has not started; the trail, its length and its fading; a track switched off, deleted, edited (hours kept, Cancelar brings them back) and the saved layer unchanged; the 3D view, the phone layout and undo; the files of `tests/fixtures/tracks` through the browser's own XML parser (tracks, points, ⏱ and duration of each; points with no place counted in the summary; one same hour for all, which ⏱ says it cannot play; one that lacks an hour, noticed when loading; one switched off) and a flight played; and the hour column of the points list: shown, corrected, refused with its line, and pasted without it.

### `browser/view3d.mjs`

**Salida de `npm test`:**
```
── Browser: 3D view — libraries and terrain only on demand, each altitude mode at its height, walls with triangles, what is off is not drawn, view kept and brought back, Shift+3, and no tile at all
BROWSER VIEW 3D TESTS OK
```

The 3D view in a real browser with WebGL in software; the terrain is a flat 1000 m tile built by the suite, and the IGN WCS is `ignFakes()`. **Covers:** looking up with real drags (a short one only tilts, a long one shifts and opens the lens without moving the centre, down undoes it), deck.gl and MapLibre projecting the same point to the same pixel with that lens, Shift + arrows, a resize, the compass turning north up without touching the tilt (its needle never squashed), the tilt indicator (degrees, needle, click to look down and back), and a 2D move bringing the look down; the terrain from the IGN MDT (the relief read back is the IGN's 1700 m, not the AWS 1000 m; the MDT25 at the matching zoom, the MDT05 only when zoomed in, never finer than the MDT chosen, «Ninguna» never asks the IGN; each tile asked once although terrain and hillshade both want it, with the box in Web Mercator resampled to 256 x 256; a refusal falls back to AWS and says so once, outside the coverage falls back silently, zero cells fill from the AWS land; the IGN is credited; the camera tilts to 84°); the wheel and a double click zoom in (the mouse rows of the shortcuts sheet); the 3D background is black (the box and the `bg` layer), not the 2D map colour; neither the libraries nor the terrain are asked for before pressing «3D»; same centre and scale on entering, and leaving without moving leaves the 2D view untouched; each altitude mode at its height (also read from what deck.gl was given), and a polygon whose vertices are at different heights drawn at each one, above sea level and above ground; the absolute polygon can be picked; **walls have triangles** (they once had none); a layer switched on reaches the view; Shift+3; the camera follows a 2D move and a user move comes back; a long name under the pointer near the right and bottom edges stays inside the view, keeps its shape and never grows the page or resizes the view; no name while the camera is being turned; resizing the window leaves a turned camera as it is; the only CSP violation is deck.gl's WebAssembly probe; and with every tile failing the layers are still drawn and the failure is told. **The sky:** MapLibre's field of view is the one the sky assumes; the «Cielo» selector (real time, day, night) and ONE sky canvas behind MapLibre's that takes no mouse; read back in the same task that draws it, forced day is blue with clouds, forced night dark with stars, real time follows the injected clock (noon blue, midnight dark with stars, low sun still lit), MapLibre's fog takes the horizon colour; leaving removes the canvas, entering again makes one and remembers the choice; and without WebGL for the sky there is none and the 3D view goes on. **Pointing at a star** (a night with the clock fixed, a star with a constellation not covered by a layer): the tip names it with its designation, constellation and magnitude, the star and its constellation are marked with lines, moving away clears them and the sky is brighter with the lines than without; by day nothing is offered.

### `browser/view3d-buildings.mjs`

**Salida de `npm test`:**
```
── Browser: buildings of the 3D view — OpenStreetMap by default and the Cadastre when chosen, the nearest blocks first and few at a time, none lost, the pointer over real terrain, a block that fails, colour by use and by age, cancelling, the setting kept
BROWSER VIEW 3D BUILDINGS TESTS OK
```

The buildings of the 3D view in the page, with both services served by the suite: a real OpenFreeMap tile of Madrid (`tests/fixtures/openfreemap-madrid.pbf`, only its building layer around the Puerta del Sol, and `openfreemap-planet.json`, its index), the real Cadastre fixture for its block and the same buildings moved to the others, and flat terrain at 650 m, like Madrid. **OpenStreetMap:** drawn with nothing touched and without asking the Cadastre; no tiles of the horizon; our credit and not the HTML of the server; the pointer agrees with what is painted; the label with and without height; base and roof exaggerated; tiles that fail told once. **The Cadastre:** chosen in Propiedades it takes the place of the other, credit included; the block in the centre first, three at a time, each once; every building that arrives is in MapLibre's source (joined updates once lost whole blocks in silence); **the pointer agrees with what is painted**, point by point over the canvas (MapLibre's own query ignores the terrain of an extrusion and looked 650 m under), the text of the label, only with the box of Propiedades ticked (nothing by default, and Cancel leaves it); metres per floor and exaggeration at once; **the colour by use and by age**: nothing asked in neutral, one more request per block once chosen and the shapes not asked again, every part repainted in MapLibre's source without repeating any, the legend, the painted pixel, the label, Cancel, off with OpenStreetMap, what fails staying neutral until it is asked again, and what is on its way dropped when going back to neutral; Cancel; from far away nothing is asked and the bar says why; no data here; blocks that fail told once and asked again later; leaving cancels what is on its way; the choice, the box and the colour kept after a reload, «Ninguna» as none (nothing is asked), and a saved source that is not in the catalogue read as the default.

### `browser/view3d-roofs.mjs`

**Salida de `npm test`:**
```
── Browser: the aerial photograph on the roofs of the 3D view — off to begin with, each pixel in its place, at the height of its building, the floors limit, a photograph that fails, cancelling, the setting kept
BROWSER VIEW 3D ROOFS TESTS OK
```

The aerial photograph on the roofs, in the page: the real block of the Puerta del Sol, terrain at 650 m (and another height in the coarser tiles, as the real one has) and photograph tiles with a colour in each quarter, to know which pixel has landed where. **Covers:** nothing asked of the PNOA with nothing touched; the setting, only with the Cadastre, Cancel, and the credit that appears with it; **each point of each roof has its own pixel of the photograph**, seen from above, also with the relief at ×3 (a roof some centimetres under the top of its building disappears: that is how two faults were found); the limit of floors, at once; the walls without photograph; with the colour by use, and nothing asked again; a photograph that fails told once, not asked again at once and asked again later, with the buildings still there; what the bar says meanwhile; leaving cancels it; and the setting after a reload, with anything but a yes read as off.

### `browser/view3d-clouds.mjs`

**Salida de `npm test`:**
```
── Browser: the volumetric clouds of the 3D view — by day only, only in the sky, the same all session and others in the next one, sliding as the camera moves
BROWSER VIEW 3D CLOUDS TESTS OK
```

The volumetric clouds of the 3D view, read back from the picture they are painted in. **Covers:** nothing made or painted at the tilt the view opens with; by day, clouds with blue between them, lit and shaded sides and soft edges, none under the horizon and no bright fringe; a small picture without a graphics card; none by night, forced or by the clock; the same ones after leaving the view and coming back, others in the next session; sliding when the camera moves; a third of the pixels while it moves and all of them again on their own once it stops; and a program that does not compile leaving the sky without clouds.

### `browser/frame-meter.mjs`

**Salida de `npm test`:**
```
── Browser: the frame meter — off to begin with and then costing nothing, switched on in the advanced preferences, a slow frame seen in it, in 2D and in 3D, cancelled, kept
BROWSER FRAME METER TESTS OK
```

The frame meter in the page. **Covers:** off to begin with, and then no frame is asked for; the checkbox among the advanced preferences, seen at once, Cancel and Accept; the three rows; a frame held back for 400 ms seen in the figures, in the graph (its pixel) and softened by the mean; the time of a hidden tab left out; what drawing it costs; its place in 2D, under the bar of the 3D view and with the panel folded; out of what is exported, and the mouse through it; and kept after a reload.

### `browser/perf-test.mjs`

**Salida de `npm test`:**
```
── Browser: the performance test — started from Propiedades, the area downloaded before measuring, the same journey, the rows of the session, cancelled, and the view of the user as it was
BROWSER PERF TEST TESTS OK
```

The performance test in the page, shortened to a few seconds (`PERF`). **Covers:** the box unticked each time and Cancel starting nothing; started by Accept with the options changed in the same go; nothing to be touched meanwhile, with the keyboard on Cancelar; all the blocks of the Cadastre asked for before measuring and none after; two whole turns in the time of the test, whatever the frames; a row per run with its figures and its options, and the notice when something was still on its way; the map in 2D and the camera in 3D as they were; and Cancel, Escape, a hidden tab and the view closed half way. Without a graphics card a frame takes a third of a second, so no figure of speed is checked.

### `browser/load-progress.mjs`

**Salida de `npm test`:**
```
── Browser: the line that says how much of the view is loaded — requests answered out of all, in 2D and in 3D (map, terrain and blocks of the Cadastre), with servers held back
BROWSER LOAD PROGRESS TESTS OK
```

The line that says how much of the view is loaded, with servers that the suite holds back. **Covers:** in the 2D map and in the 3D view, the count of what was answered out of what was asked for, the label with the time left, errors and tiles that do not exist not leaving it for ever, the blocks of the Cadastre still in the queue counted, the label clear of the 3D toolbar, and nothing left on screen at the end.

### `browser/view3d-select.mjs`

**Salida de `npm test`:**
```
── Browser: selecting in the 3D view — a click selects and highlights, a list when several layers overlap, the short right-click menu, a folder never opened, looking up, and the base maps changed without leaving
BROWSER VIEW 3D SELECT TESTS OK
```

Selecting layers and changing the base maps from the 3D view, with real clicks over a flat terrain. **Selecting:** a click selects the row and highlights the volume (or the draped polygon) without redrawing the scene; the row of a folder never opened is built; nothing under the pointer keeps the selection, Escape clears it; Supr and Ctrl+Z act as on the 2D map and the arrows are not the tree's; three layers at one point (two with the same name) give a list with each one once, nearest first, and each entry marks its own; what is selected in the tree is highlighted too; a click while looking up finds what is drawn there. **Right button:** the three entries and no others, over the 3D view, with the focus back on it; submenus with several layers; a right drag turns the camera and leaves no menu. **Base maps:** the panel is the one of the 2D map, without the background colour; ticked, faded, reordered and unticked, each change is in MapLibre at once and under the relief; it closes on acting outside; on leaving it is back in its place, closed, with the same maps on, and it comes along on entering again. The window is small on purpose: in software WebGL the first hit test after a camera move waits for the frame, and that time grows with the pixels.

### `browser/bases-export.mjs`

**Salida de `npm test`:**
```
── Navegador: guardar y cargar la configuración de las capas base — 💾 al pie de la lista descarga orden, activación, opacidad, capas propias y color de fondo sin credencial; soltar el archivo en el panel de navegación lo aplica sin borrar nada (un servidor nuevo llega apagado y se nombra, lo no nombrado se queda apagado al final), cargarlo otra vez no duplica, y todo sigue tras recargar
BROWSER BASES EXPORT TESTS OK
```

**Qué cubre:** De punta a punta, con los servidores propios simulados (`page.route`). Con una capa propia activada, la ortofoto al 40 % y arriba del todo y un fondo `#112233`: el 💾 está al pie de la lista, junto a «+ Añadir capa…», con su nombre y el `title` que dice cómo cargarla; la descarga real se llama `capas-base-AAAAMMDD.kite.json` y lleva orden, activación, opacidad, la capa propia y el fondo, sin credencial. Se cambia todo (se borra la capa propia, se añade otra, OpenStreetMap apagado, opacidad y fondo distintos) y se suelta el archivo (`handleDroppedFiles`): las capas fijas y el fondo vuelven, el servidor borrado vuelve APAGADO y nombrado en un aviso, la capa que el archivo no nombra se queda apagada y al final, el resto en el orden del archivo, un aviso resume lo cambiado y nada entra en el árbol. Soltarlo otra vez reutiliza el servidor sin duplicarlo y sigue la activación del archivo. Before reloading it polls IndexedDB until what is saved (order, on/off and opacity of each layer, the user layers and the background) is the state in memory, instead of sleeping past the 500 ms save delay: a fixed 700 ms sleep failed once on CI. Tras recargar, todo sigue igual (on failure the check prints which value differed). Sin errores de página ni violaciones de la CSP.
