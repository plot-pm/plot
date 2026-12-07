# Panel: a-claim-only-release-asks-the-pr-index

Reconciled 2026-12-07. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #3909 and the cited code; operator also counted `nothing-done` lines in this checkout's and axsy-integrationlayer's fleetd logs. None ran the project's tests.

## What all three found

- **A stale OPEN row can override a fresher host answer (correctness, failure-cost).** The `mergedUnread` reading is set only after the host answered `pr-state` with neither OPEN nor MERGED (`release-claim-reader.ts:93-101`). Reading an OPEN index row on that path lets a row recorded earlier win against that answer, contradicting the plan's own "a host answer decides as today", and the refusal text "the host could not be asked" is false there. Required: on a half-answered host only a MERGED row refuses, with its own sentence; an OPEN row refuses only when the host gave no answer at all.
- **Drafts and PR numbers are specified wrongly (all three).** `indexOpenHeads` and `indexMergedHeads` (`known-pr.ts:60`, `:73`) return branch names, not PR numbers, and `indexOpenHeads` counts draft OPEN rows while the plan says drafts are not read; the host path refuses a draft PR, so a draft OPEN row should refuse too. Required: name the helper that returns numbers, say draft OPEN refuses, and use `merged` (as restart does) for a MERGED row rather than `pr-open`.
- **The failure output hides the cause (all three).** After slice 2 a failed pin, a refused lease and a missing bundle all exit 1, and the shell prints "could not delete origin/$br … Retry" (`plot-dispatch.sh:1850-1858`) and drops the push's error. "Retry" loops forever on a persistent pin failure, and by then the release has already cleared the agent assignments (correctness). Required: distinct exit codes and one true line each; a missing bundle refuses rather than falling back to the bare delete; read the tip once, after the first fetch, for the lease.

## Where they add to each other

- correctness: a second claim-only caller exists, `revert-start.ts:484` (`world.release(branch, true)` for `bug/main-repair-*`); the plan must name it. `prIndexFile().read` takes a connector name the plan does not give; the wrong name reads nothing and turns the fix into a silent no-op (operator: the axsy index is `bitbucket.json`).
- operator: the frequency question is answerable — one `nothing-done` release in about 12 days in this checkout, none in axsy. Add a marker (`via=claim-only` on the summary line) so the next count is possible. The success output must name the pin and its restore command (`git push origin refs/plot/reaped/<branch>/<sha>:refs/heads/<branch>`), as `plot-reap.sh` and `loose-delete` do. `skills/plot-dispatch/SKILL.md:552` already claims a release refuses `merged` from the index, which is false on main. This consumer reads non-terminal OPEN rows, so "A Decision Reads The Index" needs its own paragraph for it. The refusal repeats in `fleetd.err` every tick while the host is unreachable.
- failure-cost: cost is negligible — one decode of the 545 KB index per release, inside a node start `--release` already makes, and the shell-line ratchet can be offset in `plot-dispatch.sh`.

## A shared blind spot

All three examined the release decision and its delete; none asked what the fleet does with a claim that now refuses every tick while the host is down. The refusal keeps the claim, which is the safe direction, but no juror checked whether the slice then stalls invisibly or shows on the board as held for a reason a person can act on.

## Required amendments

1. On a half-answered host, only a MERGED row refuses (as `merged`, its own sentence); an OPEN row refuses only with no host answer; a draft OPEN row refuses.
2. Name the helper that yields PR numbers and the connector name for the index file (`github` or `bitbucket` from `Git host`).
3. Distinct exit codes for a failed pin, a refused lease and a missing bundle, each with a true line; no bare-delete fallback; read the tip once after the fetch.
4. Name `revert-start.ts:484` as a second caller; add `via=claim-only` to the summary line; name the pin and its restore command on success.
5. Fix `skills/plot-dispatch/SKILL.md:552`, add the consumer's paragraph to "A Decision Reads The Index", and say what the board shows for a claim held by the refusal.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
