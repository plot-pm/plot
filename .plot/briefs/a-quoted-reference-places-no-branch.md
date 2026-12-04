## Implementation brief — a-foreign-branch-is-asked-of-its-own-host (slice: Quoted references)

- **Plan (canonical):** docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-quoted-reference-places-no-branch` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `plot/review` through the plan's `Review: pr` channel; CI is the authority for the suites

This is the third slice. The other two (`bug/delivery-asks-the-foreign-reference-first`, `docs/a-bare-foreign-branch-is-asked-here`) already have PRs and touch none of this slice's files. Nothing waits on this slice and it waits on none.

### What to build

`sliceForeignRepo` and `sliceForeignReference` (`packages/domain/src/rules/slice-foreign-repo.ts`) read a cross-repository reference with `line.matchAll(REFERENCE)` over the whole line (`:44`, `:75`). A native slice line that only quotes an example reference therefore reads as foreign. The failure case: `- \`bug/x\` — fix it <!-- tests: … `→ other/repo#7` … -->` places `bug/x` in `other/repo`, so the walk, the queue and the foreign PR store ask another repository about a branch that lives here. The prefix form already avoids this: it strips `COMMENT` (`:8`) from the description before it matches. The reference form does not.

The fix reads references from the line's text outside HTML comments and outside backticked code spans. Add one arrow helper in this file that returns the line with both removed, and make the two `matchAll(REFERENCE)` calls read its result. The claim token (`LIST_CLAIM`, the leading backticked branch) is not a reference and stays where it is. The prefix form keeps its own `COMMENT` strip. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Scope is the two functions the plan names.** `branchClaims` (`cross-repo-reference.ts:128`) and `ownLineNumbers` (`recorded-slice-prs.ts:10`) also run `matchAll(REFERENCE)` over the whole line and have the same quoted-reference gap. The plan does not name them, and changing `REFERENCE` or `branchClaims` moves what `plot-impl-status.sh` reads through `plot-slice-claims.mjs`. Leave both unchanged and report them in the PR body as a follow-up finding. Do not widen the slice.
- **No new tokenizer for Markdown.** A code span is a backtick run to the next backtick run of the same length on one line. An unterminated backtick strips nothing: an unreadable line keeps today's answer, and the gate never loosens on it. The branch token is a code span too, so strip after the claim token is consumed, or the helper must tolerate it.
- **A real arrow outside comments and spans still reads foreign.** `- \`feature/x\` — ship it → other/repo#12` returns `other/repo` as before, and the existing tests in `slice-foreign-repo.test.ts` hold the form.
- **A heading claim reads by its arrow only.** `### … (Branch: x) → other/repo#12` keeps that behaviour. A `(Branch: x)` parenthesis is not a code span.
- **Where `thisRepo` is `null`, the line reads foreign for any real reference.** That rule is unchanged (a missed claim costs one dispatch by a person; a false claim churns a ref in a repository that does not hold the work). The fix removes a false reference and does not alter that default.
- **A short `→ #N` still means this repository (or `homeRepo`).** Stripping quoted text must not turn a line that names `→ #N` outside the quote into a foreign one, or the reverse. The existing `refs.some(...)` early return (`:45`, `:76`) runs on the stripped text for that reason.
- **Absent is not false.** A line with no readable reference answers `null`; read the exit code, not the emptiness, in any shell check you add.

### Done when

The plan's slice `tests:` comment is the specification. The cases a naive fix passes without:

- A native slice line whose `<!-- tests: … -->` comment quotes `→ other/repo#7` reads `null` from `sliceForeignRepo` and `sliceForeignReference`: catches a fix that strips only code spans.
- The same reference inside a code span reads `null`: catches a fix that strips only comments.
- A line with a real arrow outside both, plus a quoted one inside a comment, returns the real one: catches a fix that blanks the whole line.
- A multi-line-free comment containing a backtick and an arrow, `<!-- see \`→ other/repo#7 -->` with the backtick unterminated, strips as a comment only: catches a span reader that runs across comment boundaries.
- Corpus and consumer tests that already name foreign lines (`foreign-pr-store`, `plan-walk-branches`, `queue`) still pass: catches an over-strip.

Plus: a changeset `.changeset/a-quoted-reference-places-no-branch.md` for `plot` (`patch`), description first and the `bumps:` block last; run `./scripts/check-changeset-packages.sh`. No shell is touched, so `scripts/check-shell-lines.sh` has nothing to pay. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` too. New functions are arrows, and the TSDoc states what the helper returns and how it fails, with no history. Commit no rebuilt board bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` on this branch's line in the plan's `## Slices`; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/slice-foreign-repo.ts`, `packages/domain/test/slice-foreign-repo.test.ts` and the changeset. Verified at dispatch on 2026-12-04: no open PR touches `slice-foreign-repo.ts` or `cross-repo-reference.ts`. The sibling slices own `packages/board/src/server/controllers/deliverability.ts`, `skills/plot/SKILL.md`, `skills/plot-idea/SKILL.md` and `skills/plot/templates/plan.md`. Do not edit `cross-repo-reference.ts` or `recorded-slice-prs.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
