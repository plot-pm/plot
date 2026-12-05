## Implementation brief — plot-undeliver-reads-the-config (slice: State and record)

- **Plan (canonical):** docs/plans/2026-12-05-plot-undeliver-reads-the-config.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/an-undelivery-writes-what-it-reports` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** pull request review (`Review: pr`)

This slice sits second in heading order. It waits on `bug/plot-undeliver-reads-the-index-config` (PR #3919) and touches none of its files. The slice below it, `bug/the-deliver-scan-test-sees-the-scan-run`, waits on this one.

### What to build

`reverseDelivery` in `packages/domain/src/rules/plan-record-edit.ts` reports a write it did not make. Two defects, both measured on `origin/main` at `e700e11e3` on 2026-12-05 (#2796, second review):

1. **The state replace matches narrower than the state test.** `isStateBullet` matches `^[ \t]*[-*][ \t]*\**state[:*]` with the `i` flag, so `- State: Delivered` and `- **state:** Delivered` are found as the state bullet. The replace on the next line is `line.replace(/State:\*\*[ \t]*.*$/, …)`, which matches only the bold, capitalised spelling. For the other spellings `stateSeen` is true, the line is pushed unchanged, and the script prints `→ Approved` over a plan that still reads Delivered.
2. **A `Rejected:` line outside `## Status` suppresses the record.** The line `if (/^[ \t]*[-*][ \t]*\*\*Rejected:/i.test(line)) rejectedSeen = true;` runs for every line outside Status. A plan with a `- **Rejected:**` bullet under `## Notes` gets no record written in Status, and the script reports one.

The fix has two edits and no new mechanism:

- Replace the state bullet with the same pattern `isStateBullet` uses, so test and replace cannot disagree. Keep the spelling's prefix (bullet marker, bold markers) where it is cheap; the plan's requirement is that the state word becomes `Approved` for every spelling `isStateBullet` accepts.
- Delete the outside-Status `rejectedSeen` line. Only a `Rejected:` bullet inside `## Status` counts as seen, so the record is inserted after the state bullet whatever else the file holds. A `Rejected:` bullet outside Status stays untouched.

Update the TSDoc of `reverseDelivery` to state the behaviour as it is after the change. Facts only; the reasoning belongs in the commit message.

### Settled decisions — do not re-derive them

- **The fix lives in the domain, not in `plot-undeliver.sh`.** The script writes whatever `reverseDelivery` returns. A shell-side check of the result would be a second implementation of the rule, which the Shell-and-Domain section allows only as a declared duplicate with a corpus test. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay.
- **`replaceStatusRecord` and `flipStatusValue` are not the model.** They stop at an HTML comment and replace the first filled line; `reverseDelivery` replaces every `Rejected:` bullet inside Status. Do not unify them in this slice: a refactor produces a diff with no behaviour change on lines the plan does not name.
- **Absent is not false.** `reverseDelivery` returns `null` where Status holds no state bullet, and the caller reads null as a refusal. Keep that: a changed state pattern must still return `null` for a Status with no state bullet at all.
- **Front-matter handling is out of scope.** #2527's front-matter finding is already fixed (`plan-record-edit.ts` flips the first `status:` and first `phase:` key, quotes kept) and covered by `test/reconcile/undeliver-two-format-scan.test.mjs`. Leave that code alone.
- **Function style.** A function you write is an arrow. Do not convert the neighbours.

### Done when

The plan's tests line for this slice is the specification. In `packages/domain/test/plan-record-edit.test.ts`:

- `"- State: Delivered"` becomes `Approved` (catches the replace that matches only `State:**`).
- `"- **state:** Delivered"` becomes `Approved` (catches case).
- A plan with `- **Rejected:** kept` under `## Notes` and none in Status gets `- **Rejected:** <record>` inside `## Status` directly after the state bullet, and the Notes line stays (catches the outside-Status `rejectedSeen`).
- The existing test at `plan-record-edit.test.ts:241`, *"adds no second Rejected: line where one sits outside the Status section"*, asserts the record is written nowhere. Invert it: it is the test that locks in the defect. Its expectation becomes two `Rejected:` lines, one in each section.
- Each new test fails on `main` before the edit. Run it first and say so in the PR.

Plus: add a changeset (`'plot': patch`, description first, `bumps:` block last, `plan:` line pointing at the plan file). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/plan-record-edit.ts`, `packages/domain/test/plan-record-edit.test.ts` and one changeset file. Nothing else.

In flight: `bug/plot-undeliver-reads-the-index-config` (PR #3919) edits `skills/plot/scripts/plot-undeliver.sh` and `test/reconcile/undeliver-reads-slices.test.mjs`; no overlap. `bug/the-deliver-scan-test-sees-the-scan-run` edits `test/reconcile/deliver-two-format-scan.test.mjs`; no overlap.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
