/* ================= Clouds of the 3D view (82-view3d-clouds.js) =================
   Volumetric clouds for the sky of the 3D view, by day only: a layer with a flat
   base and rounded tops that each ray walks through, adding up what the cloud hides
   and the light of the sun that gets there. Each session of the application has its
   own (`view3dCloudWeather`): another shape, another amount of cloud, another wind.

   They are part of the sky (76-view3d-sky.js), that is BEHIND the map: seen above the
   horizon, never over the terrain or over the user's data.

   The cloud comes from a small 3D texture of noise that repeats without seams, made
   once per session. They are painted apart and small (CLOUD_COST), and the sky
   puts them in its place enlarged: they are soft, so it does not show, and the cost
   does not grow with the screen.

   Layout: a PURE core (between the two markers, tested in tests/view3d.js) and the
   WebGL part. No DOM, no `L`, nothing at load time.                         */

/* clouds:pure begin */
const CLOUD_NOISE_SIZE = 32;      /* texels per side of the noise */
const CLOUD_BASE_M = 1500;        /* height of the base over the camera: the unit of the layer */
const CLOUD_COVER = [0.28, 0.45]; /* the least and the most cloud a session may have, 0..1 */
const CLOUD_JUMP = 20;            /* a move of the camera longer than this (in units) is another place */

/* A repeatable generator of numbers from 0 to 1 (mulberry32) */
function cloudRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The weather of a session: how much cloud, where in the pattern, and the wind */
function cloudWeather(seed) {
  const rnd = cloudRandom(seed), angle = rnd() * 2 * Math.PI;
  return {
    seed,
    cover: CLOUD_COVER[0] + rnd() * (CLOUD_COVER[1] - CLOUD_COVER[0]),
    at: [rnd() * 100, rnd() * 100],
    wind: [Math.cos(angle), Math.sin(angle)]
  };
}

/* The noise, two bytes per texel: the billows that make the shape of a cloud and,
   finer, those that fray its edge. Each one is a sum of cellular noise (1 at the
   centre of a cell, 0 far from all of them), which is what looks like a cauliflower.
   The cells wrap around, so the texture repeats without a seam.             */
function cloudNoise(seed, size = CLOUD_NOISE_SIZE) {
  const rnd = cloudRandom(seed), out = new Uint8Array(size ** 3 * 2);
  const octave = cells => {
    const pts = Float32Array.from({ length: cells ** 3 * 3 }, rnd), values = new Float32Array(size ** 3);
    const wrap = i => (i + cells) % cells;
    let n = 0;
    for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const px = x / size * cells, py = y / size * cells, pz = z / size * cells;
      const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      let best = 9;
      for (let k = cz - 1; k <= cz + 1; k++) for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
        const c = ((wrap(k) * cells + wrap(j)) * cells + wrap(i)) * 3;
        const dx = i + pts[c] - px, dy = j + pts[c + 1] - py, dz = k + pts[c + 2] - pz, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      values[n++] = Math.max(0, 1 - Math.sqrt(best));
    }
    return values;
  };
  const [a, b, c] = [3, 6, 12].map(octave);
  for (let i = 0; i < size ** 3; i++) {
    out[i * 2] = Math.round(255 * (a[i] * 0.6 + b[i] * 0.28 + c[i] * 0.12));
    out[i * 2 + 1] = Math.round(255 * (b[i] * 0.55 + c[i] * 0.45));
  }
  return out;
}

/* How far the clouds slide when the camera goes from one place to another ({ lat,
   lng, alt } in metres): the near ones more than the far ones, which is what tells
   that they have a volume. In units of the layer, that grows with the height of the
   camera: from far above, a drag of the map is hundreds of kilometres.        */
function cloudShift(from, to) {
  if (!from) return [0, 0];
  const perDeg = 111320, unit = Math.max(CLOUD_BASE_M, to.alt);
  const lng = ((to.lng - from.lng + 540) % 360) - 180;
  const d = [lng * perDeg * Math.cos(to.lat * Math.PI / 180) / unit, (to.lat - from.lat) * perDeg / unit];
  return Math.hypot(...d) > CLOUD_JUMP ? [0, 0] : d;
}

/* The size of the picture of the clouds for a screen of w x h, with so many pixels at most;
   `part`, the share of them that is wanted                                */
function cloudSize(w, h, max, part = 1) {
  const k = Math.min(0.5, Math.sqrt(max / (w * h))) * Math.sqrt(part);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
/* clouds:pure end */

/* The weather of this session, the first time there are clouds to paint. Tests and the
   pictures of the manual put their own.                                     */
let view3dCloudWeather = null;

const CLOUD_WIND = 0.004;  /* units per second: some 6 m/s */
/* What is spent on them: the most pixels of their picture and the points looked at along
   each ray. Without a graphics card (`hwAccelerated`, 10-map.js) every one of them is
   the processor's work, so there are far fewer: softer clouds, not a slower view. */
const CLOUD_DRAFT = 1 / 3;   /* of those pixels while the camera moves, when each frame counts */
const CLOUD_SETTLE_MS = 150; /* still for this long: all of them again */
const CLOUD_COST = { fast: { pixels: 300000, steps: 44 }, slow: { pixels: 90000, steps: 28 } };

const CLOUD_VERT = `#version 300 es
in vec2 p; out vec2 v; void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }`;

/* Distances in units of CLOUD_BASE_M; the layer goes from 1 to 1 + THICK over the camera.
   `r` is the direction of the pixel, as in SKY_FRAG.                        */
const cloudFrag = steps => `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v;
out vec4 color;
uniform sampler3D uNoise;
uniform vec3 uRight, uUp, uFwd, uSun, uLit, uShade, uHaze;
uniform vec2 uTan, uAt;
uniform float uShift, uCover;

const float THICK = 0.85;
const float EARTH = 4247.0;  /* its radius: the layer goes down to the horizon */
const int STEPS = ${steps};

float remap(float x, float a, float b) { return clamp((x - a) / (b - a), 0.0, 1.0); }

/* Distance along the ray to a height over the camera, on a round Earth */
float reach(float h, float up) { float b = EARTH * up; return sqrt(b * b + 2.0 * EARTH * h + h * h) - b; }

/* How dense the cloud is at a point (z: height in the layer, 0 to 1) */
float density(vec3 p, float z, bool fine) {
  /* textureLod: with texture() Windows unrolls the loops and takes seconds to compile */
  /* Where there are clouds and where there is blue: a slow pattern */
  float region = textureLod(uNoise, vec3(p.xy * 0.043, 0.37), 0.0).r;
  float cover = uCover + (region - 0.42) * 0.9;
  /* Flat below, narrower and narrower upwards */
  float shape = textureLod(uNoise, vec3(p.xy, z * THICK) * 0.21, 0.0).r;
  float d = shape - (0.80 - cover * 0.62) - z * z * 0.26;
  d *= smoothstep(0.0, 0.10, z);
  if (d <= 0.0 || !fine) return max(d, 0.0) * 4.0;
  float fray = 1.0 - textureLod(uNoise, vec3(p.xy, z * THICK) * 0.87 + 0.11, 0.0).g;
  return clamp((d - fray * 0.19 * (0.3 + z)) * 9.0, 0.0, 1.0);
}

void main() {
  vec3 r = normalize(uFwd + v.x * uTan.x * uRight + (v.y - uShift) * uTan.y * uUp);
  color = vec4(0.0);
  if (r.z < 0.0) return;
  float from = reach(1.0, r.z), to = reach(1.0 + THICK, r.z);
  if (from > 45.0) return;
  to = min(to, from + 9.0);
  float len = (to - from) / float(STEPS);
  /* Each pixel starts a little further than its neighbour: no bands */
  float t = from + len * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float cosSun = dot(r, uSun);
  /* Towards the sun a cloud shines at its edges */
  float phase = 0.85 + 0.9 * pow(max(cosSun, 0.0), 8.0);
  float through = 1.0, far = 0.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = r * t;
    float up = p.z + dot(p.xy, p.xy) / (2.0 * EARTH);
    float z = (up - 1.0) / THICK;
    vec3 q = vec3(p.xy + uAt, up);
    float d = density(q, z, true);
    if (d > 0.01) {
      /* What the sun crosses before getting here */
      float tau = 0.0, s = 0.05;
      for (int j = 0; j < 4; j++) {
        vec3 l = q + uSun * s;
        float lz = z + uSun.z * s / THICK;
        if (lz < 1.0) tau += density(l, lz, false) * s;
        s *= 1.9;
      }
      float light = exp(-tau * 3.4) * 0.72 + exp(-tau * 0.8) * 0.28;
      vec3 c = mix(uShade * (0.80 + 0.45 * z), uLit * phase * 1.06, light);
      float a = 1.0 - exp(-d * len * 11.0);
      sum += through * a * c;
      far += through * a * t;
      through *= 1.0 - a;
      if (through < 0.02) break;
    }
    t += len;
  }
  float alpha = 1.0 - through;
  if (alpha < 0.004) return;
  /* The air in between takes the far ones to the colour of the horizon */
  far /= alpha;
  float haze = 1.0 - exp(-far * 0.075);
  alpha *= 1.0 - smoothstep(18.0, 44.0, far);
  color = vec4(mix(sum / (1.0 - through), uHaze, haze) * alpha, alpha);
}`;

/* What painting the clouds needs, in the context of the sky; null if the browser cannot */
function view3dCloudsCreate(gl) {
  if (!view3dCloudWeather) view3dCloudWeather = cloudWeather(Math.floor(Math.random() * 4294967296));
  const cost = hwAccelerated ? CLOUD_COST.fast : CLOUD_COST.slow;
  try {
    const prog = skyProgram(gl, CLOUD_VERT, cloudFrag(cost.steps), false), noise = gl.createTexture(), n = CLOUD_NOISE_SIZE;
    gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, n, n, n, 0, gl.RG, gl.UNSIGNED_BYTE, cloudNoise(view3dCloudWeather.seed));
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const picture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    const names = ["uNoise", "uRight", "uUp", "uFwd", "uSun", "uLit", "uShade", "uHaze", "uTan", "uAt", "uShift", "uCover"];
    return { prog, noise, picture, cost, ready: false, frame: gl.createFramebuffer(), size: [0, 0], camera: null, slid: [0, 0], seen: "", settle: 0, names, u: null };
  } catch (err) {
    console.warn("3D clouds off:", err.message);
    return null;
  }
}

/* Is the program ready? The browser compiles it on its own while the sky goes on without
   clouds: waiting for it would freeze the view, for seconds without a graphics card. */
function view3dCloudsReady(gl, c) {
  if (c.ready) return true;
  const later = gl.getExtension("KHR_parallel_shader_compile");
  if (later && !gl.getProgramParameter(c.prog, later.COMPLETION_STATUS_KHR)) { setTimeout(view3dSkySchedule, 100); return false; }
  if (!gl.getProgramParameter(c.prog, gl.LINK_STATUS)) {
    console.warn("3D clouds off:", gl.getProgramInfoLog(c.prog));
    return false;
  }
  c.u = Object.fromEntries(c.names.map(name => [name, gl.getUniformLocation(c.prog, name)]));
  return (c.ready = true);
}

/* Paints the clouds in their own picture and leaves it bound for the sky. `view` is the
   camera as the sky uses it, `seconds` the time that moves them. False: no clouds. */
function view3dCloudsPaint(s, view, w, h, seconds) {
  const { gl, quad } = s.r;
  if (s.r.clouds === undefined) s.r.clouds = view3dCloudsCreate(gl);
  const c = s.r.clouds, weather = view3dCloudWeather, p = s.state.palette;
  if (!c || !view3dCloudsReady(gl, c)) return false;
  const { transform } = view3d.gl, eye = transform.getCameraLngLat();
  const camera = { lat: eye.lat, lng: eye.lng, alt: transform.getCameraAltitude() };
  c.slid = cloudShift(c.camera, camera).map((d, i) => d + c.slid[i]);
  c.camera = camera;
  /* What costs is how many pixels there are, not how much cloud: fewer while the view
     changes from one frame to the next, and all once it is still            */
  const seen = JSON.stringify([view, camera, w, h]), moving = seen !== c.seen;
  c.seen = seen;
  if (moving) { clearTimeout(c.settle); c.settle = setTimeout(view3dSkySchedule, CLOUD_SETTLE_MS); }
  const size = cloudSize(w, h, c.cost.pixels, moving ? CLOUD_DRAFT : 1);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, c.picture);
  gl.bindFramebuffer(gl.FRAMEBUFFER, c.frame);
  if (size.join() !== c.size.join()) {
    c.size = size;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c.picture, 0);
  }
  gl.viewport(0, 0, ...size);
  gl.useProgram(c.prog);
  gl.bindTexture(gl.TEXTURE_3D, c.noise);
  gl.uniform1i(c.u.uNoise, 0);
  gl.uniform3fv(c.u.uRight, view.basis.right); gl.uniform3fv(c.u.uUp, view.basis.up); gl.uniform3fv(c.u.uFwd, view.basis.fwd);
  gl.uniform2fv(c.u.uTan, view.tan); gl.uniform1f(c.u.uShift, view.shift);
  gl.uniform3fv(c.u.uSun, s.state.sun);
  gl.uniform3fv(c.u.uLit, p.cloudLit); gl.uniform3fv(c.u.uShade, p.cloudShade); gl.uniform3fv(c.u.uHaze, p.horizon);
  gl.uniform2fv(c.u.uAt, weather.at.map((a, i) => a + c.slid[i] + weather.wind[i] * CLOUD_WIND * seconds));
  gl.uniform1f(c.u.uCover, weather.cover);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  const loc = gl.getAttribLocation(c.prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disableVertexAttribArray(loc);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return true;
}
