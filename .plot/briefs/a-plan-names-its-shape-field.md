## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Shape field)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-field` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Second of seven slices, in heading order: Method skill (merged, #4050) → Shape field → Duplicate builds → Blind copy → Shape tally → Author step → Shape and slices lens. No `waits:` line. Three later slices build on this one: Blind copy imports `planShape`'s line matchers from `plan-shape.ts`, Shape tally calls `planShape`, and Duplicate builds, Blind copy and Shape tally each add a verb to the bundle this slice creates. Keep the matchers exported and the entry's verb dispatch open for extension.

### What to build

A domain rule `planShape` and a new bundle `plot-plan-checks.mjs` with one verb, `shape`, so a plan can record its shape and a reader can say what it recorded. Both plan templates gain the `Shape:` line.

The failure it serves: of 296 factory PRs, 25 needed fix commits after the first review, and the story's retrospective test over 290 PRs was inconclusive (chi-square 4.18, p about 0.38) because no plan field holds a shape. A prospective test needs the letter recorded when the plan is written. Today `plot-plan-meta.sh` parses `Sprint:`, `Story:` and `Rounds:` and nothing for shape.

What exists to build on: `packages/domain/src/rules/panel.ts` (`readLabel` reads a commitment by its first whitespace-separated word), `packages/board/src/server/entry/panel.ts` (the shape of a stdin-reading, spawn-free entry, ended through `endEntry` from `@plot-pm/domain/adapters/entry-exit`), and the `plot-panel.mjs` block in `packages/board/build.mjs` (about line 575; copy that block for the new bundle, including the narrow import path rule: import `@plot-pm/domain/rules/plan-shape`, never the package root). The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The read is a domain rule and `plot-plan-meta.sh` does not change** (`[decision-shape-in-domain]`). The alternative, a shape read in the parser, costs 12 to 15 counted shell lines with no saving to pay for them: the panel counted the `rounds` read at about 13 lines, `scripts/check-shell-lines.sh pr` refuses growth, and a `node -e` heredoc saves nothing because the counter counts heredoc lines. Do not touch `skills/plot/scripts/plot-plan-meta.sh`; `test/reconcile/parser.test.mjs` must stay green byte for byte.
- **Where the value is read** (`[decision-shape-field]`). First `- **Shape:**` in `## Status`, second `shape:` in the YAML front matter. Key pattern `^[ \t]*[-*]?[ \t]*\**shape[:*]`, case-insensitive, so `- **Shape:** v`, `* Shape: v` and `**Shape**: v` all match. A Status line wins over front matter. Where Status holds two `Shape:` lines, the first is read.
- **The value rule, in this order.**
  1. A value that starts with `<!--` is `NONE`. This runs first, as `strip_placeholder` does for the other Status keys (`plot-plan-meta.sh:466`). The templates write the line as such a comment, so an unedited plan reads `NONE` even where the comment lists the letters.
  2. Otherwise the letter is the first whitespace-separated word, case-folded, and must be exactly one of `v a h i o`. It is emitted upper-case.
  3. `A — data model` gives `A`. `A—data model` gives `UNKNOWN`, because its first word is `A—data`. `X` and `unknown` give `UNKNOWN`. An empty value or an absent line gives `NONE`.
  4. A Status line that reads `NONE` falls through to the front matter.
- **Only the two places, outside inline code.** Every read runs over the line with inline code masked, the way `mask_code` masks it (`plot-plan-meta.sh:488`). Measured 2026-12-08: five plans on `main` carry a body line the key pattern matches (`docs/plans/2026-08-17-an-outage-is-not-an-answer.md:19`, `2026-08-17-board-watches-for-stuck-branches.md:294` with `*shape*`, `2026-08-26-setup-tells-me-what-it-found.md:305`, `2026-08-26-the-plan-file-states-what-the-board-shows.md:83`, `2026-08-30-two-monitors-watch-the-agent.md:405`). Each lies outside `## Status` and front matter and must read `NONE`. A read that scans the whole file reports shapes for all five.
- **Slice annotation.** `<!-- shape: A -->` on a slice's branch line gives that slice's shape under the same value rule. A slice with none has no `shape` key at all, never `""`. A branch line that quotes the annotation in backticks (this plan's own `-field` and `-blind` lines do) has no shape key.
- **Output.** `shape_raw` holds the whole value as written, `shape` the letter or `NONE` or `UNKNOWN`, and each slice carries its shape where it has one. The verb `plot-plan-checks.mjs shape` reads the plan on stdin, prints that as JSON and exits 0. It spawns nothing and opens nothing; the file arrives on stdin for the reason `entry/panel.ts` gives.
- **Matchers stay exported and shared.** `blindPlanText` (next slice but one) uses the same line matchers so the reader and the strip cannot disagree on what a shape line is. Write the matchers once in `plan-shape.ts` and export them. Do not write `blindPlanText` here.
- **Build and docs gates.** `scripts/check-helper-table.sh` counts every bundle `build.mjs` declares, so `skills/plot/scripts/README.md` needs a row for `board/plot-plan-checks.mjs` in this slice (the first cell is the backticked path; `board/plot-panel.mjs` at README line 104 is the model). The generated bundle `skills/plot/scripts/board/plot-plan-checks.mjs` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`): `main` builds its own bundles after every merge. Run `pnpm build:board` to test locally and restore the generated paths before you push.

**Carried-over rules a naive draft breaks:**

- **Absent is not false.** No line gives `NONE`, not `UNKNOWN` and not an error. A plan without the field must parse exactly as before; 0 of 851 plans carry a shape today.
- **Read the exit code, not the emptiness.** `shape` exits 0 for every input it can read, including a plan with no shape. Choose a non-zero exit only for input that is unreadable.
- **A function you write is an arrow** (`export const planShape = (…) => …`), with factual TSDoc: what it does, the parameters, the return, how it fails. No history of the decision in the comment; the reasoning goes in the commit message. Domain rules import `zod` and nothing else outside `adapters/`.
- **Use `Slice`, never `Wave`,** in new code.
- Write prose to ASD-STE100 style; one paragraph per line, no hard wrap.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write the tests first and see them fail.

`packages/domain/test/plan-shape.test.ts`:

- `- **Shape:** A — data model; a technology expert` gives shape `A` and `shape_raw` with the whole value.
- Front matter `shape: o` gives `O`.
- A Status line beats front matter.
- `* Shape: v` and `**Shape**: v` give `V`.
- `A—data model` gives `UNKNOWN` and `A — data model` gives `A`.
- The template's own `- **Shape:**` line with its comment gives `NONE`, with the fixture read from `.plot/templates/plan.md` so the test fails if the template drifts. A comment that lists the letters gives `NONE` too. This pins the `<!--` check running before the first-word rule: a naive reader takes the first word of `<!-- A | V …` and reports a shape for every unedited plan.
- A Status line that reads `NONE` falls through to front matter `shape: o` and gives `O`.
- Two Shape lines in Status give the first.
- `- **Shape:** X` gives `UNKNOWN`; no line gives `NONE`.
- A body line `shape: a failure…` outside front matter and Status gives `NONE`, with fixtures from `docs/plans/2026-08-17-an-outage-is-not-an-answer.md` and the `*shape*` line of `docs/plans/2026-08-17-board-watches-for-stuck-branches.md`. This catches a whole-file scan.
- `<!-- shape: a -->` on a branch line gives that slice shape `A`, and a line without one has no `shape` key.
- A branch line that quotes the annotation in backticks has no `shape` key, with this plan's own `-field` and `-blind` slice lines as the fixture. This catches a reader that skips the code mask.

`packages/board/test/unit/plan-checks-entry.test.ts` (new file; later slices extend it): `shape` on stdin prints the JSON and exits 0.

A template test: both `.plot/templates/plan.md` and `skills/plot/templates/plan.md` carry a `- **Shape:**` line in `## Status`, written as a `<!-- … -->` comment that names the three parts and the five letters. Place it beside `- **Rounds:**`.

Plus: `./scripts/check-helper-table.sh` passes with the new bundle, `./scripts/check-shell-lines.sh pr` passes (no `.sh` file changes; the gate refuses shell growth and has no override), and a changeset for package `plot` with the description first and the `bumps:` block last, a minor bump. The plan's Notes say the field slice declares a minor bump for `plot`; name no skill under `bumps: skills:` unless a skill's text changes. Optionally add `plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` in the same block. `./scripts/check-changeset-packages.sh` must pass.

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `packages/domain/src/rules/plan-shape.ts`, `packages/domain/test/plan-shape.test.ts`, the `plot-plan-checks` entry under `packages/board/src/server/entry/` and its test `packages/board/test/unit/plan-checks-entry.test.ts`, the new block in `packages/board/build.mjs`, one row in `skills/plot/scripts/README.md`, the `Shape:` line in `.plot/templates/plan.md` and `skills/plot/templates/plan.md`, and one `.changeset/*.md`. It touches no `.sh` file and no generated bundle.

Other branches in flight on this plan: none running; the Method skill slice merged as #4050 and owns `skills/feature-shapes/**`. The later slices (`-builds`, `-blind`, `-tally`) add to `plan-shape.ts`, the bundle and `plan-checks-entry.test.ts`, so they start only after this one merges.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
