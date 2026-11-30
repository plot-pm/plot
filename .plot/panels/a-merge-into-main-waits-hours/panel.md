# Panel: a-merge-into-main-waits-hours

Siblings: 3 read, 0 unread (sprint fleet-runs-safely-alone; the plan is not a sprint member).

Reconciliation: unanimous `amend` (estate, contradiction, deliverable, cost).

## What the four lenses share

- **The cancel source is already answered.** `ci.yml:72-94` puts push runs in one `main-push` group with `cancel-in-progress: false`. GitHub keeps one running and one pending run, and a newer push cancels the pending one. Commits `8f40afb6f` (2026-11-22) and `df73b7222` (2026-11-23) predate the 2026-11-24 window. `[question-cancel-source]` and the first lever rest on a wrong premise ("each push cancels the run in progress").
- **Slice 2 names no lever**, and the Changelog is a placeholder. The plan cannot be approved as a deliverable.
- **Two open questions are decisions, not unknowns**: `[question-person-retry]` contradicts CLAUDE.md (the `Checks wait` bound covers an `unknown` head and does not cover `pending`), and `[question-batch-pushes]` touches when a plan shows Delivered, which is a controller and `State:` gate matter.

## Finding only the Cost lens raised, checked by the moderator

`plotPaths` is wired in `packages/fleet/src/shared/auto-merge.ts:458,492` (fleetd) and consumed at `packages/domain/src/workflows/merge.ts:666-672`. `packages/board/src/server/entry/merge-ports.ts`, the composition behind `plot-ask.mjs merge`, does not name it (grep over `packages/*/src`: only `merge.ts` and `auto-merge.ts`). A person's merge therefore never gets the `settledPast` allowance, which alone explains 30 refusals while fleetd merged inside windows. This is the likeliest cause and no other lens found it. Not run: no test and no CI data were pulled by any juror, so "5 of 8 cancelled" stays unverified.

## Shared blind spot

No juror fetched the CI runs or the commit list of 2026-11-24/25 (all read files and ran grep and git only). Every lens accepted that the measurement slice is the way to learn the cause, and none asked whether the cause is already in the code.

## Evidence by juror

All four read files and ran `grep`, `ls` and `git log`/`git show`. None ran tests or `gh`.
