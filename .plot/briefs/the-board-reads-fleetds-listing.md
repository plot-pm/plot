## Implementation brief — the-board-reads-fleetds-listing (slice: The store file and its readers)

- **Plan (canonical):** `docs/plans/2026-12-10-the-board-reads-fleetds-listing.md` on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4103 merged
- **Branch:** `bug/the-board-reads-fleetds-listing` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status on the PR head)

The second slice, `bug/one-open-listing-per-fleetd-pass`, does not depend on this one. It reads this slice's `scanOnce` memo and may land before or after it.

### What to build

In the 2026-12-09 Bitbucket run the board's scan made 166 `pr-list` calls in one hour, and fleetd made 202, 62 of them `--state open`. The cause is that fleetd's carried listing (`state.listing`, `state.listingHeld`, `state.listingAt` in `packages/fleet/src/shared/fleet-scan.ts`, adopted at about lines 1094-1107) lives in fleetd's memory only. A board that does not own the scan (`fleetOwnsScan` false, `packages/board/src/server/fleet.ts` about line 3764) starts with `listingHeld: null`, so its `scanOnce` reads the host again. The shell scan (`plot-scan-walk`, `packages/board/src/server/entry/scan-walk.ts`) takes a listing only from `PLOT_PR_LISTING`; empty, it sweeps `--state open --rich --branch …` and `--state settled --branch …` for every tracked branch, which on Bitbucket is one request per branch and state (`bb_branch_sweep`, `plot-host.sh`).

Give the carried listing a file, with fleetd as its one writer:

- A domain entity, in the style of `entities/issue-index.ts`, encodes and decodes `{v, backend, at, fullReadAt, complete, rows}` with a version constant. The rows are what `scanListingRowsOf` already produces.
- A port in `packages/domain/src/ports/` names the read and the write. An adapter beside `adapters/issue-index/` writes the file `.plot/state/index/scan-listing.json` under the common git dir, by temp file and `rename`. Its home override follows `PLOT_ISSUE_INDEX_HOME` (`ISSUE_INDEX_HOME_ENV` in `issue-index-file.ts`) so no suite touches the operator's file.
- `scanOnce` writes after it adopts a host read, only where its caller passes `record: true`. The board's display scan (`record: false`) never writes.
- Readers take the file before the host: a cold `scanOnce` (`listing === ''`) seeds `listing`, `listingHeld` and `listingAt` from a fresh file and spends no listing call; `plot-scan-walk.mjs` reads it through a bundle when `PLOT_PR_LISTING` is empty, with the `--branch` sweep as the fallback; fleetd's own start reads it, so a restart does not start cold.
- Correct the comment on `listingHeld` in `fleet.ts` (about lines 467-471): both backends set it, and `scanListingWindowFor` reads it.
- Amend CLAUDE.md's paragraph *A second consumer reads its own last whole answer plus a host delta* with the file, its one writer, its bound and its three readers, and say the `.list-arrived` and `.list-complete` markers are now also persisted by fleetd. Then run `./scripts/check-agents-md.sh --write`.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **The file is not the PR index.** CLAUDE.md says the carried listing is fleetd's own and not `.plot/state/index/github.json`. The listing holds a watermark and `.list-complete` that the PR index does not, and it has its own writer. Do not fold it into `pr-index` or read PR-index rows to seed it.
- **The file supplies a listing and never the absence of one.** A reader takes it only where it decodes at the current version, names the reader's backend, reads `complete: true` and its `at` is within the bound. A missing, unparseable or other-version file, another backend, `complete: false` and an old file each mean ask the host, exactly as today. The file adds no claim about a row that is missing.
- **The bound is `2 * LISTING_REFRESH_MS` (120 s; `LISTING_REFRESH_MS` is 60 000 in `fleet-scan.ts:69`).** `at` is the time of the host read and not of the write. The plan's `[question-bound]` asks for a measured write interval over a Bitbucket day; set the constant as stated, and record any measurement in the PR rather than changing the bound unmeasured.
- **One writer, and a test holds it.** `packages/fleet/test/unit/one-scan-listing-writer.test.ts`, in the style of `one-issue-index-writer.test.ts`, fails when a second source file builds the real store with a write. A board-side writer is rejected: it would make the board a second writer. `[question-fleetd-down]` is answered "none".
- **Count both paths first.** `[question-which-calls]`: the 166 calls may come from `scanOnce`'s in-process `readBitbucketListing` and not from the shell sweep. Before you change either reader, count calls on both paths with fleetd stopped over a Bitbucket sandbox or fake host, and record which path took them in the PR. Read the file on both paths regardless.
- **Tracked set.** `[question-tracked-set]`: the Bitbucket listing holds rows for the branches tracked at the read. Recommendation in the plan: the file records the tracked-branch count, and a reader whose own tracked set is not a subset asks the host. Implement that, or say in the PR why not.
- **The open-listing memo is slice 2.** Do not build the re-ask memo here. The file does not carry the `--rich` fields the re-ask needs.

Carried-over rules: absent is not false, and a missing file is never "no PRs". Read an exit code and never the emptiness of stdout. A refused or partial host read writes nothing.

### Done when

The plan's slice `tests:` comment is the specification. Lift these, because a naive implementation passes without them:

- **Zero `pr-list` calls with a fresh file** in a board `scanOnce` over a fake Bitbucket host. Before the change it makes one open call, one all call and one sweep call per tracked branch. This catches a reader that reads the file and still asks the host.
- **Each non-usable file equals the absent case** — older than the bound, another backend, other version, `complete: false`. Call counts must be equal to the absent case. This catches a reader that trusts any file.
- **A refused read writes nothing**, and `record: false` writes nothing. This catches a display scan that becomes a second writer.
- **A torn file decodes as unreadable and a write leaves no temp file.**
- **`plot-scan-walk.mjs` with empty `PLOT_PR_LISTING` and a fresh file makes no `pr-list` call**; with no file it makes today's sweep calls (`test/reconcile`).
- **The Bitbucket arm sets `state.listingHeld` after a read.** This guards the corrected comment.

Plus: the domain package is new-code style, so write arrow functions (`export const f = (…) => …`) and TSDoc that states behaviour without history. Outside the domain, a function you write is an arrow too. The layering rule holds: the entity and port are in the domain, the file access is in the adapter, and no controller spawns. If the reader bundle is new, add its row to `skills/plot/scripts/README.md` (`scripts/check-helper-table.sh`) and register it where bundles are declared. Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`). Add a changeset with the description first and the `bumps:` block last.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: if you touch a `.sh` file, pay for growth in the same change by removing shell elsewhere or by asking the domain through a bundle. It counts commands, so joining statements with `;` or `&&` is not a payment, and the gate has no override. Prefer to touch no `.sh` file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Name no `State:` change.

### Scope guard

This branch owns: `packages/domain/src/entities/` (the new entity), `ports/` (the new port), `adapters/` (the new file adapter), the write and seed in `packages/fleet/src/shared/fleet-scan.ts`, the seed in `packages/board/src/server/entry/scan-walk.ts` and its bundle entry, the `listingHeld` comment in `packages/board/src/server/fleet.ts`, the one-writer test, CLAUDE.md (and the generated `AGENTS.md` mirror), and a changeset.

In flight elsewhere: `bug/one-open-listing-per-fleetd-pass` (slice 2) owns the open-listing memo in `fleet-scan.ts` and the re-ask in `pr-refresh.ts`. Keep your change in `fleet-scan.ts` to the write and the seed, so the two merge without collision. Other plans in sprint `bitbucket-costs-what-it-reads` touch Bitbucket reads; check `/plot-pulse` before you edit `readBitbucketListing`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
