# The shipped prose says slice

> Both plan templates and 13 shipped `SKILL.md` files teach `wave` for the object the binding spec calls a Slice, and the shipped template carries the old word into every adopting repo.

## Status

- **State:** Released
- **Type:** docs
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3797
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3798 merged
- **Started:** 2026-12-01, Jan Wloka, `docs/the-plan-templates-say-slice`
- **Started:** 2026-12-01, Jan Wloka, `docs/reslice-and-pulse-say-slice`
- **Started:** 2026-12-01, Jan Wloka, `docs/the-other-skills-say-slice`
- **Started:** 2026-12-01, Jan Wloka, `docs/a-gate-keeps-the-prose-on-slice`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- The plan templates and the shipped skills say *slice* for one branch of one plan, and keep *wave* only for the fleet's cross-plan cohort. The template comment under `## Slices` now states the real order rule: one branch per slice, each slice waits on every slice above it.

<!-- Board impact: none. Prose only; no parsed syntax, wire key or script output changes. -->

## Motivation

`CLAUDE.md` binds the vocabulary: a Slice holds exactly one branch and belongs to one plan; a Wave is the fleet's cohort, spans plans, and is persisted nowhere (`DESIGN-slice.md` §1). The template comment under `## Slices` says *"branches under one ### subheading may run concurrently"* and tells authors to add `### Wave 3`. That contradicts the spec twice: a slice holds one branch, and `sliceVerdicts` (`packages/domain/src/rules/eligible.ts`) folds over the slices in heading order, so a slice is eligible only when every prior slice is complete.

Measured on `origin/main` at `3fa80163e`, 2026-11-30:

- Template lines: `skills/plot/templates/plan.md:55-60` and `.plot/templates/plan.md:82-87` hold the comment, as the issue says. `plot-reslice/SKILL.md:21` holds *"a wave holds exactly one branch"*, as the issue says.
- `grep -oiw 'waves\?'` over `skills/*/SKILL.md`: 145 words in 13 files. `grep -ci wave` (lines): 112. Substring `wave`: 154. The issue's 134 matches none of these, and its own table sums to 104.
- Lines per file (`grep -ci wave`): `plot-reslice` 44, `plot-pulse` 24, `plot-reconcile` 10, `plot-implement` 9, `plot-deliver` 6, `plot` 5, `plot-dispatch` 5, `plot-panel` 3, `ralph-plot-sprint` 2, `plot-release`, `plot-init`, `plot-fleet`, `plot-board` 1 each. Five differ from the issue's table: `plot-reslice` (40), `plot-pulse` (23), `plot-deliver` (5), `plot` (4), `plot-dispatch` (4).

## Design

### Approach

**The line to the code rename.** Three Released plans moved the word: `2026-08-29-the-domain-speaks-slices` (domain types and the board's reader, v2.13.0), `2026-09-03-the-board-says-slice` (board strings and selectors, v2.13.0) and `2026-09-15-the-skills-say-slices` (`## Branches` to `## Slices` in skill prose, v2.18.0). The code debt that remains is the wire: `plot-fleet-scan.sh` emits `waves`, and `plot-plan-meta.sh` emits `waves[]`, `long_wave_names` and summary keys such as `unsliced_waves`. No plan holds that debt; `the-board-says-slice` left it as an open question. This plan changes no identifier, wire key, script output or script comment. Prose that names a wire key keeps it in backticks, and fenced code stays as written.

**No parsed syntax changes.** `plot-plan-meta.sh` reads `## Branches`, `## Waves` and `## Slices` through one handler and emits the same arrays for each; `scripts/check-plan-headings.sh` already refuses `## Waves` in this repo's undelivered plans. A sentence that names an accepted legacy heading keeps it in backticks.

**Order between slices.** Heading order orders all four slices, because `sliceVerdicts` blocks each slice until every prior one is complete. Slices 1 to 3 edit disjoint files and each adds its own changeset file. Slice 4 adds a `waits:` on the three, because its gate fails on `main` until their text has merged.

**The cohort marking.** A sentence that means the fleet's cross-plan cohort carries `<!-- cohort -->` on its line. The gate exempts that line, inline code spans and fenced blocks, and refuses every other `wave` or `waves` in `skills/*/SKILL.md` and both plan templates.

### Open Questions

- [ ] `[question-gate-timing]` Ship the gate in this plan or after slices 1 to 3 merge? Recommended: in this plan, as the last slice. Heading order and `waits:` hold it until 1 to 3 merge, and a later plan leaves a window in which new prose adds the word again.
- [ ] `[question-reslice-name]` Keep, alias or rename `/plot-reslice`? Recommended: keep. *Reslice* already says slice; only its title "Reslice a wave" and its body change.
- [ ] `[question-adopting-plans]` Rewrite plan files in adopting repos? Recommended: no. The parser reads all three headings forever, and history is not drift.
- [ ] `[question-other-docs]` Include `MANIFESTO.md` (14 words), `intro-to-using-plot.md` (10), the skill READMEs (`plot-pulse` 27, `plot-reslice` 24) and `templates/worker-prompt.*` (1 each)? Recommended: no, a follow-up plan. The issue names only templates and `SKILL.md`, and a `MANIFESTO.md` edit must pass its own checklist.
- [ ] `[question-wire-key]` Who owns the `waves` wire key? Recommended: file an issue for `plot-fleet-scan.sh` and `plot-plan-meta.sh` output keys, so the debt `CLAUDE.md` calls "its own plan" has one.

## Slices

### Templates

- `docs/the-plan-templates-say-slice` — both templates' `## Slices` comment states one branch per slice, the heading order rule, `waits:` for a named branch in any plan, and `wave` only for the fleet's cohort; it drops the `### Wave 3` advice <!-- builds: the slice-rule comment in both plan templates --> <!-- tests: a contract test that neither template's Slices comment contains wave outside a cohort-marked line; that both comments name heading order and waits:; that plot-plan-meta.sh parses a plan made from each template with the same branches as before; a changeset bumps plot --> → #3809

### Reslice and pulse

- `docs/reslice-and-pulse-say-slice` — `plot-reslice` and `plot-pulse` say slice for one branch of one plan, keep backticked wire keys and fenced code, and mark each cohort sentence <!-- builds: slice prose in plot-reslice and plot-pulse --> <!-- tests: a contract test that both SKILL.md files hold no wave outside code spans, fenced blocks and cohort-marked lines; one changeset bumps plot-reslice and plot-pulse; check-changeset-packages.sh passes --> → #3813

### Other skills

- `docs/the-other-skills-say-slice` — the other 11 shipped `SKILL.md` files say slice, keep tolerant heading matches and wire keys in backticks, and mark each cohort sentence <!-- builds: slice prose in the remaining SKILL.md files --> <!-- tests: a contract test that the 11 files hold no wave outside code spans, fenced blocks and cohort-marked lines; one changeset bumps each touched skill; pnpm test passes --> → #3815

### Gate

- `docs/a-gate-keeps-the-prose-on-slice` — `scripts/check-prose-says-slice.sh` refuses `wave` in a plan template or `SKILL.md` outside code spans, fenced blocks and `<!-- cohort -->` lines, and joins `Local checks` <!-- builds: check-prose-says-slice.sh, a vocabulary gate on shipped prose --> <!-- tests: a contract test that the gate refuses an unmarked wave and names file and line; passes a cohort-marked line, a code span and a fenced block; ignores README.md and docs/plans; passes on main after slices 1 to 3 merge; check-agents-md.sh passes --> <!-- waits: docs/the-plan-templates-say-slice, docs/reslice-and-pulse-say-slice, docs/the-other-skills-say-slice --> → #3816

## Notes

Created on 2026-11-30 from issue #3797, for the sprint fleet-runs-safely-alone.
