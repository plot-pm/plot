## Implementation brief — the-shipped-prose-says-slice (slice 1: Templates)

- **Plan (canonical):** `docs/plans/2026-11-30-the-shipped-prose-says-slice.md` on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3798 merged
- **Branch:** `docs/the-plan-templates-say-slice` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

This is the first of four slices. Slices 2 and 3 (`docs/reslice-and-pulse-say-slice`, `docs/the-other-skills-say-slice`) edit other files, so nothing collides. Slice 4 (`docs/a-gate-keeps-the-prose-on-slice`) waits on this branch and fails on `main` until this text has merged.

### What to build

Rewrite the `## Slices` guidance comment in both plan templates: `skills/plot/templates/plan.md` (lines 55-60) and `.plot/templates/plan.md` (lines 82-87). Today the comment opens "Waves: branches under one ### subheading may run concurrently" and tells authors to add `### Wave 3`, `### Wave 4`. That teaches the wrong object. A Slice holds exactly one branch and belongs to one plan; a Wave is the fleet's cross-plan cohort (`CLAUDE.md`, `DESIGN-slice.md` §1). `sliceVerdicts` in `packages/domain/src/rules/eligible.ts` folds over slices in heading order, so a slice is eligible only when every prior slice is complete.

The new comment states four things: one branch per slice; heading order is the order rule (each slice waits on every slice above it); `waits:` names a prerequisite branch, in any plan; `wave` appears only for the fleet's cohort. It drops the `### Wave 3` advice. Keep the `### Tracer` / `### Implementation` example, which already says slice-like things in its own words.

Both templates carry the same guidance but differ in details: the `.plot` copy lists `waits:`/`builds:` in its annotation line and says `/plot-fleet`, the shipped copy omits `waits:`/`builds:` and says `/plot-pulse`. Keep each copy's own command name and fix the annotation list only where the plan's rule needs `waits:` named. The shipped copy is what every adopting repo receives.

### Decisions the plan settles — do not re-derive them

- **No identifier, wire key, script output or script comment changes.** The code debt that remains is the wire: `plot-fleet-scan.sh` emits `waves`, `plot-plan-meta.sh` emits `waves[]`, `long_wave_names`, `unsliced_waves`. No plan holds it; issue is filed separately (`[question-wire-key]`). A sentence that names a wire key keeps it in backticks.
- **No parsed syntax changes.** `plot-plan-meta.sh` reads `## Branches`, `## Waves` and `## Slices` through one handler and emits the same arrays. Do not touch the headings the parser accepts; do not rewrite plan files in adopting repos (`[question-adopting-plans]`: history is not drift).
- **Cohort marking.** A sentence that means the fleet's cohort carries `<!-- cohort -->` on its line. Slice 4's gate exempts that line, inline code spans and fenced blocks. Inside an HTML comment, which is where the template guidance lives, a `<!-- cohort -->` marker must sit on the same line as the word. Write the comment so that few or no lines need it.
- **Keep `/plot-reslice` named as is** (`[question-reslice-name]`). Not this slice.
- **MANIFESTO.md, `intro-to-using-plot.md`, the skill READMEs and `templates/worker-prompt.*` stay out** (`[question-other-docs]`). A follow-up plan owns them.
- **Verify before you write the "no subheadings" sentence.** The old comment says no subheadings = one wave = every branch eligible at once. Read `eligible.ts` and `plot-plan-meta.sh` and state what the code does today for a plan with no `###` headings. Do not carry the old sentence over on trust, and do not invent a new claim the code does not hold.
- **Absent is not false; read the exit code, not the emptiness** when your test shells out to `plot-plan-meta.sh`.

### Done when

The plan's slice line is the specification. Its test list, with what each assertion catches:

- **Neither template's Slices comment contains `wave` outside a cohort-marked line.** Catches the `sed` rename that fixes one copy and leaves the other. The test reads both files by path and names file and line on failure. Scope the check to the `## Slices` comment block, not the whole file: other sections of the template may carry the word legitimately and are not this slice's.
- **Both comments name heading order and `waits:`.** Catches a rewrite that deletes the wrong rule and states nothing. Assert on the sentences, not on counts (see the header of `test/reconcile/skills-say-slices.test.mjs`: a repo-wide occurrence count moved 632 → 656 between plan and merge and proved nothing).
- **`plot-plan-meta.sh` parses a plan made from each template with the same branches as before.** Catches an edit that breaks the comment's HTML closer or leaks into a heading. Capture the branch list from the unchanged template on `origin/main` first, then compare.
- **A changeset bumps `plot`.** Put the description first and the `bumps:` block last (order is a gate: `scripts/check-changeset-packages.sh`). The description must be at least 20 characters. No skill's `SKILL.md` changes in this slice, so the `bumps:` block may name the `plot` package only. Add `plan: docs/plans/2026-11-30-the-shipped-prose-says-slice.md` inside the comment block if you add it, after the description.

Plus: write the contract test at `test/reconcile/` beside `skills-say-slices.test.mjs` (arrow functions for every function you write; the rule follows the diff). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Run `./scripts/check-plan-headings.sh` and `./scripts/check-agents-md.sh` since templates feed plan files. No `.sh` file changes here, so `scripts/check-shell-lines.sh` has nothing to charge.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Commit prefix: `plot: <description>`.

### Scope guard

This branch owns: `skills/plot/templates/plan.md`, `.plot/templates/plan.md`, one new contract test under `test/reconcile/`, one new changeset under `.changeset/`.

In flight beside it: `docs/reslice-and-pulse-say-slice` (`skills/plot-reslice/SKILL.md`, `skills/plot-pulse/SKILL.md`), `docs/the-other-skills-say-slice` (the other 11 `SKILL.md` files), and `docs/a-gate-keeps-the-prose-on-slice` (`scripts/check-prose-says-slice.sh`, waits on all three). Touch none of those files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
