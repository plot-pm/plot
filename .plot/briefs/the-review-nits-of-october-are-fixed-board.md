## Implementation brief — the-review-nits-of-october-are-fixed (slice: Board and server)

- **Plan (canonical):** docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4111 merged
- **Branch:** `bug/the-review-nits-of-october-are-fixed-board` (base: `main`)
- **Ends as:** one PR to `main`; the PR body says `Fixes #2896` and `Fixes #2611` only if no later slice carries the last open finding of that ticket (the plan's Notes name the rule: the last slice to merge for a ticket carries its `Fixes` line)
- **Review of the code:** per repo convention (`Review: pr`)

This slice is first in heading order. The contracts and prose slices run in parallel with it; the domain slice waits on PR #4097 and touches none of this slice's files.

### What to build

Five findings, all in `packages/board`. Three change behaviour, two correct comments or tests.

1. **Frozen plan-source age.** `packages/board/src/app/components/PlanSourceLine.tsx` (~`:150`) computes `pagePlanRefAgeSeconds(ageSeconds, receivedAtRef.current, frozen ? receivedAtRef.current : now)`. While frozen, `now` equals `receivedAt`, so the age falls back to the server's last age. Pass `now` instead: the interval stops when `frozen` turns true, so `now` holds the last tick and the age keeps its last counted value. #2896
2. **`readRefAge` docs.** `packages/board/src/contract/schema.ts` (~`:4743-4752`) says `ageSeconds` keeps counting from the scan. `fleet.ts` (~`:8944-8948`) sets `ageSeconds = readRefAge ?? 0`, so both date the last fetch. State that, and name the `shrinkNote` side effect at `fleet.ts:~8946`. #2896
3. **Clock comment.** `PlanSourceLine.tsx` (~`:97-131`) holds the clock comment between the unresolved-ref and connector comments and the code they describe. Move the clock block below `checksLine`. #2896
4. **`read-ref.test.mjs:379-433`** passes when the stub scan throws, because `fetchedAt` keeps its seeded value. Assert `fleet.error === null` after the second fetch. #2896
5. **Failed plan read clears an earlier connector's rows.** `packages/board/src/server/fleet.ts`: `if (plans === null) return 'memory'` in `offlineIssueRowsInto` (~`:2680`, the line sits near `:2700`) leaves rows of an earlier connector in `entry.issues`. #2611

Line numbers above were read at `c4264285a`. Open PR #4115 edits `fleet.ts` and shifts lines by about 20 if it merges first. Find edit points by the quoted text, not the number.

### Settled decisions — do not re-derive

**`[decision-offline-none]` is the one decision with several parts. Build it exactly:**

- `refreshIssues` computes `kept = entry.issueConnector === connector ? entry.issueSets : null` (`fleet.ts:~2484`). So `kept === null` means no read of this connector has answered in this process and no index of this connector is installed.
- `installIssueIndex` (`fleet.ts:~2818`) sets `entry.issueSets` from the fleet's index and sets no `entry.issueConnector` today. It must record `index.connector` there **where the index matches the board's source**. Then the rows installed from an index count as rows of that connector when fleetd stops and the first live poll fails.
- Where `ticketPlansOf` answers null, `offlineIssueRowsInto` returns `'none'` for `kept === null` and `'memory'` otherwise. The caller clears `entry.issues` and `entry.issueAt` on `'none'` (`:~2500-2503`).
- Rows of the same connector stay under the failure line and show no file age. That is what a memory-served poll shows today.
- The correctness juror's alternative — clear every row and document it — lost in panel round 1. The operator juror's view won, because `kept` already knows the connector. Do not reopen it.
- State this rule in the JSDoc at `:~2645-2658`, the `refreshIssues` TSDoc at `:~2428-2430`, the comment at `:~2491` and the inline comment at `:~2672`.

**Frozen age:** the fix is `now`, not a new ref. The interval effect already stops on `frozen`, so no new state is needed.

**Code style:** any function you write or rewrite is an arrow function. A TSDoc block states behaviour only: no history, no plan names, no line numbers of other files. Leave neighbouring `function` declarations alone.

**Rules that apply:** absent is not false. A missing connector on the index installs nothing and does not clear rows by itself. Read exit codes, not emptiness, if you add a shell step.

### Done when

The plan's `Findings > Board and server (slice 1)` bullets are the specification; tick them in the PR body. Then lift the assertions that exist because a naive change passes without them:

- **Prove each fails-first test red on `origin/main` before you write the fix.** The panel ran no test in either round, so no one has run these yet.
- `plan-source.browser.test.ts`: tick the clock before the server is cut off, and assert the frozen line shows an age of at least the server age plus the ticked seconds. The existing case at `:365` asserts `toContain('5s ago')`; change it to assert the frozen age is at least 5. Without the ticked clock, a fix that reverts to the server age passes.
- `read-ref.test.mjs`: assert `fleet.error === null`. This catches a stub scan that throws while `fetchedAt` keeps its seeded value.
- `packages/board/test/unit/offline-issue-rows-into.test.ts`, three cases:
  - *Earlier connector:* write an index whose source matches the board's own and holds rows, poll with `withPlans: false`, and assert the rows are cleared. It catches an implementation that returns `'memory'` for every null read.
  - *Same connector:* run two failed polls on one entry (plans readable, then `withPlans: false`), so `kept` holds no rows and the poll reaches the `if (plans === null)` line, and assert the rows stay. It catches an implementation that clears everything.
  - *Handover:* install an index with `installIssueIndex`, poll with `withPlans: false`, and assert `entry.issueConnector` holds the index's connector and the rows stay. It catches a fix that changes `offlineIssueRowsInto` and leaves `installIssueIndex` setting no connector.

Plus the repo gates: the changeset is `@plot-pm/board`, patch, with no skill bump. Write the description first and no `bumps:` block is needed. Name the plan on a `plan:` line in the trailing comment block. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `check-shell-lines.sh` does not bite.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/app/components/PlanSourceLine.tsx`, `packages/board/src/contract/schema.ts` (the `readRefAge` comment only), `packages/board/src/server/fleet.ts` (`refreshIssues`, `offlineIssueRowsInto`, `installIssueIndex` and the comments named above), `packages/board/test/read-ref.test.mjs`, `packages/board/test/integration/plan-source.browser.test.ts`, `packages/board/test/unit/offline-issue-rows-into.test.ts`, and one changeset.

Other branches in flight on this plan: `-contracts` (shell, contract tests, `ci.yml`), `-prose` (skills and docs), `-domain` (`packages/domain`, waits on #4097). None touches these files. PR #4115 edits `fleet.ts` with no overlapping hunk.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
