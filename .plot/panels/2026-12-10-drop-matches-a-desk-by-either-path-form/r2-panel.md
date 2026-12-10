# Panel, round 2

Subject: `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md` at plan head `5b1a751e2` (amended from round 1). Code: `origin/main` at `4f27712ec`. Lenses: correctness, operator, factory-fit, with the round-1 rubric plus a check of the eight round-1 amendments. Commitment: `Position: proceed|amend|reject`, gated with `plot-panel.mjs check`; all three committed on the first ask, no send-back.

Reconciliation: `divided	proceed=correctness,factory-fit	amend=operator`

## Positions and evidence

| Juror | Position | Evidence kind |
|---|---|---|
| correctness | proceed | ran: drop and registry tests on a throwaway copy of `origin/main` showed the defect in both drop directions and in the manifest-real / listing-symlinked registry direction; a prototype of `deskBranch` plus `deskBranchReader` passed every planned fails-first case, kept the live-worker refusal, and left drop 23/23 and registry 103/103 green. No typecheck, no domain suite, no e2e |
| operator | amend | read: source on `origin/main`; ran: git reads only, no tests |
| factory-fit | proceed | read: source and open plan PRs; ran: git reads, `gh pr list --search "Plan:" --state open`, `check-plan-headings.sh`, `check-plan-routes.sh`; no tests |

All three find the eight round-1 amendments applied, and both disagreement decisions (`[decision-builder-export]`, `[decision-git-test-replaced]`) consistent with the rest of the plan. No open plan PR touches `drop.ts`, `registry.ts` or their tests (factory-fit).

## Disagreements

- **Whether the remaining wording defects block approval.** Operator holds that the plan misstates what a person sees: the Changelog and the `<!-- Board impact -->` comment say the board row does not change, but in the manifest-real / listing-symlinked case a merged desk with a cleared branch and a dead worker moves from `waiting` to `finished` on the board. Correctness ran that exact case and found the registry stays `waiting` before the change, which confirms operator's point, and still proceeds because the correction is to text, not design. Factory-fit proceeds because an agent can build the slice without the text. The disagreement is whether a false Board-impact claim is fatal for approval; it is not a disagreement about the design.
- **The default-lister test claim.** Operator says `[decision-hermetic-drop-tests]` overclaims: the test shows only that the drop drops on `entry.branch`, not which lister ran. Correctness flags the matching Changelog line 3, which says the helper-free cases start no `git` process, while the default-lister test starts one on purpose. Both point at the same overstatement from two places.

## Shared blind spot

Only correctness executed anything, and its prototype ran on a copy, not on the code the slice will write. None ran the typecheck, which is where the `Pick<AgentEntry, 'worktree' | 'branch'>` signature and the hoisted listing in `readAgentRegistryWithInfo` would first show a problem. All three also took the round-1 panel's framing as complete; none re-asked whether the board change operator found should have been named in round 1, where all three jurors read the same Board-impact comment and passed it.

## Remaining amendments

1. State the registry's visible change in the Changelog and in the `<!-- Board impact -->` comment: where the manifest records the real form and git lists the symlinked form, a merged desk with a cleared manifest branch and a dead worker reads `finished` on the board instead of `waiting` (operator; confirmed by correctness's run).
2. In `[decision-hermetic-drop-tests]`, replace "asserts that the drop resolves through the default lister and still drops on `entry.branch`" with what the test observes: with no `worktrees` option, the drop still drops on `entry.branch` (operator).
3. Narrow Changelog line 3 to "the `drop()` helper's cases that pass no `worktrees`", because the default-lister test starts one `git` process on purpose (correctness).
4. Correct the `classifyState` docblock range from `drop.ts:197-205` to `drop.ts:195-202` in Approach, the slice's builds comment and Docs to update (correctness, operator).
5. Optional: say that `deskBranchReader` is an `export const` arrow, and how the `drop()` helper exposes its lister call count (factory-fit).
