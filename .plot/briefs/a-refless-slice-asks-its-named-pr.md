## Implementation brief — a-refless-slice-asks-its-named-pr

- **Plan (canonical):** `docs/plans/2026-12-11-a-refless-slice-asks-its-named-pr.md` on `main`
- **Approved:** 2026-12-11, jwloka, plan-PR #4160 merged
- **Branch:** `bug/a-refless-slice-asks-its-named-pr` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, no ordering: nothing waits on it and it waits on nothing.

### What to build

Issue #4142: on a Bitbucket repository, a slice PR was squash-merged and the host deleted its branch ref. The slice line names `→ #N`. `plot-fleet-scan.sh` read the slice `open`, its heading `eligible` and the next heading `blocked` with `merge_detect=pr-merge host=ok` for over half an hour, while `plot-host.sh` answered the same PR as `MERGED` with a `mergedAt`. `plot-dispatch.sh --dry-run` offered the merged slice again. The workaround is `→ commit <sha>` on the slice line.

Four facts make the read `open`, and a fix that removes only one still reads `open`:

1. `refs-git.ts:1195` walks `git log <ref> --merges`, so a one-parent squash commit is never listed and `mergeSubjectFound` stays false.
2. Bitbucket lists per tracked branch (`bb_branch_query`, `plot-host.sh:60-68`; `scan-walk.ts:318-324`), so a deleted ref is in no `--branch` query, yet `foldPulseListing` still writes `.list-complete`.
3. `prFor` answers `none` for a complete listing (`plan-walk-branches.ts:431-432`), and `askedPrFor` returns that without a host call unless `askAlways` (`:449-453`).
4. `branchState` reads `none` with no ref and a reachable host as `open` (`rules/branch-state.ts:323`).

The change: a new rule `slicePrNumber(line)` in `packages/domain/src/rules/slice-pr-number.ts` returns the number of the first `→ #N` or `PR: #N` that names no other repository, else `null`. In `readBranchReadings`, the arm at `plan-walk-branches.ts:612-617` (`refTip === null && !proven && !commitsLanded && foreignRepo === null`) additionally asks `host.prState(N)` once per walk, even where the listing is complete, and lets a `MERGED` answer replace `pr`. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Ask by number, not by branch.** `prState(<branch>)` on a refless branch is the per-name ask that already exists (`askHost`), and it is the one a complete listing skips. Asking by the number the line names is what a deleted ref cannot defeat. A squashed slice whose line names no `→ #N` still reads `open`; that is `[question-no-number]`, left to `→ commit <sha>` and stated in the TSDoc of `readBranchReadings`. Do not widen the ask to a branch-name lookup here.
- **Only `MERGED` moves the reading.** `OPEN`, `CLOSED`, `none` and an unanswered ask (`unreadable`) leave `pr` as the walk had it. The walk never reads `merged` from silence — CLAUDE.md "One Answer To Did This Land": the host's `mergedAt` decides, never `state`, never ancestry. Use `readingOfPr` (`:269`), which already reads `isMerged(pr)`, as the foreign arm does at `:498`.
- **The head check guards a mistyped number.** An answer whose head is not the slice's own branch is ignored. Confirm first that both hosts' `prState` rows carry `head` (`Pr` in `ports/host.ts`; `prByBranch` is keyed by `pr.head`, so it exists on the listing rows). If either host omits it on a by-number ask, drop the check and say so in the PR — `[question-head-check]` allows exactly that and nothing wider.
- **A branch with a ref is never asked.** A recreated name must inherit no earlier merge. The ask sits behind `refTip === null`, as `askedPrFor` does.
- **Cost is bounded by names the line gives.** No ref and no `→ #N` asks nothing. A named PR asks once per walk through the walk's `asked` map (key the number, not the branch, or a second slice naming the same number asks twice). The PR index answers first: `ownStored` (`:610`) comes before this arm, so a settled slice costs no call. `mayAsk` (`:~419`, `askAbsent`, not offline, backend not `none`) gates the ask, so an offline stage asks nothing.
- **The listing's completeness claim does not change.** Do not touch `foldPulseListing`, `plot-host.sh` or `PLOT_SCAN_ASK_ALWAYS`. `[question-bitbucket-listing]` recommends no: the ask costs one call per slice, while a listing change moves the cost of every Bitbucket scan, which `bitbucket-costs-what-it-reads` is measuring. A refless slice that names no PR still reads `open` from a complete listing.
- **Quoted references are not references.** Reuse `REFERENCE` (`rules/cross-repo-reference.ts:45`, global — reset `lastIndex` or use a fresh match) and the comment/code-span stripping of `sliceForeignReference` (`rules/slice-foreign-repo.ts`; its `unquoted` is module-private, so export it or move it, do not copy it). `→ owner/repo#12` names another repository and returns `null`; the foreign arm owns it.
- **Rules carried over:** absent is not false; read the exit code, not the emptiness; arrow functions for everything you write; TSDoc states what the export does, never its history (CLAUDE.md "The Domain Package"); the code says `Slice`, not `Wave`, in anything new.

### Done when

The plan's `## Done when` and its `<!-- tests: -->` comment on the slice line are the specification. Write each test first and watch it fail for the stated reason. The assertions that exist because a naive implementation would pass without them:

- **The host is asked once** (`plan-walk-branches.test.ts`, refless `→ #7`, complete listing omitting it, `prState(7)` MERGED). Catches an ask moved to the per-branch path that costs a call per branch, and an ask guarded by the very `listed && prListComplete` test that caused the bug.
- **A stale `OPEN` listing row still reads merged.** Catches an implementation that asks only where `heldPr` is undefined.
- **`OPEN`, `CLOSED`, `none` and a refusal leave the reading as before.** Catches `pr = answer` assigned unconditionally, which would read `CLOSED` over `none` and change `branchState` for every closed-unmerged slice.
- **Head naming another branch is ignored.** Catches a mistyped number merging a slice.
- **A branch with a ref beside a merged #7 is not asked; a line with no number is not asked; an index-settled branch is not asked; an offline stage asks nothing.** Each catches the ask escaping its gate. Assert the host call count, not only the reading.
- **`scan-bitbucket-squash.test.ts` (new):** plan with slice A (`→ #7`, squash-merged, ref deleted) and slice B behind it reads A `merged`, A's heading `merged`, B's heading `eligible`. It fails before with A `open`, B `blocked`. It needs the rule, the ask and the walk together, which is why the slice stays one branch.
- **`slicePrNumber` cases:** `→ #12`; the first of two references; `PR: #12`; `null` for `→ owner/repo#12`, for a reference in a code span or an HTML comment, and for a line with none.

Docs: update the TSDoc of `readBranchReadings` (the one per-name host question now includes a refless native slice's named PR) and the comment above `branchState`'s refless arm.

Plus: a changeset for `plot` (patch; description first, `bumps:` block last, `plan:` line inside the comment block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `packages/domain/**` is arrow-function code gated by CI. No bundle diff: `main` builds its own bundles (`scripts/check-no-bundle-diff.sh`). The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; keep it that way.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/slice-pr-number.ts` (new), the refless arm and TSDoc of `packages/domain/src/workflows/plan-walk-branches.ts`, the comment above `branchState`'s refless arm in `rules/branch-state.ts` (comment only — no change of its decision), the `unquoted` export in `rules/slice-foreign-repo.ts`, the three test files named above, and one changeset. Not in scope: `foldPulseListing`, `plot-host.sh`, `scan-walk.ts`, the PR index writer (#3910 is a separate path), the foreign arm, and any shell script.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
