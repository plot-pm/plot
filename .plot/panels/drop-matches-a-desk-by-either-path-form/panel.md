# Panel, round 1

Subject: `docs/plans/active/drop-matches-a-desk-by-either-path-form.md`. Siblings: 2 read, 0 unread (no active sprint; unfinished plans). Reconciliation: divided — amend = estate, contradiction, deliverable; proceed = cost.

## Disagreement

The cost juror proceeds and the three others amend. The disagreement is not about the design. All four agree the rule is sound, duplicates nothing, and costs nothing extra (`registry.ts:880` already calls `realpathOrUndefined` once per listed worktree). The cost juror read cost only; the other three read what the plan says it builds. The amend jurors name a false claim; the cost juror names the same claim as ambiguous and still proceeds. No juror holds a position that the false claim is harmless.

## Shared findings

- **False claim: "the registry exports the readings it already builds".** `manifestReadings` is local and describes manifests; `deskBranches` is a local map; `realpathOrUndefined` is private (`registry.ts:432`); `branchOf` is a closure. No export exists, and the slice's builds list names none. All four jurors found it.
- **Stale line numbers.** `branchOf` is at `registry.ts:895-898`, not `903-906`; the path is `packages/fleet/src/shared/registry.ts`.
- **Wrong test target.** `readRegistry` is in `registryd-main.ts:547`; `branchOf` lives in `readAgentRegistryWithInfo` and is observable only through a desk's state.
- **Changelog bullet 1 promises a refusal no test covers**; bullet 3 describes a test helper, not shipped behaviour.
- **Unspecified rule behaviour:** two matching listed worktrees, and a detached entry listed ahead of a branch entry for the same directory (the registry map skips empty branches and keeps the last duplicate; the rule keeps the first).
- No changeset is named.

## Shared blind spot

All four jurors read code and ran no test, so "fails before the change" is traced by reading, not observed. All four also took the plan's premise that `drop` and `branchOf` must share one function rather than asking whether sharing the realpath readings alone suffices.

Each juror read the plan and the code on origin/main. None ran code.
