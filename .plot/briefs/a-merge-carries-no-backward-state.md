## Implementation brief — the-gates-close-three-holes (slice: Merge)

- **Plan (canonical):** docs/plans/2026-12-01-the-gates-close-three-holes.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3824 merged
- **Branch:** `bug/a-merge-carries-no-backward-state` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (one full review per PR)

Slice 1 of 2. The `Heredoc` slice (`bug/a-heredoc-hides-no-git-write`) is independent in code and waits only on heading order: it starts after this slice merges.

### What to build

Issues #2582 and #2601, verified on `origin/main` on 2026-12-01: a desk branch at `State: Delivered` that merges a main at `Approved` and runs `git checkout --theirs <plan>` commits `Delivered -> Approved` with no receipt. No command moves a plan backward. Two defects cause it:

- **The rule clears any equal text.** `stateTransitionOf` (`packages/domain/src/rules/state-transition.ts`, the line `if (after !== '' && otherParentTexts.includes(working)) return null;`) clears a transition when the staged text equals any other parent's text. `spikeTransitionOf` has the same line, and the rename arm (`head === null`, source from `renamed.head`) reaches it through the same call. Nothing asks which side made the move.
- **Any `MERGE_HEAD` counts.** The state gate (`packages/board/src/server/entry/gate.ts`, `mergeParents` then `otherParentsOf`) reads every merge parent and checks none. `.git/MERGE_HEAD` is a plain file; a local ref that never passed the gate can carry the wanted text. The phase gate in the same file already requires `refs.contains(sha, origin/<main>)` to answer `yes` for every merge parent.

Build one predicate in `state-transition.ts` and call it from the state, spike and rename arms, so the three cannot drift. It clears a transition only when both hold:

1. The merge base's value equals `before` (the `HEAD` value), so `HEAD`'s side made no move.
2. The other parent's whole text equals the staged text, and that parent is one `origin/<main>` contains.

The gate reads the merge base through `refs.mergeBase(head, parent)` (`ports/refs.ts`; the fixture adapter takes `mergeBases` keyed by the space-joined revisions) and hands its text to the rule as one more reading, like `otherParents`. Readings stay values: the rule stays synchronous and awaits nothing. Write new functions as arrows. `skills/plot/scripts/board/plot-gate.mjs` is generated output: do not commit it.

The plan is canonical; this brief is orientation.

### Settled decisions — do not re-derive

- **Compare whole-file text, not the `State:` line.** Carried over from `the-state-gate-refuses-a-merge` (#2581): comparing the extracted value lets a hand edit ride in on a legitimate merge.
- **Provenance is the merge base plus containment, not text equality alone.** Equality alone is what #2582 reports: `checkout --theirs` produces text equal to the other parent while the move is `HEAD`'s own backward move. The merge base tells whose move it is.
- **`no` and `unknown` from `refs.contains` count the parent out.** The transition then needs a receipt. A failed read must refuse more, never less; absent is not proof.
- **An unreadable merge base counts the bypass out** (plan question `[question-no-merge-base]`, recommended answer). The transition needs a receipt.
- **Octopus: read the base of `HEAD` and the one parent whose text matches, per parent** (plan question `[question-octopus]`). Carried over: equality with any one non-`HEAD` parent can clear, not only the first. Name the answer in the PR.
- **`git merge --continue` is out of scope** (plan question `[question-merge-continue]`). It widens which commands the gate reads, not what a merge may carry. File it as its own issue; do not widen the gate's command match here.
- **A removal is never cleared.** No command removes the line, so no parent's commit could have passed the gate carrying one. Keep `after !== ''` in the predicate.
- **Non-merge commits are unchanged.** No `MERGE_HEAD` means no extra reading and no merge-base call.
- **Do not weaken the receipt path.** The gate says who may write; this slice narrows the one proof of provenance it accepts.
- **Scope of arms:** the plan names three arms (state, spike, rename). `issueTransitionOf` carries the same `otherParentTexts.includes` line. If it needs the same predicate to stay consistent, report it in the PR rather than leaving it silently different; do not widen beyond what the plan's tests need without saying so.

### Done when

The plan's slice tests are the specification: HEAD at Delivered, other parent at Approved, staged text equal to the other parent's, merge base at Approved, is refused; the same move with the merge base equal to HEAD's value clears; a matching parent that `origin/main` does not contain is refused; an unreadable merge base is refused; a `state-gate.test.mjs` case covers the `checkout --theirs` merge.

Assertions a naive implementation passes without:

- A matching parent whose `contains` answers `unknown` (not `no`) is refused. It catches treating anything but `no` as contained.
- An octopus merge equal only to the second non-`HEAD` parent, with that parent contained, passes. It catches checking only the first parent.
- A merge whose staged text equals the other parent's, with the merge base's value different from `HEAD`'s, is refused for the spike arm and the rename arm too. It catches fixing the state arm only.
- A merge equal to `HEAD` only is no transition and spends no receipt.
- Mutation-test: revert the merge-base check and confirm the tests fail; revert the containment check and confirm a different test fails.

Add domain tests in `packages/domain/test/state-transition.test.ts` and the choreography case in `test/reconcile/state-gate.test.mjs` (check `replay-state-gate.test.mjs` still holds).

Plus: add a changeset (description first, `bumps:` block last; package `plot`), and write no generated bundle. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge; if that changes, pay for the growth in the same change.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (never `gh pr create`), then append `→ #<number>` to this branch's line in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/state-transition.ts`, `packages/domain/test/state-transition.test.ts`, the state-gate section of `packages/board/src/server/entry/gate.ts`, and `test/reconcile/state-gate.test.mjs`. The `Heredoc` slice owns `packages/domain/src/rules/main-checkout-write.ts` and does not run concurrently. Other branches of sprint `plot-builds-axsy` may touch `gate.ts`; fetch and merge `origin/main` before the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
