#!/usr/bin/env node
/* Regenerates src/js/75-stars-data.js: the bright stars of the 3D view's night
   sky, EMBEDDED in the product (nothing is asked for at run time, and the
   product works offline).

   Source: the Yale Bright Star Catalogue, 5th revised edition (Hoffleit &
   Warren 1991, «BSC5», 9110 entries), as distributed by the Harvard-Smithsonian
   Center for Astrophysics. It is a printed astronomical catalogue of facts
   (positions and magnitudes); the credit goes in the docs. The host serves a
   certificate for another name, so the file is fetched over plain HTTP and
   checked against the SHA-256 below: a changed or truncated download fails.

   Kept: V magnitude <= MAX_V (what the naked eye sees under a fair sky, and
   enough to fill a screen), brightest first. Each star is 6 bytes:
     RA   uint16  J2000 right ascension, 0..24 h over 0..65535
     Dec  uint16  J2000 declination, -90..+90 deg over 0..65535
     Vmag uint8   (V + 2) * 20      (-1.5 .. 5.2 fits in 11..144)
     B-V  uint8   (B-V + 0.5) * 50  (colour index; 0.6 if the catalogue has none)
   Proper motion is ignored: it is under 0.01 deg in a century for the stars
   kept, far below a pixel.

   Names and constellations (to say what a star under the pointer is, and to
   draw its constellation): d3-celestial by Olaf Frohn (BSD-3-Clause, see its
   LICENSE, reproduced in the manual's credits), pinned to ONE commit and
   checked against a SHA-256 each:
     constellations.json        names (Spanish and English) of the 89 figures
     constellations.bounds.json the official (IAU) limits of each one
     constellations.lines.json  the lines of each figure, as RA/Dec of its stars
     starnames.json + stars.6.json  the IAU proper names (by Hipparcos number)
                                and where each one is, to find it in the Yale list
   Per star, \`info\` holds "proper name|designation|constellation": the proper
   name only if one matches (same place within 0.05 deg and a similar magnitude),
   the designation from the Yale name field (Bayer letter or Flamsteed number,
   else "HR n") and the IAU code of the constellation it lies in, which the limits
   decide: a list of names keeps the historical one (10 UMa is in the Lynx today).

   NOT part of the build (it would make building depend on a network): run it by
   hand (`npm run stars`) when MAX_V changes. `--check` rewrites nothing and
   fails if the file on disk is not what the catalogue gives.            */
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const crypto = require("crypto");

const URL_BSC5 = "http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz";
const SHA256 = "0471ced07fc241e625613baa689b2fa5f4b59fd733f731003e57d2d436036cdb";
const D3_COMMIT = "7e720a3de062059d4c5400a379146a601d9010e0";
const D3_BASE = `https://raw.githubusercontent.com/ofrohn/d3-celestial/${D3_COMMIT}/data/`;
const D3_FILES = {
  "constellations.json": "ab4ae692027cbc042c0d6791a84456a65eb7c55656107fd00c58ff6e55d4d8b2",
  "constellations.bounds.json": "f2e2687af6b20b24567879f838c21874d412efcc93ecc1966be07e78431cc196",
  "constellations.lines.json": "294f66bef5d5cf50b1e17f16d2efa1d97a15131612c68dd935adef6e7373e13c",
  "starnames.json": "19c84bc885f8a97c3b8e1f6a380084c575a9758dedfe35256e911a823ec3a695",
  "stars.6.json": "0297b8fa3adfbce1dc26566f61c4abcc1df4f29c6a28729ca06b56d1c6d25602"
};
const MAX_V = 5.2;
const OUT = path.join(__dirname, "src", "js", "75-stars-data.js");

function download(url) {
  return new Promise((resolve, reject) => {
    (url.startsWith("https") ? https : http).get(url, res => {
      if (res.statusCode !== 200) { reject(new Error("HTTP " + res.statusCode)); return; }
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    }).on("error", reject);
  });
}

/* Fixed-width columns of bsc5.dat (1-based in the catalogue's ReadMe):
   76-77 RAh, 78-79 RAm, 80-83 RAs (J2000), 84 Dec sign, 85-86 DEd, 87-88 DEm,
   89-90 DEs, 103-107 V, 110-114 B-V                                         */
function parse(text) {
  const stars = [];
  for (const l of text.split("\n")) {
    if (l.length < 107) continue;
    const ra = +l.slice(75, 77) + +l.slice(77, 79) / 60 + +l.slice(79, 83) / 3600;
    const dec = (l[83] === "-" ? -1 : 1) * (+l.slice(84, 86) + +l.slice(86, 88) / 60 + +l.slice(88, 90) / 3600);
    const v = parseFloat(l.slice(102, 107));
    const bvText = l.slice(109, 114).trim();
    const bv = bvText === "" ? 0.6 : parseFloat(bvText);
    if (![ra, dec, v, bv].every(Number.isFinite) || v > MAX_V) continue;
    stars.push({ ra, dec, v, bv, hr: +l.slice(0, 4), nameField: l.slice(4, 14) });
  }
  return stars.sort((a, b) => a.v - b.v);
}

/* The Yale name field (columns 5-14): Flamsteed number (3), Greek letter (3),
   its index (1: Alp1, Alp2) and the constellation (3), e.g. " 21Alp And".   */
const GREEK = { Alp: "α", Bet: "β", Gam: "γ", Del: "δ", Eps: "ε", Zet: "ζ", Eta: "η", The: "θ", Iot: "ι", Kap: "κ",
  Lam: "λ", Mu: "μ", Nu: "ν", Xi: "ξ", Omi: "ο", Pi: "π", Rho: "ρ", Sig: "σ", Tau: "τ", Ups: "υ", Phi: "φ",
  Chi: "χ", Psi: "ψ", Ome: "ω" };
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
function designation(star) {
  const f = star.nameField, flam = f.slice(0, 3).trim(), greek = GREEK[f.slice(3, 6).trim()], idx = f.slice(6, 7).trim();
  const con = f.slice(7, 10).trim();
  if (greek) return `${greek}${idx ? SUPERSCRIPT[+idx] : ""} ${con}`;
  if (flam) return `${flam} ${con}`;
  return `HR ${star.hr}`;
}

/* The constellation each star lies in, by the IAU limits. They run along
   parallels and meridians, so the test is done on the RA/Dec plane, with the two
   polar ones closed through their pole. The file rounds the limits a little: a
   star that has a constellation in the lists keeps it unless it is clearly
   (LIMIT_MARGIN degrees) inside another.                                     */
const LIMIT_MARGIN = 0.2;
function limits(d3) {
  return d3["constellations.bounds.json"].features.map(f => {
    const ring = [];
    for (const [lon, lat] of f.geometry.coordinates[0]) {
      let x = lon;
      if (ring.length) x += 360 * Math.round((ring[ring.length - 1][0] - lon) / 360);
      ring.push([x, lat]);
    }
    const first = ring[0][0], last = ring[ring.length - 1][0];
    if (Math.abs(last - first) > 180) {
      const pole = ring[0][1] > 0 ? 90 : -90;
      ring.push([last, pole], [first, pole]);
    }
    return { con: f.id.slice(0, 3), ring }; /* the two parts of the Serpent are one */
  });
}
function insideRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((xi > x) !== (xj > x) && y < (yj - yi) * (x - xi) / (xj - xi) + yi) inside = !inside;
  }
  return inside;
}
function placeInConstellations(stars, d3) {
  const all = limits(d3);
  const at = (ra, dec) => (all.find(l => [-360, 0, 360].some(turn => insideRing(ra + turn, dec, l.ring))) || {}).con;
  for (const s of stars) {
    const ra = s.ra * 15, listed = s.nameField.slice(7, 10).trim() || s.hipCon;
    const con = at(ra, s.dec);
    if (!con) throw new Error(`HR ${s.hr} is in no constellation`);
    const dx = LIMIT_MARGIN / Math.cos(s.dec * Math.PI / 180);
    const clear = [[dx, 0], [-dx, 0], [0, LIMIT_MARGIN], [0, -LIMIT_MARGIN]].every(([x, y]) => at(ra + x, s.dec + y) === con);
    s.con = !listed || clear ? con : listed;
    if (listed && s.con !== listed) console.log(`  HR ${s.hr}: ${listed} in the lists, lies in ${s.con}`);
  }
}

/* Each Yale star is matched to its Hipparcos entry by position, which gives the
   IAU proper name (if any) and, for the ~400 stars whose Yale name field is
   blank, the constellation they are listed in.                                     */
function matchHipparcos(stars, d3) {
  const names = d3["starnames.json"];
  const hip = d3["stars.6.json"].features.filter(f => names[f.id]).map(f => ({
    lon: (f.geometry.coordinates[0] + 360) % 360, lat: f.geometry.coordinates[1], mag: f.properties.mag, info: names[f.id] }));
  for (const s of stars) {
    let best = null;
    for (const h of hip) {
      const dr = ((s.ra * 15 - h.lon + 540) % 360) - 180, dd = s.dec - h.lat;
      const d = Math.hypot(dr * Math.cos(s.dec * Math.PI / 180), dd);
      if (d < 0.05 && Math.abs(s.v - h.mag) < 0.3 && (!best || d < best.d)) best = { d, info: h.info };
    }
    s.proper = best ? best.info.name : "";
    s.hipCon = (best && best.info.c) || "";
  }
}

/* The 89 figures: names and lines (RA in degrees 0..360, Dec; two decimals are
   0.2 pixel at the widest field of view). The Serpent comes in two parts under
   one code and they are joined.                                              */
const clean = t => t.replace(/[\u2000-\u200a]/g, " ");
const round2 = x => Math.round(x * 100) / 100;
function constellations(d3) {
  const out = {};
  for (const f of d3["constellations.json"].features) {
    const lines = out[f.id] ? out[f.id].lines : [];
    out[f.id] = { es: clean(f.properties.es), en: clean(f.properties.en), lines };
  }
  for (const f of d3["constellations.lines.json"].features) {
    for (const line of f.geometry.coordinates) out[f.id].lines.push(line.map(([lon, lat]) => [round2((lon + 360) % 360), round2(lat)]));
  }
  return out;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function encode(stars) {
  const buf = Buffer.alloc(stars.length * 6);
  stars.forEach((s, i) => {
    buf.writeUInt16LE(Math.round(s.ra / 24 * 65536) & 0xffff, i * 6);
    buf.writeUInt16LE(Math.round((s.dec + 90) / 180 * 65535), i * 6 + 2);
    buf.writeUInt8(clamp(Math.round((s.v + 2) * 20), 0, 255), i * 6 + 4);
    buf.writeUInt8(clamp(Math.round((s.bv + 0.5) * 50), 0, 255), i * 6 + 5);
  });
  return buf.toString("base64");
}

function render(stars, cons) {
  const b64 = encode(stars);
  const info = [];
  for (let i = 0; i < stars.length; i += 6) info.push("  " + stars.slice(i, i + 6).map(s => JSON.stringify(`${s.proper}|${designation(s)}|${s.con}`)).join(", "));
  const lines = b64.match(/.{1,120}/g).map(l => `  "${l}"`).join(" +\n");
  return `/* GENERATED by fetch-stars.js (npm run stars): do not edit by hand.
   The ${stars.length} brightest stars of the Yale Bright Star Catalogue (5th ed., Hoffleit &
   Warren 1991), V <= ${MAX_V}, brightest first, 6 bytes each (see the generator for the
   layout), with the proper name, the designation and the constellation of each
   (\`info\`), and the lines of the 89 constellations (d3-celestial, BSD-3-Clause,
   Copyright (c) 2015 Olaf Frohn). Pure data: used by 76-view3d-sky.js.       */
const SKY_STARS = { count: ${stars.length}, maxV: ${MAX_V}, data:
${lines},
  info: [
${info.join(",\n")}
  ] };
const SKY_CONSTELLATIONS = {
${Object.entries(cons).map(([id, c]) => `  ${id}: ${JSON.stringify(c)}`).join(",\n")}
};
`;
}

(async () => {
  const gz = await download(URL_BSC5);
  const sum = crypto.createHash("sha256").update(gz).digest("hex");
  if (sum !== SHA256) throw new Error(`the catalogue does not match its checksum (${sum}); not written`);
  const stars = parse(zlib.gunzipSync(gz).toString("latin1"));
  const d3 = {};
  for (const [name, hash] of Object.entries(D3_FILES)) {
    const buf = await download(D3_BASE + name);
    const got = crypto.createHash("sha256").update(buf).digest("hex");
    if (got !== hash) throw new Error(`${name} does not match its checksum (${got}); not written`);
    d3[name] = JSON.parse(buf.toString("utf8"));
  }
  matchHipparcos(stars, d3);
  placeInConstellations(stars, d3);
  const out = render(stars, constellations(d3));
  if (process.argv.includes("--check")) {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, "utf8") === out;
    console.log(same ? `✓ ${path.basename(OUT)} matches the catalogue (${stars.length} stars)` : `✗ ${path.basename(OUT)} differs from the catalogue`);
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(OUT, out);
  console.log(`✓ ${path.basename(OUT)}: ${stars.length} stars (${out.length} bytes)`);
})().catch(e => { console.error("✗ " + e.message); process.exit(1); });
