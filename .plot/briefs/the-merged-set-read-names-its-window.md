## Implementation brief — the-merged-set-reads-the-fresh-store (slice: The tick line names the merged-set cause)

- **Plan (canonical):** docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4102 merged
- **Branch:** `bug/the-merged-set-read-names-its-window` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code, per the plan's Status

This slice is first in heading order. Slice two (`bug/the-merged-set-reads-the-fresh-store`) and slice three (`bug/a-large-bitbucket-store-narrows-the-merged-set`) wait on it, and they change behaviour. This slice changes none: it only prints.

### What to build

Issue #4099 records the 2026-12-09 Bitbucket run: fleetd made 237 `pr-list --state merged` windowed calls in one hour against about 61 expected, about 4 per tick. The tick line cannot say which cause produced them. Four causes are possible: a delta of 50 or more rows falling through to a plain listing (`registryd-main.ts`, `answer.rows.length === limit`), a store that is missing or `complete: false` forcing a plain listing, an aged listing, and the bash walk paging one request per 50 matches. Print the cause so the next run names it before slice two or three is approved.

The change, and nothing past it:

- **`MergedListing`** (`packages/fleet/src/shared/queue-reading.ts`, near `:247`) gains `path` (`delta`, `aged`, `store`, `plain`), `storeComplete` (`true`, `false`, `none`), `since` (the delta window's stamp, absent where no delta was asked) and `requests` (the host calls this read made). Slice two adds the `store` path; declare the value now so slice two adds no union member, but nothing in this slice produces it.
- **`MergedSetState`** (`packages/domain/src/rules/queue.ts`, near `:189`) carries the same fields to the tick line. `mergedSetOf` (`queue-reading.ts`, near `:615`) copies them.
- **`mergedBranches`** (`packages/fleet/src/server/entry/registryd-main.ts`, near `:1157`) sets them on every return path. `requests` is the difference of `tally.calls` across the read, not a new counter. `storeComplete` is read from the `store` the function already holds (`none` for a missing, unparseable or other-version store).
- **`plain` splits into a reason:** `plain(no-store)`, `plain(incomplete)`, `plain(no-watermark)` and `plain(delta-full)` for a delta answer that reached the row limit and fell through to `full()`. `no-store` covers a store that did not read or has the wrong version; a backend that did not read (`!backend.ok`) is `no-store` as well, since no store was asked.
- **`tickLine`** (`packages/fleet/src/server/entry/registryd.ts`, near `:817`) prints `merged-set=whole(delta) store=complete since=2026-12-09T10:00:00Z req=1`. The `store=`, `since=` and `req=` fields appear on every tick that read a merged set and on no other, the rule the neighbouring queue fields follow (`queue.mergedSet != null`). `since=` is absent where no delta was asked.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The request count is `tally.calls`, not an estimate.** The Bitbucket cost is paging inside one `pr-list` call (`bb_window_listing` reads one page per 50 matches), which `tally.calls` counts as one. `req=` is therefore a lower bound on Bitbucket HTTP requests, and the plan says so on purpose: it names the number of host calls fleetd made, and the plan's open question `[question-which-cause]` reads the path, not a request total. Do not reach into the shell script to count pages; `plot-host.sh` is out of scope and a `.sh` change would owe lines to `check-shell-lines.sh`.

**Print only; no behaviour changes.** The read still asks the same calls in the same order. A delta that reaches the limit still falls through to `full()` in the same tick. A fresh-store shortcut and the `truncated` field belong to slices two and three; adding either here removes the measurement this slice exists to take. If a change in this slice alters which host calls a tick makes, it is wrong.

**The aged path keeps its shape.** `lastWholeAt` and `carriedHeads` are unchanged. A successful aged listing prints `whole(aged)` with `req=1`. An aged listing that failed and fell through to the delta is the one path the plan does not name: it spent two calls, and its answer is the delta's set with carried heads. Name it by the path that bought the answer (`delta`) and let `req=2` carry the cost; do not invent a fifth path word.

**Only a whole read names `path`.** A listing that is `partial` or `unaskable` keeps its existing `partial(<kind>)` and `unaskable(<kind>)` print, and still carries `store=`, `since=` and `req=`. The existing tests at `registryd-tick.test.ts:1193–1246` assert the `merged-set=whole`, `partial(throttled)`, `whole(aged)` and `unaskable(failed)` prefixes. Keep every prefix, so a plain whole listing may print `merged-set=whole(plain(no-store))`, `merged-set=whole(plain-no-store)` or another form that keeps the text `merged-set=whole` and the substring the plan's tests name (`plain(incomplete)`). Choose one form, document it in the TSDoc of `MergedSetState`, and make the plan's test assertions read it.

**The index never says no.** Nothing here reads the store to answer a branch. `storeComplete` is a label on the line and decides nothing.

Rules carried over: absent is not false — a missing store prints `store=none`, never `store=false`. Read answers and exit codes, not emptiness. A field absent from a tick that read no merged set stays absent (`line` does not contain `merged-set=`, `store=` or `req=`); rendering is total and a report assembled by hand may omit the fields, so test loosely (`registryd-tick.test.ts:1257`).

### Done when

The plan's slice `tests:` comment is the specification. Each test below fails before the change:

- `packages/fleet/test/unit/registryd-tick.test.ts`: a delta tick over a complete store prints `merged-set=whole(delta)`, `store=complete`, the stored watermark minus the overlap as `since=`, and `req=1`. This catches a line that prints the path and no cost.
- A store with `complete: false` prints `plain(incomplete)` and `req` equal to the plain call's count. This catches a plain listing that still prints a bare `whole`.
- A missing store prints `plain(no-store)` and `store=none`.
- A delta answer with exactly `limit` rows prints `plain(delta-full)` and `req=2`. This is the cause #4099 suspects; a fix that prints `delta` here hides it.
- An aged tick prints `whole(aged)` with `req=1`.
- A tick that read no merged set prints none of the fields.
- `packages/fleet/test/unit/registryd-main.test.ts`: `mergedBranches` counts one request for a delta and two for a delta that reached the limit. This catches a count read from the wrong place (a counter reset or shared with another loop).

Existing cases must keep passing with no edit to their expected text. `MergedListing` and `MergedSetState` are shared, so run `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` and `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` and fix every exhaustive switch or hand-built literal.

Plus: a changeset for `plot` (patch). `./scripts/check-changeset-packages.sh` accepts only `plot` or `@plot-pm/board`; write the description first and any `bumps:` block last, and no `plan:` line first. No skill text changes, so no skill version bump. The `CLAUDE.md` paragraph *One consumer reads a complete store plus a host delta* does not change in this slice (slice two does it); the TSDoc of `MergedSetState` and `MergedListing` does. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. No `.sh` file is touched, so `scripts/check-shell-lines.sh` needs no payment; if you find you must touch one, growth is paid for in the same change by removing shell elsewhere or by writing the rule in the domain, and the gate counts commands, not lines. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). Write new functions as arrows. TSDoc states what an export does, its parameters, its return and how it fails, and carries no decision history.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the merged-set read's reporting: `packages/fleet/src/shared/queue-reading.ts`, `packages/domain/src/rules/queue.ts`, the `mergedBranches` function in `packages/fleet/src/server/entry/registryd-main.ts`, the merged-set clause of `tickLine` in `packages/fleet/src/server/entry/registryd.ts`, their unit tests and one changeset.

It does not own `mergedSetWindowFor` in `packages/domain/src/rules/known-pr.ts` (slice two), `PrIndex`, `foldPrIndex` and `PR_INDEX_VERSION` in `packages/domain/src/entities/pr-index.ts` and `rules/pr-index.ts` (slice three), `plot-host.sh`, `CLAUDE.md` and `AGENTS.md`. Slices two and three run after this one merges, so no collision is expected; `fleetd-reuses-a-not-merged-reading` (same sprint, `bitbucket-costs-what-it-reads`) touches the idle pass's merge reading in `registryd-main.ts` and `rules/slice-idle.ts` — verify before you push that your hunks in `registryd-main.ts` sit in `mergedBranches` only.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
