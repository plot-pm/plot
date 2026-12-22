# A controller reads no email address

> The controller bundles an agent runs hold no read of the person's git email, so the privacy hook lets the agent run them.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4391
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the bundle boundary of one adapter; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged

## Changelog

- An agent can run `plot-ask.mjs merge`, `plot-deliver-command.mjs` and `plot-state-cut.mjs --land`: no controller bundle reads the person's git email address.

<!-- Board impact: the board server keeps its `gitEmail` reading; the change moves where that reading is bundled. No plan format, template or layout change. -->

## Motivation

On 2026-12-21 the privacy hook refused four Bash calls in one session that ran a controller bundle: `plot-review.mjs`, `plot-ask.mjs merge 4388 <sha>`, `plot-deliver-command.mjs one-person-one-agent-path` and `plot-state-cut.mjs --land`. The person ran the delivery and the landing by hand with `!`. The hook also refused a plain `grep` that named `plot-ask.mjs`, so it reads the file text of every script a call names.

17 of the 55 bundles under `skills/plot/scripts/board/` contain the text `user.email`, measured 2026-12-21. Two sites in the domain put it there:

- `userEmail` in `packages/domain/src/adapters/trees/trees-git.ts:366` runs `git config --get user.email`. Its one caller outside tests is `packages/board/src/server/server-info.ts:262`, the board's reader identity.
- `mergeIn` in the same file, line 743, passes `-c user.email=plot@localhost` to `git merge`.

esbuild bundles the whole `trees-git` adapter into every entry that uses any tree operation, so a controller that never asks for the email carries the read.

## Design

### Approach

1. Move `userEmail` out of the `Trees` port into a port of its own (`Identity`), with a git adapter that only the board server imports. The controller bundles then carry no `git config --get user.email`.
2. Give `mergeIn` its committer identity through the environment (`GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL`) of the spawned process, not through a `-c user.email=` argument.
3. Add a gate, `scripts/check-bundle-identity-reads.sh`, that refuses a bundle other than `board-server.mjs` whose text contains `user.email`. It runs in the `Local checks` list and in CI.

The board keeps its `gitEmail` reading: it is the board's process, which a person starts, and the hook does not see it.

### Kept behaviour

- The board's reader identity, `gitEmail` in `/api/board`'s server block — `packages/board/src/server/server-info.ts`, `knownReader`, and `packages/domain/src/rules/ownership.ts`, `Reader.gitEmail`.
- The mine-mode reason for a `gitEmail`-only reader — `packages/domain/src/rules/mine-mode.ts:128`.
- A merge by `mergeIn` that records `plot@localhost` and the given name, and its conflict answer — `packages/domain/src/adapters/trees/trees-git.ts`, `mergeIn`; its callers in `plot-state-cut.mjs --land`.
- The fixture adapter's `userEmail` answers, used by the server-info tests — `packages/domain/src/adapters/trees/trees-fixture.ts:257`.
- The adoption allow-list entry `Bash(git config user.email)` — `packages/domain/src/rules/adoption.ts:759`; it is a permission for the person's session, not a read.

### Open Questions

- [ ] `[question-hook-pattern]` Which text does the hook match: `user.email`, an email-shaped literal such as `plot@localhost`, or both? Measure before slice 1 merges: name a bundle built without each in a Bash call and read the hook's answer. Where `plot@localhost` alone triggers it, step 2 takes a value with no `@`-shape or reads it from an environment variable.
- [x] `[question-review-bundle]` `plot-review.mjs` is not under `skills/plot/scripts/board/`. Find where it lives and whether the same read reaches it. → 2026-12-22: `plot-review.mjs` ships in the extension outside this repository, not under `skills/plot/scripts/board/`. A Bash call that named it ran on 2026-12-22 (the review of PR #4395) and the privacy hook did not refuse it, so its text holds no `user.email` read. This plan changes no file outside this repository.

## Slices

### Move the read

- `bug/controllers-read-no-email` — move `userEmail` to an `Identity` port the board server alone imports, give `mergeIn` its identity through the environment, and add the bundle gate <!-- builds: check-bundle-identity-reads.sh, a gate on bundle text -->

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`). `plot-push-main.sh` was not refused on the same day: it is a shell launcher and holds no such read.
