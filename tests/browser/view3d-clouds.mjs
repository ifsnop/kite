/* The volumetric clouds of the 3D view (82-view3d-clouds.js), in a real browser (WebGL
   in software): there are some by day and none by night, nothing is painted while the
   sky is out of the picture, they are in the sky and not over the map, they last as long
   as the session and the next one has others, and they slide when the camera moves.
   The pure part is in tests/view3d.js.                                     */
import { chromium } from "playwright";
import { launchOptions, serve, openApp, reporter, READABLE } from "./_browser.mjs";
import { flatTile } from "./_fakes.mjs";

const { ok, done } = reporter("BROWSER VIEW 3D CLOUDS TESTS OK");
const browser = await chromium.launch({ ...launchOptions(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const srv = await serve(READABLE, 9053);
const { ctx, page, errors } = await openApp(browser, srv.url, { viewport: { width: 800, height: 460 } });
page.setDefaultTimeout(60000);
const said = [];
page.on("console", m => said.push(m.text()));
const png = body => route => route.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body });
await ctx.route(/tile\.openstreetmap\.org|elevation-tiles-prod/, png(flatTile(600)));

const enter = async () => {
  await page.evaluate(() => {
    elevSources.mdt = null; buildingSource = null;
    view3dSkyClock = () => new Date("2026-06-21T11:00:00Z");
    if (!view3d) { map.setView([40.41, -3.7], 14, { animate: false }); toggleView3d(); }
  });
  await page.waitForFunction(() => view3d && view3d.overlay && view3d.sky && view3d.gl.loaded());
};
/* What the clouds have painted in their own picture, read in the task that draws them */
const look = (look3d, bearing = 0) => page.evaluate(async ([l, b]) => {
  view3dAim(l, { pitch: l ? 84 : 60, bearing: b });
  view3dSkyDraw();
  while (view3d.sky.r.clouds && !view3d.sky.r.clouds.ready && view3d.sky.state.palette.clouds) { await new Promise(f => setTimeout(f, 50)); view3dSkyDraw(); }
  view3dSkyDraw();
  const { gl, clouds } = view3d.sky.r, out = { cloudy: view3d.sky.cloudy };
  const c = view3d.sky.canvas;
  if (!out.cloudy) return out;
  const [w, h] = clouds.size, px = new Uint8Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, clouds.frame);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const horizon = skyHorizonY(view3d.gl.getPitch(), skyFovDeg(view3d.gl), skyLensShift(view3d.gl.getPadding(), c.clientHeight));
  const cut = Math.round(h * (1 - horizon)); /* readPixels goes from the bottom up */
  let above = 0, below = 0, soft = 0, light = [255, 0], wrong = 0;
  for (let i = 0; i < w * h; i++) {
    const a = px[i * 4 + 3], y = Math.floor(i / w);
    if (Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > a + 2) wrong++;
    if (!a) continue;
    if (y > cut + 1) above++; else if (y < cut - 1) below++;
    if (a < 250) soft++;
    else light = [Math.min(light[0], px[i * 4]), Math.max(light[1], px[i * 4])];
  }
  return { ...out, above: above / (w * (h - cut)), below, soft, light, wrong, shape: Array.from(px.filter((_, i) => i % 92 === 3)).join(), pixels: w * h, slid: clouds.slid };
}, [look3d, bearing]);

await enter();
/* ---------- 1. Only when the sky is in the picture ---------- */
const down = await look(0);
ok(!down.cloudy && await page.evaluate(() => !view3d.sky.r.clouds), "at the tilt it opens with there is no sky: nothing is made or painted");

/* ---------- 2. By day ---------- */
await page.evaluate(() => { view3dCloudWeather = cloudWeather(5); });
const day = await look(1, 330);
ok(day.cloudy && day.above > 0.05 && day.above < 0.7, "clouds, and blue between them: " + day.above);
ok(day.below === 0, "none under the horizon: they are never over the map: " + day.below);
ok(day.light[1] - day.light[0] > 40 && day.soft > 100, "they have volume: lit and shaded sides, and soft edges: " + day.light + ", " + day.soft);
ok(day.wrong === 0, "the colour goes with its opacity (no bright fringe): " + day.wrong);
ok(day.pixels <= 91000, "without a graphics card their picture is small: " + day.pixels);

/* ---------- 3. By night ---------- */
await page.selectOption("#map3d-sky", "night");
ok(!(await look(1, 330)).cloudy, "none by night");
await page.selectOption("#map3d-sky", "real");
await page.evaluate(() => { view3dSkyClock = () => new Date("2026-06-21T01:00:00Z"); view3d.sky.dirty = true; });
ok(!(await look(1, 330)).cloudy, "nor in real time when it is night there");
await page.selectOption("#map3d-sky", "day");
ok((await look(1, 330)).shape === day.shape, "a forced day has them again, the same ones");

/* ---------- 4. The camera moves ---------- */
await page.evaluate(() => view3d.gl.jumpTo({ center: [-3.7, 40.42] }));
const north = await look(1, 330);
ok(north.slid[1] > day.slid[1] + 0.3 && north.shape !== day.shape, "going north they come closer: " + day.slid + " → " + north.slid);

const pace = await page.evaluate(async () => {
  const c = view3d.sky.r.clouds, area = () => c.size[0] * c.size[1], full = area(), out = [];
  for (let i = 1; i < 4; i++) { view3d.gl.jumpTo({ bearing: 330 + i }); view3dSkyDraw(); out.push(area() / full); }
  const t = performance.now();
  while (area() < full && performance.now() - t < 10000) await new Promise(f => setTimeout(f, 20));
  return { out, back: area() === full };
});
ok(pace.out.every(k => Math.abs(k - 1 / 3) < 0.02), "while it moves, a third of the pixels: " + pace.out);
ok(pace.back, "and all of them on its own once it stops");

/* ---------- 5. A session ---------- */
const seed = () => page.evaluate(() => view3dCloudWeather && view3dCloudWeather.seed);
await page.evaluate(() => { view3dCloudWeather = null; view3d.sky.r.clouds = undefined; });
const mine = await look(1, 330), own = await seed();
await page.evaluate(() => { leaveView3d(); map.setView([40.41, -3.7], 14, { animate: false }); toggleView3d(); });
await enter();
ok(await seed() === own, "leaving the view and coming back: the same clouds");
await page.reload();
await page.waitForFunction(() => typeof map !== "undefined" && document.querySelector("#tree").textContent);
await enter();
const other = await look(1, 330);
ok(own !== null && await seed() !== own && other.cloudy && other.shape !== mine.shape, "another session has others");

/* ---------- 6. A browser that cannot ---------- */
await page.evaluate(() => { view3d.sky.r.clouds = undefined; window.kept = skyProgram; skyProgram = () => { throw new Error("no"); }; });
ok(!(await look(1, 330)).cloudy && said.some(t => /3D clouds off/.test(t)), "a program that does not compile: the sky goes on without clouds");

ok(!errors.filter(e => !/wasm|WebAssembly/i.test(e)).length, "no errors: " + errors.slice(0, 3));
await browser.close();
srv.close();
done();
process.exit(0);
