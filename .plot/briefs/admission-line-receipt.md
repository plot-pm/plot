## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: Admission receipt gate)

- **Plan (canonical):** `docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/admission-line-receipt` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is the review

This slice waits on `feature/cycle-admits-sprint-tickets` (#4083, merged: `5097b9cba` is on `origin/main`). `feature/fleetd-runs-admission` waits on this slice, so fleetd's admission pass starts only after the gate exists.

### What to build

Today `admit` (`packages/board/src/server/entry/sprint-member.ts`, `admitAt`) writes the line `Added [<slug>] to Should — admitted by the cycle: finding on #<n> of [<item>]` and pushes it. Nothing stops an agent from typing the same line by hand. `check-sprint-members.sh` checks that the cited member exists and that the line agrees with the plan's `Sprint:` field, and a hand-written line that cites a real member passes. `plot-state-gate.sh` reads `State:` lines, the `Spike approved:` record and a plan's `Issue:` line, and no sprint scope-change line. Three changes close this:

1. **`admit` records a receipt** keyed `<sprint path>#admitted <slug>` (value `admitted <slug>`) immediately before its commit, and spends it in the same run — after the push lands, and on every refusal path — so no receipt outlives the `admit` run that wrote it.
2. **The state gate refuses an agent's commit that adds an "admitted by the cycle" line with no matching receipt**, and the refusal names `admit`.
3. **`plot-state-receipt.sh --unowned` refuses to write an admission receipt**, so the named escape cannot forge one.

The mechanism exists already for the plan's `Issue:` line. Copy its shape instead of inventing a second one:

- `packages/domain/src/rules/state-transition.ts`: `ISSUE_FIELD_PREFIX`, `issueReceiptKey`, `issueTransitionOf`, the `receiptOf` branch on `field`, and `stateTransitionsOf`, which concatenates the three transition readers. Add an admission reader beside `issueTransitionOf`, with its own field prefix (`admitted `) and key function (`admittedReceiptKey(path, slug)`), and a branch in `receiptOf`. The reader reads only `kind === 'sprint'` files, compares the admission lines in `HEAD` against the committed text, and yields one transition per line gained, with `after` = `admitted <slug>`.
- `mergeCarries` and `renamedFromOf` handle a merge commit and a rename. Use `mergeCarries` for the admission reader as `issueTransitionOf` does, so a merge that brings an already-admitted line in from another parent is not refused.
- `packages/board/src/server/entry/plan-state.ts:276` calls `recordStateReceipt(repoRoot, issueReceiptKey(...), value)`; `ladder.ts:104` holds the receipt directory helper, and `packages/domain/src/adapters/state-receipts/state-receipts-file.ts` spends one. Read how the Issue receipt is spent before you write the admit spend, and spend on the failure paths too.

### Decisions the plan settles — do not re-derive them

**The receipt is keyed `<sprint path>#admitted <slug>`, never the bare sprint path.** A receipt under the sprint path with the value `admitted <slug>` must not clear the line. Reason: the sprint path is the key a `State:`/sprint-verb receipt uses, and `plot-state-receipt.sh --unowned <sprint path> "admitted foo" reason` writes exactly that today (`plot-state-receipt.sh:293-305` accepts any existing file and any value). The gate therefore reads an admission line only against the `#admitted <slug>` key. This is the test that a naive implementation passes without — keep it.

**`--unowned` is closed by rule, not by a list.** `plot-state-receipt.sh --unowned` refuses a path that contains `#` (it must be an existing file, and no file this repo uses has `#` in its name; a `#` path names a field key) and refuses a value that starts with `admitted `. Both refusals exit non-zero and write no receipt and no `unowned-state-writes.tsv` line. The existing `Spike approved` and `Issue` keys are not reachable through `--unowned` today either, because they need `#` too; do not weaken the existing behaviour for them, and run `test/reconcile/state-gate.test.mjs` to prove it.

**`admit`'s own commit does not pass the hook.** `plot-state-gate.sh` is a hook on an agent's `git commit` (`stateTransitionRefusal`); `commitAndPush` commits inside the controller's process and never reaches it. So the receipt does not clear `admit`'s own commit. It clears only a repair commit of the same line during that run, and it exists so the one process that may write the line is also the one that leaves proof. Do not add a receipt check to `commitAndPush`.

**Why the receipt cannot outlive the run:** a receipt left behind after a refused or crashed `admit` would let an agent commit a hand-written admission line later. Spend in a `finally`, not after the push.

**`check-sprint-members.sh` is unchanged.** It keeps its check of the cited item and claims nothing about the writer. Putting writer provenance there would make a shell gate decide what the state gate decides, and the corpus would then need to hold two copies of the rule.

**A line is "an admission line" by its text, `admitted by the cycle`.** The plan's own scope-change line for a person is `approved by <person>`; that line must keep passing (`approved by jwloka` is a test). Match the phrase the `admit` verb writes, and import the phrase from one constant that both `admit` and the reader use, so the writer and the gate cannot drift.

Carried over unchanged from the related work: absent is not false — a sprint file the gate cannot read gives no transition and not a pass-by-default for a different reason; a missing or unreadable receipt directory refuses, as it does for the `Issue:` line.

### Done when

The plan's tests for this slice are the specification:

- `packages/domain/test/state-transition.test.ts`: a staged sprint file adding an "admitted by the cycle" line with no receipt refuses and names `admit` (fails before: the gate reads `State:` lines only); the same line with a receipt under `<sprint path>#admitted <slug>` passes; a receipt under the sprint path with value `admitted <slug>` does not clear the line; a scope-change line `approved by jwloka` passes.
- `test/reconcile/state-gate.test.mjs`: a `git commit` through the hook that adds a hand-written admission line citing a live member is refused and names `admit`; `plot-state-receipt.sh --unowned "<sprint path>#admitted foo" admitted reason` exits non-zero and writes no receipt; `plot-state-receipt.sh --unowned <sprint path> "admitted foo" reason` exits non-zero and writes no receipt.
- `packages/board/test/unit/sprint-member.test.ts`: after a landed `admit` and after a refused `admit`, no admission receipt is left.

What each catches that a naive build passes without: the wrong-key test catches a gate that reads the bare sprint path; the hand-written-line test catches a gate unit test that never goes through the hook; the no-receipt-left test on a refused `admit` catches a spend placed after the push.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. A changeset is needed (`plot` and/or `@plot-pm/board`, description first, `bumps:` block last; `plot-state-gate.sh` and `plot-state-receipt.sh` live in the `plot` skill). Do not commit generated bundles under `skills/plot/scripts/board/` (`check-no-bundle-diff.sh`).

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-state-receipt.sh`: the two `--unowned` refusals add shell lines. Pay for them in the same change by removing shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` is not a payment. The gate stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` on this slice's line in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Rules in `.claude`/CLAUDE.md: a new function is an arrow function.

### Scope guard

This branch owns: `packages/domain/src/rules/state-transition.ts` and its test, `skills/plot/scripts/plot-state-receipt.sh`, `test/reconcile/state-gate.test.mjs`, the receipt write/spend in `packages/board/src/server/entry/sprint-member.ts` and its test, and the shared admission-phrase constant.

Other branches of this plan: `feature/cycle-admits-sprint-tickets` (#4083) owns the `admit` verb and `admitByCycle` — merged; extend its code and do not change its refusals. `feature/fleetd-runs-admission` waits on this slice and owns `packages/fleet/**`; touch nothing there. `feature/cycle-plan-approval` owns the approval pass; touch nothing there.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
