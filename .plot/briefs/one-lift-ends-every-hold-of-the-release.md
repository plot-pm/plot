## Implementation brief — one-lift-ends-every-hold-of-the-release

- **Plan (canonical):** `docs/plans/2026-12-15-one-lift-ends-every-hold-of-the-release.md` on main
- **Approved:** 2026-12-15, jwloka, plan-PR #4259 merged
- **Branch:** `bug/one-lift-ends-every-hold-of-the-release` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review` is on)

This plan has one slice, so nothing waits on it and it waits on nothing.

### What to build

Issue #4255: `release-hold-lift A` writes a lift for head A only. `liftedOn` (`packages/domain/src/rules/release-hold.ts`) compares PR number and exact head, so when fleetd's automatic record holds the same PR at head B, `releaseWaiting` still answers `by: 'auto'` and every merge into the default branch keeps answering `release-waiting` until a second lift names B. The board shows no head B, so a person cannot find it.

Change the rule so one lift ends every hold of the same release PR that holds when the person lifts. Four parts:

1. **Exported lift rule.** Move `liftedOn` out of its private form. It takes the person record, the PR number, the automatic record's head, `since` and `liftedAt`. It answers true where the record is a `lift` for the same PR and either the lift's head equals the hold's head, or `lift.at >= since` (the lift wins a tie). An unparseable `at` or `since` ends nothing by the time arm and falls back to the exact-head arm.
2. **Two call sites.** `advanceReleaseHold` and `autoReleaseHold` call it with the automatic record's `since` and `liftedAt`.
3. **`liftedAt` on the record.** `ReleaseHoldRecordSchema` (`packages/domain/src/entities/release-hold.ts`) gains an optional `liftedAt` (ISO time). The pass that a lift ends writes `since: null` and `liftedAt: <the lift's at>` on the same head. A later pass that reads a record whose `head` equals the row's head and which carries `liftedAt` writes nothing and answers `holds: false`. A pass on a new head drops `liftedAt`, sets `since` to `now` and holds as before. `RELEASE_HOLD_VERSION` stays 1, and the lift record and `RELEASE_HOLD_PERSON_VERSION` do not change.
4. **CLAUDE.md.** In the release-hold paragraph, the sentence on a lift gains that it also ends fleetd's automatic hold on the PR where that hold started no later than the lift. In "fleetd's own hold of a release", name the same rule beside "no person lift names that head", add `liftedAt` to the field list, and state that the end holds on that head until a new head arrives. Then run `./scripts/check-agents-md.sh --write` so the `AGENTS.md` mirror matches.

### Settled decisions — do not re-derive them

- **A time comparison alone does not work.** On the first pass after a lift, `advanceReleaseHold` writes `since: null`; on the next pass on the same head the hold starts again with `since` at the pass's time (`test/release-hold.test.ts:185-189` shows this for a new head). A rule that compares the lift's `at` with `since` ends the hold for one pass only. That is why `liftedAt` exists, and the test must run four consecutive passes.
- **The OPEN row cannot supply the head's arrival time.** `updatedAt` moves on every PR update. Do not use it.
- **Keep `since: null` on the ended record.** A `since` kept on an ended record adds budget on every pass through `step` and breaks the field's meaning, "`null` where no hold runs". Do not add a second field for this.
- **Naming the second hold in the refusal or answer was rejected.** It keeps the silent state until a second command and leaves the approve-time lift (`releaseHoldLiftAt` in `packages/board/src/server/passkey.ts:422`) ending only the head it took.
- **The rule stays in the domain.** The workflow, the board routes, `plot-ask.mjs` and the approve-time lift need no change. The refusals keep their names: `unattended`, `nothing-held`, `head-not-held`, `unaskable`, `index-behind`. A lift for another PR ends no hold of this one.
- **Older bundles.** A bundle whose strict schema refuses `liftedAt` reads no record and holds nothing, which is the ended hold's answer anyway.
- **Rules carried over:** a missing or unparseable record holds nothing; `PR_INDEX_VERSION` and the index are untouched; the person hold's reading of `releasePersonHold` is unchanged (any lift already ends it).
- **Open questions in the plan** both have recommendations you adopt: accept the one-machine clock reading (`since` and the lift's `at` come from one machine's clock), and the lift wins a tie.

### Done when

The plan's `## Done when`-equivalent is the `<!-- tests: -->` annotation on the slice; it is the specification. The assertions that exist because a naive implementation passes without them:

- Four consecutive `advanceReleaseHold` passes on head B answer `holds: false` on every pass; the first writes `since: null` and `liftedAt` equal to the lift's `at`, the later ones write nothing. This catches the one-pass-only rule.
- `releaseWaiting` over each written record answers `holds: false`. This catches an end that holds in the rule but not in the stored record.
- A row at a new head C read after the lift holds with `since` at that pass's time, no `liftedAt` and the carried `spentMs`. This catches an end that never expires.
- A record whose `since` is after the lift's `at` still holds on B. This catches a rule that ends every hold of the PR.
- A lift for PR Q ends no hold of PR P; a lift at the same instant as `since` ends it; a lift whose head equals the hold's head still ends it and stays ended on the next pass.
- `decodeReleaseHold` reads a record with and without `liftedAt`.
- In `packages/domain/test/release-hold-person.test.ts`: `releaseHoldLiftAt` with a live person hold at A and an automatic record at B writes the lift, `releaseWaiting` over the stored records answers `holds: false` before and after two `advanceReleaseHold` passes, and the unattended caller refuses `unattended` and writes nothing.

Write each test first and watch it fail for the reason named. Every new function you write is an arrow, and TSDoc states behaviour, not history.

Plus: add a changeset (package `'plot'`, description first, `bumps:` block last) and run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/release-hold.ts`, `packages/domain/src/entities/release-hold.ts`, `packages/domain/test/release-hold.test.ts`, `packages/domain/test/release-hold-person.test.ts`, the two release-hold paragraphs of `CLAUDE.md` with the regenerated `AGENTS.md`, and one changeset. No other plan touches the release hold: none was open at plan time. If you find something the plan did not anticipate, report it rather than improvising outside scope.
