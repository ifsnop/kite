/* The third-party libraries the application loads from unpkg and cdnjs, served
   to the browser tests from a LOCAL COPY instead of the live CDN.

   Why: every page of every suite downloaded Leaflet, JSZip, topojson,
   shapefile (and, on demand, geotiff.js, proj4 and html2canvas) from the real
   CDNs, and any hiccup there failed a suite that has nothing to do with it.
   Seen in the CI: `ERR_CONNECTION_RESET` (3 November 2026) and unpkg answering
   `leaflet.css` without `Access-Control-Allow-Origin` (1 December 2026, the
   Pages deploy of #110), which the browser blocks because the tag carries
   `crossorigin` and SRI. Same idea as the OpenStreetMap tiles in `stubTiles`.

   What is still proved: the bytes are the CDN's own, fetched once and checked
   against the `integrity` the application declares before they are kept, and
   the browser checks the SRI again on what it receives, exactly as with the
   real CDN. A suite that wants another answer (tampered content, a failure)
   routes the page, which wins over this context route.

   The copy lives in `tests/.cdn-cache/` (not committed; the CI keeps it with
   actions/cache, keyed by the files that name the libraries). A URL missing
   from it is fetched from the CDN once, with retries, and written atomically,
   so suites running in parallel never read half a file.                    */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const CDN_CACHE = process.env.KITE_CDN_CACHE || path.join(ROOT, "tests", ".cdn-cache");
/* The two CDNs of the Content-Security-Policy (src/index.html) */
export const CDN_RE = /^https:\/\/(unpkg\.com|cdnjs\.cloudflare\.com)\//;
/* A response header that says where the bytes came from (app.mjs checks it) */
export const CDN_COPY_HEADER = "x-kite-cdn-copy";
const TRIES = 4;
const TRY_TIMEOUT_MS = 20000;

/* url → integrity, from what the application itself declares: the tags of the
   shipped HTML and the LAZY_LIBS table. Read once per process.            */
let integrities = null;
export function cdnIntegrities() {
  if (integrities) return integrities;
  integrities = new Map();
  const html = fs.readFileSync(path.join(ROOT, "kitelocal.html"), "utf8");
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(https:[^"]+)"[^>]*?\bintegrity="([^"]+)"/g)) {
    integrities.set(m[1], m[2]);
  }
  for (const m of html.matchAll(/url:\s*"(https:[^"]+)",\s*integrity:\s*"([^"]+)"/g)) integrities.set(m[1], m[2]);
  return integrities;
}

/* Does `buf` match an SRI value ("sha384-… sha512-…": any one is enough)? */
export function matchesIntegrity(buf, integrity) {
  return String(integrity).trim().split(/\s+/).some(tok => {
    const m = /^(sha256|sha384|sha512)-(.+)$/.exec(tok);
    return m && crypto.createHash(m[1]).update(buf).digest("base64") === m[2];
  });
}

const fileFor = url => path.join(CDN_CACHE, crypto.createHash("sha256").update(url).digest("hex"));
const TYPES = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png",
  ".svg": "image/svg+xml", ".json": "application/json" };
const typeOf = url => TYPES[path.extname(new URL(url).pathname)] || "application/octet-stream";

function readCopy(url) {
  try {
    const meta = JSON.parse(fs.readFileSync(fileFor(url) + ".json", "utf8"));
    return { body: fs.readFileSync(fileFor(url)), type: meta.type };
  } catch {
    return null;
  }
}
/* Atomic: another suite may be reading the same file at the same time */
function writeCopy(url, body, type) {
  fs.mkdirSync(CDN_CACHE, { recursive: true });
  const tmp = `${fileFor(url)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, fileFor(url));
  fs.writeFileSync(tmp + ".json", JSON.stringify({ url, type }));
  fs.renameSync(tmp + ".json", fileFor(url) + ".json");
}

async function download(url) {
  let last;
  for (let i = 0; i < TRIES; i++) {
    if (i) await new Promise(r => setTimeout(r, 1000 * 2 ** (i - 1)));
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TRY_TIMEOUT_MS) });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return { body: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") || typeOf(url) };
    } catch (err) {
      last = err;
    }
  }
  throw new Error(`could not download ${url} after ${TRIES} tries: ${last && last.message}`);
}

/* The copy of one URL: from disk, or downloaded once per process (concurrent
   requests share the download). A file that does not match its declared
   integrity is NOT kept: it is served as the CDN gave it, so the browser
   blocks it the way it would block the real CDN, and the reason is printed. */
const pending = new Map();
export function cdnCopy(url) {
  const disk = readCopy(url);
  if (disk) return Promise.resolve(disk);
  if (!pending.has(url)) {
    pending.set(url, download(url).then(got => {
      const want = cdnIntegrities().get(url);
      if (want && !matchesIntegrity(got.body, want)) {
        console.error(`[cdn copy] ${url} does not match its integrity ${want}: not kept`);
        return got;
      }
      writeCopy(url, got.body, got.type);
      return got;
    }).finally(() => pending.delete(url)));
  }
  return pending.get(url);
}

/* The context route: GETs to the two CDNs come from the copy. With CORS open,
   as the CDNs answer, because the tags carry `crossorigin`.
   A route answers even with the context offline (`ctx.setOffline(true)`:
   measured, a routed fetch still got its 200), which would let
   browser/offline.mjs pass without the service worker's cache. So the
   context remembers whether it is offline and the route then fails the
   request the way the network would.                                    */
export async function routeCdn(ctx) {
  let offline = false;
  const setOffline = ctx.setOffline.bind(ctx);
  ctx.setOffline = value => { offline = !!value; return setOffline(value); };
  await ctx.route(CDN_RE, async route => {
    const req = route.request();
    if (req.method() !== "GET") return route.fallback();
    if (offline) return route.abort("internetdisconnected");
    let got;
    try {
      got = await cdnCopy(req.url());
    } catch (err) {
      console.error("[cdn copy] " + err.message);
      return route.abort("failed");
    }
    return route.fulfill({
      status: 200, body: got.body,
      headers: { "content-type": got.type, "access-control-allow-origin": "*",
        "cache-control": "public, max-age=31536000, immutable", [CDN_COPY_HEADER]: "1",
        "access-control-expose-headers": CDN_COPY_HEADER }
    }).catch(() => { /* the page went away meanwhile */ });
  });
}
