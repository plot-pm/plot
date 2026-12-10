# Panel round 1: the-review-nits-of-october-are-fixed

Subject: `docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md` at `345b450bf`, verified against `origin/main` at `f2cf27e5f`. Commitment: `Position` over `proceed,amend,reject`.

## Reconcile

`unanimous	amend	correctness,operator,factory-fit`

All three verdict files passed the gate on the first attempt (`plot-panel.mjs check`, exit 0). No juror was sent back.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| correctness | amend | Read only. `git show`, `git grep` and `git ls-tree` on `origin/main` and `13bfe341f`. Checked all 7 behaviour-changing findings and 22 comment or test findings. Did not check `checks-verdict.ts:217`, `plot-implement` `:294`, the `challenge-the-plan` findings, `review-status-rollout.md`, `skills/plot/SKILL.md`, `MANIFESTO.md`, `intro-to-using-plot.md`, `board-entity-properties.md`, the Dropped list or the Open Questions. Ran no tests. |
| operator | amend | Read only. Read the cited code on `origin/main` and the diff `13bfe341f..origin/main`, which changes only plan, brief, index and sprint files. Ran no tests. |
| factory-fit | amend | Read the cited code for about 20 findings. Ran `gh pr list --search "Plan:" --state open`, read the file lists of the open PRs and the diff of #4097, and ran `check-plan-headings.sh`, `check-prose-says-slice.sh` and `check-plan-routes.sh`, all green. |

## Agreement

All three jurors confirm that the cited defects hold on `origin/main`, and that main has not moved under the plan since `13bfe341f`. All three find the same three wrong citations: the frozen-age call is `PlanSourceLine.tsx:150` and not `:144`, and the two "last good list" comments are at `fleet.ts:2428-2430` and `:2479`/`:2491` and not `:1948-1949` and `:2009`. Correctness and factory-fit independently found that `GH_PAGE_ROWS` and `ISSUE_PAGE_ROWS` are both 100, so `[decision-gh-pages]` is a naming correction and its "250 rows reports 3 pages" test passes before the change. Operator reached the same result. Correctness and operator independently found that the unmarked agent's refusal also offers `git reset -- <path>`, which the gate refuses too, so `[decision-reset-lines]` must move the whole "Allowed:" sentence and not only the `--hard` line.

## Disagreements

1. **`[decision-offline-none]`: change the design or only document it.** Operator reads `'none'` as a regression: after one failed plan read, the *Waiting on you* list empties even where the rows came from the same connector, and it reads as "nothing waiting" under the failure line. Operator wants the case tested and the design narrowed. Correctness finds the same effect but asks only that the plan state it as intended and say why. Which reading is right depends on whether `entry.issues` can record its connector. The plan answers neither, so the author must decide: keep same-connector rows (record the connector beside the rows), or clear them and say so in the Changelog and in the test.
2. **`[decision-tag-reads]`: the role of `--sort`.** Correctness says `--sort` must stay out of the options that put `git tag` in list mode, because `git tag --sort=x v1` creates `v1`. Operator asks that the tag arm consume the value after `--sort` like the other value-taking filters. These are compatible only if `--sort` consumes its value and does not by itself signal list mode. The amendment below states that.
3. **What blocks approval.** Factory-fit treats the four Open Questions and the open PR #4097 as blocking for an unattended agent. Correctness and operator did not assess the Open Questions or collisions. This is a difference in scope, not a conflict, and the amendments carry it.

## Shared blind spot check

No juror ran a test, so every fails-first claim is judged from reading. The three tests that cannot fail first were found by reading, not by running. No juror checked the prose findings of slice 4 (MANIFESTO, `intro-to-using-plot.md`, `skills/plot/SKILL.md`, `board-entity-properties.md`, `review-status-rollout.md`) or the Dropped list, so slice 4 has no independent verification. Correctness raises one residual question that no lens followed: `plot-reject/SKILL.md:132-135` says `plot-sprint-release.sh` scores the item `withdrawn`, which may also be false once the plan reads `Approved`. No juror checked whether the issues listed under "Fully covered" actually close when the slices merge (no `Fixes #n` mechanism is named).

## Amendments

1. Correct the citations: `PlanSourceLine.tsx:150`, `fleet.ts:2428-2430` and `:2479` (plus the inline comment at `:2672`), `plot-open-pr.sh:238`, `strandingResetRefusal` at `:777`, and the `main-checkout-write.test.ts:532` loop, which belongs to the `strandingResetRefusal` block.
2. `[decision-reset-lines]`: move the whole "Allowed:" sentence (`git reset -- <path>` and `git reset --hard <ref>`) to `strandingResetRefusal`. Assert that the unmarked refusal contains neither string, and correct the comment at `:668`.
3. `[decision-tag-reads]`: name the value-taking filters (`--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`, `--sort`) and skip their value word. State that only the filters and `-n` put `git tag` in list mode, where a further word is a pattern, and that `--sort` does not. Make `git notes --ref <value>` consume its value. Add test cases for `git tag --contains X`, `git tag --sort=x v1` (a write) and `git notes --ref x list add` (a write).
4. `[decision-gh-pages]`: state that both constants are 100 and that the change corrects a name with no numeric effect. Remove it from the behaviour list in `[decision-domain-first]` and from the Changelog's behaviour line, or replace its test with one that can fail, for example that `tracker-github.ts` does not import `ISSUE_PAGE_ROWS`.
5. `[decision-offline-none]`: decide disagreement 1. Either keep rows of the same connector, or state in the Changelog that a failed plan read clears the list and shows the failure line. Add a test for the same-connector case.
6. Slice 1 tests: assert a frozen age of at least the server age plus the ticked seconds. Update `plan-source.browser.test.ts:366` (`toContain('5s ago')`) so that it does not depend on timing after the fix.
7. `plot-plan-meta.sh:1017`: also cover the non-overlay path, so that a non-deferred branch emits an empty reason, and keep the line count equal. Split the fixture into the two cases, and fix the slice-3 test comment that both keeps the heading's reason and expects an empty one.
8. `cross-host-pr-reference.test.mjs`: replace "passes with `PLOT_HOST` set to github" with a check that fails before the change.
9. `[decision-phase-comma]`: name the file that holds the refusal list (`DESIGN-phases.md` has no refusal table), and add to the Changelog that a repository with a comma in a phase name now gets the default columns and a refusal line.
10. `/plot-reject`: state what the skill writes when `pr-merge-dest` exits 3, so that a failed lookup does not read as "none merged". Check `SKILL.md:132-135`'s `withdrawn` sentence with the `State:` word, and say whether its Model Guidance table changes.
11. Resolve the four Open Questions as decisions before approval. Move `[question-hook-denials]` and `[question-command-reader]` to "Not covered", and state whether slice 2 drops the word "every" in `ended-desk.ts:75`, `ending-action.ts:621` and `agent-loop.ts:979`.
12. Add `spawn-contract.ts` to slice 3's `builds:` comment, or move `[question-contract-shape]`'s work to the slice that names the file.
13. Order slice 2 after open PR #4097, which rewrites `main-checkout-write.ts:692-760`, `main-checkout-write.test.ts` and the `spawn-contract.ts` comments, with a `waits:` on it, or move slice 2 last. Give the reason for the slice order.
14. Name each slice's changeset package and skill bumps (slice 4 changes `plot-reject`, `plot-implement`, `challenge-the-plan`, `plot` and `plot-board` text).
