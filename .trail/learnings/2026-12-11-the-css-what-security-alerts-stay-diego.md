---
title: The css-what security alerts stay open because the fix needs Node 20.19 and local development is on Node 18
author: Diego
date: 2026-12-11
branch: fix/security-alerts
cost: { minutes: 180, tokens: 2909275 }
id: l-3f752ac4
scope: repo
status: active
src: agent
touches:
  - README.md
  - docs/estudio-seguridad-kite-local.md
  - docs/img/anadir-url.png
  - docs/img/anillos-resultado.png
  - docs/img/arbol-estructura.png
  - docs/img/aviso-movil.png
  - docs/img/barra-herramientas.png
  - docs/img/borrar-capas.png
  - docs/img/cabecera-panel.png
  - docs/img/calculos-geodesicos.png
---

## Decided
Upgrade @xmldom/xmldom to 0.9.12 (closes 14 Dependabot alerts, works on Node 14.6+) but leave the three css-what alerts and the terser one open for now.

## Tried and ruled out
Upgrading linkedom to 0.18.15: it pulls css-select 7 and css-what 8.1.0, which require Node >= 20.19. The project's local baseline is Node 18 (Playwright 1.61.1 is pinned for that reason; only CI runs Node 24), so the test suites would stop running on a maintainer's machine. terser is inside html-minifier-terser 7.2.0, pinned exact because `build.js --check` compares bytes, and the alert (sourcemap sourcesContent leak) does not apply: the build writes no sourcemaps.

## Watch out
Both packages are test/build tooling and never reach kitelocal.html. When the project moves its baseline to Node 20, upgrade linkedom and re-read `npm audit`.

In the code: package.json, package-lock.json.
