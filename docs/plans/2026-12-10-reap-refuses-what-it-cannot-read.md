# The reap refuses what it cannot read

> `plot-reap` deletes refs and worktrees, and four of its readings fail open: the reconcile repair names a plan slug taken from the branch, a failed record write goes unreported, a failed tip read becomes an empty string that matches itself, and `stillPrMerged` has no caller; each unreadable answer must refuse, and the repair must name a command that works.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2886
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3

## Changelog

- The reconcile repair for a `copy-then-reap` desk on a prefixed branch names the dry-run-then-yes pair and no longer a `--plan-slug` derived from the branch name.
- `plot-reap --dry-run` exits 1 when it cannot write the record: the `summary:` line ends with `recorded=0`, and stderr names the cause and the next action. A recorded dry run ends its `summary:` line with `recorded=1`. The "would" rows still print.
- A tip that cannot be read keeps the row with `tip-unread`, in the dry run, at `--yes` and at `--yes --plan-slug`, for the worktree, branch and claim kinds.
- `stillPrMerged`, its four tests and the `pr-not-merged` refusal are removed, because the live gate asks the host fresh in every run.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board reads no reap record and renders no reap row. -->

## Motivation

Review findings on PR #2885 (the recorded reap, `--yes` acts only on what a dry run recorded) are filed as #2886: MEDIUM 4, LOW 4, no HIGH. A reap deletes refs and worktrees, so an answer the reap cannot read must refuse and never proceed.

Verified on `origin/main` at `4f27712ec` on 2026-12-10. Four findings still hold:

- **MEDIUM, the repair names the wrong slug for a prefixed branch.** `packages/domain/src/workflows/reconcile.ts:447` sets `slug = slugOfBranch(candidate.tree.branch, branchPrefixes)`, and `:449-454` prints `plot-reap.sh --yes --plan-slug <slug>` where the slug is not `null` and the dry-run-then-yes pair where it is `null` (a detached desk, or a branch under no configured prefix). `plot-reap` resolves the slug through `planPathFor` (`packages/board/src/server/entry/reap.ts:1655`), which matches a plan file, not a branch. The defect therefore holds only for a prefixed branch whose branch slug differs from its plan slug: no plan is found, `reap.ts:1658` warns `no plan found`, and nothing is reaped. The test at `packages/domain/test/workflows-reconcile.test.ts:238-243` passes only because its branch slug equals the plan slug (`one`). The readings the workflow takes (`PlanDrift`, `reconcile.ts:103`) carry no plan-to-branch map, so the workflow cannot resolve the right slug.
- **MEDIUM, a failed record write is ignored.** `reap.ts:1698` calls `ctx.reapRecord.write(...)` and discards the `PortResult`. When `repoIdentityOf` answers `null` (`:1696`), the write is skipped. Both paths print "would" rows and return 0 at `:1711`, so the next `--yes` acts on an older record that is still inside `Checks wait`.
- **LOW, a failed tip read becomes `''`.** `reap.ts:985`, `:1330` and `:1485` set `tipSha = tipResolved.ok ? tipResolved.value : ''`. A recorded `''` equals a live `''`, so `recordedBranchVerdict` (`packages/domain/src/rules/recorded-reap.ts:94`) and `recordedWorktreeVerdict` (`:125`) pass `tip-changed` for a tip no run could read. In the dry run no rule sees the tip: the entry pushes the row at `:1113`, `:1355` and `:1510` and records `''`.
- **LOW, `stillPrMerged` has no production caller.** `recorded-reap.ts:144` is imported only by `packages/domain/test/recorded-reap.test.ts`. The live gate already asks the host fresh in every mode: the worktree kind at `reap.ts:961`, the branch kind at `:1254`-`:1256`, and `firstBranchRefusal` (`:1276`) takes that answer before the recorded verdict runs. A wired `stillPrMerged` would ask the same question twice.

Dropped as no longer holding: the second MEDIUM's "no warning" half. `reap.ts:1658` warns `no plan found for '<slug>'` when the plan does not resolve. The exit code stays 0 there and is out of scope here. The remaining findings (entry-point tests, the second-cycle branch, the `--yes` exit code, the port doc, `listPlans` and `Plan directory`) are not in this triage and stay on #2886.

## Design

### Approach

- **`[decision-repair-names-the-pair]` The `copy-then-reap` repair always names the dry-run-then-yes pair.** `reconcile.ts` prints `skills/plot/scripts/plot-reap.sh --dry-run, then skills/plot/scripts/plot-reap.sh --yes` and drops `slugOfBranch` and the `--plan-slug` branch. The pair works for any desk and needs no plan lookup. The slice removes what this orphans: the field `ReconcileReadings.branchPrefixes` (`reconcile.ts:164`) and its doc comment, the `branchPrefixes` parameter of `deskFindings` (`:407`, `:412`), `DEFAULT_BRANCH_PREFIXES` (`:16-17`) and its use at `:602`, the comment paragraph at `:440-446`, the `:12` import of `implementationPrefixesOf` and `slugOfBranch`, and the `branchPrefixes` read in the board entry's `readingsFrom` (`packages/board/src/server/entry/reconcile.ts:316-317`, `:332`), which is the field's one producer.
- **`[decision-record-write-refuses]` An unrecorded dry run is a failed dry run.** `reap.ts` reads the `PortResult` of `reapRecord.write`. The decision is a domain function, `recordOutcome(identity, writeResult)`, in `packages/domain/src/rules/recorded-reap.ts`, answering `recorded`, `no-repo-identity` or `write-failed`, so the entry only prints and exits. The dry run's `summary:` line ends with `recorded=1` for `recorded` and `recorded=0` otherwise; the other modes print no `recorded=` field. On `recorded=0` the entry writes `plot-reap: could not record this dry run (<no repo identity | the record write failed>). Do not run --yes; fix the cause, then run plot-reap --dry-run again.` to stderr after the summary line and returns 1. The "would" rows still print, because they state what the run decided; `recorded=0` states that nothing recorded them.
- **`[decision-empty-tip-refuses]` An unreadable tip keeps the row, and one domain predicate decides it.** `recorded-reap.ts` gains `tipUnread(tipSha: string): boolean`, true for `''`. The entry keeps passing `''` for a failed read and calls `tipUnread` once per row in each of the three kinds, immediately before the mode branch (`reap.ts:1051`, `:1332`, `:1487`) and so before the dry run's `counters.rows.push` (`:1113`, `:1355`, `:1510`) and before any act. In every mode a true answer prints `keep <label> the tip could not be read — tip-unread`, counts the row as kept and moves on. The dry run records no such row. `recordedBranchVerdict` and `recordedWorktreeVerdict` also refuse `tip-unread` where the recorded `tipSha` is `''`, before they compare the two; a recorded `''` comes only from a record that a dry run wrote before this change and that is still inside `Checks wait`. At `--yes` a verdict whose refusals hold `tip-unread` prints `keep <label> the recorded tip could not be read — tip-unread` and not the `not in the recorded dry run:` prefix.
- **`[decision-act-scoped-worktree]` The `--yes --plan-slug` worktree path refuses an unreadable tip too.** `pinTip` (`reap.ts:380`) already covers branch and claim rows in `act-scoped` mode: it resolves `refs/heads/<branch>` again and keeps the row as `could not pin the tip` on failure. The worktree kind removes a desk with no tip read and calls `pinTip` only for a given-up branch (`:1138`). The `tipUnread` call in `[decision-empty-tip-refuses]` runs before the mode branch, so it covers the `act-scoped` worktree path with no second check. The correctness juror's view wins over the operator juror's "close the question and add no second check": the Changelog claims all three kinds at `--yes`, and the worktree kind is the one place where nothing else catches `''`.
- **`[decision-still-merged-removed]` `stillPrMerged` is removed.** The slice deletes `stillPrMerged` (`recorded-reap.ts:144`), its four tests (`recorded-reap.test.ts:111-127`) and `'pr-not-merged'` from `RecordedRowRefusal` (`recorded-reap.ts:48`), which nothing else produces. The live gate asks `prMerged` fresh in every run (`reap.ts:961`, `:1256`, `:1276`), so the function would add no new answer.
- **`[decision-exit-one]` A failed record write exits 1, a new exit code.** The entry returns 0 or 2 today: 2 for an argument or setup failure (`reap.ts:1636`, `:1733`, `:1743`), and 0 for every completed run, a refused `--yes` with no record included (`:1711`). 1 separates "the run completed but recorded nothing" from a usage or setup error. No unattended caller runs the record-writing dry run: `plot-reconcile-scan.sh:3364` runs `--sweep-temp --dry-run`, `temp-sweep-shell.ts:40` runs `--sweep-temp --yes`, a separate mode that returns before the record write, and `auto-deliver.ts:420` runs `--yes --plan-slug`. The correctness juror's statement of the reason wins over the round-1 text, which claimed the entry already used 1 for a refused run.
- **`[decision-arrows]` The code written in these changes is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package". The `reap.ts` entry keeps its `function` declarations where it only passes through.

### Kept behaviour

- A detached desk, or a branch under no configured prefix, still gets the dry-run-then-yes pair, now with every other `copy-then-reap` desk.
- The recorded refusals `tip-changed`, `now-checked-out` and `default-branch` keep their meaning and their order.
- `reap.ts:1658` still warns `no plan found for '<slug>'` and exits 0 for a `--plan-slug` that resolves to no plan.
- The pair repair's `--yes` acts on every row the dry run recorded, not only on the reported desk. This is accepted: the operator sees every "would" row of the dry run before running `--yes`, and each row still passes the live gate and the tip check.
- The `--sweep-temp` mode, its `temp-summary:` line and its exit codes do not change.

### Open Questions

- [x] `[question-still-merged]` Does the live gate already re-ask the host at `--yes`? — Yes: `reap.ts:961`, `:1256` and `:1276` ask `prMerged` fresh in every run. The slice removes `stillPrMerged` (`[decision-still-merged-removed]`).
- [x] `[question-plan-branch-map]` Should the reconcile readings gain a plan-to-branch map so the repair can name `--plan-slug` where it resolves? — No. The pair is one extra command and needs no new reading in `plot-reconcile-scan.sh`.
- [x] `[question-write-exit]` Does a failed record write exit 1 or 2? — 1, a new exit code (`[decision-exit-one]`).

## Slices

### The reap refuses what it cannot read

- `bug/reap-refuses-what-it-cannot-read` — the repair names the dry-run-then-yes pair, a failed record write exits 1 with `recorded=0`, an unread tip keeps the row in every mode, and `stillPrMerged` is removed <!-- builds: the copy-then-reap repair and the removal of ReconcileReadings.branchPrefixes, the deskFindings branchPrefixes parameter, DEFAULT_BRANCH_PREFIXES, the comment at :440-446 and the :12 import in packages/domain/src/workflows/reconcile.ts; the branchPrefixes read in readingsFrom in packages/board/src/server/entry/reconcile.ts; recordOutcome, tipUnread, the recorded-'' tip-unread refusal in recordedBranchVerdict and recordedWorktreeVerdict, and the removal of stillPrMerged and 'pr-not-merged' in packages/domain/src/rules/recorded-reap.ts; in packages/board/src/server/entry/reap.ts the write-result handling, the recorded= summary field, the stderr warning, exit 1, the tipUnread call before the mode branch in the worktree, branch and claim kinds, the two tip-unread row texts, and the HELP_TEXT lines at :181-210; a patch changeset for plot. The generated bundles under skills/plot/scripts/board/ stay uncommitted (scripts/check-no-bundle-diff.sh) --> <!-- tests: tests that fail before the change. packages/domain/test/workflows-reconcile.test.ts: rewrite the test at :238-243, which asserts --plan-slug one, to assert the dry-run-then-yes pair; add a desk on branch bug/deliver-reads-the-plan-at-the-pulse-ref whose plan slug differs, which names the pair and no --plan-slug (fails before: it prints --plan-slug deliver-reads-the-plan-at-the-pulse-ref). packages/domain/test/recorded-reap.test.ts: tipUnread answers true for '' and false for a sha; recordedBranchVerdict and recordedWorktreeVerdict refuse tip-unread for a recorded '' that equals a live '' (fails before: both act); recordOutcome answers write-failed for a failed result, no-repo-identity for a null identity and recorded for an answered write; the stillPrMerged describe block is deleted. test/reconcile/reap-failed-readings.test.mjs, extended with its existing temp-repo and PATH-stub technique: (1) a dry run with PLOT_REAP_RECORD_HOME pointing at a regular file, so mkdir under it fails, exits 1, ends its summary line with recorded=0 and warns on stderr with "Do not run --yes" (fails before: exit 0 and no recorded= field); (2) a dry run that writes ends with recorded=1 and exits 0; (3) a merged branch whose tip read fails is kept with "tip-unread" in the dry run, is absent from the record, and is kept at --yes (fails before: the row is recorded and acted on); (4) a desk whose HEAD read fails, run with --yes --plan-slug, is kept with tip-unread and its worktree stays on disk (fails before: the desk is removed). Seams for one failed tip read: for case (4), a desk whose HEAD is a symbolic ref to a branch that does not exist, so both the files-first reader and git rev-parse fail for that desk only; for case (3), the files-first reader (packages/domain/src/adapters/refs/refs-git.ts:730-731) answers a loose ref from disk before git rev-parse runs, so a PATH stub alone does not fail the read, and the slice adds a resolve override to the reap entry's Context for the test if no on-disk shape fails the reader for one listed branch; the test names the seam it uses --> → TBD

## Notes

Created on 2026-12-10 from issue #2886, reviewing PR #2885. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

Amended 2026-12-10 from panel round 1 (13 amendments).

The slice stays one branch: the three tip reads, the verdict rules and the record write share `recorded-reap.ts` and one test file, and the repair change is a few lines in a file the other changes do not touch. No open PR or plan touches `reap.ts`, `recorded-reap.ts` or `workflows/reconcile.ts` (panel round 1, factory-fit juror).

**Docs to update:** the TSDoc of `recordedBranchVerdict`, `recordedWorktreeVerdict`, `recordOutcome`, `tipUnread` and `ReapRecord.write`; `HELP_TEXT` in `reap.ts:181-210`, which gains the `recorded=` field and the exit 1. `skills/plot/scripts/plot-reap.sh` is a launcher and holds no `--plan-slug` text. The changeset is a patch for `plot`.

**Proposed MoSCoW tier:** Should.

## Open Points

- [x] `[question-kept-behaviour]` Which behaviour stays? — Listed under `### Kept behaviour`.
- [x] `[question-repair-motivation]` State that the defect holds only for a prefixed branch whose plan slug differs. — Done in Motivation, citing `reconcile.ts:449-454`.
- [x] `[question-branch-prefixes-orphan]` Does the slice remove `branchPrefixes` and its comment? — Yes, with the board entry's `readingsFrom` read (`[decision-repair-names-the-pair]`).
- [x] `[question-still-merged-decided]` Close `[question-still-merged]` as remove. — Done (`[decision-still-merged-removed]`).
- [x] `[question-act-scoped-empty-tip]` Does `pinTip` cover `--yes --plan-slug`, and which function writes the dry run's `tip-unread` keep row? — `pinTip` covers branch and claim rows; `tipUnread`, called before the mode branch, writes the keep row in every mode and covers the `act-scoped` worktree (`[decision-act-scoped-worktree]`).
- [x] `[question-refusal-consumers]` Which readers switch on the union? — The union is `RecordedRowRefusal`; no `RecordedRefusal` type exists. Its one consumer is the entry, which joins the refusals into the keep row's reason string (`reap.ts:1069`, `:1336`, `:1491`) and switches on no value. The correctness juror's reading wins over the factory-fit juror's "reason switch".
- [x] `[question-stranded-rows]` Name the reason the operator sees for an empty live tip. — `keep <label> the tip could not be read — tip-unread`; a later dry run reads the tip again. A recorded `''` comes only from a pre-change record inside `Checks wait` (`[decision-empty-tip-refuses]`).
- [x] `[question-dry-run-callers]` Name the callers that run `--dry-run`. — `plot-reconcile-scan.sh:3364` runs `--sweep-temp --dry-run`, `temp-sweep-shell.ts:40` runs `--sweep-temp --yes`, and `auto-deliver.ts:420` runs `--yes --plan-slug`. None reaches the record write (`[decision-exit-one]`).
- [x] `[question-test-seams]` How does a test force a failed record write and one failed tip read? — Named in the slice's `tests:` comment: `PLOT_REAP_RECORD_HOME` at a regular file for the write; a desk HEAD that names a missing branch for the worktree tip; and, for one branch tip, a resolve override where no on-disk shape fails the files-first reader.
- [x] `[question-docs-and-bundle]` Move the Docs line, name the changeset, keep the bundle uncommitted. — Done in Notes and in `builds:`.
- [x] `[question-one-tip-read]` Would one `readTip` that cannot return `''` replace the checks? — No new reader: the port keeps answering `PortResult`, and one domain predicate, `tipUnread`, called at one place per kind, replaces the separate checks.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "questionHistory": [],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": true},
    "domain": false,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": false, "scalability": false},
    "tradeOffs": false
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
