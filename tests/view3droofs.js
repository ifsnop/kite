/* Roofs of the 3D view (83-view3d-roofs.js), the pure part, on the DELIVERED code and
   on real buildings (tests/fixtures/catastro-edificios-madrid.xml): what is asked for the
   photograph of a block, where each roof falls in it and where it asks for its ground.
   The network and the drawing are in browser/view3d-roofs.mjs.              */
const fs = require("fs");
const path = require("path");
const { DOMParser } = require("@xmldom/xmldom");
const { fn, between } = require("./_extract");

const src = between("/* Nombre sin prefijo", "/* KML usa color") + "\n" + fn("text") + "\n"
  + between("/* ===== Parcela catastral", "/* ---------- Red y árbol") + "\n"
  + between("/* buildings:pure begin */", "/* buildings:pure end */") + "\n"
  + between("/* roofs:pure begin */", "/* roofs:pure end */")
  + "\nreturn { decodeXmlBytes, parseCadastreXml, parseBuildings, buildingTileBox, roofFrame, roofTileUrl, roofCentre, roofFaces, roofPolygons, roofRise, ROOF_MARGIN_PX, ROOF_BLOCK_PX };";
const v = new Function("DOMParser", src)(DOMParser);

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)}`);
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} and ${b}`);

const SOL = "64187/49422";
const parts = v.parseBuildings(v.parseCadastreXml(v.decodeXmlBytes(fs.readFileSync(path.join(__dirname, "fixtures", "catastro-edificios-madrid.xml")))), SOL);
const frame = v.roofFrame(SOL, parts), [west, north] = frame.origin, [dLon, dLat] = frame.span;

/* ---------- 1. The photograph ---------- */
const edge = i => parts.map(f => f.bbox[i]);
ok(west <= Math.min(...edge(0)) && west + dLon >= Math.max(...edge(2)) && north >= Math.max(...edge(3)) && north - dLat <= Math.min(...edge(1)), "every part is inside: " + JSON.stringify(frame.origin));
near(west, Math.min(...edge(0)), 2.8e-6, "…and it begins at the first of them, to the pixel");
ok(frame.width <= v.ROOF_BLOCK_PX + 2 * v.ROOF_MARGIN_PX && frame.height <= v.ROOF_BLOCK_PX + 2 * v.ROOF_MARGIN_PX, "never past the margin: " + frame.width + "x" + frame.height);
near(dLon / frame.width * 111320 * Math.cos(40.4166 * Math.PI / 180), 0.227, 0.002, "metres per pixel, across");
near(dLat / frame.height * 111320, 0.227, 0.002, "…and down");
ok(frame.tiles.every(t => t.left > -256 && t.left < frame.width && t.top > -256 && t.top < frame.height), "only tiles that touch it");
const painted = frame.tiles.reduce((n, t) => n + (Math.min(frame.width, t.left + 256) - Math.max(0, t.left)) * (Math.min(frame.height, t.top + 256) - Math.max(0, t.top)), 0);
ok(painted === frame.width * frame.height, "and all of it covered, with no tile twice");
/* The tile of the Puerta del Sol in the service itself: asked with the rows from the top, it answers 200 with a blank image */
ok(v.roofTileUrl("https://x/{z}/{x}/{y}.jpeg", { x: 256750, y: 197690 }) === "https://x/19/256750/326597.jpeg", "the rows are counted from the bottom");

/* A part far bigger than its block (an airport terminal) does not make an enormous photograph */
const box = v.buildingTileBox(SOL), wide = { properties: { floors: 1 }, bbox: [box.west - 0.02, box.south - 0.02, box.east + 0.02, box.north + 0.02] };
const big = v.roofFrame(SOL, [wide]);
same([big.width, big.height], Array(2).fill(v.ROOF_BLOCK_PX + 2 * v.ROOF_MARGIN_PX), "a part past the margin is cut there");

/* ---------- 2. The roofs ---------- */
const faces = v.roofFaces(parts), yard = faces.find((f, i) => f.polygon.length === 2);
ok(faces.length === parts.length && yard, "a face per part, one of them with a courtyard");
const points = yard.polygon.flatMap(r => r.slice(0, -1));
same(yard.centre, [0, 1].map(k => points.reduce((n, p) => n + p[k], 0) / points.length), "its ground is asked at the average of ALL its vertices, the courtyard's too and none twice, as MapLibre does");
const asked = [], all = v.roofPolygons(faces, frame.origin, 200, f => { asked.push(f); return 650 + f.floors * 3; });
ok(all.length === faces.length && asked.length === faces.length, "all of them under the limit, the ground asked once each");
all.forEach((f, i) => f.polygon.flat().forEach(([x, y, z], k) => {
  const [lon, lat] = faces[i].polygon.flat()[k];
  if (Math.abs(x + west - lon) > 1e-9 || Math.abs(y + north - lat) > 1e-9 || z !== 650 + faces[i].floors * 3) ok(false, "a vertex out of its place: " + [x, y, z]);
  if (x < 0 || x > dLon || -y < 0 || -y > dLat) ok(false, "a vertex out of the photograph: " + [x, y]);
}));
const few = v.roofPolygons(faces, frame.origin, 5, () => 0), tall = faces.filter(f => f.floors > 5).length;
ok(tall > 0 && few.length === faces.length - tall, `over the limit of floors there is no photograph: ${few.length} of ${faces.length}`);

/* ---------- 3. The height, as MapLibre counts it ---------- */
const cos = lat => Math.cos(lat * Math.PI / 180);
for (const [origin, centre, y] of [[40.4177, 40.4166, -0.002], [40.43, 40.41, 0], [28.1, 28.12, -0.001]]) {
  const [a, b] = v.roofRise(origin, centre);
  near(3000 * (a + b * y), 3000 * cos(origin + y) / cos(centre), 1e-3, "the height of a point " + y + "° from the corner, to the millimetre at 3,000 m");
}

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("VIEW 3D ROOFS TESTS OK");
