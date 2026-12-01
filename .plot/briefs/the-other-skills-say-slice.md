## Implementation brief — the-shipped-prose-says-slice (slice: Other skills)

- **Plan (canonical):** `docs/plans/2026-11-30-the-shipped-prose-says-slice.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3798 merged
- **Branch:** `docs/the-other-skills-say-slice` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This slice sits third in heading order. Slice 1 (#3809, templates) and slice 2 (#3813, `plot-reslice` and `plot-pulse`) merged. Slice 4 (`docs/a-gate-keeps-the-prose-on-slice`) waits on this branch: the gate fails on `main` for every `wave` left in these 11 files.

### What to build

Edit the 11 other shipped `SKILL.md` files so they say *slice* for one branch of one plan. Keep *wave* only where the sentence means the fleet's cross-plan cohort, and put `<!-- cohort -->` on the line of each such sentence. Measured on `485bff828`, `grep -ci wave` per file: `plot-reconcile` 10, `plot-implement` 9, `plot-deliver` 6, `plot` 5, `plot-dispatch` 5, `plot-panel` 3, `ralph-plot-sprint` 2, and `plot-release`, `plot-init`, `plot-fleet`, `plot-board` 1 each. That is 44 lines in 11 files.

The plan is canonical. Slice 2's brief (`.plot/briefs/reslice-and-pulse-say-slice.md`) and its test `test/reconcile/reslice-and-pulse-say-slice.test.mjs` show the same job done on two other files; copy their method.

### Decisions the plan settles — do not re-derive them

- **The order rule changed meaning, not only the noun.** `sliceVerdicts` (`packages/domain/src/rules/eligible.ts`) folds over slices in heading order. A slice is eligible only when every slice above it is complete. Prose that says "branches in one wave run concurrently" or "next wave opens" is the old model. This hits `plot-implement` (lines 178-189, the `--next` explanation), `plot-dispatch` (lines 74, 107, 674-683, "Never dispatch a blocked wave") and `ralph-plot-sprint` (lines 136-138, "provided the wave says so"). Rewrite them as slice order plus `waits:`. Do not swap the noun and leave the old claim.
- **The cohort is real and survives.** A Wave is the fleet's cohort, spans plans and is persisted nowhere (`DESIGN-slice.md` §1). `plot-panel` lines 33, 35 and 95 are the clearest case: "a wave holds slices from several plans" is the cohort, so those lines keep the word and carry `<!-- cohort -->`. Mark only a sentence that means this. A sentence about one plan's branches is a slice sentence. Never mark a line to get past the test.
- **No identifier, wire key, script output or script comment changes.** `plot-fleet-scan.sh` emits `waves`; `plot-plan-meta.sh` emits `waves[]`, `long_wave_names` and `unsliced_waves`. Prose that names one keeps it in backticks. `plot-deliver` lines 583 and 589 and `plot` line 529 sit in fenced code or are footer samples (`unsliced_waves=0`, `prose_wave_names=0`); leave fenced code as written. Where a footer key sits in a prose line outside a fence, put it in backticks.
- **The parser's tolerance stays.** `plot-plan-meta.sh` reads `## Branches`, `## Waves` and `## Slices` through one handler. A sentence that names an accepted legacy heading keeps it in backticks. `plot-deliver` and `ralph-plot-sprint` describe what their reader accepts; do not narrow them to strict (see the header of `test/reconcile/skills-say-slices.test.mjs`).
- **The Model Guidance tables are prose too.** Several of the 44 lines sit in them (`plot-implement` line 126 and the step 3 and 4 rows). Read each file in full, not only the grep hits.
- **`plot-fleet` line 346 is a cross-reference table row.** It reads "Running `/plot-fleet` for a wave report". The wave there is the cohort report or the pulse; decide from `plot-pulse/SKILL.md` as slice 2 left it, and mark it if it stays.
- **Out of scope by plan:** `/plot-reslice` keeps its name; `MANIFESTO.md`, `intro-to-using-plot.md`, every skill `README.md` and `templates/worker-prompt.*` stay out (`[question-other-docs]`); no plan file in an adopting repo is rewritten (`[question-adopting-plans]`).
- **Absent is not false; read the exit code, not the emptiness** when a test shells out.

### Done when

The plan's slice line is the specification: the 11 files hold no `wave` outside code spans, fenced blocks and `<!-- cohort -->` lines. Assertions a naive implementation would pass without:

- **Match as a case-insensitive substring over the line with code spans removed** (`/wave/i` over `text.replace(/\`[^\`]*\`/g, '')`), the shape of `templates-say-slice.test.mjs` and the slice 2 test. A word-boundary regex passes while missing `waves`, `Wave 1` and `wave-name`.
- **Scan the frontmatter too.** `description:` ships, and `plot-pulse`-style descriptions carry the word.
- **Track fences.** A blockquote is not a fence: quoted prose gets rewritten.
- **Name the 11 files explicitly, never glob `skills/*/SKILL.md`.** The glob would also scan `plot-reslice` and `plot-pulse`, which slice 2's test owns. Name file and line on failure.
- **A cohort marker is not a free pass.** Assert the marked lines are few and named: pin the expected count per file, so a blanket `<!-- cohort -->` on all 44 lines fails.
- **The parser still reads plans unchanged.** `skills-say-slices.test.mjs` keeps passing; do not edit it. Do not edit slice 1's or slice 2's test either.

Plus: one changeset (package `plot`) with the description first and the `plan:` and `bumps:` block last, bumping each touched skill at `patch` (`plot-reconcile`, `plot-implement`, `plot-deliver`, `plot`, `plot-dispatch`, `plot-panel`, `ralph-plot-sprint`, `plot-release`, `plot-init`, `plot-fleet`, `plot-board`; drop any file you end up not touching). Do not edit `metadata.version` by hand. Run `./scripts/check-changeset-packages.sh` and `./scripts/check-agents-md.sh`. Add a `## Model Guidance` row change only where a step itself changes. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. The new test is arrow functions only.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Commit prefix: `plot: <description>`.

### Scope guard

This branch owns the 11 `SKILL.md` files named above, one new test `test/reconcile/the-other-skills-say-slice.test.mjs` and one changeset. In flight beside it: `docs/a-gate-keeps-the-prose-on-slice` (`scripts/check-prose-says-slice.sh`, unstarted, waits on this branch). Touch no template, no `plot-reslice` or `plot-pulse` file, no README.

If you find a `wave` you cannot classify as slice or cohort, report it rather than guessing.
