# The controller gate arm is a domain rule

> The controller gate decides which arm applies to a Bash call, from the unattended flag, the linked worktree and the desk marker, in a domain rule with unit tests instead of inside the gate entry.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #1852
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/the-controller-gate-arm-is-a-domain-rule`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- No user-facing change. The controller gate's choice of arm (CI-suite refusal at a desk, a worker's own call, the master agent's controller check) is decided by one domain rule, `controllerGateArm`, which the gate entry calls.

<!-- Board impact: none. The gate's refusals and allowances are unchanged. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05. This plan answers the one member of tracking issue #1852 that this sprint names, #1554 (closed and folded into #1852 on 2026-10-16). #1554 holds three findings; main fixes one, makes one moot and leaves one open.

- **Open: the arm selection lives in the entry.** `controllerGateOf` (`packages/board/src/server/entry/gate.ts:1023-1100`) decides the arm from three readings inline: `PLOT_UNATTENDED`, `readings.desk(cwd)` (`:1057`), whether the root is a linked worktree, and `holdsMarker` (`:1070`); a linked worktree returns `null` (`:1088`). No domain rule takes these readings, so the choice is testable only through the gate bundle. The layering rule asks for a domain property.
- **Moot: "refuse on an unknown gate name".** The plugin's hook (`hooks/hooks.json`) runs `plot-gates.sh`, which execs `board/plot-gate.mjs --all` (`skills/plot/scripts/plot-gates.sh:15`). `--all` looks up no name, so an older bundle runs the gates it holds and prints no "no gate named" line. The warning at `gate.ts:1271` now reaches only a per-gate launcher such as `plot-controller-gate.sh`, which the plugin no longer registers.
- **Fixed: duplicate registration.** `plot-install-hooks.sh:434-442` refuses to write the one hook beside per-gate entries it replaces and names them (exit 3).
- The underlying window #1554 measured remains in a different form: between the merge of a new gate and main's bundle build, this repository's committed `plot-gate.mjs` runs without the new gate and says nothing. Plugin installs are not affected, because a release builds the bundles. See the open question.

## Design

### Approach

- A domain rule `controllerGateArm(readings)` in `packages/domain/src/rules/controller-gate.ts` takes `{ unattended, atDeskMarker, root: 'read' | 'unread', linked }` and the command's kind (`named`, `unpinned`), and answers one of `ci-suite`, `worker-own-call`, `controller-check`, `unverified`, `allow`. Arrow function, readings as values, no I/O.
- `controllerGateOf` reads the same three facts it reads today and switches on the rule's answer. Every refusal text and the order of the HTTP-final refusals before any git read stay as they are.
- The existing gate tests (`test/reconcile/*gate*.test.mjs`) pass unchanged, which is the proof that the extraction changes no behaviour.

### Open Questions

- [ ] `[question-stale-gate-window]` Should this repository's committed gate bundle say when it lacks a gate its source registers, during the window between a gate merge and main's bundle build? Recommended: no, for this plan. The window is one CI build long, affects only this repository's master agent, and a check needs a list outside the bundle that a stale bundle cannot hold. A person decides; a yes becomes its own plan.

## Slices

### Arm rule

- `bug/the-controller-gate-arm-is-a-domain-rule` — `controllerGateArm` decides the controller gate's arm from the unattended flag, the desk marker and the linked worktree, and `controllerGateOf` switches on its answer <!-- builds: controllerGateArm, the controller gate's arm selection --> <!-- tests: domain unit tests for each arm: unattended at a linked desk holding the marker gives ci-suite; a linked worktree without the marker gives worker-own-call; the main checkout with a named controller call gives controller-check; an unread root with a named controller call gives unverified only where the call is neither a controller invocation nor an unpinned merge; every gate test under test/reconcile passes unchanged --> → #3923

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, one tier below the triage's Should. The evidence argues lower: the finding that tied #1554 to the stale-code-after-merge class is moot on the hook path, and what remains is a layering defect with no behaviour change. One slice; it fits the week.

**Reshaped after checking main:** #1554 is closed as folded into #1852 and its checklist line in #1852 is unchecked. Of its three findings, the duplicate registration is fixed (`plot-install-hooks.sh:434-442`) and the unknown-gate refusal is moot since `plot-gates.sh` runs `--all`; only the domain arm rule is planned. The other eight members of #1852 stay on the issue.
