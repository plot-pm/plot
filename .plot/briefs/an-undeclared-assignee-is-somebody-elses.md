## Implementation brief — mine-shows-only-the-readers-own-tickets (slice: Undeclared assignee)

- **Plan (canonical):** `docs/plans/2026-12-05-mine-shows-only-the-readers-own-tickets.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3933 merged
- **Branch:** `bug/an-undeclared-assignee-is-somebody-elses` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is slice 1 of 3 and waits on nothing. `bug/discovery-mine-defaults-to-strict` and `bug/the-strict-control-always-shows` come after it in heading order. Each slice leaves `main` green alone. Do not start work that belongs to them.

### What to build

On a `tracker-account` source (Jira), «Mine» in the Discovery tab keeps tickets assigned to colleagues. Reported 2026-12-05 on a QUAINTERN board: QUAINTERN-2722 (assignee AB), QUAINTERN-2721 and QUAINTERN-2719 (assignee NL) show under «Mine». `accountTicketOwnership` (`packages/domain/src/rules/ownership.ts`, near `:186`) answers `theirs` only where `People` declares a `<prefix><account>` spelling for an assignee. `People` names only the team, so AB and NL read `unknown`, and the lenient `mine-and-unknown` mode keeps `unknown` rows.

The change is one arm in `accountTicketOwnership`: where `People` declares at least one `<prefix><account>` spelling that resolves to the reader, and no assignee names the reader (`accountNamesReader` is false), a ticket with any non-blank assignee answers `theirs`. The reader's declared spelling is what finds `mine`, so an assignee that does not match it names another account.

Order of the function after the change:

1. `accountNamesReader` true → `mine` (unchanged).
2. No comparable login → `unknown` (unchanged).
3. Reader declares a `<prefix>` spelling and at least one assignee is non-blank → `theirs` (new).
4. Otherwise today's arm: a declared other person → `theirs`, else `unknown`.

To find whether the reader declares a spelling on this source, use `trackerAccountsOf(handle, tracker, directory)` in `packages/domain/src/entities/person.ts`, with `handle` from `resolvePerson(login, directory).handle`. It takes the tracker name without the colon, so strip the trailing `:` from `source.prefix`. Do not add a second directory scan.

Update the TSDoc of `TicketSource`, `accountTicketOwnership` and `ticketOwnership` so each states the new answer, and the comment at `packages/board/src/app/App.tsx:1379-1382`. Add one changeset for `@plot-pm/board`. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The arm needs the reader's own spelling, and a reader without one keeps `unknown`.** Where the reader declares no `<prefix>` spelling, the board cannot tell whether an undeclared assignee is the reader's own account. Answering `theirs` there hides the reader's work. `packages/domain/test/lanes-for-reader.test.ts:70` and `:78` use a directory with no `jira:` spelling for the reader and keep passing unchanged: they are the guard for the arm that stays. If either fails, the arm is too wide; do not edit the test.

**A blank assignee is skipped, and a list of only blanks stays `unknown`.** `ownership.test.ts` has *"skips a blank assignee, and reads only blanks as unknown"*; the new arm must not turn `['  ']` into `theirs`.

**`host-login` sources are unchanged.** They already answer `theirs` for any non-matching login. Touch only the `tracker-account` arm.

**The fix reaches every ticket surface through `ownership` and nothing else.** Discovery lanes (`lanesForReader` → `filterByReader`), the Delivery Tickets section (`ticketMineOwnership`, `packages/board/src/app/lib/agent-rows/mine-filter.ts`), the scope groups (`ticketIsMine`, `scope-tickets.ts`) and the Mine chip counts (`delivery-readings.ts`) all read it. Change no caller. A plan of the reader's that names the ticket still makes it `mine` through `mineOwnership`; do not remove that exception.

***Waiting on you* does not change, and a test pins it.** `waitingTickets` (`waiting-tickets.ts`) selects rows that answer `mine` and splits `hidden` by whether a row has assignees, not by ownership. Its unmatched-reader notice reads `accountNamesReader`, not `accountTicketOwnership`. `ownerOf` (`ticket-lanes.ts`) also reads `accountNamesReader`. Edit neither. The test in `waiting-tickets.test.ts` asserts that `shown`, `hidden`, `unassigned` and `assignedToOthers` are identical for the same rows before and after: it catches an implementation that moved the arm into `accountNamesReader`, which passes every other test here.

**The default mode is not this slice's business.** Do not touch `mineMode`, the strict key or `MineStrictToggle`. Slice 2 makes Discovery strict, and slice 3 makes the control always show.

Rules carried over, unchanged:

- Absent is not false: an empty or missing directory answers `unknown`, never `theirs`.
- `packages/domain/**` is arrow functions and factual TSDoc. The TSDoc states the answer and what it reads; the history of the decision goes in the commit message.
- A function you write or rewrite is an arrow, in tests too. Leave neighbouring declarations alone.

### Done when

The plan's `## Done when` and the slice's tests are the specification. Write each test failing first:

- `packages/domain/test/ownership.test.ts`: *"reads an undeclared Jira assignee as theirs where the reader's jira: spelling is declared"*. This changes the first expectation of the existing test at `:302` (*"reads a Jira assignee named by no handle as unknown"*) from `unknown` to `theirs`. The second expectation (reader with no directory) stays `unknown`. Rename the test to say what it now asserts.
- `packages/domain/test/lanes-for-reader.test.ts`: the colleague's ticket hides in `mine-and-unknown` and counts in `hiddenCount`, not in `unknownCount`. It catches a fix applied in `ownership` that a lane still counts as unknown because it reads a different function.
- `packages/board/test/unit/mine-filter.test.ts`: `ticketsForReader` hides it. It catches a Delivery path that bypasses the rule.
- `packages/domain/test/waiting-tickets.test.ts`: unchanged results for the same rows, as above.

Plus: add the changeset under `.changeset/` with the description first and the `bumps:` block last, for package `@plot-pm/board`, naming `plan: docs/plans/2026-12-05-mine-shows-only-the-readers-own-tickets.md`. Run `./scripts/check-changeset-packages.sh`. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints before each push. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. Do not run `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Do not run `gh pr create`.

### Scope guard

This branch owns `packages/domain/src/rules/ownership.ts`, its tests under `packages/domain/test/` and `packages/board/test/unit/mine-filter.test.ts`, the comment in `packages/board/src/app/App.tsx` and one changeset. Slice 2 (`bug/discovery-mine-defaults-to-strict`) owns `mine-mode.ts`, `readMineStrict`, `AgentList.tsx` and `App.tsx` wiring; slice 3 (`bug/the-strict-control-always-shows`) owns `mineStrictControl`, `chip-row.ts` and `MineStrictToggle.tsx`. Change only the comment in `App.tsx` here, nothing else in it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
