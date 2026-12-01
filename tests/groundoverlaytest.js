const { DOMParser } = require("@xmldom/xmldom");
const { between } = require("./_extract");

/* parseLatLonBox lives in the KML geometry section, after the namespace
   helpers and coordinate clamping it depends on, and before
   buildGroundOverlay (which needs Leaflet + an async zip read and is
   therefore not exercised in Node — same boundary kmltest.js draws
   around buildPlacemarkLayer).                                         */
const geomSrc = between("/* Nombre sin prefijo", "/* A GroundOverlay is a single georeferenced image");
/* resolveKmzEntry: standalone, next to kmzToKml */
const zipSrc = between("/* Resolves a GroundOverlay Icon/href", "const fmtBytes =");

/* ScreenOverlay (a legend fixed to the viewer): the reading is next to the
   GroundOverlay's (20-kml-geom.js) and the CSS, the validation and the layer in
   64-screen-overlay.js. buildScreenOverlay and ScreenOverlayLayer need Leaflet
   and the DOM: the browser suite covers them.                            */
const screenReadSrc = between("/* ---------- ScreenOverlay: an image fixed to the viewer", "/* A ScreenOverlay is a legend:");
const screenSrc = between("/* ================= ScreenOverlay: a legend fixed to the viewer", "const ScreenOverlayLayer");

const api = new Function(geomSrc + zipSrc + screenReadSrc + screenSrc
  + "\nreturn {parseLatLonBox, resolveKmzEntry, parseScreenOverlay, cleanScreenVec, screenOverlayCss, sanitizeScreenOverlay,"
  + " SCREEN_IMAGE_MAX, SCREEN_NAME_MAX};")();
const { parseLatLonBox, resolveKmzEntry, parseScreenOverlay, cleanScreenVec, screenOverlayCss, sanitizeScreenOverlay,
  SCREEN_IMAGE_MAX, SCREEN_NAME_MAX } = api;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); process.exitCode = 1; } };

const parse = xml => new DOMParser().parseFromString(xml, "text/xml").documentElement;

/* ---------- parseLatLonBox ---------- */
let el = parse(`<GroundOverlay>
  <LatLonBox><north>40.5</north><south>40.4</south><east>-3.6</east><west>-3.8</west></LatLonBox>
</GroundOverlay>`);
let box = parseLatLonBox(el);
ok(box && box.north === 40.5 && box.south === 40.4 && box.east === -3.6 && box.west === -3.8,
  "bounds read correctly: " + JSON.stringify(box));
ok(box.rotation === 0, "rotation defaults to 0 when absent");

el = parse(`<GroundOverlay><LatLonBox>
  <north>40.5</north><south>40.4</south><east>-3.6</east><west>-3.8</west><rotation>12.5</rotation>
</LatLonBox></GroundOverlay>`);
ok(parseLatLonBox(el).rotation === 12.5, "rotation read when present");

el = parse(`<GroundOverlay></GroundOverlay>`);
ok(parseLatLonBox(el) === null, "missing LatLonBox returns null");

el = parse(`<GroundOverlay><LatLonBox>
  <north>91</north><south>40.4</south><east>-3.6</east><west>-3.8</west>
</LatLonBox></GroundOverlay>`);
ok(parseLatLonBox(el) === null, "an out-of-range limit (not a rounding slip) is rejected");

/* the same rounding tolerance as the rest of the coordinate parser */
el = parse(`<GroundOverlay><LatLonBox>
  <north>40.5</north><south>40.4</south><east>180.00000044181039</east><west>-3.8</west>
</LatLonBox></GroundOverlay>`);
box = parseLatLonBox(el);
ok(box && box.east === 180, "tiny rounding overshoot is clamped, not rejected: " + (box && box.east));

/* ---------- resolveKmzEntry ---------- */
const makeFakeZip = entries => ({
  file(arg) {
    if (typeof arg === "string") return entries[arg] || null;
    return Object.keys(entries).filter(k => arg.test(k)).map(k => entries[k]);
  }
});
const zip = makeFakeZip({
  "images/ortho1.png": { name: "images/ortho1.png" },
  "doc.kml": { name: "doc.kml" }
});
ok(resolveKmzEntry(zip, "images/ortho1.png") === zip.file("images/ortho1.png"), "exact path match");
ok(resolveKmzEntry(zip, "./images/ortho1.png").name === "images/ortho1.png", "leading ./ is stripped");
ok(resolveKmzEntry(zip, "ortho1.png").name === "images/ortho1.png", "falls back to a bare filename match");
ok(resolveKmzEntry(zip, "missing.png") === null, "nothing found returns null, not throws");
ok(resolveKmzEntry(null, "ortho1.png") === null, "no zip (loose .kml) returns null safely");

/* ---------- parseScreenOverlay ---------- */
/* The element of the real 300.kmz (BERTA-300): its legend, 286 x 132 px */
el = parse(`<ScreenOverlay>
    <name>Leyenda</name>
    <Icon><href>leyenda.png</href></Icon>
    <overlayXY x="0" y="0" xunits="fraction" yunits="fraction"/>
    <screenXY x="10" y="40" xunits="pixels" yunits="pixels"/>
    <size x="-1" y="-1" xunits="pixels" yunits="pixels"/>
  </ScreenOverlay>`);
let so = parseScreenOverlay(el);
ok(JSON.stringify(so.o) === JSON.stringify({ x: 0, y: 0, xu: "fraction", yu: "fraction" }), "overlayXY of the real legend: " + JSON.stringify(so.o));
ok(JSON.stringify(so.s) === JSON.stringify({ x: 10, y: 40, xu: "pixels", yu: "pixels" }), "screenXY of the real legend: " + JSON.stringify(so.s));
ok(JSON.stringify(so.z) === JSON.stringify({ x: -1, y: -1, xu: "pixels", yu: "pixels" }), "size of the real legend (its own): " + JSON.stringify(so.z));
ok(so.rotation === 0 && so.unreadable === 0, "no rotation and nothing unreadable");

/* No points at all: the schema's defaults (ogckml22.xsd, vec2Type: 1, 1, fraction) for the two
   anchors, and the image's own size */
so = parseScreenOverlay(parse(`<ScreenOverlay><Icon><href>x.png</href></Icon></ScreenOverlay>`));
ok(so.o.x === 1 && so.o.y === 1 && so.o.xu === "fraction" && so.s.x === 1 && so.s.yu === "fraction", "absent anchors take the type's defaults");
ok(so.z.x === -1 && so.z.y === -1 && so.z.xu === "pixels", "absent size is the image's own");
/* An element with only some attributes: each missing one takes the schema's default */
so = parseScreenOverlay(parse(`<ScreenOverlay><overlayXY x="0.5"/><screenXY y="20" yunits="insetPixels"/></ScreenOverlay>`));
ok(so.o.x === 0.5 && so.o.y === 1 && so.o.xu === "fraction", "a missing y is 1: " + JSON.stringify(so.o));
ok(so.s.x === 1 && so.s.y === 20 && so.s.yu === "insetPixels" && so.s.xu === "fraction", "insetPixels is accepted: " + JSON.stringify(so.s));
ok(so.unreadable === 0, "defaults are not 'unreadable'");

/* What cannot be read is replaced by the default and COUNTED, never thrown */
so = parseScreenOverlay(parse(`<ScreenOverlay><screenXY x="abc" y="5" xunits="furlongs" yunits="pixels"/></ScreenOverlay>`));
ok(so.s.x === 1 && so.s.xu === "fraction" && so.s.y === 5 && so.s.yu === "pixels" && so.unreadable === 2,
  "a text and an unknown unit are replaced and counted: " + JSON.stringify(so));
so = parseScreenOverlay(parse(`<ScreenOverlay><size x="1e9" y="Infinity"/></ScreenOverlay>`));
ok(so.z.x === 1 && so.z.y === 1 && so.unreadable === 2, "absurd values (1e9, Infinity) are replaced and counted: " + JSON.stringify(so.z));
so = parseScreenOverlay(parse(`<ScreenOverlay><rotation>30</rotation></ScreenOverlay>`));
ok(so.rotation === 30, "rotation is reported (it is not applied)");
/* Namespace-agnostic, like the rest of the KML reading */
so = parseScreenOverlay(parse(`<kml:ScreenOverlay xmlns:kml="http://www.opengis.net/kml/2.2"><kml:screenXY x="3" y="4" xunits="pixels" yunits="pixels"/></kml:ScreenOverlay>`));
ok(so.s.x === 3 && so.s.y === 4 && so.s.xu === "pixels", "a prefixed ScreenOverlay is read: " + JSON.stringify(so.s));

/* ---------- cleanScreenVec (what is stored or foreign) ---------- */
const V = { x: 10, y: 40, xu: "pixels", yu: "pixels" };
ok(JSON.stringify(cleanScreenVec(V)) === JSON.stringify(V), "a valid point passes");
ok(cleanScreenVec({ ...V, extra: "<script>" }).extra === undefined, "an extra member does not travel on");
for (const [bad, why] of [[null, "null"], [undefined, "undefined"], ["x", "a string"], [{ ...V, x: "10" }, "a number as text"],
  [{ ...V, y: NaN }, "NaN"], [{ ...V, x: Infinity }, "Infinity"], [{ ...V, x: 1e6 }, "beyond the bound"],
  [{ ...V, xu: "furlongs" }, "an unknown unit"], [{ ...V, yu: undefined }, "a missing unit"], [{ ...V, xu: "__proto__" }, "a name of Object.prototype"]]) {
  ok(cleanScreenVec(bad) === null, "rejected: " + why);
}

/* ---------- screenOverlayCss ---------- */
const css = (o, s, z) => screenOverlayCss({ o, s, z });
const P = (x, y) => ({ x, y, xu: "pixels", yu: "pixels" }), F = (x, y) => ({ x, y, xu: "fraction", yu: "fraction" });
const I = (x, y) => ({ x, y, xu: "insetPixels", yu: "insetPixels" });
let c = css(F(0, 0), P(10, 40), P(-1, -1));
ok(c.left === "10px" && c.bottom === "40px" && c.width === "auto" && c.height === "auto" && c.transform === "translate(0%, 0%)",
  "the real legend: 10 px from the left, 40 px from the bottom, its own size: " + JSON.stringify(c));
c = css(F(0.5, 0.5), F(0.5, 0.5), F(0.25, 0));
ok(c.left === "50%" && c.bottom === "50%" && c.width === "25%" && c.height === "auto" && c.transform === "translate(-50%, 50%)",
  "centred on the viewer, a quarter of its width, the ratio kept: " + JSON.stringify(c));
c = css(F(1, 1), F(1, 1), P(0, 0));
ok(c.left === "100%" && c.bottom === "100%" && c.transform === "translate(-100%, 100%)",
  "the default anchors (1, 1) put the image's upper right corner on the viewer's: " + JSON.stringify(c));
c = css(I(10, 10), I(10, 10), P(100, 50));
ok(c.left === "calc(100% - 10px)" && c.bottom === "calc(100% - 10px)" && c.width === "100px" && c.height === "50px"
  && c.transform === "translate(calc(-100% + 10px), calc(100% - 10px))", "insetPixels counts from the opposite edge: " + JSON.stringify(c));
c = css(P(5, 7), P(0, 0), P(0, 50));
ok(c.left === "0px" && c.bottom === "0px" && c.width === "auto" && c.height === "50px" && c.transform === "translate(-5px, 7px)",
  "0 keeps the ratio from the other axis, a pixel anchor shifts by pixels: " + JSON.stringify(c));
ok(css(F(0, 0), P(-10, -20), P(-1, -1)).left === "-10px", "a negative position (partly off screen) is written as it is");

/* ---------- sanitizeScreenOverlay ---------- */
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const REC = { t: "screenOverlay", name: "Leyenda", checked: true, dataUrl: PNG, opacity: 0.5, screen: { o: F(0, 0), s: P(10, 40), z: P(-1, -1) } };
let clean = sanitizeScreenOverlay(REC);
ok(clean && clean.name === "Leyenda" && clean.checked === true && clean.opacity === 0.5 && clean.dataUrl === PNG
  && clean.screen.s.x === 10, "a valid record passes: " + JSON.stringify(clean && clean.screen));
ok(clean.t === undefined && Object.keys(clean).sort().join() === "checked,dataUrl,name,opacity,screen", "only the known members come out");
for (const ext of ["jpeg", "gif", "bmp", "webp"]) ok(sanitizeScreenOverlay({ ...REC, dataUrl: `data:image/${ext};base64,AAAA` }), "image/" + ext + " is accepted");
for (const [bad, why] of [["javascript:alert(1)", "a javascript: address"], ["data:text/html;base64,AAAA", "html"],
  ["data:image/svg+xml;base64,AAAA", "svg (it can carry script)"], ["data:image/png;base64,AA AA", "a space"],
  ["data:image/png;base64,AAAA\"onerror=1", "a quote"], ["https://example.com/leyenda.png", "an address"], ["", "empty"],
  ["data:image/png;base64,", "no data"], [42, "a number"], [null, "null"]]) {
  ok(sanitizeScreenOverlay({ ...REC, dataUrl: bad }) === null, "dataUrl rejected: " + why);
}
ok(sanitizeScreenOverlay({ ...REC, dataUrl: "data:image/png;base64," + "A".repeat(SCREEN_IMAGE_MAX) }) === null, "an image over the cap is rejected");
ok(sanitizeScreenOverlay({ ...REC, dataUrl: "data:image/png;base64," + "A".repeat(1000) }), "a normal size passes");
ok(sanitizeScreenOverlay(null) === null && sanitizeScreenOverlay("x") === null && sanitizeScreenOverlay({}) === null, "no record, no node");
ok(sanitizeScreenOverlay({ ...REC, screen: null }) === null && sanitizeScreenOverlay({ ...REC, screen: {} }) === null, "no points, no node");
ok(sanitizeScreenOverlay({ ...REC, screen: { ...REC.screen, s: { ...P(10, 40), xu: "x" } } }) === null, "a bad unit drops the node");
ok(sanitizeScreenOverlay({ ...REC, screen: { ...REC.screen, z: { ...P(1, 1), x: NaN } } }) === null, "a NaN drops the node");
ok(sanitizeScreenOverlay({ ...REC, opacity: 5 }).opacity === 1 && sanitizeScreenOverlay({ ...REC, opacity: "0.5" }).opacity === 1
  && sanitizeScreenOverlay({ ...REC, opacity: -1 }).opacity === 1 && sanitizeScreenOverlay({ ...REC, opacity: 0 }).opacity === 0,
  "an opacity out of [0, 1] or not a number is 1; 0 is valid");
ok(sanitizeScreenOverlay({ ...REC, name: "" }).name === "Leyenda" && sanitizeScreenOverlay({ ...REC, name: 7 }).name === "Leyenda",
  "no name: «Leyenda»");
ok(sanitizeScreenOverlay({ ...REC, name: "n".repeat(SCREEN_NAME_MAX + 50) }).name.length === SCREEN_NAME_MAX, "a long name is cut");
ok(sanitizeScreenOverlay({ ...REC, checked: undefined }).checked === false, "checked is a boolean");

if (!process.exitCode) console.log("GROUND OVERLAY TESTS OK");
