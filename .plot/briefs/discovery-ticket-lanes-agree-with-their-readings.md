## Implementation brief — discovery-ticket-lanes-agree-with-their-readings

- **Plan (canonical):** `docs/plans/2026-12-11-discovery-ticket-lanes-agree-with-their-readings.md` on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4162 merged
- **Branch:** `bug/discovery-ticket-lanes-agree-with-their-readings` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the PR, reviewed as code (`Review: pr`)

One slice, nothing above it, nothing waiting on it.

### What to build

Three Discovery-tab failures, all verified on `origin/main` on 2026-12-11 (issue #1829):

- **A ticket closed after the Show archived read leaves every lane.** `ticketLanes` (`packages/domain/src/rules/ticket-lanes.ts:195`) reads `const closed = toggle && toggleRows !== null ? toggleRows : closedRows`. `toggleRows` is read once when the toggle turns on; `closedRows` refreshes each fleet pass. A ticket closed in between is in `closedRows` only, so no lane holds it. Fix: with the toggle on and `toggleRows` non-null, the closed set is `closedRows` followed by `toggleRows`, deduped by number, and the `closedRows` row wins. The dedupe against `rows` stays.
- **An unread ticket group names the wrong cause.** The failure text `Fleet.issueError` never reaches the tab, so a source mismatch (`issueAnswer` `failed`, `issueSets` null) reads "Tickets have not been read yet." Fix: `discoveryGroups` (`packages/domain/src/rules/discovery-groups.ts`) takes the answer, the failure text and `plansUnreadable` beside `issueAbsence`, as an options object, and a new exported arrow function holds the reason rule: failure text where the answer is `failed` and the text is non-empty; the absence sentence where the answer is `unsupported`; `TICKETS_NOT_READ_REASON` only where no answer is known; no second reason where `plansUnreadable` is true (the tab shows its own line, `StoriesTab.tsx:271`).
- **`Tickets (0)` shows for a tracker that cannot list issues.** An `unsupported` index leaves `issueSets` non-null with no rows, so three empty lanes reach `discoveryGroups` and `reason` is null. Fix: `discoveryGroups` treats `tickets` as unread when the answer is `unsupported`, whatever the lanes hold: `shows: false`, count null, reason the absence sentence. A `failed` answer with kept lanes still shows them under the failure line.

Wiring: `discoveryLanes` (`packages/board/src/server/discovery-lanes.ts:134`) reads `issueError` from `ensureCache(opts)` beside `issueAnswer`; `packages/board/src/contract/schema.ts` gains `issueError: z.string().nullable().optional()`; `App.tsx:1457` passes `board.issueAnswer` and `board.issueError` to `StoriesTab`, which passes them to `discoveryGroups` (`StoriesTab.tsx:178`). The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Union, not replacement.** `toggleRows` alone cannot be the closed set, because it is stale by construction (read on demand); `closedRows` alone cannot be, because the toggle exists to widen it. The union is the only reading that holds both. `closedRows` wins on a duplicate number because it is the fresher read.
- **The reason is a domain property.** Deciding it in `StoriesTab.tsx` makes it testable only by rendering. Put the rule in the domain and assert each case in a unit test.
- **`issueError` rides `/api/board`, not the fleet poll.** One request then answers the lanes and their reason. Absent means an older server and reads as no failure text, never as "no failure".
- **`#1670 M3` is dropped.** `installIssueIndex` already sets `entry.issueConnector` (`fleet.ts:2854`), and `ticketLaneData` reads `categoryStated` from it. Do not touch it. The other findings of #1670, #1684 and #1780 are out of scope.
- **Absent is not false.** A missing `issueAnswer` is "no answer known", which gives `TICKETS_NOT_READ_REASON`. It never means `failed` or `unsupported`.
- **Open questions in the plan:** `[question-closed-fresher]` — confirm against `keptClosedRows`, and compare `closedAt` where both rows hold one; if a `toggleRows` row proves newer, stop and report instead of choosing silently. `[question-failed-with-kept]` — show kept lanes under the failure line. `[question-wire-field]` — `/api/board`. Record the answers in the PR description.
- **New code is arrow functions.** TSDoc states behaviour (what it returns, how it fails), not history. Update the TSDoc of `ticketLanes` and `discoveryGroups`.
- **No hidden UI.** A group that does not show still shows its reason. Never drop the sentence.

### Done when

The plan's `## Done when` list is the specification (it lives in the slice's `<!-- tests: -->` comment). The assertions that exist because a naive implementation would pass without them:

- `ticketLanes`, toggle on: a row only `closedRows` holds is laned (fails before: in no lane). A row only `toggleRows` holds is laned. A number in both keeps the `closedRows` row. This catches a fix that swaps the sets instead of unioning them.
- `discoveryGroups`, answer `failed` with text: the reason is that text (fails before: the unread sentence).
- `discoveryGroups`, answer `unsupported` with three empty lanes: `shows: false`, count null, reason the absence sentence (fails before: `Tickets (0)`, reason null).
- `discoveryGroups`, `plansUnreadable` true: no second reason.
- `packages/board/test`: `discoveryLanes` returns `issueError` beside `issueAnswer`; a `StoriesTab` render shows the failure text for a source mismatch and the absence sentence for `unsupported`.

Write each test and see it fail before you change the code.

Plus: add a changeset (package `@plot-pm/board`, description first, any `bumps:` block last). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. No `.sh` file is touched; if that changes, `scripts/check-shell-lines.sh` refuses growth, so remove shell elsewhere in the same change. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/ticket-lanes.ts`, `packages/domain/src/rules/discovery-groups.ts`, their tests in `packages/domain/test/`, `packages/board/src/server/discovery-lanes.ts`, `packages/board/src/contract/schema.ts`, `packages/board/src/app/components/StoriesTab.tsx`, the `App.tsx` prop wiring, and the matching board tests. Related briefs on main — `discovery-tickets-heading-reason` and `the-discovery-ticket-card-shows-its` — touch nearby Discovery code; check `git log origin/main` on those files before you start and rebase on any overlap.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
