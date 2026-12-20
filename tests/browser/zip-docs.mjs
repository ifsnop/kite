/* A .zip with several documents (KML and KMZ files, in folders: what berta-web
   writes): the folders of the zip become folders of the tree and each document goes
   in as if it had been dropped there.

   1) The tree: a row for the zip, a folder per directory (nested ones too), the
      KMZ at the root of the zip beside them, and each KMZ's own Document folder
      with its placemark inside. The macOS `__MACOSX` forks are not KMZ files.
   2) A KMZ that cannot be read is told by its path and the others still load.
   3) Nothing readable at all: the error says so, and no empty zip row stays.
   4) A zip with nothing useful: the message names .kml, .kmz and .shp.
   5) The declared uncompressed size of ALL the KMZ together counts against the
      limit of Propiedades: each one alone passes, together they do not.
   6) A zip with ONE KML of its own is still a KMZ with another name (unchanged), and
      the macOS `__MACOSX/._doc.kml` fork beside it is not mistaken for the document.
   7) Several KML (alone, or mixed with KMZ), in folders, are all loaded.
   8) A zip with a single KMZ is loaded as a tree too (one row for the zip).       */
import { launch, serve, openApp, reporter, READABLE } from "./_browser.mjs";

const { ok, done } = reporter("BROWSER ZIP WITH DOCUMENTS TESTS OK");
const browser = await launch();
const srv = await serve(READABLE, 8962);
const { page, errors } = await openApp(browser, srv.url, { viewport: { width: 1400, height: 900 } });

const msgs = () => page.evaluate(() => msgLog.map(m => m.text));
/* The tree as nested { n: name, k: children }, folders and files only (the rows of layers are leaves) */
const shape = () => page.evaluate(() => {
  const walk = li => ({ n: li._name, k: li._isContainer ? [...nodeUl(li).children].filter(c => c.tagName === "LI" && c._name !== undefined).map(walk) : [] });
  return [...rootUl.children].filter(c => c._name !== undefined).map(walk);
});
const find = (nodes, ...path) => path.reduce((n, name) => n && (Array.isArray(n) ? n : n.k).find(c => c.n === name), nodes);

/* Builds a zip in the page from { path: kmzSpec | string } and drops it. A kmzSpec is
   { name, doc, padHex } (a Document called `doc` with a point; `padHex` x 512 random bytes
   as hex in a comment so it weighs something) or a plain string for raw bytes. */
const dropZip = (zipName, files) => page.evaluate(async ([zipName, files]) => {
  const zip = new JSZip();
  for (const [path, spec] of Object.entries(files)) {
    if (typeof spec === "string") { zip.file(path, spec); continue; }
    let pad = "";
    if (spec.padHex) {
      const b = new Uint8Array(spec.padHex * 512);
      for (let i = 0; i < b.length; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(i + 65536, b.length)));
      pad = "<!-- " + [...b].map(x => x.toString(16).padStart(2, "0")).join("") + " -->";
    }
    const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${spec.doc}</name>`
      + `<Placemark><name>${spec.pt}</name><Point><coordinates>-3.7,40.4,0</coordinates></Point></Placemark>${pad}</Document></kml>`;
    if (spec.plain) { zip.file(path, kml); continue; }
    const inner = new JSZip(); inner.file("doc.kml", kml);
    zip.file(path, await inner.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
  }
  const bytes = await zip.generateAsync({ type: "uint8array" });
  await handleDroppedFiles([new File([bytes], zipName)]);
}, [zipName, files]);

/* ---------- 1. The tree ---------- */
await dropZip("berta-prueba.zip", {
  "Norte/Radar/a.kmz": { doc: "Cobertura A", pt: "Punto A" },
  "Norte/b.kmz": { doc: "Cobertura B", pt: "Punto B" },
  "c.kmz": { doc: "Cobertura C", pt: "Punto C" },
  "__MACOSX/Norte/._b.kmz": "resource fork, not a KMZ"
});
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "Cobertura C"));
let tree = await shape();
ok(tree.length === 1 && tree[0].n === "berta-prueba", "one row for the zip, without its extension: " + JSON.stringify(tree.map(t => t.n)));
const top = tree[0];
ok(top.k.map(c => c.n).sort().join() === "Cobertura C,Norte", "at its root: the folder Norte and the KMZ of the root: " + JSON.stringify(top.k.map(c => c.n)));
ok(!!find(top, "Norte", "Radar", "Cobertura A"), "Norte/Radar/a.kmz is inside Norte > Radar");
ok(!!find(top, "Norte", "Cobertura B"), "Norte/b.kmz is inside Norte, beside Radar");
ok((await msgs()).filter(m => /\.kmz»: 1 elemento\(s\) cargado\(s\)/.test(m)).length === 3, "each KMZ came in with its placemark (one summary per KMZ): " + (await msgs()).filter(m => /\.kmz»/.test(m)).join(" | "));
ok(!JSON.stringify(tree).includes("MACOSX") && !JSON.stringify(tree).includes("._b"), "the macOS resource fork is ignored");
const checks = await page.evaluate(() => {
  const li = [...document.querySelectorAll("#tree li")].find(x => x._name === "berta-prueba");
  return li.querySelector("input[type=checkbox]").checked;
});
ok(checks === true, "the folders reflect that what is inside is switched on: " + checks);
ok(!(await msgs()).some(m => /No se pudo cargar/.test(m)), "no failure reported");

/* ---------- 2. One bad KMZ does not stop the rest ---------- */
await page.evaluate(() => { msgLog.length = 0; });
await dropZip("mezcla.zip", {
  "uno/bueno.kmz": { doc: "Bueno", pt: "Punto bueno" },
  "uno/roto.kmz": "this is not a zip file",
  "dos/otro.kmz": { doc: "Otro", pt: "Punto otro" }
});
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "Otro"));
tree = await shape();
const mix = tree.find(t => t.n === "mezcla");
ok(!!find(mix, "uno", "Bueno") && !!find(mix, "dos", "Otro"), "the good ones loaded on both sides of the bad one");
const bad = (await msgs()).find(m => /roto\.kmz/.test(m));
ok(!!bad && /uno\/roto\.kmz/.test(bad) && /mezcla\.zip/.test(bad), "the bad one is told by its path and its zip: " + bad);

/* ---------- 3. Nothing readable: no empty row ---------- */
const rowsBefore = (await shape()).length;
await page.evaluate(() => { msgLog.length = 0; });
await dropZip("todos-rotos.zip", { "a/x.kmz": "garbage", "a/y.kmz": "more garbage" });
await page.waitForFunction(() => msgLog.some(m => /todos-rotos\.zip/.test(m.text) && /ningún KML ni KMZ/.test(m.text)));
ok((await shape()).length === rowsBefore && !(await shape()).some(t => t.n === "todos-rotos"), "no row is left for a zip with no readable KMZ");

/* ---------- 4. A zip with nothing useful ---------- */
await page.evaluate(() => { msgLog.length = 0; });
await dropZip("nada.zip", { "texto.txt": "hello" });
await page.waitForFunction(() => msgLog.some(m => /nada\.zip/.test(m.text)));
ok((await msgs()).some(m => /\.kml, \.kmz ni \.shp|\.kml, \.kmz or \.shp/.test(m)), "the message names .kml, .kmz and .shp: " + (await msgs()).join(" | "));

/* ---------- 5. The limit counts ALL the KMZ together ---------- */
await page.evaluate(() => { kmzMaxUncompressedMB = 1; msgLog.length = 0; });
await dropZip("pesados.zip", {
  "p/a.kmz": { doc: "Pesado uno", pt: "Punto uno", padHex: 700 },
  "p/b.kmz": { doc: "Pesado dos", pt: "Punto dos", padHex: 700 }
});
await page.waitForFunction(() => msgLog.some(m => /pesados\.zip/.test(m.text)));
tree = await shape();
const heavy = tree.find(t => t.n === "pesados");
ok(!!heavy && !!find(heavy, "p", "Pesado uno"), "the first one (in name order) fits and loads");
ok(!heavy || !find(heavy, "p", "Pesado dos"), "the second one goes over the limit of all of them together and does not");
ok((await msgs()).some(m => /pesados\.zip/.test(m) && /demasiado descomprimidos|too large uncompressed|Propiedades|Properties/.test(m)), "and the notice says why: " + (await msgs()).filter(m => /pesados/.test(m)).join(" | "));
await page.evaluate(() => { kmzMaxUncompressedMB = 500; });

/* ---------- 6. A zip with a KML of its own is a KMZ with another name ---------- */
const rows = (await shape()).length;
await dropZip("kmz-disfrazado.zip", { "doc.kml": `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Un solo KMZ</name><Placemark><name>Punto solo</name><Point><coordinates>-3.7,40.4,0</coordinates></Point></Placemark></Document></kml>` });
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "Un solo KMZ"));
tree = await shape();
ok(tree.length === rows + 1 && tree.some(t => t.n === "Un solo KMZ") && !tree.some(t => t.n === "kmz-disfrazado"), "as before: its own tree, no extra row for the zip");

/* The macOS fork of the document is not the document, even if it comes first in the archive */
const rows2 = (await shape()).length;
await dropZip("con-mac.zip", { "__MACOSX/._doc.kml": "AppleDouble resource fork, not XML",
  "doc.kml": { plain: true, doc: "Con restos de Mac", pt: "Punto mac" } });
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "Con restos de Mac"));
tree = await shape();
ok(tree.length === rows2 + 1 && !tree.some(t => t.n === "con-mac"), "one KML plus a macOS fork is still one KMZ with another name: " + JSON.stringify(tree.map(t => t.n)));

/* ---------- 7. Several KML, alone or with KMZ, in folders ---------- */
await page.evaluate(() => { msgLog.length = 0; });
await dropZip("varios-kml.zip", {
  "Norte/a.kml": { plain: true, doc: "KML A", pt: "Punto kml A" },
  "Sur/Costa/b.kml": { plain: true, doc: "KML B", pt: "Punto kml B" },
  "Sur/c.kmz": { doc: "KMZ C", pt: "Punto kmz C" },
  "d.kml": { plain: true, doc: "KML D", pt: "Punto kml D" }
});
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "KML D"));
tree = await shape();
const several = tree.find(t => t.n === "varios-kml");
ok(!!several && several.k.map(c => c.n).sort().join() === "KML D,Norte,Sur", "the zip row holds the folders and the KML of its root: " + JSON.stringify(several && several.k.map(c => c.n)));
ok(!!find(several, "Norte", "KML A") && !!find(several, "Sur", "Costa", "KML B") && !!find(several, "Sur", "KMZ C"),
  "every KML and KMZ is in the folder of its directory");
ok((await msgs()).filter(m => /: 1 elemento\(s\) cargado\(s\)/.test(m)).length === 4, "four documents, four summaries: " + (await msgs()).join(" | "));

/* ---------- 8. A zip with one KMZ only ---------- */
await dropZip("solo-uno.zip", { "carpeta/unico.kmz": { doc: "Único", pt: "Punto único" } });
await page.waitForFunction(() => [...document.querySelectorAll("#tree li")].some(x => x._name === "Único"));
tree = await shape();
ok(!!find(tree.find(t => t.n === "solo-uno"), "carpeta", "Único"), "a lone KMZ keeps its folder under a row for the zip");

ok(errors.length === 0, "no errors: " + errors.join(" | "));
await browser.close();
srv.close();
done();
