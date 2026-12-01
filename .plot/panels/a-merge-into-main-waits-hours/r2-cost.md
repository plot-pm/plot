# Round 2, cost lens

Position: amend

## Ran versus read

- Ran: `git fetch origin main`; `git log origin/main --since=2026-11-24T18:00 --until=2026-11-25T04:00 --name-only` and `--first-parent`; `gh run list --branch main --workflow CI --event push --created 2026-11-24..2026-11-25 --json ...` (60 runs); `grep -rn plotPaths packages`.
- Read only: `settled-past.ts`, `default-branch.ts:150-230`, `merge.ts:515-690`, `state-sync.ts:50-100`, `ci.yml:60-110`, the 2026-11-17 sibling plan header, Changelog and Motivation, the round-1 `panel.md`. I did not read `merge-ports.ts` in `packages/domain`; no such file exists. The board one is `packages/board/src/server/entry/merge-ports.ts`.

## 1. False or contradicted claims

- Changelog of the 2026-11-17 sibling says "fleetd and `plot-ask.mjs merge` treat it as settled". False for the person path. `grep plotPaths packages` hits only `auto-merge.ts:458,492,520` and `merge.ts:529,666-672`. Nothing under `packages/board` passes it. With `ports.plotPaths` absent, `covered` stays false (`merge.ts:669`) and `settledPast` never runs. This answers `[question-person-merge-plotpaths]`: **no, it does not pass it.** It also explains "fleetd merged inside the windows, a person's retry found none".
- Plan "Motivation": "fleetd pushes a delivery or bundle commit about every 10 minutes". The log shows more than that. 2026-11-24 21:49-21:52 CET holds about 20 `approve` and `book the brief` commits within 3 minutes. Between 22:07 and 02:14 CET there are 6 code merges (#3709, #3712, #3713, #3715, #3717, #3718) plus a sprint merge, each followed by one `deliver` commit and one bundle commit.
- Plan lever 2 and the Measurement slice treat "commits fleetd pushes" as the uncovered set. The measured data points elsewhere. Bundle commits touch only `skills/plot/scripts/board/*.mjs`, which `shippedPathsOf` reads from `build.mjs`. Deliver commits touch only `docs/plans/`, `docs/sprints/`. Both are already inside `plotPaths` for fleetd. The commits outside the set are the **PR merge commits themselves**: a first-parent diff of a merge is the PR's code. Widening the path rule to cover them would merge onto unverified code, which is what the 2026-11-17 hold forbids.
- "5 of the 8 `CI` runs between 23:34 and 00:23 ended cancelled": data shows `e0d9803` success (23:34-00:02), `e65d6b2` cancelled, `bfe9bd2` cancelled, `6be140f` success (00:00-00:23), plus later cancelled runs. A cancelled run is a pending run that a newer push replaced (`ci.yml:72-79`), as designed. Successful runs concluded at about 22:57, 23:17, 23:39, 00:02, 00:23, 00:43, 01:04, 01:20 and 01:40Z, which is a settle every 20 minutes or less. So `settled` did advance. The wait is the gap between `settled` and a tip that has moved on.

## 2. Open questions I can answer

- `question-person-merge-plotpaths`: no, see above. This is the cheapest fix: wire `plotPathSetOf` into the board's merge ports. Cost: 0 extra host asks (`readUnsettled` is local git, `merge.ts:670`).
- `question-uncovered-commits`: the only commits outside the set in the window are PR merge commits and human code commits such as `9b7405a87` (22:50 CET) and `e58e5f438`. No fleetd delivery or bundle commit fell outside, from `--name-only` over the window.
- `question-cancel-premise`: `ci.yml:72-94` and the CI run list agree. Pending runs are cancelled by design; the first lever is already decided and should be dropped.
- `question-cap-reach`: 5 commits is too small only in bursts such as 21:49-21:52 CET (about 20 commits). After a code merge the usual line is 2 to 4 commits, so the cap mostly covers it. A person's merge pays no host ask for the cap, because the path walk is local git. Raising the cap costs asks only in `ancestorsToAsk` (CI runs per commit).

## 3. Does every slice ship something

Measurement ships a table in Notes plus a fixture; the Fix slice names no artifact. The data above shows the fix is probably one wiring change plus a test, so the plan should say so.

## 4. Cost and honesty

- Blast radius: a person's merge gaining `settledPast` merges onto a tip whose settled green sits behind up to 5 bookkeeping or bundle commits. That equals what fleetd already does since 2026-11-17, so the risk is not new. Widening beyond that is not honest as written ("paths that cannot change what CI checks" has no criterion), and it risks a merge onto a red main.
- The plan's cost is hidden in the second slice's `20 minutes` wait and in "Extending the `Checks wait` bound to `pending`", which reverses a stated CLAUDE.md rule. The plan does not price it.
- Attention: 12 open questions, 7 of them already settled by evidence now. Close them.

## 5. What round 1 missed

Round 1 asked for data and nobody ran it. The data shows the cause is a missing wire in the person path, not a rule gap and not a CI-concurrency gap. It also shows the real remaining wait: a code merge needs one ~20-minute CI settle for itself, which the plan cannot and should not remove.
