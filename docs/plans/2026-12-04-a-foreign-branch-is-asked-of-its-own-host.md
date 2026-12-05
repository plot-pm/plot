# A foreign branch is asked of its own host

> Delivery asks a foreign slice's `→ owner/repo#N` reference before this repository's PR index, and the docs say that a bare foreign branch is asked of this repository's host until the reference is added.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2842, #2888, #3897
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/delivery-asks-the-foreign-reference-first`
- **Started:** 2026-12-04, Jan Wloka, `docs/a-bare-foreign-branch-is-asked-here`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-quoted-reference-places-no-branch`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-05, v2.41.0

## Changelog

- Delivery reads a slice that names `→ owner/repo#N` from that repository's PR, never from a merged PR in this repository whose head has the same name.
- The foreign-slice guidance in `skills/plot/SKILL.md`, `skills/plot-idea/SKILL.md` and the plan template says that a foreign branch with no reference is checked against this repository's host, and to add `→ owner/repo#N` as soon as the foreign PR opens. It no longer recommends the bare branch as the safe form.

<!-- Board impact: the Deliver button's refusal text can name a foreign PR where it read "merged" before. The shipped plan template's comment changes; the plan format does not. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- **#2842, the index answers before the reference.** `mergedBranches` (`packages/board/src/server/controllers/deliverability.ts:163-222`) returns `merged` from `mergedRowByHead(held, branch)` at `:185-188` before the `prRefs` arm at `:202-217`. A foreign branch whose name matches a merged head in this repository delivers with zero host calls. The plan walk already does this right: `plan-walk-branches.ts:599` reads the index only for `foreignRepo === null`, and `plot-impl-status.sh:137-144` asks no index for an `owner/repo#N` reference. The plans `a-foreign-slice-reads-its-own-pr` and `a-merged-slice-reads-the-store-first` changed the walk only; the last change to `deliverability.ts` is `9bf9013d2`.
- **#2888, the docs call the bare branch safe.** `skills/plot/SKILL.md:340` says "Before the foreign PR exists, name the branch with no arrow at all" and calls an arrowed branch the one checked against the wrong host; `:344` repeats it. `skills/plot/templates/plan.md:93-97` and `skills/plot-idea/SKILL.md:236-239` say the same. The code asks a bare foreign branch of this repository too: `deliverability.ts:185` reads this repository's index by name and `:219` calls `ports.host.prMerged(branch)`; `plot-impl-status.sh:145-146,175` asks this repository's `pr-list --branch`. An arrow with no `#N` produces no reference (`cross-repo-reference.ts:41`), so both forms behave alike.

## Design

### Approach

- **The reference first.** In `mergedBranches`, a branch with `prRefs.length > 0` is answered from its references only, and the index lookup at `:185` runs only for a branch with no reference. Everything else in the function keeps its order.
- **The docs state the behaviour.** The three texts say: a foreign branch with no `→ owner/repo#N` reference is checked against this repository's host, the same as a same-repo branch; add the reference as soon as the foreign PR opens. The "arrow versus no arrow" contrast goes, and so does "stays bare" at `SKILL.md:344`. This is the message the brief of #2887 asked for, quoted in #2888.

### Open Questions

- [ ] `[question-refuse-unreferenced-foreign]` Should delivery refuse a line that `sliceForeignRepo` reads as foreign (an `owner/repo:` prefix) but that carries no reference, as `cannot-tell`, instead of asking this repository? Recommended: not in this plan. It needs `branchesOf` to carry each line's foreign repository into delivery, and the documented free-prose `<repo>:` form (`ewz-kus-portal (Bitbucket):`) is not read as foreign by `slice-foreign-repo.ts:74-83`, so the refusal would cover only one of the two written forms. A person decides whether to plan it after this plan.

## Slices

### Reference first

- `bug/delivery-asks-the-foreign-reference-first` — `mergedBranches` answers a branch that carries a reference to a PR in another repository (arrow, owner/repo, #N) from that reference before it reads this repository's PR index <!-- tests: a deliverability.test.ts case that fails before the fix: the store holds a MERGED row for head feature/x, the plan line is `feature/x` with an arrow reference to PR 7 of the repository other/repo, prState(7, {repo}) answers OPEN; delivery refuses naming PR 7 of other/repo (feature/x) and calls prState exactly once; the existing "is deliverable with zero host calls when the store holds every branch MERGED" still passes for same-repo branches --> → #3898

### Foreign-slice docs

- `docs/a-bare-foreign-branch-is-asked-here` — `skills/plot/SKILL.md` "Slices in Another Repository", `skills/plot-idea/SKILL.md` and `skills/plot/templates/plan.md` say a foreign branch with no reference is checked against this repository's host, with a changeset bumping `plot` and `plot-idea` <!-- tests: the existing template tests (branchClaims, crossRepoReferences, unread_branch_items) still pass on the documented example; grep shows no "no arrow at all" or "stays bare" left in shipped skills --> → #3901

### Quoted references

- `bug/a-quoted-reference-places-no-branch` — `sliceForeignRepo` and `sliceForeignReference` (`rules/slice-foreign-repo.ts`) read a cross-repository reference only from the line's description outside HTML comments and backticked code spans, as the prefix form already strips comments, so a slice line that quotes an example reference stays native <!-- tests: slice-foreign-repo unit cases that fail before the fix: a native slice line whose tests comment quotes an arrow reference to PR 7 of other/repo reads as native; the same reference in a code span reads as native; a line whose description carries a real arrow reference to another repository still reads as that repository --> → #3902

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** both slices Should, the tier of #2842 and #2888 in the sprint. Both are small and fit before 2026-12-12.

**Scope:** #2842 holds four MEDIUM and four LOW findings on the plan of PR #2827. The sprint item names only "Lifecycle probe B", the index read before the reference, so only that finding is planned. #2888's two LOW findings (the split "How to decide" list, the nested backticks in the template) sit in the same three texts and are fixed in the docs slice where they still hold.
