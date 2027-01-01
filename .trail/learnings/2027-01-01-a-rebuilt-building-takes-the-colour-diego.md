---
title: "A rebuilt building takes the colour of its last work, not of its original year"
author: Diego
date: 2027-01-01
branch: docs/plan-real-roofs
cost: { minutes: 1, tokens: 2412 }
id: l-d8c567b5
scope: repo
status: active
src: agent
touches:
  - docs/pendientes-y-propuestas-kite-local.md
  - docs/plan-real-roofs/PLAN.md
  - docs/plan-real-roofs/pnoa-madrid-tower.jpg
  - docs/plan-real-roofs/pnoa-sevilla.jpg
  - docs/plan-real-roofs/sevilla-ign-3d.jpg
---

## Decided
In the colouring by age of the 3D buildings, a building with two dates in the Cadastre takes the colour of the last work. The user chose it over the proposal, which was the original year. Whatever shows the age has to say «built or last rebuilt», or an old building looks wrongly dated.
The user accepted the rest of the plan: the four phases in order with one pull request each, the Cadastre outside the IGN's cities, photographed roofs only up to ten floors where the photograph leans, and everything off to begin with. In the code: `dateOfConstruction`, its `end` and not its `beginning`.

## Tried and ruled out
- The original year as the age: proposed, and the user said no.

## Watch out
- The two dates are the same in most buildings, so a mix-up does not show unless a rebuilt one is in the test data.
