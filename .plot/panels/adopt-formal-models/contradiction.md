Position: amend

Lens: contradiction. No direct clash with the four read siblings or the CLAUDE.md layering and controller rules. Three references to plans that do not exist in this tree, and two internal inconsistencies.

## (a) Against siblings and recorded decisions

- No clash with `public-plot-narrows-to-planning` (sprint file, Release 3.1.0, 2026-12-16 to 2026-12-23). `[question-fleet-round]` (plan line 67) matches the narrowing: claim take-up, merge gate and holds left this repo. The four sprint plans are all `[x]` and touch none of `deliver.ts`, `needs-design.ts` or the implement skill's claim.
- Plan line 46 cites "the 3.2.0 sprint" measuring the 30-minute path on 2026-12-21. `grep -rE "3\.2\.0|30-minute-path|rerun-finishes" docs .plot` finds only this plan (and one unrelated hit in `2026-10-01-a-handed-slice-reads-as-taken.md`). No 3.2.0 sprint file exists under `docs/sprints/`. The only sprint file named in the brief has Release 3.1.0 and ends 2026-12-23, so a measurement dated 2026-12-21 falls inside the 3.1.0 window, not a 3.2.0 one. Unverifiable here, and possibly a contradiction.
- Line 47 moves work to the Draft plan `a-rerun-finishes-what-a-crash-left`. `ls docs/plans` shows no such file. A decision that says "they move to" a plan that is absent leaves `release-finish` and the sprint crash rerun owned by nothing. Create the plan or drop the name.
- Line 85 `waits: docs/the-30-minute-path-is-measured` and line 46 `infra/the-30-minute-path-is-tested` name two different branches with two prefixes. No plan file for either exists here. One of them is wrong, or the plan waits on one thing and depends on another.
- Line 43 states the booking rule "in `CLAUDE.md` beside the layering rule" and adds a contract-test gate. This agrees with "Gates Over Rules". The gate is a list that the author maintains (callers plus scenario test or ticket), so it refuses an unnamed caller and cannot judge a named one. It is closer to a rule than line 43 admits. Not a contradiction, but the plan should say so.
- Controller rule (CLAUDE.md "The Master Agent Uses The Controllers"): the plan's fixes sit inside the `deliver` and `needs-design` controllers (`entry/deliver.ts`, `entry/needs-design.ts`). They agree with the rule. The "other bookings" ticket slice (line 81) must create tickets with the `ai-generated` label. The plan says so. Fine.

## (b) Internal contradictions

- Shape: header line 14 says `O`. `[question-type-and-shape]` (line 62) says "`bug` and `I` are the author's proposal". The question is marked answered by the split, but the header kept `O` and `bug` while the text still says `I`. The recorded Shape and the question disagree.
- Type `bug` (line 8) against a Changelog (lines 18-20) and slice 3 that add a CLAUDE.md rule and a new gate. Slice 3's branch prefix is `bug/`, though it adds a gate and documentation. Line 62 itself says the plan "mixes bug fixes, a skill change and docs". Branch prefixes `docs/` or `infra/` fit slice 3 better.
- Changelog line 20 promises the claim fix, but that slice carries `waits:` on a measurement that may never be scheduled (see above). The Changelog then ships an unconditional claim.
- Line 34 says `Refs.claimBranch` "answers `won` over a branch that exists with no commit of its own". Line 56 (Kept behaviour) says it answers `lost` for a second claim over a claim. Line 46 says it answers `lost` for a branch that exists, with or without a commit. All three can hold together, but line 46 changes behaviour that line 56 files under "kept". State the change in one place.

## (c) Open Questions already answered by the repo

- `[question-slice-order]` (line 63): the repo already settles the mechanism. `skills/plot-implement/SKILL.md:148` makes a slice eligible when every non-deferred slice above it has merged and its `waits:` branches have landed. Heading order does serialise, as the plan says. Only the choice of annotations remains open, so the question is narrower than written.
- `[question-cite-gate]` (line 64): `scripts/check-*.sh` is the existing pattern, and `check-helper-table.sh` shows the cost already accepted for cited-content gates. The plan can answer it by following that pattern.
- `[question-approve-readings]` (line 66) is answerable from `packages/board/src/server/entry/approve.ts` and not "unverified" by necessity.

## (d) Ordering and dependencies

- Slice 3 (the audit) is last-but-one by heading order. The plan says only the audit depends on slices 1 and 2. `waits:` on slice 4 is the only dependency declared, so slices 1 and 2 are the only unblocked ones until each merges.
- Sprint dates: the 3.1.0 sprint ends 2026-12-23 and holds no slice of this plan. The plan is Draft, issue #4303, and sits in no sprint. No dated claim conflicts apart from the 3.2.0 reference above.

## Required amendments

1. Replace "3.2.0 sprint" and the two differing path names with names that resolve to files in this repo, or mark them as outside this repository.
2. Create or correctly name `a-rerun-finishes-what-a-crash-left`.
3. Reconcile the header Shape `O` with the `I` in `[question-type-and-shape]`.
