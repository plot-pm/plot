---
'plot': patch
---

`plot-release-refs.sh` deletes the remote refs of a delivered plan's merged branches again. `plot-ask.mjs ref-refusal` and the rule `firstRefRefusal` it asks (`packages/domain/src/rules/reapable.ts`) are back, so the script no longer keeps every ref with "the rule could not be asked". `plot-boardctl.sh --status` no longer pipes the board body to the removed `plot-ask.mjs spawner` command.
