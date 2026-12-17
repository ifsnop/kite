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

/* Size in pixels and brightness (0..1) of a star of that magnitude */
function skyStarLook(mag) {
  const b = skyClamp((5.4 - mag) / 6.4);
  return { size: 2.6 + 3.2 * b, brightness: 0.6 + 0.4 * b };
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

/* A direction on the screen, in normalised device coordinates (-1..1), or
   null behind the camera.                                                  */
function skyProject(v, basis, tanHalf, aspect) {
  const dot = (u, w) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const z = dot(v, basis.fwd);
  if (z <= 0) return null;
  return [dot(v, basis.right) / z / (tanHalf * aspect), dot(v, basis.up) / z / tanHalf];
}

/* Where the horizon cuts the screen, as a fraction of its height from the top
   (0 top, 1 bottom): it is a straight line because the camera never rolls.
   Below 0 or over 1, it is out of the picture.                              */
function skyHorizonY(pitchDeg, fovDeg) {
  const tanH = Math.tan(fovDeg * SKY_RAD / 2), up = Math.tan((90 - pitchDeg) * SKY_RAD);
  return 0.5 - up / tanH / 2;
}
/* sky:pure end */

/* ---------- The painting (WebGL) ---------- */

const SKY_CLOUD_COVER = 0.5;       /* 0..1: how much of the sky the clouds take */
const SKY_CLOUD_WIND = 0.02;       /* pattern units per second */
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
  vec3 r = normalize(uFwd + v.x * uTan.x * uRight + v.y * uTan.y * uUp);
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
uniform vec3 uRight, uUp, uFwd; uniform vec2 uTan; uniform float uAlpha;
varying vec3 vColor;
void main() {
  float z = dot(aDir, uFwd);
  float fade = smoothstep(0.0, 0.12, aDir.z) * uAlpha; /* near the horizon the air dims them */
  if (z <= 0.0 || fade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); return; }
  gl_Position = vec4(dot(aDir, uRight) / z / uTan.x, dot(aDir, uUp) / z / uTan.y, 0.0, 1.0);
  gl_PointSize = aInfo.w;
  vColor = aInfo.rgb * fade;
}`;
const SKY_STAR_FRAG = SKY_SHADER_PRECISION + `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vColor * smoothstep(1.0, 0.2, r), 1.0);
}`;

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
      gl, stars, quad, infoBuf, dirBuf, sky, pts,
      uSky: uni(sky, ["uRight", "uUp", "uFwd", "uTan", "uZenith", "uHorizon", "uGround", "uSun", "uMoon",
        "uCloudLit", "uCloudShade", "uClouds", "uCover", "uTime", "uSunVis", "uMoonVis"]),
      uPts: uni(pts, ["uRight", "uUp", "uFwd", "uTan", "uAlpha"]),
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
  const tanH = Math.tan(skyFovDeg(map) * SKY_RAD / 2), tan = [tanH * w / h, tanH];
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
  gl.uniform2fv(u.uTan, tan);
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
    gl.uniform2fv(v.uTan, tan);
    gl.uniform1f(v.uAlpha, p.stars);
    const a = gl.getAttribLocation(r.pts, "aDir"), b = gl.getAttribLocation(r.pts, "aInfo");
    gl.bindBuffer(gl.ARRAY_BUFFER, r.dirBuf);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.infoBuf);
    gl.enableVertexAttribArray(b);
    gl.vertexAttribPointer(b, 4, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, r.stars.n);
    gl.disableVertexAttribArray(a);
    gl.disableVertexAttribArray(b);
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
  const s = view3d.sky = { canvas, r, mode: view3dSkyMode, still, frame: 0, timer: 0, state: null, at: null, stamp: 0, dirty: true, fogKey: "" };
  const { gl } = view3d;
  gl.on("render", view3dSkySchedule);
  gl.on("resize", view3dSkySchedule);
  /* The clouds drift and the sky turns: a slow tick keeps them moving when the
     camera is still (every ten seconds if the user asked for less motion).   */
  s.timer = setInterval(view3dSkySchedule, still ? 10000 : 1000);
  if (gl.isStyleLoaded()) view3dSkyDraw(); else gl.once("style.load", () => { s.fogKey = ""; view3dSkyDraw(); });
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
