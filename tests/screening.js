/* PREDICT screening files (73-screening.js): the pure core of the single-radar
   coverage. The reference values are the ones BERTA computed on the same file
   (docs/screening-predict/sesolles-golden.json): the parser, the radii and
   positions, the covered intervals at seven flight levels, the minimum visible
   altitude, the cone and the rings.                                        */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { between } = require("./_extract");

let failed = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL: " + m); failed++; } };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b} (±${tol})`);

const src = between("/* ===== PREDICT screening files", "/* ===== end of PREDICT screening files");
const S = new Function("METERS_PER_FOOT", src + `
return { SCR_MAX_BYTES, SCR_MAX_AZIMUTHS, SCR_MAX_NODES, parseScreening, scrPrepare, scrRadius, scrMaxAngle,
  scrCross, scrIntervals, scrConeRadius, scrCoverage, scrMinAltitude, scrLevelMetres, scrDirect, scrInverse,
  scrMergeIntervals, scrRings, scrRingsLatLng, scrElevationAngle, scrHorizon, scrRadialProfile, scrAzimuthIndex };`)(0.3048);

const golden = require("../docs/screening-predict/sesolles-golden.json");
const text = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "fixtures", "sesolles_EGM96_k.scr.gz"))).toString("latin1");

/* ---------- 1. Parser ---------- */
let t0 = performance.now();
const parsed = S.parseScreening(text);
const parseMs = performance.now() - t0;
const gh = golden.header;
ok(parsed.site === gh.site && parsed.lat === gh.latitude && parsed.lon === gh.longitude, "header: site and position");
ok(parsed.k === gh.k && parsed.tower === gh.towerHeight && parsed.terrain === gh.terrainHeight && parsed.rangeNM === gh.rangeNM, "header: k, tower, terrain, range");
ok(parsed.count === gh.azimuths && parsed.c.length === gh.nodes, `720 azimuths and 342,917 nodes (${parsed.count}, ${parsed.c.length})`);
ok(parsed.k !== undefined && parsed.k > 1.33 && parsed.k < 1.34, "k read from its own record, not from «CentralAngle k_factor»");
ok(parsed.warnings.length === 0, "no warnings on the real file");
ok(S.parseScreening(text.replace(/\n/g, "\r\n")).c.length === gh.nodes, "CRLF line ends");

/* A small valid screening to break one thing at a time */
const HEAD = ["Site TEST_SITE", "Version 2", "Longitude 2.5", "Latitude 41.5", "CentralAngle k_factor",
  "HeightReference EGM96", "k_factor 1.333333", "TowerHeight 20.0", "Range 100.0", "TerrainHeight 500.0"];
const block = (j, nodes) => [`AZIMUTH ${j}`, String(nodes.length), ...nodes.map(([c, h]) => ` ( ${c} | ${h} )`)];
const NODES = [[0.0001, 480], [0.0002, 520], [0.0003, 40000]];
const mk = ({ head = HEAD, count = 2, blocks, tail = [] } = {}) =>
  [...head, String(count), ...(blocks || Array.from({ length: count }, (_, j) => block(j, NODES)).flat()), ...tail].join("\n");
const rejects = (txt, re, m) => {
  try { S.parseScreening(txt); ok(false, m + ": not rejected"); }
  catch (e) { ok(re.test(e.message), `${m}: «${e.message}»`); }
};
const withHead = (i, rec) => HEAD.map((r, k) => (k === i ? rec : r));

ok(S.parseScreening(mk()).count === 2, "the small valid screening parses");
rejects(mk({ head: withHead(1, "Version 1") }), /Línea 2: .*versión 2/, "version 1");
rejects(mk({ head: withHead(4, "CentralAngle 1") }), /Línea 5: .*k_factor/, "CentralAngle 1");
rejects(mk({ head: withHead(5, "HeightReference WGS84") }), /Línea 6: .*EGM96/, "HeightReference WGS84");
ok(S.parseScreening(mk({ head: withHead(5, "HeightReference egm96") })).count === 2, "EGM96 in any case");
rejects(mk({ head: HEAD.filter(r => !r.startsWith("Range")) }), /Línea 9: .*Range/, "a missing key");
rejects(mk({ head: withHead(2, "Longitude abc") }), /Línea 3: .*Longitude/, "a non-numeric header value");
rejects(mk({ head: withHead(3, "Latitude 91") }), /Línea 4: .*fuera de rango/, "a latitude out of range");
rejects(mk({ head: withHead(6, "k_factor 0") }), /Línea 7: .*fuera de rango/, "k = 0");
rejects(mk({ count: 0, blocks: [] }), /Línea 11: .*azimuts/, "a count of 0");
rejects(mk({ blocks: [...block(1, NODES), ...block(0, NODES)] }), /Línea 12: .*AZIMUTH 0/, "a block out of order");
rejects(mk({ blocks: [...block(0, NODES), ...block(1, NODES).map((l, i) => (i === 3 ? " ( 0.0002 | abc )" : l))] }), /Línea 20: .*nodo/, "a non-numeric node");
rejects(mk({ blocks: [...block(0, NODES), ...block(1, [[0.0003, 480], [0.0002, 520]])] }), /Línea 20: .*decrecer/, "decreasing angles");
rejects(mk({ blocks: [...block(0, NODES), ...block(1, [[2, 480]])] }), /Línea 19: .*ángulo central/, "an angle past π/2");
rejects(mk({ blocks: [...block(0, NODES), ...block(1, [[0.0001, 480000]])] }), /Línea 19: .*altura/, "an altitude out of range");
ok(S.parseScreening(mk({ blocks: [...block(0, NODES), ...block(1, [[0.0001, 480], [0.0002, 520], [0.0002, 32000]])] })).c.length === 6, "equal angles are allowed (the wall)");
rejects(mk({ blocks: [...block(0, NODES), ...block(1, NODES).slice(0, 4)] }), /acaba a mitad del azimut 1/, "a truncated file");
rejects(mk({ blocks: block(0, NODES) }), /acaba antes del azimut 1/, "a missing block");
rejects(mk({ tail: ["AZIMUTH 2"] }), /Línea 22: .*de más/, "records after the last block");
rejects(mk({ blocks: [...block(0, NODES), "AZIMUTH 1", "0"] }), /Línea 18: .*nodos/, "a block with no nodes");
rejects(mk({ count: S.SCR_MAX_AZIMUTHS + 1, blocks: [] }), /azimuts/, "azimuth cap");
rejects(mk({ blocks: ["AZIMUTH 0", String(S.SCR_MAX_NODES + 1)] }), /demasiados nodos/, "node cap");
rejects("x".repeat(S.SCR_MAX_BYTES + 1), /demasiado grande/, "size cap");
rejects("", /vacío/, "an empty file");
ok(S.parseScreening(mk({ head: withHead(8, "Range 0.0") })).warnings.length === 1, "a range ≤ 0 warns and is not rejected");

/* ---------- 2. Radii and positions ---------- */
const M = S.scrPrepare(parsed);
const phi = parsed.lat * Math.PI / 180;
for (const r of golden.radius) near(S.scrRadius(phi, r.azimuthDeg * Math.PI / 180, parsed.k), r.kRdir, 1e-6, `k·Rdir at ${r.azimuthDeg}°`);
for (const v of golden.vincenty) {
  const [la, lo] = S.scrDirect(v.fromLat ?? parsed.lat, v.fromLon ?? parsed.lon, v.azimuthDeg, v.distanceM);
  near(la, v.lat, 1e-9, `Vincenty lat az ${v.azimuthDeg} d ${v.distanceM}`);
  near(lo, v.lon, 1e-9, `Vincenty lon az ${v.azimuthDeg} d ${v.distanceM}`);
}
near(S.scrDirect(0, 0, 90, 111319.4908)[1], 1, 1e-7, "111,319.4908 m east of (0, 0) is 1° of longitude");
near(S.scrDirect(0, 0, 0, 110574.3886)[0], 1, 1e-7, "110,574.3886 m north of (0, 0) is 1° of latitude");
for (const [az, d] of [[0, 84850], [45, 170018], [90, 255505], [200, 120000], [315, 462737]]) {
  const [la, lo] = S.scrDirect(parsed.lat, parsed.lon, az, d), inv = S.scrInverse(parsed.lat, parsed.lon, la, lo);
  near(inv.d, d, 1e-4, `inverse distance az ${az}`);
  near(((inv.az - az + 540) % 360) - 180, 0, 1e-9, `inverse azimuth az ${az}`);
}
ok(S.scrInverse(10, 20, 10, 20).d === 0, "the inverse of a point to itself");
ok(S.scrInverse(0, 0, 0.5, 179.9) === null || S.scrInverse(0, 0, 0.5, 179.9).d > 1.9e7, "nearly antipodal points do not loop forever");

/* ---------- 3. Intervals ---------- */
const hA = golden.radarAltitudeM;
near(M.hA, hA, 1e-9, "antenna altitude");
const lenOf = list => list.reduce((s, [a, b]) => s + (b - a), 0);
let covMs = 0;
for (const lv of golden.intervals) {
  const H = S.scrLevelMetres(lv.fl);
  near(H, lv.altitudeM, 1e-9, `FL${lv.fl} in metres`);
  t0 = performance.now();
  const cov = S.scrCoverage(M, H);
  covMs = Math.max(covMs, performance.now() - t0);
  [0, 180, 360, 540].forEach((j, i) => near(S.scrMaxAngle(M.R[j], M.hA, H, M.rangeM), lv.alphaMaxRad[i], 1e-12, `αmax FL${lv.fl} az ${j}`));
  let bad = 0, firstBad = "";
  for (let j = 0; j < 720; j++) {
    const g = lv.byAzimuth[j] || [], c = cov[j];
    if (lv.fl <= 10) {
      /* sea nodes sit exactly on the circle: sin/cos may differ in the last bit between PHP and V8 and a node
         flips side; same answer for the user, different split, so the covered LENGTH is what is compared */
      if (Math.abs(lenOf(g) - lenOf(c)) > 1) { bad++; firstBad = firstBad || `az ${j}: ${lenOf(g)} vs ${lenOf(c)}`; }
    } else if (g.length !== c.length || g.some((p, i) => Math.abs(p[0] - c[i][0]) > 0.01 || Math.abs(p[1] - c[i][1]) > 0.01)) {
      bad++;
      firstBad = firstBad || `az ${j}: ${JSON.stringify(g)} vs ${JSON.stringify(c)}`;
    }
  }
  ok(bad === 0, `FL${lv.fl}: ${bad} azimuths differ from BERTA (first: ${firstBad})`);
}

/* a level out of range, and one with no coverage anywhere */
ok(S.scrCoverage(M, S.scrLevelMetres(400), { rangeM: 100 }).every(l => l.length === 0), "a level out of range has no intervals");
ok(S.scrRings(S.scrCoverage(M, S.scrLevelMetres(400), { rangeM: 100 })).length === 0, "and no rings");
/* a range override smaller than the header's: the wall closes the cut profile */
{
  const full = S.scrCoverage(M, S.scrLevelMetres(250)), cut = S.scrCoverage(M, S.scrLevelMetres(250), { rangeM: 100 * 1852 });
  let more = 0, within = true;
  for (let j = 0; j < 720; j++) {
    if (lenOf(cut[j]) > lenOf(full[j]) + 1) more++;
    if (cut[j].length && cut[j][cut[j].length - 1][1] > 100 * 1852 + 1) within = false;
  }
  ok(more === 0 && within, "a smaller range only removes coverage and never reaches past itself");
  ok(cut.some(l => l.length), "and still covers something");
}

/* ---------- 4. Minimum visible altitude ---------- */
for (const row of golden.minAltitude) {
  near(M.R[row.azimuthIndex], row.kRdir, 1e-6, `radius of azimuth ${row.azimuthIndex}`);
  for (const s of row.samples) {
    const v = S.scrMinAltitude(M, row.azimuthIndex, s.distanceM);
    if (s.minAltitudeM === null) ok(v === null, `V(${s.distanceM}) beyond the last node of azimuth ${row.azimuthIndex}`);
    else ok(v !== null && Math.abs(v - s.minAltitudeM) <= 1e-3, `V(${s.distanceM}) azimuth ${row.azimuthIndex}: ${v} vs ${s.minAltitudeM}`);
  }
}
ok(S.scrMinAltitude(M, 0, -5) === null, "a negative distance has no altitude");

/* ---------- 5. Cone ---------- */
near(S.scrConeRadius(hA, S.scrLevelMetres(golden.cone.fl), golden.cone.halfAngleDeg), golden.cone.radiusM, 1e-4, "cone radius FL100 at 45°");
ok(S.scrConeRadius(hA, S.scrLevelMetres(100), 0) === 0, "0° means no cone");
ok(S.scrConeRadius(hA, S.scrLevelMetres(10), 45) === 0, "never below the radar");
{
  const H = S.scrLevelMetres(250), plain = S.scrCoverage(M, H), coned = S.scrCoverage(M, H, { coneDeg: 45 });
  const r = S.scrConeRadius(hA, H, 45);
  ok(coned.every((l, j) => !l.length || l[0][0] >= r - 1e-9), "nothing covered inside the cone");
  ok(coned.every((l, j) => lenOf(l) <= lenOf(plain[j]) + 1e-6), "the cone only removes coverage");
  ok(coned.every((l, j) => l.every(([s, e]) => plain[j].some(([ps, pe]) => ps <= s + 1e-9 && e <= pe + 1e-9))), "what is left was covered");
}

/* ---------- 6. Rings ---------- */
const pip = (pt, rings) => {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [yi, xi] = ring[i], [yj, xj] = ring[j];
      if ((yi > pt[0]) !== (yj > pt[0]) && pt[1] < (xj - xi) * (pt[0] - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
};
for (const fl of [50, 150, 250]) {
  const H = S.scrLevelMetres(fl), cov = S.scrCoverage(M, H);
  t0 = performance.now();
  const rings = S.scrRingsLatLng(S.scrRings(cov), M);
  const ringMs = performance.now() - t0;
  ok(rings.length > 0, `FL${fl}: has rings`);
  let inside = 0, outside = 0, wrongIn = 0, wrongOut = 0;
  for (let j = 3; j < 720; j += 7) {
    const az = j * M.step, list = cov[j];
    for (const [s, e] of list) {
      if (e - s < 400) continue;
      inside++;
      if (!pip(S.scrDirect(M.lat, M.lon, az, (s + e) / 2), rings)) wrongIn++;
      for (const d of [s - 150, e + 150]) {
        if (d <= 0 || list.some(([a, b]) => a - 150 <= d && d <= b + 150)) continue;
        outside++;
        if (pip(S.scrDirect(M.lat, M.lon, az, d), rings)) wrongOut++;
      }
    }
  }
  ok(inside > 0 && wrongIn === 0, `FL${fl}: ${wrongIn} of ${inside} interval middles fall outside the rings`);
  ok(wrongOut === 0, `FL${fl}: ${wrongOut} of ${outside} points just beyond an end fall inside the rings`);
  if (fl === 150) console.log(`  FL150: ${rings.length} rings, ${rings.reduce((n, r) => n + r.length, 0)} vertices, ${ringMs.toFixed(0)} ms`);
}
{
  /* the shapes the builder has to get right by construction */
  const mkM = { lat: 41.5, lon: 2.5, step: 45 };
  const star = Array.from({ length: 8 }, () => [[0, 20000]]);
  const s = S.scrRingsLatLng(S.scrRings(star), mkM);
  ok(s.length === 1, `a star is one ring (${s.length})`);
  const ann = S.scrRingsLatLng(S.scrRings(Array.from({ length: 8 }, () => [[10000, 20000]])), mkM);
  ok(ann.length === 2, `an annulus is an outer ring and a hole (${ann.length})`);
  ok(!pip([41.5, 2.5], ann) && pip(S.scrDirect(41.5, 2.5, 0, 15000), ann), "and the even-odd rule leaves the hole empty");
  const two = S.scrRingsLatLng(S.scrRings([[[0, 5000], [10000, 20000]], [[0, 5000]], [], [], [], [], [], []]), mkM);
  ok(two.length >= 1 && two.every(r => r.length >= 3), "uneven azimuths still close into rings");
  ok(S.scrRings([]).length === 0 && S.scrRings([[], [], []]).length === 0, "nothing covered, no rings");
  ok(JSON.stringify(S.scrMergeIntervals([[5, 9], [1, 3], [3, 4], [8, 12]])) === "[[1,4],[5,12]]", "intervals are sorted and merged where they touch");
  /* a long radial edge is subdivided: no two consecutive vertices of a ring more than 10 NM apart along it */
  const wide = S.scrRingsLatLng(S.scrRings([[[0, 100000]], [], [], [], [], [], [], []]), mkM);
  ok(wide[0].length > 6, `a 100 km radial edge gets intermediate vertices (${wide[0].length})`);
}

/* ---------- 6b. The two panels: horizon, radial profile, azimuth index ---------- */
{
  const dMax = 150 * 1852;
  /* the elevation of the lowest visible point, checked with the law of cosines in the triangle
     centre of the Earth – antenna – point (an independent route to the same number) */
  for (const [j, d] of [[0, 20000], [90, 60000], [301, 120000], [520, 30000], [719, 100000]]) {
    const alt = S.scrMinAltitude(M, j, d), e = S.scrElevationAngle(M, j, d);
    if (alt === null) { ok(e === null, `azimuth ${j}, ${d} m: no altitude, no elevation`); continue; }
    const R = M.R[j], c = d / R, r = R + alt, A = R + M.hA;
    const slant = Math.hypot(r * Math.sin(c), r * Math.cos(c) - A);
    const back = Math.sqrt(A * A + slant * slant + 2 * A * slant * Math.sin(e * Math.PI / 180)) - R;
    near(back, alt, 1e-3, `azimuth ${j}, ${d} m: the elevation gives back the altitude`);
  }
  ok(S.scrElevationAngle(M, 0, 1e9) === null && S.scrElevationAngle(M, 0, -1) === null, "no elevation beyond the profile or behind the radar");
  const hz = S.scrHorizon(M, 100000);
  ok(hz instanceof Float64Array && hz.length === M.count, `the horizon has one angle per azimuth (${hz.length})`);
  let same = true, finite = 0;
  for (let j = 0; j < M.count; j++) {
    const e = S.scrElevationAngle(M, j, 100000);
    if (e === null ? !Number.isNaN(hz[j]) : hz[j] !== e) same = false;
    if (Number.isFinite(hz[j])) finite++;
  }
  ok(same && finite > 0, `scrHorizon is scrElevationAngle for each azimuth, NaN where there is none (${finite} finite)`);
  ok(S.scrHorizon(M, 1e9).every(Number.isNaN), "beyond every profile, the whole horizon is NaN");
  /* the nearby ground rises above the antenna's horizon only by a few degrees */
  ok([...hz].filter(Number.isFinite).every(e => e > -5 && e < 5), "at 100 km the horizon is within ±5° of the antenna's horizontal");

  for (const j of [0, 180, 400]) {
    const P = S.scrRadialProfile(M, j);
    ok(P.d.length === P.h.length && P.d.length > 10, `azimuth ${j}: a curve with ${P.d.length} points`);
    near(P.d[0], 0, 1e-6, `azimuth ${j}: starts at the antenna`);
    near(P.h[0], M.hA, 1e-3, `azimuth ${j}: at the antenna's altitude`);
    let sorted = true, maxStep = 0;
    for (let i = 1; i < P.d.length; i++) { if (P.d[i] < P.d[i - 1] - 1e-6) sorted = false; maxStep = Math.max(maxStep, P.d[i] - P.d[i - 1]); }
    ok(sorted, `azimuth ${j}: the distance never decreases`);
    ok(maxStep <= 2000 * 1.01, `azimuth ${j}: pieces of at most 2 km (${maxStep.toFixed(0)} m)`);
    for (const i of [1, Math.floor(P.d.length / 3), Math.floor(P.d.length / 2)]) {
      const a = S.scrMinAltitude(M, j, P.d[i]);
      if (a !== null) near(a, P.h[i], 0.5, `azimuth ${j}: point ${i} lies on the minimum visible altitude`);
    }
  }
  const coarse = S.scrRadialProfile(M, 0, 1e9), fine = S.scrRadialProfile(M, 0, 500);
  ok(fine.d.length > coarse.d.length, `a smaller piece size gives more points (${coarse.d.length} → ${fine.d.length})`);

  /* the horizon asked at the range itself: a profile ends where the SLANT range is reached, a few
     hundred metres short of that ground distance, and every azimuth must still answer */
  const atRange = S.scrHorizon(M, M.rangeM);
  ok([...atRange].every(Number.isFinite), `at exactly the range all ${M.count} azimuths have a horizon (${[...atRange].filter(Number.isFinite).length})`);
  ok(S.scrHorizon(M, M.rangeM + 500).every(Number.isNaN), "but not past the range");
  ok(S.scrElevationAngle(M, 0, M.rangeM) !== null && Math.abs(S.scrElevationAngle(M, 0, M.rangeM) - S.scrElevationAngle(M, 0, M.rangeM - 300)) < 0.2, "and the end of the profile continues the curve (no jump)");
  ok(M.tower === 35 && Math.abs(M.terrain - 1661.2135) < 1e-3 && M.hA === M.tower + M.terrain, "the model keeps the tower and the terrain height for the attributes table");
  ok(S.scrAzimuthIndex(M, 0) === 0 && S.scrAzimuthIndex(M, 360) === 0 && S.scrAzimuthIndex(M, 359.9) === 0, "azimuth 0, 360 and 359.9 are the first block");
  ok(S.scrAzimuthIndex(M, -0.1) === 0 && S.scrAzimuthIndex(M, 720.2) === 0, "negative and past-one-turn angles wrap");
  ok(S.scrAzimuthIndex(M, 90) === M.count / 4 && S.scrAzimuthIndex(M, 180) === M.count / 2, "90° and 180° are a quarter and half of the blocks");
  ok(S.scrAzimuthIndex(M, 0.6) === 1, "0.6° is the nearest block (0.5°)");
}

/* ---------- 7. Speed ---------- */
ok(covMs < 500, `a level over the 720 azimuths takes ${covMs.toFixed(0)} ms (< 500)`);
console.log(`  parse ${parseMs.toFixed(0)} ms, slowest level ${covMs.toFixed(1)} ms`);

if (failed) { console.error(`\n${failed} fallo(s)`); process.exit(1); }
console.log("SCREENING TESTS OK");
