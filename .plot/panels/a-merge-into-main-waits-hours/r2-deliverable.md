# Round 2, deliverable lens

Position: amend

Ran: `git fetch`, `git log origin/main --name-only` over 2026-11-24/25, `git log -S main-push`, `git show df73b7222`, `grep` for `plotPaths`/`plotPathSet`/`mergeAt` over `packages/*/src`. Read: `settled-past.ts`, `ci.yml:60-94`, the sibling plan header and Changelog. Not run: `gh run list` (no CI-run data checked), so the "5 of 8 cancelled" and "30 refusals" figures stay unverified.

## 1. False or contradicted claims

- Lever 1 is dead. `ci.yml:72-79` and the commit log: `8f40afb6f` (2026-11-22) added the `main-push` group, `df73b7222` (2026-11-23) made bookkeeping pushes run only the gates. Both predate the 2026-11-24 measurement. The plan's "5 of 8 runs cancelled" therefore happened WITH the fix in place, which the Motivation never says.
- The Motivation says fleetd pushes "a delivery or bundle commit about every 10 minutes". The log shows that, but between 22:00 on 11-24 and 02:14 on 11-25 it also shows six code merges by fleetd (#3709, #3712, #3713, #3715, #3717, #3718) plus PR #3708's own merge. Each is a non-bookkeeping commit. No path-set widening makes a code merge settled, and `settledPast` refuses one by design. So the cause may be the correct hold, not a gap in `plotPaths`.
- Confirmed gap: `packages/board/src/server/entry/merge-ports.ts` and `merge.ts` never pass `plotPaths`; only `auto-merge.ts:458,492` does (grep over `packages/*/src`). A person's merge gets no `settledPast` allowance at all. This is the plan's strongest lead and sits as an open question.

## 2. Open questions I can answer

- `[question-person-merge-plotpaths]`: no, it does not. Answered by grep; the plan should state it as a fact.
- `[question-cancel-premise]`: the first lever stands only as already shipped. Answered: 11-22 and 11-23 commits predate the data.
- `[question-uncovered-commits]`: the bundle commits `build the board artifact` (e.g. `cad8f8c2f`, `5c7b5f101`, `20c615410`) touch only `skills/plot/scripts/board/*.mjs`; `deliver ...` commits touch `docs/plans`, `docs/sprints`. Both classes are the sibling's bookkeeping set. I did not run `syncPathVerdict` over them, so "inside `plotPaths`" is unchecked.

## 3. Does every slice ship something

- Measurement: ships a fixture plus a Notes table. A fixture is a repo artifact and is acceptable, but it measures what the first-pass log above already shows. Its first half (cancel source) is answered.
- Fix: names no artifact, no changed file, no test file. "Apply the lever the measurement supports" is a deferral, not a deliverable. It ships nothing nameable today.

## 4. Cost and honesty

- Cost is "20 minutes" for the fix slice, while two real candidate changes exist with different sizes: wiring `plotPaths` into `merge-ports.ts` (small, certain) versus raising `ANCESTOR_ASKS_MAX` or batching pushes (design decisions). The estimate hides which one.
- The Changelog is a placeholder, "Final wording follows the chosen approach". It describes nothing the slices build.
- Duplicate `**Rounds:** 1` line in Status and two metadata blocks at the end are defects.

## 5. What round 1 missed

- Round 1 named the missing `plotPaths` wiring as an open question but did not run the grep that settles it, and did not note that the data window follows both CI commits.
- Slice shape: measure-then-fix is wrong here. The wiring change needs no measurement and can ship first with a replay test. Rewrite as: slice 1 = pass `plotPaths` in `merge-ports.ts` and `merge.ts` (named files, test replaying #3708's commit list); slice 2, only if the replay still refuses, = the cap or batching decision. The Changelog then reads: "A person's merge into main accepts a tip that trails the settled commit by bookkeeping commits only".
