## Implementation brief — the-shipped-prose-says-slice (slice: Reslice and pulse)

- **Plan (canonical):** `docs/plans/2026-11-30-the-shipped-prose-says-slice.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3798 merged
- **Branch:** `docs/reslice-and-pulse-say-slice` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This slice sits second in heading order. Slice 1 (`docs/the-plan-templates-say-slice`) merged as #3809 and already states the rule in both templates. Slices 3 and 4 follow. The gate in slice 4 waits on this branch, so a `wave` left in either file here fails that gate on `main`.

### What to build

Edit `skills/plot-reslice/SKILL.md` and `skills/plot-pulse/SKILL.md` so they say *slice* for one branch of one plan. Keep *wave* only for the fleet's cross-plan cohort, and put `<!-- cohort -->` on the line of every sentence that means the cohort.

Measured at `43b65151d`: `plot-reslice/SKILL.md` has 44 lines with `wave`, including the frontmatter `description:` (lines 4–5), the title `# Plot: Reslice a wave` (line 18) and the sentence the plan quotes, *"a wave holds exactly one branch"* (line 21). `plot-pulse/SKILL.md` has 24 lines, including the term table (line 103: *"wave — Branches under one `### ` subheading … runnable concurrently"*) and the example quote at line 268 (*"Wave 1 (Tracer) is eligible"*). The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**Do not run `sed s/wave/slice/`.** A count-preserving rewrite breaks the files in four ways a count cannot see:

- **Wire keys stay.** `plot-fleet-scan.sh` emits `waves`, and `plot-plan-meta.sh` emits `waves[]`, `long_wave_names` and `unsliced_waves`. Prose that names one keeps it in backticks, and fenced code stays as written, including the footer line `summary: plans=1 waves=4 …`. Renaming a key is a separate plan (`[question-wire-key]`). This plan changes no identifier, script output or script comment.
- **A slice holds exactly one branch, by definition.** The old sentence *"a wave that holds several branches"* has no direct translation, because a slice never holds several. Write *"a `### ` heading that holds several branches"* for the thing `/plot-reslice` repairs, and *"one slice per branch"* for the result. The title `Reslice a wave` becomes something that does not say a slice holds many. Do not write "a slice that holds several branches".
- **The order rule changes meaning, not just the noun.** `sliceVerdicts` (`packages/domain/src/rules/eligible.ts`) folds over slices in heading order, and a slice is eligible only when every slice above it is complete. The pulse term table's "runnable concurrently" is the old model and must go. Concurrency now comes from `waits:` and from the fleet's cohort, not from sharing a heading.
- **The cohort is a real concept and survives.** A Wave is the fleet's cohort, spans plans and is persisted nowhere (`DESIGN-slice.md` §1). Only a sentence that means that gets `<!-- cohort -->`. Do not mark a sentence to get past the test. A sentence about one plan's branches is a slice sentence.

**The command name stays.** `/plot-reslice` is kept (`[question-reslice-name]`: *reslice* already says slice). Only its title and body change. Do not rename the directory, the `name:` field or any `/plot-reslice` reference.

**The parser's tolerance stays.** `plot-plan-meta.sh` reads `## Branches`, `## Waves` and `## Slices` through one handler. A sentence that names an accepted legacy heading keeps it in backticks. Do not touch the `README.md` of either skill (`[question-other-docs]`): `skills-say-slices.test.mjs` already pins the `plot-reslice/README.md` tolerance line, and a follow-up plan owns the READMEs.

**Rules carried over unchanged:** absent is not false; read the exit code, not the emptiness; a script comment is not prose. Do not edit `plot-pulse` text that quotes script output into a code span or fence.

### Done when

The plan's slice line is the specification: both `SKILL.md` files hold no `wave` outside code spans, fenced blocks and `<!-- cohort -->` lines. Assertions a naive implementation would pass without:

- **Match substring, case-insensitive, over the line with code spans removed.** Copy the shape of `test/reconcile/templates-say-slice.test.mjs` (`/wave/i` over `text.replace(/\`[^\`]*\`/g, '')`, skipping lines with `<!-- cohort -->`). A word-boundary regex passes `Waves`-free prose while missing `waves`, `Wave 1` and `wave-name`. Also scan the frontmatter, because `description:` is shipped and the template test never had to.
- **Skip fenced blocks.** The test must track ``` fences, or the pulse footer `waves=4` fails it. A blockquote is not a fence: the line-268 quote is prose and gets rewritten.
- **Both files are named explicitly.** Do not glob `skills/*/SKILL.md`; slice 3 owns the other 11 and its own test.
- **The parser still reads the plan unchanged.** `skills-say-slices.test.mjs` keeps passing, including its `plot-reslice` and `plot-pulse` entries in `TEACH_SLICES`. Do not edit that file.

Add one test file, `test/reconcile/reslice-and-pulse-say-slice.test.mjs`, and one changeset naming the plan and bumping both skills. The changeset package is `plot`, the description comes first, and the `plan:` and `bumps:` block comes last (`skills: plot-reslice: patch`, `plot-pulse: patch`). Do not edit `metadata.version` by hand. Run `./scripts/check-changeset-packages.sh`.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh`, never `gh pr create`. Then append `→ #<number>` to this branch's line in the plan's `## Slices` on `main`.

### Scope guard

This branch owns `skills/plot-reslice/SKILL.md`, `skills/plot-pulse/SKILL.md`, the new test and one changeset. Neither file is touched by another branch in flight. `docs/the-other-skills-say-slice` owns the other 11 `SKILL.md` files and `docs/a-gate-keeps-the-prose-on-slice` owns `scripts/check-prose-says-slice.sh`; both are unstarted at dispatch. If you find a `wave` you cannot classify as slice or cohort, report it rather than guessing.
