---
title: CodeQL runs from its own workflow so the generated copies of the product can be left out
author: Diego
date: 2026-12-15
branch: ci/codeql-advanced
cost: { minutes: 8, tokens: 4619 }
id: l-c4cb1b00
scope: repo
status: active
src: agent
touches:
  - kitelocal.html
  - kitelocal.min.html
  - sw.js
---

## Decided
CodeQL (code scanning) runs from `.github/workflows/codeql.yml` with `.github/codeql/codeql-config.yml`, which ignores `kitelocal.html`, `kitelocal.min.html` and `sw.js`. GitHub's default setup was switched off (2026-12-16, with the maintainer's approval).

## Tried and ruled out
Dismissing the alert each time: it comes back as a NEW alert whenever the build changes the generated file (new fingerprint), and the CodeQL check of the pull request goes red (#118, #119, `js/xss-through-dom` on the innerHTML of the translation dictionaries, a false positive). Rewriting `innerHTML` with a `template` to please the scanner: it is flagged the same and makes correct code worse. The default setup cannot exclude paths.

## Watch out
Never turn the default setup on again while the workflow exists: CodeQL refuses the analyses of an advanced setup when the default one is enabled. Anything GENERATED that is committed belongs in the ignore list of the config file. The analysis still covers `src/` and `tests/`; alerts dismissed on `tests/` stay dismissed while their code does not change.

In the code: .github/workflows/codeql.yml, .github/codeql/codeql-config.yml, .claude/rules/build-and-release.md.
