/* Editor de la lista de puntos de una capa de trazos.

   Formato de intercambio: una línea por punto, campos separados por
   tabulador, con cabecera, y una línea en blanco entre anillos (el
   contorno exterior primero, luego los agujeros). Se eligió así porque
   es lo que una hoja de cálculo pega y copia sin pedir nada, y porque un
   <textarea> aguanta miles de líneas sin construir DOM por punto.     */
const { fn, between, constDecl } = require("./_extract");
/* clampLatLng valida cada punto, y arrastra COORD_EPS/clampDeg */
const clampSrc = between("const COORD_EPS =", "/* Opciones del globo compacto");
const constsSrc = between("const POINTS_HEADER", "/* Anillos de una capa");
/* pointsToText/textToPoints pasan por formatCoord/parseCoord (decimal o
   GMS, según `coordFormat` — un ajuste global, panel de Propiedades):
   se extraen tal cual, con el mismo valor de partida "dec" que trae el
   archivo real, para que estas pruebas sigan viendo el formato decimal
   de siempre salvo que se pruebe explícitamente el modo GMS.          */
const src = clampSrc + constsSrc + constDecl("TRACK_ISO_RE") + constDecl("trackIso") + constDecl("trackMs") + constDecl("trackUtc") + constDecl("trackHourToUtc") + "\n" + 'let coordFormat = "dec";\n' +
  [fn("dmsParts"), fn("formatCoord"), fn("parseCoordRaw"), fn("parseCoord"), fn("pointsToText"), fn("textToPoints")].join("\n");
const api = new Function(src +
  "\nreturn {pointsToText, textToPoints, POINTS_HEADER, setCoordFormat: v => { coordFormat = v; }};")();
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); process.exitCode = 1; } };

const P = (lat, lng, alt) => (alt === undefined ? { lat, lng } : { lat, lng, alt });

/* ---------- Escritura ---------- */
const ring = [P(40.416775, -3.703790), P(41.385064, 2.173404), P(39.469907, -0.376288)];
const text = api.pointsToText([ring]);
const lines = text.split("\n");
ok(lines[0] === api.POINTS_HEADER, "la primera línea es la cabecera: " + JSON.stringify(lines[0]));
ok(lines[1] === "", "una línea en blanco separa la cabecera de los datos");
ok(lines[2] === "40.416775\t-3.703790\t0.000000",
  "campos separados por tabulador, altitud 0 cuando no la hay: " + JSON.stringify(lines[2]));
ok(lines.length === 5, "tres puntos → cinco líneas con cabecera: " + lines.length);
/* La altitud presente se escribe tal cual */
ok(api.pointsToText([[P(40, -3, 650.5)]]).split("\n")[2].endsWith("\t650.500000"),
  "una altitud real se escribe en su columna");

/* ---------- Varios anillos ---------- */
const holes = api.pointsToText([ring, [P(40.1, -3.1), P(40.2, -3.2), P(40.3, -3.3)]]);
ok(holes.split("\n\n").length === 3,
  "cabecera + dos anillos = tres bloques separados por línea en blanco: " + holes.split("\n\n").length);
const backHoles = api.textToPoints(holes);
ok(backHoles.rings.length === 2, "y vuelven a leerse como dos anillos: " + backHoles.rings.length);
ok(backHoles.rings[0].length === 3 && backHoles.rings[1].length === 3, "cada uno con sus tres puntos");

/* ---------- Ida y vuelta ---------- */
const back = api.textToPoints(text);
ok(back.errors.length === 0, "el texto que genera el propio editor se relee sin errores");
ok(back.rings.length === 1 && back.rings[0].length === 3, "un anillo con tres puntos");
ok(Math.abs(back.rings[0][0][0] - 40.416775) < 1e-9 && Math.abs(back.rings[0][0][1] + 3.703790) < 1e-9,
  "latitud y longitud sobreviven en ese orden: " + JSON.stringify(back.rings[0][0]));
/* La altitud 0 que escribe el editor vuelve como 0 explícito: es un
   valor legítimo (nivel del mar) y no debe perderse en el viaje.     */
ok(back.rings[0][0][2] === 0, "la altitud 0 vuelve como tercer elemento: " + JSON.stringify(back.rings[0][0]));

/* ---------- Tolerancia al pegar ---------- */
ok(api.textToPoints("40.4,-3.7,0").rings[0].length === 1, "separación por comas (pegado de un CSV)");
ok(api.textToPoints("40.4 -3.7").rings[0].length === 1, "separación por espacios");
ok(api.textToPoints("40.4;-3.7").rings[0].length === 1, "separación por punto y coma");
ok(api.textToPoints("Lat\tLon\tAlt\n40.4\t-3.7\t0").rings[0].length === 1,
  "la cabecera se ignora al pegar");
/* Pegar dos veces deja una cabecera en medio: tampoco debe contar */
const twice = api.textToPoints("40.4\t-3.7\nLat\tLon\tAlt\n41.4\t-3.8");
ok(twice.errors.length === 0 && twice.rings.length === 1 && twice.rings[0].length === 2,
  "una cabecera repetida en medio no rompe ni parte el anillo");
/* Líneas en blanco al principio y al final no crean anillos vacíos */
const padded = api.textToPoints("\n\n40.4\t-3.7\n41.4\t-3.8\n\n\n");
ok(padded.rings.length === 1 && padded.rings[0].length === 2,
  "las líneas en blanco de los extremos no crean anillos vacíos: " + padded.rings.length);

/* ---------- Errores ---------- */
const bad = api.textToPoints("40.4\t-3.7\nesto no vale\n41.4\t-3.8\n32400\t-2");
ok(bad.errors.length === 2, "dos líneas inválidas detectadas: " + bad.errors.length);
ok(bad.errors[0].line === 2, "se reporta el número de línea real: " + bad.errors[0].line);
/* Una línea de texto suelto falla por lat/lon, no por la altitud: decir
   "altitud no numérica" mandaría a mirar la columna equivocada.       */
ok(/latitud o longitud no num/.test(bad.errors[0].why),
  "el texto basura se achaca a lat/lon, no a la altitud: " + JSON.stringify(bad.errors[0].why));
ok(bad.errors[1].line === 4 && /rango/.test(bad.errors[1].why),
  "una latitud imposible se rechaza por rango: " + JSON.stringify(bad.errors[1]));
ok(bad.rings[0].length === 2, "los puntos válidos se conservan pese a los errores");
ok(api.textToPoints("40.4\t-3.7\tarriba").errors.length === 1, "altitud no numérica es un error");
ok(api.textToPoints("").rings.length === 0, "texto vacío no da ningún anillo");

/* ---------- The hours of a track: a fourth column ---------- */
{
  const T = ["2026-09-12T07:00:00Z", null, "2026-09-12T07:20:00.5+02:00"], known = new Set(T);
  const txt = api.pointsToText([[P(40, -3, 5), P(41, -3), P(42, -3)]], [T]), ls = txt.split("\n");
  ok(ls[0] === "Lat\tLon\tAlt\tHora" && ls[2].endsWith("\t" + T[0]) && ls[3].endsWith("0.000000\t"), "each hour as the file has it, and a blank for none: " + JSON.stringify(ls));
  let r = api.textToPoints(txt, known);
  ok(r.errors.length === 0 && JSON.stringify(r.times) === JSON.stringify([T]), "and back: " + JSON.stringify(r.times));
  r = api.textToPoints("40\t-3\t0\t2026-09-12 08:00:00Z\n\n41\t-3\t0\n42\t-3\t0\t2026", known);
  ok(JSON.stringify(r.times) === JSON.stringify([["2026-09-12T08:00:00Z"], [null, "2026"]]), "one list per line; a spreadsheet's space becomes a T: " + JSON.stringify(r.times));
  r = api.textToPoints("40\t-3\t0\t2026-09-12T07:00:00\n41\t-3\t0\t2026-09-12 07:00", new Set(["2026-09-12T07:00:00"]));
  ok(r.times[0][0] === "2026-09-12T07:00:00" && r.times[0][1] === new Date("2026-09-12T07:00:00").toISOString().replace(".000", ""), "a new one without a zone is this computer's and is kept in UTC; the file's own is left as it is: " + JSON.stringify(r.times));
  for (const t of ["12/09/2026 07:00", "2026-13-40T07:00:00Z", "pronto"]) {
    r = api.textToPoints("40\t-3\t0\n41\t-3\t0\t" + t, known);
    ok(r.errors.length === 1 && r.errors[0].line === 2 && /hora/.test(r.errors[0].why), "not an hour, with its line: " + t);
  }
  ok(api.textToPoints("40\t-3\t0\tSat, 12 Sep 2026 07:00:00 GMT", new Set(["Sat, 12 Sep 2026 07:00:00 GMT"])).errors.length === 0, "one the file already had is not questioned, whatever its form");
  ok(api.textToPoints("40\t-3\t0\tpronto").errors.length === 0 && !api.pointsToText([[P(40, -3)]]).includes("Hora"), "without hours, as always: three columns and a fourth field ignored");
}

/* ---------- Tamaño objetivo ---------- */
const big = [];
for (let i = 0; i < 1000; i++) big.push(P(40 + i / 10000, -3 + i / 10000));
const bigText = api.pointsToText([big]);
const bigBack = api.textToPoints(bigText);
ok(bigBack.rings[0].length === 1000, "1000 puntos sobreviven la ida y vuelta: " + bigBack.rings[0].length);
ok(bigBack.errors.length === 0, "sin errores en la lista grande");

if (!process.exitCode) console.log("POINTS EDITOR TESTS OK");
