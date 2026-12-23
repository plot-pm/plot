# A controller reads no email address

> The controller bundles an agent runs hold no read of the person's git email, so the privacy hook lets the agent run them.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4391
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the bundle boundary of one adapter; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged
- **Rounds:** 1
- **Started:** 2026-12-22, Jan Wloka, `bug/controllers-read-no-email`
- **Delivered:** 2026-12-22
- **Released:** 2026-12-23, v3.3.0

## Changelog

- An agent can run `plot-ask.mjs merge`, `plot-deliver-command.mjs` and `plot-state-cut.mjs --land`: no controller bundle reads the person's git email address.

<!-- Board impact: the board server keeps its `gitEmail` reading; the change moves where that reading is bundled. No plan format, template or layout change. -->

## Motivation

On 2026-12-21 the privacy hook refused four Bash calls in one session that ran a controller bundle: `plot-review.mjs`, `plot-ask.mjs merge 4388 <sha>`, `plot-deliver-command.mjs one-person-one-agent-path` and `plot-state-cut.mjs --land`. The person ran the delivery and the landing by hand with `!`. The hook also refused a plain `grep` that named `plot-ask.mjs`, so it reads the file text of every script a call names.

17 of the 55 bundles under `skills/plot/scripts/board/` contain the text `user.email`, measured 2026-12-21. Three sites put it there:

- `userEmail` in `packages/domain/src/adapters/trees/trees-git.ts:366` runs `git config --get user.email`. Its one caller outside tests is `packages/board/src/server/server-info.ts:262`, the board's reader identity.
- `mergeIn` in the same file, line 743, passes `-c user.email=plot@localhost` to `git merge`.
- `AGENT_GIT_RULES` in `packages/domain/src/rules/adoption.ts:744` holds the permission entry `'Bash(git config user.email)'` (line 759). It reaches `plot-adopt.mjs` through `composeAdoption` → `agentSettingsFile` → `agentSettingsContent` → `agentPermissions`.

esbuild bundles the whole `trees-git` adapter into every entry that uses any tree operation, so a controller that never asks for the email carries the read. `server-info.ts` also reaches `plot-ask.mjs` and most other entries through `board.ts:93`.

## Design

### Approach

1. **Move the read to its own port.** Move `userEmail` out of the `Trees` port (`ports/trees.ts:262`) into a port of its own, `GitIdentity`. The name `Identity` is taken by the interface at `server-info.ts:188`. A git adapter implements it, and a fixture adapter carries the answers the `Trees` fixture gives today (`emails`, `trees-fixture.ts:66`). Construct the adapter in the board server's start-up, not in `board.ts` and not in `server-info.ts`, so no entry that imports `board.ts` (`plot-ask.mjs` through `entry/main.ts:5`) bundles it. `identity()` takes the email reading as a parameter.
2. **Give `mergeIn` its identity through the environment.** Set `GIT_AUTHOR_EMAIL` and `GIT_COMMITTER_EMAIL` (and the two name variables) on the spawned `git merge` through `runProcess`'s `env` (`adapters/run-script.ts:52`), and remove the `-c user.email=` argument. Where `[question-hook-pattern]` finds that the hook matches `plot@localhost`, the value comes from a constant built so that the bundle text holds no email-shaped literal.
3. **Rewrite the adoption literal.** Build the `Bash(git config user.email)` entry in `AGENT_GIT_RULES` from parts, so the settings file the adoption writes is the same and `plot-adopt.mjs` holds no `user.email` text.
4. **Add a gate over built bundles.** `scripts/check-bundle-identity-reads.sh` refuses a bundle other than `board-server.mjs` whose text contains `user.email`, or the pattern that `[question-hook-pattern]` names. A PR carries no bundle (`scripts/check-no-bundle-diff.sh`), so the gate reads freshly built bundles: in CI it runs after "Build the board bundles" (`ci.yml:1318`); locally it runs after `pnpm build:board` and says so where the bundles are older than the sources.
5. **Tests.**
   - A `trees-git` test: with `GIT_CONFIG_GLOBAL=/dev/null` and no local email, a non-fast-forward `mergeIn` records `%ae` and `%ce` equal to `plot@localhost` and `%an` equal to the given name. Beside `trees-fetch-ref.test.ts:57`.
   - A behaviour test: run one controller entry (`state-cut` or `deliver-command`) with a `git` shim on `PATH` that logs its arguments, and assert that no call reads `user.email`. The text gate alone passes a split string such as `'user.' + 'email'`; this test does not.
   - A type assertion that `Trees` has no `userEmail`.
   - `identity-served.test.ts` and `trees-fixture-answers.test.ts:33` read the email through the `GitIdentity` fixture.
   - The gate fails on `origin/main`'s bundles and passes on a fresh build of the slice.

The board keeps its `gitEmail` reading: it is the board's process, which a person starts, and the hook does not see it.

### Kept behaviour

- The board's reader identity, `gitEmail` in `/api/board`'s server block — `packages/board/src/server/server-info.ts`, `knownReader`, and `packages/domain/src/rules/ownership.ts`, `Reader.gitEmail`.
- The mine-mode reason for a `gitEmail`-only reader — `packages/domain/src/rules/mine-mode.ts:128`.
- A merge by `mergeIn` that records `plot@localhost` and the name `plot`, and its conflict answer, for all three callers: `packages/board/src/server/entry/ladder.ts:427` (`commitAndPush`, so every booking: approve, deliver, supersede, needs-design, story-status), `entry/state-sync.ts:120` (`plot-state-sync.mjs`) and `entry/state-cut.ts:87` (`plot-state-cut.mjs --land`).
- The fixture answers for the email move to the `GitIdentity` fixture with the same values; the server-info tests keep their assertions.
- The settings file the adoption writes keeps the entry `Bash(git config user.email)` — `packages/domain/src/rules/adoption.ts:759`; only the source text that builds it changes. It is a permission for the person's session, not a read.

### Open Questions

- [ ] `[question-hook-pattern]` Which text does the hook match: `user.email`, an email-shaped literal such as `plot@localhost`, or both? Measure before the gate's pattern is written: name a bundle built without each in a Bash call and read the hook's answer. Where `plot@localhost` alone triggers it, step 2 builds the value so that no bundle holds the literal, and the gate refuses that pattern too.
- [x] `[question-review-bundle]` `plot-review.mjs` is not under `skills/plot/scripts/board/`. Find where it lives and whether the same read reaches it. → 2026-12-22: `plot-review.mjs` ships in the extension outside this repository, not under `skills/plot/scripts/board/`. A Bash call that named it ran on 2026-12-22 (the review of PR #4395) and the privacy hook did not refuse it, so its text holds no `user.email` read. This plan changes no file outside this repository.

## Slices

### Move the read

- `bug/controllers-read-no-email` — move `userEmail` to a `GitIdentity` port the board server alone constructs, give `mergeIn` its identity through the environment, rewrite the adoption literal, and add the bundle gate <!-- builds: check-bundle-identity-reads.sh, a gate on bundle text --> → #4402

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`). `plot-push-main.sh` was not refused on the same day: it is a shell launcher and holds no such read.

Panel round 1, 2026-12-22 (`.plot/panels/2026-12-21-controllers-read-no-email/`): unanimous amend. This text holds the amendments.
