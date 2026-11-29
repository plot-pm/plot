# A merged slice reads the store first

> The walk reads a settled `MERGED` answer from a durable store before it asks the host, so a board restart or a throttled host never turns a merged slice back into `unknown`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3769
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-11-28, jwloka, plan-PR #3772 merged
- **Started:** 2026-11-28, Jan Wloka, `bug/a-merged-slice-reads-the-store-first`
- **Started:** 2026-11-29, Jan Wloka, `bug/a-stale-slice-reading-names-its-age`
- **Delivered:** 2026-11-29
- **Released:** 2026-11-29, v2.38.0

## Changelog

- A slice whose PR merged reads `merged` after a board restart and while the host is throttled, and the walk asks the host nothing about it. A slice whose reading the walk could not refresh shows the age of its last answer.

<!-- Board impact: the plan card's progress stops falling back while the host is throttled; slice 2 adds the age of a stale reading to the branch row. -->

## Motivation

Issue #3769, observed on 2026-11-28 in a Bitbucket checkout with no fleetd: after a board restart, while `bb` refused requests (800 per hour per machine), the walk read every slice it had to ask about as `unknown`. Two same-repo slices merged long ago and three foreign slices whose `→ owner/repo#N` PR merged were among them. The card's `progress.work` fell from `2 of 4` to `1 of 4` for up to an hour.

What main does:

- The walk reads a PR index `MERGED` row only for a branch with no remote ref that a merge subject or a landed commit proves (`packages/domain/src/workflows/plan-walk-branches.ts:576-577`, the `indexMerged` field at `:113-122`). A merged branch whose remote ref still exists takes the listing's word (`:572-574`), and an unread listing gives it no answer.
- The board's scan passes no `prIndexRows` to `scanOnce` (`packages/board/src/server/fleet.ts:3715-3724`), so on the board `indexMerged` is empty (`packages/fleet/src/shared/fleet-scan.ts:872-873`). fleetd passes it (`packages/fleet/src/server/entry/registryd-main.ts:1178`).
- Foreign answers live in `ForeignPrMemo` (`packages/domain/src/workflows/plan-walk-cache.ts:107-132`), which holds `MERGED` for good but in process memory only (`fleet-scan.ts:894`). A restart empties it, and the walk asks `prState(N, { repo })` again (`plan-walk-branches.ts:457-468`, from #3765).
- `indexSettledMergedHeads` (`packages/domain/src/rules/known-pr.ts:84`) already answers the settled set: a non-draft `MERGED` row and no `OPEN` row on the same name. `writePrStore` in `packages/fleet/src/shared/pr-refresh.ts:1287` is the one writer of the PR index.

## Design

### Approach

- **A settled merge asks nothing.** The walk reads `indexSettledMergedHeads` for every slice branch, with or without a remote ref, before it asks the host or reads the listing. A branch the index settles as merged reads `pr` `MERGED` and puts no host question. The board's scan reads the PR index too, through the same `decodePrIndex` path fleetd uses.
- **Foreign merges persist.** A foreign `MERGED` answer is written to `.plot/state/index/foreign-prs.json`, keyed by host backend, repository and PR number, with the time it was read. The walk reads it before `ForeignPrMemo` and before it asks. Only `MERGED` is stored: an open or unread answer stays in the memo.
- **One writer.** The process that holds the reader lock (fleetd, or the board's `plot-pr-reader.mjs`) writes the foreign store in its PR pass, through one function in `packages/fleet/src/shared/`; the walk reads and never writes. The slice names the function and adds a `one-foreign-pr-writer` test.
- **The index never says no.** A missing, unreadable or other-version store, a missing row and a missing file all mean: ask the host. A store row never answers `none` or `not-merged`.
- **The rule is written down.** The slice adds a paragraph to "A Decision Reads The Index" in `CLAUDE.md` that names this consumer, its terminal-only read and the foreign store's writer, and runs `./scripts/check-agents-md.sh --write`.
- **A stale reading is visible.** A branch whose reading the walk could not refresh keeps its last stored answer, and the card shows `as of <time>` from a domain property. An `unknown` from a throttled host never reopens a wave that a stored answer settled.

### Open Questions

- [ ] `[question-head-sha]` Must a same-repo `MERGED` read also match the head SHA, so a recreated branch name inherits no earlier merge? Recommended: yes where the remote ref exists, the ref's tip must equal the merged row's head; the index rows carry no SHA today, so the slice adds `headSha` to merged rows or reads the merged row only where no newer commit sits on the ref.
- [ ] `[question-store-bound]` How large may the foreign store grow? Recommended: hold only references a live plan names, and drop a row when no live plan names it; a merged PR needs no expiry while a plan still names it.
- [ ] `[question-writer-home]` Should the walk write the foreign store directly, since it already asks the question? Recommended: no, because a board and fleetd both run walks and two writers race; the reader-lock holder writes it.
- [ ] `[question-age-source]` Where does the age of a stale reading come from? Recommended: the store row's read time for a stored answer, and the last pulse's time for a listing answer.

## Slices

### Store first

- `bug/a-merged-slice-reads-the-store-first` — the walk reads a settled `MERGED` index row for every slice branch and a durable foreign store before it asks the host <!-- builds: foreign-prs.json, a durable store of merged foreign PR answers --> <!-- tests: a branch with a remote ref and a settled MERGED row reads merged with no host call; the same branch with an OPEN row beside it asks the host; a foreign slice naming ws/portal PR 31 reads merged from the store after a restart with a throttled host and no host call; a missing, unparseable and other-version store each ask the host; the board's scan passes the PR index rows to the walk; one function writes foreign-prs.json and the walk writes nothing --> → #3773

### Stale age

- `bug/a-stale-slice-reading-names-its-age` — a slice whose reading could not be refreshed shows the age of its last answer, and a throttled `unknown` never reopens a settled wave <!-- waits: bug/a-merged-slice-reads-the-store-first --> <!-- builds: readingAge, a domain property of a branch row --> <!-- tests: a branch read from the store while the host fails carries its read time as readingAge; a fresh answer carries none; a throttled host leaves a wave settled by a stored merge eligible; one browser test shows `as of <time>` on the branch row --> → #3775

## Notes

Created on 2026-11-28 from issue #3769, for the sprint fleet-runs-safely-alone.
