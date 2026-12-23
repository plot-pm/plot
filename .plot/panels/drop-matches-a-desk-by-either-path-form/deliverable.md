Position: amend

Lens: DELIVERABLE. Checked against origin/main in this checkout.

## Findings

1. [wrong-test-target] Plan line 52 (slice, tests) names a "packages/fleet test over `readRegistry`". `readRegistry` is defined in packages/fleet/src/server/entry/registryd-main.ts:547 and does not hold `branchOf`. `branchOf` is a local closure inside `readAgentRegistryWithInfo` (packages/fleet/src/shared/registry.ts:797, closure at :903-906) and is not exported. A test cannot assert "the same `branchOf` answer" directly. It can only observe it through a state, such as a waiting desk refined to `finished` by a merged index row. The plan must name the function (`readAgentRegistryWithInfo`) and the observable (the entry state). The existing realpath test at packages/fleet/test/unit/registry.test.ts:1062 covers `gitWorktrees` only.

2. [readings-not-exported] Design line 40 says "The registry exports the readings it already builds so the drop does not build a second set". No such readings exist as values. `deskBranches` is a local `Map` of path to branch (registry.ts:~862), and `manifestReadings` has no branch field. The drop needs a different shape: one desk's `realpath` plus a `realpath` per listed worktree. The slice's builds list does not name a new shared helper or export in registry.ts. An implementer must invent where it lives. Name it, or state that each caller builds its own readings and only `deskBranch` is shared.

3. [changelog-untested-refusal] Changelog bullet 1 promises "a live desk is refused on its real branch". No listed test covers it. Both new drop.test.ts cases are drop-succeeds cases. Add one case: forms differ, the listed branch is not merged, and the drop refuses. Otherwise drop that claim from the bullet.

4. [hermetic-assertion-unspecified] "a case with no `worktrees` option starts no `git` process" gives no mechanism. The `drop()` helper (drop.test.ts:121-141) has no spawn seam, and `gitWorktrees` is called inside drop.ts:312. The test can only assert the empty lister is injected, which is the helper's own code, so it passes by construction. Say what is asserted, or cut the assertion and keep the helper default. The "one case pins the default lister" must also say how it is observed: it needs a real `git init` repo under repoRoot and a listed branch that makes a state differ.

5. [reachability-ok] The "cleared manifest branch" scenario is reachable. `classifyState` calls `resolveCheckedOutBranch` only on state `waiting` (drop.ts:~225-232). The existing test at drop.test.ts:524 uses `fixedLiveness('waiting')`, `branch=''`, a merged index row and `pidAlive=false`. A symlinked manifest path gives `find` no match, `entry.branch` is `''`, `deskBranchMerged` is false, state stays `waiting`, and `LIVE_STATES` refuses. This fails before the change, as claimed. The fixture needs a real directory plus a symlink, which `fs.symlinkSync` provides on Linux CI.

6. [default-lister-safe] An empty-lister default does not break the other cases. Every case that passes no `worktrees` either uses a non-`waiting` liveness (the lister is never called) or relies on the fallback to `entry.branch`, which an empty list gives too. The cases at :440-:552 pass `prIndex` and a non-empty manifest branch or a `fixedWorktrees`. No case relies on a real `gitWorktrees` answer. The empty default is safe.

7. [bullet-three-not-user-facing] Changelog bullet 3 describes a test-helper change, not shipped behaviour. The changelog is the published description of the plan. Fold it into the Notes or drop it. Bullet 2 is a design claim ("cannot drift again"), not a behaviour. The one user-visible claim is bullet 1.

8. [tbd-sprint-notes-consistent] `→ TBD` is acceptable for a Draft. The empty `Sprint:` agrees with the Notes line 56 and with the Could tier. Line 58 "`docs/domain/` if a concept page lists the desk rules" is a conditional the plan could resolve with one `ls`. `packages/domain/src/rules/desk-manifest.ts` has a `@concept desk-manifest` tag, so a page likely exists.

9. [first-match-semantics] The rule returns the first match. If the first matching worktree has an empty branch, the rule answers the manifest branch. The registry's `deskBranches` map today skips empty branches and keeps the last duplicate (registry.ts:~862). The two differ on a detached worktree listed ahead of a branch entry for the same directory. The plan's test list does not pin this case.

## Summary
- The slice ships a real rule plus two callers, and the drop test fails before the change as claimed. The fleet test target and the "exported readings" claim name things that do not exist as written.
- Changelog bullet 1 ("a live desk is refused") has no test, and bullet 3 describes a test-helper change instead of shipped behaviour.
- Amend: name `readAgentRegistryWithInfo` and the observable, say where the shared readings live, add a refusal case, and define what the "no git process" assertion checks.
