## Implementation brief — a-merged-slice-reads-the-store-first (wave 1: Store first)

- **Plan (canonical):** docs/plans/2026-11-28-a-merged-slice-reads-the-store-first.md on main
- **Approved:** 2026-11-28, jwloka, plan-PR #3772 merged
- **Branch:** `bug/a-merged-slice-reads-the-store-first` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** `Review: pr` — the Plot review app reviews the PR; fleetd merges it when checks pass.

`bug/a-stale-slice-reading-names-its-age` (wave 2) waits on this branch: it needs the store reads this slice builds.

### What to build

Issue #3769, observed 2026-11-28 in a Bitbucket checkout with no fleetd: after a board restart, while `bb` refused requests, the walk read every slice it had to ask about as `unknown`. Two same-repo slices and three foreign slices (`→ owner/repo#N`) had merged long ago. The card's `progress.work` fell from `2 of 4` to `1 of 4` for up to an hour.

The slice makes a settled merge cost zero host questions, in three parts:

- **Same-repo:** the walk reads `indexSettledMergedHeads` (`packages/domain/src/rules/known-pr.ts:84`) for every slice branch before it reads the listing or asks the host. Today `plan-walk-branches.ts:576-577` reads the index `MERGED` row only for a branch with NO remote ref that a merge subject or landed commit proves. A merged branch whose ref still exists takes the listing's word (`:572-574`), and an unread listing gives it no answer. Remove that restriction: a branch the index settles as merged reads `pr` `MERGED` with ref or without, and puts no host question.
- **The board passes the index.** `scanOnce` in `packages/board/src/server/fleet.ts:3715-3724` passes no `prIndexRows`, so `indexMerged` is empty on the board (`packages/fleet/src/shared/fleet-scan.ts:872-873`). fleetd passes it (`registryd-main.ts:1178`, `prIndexRows`). Give the board the same reader through the same `decodePrIndex` path, never `jq` or a second decoder.
- **Foreign merges persist.** `ForeignPrMemo` (`plan-walk-cache.ts:107-132`) holds `MERGED` for good but in process memory only, so a restart empties it and the walk asks `prState(N, { repo })` again (`plan-walk-branches.ts:457-468`, from #3765). Add `.plot/state/index/foreign-prs.json`, keyed by host backend, repository and PR number, with the read time. The walk reads it before the memo and before it asks. Only `MERGED` is stored.

Plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **The store answers `MERGED` and never anything else.** A missing, unreadable or other-version store, a missing row and a missing file each mean *ask the host*. A store row never answers `none` or `not-merged`. This is the invariant `CLAUDE.md` › "A Decision Reads The Index" says a future consumer breaks first: a missing row in a `complete: false` store proves no absence. Measured 2026-08-27, an empty result read as *no PRs* refused four fully-merged plans. Test each of the three unreadable shapes separately.
- **An `OPEN` row beside the `MERGED` row asks the host.** `indexSettledMergedHeads` already encodes it (non-draft `MERGED`, no `OPEN` on the same name). Use it as is; do not re-derive "settled" in the walk.
- **The walk never writes the foreign store.** Rejected: the walk writes directly because it already asks the question. A board and fleetd both run walks and two writers race: `rename` makes one write atomic, not the read-fold-write around it. The reader-lock holder (fleetd, or the board's `plot-pr-reader.mjs`) writes it in its PR pass, through ONE function in `packages/fleet/src/shared/`, the way `pr-refresh.ts` is the one caller of `foldPrIndex`. Name the function and add `one-foreign-pr-writer.test.ts`, modelled on `one-issue-index-writer.test.ts`.
- **Foreign store bound (plan's recommended answer to `[question-store-bound]`):** hold only references a live plan names; drop a row when no live plan names it; a merged PR needs no expiry while a plan names it.
- **Head SHA (`[question-head-sha]`, recommended: yes where the ref exists).** A recreated branch name must inherit no earlier merge. The plan says index rows carry no SHA; at `4a39f6c43` that is only partly true: `pr-refresh.ts:1108-1109` sets `row.headSha` on a row whenever the host answered one, so check whether MERGED rows carry it before adding a field. Where a remote ref exists, the ref's tip must equal the merged row's head; where the row has no `headSha`, read it only where no newer commit sits on the ref. If you add a field to merged rows, bump `PR_INDEX_VERSION` (8 today) and say so in the changeset — a wrong-version store reads as *ask the host*, which is the safe direction.
- **Do not persist a verdict.** `fleet.ts` refuses it: *"A persisted verdict would be a cache git cannot reach."* The foreign store holds a bought answer (the host's `MERGED`), and the walk derives `pr` fresh from it.
- **Out of scope:** `readingAge`, the `as of <time>` display, and the throttled-`unknown` wave rule belong to wave 2. Do not add them here.

Carried over from related work: read the exit code, not the emptiness; absent is not false; arrow functions for everything you write (`## The Domain Package`); no new `Wave` where `Slice` is meant; no `spawn`/`execFile` outside `adapters/` (the ratchet counts 19 against `allowed=28`).

### Done when

The plan's `## Done when`/slice `tests:` list is the specification:

- a branch with a remote ref and a settled `MERGED` row reads merged with no host call — catches an implementation that keeps the no-ref restriction at `:576`;
- the same branch with an `OPEN` row beside it asks the host — catches reading `MERGED` without the settled test;
- a foreign slice naming `ws/portal` PR 31 reads merged from the store after a restart, with a throttled host and no host call — the exact #3769 failure; assert the host fake received zero calls, not just the right answer;
- a missing, an unparseable and an other-version store each ask the host — catches treating a bad store as *none*;
- the board's scan passes the PR index rows to the walk — catches fixing only fleetd;
- one function writes `foreign-prs.json` and the walk writes nothing — the `one-foreign-pr-writer` test.

Plus: add a paragraph to "A Decision Reads The Index" in `CLAUDE.md` naming this consumer, its terminal-only read and the foreign store's writer, then run `./scripts/check-agents-md.sh --write`. Add a changeset (description first, `bumps:` block last, `plan:` line inside the block). Do not commit a rebuilt `board-server.mjs`; run `pnpm build:board` only to test.

Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: if you touch a `.sh` file, remove shell elsewhere or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When it exists, append `→ #<number>` to this branch's line in the plan's `## Slices`. Push the first real commit as soon as it exists. Claim the branch by pushing it, as the registry expects.

### Scope guard

This branch owns: `packages/domain/src/workflows/plan-walk-branches.ts`, `plan-walk-cache.ts`, `packages/domain/src/rules/known-pr.ts` (and a new foreign-store rule/entity beside it), `packages/fleet/src/shared/fleet-scan.ts`, `pr-refresh.ts` (the foreign writer's call site), a new `packages/fleet/src/shared/` writer, `packages/board/src/server/fleet.ts` (the `prIndexRows` wiring), their tests, `CLAUDE.md` and its `AGENTS.md` mirror, and a changeset.

In flight: wave 2, `bug/a-stale-slice-reading-names-its-age`, waits on this branch and touches the branch row's display. Leave the branch row and `readingAge` alone. Other briefs on main (`a-merged-slice-leaves-the-queue`, `merged-slices-update-the-comment`) touch merged-slice handling in the queue and comment paths; re-check `git log origin/main -- packages/domain/src/workflows/plan-walk-branches.ts` before you start and rebase on a collision.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
