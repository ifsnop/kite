---
title: "A GeoTIFF that defines its own projection is read like libgeotiff does, but a missing origin is rejected instead of taken as 0°"
author: Diego
date: 2026-11-30
branch: feat/cog-user-defined-crs
cost: { minutes: 32, tokens: 463967 }
id: l-347b9b4f
scope: repo
status: active
src: agent
touches:
  - src/js/64-cog.js
  - tests/browser/cog.mjs
  - tests/cogtest.js
  - tests/browser/_tiff.mjs
---

## Decided
A GeoTIFF with no EPSG code (ProjectedCSType 32767) that defines its projection through GeoKeys is now drawn, from a closed list: 11 methods (tmerc, merc, lcc 1SP/2SP, laea, aea, aeqd, stere, polar stere, sterea, eqc) on WGS84 or ETRS89, in metres or feet. Prompted by a radar coverage (sesolles_1000ft.tif, stereographic centred on 40.5 N 3.5 W) that Google Earth opened and KITE rejected as "not georeferenced". The user chose the common set over stereographic-only, and allowed the file as a test fixture.
Parameters follow libgeotiff's GTIFFetchProjParms fallbacks per method, so the image lands where GDAL / QGIS / Google Earth put it. Deliberate difference: libgeotiff takes a missing origin or standard parallel as 0°; here that rejects the file (it would be a guess). Missing false easting/northing = 0, missing scale = 1.

## Tried and ruled out
One shared fallback order for every method: libgeotiff's differ (stereographic reads only ScaleAtNatOrigin, polar stereographic reads StraightVertPoleLong first), and merging them would move some images.
ED50 for a user-defined projection: its Spanish towgs84 parameters are wrong for a projection that can be anywhere.

## Watch out
proj4 wants +x_0/+y_0 in METRES even with +to_meter: a false origin in feet must be converted. Polar stereographic follows GDAL's SetPS: origin on a pole = variant A (k); another latitude with scale 1 = variant B (lat_ts); anything else has no PROJ equivalent and is rejected.
geotiff.js 2.1.3 getGeoKeys() returns a scalar for a key with count 1 (a GeoDoubleParams entry too).

In the code: src/js/64-cog.js (cogUserCrs, cogCrs, COG_USER_METHODS), tests/cogtest.js, tests/browser/cog.mjs section 12, tests/browser/_tiff.mjs (geo.user), tests/fixtures/sesolles_1000ft.tif.
