## Implementation brief — a-continuation-counts-one-run

- **Plan (canonical):** [docs/plans/2026-12-05-a-continuation-counts-one-run.md](../../docs/plans/2026-12-05-a-continuation-counts-one-run.md) on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-continuation-counts-one-run` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR

One slice, no slice above or below it, no `waits:` line.

### What to build

Issue #2512 (MEDIUM finding on #2511). A continuation on a desk with no manifest writes a new manifest with `sliceRuns: 1` (`packages/fleet/src/shared/continuation.ts:1139-1150`). The started `Worker command` is the loop, and the loop calls `raiseSliceRuns` (`packages/fleet/src/server/entry/worker-loop.ts:580`, called at `:1784` in `runPrompt`) before every run. One run therefore takes the manifest from 1 to 2. With the default `Slice max runs` of 12, a write-path desk gets 11 runs.

The fix: the write path writes no seed.

1. In `packages/fleet/src/shared/manifest-stamp.ts`, make `DeskManifestFields.sliceRuns` optional (`:426`). In `writeDeskManifest` (`:475`), write the `sliceRuns` record only where the field is given. An absent field reads as 0 through `sliceRunsOf` (`worker-loop.ts:563`) and `sliceRunsFromManifest` (`continuation.ts:668`).
2. In `continuation.ts:1139-1150`, drop `sliceRuns: 1`.
3. Replace the comment at `continuation.ts:1144-1147` and the TSDoc at `manifest-stamp.ts:414-425` with the current rule: the loop counts every run it starts, so a write leaves the count absent. Comments state interface, not history.
4. Update the tests that pin the seed. `packages/fleet/test/unit/continuation.test.ts:720` asserts `sliceRuns: 1` in the written fields. `packages/board/test/unit/continue-route.test.ts:1805-1850` (`a write-path continuation seeds sliceRuns, counted by the next continue — #2475`) pins the seed, and its `Worker command` is `true`, which never raises the count. Rewrite them to the new rule.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Fix the write path; do not add a count to the loop.** The alternative is to leave the seed and make the loop skip its first raise on a continuation. That puts a second rule into `raiseSliceRuns`, which also serves the stamp path and the plain dispatch. The stamp path already reads N and ends at N+1 after one run, and it is correct.

**No count for a non-loop `Worker command` (Open Question `question-non-loop-command`, recommended: no).** A command that is not the loop never raises the count on either path, so both paths agree at 0. `Slice max runs` is the loop's budget. Do not add a count to `continueOnDesk` for such a command.

**Absent is not false.** Absent `sliceRuns` reads as 0 by contract in both readers. Do not change either reader. Do not write `sliceRuns: 0` as a replacement seed: the plan says the field is absent, and the board and domain read an absent record and a zero record the same way, but a written zero is a second shape to keep in agreement.

**Out of scope.** The two LOW findings on #2512 (the `dollarsOr` doc comment on the wrong declaration, the second export of `DollarsReading`) stay on the issue. Do not touch them. Style: a helper you write or rewrite is an arrow; leave neighbouring `function` declarations as they are.

### Done when

The plan's `## Done when`-equivalent is the slice's `tests:` annotation. Concretely:

- A fleet test where a write-path continuation's spawned command calls `raiseSliceRuns` on the manifest file, and the manifest then reads `sliceRuns.runs === 1`, not 2. This test must fail on unmodified `main`, where the seed makes it 2. Use a spawned command that raises the count the way the loop does, so the board test with `Worker command` `true` no longer stands alone.
- The stamp path from N still reads N+1 after one run. This guards the other side: a naive fix that changes `raiseSliceRuns` would pass the first test and break this one.
- `manifest-stamp` tests accept an absent `sliceRuns`: `writeDeskManifest` without the field writes a manifest with no `sliceRuns` key, and with the field still writes `{ branch, runs }`.
- A write-path desk's next continuation reads the count as 0 (absent) before the loop's first raise, so `runLimitRefusal` does not refuse on a fresh desk.
- Mutate the fix once per new test and watch each fail, per `superpowers:verification-before-completion`.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `pnpm run test:e2e` locally. Add a changeset for `plot` (patch), with the description first and the `bumps:` block last. Add `plan: docs/plans/2026-12-05-a-continuation-counts-one-run.md` inside the block, after the description. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay for. If that changes, remove shell elsewhere in the same change or write the rule in the domain. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/fleet/src/shared/continuation.ts`, `packages/fleet/src/shared/manifest-stamp.ts`, `packages/fleet/test/unit/continuation.test.ts`, `packages/fleet/test/unit/manifest-stamp.test.ts`, `packages/board/test/unit/continue-route.test.ts`, and the changeset. It reads `packages/fleet/src/server/entry/worker-loop.ts` and should not change it. Checked on 2026-12-05 against every remote branch: none diffs `continuation.ts`, `manifest-stamp.ts` or `worker-loop.ts` against `4d6a5861d`, so no collision is known.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
