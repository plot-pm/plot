# Panel moderation — a-same-branch-plan-works-after-the-path

- **Date:** 2026-12-23
- **Lenses:** estate, testability, user
- **Reconcile:** `unanimous amend` (estate, testability, user)
- **Gate:** all three verdicts committed (`plot-panel.mjs check`, exit 0)

## Agreement

All three jurors read the code on `main` at the merge of `origin/main` into the plan branch, and the testability juror also ran the planned tests' readers.

- **The second slice is already shipped.** #4361 shipped in v3.3.0 through `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md` (PR #4405): `definitionOfDoneChecks`, the package-manager fallback and the untracked filter. The slice's tests pass on this tree before any change, and its expected `npm test` contradicts the shipped `npm run test`. Remove the slice, its two decisions, its two questions, its Changelog bullet, the #4361 Motivation block and its "Docs to update" rows. Change `Issue:` to `#4362`, rename the title and the summary to the plan read alone, and record the shipment in Notes.
- **The home rule moves the PR base too.** Where a plan declares no `Base:`, `sliceBaseOf` (`slice-base.ts:203-206`) sets the base to the home, and `plan-for-branch.ts:121-128` prints it. A naive home change makes the PR target its own work branch and still passes the planned domain test. The decision must state how the home and the base separate, and the domain test must assert base `''`.
- **The multi-slice case has no rule.** All three jurors ask for one. Estate and testability: a same-branch home only for a plan with one slice, `unread` otherwise. User: the home is the slice branch the caller names. Both answers keep a two-slice plan from reading a wrong home; the one-slice rule is the smaller change and matches `Impl: same branch`.
- **Kept behaviour is missing.** Add the section and name `origin-plan-home.ts:96` (`/plot-implement`), `chooseSprintPlans` (`slice-base.ts:134`), `plot-plan-for-branch.mjs` for `own branches` plans, and the disposable-worktree record path that `test/reconcile/record-pr-decides-on-the-booked-plan.test.ts` proves.
- **Citations are stale** in `plan-lookup.ts`, `main.ts`, `plot-open-pr.sh`, `needs-design.ts` and `phase-gate.ts`. Each verdict lists the correct lines.
- **The tests need homes and a second case.** The open-pr test uses `test/reconcile/openpr.test.ts` (its sprint-branch case at `:415` is the template). The shape-drift test moves to `packages/board/test/unit/ask-shape-drift.test.ts` and asserts a `drift` case, not only `clean`.

## Disagreement

**`[question-record-push]`: does the PR record in the person's checkout push?**

- **Testability:** commit in the checkout and push nothing, as `approve.ts:1536-1537` does for a same-branch approval. The person's next push carries the record.
- **User:** push when the checkout is clean and tracks `origin/<branch>`, and otherwise refuse the record by name with the command to run. A local-only commit is the failure measured today: `the-readme-says-why` reached release with no `→ #N`, and the release refused (`deliver.ts:876`) until a person ran `plot-record-pr.sh` by hand (`5518bab5e`).

The disagreement is about whether a local commit is enough evidence that the record reaches the PR. Testability takes the approval precedent. User measures that a record which depends on a later push did not arrive. A person decides. The user juror's answer also adds a release test (the tag resolves from the plan's `→ #N`), which both answers can carry, and a note that the push moves the PR head, so a configured review runs again.

## Shared blind spot

All three jurors read the record path for the PR flow. None asks what happens when the same-branch PR is squash-merged: the user juror notes that the release then still refuses with `no-merge-subject`, but no juror asks whether the plan should cover it. It is outside #4362 and belongs in Notes, not in a slice.
