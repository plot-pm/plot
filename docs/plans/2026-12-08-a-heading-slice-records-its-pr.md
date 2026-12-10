# A heading slice records its PR

> `annotateSlicePr` records a PR on a slice whose branch sits in its `###` heading by writing `PR: #N` into that heading, and `plot-open-pr.sh` tells "no plan names the branch" apart from a plan lookup that failed and prints the failure.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2624
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-heading-slice-records-its-pr`
- **Started:** 2026-12-09, Jan Wloka, `bug/plot-open-pr-names-a-failed-plan-lookup`
- **Delivered:** 2026-12-09
- **Released:** 2026-12-09, v2.44.0

## Changelog

- `plot-record-pr.sh` records the PR of a slice written as `### Name (Branch: <branch>)`, by adding `, PR: #N` to the heading, and no longer adds a second PR to a slice whose heading already carries one.
- `plot-open-pr.sh` reports a missing or failing plan lookup as such, with the lookup's error text, instead of opening the PR as if no plan named the branch.

<!-- Board impact: none on rendering. The board reads a heading's `PR: #N` today (plot-plan-meta.sh:1458-1461). The helper script plot-open-pr.sh and the bundle plot-plan-for-branch.mjs change; no plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **Only the bullet shape is matched.** `annotateSlicePr` (`packages/domain/src/rules/slice-pr-annotation.ts:55-58`) matches a line `- \`<branch>\` …` inside a slice section and refuses `branch-unaddressed` otherwise. The parser also reads a slice whose heading carries the branch, `### Name (Branch: <branch>, PR: #N)` (`skills/plot/scripts/plot-plan-meta.sh:50-56`, `:1458-1461`), and `HEADING_CLAIM` (`packages/domain/src/rules/cross-repo-reference.ts:42`) already names that shape. `docs/plans/2026-10-20-plot-pr-merged-sh-asks-gh.md:68` is such a slice, and `record-pr.ts:132` refuses it with "does not carry a bulleted line". The worker prompts forbid a hand edit of the plan, so the agent has no allowed way to record the PR.
- **The reverse case doubles a PR.** A heading that already carries `PR: #N` with a bullet below it passes the `PR_ANNOTATION` test (`slice-pr-annotation.ts:37`, `:59`), which reads only the bullet line, so a second `→ #M` is appended.
- **A failed lookup reads as "no plan".** `plot-open-pr.sh:91` runs `node "$script_dir/board/plot-plan-for-branch.mjs" … 2>/dev/null || found=""`. The script checks `plot-slice-pr.mjs` exists (`:46-47`) and never checks `plot-plan-for-branch.mjs`. The bundle exits 1 both for "no plan names the branch" and for an unreadable clone (`packages/board/src/server/entry/plan-for-branch.ts:55-78`), and `findPlanForBranch` reads a failed `listDir` or `readPlans` as an empty list (`plan-lookup.ts:22-31`). A missing bundle, a module error or a failed parse therefore opens the PR with no plan title and the wrong cause.

## Design

### Approach

- **`[decision-heading-shape]` The rule writes the heading where the heading names the branch.** `annotateSlicePr` first looks for one slice-section heading whose `HEADING_CLAIM` group equals the branch. Where it finds one, it inserts `, PR: #<n>` before the closing `)` of the `(Branch: …)` group and refuses `already-annotated` where the group already holds `PR:`. Where no heading names the branch, the bullet path runs as today. A heading and one bullet directly under it that name the same branch are one slice claim: the rule writes the heading, and refuses `already-annotated` where the heading or the bullet already carries a PR (decided by jwloka, 2026-12-08; 22 plans under `docs/plans/` carry this shape). Two headings, two bullets, or a heading and a bullet under another heading that name one branch are `branch-claimed-twice`, with their line numbers.
- **The bullet path reads its heading too.** A bullet whose slice heading already carries `PR: #N` refuses `already-annotated`, so no second PR is written.
- **A heading takes only the short form.** `plot-plan-meta.sh:1461` reads `PR: #N` and no `owner/repo#N` in a heading, so a cross-repository PR on a heading slice refuses with a new reason, `heading-takes-no-repo`, and writes nothing.
- **`[decision-three-answers]` The lookup answers found, not found, or unread.** `findPlanForBranch` answers `unread` where `listDir` or `readPlans` fails. `plot-plan-for-branch.mjs` exits 0 for found, 1 for no plan names the branch with nothing on stderr, and 2 with one stderr line for an unread clone, plan directory or parse.
- **The script prints what it cannot read.** `plot-open-pr.sh` checks the lookup bundle exists, as it checks `plot-slice-pr.mjs`, keeps the bundle's stderr, takes exit 1 as "no plan names the branch", and refuses every other non-zero code with the code and the bundle's text. The four `cut` assignments at `:93-97` become one `IFS=$'\t' read -r`, which pays the added commands for `scripts/check-shell-lines.sh`.

### Open Questions

None.

## Slices

### Heading annotation

- `bug/a-heading-slice-records-its-pr` — `annotateSlicePr` writes `PR: #N` into a heading that names the branch and refuses a slice whose heading already carries a PR <!-- tests: tests that fail before the fix. packages/domain/test/slice-pr-annotation.test.ts: '### Stub (Branch: bug/x)' with a prose line below annotates to '### Stub (Branch: bug/x, PR: #12)' (fails before the fix: branch-unaddressed); '### Stub (Branch: bug/x, PR: #9)' refuses already-annotated; a heading 'PR: #9' with a bullet '- `bug/x` — …' below refuses already-annotated (fails before the fix: appends → #12); a heading slice with repo 'o/r' refuses heading-takes-no-repo. test/reconcile/record-pr.test.mjs: plot-record-pr.sh on a plan whose slice names its branch in the heading exits 0 and the plan's heading carries PR: #N -->

### Lookup failure

- `bug/plot-open-pr-names-a-failed-plan-lookup` — `findPlanForBranch` answers unread, `plot-plan-for-branch.mjs` exits 2 for it, and `plot-open-pr.sh` refuses a missing bundle or a non-1 failure with the bundle's text <!-- tests: tests that fail before the fix. packages/board/test/unit/plan-lookup.test.ts: a store whose listDir fails answers unread, and the plan-for-branch entry exits 2 with a stderr line for it; a store that lists plans and none names the branch exits 1 with no stderr. test/reconcile: plot-open-pr.sh --dry-run with board/plot-plan-for-branch.mjs removed from a copied scripts dir exits 1 naming the missing bundle (fails before the fix: the dry run proceeds); with a stub bundle that prints "boom" on stderr and exits 2, the output carries "boom" and the exit code --> → #4060

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the module doc of `slice-pr-annotation.ts` (`:1-19`) names both shapes and states that the match is limited to the slice section, which `sectionLines` already does on `main`; the comment at `plot-open-pr.sh:74-89`, which still says `plot-plan-meta.sh` answers the lookup; the module doc of `plan-for-branch.ts` and its row in `skills/plot/scripts/README.md` (exit codes).

**Scope:** #2624 holds two MEDIUM and three LOW findings on PR #2468. Planned here: the heading-shape MEDIUM with its reverse case, and the LOW on the swallowed stderr. Not planned: the absolute `Plan directory` MEDIUM (`record-pr.ts` writes outside the booking worktree), the LOW on the reproduction test, and the LOW on the section limit, which `sectionLines` already applies on `main`.
