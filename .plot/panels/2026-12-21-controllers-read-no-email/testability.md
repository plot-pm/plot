Position: amend

## Findings

1. The cited code facts hold: `userEmail` is at `packages/domain/src/adapters/trees/trees-git.ts:366`, `mergeIn` at `:740` with `-c user.email=plot@localhost` at `:743`, the one source caller is `packages/board/src/server/server-info.ts:262`, `mine-mode.ts:128`, `trees-fixture.ts:257` and `adoption.ts:759` match. The count of 55 bundles holds (`git ls-files`). The count of 17 bundles with `user.email` was not checked: the panel rules forbid reading bundle text.
2. The gate as written refuses a bundle that the Kept list keeps. `adoption.ts:759` puts `'Bash(git config user.email)'` in `AGENT_GIT_RULES` (`:744`), which `agentPermissions` (`:946`) spreads into the settings file that `composeAdoption` (`:1113`, via `agentSettingsFile` `:1057`) writes. `packages/board/src/server/entry/adopt.ts:2` imports `composeAdoption`, and `build.ts:827` bundles that entry as `plot-adopt.mjs`. After the change, `plot-adopt.mjs` still holds the text `user.email`, so step 3 fails on a correct implementation.
3. The gate reads bundle text, but a PR carries no bundle (`scripts/check-no-bundle-diff.sh`, `ci.yml:1313`). On the slice branch the committed bundles are still main's, so the gate fails before the change (good) and also fails after the change in the `Local checks` run, unless the gate runs after `pnpm run build:board`. The plan does not place it after "Build the board bundles" (`ci.yml:1318`).
4. A naive implementation passes the gate without the fix: `'user.' + 'email'` or `['user','email'].join('.')` keeps the read and removes the text. No step in the plan asserts behaviour, for example that a controller entry such as `state-cut.ts` or `deliver-command.ts` spawns no `git config --get user.email`, or that the `Trees` port type has no `userEmail`.
5. No test asserts the identity that `mergeIn` records. `packages/domain/test/trees-fetch-ref.test.ts:57-67` checks only the return value. Its repository has no local `user.email` (the helper at `:11` passes `-c` per call), so a machine with a global email passes even if the environment change sets no email or sets only `GIT_COMMITTER_EMAIL`.
6. The Kept list names only `plot-state-cut.mjs --land` as a `mergeIn` caller. `packages/board/src/server/entry/ladder.ts:427` (every `commitAndPush` booking) and `packages/board/src/server/entry/state-sync.ts:120` also call it.
7. The Kept list says the fixture's `userEmail` answers stay, but step 1 removes `userEmail` from the `Trees` port (`packages/domain/src/ports/trees.ts:262`). The fixture field `emails` (`trees-fixture.ts:66`) and the tests that use it must move with the port: `packages/board/test/unit/identity-served.test.ts:26,81,117,118` (`vi.spyOn(trees, 'userEmail')`) and `packages/domain/test/trees-fixture-answers.test.ts:33`. The plan names neither.
8. The open question `question-hook-pattern` decides the gate's pattern. If `plot@localhost` triggers the hook, the env value at `:743` keeps that literal in every bundle that holds `mergeIn`, and a gate on `user.email` alone passes.

## Amendments

1. Approach step 3: exempt `plot-adopt.mjs` by name with its reason, or move `AGENT_GIT_RULES`' email entry out of that bundle; and add `plot-adopt.mjs` to the Kept list.
2. Approach step 3: state that the gate reads freshly built bundles, and place it after "Build the board bundles" in the CI gates job; in `Local checks`, run it after `pnpm build:board` or read `packages/board/dist/`.
3. Add a behaviour test: run one controller entry (state-cut or deliver-command) with a `git` shim on `PATH` that logs its arguments, and assert that no call reads `user.email`. Add a type assertion that `Trees` has no `userEmail`.
4. Add to `trees-fetch-ref.test.ts`: with `GIT_CONFIG_GLOBAL=/dev/null` and no local email, a non-fast-forward `mergeIn` records `%ae` and `%ce` equal to `plot@localhost`, and `%an` equal to the given name.
5. Kept list: add `ladder.ts:427` and `state-sync.ts:120`; replace the fixture line with the move of `emails` to an `Identity` fixture and name the two test files in finding 7.
6. Make the gate pattern follow the answer to `question-hook-pattern`, and resolve that question before the gate is written.

## What I looked at

The plan and every file cited above. Commands: `git grep` for `userEmail`, `user.email`, `plot@localhost`, `mergeIn(` and `rules/adoption`; `git ls-files` for the bundle count. No bundle text read.
