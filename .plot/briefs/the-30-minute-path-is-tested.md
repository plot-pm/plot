## Implementation brief — one-person-one-agent-path (slice: Path test)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main` (read at `41de84c7787c7b4efd592b52a9d0aac1d6cc0953`)
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `infra/the-30-minute-path-is-tested` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention: the Review app (`plot/review`) reads the PR.

Every slice above this one in heading order has merged, so nothing waits on a slice above it. `docs/the-readme-leads-with-the-path` and `docs/the-30-minute-path-is-measured-again` come after it: the README documents a path this test holds, and the second measurement walks the README.

### What to build

One new file under `test/e2e/` (for example `test/e2e/path.test.ts`) that walks Plot's five-step path in a sandbox repository and asserts the last step through the board's `/api/board` payload. `pnpm run test:e2e` is `node --test test/e2e/*.test.ts`, so a new file there is picked up with no change to `package.json`, and CI's `e2e` job (`ci.yml`, step `pnpm run test:e2e`) runs it wherever a TypeScript or contract suite is selected. Check that the new path selects `e2e` in `plot-local-checks.mjs` and in `scripts/ci-job-map.jq`; add the mapping only if it does not.

The concrete failure it guards: two measured runs on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md`) walked the path in 7m21s and 8m3s and met six stops (#4351 to #4360), each of which was a step that silently did not work: the board did not start (stop 1), the approval refused the plan `/plot-idea` had written (stop 3), the board showed no card for an unpushed plan, init left runtime files in `git status`. Each stop is fixed by its own slice with a unit test. None of those tests walks the steps in sequence, so a seam between two fixed steps can break with every test green. This test is the sequence.

The five steps, on the **measured route** (review `in-session`, implementation on the same branch, no plan PR):

1. **Adopt.** Start from `makeSandbox` in `test/e2e/helpers.ts` (a bare origin, a work clone, `git config user.name` set), with a small project and no Plot config. Run `/plot-init`'s non-interactive parts through the scripts and bundles it calls: `plot-write-config.sh` for the config, the skeleton, the `.gitignore` write, and `skills/plot/scripts/board/plot-board-offer.mjs --answer yes` for the board. Declare a free port in the sandbox's `Board port` key; never use 7777 (see `test/reconcile/init-board-offer.test.ts` for the pattern: `freePort`, `after` stops every board it started, `PLOT_PLUGIN_ROOT` and `PLOT_NPM_BIN` pointed at nothing so no installed plugin answers instead of the checkout's artifact).
2. **Idea.** Write the plan from `skills/plot/templates/plan.md` (`TEMPLATE` in helpers) the way `/plot-idea` does for the recommended ceremony: review `in-session`, `Impl: same branch`, one slice under a `### ` heading (stop 3, #4359). Commit it on the work branch (`feature/...`) and push it.
3. **Approve.** Run `node skills/plot/scripts/board/plot-approve-command.mjs --who <handle> <slug>`: the approve command with a person identity. Do not set `PLOT_UNATTENDED=1` (the command refuses it before it reads anything), and do not call `plot-approve.mjs` (the controller gate refuses it with no receipt). Assert exactly one `Approved:` line and no `<date>` placeholder (#4353).
4. **Implement.** Run the implement step's booking so the plan carries a `Started:` record and the brief exists. Read `skills/plot-implement/SKILL.md` step 4 and 5 for what `--brief-only` books; drive the same writes through the scripts the skill names, never by `sed`.
5. **Board.** Start the board (`plot-board-offer.mjs` already did in step 1, or `plot-boardctl.sh --start`), fetch `/api/board`, find the plan's card, and assert it sits in the Development column with its starter named. Name the column by asking the phase map (`Workflow phases`: `Development = plan:approved`), not by a literal the config could change.

The host is stubbed: `stubHost` in helpers puts `gh` and `bb` first on `PATH` and records every call. The path makes no network call, so a call the stub did not expect is itself a finding; assert the recorded calls list is what the route needs, and nothing that reaches a real service.

### Settled decisions — do not re-derive them

**The test drives scripts and bundles, never a session.** The skills are prose and cannot run in `node --test`. `test/e2e/helpers.ts` says so in its header: "it deliberately does NOT mechanize prose-only skill behavior". What the test holds is that the commands the skills name still compose. Do not add a `claude -p` call: a model in the test makes it slow, paid and non-deterministic, and it would be a local run of the lifecycle CLAUDE.md says CI owns.

**The measured route is the route, and the plan-PR route is not tested here.** jwloka decided on 2026-12-21, after both runs took the same-branch route, that the measured path is review `in-session` with implementation on the same branch. A draft plan PR route test would need the stubbed host to answer PR creation, readying and merging, and the plan names it only as the README's second route. Do not add it; if you think it needs a test, report it as a follow-up slice.

**The approval needs a person, so the test names one.** `plot-approve-command.mjs --who <handle>` is the route a person's in-session approval takes with no board. Setting `PLOT_UNATTENDED=1` to get past a prompt reads as the same path and proves a different one: the plan's acceptance is a person approving.

**Assert the board's payload, not the process.** `init-board-offer.test.ts` states the rule in its header: "THE RUNNING BOARD IS THE EVIDENCE, NEVER THE EXIT CODE". A zero exit from the offer proves the script ended. `/api/board` answering a card in Development proves the path.

**One pin, no matrix.** CLAUDE.md fixes Node 26 for development and CI's `e2e` job. The test runs there. The shipped scripts' floor (22.18) is held by the `node22` job and `test/reconcile/node-floor-smoke.ts`; this test does not duplicate it.

**Rules carried over unchanged.** Absent is not false: a missing card is a failure that names the plan, never a skipped assertion. Read exit codes, not whether stdout was empty. Never edit the plan's `State:` line by hand (`plot-state-gate.sh` refuses it). Arrow functions for every function you write; the `test/e2e/helpers.ts` declarations are not yours to convert. A helper you add is an arrow.

**No leak.** `test:e2e` is CI's gate, not a local one (CLAUDE.md, Testing): do not run `pnpm run test:e2e` locally. Run only the new file, alone: `node --test test/e2e/path.test.ts`, once. Every temp directory is removed by the exact name `mkdtempSync` returned, every board a test started is stopped in `after`, and the `plot-run.*` wrapper (`scripts/owned-run.sh`) fails a run that leaves an entry.

### Done when

The plan's slice says: the suite passes; run against the merge base before the path's fixes it fails, and that run's output is recorded in the PR body. Tests: the e2e suite named above. Assertions a naive test would pass without:

- **A fails-first run on the merge base.** The path's fixes start with #4319, merged as `b40d5e6dd`, whose first parent is `c9ecac1d42eee62a626786aa281e79a959da6543`. In a disposable worktree cut from that commit (`git worktree add --detach "$WT" c9ecac1d42eee62a626786aa281e79a959da6543`), copy the new test file in, run `pnpm install` and `pnpm run build:board` there, and run `node --test test/e2e/path.test.ts` once. Record the failing output in the PR body, trimmed with each trim marked, and name the step it failed at. The test must fail at a step the path's fixes repair (the board not starting on a held port, the plan with no `###` heading, a placeholder `Approved:` line, a runtime file in `git status`). A test that fails at the base for a reason unrelated to those fixes, such as a missing helper, proves nothing: fix the harness until it fails where a fix repairs it. Remove the worktree after.
- **Step 5 reads the payload's Development column and the starter.** A test asserting only that `/api/board` answers with columns (what `init-board-offer.test.ts` already does) passes with the plan in the wrong column or absent.
- **One `Approved:` line and no placeholder after step 3.** It catches #4353: a naive approval leaves the template's placeholder beside the real record, and the card still reads Approved.
- **`git status --porcelain` is empty after steps 1 to 5 on the work clone**, except the files the path's steps legitimately leave uncommitted, each named in the test. It catches #4360: runtime state the init ignore list misses.
- **The stub host's call list.** It catches a step that reaches `gh` where the measured route needs none.
- **A second board on a held port.** Start a decoy listener on the port the offer would try first, run step 1, and assert the board answers on a free port (#4351). Without it the test passes on a clean machine and fails on an operator's.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you find you need one, the growth is paid for in the same change. `scripts/tsconfig.node-ts.json` typechecks `test/` under `strict`: no `@ts-ignore`, `@ts-nocheck`, `@ts-expect-error` or `as any` (`scripts/check-js-allowlist.sh`). The slice adds no changeset: the plan's one changeset (`'plot': minor`) belongs to `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work is still moving), which records `→ #<number>` in the plan. Do not run `gh pr create`, and do not edit the plan by hand. Push the first real commit as soon as it exists. The PR body carries the fails-first output from the Done-when list above. Commit message: `plot: add the path test that walks the five steps`.

### Scope guard

This branch owns `test/e2e/path.test.ts` (or the name you choose beside it), and at most a helper added to `test/e2e/helpers.ts` where the new file needs one that the existing flows do not. It may touch `scripts/ci-job-map.jq` only if the new file does not already select `e2e`. Touch nothing under `skills/` (the bundles are generated: a diff that carries one fails `scripts/check-no-bundle-diff.sh`), `packages/`, `README.md` or `docs/`.

Slices still waiting in heading order: `docs/the-readme-leads-with-the-path`, `docs/the-30-minute-path-is-measured-again`, `feature/plot-init-asks-who-owns-sprints`. No other branch of this plan is in flight on `test/e2e/`. If a step you drive does not work on `main`, that is a finding: report it rather than fixing it inside this slice, because the slice that owns the step has its own fails-first test.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
