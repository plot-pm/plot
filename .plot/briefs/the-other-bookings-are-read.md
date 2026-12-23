## Implementation brief — adopt-formal-models (slice: The other bookings are read)

- **Plan (canonical):** `docs/plans/2026-12-19-adopt-formal-models.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4304 merged
- **Branch:** `bug/the-other-bookings-are-read` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

The two slices above it (`bug/the-delivery-checks-the-plan-it-books`, #4324, and `bug/needs-design-decides-on-what-it-books`, #4326) have merged; `plot-host.sh pr-merged` answers `merged` for both at dispatch. The slice below it, `bug/the-skills-claim-excludes`, waits on `docs/the-30-minute-path-is-measured` and shares no file with this one.

### What to build

This slice fixes nothing. It reads, states a rule, and adds a gate. Slices 1 and 2 fixed the two callers of `commitAndPush` where the bug was reproduced (`entry/deliver.ts`, `entry/needs-design.ts`). The same shape can sit in the other callers: a decision taken on the caller's checkout, then a write replayed onto whatever the default branch holds at the cut. The slice finds out which, and makes the question impossible to skip for the next booking command.

Three deliverables, named by the plan's `builds:` line:

1. **The caller table, in the plan's `## Notes`.** One row per call site of `commitAndPush` outside `ladder.ts`. Eight sites in seven files at dispatch (`git grep -n 'commitAndPush(' packages/*/src`): `approve.ts:1619`, `deliver.ts:552` (direct arm) and `deliver.ts:1023` (release arm), `needs-design.ts:482`, `record-pr.ts:200`, `release-finish.ts:469`, `story-status-move.ts:208`, `supersession.ts:421`. Re-run the grep: a ninth site may exist by the time you start. For each row, read the code and answer: what does the caller decide on its checkout before the cut, and does its `reapply` decide again on the text it writes onto? The row ends in one of three verdicts: **holds** (decides on the written text, with the scenario test that shows a stale checkout refusing or keeping), **same shape** (decides on the checkout, replays the write: the ticket that owns the fix), or **no decision** (the write is unconditional by design, and the row says why). Cite `file:line` as `docs/domain/model/cites.tsv` does.
2. **`approve`'s readings beyond the phase** (`[question-approve-readings]`, unverified in the plan). `approve` re-runs its transition on the written text (`approve.ts:662`, `:680`) but takes other readings once from the checkout and keeps them across every retry: who approves, the shape letters, whether the run is unattended (`approve.ts:1252` builds `ApproveReadings`). Read whether a plan edit on the default branch between the checkout read and the cut can make one of those readings wrong for the text it lands on. Answer the question in the table row and in the plan's open question: verified, with the sequence of steps, or not reachable, with the line that closes it.
3. **The rule in `CLAUDE.md` and the gate.** The rule: *a booking decides on the text it writes onto*, stated beside the layering rule (`## The Layering Rule`, `CLAUDE.md:221`), as one short section in the repo's measured style. Then `./scripts/check-agents-md.sh --write`, because `AGENTS.md` is generated from `CLAUDE.md` and CI refuses a differing mirror. The gate is a contract test (`test/reconcile/`, `node:test`, name it for the subject, for example `booking-callers.test.ts`): it lists every caller of `commitAndPush` with the name of its stale-checkout scenario test or the ticket that owns its fix, scans `packages/*/src` for call sites, and fails on a call site the list does not name and on a list entry whose call site no longer exists.

For each row of kind **same shape**, file one GitHub issue in `plot-pm/plot` with the label `ai-generated` (the label exists). The issue states the caller, the line that decides on the checkout, the line that replays the write, and the stale-checkout sequence that breaks it, in the form of `docs/domain/model/README.md` findings 1 and 2. Fix none of them: a fix here is scope creep and the row's ticket number is the deliverable. Per CLAUDE.md, use the host adapter or `gh issue create --label ai-generated`; do not hand-edit the label afterwards.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **The rule holds for every command that books a write onto the default branch** (`[decision-book-on-the-text-written-onto]`), not only the two that were reproduced. Slices 1 and 2 turned their own scenarios (`F1`, `F2`, `F10` of `repro-booking.sh`) into contract tests; this slice does not repeat them. Model target rows: `booking-target`, `booking-target-any-start`, `booking-target-three-runs` pass with the rule (49 652, 488 338 and 3 108 415 states, no violation).
- **The gate is a list plus a scan, not a lint.** A grep cannot tell a caller that decides on the text it writes onto from one that does not: the difference is what the answer flows into, which is the same reason `scripts/check-ancestry-decisions.sh` has callers declare a kind. So the test holds a table the author writes, and the scan only proves the table is complete. Alternative rejected: a regex over `reapply` bodies for a call to the decision function. It passes a caller that calls the function and ignores the answer, and fails one that decides in a helper.
- **A contract test, not a new `scripts/check-*.sh`.** The plan says contract test. It also keeps the gate out of the two places a new `check-*.sh` must be registered (`ci.yml`, and `Local checks` in `CLAUDE.md`, which `test/reconcile/local-checks-coverage-gate.test.ts` enforces). `test/reconcile/*.test.ts` already runs in CI and under `plot-local-checks.mjs`.
- **A ticket stands for a fix not yet made, and the test must say so.** An entry that names a ticket instead of a scenario test must carry the issue number in a form the test reads, and the test fails on an entry with neither. Do not let a free-text "TODO" pass.
- **The `release` arm of `deliver.ts` (`bookRelease`, `:1023`) belongs to this slice's table.** Slice 1 left it alone on purpose and its brief named this slice as the owner.
- **Absent is not false; read the exit code, not the emptiness.** A scan that finds zero call sites is a broken scan (the seven files above exist), and the test fails on it rather than passing.
- **`cutBooking` is not `commitAndPush`.** `entry/state-cut.ts` and the leftover-booking machinery call `cutBooking`, and `noun` in `ladder.ts:481` names writers (`'brief booking'`, `'admission'`, `'verification'`) that the grep above does not show as callers in `packages/*/src`. If one of them pushes by another route, it is outside the plan's wording (the gate lists callers of `commitAndPush`). Report what you find in the PR; do not widen the gate on your own.
- **The model follows the code** (`[decision-model-follows-the-code]`) applies to a slice that changes a modelled protocol. This one changes none. Touch `docs/domain/model/` only if a finding in the table belongs in its README; if you do, `bash docs/domain/model/cite.sh` must pass.

### Done when

The plan's slice line is the specification: the table, the rule, and the gate, with each same-shape caller a ticket. The plan's `<!-- tests: -->` note is the first test: **it fails first. The gate fails on a fixture caller of `commitAndPush` that the list does not name; the real callers pass.** Write that test red before the table exists, then fill the list. Each case below is a test:

- **Fixture caller fails.** The test is given a source tree that holds one `commitAndPush(` call in a file the list does not name. It fails, and the message names the file and line. Catches: a gate that reads the list and never the tree.
- **Real callers pass.** The scan over the repository's `packages/*/src` equals the list: every site named, no extra. Catches: a list that drifted from the code on the day it was written.
- **Stale list entry fails.** A list entry whose site is gone fails. Catches: a gate that only ever grows.
- **Empty scan fails.** A scan of a tree with no `commitAndPush` calls fails with the scan's own message, not a pass. Catches: a wrong glob or a renamed function that turns the gate green.
- **Entry without a scenario or a ticket fails.** Catches: a table of names with nothing behind them.
- **A named scenario test must exist.** An entry that names a test file fails where `test/` has no such file. Catches: a name that points at nothing.
- Lines that mention `commitAndPush` only in a comment or a doc string (`ladder.ts:64`, `:81`, `:173`, `deliver.ts:543`) are not call sites. Catches: a gate reverted on its first run.

Plus: the table in `## Notes` reads against the same eight (or more) call sites as the test's list, and each same-shape row names an open issue. `./scripts/check-agents-md.sh` passes after the `CLAUDE.md` edit. The plan's `## Changelog` holds no line for this slice, so write no changeset unless `./scripts/check-changeset-packages.sh` or `plot-local-checks.mjs` asks for one; if it does, put the description first and the `bumps:` block last, and name the plan on a `plan:` line.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. The new test reads sources and runs no bundle, so it needs no `pnpm build:board`; if you do build, restore every generated path under `skills/plot/scripts/board/` before you push (`scripts/check-no-bundle-diff.sh`).

The shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file under `skills/`. If it does, pay for the growth in the same change.

A function you write is an arrow (`export const f = (…) =>`), in the test and in any helper.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` on this branch's line in the plan. Never run `gh pr create`. The table you add to the plan's `## Notes` is content of this PR and goes in on the slice branch; the `## Slices` line, the `→ #<number>` record and the `State:` line are not yours to edit by hand. Push the first real commit as soon as it exists. Never write `State:` or `Started:` yourself.

### Scope guard

This branch owns:

- `docs/plans/2026-12-19-adopt-formal-models.md`, the `## Notes` section and the status of `[question-approve-readings]` only
- `CLAUDE.md` (one new section beside the layering rule) and the generated `AGENTS.md`
- one new test under `test/reconcile/`, and a fixture under it if the test needs one
- `docs/domain/model/README.md` only if a finding belongs there

It changes no file under `packages/*/src`: a caller that has the bug gets a ticket, not a fix.

In flight at dispatch (`git ls-remote --heads origin 'bug/*' 'docs/*' 'infra/*'`): `bug/bitbucket-prs-of-commit-fields`. It does not name these files; re-check before you open the PR. `CLAUDE.md` is a hot file, so fetch and read it again right before you edit it. The slice below this one, `bug/the-skills-claim-excludes`, edits `skills/plot-implement/SKILL.md` and waits on the 30-minute-path measurement.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
