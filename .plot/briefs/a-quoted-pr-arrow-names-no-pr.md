## Implementation brief — a-quoted-pr-arrow-names-no-pr

- **Plan (canonical):** docs/plans/2026-12-11-a-quoted-pr-arrow-names-no-pr.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4158 merged
- **Branch:** `bug/a-quoted-pr-arrow-names-no-pr` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `plot/review` through the plan's `Review: pr` channel; CI is the authority for the suites

One slice. Nothing waits on it and it waits on nothing.

### What to build

Issue #4148: plan `unread-branch-token-strips-trailing-markup` could not be delivered. Its slice line's `<!-- tests: … -->` comment quoted `→ owner/ewz-kus-contracts#1`, `branchClaims` read that as the slice's PR, `deliverabilityOf` (`packages/board/src/server/controllers/deliverability.ts:307`) asked the host about it, and `plot-deliver-command.mjs` refused with `cannot tell whether 1 branch(es) merged`. The real PR (#4145) had merged.

The fix is one masking rule that every reader of a slice line's PR arrow uses:

- Move `unquoted` from `packages/domain/src/rules/slice-foreign-repo.ts:24` to `rules/cross-repo-reference.ts` as an exported arrow with TSDoc. Comments go first, then terminated code spans, exactly as today. `slice-foreign-repo.ts` imports it.
- `branchClaims` applies `REFERENCE` (`cross-repo-reference.ts:128`) and the `CROSS_REPO_REFERENCE` claim test (`:122`) to the masked text. `LIST_CLAIM` and `HEADING_CLAIM` still read the raw line, because a claim is a backticked token.
- `recordedSlicePrs` (`rules/recorded-slice-prs.ts:10`) and the `PR_ANNOTATION` tests in `annotateSlicePr` (`rules/slice-pr-annotation.ts:93`, `:100`) read the masked text.
- `skills/plot/scripts/plot-plan-meta.sh` masks comments before `extract_prs` (`:1068`), `note_claim` (`:1131`) and `commit_list` (`:1008`) read the line. `mask_code` (`:493`) already strips code spans; a comment mask joins it. The `deferred` and `moved` markers keep reading the raw line, because they are comments by design.
- `corpus/branch-claims.corpus.test.ts` gains a PR comparison between `branchClaims` and `plot-plan-meta.sh` over the plan estate, plus a fixture whose slice line quotes an arrow in a comment and in a code span.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **One masking function, exported from the domain; the shell duplicates it and a corpus test holds the pair.** CLAUDE.md "A Shell Script Asks The Domain" allows the duplicate only with that test. `plot-plan-meta.sh` runs once per plan read by many scripts, so it does not call a bundle for this.
- **The deliver refusal does not change.** The issue's optional ask, naming the plan line in the refusal, is out: with the quoted arrow ignored the refusal cannot fire on it, and a line number needs a new field on `BranchClaim`.
- **A real arrow inside a comment stops counting.** No plan claims a PR inside a comment (measured by the plan on 2026-12-11). Accept it and say so in the plan-format notes that describe `→ #N`.
- **An unterminated backtick opens no span, in the domain and in the shell.** The corpus fixture pins that spelling in both.
- **Shell lines are paid for inside the parser.** `scripts/check-shell-lines.sh` ratchets shipped shell against the merge base and counts commands, not lines: joining statements with `;` or `&&` pays nothing. The comment mask adds lines to `plot-plan-meta.sh`, so remove an equal number of commands in the same change, as the claim-key change did on 2026-12-11. The gate stores no number and has no override.
- **`sliceForeignReference` already holds the rule** through the private `unquoted` (commit `019a7f6a1`). After the move its behaviour must not change.
- Rules carried over: absent is not false, and read exit codes, not emptiness.

### Done when

The plan's slice `tests:` comment is the specification. Tests that fail before the change:

- `packages/domain/test/cross-repo-reference.test.ts`: a slice line whose tests comment quotes `owner/other#1` and whose real PR is a short one reads that one reference and no foreign one (fails before: it reads `owner/other#1`); a backticked arrow reads none; a quoted cross-repo arrow does not turn a list item with an undeclared prefix into a claim.
- `packages/domain/test/slice-pr-annotation.test.ts`: a line that quotes an arrow in a comment takes the annotation instead of refusing `already-annotated`.
- `packages/domain/corpus/branch-claims.corpus.test.ts`: the PRs of `branchClaims` and `plot-plan-meta.sh` agree over the estate and over the quoting fixture. A disagreement names both answers and the subject.
- `packages/board/test/unit/deliverability.test.ts`: a plan whose tests comment quotes `owner/other#1` delivers on its own merged branch and asks no host about `owner/other`.

Plus: a changeset for `plot` (`patch`), description first and the `bumps:` block last; run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` too, because the root typecheck skips the domain package. `scripts/check-shell-lines.sh` applies, as above. New functions are arrows; TSDoc states what the function returns and how it fails, with no history. Update the TSDoc of `branchClaims`, `crossRepoReferences` and the new function, the `prs` paragraph in the header of `plot-plan-meta.sh`, and the plan-format notes for `→ #N`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`; it records `→ #<number>` in the plan. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the five domain rule files named above, `plot-plan-meta.sh`, the four test files above, and the changeset. Do not commit a rebuilt board bundle. Before dispatch, no open PR touches `cross-repo-reference.ts`, `recorded-slice-prs.ts`, `slice-pr-annotation.ts`, `slice-foreign-repo.ts` or `plot-plan-meta.sh`; re-check with `gh pr list` if the branch sits long.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
