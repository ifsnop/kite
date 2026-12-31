/* ================= Sky of the 3D view (76-view3d-sky.js) =================
   What is seen above the horizon when the camera is tilted far enough:
   a gradient that follows the sun, the sun and the moon (with its phase),
   clouds by day, and the real stars by night, placed for the time and the
   place of the view. It is a second canvas BEHIND MapLibre's: MapLibre's
   own sky is set transparent (its fog over the terrain stays), so whatever
   this draws shows above the horizon and the terrain covers it below.

   The sun and the moon come from 61-daynight.js (`subsolarPoint`,
   `sublunarPoint`); the stars, from the generated 75-stars-data.js. The
   selector of the 3D bar forces day or night, or follows the clock.

   By night the pointer identifies a star (its name, its constellation and its
   magnitude, in the tip of 72-view3d.js) and the lines of its constellation
   are drawn while it is over it.

   Layout: a PURE core (between the two markers, probed in Node by
   tests/view3d.js: palettes, sidereal time, star positions, camera basis)
   and the WebGL part, which needs a browser. No DOM at load time.          */

/* sky:pure begin */
const SKY_MODES = ["real", "day", "night"];
const SKY_DAY_ELEVATION = 45;     /* the sun, forced day */
const SKY_NIGHT_ELEVATION = -30;  /* and forced night */
const SKY_FOV_DEFAULT = 36.87;    /* MapLibre's vertical field of view, in degrees */
const SKY_RAD = Math.PI / 180;

/* Colours by the sun's elevation, high to low: the colour at the zenith and at
   the horizon (0..1 RGB). Between two stops they are mixed linearly. Twilight
   follows the usual limits: civil -6, nautical -12, astronomical -18.        */
const SKY_STOPS = [
  { el: 30,  zenith: [0.16, 0.42, 0.82],   horizon: [0.66, 0.80, 0.93] },
  { el: 10,  zenith: [0.22, 0.43, 0.78],   horizon: [0.80, 0.83, 0.88] },
  { el: 2,   zenith: [0.18, 0.30, 0.58],   horizon: [0.96, 0.72, 0.50] },
  { el: -2,  zenith: [0.12, 0.20, 0.45],   horizon: [0.94, 0.55, 0.32] },
  { el: -6,  zenith: [0.05, 0.09, 0.25],   horizon: [0.55, 0.33, 0.38] },
  { el: -12, zenith: [0.015, 0.03, 0.10],  horizon: [0.12, 0.13, 0.27] },
  { el: -18, zenith: [0.003, 0.006, 0.025], horizon: [0.02, 0.03, 0.07] }
];
const skyClamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const skyMix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const skySmooth = (a, b, x) => { const t = skyClamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* Everything the sky needs to be painted for a sun at `el` degrees */
function skyPalette(el) {
  let zenith, horizon;
  const first = SKY_STOPS[0], last = SKY_STOPS[SKY_STOPS.length - 1];
  if (el >= first.el) ({ zenith, horizon } = first);
  else if (el <= last.el) ({ zenith, horizon } = last);
  else {
    const i = SKY_STOPS.findIndex(s => s.el <= el), hi = SKY_STOPS[i - 1], lo = SKY_STOPS[i];
    const t = (hi.el - el) / (hi.el - lo.el);
    zenith = skyMix(hi.zenith, lo.zenith, t);
    horizon = skyMix(hi.horizon, lo.horizon, t);
  }
  const clouds = skySmooth(-6, 10, el);        /* none at night, full by day */
  const warm = 1 - skySmooth(-2, 18, el);      /* low sun: clouds take its colour */
  const lit = skyMix([1, 1, 1], skyMix(horizon, [1, 0.8, 0.6], 0.4), warm);
  return {
    zenith, horizon,
    ground: skyMix(horizon, [0, 0, 0], 0.55),  /* below the horizon: far haze, darker */
    stars: skySmooth(-3, -17, el),             /* 0 by day, 1 in full night */
    clouds,
    cloudLit: lit,
    cloudShade: skyMix(skyMix(lit, zenith, 0.55), [0, 0, 0], 0.25)
  };
}

/* Unit vector (east, north, up) from the observer to a body that is seen at the
   subpoint `sub` ({ lat, lng } where it is at the zenith). Sun and moon are far
   enough that the Earth's radius does not count (the moon's parallax is under 1
   degree: it does not matter for a disc on a screen).                      */
function skyBodyEnu(sub, lat, lng) {
  const p = sub.lat * SKY_RAD, l = sub.lng * SKY_RAD, f = lat * SKY_RAD, o = lng * SKY_RAD;
  const b = [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  const east = [-Math.sin(o), Math.cos(o), 0];
  const north = [-Math.sin(f) * Math.cos(o), -Math.sin(f) * Math.sin(o), Math.cos(f)];
  const up = [Math.cos(f) * Math.cos(o), Math.cos(f) * Math.sin(o), Math.sin(f)];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return [dot(b, east), dot(b, north), dot(b, up)];
}

const skyElevation = v => Math.asin(skyClamp(v[2], -1, 1)) / SKY_RAD;

/* The same direction at another elevation (forced day or night) */
function skyAtElevation(v, el) {
  const az = Math.atan2(v[0], v[1]), e = el * SKY_RAD;
  return [Math.cos(e) * Math.sin(az), Math.cos(e) * Math.cos(az), Math.sin(e)];
}

/* What to paint, for a mode, the sub-points of the sun and the moon and the
   observer: the sun's direction and elevation (forced or real), the moon, the
   fraction of it that is lit and the palette.                              */
function skyState(mode, sunSub, moonSub, lat, lng) {
  const realSun = skyBodyEnu(sunSub, lat, lng), moon = skyBodyEnu(moonSub, lat, lng);
  const sun = mode === "day" ? skyAtElevation(realSun, SKY_DAY_ELEVATION)
    : mode === "night" ? skyAtElevation(realSun, SKY_NIGHT_ELEVATION) : realSun;
  const el = skyElevation(sun);
  return {
    mode, sun, moon, el,
    /* The phase is the REAL one, whatever the sun is forced to: 0 new, 1 full */
    moonLit: (1 - (realSun[0] * moon[0] + realSun[1] * moon[1] + realSun[2] * moon[2])) / 2,
    palette: skyPalette(el)
  };
}

/* Greenwich mean sidereal time, in degrees (the Astronomical Almanac formula,
   good to a fraction of a second over decades: far under a pixel)          */
function skyGmstDeg(date) {
  const d = date.getTime() / 86400000 - 10957.5; /* days since J2000.0 */
  return (((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360;
}

/* The catalogue (6 bytes per star: see fetch-stars.js) → typed arrays, in
   radians and magnitudes; brightest first.                                  */
function skyDecodeStars(catalogue) {
  const bin = atob(catalogue.data), n = Math.floor(bin.length / 6);
  const ra = new Float32Array(n), dec = new Float32Array(n), mag = new Float32Array(n), bv = new Float32Array(n);
  const u8 = i => bin.charCodeAt(i);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    ra[i] = ((u8(o) | (u8(o + 1) << 8)) / 65536) * 2 * Math.PI;
    dec[i] = (((u8(o + 2) | (u8(o + 3) << 8)) / 65535) * 180 - 90) * SKY_RAD;
    mag[i] = u8(o + 4) / 20 - 2;
    bv[i] = u8(o + 5) / 50 - 0.5;
  }
  return { n, ra, dec, mag, bv };
}

/* Where each star is, as a unit vector (east, north, up) from the observer,
   for the instant and the place. Below the horizon the "up" is negative.   */
function skyStarVectors(stars, lat, lng, date, out = new Float32Array(stars.n * 3)) {
  const lst = (skyGmstDeg(date) + lng) * SKY_RAD, f = lat * SKY_RAD;
  const sf = Math.sin(f), cf = Math.cos(f);
  for (let i = 0; i < stars.n; i++) {
    const ha = lst - stars.ra[i], sd = Math.sin(stars.dec[i]), cd = Math.cos(stars.dec[i]);
    out[i * 3] = -cd * Math.sin(ha);
    out[i * 3 + 1] = sd * cf - cd * sf * Math.cos(ha);
    out[i * 3 + 2] = sd * sf + cd * cf * Math.cos(ha);
  }
  return out;
}

/* Colour of a star by its B-V index (blue-white hot, orange cool), as the
   usual blackbody approximation; 0..1 RGB.                                 */
const SKY_STAR_COLORS = [
  [-0.4, [0.61, 0.70, 1.00]], [0, [0.79, 0.84, 1.00]], [0.4, [0.97, 0.96, 1.00]],
  [0.8, [1.00, 0.91, 0.78]], [1.2, [1.00, 0.80, 0.58]], [2, [1.00, 0.62, 0.36]]
];
function skyStarColor(bv) {
  const t = SKY_STAR_COLORS;
  if (bv <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (bv <= t[i][0]) return skyMix(t[i - 1][1], t[i][1], (bv - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  }
  return t[t.length - 1][1];
}

/* Diameter in pixels of the core and brightness (0..1) of a star of that
   magnitude. Both follow the light we get from it (Sirius = 1), compressed as the
   eye does: with all of them at full brightness (as it was for a while) the sky is
   a set of equal dots, and in true proportion only a dozen would show. The floor
   of the brightness keeps the faintest visible on any screen. The halo is for the
   brightest ones only: see SKY_STAR_VERT.                                   */
function skyStarLook(mag) {
  const light = Math.pow(10, -0.4 * (mag + 1.46));
  return { size: 2.9 + 5.5 * Math.pow(light, 0.3), brightness: skyClamp(1.7 * Math.pow(light, 0.2), 0.5, 1) };
}

/* Orthonormal basis of the camera in (east, north, up) from MapLibre's bearing
   (degrees clockwise from north) and pitch (0 looks straight down, 90 at the
   horizon): the view axis is the pitch minus 90 degrees above the horizon.   */
function skyCameraBasis(bearingDeg, pitchDeg) {
  const b = bearingDeg * SKY_RAD, e = (pitchDeg - 90) * SKY_RAD;
  return {
    fwd: [Math.cos(e) * Math.sin(b), Math.cos(e) * Math.cos(b), Math.sin(e)],
    right: [Math.cos(b), -Math.sin(b), 0],
    up: [-Math.sin(e) * Math.sin(b), -Math.sin(e) * Math.cos(b), Math.cos(e)]
  };
}

/* How far the view axis is from the centre of the screen, in normalised device
   coordinates (up is positive), for MapLibre's padding: looking up shifts the
   lens (see 72-view3d.js) and the sky has to shift with it.                 */
const skyLensShift = (padding, height) => ((padding.bottom || 0) - (padding.top || 0)) / height;

/* A direction on the screen, in normalised device coordinates (-1..1), or
   null behind the camera.                                                  */
function skyProject(v, basis, tanHalf, aspect, shift = 0) {
  const dot = (u, w) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const z = dot(v, basis.fwd);
  if (z <= 0) return null;
  return [dot(v, basis.right) / z / (tanHalf * aspect), dot(v, basis.up) / z / tanHalf + shift];
}

/* Where the horizon cuts the screen, as a fraction of its height from the top
   (0 top, 1 bottom): it is a straight line because the camera never rolls.
   Below 0 or over 1, it is out of the picture.                              */
function skyHorizonY(pitchDeg, fovDeg, shift = 0) {
  const tanH = Math.tan(fovDeg * SKY_RAD / 2), up = Math.tan((90 - pitchDeg) * SKY_RAD);
  return 0.5 - (up / tanH + shift) / 2;
}
/* "proper name|designation|constellation" (see fetch-stars.js) */
function skyParseInfo(text) {
  const [proper = "", designation = "", con = ""] = String(text).split("|");
  return { proper, designation, con };
}

/* The line segments of a constellation as pairs of directions (east, north, up)
   for the instant and the place, ready for gl.LINES: [a0, a1, a1, a2, ...] per
   polyline. Lines of the catalogue are RA/Dec in degrees.                    */
function skyConstellationVectors(lines, lat, lng, date) {
  const ra = [], dec = [];
  for (const line of lines) {
    for (let k = 0; k + 1 < line.length; k++) {
      ra.push(line[k][0] * SKY_RAD, line[k + 1][0] * SKY_RAD);
      dec.push(line[k][1] * SKY_RAD, line[k + 1][1] * SKY_RAD);
    }
  }
  return skyStarVectors({ n: ra.length, ra: Float32Array.from(ra), dec: Float32Array.from(dec) }, lat, lng, date);
}

/* Does pointing at this star light the figure of its constellation? More than half
   of the stars lie inside a constellation without being part of its drawing, and
   some are nearer to the lines of a neighbour: lighting a figure on the other side
   of it looked like a mistake. So: only if no other figure is nearer (the margin
   is for the stars that two figures share, like Elnath).                     */
const SKY_FIGURE_MARGIN = 0.1; /* degrees */
function skyLightsFigure(raRad, decRad, con, constellations) {
  if (!constellations[con]) return false;
  const own = skyFigureDistance(raRad, decRad, constellations[con].lines) - SKY_FIGURE_MARGIN;
  return Object.keys(constellations).every(id => id === con || skyFigureDistance(raRad, decRad, constellations[id].lines) >= own);
}

/* Degrees from a star to the nearest line of a figure: 0 for the stars it joins */
function skyFigureDistance(raRad, decRad, lines) {
  const vec = (ra, dec) => [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const star = vec(raRad, decRad);
  /* Angle to the nearest point of the segment a-b: they are short, so the chord
     put back on the sphere is as good as the arc                             */
  const toSegment = (a, b) => {
    const d = b.map((x, i) => x - a[i]), len = dot(d, d);
    const t = len ? skyClamp(dot(star.map((x, i) => x - a[i]), d) / len) : 0;
    const p = a.map((x, i) => x + d[i] * t);
    return Math.acos(skyClamp(dot(star, p) / Math.hypot(...p), -1, 1)) / SKY_RAD;
  };
  return Math.min(...lines.map(line => {
    const v = line.map(([ra, dec]) => vec(ra * SKY_RAD, dec * SKY_RAD));
    return Math.min(...v.map((p, i) => toSegment(v[Math.max(0, i - 1)], p)));
  }));
}

/* The star under a pixel: the nearest one within `radius` pixels, among those
   above the horizon (a star that the air dims out is not offered, nor one
   outside the screen). `vectors` are the star directions of skyStarVectors;
   -1 if there is none.                                                      */
const SKY_PICK_MIN_UP = 0.05;
function skyPickStar(vectors, n, basis, tanHalf, aspect, w, h, px, py, radius, shift = 0) {
  let best = -1, bestD = radius;
  for (let i = 0; i < n; i++) {
    if (vectors[i * 3 + 2] < SKY_PICK_MIN_UP) continue;
    const ndc = skyProject([vectors[i * 3], vectors[i * 3 + 1], vectors[i * 3 + 2]], basis, tanHalf, aspect, shift);
    if (!ndc) continue;
    const d = Math.hypot((ndc[0] + 1) / 2 * w - px, (1 - ndc[1]) / 2 * h - py);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
/* sky:pure end */

/* ---------- The painting (WebGL) ---------- */

const SKY_CLOUD_COVER = 0.5;       /* 0..1: how much of the sky the clouds take */
const SKY_CLOUD_WIND = 0.02;       /* pattern units per second */
const SKY_PICK_RADIUS_PX = 12;    /* how close the pointer has to be to a star to name it */
const SKY_STATE_MS = 5000;         /* the sky is worked out again at most this often */
const SKY_SHADER_PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;

const SKY_VERT = `attribute vec2 p; varying vec2 v; void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }`;

/* The whole sky in one pass: the gradient, the glow and disc of the sun, the
   moon with its phase and the clouds. `r` is the direction of the pixel.   */
const SKY_FRAG = SKY_SHADER_PRECISION + `
varying vec2 v;
uniform vec3 uRight, uUp, uFwd;
uniform vec2 uTan;
uniform float uShift;
uniform vec3 uZenith, uHorizon, uGround, uSun, uMoon, uCloudLit, uCloudShade;
uniform float uClouds, uCover, uTime, uSunVis, uMoonVis;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
  return s;
}

void main() {
  vec3 r = normalize(uFwd + v.x * uTan.x * uRight + (v.y - uShift) * uTan.y * uUp);
  float h = r.z;
  vec3 col;
  if (h < 0.0) {
    col = mix(uHorizon, uGround, smoothstep(0.0, 0.3, -h));
  } else {
    col = mix(uHorizon, uZenith, smoothstep(0.0, 1.0, pow(h, 0.45)));
    float sd = max(dot(r, uSun), 0.0);
    col += uSunVis * (vec3(1.0, 0.78, 0.5) * (pow(sd, 60.0) * 0.45 + pow(sd, 8.0) * 0.07) + vec3(1.0, 0.95, 0.8) * smoothstep(0.99985, 0.99995, sd) * 2.0);
    if (uClouds > 0.001) {
      /* A layer of clouds above us: the pattern is the direction scaled by the
         distance to that layer, so it shrinks towards the horizon (softened, or
         the clouds turn into thin streaks there).                              */
      vec2 p = r.xy / (h * 0.8 + 0.22) * 1.1 + vec2(uTime * 0.6, uTime * 0.2);
      float d = fbm(p);
      float c = smoothstep(0.50, 0.64, d + (uCover - 0.5) * 0.5);
      float shade = clamp((d - fbm(p + uSun.xy * 0.12)) * 5.0 + 0.5, 0.0, 1.0);
      vec3 cc = mix(uCloudShade, uCloudLit, shade);
      col = mix(col, cc, c * smoothstep(0.0, 0.12, h) * uClouds);
    }
  }
  float md = dot(r, uMoon);
  if (uMoonVis > 0.0 && md > 0.99) {
    float R = 0.0085;
    vec3 mr = normalize(cross(vec3(0.0, 0.0, 1.0), uMoon) + vec3(0.0001, 0.0, 0.0));
    vec3 mu = cross(uMoon, mr);
    vec2 q = vec2(dot(r, mr), dot(r, mu)) / R;
    float rr = length(q);
    if (rr < 1.05) {
      vec3 n = vec3(q, sqrt(max(0.0, 1.0 - rr * rr)));
      vec3 L = vec3(dot(uSun, mr), dot(uSun, mu), dot(uSun, uMoon));
      float lit = smoothstep(-0.04, 0.04, dot(n, normalize(L)));
      vec3 mc = vec3(0.93, 0.91, 0.84) * (0.06 + 0.94 * lit);
      col = mix(col, mc, smoothstep(1.05, 0.95, rr) * uMoonVis);
    }
  }
  gl_FragColor = vec4(col, 1.0);
}`;

/* The stars: one point each, placed by the same camera as the sky. */
const SKY_STAR_VERT = `
attribute vec3 aDir; attribute vec4 aInfo;
uniform vec3 uRight, uUp, uFwd; uniform vec2 uTan; uniform float uAlpha, uBoost, uShift;
varying vec3 vColor; varying float vSpread, vHalo;
void main() {
  float z = dot(aDir, uFwd);
  float fade = smoothstep(0.0, 0.12, aDir.z) * uAlpha; /* near the horizon the air dims them */
  if (z <= 0.0 || fade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); vSpread = 1.0; vHalo = 0.0; return; }
  gl_Position = vec4(dot(aDir, uRight) / z / uTan.x, dot(aDir, uUp) / z / uTan.y + uShift, 0.0, 1.0);
  float core = aInfo.w + uBoost;
  vHalo = smoothstep(5.2, 6.8, core); /* from about magnitude 1.5 up: some twenty stars */
  vSpread = 1.0 + 2.0 * vHalo;        /* the point is this many times the core */
  gl_PointSize = core * vSpread;
  vColor = aInfo.rgb * fade;
}`;
const SKY_STAR_FRAG = SKY_SHADER_PRECISION + `
varying vec3 vColor; varying float vSpread, vHalo;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0, c = r * vSpread; /* c = 1 at the edge of the core */
  /* The core barely saturates, so each star keeps its colour; the halo dies at the edge of the point */
  float k = exp(-c * c * 2.2) * 1.5 + vHalo * 0.22 * exp(-c * 1.2) * (1.0 - r);
  k *= step(r, 1.0);
  gl_FragColor = vec4(vColor * k, 1.0);
}`;

/* The lines of a constellation: the same camera; w = depth, so the GPU clips what
   is behind it; the part under the horizon fades out.                      */
const SKY_LINE_VERT = `
attribute vec3 aDir;
uniform vec3 uRight, uUp, uFwd; uniform vec2 uTan; uniform float uShift;
varying float vUp;
void main() {
  vUp = aDir.z;
  gl_Position = vec4(dot(aDir, uRight) / uTan.x, dot(aDir, uUp) / uTan.y + uShift * dot(aDir, uFwd), 0.0, dot(aDir, uFwd));
}`;
const SKY_LINE_FRAG = SKY_SHADER_PRECISION + `
varying float vUp;
void main() { gl_FragColor = vec4(0.55, 0.72, 1.0, 0.7 * smoothstep(0.0, 0.05, vUp)); }`;

/* The clock the sky reads: tests and the manual's pictures replace it */
let view3dSkyClock = () => new Date();
let view3dSkyMode = "real";
let view3dStars = null; /* the catalogue decoded, the first time it is needed */

function skyProgram(gl, vert, frag) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  return prog;
}

/* The canvas, the two programs and the buffers; null if the browser cannot
   (the 3D view then keeps its black background, as before).                */
function skyCreateRenderer(canvas) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false });
  if (!gl) return null;
  try {
    if (!view3dStars) view3dStars = skyDecodeStars(SKY_STARS);
    const stars = view3dStars;
    const sky = skyProgram(gl, SKY_VERT, SKY_FRAG), pts = skyProgram(gl, SKY_STAR_VERT, SKY_STAR_FRAG);
    const lines = skyProgram(gl, SKY_LINE_VERT, SKY_LINE_FRAG);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const info = new Float32Array(stars.n * 4);
    for (let i = 0; i < stars.n; i++) {
      const c = skyStarColor(stars.bv[i]), look = skyStarLook(stars.mag[i]);
      info.set([c[0] * look.brightness, c[1] * look.brightness, c[2] * look.brightness, look.size], i * 4);
    }
    const infoBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, infoBuf);
    gl.bufferData(gl.ARRAY_BUFFER, info, gl.STATIC_DRAW);
    const dirBuf = gl.createBuffer();
    const uni = (prog, names) => Object.fromEntries(names.map(n => [n, gl.getUniformLocation(prog, n)]));
    return {
      gl, stars, quad, infoBuf, dirBuf, sky, pts, lines, lineBuf: gl.createBuffer(),
      uSky: uni(sky, ["uRight", "uUp", "uFwd", "uTan", "uShift", "uZenith", "uHorizon", "uGround", "uSun", "uMoon",
        "uCloudLit", "uCloudShade", "uClouds", "uCover", "uTime", "uSunVis", "uMoonVis"]),
      uPts: uni(pts, ["uRight", "uUp", "uFwd", "uTan", "uShift", "uAlpha", "uBoost"]),
      uLines: uni(lines, ["uRight", "uUp", "uFwd", "uTan", "uShift"]),
      vectors: new Float32Array(stars.n * 3)
    };
  } catch (err) {
    console.warn("3D sky off:", err.message);
    return null;
  }
}

function skyFovDeg(gl) {
  const f = gl.transform && gl.transform.fov;
  return Number.isFinite(f) && f > 5 && f < 120 ? f : SKY_FOV_DEFAULT;
}

/* The state of the sky is worked out again (and the stars moved) at most every
   few seconds or when the view has gone far: the sky turns 15 degrees an hour. */
function view3dSkyUpdateState(s, now) {
  const c = view3d.gl.getCenter();
  const moved = !s.at || Math.abs(c.lat - s.at.lat) > 0.1 || Math.abs(c.lng - s.at.lng) > 0.1;
  if (!moved && !s.dirty && now.getTime() - s.stamp < SKY_STATE_MS) return;
  s.at = { lat: c.lat, lng: c.lng };
  s.stamp = now.getTime();
  s.dirty = false;
  s.state = skyState(s.mode, subsolarPoint(now), sublunarPoint(now), c.lat, c.lng);
  const r = s.r;
  skyStarVectors(r.stars, c.lat, c.lng, now, r.vectors);
  r.gl.bindBuffer(r.gl.ARRAY_BUFFER, r.dirBuf);
  r.gl.bufferData(r.gl.ARRAY_BUFFER, r.vectors, r.gl.DYNAMIC_DRAW);
  view3dSkyUploadLines(s);
}

/* The lines of the constellation under the pointer, for the sky as it is now */
function view3dSkyUploadLines(s) {
  const con = s.hover && s.hover.figure && SKY_CONSTELLATIONS[s.hover.con];
  s.lineCount = 0;
  if (!con || !s.at) return;
  const v = skyConstellationVectors(con.lines, s.at.lat, s.at.lng, view3dSkyClock());
  s.r.gl.bindBuffer(s.r.gl.ARRAY_BUFFER, s.r.lineBuf);
  s.r.gl.bufferData(s.r.gl.ARRAY_BUFFER, v, s.r.gl.DYNAMIC_DRAW);
  s.lineCount = v.length / 3;
}

const skyCss = c => `rgb(${c.map(x => Math.round(skyClamp(x) * 255)).join(",")})`;

/* MapLibre's own sky stays transparent (ours is behind it) but its fog is what
   melts the far terrain into the haze, so the fog takes the horizon colour. */
function view3dSkyFog(s) {
  const { gl } = view3d;
  const p = s.state.palette, day = skySmooth(-4, 12, s.state.el);
  const key = skyCss(p.horizon) + day.toFixed(2);
  if (key === s.fogKey) return;
  /* setSky throws while the style is still loading (tiles arriving): the key is
     only kept once it worked, so the next frame tries again.                  */
  try {
    gl.setSky({
      "sky-color": "rgba(0,0,0,0)", "horizon-color": "rgba(0,0,0,0)", "fog-color": skyCss(p.horizon),
      "sky-horizon-blend": 0.5, "horizon-fog-blend": 0.6, "atmosphere-blend": 0,
      "fog-ground-blend": 0.12 + 0.2 * day
    });
    s.fogKey = key;
  } catch (err) { /* style not ready yet */ }
}

function view3dSkyDraw() {
  const s = view3d && view3d.sky;
  if (!s || !s.r) return;
  const { gl: map } = view3d, { gl } = s.r, canvas = s.canvas;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const now = view3dSkyClock();
  view3dSkyUpdateState(s, now);
  view3dSkyFog(s);
  const st = s.state, p = st.palette;
  const basis = skyCameraBasis(map.getBearing(), map.getPitch());
  const tanH = Math.tan(skyFovDeg(map) * SKY_RAD / 2), tan = [tanH * w / h, tanH], shift = skyLensShift(map.getPadding(), h);
  gl.viewport(0, 0, w, h);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  const r = s.r, u = r.uSky;
  gl.useProgram(r.sky);
  gl.bindBuffer(gl.ARRAY_BUFFER, r.quad);
  const loc = gl.getAttribLocation(r.sky, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.uniform3fv(u.uRight, basis.right); gl.uniform3fv(u.uUp, basis.up); gl.uniform3fv(u.uFwd, basis.fwd);
  gl.uniform2fv(u.uTan, tan); gl.uniform1f(u.uShift, shift);
  gl.uniform3fv(u.uZenith, p.zenith); gl.uniform3fv(u.uHorizon, p.horizon); gl.uniform3fv(u.uGround, p.ground);
  gl.uniform3fv(u.uSun, st.sun); gl.uniform3fv(u.uMoon, st.moon);
  gl.uniform3fv(u.uCloudLit, p.cloudLit); gl.uniform3fv(u.uCloudShade, p.cloudShade);
  gl.uniform1f(u.uClouds, p.clouds);
  gl.uniform1f(u.uCover, SKY_CLOUD_COVER);
  gl.uniform1f(u.uTime, s.still ? 0 : (now.getTime() / 1000) * SKY_CLOUD_WIND);
  gl.uniform1f(u.uSunVis, st.sun[2] > -0.12 ? 1 : 0);
  /* The moon is pale by day and bright by night; below the horizon it is not there */
  gl.uniform1f(u.uMoonVis, st.moon[2] > -0.05 ? 0.4 + 0.6 * (1 - p.clouds) : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disableVertexAttribArray(loc);
  if (p.stars > 0.01) {
    gl.useProgram(r.pts);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const v = r.uPts;
    gl.uniform3fv(v.uRight, basis.right); gl.uniform3fv(v.uUp, basis.up); gl.uniform3fv(v.uFwd, basis.fwd);
    gl.uniform2fv(v.uTan, tan); gl.uniform1f(v.uShift, shift);
    gl.uniform1f(v.uAlpha, p.stars);
    const a = gl.getAttribLocation(r.pts, "aDir"), b = gl.getAttribLocation(r.pts, "aInfo");
    gl.bindBuffer(gl.ARRAY_BUFFER, r.dirBuf);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.infoBuf);
    gl.enableVertexAttribArray(b);
    gl.vertexAttribPointer(b, 4, gl.FLOAT, false, 0, 0);
    gl.uniform1f(v.uBoost, 0);
    gl.drawArrays(gl.POINTS, 0, r.stars.n);
    if (s.hover) { /* the star under the pointer, bigger */
      gl.uniform1f(v.uBoost, 9);
      gl.drawArrays(gl.POINTS, s.hover.index, 1);
    }
    gl.disableVertexAttribArray(a);
    gl.disableVertexAttribArray(b);
    if (s.hover && s.lineCount) {
      gl.useProgram(r.lines);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const q = r.uLines, la = gl.getAttribLocation(r.lines, "aDir");
      gl.uniform3fv(q.uRight, basis.right); gl.uniform3fv(q.uUp, basis.up); gl.uniform3fv(q.uFwd, basis.fwd);
      gl.uniform2fv(q.uTan, tan); gl.uniform1f(q.uShift, shift);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.lineBuf);
      gl.enableVertexAttribArray(la);
      gl.vertexAttribPointer(la, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, s.lineCount);
      gl.disableVertexAttribArray(la);
    }
  }
}

function view3dSkySchedule() {
  const s = view3d && view3d.sky;
  if (!s || s.frame) return;
  s.frame = requestAnimationFrame(() => { s.frame = 0; view3dSkyDraw(); });
}

/* Called when the 3D map is created (72-view3d.js) */
function view3dSkyStart(ui) {
  const canvas = document.createElement("canvas");
  canvas.id = "map3d-sky-canvas";
  canvas.setAttribute("aria-hidden", "true");
  ui.box.insertBefore(canvas, ui.box.firstChild);
  const r = skyCreateRenderer(canvas);
  if (!r) { canvas.remove(); return; }
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const s = view3d.sky = { canvas, r, mode: view3dSkyMode, still, frame: 0, timer: 0, state: null, at: null, stamp: 0, dirty: true, fogKey: "", hover: null, lineCount: 0 };
  const { gl } = view3d;
  gl.on("render", view3dSkySchedule);
  gl.on("resize", view3dSkySchedule);
  /* The clouds drift and the sky turns: a slow tick keeps them moving when the
     camera is still (every ten seconds if the user asked for less motion).   */
  s.timer = setInterval(view3dSkySchedule, still ? 10000 : 1000);
  if (gl.isStyleLoaded()) view3dSkyDraw(); else gl.once("style.load", () => { s.fogKey = ""; view3dSkyDraw(); });
}

/* The constellation's name in the language of the interface (Spanish, else English) */
const skyConstellationName = con => (uiLang === "es" ? con.es : con.en);

/* What the pointer at (x, y), in CSS pixels of the 3D box, is over: null, or the
   text for the tip of a star. It also marks that star (drawn bigger) and its
   constellation (its lines drawn) for the next frame. Only by night: by day the
   stars are not there to be pointed at.                                      */
function view3dSkyStarAt(x, y) {
  const s = view3d && view3d.sky;
  if (!s || !s.r || !s.state || s.state.palette.stars < 0.3) { view3dSkyClearHover(); return null; }
  const w = s.canvas.clientWidth, h = s.canvas.clientHeight;
  const basis = skyCameraBasis(view3d.gl.getBearing(), view3d.gl.getPitch());
  const tanH = Math.tan(skyFovDeg(view3d.gl) * SKY_RAD / 2);
  const i = skyPickStar(s.r.vectors, s.r.stars.n, basis, tanH, w / h, w, h, x, y, SKY_PICK_RADIUS_PX,
    skyLensShift(view3d.gl.getPadding(), h));
  if (i < 0) { view3dSkyClearHover(); return null; }
  const info = skyParseInfo(SKY_STARS.info[i]), con = SKY_CONSTELLATIONS[info.con];
  if (!s.hover || s.hover.index !== i) {
    const { ra, dec } = s.r.stars;
    s.hover = { index: i, con: info.con, figure: skyLightsFigure(ra[i], dec[i], info.con, SKY_CONSTELLATIONS) };
    view3dSkyUploadLines(s);
    view3dSkySchedule();
  }
  const mag = s.r.stars.mag[i].toFixed(1);
  const first = info.proper ? `${info.proper} (${info.designation})` : info.designation;
  /* An asterisk on the constellation: its lines do not reach this star. Without it, a
     figure that lights up beside the star looks like a mistake (HR 1205, Giraffe)  */
  const loose = con && skyFigureDistance(s.r.stars.ra[i], s.r.stars.dec[i], con.lines) > SKY_FIGURE_MARGIN;
  const second = con
    ? tr("Constelación {name} · magnitud {mag}", { name: skyConstellationName(con) + (loose ? "*" : ""), mag })
    : tr("Magnitud {mag}", { mag });
  return first + "\n" + second;
}

function view3dSkyClearHover() {
  const s = view3d && view3d.sky;
  if (!s || !s.hover) return;
  s.hover = null;
  s.lineCount = 0;
  view3dSkySchedule();
}

/* Called when the selector changes */
function view3dSkySetMode(mode) {
  view3dSkyMode = SKY_MODES.includes(mode) ? mode : "real";
  const s = view3d && view3d.sky;
  if (!s) return;
  s.mode = view3dSkyMode;
  s.dirty = true;
  view3dSkyDraw();
}

/* Called when the 3D view is left */
function view3dSkyStop() {
  const s = view3d && view3d.sky;
  if (!s) return;
  clearInterval(s.timer);
  cancelAnimationFrame(s.frame);
  const lose = s.r.gl.getExtension("WEBGL_lose_context");
  if (lose) lose.loseContext();
  s.canvas.remove();
  view3d.sky = null;
}
