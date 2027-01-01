/* The pure part of the 3D view (72-view3d.js): camera conversion between
   Leaflet and MapLibre, how the altitude of a geometry is read, what ends
   draped, extruded or at height, the vertex budget, the tile sources built
   from Leaflet layers, and <extrude> through KML.
   The drawing itself is in browser/view3d.mjs.                          */
const { DOMParser } = require("@xmldom/xmldom");
const { between, fn, constDecl } = require("./_extract");

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)}`);

const src = between("const VIEW3D_DEM_TILES", "let view3d = null;")
  + ["VIEW3D_MARK_COLOR", "VIEW3D_MARK_EXTRA_PX", "VIEW3D_MARK_RADIUS", "VIEW3D_MARK_ALPHA"].map(constDecl).join("\n")
  + between("/* view3dselect:pure begin */", "/* view3dselect:pure end */");
const v = new Function("normalizePathStyle", "recordFeatures", "featureAltMode", src
  + "\nreturn { view3dBearing, view3dCamera, view2dCamera, view3dAltKind, view3dRgba, view3dScene, view3dTileSource, view3dStyle, view3dTipPlace, view3dTilt, view3dLens, view3dGaze, view3dBaseChanges, view3dMarkFill, view3dMarkFilter, view3dMarkedNodes };")(
  s => ({ color: "#3388ff", weight: 2, fillOpacity: 0.35, fillColor: (s && s.color) || "#3388ff", ...s }),
  rec => (rec.t === "layer" ? rec.geo.features : null),
  f => f.kiteAlt || null);

/* ---------- 1. Camera ---------- */
same(v.view3dCamera({ lat: 40, lng: -3 }, 13, 0), { center: [-3, 40], zoom: 12, bearing: 0 }, "north up, one zoom less");
ok(v.view3dBearing(90) === 270 && v.view3dBearing(-90) === 90, "the two bearings turn opposite ways");
ok(v.view3dBearing(v.view3dBearing(37)) === 37, "and converting back gives the same");
ok(v.view3dCamera({ lat: 0, lng: 0 }, 0, 0).zoom === 0, "zoom never below 0");
same(v.view2dCamera({ lat: 40, lng: -3 }, 11.6, -90), { center: [40, -3], zoom: 13, bearing: 90 }, "back to 2D, whole zoom");

/* ---------- 1b. Tilt and look: one movement, undone in the opposite order ---------- */
same(v.view3dTilt({ pitch: 60, look: 0 }, 20), { pitch: 70, look: 0 }, "below the end only the tilt moves");
same(v.view3dTilt({ pitch: 80, look: 0 }, 8 + 60), { pitch: 84, look: 0.5 }, "what is left over after the end of the tilt looks up");
same(v.view3dTilt({ pitch: 84, look: 0.5 }, 500), { pitch: 84, look: 1 }, "looking up has an end");
same(v.view3dTilt({ pitch: 84, look: 0.5 }, -30), { pitch: 84, look: 0.25 }, "down: first the look");
same(v.view3dTilt({ pitch: 84, look: 0.5 }, -80), { pitch: 74, look: 0 }, "…then the tilt, in the same drag");
same(v.view3dTilt({ pitch: 5, look: 0 }, -100), { pitch: 0, look: 0 }, "never below looking straight down");
same(v.view3dLens(0, 800, 36.87), { top: 0, fov: 36.87 }, "not looking up: MapLibre's own lens");
same(v.view3dLens(1, 800, 36.87), { top: 608, fov: 55 }, "looking up: shifted and opened");

ok(v.view3dGaze(60, 0, 800, 36.87) === 60, "the indicator says the tilt while the lens is centred");
ok(Math.round(v.view3dGaze(84, 608, 800, 55)) === 106, "…and past the horizon while looking up: " + v.view3dGaze(84, 608, 800, 55));

/* ---------- 2. Altitude ---------- */
const Z = [[0, 0, 100], [1, 1, 200]], Z0 = [[0, 0, 0], [1, 1, 0]], NOZ = [[0, 0], [1, 1]];
ok(v.view3dAltKind("ground", Z) === "ground" && v.view3dAltKind("sea", Z) === "ground", "ground and sea-floor are draped");
ok(v.view3dAltKind("abs", Z) === "abs" && v.view3dAltKind("agl", Z) === "agl", "the two altitude modes");
ok(v.view3dAltKind(null, Z) === "abs", "without a mode, Z is above sea level");
ok(v.view3dAltKind(null, Z0) === "ground" && v.view3dAltKind(null, NOZ) === "ground", "all zero or no Z: draped");
ok(v.view3dAltKind("abs", Z0) === "abs", "an explicit absolute 0 is sea level");
ok(v.view3dAltKind("agl", Z0) === "ground" && v.view3dAltKind("abs", NOZ) === "ground", "0 above ground, or no Z, is the ground");
same(v.view3dRgba("#f00", 0.5), [255, 0, 0, 128], "short hex with opacity");
same(v.view3dRgba("rojo", 7), [51, 136, 255, 255], "anything else is the default blue, opacity clamped");

/* ---------- 3. Scene ---------- */
const ring = z => [[0, 0, z], [1, 0, z], [1, 1, z], [0, 0, z]];
const leaf = (name, feature, checked = true) =>
  ({ t: "layer", name, checked, geo: { type: "FeatureCollection", features: [feature] } });
const poly = (name, z, extra = {}, checked) =>
  leaf(name, { type: "Feature", ...extra, geometry: { type: "Polygon", coordinates: [ring(z)] } }, checked);
const scene = v.view3dScene([{ t: "folder", name: "F", checked: false, children: [
  poly("abs", 500, { kiteAlt: "abs" }),
  poly("abs-ext", 500, { kiteAlt: "abs", kiteExt: true }),
  poly("agl", 300, { kiteAlt: "agl" }),
  poly("agl-ext", 300, { kiteAlt: "agl", kiteExt: true }),
  poly("ground", 300, { kiteAlt: "ground" }),
  poly("off", 300, { kiteAlt: "abs" }, false),
  leaf("line", { type: "Feature", kiteAlt: "agl", kiteExt: true,
    geometry: { type: "LineString", coordinates: [[0, 0, 10], [1, 0, 10]] } }),
  leaf("points", { type: "Feature", geometry: { type: "MultiPoint", coordinates: [[0, 0, 900], [1, 1]] } }),
  { t: "cog", name: "raster", checked: true },
  { t: "arcgis", name: "service", checked: true, children: [{ t: "arcgisLayer", name: "x", checked: true }] }
] }]);
const names = list => list.map(x => x.name || x.properties.name);
same(names(scene.solids), ["abs", "abs-ext", "abs-ext", "abs-ext", "abs-ext", "agl", "agl-ext", "agl-ext", "agl-ext", "agl-ext", "line"],
  "a face per polygon above sea level or above ground, walls only with extrude (a folder's own checkbox does not filter)");
ok(!names(scene.solids).includes("off") && !names(scene.paths).includes("off"), "what is switched off is not there");
same(scene.solids.filter(s => /^agl/.test(s.name)).map(s => s.rel), Array(5).fill(true), "above ground is lifted by the terrain under each vertex");
same(scene.solids.filter(s => /^abs/.test(s.name)).map(s => s.rel), Array(5).fill(false), "above sea level is not");
/* Four vertices at four heights: each one keeps its own, in both modes */
const uneven = mode => v.view3dScene([poly("u", 0, { kiteAlt: mode, kiteExt: true })]
  .map(r => { r.geo.features[0].geometry.coordinates = [[[0, 0, 100], [1, 0, 300], [1, 1, 500], [0, 1, 200], [0, 0, 100]]]; return r; }));
for (const mode of ["abs", "agl"]) {
  const u = uneven(mode), face = u.solids[0].polygon[0].map(p => p[2]);
  same(face, [100, 300, 500, 200, 100], mode + ": the face keeps the height of each vertex");
  same(u.solids.slice(1).map(w => w.polygon[0].map(p => p[2]).join()),
    ["100,300,0,0,100", "300,500,0,0,300", "500,200,0,0,500", "200,100,0,0,200"], mode + ": and each wall hangs from them down to zero");
}
/* An extruded polygon also gets an edge on each vertex, in the outline's colour */
for (const mode of ["abs", "agl"]) {
  const u = uneven(mode), edges = u.paths.filter(p => p.path.length === 2 && p.path[0][2] === 0);
  same(edges.map(e => e.path[1].join()), ["0,0,100", "1,0,300", "1,1,500", "0,1,200"], mode + ": one edge per vertex (the closing one is not repeated), up to its own height");
  same(edges.map(e => e.path[0].join()), ["0,0,0", "1,0,0", "1,1,0", "0,1,0"], mode + ": and down to zero");
  ok(edges.every(e => e.rel === (mode === "agl") && e.color.join() === u.paths[0].color.join() && e.width === u.paths[0].width), mode + ": outline colour and width, lifted like the walls");
}
ok(v.view3dScene([poly("plain", 500, { kiteAlt: "abs" })]).paths.length === 1, "no edges without extrude: just the outline");
const noLine = poly("nl", 500, { kiteAlt: "abs", kiteExt: true }); noLine.style = { stroke: false };
ok(v.view3dScene([noLine]).paths.length === 0, "with the outline off there are no vertex edges either");
/* The same for a line with <extrude>: its own path plus an edge on each vertex, in its colour */
const lineEdges = v.view3dScene([leaf("l", { type: "Feature", kiteAlt: "abs", kiteExt: true,
  geometry: { type: "LineString", coordinates: [[0, 0, 100], [1, 0, 300], [1, 1, 200]] } })]).paths;
same(lineEdges.filter(p => p.path.length === 2).map(e => e.path.map(q => q.join()).join(">")),
  ["0,0,0>0,0,100", "1,0,0>1,0,300", "1,1,0>1,1,200"], "a line with extrude: an edge on every vertex, down to zero");
ok(lineEdges.length === 4 && lineEdges.every(e => e.color.join() === lineEdges[0].color.join()), "and the line itself, all in the line's colour");
const plainLine = v.view3dScene([leaf("l", { type: "Feature", kiteAlt: "abs",
  geometry: { type: "LineString", coordinates: [[0, 0, 100], [1, 0, 300]] } })]);
ok(plainLine.paths.length === 1, "no edges on a line without extrude");
same(names(scene.drape), ["ground", "points"], "clamped to ground, and the point without altitude, are draped");
same(scene.points.map(p => [p.name, p.position, p.rel]), [["points", [0, 0, 900], false]], "the point with altitude");
ok(scene.paths.some(p => p.name === "points" && p.path[0][2] === 0 && p.path[1][2] === 900), "with its stem");
ok(scene.paths.find(p => p.name === "line").rel && scene.solids.find(s => s.name === "line").rel, "line and wall above ground");
same(scene.solids.find(s => s.name === "line").polygon[0], [[0, 0, 10], [1, 0, 10], [1, 0, 0], [0, 0, 0], [0, 0, 10]], "a wall face");
ok(scene.hidden === 2, "the raster and the map service are counted as not drawn: " + scene.hidden);
const capped = v.view3dScene([poly("a", 1), poly("b", 1)], 5);
ok(capped.truncated === 1 && capped.solids.length === 1, "over the vertex budget, left out and counted: " + capped.truncated);

/* ---------- 4. Tile sources ---------- */
const xyz = v.view3dTileSource({ _url: "https://{s}.tiles.test/{z}/{x}/{y}{r}.png", options: { subdomains: "ab", maxNativeZoom: 9, attribution: "A" } });
same(xyz, { type: "raster", tileSize: 256, maxzoom: 9, attribution: "A",
  tiles: ["https://a.tiles.test/{z}/{x}/{y}.png", "https://b.tiles.test/{z}/{x}/{y}.png"] }, "XYZ with subdomains");
const tms = v.view3dTileSource({ _url: "https://t.test/{k}/{z}/{x}/{-y}.jpg", options: { k: "v1" } });
ok(tms.scheme === "tms" && tms.tiles[0] === "https://t.test/v1/{z}/{x}/{y}.jpg", "TMS and own template values: " + tms.tiles[0]);
const wms = v.view3dTileSource({ _url: "https://w.test/ows?map=1", options: {},
  wmsParams: { service: "WMS", layers: "a b", version: "1.3.0" } });
ok(wms.tiles[0].startsWith("https://w.test/ows?map=1&service=WMS&layers=a%20b&version=1.3.0&")
  && wms.tiles[0].includes("crs=EPSG%3A3857") && wms.tiles[0].endsWith("&bbox={bbox-epsg-3857}"), "WMS: " + wms.tiles[0]);
const wms11 = v.view3dTileSource({ _url: "https://w.test/ows", options: {}, wmsParams: { version: "1.1.1" } });
ok(wms11.tiles[0].includes("srs=EPSG%3A3857"), "WMS 1.1 says srs");
const base = (id, url, opacity = 1) => ({ id: "base-" + id, source: v.view3dTileSource({ _url: url, options: {} }), opacity });
const style = v.view3dStyle([base("a", "https://t.test/{z}/{x}/{y}.png", 0.5)], 2);
ok(style.terrain.exaggeration === 2 && style.layers[1].paint["raster-opacity"] === 0.5, "base map with its opacity, over the background");
ok(style.layers[0].type === "background" && style.layers[0].paint["background-color"] === "#000", "the 3D background is black");
ok(style.sources.dem.encoding === "terrarium" && style.sources.shade !== style.sources.dem, "terrain and hillshade apart");
/* A layer that lies on the terrain after one that does not costs another whole pass of
   the terrain, four times slower per frame                                */
const lies = style.layers.map(l => ["background", "raster", "hillshade", "fill", "line"].includes(l.type));
ok(lies.lastIndexOf(true) < lies.indexOf(false), "everything that lies on the terrain is painted together: " + style.layers.map(l => l.id));
/* Changed with the view open: only what is different goes and comes */
const A = base("a", "https://a.test/{z}/{x}/{y}.png"), B = base("b", "https://b.test/{z}/{x}/{y}.png"), B2 = base("b", "https://b.test/2024/{z}/{x}/{y}.png");
const change = (from, to) => { const c = v.view3dBaseChanges(from, to); return [c.remove, c.add.map(b => b.source.tiles[0])]; };
same(change([A], [A, B]), [[], ["https://b.test/{z}/{x}/{y}.png"]], "one switched on");
same(change([A, B], [B]), [["base-a"], []], "one switched off");
same(change([A, B], [A, B2]), [["base-b"], ["https://b.test/2024/{z}/{x}/{y}.png"]], "another layer of the same server: out and in again");
same(change([A, B], [{ ...B }, { ...A, opacity: 0.2 }]), [[], []], "order and opacity ask for nothing new");

/* ---------- 4b. Selection ---------- */
/* Every piece says which record it comes from, also with the name repeated */
const twins = [poly("z", 500, { kiteAlt: "abs", kiteExt: true }), poly("z", 900, { kiteAlt: "abs" }), poly("z", 0)];
const numbered = v.view3dScene(twins, undefined, rec => twins.indexOf(rec));
same([...new Set(numbered.solids.map(s => s.node))], [0, 1], "each volume, its own record");
same([numbered.paths.filter(p => p.node === 0).length, numbered.drape.map(d => d.properties.node)], [1 + 3, [2]], "the edges and the draped one too");
const row = { nodeType: 1 }, opened = { _li: { nodeType: 1 } }, unopened = {};
same([...v.view3dMarkedNodes([row, opened, unopened, { nodeType: 1 }], new Set([row, opened._li]))], [0, 1],
  "marked: the selected rows, and the record whose row was built later; one without a row, never");
same(v.view3dMarkFill([0, 0, 255, 40]), [128, 107, 133, 130], "a marked face keeps something of its colour and is no longer faint");
ok(v.view3dMarkFill([0, 0, 0, 255])[3] === 255, "nor does an opaque one turn translucent");
same(style.layers.filter(l => /^pick/.test(l.id)).map(l => l.filter[2][2]), [["literal", []], ["literal", []]], "at the start nothing draped is marked");

/* ---------- 5. <extrude> and the altitude mode in KML, there and back ---------- */
/* The name under the pointer flips to the other side before leaving the box */
const at = (x, y) => JSON.stringify(v.view3dTipPlace(x, y, 300, 40, 800, 600));
ok(at(100, 100) === '{"left":112,"top":112}', "right of and below the pointer: " + at(100, 100));
ok(at(700, 100) === '{"left":388,"top":112}', "no room on the right: to the left: " + at(700, 100));
ok(at(100, 580) === '{"left":112,"top":528}', "no room below: above: " + at(100, 580));
ok(at(200, 20) === '{"left":212,"top":32}' && v.view3dTipPlace(150, 20, 300, 40, 320, 600).left === 0, "never a negative position");

const kml = new Function("childrenByTag", constDecl("KML_ALT_MODE") + "\n" + fn("kmlAltitudeMode") + "\n" + fn("kmlExtrude")
  + "\nreturn { kmlAltitudeMode, kmlExtrude };")(
  (el, name) => Array.from(el.childNodes).filter(n => n.localName === name));
const el = xml => new DOMParser().parseFromString(xml, "text/xml").documentElement;
ok(kml.kmlExtrude(el("<LineString><extrude>1</extrude></LineString>")), "extrude 1");
ok(kml.kmlExtrude(el("<Point><extrude> true </extrude></Point>")), "extrude true");
ok(!kml.kmlExtrude(el("<Polygon><extrude>0</extrude></Polygon>")) && !kml.kmlExtrude(el("<Polygon/>")), "0 or absent");
ok(!kml.kmlExtrude(el("<Polygon><x><extrude>1</extrude></x></Polygon>")), "only a direct child");

/* ---------- 5b. The clouds of the sky (82-view3d-clouds.js, the pure part) ---------- */
const cl = new Function(between("/* clouds:pure begin */", "/* clouds:pure end */")
  + "\nreturn { cloudWeather, cloudNoise, cloudShift, cloudSize, CLOUD_COVER, CLOUD_BASE_M };")();
same(cl.cloudWeather(7), cl.cloudWeather(7), "the same seed, the same weather");
const skies = Array.from({ length: 200 }, (_, i) => cl.cloudWeather(i * 7919));
ok(skies.every(s => s.cover >= cl.CLOUD_COVER[0] && s.cover <= cl.CLOUD_COVER[1] && Math.abs(Math.hypot(...s.wind) - 1) < 1e-9), "always some cloud, never an overcast sky, and a wind of one");
ok(new Set(skies.map(s => s.at.join())).size === 200 && Math.max(...skies.map(s => s.cover)) - Math.min(...skies.map(s => s.cover)) > 0.15, "each session has its own");
const N = 12, noise = cl.cloudNoise(3, N);
ok(noise.length === N ** 3 * 2 && Buffer.compare(Buffer.from(noise), Buffer.from(cl.cloudNoise(3, N))) === 0 && Buffer.compare(Buffer.from(noise), Buffer.from(cl.cloudNoise(4, N))) !== 0, "the noise depends on the seed only");
/* It repeats without a seam: across the edge it changes as much as anywhere else */
const big = cl.cloudNoise(3, 32), shape = (x, y, z) => big[((z * 32 + y) * 32 + x) * 2];
const step = x => { let sum = 0; for (let z = 0; z < 32; z++) for (let y = 0; y < 32; y++) sum += Math.abs(shape((x + 1) % 32, y, z) - shape(x, y, z)); return sum / 1024; };
const inside = Array.from({ length: 31 }, (_, x) => step(x));
ok(step(31) < Math.max(...inside) * 1.2, `no seam at the edge: ${step(31).toFixed(1)} against ${Math.max(...inside).toFixed(1)}`);
same(cl.cloudShift(null, { lat: 40, lng: -3, alt: 100 }), [0, 0], "the first camera moves nothing");
const slide = cl.cloudShift({ lat: 40, lng: -3, alt: 1000 }, { lat: 40 + cl.CLOUD_BASE_M / 111320, lng: -3, alt: 1000 });
ok(Math.abs(slide[1] - 1) < 1e-9 && slide[0] === 0, "going north as far as the clouds are high, they slide by one: " + slide);
ok(Math.abs(cl.cloudShift({ lat: 0, lng: 179.99, alt: 0 }, { lat: 0, lng: -179.99, alt: 0 })[0] - 0.02 * 111320 / 1500) < 1e-6, "across the antimeridian, the short way");
same(cl.cloudShift({ lat: 40, lng: -3, alt: 1000 }, { lat: 51, lng: 0, alt: 1000 }), [0, 0], "another place is not a slide");
ok(Math.abs(cl.cloudShift({ lat: 40, lng: -3, alt: 150000 }, { lat: 41, lng: -3, alt: 150000 })[1] - 111320 / 150000) < 1e-9, "from far above they slide less");
same(cl.cloudSize(800, 600, 1e9), [400, 300], "half the screen at most");
const cs = cl.cloudSize(3840, 2160, 300000);
ok(cs[0] * cs[1] <= 301000 && Math.abs(cs[0] / cs[1] - 16 / 9) < 0.01, "on a big screen, the pixels allowed and the same shape: " + cs);

const part = cl.cloudSize(800, 600, 1e9, 1 / 3);
ok(Math.abs(part[0] * part[1] / (400 * 300) - 1 / 3) < 0.01, "a third of the pixels while the camera moves, on a small screen too: " + part);

/* ---------- 6. The sky: sun, moon, stars, camera (76-view3d-sky.js, the pure part) ---------- */
const skySrc = between("const SKY_STARS", "/* ================= Sky of the 3D view") + "\n" + between("/* sky:pure begin */", "/* sky:pure end */");
const sky = new Function("atob", skySrc + "\nreturn { SKY_STARS, SKY_CONSTELLATIONS, skyParseInfo, skyConstellationVectors, skyPickStar, skyLightsFigure, skyFigureDistance, skyPalette, skyBodyEnu, skyState, skyGmstDeg, skyDecodeStars, skyStarVectors,"
  + " skyStarColor, skyStarLook, skyCameraBasis, skyProject, skyLensShift, skyHorizonY, skyElevation };")(atob);
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);
const deg = Math.PI / 180;

/* Sidereal time: the reference value at J2000.0 and one turn of the sky per sidereal day */
near(sky.skyGmstDeg(new Date("2000-01-01T12:00:00Z")), 280.46061837, 1e-6, "GMST at J2000.0");
near(sky.skyGmstDeg(new Date(Date.parse("2000-01-01T12:00:00Z") + 86164091)), 280.46061837, 0.002, "a sidereal day later the sky is the same");

/* The catalogue: its size, the order and the first ones are the ones in the sources */
const cat = sky.skyDecodeStars(sky.SKY_STARS);
ok(cat.n === sky.SKY_STARS.count && cat.n > 1500, "the whole catalogue is decoded: " + cat.n);
near(cat.mag[0], -1.46, 0.05, "the first star is the brightest (Sirius)");
near(cat.ra[0] / deg, 101.287, 0.02, "Sirius right ascension (6 h 45 m 9 s)");
near(cat.dec[0] / deg, -16.716, 0.01, "Sirius declination");
ok(Array.from(cat.mag).every((m, i) => i === 0 || m >= cat.mag[i - 1] - 1e-6), "brightest first");
ok(cat.mag[cat.n - 1] <= sky.SKY_STARS.maxV + 0.05, "none fainter than the limit");
const vega = cat.mag.findIndex(m => Math.abs(m - 0.03) < 0.03);
near(cat.dec[vega] / deg, 38.78, 0.05, "Vega is where it should (declination +38.78)");

/* Where a star is: a circumpolar one stays at the latitude, one on the equator rises due east
   and crosses the meridian to the south at the complement of the latitude */
const one = (raDeg, decDeg) => ({ n: 1, ra: Float32Array.of(raDeg * deg), dec: Float32Array.of(decDeg * deg) });
const date = new Date("2026-03-05T21:17:00Z"), lat = 40, lng = -3.7;
const lst = sky.skyGmstDeg(date) + lng;
for (let h = 0; h < 24; h += 3) {
  const d = new Date(date.getTime() + h * 3600000), L = sky.skyGmstDeg(d) + lng;
  const polaris = sky.skyStarVectors(one(37.95, 89.26), lat, lng, d);
  near(Math.asin(polaris[2]) / deg, 40, 0.8, `the pole star is at the latitude (+${h} h)`);
  ok(polaris[1] > 0.7 && Math.abs(polaris[0]) < 0.03, "and to the north");
  void L;
}
const rising = sky.skyStarVectors(one(lst + 90, 0), lat, lng, date);
near(rising[0], 1, 1e-4, "an equatorial star at hour angle -90 degrees rises due east");
near(rising[1], 0, 1e-4, "…not to the north"); near(rising[2], 0, 1e-4, "…at the horizon");
const crossing = sky.skyStarVectors(one(lst, 0), lat, lng, date);
near(crossing[1], -Math.sin(lat * deg), 1e-4, "on the meridian it is due south");
near(crossing[2], Math.cos(lat * deg), 1e-4, "…at 90 minus the latitude");
const visible = (() => { const vs = sky.skyStarVectors(cat, lat, lng, date); let n = 0; for (let i = 2; i < vs.length; i += 3) if (vs[i] > 0) n++; return n; })();
ok(visible > cat.n * 0.42 && visible < cat.n * 0.58, `about half of the stars are above the horizon: ${visible} of ${cat.n}`);

/* Sun and moon from their sub-points */
const enu = (sub, la, lo) => sky.skyBodyEnu(sub, la, lo).map(x => Math.round(x * 1e6) / 1e6).join();
ok(enu({ lat: 40, lng: -3.7 }, 40, -3.7) === "0,0,1", "under the body: at the zenith");
ok(enu({ lat: -40, lng: 176.3 }, 40, -3.7) === "0,0,-1", "at the antipode: the nadir");
ok(enu({ lat: 0, lng: 90 }, 0, 0) === "1,0,0", "a body 90 degrees east, on the equator: due east");
ok(enu({ lat: 90, lng: 0 }, 0, 0) === "0,1,0", "a body over the pole, seen from the equator: due north");

/* The state of the sky in each mode */
const sunAt = { lat: 0, lng: -3.7 }; /* 50 degrees up from (40, -3.7) */
const real = sky.skyState("real", sunAt, { lat: 0, lng: -3.7 }, 40, -3.7);
const day = sky.skyState("day", sunAt, { lat: 0, lng: -3.7 }, 40, -3.7);
const night = sky.skyState("night", sunAt, { lat: 0, lng: -3.7 }, 40, -3.7);
near(real.el, 50, 1e-6, "real: the elevation of the sun"); near(day.el, 45, 1e-6, "forced day: 45 degrees"); near(night.el, -30, 1e-6, "forced night: -30 degrees");
near(Math.atan2(day.sun[0], day.sun[1]), Math.atan2(real.sun[0], real.sun[1]), 1e-9, "forced, the sun keeps its azimuth");
ok(night.palette.stars === 1 && night.palette.clouds === 0 && day.palette.stars === 0 && day.palette.clouds === 1, "night: stars and no clouds; day: clouds and no stars");
near(real.moonLit, 0, 1e-9, "moon on the sun: new");
near(sky.skyState("real", sunAt, { lat: 0, lng: 176.3 }, 40, -3.7).moonLit, 1, 1e-9, "moon opposite the sun: full");
near(sky.skyState("real", sunAt, { lat: 0, lng: 86.3 }, 40, -3.7).moonLit, 0.5, 1e-9, "a quarter: half lit");
near(sky.skyState("night", sunAt, { lat: 0, lng: 176.3 }, 40, -3.7).moonLit, 1, 1e-9, "the phase is the real one even with a forced night");

/* The palette: continuous, stars only in the dark, a warm horizon at sunset */
let prev = null;
for (let el = 60; el >= -40; el -= 2) {
  const p = sky.skyPalette(el);
  if (prev) {
    ok(p.stars >= prev.stars - 1e-9 && p.clouds <= prev.clouds + 1e-9, `stars only appear and clouds only fade as the sun goes down (${el})`);
    /* Twilight is fast (the horizon goes from orange to dusk in four degrees) but the mix is linear: no jump */
    ok(p.horizon.every((c, i) => Math.abs(c - prev.horizon[i]) < 0.25) && p.zenith.every((c, i) => Math.abs(c - prev.zenith[i]) < 0.12), `no jump in the colours (${el})`);
  }
  prev = p;
}
const dusk = sky.skyPalette(0);
ok(dusk.horizon[0] > dusk.horizon[2] + 0.2, "at sunset the horizon is orange: " + dusk.horizon);
ok(sky.skyPalette(45).horizon[2] > sky.skyPalette(45).horizon[0], "by day it is bluish");
ok(sky.skyPalette(-30).zenith.every(c => c < 0.03), "at night the zenith is nearly black");
ok(dusk.stars > 0 && dusk.stars < 1 || sky.skyPalette(-10).stars > 0 && sky.skyPalette(-10).stars < 1, "the stars come out gradually in the twilight");

/* The camera: orthonormal, looking where the bearing and the pitch say */
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
for (const [b, p] of [[0, 90], [37, 80], [200, 60], [315, 85], [10, 0]]) {
  const c = sky.skyCameraBasis(b, p);
  near(dot3(c.fwd, c.fwd), 1, 1e-9, `forward is a unit vector (${b}, ${p})`);
  near(dot3(c.fwd, c.right), 0, 1e-9, `forward ⟂ right (${b}, ${p})`);
  near(dot3(c.fwd, c.up), 0, 1e-9, `forward ⟂ up (${b}, ${p})`);
  near(dot3(c.right, c.up), 0, 1e-9, `right ⟂ up (${b}, ${p})`);
  near(dot3(c.up, c.up), 1, 1e-9, "up is a unit vector");
}
ok(sky.skyCameraBasis(0, 90).fwd.map(x => Math.round(x * 1e6) / 1e6).join() === "0,1,0", "bearing 0, pitch 90: looking north at the horizon");
ok(sky.skyCameraBasis(90, 90).fwd.map(x => Math.round(x * 1e6) / 1e6).join() === "1,0,0", "bearing 90: east");
ok(sky.skyCameraBasis(30, 0).fwd.map(x => Math.round(x * 1e6) / 1e6).join() === "0,0,-1", "pitch 0: straight down");
const cam = sky.skyCameraBasis(20, 80), tanH = Math.tan(36.87 * deg / 2);
same(sky.skyProject(cam.fwd, cam, tanH, 1.6).map(x => Math.round(x * 1e9) / 1e9), [0, 0], "the view axis is the centre of the screen");
ok(sky.skyProject(cam.fwd.map(x => -x), cam, tanH, 1.6) === null, "what is behind the camera is not projected");
const edge = cam.fwd.map((x, i) => x * Math.cos(36.87 * deg / 2) + cam.up[i] * Math.sin(36.87 * deg / 2));
near(sky.skyProject(edge, cam, tanH, 1.6)[1], 1, 1e-9, "half the field of view above the axis is the top edge");
near(sky.skyHorizonY(90, 36.87), 0.5, 1e-9, "pitch 90: the horizon is at the middle");
near(sky.skyHorizonY(80, 36.87), 0.2355, 0.001, "pitch 80: a fifth of the screen from the top");
ok(sky.skyHorizonY(60, 36.87) < 0, "the default pitch of 60 does not show the sky at all");
/* Looking up (72-view3d.js): the shifted, wider lens takes the horizon down and leaves some ground */
const up1 = sky.skyLensShift({ top: 608, bottom: 0 }, 800);
near(up1, -0.76, 1e-9, "top padding takes the view axis down the screen");
near(sky.skyHorizonY(84, 55, up1), 0.78, 0.005, "looking up all the way: the horizon at 78 % of the height");
const cam84 = sky.skyCameraBasis(20, 84), tan55 = Math.tan(55 * deg / 2);
const at36 = [Math.sin(20 * deg) * Math.cos(36 * deg), Math.cos(20 * deg) * Math.cos(36 * deg), Math.sin(36 * deg)];
ok(sky.skyProject(at36, cam84, tan55, 1.6, up1)[1] < 1, "…and a star 36 degrees up is on the screen");
near(sky.skyProject(cam84.fwd, cam84, tan55, 1.6, up1)[1], up1, 1e-9, "the view axis is where the shift says");
/* A star on the horizon, in the direction the camera faces, lands on the horizon line */
const onHorizon = sky.skyProject([cam.fwd[0], cam.fwd[1], 0].map((x, i, a) => x / Math.hypot(a[0], a[1])), cam, tanH, 1.6);
near((1 - onHorizon[1]) / 2, sky.skyHorizonY(80, 36.87), 1e-9, "the horizon line on the screen is where skyHorizonY says");

/* Names, designations and constellations of the stars, and the lines of the constellations */
const SC = sky.SKY_CONSTELLATIONS, infos = sky.SKY_STARS.info.map(sky.skyParseInfo);
ok(infos.length === sky.SKY_STARS.count, "one info per star: " + infos.length);
same(infos[0], { proper: "Sirius", designation: "α CMa", con: "CMa" }, "the first star is Sirius, α Canis Majoris");
const betel = infos.findIndex(i => i.proper === "Betelgeuse");
ok(betel >= 0 && infos[betel].designation === "α Ori" && infos[betel].con === "Ori", "Betelgeuse: α Ori, in Orion");
ok(infos.filter(i => i.proper).length > 350, "hundreds of stars have a proper name: " + infos.filter(i => i.proper).length);
ok(infos.every(i => i.designation && SC[i.con]), "every star has a designation and lies in a constellation that exists");
const conOf = d => (infos.find(i => i.designation === d) || {}).con;
ok(conOf("HR 3579") === "Lyn", "the old 10 UMa lies in the Lynx today: the limits decide, not the lists: " + conOf("HR 3579"));
ok(conOf("α UMi") === "UMi" && conOf("δ Oct") === "Oct", "the two polar constellations are found too");
ok(infos.filter(i => i.designation.startsWith("HR ")).every(i => !/[α-ω]/.test(i.designation)), "HR is only the fallback");
ok(Object.keys(SC).length === 88, "the 88 constellations: " + Object.keys(SC).length);
ok(Object.values(SC).every(c => c.es && c.en && c.lines.length && c.lines.every(l => l.length >= 2 && l.every(([ra, dec]) => ra >= 0 && ra < 360 && dec >= -90 && dec <= 90))),
  "each one has its names in both languages and lines with sound coordinates");
ok(SC.Ori.es === "Orión" && SC.Ori.en === "Orion" && SC.UMa.es === "Osa Mayor" && !/[\u2000-\u200a]/.test(SC.CMa.es), "names, with ordinary spaces");
/* The lines meet the stars: Betelgeuse is a vertex of Orion's figure */
const bRa = cat.ra[betel] / deg, bDec = cat.dec[betel] / deg;
ok(SC.Ori.lines.some(l => l.some(([ra, dec]) => Math.hypot((ra - bRa) * Math.cos(bDec * deg), dec - bDec) < 0.1)), "Betelgeuse is on a line of Orion");
/* Which stars light the figure of their constellation */
const lights = d => { const i = infos.findIndex(x => x.designation === d); return sky.skyLightsFigure(cat.ra[i], cat.dec[i], infos[i].con, SC); };
ok(lights("α Ori") && lights("α CMa"), "a star of the figure lights it");
ok(lights("β Tau"), "Elnath, shared with the figure of Auriga, lights its own: Taurus");
ok(!lights("υ Leo") && !lights("66 Aur"), "a star far from its figure and nearer to another one lights nothing");
const off = d => { const i = infos.findIndex(x => x.designation === d); return sky.skyFigureDistance(cat.ra[i], cat.dec[i], SC[infos[i].con].lines); };
ok(off("α Ori") < 0.05 && off("β Tau") < 0.05, "a star that the figure joins is at no distance from it");
ok(infos.some(x => x.designation === "HR 1205" && x.con === "Cam") && lights("HR 1205") && off("HR 1205") > 1, "HR 1205 is of the Giraffe, lights it and is off its lines: " + off("HR 1205").toFixed(2) + "°");
ok(!sky.skyLightsFigure(0, 0, "", SC), "nor does a star without a constellation");
const wrong = infos.filter((x, i) => {
  const own = SC[x.con].lines.some(l => l.some(([ra, dec]) => Math.hypot((((ra - cat.ra[i] / deg + 540) % 360) - 180) * Math.cos(cat.dec[i]), dec - cat.dec[i] / deg) < 0.05));
  return own && !sky.skyLightsFigure(cat.ra[i], cat.dec[i], x.con, SC);
});
ok(wrong.length === 0, "every star that is a vertex of its own figure lights it: " + wrong.map(x => x.designation));
const segs = SC.Ori.lines.reduce((n, l) => n + l.length - 1, 0);
const vecs = sky.skyConstellationVectors(SC.Ori.lines, 40, -3.7, date);
ok(vecs.length === segs * 2 * 3, "two directions per segment: " + vecs.length);
ok(Array.from({ length: vecs.length / 3 }, (_, i) => Math.hypot(vecs[i * 3], vecs[i * 3 + 1], vecs[i * 3 + 2])).every(n => Math.abs(n - 1) < 1e-5), "all unit vectors");

/* The star under a pixel */
const pc = sky.skyCameraBasis(20, 80), pw = 800, ph = 400, ptan = Math.tan(36.87 * deg / 2);
const dirAt = (basis, a) => basis.fwd.map((x, i) => x * Math.cos(a * deg) + basis.up[i] * Math.sin(a * deg)); /* a degrees above the view axis */
const star1 = Float32Array.from(dirAt(pc, 15)); /* 5 degrees above the horizon at pitch 80 */
const pixel = sky.skyProject(Array.from(star1), pc, ptan, pw / ph), px = (pixel[0] + 1) / 2 * pw, py = (1 - pixel[1]) / 2 * ph;
ok(star1[2] > 0.05 && py > 0 && py < ph, "the test star is above the horizon and on the screen");
ok(sky.skyPickStar(star1, 1, pc, ptan, pw / ph, pw, ph, px, py, 12) === 0, "the pointer on it picks it");
ok(sky.skyPickStar(star1, 1, pc, ptan, pw / ph, pw, ph, px + 8, py - 6, 12) === 0, "…and 10 pixels away still");
ok(sky.skyPickStar(star1, 1, pc, ptan, pw / ph, pw, ph, px + 13, py, 12) === -1, "…but not 13 away");
const low = Float32Array.from(dirAt(pc, 5)); /* below the horizon */
const lowPx = sky.skyProject(Array.from(low), pc, ptan, pw / ph);
ok(low[2] < 0.05 && sky.skyPickStar(low, 1, pc, ptan, pw / ph, pw, ph, (lowPx[0] + 1) / 2 * pw, (1 - lowPx[1]) / 2 * ph, 12) === -1, "a star under the horizon is not offered");
ok(sky.skyPickStar(Float32Array.from(star1.map(x => -x)), 1, pc, ptan, pw / ph, pw, ph, px, py, 12) === -1, "nor one behind the camera");
const pair = Float32Array.from([...dirAt(pc, 15), ...dirAt(pc, 15.4)]);
ok(sky.skyPickStar(pair, 2, pc, ptan, pw / ph, pw, ph, px, py - 8, 12) === 1, "of two, the nearer to the pointer");

const shifted = sky.skyProject(Array.from(star1), pc, ptan, pw / ph, -0.5);
ok(sky.skyPickStar(star1, 1, pc, ptan, pw / ph, pw, ph, (shifted[0] + 1) / 2 * pw, (1 - shifted[1]) / 2 * ph, 12, -0.5) === 0, "with the lens shifted the star is picked where it is drawn");

/* Colour and size of a star */
ok(sky.skyStarColor(-0.3)[2] > sky.skyStarColor(-0.3)[0] && sky.skyStarColor(1.6)[0] > sky.skyStarColor(1.6)[2], "hot stars are bluish, cool ones orange");
ok(sky.skyStarLook(-1.4).size > sky.skyStarLook(3).size && sky.skyStarLook(3).size > sky.skyStarLook(5.2).size, "the brighter, the bigger");
ok(sky.skyStarLook(-1.4).brightness === 1 && sky.skyStarLook(3).brightness < 0.85 && sky.skyStarLook(5.2).brightness >= 0.5
  && sky.skyStarLook(5.2).brightness < sky.skyStarLook(3).brightness, "the fainter, the dimmer, with a floor that keeps it visible");

/* ---------- 7. The terrain: IGN model by zoom, Terrarium encoding, filling (77-view3d-dem.js, the pure part) ---------- */
const dem = new Function(between("/* dem:pure begin */", "/* dem:pure end */")
  + "\nreturn { view3dDemModel, demPixelMeters, demEncode, demDecode, demGridHeights, demFill, demHasZeros, demToRgba, demFromRgba, demParseUrl, demCacheSet };")();

/* At 40 N a zoom-N pixel is 156543 * cos(40) / 2^N m: 457 (z8), 228 (z9), 114 (z10), 57 (z11), 29 (z12), 14 (z13) */
near(dem.demPixelMeters(12, 40), 29.3, 0.3, "ground size of a pixel at z12, 40 N");
ok(dem.view3dDemModel(9, 40, "ign-mdt05") === "ign-mdt200", "z9 (228 m a pixel): the MDT200");
ok(dem.view3dDemModel(10, 40, "ign-mdt05") === "ign-mdt25", "z10 (114 m): the MDT25, the 200 m cells would blur it");
ok(dem.view3dDemModel(12, 40, "ign-mdt05") === "ign-mdt25", "z12 (29 m): the MDT25");
ok(dem.view3dDemModel(13, 40, "ign-mdt05") === "ign-mdt05", "z13 (14.6 m): the MDT05, a 25 m cell is coarser than the pixel");
ok(dem.view3dDemModel(14, 40, "ign-mdt05") === "ign-mdt05", "z14 (7 m): the MDT05");
ok(dem.view3dDemModel(14, 40, "ign-mdt25") === "ign-mdt25", "the chosen MDT is the finest allowed (MDT25)");
ok(dem.view3dDemModel(14, 40, "ign-mdt200") === "ign-mdt200" && dem.view3dDemModel(11, 40, "ign-mdt200") === "ign-mdt200", "even the MDT200 alone serves any zoom");
ok(dem.view3dDemModel(12, 40, null) === null, "«Ninguna»: AWS");
ok(dem.view3dDemModel(12, 40, "copernicus-glo30") === null && dem.view3dDemModel(12, 40, "ign-mds") === null, "a source that is not an IGN MDT: AWS");
ok(dem.view3dDemModel(8, 40, "ign-mdt05") === null && dem.view3dDemModel(3, 40, "ign-mdt05") === null, "too far out (hundreds of km per tile): AWS");
ok(dem.view3dDemModel(12, 28, "ign-mdt05") === "ign-mdt25" && dem.view3dDemModel(12, 60, "ign-mdt05") === "ign-mdt05", "latitude counts: at 60 N a z12 pixel is 19 m, so the MDT05 (the MDT25 at 28 N, 34 m)");

/* Terrarium: h = R*256 + G + B/256 - 32768 */
for (const h of [0, -1.5, 0.004, 1000, 2428.37, 8848.86, -430.25, 12000]) {
  const [r, g, b] = dem.demEncode(h);
  ok(r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255, "bytes in range for " + h);
  near(dem.demDecode(r, g, b), h, 1 / 256 + 1e-9, "round trip of " + h);
}
ok(dem.demEncode(-40000).every(v => v === 0), "below the range clamps to the lowest value");
ok(dem.demEncode(1e6)[0] === 255, "above the range clamps to the highest");
ok(dem.demEncode(0).join() === "128,0,0", "sea level is 128,0,0 as in the AWS tiles");

/* A grid as the WCS client returns it: rows north to south, `null` = no data */
const box = { x0: 0, y0: 0, x1: 4, y1: 4 }; /* a 4 x 4 m tile, drawn at 4 x 4 pixels */
const grid = { cols: 4, rows: 4, cellX: 1, cellY: 1, xll: 0, yll: 0,
  values: [[10, 11, 12, 13], [20, 21, 22, 23], [30, 31, null, 33], [40, 41, 42, 43]] };
let hs = dem.demGridHeights(grid, box, 4);
ok(hs[0] === 10 && hs[3] === 13 && hs[4] === 20 && hs[15] === 43, "row 0 is the north edge: " + Array.from(hs).join());
ok(Number.isNaN(hs[10]), "a null cell is unknown (NaN)");
hs = dem.demGridHeights(grid, box, 2); /* a coarser tile samples the centre of each pixel: (1,1),(3,1),(1,3),(3,3) */
ok(hs.length === 4 && Array.from(hs).join() === "21,23,41,43", "a smaller tile samples the cell under each pixel centre (a centre on a cell corner takes the cell to its south-east): " + Array.from(hs));
const wider = dem.demGridHeights({ ...grid, xll: 2 }, box, 4); /* the grid starts half way through the tile */
ok(Number.isNaN(wider[0]) && wider[2] === 10, "what the grid does not cover stays unknown");
ok(dem.demGridHeights(null, box, 4).every(Number.isNaN) && dem.demGridHeights({ ...grid, cellX: 0 }, box, 4).every(Number.isNaN), "no grid or a bad one: all unknown");

/* Filling what the IGN does not know with the AWS tile */
const ign = Float32Array.from([100, 0, 0, NaN, 0]);
const aws = Float32Array.from([90, 500, 0.5, 700, NaN]);
ok(dem.demHasZeros(ign) && !dem.demHasZeros(Float32Array.from([1, 2])), "it knows when there is something to fill");
const filled = dem.demFill(ign, aws);
ok(ign[0] === 100, "a real IGN height is never touched");
ok(ign[1] === 500, "a zero where AWS says land takes its height");
ok(ign[2] === 0, "a zero where AWS says sea (<= 1 m) stays at sea level");
ok(ign[3] === 700, "an unknown cell takes the AWS height");
ok(ign[4] === 0 && filled === 2, "no AWS value: zero; counted " + filled);
const lone = Float32Array.from([5, NaN, 0]);
dem.demFill(lone, null);
ok(lone[0] === 5 && lone[1] === 0 && lone[2] === 0, "without an AWS tile unknowns become 0 and the rest stays");

/* Heights <-> the RGBA bytes of a tile */
const back = dem.demFromRgba(dem.demToRgba(Float32Array.from([0, 1234.5, -20, NaN])));
ok(Math.abs(back[1] - 1234.5) < 0.01 && Math.abs(back[2] + 20) < 0.01 && back[3] === 0 && dem.demToRgba(Float32Array.from([1]))[3] === 255, "RGBA round trip, opaque, NaN as 0");

/* The URL MapLibre asks for and the cache */
ok(JSON.stringify(dem.demParseUrl("kitedem://12/2002/1538")) === '{"z":12,"x":2002,"y":1538}', "tile address parsed");
ok(dem.demParseUrl("https://x/1/2/3") === null && dem.demParseUrl("kitedem://a/b/c") === null, "anything else is refused");
const cache = new Map();
for (let i = 0; i < 5; i++) dem.demCacheSet(cache, "k" + i, i, 3);
ok(cache.size === 3 && !cache.has("k0") && cache.has("k4"), "the cache keeps the most recent ones");
dem.demCacheSet(cache, "k2", 9, 3);
dem.demCacheSet(cache, "k5", 5, 3);
ok(cache.has("k2") && !cache.has("k3"), "using a tile again keeps it young");

if (failed) { console.error(`${failed} comprobación(es) fallidas`); process.exit(1); }
console.log("VIEW 3D TESTS OK");
