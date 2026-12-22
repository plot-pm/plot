Position: amend

## Findings

1. One cited line is wrong. `scripts.config('Local checks', '')` is at `packages/board/src/server/entry/local-checks.ts:353`, not 358, on this tree and at `fd2ede20f`; `parseLocalChecks(...)` is at :365. Every other citation holds (`:352`, `adoption.ts:1151`, `refs-git.ts:796`, `ports/refs.ts:426`, `:745`, `:804`, `gate.ts:271/483/647`).
2. The approach fixes both causes in the Motivation. No existing artifact does this work: no `Definition of Done` reader outside adoption, no lock-file detection under `packages/*/src`, and `/plot-init` writes no `Local checks` key. The plan reuses `untrackedPaths` (`refs-git.ts:817`) correctly.
3. Kept behaviour says Plot's own selection does not change, but the untracked filter (Approach 4) applies in every repository. In this repository, a new uncommitted test or source file stops selecting its tests and stops appearing as `# untested here`. The plan must name this as a change. A staged new file still counts, because `ls-files --others` excludes the index.
4. `--ci` is safe, but the plan does not say why. CI's `select` job calls `--ci --files "$RUNNER_TEMP/changed.txt"` (`.github/workflows/ci.yml:270-272`), and with `--files` the entry reads no working tree (`local-checks.ts:351-352`). The Kept item should cite this.
5. The plan does not say how the fallback meets the plan-only branch. In the plan-only branch the entry swaps in `planOnlyChecks(checks)` (`local-checks.ts:428`). The plan does not say whether a plan-only change in an adopting project prints `npm run test`. Kept behaviour promises the plan-only output, so the plan must state the answer.
6. With the fallback, every changed path still shows as `# untested here, CI runs it: <path>` (`render`, `local-checks.ts:207`), even though `npm run test` covers it. The plan leaves this output unspecified.
7. The `# Definition of Done:` and `# not run:` lines begin with `#`, so `printedCommands` (`rules/local-checks-run.ts:26-30`) skips them, and `--run` executes only the commands. In a managed tree, `ciSuiteRefusal` (`ci-suite.ts:397`) refuses a printed command that a `CI suites` entry prefixes when an agent types it; `--run` spawns it and does not meet the gate.
8. Paths with non-ASCII names can stay in the set. `workingChanges` strips the quotes but keeps the octal escapes (`refs-git.ts:802`). `untrackedPaths` passes the quoted line through (`asLines`). So the set difference does not remove such a file. 
9. The tests can be asserted, and both would fail before the change: the domain functions do not exist yet, and the entry prints no command today. The entry test has a home that the plan does not name: `test/reconcile/local-checks.test.ts`. Its fixture (`:58-93`) changes tracked files only, so its exact-output test (`:101-120`) is the regression proof that modified tracked files still count. The plan should name that test.

## Amendments

- Change "line 358" to "line 353" in the Motivation.
- In Kept behaviour, replace the claim that Plot's own selection is unchanged. Write that untracked files leave the changed set in every repository. Write that tracked modifications and staged new files stay, proved by `test/reconcile/local-checks.test.ts` "the bundle prints the selected tests…".
- In Kept behaviour, add that CI passes `--files` (`ci.yml:272`), so `--ci` reads no working tree.
- In Approach 3, state whether a plan-only change prints the Definition of Done commands. State whether the `# untested here` lines stay when the fallback is in use.
- In Approach 5, name `test/reconcile/local-checks.test.ts` for the entry test and `packages/domain/test/local-checks.test.ts` for the unit test. Add an untracked path with a space to the entry fixture. Make the filter compare the paths unquoted, or record the non-ASCII case as out of scope.

## What I looked at

The plan; `entry/local-checks.ts`; `rules/local-checks.ts`, `local-checks-run.ts`, `ci-suite.ts`, `adoption.ts`; `ports/refs.ts`; `refs-git.ts`; `entry/gate.ts`; `ci.yml:262-273`; `test/reconcile/local-checks.test.ts`; `skills/plot-init/README.md`; the plan template. Commands: `git show fd2ede20f:…` and `git grep` over the cited symbols.
