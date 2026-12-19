# Panel, round 1

Reconciliation: unanimous. Estate, Contradiction, Deliverable and Cost all commit `amend`.
siblings: 4 read, 0 unread (sprint public-plot-narrows-to-planning)

Nothing is acted on. The shape letters disagree (author O, juror I), which stops the unattended round; see `shape-r1-panel.md`. The plan carries no new Open Points and no new `Rounds:` count from this run.

## What each juror looked at

- Estate ran `cite.sh` (46 of 46 cites hold at 5d7ed5310) and `repro-booking.sh` (F1, F2 Approved, F2 Delivered and F10 reproduce, controls as expected). It also grepped for `commitAndPush` callers.
- Contradiction read the plan against its four siblings, CLAUDE.md and itself. It ran no code.
- Deliverable read the slices, their `builds:`/`tests:` markers and the Changelog. It ran no code.
- Cost grepped call sites and counted commits per cited file since 2026-10-01. It ran no code.

## Findings shared by several jurors

1. **The slice 4 `waits:` target does not resolve** (estate, contradiction, deliverable, shape). Line 46 names `infra/the-30-minute-path-is-tested`, line 85 names `docs/the-30-minute-path-is-measured`, and no plan, branch or sprint file carries either name. No 3.2.0 sprint file exists; the active sprint is `public-plot-narrows-to-planning`.
2. **The split plan is not on this branch** (estate, contradiction, deliverable, shape). `a-rerun-finishes-what-a-crash-left` exists only on `origin/idea/a-rerun-finishes-what-a-crash-left`. The crash-rerun and hold findings have no owner that this pull request can see.
3. **`commitAndPush` callers: the plan names three, the code has eight sites** (estate, cost). Estate lists approve.ts:1619, deliver.ts:552 and :1023, needs-design.ts:482, release-finish.ts:469, story-status-move.ts:208, supersession.ts:421, record-pr.ts:200. Slice 3's caller table must count deliver's two sites.

## Findings held by one juror

- Estate: Motivation line 34 says `Refs.claimBranch` answers `won` over a branch with no commit of its own, while `[decision-claim-commit]` says `lost` for a branch that exists. The code answers `lost` for an existing ref. The shape juror reads line 34 as true for a branch whose tip equals the base. The two jurors disagree on this point and the plan needs one sentence that says which case it means. Slice 4's "answers `lost` for a branch that exists" may already be true today.
- Estate: the CLAUDE.md edit needs `./scripts/check-agents-md.sh --write`, and the skill change needs a changeset.
- Contradiction: the header says Shape `O`, and `[question-type-and-shape]` still says `I`. `Refs.claimBranch` appears under Kept behaviour and as a behaviour change. `[question-slice-order]` and `[question-cite-gate]` have partial answers in existing repo patterns.
- Deliverable: slice 3 has no Changelog line. Its `builds:` marker names a caller table in Notes, and Notes holds none. Slices 1, 2 and 4 carry no `tests:` marker. The `builds:` markers of slices 1 and 2 omit the model rows that `[decision-model-follows-the-code]` requires.
- Cost: `cites.tsv` pins 47 rows by line number to files that change often (since 2026-10-01: `plot-host.sh` 209 commits, `approve.ts` 59, `deliver.ts` 45, `plot-implement/SKILL.md` 42). As a `check-*.sh` gate it fails pull requests that did not cause the drift. Cost proposes a fragment key instead of a line number, or no `check-*.sh` membership. It also proposes splitting slice 3 (audit, CLAUDE.md rule, gate), stating what happens to a branch claimed the old way, adding `waits:` annotations, and dropping the 280 KB of `runs/` from git.

## Shared blind spot

All four lenses read the plan against the repo at one commit. None ran the three proposed fixes or the proposed gate, so no juror measured whether the re-decision inside the booking refuses cleanly after a caller already saw success (Cost named this and did not check it).

## Disagreement

None on position. The one factual disagreement is the `won`/`lost` reading of `Refs.claimBranch` above; a person or a test against the shipped adapter settles it.
