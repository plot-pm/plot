## Implementation brief — the-write-probe-runs-clean-and-backs-off (slice: Backoff)

- **Plan (canonical):** docs/plans/2026-12-03-the-write-probe-runs-clean-and-backs-off.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/fleetd-backs-off-a-refused-write-probe` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (Review: pr)

This slice comes second. Slice `Clean environment` (`bug/the-write-probe-runs-with-the-loop-environment`, PR #3861) merged first and changed `write-probe-shell.ts` and `worker-loop.ts`; this slice touches neither. Nothing waits on this slice.

### What to build

After a `no`, `probeBeforeStarting` (`packages/fleet/src/server/entry/registryd-main.ts`, line 2026 on `origin/main` at `885a31f8c`) probes again on every tick that has a `worker-start` write, because it remembers nothing. At a 60 s tick that is about 1440 `claude -p` runs a day, each up to 120 s (`DEFAULT_PROBE_TIMEOUT_MS`), and every start stays refused. Build the memory.

- **A domain rule `writeProbeReusable`** in `packages/domain/src/rules/write-probe.ts`, an arrow function over readings, in the shape of `idleMergeReusable` (`rules/slice-idle.ts:227`). Input: the held record (`reading`, content hash, `at`, backoff step), the file's current hash, `now`. Output: reuse or ask. A `yes` is reused while the hash is unchanged, at any age. A `no` or `unanswerable` is reused while `now - at` is below the backoff and the hash is unchanged. The backoff starts at 5 minutes, doubles on each repeated non-`yes` answer, and stops at 6 hours. A changed hash ends the backoff at once and starts it again at 5 minutes. A `held.at` ahead of `now` is not reused, as in `idleMergeReusable`.
- **A second small rule for the next backoff and the next-probe time**, so the warning can name it. Keep both pure and export the constants (`WRITE_PROBE_BACKOFF_START_MS`, `WRITE_PROBE_BACKOFF_MAX_MS`).
- **The memo in fleetd's memory**, per prompt file, in `registryd-main.ts`. `probeBeforeStarting` reads each prompt file's hash, asks `writeProbeReusable`, and calls `probe.check` only for the files that are not reusable. A fleetd restart probes once more; no file is written.
- **The warning names the next probe.** The refusal line on the supervisor log keeps its existing text from `writeProbeRefusal` and adds when the next probe runs and that editing the prompt file probes at once. A reused `no` refuses again and repeats the warning with the time left, not a new probe.

The plan is canonical; this brief orients.

### Settled decisions — do not re-derive them

- **Reuse is per prompt file, and the port's answer is aggregated.** `WriteProbe.check(command, prompts)` returns ONE result for all files (`no` wins, then the first non-`yes`). A memo needs one answer per file, so call `check` with one prompt at a time for the files that need a probe. Do not change the port's return type for this; the aggregation stays for its other caller.
- **A `no` is reused and refuses; an `unanswerable` is reused and proceeds.** `writeProbeAnswer` keeps its meaning: only `no` refuses, and `unanswerable` proceeds as `yes` does. The backoff for `unanswerable` saves harness runs only; it must not turn a start that proceeds today into a refusal. A test pins this.
- **A refused charter (`{ refused }`) is not memoised.** It has no file and no hash; it reaches `probe.check` as today.
- **The hash is of the file's content, not its mtime.** An edit that restores the old text restores the old answer; a `touch` does not re-probe. Read the file in the entry (fleetd), not in the domain rule: the rule takes the hash as a string. A file that cannot be read has no hash and is not reused.
- **Include the `Worker command` in the memo key** (decision left open by the plan, settled here): the answer holds for one command and one prompt file. An edit to the `Worker command` key changes what the probe runs, and a `no` held for the old command must not refuse the new one. Cost: one more string in the key.
- **Bound 6 hours** (`[question-backoff-bound]`, recommended answer: yes): at most about 10 harness runs a day for a persistent refusal; a person who fixes permissions edits the prompt file or restarts fleetd, and both probe at once. If the plan's question is still open when you reach it, implement the recommendation and report the choice in the PR body.
- **Absent is not false.** An unconfigured or `none` `Worker command` is not probed (`writeProbeNeeded`) and is not memoised. A tick with no `worker-start` write returns before reading the command, as today; keep that order so an idle tick spends nothing.
- **Do not change** `probeRunReading`, `writeProbeAnswer`, `flagMissingFromPrint`, `writeProbeNeeded` or the print-block check.
- **Layering.** The rule lives in the domain: arrow functions, TSDoc that states facts only, no imports beyond zod. The memo and the file read live in the entry. The domain takes readings as values; do not pass a port into the rule.

### Done when

The plan's slice tests are the specification. Tests that fail before the change:

1. Domain: a `yes` is reused until the hash changes. Catches a memo keyed on age only.
2. Domain: a `no` is reused inside the backoff and not after it. Catches a `no` held forever, which would stop a fleet whose permissions a person fixed.
3. Domain: the backoff doubles on each repeated non-`yes` answer and stops at the bound. Catches an unbounded doubling that outlives a day.
4. Domain: a changed hash ends the backoff at once and the next backoff starts at 5 minutes. Catches an edit that waits out the old backoff.
5. Fleetd: two ticks with a start after a `no` run one probe, and the second tick still refuses. Catches a memo that skips the probe and also skips the refusal.
6. Fleetd: two ticks after an `unanswerable` run one probe and both proceed. Catches a backoff that turns `proceed` into `refuse`.
7. Fleetd: an edited prompt file between two ticks runs a second probe; so does a changed `Worker command`.
8. The warning line names the next probe time and that editing the prompt file probes at once.

Plus: add a changeset with the description first and the `bumps:` block last (package `plot`; no hand-edited versions; an optional `plan:` line goes inside the block, after the description). Run `nvm use` (Node 26) and `pnpm install` first. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bite; if it does, growth is paid for in the same change by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override. Commit no generated board bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), never `gh pr create`; it records `→ #<number>` in the plan. Never edit the plan on your branch. Push the first real commit as soon as it exists, and push again after any rebase.

### Scope guard

This branch owns `packages/domain/src/rules/write-probe.ts` and its tests, and `probeBeforeStarting` with the memo in `packages/fleet/src/server/entry/registryd-main.ts` and its tests. It does not own `packages/domain/src/adapters/write-probe/`, `worker-loop.ts` or `promptEnvOf`; those landed in #3861. `registryd-main.ts` is a large shared file: change `probeBeforeStarting` and its call site near line 4074 only. No other branch of this plan is in flight. If you find something the plan did not anticipate, report it rather than improvising outside scope.
