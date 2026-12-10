---
title: A new rule file under .claude/rules is ignored by git and must be added with force
author: Diego
date: 2026-12-09
branch: feat/screening-core
cost: { minutes: 33, tokens: 246813 }
id: l-be801a98
scope: repo
status: active
src: agent
touches:
  - src/js/73-screening.js
  - tests/screening.js
  - CLAUDE.md
  - tests/statics.js
---

## Decided
Rule files for a new subsystem are still written under `.claude/rules/` and listed in the CLAUDE.md index, but they are committed with `git add -f`, because the folder is ignored.

## Tried and ruled out
Plain `git add -N` / `git add` on the new rule: git refuses the whole command (it prints "paths are ignored by one of your .gitignore files") and nothing else on the same line gets staged either, so the failure is easy to miss when files are listed together.

## Watch out
- `.gitignore` line 6 ignores `.claude/`, yet every existing rule is tracked (they were force-added), so `git status` never shows a new rule as untracked: it looks like it was forgotten.
- Check with `git check-ignore -v .claude/rules/<file>.md` before committing; a PR that adds a code file and its rule must stage the rule separately with `-f`.
- A new top-level name in src/js that uses a browser global not yet in `GLOBALS` (e.g. `Int32Array`, `new Array`) fails `tests/statics.js`; either avoid it or add the global there with a comment.

In the code:
- `.gitignore:6`, `.claude/rules/screening.md`, `tests/statics.js` (`GLOBALS`).
