# Panel moderation, round 2: a-plan-card-names-its-declared-author

Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `origin/idea/a-plan-card-names-its-declared-author` (`6e3fda68b`, the round-1 amendments applied), compared with `origin/main` at `4f27712ec`. Commitment: `Position: proceed|amend|reject`. Every verdict passed `plot-panel.mjs check` on the first attempt; no juror was sent back.

## Reconcile answer

```
unanimous	amend	correctness,operator,factory-fit
```

## Jurors

| Lens | Position | Evidence |
|------|----------|----------|
| correctness | amend | Read the cited code on `origin/main` with `git show` and `git grep`. Ran no tests: the worktree has no `node_modules`. Fails-first and guard judgements rest on reading. |
| operator | amend | Read the rule, presentation, `Card.tsx` and the served read path. Ran no tests, no board and no `gh`. |
| factory-fit | amend | Read the code; ran `gh pr list`, a `git diff --name-only` loop over 16 open PR heads and every unmerged work branch, and owner-field counts over 861 plan files on `main` and every open `idea/` plan. Ran no tests. |

## Round-1 amendments

All three jurors find amendments 1 and 3 to 8 applied correctly. All three find amendment 2 (the failed author read) applied with a false claim: `[decision-failed-read]` says "the served path needs no change", but `packages/domain/src/workflows/board-inputs.ts:57` refuses only a failed default-branch author read. Under fleetd, `readBranchPlans` (`board-card-reads.ts:112-120`) writes `author: ''` both where the branch author read fails and where no commit added the file, and the snapshot schema carries no failure field. A branch-only card whose author read failed therefore still reads `Unassigned`, and that is the path all four motivating plans take.

## Agreement

The defect in the code is real and every cited line holds on `4f27712ec`. The design keeps the layering rule; `declaredPerson` answers as `planOwner`'s current approver-and-author step does. The chip, word, accessible name and tooltip read as intended, nothing new crosses the card edge at 375 px, and a revert restores today's chip. One PR suffices, and no open PR or branch collides (only #3943 touches `board.ts`, at lines 3921-4062).

## Named disagreements

The jurors share a position and differ on what else blocks:

1. **The evidence is gone.** Only the factory-fit juror measured it: the four motivating plans gained `Assignee: eins78` by hand on 2026-12-10, so today no non-terminal plan on `main` or on an open `idea/` branch takes the fallback, and the change shows on zero cards. The juror asks a person to decide whether a Could-tier fix proceeds, and names the remaining cause: the plan template has no `Assignee:` line. The other two jurors did not re-measure the Motivation. This is the one finding that questions whether to build the slice at all, and round 1's moderation already named the alternative (write `Assignee:` at creation) as a shared blind spot.
2. **The other paths that turn a failed read into no author.** Correctness names the Plan source path (`planning-clone-plans.ts:84`); factory-fit names the `collectBranchPlans` cache and the working-tree-only plan; operator names only the served path. All agree the plan must state each path's answer.
3. **Narration in the Approach.** Only correctness asks that the juror-history sentences (which juror's view lost) leave `[decision-chip-marker]` and `[decision-failed-read]` for the panel record, per the project rule that shipped text states current behaviour. The brief that drove round-1 amendments asked for them; the moderation sides with correctness for the next amendment, because the reason survives without the juror names.

## Shared blind spot check

- **No juror ran a test.** For the second round running, every fails-first and guard verdict comes from reading. Correctness adds one finding that only a compile shows: the regression guards fail `tsc` before the change, because the domain tsconfig includes `test` and `gitAuthor` is not yet a field, so "pass before" holds under vitest only.
- **All three found the same served-path gap independently**, which raises confidence in it; none checked the board's fleetd snapshot writer beyond `readBranchPlans`.
- **Two of three jurors anchored on the plan's Motivation** and did not re-measure it, which is how a stale evidence base passed round 1 too.

## Remaining amendments

1. Re-measure the Motivation on current `origin`: state that the four plans were assigned by hand on 2026-12-10 and that no live plan takes the fallback today, name the remaining cause (the template has no `Assignee:` line), and say why a read-side fallback beats writing `Assignee:` at creation. A person decides whether the plan proceeds.
2. Correct `[decision-failed-read]`: either carry a failed marker for a branch author through fleetd's snapshot (`board-card-reads.ts:112-120`, `snapshot.ts`) with a fail-before test where `branchPlanAuthors` fails, or state that this path still shows `Unassigned` and why, and delete "the served path needs no change".
3. State the answer for the other no-author paths: the Plan source path (`planning-clone-plans.ts:84`), a cached `collectBranchPlans` list holding a failed read, and a working-tree-only plan (`gitAuthor: { value: '' }`, as a guard). Add `BranchPlan` (`board.ts:1182`) to `builds:`.
4. Write full paths: `packages/domain/src/workflows/board-inputs.ts:57`, `packages/domain/src/rules/ownership.ts:344`.
5. Add guards for a Delivered plan taking the fallback and an unread state taking none; note that the guards compile only after `gitAuthor` exists.
6. Move the juror narration out of `[decision-chip-marker]` and `[decision-failed-read]`, keeping each reason.
7. Add the TSDoc of `PresentedAssignees.word` and `AssigneesView` to "Docs to update".
