/* Buildings of the 3D view (80-view3d-buildings.js), the pure part, on the
   DELIVERED code: which blocks a camera needs, the address of each one, what is
   read of the Cadastre's answer and what the pointer hits.
   tests/fixtures/catastro-edificios-madrid.xml is a REAL answer (the block of
   the Puerta del Sol, December 2026) cut down to 15 of its 504 parts, untouched
   otherwise, and …-none.xml a whole real one of the open sea. What is written here is
   only what the service does not give at will. The network and the drawing are
   in browser/view3d-buildings.mjs.                                         */
const fs = require("fs");
const path = require("path");
const { DOMParser } = require("@xmldom/xmldom");
const { fn, between } = require("./_extract");

const src = between("/* Nombre sin prefijo", "/* KML usa color") + "\n" + fn("text") + "\n"
  + between("/* ===== Parcela catastral", "/* ---------- Red y árbol") + "\n"
  + between("/* buildings:pure begin */", "/* buildings:pure end */")
  + "\nreturn { decodeXmlBytes, parseCadastreXml, BUILDINGS_MAX_TILES, BUILDINGS_MAX_VERTICES, buildingTileKey, buildingTileBox,"
  + " buildingTilesFor, buildingsUrl, parseBuildings, buildingAtRay, buildingName, buildingSourceById };";
const v = new Function("DOMParser", src)(DOMParser);

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)}`);
const fixture = n => v.decodeXmlBytes(fs.readFileSync(path.join(__dirname, "fixtures", n)));
const doc = xml => v.parseCadastreXml(xml);
const SOL = "64187/49422", madrid = fixture("catastro-edificios-madrid.xml");

/* ---------- 1. Blocks ---------- */
ok(v.buildingTileKey(-3.7038, 40.4168) === SOL, "the block of the Puerta del Sol");
const box = v.buildingTileBox(SOL);
ok(box.west < -3.7038 && box.east > -3.7038 && box.south < 40.4168 && box.north > 40.4168, "its box holds it: " + JSON.stringify(box));
ok(Math.abs((box.north - box.south) * 111320 - 233) < 2, "some 230 m high in Madrid");
const WORLD = { west: -180, east: 180, south: -85, north: 85 };
const near = v.buildingTilesFor({ lng: -3.7038, lat: 40.4168 }, WORLD);
ok(near.length === v.BUILDINGS_MAX_TILES && new Set(near).size === near.length, "a camera that sees the horizon asks for no more than the cap: " + near.length);
ok(near[0] === SOL, "the one it looks at, first: " + near[0]);
const far = k => { const [x, y] = k.split("/").map(Number); return Math.hypot(x - 64187, y - 49422); };
ok(near.every(k => far(k) <= 3), "and all of them around it: " + near);
same(v.buildingTilesFor({ lng: -3.7038, lat: 40.4168 }, { west: -3.7039, east: -3.7037, south: 40.4167, north: 40.4169 }), [SOL], "seen from close, one");

const url = v.buildingsUrl(v.buildingSourceById("catastro").base, SOL);
ok(url.startsWith("https://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx?service=WFS&version=2.0.0&request=GetFeature&typenames=bu:BuildingPart&srsname=EPSG::4326&bbox="), "the address: " + url);
same(url.split("bbox=")[1].split(","), ["40.415587", "-3.705139", "40.417678", "-3.702393"], "the box goes latitude first");
ok(v.buildingSourceById("otro") === null && v.buildingSourceById(null) === null, "an unknown source is none");

/* ---------- 2. The real answer ---------- */
const parts = v.parseBuildings(doc(madrid), SOL), byId = Object.fromEntries(parts.map(f => [f.id, f]));
ok(parts.length === 11, "15 parts: two of another block and two with nothing above ground stay out: " + parts.length);
ok(!byId["0244603VK4704C_part1"] && !byId["0244603VK4704C_part2"], "a part whose centre is in the next block is drawn by the next block");
ok(!byId["0245708VK4704C_part4"] && !byId["0444101VK4704C_part1"], "no floors above ground: nothing to raise");
ok(byId["0245503VK4704E_part2"].properties.floors === 9, "floors above ground, not below");
ok(byId["0245707VK4704C_part7"].geometry.coordinates.length === 2, "the courtyard is a hole");
same(byId["0244603VK4704C_part3"].geometry.coordinates[0].length, 5, "the outline, closed");
ok(parts.every(f => f.geometry.coordinates[0].every(([lon, lat]) => Math.abs(lon + 3.7) < 0.01 && Math.abs(lat - 40.41) < 0.01)), "longitude first, in Madrid");
/* MapLibre joins two updates by this `id`; with `promoteId` whole blocks were lost */
ok(parts.every(f => typeof f.id === "string" && f.id === f.properties.id), "each feature has an id of its own");
same(v.parseBuildings(doc(madrid), "64186/49422").map(f => f.id), ["0244603VK4704C_part1", "0244603VK4704C_part2"], "the next block takes the other two: none twice, none lost");
same(v.parseBuildings(doc(fixture("catastro-edificios-none.xml")), SOL), [], "«No records» is an answer: a block without buildings");

/* ---------- 3. What cannot be trusted ---------- */
const throwsWith = (f, re, m) => { try { f(); ok(false, m + " (it did not throw)"); } catch (e) { ok(re.test(e.message), `${m}: ${e.message}`); return e; } return null; };
const other = throwsWith(() => v.parseBuildings(doc(fixture("catastro-edificios-none.xml").replace("No records founded", "Limit exceeded")), SOL), /Limit exceeded/, "another exception is an error");
ok(other && other.owsCode === "OperationProcessingFailed", "…that is not retried");
throwsWith(() => v.parseBuildings(doc("<html><body>Mantenimiento</body></html>"), SOL), /formato inesperado/, "a page instead of the data");
const without = (from, to, m) => {
  ok(madrid.includes(from), "the fixture has «" + from + "»");
  const got = v.parseBuildings(doc(madrid.replace(from, to)), SOL);
  ok(got.length === 10, `${m}: only that part is left out: ${got.length}`);
};
const FLOORS9 = "numberOfFloorsAboveGround>9</";
for (const bad of ["-3", "2.5", "9999", "nueve", ""]) without(FLOORS9, `numberOfFloorsAboveGround>${bad}</`, `floors «${bad}»`);
const surface = id => `gml:id="Surface_ES.SDGC.BU.${id}" srsName="urn:ogc:def:crs:EPSG::4326"`;
without(surface("0245503VK4704E_part2"), surface("0245503VK4704E_part2").replace("4326", "25830"), "another reference system");
without('BuildingPart gml:id="ES.SDGC.BU.0245503VK4704E_part2"', 'BuildingPart gml:id="ES.SDGC.BU.&lt;img onerror=x&gt;"', "an id with markup");
const first = /<gml:posList[^>]*count="(\d+)"[^>]*> ([\d.-]+)/.exec(madrid.slice(madrid.indexOf("Surface_ES.SDGC.BU.0245503VK4704E_part2")));
const at = madrid.indexOf(first[0], madrid.indexOf("Surface_ES.SDGC.BU.0245503VK4704E_part2"));
for (const bad of ["NaN", "91.5", "1e999"]) {
  const xml = madrid.slice(0, at) + first[0].replace(first[2], bad) + madrid.slice(at + first[0].length);
  ok(v.parseBuildings(doc(xml), SOL).length === 10, `a latitude «${bad}»: only that part is left out`);
}

/* ---------- 4. The pointer ---------- */
const M = 1 / 111320, SQUARE = (id, x, y, side, floors, hole) => {
  const ring = (a, b, s) => [[a, b], [a + s, b], [a + s, b + s], [a, b + s], [a, b]].map(([p, q]) => [p * M, q * M]);
  const coordinates = [ring(x, y, side)].concat(hole ? [ring(x + side / 4, y + side / 4, side / 2)] : []);
  return { id, properties: { id, floors }, bbox: [x * M, y * M, (x + side) * M, (y + side) * M], geometry: { type: "Polygon", coordinates } };
};
const unit = d => d.map(c => c / Math.hypot(...d));
/* On the equator, 1° = 111 320 m both ways; the ground is at 650 m, like Madrid,
   and the ray ends in it, as in the view                                    */
const hit = (list, dir, { alt = 750, reach = 0, ground = () => 650 } = {}) => {
  const d = unit(dir), end = reach || (d[2] < 0 ? (alt - 650) / -d[2] : 1e4);
  const f = v.buildingAtRay(list, { lng: 0, lat: 0, alt }, d, end, 3, ground);
  return f && f.id;
};
const low = SQUARE("low", -10, 50, 20, 2), tall = SQUARE("tall", -10, 100, 20, 20);
ok(hit([tall, low], [0, 1, -1.6]) === "low", "the roof of the near one");
ok(hit([tall, low], [0, 1, -0.8]) === "tall", "over the low one, the wall of the one behind");
ok(hit([low, tall], [0, 1, -0.8]) === "tall", "in any order");
ok(hit([low, tall], [0, 1, -3]) === null, "the ground before both");
ok(hit([low, tall], [1, 0, -1]) === null, "to the side of both");
ok(hit([low, tall], [0, -1, -1]) === null, "what is behind the camera is not pointed at");
ok(hit([low, tall], [0, 1, -0.8], { reach: 60 }) === null, "a hill in between stops the ray");
ok(hit([tall], [0, 1, 0.1], { alt: 660 }) === "tall" && hit([tall], [0, 1, 1], { alt: 660 }) === null, "looking up from the street: the wall, or the sky over it");
ok(hit([low], [0, 0, -1]) === null && hit([SQUARE("under", -10, -10, 20, 2)], [0, 0, -1]) === "under", "straight down");
ok(hit([SQUARE("yard", -20, 40, 40, 1, true)], [0, 60, -100]) === null, "the courtyard is not the building");
ok(hit([SQUARE("yard", -20, 40, 40, 1, true)], [0, 45, -98]) === "yard", "…and what surrounds it is");
ok(hit([low, tall], [0, 1, -0.8], { ground: () => 0 }) === null, "with the ground elsewhere it would miss: the terrain counts");

same(v.buildingName({ id: "0444101VK4704C_part4", floors: 5 }, 3), "Edificio de 5 plantas (≈ 15 m) · 0444101VK4704C", "floors, and the height as the estimate it is");
same(v.buildingName({ id: "0444101VK4704C_part2", floors: 1 }, 3.5), "Edificio de 1 planta (≈ 4 m) · 0444101VK4704C", "one floor, with another height per floor");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("VIEW 3D BUILDINGS TESTS OK");
