## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Blind copy)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-blind` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Fourth of seven slices, in heading order: Method skill (merged, #4050) → Shape field (merged, #4054) → Duplicate builds (merged, #4055) → Blind copy → Shape tally → Author step → Shape and slices lens. No `waits:` line. The Lens slice calls the `blind` verb this slice adds, so keep its stdin and stdout contract exact: the plan on stdin, the stripped plan on stdout, nothing else on stdout. Shape tally adds its own verb to the same bundle and the same test file.

### What to build

A domain rule `blindPlanText` in `packages/domain/src/rules/plan-shape.ts` and a verb `blind` in `packages/board/src/server/entry/plan-checks.ts`. The rule returns a plan's text without its shape, so a juror can read the plan without seeing the author's letter. The verb reads the plan on stdin and writes the stripped text to stdout.

The failure it serves: the shape lens (slice 7) is worth a second letter only where the juror forms it without the author's. Where the copy keeps one `Shape:` line, the juror reads the author's letter and the kappa of `### Prospective test` measures nothing. The danger is a strip that misses a spelling the reader accepts: the juror then sees a letter and nothing reports it. The corpus test is the guard.

What exists to build on, all on `main` in `packages/domain/src/rules/plan-shape.ts`: `maskCode`, `planLineRegions` (labels every line `front-matter`, `status`, `slices` or `body`), the exported matchers `SHAPE_KEY_LINE`, `SLICE_SHAPE_ANNOTATION` and `BRANCH_LINE`, `normalizeShape` and `planShape`. The entry already has the verb table `VERBS` and `run`; add one entry to `VERBS`. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The strip and the reader share their matchers** (`[decision-blind-copy]`, `[decision-shape-in-domain]`). Use `planLineRegions`, `SHAPE_KEY_LINE`, `SLICE_SHAPE_ANNOTATION`, `BRANCH_LINE` and `maskCode` from the same file. Do not write a second key pattern in `blindPlanText`. A copy of the pattern drifts from the reader, and then a spelling `planShape` accepts survives the strip.
- **What goes, and where.** `blindPlanText` removes: every line in `## Status` that `SHAPE_KEY_LINE` matches over the masked line (two Shape lines in Status: both go, as the plan states); the first-or-every `shape:` key line in the YAML front matter; and the `<!-- shape: … -->` annotation on a branch line of `## Slices` or `## Branches`. It changes no other byte.
- **A body line starting `shape:` stays.** Five plans on `main` carry one (`docs/plans/2026-08-17-an-outage-is-not-an-answer.md:19`, `2026-08-17-board-watches-for-stuck-branches.md:294`, `2026-08-26-setup-tells-me-what-it-found.md:305`, `2026-08-26-the-plan-file-states-what-the-board-shows.md:83`, `2026-08-30-two-monitors-watch-the-agent.md:405`). A strip that scans the whole file deletes prose from them. The region label decides, as in `planShape`.
- **A backticked annotation stays.** The plan's own `-field` and `-blind` slice lines quote `<!-- shape: A -->` in backticks, and other plans quote it in a `tests:` annotation. These are the fixtures. The test: after the strip, those lines are byte-identical.
- **Position trap: `maskCode` shortens the line.** It removes closed code spans, so an index found in the masked line is not an index in the original. A strip that finds the annotation in the masked line and then cuts the original at that index cuts the wrong bytes on any line with a code span before the annotation, and a branch line always has one (the branch name). Find the match over a mask that keeps every offset (replace each masked character with a space, same length), or cut by re-matching on the original with the masked line's result as a guard. Do not change `maskCode`'s output: `planShape` depends on it. Add the same-length mask as a separate exported helper only if you need it.
- **The annotation goes whole, with its separator.** Removing `<!-- shape: A -->` from `` `x` — text <!-- builds: b --> <!-- shape: A --> <!-- tests: t --> `` must leave the `builds` and `tests` annotations intact and byte-identical. Remove the annotation and the one space before it, so a line with no other change reads as if it never had one. A test must pin both the removed text and the neighbours.
- **Line endings and the last line.** Split and rejoin on the same separator the text uses. `planLineRegions` strips a trailing `\r` to classify; the strip must not drop it from lines it keeps. A plan without a shape comes back byte-identical, including its final newline and any `\r\n`.
- **Output.** `blind` writes the stripped text to stdout with no added newline, and exits 0, as a plan with no shape is an input it can read. It spawns nothing and opens nothing; the plan arrives on stdin.
- **The corpus half passes vacuously today, and the brief says so.** 0 of 851 plans in `docs/plans/` carry a shape value (round-2 correctness juror's model). Only the fixtures can fail the corpus test until plans carry the field, so a green run is not evidence of coverage. State it in the test's TSDoc as a measured fact with the date. Do not weaken the test to make it look covered, and do not invent shape lines in `docs/plans/`.

**Carried-over rules a naive draft breaks:**

- **Absent is not false.** A plan with no shape returns byte-identical. No error, no empty string.
- **Read the exit code, not the emptiness.** `blind` of an empty stdin writes nothing and exits 0.
- **A function you write is an arrow** (`export const blindPlanText = (…) => …`), with factual TSDoc: what it does, the parameters, the return, how it fails. No history of the decision in the comment; the reasoning goes in the commit message. Domain rules import `zod` and nothing else outside `adapters/`. Leave `planShape`'s existing declarations as they are: the unit is the function.
- **Use `Slice`, never `Wave`,** in new code.
- Write prose to ASD-STE100 style; one paragraph per line, no hard wrap.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write the tests first and see them fail.

`packages/domain/test/blind-plan-text.test.ts`:

- A plan with a Shape Status line loses that line and keeps every other line byte-identical. This catches a strip that rewrites the text (trailing whitespace, a rejoined newline).
- `* Shape: v` in Status goes. This catches a strip that matches only `- **Shape:**`.
- A front-matter `shape:` key goes, and a body line starting `shape:` stays. Use the `*shape*` and `shape: a failure…` lines of the two named plans as fixtures. This catches a whole-file scan.
- Two Shape lines in Status both go. This catches a strip that stops at the first, which `planShape` reads and the juror then sees as the second.
- A branch line loses its shape annotation and keeps its `builds` and `tests` annotations. This catches a strip that cuts the line at the first `<!--`, and the position trap above.
- A backticked annotation in prose or in a `tests:` annotation stays, with this plan's own text as the fixture. This catches a strip that skips the code mask.
- A plan without a shape comes back byte-identical, with `\r\n` input as one case.

`packages/domain/corpus/plan-shape-blind.corpus.test.ts`: for every plan in `docs/plans/` and for each test fixture, `planShape(blindPlanText(text))` gives `NONE` with no slice shape, and a disagreement names the plan and the line. Follow the corpus style: `compare.ts` reports a list of named disagreements rather than one assertion, and the run is `pnpm --filter @plot-pm/domain run test:corpus`. A fixture with a shape in every accepted spelling (`- **Shape:** A`, `* Shape: v`, `**Shape**: v`, front matter `shape: o`, a slice annotation) is what makes the test able to fail today; without it the corpus test cannot fail.

`packages/board/test/unit/plan-checks-entry.test.ts` (extend the file from #4054 and #4055): `blind` on stdin writes the stripped text to stdout and exits 0. The existing `shape` and `duplicate-builds` tests stay green.

Plus: `skills/plot/scripts/README.md` extends the row for `board/plot-plan-checks.mjs` with the new verb (`./scripts/check-helper-table.sh` passes). `./scripts/check-shell-lines.sh pr` passes with no `.sh` change. The generated bundle `skills/plot/scripts/board/plot-plan-checks.mjs` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`): `main` builds its own bundles after every merge. Run `pnpm build:board` to test locally and restore the generated paths before you push. A changeset for package `plot` with the description first and the optional `plan:` line in the comment block, a minor bump per the plan's Notes; model it on `.changeset/a-plan-names-its-shape-builds.md`. `./scripts/check-changeset-packages.sh` must pass.

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `blindPlanText` and, if needed, one same-length mask helper in `packages/domain/src/rules/plan-shape.ts`, `packages/domain/test/blind-plan-text.test.ts`, `packages/domain/corpus/plan-shape-blind.corpus.test.ts`, the `blind` verb in `packages/board/src/server/entry/plan-checks.ts` and its cases in `packages/board/test/unit/plan-checks-entry.test.ts`, the row text in `skills/plot/scripts/README.md`, and one `.changeset/*.md`. It touches no `.sh` file, no generated bundle, no skill text, and it changes no existing export of `plan-shape.ts` (`maskCode` and `planShape` keep their output).

Other branches in flight on this plan: none running; Method skill (#4050), Shape field (#4054) and Duplicate builds (#4055) merged. The later slices (`-tally`, `-idea`, `-lens`) start only after this one merges, and `-tally` adds to `plan-checks.ts` and `plan-checks-entry.test.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
