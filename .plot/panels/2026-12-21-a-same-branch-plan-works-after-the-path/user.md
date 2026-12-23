Position: amend

## Findings

1. **The second slice is already shipped.** #4361 shipped in v3.3.0 through `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md` (State: Released, Released: 2026-12-23, v3.3.0). The tree holds the deliverable: `definitionOfDoneChecks` at `packages/domain/src/rules/local-checks.ts:925`, its reading at `packages/board/src/server/entry/local-checks.ts:278-292`, and the output lines `# Definition of Done: <n> command(s), no Local checks key` at `local-checks.ts:563-568`. The shipped plan also removes untracked files from the change list in every repository, which answers `[question-untracked-in-plot]` the other way. For the user, the slice `bug/local-checks-run-the-definition-of-done` builds nothing new. The title's second half, the summary line, the fourth Changelog bullet, the #4361 Motivation block, `[decision-checks-fall-back]`, `[decision-no-path-list-in-the-fallback]`, `[question-untracked-in-plot]` and `[question-dod-not-a-script]` are all stale.

2. **The plan under-states the cost of the missing record.** The Proposed MoSCoW tier says "`/plot-deliver` back-fills the PR record". `skills/plot-deliver/SKILL.md:143-148` says the back-fill is optional housekeeping and "Delivery proceeds whether or not you do". The release then refuses: `packages/board/src/server/entry/deliver.ts:876` ("names no '→ #N' annotation"), and `skills/plot-release/SKILL.md:447` (`no-merge-subject`). On 2026-12-23 the release of the same-branch plan `the-readme-says-why` stopped there, and a person added `→ #4395` by hand after delivery (`5518bab5e plot: record PR #4395 for the-readme-says-why`, after `6e1d5e043 plot: deliver`). So the user's stop is at release, two commands after the opener, and the plan must name it in Motivation and in a test.

3. **What the first-time user meets on the in-session, same-branch route.** `/plot-idea` puts the plan on the work branch only (`skills/plot-idea/SKILL.md:418-421`). The user then meets: `plot-ask.mjs shape-drift` answers `unaskable plan-not-found` in `/plot-implement` step 2 (`main.ts:309-321` lists `origin/<default>` only); `plot-open-pr.sh` refuses with "the plan lookup exited 1 … does not read on origin/main" (`plot-open-pr.sh:120-122`); the user opens the PR by hand; no `→ #N` is written; delivery passes; release refuses. Slice one removes the first three stops. It removes the release stop only if the record reaches the default branch with the merge.

4. **`[question-record-push]` must not leave the record local.** The recommendation "commit only and print that the record rides the next push" fails the user when the next action is the merge, not a push: the record never reaches `origin/<branch>`, the PR merges without it, and release refuses as in finding 2. Recommend: commit and push the branch when the checkout is clean and tracks `origin/<branch>`; otherwise refuse the record by name, print the exact command to run after the push, and exit non-zero for the record step. The opener's current "the plan does not record it" line (`plot-open-pr.sh:243`) is easy to miss, and the user's next stop is far away.

5. **The record moves the PR head.** A commit pushed on the work branch after the PR opens moves the head. Where `Auto-review` or a Review app is set, the review restarts on the new head. That is acceptable, but the Kept behaviour and the Notes must say it, and the test must assert the caller's next push is fast-forward (the plan already asks this).

6. **Contradicting text the user reads.** `skills/plot-implement/SKILL.md:365-367` says the record is pushed "from a disposable worktree cut from the plan's base" and "A worker never edits the plan on its own branch". `[decision-record-in-the-checkout]` changes this for a same-branch plan, and "Docs to update" does not name this paragraph.

7. **Citations that drifted (PR review F2 still applies, plus the merge of main).** `planBaseFor` is at `plan-lookup.ts:80`, not `:79`. `shapeDriftAnswerOf` is at `main.ts:309` and lists at `:312-321`, not `:297` and `:301-309`. `needs-design.ts:122` is the `configured` helper; the same-branch target is in the TSDoc at `:44` and the branch at `:394`. The opener's "does not record it" line is `plot-open-pr.sh:243`, not `:254`. The refusal is `plot-open-pr.sh:120-122`, not `:118-120`.

8. **PR review F1 does not apply after the amendment.** It concerns the second slice's test, and that slice leaves the plan. F2 applies (finding 7). The two review questions: the multi-slice case applies to slice one and needs an answer (finding 9); the `--run`/`--ci` question leaves with the second slice.

9. **`[decision-home-is-the-work-branch]` names "the branch its one slice names".** A first small plan has one slice, so the user case holds. A same-branch plan with two slice lines, or a plan whose work branch differs from its slice branch, has no answer. Recommend: the home is the slice branch the caller asks about (the opener already passes `$branch`), and `origin/<that branch>` must hold the file; otherwise `unread` as today.

10. **Squash merge stays a stop.** The release reads a host merge subject (`plot-release/SKILL.md:441`, `:447`). A same-branch PR that is squash-merged still releases with `no-merge-subject` even with `→ #N`. This is out of scope, but the Notes must say it so the user does not read the plan as removing every release stop.

11. **Open questions.** `[question-shape-drift-lookup]`: accept the recommendation (listing bounded to `Branch prefixes`); it does not block. `[question-record-push]`: answer as in finding 4; it blocks, because the recommended answer keeps the release stop. `[question-untracked-in-plot]` and `[question-dod-not-a-script]`: remove; the Released plan answered both.

## Amendments

- Remove the slice `bug/local-checks-run-the-definition-of-done`, the #4361 Motivation block, `[decision-checks-fall-back]`, `[decision-no-path-list-in-the-fallback]`, `[question-untracked-in-plot]`, `[question-dod-not-a-script]` and the fourth Changelog bullet.
- Change the title and the summary line to name only the same-branch plan read; change `Issue:` to `#4362`; add a Notes line that #4361 shipped in v3.3.0 through `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md`.
- Remove `plot-local-checks.mjs` and the CLAUDE.md local-checks paragraph from "Docs to update" and from the Board impact comment.
- Add `skills/plot-implement/SKILL.md:365-367` (the record path and "A worker never edits the plan on its own branch") to "Docs to update".
- Replace "`/plot-deliver` back-fills the PR record" in the MoSCoW paragraph with: delivery proceeds without the record (`plot-deliver/SKILL.md:143-148`), and release refuses (`deliver.ts:876`); measured on 2026-12-23 for `the-readme-says-why`, fixed by hand in `5518bab5e`.
- Answer `[question-record-push]` in Design: push when the checkout is clean and tracks `origin/<branch>`; otherwise refuse the record by name and print the command to run after the push. Do not leave the record as a local commit.
- Add to the slice's `tests:` annotation: after the sandbox PR merges with a merge commit, the release tag resolves from the plan's `→ #N` (fails before: "names no '→ #N' annotation").
- Answer the multi-slice case in `[decision-home-is-the-work-branch]`: the home is the slice branch the caller names, held on `origin/<that branch>`; otherwise `unread`.
- Add to Notes: the record push moves the PR head, so a configured review re-runs on the new head; a squash-merged same-branch PR still releases with `no-merge-subject`.
- Correct the citations: `plan-lookup.ts:80`; `main.ts:309` and `:312-321`; `needs-design.ts:44` and `:394` in place of `:122`; `plot-open-pr.sh:243` in place of `:254`; `plot-open-pr.sh:120-122` in place of `:118-120`.

## What I looked at

- The plan, the rubric and `review-4386.md`.
- `packages/board/src/server/entry/plan-lookup.ts:70-118`, `record-pr.ts:87-96`, `main.ts:309-325`, `needs-design.ts:44`, `:120-124`, `:394`, `local-checks.ts` (grep `Definition of Done`), `packages/domain/src/rules/local-checks.ts:870-925`.
- `skills/plot/scripts/plot-open-pr.sh` (grep for exits and the record line), `skills/plot-idea/SKILL.md:218-254`, `:405-425`, `skills/plot-implement/SKILL.md:89`, `:360-372`, `skills/plot-deliver/SKILL.md:113-148`, `skills/plot-release/SKILL.md:441-548`, `packages/board/src/server/entry/deliver.ts:836-903`.
- `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md`, `docs/plans/2026-12-21-the-readme-says-why.md` and `git log -- docs/plans/2026-12-21-the-readme-says-why.md`, `git show 5518bab5e --stat`.
