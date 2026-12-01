/* ================= ScreenOverlay: a legend fixed to the viewer =================
   A KML <ScreenOverlay> is an image drawn at a place of the SCREEN, not of the
   map: a legend, a logo (`parseScreenOverlay`, 20-kml-geom.js, reads it).
   Asked for after a KMZ whose legend Google Earth showed and KITE dropped
   without a word.

   - It is a node of its own (`screenOverlay`, TREE_SCHEMA 10), one row with its
     checkbox and its opacity, and NO magnifier: it has no place on the map.
   - It is an `L.Layer`, so everything that switches layers on and off
     (rootGroup, the checkbox, the cascade of a folder) works unchanged.
   - Its element is a direct child of the map container, sibling of
     `.leaflet-map-pane` (see «Overlays propios sobre el visor» in
     view-controls-map.md): in a pane it would be dragged with the map and,
     inside `rotatePane`, turned with it. It is placed with CSS alone
     (`screenOverlayCss`), so the viewer being resized needs no code.
   - Under the controls (z-index 700 < 1000): the zoom and tool buttons and the
     attribution (a licence requirement) are never hidden by a legend. The
     one exception, on purpose, is the coordinates box: its corner is lowered
     to 690 (styles.css), because the usual place of a legend is exactly
     there and the legend is content of the file, the readout is not.       */

/* The CSS of an overlay's image. PURE: `screen` = { o, s, z } as
   parseScreenOverlay gives it (a clean one: cleanScreenVec).
   The origin of KML is the LOWER left corner, so the image is put with
   `left`/`bottom` at <screenXY>, and shifted by its own <overlayXY> with a
   `translate` in the units of the image (a percentage is of the image's own
   box): the anchor of the image ends up on that point of the viewer.      */
function screenOverlayCss(screen) {
  const { o, s, z } = screen;
  /* A point of the viewer from an edge; insetPixels counts from the OPPOSITE edge */
  const along = (v, u) => (u === "fraction" ? `${v * 100}%` : u === "pixels" ? `${v}px` : `calc(100% - ${v}px)`);
  /* Where the anchor is in the image, measured from its lower left corner,
     as a shift: to the left by x (so a negative translateX) and DOWN by y
     (translateY grows downwards).                                          */
  const shiftX = (v, u) => (u === "fraction" ? `${-v * 100}%` : u === "pixels" ? `${-v}px` : `calc(-100% + ${v}px)`);
  const shiftY = (v, u) => (u === "fraction" ? `${v * 100}%` : u === "pixels" ? `${v}px` : `calc(100% - ${v}px)`);
  /* -1 is the image's own size and 0 keeps the aspect ratio: both are `auto`
     (with both axes `auto`, the native size; with one set, CSS keeps the ratio) */
  const dim = (v, u) => (v <= 0 ? "auto" : u === "fraction" ? `${v * 100}%` : `${v}px`);
  return {
    left: along(s.x, s.xu),
    bottom: along(s.y, s.yu),
    width: dim(z.x, z.xu),
    height: dim(z.y, z.yu),
    transform: `translate(${shiftX(o.x, o.xu)}, ${shiftY(o.y, o.yu)})`
  };
}

/* What a stored or foreign record may carry */
const SCREEN_DATA_URL = /^data:image\/(?:png|jpeg|gif|bmp|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/* Characters of the data: URL (about 6 MB of image); more is not a legend */
const SCREEN_IMAGE_MAX = 8 * 1024 * 1024;
const SCREEN_NAME_MAX = 200;

/* Validation of a record that is not ours (a saved tree is also taken as such:
   a .kite.json, the paste of another tab). PURE. The clean record or null:
   a bad node is dropped, never the whole tree (like validCogRecord).        */
function sanitizeScreenOverlay(n) {
  if (!n || typeof n !== "object" || typeof n.dataUrl !== "string") return null;
  if (n.dataUrl.length > SCREEN_IMAGE_MAX || !SCREEN_DATA_URL.test(n.dataUrl)) return null;
  const sc = n.screen && typeof n.screen === "object" ? n.screen : {};
  const o = cleanScreenVec(sc.o), s = cleanScreenVec(sc.s), z = cleanScreenVec(sc.z);
  if (!o || !s || !z) return null;
  const opacity = typeof n.opacity === "number" && n.opacity >= 0 && n.opacity <= 1 ? n.opacity : 1;
  const name = typeof n.name === "string" && n.name ? n.name.slice(0, SCREEN_NAME_MAX) : tr("Leyenda");
  return { name, checked: !!n.checked, dataUrl: n.dataUrl, opacity, screen: { o, s, z } };
}

const ScreenOverlayLayer = L.Layer.extend({
  options: { opacity: 1, alt: "" },
  initialize(dataUrl, screen, options) {
    L.setOptions(this, options);
    this._dataUrl = dataUrl;
    this._screen = screen;
  },
  onAdd(map) {
    const wrap = document.createElement("div");
    wrap.className = "kite-screen-overlay";
    const img = document.createElement("img");
    img.alt = this.options.alt;
    img.draggable = false;
    img.src = this._dataUrl;
    Object.assign(img.style, screenOverlayCss(this._screen));
    img.style.opacity = String(this.options.opacity);
    wrap.appendChild(img);
    map.getContainer().appendChild(wrap);
    this._wrap = wrap;
    this._img = img;
  },
  onRemove() {
    if (this._wrap) this._wrap.remove();
    this._wrap = this._img = null;
  },
  /* What the style dialog calls, as with an orthophoto */
  setOpacity(opacity) {
    this.options.opacity = opacity;
    if (this._img) this._img.style.opacity = String(opacity);
    return this;
  },
  /* Asked by the box of a rootGroup (Leaflet's FeatureGroup.getBounds calls it on
     every layer): an image of the screen has no place, so an empty box. */
  getBounds() { return L.latLngBounds([]); }
});

/* The record of a saved overlay (restoring the tree), built disconnected and
   put in rootGroup only if it is ticked, like the other pending records
   (buildImageOverlayRecord). null if it is not valid.                      */
function buildScreenOverlayRecord(n) {
  const clean = sanitizeScreenOverlay(n);
  if (!clean) return null;
  const layer = new ScreenOverlayLayer(clean.dataUrl, clean.screen, { opacity: clean.opacity, alt: clean.name });
  if (clean.checked) layer.addTo(rootGroup);
  return { t: "screenOverlay", name: clean.name, checked: clean.checked, dataUrl: clean.dataUrl,
           opacity: clean.opacity, screen: clean.screen, _layer: layer };
}
