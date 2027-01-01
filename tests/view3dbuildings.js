/* Buildings of the 3D view (80-view3d-buildings.js), the pure part, on the
   DELIVERED code: which blocks a camera needs, the address of each one, what is
   read of the Cadastre's answer and what the pointer hits.
   tests/fixtures/catastro-edificios-madrid.xml is a REAL answer (the block of
   the Puerta del Sol, December 2026) cut down to 15 of its 504 parts, untouched
   otherwise, and …-none.xml a whole real one of the open sea. catastro-usos-madrid.xml is the
   real answer with the use and year of that block (January 2027; 7 of its 78 buildings) and
   catastro-usos-industria.xml one industrial building of San Blas. What is written here is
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
  + " buildingTilesFor, buildingsUrl, parseBuildings, buildingAtRay, buildingName, buildingSourceById,"
  + " buildingsOfFeature, buildingRise, BUILDING_SOURCE_DEFAULT,"
  + " parseBuildingFacts, buildingColourById, buildingClass, buildingColourPaint, BUILDING_COLOURS, BUILDING_NO_DATA };";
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
  const f = v.buildingAtRay(list, { lng: 0, lat: 0, alt }, d, end, f => v.buildingRise(f.properties, 3), ground);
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

/* ---------- 5. The tiles of OpenStreetMap ---------- */
const osm = v.buildingSourceById(v.BUILDING_SOURCE_DEFAULT);
ok(osm && osm.id === "osm" && osm.tiles && /^https:\/\/tiles\.openfreemap\.org\//.test(osm.base) && /openstreetmap\.org\/copyright/.test(osm.attrib), "OpenStreetMap by default, with its credit");
const plot = (x, y) => SQUARE("", x, y, 10, 1).geometry.coordinates;
const joined = { properties: { render_height: 12 }, geometry: { type: "MultiPolygon", coordinates: [plot(0, 40), plot(0, 90)] } };
const alone = v.buildingsOfFeature(joined);
ok(alone.length === 2 && alone[0].bbox[3] < alone[1].bbox[1], "a tile joins the buildings of one height: each one apart, with its box");
ok(v.buildingsOfFeature({ properties: {}, geometry: { type: "Polygon", coordinates: plot(0, 0) } }).length === 1
  && v.buildingsOfFeature({ properties: {}, geometry: { type: "Point", coordinates: [0, 0] } }).length === 0, "one alone, and what is not a building");
/* The second one stands on a hill 100 m higher: with the ground of the pair it would be missed */
const slope = f => (f.bbox[1] > 60 * M ? 750 : 650);
ok(v.buildingAtRay(alone, { lng: 5 * M, lat: 0, alt: 760 }, unit([0, 90, -5]), 1e4, f => v.buildingRise(f.properties, 3), slope) === alone[1], "each on its own ground");
same(v.buildingRise({ render_height: 30, render_min_height: 12 }, 3), [12, 30], "from its base to its roof");
same([v.buildingRise({}, 3), v.buildingRise({ render_height: "x" }, 3), v.buildingRise({ floors: 4 }, 3)], [[0, 0], [0, 0], [0, 12]], "nothing known, nonsense, and floors");
const bridge = { ...SQUARE("bridge", -10, 100, 20, 0), properties: { id: "bridge", render_height: 30, render_min_height: 20 } };
ok(hit([bridge], [0, 1, 0], { alt: 655, reach: 1e4 }) === null, "a bridge: the pointer goes under it");
ok(hit([bridge], [0, 1, 0], { alt: 675, reach: 1e4 }) === "bridge", "…meets its side");
ok(hit([bridge], [0, 110, 18], { alt: 652, reach: 1e4 }) === "bridge", "…and its underside, looking up");
ok(hit([bridge, tall], [0, 1, 0], { alt: 655, reach: 1e4 }) === "tall", "what is behind is seen through the gap");
same(v.buildingName({ render_height: 19 }, 3), "Edificio (≈ 19 m)", "its height");
same(v.buildingName({ render_height: 5 }, 3), "Edificio sin altura en OpenStreetMap (se dibuja a 5 m)", "5 m is what a tile says when nobody has written the height");
same(v.buildingName({ render_height: "<b>" }, 3), "Edificio (≈ 0 m)", "nonsense from the network is not repeated");

/* ---------- 6. Use and year ---------- */
ok(v.buildingsUrl("https://x/", SOL, "Building") === v.buildingsUrl("https://x/", SOL).replace("bu:BuildingPart&", "bu:Building&"), "the same box, asked for the buildings and not their parts");
const uses = fixture("catastro-usos-madrid.xml"), facts = v.parseBuildingFacts(doc(uses), 2027);
same([...facts].map(([rc, f]) => [rc, f.use, f.year]), [["0244603VK4704C", "4_2_", 1950], ["0245503VK4704E", "4_2_", 1960], ["0245707VK4704C", "1_", 1880],
  ["0443102VK4704C", "4_2_", 0], ["0443504VK4704C", "1_", 1943], ["0444101VK4704C", "4_3_", 1768], ["0545205VK4704F", "4_2_", 2016]], "the real answer");
ok(/979-01-01/.test(uses) && facts.get("0443102VK4704C").year === 0, "the year 979 of the real answer is no data");
ok(/beginning>1920-/.test(uses) && facts.get("0545205VK4704F").year === 2016 && facts.get("0443504VK4704C").year === 1943, "a rebuilt building is of its last work (decided by the user)");
same([...v.parseBuildingFacts(doc(fixture("catastro-usos-industria.xml")), 2027).values()].map(f => f.use), ["3_"], "industry");
ok(facts.has(parts.find(f => f.id === "0444101VK4704C_part4").id.slice(0, 14)), "the parts find their building by its reference");
same([...v.parseBuildingFacts(doc(fixture("catastro-edificios-none.xml")))], [], "«No records» here too");
throwsWith(() => v.parseBuildingFacts(doc("<html><body>Mantenimiento</body></html>")), /formato inesperado/, "a page instead of the data");
const altered = (from, to) => { ok(uses.includes(from), "the fixture has «" + from + "»"); return v.parseBuildingFacts(doc(uses.replace(from, to)), 2027); };
for (const bad of ["2028-01-01", "", "sin fecha", "19999-01-01", "-500-01-01"]) ok(altered("end>1768-01-01T00:00:00<", `end>${bad}<`).get("0444101VK4704C").year === 0, `the year «${bad}» is no data`);
for (const bad of ["", "9_otro", "&lt;b&gt;"]) ok(altered("currentUse>4_3_publicServices<", `currentUse>${bad}<`).get("0444101VK4704C").use === "", `the use «${bad}» is no data`);

const use = v.buildingColourById("use"), age = v.buildingColourById("age");
ok(v.buildingColourById("otro") === null && v.buildingColourById(null) === null, "an unknown colour is the neutral one");
same([1768, 1899, 1900, 1959, 1960, 2000, 2027, 0].map(year => age.classes.indexOf(v.buildingClass(age, { year }))), [0, 0, 1, 2, 3, 5, 5, -1], "the class of each year, its first one included");
ok(v.buildingClass(use, { use: "4_2_" }).label === "Comercio" && v.buildingClass(use, { use: "" }) === null, "…and of each use");
/* The expressions, run as MapLibre does (only the operators they use) */
const run = (e, p) => {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  if (op === "get") return p[a[0]];
  if (op === "has") return a[0] in p;
  if (op === "!") return !run(a[0], p);
  if (op === "case") return run(a[0], p) ? run(a[1], p) : run(a[2], p);
  if (op === "interpolate") return "neutral";
  if (op === "match") { const x = run(a[0], p), i = a.slice(1, -1).findIndex((k, n) => n % 2 === 0 && k === x); return i < 0 ? a[a.length - 1] : a[i + 2]; }
  if (op === "step") { const x = run(a[0], p); let out = a[1]; for (let i = 2; i < a.length; i += 2) if (x >= a[i]) out = a[i + 1]; return out; }
  throw new Error("operator " + op);
};
for (const c of v.BUILDING_COLOURS) {
  const paint = v.buildingColourPaint(c, ["get", "floors"]);
  for (const p of [...facts.values(), { use: "3_", year: 1999 }, { use: "", year: 0 }]) {
    ok(run(paint, p) === (v.buildingClass(c, p)?.color || v.BUILDING_NO_DATA), `the map paints what the legend says (${c.id}): ${JSON.stringify(p)}`);
  }
  ok(run(paint, { floors: 4 }) === "neutral", "one still waiting for its data is neutral, not «no data»");
}
ok(v.buildingColourPaint(null, ["get", "floors"])[0] === "interpolate", "with no colour chosen, as always");
const part4 = { id: "0444101VK4704C_part4", floors: 5, use: "4_3_", year: 1768 };
same(v.buildingName(part4, 3, true), "Edificio de 5 plantas (≈ 15 m) · 0444101VK4704C\nServicio público · construido o reformado en 1768", "the pointer says both");
same([v.buildingName(part4, 3), v.buildingName({ ...part4, use: "", year: 0 }, 3, true), v.buildingName({ id: part4.id, floors: 5 }, 3, true)],
  Array(3).fill("Edificio de 5 plantas (≈ 15 m) · 0444101VK4704C"), "…not in neutral, nor what is not known");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("VIEW 3D BUILDINGS TESTS OK");
