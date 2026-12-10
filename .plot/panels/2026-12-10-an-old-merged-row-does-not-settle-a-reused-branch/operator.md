# Operator juror

Position: reject

Lens: a person running fleetd and the board. Every cited line was read on `origin/main` at `f2cf27e5f` (15 commits past the plan's `13bfe341f`; the cited lines have not moved).

## (a) Is the defect stated truly?

Yes, for the line it names. `packages/fleet/src/shared/queue-reading.ts:400` unions `indexMergedHeads(rows)` into the global `merged` set, and `:441` hands `new Set([...merged, ...provenFor(plan)])` to every plan. `indexMergedHeads` (`packages/domain/src/rules/known-pr.ts:60`) reads neither `mergedAt` nor the plan. `subjectProvenOf` (`packages/fleet/src/server/entry/registryd-main.ts:888-930`) has the adding-commit guard the index fold lacks.

The plan understates the defect in two places:

- It names only one of the four places that answer "merged" for a reused name. The other three are listed under (b), and the operator sees the same `already-merged` or silent drop through each of them.
- The Changelog line "The plan walk keeps its own guard" (plan line 19) is false for the population this plan is about. `indexSettlesBranch` (`known-pr.ts:187-191`) returns `true` for any settled merged row where `refTip === null`. A claimable slice has no ref, so the board's plan walk (`packages/domain/src/workflows/plan-walk-branches.ts:460`) still shows the reused branch as `merged (PR #<old>)`.

## (b) Does the Approach fix it without a new defect?

No. In production, the branch that the plan takes out of the queue's index fold still reads `landed` through each of three other paths. The operator sees no change.

1. **The merged listing re-adds the head on the normal path.** With a complete store, `mergedBranches` takes the delta path and returns `new Set([...deltaHeads, ...indexMergedHeads(store?.rows ?? []), ...carriedHeads])` with `whole: true` (`registryd-main.ts:1251-1252`). That set becomes `listing.merged` and joins the global `merged` at `queue-reading.ts:400` before any per-plan set exists. The plan sees this union and defers it (`[question-listing-union]`, plan line 50), but in a fleet whose store reads `complete: true`, this union is the path that runs. The full-listing path and `carriedHeads` (`:1107`, `:1215`) carry the newest 500 (GitHub) or 50 (Bitbucket) merged heads by name, and a reused name from recent work lands there too.
2. **The merge memo answers `merged` before any host call.** `[decision-unread-asks-host]` (plan line 44) says the branch "reaches `queuedHasLanded` as any unsettled branch does". In fleetd, `queuedHasLanded` goes through `askMerged` → `merges.ask` (`registryd-main.ts:1111-1112`, `:1306`). The memo is built with `settledMergedHeadsFrom` (`:3489`), which reads `indexSettledMergedHeads`. That set has no date and no plan, so it holds the old row's head, and `mergeMemoOver` answers `answered('merged')` with no host call (`:713`). `queuedHasLandedOf` maps that to `landed` (`:1026-1048`), and `whyNotReady` prints `already-merged` (`packages/domain/src/rules/queue.ts:602`). PR #4101's approved plan keeps this shortcut word for word ("A branch the index settles as merged is answered `merged` with no call and no hold", `docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md:44`), and it also holds a `merged` reading at any age.
3. **The host question has the same exposure.** `plot-host.sh pr-merged` answers "has ANY PR for this branch merged?" (`skills/plot/scripts/plot-host.sh:71`; `skills/plot/scripts/plot-pr-merged.sh`, "AND THE QUESTION IS 'ANY', NOT 'THE NEWEST'"). For a reused name with an old merged PR, the host says `merged`. The hand-over world asks the host fresh (`registryd-main.ts:1388`) and gets the same wrong `landed`. So "the host question still answers" (`[question-sprint-plans]`, and the Changelog's "goes to the host question as before") moves the misreading from the index to the host. It does not remove it.

Operator-visible result after both plans land: the reused-name slice still never starts. The old reading drops it silently from the queue. The new reading may surface it as an `already-merged` hold (`HOLD_SCOPE`, `registryd-main.ts:4460`) once the merged-set path is fixed, but path 2 or 3 still answers. The board's planning card keeps saying `merged (PR #<old>)` through path (a)'s walk. Nothing in the tick line or the board names *a reused name was refused an old merge*, so the operator cannot tell a working guard from a dead one. The plan's Board impact note (plan line 21: "a slice that a reused name wrongly showed as `already-merged` shows as claimable") does not hold in any production path.

There is a smaller new defect. A per-plan failure (`planAdditionDates` failed, or a sprint-only plan with no date on `origin/<default>`) silently removes the index's answer for every branch of that plan, including branches that really merged more than 500 (or 50) merges back, the #1454 case at `queue-reading.ts:390-394`. On GitHub the memo hides this. On a path that reaches the host, it costs one `pr-merged` per such slice. Nothing tells the operator that the date read failed. The tick line has no word for it, unlike `merged-set=unaskable(<kind>)`.

Cost: `[decision-plan-date]` adds a second `git log <ref> --diff-filter=AR --name-status -- <dir>` per plan directory per tick (`packages/domain/src/adapters/refs/refs-git.ts:1163-1169`), beside the one `subjectProvenOf` already runs (`registryd-main.ts:903`). The plan does not say whether the two walks share one call. Rollback is a plain revert with no persisted state, which is fine.

## (c) Are the slices and tests sufficient and fails-first?

No. Each named test uses a fake `QueueWorld` or a fixture refs port. "asks queuedHasLanded once" (plan line 58) passes against a fake whose `queuedHasLanded` answers what the test tells it. In production the memo answers `merged` for the same branch with no host call. The fleet tests do not drive `mergedBranches` on the delta path, `mergeMemoOver` over `settledMergedHeadsFrom`, or a host fixture whose `prMerged` answers `merged` for any PR on the name. Each of those keeps the slice landed, so the tests would turn green while the defect stays.

## (d) Amendments

The approach needs a redesign, not a patch. These are the changes before a re-review:

1. Name every reader that settles a reused name and give each the plan-date guard, or state why it is exempt: the queue fold (`queue-reading.ts:400`), the merged listing's index union and `carriedHeads` (`registryd-main.ts:1251`, `:1215`), the memo's settled heads (`:3489`, `:713`), the plan walk's refless branch (`known-pr.ts:189`), and the host's `pr-merged` (`plot-host.sh:71`). `[question-listing-union]` cannot stay open. It is the path a complete store runs.
2. Replace "the branch goes to the host question as before" with a host question that can be dated: for example `pr-merged-heads` or a listing row carrying `mergedAt` and number, compared against the plan's adding date. As written, the host answers "any PR merged" and repeats the misreading.
3. Make the PR #4101 memo shortcut plan-aware, or take the queue's `queuedHasLanded` off the index shortcut for a branch the date guard refused. State this as a coordination decision with #4101, not only a merge order.
4. Correct the Changelog line about the plan walk's guard and the Board impact note, and decide whether the board's plan walk applies the same date guard, so the board and fleetd show one answer for one branch.
5. Add one production-path test per reader in amendment 1: `mergedBranches` on the delta path with a complete store holding an old merged row, `mergeMemoOver(host, settledMergedHeadsFrom(...))` for that head, and a host fixture whose `prMerged` answers `merged` for any PR on the name. Each must show the reused slice claimable, and each must fail on `main`.
6. Give the operator a word for the refusal: a tick-line count of index rows refused as older than their plan, and a distinct word where `planAdditionDates` failed. Then "the guard ran and refused" and "the date was not read" are not both silent.
7. Say whether `planAdditionDates` shares the `planAdditions` walk (one `git log` with `%H %cI`) so the tick runs one walk per plan directory, not two.

## Evidence

Read: the plan file in this worktree (70 lines); `origin/main` `packages/fleet/src/shared/queue-reading.ts:300-520`; `packages/fleet/src/server/entry/registryd-main.ts:695-760, 880-930, 1020-1050, 1100-1120, 1155-1320, 3480-3500, 4450-4470`; `packages/domain/src/rules/known-pr.ts:40-200`; `packages/domain/src/rules/queue.ts` (grep for merged and already-merged); `packages/domain/src/workflows/plan-walk-branches.ts` (grep for indexSettlesBranch and refTip); `packages/domain/src/adapters/host/host-shell.ts:440-470, 528-540`; `packages/domain/src/adapters/refs/refs-git.ts:1163-1186`; `skills/plot/scripts/plot-pr-merged.sh` (header); `skills/plot/scripts/plot-host.sh` (grep pr-merged); `docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md` on `origin/main` (grep for memo, settled and index).

Ran: `git fetch -q origin main`, `git fetch -q origin bug/fleetd-reuses-a-not-merged-reading`, `git show origin/main:<path>`, `git grep … origin/main`, `git log --oneline 13bfe341f..origin/main`, `git log origin/main..origin/bug/fleetd-reuses-a-not-merged-reading`, `gh pr view 4101 --json state,headRefName,title` (MERGED). No tests run. Earlier panel files under `.plot/panels/an-old-merged-row-does-not-settle-a-reused-branch/` were listed and not read.
