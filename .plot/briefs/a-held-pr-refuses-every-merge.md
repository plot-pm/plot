## Implementation brief — a-person-holds-a-pr-until-a-person-lifts-it (slice: Every merge refuses a held PR)

- **Plan (canonical):** `docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Branch:** `bug/a-held-pr-refuses-every-merge` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the `plot/review` channel, as for every slice of this repository

This slice waits on `bug/a-person-holds-a-pr-in-a-record` (merged as #3949) and blocks `bug/the-loop-does-not-mark-a-held-pr-ready`, `bug/the-board-holds-and-lifts-a-pr` and `bug/the-gate-refuses-a-shell-merge-of-a-held-pr`.

### What to build

PR #3940 shows the failure. A person converted it to a draft at 21:53 UTC. The agent loop marked it ready at 22:27 on the person's own token, and fleetd's merge arm merged it at 22:58. The draft was the only hold, and nothing else read a person's intent. Slice 1 added the record (`.plot/state/pr-hold/<pr>.json`), the rule `prPersonHold(pr, reading)` and the writers. Nothing reads the record yet. This slice makes every merge path read it and refuse a held PR by name.

Two readers need the record:

- `mergeArm` in `packages/domain/src/rules/slice-pr-next.ts` (fleetd's selection) answers `hold('person-hold')` for a held row. Put the check before the `holdsApply` split, so it holds on the default-branch path and on the other-base path. Add a `prHold` reading to `SlicePrNextReadings`, next to `release`.
- `mergeAt` in `packages/domain/src/workflows/merge.ts` reads the record through a new required `MergePorts.prHold` (a `PrHoldPersonStore`) after `prState`, passes the reading to `merge()`, and `merge()` refuses with the new `MergeRefusal` word `person-hold`. The detail names `by`, `since` and the reason, and says nothing was merged. This covers every caller of `mergeAt`: fleetd (`packages/fleet/src/shared/auto-merge.ts`), `plot-ask.mjs merge`, the board's merge route (`packages/board/src/server/entry/merge-ports.ts`) and `release-approve` (`workflows/release-approve.ts`, which calls `mergeAt` at the end).

Wire the port in every place that builds `MergePorts` or `SlicePrNextReadings`. `auto-merge.ts` builds both: read the store with `prHoldPersonFile(home)` (adapter in `packages/domain/src/adapters/pr-hold-person/`), once per pass for each row that reaches `mergeArm`. `merge-ports.ts` uses `prHoldPersonIn(home)` from `packages/board/src/server/state-home.ts`, which already answers a failing store for an unread home. Test files that build `MergePorts` (list: `git grep -l MergePorts`) fail to compile until they pass the port. That is the intent.

### Settled decisions — do not re-derive them

**The port is required, not optional.** The optional `baseBranch` port is the measured cost of the other choice: CLAUDE.md records that `plot-ask.mjs merge` "wires no base reading yet", so it neither holds `base-branch-red` nor admits a base repair PR. A required port makes the compiler name each caller that does not wire it. Do not copy the `releaseHold?` shape.

**Read the hold for every PR, whatever its base.** `releaseHold` is read only `holds && !unread` (a PR into the default branch). A PR hold is per PR, so a PR into `sprint/*` is held too. Do not put the read under `holds`. The record needs no state home beyond the store itself: where the home is unread, `prHoldPersonIn` answers a failing store.

**The rule reads no index row and no clock.** Do not add an expiry, a `Checks wait` bound or a check of the PR's index row. A hold lasts until a person's lift. `release-hold-person` has a time bound and an index test; the plan rejected both for this record (`[decision-rule]`). A merged or closed PR cannot be merged, so the record holds nothing that matters there.

**Fail closed, in the order the plan states.** A missing file holds nothing (`no-record`). A file that does not decode holds as `pr-hold-unreadable`, a different refusal word from `person-hold`. Add both to `MergeRefusal`, and to `SlicePrHold` in `mergeArm` where `hold()` takes a word. A read that fails (`ok: false`, an I/O error) is not a missing file. A merge cannot be undone, so refuse it as `pr-hold-unreadable`, the way `stateHomeGuards` refuses `state-home-unread`. The plan does not name this case. If you choose differently, say so in the PR body.

**The hold comes before the default-branch holds in `mergeArm`.** A held PR answers `person-hold` and not `default-branch-red`, so the board names the hold the person made and not an incidental one. In `merge()`, place the refusal after the `draft` check and before the checks and review checks. A person who read `person-hold` should not first see `checks-not-green`. Do not place it after `reviewPasses`: that costs review and conversation reads on a PR that cannot merge.

**The repair admission does not bypass the hold.** `repairMergeVerdict` admits one PR on a red default branch. A person's hold on that PR still refuses it. No other path may override the hold; only the person's lift does.

**`mergeAt` makes no `pr-merge` call on a refusal.** A held PR must reach no host write. The test asserts the `pr-merge` count is zero for caller `person` and for caller `unattended`. For `unattended` the earlier `unattended` refusal may win; assert the outcome that `merge()` gives today and say which refusal wins.

**Rules carried over from related work.**

- Absent is not false. A missing record is `no-record`. Do not read it as a lift, and do not write `lifted` for it.
- Read the exit code and the `ok` flag of a `PortResult`, never the emptiness of `value`.
- The index never says no, and neither does this record: it can supply `hold`, not `none`.
- No new `function` declarations. Write an arrow, as the rule in CLAUDE.md requires for anything you write in the diff.

### Done when

The plan's `## Slices` entry for this branch is the specification: `mergeArm` holds `person-hold`, `mergeAt` refuses `person-hold`, and `MergePorts.prHold` is required and wired in fleetd's `auto-merge.ts`, `plot-ask.mjs merge`, the board's merge ports and `release-approve`.

Assertions a naive implementation passes without:

- **`slice-pr-next.test.ts`:** a green, reviewed row with a hold record answers `hold('person-hold')` on the default-branch path **and** on another base. A test of one path passes while the other merges.
- **`slice-pr-next.test.ts`:** the same row with a lift record, and the same row with no record, answers `merge`. This catches an implementation that holds every row once any record exists.
- **`slice-pr-next.test.ts`:** a held row on a red default branch answers `person-hold`, and a held repair PR is not admitted.
- **`workflows-merge.test.ts`:** `mergeAt` refuses `person-hold` for caller `person` with zero `pr-merge` calls. A second case: a PR into a `sprint/*` base is refused as well. This catches a read placed under `holds`.
- **`workflows-merge.test.ts`:** an unparseable record refuses `pr-hold-unreadable`; a failed read refuses too; a missing file merges.
- **`workflows-release-approve.test.ts`:** `release-approve` of a held release PR refuses `person-hold` and merges nothing. This catches a ports object built for `release-approve` without the wiring.
- **Wiring tests:** one test each for fleetd's `auto-merge.ts` pass and the board's `merge-ports.ts` that a record on disk reaches the refusal. A compile error catches a missing port. It does not catch a port that is wired to an empty store.

Plus: add a changeset for `plot` (patch). Its first line is the Changelog sentence from the plan, its comment block carries `plan: docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md`, and the `bumps:` block comes last. The plan's Docs section assigns the CLAUDE.md paragraph and the README row to the slice that adds the board and the gate; do not write them here unless a changed behaviour makes an existing sentence false.

Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite. Do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override. Do not commit `skills/plot/scripts/board/*.mjs` bundles: `scripts/check-no-bundle-diff.sh` refuses them, and `main` builds them.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/slice-pr-next.ts`, `packages/domain/src/workflows/merge.ts`, `packages/domain/src/workflows/release-approve.ts` (only where `MergePorts` is built)
- `packages/fleet/src/shared/auto-merge.ts`
- `packages/board/src/server/entry/merge-ports.ts`, `packages/board/src/server/entry/merge.ts`
- the tests that name these files, and one changeset

This branch does not own, and must not touch:

- `packages/domain/src/rules/mark-ready.ts` and `workflows/agent-loop.ts` — `bug/the-loop-does-not-mark-a-held-pr-ready`
- `POST /api/pr-hold`, `POST /api/pr-hold-lift`, `prHoldAction` and any `.tsx` — `bug/the-board-holds-and-lifts-a-pr`
- `packages/domain/src/rules/controller-gate.ts` and the shell-merge refusal — `bug/the-gate-refuses-a-shell-merge-of-a-held-pr`
- the record, the rule and the writers from slice 1. Report a defect in them; do not change them here.

No other branch of this plan is in flight: slice 1 merged as #3949, and slices 3 to 5 wait on this slice in heading order. If you find something the plan did not anticipate, report it rather than improvising outside scope.
