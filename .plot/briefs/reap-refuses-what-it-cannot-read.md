## Implementation brief — reap-refuses-what-it-cannot-read

- **Plan (canonical):** `docs/plans/2026-12-10-reap-refuses-what-it-cannot-read.md` on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4104 merged
- **Branch:** `bug/reap-refuses-what-it-cannot-read` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, one branch. No other slice waits on it or is waited on. No open branch touches `reap.ts`, `recorded-reap.ts`, `workflows/reconcile.ts` or the board's `entry/reconcile.ts` (checked against every remote branch at dispatch).

### What to build

`plot-reap` deletes refs and worktrees, and four of its readings fail open (findings of #2886, from the review of PR #2885):

- A `copy-then-reap` repair for a prefixed branch prints `plot-reap.sh --yes --plan-slug <branch slug>` (`workflows/reconcile.ts:447-454`). `plot-reap` resolves the slug through a plan file (`planPathFor`, `reap.ts:1655`), so when branch slug and plan slug differ it finds no plan and reaps nothing.
- `reap.ts:1698` discards the `PortResult` of `ctx.reapRecord.write`, and skips the write when `repoIdentityOf` answers `null`. The dry run prints "would" rows and returns 0, so the next `--yes` acts on an older record still inside `Checks wait`.
- `reap.ts:985`, `:1330` and `:1485` turn a failed tip read into `''`. The dry run records `''`, and a recorded `''` equals a live `''`, so `recordedBranchVerdict` (`recorded-reap.ts:94`) and `recordedWorktreeVerdict` (`:125`) would not report `tip-changed` for a tip no run could read.
- `stillPrMerged` (`recorded-reap.ts:144`) has no production caller. The live gate already asks the host fresh in every mode.

The change: the repair always names the dry-run-then-yes pair; an unrecorded dry run exits 1 with `recorded=0`; an unread tip keeps the row in every mode as `tip-unread`; `stillPrMerged` goes. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The repair names the pair and never a slug.** A plan-to-branch map in the reconcile readings was rejected: it needs a new reading in `plot-reconcile-scan.sh` to save one command. The pair works for every desk. Remove what this orphans: `ReconcileReadings.branchPrefixes` and its doc, the `branchPrefixes` parameter of `deskFindings`, `DEFAULT_BRANCH_PREFIXES` and its use at `:602`, the comment at `:440-446`, the `implementationPrefixesOf`/`slugOfBranch` import at `:12`, and the board entry's `readingsFrom` read (`packages/board/src/server/entry/reconcile.ts:316-317`, `:332`), which is the field's one producer.

**The record decision is a domain function.** `recordOutcome(identity, writeResult)` in `recorded-reap.ts` answers `recorded`, `no-repo-identity` or `write-failed`; the entry only prints and exits. The dry run's `summary:` line ends `recorded=1` or `recorded=0`; no other mode prints a `recorded=` field. On `recorded=0` stderr gets, after the summary line, `plot-reap: could not record this dry run (<no repo identity | the record write failed: <path>>). Do not run --yes; fix the cause, then run plot-reap --dry-run again.` and the entry returns 1. `<path>` is `<common git dir>/.plot/state/reap-dry-run.json`, or the file under `PLOT_REAP_RECORD_HOME` where set. The "would" rows still print.

**Exit 1 is new and deliberate.** The entry returns 0 or 2 today (2 for argument or setup failure). 1 separates "completed, recorded nothing" from a usage error. No unattended caller runs the record-writing dry run: `plot-reconcile-scan.sh:3364` runs `--sweep-temp --dry-run`, `temp-sweep-shell.ts:40` runs `--sweep-temp --yes`, `auto-deliver.ts:420` runs `--yes --plan-slug`. None reaches the record write. Do not "fix" this to exit 2.

**One predicate decides the tip.** `tipUnread(tipSha)` is true for `''`. The entry keeps passing `''` for a failed read and calls `tipUnread` once per row in each of the three kinds (worktree, branch, claim), after the live gate and the `--max` check and immediately before the mode branch (`reap.ts:1051`, `:1332`, `:1487`) — so before the dry run's `counters.rows.push` (`:1113`, `:1355`, `:1510`) and before any act. A true answer counts the row as kept in every mode and adds to none of `reapable=`, `branches=`, `claims=`. Live text: `keep <label> the tip could not be read — tip-unread; check git rev-parse <ref>` (`<ref>` is the desk's `HEAD` for a worktree, the branch otherwise). A new reader that cannot return `''` was rejected: the port keeps answering `PortResult`.

**Recorded `''`.** `'tip-unread'` joins `RecordedRowRefusal`. A recorded `''` makes both verdict functions push `tip-unread` where `tip-changed` sits; `now-checked-out` and `default-branch` still append after it. A recorded `''` against a live sha yields exactly `['tip-unread']`. A recorded `''` against a live `''` is unreachable at `--yes`, because the entry check keeps the row first. At `--yes` such a verdict prints `keep <label> the recorded tip could not be read — tip-unread; run plot-reap --dry-run again`, then the other refusals, and not the `not in the recorded dry run:` prefix. Only a pre-change record still inside `Checks wait` can hold `''`.

**The worktree kind is a guard, not a fix.** Through the real adapters an unreadable desk HEAD is already kept (`unpushed-commits: unknown`, `trees-git.ts:650`, `reapable.ts:172`). The `tipUnread` call covers the one case where the two HEAD reads disagree. Do not write a second worktree check; the one before the mode branch covers `act-scoped` and `act-recorded`.

**`stillPrMerged` is removed, not wired.** Wiring it asks the host the same question twice (`reap.ts:961`, `:1254-1256`, `:1276` already ask fresh). Delete the function, its four tests (`recorded-reap.test.ts:111-127`) and `'pr-not-merged'` from `RecordedRowRefusal` (`:48`).

**Rules carried over unchanged.** Absent is not false: an unread tip refuses, it never matches. Read the exit code, not the emptiness of stdout. `recorded-reap.ts` rules take readings as values and import nothing outside `zod`.

**Kept behaviour — do not change:** a detached desk or a branch under no configured prefix still gets the pair. `tip-changed`, `now-checked-out`, `default-branch` keep meaning and order. `reap.ts:1658` still warns `no plan found for '<slug>'` and exits 0. A bare `--yes` after a failed dry run still acts on an older in-window record; the exit 1 and its stderr text are the only guard. `--sweep-temp`, its `temp-summary:` line and exit codes do not change. The `--yes` of the pair acts on every recorded row, not only the reported desk; accepted.

**Style.** Code you write in `packages/domain` is an arrow function with factual TSDoc (CLAUDE.md, "The Domain Package"); `reap.ts` keeps its `function` declarations where it only passes through. Update the TSDoc of `recordedBranchVerdict`, `recordedWorktreeVerdict`, `recordOutcome`, `tipUnread` and `ReapRecord.write`.

### Done when

The plan's `## Done when` content is the slice's `builds:` and `tests:` comments in the plan. Tests that fail before the change, and what each catches:

- `packages/domain/test/workflows-reconcile.test.ts`: rewrite `:238-243` (asserts `--plan-slug one`) to assert the pair. Add a desk on `bug/deliver-reads-the-plan-at-the-pulse-ref` whose plan slug differs; it names the pair and no `--plan-slug`. The old test passes only because branch slug equals plan slug — this is the case a naive fix keeps passing.
- `packages/domain/test/recorded-reap.test.ts`: `tipUnread` true for `''`, false for a sha; both verdicts given recorded `''` against live sha return exactly `['tip-unread']`; given recorded `''` against live `''` they refuse `tip-unread`; `recordOutcome` answers all three cases; delete the `stillPrMerged` block.
- `test/reconcile/reap-failed-readings.test.mjs` (existing temp-repo and PATH-stub technique): (1) a dry run with `PLOT_REAP_RECORD_HOME` at a regular file exits 1, ends its summary with `recorded=0`, and warns with "Do not run --yes" and the record path. Read exit code and stderr with `spawnSync`: the file's `runReap` helper throws on non-zero. (2) a dry run that writes ends `recorded=1`, exit 0.
- `packages/board/test/unit/reap-branch-kind.test.ts` (`ctxFor` answers `refs.resolve` with `failed()` at `:37`, host answers merged): (3a) dry run keeps the row as `tip-unread`, absent from `counters.rows` — fails first on outcome; (3b) `act-recorded` asserts the `tip-unread` text and next action — it does not fail first on outcome, because `pinTip` already keeps the row at `--yes`. Add the claim-kind pair through the newly exported `runClaimKind`.
- `packages/board/test/unit/reap-worktree-kind.test.ts`: (4) `runWorktreeKind` in `act-scoped` on a desk that is not a git repository asserts `keep ... tip-unread` and that `removeOnly` is not called. The positive "would" assertions at `:88`, `:120`, `:147` need a readable tip, so make those desks git repositories with one commit and say so in the commit message.

Plus: `HELP_TEXT` (`reap.ts:181-210`) gains the `recorded=` field, exit 1 and the record path. A patch changeset for `plot`, description first and the `bumps:` block last. The generated bundles under `skills/plot/scripts/board/` stay uncommitted (`scripts/check-no-bundle-diff.sh`).

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if it does, pay for growth in the same change by removing shell elsewhere or asking the domain through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/workflows/reconcile.ts`, `packages/domain/src/rules/recorded-reap.ts`, `packages/board/src/server/entry/reap.ts`, `packages/board/src/server/entry/reconcile.ts` (the `branchPrefixes` read only), their tests named above, and one changeset. Branches in flight at dispatch (`an-absent-spawn-contract-blames-no-spawner`, `one-open-listing-per-fleetd-pass`, `the-controller-gate-refuses-an-unreadable-word`, `the-merged-set-reads-the-fresh-store`, `the-board-serves-under-a-path`) touch none of these files.

The remaining #2886 findings (entry-point tests, second-cycle branch, `--yes` exit code, port doc, `listPlans` and `Plan directory`) stay on the issue. If you find something the plan did not anticipate, report it rather than improvising outside scope.
