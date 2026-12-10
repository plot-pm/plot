## Implementation brief — fleetd-reuses-a-not-merged-reading

- **Plan (canonical):** docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4101 merged
- **Branch:** `bug/fleetd-reuses-a-not-merged-reading` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code
- **Ordering:** one slice, nothing above or below it, no `waits:` line. The sprint is `bitbucket-costs-what-it-reads`; the plan's `Sprint:` field is set.

### What to build

fleetd's tick clears its merge memo every 60 s (`beginTick` calls `merges.clear()`, `registryd-main.ts:778`). The queue (`queue-reading.ts:447-455`, `world.queuedHasLanded` per claimable, briefed slice) and the supervisor (`:488`, `world.sliceHasMerged` per entry with a branch) therefore ask `pr-merged` again for every branch on every tick. Observed 2026-12-09 on Bitbucket, 19 live plans and 50 branches: 407 `pr-merged` calls against about 310 Bitbucket requests per hour in total. One `pr-merged` call is one request on Bitbucket.

Make `mergeMemoOver` hold a reading across `clear`: a `merged` reading at any age, a `not-merged` or unanswered one for 10 minutes. The idle pass already does this in its own map (`idleMergeReusable`, `IDLE_MERGE_REASK_MS`, `rules/slice-idle.ts:227`, `idleWorldForRepo` at `registryd-main.ts:1490-1510`). The change moves that policy into one domain rule and one constant, and puts the held readings in the memo. An unchanged estate then costs at most one `pr-merged` call per branch per 10 minutes. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **One rule, one constant.** `idleMergeReusable` generalises to `mergeReadingReusable`, `IDLE_MERGE_REASK_MS` to `MERGE_REASK_MS` (10 minutes), and the held type to `MergeHeld`. Put them in `slice-idle.ts` or in a new `rules/merge-reading.ts`, since the idle pass is no longer the only reader. Remove the old names; the idle pass and the memo import the new ones. `merged` is reused at any age because a merged PR cannot revert on the host. A reading dated in the future is not reused (today's behaviour — keep it). `undefined` is not reused.
- **The memo holds readings across `clear`.** `clear` still drops the per-tick promise map and the settled-heads promise, so every tick still reads the PR index first. A new map of `MergeHeld`, keyed by branch, survives `clear`. `ask` answers from it where the rule allows, otherwise asks the host and stores the reading with the clock's time. The memo takes a `now` function, default `Date.now`, so a test drives the clock. Rebuild the held `PortResult` from the stored word: a consumer that derives its own word from a failed call must still read `unanswerable` as silence and never as `not-merged`. A branch the index settles as merged answers `merged` with no call and no hold.
- **The hand-over world stays fresh.** `handOverWorldForRepo` (`registryd-main.ts:1388`) keeps asking `host.prMerged` directly; its TSDoc at `:1360-1368` says why. A reused `not-merged` at the queue can offer a branch whose PR merged in the last 10 minutes to the matcher, and the hand-over check asks the host again and refuses it. The reuse delays a reading and decides nothing destructive. A test holds that pair. Do not route the hand-over world through the memo.
- **The idle pass drops its own map.** Two stacked 10-minute holds would reuse a reading for up to 20 minutes. `idleWorldForRepo` asks the memo and keeps its pruning of branches that lost their desk only where it still holds state. The idle bound stays 10 minutes through the shared constant.
- **No skip of `queuedHasLanded` for a held slice.** #4098 asked for it, and the plan rejects it: the only plan-level hold is a finished phase, which `queue-reading.ts:428` already skips. Every other hold is per slice and derived after the landing answer (`waitHeld` at `rules/queue.ts:1007`; `whyNotReady` tests `landed` first at `:602-603`; `behindUnknownLanding` at `:720` reads every slice's landing answer). Skipping would change the printed reason and the `priorUnknown` marks. Open question `[question-skip-held]` recommends no, until a measurement after this change shows calls still dominate. Do not implement it.
- **Fix the comment above `queuedHasLanded` in `queue-reading.ts` (near `:330`).** It says the question goes only to a slice that `isHandOverReady` would pass. The code asks every claimable, briefed slice that no listing or number lookup answered, across all plans not in a finished phase. State that, and state that the memo bounds the cost.
- **Rules carried over unchanged.** Absent is not false: an unanswered reading is never `not-merged`. Read the exit code, not the emptiness of the output. The index never says `pr: 'none'`. Destructive decisions read the host's `mergedAt` or the index and never a held `not-merged` ("One Answer To Did This Land").

### Consumer audit (open question `[question-supervisor-consumers]`)

The slice lists every consumer of `merges.ask` and confirms none acts destructively on a held `not-merged`. Found on `main` at `a38d1df68`, verify each: `beginTick`'s `prMerged` (`registryd-main.ts:792`, the supervisor world's desk reading, which maps `not-merged` and unanswered to `not-merged` and `unreachable`), the `merges.ask` at `:1112`, the escalation world (`:3522`), the idle-pass lister (`:3544`), and `freshAgentDeskReads` (`:4395`). A consumer that reaps, releases, deletes or flips a phase on a `not-merged` answer must read the host fresh or the index instead, and gets split off the memo. A consumer that only acts on `merged` needs nothing. Record the result of the audit in the PR body.

### Done when

The plan has no `## Done when` list; its `tests:` annotation on the slice is the specification. Each test must fail before the change:

- `packages/domain/test`: `mergeReadingReusable` reuses `merged` at any age, reuses `not-merged` and `unanswerable` below the bound, refuses at the bound, refuses a reading dated ahead of now, refuses `undefined`. Fails before because the export is missing. The boundary case (exactly at the bound) catches an off-by-one that a "below" and an "above" case both pass.
- `packages/fleet/test/unit/registryd-main.test.ts`: a counting host over five consecutive ticks with `clear` between them, for an unchanged estate of three branches, reads `not-merged` and asks `prMerged` once per branch, and asks again once the clock passes the bound. Fails before with 15 calls. A branch read `merged` asks once across the same ticks and a later 24-hour clock. An `unanswerable` reading is reused below the bound and reads as unanswered, never as `not-merged`; this catches an implementation that stores the word and loses the failure. A branch the index settles as merged asks the host zero times.
- `packages/fleet/test/unit/queue-reading.test.ts`: over consecutive ticks sharing one memo, `queuedHasLanded` and `sliceHasMerged` ask the host once per branch per window.
- `packages/fleet/test/unit/registryd-idle.test.ts`: the idle pass over the memo still reuses a `not-merged` reading for the bound and not for twice the bound. This catches the stacked-hold defect, which every other test passes.
- `packages/fleet/test/unit/registryd-wiring.test.ts`: `handOverWorldForRepo` asks the host on every call after the memo holds `not-merged` for the same branch, and answers `merged` where the host now says merged. This is the pair that proves the hand-over path still asks.

Also update `test/slice-idle.test.ts` and `registryd-idle.test.ts` for the renamed exports. Update the TSDoc of `mergeMemoOver`, `mergeReadingReusable` and `idleWorldForRepo`, and the CLAUDE.md paragraph "The tick's merge memo reads the store's settled merged heads before it asks the host": it states the idle pass's own 10-minute reuse and must state that the memo holds the reading. CLAUDE.md is mirrored to `AGENTS.md`; run `./scripts/check-agents-md.sh --write` after the edit.

Plus the repo gates: add a changeset with the description first and the `bumps:` block last, package `plot`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if that changes, pay for added shell lines with removed ones in the same change. The arrow-function rule applies to every function you write: `export const f = (…) => …`, tests included. The domain TSDoc states what the export does, its parameters, its return and its failure, and no history.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Open the PR title from the slice heading, which the opener does.

### Scope guard

This branch owns: `packages/domain/src/rules/slice-idle.ts` (or a new `rules/merge-reading.ts`), `packages/fleet/src/server/entry/registryd-main.ts` (`mergeMemoOver`, `idleWorldForRepo`, the consumer wiring), the comment in `packages/fleet/src/shared/queue-reading.ts`, the tests named above, the CLAUDE.md paragraph with its `AGENTS.md` mirror, and one changeset. It is the only slice of its plan. Another plan in the same sprint may touch `registryd-main.ts`; check `git log origin/main -- packages/fleet/src/server/entry/registryd-main.ts` before the first push and rebase. If you find something the plan did not anticipate, such as a destructive consumer on the memo, report it rather than improvising outside scope.
