---
title: "Browser tests serve the CDN libraries from a local copy of the CDN's own bytes instead of retrying failed suites"
author: Diego
date: 2026-12-01
branch: test/cdn-libs-local-copy
cost: { minutes: 10, tokens: 82298 }
id: l-6bce964f
scope: repo
status: active
src: agent
touches:
  - docs/estudio-seguridad-kite-local.md
  - docs/img/anadir-url.png
  - docs/img/anillos-resultado.png
  - docs/img/arbol-estructura.png
  - docs/img/aviso-movil.png
  - docs/img/barra-herramientas.png
  - docs/img/borrar-capas.png
  - docs/img/buscador-lugares.png
  - docs/img/cabecera-panel.png
  - docs/img/calculos-geodesicos.png
---

## Decided
The browser suites no longer download Leaflet, JSZip, topojson, shapefile, geotiff.js, proj4 and html2canvas from unpkg/cdnjs: a context route answers from a local copy, downloaded once and kept only if it matches the integrity the app declares. Chosen by the user after a Pages deploy failed because unpkg served leaflet.css without CORS headers (1 Dec 2026), on top of an ERR_CONNECTION_RESET failure (3 Nov).

## Tried and ruled out
Retrying a suite that fails with a CDN network error: simpler, but it can hide a real failure and keeps every run dependent on the CDNs.

## Watch out
A Playwright route answers even when the context is offline (ctx.setOffline(true)): without a guard, offline.mjs would pass without the service worker's cache. The copy wraps setOffline and fails CDN requests while offline. Requests made by the service worker also go through the context route.
The Pages deploy uploads the whole workspace, so the CI keeps the copy in runner.temp, never inside the repo.

In the code: tests/browser/_cdn.mjs (routeCdn, cdnCopy, matchesIntegrity), stubTiles in tests/browser/_browser.mjs, KITE_CDN_CACHE and actions/cache in .github/workflows/{tests,deploy-pages,release}.yml, checks in tests/lazylibs.js and tests/browser/app.mjs.
