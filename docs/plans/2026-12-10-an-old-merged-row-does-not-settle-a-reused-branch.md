# An old merged row does not settle a reused branch

> A merged PR-index row settles a branch by head name alone, so a slice whose branch name an older, merged PR already used reads as landed: the queue never starts it, and the plan walk can deliver its plan. A branch name whose PR merged is never claimed again, and a live slice that already carries such a name holds with a named reason until a person renames it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** public-plot-narrows-to-planning
- **Issue:** #1832
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3
- **Approved:** 2026-12-15, jwloka, plan-PR #4110 merged
- **Started:** 2026-12-15, Jan Wloka, `bug/a-merged-branch-name-is-not-claimed-again`
- **Started:** 2026-12-16, Jan Wloka, `bug/a-reused-branch-name-holds-its-slice`
- **Delivered:** 2026-12-16
- **Released:** 2026-12-19, v3.1.0

## Changelog

- A slice claim refuses a branch name that already has a merged PR, with the refusal `branch-merged-before`. A new slice needs a new branch name.
- A slice of a Draft, Design or Approved plan whose branch name another plan's slice also names, where a merged PR exists on that name, holds with the reason `branch-name-reused`: the plan walk, the queue, the merge memo, the delivery check and `plot-release-refs.sh` read no merge for it until a person renames the slice.
- `plot-ask.mjs branch-reuse` and a `/plot-reconcile` section list every such slice. `/plot-idea` flags a slice branch that already has a merged PR.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. A held slice shows `branch-name-reused` where a reused name showed `merged (PR #<old>)` or `already-merged`. -->

## Motivation

Review finding #1550, a member of the umbrella #1832 ("Board reads: PR index, leader stream and brief indicator"), reviewed PR #1548 and found that since #1548 the queue folds every `MERGED`, non-draft index row into its merged set. The index holds the whole history, while the host listing it supplements holds the newest 500 merged PRs on GitHub and 50 on Bitbucket. A slice whose branch name an earlier merged PR used reads as merged, leaves the queue and is never dispatched. #1550 was closed in favour of #1832 with this finding still open.

Verified on `origin/main` at `ea047e927` on 2026-12-15. Every path that answers "did this branch land" reads the name, not the PR:

- **The queue.** `packages/fleet/src/shared/queue-reading.ts:447` builds `merged` from `listing.merged`, `indexMergedHeads(rows)` (`packages/domain/src/rules/known-pr.ts:60`) and the foreign store's keys. `mergedBranches` (`packages/fleet/src/server/entry/registryd-main.ts:1384`, `:1417`) unions the same heads into the listing.
- **The merge memo and the reaper.** `mergeMemoOver` (`registryd-main.ts:726`) answers `merged` from `indexSettledMergedHeads` with no host call and, since #4101, holds a `merged` reading at any age. The reaper reads that answer.
- **The plan walk and delivery.** `indexSettlesBranch` (`known-pr.ts:187-191`) settles a refless branch on any merged row, and a branch with a remote ref where the ref's tip equals the row's `headSha`. The merge controller does not delete a merged branch (`merge.ts:825-826`), so `origin/<name>` stays at the old PR's head until `plot-release-refs.sh` releases it. A new plan that names that branch reads its slice `MERGED`, and `allSlicesConfirmed` and auto-delivery can deliver the plan with the slice never built.
- **The host question.** `deliverability.ts:227` asks `Host.prMerged(branch)`, and `pr-merged <branch>` answers "has any PR on this head merged" (`skills/plot/scripts/plot-host.sh:71`).
- **`plot-release-refs.sh`** deletes a delivered plan's remote refs where any PR for the branch merged and none is open (`:210-232`, `:288-296`).

**The case does not occur on a live plan today.** Measured 2026-12-15 over 906 plans on `origin/main`: 1462 slice branch names, of which 3 are named by two plans each (`bug/the-default-branch-repairs-itself`, `feature/the-machine-keeps-the-daemon-alive`, `feature/the-registry-supervises-its-agents`). Each has one merged PR (#748, #699, #695), and all six plans are Released. The exposure is latent; one of its paths ends in a delivery and a remote ref deletion, which cannot be undone.

The governing rule is "A Decision Reads The Index" in CLAUDE.md: the index supplies `pr: 'MERGED'` only as a terminal answer, and a missing answer means *ask the host*. A merged PR on a reused name is a terminal answer about the wrong slice. The fix removes the reuse instead of teaching every reader to tell two PRs of one name apart.

## Design

### Approach

- **`[decision-no-reuse]` A branch name whose PR merged is never claimed again.** Decided by jwloka on 2026-12-15 (challenge round 3). The claim step that cuts a slice desk and writes the `plot: claim <branch>` commit (`packages/domain/src/workflows/agent-loop.ts:827`), the dispatch controller and `restart`'s origin cut (`originResume`) refuse a branch that has a merged PR, with the refusal `branch-merged-before` naming the branch and the PR number. The answer is terminal: a non-draft `MERGED` index row refuses with no host call, and a missing row asks `Host.prMerged(branch)`. A host that cannot answer refuses the claim as `unaskable`, and the next pass asks again; the index never says no. Reason: one name then means one PR, so every reader that settles a branch by name is right again, and no reader needs a plan-relative date or cut.
- **`[decision-refs-stay]` Merged remote refs stay until delivery.** Decided by jwloka on 2026-12-15. `plot-release-refs.sh` remains the only deleter of a merged slice's remote ref, and the merge controller keeps `deleteBranch: false`. Reason: the ref is the delivery check's evidence and the reaper's pinned anchor; delete-on-merge would add a second deleter.
- **`[decision-no-cut-reading]` No reader places a merge against a plan.** Decided by jwloka on 2026-12-15. The plan adds no `cutBase` index field, no `PR_INDEX_VERSION` bump, no `Refs.planStarts` or plan-landing read, no dated host question and no plan anchor. Reason: the round-2 design needed all of them and still had two HIGH findings (F5: the claim range of a sprint slice reads an earlier slice's claim; F6: a branch with a remote ref settles on the old merged head). Refusing the reuse removes the question both findings answer.
- **`[decision-reuse-hold]` A slice that already carries a reused name holds with its reason.** Decided by jwloka on 2026-12-15. One domain rule, `reusedSliceBranches` in `rules/known-pr.ts`, takes the plan files as values and answers each slice branch of a Draft, Design or Approved plan whose name a slice of another plan, in any state, also names. Where a terminal `MERGED` answer exists for that name, the slice holds as `branch-name-reused`: the plan walk reads it `unknown`, `allSlicesConfirmed` and the delivery check do not confirm it, the queue holds it with the new hold reason `branch-name-reused` beside `merge-unknown`, the merge memo answers the branch as an unanswered call (which the reaper keeps), and `plot-release-refs.sh` refuses `branch-name-reused` and deletes nothing. Nothing renames a slice automatically; the hold ends when a person renames the slice in the plan or releases the claim. The rule reads plan files only, so it costs no host call, and it holds for a name reused in a later plan as well as for a legacy one.
- **`[decision-sweep]` One question lists the reused slices.** `plot-ask.mjs branch-reuse` prints each held slice with its plan, the other plan that names the branch, and the merged PR number. A `/plot-reconcile` section prints the same list with the rename as its remediation. `/plot-idea` runs the question for its new plan and flags any slice branch with a merged PR before the plan PR opens.

### Kept behaviour

- A branch whose name only one plan names settles from its merged index row or the host's `mergedAt` exactly as today, with a remote ref or without.
- `releaseClaim`/`indexPrNumbers`, `loose-delete` and the local-branch sweep read the index only to refuse, and delete nothing on a merged row.
- fleetd's repair and revert branches (`repair-start-world.ts:81`, `revert-start-world.ts:167`) are not slice claims and do not take the `branch-merged-before` refusal.
- `plot-reap.sh`'s local-branch kind keeps its containment-plus-own-commit rule and its pinned tip.

### Open Questions

- [ ] `[question-hand-pr-reuse]` A name first used by a PR that no plan names (a hand PR) is not in `reusedSliceBranches`, so a live slice that reuses it is not held. The claim refusal and the `/plot-idea` flag both ask the host and catch it for a new slice; an already-claimed legacy slice of that kind is not caught. Recommendation: accept, because the sweep measured no live case and a hand PR's name rarely matches a slice heading.
- [x] `[question-cut-base]`, `[question-bitbucket-date]`, `[question-cut-backfill]`, `[question-host-cost]` Closed in round 3: `[decision-no-cut-reading]` removes the cut field, the date fallback and the dated host question.
- [x] Review findings F5, F6 and F7 of round 2 are closed by `[decision-no-cut-reading]` and `[decision-reuse-hold]`: no reader reads a cut range, and a reused branch with a remote ref holds instead of settling on the old head.

## Slices

### A merged branch name is not claimed again

- `bug/a-merged-branch-name-is-not-claimed-again` — the slice claim, the dispatch controller and `restart`'s origin cut refuse `branch-merged-before` for a branch with a merged PR, and `/plot-idea` flags one <!-- builds: the branch-merged-before refusal in the claim step of packages/domain/src/workflows/agent-loop.ts, the dispatch verbs and rules/origin-resume.ts, read from a non-draft MERGED index row or Host.prMerged; the flag in skills/plot-idea/SKILL.md over plot-ask.mjs branch-reuse --> <!-- tests: tests that fail before the change. The agent loop with an index row MERGED for bug/x and no remote ref refuses the claim as branch-merged-before naming the PR and writes no claim commit (fails before: the claim commit is written). The same with no row and a hostFixture whose prMerged answers merged refuses with one host call; with prMerged answering not-merged it claims; with prMerged failing it refuses unaskable. plot-dispatch-command.mjs --branch bug/x and plot-restart-command.mjs on a merged name refuse branch-merged-before. A repair branch claim is not refused --> → TBD → #4265

### A reused branch name holds its slice

- `bug/a-reused-branch-name-holds-its-slice` — a live slice whose branch another plan also names, with a merged PR on that name, holds as `branch-name-reused` in the walk, the queue, the merge memo, delivery and `plot-release-refs.sh`, and `plot-ask.mjs branch-reuse` and `/plot-reconcile` list it <!-- builds: reusedSliceBranches in packages/domain/src/rules/known-pr.ts; the hold in readBranchReadings (workflows/plan-walk-branches.ts), allSlicesConfirmed, deliverability.ts, the branch-name-reused hold reason in rules/queue.ts and queue-reading.ts, mergeMemoOver in registryd-main.ts; the branch-name-reused refusal in plot-release-refs.sh through a bundle; plot-ask.mjs branch-reuse; a plot-reconcile-scan.sh section --> <!-- tests: tests that fail before the change. reusedSliceBranches over a Released plan A and an Approved plan B both naming bug/x answers B's slice and not A's, and answers nothing where only one plan names bug/x (fails before: the export is missing). The plan walk over plan B with origin/bug/x at the old merged row's headSha reads bug/x unknown with branch-name-reused and the plan not deliverable (fails before: it reads MERGED and allSlicesConfirmed answers true); the same without a remote ref reads the same. readQueue holds B's slice as branch-name-reused, not already-merged. reapProblems over mergeMemoOver with an index row MERGED for bug/x and a desk on bug/x keeps the desk and makes no host call for it (fails before: the memo answers merged and the desk is reapable). plot-release-refs.sh for delivered plan A refuses branch-name-reused for bug/x while B names it and deletes nothing. After B renames its slice, the walk reads A's slice merged as today --> → TBD → #4266

## Notes

Created on 2026-12-10 from #1550, a member of #1832; `Issue:` names the umbrella, which stays open for its other members. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Round 2 (2026-12-15).** A three-lens panel (index contract, destructive decisions, tests) answered `amend` unanimously; `.plot/panels/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch/r2-panel.md` holds the moderation. Its review at `e5c77d543` raised F5 and F6 (HIGH) and F7 (MEDIUM) against the plan-anchor design.

**Round 3 (2026-12-15).** jwloka decided the four points that `[decision-no-reuse]`, `[decision-refs-stay]`, `[decision-no-cut-reading]` and `[decision-reuse-hold]` record. The plan narrowed from a per-plan merge placement to a reuse refusal and a hold.

**Docs to update:** the TSDoc of `indexMergedHeads`, `indexSettlesBranch` and `mergeMemoOver` (a name is settled by its merged PR because a merged name is never claimed again; a reused name holds); the CLAUDE.md section "One Answer To "Did This Land"" (a slice claim refuses a merged name; a reused name holds as `branch-name-reused`), followed by `./scripts/check-agents-md.sh --write`; the `plot-ask.mjs` row in `skills/plot/scripts/README.md`; one changeset per slice naming this plan on its `plan:` line.

**Proposed MoSCoW tier:** Should. The case does not occur on a live plan today, and the two slices are small; the irreversible delivery and ref-deletion paths keep it above Could.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 3,
  "questionHistory": [
    {"q": "Does the listing union bypass the per-plan guard?", "a": "answered in round 2", "category": "technical"},
    {"q": "Does the merge memo bypass the per-plan guard?", "a": "answered in round 2", "category": "technical"},
    {"q": "Which direction does the date bound err for a plain merge commit and for Bitbucket?", "a": "answered in round 2", "category": "domain"},
    {"q": "Which callers of the merged set take the per-plan set?", "a": "answered in round 2", "category": "technical"},
    {"q": "Does planAdditionDates share one walk?", "a": "answered in round 2", "category": "nonFunctional"},
    {"q": "May a branch name whose PR merged be claimed again?", "a": "No: the claim refuses branch-merged-before from the host's terminal merged answer; a new slice needs a new name", "category": "domain"},
    {"q": "Should a merged slice's remote ref be deleted on merge?", "a": "No: refs stay until delivery; plot-release-refs.sh remains the only deleter", "category": "tradeOffs"},
    {"q": "Should readers place a merge against the plan through a recorded cut base or the plan's start date?", "a": "No: drop cutBase, the PR_INDEX_VERSION bump, the plan-start reads, the dated host question and the plan anchor", "category": "technical"},
    {"q": "What happens to a live slice that already carries a reused name?", "a": "It holds as branch-name-reused with a named reason, listed by a sweep, until a person renames or releases it; nothing auto-renames", "category": "domain"}
  ],
  "deferredItems": [
    {"q": "A name first used by a hand PR no plan names is not held for an already-claimed slice", "category": "domain", "context": "question-hand-pr-reuse"}
  ],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": true},
    "domain": true,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": true, "scalability": false},
    "tradeOffs": true
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
