# Factory-fit verdict

Position: amend

## (a) The defect, against origin/main

The plan states the three defects truly on `origin/main` at `f2cf27e5f`. `unread_branch_token` (`skills/plot/scripts/plot-plan-meta.sh:1074-1085`) matches `[^ \t,)`:]+`, so `bug/foo.` fails the `.` test and `bug/foo**` fails the `*` test. `record_unread_branch_item` (`:1089-1096`) never reads `branches`. The field comment (`:246-262`) names `deferred` only, while `:1090` also excludes `moved`. A scratch run of the unmodified parser confirms each: `- Umsetzung: bug/foo.` and `- **bug/foo** in repo` give `[]`, and `- bug/x replaces the old reader` under `### X (Branch: bug/x)` gives `['bug/x']`. One more defect exists that the plan does not name and that its strip partly fixes: `- "bug/foo" quoted` reports the branch `bug/foo"` today.

## (b) The Approach

The claimed-branch filter at emit time is sound. A prototype over `branches` for the whole plan drops the item for a heading claim, a list claim, a claim in a later slice, and a deferred claim, and keeps an item that no claim reads. Over all 861 plans in `origin/main:docs/plans`, the original and the prototype parser both give zero `unread_branch_items`, so the gate test at `parser.test.mjs:3018` stays green and the slice cannot fail on a real plan outside its fixtures.

The trailing strip introduces one new defect. The plan says "A `*` run that follows `-` or `/` is a glob … as today", but today every token that holds `*` skips. Under the plan's rule, `- every bug/fix* branch` gives `bug/fix` (prototype output: before `[]`, after `['bug/fix']`). A prefix glob without a separator becomes an unread branch item, and 24c then refuses delivery for it. No real plan carries such a token today (grep over `docs/plans` found none), so the blast radius is future plans only, but the plan claims the old behaviour is kept and it is not.

Two smaller inaccuracies. `_` in the strip set is unreachable for the bold form `__bug/foo__`: the boundary class `[^A-Za-z0-9_/-]` excludes `_`, so the token never matches, before or after (prototype: `[]` both). And `]` in the strip set does not help a markdown link `[bug/foo](https://x)`, which reads `bug/foo](https` before and after, because the token runs to the `:`.

## (c) Slices and tests

One slice, one PR, is the right size: two awk functions, three comment edits, one changeset, and tests in two existing files. The tests are fails-first as written, and the plan names the "fails before" outcome for each new positive case. The open questions do not block: both carry a recommendation and no slice depends on either.

Two factory gaps remain. First, `scripts/check-shell-lines.sh pr` is a Local check and a CI gate, and it counts the lines of the awk program inside the shell file. The plan's change adds commands to `plot-plan-meta.sh` (prototype: 919 to 938 commands; a tidy implementation still adds roughly 5 to 10), and the plan names neither the cost nor where to pay it. The plan mentions the ratchet only inside `[question-sc2015]`. An unattended agent meets the refusal after the work is done and must choose unrelated shell lines to delete, which is a judgement the plan should make. Second, the awk program in `plot-plan-meta.sh` sits inside a single-quoted bash string, so the strip class with literal `'` and `"` is a bash syntax error (the first prototype failed with exactly that at `:1083`). An agent recovers from this, but the plan can name `\047` and `\042` in one clause.

No open plan PR collides. Of the 10 open `Plan:` PRs and 14 open PRs in total, none changes `plot-plan-meta.sh`, `plot-reconcile-scan.sh`, `skills/plot-reconcile/SKILL.md`, `parser.test.mjs` or `scan-unread-branch-items.test.mjs`. Plan PR #4111 (`the-review-nits-of-october-are-fixed`) has a slice that edits `plot-plan-meta.sh:1017` in `read_notes` (the `moved:` deferral reason), a different hunk from `:1074-1096` and `emit_record`, and it keeps its line count equal, so it does not compete for ratchet room. Plan PR #4104 names `plot-reconcile-scan.sh` only in an open question.

## (d) Amendments

1. Keep every token that holds a `*` outside a markup pair as a glob. Strip a trailing `*` run only where the character before the prefix is `*` (the bold or italic opener the boundary matched), and skip the token otherwise. Add the test `- every bug/fix* branch` gives no `unread_branch_items` beside `bug/*` and `bug/foo-*`, and add `- *bug/foo* italic` gives `bug/foo`. Change the Kept behaviour wording to "a token that holds `*` and has no `*` opener ahead of the prefix skips, as today".
2. State the `check-shell-lines.sh` cost in the slice: either name the lines in `plot-plan-meta.sh` or `plot-reconcile-scan.sh` the slice removes to stay at or below the merge base count, or design the two changes to be line-neutral (for example, fold the claimed-branch test into the existing `emit_pairs` call path). Add `scripts/check-shell-lines.sh pr` passing to the slice's tests note.
3. Drop `_` from the strip set, or state that `__bug/foo__` stays unread because the boundary class excludes `_`; do not add a test that implies it reads.
4. In `[decision-trailing-strip]`, say the strip class is written with `\047` and `\042` inside the single-quoted awk program.
5. Optional: add `- "bug/foo" quoted` gives `bug/foo` (before: `bug/foo"`) to the Changelog and the tests, because the strip fixes it and nothing else would pin it.

## Evidence

- Read the plan `docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md` in the panel worktree (head `5fd578ce3`).
- Read on `origin/main` (`f2cf27e5f`): `plot-plan-meta.sh:240-262`, `:1050-1100`, `:1370-1503`; `test/reconcile/parser.test.mjs:2890-3035`; the head of `test/reconcile/scan-unread-branch-items.test.mjs`; `skills/plot-reconcile/SKILL.md:205-211`; `scripts/check-shell-lines.sh`.
- Extracted `origin/main` `docs/plans`, `skills/plot/scripts` and `CLAUDE.md` into two mktemp directories with `git archive`, one holding the original parser and one a prototype of `[decision-trailing-strip]` and `[decision-claimed-excluded]`.
- Ran 20 scratch list items through both parsers. Results (original | prototype): `bug/foo.` `[]`|`bug/foo`; `**bug/foo**` `[]`|`bug/foo`; `bug/fix*` `[]`|`bug/fix`; `*bug/foo*` `[]`|`bug/foo`; `__bug/foo__` `[]`|`[]`; `"bug/foo"` `bug/foo"`|`bug/foo`; `[bug/foo](https://x)` `bug/foo](https`|same; `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*`, `bug/foo-**`, `idea/x.`, `bug/foo.md.` `[]`|`[]`; heading claim, list claim, later-slice claim and deferred claim each `[branch]`|`[]`.
- Ran both parsers over all 861 plans in `origin/main:docs/plans`: zero `unread_branch_items` from either.
- Counted commands with the `COUNT_AWK` program of `check-shell-lines.sh` under `LC_ALL=C`: original `plot-plan-meta.sh` 919, prototype 938.
- `gh pr list --search "Plan:" --state open` (10 PRs) and `gh pr list --state open --json files` (14 PRs): no PR changes the five files above. Fetched the eight other `idea/` plan branches and grepped their plans for the files and fields: only #4111 (`plot-plan-meta.sh:1017`) and #4104 (`plot-reconcile-scan.sh`, in an open question) name them.
- Did not run `node --test` on the parser tests, because they read the parser at the repository path and the worktree must stay unmodified. The mktemp directories are removed after this verdict.
