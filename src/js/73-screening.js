/* ===== PREDICT screening files (version 2): single-radar coverage =====
   The PURE core: parser, per-azimuth precomputation, the crossings of a
   flight level with the visibility profile, covered intervals, cone of
   silence, the ring builder and the WGS84 geodesics (Vincenty). No DOM, no
   Leaflet, nothing at load time: tests/screening.js extracts this range and
   runs it in Node against the reference values of docs/screening-predict/.

   A screening is NOT terrain: its nodes are PREDICT's minimum visible
   altitude profile per azimuth, already processed (shadows removed, sensor
   limits merged in). A target at ground distance d and altitude h is visible
   when h is at or above the profile at d, within range and outside the cone.
   The geometry is the one of PREDICT: a sphere per azimuth whose radius is
   k times the WGS84 directional radius of curvature, and WGS84 for positions.
   Never use destPoint/EARTH_R (51-geodesy.js) here: with a fixed sphere the
   edge moves by up to 0.8 km at 250 NM. See .claude/rules/ and
   docs/screening-predict/PLAN.md.                                         */

const SCR_A = 6378137;                 /* WGS84 semi-major axis (m)          */
const SCR_F = 1 / 298.257223563;       /* WGS84 flattening                   */
const SCR_E2 = SCR_F * (2 - SCR_F);
/* PREDICT closes every profile with a wall at this altitude above the sphere */
const SCR_WALL_TOP = 32714.4;
const SCR_WALL_LIMIT = 30000;          /* a profile ending below it gets a wall */
const SCR_MIN_INTERVAL = 0.01;         /* intervals shorter than 1 cm are noise */
const SCR_NM = 1852;
/* Caps for a hostile file (a real one: 7.4 MB, 720 azimuths, 342,917 nodes) */
const SCR_MAX_BYTES = 64 * 1024 * 1024;
const SCR_MAX_AZIMUTHS = 36000;
const SCR_MAX_NODES = 5000000;
const SCR_H_MIN = -1000, SCR_H_MAX = 100000;
const SCR_NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const SCR_NODE_RE = /^\(\s+(\S+)\s+\|\s+(\S+)\s+\)$/;
/* The ten keyed records of the header, in order; the count follows */
const SCR_HEADER_KEYS = ["Site", "Version", "Longitude", "Latitude", "CentralAngle",
  "HeightReference", "k_factor", "TowerHeight", "Range", "TerrainHeight"];

/* ---------- Parser ---------- */

/* A screening that is wrong as a whole is rejected as a whole: one wrong
   azimuth gives a coverage that looks right and is not (BERTA used to turn a
   bad node into (0, 0) without a word). The message carries the line of the
   file and what it says.                                                   */
function scrError(why, line, content) {
  if (line == null) return new Error(why);
  const shown = content.length > 60 ? content.slice(0, 60) + "…" : content;
  return new Error(tr("Línea {line}: {why} («{text}»)", { line, why, text: shown }));
}

function scrNumber(str) {
  if (!SCR_NUM_RE.test(str)) return NaN;
  const v = Number(str);
  return Number.isFinite(v) ? v : NaN;
}

/* The header, validated. `next()` gives the next non-empty record as { n, s } */
function scrParseHeader(next) {
  const h = {};
  for (const key of SCR_HEADER_KEYS) {
    const rec = next();
    if (!rec) throw scrError(tr("el archivo acaba antes de «{key}»", { key }));
    /* the key at the START of the record: «CentralAngle k_factor» also
       contains the word k_factor, and a loose search reads it as k */
    const m = rec.s.match(new RegExp("^" + key + "\\s+(.+)$"));
    if (!m) throw scrError(tr("se esperaba «{key}»", { key }), rec.n, rec.s);
    const val = m[1].trim();
    const num = () => {
      const v = scrNumber(val);
      if (Number.isNaN(v)) throw scrError(tr("«{key}» no es un número", { key }), rec.n, rec.s);
      return v;
    };
    const within = (v, lo, hi) => {
      if (v < lo || v > hi) throw scrError(tr("«{key}» fuera de rango", { key }), rec.n, rec.s);
      return v;
    };
    if (key === "Site") h.site = val;
    else if (key === "Version") {
      if (val !== "2") throw scrError(tr("solo se admite la versión 2 (la 1 no lleva posición)"), rec.n, rec.s);
    } else if (key === "Longitude") h.lon = within(num(), -180, 180);
    else if (key === "Latitude") h.lat = within(num(), -90, 90);
    else if (key === "CentralAngle") {
      if (val !== "k_factor") throw scrError(tr("solo se admite el ángulo central «k_factor»"), rec.n, rec.s);
    } else if (key === "HeightReference") {
      if (val.toUpperCase() !== "EGM96") throw scrError(tr("solo se admiten alturas EGM96 (nivel medio del mar)"), rec.n, rec.s);
    } else if (key === "k_factor") h.k = within(num(), 0.5, 10);
    else if (key === "TowerHeight") h.tower = within(num(), 0, 5000);
    else if (key === "Range") h.rangeNM = num();
    else if (key === "TerrainHeight") h.terrain = within(num(), -500, 10000);
  }
  return h;
}

/* A whole text into { site, lat, lon, k, tower, terrain, rangeNM, count, off,
   c, h, warnings }: `off` (count + 1) are the offsets of each azimuth's nodes
   in the flat arrays `c` (central angle, radians) and `h` (altitude, m).     */
function parseScreening(text) {
  if (typeof text !== "string" || !text) throw scrError(tr("el archivo está vacío"));
  if (text.length > SCR_MAX_BYTES) throw scrError(tr("el archivo es demasiado grande"));
  const lines = text.split("\n");
  let li = 0;
  const next = () => {
    while (li < lines.length) {
      const s = lines[li++].trim();
      if (s) return { n: li, s };
    }
    return null;
  };
  const head = scrParseHeader(next);
  const warnings = [];
  if (head.rangeNM <= 0) warnings.push(tr("el alcance de la cabecera no es positivo"));

  const rc = next();
  if (!rc) throw scrError(tr("el archivo acaba antes del número de azimuts"));
  const count = /^\d+$/.test(rc.s) ? Number(rc.s) : 0;
  if (!(count > 0) || count > SCR_MAX_AZIMUTHS) throw scrError(tr("número de azimuts no válido"), rc.n, rc.s);

  const off = new Int32Array(count + 1);
  const cs = [], hs = [];
  for (let j = 0; j < count; j++) {
    const hd = next();
    if (!hd) throw scrError(tr("el archivo acaba antes del azimut {j}", { j }));
    const hm = hd.s.match(/^AZIMUTH\s+(\d+)$/);
    if (!hm || Number(hm[1]) !== j) throw scrError(tr("se esperaba «AZIMUTH {j}»", { j }), hd.n, hd.s);
    const nr = next();
    if (!nr) throw scrError(tr("el archivo acaba antes de los nodos del azimut {j}", { j }));
    const n = /^\d+$/.test(nr.s) ? Number(nr.s) : 0;
    if (!(n > 0)) throw scrError(tr("número de nodos no válido"), nr.n, nr.s);
    if (cs.length + n > SCR_MAX_NODES) throw scrError(tr("demasiados nodos"), nr.n, nr.s);
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const rec = next();
      if (!rec) throw scrError(tr("el archivo acaba a mitad del azimut {j}", { j }));
      const m = rec.s.match(SCR_NODE_RE);
      const c = m ? scrNumber(m[1]) : NaN, h = m ? scrNumber(m[2]) : NaN;
      if (Number.isNaN(c) || Number.isNaN(h)) throw scrError(tr("nodo no válido"), rec.n, rec.s);
      if (c < 0 || c >= Math.PI / 2) throw scrError(tr("ángulo central fuera de rango"), rec.n, rec.s);
      if (c < prev) throw scrError(tr("los ángulos centrales de un azimut no pueden decrecer"), rec.n, rec.s);
      if (h < SCR_H_MIN || h > SCR_H_MAX) throw scrError(tr("altura fuera de rango"), rec.n, rec.s);
      prev = c;
      cs.push(c);
      hs.push(h);
    }
    off[j + 1] = cs.length;
  }
  const extra = next();
  if (extra) throw scrError(tr("registros de más tras el último azimut"), extra.n, extra.s);
  return { ...head, count, off, c: Float64Array.from(cs), h: Float64Array.from(hs), warnings };
}

/* ---------- Precomputation (once per radar, whatever the level) ---------- */

/* Radius of the sphere of one azimuth: k times Euler's directional radius of
   curvature of the WGS84 ellipsoid at the radar. It is used for EVERYTHING
   of that azimuth (radar point, nodes, flight level, range limit, wall and
   angles to ground distance).                                              */
function scrRadius(latRad, azRad, k) {
  const sl = Math.sin(latRad), w = 1 - SCR_E2 * sl * sl;
  const M = SCR_A * (1 - SCR_E2) / (w * Math.sqrt(w));
  const N = SCR_A / Math.sqrt(w);
  const s = Math.sin(azRad), c = Math.cos(azRad);
  return k / (c * c / M + s * s / N);
}

/* The minimum of x² + y² over the segment P1→P2: what lets a level skip the
   segments that cannot reach its circle.                                   */
function scrSegMin2(x1, y1, x2, y2, r21, r22) {
  const dx = x2 - x1, dy = y2 - y1, A = dx * dx + dy * dy;
  if (A === 0) return r21;
  const dot = x1 * dx + y1 * dy, t = -dot / A;
  return t > 0 && t < 1 ? Math.max(0, r21 - dot * dot / A) : Math.min(r21, r22);
}

/* Parsed screening → the model the levels are computed on. Per azimuth the
   radar (c = 0, h = antenna altitude) is inserted as the FIRST point: the
   segment to the first node is the minimum elevation ray. Per point: x, y in
   the azimuth's plane (origin at the centre of its sphere, y through the
   radar), c, r2 = x² + y²; per segment, min2.                              */
function scrPrepare(s) {
  const N = s.count, step = 360 / N, hA = s.tower + s.terrain;
  const total = s.c.length + N;
  const pOff = new Int32Array(N + 1), R = new Float64Array(N);
  const x = new Float64Array(total), y = new Float64Array(total);
  const c = new Float64Array(total), r2 = new Float64Array(total), min2 = new Float64Array(total);
  const phi = s.lat * Math.PI / 180;
  let p = 0;
  for (let j = 0; j < N; j++) {
    const Rj = R[j] = scrRadius(phi, j * step * Math.PI / 180, s.k);
    pOff[j] = p;
    y[p] = Rj + hA;
    r2[p] = y[p] * y[p];
    p++;
    for (let i = s.off[j]; i < s.off[j + 1]; i++, p++) {
      const rr = Rj + s.h[i];
      c[p] = s.c[i];
      x[p] = rr * Math.sin(c[p]);
      y[p] = rr * Math.cos(c[p]);
      r2[p] = x[p] * x[p] + y[p] * y[p];
    }
    for (let q = pOff[j]; q < p - 1; q++) min2[q] = scrSegMin2(x[q], y[q], x[q + 1], y[q + 1], r2[q], r2[q + 1]);
    min2[p - 1] = r2[p - 1];
  }
  pOff[N] = p;
  return { site: s.site, lat: s.lat, lon: s.lon, k: s.k, hA, tower: s.tower, terrain: s.terrain, rangeM: s.rangeNM * SCR_NM,
    count: N, step, R, pOff, x, y, c, r2, min2, warnings: s.warnings };
}

/* ---------- One level ---------- */

/* Farthest central angle reachable at altitude H within the SLANT range S
   (what the radar measures), from the triangle centre–radar–target. 0 = the
   level is out of range.                                                   */
function scrMaxAngle(R, hA, H, S) {
  const rA = R + hA, rF = R + H;
  const cs = (rA * rA + rF * rF - S * S) / (2 * rA * rF);
  return Math.acos(Math.max(-1, Math.min(1, cs)));
}

/* Crossings of the segment P1→P2 with the circle of radius² W2, appended to
   `out` as ground distances. The two ends are classified from their stored
   r2 (the SAME value for the two segments that share a point): with an
   epsilon, or each segment classifying on its own, a point on the circle is
   counted twice or never. One end inside: one crossing, entering takes the
   smaller root and leaving the larger (the root "closest to [0, 1]" failed
   on sea nodes at FL000, whose r2 − W2 is ±1 ulp).                         */
function scrSegCross(x1, y1, r21, x2, y2, r22, min2, W2, R, out) {
  const f1 = r21 - W2, f2 = r22 - W2, in1 = f1 < 0, in2 = f2 < 0;
  if (in1 && in2) return;
  if (!in1 && !in2 && min2 >= W2) return;
  const dx = x2 - x1, dy = y2 - y1, A = dx * dx + dy * dy;
  if (A === 0) return;
  const B = 2 * (x1 * dx + y1 * dy), C = f1;
  const at = t => out.push(R * Math.atan2(x1 + t * dx, y1 + t * dy));
  if (in1 !== in2) {
    const s = Math.sqrt(Math.max(0, B * B - 4 * A * C));
    const q = -0.5 * (B + (B < 0 ? -s : s));
    const t1 = q / A, t2 = q !== 0 ? C / q : t1;
    const t = f1 >= 0 ? Math.min(t1, t2) : Math.max(t1, t2);
    at(Math.min(1, Math.max(0, t)));
  } else {
    const tv = -B / (2 * A);
    if (tv > 0 && tv < 1 && C - B * B / (4 * A) < 0) {
      const s = Math.sqrt(B * B - 4 * A * C);
      at((-B - s) / (2 * A));
      at((-B + s) / (2 * A));
    }
  }
}

/* The ground distances (m) at which the profile of azimuth j crosses the
   circle of altitude H, in order, into `out`. Keeps the points up to the
   range limit and closes a profile that PREDICT cut short with a wall on the
   range line (older files, or a range override smaller than the header's).  */
function scrCross(M, j, H, S, out) {
  out.length = 0;
  const R = M.R[j], p0 = M.pOff[j], p1 = M.pOff[j + 1];
  const amax = scrMaxAngle(R, M.hA, H, S);
  if (!(amax > 0)) return;
  let lo = p0 + 1, hi = p1;                     /* first point beyond αmax */
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (M.c[mid] > amax) hi = mid; else lo = mid + 1;
  }
  const end = lo, W2 = (R + H) * (R + H), { x, y, r2, min2 } = M;
  for (let i = p0; i < end - 1; i++) scrSegCross(x[i], y[i], r2[i], x[i + 1], y[i + 1], r2[i + 1], min2[i], W2, R, out);

  const b = end - 1;
  if (Math.sqrt(r2[b]) - R > SCR_WALL_LIMIT || amax >= Math.PI / 2) return;
  const m = Math.tan(Math.PI / 2 - amax);       /* the range line: y = m·x */
  const dx = x[b] - x[p0], dy = y[b] - y[p0], den = dy - m * dx;
  if (den === 0) return;
  const t = (m * x[p0] - y[p0]) / den;
  if (t < 1) return;                            /* the range line comes before B */
  const fx = x[p0] + t * dx, fy = y[p0] + t * dy, fr2 = fx * fx + fy * fy;
  const wall = [[fx, fy, fr2]];
  const rTop = R + SCR_WALL_TOP;
  if (fr2 < rTop * rTop) {
    const a = Math.atan(m);
    const tx = rTop * Math.cos(a), ty = rTop * Math.sin(a);
    wall.push([tx, ty, tx * tx + ty * ty]);
  }
  let px = x[b], py = y[b], pr2 = r2[b];
  for (const [qx, qy, qr2] of wall) {
    scrSegCross(px, py, pr2, qx, qy, qr2, scrSegMin2(px, py, qx, qy, pr2, qr2), W2, R, out);
    px = qx; py = qy; pr2 = qr2;
  }
}

/* Covered intervals [start, end] (m of ground distance) of azimuth j at
   altitude H. Above the radar it is covered from the radar to the first
   crossing and then between pairs; below it, between pairs. `coneM` is the
   radius of the cone of silence, removed from the start.                   */
function scrIntervals(M, j, H, S, coneM, cross) {
  scrCross(M, j, H, S, cross);
  const above = H >= M.hA, iv = [];
  for (let i = above ? -1 : 0; i + 1 < cross.length; i += 2) {
    let s = i < 0 ? 0 : cross[i];
    const e = cross[i + 1];
    if (above && s < coneM) s = coneM;
    if (e - s >= SCR_MIN_INTERVAL) iv.push([s, e]);
  }
  return iv;
}

/* The ground radius of the cone of silence at altitude H. The angle is a
   HALF-ANGLE from the vertical and 0 means no cone (it is not an elevation
   angle). Only above the radar.                                            */
function scrConeRadius(hA, H, halfAngleDeg) {
  return H > hA && halfAngleDeg > 0 ? (H - hA) * Math.tan(halfAngleDeg * Math.PI / 180) : 0;
}

/* Every azimuth's covered intervals at altitude H (metres AMSL) */
function scrCoverage(M, H, { rangeM = M.rangeM, coneDeg = 0 } = {}) {
  const cone = scrConeRadius(M.hA, H, coneDeg), cross = [], out = [];
  for (let j = 0; j < M.count; j++) out.push(scrIntervals(M, j, H, rangeM, cone, cross));
  return out;
}

/* Minimum visible altitude of azimuth j at ground distance d: the profile
   there, over the straight chord of the Cartesian plane (a sight line over a
   shadow is straight in the plane and curves in (d, h)). null beyond the
   wall.                                                                    */
function scrMinAltitude(M, j, d) {
  const R = M.R[j], p0 = M.pOff[j], p1 = M.pOff[j + 1], c = d / R;
  if (!(c >= 0) || c > M.c[p1 - 1]) return null;
  let lo = p0 + 1, hi = p1 - 1;                 /* first point with angle ≥ c */
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (M.c[mid] >= c) hi = mid; else lo = mid + 1;
  }
  const i = lo;
  if (!(M.c[i] > M.c[i - 1])) return null;      /* the wall: nothing beyond it */
  const ex = M.x[i] - M.x[i - 1], ey = M.y[i] - M.y[i - 1];
  const r = (M.x[i - 1] * ey - M.y[i - 1] * ex) / (Math.sin(c) * ey - Math.cos(c) * ex);
  return r - R;
}

/* A flight level in metres AMSL (the exact international foot) */
function scrLevelMetres(fl) {
  return fl * 100 * METERS_PER_FOOT;
}

/* ---------- WGS84 geodesics (Vincenty) ---------- */

/* Direct problem: from (lat, lon) degrees, azimuth degrees and distance in
   metres, the point reached, [lat, lon] in degrees.                        */
function scrDirect(latDeg, lonDeg, azDeg, d) {
  const rad = Math.PI / 180, a = SCR_A, f = SCR_F, b = a * (1 - f);
  const a1 = azDeg * rad, sinA1 = Math.sin(a1), cosA1 = Math.cos(a1);
  const tanU1 = (1 - f) * Math.tan(latDeg * rad);
  const cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1), sinU1 = tanU1 * cosU1;
  const s1 = Math.atan2(tanU1, cosA1);
  const sinAe = cosU1 * sinA1, cos2Ae = 1 - sinAe * sinAe;
  const u2 = cos2Ae * (a * a - b * b) / (b * b);
  const A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  let sigma = d / (b * A), prev, sinS, cosS, cos2sm, iter = 0;
  do {
    cos2sm = Math.cos(2 * s1 + sigma);
    sinS = Math.sin(sigma);
    cosS = Math.cos(sigma);
    const dS = B * sinS * (cos2sm + B / 4 * (cosS * (-1 + 2 * cos2sm * cos2sm)
      - B / 6 * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
    prev = sigma;
    sigma = d / (b * A) + dS;
  } while (Math.abs(sigma - prev) > 1e-12 && ++iter < 100);
  const x = sinU1 * sinS - cosU1 * cosS * cosA1;
  const phi2 = Math.atan2(sinU1 * cosS + cosU1 * sinS * cosA1, (1 - f) * Math.sqrt(sinAe * sinAe + x * x));
  const lam = Math.atan2(sinS * sinA1, cosU1 * cosS - sinU1 * sinS * cosA1);
  const C = f / 16 * cos2Ae * (4 + f * (4 - 3 * cos2Ae));
  const L = lam - (1 - C) * f * sinAe * (sigma + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
  let lon = lonDeg + L / rad;
  lon = ((lon + 540) % 360) - 180;
  return [phi2 / rad, lon];
}

/* Inverse problem: distance (m) and initial azimuth (degrees, 0–360) from
   point 1 to point 2. A spherical bearing can be 0.1–0.2° off at 250 NM,
   enough to pick the neighbouring 0.5° block. null when it does not
   converge (nearly antipodal points).                                      */
function scrInverse(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180, a = SCR_A, f = SCR_F, b = a * (1 - f);
  const U1 = Math.atan((1 - f) * Math.tan(lat1 * rad)), U2 = Math.atan((1 - f) * Math.tan(lat2 * rad));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  const L = (lon2 - lon1) * rad;
  let lam = L, prev, iter = 0, sinS, cosS, sigma, cos2Al, cos2sm;
  do {
    const sl = Math.sin(lam), cl = Math.cos(lam);
    sinS = Math.sqrt((cU2 * sl) ** 2 + (cU1 * sU2 - sU1 * cU2 * cl) ** 2);
    if (sinS === 0) return { d: 0, az: 0 };
    cosS = sU1 * sU2 + cU1 * cU2 * cl;
    sigma = Math.atan2(sinS, cosS);
    const sinAl = cU1 * cU2 * sl / sinS;
    cos2Al = 1 - sinAl * sinAl;
    cos2sm = cos2Al !== 0 ? cosS - 2 * sU1 * sU2 / cos2Al : 0;
    const C = f / 16 * cos2Al * (4 + f * (4 - 3 * cos2Al));
    prev = lam;
    lam = L + (1 - C) * f * sinAl * (sigma + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
  } while (Math.abs(lam - prev) > 1e-12 && ++iter < 200);
  if (Math.abs(lam - prev) > 1e-12) return null;
  const u2 = cos2Al * (a * a - b * b) / (b * b);
  const A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dS = B * sinS * (cos2sm + B / 4 * (cosS * (-1 + 2 * cos2sm * cos2sm)
    - B / 6 * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
  const az = Math.atan2(cU2 * Math.sin(lam), cU1 * sU2 - sU1 * cU2 * Math.cos(lam)) / rad;
  return { d: b * A * (sigma - dS), az: (az + 360) % 360 };
}

/* ---------- From intervals to rings ---------- */

/* Sorts and merges touching or overlapping intervals of one azimuth */
function scrMergeIntervals(list) {
  const s = list.slice().sort((p, q) => p[0] - q[0]), out = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

const SCR_COVERS = (list, a, b) => list.some(iv => iv[0] <= a && b <= iv[1]);

/* The outline of the coverage as rings of [k, v] vertices, without polygon
   booleans. Plane (u = boundary index k, v = ground distance): boundary k
   sits between azimuth k − 1 and k, and azimuth j fills u from j to j + 1.
   Directed edges with the covered region on their LEFT: per interval an
   inner arc (j, s) → (j + 1, s) and an outer arc (j + 1, e) → (j, e); per
   boundary, cut at every interval end of its two neighbours, a radial edge
   for each piece covered on exactly one side. Directions: 0 = +u, 1 = +v,
   2 = −u, 3 = −v. The chaining prefers to turn left, then straight, then
   right, which keeps the rings apart where two regions touch at a corner.
   Rings come unordered, outer boundaries and holes alike: drawn as ONE
   polygon, the even-odd rule of the canvas gets the holes right.           */
function scrRings(ivs) {
  const N = ivs.length, edges = [];
  const key = (k, v) => k + "|" + v;
  const add = (k1, v1, k2, v2, dir) => edges.push({ k1, v1, k2, v2, dir, from: key(k1, v1), to: key(k2, v2), used: false });
  const merged = ivs.map(scrMergeIntervals);
  for (let j = 0; j < N; j++) {
    for (const [s, e] of merged[j]) {
      add(j, s, (j + 1) % N, s, 0);
      add((j + 1) % N, e, j, e, 2);
    }
  }
  for (let k = 0; k < N; k++) {
    const left = merged[(k + N - 1) % N], right = merged[k];
    if (!left.length && !right.length) continue;
    const cuts = [...new Set([...left, ...right].flat())].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], cl = SCR_COVERS(left, a, b), cr = SCR_COVERS(right, a, b);
      if (cl && !cr) add(k, a, k, b, 1);
      else if (!cl && cr) add(k, b, k, a, 3);
    }
  }
  const out = new Map();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from).push(e);
  }
  const PREFER = [[1, 0, 3], [2, 1, 0], [3, 2, 1], [0, 3, 2]];
  const rings = [];
  for (const start of edges) {
    if (start.used) continue;
    const ring = [];
    let e = start;
    for (;;) {
      e.used = true;
      ring.push([e.k1, e.v1]);
      if (e.to === start.from) break;
      const cand = (out.get(e.to) || []).filter(c => !c.used);
      let nxt = null;
      for (const d of PREFER[e.dir]) if ((nxt = cand.find(c => c.dir === d))) break;
      if (!nxt) { ring.length = 0; break; }     /* cannot happen: every vertex balances */
      e = nxt;
    }
    if (ring.length) rings.push(ring);
  }
  return rings;
}

/* Rings of [k, v] → rings of [lat, lon]. Vertex (k, v) is at ground distance
   v on azimuth k·step − step/2; v ≤ 0 is the radar. Radial edges longer than
   `maxEdgeM` are subdivided (Leaflet joins vertices with straight lines in
   Web Mercator, not along the geodesic); arcs need no subdivision (at 0.5°
   and 250 NM the chord is 4 m inside the arc). Rings that collapse to fewer
   than three distinct points (the radar itself) are dropped.                */
function scrRingsLatLng(rings, M, maxEdgeM = 10 * SCR_NM) {
  const pos = (k, v) => (v <= 0 ? [M.lat, M.lon] : scrDirect(M.lat, M.lon, k * M.step - M.step / 2, v));
  const out = [];
  for (const ring of rings) {
    const pts = [];
    const push = p => {
      const q = pts[pts.length - 1];
      if (!q || q[0] !== p[0] || q[1] !== p[1]) pts.push(p);
    };
    for (let i = 0; i < ring.length; i++) {
      const [k, v] = ring[i], [k2, v2] = ring[(i + 1) % ring.length];
      push(pos(k, v));
      if (k === k2 && v !== v2) {
        const n = Math.ceil(Math.abs(v2 - v) / maxEdgeM);
        for (let s = 1; s < n; s++) push(pos(k, v + (v2 - v) * s / n));
      }
    }
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length >= 3) out.push(pts);
  }
  return out;
}
/* ---------- What the two panels draw ---------- */

/* Elevation angle (degrees above the radar's local horizontal) of the lowest
   visible point of azimuth j at ground distance d: the horizon the radar
   sees there. It is the GEOMETRIC angle in the k-sphere plane (no extra
   refraction: the k factor is already in the radii), and negative when the
   lowest visible point is below the antenna. null beyond the wall.

   A profile ends where the SLANT range reaches the radar's range, which is a
   little short of that GROUND distance (0.1–0.6 NM in the real file). A
   distance within SCR_END_SLACK past that end, and not past the range, reads
   the end of the profile: otherwise a horizon asked at exactly the range would
   lose most azimuths for a few hundred metres.                              */
const SCR_END_SLACK = 1852;
function scrElevationAngle(M, j, d) {
  let alt = scrMinAltitude(M, j, d);
  if (alt === null && d <= M.rangeM) {
    const end = M.R[j] * M.c[M.pOff[j + 1] - 1];
    if (d > end && d - end <= SCR_END_SLACK) alt = scrMinAltitude(M, j, end - 0.01);
  }
  if (alt === null) return null;
  const R = M.R[j], c = d / R, r = R + alt;
  return Math.atan2(r * Math.cos(c) - (R + M.hA), r * Math.sin(c)) * 180 / Math.PI;
}

/* The horizon at ground distance d for every azimuth: Float64Array of
   elevation angles, NaN where there is no profile (beyond the wall).      */
function scrHorizon(M, d) {
  const out = new Float64Array(M.count);
  for (let j = 0; j < M.count; j++) {
    const e = scrElevationAngle(M, j, d);
    out[j] = e === null ? NaN : e;
  }
  return out;
}

/* The profile of azimuth j as a curve of ground distance and altitude (both
   metres): the straight chords between its nodes in the Cartesian plane,
   each cut into pieces of at most `maxPieceM` of ground distance so that
   the bend a sight line has in (d, h) shows. Starts at the antenna.       */
function scrRadialProfile(M, j, maxPieceM = 2000) {
  const R = M.R[j], p0 = M.pOff[j], p1 = M.pOff[j + 1], d = [], h = [];
  const put = (x, y) => { d.push(R * Math.atan2(x, y)); h.push(Math.hypot(x, y) - R); };
  put(M.x[p0], M.y[p0]);
  for (let p = p0; p + 1 < p1; p++) {
    const n = Math.max(1, Math.min(200, Math.ceil(R * (M.c[p + 1] - M.c[p]) / maxPieceM)));
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      put(M.x[p] + (M.x[p + 1] - M.x[p]) * t, M.y[p] + (M.y[p + 1] - M.y[p]) * t);
    }
  }
  return { d, h };
}

/* Azimuth index of an angle in degrees (nearest block, wrapping) */
function scrAzimuthIndex(M, azDeg) {
  const j = Math.round(((azDeg % 360) + 360) % 360 / M.step);
  return j % M.count;
}

/* ===== end of PREDICT screening files ===== */
