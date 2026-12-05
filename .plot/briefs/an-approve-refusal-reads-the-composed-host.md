## Implementation brief — an-approve-refusal-names-the-host-cause (slice: Host reason)

- **Plan (canonical):** docs/plans/2026-12-05-an-approve-refusal-names-the-host-cause.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/an-approve-refusal-reads-the-composed-host` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — per repo convention
- **Order:** this slice is first. `bug/a-list-route-refusal-names-its-cause` follows; its `host-unaskable` text prints the reason this slice makes readable.

### What to build

Issue #3679. After `plot-approve` or `needs-design` fails to read the PR of a commit, the refusal prints "The host adapter gave no reason." although the host gave one (HTTP status, rate limit, missing origin slug).

Cause: `approveHostOf` (`packages/board/src/server/entry/approve.ts`, ~line 764) spreads the shell host and takes only `prsOfCommit` from the composed host. `lastRefusal` is therefore the shell host's, which a `prsOfCommit` call never changes. The composed host already records the reason: `hostWithPrsOfCommit` (`packages/domain/src/adapters/host/prs-of-commit.ts`, ~line 214) reports the reader's refusal after a `prsOfCommit` call and the host's after any other call. Nothing reads it.

Build:

- `approveHostOf` returns the composed host's `lastRefusal` after a `prsOfCommit` call, and the shell's after any other call. The refusal sites (`approve.ts` `readPlanPr` ~line 330 and `hostSaid` ~line 384) then print the reason of the call that failed without further change.
- `needs-design.ts` (~lines 166-171, 364) passes `() => refuseOpenList(ctx)` and discards the detail `choosePlanPr` gives, so a failed commit read refuses as "the host could not list its open PRs". Take the `detail` argument as `approve.ts` does (~line 1022: `(detail) => refuseOpenList(ctx, detail)`) and print it.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **Compose the `lastRefusal`, do not replace the host.** Handing `ctx.host` the composed host for every call is the obvious alternative. The entry keeps the shell host for the listing and the status write by design (`approve-host.test.ts` asserts `host.prList` is `shell.prList`). Keep that and change only which `lastRefusal` answers.
- **Track which call came last.** `hostWithPrsOfCommit` already holds the rule "the reader's refusal after `prsOfCommit`, the host's after any other call". Reuse its shape: a `prsOfCommit` call selects the composed reason, any other call on the shell host selects the shell's. A fixed choice of either host reproduces the defect in the other direction.
- **Absent is not false.** An empty `said` stays "The host adapter gave no reason." only where the host really gave none. Read the refusal value, not whether a string is empty.
- **Out of scope:** the `pr-merge-unnamed` cause text and `PlanPrUnnamed.cause` belong to the second slice. Do not touch `plan-pr.ts` or `refusalText`.

### Done when

The plan's slice test line is the specification:

- `approve-host.test.ts`: a composed host whose `prsOfCommit` fails with a reason gives that reason through `lastRefusal`, and a later shell call (`prList`, `commitStatus`) gives the shell's. The second half catches an implementation that pins `lastRefusal` to the composed host.
- A `needs-design` route test (`needs-design-route.test.ts`) where the commit read fails prints the host's reason and not "could not list its open PRs". The existing pr-list refusal test must still pass: catches an implementation that drops the default detail.

Plus: a changeset with the description first and the `bumps:` block last (package `plot` or `@plot-pm/board`; no skill text changes in this slice). No bundle in the diff (`scripts/check-no-bundle-diff.sh`). Write new functions and test helpers as arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/entry/approve.ts`, `packages/board/src/server/entry/needs-design.ts`, their tests under `packages/board/test/unit/`, and one changeset. `bug/a-list-route-refusal-names-its-cause` owns `packages/domain/src/rules/plan-pr.ts`, `refusalText` in `approve.ts` and `skills/plot-approve/SKILL.md`; the two share `approve.ts` in different functions, so keep your edits to `approveHostOf`, `readPlanPr` and `hostSaid` only where needed.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
