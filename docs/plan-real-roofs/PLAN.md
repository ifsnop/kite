# Plan: real roofs and buildings coloured by use or age in the 3D view

Asked for by the user on 2027-01-01: real roofs from the PNOA orthophotos on top of the
extruded buildings, and colour by what the Cadastre knows (main use, year) with style
expressions instead of heavy textures; seamless facade textures to be considered.
**Phases 1 and 3 are implemented** (2027-01-01; how they ended up is in `.claude/rules/view3d.md`); the rest is a plan. The user asked for phase 3 before phase 2. Everything marked «measured» was tried
against the live services that day, with throwaway scripts that are not in the repository.

Read first: `.claude/rules/view3d.md` (buildings, traps), `cadastre.md`, `external-network.md`,
`performance.md`, `tunables.md`. Where this plan and a rule disagree, the rule wins.

## 1. In short

| Phase | What the user gets | Where | Extra download | Recommendation |
|---|---|---|---|---|
| 1 | Buildings coloured by **use** or by **age** | Spain (Cadastre) | +27 % per block | First: small, sure, no new server |
| 2 | **Real roofs and facades**: the IGN's own 3D model of the city | 31 cities of Andalusia, Extremadura and Murcia | ≈ 130 pieces a view | Second: the best result for the least code |
| 3 | **Real roofs**: the PNOA on the top face of each building | Spain (Cadastre), and anywhere in Spain with OpenStreetMap | the PNOA tiles | Third, after a trial (4.2) |
| 4 | Facades with **windows**, by floors, without images | wherever the floors are known | none | Last, and optional |

The user's idea holds, with two corrections that the measurements impose:

1. **The PNOA is not exact everywhere.** Only part of it is a *true orthophoto*. In the rest a
   roof appears displaced, the more the taller the building (2.2).
2. **MapLibre cannot put a raster on the top face of an extrusion**, and its pattern is measured
   in screen pixels, not in metres (2.3, 2.4). Phases 3 and 4 need a shader of ours.

And one find that changes the order: the IGN already publishes the textured cities (2.1).

## 2. What was found

### 2.1 The IGN serves whole cities in 3D (measured)

`https://servicios3d.idee.es/pnoa-ma/json/tileset.json`: «Ortoimágenes verdaderas del PNOA – 3D
Tiles», a mesh of the surface with the true orthophoto on it (roofs, facades, trees, streets).

- CORS `*`, no key. The true orthophotos are published as «PNOA 2025 CC-BY 4.0 scne.es»; neither
  the page of the 3D service nor the catalogue states a licence for the 3D service itself: **to be
  confirmed with the IGN** before using it.
- **31 cities in the index today**: Almería, Cádiz, Córdoba, Granada, Huelva, Jaén, Málaga, Sevilla,
  Badajoz, Cáceres, Murcia, Cartagena and nineteen smaller ones. **Not Madrid, Barcelona or
  Valencia.** The page announces cities of over 50,000 inhabitants, so the index must be READ,
  never copied into the code.
- **The deck.gl that KITE already loads reads it** (`Tile3DLayer`, with its loader inside): no
  new library. A page of thirty lines drew the centre of Sevilla with MapLibre in 8 s (software
  WebGL): 135 pieces, 73 MB once decoded. See `sevilla-ign-3d.jpg`.
- **Its heights are above sea level**, although the format says ellipsoid: in the piece of the
  cathedral the lowest points are at 9.5 m and the highest at 97 m (with ellipsoidal heights
  they would be some 50 m higher). They go with the terrain and the layers of KITE as they are.

![The centre of Sevilla drawn by the trial page from the IGN's 3D Tiles](sevilla-ign-3d.jpg)

### 2.2 How well the PNOA fits the footprints (measured)

The Cadastre's parts of five floors or more drawn over the same PNOA tiles KITE uses (zoom 19):

| Place | Date, cell | Displacement of the roof |
|---|---|---|
| Sevilla, 8-13 floors | 2025-06, 0.15 m | none that can be seen: it is a true orthophoto |
| Madrid, Callao, 6-9 floors | 2023-07, 0.25 m | about 4 m |
| Madrid, a tower of 58 floors | 2023-07, 0.25 m | about 42 m: the footprint holds the facade, not the roof |

![Sevilla: the footprints match the roofs](pnoa-sevilla.jpg)
![Madrid, a tower of 58 floors: the roof is 42 m away from its footprint](pnoa-madrid-tower.jpg)

- The direction and the size depend on where each photograph was taken from, which no service
  tells: **it cannot be corrected by a formula**.
- The service that says the date and the cell (`OI.MosaicElement`) does not say whether it is a true
  orthophoto. The boxes of the 31 cities of 2.1 do, in practice.
- Shadows are part of the photograph: in the 3D sky of KITE they will not follow its sun.

### 2.3 What MapLibre 5.24.1 can and cannot do (read in its code)

- `fill-extrusion-color` takes expressions per building: phase 1 is a change of one property.
- `fill-extrusion-vertical-gradient` is **one switch for the whole layer**, not per building. It is on
  by default and KITE already uses it.
- There is no property for a raster on the top face. The buildings of the view are MapLibre's;
  the volumes of the user are deck.gl's, in the same WebGL context, so they hide each other.

### 2.4 `fill-extrusion-pattern`: not recommended

- Width and height must be powers of two, as the user said.
- **The pattern is scaled in pixels of the zoom level, not in metres** (`u_height_factor`, `u_scale`): at
  each zoom level the same image covers half the metres. Windows would double in size against
  the building while zooming, and could never match the floors.
- It covers the **roof** too, and it replaces the colour: with it there is no use or age.

### 2.5 The Cadastre: use and year (measured)

- They come in `bu:Building` (`currentUse`, `dateOfConstruction`, `conditionOfConstruction`, dwellings, floor
  area), not in the `bu:BuildingPart` KITE asks for. They join by the 14 characters of the
  cadastral reference: 81 of 81 in the Puerta del Sol, 69 of 70 in Villaverde.
- **A second request per block**: both types in one are refused («TYPENAMES not supported»). The Sol
  block: 388 KB and 8.5 s, on top of 1.4 MB and 4.3 s for the parts.
- Uses seen: `1_residential`, `3_industrial`, `4_1_office`, `4_2_retail`, `4_3_publicServices`. The INSPIRE list also
  has `2_agriculture`. One use per building: the main one, so the shops under the flats are not told.
- **The year needs checking**: one building of Sol says 979. `beginning` and `end` differ in some
  (1920-2016): a rebuilt building takes the colour of its **last work**, `end` (decision 3).
- OpenStreetMap's tiles bring neither use nor year: phase 1 is only for the Cadastre.

### 2.6 Free textures

- **ambientCG**: CC0, some forty facades. **Poly Haven**: CC0, walls but no facades category.
- **Poliigon**: ruled out. Its terms do not allow its assets in open source projects.
- Each 256 × 256 JPEG is some 20-30 KB (estimate), a third more once embedded in the HTML file;
  `kitelocal.min.html` weighs 1.09 MB. Loading them from their servers would add a server to the
  security study and fail offline. **Windows drawn by the shader weigh nothing** and are in metres.

## 3. Design

### Phase 1. Colour by use or by age
- Properties › Data sources, under the source of the buildings: **«Color de los edificios»**: Neutro
  (today's, and the one to begin with) · Por uso · Por antigüedad. Enabled only with the Cadastre, and it says why.
- The second request is made **only when a colour is chosen**, after the parts, with the same queue,
  limits and retries; the block is drawn in the neutral colour first and repainted when it comes.
- Pure and tested: `parseBuildingInfo` (reference → use, year; the year is that of `end`, an integer between 1000
  and the current one, anything else is «no data») and the two expressions (`match`, `step`).
- The age is the year of the last work, so the setting, the legend and the card must say so («año de
  construcción o de la última reforma»): a building of 1920 rebuilt in 2016 is shown as new.
- A **legend** in the view, or the colours say nothing. Palettes that colour-blind people can
  tell apart, checked with the sun's shading; «no data» has its own grey.
- The card under the pointer, when it is switched on, adds use and year.
- Trap: the colour must change with the `id` of each feature, never with `promoteId` (see `view3d.md`).

### Phase 2. The cities of the IGN
- A third source in `BUILDING_SOURCES`: **«IGN, ciudades en 3D»**. Inside a city, its mesh. Outside,
  the Cadastre's blocks (decision 2).
- It reads the index once per session and picks the city by its box; the addresses of the index
  are foreign input: same server, `https:`, and nothing else.
- The mesh **replaces** the extrusions inside the city: both at once would fight for the same place.
- To be tried first: the mesh brings its own streets, and the MDT05 may come up through them. Ways
  out, in order: lower the terrain under the city a little; no drape inside the box of the city.
- A cap on memory (`maximumMemoryUsage`) and on detail (`maximumScreenSpaceError`), both settings.
- No use, year or name under the pointer: it is a mesh, it does not know of buildings.
- The terrain exaggeration (×2…×5) does not reach the mesh: with one on, the extrusions are drawn.

### Phase 3. The PNOA on the roofs
**Done**, with way 1 and only for the Cadastre. The trial of 4.2, in the Puerta del Sol (16 blocks,
8,913 parts, no graphics card): **+18 % per frame** with the roofs on, switched on and off six times in
a row (the limit was +30 %); 109 MB of graphics memory. Ways 2 and 3 were not needed. Two things below
turned out otherwise: the roof goes at the SAME height as the building, not some centimetres
over it, and a photograph takes up what its buildings take up, up to 1536 pixels a side.

- Only the **top face**: the extrusion stays as it is, and a flat polygon with the photograph goes
  some centimetres over it, at the same height and on the same ground as the building.
- Three ways, to be tried in this order on a real block, and then only one stays:
  1. deck.gl's `SolidPolygonLayer` with the texture added to its shader: it already triangulates the
     footprints, and the position gives the pixel of the photograph. **The likely one.**
  2. deck.gl's `TerrainExtension` (in the bundle): less code, but it also paints the walls.
  3. A MapLibre custom layer: full control, and a triangulator and a shader of ours to maintain.
- One texture per block of 230 m: 16 tiles of zoom 19 make 1024 × 1024 pixels, 4 MB on the card;
  64 MB with the sixteen blocks. The tiles are those of the base map: the browser has many already.
- **Displacement** (decision 4): photograph up to a number of floors (a
  setting, 10 to begin with) and the plain colour above it, except inside the 31 cities.
- Trap: MapLibre stands each building on the ground of its centre, and that ground changes when
  terrain of more detail arrives: roofs must be put again then, or they come loose.

### Phase 4. Windows
- In the same shader as phase 3, if its way 1 or 3 wins: a window every 3 m along the wall and one row
  per floor, in tones of the colour of the building; lit at random at night. No images.
- Out of reach if phase 3 is not done: it is not worth a shader of its own.

## 4. How it is checked

1. **Node**: the parsers on real answers (Sol and Villaverde, cut down; one with the year 979), the
   expressions, the choice of city, the addresses accepted.
2. **Trial before phase 3**: one block of Sevilla and one of Madrid, with the three ways. It measures
   milliseconds per frame, memory and whether the roof moves against the walls when the camera turns.
   **If no way stays under +30 % per frame without a graphics card, phase 3 is not done.**
3. **Browser**: with the services simulated: the second request is not made in neutral; a block whose
   use fails stays neutral; changing the source removes everything of the one before.
4. **A machine with a graphics card**: KITE's 3D has never been measured on one. The user's would do.

Documents: manual 7.19 and Properties, with one figure per phase; security study 4.1 and Annex A
(`servicios3d.idee.es` is new; the Cadastre gets one more query); README; the what's-new window;
`view3d.md`. Credits: «PNOA… CC BY 4.0 scne.es» on the roofs, the IGN on the cities.

## 5. Decided with the user (2027-01-01)

1. **Order**: phases 1, 3, 2 and 4 (3 before 2 at the user's request, for Madrid), one pull request each; it can stop after any of them.
2. **Outside the cities** of the IGN, with that source chosen: the Cadastre's blocks.
3. **A rebuilt building** (1920-2016) takes the colour of the **last work**, not of the original year.
   (The original year was proposed; the user chose the other.)
4. **Where the photograph leans**: roofs up to a number of floors (10 to begin with, a setting) and the plain
   colour above it; no limit inside the cities with a true orthophoto.
5. **All of it off to begin with**: each phase adds traffic to public servers.

## 6. Ruled out

- **`fill-extrusion-pattern`** for facades: 2.4.
- **Poliigon**: its terms (2.6).
- **The facade photograph of the Cadastre** (`documentLink` of each building): one oblique photograph per
  building, with cars and trees; it is no texture. It could be a link in the card some day.
- **Correcting the displacement** of the PNOA by formula: 2.2.
- **Google's photorealistic 3D Tiles**: a key and a fee, and the terms do not allow keeping the data.
