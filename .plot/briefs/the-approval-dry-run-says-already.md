## Implementation brief — one-person-one-agent-path (slice: Approval dry run says already)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-approval-dry-run-says-already` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice has no `waits:` line, and no slice below it depends on it. The three slices above it (#4365, #4366, #4367) merged on 2026-12-21. It is a stop of the measured path (`docs/internal/path-measurements/2026-12-21.md`, issue #4354). `bug/the-board-probe-prefers-its-own-install` (#4355) runs after it and touches no approval file.

### What to build

Measured 2026-12-21 (Plot `main` at `94e3ce313`): on a plan already approved in-session, `/plot-approve tally-median` ran `plot-approve.sh --dry-run` first. The dry run read `phase=approved` and still printed that it would flip the phase, fill `Approved:` and append a row to `.plot/state/in-session-approvals.tsv`. The skill says a re-run reports `already`, so the session had to decide which of the two to trust.

Make `--dry-run` on an Approved plan say what the real run says: `phase=already record=already`, and no line that announces the phase flip, the `Approved:` fill or the TSV row. On a Draft plan the dry run keeps printing the writes the real run makes. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The defect is in the dry-run branch, and the real run is correct.** `packages/board/src/server/entry/approve.ts:1372` (`if (args.dryRun) { … }`) writes `would flip Phase → Approved and fill Approved: …` and `would append a row to .plot/state/in-session-approvals.tsv` for every plan that passes the workflow's gate, and `approveWorkflow` lets phase `approved` through on purpose (`packages/domain/src/workflows/approve.ts:340-346`: "`approved` is the idempotent case"). The real run asks the domain instead: `approve()` returns `alreadyRecorded: plan.phase === 'approved' && written !== ''` (`packages/domain/src/transitions/plan.ts:395`), and `applyLocalWrites` reports `phase=already record=already` from it (`approve.ts:675-677`). The fix makes the dry run read the same answer. Do not copy the predicate into the entry as a second test of `phase === 'approved'`: the record condition matters.

**An Approved plan with an empty `Approved:` record is not "already".** `alreadyRecorded` is false there, and the real run writes the record. The dry run must then say it would fill `Approved:`, so a fix that tests the phase alone passes the plan's test and misreports this case. Keep the phase test and the record test together, in the domain's answer.

**"No write announced" does not mean "no line".** The real run on an Approved plan still clears `.plot/hold` entries and annotates the sprint, and it skips the TSV row only when the push answers `nothing-to-commit` (`approve.ts:1498`). Announce a hold or sprint line only where the real run would write it, and print `phase=already record=already` in the summary line (`merged=` stays as today). Read what `clearHoldsIn` and `annotateSprint` do on an Approved plan before you decide, and keep the dry-run lines for them honest in both directions: a line the real run would not act on is the defect of this slice.

**The spike dry run (`approve.ts:1359`) is a separate branch.** `--spike --dry-run` on an Approved plan refuses `state-wrong` in the real run, and its dry run reaches the same refusal. Leave it unchanged unless the test shows otherwise.

**Rules carried over unchanged:** read the exit code, not the emptiness of the output; a dry run writes, merges and pushes nothing (`test/reconcile/approve.test.ts:679` asserts `git status --porcelain` is empty and `origin/main` is unmoved — the new test keeps that assertion); the skill text (`skills/plot-approve/SKILL.md:247-262`, the `phase` and `record` rows of the summary table) already describes `already`, so change the skill only where the dry run's output is described, if at all.

**Out of scope:** the approval record count (#4353, merged), slice headings in `/plot-idea` (#4359), the `plot-approve-command.mjs` wrapper.

### Done when

The plan's slice line is the specification. The test fails first: **a dry run on an Approved plan prints `already` and announces no write; on a Draft plan it prints the writes the real run makes.** Run it against the current `main` and see it fail before you change the entry. Lift these assertions, each because a naive fix passes without them:

- Run the real approval, then the dry run, on the same Approved plan, and compare the `phase=` and `record=` words in the two `summary:` lines. A test that only greps the dry run for `already` passes with a hard-coded word.
- Assert the dry run's output holds none of `would flip Phase`, `would fill`, and `in-session-approvals.tsv` for the Approved plan. This catches a fix that adds the `already` line and leaves the old lines.
- Run the dry run on an Approved plan whose `Approved:` record is empty and assert it still says it would fill the record. This catches the phase-only test.
- Assert on a Draft plan that the dry run's lines equal those the real run's steps report, under `Review: in-session` and under a plan PR. This catches a fix that silences the dry run for every plan.
- Assert `git status --porcelain` is empty and `origin/main` unmoved after each dry run.

Plus: the slice edits no skill prose unless the output text changed, and if it did, the contract test that reads the skill stays green. A changeset (`'plot': patch`, description first, `bumps:` block last, `plot-approve: patch` only where the skill changed; run `./scripts/check-changeset-packages.sh`). `pnpm build:board` only to test locally; restore every generated bundle path before you push (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite, and not `test:e2e`. The slice touches no `.sh` file; `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` grows, so if you touch one, remove an equal number of commands elsewhere or write the rule in the domain and ask it through a bundle. New functions you write are arrows.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists. Close #4354 in the PR body.

### Scope guard

This branch owns `packages/board/src/server/entry/approve.ts` (the dry-run branch), the domain's answer it reads if that needs a new export, `test/reconcile/approve.test.ts` and `test/reconcile/approve-entry.test.ts`, and the changeset. Other slices of this plan run one at a time, so none is in flight on these files. `bug/plot-idea-writes-an-approvable-plan` (#4359) touches `/plot-idea`, not the approval entry.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
