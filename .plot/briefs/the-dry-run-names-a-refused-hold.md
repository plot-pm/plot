## Implementation brief — a-person-dispatch-releases-a-refused-slice (slice: Report)

- **Plan (canonical):** docs/plans/2026-12-02-a-person-dispatch-releases-a-refused-slice.md on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/the-dry-run-names-a-refused-hold` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the declared channel (`Review: pr`)

Slice 2 of 2 (heading `### Report`). It waits on slice `### Release`, `bug/a-person-dispatch-releases-a-refused-slice`, which merged as PR #3843 (`a96cdab39`). Nothing waits on this slice. Issue #3837.

### What to build

A person who runs `plot-dispatch.sh --dry-run` on a plan with a refused slice reads `would hand over <branch> → the registry`, and the supervisor holds that slice on `refused` anyway (#3837). The dry run never asks the record. The tick's `held on refused` line names who refused and when, and gives no way out. Build one shared remedy sentence and print it in both places. The plan is canonical; this is orientation.

Find every site by content, not by line number. Search for `would hand over`, `refusalText`, `held on ${hold}` and `--hand-over`.

1. **The sentence.** Slice 1 merged `RefusedSliceRecord.release`, `releaseRefusedSlice` and `refusalReleaseReport` in `packages/fleet/src/shared/dispatch-command.ts`, and the `--hand-over` mode in `packages/fleet/src/server/entry/dispatch-command.ts`. Put the new sentence beside them and have both callers import it, so the dry run and the tick cannot word it differently. The plan's wording is: `a dispatch of this slice releases it`. Name the command that does the release: `plot-dispatch-command.mjs <slug> --branch <branch>`, which is what `plot-dispatch.sh <slug>` and the board's Dispatch button also run.
2. **The tick.** `refusalText` (`packages/fleet/src/server/entry/registryd-main.ts`, near `KEPT_HOLD_NAMES`) builds the tail of a `refused` line: ` — refused by <session>: <reason> (<at>)`, with only the fields that are set. `reportTick` calls it for `hold === 'refused'` only. Append the release sentence to that line. The line stays one line per branch.
3. **The dry run.** In `plot-dispatch.sh`, the `fan_out` loop's `if [ "$dry_run" = 1 ]` arm prints `would hand over $branch → the registry`. For a branch with a refused line it prints `would hand over <branch>, but the supervisor holds it: refused by <session> at <time> (<reason>); a dispatch of this slice releases it`. The slice still counts: keep `n_dispatched=$((n_dispatched + 1))` and `report_in_flight "$branch"`. A slice with no line prints today's line byte for byte.

### Settled decisions — do not re-derive

- **The dry run asks a bundle, never the file.** `.git/.plot/state/refused-slices.tsv` is read by `refusedSlicesFile(...).refusal(branch)`. A shell `grep` or `cut` over the tsv is a second reader that drifts when the format moves, and it is what `docs/shell-and-domain.md` forbids. Add a read-only mode to `plot-dispatch-command.mjs` beside `--hand-over` (for example `--refusal <branch>`), which prints the dry-run line or nothing. It is called once per dry-run branch, so it is the per-operator-command case: a bundle answers in about 39 ms.
- **The dry run releases nothing and writes nothing.** `--dry-run` is a preview. Do not call `release` or `releaseRefusedSlice` from it, and do not write to the run log. Assert that the line is still in the record after the dry run.
- **A failed or unreadable record prints today's line.** `PortResult` `failed` means *ask nobody, say nothing new*. Do not print a hold from an unreadable record, and do not fail the dry run. Absent is not false: the missing file reads as no hold, and an unreadable one reads as unknown, which prints the old line.
- **The shell pays for itself.** `scripts/check-shell-lines.sh pr` counts commands against the merge base, stores no number and has no override. A new `node ... --refusal` call and its branch cost commands. Pay with a net-zero edit in the same change: remove shell elsewhere in `plot-dispatch.sh`, or let the bundle print the whole `would hand over …` line (hold or no hold) so the shell's `echo` goes away. Joining statements with `;` or `&&`, or folding `fi`/`done` onto a line, is not a payment. Measure with `./scripts/check-shell-lines.sh --per-file` before and after.
- **Out of scope, rejected in the plan.** Auto-expiry of the hold (`[question-auto-expiry]`, recommended no: it reopens the 250-hand-over loop of 2026-10-03). A release on an unattended dispatch (`[question-unattended-dispatch]`, recommended no). fleetd's auto-dispatch never releases. Do not touch `release`, `releaseRefusedSlice` or the queue's `refused` reading in `rules/queue.ts`.
- **The tick's slug is not in `HeldSlice`.** `HeldSlice` (`packages/domain/src/rules/queue.ts`) carries `branch`, `hold`, `waitsOn`, `waitHeld`, `assignedTo` and `refusal?`, and no plan slug, and the release command needs one. Check what `reportTick`'s `TickReport` knows about the plan. If it carries the slug, print it. If it does not, derive it where the report is built, or print the command with the branch and let the sentence name `plot-dispatch-command.mjs <plan-slug> --branch <branch>` with the literal placeholder. Report which one you took in the PR body. Do not widen `HeldSlice` without checking that the corpus and the other `held` consumers still compile.
- **Existing tests pin today's text.** `packages/fleet/test/unit/registryd-main.test.ts` asserts `'    bug/x — refused by sess-1: the desk reset was refused (2026-10-18T10:00:00.000Z)\n'`, `'held on refused (2):\n    bug/old\n    bug/oldest\n'` and `'    bug/b — refused by s: r\n'`. These change on purpose where a refusal exists. The `bug/old` and `bug/oldest` case holds a line with no recorded detail: decide whether the sentence still prints for a hold with no detail (it should, because the hold is real) and update the assertion, saying so in the PR body.
- **Carried rules:** read the exit code, not the emptiness of output. The index and the record never say no: an absent line is *not held per this read*, not *proof of ready*. A function you write is an arrow. A TSDoc block is factual API documentation, with no history in it.

### Done when

The plan's `### Report` test list is the specification: a dry run of a refused slice prints the hold and the release sentence and still counts the slice; the tick line for a refused slice ends with the release sentence; a slice with no line prints today's output. Each case must fail on `origin/main` and pass after. Three additions exist because a naive implementation passes without them:

1. **The dry run leaves the record unchanged.** Run the dry run, then read the tsv: the line is still there and byte-identical. Catches an implementation that reuses `releaseRefusedSlice` for convenience.
2. **The count still includes the held slice.** Assert the dry run's total (`n_dispatched` line or the summary it prints) equals the count with no refusal. Catches an implementation that `continue`s before the increment.
3. **A branch with no line prints exactly today's line.** Assert the byte-equal `would hand over <branch> → the registry`. Catches a rewrite of the line for every branch.

Test home: `test/reconcile/dispatch.test.mjs` for the dry run (use its sandbox helpers and `guardBin`; run no real `gh`), and `packages/fleet/test/unit/registryd-main.test.ts` plus a unit test for the sentence in `packages/fleet/test/unit/dispatch-releases-refusal.test.ts`'s neighbour for the shared function. Add a bundle test for the new `plot-dispatch-command.mjs` mode.

Plus the repo gates: `scripts/check-shell-lines.sh pr`, `./scripts/check-bash32-syntax.sh`, `./scripts/check-helper-table.sh` if you add a script (do not add one; extend the bundle), `./scripts/check-changeset-packages.sh`, and a changeset (package `'plot': patch`, description first, `plan:` and `bumps:` block last; bumps `plot-dispatch: patch`). Update `skills/plot-dispatch/SKILL.md` where it describes `--dry-run` and the held branch. Do not commit generated bundles; `main` builds them (`scripts/check-no-bundle-diff.sh`).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the dry-run arm of `skills/plot/scripts/plot-dispatch.sh`, `packages/fleet/src/shared/dispatch-command.ts`, `packages/fleet/src/server/entry/dispatch-command.ts`, `refusalText` and `reportTick` in `packages/fleet/src/server/entry/registryd-main.ts`, their tests, `skills/plot-dispatch/SKILL.md` and one changeset. Board impact: none (no plan-format, template or `docs/plans` change).

Slice 1 (`bug/a-person-dispatch-releases-a-refused-slice`, PR #3843) is merged and owns `release`, `releaseRefusedSlice` and `refusalReleaseReport`; use them, do not edit them. No other branch of this plan is in flight. Check open PRs for `plot-dispatch.sh` and `registryd-main.ts` with `gh pr list` before the first push, since both files are touched often.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
