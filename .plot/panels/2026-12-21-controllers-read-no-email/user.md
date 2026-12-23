Position: amend

## Findings

1. The cited code facts hold on this tree. `userEmail` is at `packages/domain/src/adapters/trees/trees-git.ts:366-367`, and `mergeIn` passes `-c user.email=plot@localhost` at `:743`. The only non-test caller of `userEmail` is `packages/board/src/server/server-info.ts:262`. The cited `mine-mode.ts:128`, `trees-fixture.ts:257` and `adoption.ts:759` match. `runProcess` accepts `env` (`packages/domain/src/adapters/run-script.ts:32-33`), so step 2 is feasible.
2. The gate conflicts with a Kept item. `adoption.ts:759` `'Bash(git config user.email)'` sits in `AGENT_GIT_RULES` (`:744`) and reaches the adopt bundle by this chain: `composeAdoption` (`:1113`) → `agentCommandKeys` (`:1094`) → `agentSettingsFile` (`:1061`) → `agentSettingsContent` (`:958`) → `agentPermissions` (`:946`). The entry is `entry/adopt.ts` (`packages/board/build.ts:827`). The gate as written ("refuses a bundle other than `board-server.mjs` whose text contains `user.email`") therefore fails on `plot-adopt.mjs` once the slice is built. If the hook matches text, an agent that runs `/plot-init` is still refused.
3. The Kept list leaves out two callers of `mergeIn`. Besides `state-cut.ts:87`, it is called at `packages/board/src/server/entry/ladder.ts:427` (inside `commitAndPush`, which every booking controller uses: approve, deliver, supersede, needs-design, story-status) and at `entry/state-sync.ts:120` (`plot-state-sync.mjs`). Each one's merge identity and conflict answer must stay the same.
4. Gate timing is not stated. A PR carries no bundles (`scripts/check-no-bundle-diff.sh`), and CI builds them only at `.github/workflows/ci.yml:1319`. Before a build, the slice's own checkout holds `main`'s bundles, which still contain `user.email`, so the gate fails in the `Local checks` list and in any CI step that runs before the build.
5. The plan has no tests and no Done-when. The existing `mergeIn` tests (`packages/domain/test/trees-fetch-ref.test.ts:57-85`) assert no committer identity. A test that reads `%ce`/`%cn` of the merge commit would pass both before and after the change, so it guards against regression but does not fail first. Only the bundle gate fails before the change.
6. The Kept item for the fixture's `userEmail` (`trees-fixture.ts:257`) contradicts step 1. Once `userEmail` leaves `Trees`, `treesFixture` cannot keep it. `packages/board/test/unit/identity-served.test.ts:117-118` spies `trees.userEmail` and injects it through `BuildBoardOptions.trees`, so that test and the option both have to move to the new port.
7. The port name `Identity` collides with the existing `interface Identity` in `server-info.ts:188`, the return type of `identity()` at `:257`.
8. The construction site matters. `plot-ask.mjs` (`entry/main.ts:5`) imports `board.ts`, and `board.ts:93` imports `server-info.ts`. If the new adapter's factory sits in `board.ts` beside `treesFor`/`hostFor`, it can reach `plot-ask.mjs`. The gate would catch that, but the plan should name the site.
9. `[question-hook-pattern]` is still open. With step 2, the literal `plot@localhost` stays in `ladder`-bearing bundles, so the outcome of the person's main complaint (deliver, merge, land) depends on that measurement.

## Amendments

- Kept behaviour: add `ladder.ts:427` (`commitAndPush`, every booking) and `state-sync.ts:120` as `mergeIn` callers whose identity (`plot@localhost`, name `plot`) and conflict answer stay the same.
- Resolve the adopt literal in one of two ways. Either change `AGENT_GIT_RULES` so the bundle text no longer contains `user.email` (for example, build the string from parts, or depend on `git config --get *` at `:757`) and drop the Kept item, or give the gate a named exemption for `plot-adopt.mjs` with its reason and state that `/plot-init` stays refused.
- Step 3: state that the gate reads bundles after `pnpm run build:board`. In CI it runs after `ci.yml:1319`. Locally it runs only on a built tree, or it builds first.
- Add Done-when: (a) the gate passes on a fresh build and fails on `origin/main`'s bundles; (b) a `mergeIn` test with `user.email` unset in the repo asserts the merge commit's `%ce` = `plot@localhost` and `%cn` = the given name; (c) `identity-served.test.ts` reads the email through the new port.
- Replace the Kept item for `trees-fixture.ts:257` with "a fixture for the new port with the same answers".
- Rename the port, for example to `GitIdentity`. Name its construction site as `server-info.ts` or `index.ts`, not `board.ts`.

## What I looked at

- Files read: `docs/plans/2026-12-21-controllers-read-no-email.md`, `trees-git.ts`, `ports/trees.ts`, `trees-fixture.ts`, `rules/adoption.ts`, `rules/mine-mode.ts`, `server-info.ts`, `board.ts`, `entry/main.ts`, `entry/adopt.ts`, `run-script.ts`, `packages/board/build.ts`, `trees-fetch-ref.test.ts`, `identity-served.test.ts`, `scripts/check-no-bundle-diff.sh`, `.github/workflows/ci.yml` (grep).
- Commands: `git grep` for `userEmail`, `mergeIn`, `user.email`, `agentSettings*` and the importers of `server-info`/`board.ts`. No bundle was read or grepped.
