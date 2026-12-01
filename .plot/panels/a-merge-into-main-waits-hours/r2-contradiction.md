# Round 2, contradiction lens

Position: amend

## Ran versus read

- Ran: `git fetch`; `git log origin/main --first-parent` and `--name-only` over 2026-11-24 18:00 to 2026-11-25 04:00; `git show -m --first-parent --name-only 15b0dd0f7`; `git log -S'main-push' -- .github/workflows/ci.yml`; greps for `stack-full`, `stackVerdict` and `plotPaths` across `packages/*/src`.
- Read: `settled-past.ts`, `merge.ts:655-690`, `auto-merge.ts:325-340,450-460`, `ci.yml:60-94`, the sibling plan 2026-11-17 (Motivation, Step 1 to 4, Done When), and the round-1 panel file.
- Not run: `gh` (no CI run list, so the 5-of-8-cancelled claim and the 30 refusals stay unchecked).
- Did not find: `rules/merge-ports.ts` does not exist. The file is `packages/board/src/server/entry/merge-ports.ts`.

## 1. False or contradicted claims

- The plan says fleetd pushes "a delivery or bundle commit about every 10 minutes" and that those commits make the tip unsettled. The first-parent log shows 6 PR merges by `plot-merger[bot]` from 23:52 to 01:44 (+0100): #3709, #3712, #3713, #3715, #3718 and #3717, plus #3708 at 02:14. They land 18 to 28 minutes apart. Each is a code merge (`15b0dd0f7` changes `packages/fleet/src/...` and `CLAUDE.md`). Each "plot: deliver" commit touches only `docs/plans`, `docs/plans/delivered` and `docs/sprints`, and each "build the board artifact" commit touches only `skills/plot/scripts/board/*.mjs`. All three kinds fall inside the 2026-11-17 path set, except the code merges. So `settledPast` cannot cover the code merges by design, and widening `plotPaths` (slice 2's lever) cannot help.
- The tip was moved by fleetd's own legal code merges. The hold ran as designed: one unsettled code merge at a time. A person's PR queued behind 6 fleetd merges, and each merge reset the 20-minute settle. The Motivation line "fleetd merged #3713, #3715 and #3717 inside those windows" is the same fact seen from the other side: fleetd's arm won each window and a person's 3-minute retry did not.
- The sibling's Changelog (2026-11-17, State: Released, v2.35.0) lists `stack-full` and `paths-overlap` as shipped. `grep stack-full|stackVerdict packages/*/src` returns nothing. Step 4 was conditional ("runs only if the measure after slice 2 stays under 3 merges per hour"), and the Changelog describes it as if it ran. The sibling is not honest about what shipped, and this plan inherits that. The data above gives about 3 merges per hour, which is right at that sibling's trigger.
- `question-person-merge-plotpaths` is answered: yes, the person's path never gets the allowance. `plotPaths` appears only in `fleet/src/shared/auto-merge.ts:458,492,520` and `workflows/merge.ts:666-672`. `board/src/server/entry/merge-ports.ts` has no `plotPaths`, so in `mergeAt` `plotPaths === undefined` and `covered` stays false. This is a real defect, and it is separate from the cause above: it explains why a person's merge refuses on a bookkeeping-only tail that fleetd's arm would accept.
- `question-cancel-premise`: `ci.yml:72-94` (comment dated 2026-11-21) describes the `main-push` group. `git log -S'main-push'` dates it to `8f40afb6f` (2026-11-22) and `df73b7222` (2026-11-23), both before 2026-11-24. The plan's lever 1 describes a world that no longer exists. Whether the 2026-11-24 cancellations came from this group is unchecked, because I did not run `gh`.

## 2. Open questions I can answer

- `question-uncovered-commits`: none of the 20 non-merge commits in the window fall outside the path set. Deliver commits and bundle commits are inside. The uncovered commits are the PR merges.
- `question-person-merge-plotpaths`: yes (see above).
- `question-pending-bound`: CLAUDE.md says the `Checks wait` bound covers only an `unknown` head and not `pending`. Extending it to `pending` reverses a recorded decision, and the plan must name that as a decision. The data does not support it, because the person was queued behind code merges and not behind a cancelled run.
- `question-batch-pushes`: no evidence that batching would help. The movers are merges, and batching merges is the sibling's stack.

## 3. Slices

Slice 1 ships a fixture plus a Notes table. The fixture is only worth it if it records code merges as well as bookkeeping commits. Slice 2 ships "the lever the measurement supports", but the measurement points at the unshipped sibling Step 4 (stack) or at a person-priority rule in `mergeArm`. Neither is named, so the slice names no change.

## 4. Cost

Honest on size (two slices), dishonest on cause. A fix aimed at `plotPaths` widening has a cost of near zero benefit for this incident.

## 5. What round 1 got wrong

- Round 1 treated "which clause refused" as the missing fact. The missing fact was the commit kinds, and one `git log` answers it: the unsettled tail was code merges.
- Round 1 accepted the plan's premise that the tip moved through bookkeeping commits. The log disproves it.
- Round 1 missed that the sibling's shipped Changelog overstates, and that the person's merge path lacks `plotPaths`.

## Amendments

Reframe the problem as "fleetd's code merges serialise a person's merge". Decide between a person-priority rule, the sibling's Step 4 (stack depth 2) or a pause of fleetd's merge arm while a person's merge is pending. Fix `merge-ports.ts` to pass `plotPaths` as a separate slice with a unit test. Correct the sibling's Changelog.
