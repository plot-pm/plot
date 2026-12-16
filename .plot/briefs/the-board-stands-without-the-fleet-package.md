## Implementation brief — public-plot-narrows-to-planning (slice: Board seam)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/the-board-stands-without-the-fleet-package` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice order: this slice follows `feature/board-loads-a-tab-extension` (#4264), `infra/planning-core-removal-gate` (#4268), `infra/the-hook-splits-its-gates` (#4269) and `infra/the-lifecycle-rules-stand-alone` (#4271), all merged. `infra/public-reads-ask-the-host` waits on it. Nothing in the move set is deleted here.

### What to build

Make the board build and run with `packages/fleet` absent from `node_modules`, and move every fleet step of CI and the build into steps of their own, so that `infra/remove-the-agent-runtime` deletes the package without editing a shared step.

Measured on `origin/main` at `fbf33e5cd`: `packages/board/src` holds 41 files that name `@plot-pm/fleet`, 18 of them files that stay public (`### Seam files › Board`), and `./scripts/check-planning-core.sh` reports 236 references from `packages/board/src` into the set. Both numbers must fall to the plan's end state for this slice: zero imports of `@plot-pm/fleet` in `packages/board/src`, and zero imports of a set path outside the files the Delivery-tab removal slice deletes. Reproduce the 70-file list by deleting the move set in a throwaway worktree and running `tsc --noEmit` in `packages/board`. The plan's list is the scope and the compiler is the check. A kept file the compiler flags that the list lacks is a finding to report, not a licence to widen the slice.

The work has five parts:

1. **Move the 11 lifecycle modules out of `packages/fleet/src/shared`:** `release-world`, `release-tag-slices`, `action-receipt`, `action-log`, `plan-lines`, `board-run`, `person-line`, `usable-command`, `process-log`, `agent-log` and `agent-wire`. The board's kept files re-export or import them today (`server/action-receipt.ts` is `export * from '@plot-pm/fleet/shared/action-receipt'`). After the move they live in `packages/board/src/server` or `packages/domain`, and every board import points there. **Where the move lands is decided by the importers, and this is the part to check first.** `packages/fleet` still imports these modules: `action-log` from 24 fleet files, `board-run` from 21, `agent-log` from 12, `usable-command` from 7, `action-receipt` from 5, `release-world` from 4, and `plan-lines`, `person-line`, `process-log` and `agent-wire` from 2 or 3 each (counted 2026-12-16 with `git grep`). The fleet depends on `@plot-pm/domain` only and must not depend on the board, so a module the fleet still imports moves into `packages/domain` and the fleet's imports follow it. A module no fleet file imports may move into the board. Name the choice per module in the PR body. That edit of fleet imports is inside this slice's scope and is the one fleet edit it makes.
2. **Cut the 18 fleet importers and the 52 other seam files.** The plan names the removed modules per file under `### Seam files › Board`. Each file keeps its public question and drops or inverts the removed input: `entry/main.ts` (`registry`, `walk-index`, `plan-lines`), `entry/design.ts` (`auto-design`, `fleet-run`), `entry/sprint-member.ts` (`fleet-settings-store`, `admit-by-cycle`, `ticket-record-file`), `entry/write-probe.ts` (`probe-prompt`), `server/deliver.ts` (`action-log`, `dispatch-command`, `auto-dispatch`), `server/implement.ts` (`auto-dispatch`, `brief-spent`, `dispatch-command`, `implement-run`, `origin-desk`), `server/index.ts` (`process-log` and 21 removed route modules), `server/board.ts` (19 removed modules), and the rest of the list.
3. **Cut the board payload's fleet half** in `contract/schema.ts` and `server/board.ts`. The Delivery extension (#4264) still reads the fleet half, so read its imports before you drop a field. A field the in-repo Delivery extension reads stays until `infra/remove-the-delivery-tab`; the field moves to the extension's own context or stays in the schema as optional. Report which you chose.
4. **Move the HTTP helpers.** `isSameOrigin`, `readJsonBody`, `SLUG_RE` and `declaredOrigins` move from `server/dispatch.ts` to a new `server/http.ts`, and the 17 files the plan names (`approve`, `board`, `board-answer`, `deliver`, `idea`, `implement`, `interrogate`, `needs-design`, `passkey`, `release`, `release-finish-route`, `story`, `story-plan`, `story-status`, `supersede`, `transition`, `write-gate`, and `entry/plangate`) import from it. `finishContextFor` and `versionFinishContextFor` move out of `merge-ports.ts` into a kept `entry/release-finish-ports.ts`.
5. **Give the fleet its own build and CI steps.** `package.json` `test:board` drops its trailing `pnpm --filter @plot-pm/fleet test`, and a new `test:fleet` script runs it. `packages/board/package.json` loses `@plot-pm/fleet` from `dependencies` and the 8 removed scripts from `files` (`plot-fleet-scan.sh` is the first). `packages/board/build.ts` stops importing `../fleet/build.ts` and copying the fleet bundles; the fleet's own build step takes that over. `ci.yml` names the fleet on 20 lines (typecheck, suites, the census jobs, the ratchet greps, the `select` map): the fleet typecheck, suites and census move into a fleet job of their own. Remove the two `packages/fleet/**` entries from `Local checks` in `CLAUDE.md`'s `## Plot Config`; they are the only CLAUDE.md edit this slice makes, and `./scripts/check-agents-md.sh --write` regenerates `AGENTS.md` for it.

### Decisions the plan settles — do not re-derive them

- **A seam file stays public.** `[decision-seam]`: no seam file moves into the set and none is deleted. The files under `**Kept although a glob above matches it**` stay, because the trial deletion showed a kept file needs each one (`server/agent-log.ts` is kept for the controller run logs of idea, story, release and needs-design; `entry/ladder.ts` for the commit and push ladder).
- **The board stops importing the fleet before the runtime slice deletes it.** The alternative, deleting `packages/fleet` in this slice, was rejected: the Delivery extension still runs from this checkout until its removal slice, and `[decision-removal-waits]` makes each removal a person's go. The fleet keeps building and passing its own tests after this slice.
- **The Delivery tab keeps working.** `[decision-tab-extension]` moved it behind the extension point unchanged. This slice must not remove or hide it. `pnpm run test:board` passes with the Delivery extension in place, and the board shows Discovery and Planning with it uninstalled.
- **Release approval and Book as Released keep working.** The release approval, the unbooked release and `release-finish` read `release-world` and `release-tag-slices` today. Moving those two modules is the cut that lets them run with no fleet package. A cut that drops the unbooked-release read to pass the type check regresses public release.
- **`entry/write-probe.ts` and `entry/verify.ts` carry `[question-verify]`.** `verify.ts` reads `auto-verify` from the fleet and writes tracker comments through the removed issue-write spool. The question is still open in the plan. Decide it in this slice: either keep a public verify that runs `Verify command` on a person's request and writes nothing to the tracker, or leave `verify.ts` for the runtime removal. Record the answer in the plan's `[question-verify]` line through the PR's plan edit, and state which you took and why in the PR body. Do not leave it implicit.
- **Absent is not false; read the exit code, not the emptiness.** A board file that read a fleet answer and now has none answers `unknown` or `unaskable`, never the safe-looking value. A missing fleet reading shows as absent in the card, never as an empty list.
- **Function style.** Every function you write or rewrite in `packages/board` is an arrow (`export const f = (…) => …`). Do not convert a neighbour you only pass through; the board is not migrated wholesale.
- **No generated bundle in the diff.** On a conflict in `board-server.mjs`, restore the generated path from the merge base; never commit a rebuild.

### Done when

The plan's slice tests are the specification:

1. `./scripts/check-planning-core.sh` over `packages/board/src` reports zero imports of `@plot-pm/fleet` and zero imports of a set path outside the files the board removal slice deletes. Fails before: 18 fleet importers and 70 seam files.
2. `packages/board/test/unit`: `entry/main.ts`, release-unbooked and release-finish build and answer with `packages/fleet` absent from `node_modules` in a fixture.
3. `pnpm run test:board` passes, and `pnpm run test:fleet` and the fleet CI job still pass on their own.

Add the assertions a naive cut would pass without:

- **A fixture whose `node_modules` has no `@plot-pm/fleet`.** Type-checking in the full workspace passes while a stray import resolves through the workspace link; only a tree with the package absent proves the board stands alone. It catches a surviving `@plot-pm/fleet` specifier, including one inside a `.tsx` file or a dynamic `import()`.
- **A release fixture over the moved `release-world`.** It catches a move that keeps the module's name and loses its readings (the unbooked version, the tag slices, the heartbeat input).
- **The fleet's own tests after the module moves.** `test:fleet` catches a fleet file that still imports the old path of a moved module.
- **`packages/board/package.json` `files`.** It catches a script the package still ships although it left the list; run `pnpm --filter @plot-pm/board pack --dry-run` and compare.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice carries no changeset (`[decision-major]`: only `docs/docs-describe-the-planning-core` adds one). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and if it does, remove shell elsewhere in the same change. The gate counts commands, not lines, and has no override. The PR carries no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand, except the `[question-verify]` answer, which goes through the PR's plan edit. Push the first real commit as soon as it exists. Where `## Plot Config` names a project board, the opener sets the PR to Ready.

### Scope guard

This branch owns `packages/board/**`, the eleven moved modules and the import lines in `packages/fleet` that follow them, `packages/domain/src` only where a module lands there, `package.json` (`test:board`, `test:fleet`), `.github/workflows/ci.yml` (the fleet steps), and `## Plot Config`'s `Local checks` entries for `packages/fleet`. It does not own:

- `packages/domain/src/adapters/` and the host and tracker adapters' budget, index and CI inputs — `infra/public-reads-ask-the-host`.
- `workflows/hand-merge.ts`, `release-approve.ts` and `entry/merge.ts` rewiring — `infra/public-reads-ask-the-host`. `entry/merge.ts` is on this slice's list only for its removed `merge` and `repair-pr` imports; keep the `mergeAt` call working until that slice replaces it.
- `skills/plot/scripts/*.sh` and the helper table — no shell script changes here.
- `scripts/planning-core-removals.txt` — do not flip a group to `removed`; no group is removed by this slice.
- The gate entry (`entry/gate.ts`, `work-gate.ts`) — `infra/the-hook-splits-its-gates` (#4269), merged. Change a line there only where the import it holds is on this slice's list.

No other slice branch of this plan is in flight on `origin` at dispatch (checked 2026-12-16 with `git ls-remote --heads origin`).

If you find something the plan did not anticipate, report it rather than improvising outside scope. If the compiler's list and the plan's 70 files disagree, report both lists.
