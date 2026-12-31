---
title: "Any line gets hours from «Poner horas…»: typed in the browser's time zone, stored in UTC, and said to be calculated"
author: Diego
date: 2026-12-31
branch: feat/track-hours
cost: { minutes: 18, tokens: 213018 }
id: l-0f3fd77b
scope: repo
status: active
src: agent
touches:
  - docs/img/capturas.json
  - docs/img/track-tiempo.png
  - docs/manual-usuario-kite-local.md
  - kitelocal.html
  - kitelocal.min.html
  - src/js/04-i18n-en.js
  - src/js/10-map.js
  - src/js/68-whats-new.js
  - src/js/76-view3d-sky.js
  - src/js/78-track-time.js
---

## Decided
With the user: no new tree category and no «add track» button. A line or a measured route gets hours from its context menu or its properties: a start, plus a constant speed or an arrival, shared out by distance. Hours are typed in the time zone of the browser, the window names it, and they are stored in UTC. An hour written without a zone in the list of points follows the same rule; what a file brought is never converted.

A measured route has nowhere to keep hours, so a new line with its points is created and the route stays as it was. The speed starts empty: a made-up value would be accepted without looking.

In the code: src/js/79-track-hours.js; `readPointsList` in 43-points-editor.js.

## Tried and ruled out
Taking any fourth column of a pasted list as hours in a line that has none: «1200» is a valid year for the pattern of KML dates, and lists from elsewhere bring speeds or names there. It counts only if some value has a date with its hour.

## Watch out
- A line drawn in the application is the layer itself, with no group around it and no Feature: code written for imported tracks does not see it until a reload.
- The screenshot script replaces every visible date with a fixed one: a figure whose dates must add up is taken without that step.
- A GeoJSON dropped in a browser test waits for the name window; use a KML for a quick polygon.
