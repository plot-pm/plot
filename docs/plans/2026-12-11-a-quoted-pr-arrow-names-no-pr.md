# A quoted PR arrow names no PR

> A slice line that quotes `→ owner/repo#N` inside an HTML comment or a code span reads as the slice's own PR in `branchClaims`, in `plot-plan-meta.sh`, in `recorded-slice-prs` and in `annotateSlicePr`, so delivery asks the host about a PR the plan never claimed and refuses the plan; one masking rule, read by the domain and the shell and held by a corpus pair, ends it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4148
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4158 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/a-quoted-pr-arrow-names-no-pr`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A PR reference on a slice line counts only outside the line's HTML comments and code spans, in every reader of the slice sections. A `<!-- tests: … → owner/other#1 -->` comment or a backticked example no longer becomes the slice's PR.
- `plot-plan-meta.sh` and the domain read the same text of a slice line, and a corpus test compares the PRs both read.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The board's delivery and release rows read `branchClaims`; a plan that quotes an arrow stops showing a PR it does not name. -->

## Motivation

Issue #4148 measured on 2026-12-11: plan `unread-branch-token-strips-trailing-markup` (#2859) could not be delivered. Its slice line's `<!-- tests: … -->` comment quoted a fixture claim line ending in `→ owner/ewz-kus-contracts#1`, and `plot-deliver-command.mjs` answered `cannot tell whether 1 branch(es) merged: owner/ewz-kus-contracts#1`. The slice's real PR (#4145) had merged. Rewording the example let the plan deliver.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11, with a plan whose slice line quotes `→ owner/other#1` in a comment and in a code span:

- **`branchClaims` reads the quoted arrow.** `packages/domain/src/rules/cross-repo-reference.ts` matches `REFERENCE` over the raw line in `branchClaims`, so the call returned `owner/other#1` and `owner/ewz#2` for `bug/foo` and `owner/o#9` for `bug/bar`. `crossRepoReferences` inherits them, and `deliverabilityOf` (`packages/board/src/server/controllers/deliverability.ts:307`) asks `prState` for each, which is the refusal in the issue. The `CROSS_REPO_REFERENCE` test in the same function also lets a quoted cross-repo arrow turn a list item with an undeclared branch prefix into a claim.
- **`plot-plan-meta.sh` reads it too.** `extract_prs` (`skills/plot/scripts/plot-plan-meta.sh:1068`), `note_claim` (`:1131`) and `commit_list` (`:1003`) match over the raw line. The same plan answered `prs: [1,2,5,9]`.
- **Two more domain readers share the gap.** `recordedSlicePrs` (`rules/recorded-slice-prs.ts:10`) reads `REFERENCE` over the raw line, and `annotateSlicePr` (`rules/slice-pr-annotation.ts`) tests `PR_ANNOTATION` over the raw line, so a quoted arrow makes it refuse `already-annotated`.
- **One reader already holds the rule.** `sliceForeignReference` and `sliceForeignRepo` (`rules/slice-foreign-repo.ts`) strip comments and code spans through the private `unquoted` (commit `019a7f6a1`), so the fleet scan's foreign-slice reading and the delivery reading disagree about the same line.
- **No agreement test covers references.** `corpus/branch-claims.corpus.test.ts` compares the branch names `branchClaims` and `plot-plan-meta.sh` read and compares no PR reference.

The readers that must agree are the ones that answer "which PR does this slice claim": `branchClaims`, `crossRepoReferences`, `recordedSlicePrs`, `annotateSlicePr`, `sliceForeignReference` and `plot-plan-meta.sh`'s `prs`. `plot-impl-status.sh` and the deliver and release entries read through `branchClaims`, so they follow it. CLAUDE.md "A Shell Script Asks The Domain" allows the shell and the domain to duplicate a rule only where a corpus test says they agree.

## Design

### Approach

- **`[decision-one-masking-rule]` The domain exports one function that returns a claim line's readable text.** `unquoted` moves from `slice-foreign-repo.ts` to `cross-repo-reference.ts` as an exported arrow function with TSDoc, and `slice-foreign-repo.ts` imports it. Comments go first, then terminated code spans, as today.
- **`[decision-readers-use-it]` Every domain reader of a slice line's PR arrow reads the masked text.** `branchClaims` applies `REFERENCE` and the `CROSS_REPO_REFERENCE` claim test to it, and so do `recordedSlicePrs` and the `PR_ANNOTATION` check in `annotateSlicePr`. The claim token itself (`LIST_CLAIM`, `HEADING_CLAIM`) still reads the raw line, because a claim is a backticked token.
- **`[decision-shell-masks]` `plot-plan-meta.sh` masks the line before `extract_prs`, `note_claim` and `commit_list` read it.** `mask_code` already strips code spans; a comment mask joins it. The `deferred` and `moved` markers keep reading the raw line, because they are comments by design.
- **`[decision-corpus-pair]` The corpus compares references.** `branch-claims.corpus.test.ts` gains a PR comparison over the plan estate and a fixture whose slice line quotes an arrow in a comment and in a code span. A disagreement names both answers and the subject, as the corpus tier requires.
- **`[decision-refusal-names-line]` The deliver refusal does not change.** The issue's optional ask, naming the plan line, stays out of this slice: with the quoted arrow ignored the refusal cannot fire on it, and a line number needs a new field on `BranchClaim`.

### Open Questions

- [ ] `[question-shell-lines]` `scripts/check-shell-lines.sh` ratchets the shipped shell's line count, and the comment mask adds lines to `plot-plan-meta.sh`. The slice either removes an equal number of shell lines in the same change or the shell reads the claims through the existing `plot-slice-claims.mjs` bundle for `prs`. Recommendation: pay the lines inside the parser, as the claim-key change did on 2026-12-11.
- [ ] `[question-quoted-claims]` A real PR arrow written inside a comment would stop counting. One other plan, `2026-12-08-a-heading-slice-records-its-pr`, quotes `PR: #12` inside a tests comment as an example and claims no PR by it; no plan claims a PR inside a comment. The rule treats a comment as a note. Recommendation: accept, and say so in the plan-format docs.
- [ ] `[question-unbalanced-spans]` An unterminated backtick opens no span in both readers today. The corpus fixture pins that spelling in the domain and the shell alike.

## Slices

### The slice readers skip quoted arrows

- `bug/a-quoted-pr-arrow-names-no-pr` — `branchClaims`, `recordedSlicePrs`, `annotateSlicePr` and `plot-plan-meta.sh` read a PR arrow outside comments and code spans through one masking rule, and a corpus pair holds the agreement <!-- builds: the exported masking function in packages/domain/src/rules/cross-repo-reference.ts, its use in branchClaims, recordedSlicePrs and annotateSlicePr, slice-foreign-repo.ts importing it, the comment mask before extract_prs, note_claim and commit_list in skills/plot/scripts/plot-plan-meta.sh, a changeset --> <!-- tests: tests that fail before the change. packages/domain/test/cross-repo-reference.test.ts: a slice line whose tests comment quotes an owner/other#1 arrow and whose real PR is a short one reads that one reference and no foreign one (fails before: it reads owner/other#1); a backticked arrow reads none; a quoted cross-repo arrow does not turn a list item with an undeclared prefix into a claim. packages/domain/test/slice-pr-annotation.test.ts: a line that quotes an arrow in a comment takes the annotation. packages/domain/corpus/branch-claims.corpus.test.ts: the PRs of branchClaims and plot-plan-meta.sh agree over the estate and over the quoting fixture. packages/board/test/unit/deliverability.test.ts: a plan whose tests comment quotes owner/other#1 delivers on its own merged branch and asks no host about owner/other --> → #4173

## Notes

Created on 2026-12-11 from issue #4148. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the domain readers and the shell reader must change together, or the corpus pair fails between two slices.

**Docs to update:** the TSDoc of `branchClaims`, `crossRepoReferences` and the new masking function; the `prs` paragraph in the header of `plot-plan-meta.sh`; the plan-format notes that describe `→ #N`.

**Proposed MoSCoW tier:** Should. The defect refuses delivery of a plan whose work merged and misleads a person with a PR the plan never claimed; rewording the quoted example is a one-line workaround, and nothing merges or deletes wrongly.
