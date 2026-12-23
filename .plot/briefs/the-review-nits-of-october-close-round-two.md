## Implementation brief — the-review-nits-of-october-close-round-two

- **Plan (canonical):** docs/plans/2026-12-12-the-review-nits-of-october-close-round-two.md on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4199 merged
- **Branch:** `bug/the-review-nits-of-october-close-round-two` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr`; the plan's review channel applies, and the review app writes `plot/review`.

One slice, no `waits:` line, nothing above or below it.

### What to build

Seventeen small findings from six October review tickets (#2862, #2801, #2756, #2733, #2690, #2650) still hold on `origin/main` (verified at `2dc31b792` on 2026-12-12; no commit touched the nine files between that and the brief's base). Each fix is small and independent. The plan is canonical; this brief lists the decisions and the traps.

1. **`plot-host.sh`, one miss-phrase list.** `miss_or_unknown` (~:669) and `is_lookup_miss` (~:2321) each carry the regex `no (pull request|pullrequest)s? (found|match)|could not find.*pull request`; the second adds `|not found`. Define the two strict phrases once. `is_lookup_miss` adds the bare `not found` alternative itself. Both functions keep their answers. `miss_or_unknown` prints `plot-host: $1` to stderr only where `$1` is not empty (today the else branch runs `echo "${1:+plot-host: $1}" >&2`, which prints an empty line).
2. **`plot-dispatch.sh:754`, no leaking `export`.** Drop `export PLOT_SPAWN_CONTRACT=...` and make it an unconditional environment prefix on the `exec nohup` command (~:756-758), beside `PLOT_UNATTENDED`. Keep the comment at ~:748-753 and state that this prefix is unconditional (a conditional prefix is not an assignment).
3. **`spawn-contract-gate.test.mjs`.** Derive the module list (:27-30) from `gate.ts`: parse its `rules/` imports and keep the modules that export an `*_ENV` constant (the rule the comment at :24-26 states). Delete the `assert.ok(true)` test (~:152-157).
4. **`HostTally` doc, `packages/fleet/src/server/entry/registryd-main.ts:596-607`.** Say the tally covers the host calls the two worlds and the nothing-done step's `prOpen` port make in the fleetd process. Say the host calls of `plot-dispatch.sh --release` (`pr-state`, `pr-merged`) run in its child process and reach no tally. Do not add counting.
5. **`plot-reject/SKILL.md`.** :122 reads "Exit 1 is a refusal: the script prints the refused rule and writes nothing to the plan". Leave one blank line after `### 7. Summary` (:166-167 holds two). State the exit-1 wording once.
6. **`challenge-the-plan/SKILL.md` Phase 7b.** (a) Drop "unchanged" from the panel step (~:353). (b) The moved-branch test compares `REMOTE_NOW` to `HEAD`: refuse where they differ and `HEAD` does not contain `REMOTE_NOW`. (c) A rejected push reports `plan-pr-push-rejected: the round is committed in <worktree path>; origin/$BRANCH moved after the fetch`, not `plan-pr-branch-moved` with "uncommitted". (d) Name `bookOnPlanPr` and cite no `needs-design.ts` line numbers (~:557, :581).
7. **Test comments.** `state-gate.test.mjs:494` says the test holds the unowned-action escape for a `/plot-reject` write done by hand, and its reason string matches. `main-checkout-writers.test.mjs`: drop the bare `/\bmv\b/` fallback (~:118; a line with no scratch path is not an offender), say "Four places" at ~:150, and fix the scratch-writer description at ~:84-93 (the writer is named).

### Settled decisions — do not re-derive

- **The shell line count must not grow.** `scripts/check-shell-lines.sh pr` counts commands and refuses a net increase; it has no override and stores no number. Joining statements with `;`/`&&` or folding `fi`/`done` is not a payment. Where the shared definition adds a command, remove an equal number in the same files, e.g. let `is_lookup_miss` call the strict match instead of a second `grep`. The `PLOT_SPAWN_CONTRACT` move costs zero commands (assignment becomes an inline prefix). Run the gate before the commit.
- **The tally is not extended.** Counting `--release`'s two host calls would need the script to report them to the process, and no decision reads the tally. Fix the doc only (plan question `question-tally-count`, recommendation: no).
- **Keep the by-hand escape test in `state-gate.test.mjs`.** The gate's behaviour on a hand-made receipt is its subject; only the comment and reason change (`question-state-gate-reason`).
- **`plot-host.sh:2300-2320` keeps its measurement** of the `command not found` case. Do not fold the bare `not found` into the strict list: that would make `command not found` a lookup miss.
- **The `plot-state-receipt.sh` long-comment finding of #2801 is dropped** (the two long lines are `echo` messages). Do not touch that file.
- **Findings outside this list stay open on their tickets.** Do not close tickets; a person decides on delivery.
- Carried rules: absent is not false; read the exit code, not whether stdout is empty. Any function you write or rewrite is an arrow function (CLAUDE.md, The Domain Package).

### Done when

The plan's `## Done when`/tests note is the specification. Tests that fail before the change, and what each catches:

- `test/reconcile/host.test.mjs`: `miss_or_unknown` with an empty message writes nothing to stderr and answers `unknown` (before: one empty line). Both functions classify one phrase list alike, including a case-changed and a localised-miss message (catches the lists drifting again).
- A dispatch test: after a brief spawn, `PLOT_SPAWN_CONTRACT` is unset in the dispatch process (before: set). Catches a re-introduced `export`.
- `spawn-contract-gate.test.mjs`: a module that exports an `*_ENV` constant and that `gate.ts` imports joins the list with no edit to the test (before: the list is fixed).
- A test that reads `challenge-the-plan/SKILL.md` and asserts Phase 7b compares `REMOTE_NOW` against `HEAD`, names the `plan-pr-push-rejected` message, and cites no `needs-design.ts` line number (before: fails on all three).

Plus: a patch changeset for `plot` (description first, `bumps:` block last, a `plan:` line inside the block; run `./scripts/check-changeset-packages.sh`). Do not commit the generated bundles (`scripts/check-no-bundle-diff.sh`). Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches `.sh` files: run `scripts/check-shell-lines.sh pr` and pay for any growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot/scripts/plot-host.sh`, `skills/plot/scripts/plot-dispatch.sh`, `test/reconcile/spawn-contract-gate.test.mjs`, `test/reconcile/main-checkout-writers.test.mjs`, `test/reconcile/state-gate.test.mjs`, `test/reconcile/host.test.mjs` (and the dispatch test), `packages/fleet/src/server/entry/registryd-main.ts` (doc comment only), `skills/plot-reject/SKILL.md`, `skills/challenge-the-plan/SKILL.md`, one changeset. That is nine files plus the changeset, under the 15-file bound. Other plans in the sprint `plot-runs-what-is-installed` (e.g. `the-helper-tests-start-no-real-process`) may touch `test/reconcile/`; check `git fetch` and rebase before the final push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
