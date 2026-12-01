## Implementation brief — a-merge-into-main-waits-hours (wave 1: Measurement)

- **Plan (canonical):** `docs/plans/2026-11-30-a-merge-into-main-waits-hours.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3796 merged
- **Branch:** `feature/a-merge-into-main-waits-hours-measure` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

The Implementation slice, `feature/a-merge-into-main-waits-hours-fix`, waits on this one (`<!-- waits: -->`). It replays the fixture this branch writes, so the fixture's shape is the interface between the two slices.

### What to build

A person's merge into `main` waited 5 h 36 min on PR #3708 (clean review and 12 green checks at 20:38 on 2026-11-24, merged 02:14 on 2026-11-25). `plot-ask.mjs merge 3708 <sha>` refused `default-branch-unsettled` on 30 attempts at 3-minute intervals, and fleetd merged #3713, #3715 and #3717 inside the same period. Issue #3724 holds the measurement so far.

This slice changes no product code. It answers one question with data: for each of the 30 refusals, which `settledPast` clause, or which other `default-branch-unsettled` cause, refused the attempt. It writes two artifacts:

1. **A fixture file** of the 2026-11-24/25 window: the commits on `origin/main` (sha, parent order, first-parent changed paths), the settled reading at each instant (`settled.sha`, `state`, `askedAt`), the tip at each attempt, and the refusing clause per attempt. Put it where the fix slice's test in `packages/board/test/` can import it, and name the path in the plan's Notes. Use the shape `settledPast` and `readUnsettled` take (`packages/domain/src/rules/settled-past.ts`, `workflows/unsettled-line.ts`): commits newest first, each with `sha` and `files`.
2. **A measurement table in the plan's `## Notes`**: per attempt, tip, settled sha, commits between them, `syncPathVerdict` of each commit against the path set, and the verdict. Close with the share of refusals each cause explains: (a) no `plotPaths` on the person's ports, (b) fleetd's code merges serialising behind one CI run each, and any third cause the data shows.

Sources: `git log --first-parent --name-only origin/main` over the window; `gh run list --workflow CI --branch main` and `gh run view` for run start, end and cancellation; the comments of #3724; the board and fleetd logs on this machine if they still cover 2026-11-24/25. Read the path set as `plotPathSetOf` builds it at the commit the fix slice will start from, not at the 2026-11-24 commit.

### Decisions the plan settles — do not re-derive them

- **Fewer cancelled runs is dropped.** `8f40afb6f` (2026-11-22) added the `main-push` concurrency group and `df73b7222` (2026-11-23) made a bookkeeping push run only the gates, both before the measurement window. `ci.yml:72-79` records that a newer push cancels the pending run by design. Do not propose batching fleetd's pushes.
- **A wider path set is dropped.** In the window, every deliver, plan, sprint, brief and bundle commit already lies inside the path set. The only commits outside it are PR merge commits, whose first-parent diff is code that `settledPast` must not cover. Confirm this with `syncPathVerdict` per commit — that confirmation is `[question-uncovered-commits]`.
- **Two causes stay open and the jurors split 2 to 2.** (a) `plotPaths` is set only in fleetd's merge arm (`packages/fleet/src/shared/auto-merge.ts`) and `mergeAt` reads it (`packages/domain/src/workflows/merge.ts`, near `:666-672`); `packages/board/src/server/entry/merge-ports.ts` names neither `plotPaths` nor `unsettled`, so `covered` stays false for a person's merge. (b) fleetd merged #3709 (23:52), #3712 (00:16), #3713 (00:34), #3715 (01:00), #3717 (01:19) and #3718 (01:44), 17.5 to 29.5 minutes apart, and each code merge leaves the tip unsettled for one CI run. Your table decides the shares. Do not fold the fix into this branch.
- **Where the data cannot say, write `unrecoverable` with the reason** (log rotated, run expired). Never infer a clause for an attempt that left no evidence; the fix slice's test replays only what the fixture proves.
- **Answers `[question-refusing-clause]`, and gives input to `[question-cap-reach]`.** Count the commits between the settled sha and the tip per attempt, and record every attempt where the count exceeds `ANCESTOR_ASKS_MAX` (5, `rules/default-branch.ts:180`). Round 2 counted 2 to 4 commits between code merges after 23:51 and an excess only in the 21:49 burst. Report the number; do not change the cap.
- **Carried rules.** An absent reading is not a negative one: an unread line is `unread`, never "not covered by bookkeeping". A merge pins to the head it read, so a measurement of a refusal never needs a host call you cannot reproduce — read git and recorded runs.

### Done when

The plan's `## Slices` entry for this branch is the specification: the 30 refusals on #3708 replayed, the refusing clause and the `syncPathVerdict` of each commit in the window recorded, as a fixture the fix slice replays, plus the measurement table in Notes. Beyond that:

- Each of the 30 attempts has a row with a clause or `unrecoverable`. A table with fewer rows fails the slice, because the fix slice's shares come from the count.
- The fixture's commit order is newest first and its first element equals the tip of its attempt, so the fix slice passes it to `settledPast` unchanged. A fixture in the other order passes review and fails the fix slice's replay.
- The Notes table states the shares of (a) and (b) as counts out of 30, and states them even where one share is 0.
- If the data attributes refusals to (b), say so in Notes as the input for `question-person-priority`; the fix slice carries it forward, and no merge order changes here.
- A changeset is required only if the slice changes shipped files; a fixture and a plan edit need none. Run `./scripts/check-changeset-packages.sh` if you add one.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice adds no shell. If you add a `.sh` file anyway, `scripts/check-shell-lines.sh` refuses growth that no removal pays for.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section.

### Scope guard

This branch owns: the fixture file, and the plan's `## Notes` section in `docs/plans/2026-11-30-a-merge-into-main-waits-hours.md`. It does not touch `packages/domain/src/**`, `packages/board/src/**`, `packages/fleet/src/**` or `.github/workflows/ci.yml`. The sibling branch `feature/a-merge-into-main-waits-hours-fix` owns the `merge-ports.ts` change and the replay test and starts only after this one merges. Other plans in the sprint `fleet-runs-safely-alone` may touch `auto-merge.ts` and `merge.ts`; this branch edits neither.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
