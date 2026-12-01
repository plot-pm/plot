## Implementation brief — a-merge-into-main-waits-hours (wave 2: Implementation)

- **Plan (canonical):** `docs/plans/2026-11-30-a-merge-into-main-waits-hours.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3796 merged
- **Branch:** `feature/a-merge-into-main-waits-hours-fix` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice waited on `feature/a-merge-into-main-waits-hours-measure`, which merged as #3801. Nothing waits on this slice. The fixture that slice wrote is this slice's test input: `packages/board/test/fixtures/main-window-2026-11-24.ts`.

### What to build

A person's merge into `main` waits hours for a settled tip. PR #3708 was ready at 21:33Z on 2026-11-24 and merged at 01:14Z on 2026-11-25, and `plot-ask.mjs merge` refused `default-branch-unsettled` on 30 attempts (issue #3724). `mergeAt` accepts a tip past the settled commit only when `plotPaths` is set (`packages/domain/src/workflows/merge.ts:666-672`), because `covered` stays false otherwise. fleetd's merge arm sets it (`packages/fleet/src/shared/auto-merge.ts:458,492,520`). `mergePortsFor` in `packages/board/src/server/entry/merge-ports.ts` does not, so `plot-ask.mjs merge` (`main.ts:308`) and the release approval (`passkey.ts:380`) never get the allowance. This contradicts the 2026-11-17 sibling plan's Changelog.

The change: add `plotPaths` to the object `mergePortsFor` returns, computed as fleetd computes it, from `plotPathSetOf` (`auto-merge.ts:323`, exported; the board already imports `@plot-pm/fleet/shared/*`). `plotPathSetOf` takes `ActOptions`; build the argument from the `BuildBoardOptions` the function already holds (`repoRoot` and the config read), and do not copy the function's body into the board. If `ActOptions` cannot be built from `opts` without a new adapter, stop and report it rather than duplicating the path-set logic.

The measured effect, from the fixture: of 220.9 minutes while #3708 was ready, 22.2 minutes read as a bookkeeping tail that this change turns into a pass. 127.7 minutes read as a code tail and 3.1 minutes as a cap tail, and both keep refusing after the fix. The fix therefore removes a minority of the wait. The plan says so, and so must the PR body.

### Decisions the plan settles — do not re-derive them

- **No attempt left evidence, so the share of (a) is 0 of 30 recorded and 30 of 30 unrecoverable.** Do not claim the fix explains the 5 h 36 min. Claim what the fixture proves: a bookkeeping-only tail passes, a code tail refuses.
- **Fewer cancelled runs and a wider path set are dropped.** `8f40afb6f` and `df73b7222` predate the window, and `ci.yml:72-79` cancels a pending run by design. Do not touch `ci.yml`. One finding stays out of scope: `shippedPathsOf` misses `plot-restart-stopped-command.mjs` (see the plan's Notes, *Findings outside the plan*). Do not fix it here.
- **fleetd's merge order does not change** (`question-person-priority`). The measurement attributes no refusal to fleetd's code merges (0 of 30), and the fixture shows 127.7 code-tail minutes behind six fleetd merges. Record that figure in the plan's Notes as the input for the plan that owns a priority rule. Change no merge order and edit neither `auto-merge.ts` nor `merge.ts`.
- **Keep `ANCESTOR_ASKS_MAX` at 5** (`rules/default-branch.ts:180`) — `question-cap-reach`. The fixture's cap tail is 3.1 minutes in the 220.9, and a larger cap widens a git read for no measured gain. Do not change it.
- **Do not extend the `Checks wait` bound to a `pending` head** (`question-pending-bound`). CLAUDE.md limits it to an `unknown` head.
- **Carried rules.** An absent `plotPaths` means no allowance, never "everything is covered". `readUnsettled` answers `unread` where git cannot say, and `unread` must refuse. The settled commit must be `green`: a red reading is never covered. A repair PR admitted on a red main takes no allowance (`admitted === undefined` in `merge.ts:424`). Do not weaken any of these to make the replay pass.

### Done when

The plan's slice line is the specification: `plotPaths` passed from `mergePortsFor` to `mergeAt`, and a test that replays the fixture. Assertions that exist because a naive implementation would pass without them:

- **Bookkeeping tail merges.** Replay `BOOKKEEPING_TAIL` through the ports `mergePortsFor` composes, and expect `mergeAt` to pass the unsettled check. A test that calls `mergeAt` with `plotPaths` supplied by the test itself passes with the wiring absent; read `plotPaths` off the composed ports so the test fails without the fix.
- **Code tail refuses.** Replay `CODE_TAIL` and expect `default-branch-unsettled`. This catches a path set that is too wide.
- **Cap tail refuses.** Replay `CAP_TAIL` (6 commits) and expect `default-branch-unsettled`. This catches a raised cap and a cap read as "covered".
- **Both arms are wired.** Assert the release approval's ports carry `plotPaths` too, since `passkey.ts:380` calls `mergePortsFor`.
- **A red settled reading is not covered** even on a bookkeeping tail.

The replay must feed the fixture's `line` to `settledPast` unchanged (newest first, `commits[0].sha === tip`). `merge-reads-the-remote-tip.test.ts` is the nearest model for composing the real ports with a stubbed host.

Also add a Notes paragraph to the plan with the share of fleetd's code merges (127.7 of 220.9 minutes) for `question-person-priority`, and mark `[question-refusing-clause]` as answered by the measurement (30 of 30 unrecoverable).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. A changeset is required: the change alters shipped board behaviour. Declare package `@plot-pm/board` (or `plot`), put the description first and the `bumps:` block last, and run `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). The slice adds no shell; if you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth that no removal pays for. New functions are arrows.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section.

### Scope guard

This branch owns: `packages/board/src/server/entry/merge-ports.ts`, the new test under `packages/board/test/unit/`, one changeset, and the plan's `## Notes`. It reads the fixture and does not edit it. It does not touch `packages/domain/src/**`, `packages/fleet/src/**`, `.github/workflows/ci.yml` or `rules/default-branch.ts`. Other plans in the sprint `fleet-runs-safely-alone` may touch `auto-merge.ts` and `merge.ts`; this branch edits neither, so a collision shows only if one of them changes `plotPathSetOf`'s signature.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
