## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Shape tally)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-tally` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Fifth of seven slices, in heading order: Method skill (merged, #4050) → Shape field (merged, #4054) → Duplicate builds (merged, #4055) → Blind copy (#4058) → Shape tally → Author step → Shape and slices lens. No `waits:` line. The Lens slice writes the files this slice reads (`shape-r<N>-shape-and-slices.md`, `shape-r<N>-panel.md`), so the file contract in `[decision-shape-round-files]` is the interface between the two slices: build to the plan's text and not to a guess about the lens.

### What to build

A domain rule `shapeTally` in `packages/domain/src/rules/shape-tally.ts` and a verb `shape-tally` in `packages/board/src/server/entry/plan-checks.ts`. The rule reads each plan's text and its panel directory's files and answers, per plan, what the prospective shape test of `### Prospective test` needs to read: the author's letter, the blind juror's letter, whether they agree, the caller's `Cited original:` and `Cost:` lines, whether the plan is light, and the state of its `### Kept behaviour` list. Over the plans with both letters and no `Cited original: yes`, it answers the count per letter pair and Cohen's kappa.

The failure it serves: the plan defines a test that needs about 245 plans of letters before anyone may read a result, and no reader exists for the two letters. Without a reader, the test cannot be run, only fed. The second use is the plan's "Second record": step 3's disagreement finding compares the author with the blind juror, and that pair has never been measured, so step 3 reads this kappa before it gates on the pair.

What exists on `main` to build on: `planShape` (author letter, `ShapeRead`) in `packages/domain/src/rules/plan-shape.ts`; `readJuror(lens, text, commitment)` in `packages/domain/src/rules/panel.ts`; the verb table `VERBS` and `run` in `plot-plan-checks`' entry, which already holds `shape`, `duplicate-builds` and `blind`; `jurorPath`, `moderationPath` and `PANEL_DIRECTORY` in `panel.ts` name the file layout. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The newest shape round decides, by file name.** `[decision-shape-round-files]`: a juror file is `shape-r<N>-<lens>.md`, the moderation is `shape-r<N>-panel.md` and is never a juror file, and the highest N is the current round. Select N from the names, not from modification times (a checkout resets them). The lens is `shape-and-slices`.
- **A newest round that holds only the moderation has no letter, and that is not an error.** A refused shape juror writes `shape-r2-panel.md` with `refused` and no juror file. The tally answers no juror letter for that plan, for round 2, although round 1 holds a letter. Do not fall back to round 1: the plan states that the newest N is the current round and that the tally prints N so the analysis can name the round it read. The `tests:` annotation pins this case.
- **The letter comes through `readJuror` with the commitment `Shape: V|A|H|I|O`, and nothing else reads it.** This is what makes the tally accept exactly what the gate accepted. A `Shape: O` quoted on a line of its own inside `shape-r<N>-panel.md` must not count as a letter, and the tally never passes the moderation file to `readJuror`. A verdict that fails the gate gives no juror letter. Do not write a second `Shape:` line pattern: it drifts from the gate the way a second shape matcher would drift from `planShape`.
- **`Cited original:` and `Cost:` are read from `shape-r<N>-panel.md` of the newest round, as lines the caller writes** (`[decision-blindness-limits]`, `[decision-lens-cost]`). Report the value as written. An absent line is an empty column, not `no` and not `0`: the lens slice has not run on most plans, and absent is not false.
- **Kappa excludes `Cited original: yes`, and the summary says how many it excluded.** The excluded plans stay in the per-plan lines. A plan with a missing letter on either side takes no part in the counts or the kappa (`one-side`). Agreement is `same`, `differ` or `one-side`.
- **Kappa on an empty or degenerate sample.** Today no plan carries a letter, so the common run reads zero pairs. When expected agreement is 1 (every letter the same on both sides), kappa divides by zero. Print an empty value with the sample size beside it, never `NaN` and never `1`. This is the case a naive formula gets wrong. A test pins it.
- **Light plan, as the plan defines it:** a plan of Type `docs`, or a plan with one slice and `Impl: same branch`. The tally reads `Type:` and `Impl:` from the plan's Status and counts the slices itself, in the rule. Do not add a key to `plot-plan-meta.sh` (`[decision-shape-in-domain]`: it does not change, and `check-shell-lines.sh pr` would refuse growth). Count a slice as a branch line under `## Slices` (use `planLineRegions` and `BRANCH_LINE` from `plan-shape.ts`, as `planShape` does). A light plan is reported as light; it is not dropped from the lines.
- **The kept-list column:** `items` where `### Kept behaviour` holds list items, `None:` or `Not derived:` where the first line of the subsection starts with that word, `absent` where the subsection is missing or empty. The subsection sits under `## Design`. Read it outside inline code, as the other plan reads do.
- **The tally reads no route record and no PR data.** The per-plan outcome is joined in the analysis step of `### Prospective test`, from the review logs. Do not add an outcome column.
- **A panel directory with no plan is ignored.** `.plot/panels/` holds 251 directories against 667 plans dated 2026-09 to 2026-12; most plans have none, and some directories name a subject whose plan is gone. A plan with no directory is a row with empty juror columns, which is the expected reading today.
- **Panel directory names follow the plan's basename without `.md`** (the lens slice writes the blind copy "with the plan's own basename" so the verdict files under `.plot/panels/<subject>/` belong to the plan). Use `panelDir(subject)` from `panel.ts`.

**Open point to decide and report in the PR, because the plan states the contract and the entry states another.** The entry's header says the verbs read stdin and "open nothing". The plan says `shape-tally` "reads `docs/plans/` (the `Plan directory` config key) and `.plot/panels/`". Keep the rule pure: it takes texts and names and touches no file (readings as values, as the domain does). Put the directory reads in the entry, as the one I/O the verb needs, and update the header comment of `plan-checks.ts` to say which verb reads files and why. Do not spawn a process to read the config key: `scripts/ci.yml`'s *One place reaches a process* counts `spawn`/`execFile` in `.ts` and fails when the number grows. Take the plan directory as an optional argument with the default `docs/plans/`, take the panel directory as `.plot/panels/`, both relative to the working directory, and name that argument in the verb's usage line and in the `feature-shapes` text. If you find the entry cannot read the config key without a spawn, say so in the PR rather than adding one.

**Carried-over rules a naive draft breaks:**

- **Absent is not false.** No shape, no verdict, no `Cited original:` line and no subsection each give an empty value or `absent`, never a default letter and never `no`.
- **Read the exit code, not the emptiness.** `shape-tally` over an empty `.plot/panels/` exits 0 and prints author letters with empty juror columns; the plan names this case. An unreadable plan directory exits 2 with a message on stderr and nothing on stdout, as the entry's other input errors do (`BadInput`).
- **A function you write is an arrow** (`export const shapeTally = (…) => …`), with factual TSDoc: what it does, the parameters, the return, how it fails. No history in the comment; the reasoning goes in the commit message. Domain rules import `zod` and nothing else outside `adapters/`; this rule imports `plan-shape.ts` and `panel.ts` from the same package, which is allowed.
- **Use `Slice`, never `Wave`,** in new code.
- Write prose to ASD-STE100 style; one paragraph per line, no hard wrap.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write the tests first and see them fail.

`packages/domain/test/shape-tally.test.ts`, one case per line of the annotation:

- Author A and `shape-r1-shape-and-slices.md` with `Shape: O` give round 1, author A, juror O, `differ`.
- No Shape line and a verdict give `one-side`; neither gives `one-side` with both empty.
- A `shape-r1-panel.md` with `Cited original: yes` and `Cost: 41 s, 18000 tokens` is reported on the plan's row. This catches a tally that reads those lines from the juror file.
- A `shape-r1-panel.md` that quotes `Shape: O` on a line of its own and has no juror file gives no juror letter. This catches a tally that scans every file in the directory.
- `shape-r1` with juror O and `shape-r2` with juror V give round 2 and juror V.
- A newest round whose only file is `shape-r2-panel.md` with `refused` gives no juror letter and is not an error, although round 1 holds a letter. This catches a fallback to round 1.
- A verdict that fails the `readJuror` gate gives no juror letter.
- A plan marked `Cited original: yes` is left out of the pair counts and the kappa and counted in the summary's exclusions. This catches a tally that drops the row or forgets the count.
- The kept-list column reads `items`, `None:`, `Not derived:` and `absent`, one case each.
- A Type `docs` plan is light, and a plan with one slice and `Impl: same branch` is light. Add the near-miss that catches an over-wide rule: two slices with `Impl: same branch` are not light.
- Kappa over four plans with known letter pairs equals the hand-computed value. Compute it by hand in the test's comment, not with the function under test.
- A panel directory with no plan is ignored.
- Added by this brief: the degenerate kappa (every pair the same letter, and zero pairs) prints an empty value, not `NaN`; a round number of 10 beats 9 (numeric order, not string order).

`packages/board/test/unit/plan-checks-entry.test.ts` (extend the file; keep the `shape`, `duplicate-builds` and `blind` tests green): `shape-tally` over a fixture repository prints one TSV line per plan and one summary line and exits 0; over an empty `.plot/panels/` it prints author letters with empty juror columns. Build the fixture repository in a directory you create with `mkdtempSync` and remove it by the exact name it returned.

Plus: `skills/plot/scripts/README.md` extends the row for `board/plot-plan-checks.mjs` with the new verb (`./scripts/check-helper-table.sh` passes). The `feature-shapes` skill names the verb under the prospective test (`skills/feature-shapes/SKILL.md`); keep `test/reconcile/feature-shapes-skill.test.mjs` green and add the assertion for the new sentence there. The slice changes no `.sh` file; `./scripts/check-shell-lines.sh pr` passes with no added line, and `./scripts/check-prose-says-slice.sh` passes on the changed skill text. The generated bundle `skills/plot/scripts/board/plot-plan-checks.mjs` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`): `main` builds its own bundles after every merge. Run `pnpm build:board` to test locally and restore the generated paths before you push. A changeset for package `plot`, minor, with the description first and the optional `plan:` line in the comment block, modelled on `.changeset/a-plan-names-its-shape-builds.md`; `./scripts/check-changeset-packages.sh` must pass.

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `packages/domain/src/rules/shape-tally.ts`, `packages/domain/test/shape-tally.test.ts`, the `shape-tally` verb in `packages/board/src/server/entry/plan-checks.ts` (and its header comment) with its cases in `packages/board/test/unit/plan-checks-entry.test.ts`, the row text in `skills/plot/scripts/README.md`, the one sentence in `skills/feature-shapes/SKILL.md` with its assertion, and one `.changeset/*.md`. It touches no `.sh` file, no generated bundle, and no existing export of `plan-shape.ts` or `panel.ts`.

Other branches in flight on this plan: none running. The later slices (`-idea`, `-lens`) start only after this one merges; `-lens` writes the files this verb reads and edits `skills/feature-shapes/SKILL.md` and `skills/challenge-the-plan/SKILL.md`, so keep your edit to `feature-shapes` to the one sentence.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
