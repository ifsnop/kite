/* ================= Frame meter (84-frame-meter.js) =================
   A small graph over the viewer, 2D or 3D, with the latency of each frame and two
   smoothed values, asked for by the user to measure the performance. Off to begin with:
   CFG.FRAME_METER, an advanced preference of Propiedades.

   Latency is the time from one frame to the next, as the browser gives it to
   `requestAnimationFrame`: what the eye sees, whatever the cause (our code, the
   graphics card, the browser). Two things follow. It never goes below that of the
   screen (16.7 ms at 60 Hz), so two things that both reach 60 FPS cannot be told apart.
   And with the map still there is nothing to draw: it has to be measured while moving.

   The means are over TIME and not over a number of frames: 300 frames are five
   seconds in a map that goes well and a whole minute in one that does not. Frames over time is also the only
   right mean of FPS: the average of the FPS of each frame hides the slow ones.

   It costs nothing while off (no frame is asked for). The pure part is tested in
   tests/framemeter.js. No DOM is touched when this file loads.             */

/* frames:pure begin */
const FRAME_MEANS = [5000, 15000]; /* ms, chosen by the user: they were 1 and 5 s, too short to compare */
const FRAME_GRAPH = 240;          /* frames in the graph, one pixel each */
const FRAME_TOPS = [50, 100, 250, 500, 1000, 2500, 5000];

/* `ms`: the last frames, as many as the longest mean needs. `means`: of each one, how
   many of them are in and what they add up to. `graph`: [latency, mean, mean] of the
   frames on show                                                          */
const framesNew = () => ({ ms: [], means: FRAME_MEANS.map(span => ({ span, n: 0, sum: 0 })), graph: [] });

function framesAdd(f, ms) {
  f.ms.push(ms);
  for (const m of f.means) {
    m.n++;
    m.sum += ms;
    /* The oldest goes while the rest still fill the time of the mean */
    for (let old; m.n > 1 && m.sum - (old = f.ms[f.ms.length - m.n]) >= m.span;) { m.sum -= old; m.n--; }
  }
  const keep = Math.max(...f.means.map(m => m.n));
  if (f.ms.length > keep) f.ms.splice(0, f.ms.length - keep);
  f.graph.push([ms, ...f.means.map(m => m.sum / m.n)]);
  if (f.graph.length > FRAME_GRAPH) f.graph.shift();
}

/* The top of the graph: the first round value that holds everything on show */
function framesTop(f) {
  const most = f.graph.reduce((n, [ms]) => Math.max(n, ms), 0);
  return FRAME_TOPS.find(top => top >= most) || FRAME_TOPS.at(-1);
}

/* Milliseconds and frames per second, with a decimal only where it says something */
const framesText = ms => {
  const n = v => v.toLocaleString(uiLang, { maximumFractionDigits: v < 10 ? 1 : 0 });
  return { ms: `${n(ms)} ms`, fps: `${n(1000 / ms)} FPS` };
};
/* frames:pure end */

const FRAME_TEXT_MS = 250; /* numbers that change at every frame cannot be read */
const FRAME_HEIGHT = 64;
/* Over the map, so the same in both themes; told apart by colour-blind people too */
const FRAME_COLORS = ["#3987e5", "#d95926", "#199e70"];

let frameMeter = null; /* { frames, last, told, raf, c2, cells } while it is on */

/* The setting has changed, or the application starts */
function frameMeterSync() {
  const on = CFG.FRAME_METER === 1;
  if (on === !!frameMeter) return;
  const box = document.getElementById("frame-meter");
  box.hidden = !on;
  if (!on) {
    cancelAnimationFrame(frameMeter.raf);
    document.removeEventListener("visibilitychange", frameMeterSkip);
    frameMeter = null;
    return;
  }
  const canvas = box.querySelector("canvas"), ratio = window.devicePixelRatio || 1;
  canvas.width = FRAME_GRAPH * ratio;
  canvas.height = FRAME_HEIGHT * ratio;
  const c2 = canvas.getContext("2d");
  c2.scale(ratio, ratio);
  const names = [tr("Inmediata"), ...FRAME_MEANS.map(span => tr("Media de {n} s", { n: span / 1000 }))];
  const rows = names.map((name, i) => {
    const row = document.createElement("div"), cells = ["i", "span", "b", "b"].map(tag => document.createElement(tag));
    cells[0].style.background = FRAME_COLORS[i];
    cells[1].textContent = name;
    row.append(...cells);
    return { row, ms: cells[2], fps: cells[3] };
  });
  box.lastElementChild.replaceChildren(...rows.map(r => r.row));
  frameMeter = { frames: framesNew(), last: 0, told: 0, raf: 0, c2, rows };
  document.addEventListener("visibilitychange", frameMeterSkip);
  frameMeter.raf = requestAnimationFrame(frameMeterTick);
}

/* With the tab hidden there are no frames: that gap is not a slow one */
function frameMeterSkip() {
  frameMeter.last = 0;
}

function frameMeterTick(now) {
  const m = frameMeter;
  m.raf = requestAnimationFrame(frameMeterTick);
  const ms = now - m.last, first = !m.last;
  m.last = now;
  if (first || ms <= 0) return;
  framesAdd(m.frames, ms);
  frameMeterDraw(m);
  if (now - m.told < FRAME_TEXT_MS) return;
  m.told = now;
  m.frames.graph.at(-1).forEach((v, i) => {
    const text = framesText(v);
    m.rows[i].ms.textContent = text.ms;
    m.rows[i].fps.textContent = text.fps;
  });
  /* In the corner of the map, which moves with the panel, and under the bar of the 3D view */
  const at = map.getContainer(), bar = view3d && document.getElementById("map3d-bar");
  const box = document.getElementById("frame-meter");
  box.style.left = at.offsetLeft + (bar ? FRAME_LEFT_3D : FRAME_LEFT) + "px";
  box.style.top = at.offsetTop + (bar ? bar.offsetTop + bar.offsetHeight + 6 : 10) + "px";
}
const FRAME_LEFT = 54;    /* past the toolbar of the 2D map… */
const FRAME_LEFT_3D = 24; /* …or in line with the bar of the 3D view */

function frameMeterDraw({ c2, frames }) {
  const { graph } = frames, top = framesTop(frames), x0 = FRAME_GRAPH - graph.length;
  const y = ms => FRAME_HEIGHT - Math.min(1, ms / top) * (FRAME_HEIGHT - 1);
  c2.clearRect(0, 0, FRAME_GRAPH, FRAME_HEIGHT);
  c2.fillStyle = FRAME_COLORS[0];
  graph.forEach(([ms], i) => c2.fillRect(x0 + i, y(ms), 1, FRAME_HEIGHT));
  /* What 60 and 30 FPS are, while they can be told apart */
  c2.fillStyle = "rgba(255, 255, 255, .45)";
  if (top <= 100) for (const fps of [60, 30]) c2.fillRect(0, Math.round(y(1000 / fps)), FRAME_GRAPH, 1);
  c2.lineWidth = 2;
  for (let k = 1; k <= FRAME_MEANS.length; k++) {
    c2.strokeStyle = FRAME_COLORS[k];
    c2.beginPath();
    graph.forEach((v, i) => c2.lineTo(x0 + i + .5, y(v[k])));
    c2.stroke();
  }
  c2.font = "10px system-ui, sans-serif";
  c2.textBaseline = "top";
  c2.fillStyle = "#fff";
  c2.fillText(`${top} ms`, 3, 2);
}
