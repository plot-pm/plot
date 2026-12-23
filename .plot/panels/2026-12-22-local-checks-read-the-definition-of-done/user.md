Position: amend

## Findings

1. **The cited code facts hold, with one wrong line number.** `scripts.config('Local checks', '')` is at `packages/board/src/server/entry/local-checks.ts:353`, not 358. The others are correct: `refs.workingChanges()` at `:352`, the merge of committed and working paths at `:364`, `localChecks` at `rules/local-checks.ts:745`, `ciSelection` at `:804`, `value: definitionOfDone.join(', ')` at `rules/adoption.ts:1152` (the key name is at `:1151`), `--untracked-files=all` at `refs-git.ts:796`, `untrackedPaths` at `ports/refs.ts:426`, and the three `workingChanges` calls at `gate.ts:271`, `:483` and `:647`. `git grep "Definition of Done"` under `packages/*/src` finds only adoption code. No existing reader does part of this work.
2. **The approach fixes what the reporter saw.** The fallback prints a command where the old code printed none. `untrackedPaths` runs `git ls-files --others --exclude-standard` (`refs-git.ts:817-823`). `git status` follows the same ignore rules, so subtracting the first answer from the second removes every untracked path, `.omc/` included.
3. **Under the fallback, the report contradicts the commands.** `render` (`entry/local-checks.ts:207-210`) prints `# untested here, CI runs it: <path>` for each entry in `answer.untested`. With no `Local checks`, `localChecks` selects nothing, so every changed path is untested. The reporter would see `npm run test` and, below it, a claim for every file that it is untested and that CI runs it. An adopting project may have no CI. The plan does not say what the `untested` lines and `untested=` say when the fallback runs.
4. **The untracked-file filter changes behaviour in Plot itself, and Kept behaviour does not name it.** Step 4 applies in every repository, not only where the fallback runs. In Plot, a new test or source file that is not yet committed or staged no longer selects its tests. Kept item 1 says the selection in a repository with `Local checks` does not change, so it is incomplete. The documentation of the command also says it reads `Refs.workingChanges` (`skills/plot/scripts/README.md:88`). The plan names no update to that README or to the CLAUDE.md Testing paragraph.
5. **The plan does not say when the fallback runs relative to the plan-only path and an empty change.** Approach step 3 makes the fallback depend only on `parseLocalChecks` giving no check. For a plan-only change (`:427` prints `PLAN_ONLY_LINE`) or a change with no paths, the reader cannot tell whether `npm run test` is still printed.
6. **The tests can be asserted, and both fail before the change.** Before the change the entry prints no command and lists the untracked file as `untested`. No entry-level test of `run()` exists today: `git grep "entry/local-checks"` under the test directories finds none. The plan names no file for the new entry test, and does not say that it needs `scriptDir` to point at a real `plot-config.sh`, which the entry reads the keys through.

## Amendments

1. Correct the line number in Motivation to `:353`.
2. Add to Approach step 3 what the report prints for the changed paths under the fallback. Either suppress the per-path `# untested here, CI runs it:` lines while Definition of Done commands are printed, or replace them with one line saying that the Definition of Done commands cover the change. Add the assertion to the entry test.
3. In Approach step 3, state whether the fallback prints for a plan-only change and for an empty change set. Add one test case for the answer.
4. Move "an untracked file no longer selects a check, in every repository" from silent behaviour into the plan text under a changed behaviour line. Name the updates to `skills/plot/scripts/README.md:88` and the CLAUDE.md Testing paragraph.
5. Name the entry test file (for example under `packages/board/test/unit/`) and its `scriptDir` setup.

## What I looked at

- `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md`
- `packages/board/src/server/entry/local-checks.ts` (lines 200-213, 300-460)
- `packages/domain/src/rules/local-checks.ts` (lines 745-803)
- `packages/domain/src/rules/adoption.ts` (lines 170-190, 1120-1160)
- `packages/domain/src/ports/refs.ts` (lines 375-430)
- `packages/domain/src/adapters/refs/refs-git.ts` (lines 785-840)
- `skills/plot-init/README.md`, `skills/plot-implement/SKILL.md:295-325`, `skills/plot/scripts/README.md:88`, `skills/plot/templates/worker-prompt.md`
- `git grep` for "Definition of Done", `workingChanges()`, `plot-local-checks` and `entry/local-checks`
