# The queue reads a brief from the state branch

> With `State branch` declared, `/plot-implement` books a slice's brief on the state branch and `plot-dispatch.sh` reads it there, but fleetd's queue reads the brief on `origin/<default>` only, so the slice holds on `no-brief` beside an idle agent until the state branch merges; the queue reads a brief at the ref the dispatcher reads it at, and a hold on `no-brief` names the ref it looked at.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4143
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4157 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/the-queue-reads-a-brief-from-the-state-branch`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- fleetd's queue treats a slice's brief as present where the brief exists on the state ref (`State branch`) or on the slice's base ref. A slice briefed only on the state branch is handed to a free agent on the next tick.
- With no `State branch` key, the queue reads the same ref as before.
- The queue's `no-brief` hold names the ref it read, so a brief on another ref is visible to a person.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's fleet view reads the same queue reading; a slice briefed on the state branch leaves `no-brief` and shows its next hold. -->

## Motivation

Issue #4143 reports it with plot 2.45.0 under launchd. With `State branch: plot/state` declared, `/plot-implement` booked the slice's brief and `Started:` record on the state branch only. `plot-dispatch.sh` read the brief from the state ref and printed `handed over feature/<slice> → the registry`. fleetd never handed the slice to the free agent: every tick printed `no-brief=4` and `assigned=0`. After the state branch merged into the default branch, the next tick read `assigned=1`.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11. The issue holds, and no merged PR since 2026-12-10 touches it:

- **The queue's brief reading uses one ref.** `briefPresent` in `packages/fleet/src/server/entry/registryd-main.ts:1238-1251` calls `refs.fileExistsSync(sliceBaseRef(sliceBase, 'origin/<default>'), '.plot/briefs/<suffix>.md')`. It never reads the state ref. Its comment says it reads "the same path and the same ref `plot-dispatch.sh`'s `brief_present` reads", which no longer holds where `State branch` is declared.
- **The dispatcher reads two refs.** `brief_ref` (`skills/plot/scripts/plot-dispatch.sh:535`) goes through `rec_ref` (`:534`), which runs `plot-record-ref.mjs` where `State branch` is declared. The domain's `readRefFor` (`packages/domain/src/workflows/record-listing.ts:97`) returns the state ref's local tip when it holds the path, and `origin/<default>` otherwise. `skills/plot-dispatch/SKILL.md:345-347` documents this.
- **fleetd's brief ask already reads the state ref.** `briefHomeOf` and `briefRefsOf` (`packages/fleet/src/shared/auto-dispatch.ts:91-117`) list `origin/<state branch>` before `origin/<default>`. The queue's gate is the one brief reader that does not.
- **The queue reads the config key already.** `fleet-scan.ts:878` reads `State branch` and passes `recordSource: { stateBranch, defaultBranch }` (`:962`), so the value reaches the scan but not `briefPresent`.
- **Neither side reports the mismatch.** The dispatcher says "handed over"; the queue counts `no-brief=N` with no ref.

## Design

### Approach

- **`[decision-one-ref-rule]` The queue reads a brief through `readRefFor`.** The `briefPresent` world in `registryd-main.ts` takes the `State branch` value (`''` where absent) and asks `readRefFor(refs, { stateBranch, defaultBranch }, briefPath)` for the ref, the call `plot-record-ref.mjs` makes. No second rule for "where a brief lives" is written. The brief is present where the blob exists at that ref.
- **`[decision-sprint-base-keeps-its-ref]` A sprint slice keeps its base ref.** `sliceBaseRef` names the sprint branch for a slice whose plan only a sprint branch holds, and `plot-brief-book.mjs --branch` books that brief on the sprint branch. A non-empty `sliceBase` is read there as today. The state ref applies to a slice whose base is the default branch, where `plot-dispatch.sh` reads it.
- **`[decision-no-state-ref-reads-default]` A state ref absent from the clone reads as the default branch.** `readRefFor` answers `origin/<default>` where the state ref does not resolve or the presence read fails, so a clone that never fetched the state branch behaves as before and a failed read never reads as "no brief".
- **`[decision-hold-names-its-ref]` The `no-brief` hold names the ref it read.** `--once` prints the branches under each hold. A branch held on `no-brief` prints the ref and path it looked at, as `plot-dispatch.sh` prints `no brief at <ref>:<path>` (`:3693`).
- **`[decision-dispatch-stays]` `plot-dispatch.sh` keeps its reading and gains no refusal.** The issue's second option, a refusal when the brief exists only on the state branch, would refuse what the dispatcher correctly accepts. Once the queue reads the same ref, the hand-over holds nothing for this cause.
- **`[decision-test-pair]` A test holds the two readers together.** A corpus test asserts that, for a clone with a state ref, `briefPresent` and `plot-dispatch.sh`'s `brief_present` answer alike for a brief on the default branch only, on the state ref only, on both, and on neither. The two implementations are a declared duplicate under "A Shell Script Asks The Domain", and a test that says they agree is what makes the duplicate safe.

### Open Questions

- [ ] `[question-agent-reads-brief]` Where does the agent read the brief once it holds the slice? The worker prompt tells it to read `.plot/briefs/<suffix>.md` (`packages/domain/src/rules/worker-prompt-text.ts:69`) from its desk, which is cut from `origin/<default>`. A brief on the state branch only may not be in that tree. The slice runs a hand-over against a state-branch-only brief in a sandbox repository and records whether the agent finds it. Recommendation: if it does not, the desk's start reads the brief from the same `readRefFor` ref and writes no copy into the tree.
- [ ] `[question-ref-staleness]` The state ref's local tip may lag `origin/<state branch>`, because `readRefFor` reads the local tip, as the dispatcher does. fleetd's state-sync pass (`state-sync-tick.ts`) fetches it. The slice confirms the tick that reads briefs runs after that fetch, or reads `origin/<state branch>`. Recommendation: match the dispatcher exactly, and name the lag in the hold's ref.
- [ ] `[question-sprint-state-ref]` Does a sprint slice's brief ever sit on the state branch? `plot-brief-book.mjs --branch` books it on the sprint branch, so the plan assumes not. The slice checks with `State branch` declared and a sprint plan. Recommendation: read the sprint base first, then the state ref, if the check shows a brief there.
- [ ] `[question-other-readers]` Other brief readers (`attention.ts:60` `briefExists`, `row-identity.ts:168` and the board's `briefState` row hint) may read the default branch only. The slice lists each and fixes only the ones that share the queue's decision. Recommendation: one `briefRefOf` function in the domain for every reader, in this slice if each is small, otherwise a follow-up plan.

## Slices

### The queue reads the brief where the dispatcher reads it

- `bug/the-queue-reads-a-brief-from-the-state-branch` — `briefPresent` in the queue world reads the brief at `readRefFor`'s ref, with the `State branch` value passed from the scan, and the `no-brief` hold names the ref <!-- builds: the briefPresent change in registryd-main.ts and the State branch value passed to it, a domain rule for the brief path and ref beside brief-path.ts if the hold line needs one, the hold line in the --once output, the corrected comment, and the audit of the other brief readers --> <!-- tests: tests that fail before the change. packages/fleet/test/unit/registryd-main.test.ts: with a state ref holding .plot/briefs/x.md and origin/main not holding it, briefPresent answers true (fails before: false); with the brief on origin/main only it answers true; with neither it answers false; with no State branch declared it reads origin/main as before; with a declared state ref absent from the clone it reads origin/main; with a non-empty slice base it reads the sprint ref. packages/fleet/test/unit/queue-reading.test.ts: a slice briefed on the state ref only is not held on no-brief and reaches the matcher (fails before: held no-brief). packages/domain/corpus: briefPresent and plot-dispatch.sh brief_present agree on the four placements above, and a disagreement names both answers and the subject. A --once test: the no-brief line names the ref read. --> → TBD → #4175

## Notes

Created on 2026-12-11 from issue #4143. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the reading, the hold's wording and the agreement test change together, and the agreement test needs the new reading to exist.

**Docs to update:** the comment above `briefPresent` in `registryd-main.ts`, which claims the dispatcher's ref; the `no-brief` line in `skills/plot-fleet/SKILL.md`; and the "State branch" section of `skills/plot-dispatch/SKILL.md`, which says what the dispatcher reads and must now say that fleetd's queue reads the same ref.

**Tier reasoning:** the defect stalls a dispatched slice beside an idle agent until a person merges the state branch, and it loses no work and merges or deletes nothing. It hits only a repository that declares `State branch`, which is the configuration for repositories with a restricted default branch.

**Proposed MoSCoW tier:** Should.
