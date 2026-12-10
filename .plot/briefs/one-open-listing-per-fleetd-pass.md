## Implementation brief — the-board-reads-fleetds-listing (slice: One open listing per fleetd pass)

- **Plan (canonical):** `docs/plans/2026-12-10-the-board-reads-fleetds-listing.md` on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4103 merged
- **Branch:** `bug/one-open-listing-per-fleetd-pass` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review` is on; `plot/review` is written on the head)

Slice 1 (`bug/the-board-reads-fleetds-listing`, #4115) is merged. This slice does not read its file: it reads the in-process open rows that `scanOnce` asks, so it stands on `main` as it is.

### What to build

In one fleetd pass, two loops ask the host for the same thing. `scanOnce` (`packages/fleet/src/shared/fleet-scan.ts`) asks `pr-list --state open --rich` in `readGithubListing` (`askPrListing` at about :606) and in `readBitbucketListing` (about :671 for a full read and :677 for a delta). Then the PR pass's pending, review and mergeability re-ask (`packages/fleet/src/shared/pr-refresh.ts`, about :1648-1651) asks `host.prListing({ state: 'open', rich: true })` again. Measured 2026-12-09 on Bitbucket: fleetd made 202 `pr-list` calls in one hour, 62 of them `--state open`.

Build a memo of the open rows `scanOnce` asked, with the time of the read, held in the fleetd process only. The re-ask takes the memo where it is no older than the PR pass's own beat, and asks the host only for the numbers the memo does not answer. Both readers keep their own caller-visible behaviour; only the number of `--state open --rich` calls per pass falls from two to one.

### Settled decisions — do not re-derive

- **`[decision-one-open-listing]` The memo lives in memory, never in the file.** The carried listing (`scanListingRowsOf`) drops the `--rich` fields (checks, mergeable, review), and the re-ask needs them. Persisting the raw rows would put a second, richer shape into `scan-listing.json` and widen slice 1's one-writer contract. Keep the raw `listing.rows` the host returned, before `scanListingRowsOf` strips them.
- **The memo is no older than the beat, or the host is asked.** A stale memo asks the host as today. Do not add a TTL of your own; use the beat the PR pass already holds.
- **A refused or partial open listing is no memo.** `askPrListing` returns `verdict: 'failed'` with empty rows there; the memo must not hold an empty answer as "no open PRs". The re-ask keeps its current handling of `reasked.answer !== 'answered'`: stored `pending` rows stay as they were. The index never says no.
- **A number the memo does not hold is asked by number, not assumed absent.** An open PR opened after the scan's read is missing from the memo, and "missing" is not "closed".
- **The mergeability-owed numbers still ride the one call.** `mergeabilityAskNumbers` and `owed` must read the same memo rows. Do not add a second listing for them.
- **Check `boundShas` before reusing rows.** The re-ask sets `reaskQuery.boundShas` (`boundShasFor`) so asked rows with a carried colour rank first and are read again rather than carried. The scan's open call sets none. Where a memo row's checks could be a carried value and not a fresh read, the re-ask must still ask the host for it. Write the test that shows which case holds before you rely on the memo for a `pending` number. If the scan's rows cannot stand in for the bound read, the memo serves only the rows whose `--rich` fields the scan read fresh, and the slice says so in its PR.
- **Bitbucket delta and GitHub read differ in shape.** `readGithubListing` asks open then `all`; `readBitbucketListing` asks open then a windowed `all`. The memo is set at the open call in both, after a successful answer only, and only where the caller has a pass to serve (not the board's `record: false` display scan, which runs in another process and shares no memory).
- **The plan's open questions are not this slice's.** `[question-which-calls]`, `[question-tracked-set]`, `[question-bound]` and `[question-fleetd-down]` belong to slice 1. Do not touch `scan-listing.json`.

### Done when

The plan's slice 2 `tests:` comment is the specification, all in `packages/fleet/test/unit`, each failing before the change:

- One fleetd pass with a pending OPEN row in the store and a delta due makes one `pr-list --state open --rich` call over a fake host. Before the change it makes two. This is the test that proves the saving; assert the call count on the fake host, not a log line.
- A memo older than the beat makes the re-ask ask the host. It catches a memo with no age check.
- A number the memo does not hold is asked by number. It catches "absent from the memo means closed".
- A refused or partial open listing leaves the re-ask asking the host. It catches a memo that holds an empty answer.
- The re-ask's mergeability-owed numbers still ride the one call. It catches a second listing for `owed`.

Plus: add a changeset (description first, `bumps:` block last; `plot` or `@plot-pm/board` as package; no hand-edited versions). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bite; if that changes, pay for growth in the same change. New functions are arrows. TSDoc states what an export does and does not narrate history. Commit no generated bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/fleet/src/shared/fleet-scan.ts`, `packages/fleet/src/shared/pr-refresh.ts`, a new memo module beside them if one is needed, and tests under `packages/fleet/test/unit/`. It does not edit `packages/board/**`, `packages/domain/src/ports/`, the scan-listing store file or its adapter, or the CLAUDE.md paragraph that slice 1 amended. If the memo needs a domain rule (for example "is this memo usable for this number"), put it in `packages/domain/src/rules/` as an arrow with a unit test, per the layering rule.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
