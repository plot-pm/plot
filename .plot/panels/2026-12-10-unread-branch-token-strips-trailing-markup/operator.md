# Operator juror

Position: amend

## (a) Defect stated truly

Yes, with one wrong name. All three code findings hold on origin/main `f2cf27e5f`; the four touched files (`plot-plan-meta.sh`, `plot-reconcile-scan.sh`, `skills/plot-reconcile/SKILL.md`, `deliver.ts`) are unchanged between the plan's base `13bfe341f` and origin/main. A scratch plan confirms that `- Umsetzung: bug/foo.` and `- **bug/foo2** in repo` give no `unread_branch_items` today, and that `- bug/x replaces ...` under a claim of `bug/x` gives one. The wrong name: the plan says `deliver` refuses `branches-unread` (Motivation, twice). No such reason exists. `deliver.ts:210` refuses `slices-unread`, with the text "cannot deliver: N branch item(s) no claim reads". An operator who greps a log or the refusal union for `branches-unread` finds nothing. The operator-facing gain is also real and worth stating: today, an operator who follows 24c's printed advice by adding a claim line for the branch, and keeps the prose item, still sees the finding and the refusal. The printed repair does not clear the finding it prints. `[decision-claimed-excluded]` closes that loop.

## (b) Approach without a new defect

`[decision-trailing-strip]` is sound. I applied an approximation of it to a scratch copy of the parser. It reads `bug/foo.` and `**bug/foo2**` as `bug/foo` and `bug/foo2`, and over all 1720 plan files on origin/main `docs/plans` it adds zero `unread_branch_items`. No in-flight delivery in this repository starts to refuse when the change lands. Two small points: `_` in the strip set never acts on italic markup, because a leading `_` is not a boundary character and `_bug/foo_` never matches; and the `'` in the strip set must be written as `\047` inside the single-quoted awk program, or the script stops parsing (my first scratch edit broke the whole parser this way).

`[decision-claimed-excluded]` adds a defect that an operator sees as success. `unread_branch_token` returns only the FIRST non-skipped token on a line. Measured on origin/main: under a claim of `bug/x`, the item `- bug/x replaces the reader in other-repo, see bug/y in billing` records one entry with branch `bug/x`; `bug/y` is never recorded. Today that wrong entry still blocks delivery, and the operator reads the line and finds `bug/y`. Under the plan, the emit-time filter drops the entry because `bug/x` is claimed, so `bug/y` is no longer reported anywhere, 24c prints "(none — every list item naming a branch is a claim or a deferral)", and `deliver` lets the plan through with `bug/y` unverified. That is the exact failure 24c exists to block (a branch named only in prose and never read), and nothing in the output distinguishes it from a clean plan. A line that names its own slice's branch and then a foreign one is the natural way to write a cross-repository dependency, so this is not a rare shape. `[question-same-name-other-repo]` names a narrower case and does not cover this one.

Rollback is plain: the change is shell and tests only, no generated bundle and no wire-shape change, so a revert of the one merge restores the old reading.

## (c) Slices and tests

One slice is the right size. The listed tests are fails-first where they say so, and the scan test file `test/reconcile/scan-unread-branch-items.test.mjs` exists on origin/main. Missing: a test for a line that names a claimed branch first and an unclaimed branch second. That test must give one entry for the unclaimed branch; it is what would catch the defect in (b). Also missing: the scan-level assertion that a claim plus a prose item for the same branch prints `(none ...)` AND that `deliver` (or the board's `deliverable`) no longer refuses, which is the operator-visible half of the fix. The test `- see bug/foo, then bug/bar)` gives bug/foo` passes before the change, so it is a kept-behaviour test, not a fails-first test, and the slice comment should not imply otherwise.

## (d) Amendments

1. Replace `branches-unread` with `slices-unread` in the Motivation (both occurrences), so the plan names the refusal an operator actually sees.
2. Change `[decision-claimed-excluded]` so the claimed test applies per token, not per item: `record_unread_branch_item` records every non-skipped token on the line (or the item's full token list), and `emit_record` emits the item with the first token no claim reads, dropping the item only when every token on it is claimed. State this rule in the decision.
3. Add to the slice's tests: under a claim of `bug/x`, `- bug/x replaces the reader, see bug/y in billing` gives exactly one entry with branch `bug/y` (fails against the plan as written; passes after amendment 2); and `- bug/x and bug/w` with both claimed gives none.
4. Add a scan or domain test that a plan with a claim line and a prose item for the same branch counts `unread_branch_items=0` and that `deliverable`/`deliver` does not refuse `slices-unread` for it, so the operator-visible effect is pinned, not only the parser field.
5. Record in Motivation the measurement that the strip adds zero `unread_branch_items` over `docs/plans` on origin/main, so a reviewer knows no in-flight delivery here starts to refuse; and drop `_` from the strip set or say why it stays, since it never acts on italic markup.

## Evidence

- Read the plan on the branch (`5fd578ce3`), and on origin/main `f2cf27e5f`: `plot-plan-meta.sh` lines 240-262, 760-805, 1059-1096, 1355-1500; `plot-reconcile-scan.sh` 1455-1480; `skills/plot-reconcile/SKILL.md` section 24c paragraph; `deliver.ts` 192-211 and the reason union; `test/reconcile/parser.test.mjs` 2975-2990.
- `git diff 13bfe341f origin/main --stat` over the four touched files: empty.
- `git grep branches-unread origin/main -- packages skills`: no hit; `deliver.ts:16,210` carry `slices-unread`.
- Ran origin/main's `plot-plan-meta.sh` on a scratch plan (claim `bug/x`; items `bug/x ... bug/y`, `bug/foo.`, `**bug/foo2**`, `_bug/ital_`): `branches ['bug/x']`, one unread item, branch `bug/x`, line naming `bug/y`; `bug/foo.`, `bug/foo2` and `_bug/ital_` unreported.
- Ran a scratch copy with the trailing strip applied (glob guard, strip set with `\047`, empty-rest guard): the same plan reports `bug/x`, `bug/foo`, `bug/foo2`; `_bug/ital_` still unreported.
- Ran both parsers over all 1720 `docs/plans/*.md` files from origin/main: total `unread_branch_items` 0 before and 0 after the strip.
- Scratch files were in a mktemp directory, removed after the run. No repository file other than this verdict was written.
