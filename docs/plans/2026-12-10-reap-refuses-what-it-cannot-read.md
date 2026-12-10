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
- **Rounds:** 2

## Changelog

- The reconcile repair for a desk that needs `copy-then-reap` names the dry-run-then-yes pair and no longer a `--plan-slug` derived from the branch name.
- `plot-reap --dry-run` exits non-zero and warns when it cannot write the record, and prints no "would" row as recorded.
- A tip that cannot be read refuses the row with `tip-unread`, in the dry run and at `--yes`, for the worktree, branch and claim kinds.
- `stillPrMerged` either gains its production caller or is removed with its tests.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board reads no reap record and renders no reap row. -->

## Motivation

Review findings on PR #2885 (the recorded reap, `--yes` acts only on what a dry run recorded) are filed as #2886: MEDIUM 4, LOW 4, no HIGH. A reap deletes refs and worktrees, so an answer the reap cannot read must refuse and never proceed.

Verified on `origin/main` at `13bfe341f` on 2026-12-10. Four findings still hold:

- **MEDIUM, the repair names the wrong slug.** `packages/domain/src/workflows/reconcile.ts:447` sets `slug = slugOfBranch(candidate.tree.branch, branchPrefixes)` and `:454` prints `plot-reap.sh --yes --plan-slug <slug>`. `plot-reap` resolves the slug through `planPathFor` (`packages/board/src/server/entry/reap.ts:1655`), which matches a plan file, not a branch. Where the branch slug differs from the plan slug, no plan is found and nothing is reaped. The test at `packages/domain/test/workflows-reconcile.test.ts:242` passes only because its branch slug equals the plan slug (`one`). The readings the workflow takes (`PlanDrift`, `reconcile.ts:103`) carry no plan-to-branch map, so the workflow cannot resolve the right slug.
- **MEDIUM, a failed record write is ignored.** `reap.ts:1698` calls `ctx.reapRecord.write(...)` and discards the `PortResult`. When `repoIdentityOf` answers `null` (`:1695`), the write is skipped. Both paths print "would" rows and exit 0, so the next `--yes` acts on an older record that is still inside `Checks wait`.
- **LOW, a failed tip read becomes `''`.** `reap.ts:985`, `:1330` and `:1485` set `tipSha = tipResolved.ok ? tipResolved.value : ''`. A recorded `''` equals a live `''`, so `recordedBranchVerdict` (`packages/domain/src/rules/recorded-reap.ts:86`) passes `tip-changed` for a tip no run could read.
- **LOW, `stillPrMerged` has no production caller.** `recorded-reap.ts:144` is imported only by `packages/domain/test/recorded-reap.test.ts`.

Dropped as no longer holding: the second MEDIUM's "no warning" half. `reap.ts:1658` warns `no plan found for '<slug>'` when the plan does not resolve. The exit code stays 0 there and is out of scope here. The remaining findings (entry-point tests, the second-cycle branch, the `--yes` exit code, the port doc, `listPlans` and `Plan directory`) are not in this triage and stay on #2886.

## Design

### Approach

- **`[decision-repair-names-the-pair]` The `copy-then-reap` repair always names the dry-run-then-yes pair.** `reconcile.ts` prints `skills/plot/scripts/plot-reap.sh --dry-run, then skills/plot/scripts/plot-reap.sh --yes` and drops `slugOfBranch`, `branchPrefixes` for this repair and the `--plan-slug` branch. The pair works for any desk and needs no plan lookup. The unused import is removed where nothing else uses it.
- **`[decision-record-write-refuses]` An unrecorded dry run is a failed dry run.** `reap.ts` reads the `PortResult` of `reapRecord.write`. A `failed` result, or a `null` repo identity, writes `plot-reap: could not record this dry run — a later --yes will act on nothing or on an older record.` to stderr and returns 1 after the summary line. The decision is a domain function, `recordOutcome(identity, writeResult)`, in `packages/domain/src/rules/recorded-reap.ts`, returning `recorded` or the refusal name, so the entry only prints and exits.
- **`[decision-empty-tip-refuses]` An empty tip refuses the row.** `recordedBranchVerdict` and `recordedWorktreeVerdict` refuse `tip-unread` where the live `tipSha` or the recorded `tipSha` is `''`, before they compare the two. The entry keeps passing `''` for a failed read, so the unreadable answer reaches the rule and the rule decides. A dry run records no row whose tip is `''`: the row stays a "keep" with the reason `tip-unread`.
- **`[decision-still-merged-wired]` `stillPrMerged` gets its caller or goes.** At `--yes` the recorded path re-asks `prMerged(branch)` for a row recorded as "PR merged" and passes the fresh answer to `stillPrMerged`; anything but `merged` keeps the branch. The row's reason already says whether the dry run read a PR (`counters.rows` at `reap.ts:1355`). Where the slice finds that the live gate already asks the host for the same branch at `--yes` (`firstBranchRefusal` runs before the recorded verdict), the function adds no second question and the slice removes it and its four tests instead.
- **`[decision-arrows]` The code written in these changes is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package". The `reap.ts` entry keeps its `function` declarations where it only passes through.

### Open Questions

- [ ] `[question-still-merged]` Does the live gate already re-ask the host at `--yes`? If yes, `stillPrMerged` is dead and the slice removes it; if the gate reads a held answer, the slice wires it. Recommendation: read `firstBranchRefusal`'s `merge` input first; remove the function if both runs ask the same fresh question.
- [ ] `[question-plan-branch-map]` Should the reconcile readings gain a plan-to-branch map so the repair can name `--plan-slug` where it resolves? It needs a new reading in `plot-reconcile-scan.sh` and returns a one-command repair. Recommendation: no; the pair is one extra command and needs no new reading.
- [ ] `[question-write-exit]` Does a failed record write exit 1 or 2? Recommendation: 1, the code the entry already uses for a refused run.

## Slices

### The reap refuses what it cannot read

- `bug/reap-refuses-what-it-cannot-read` — the repair names the dry-run-then-yes pair, a failed record write exits non-zero, an unread tip refuses the row, and `stillPrMerged` is wired or removed <!-- builds: the copy-then-reap repair in packages/domain/src/workflows/reconcile.ts, recordOutcome and the tip-unread refusal in packages/domain/src/rules/recorded-reap.ts, the write-result handling and the three tip reads in packages/board/src/server/entry/reap.ts --> <!-- tests: tests that fail before the change. packages/domain/test/workflows-reconcile.test.ts: a desk on branch bug/deliver-reads-the-plan-at-the-pulse-ref whose plan slug differs names the dry-run-then-yes pair and no --plan-slug (fails before: it prints --plan-slug deliver-reads-the-plan-at-the-pulse-ref). packages/domain/test/recorded-reap.test.ts: recordedBranchVerdict and recordedWorktreeVerdict refuse tip-unread for a live '' and for a recorded '' with equal values (fails before: both act); recordOutcome answers the refusal for a failed write and for a null identity. test/reconcile/reap-failed-readings.test.mjs: a dry run whose record write fails exits 1 and warns, and a branch whose tip read fails stays kept with tip-unread in the dry run and at --yes (fails before: exit 0 and the row is acted on) --> → TBD

## Notes

Created on 2026-12-10 from issue #2886, reviewing PR #2885. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the three tip reads, the verdict rules and the record write share `recorded-reap.ts` and one test file, and the repair change is a few lines in a file the other changes do not touch.

**Docs to update:** the TSDoc of `recordedBranchVerdict`, `recordedWorktreeVerdict` and `ReapRecord.write`; the help text of `plot-reap.sh` where it names `--plan-slug` as the reconcile repair.

**Proposed MoSCoW tier:** Should.

## Open Points

- [ ] `[question-kept-behaviour]` Which behaviour stays: the pair fallback for a null slug, the other recorded refusals (`tip-changed`, `now-checked-out`, `default-branch`) and the `no plan found` warning at `reap.ts:1658`? The plan has no `### Kept behaviour` list. — *Shape panel round 1; amend*
- [ ] `[question-repair-motivation]` The Motivation says the repair prints `--plan-slug <slug>` always; `reconcile.ts:447-455` already prints the pair when the slug is null. State that the defect holds only for a prefixed branch whose plan slug differs. — *Contradiction and deliverable lenses; amend*
- [ ] `[question-branch-prefixes-orphan]` Dropping `slugOfBranch` orphans `ReapReadings.branchPrefixes`, the `deskFindings` parameter and the comment at `reconcile.ts:435-446`. Does the slice remove them? — *Estate and contradiction lenses; amend*
- [ ] `[question-still-merged-decided]` Four jurors read `firstBranchRefusal` asking the host fresh before the recorded verdict. Close `[question-still-merged]` as remove, and drop the wire-it branch of `[decision-still-merged-wired]`. — *All four lenses; amend*
- [ ] `[question-act-scoped-empty-tip]` `--yes --plan-slug` reads no record, so the verdict rules never refuse an empty tip there. Does `pinTip` cover it, or does the entry add a `tip-unread` check? Which function writes the dry run's `tip-unread` keep row? — *Estate, contradiction and deliverable lenses; amend*
- [ ] `[question-refusal-consumers]` `tip-unread` joins `RecordedRowRefusal` and `RecordedRefusal`. Which readers switch on these unions? — *Contradiction and deliverable lenses; amend*
- [ ] `[question-stranded-rows]` An empty live tip also hits a detached desk and a claim row whose remote ref is gone. The row stays kept and a later dry run retries it. Name the reason the operator sees. A recorded `''` can come only from an old record inside `Checks wait`; say so. — *Cost lens; amend*
- [ ] `[question-dry-run-callers]` A failed record write makes `--dry-run` exit 1. Name the callers that run `--dry-run` and confirm none treats 1 as fatal on an unattended path. Close `[question-write-exit]` as 1 and `[question-plan-branch-map]` as no. — *Cost lens; amend*
- [ ] `[question-test-seams]` How does a test force a failed record write, and a failed tip read for one branch only? `test/reconcile/reap-failed-readings.test.mjs` already exists: the slice extends it and reuses its copied-scripts technique. — *Estate and deliverable lenses; amend*
- [ ] `[question-docs-and-bundle]` The Docs line names `plot-reap.sh`, which holds no `--plan-slug` text; the usage is in `reap.ts:~204`. State that the generated bundle stays uncommitted (`check-no-bundle-diff.sh`) and name the changeset. — *Estate and deliverable lenses; amend*
- [ ] `[question-one-tip-read]` Would one `readTip` that cannot return `''` replace the check in two verdict functions and the entry? No lens asked. — *Panel moderation, shared blind spot*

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
