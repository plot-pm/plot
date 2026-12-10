# The unread-branch detector reads a branch token cleanly

> `plot-plan-meta.sh` reads the branch in `bug/foo.`, `**bug/foo**` and `"bug/foo"` as `bug/foo`, reads every branch token on an item and skips only the tokens a claim already reads, and documents the `<!-- moved -->` exclusion beside `<!-- deferred -->`, so section 24c reports each unclaimed branch item once and drops none to punctuation, markup or a claimed neighbour.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2859
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- A list item that names a branch at the end of a sentence (`- Umsetzung: bug/foo.`), in bold (`- **bug/foo** in ewz-kus-billing`) or in double quotes (`- "bug/foo" quoted`) reaches `unread_branch_items` with the branch `bug/foo` and refuses delivery like any other unread branch item.
- A list item whose every branch token a claim in the same plan already reads no longer reaches `unread_branch_items`, and the printed rewrite no longer asks for a second claim line. An item that names a claimed branch and an unclaimed one reports the unclaimed one.
- The parser header, the scan comment and `skills/plot-reconcile/SKILL.md` name `<!-- moved -->` beside `<!-- deferred: … -->` as the markers that exclude an item.

<!-- Board impact: none on the plan format, the plan template or the `docs/plans` layout. The board reads `unread_branch_items` through `PlanRecord.unreadBranchItems`; the field keeps its shape and loses the items whose every token a claim already reads. Section 24c of `plot-reconcile-scan.sh` prints fewer findings for the same plans. -->

## Motivation

Issue #2859 records the review findings on PR #2858 (`bug/deliver-reads-unread-branch-items`, head `2633e8f`): 0 HIGH, 4 MEDIUM, 4 LOW. Verified on `origin/main` at `13bfe341f` on 2026-12-10, and re-read at `4f27712ec` the same day, where the cited files are unchanged:

- **A trailing `.` or `**` drops the item. Holds.** `unread_branch_token` in `skills/plot/scripts/plot-plan-meta.sh:1074-1085` matches `[^ \t,)`:]+` after the prefix, so the token keeps trailing punctuation and markup. The `.` test (`index(rest, ".")`) skips `bug/foo.` as a file path, and the `*` test (`index(tok, "*")`) skips `bug/foo**` as a glob. Run on a scratch plan with the two lines `- Umsetzung: bug/foo.` and `- **bug/foo2** in repo`, the parser reports neither item and reports `- bug/ok-one in repo`. A double-quoted `"bug/foo"` reports the branch `bug/foo"`.
- **A claimed branch is reported. Holds.** `record_unread_branch_item` (`:1089-1096`) checks the line shape and the `deferred`/`moved` marker and never reads `branches`. Under `### X (Branch: bug/x)` the scratch line `- bug/x replaces the old reader` appears in `unread_branch_items`. `report_unread_pairs` then prints the rewrite "add a claim line" for a branch the plan claims (`plot-reconcile-scan.sh:1474-1476`), and `deliver` refuses `slices-unread` (`packages/domain/src/workflows/deliver.ts:210`) for it. An operator who adds the claim line that 24c asks for and keeps the prose item still sees the finding and the refusal.
- **The `moved` exclusion is undocumented. Holds.** The code excludes `<!-- moved -->` (`:1090`), and the field comment at `:246-262`, the section comment at `plot-reconcile-scan.sh:1459-1478` and `skills/plot-reconcile/SKILL.md:208` name `deferred` only. `extract_prs` and the branch-claim handler already treat `moved` as the same answer as `deferred` (`:886`).
- **SC2015 on 23 lines. Holds.** `plot-reconcile-scan.sh` carries 23 lines of the form `[ -n "$x" ] && printf '%b' "$x" || echo "  (none)"` (counted at `4f27712ec`; the triage said 24). See `[question-sc2015]` and `[decision-shell-lines-paid]`.

Findings dropped as no longer holding:

- **"24c reports after the delivery push" no longer holds.** #2877 (`bug/deliver-refuses-unread-branch-items`) merged: `deliverabilityOf` passes `plan.unreadBranchItems` (`packages/board/src/server/controllers/deliverability.ts:381`), `deliverable` refuses on it (`packages/domain/src/rules/deliverable.ts:274`) and `deliver` refuses `slices-unread` before the phase flip (`deliver.ts:201-211`). The text "delivery refuses until this line changes" is true.
- **"The pulse plan does not carry the field" no longer holds.** `PlanSchema` carries `unreadBranchItems` (`packages/domain/src/entities/fleet.ts:767`) and `test/reconcile/fleet.test.mjs:1381` asserts it on the pulse output.
- **"One parser test pins an exact repo-wide count" no longer holds.** The test asserts `hits` is empty over `docs/plans` (`test/reconcile/parser.test.mjs:3018-3027`), which is the gate, not a pinned total.
- **"24c lists Delivered and Released plans" is outside the four findings the triage asked for.** It stays with open question 3 of the reviewed plan.

**Shell and domain agree by construction.** The branch token is parsed in one place, the shell. The domain reads the `unread_branch_items` field through `plan-store-shell.ts:181` and counts items (`deliver.ts:201`, `deliverable.ts:274`), and no rule in `packages/domain/src` matches a prose branch token. No duplicate exists, so no corpus pair is owed under CLAUDE.md "A Shell Script Asks The Domain". The one test that holds the field across the seam is `packages/domain/corpus/plan-store.corpus.test.ts:63`, which compares the wire key with `PlanRecord.unreadBranchItems` and stays as it is.

**Measured blast radius.** Three panel jurors ran a scratch parser with this design over `origin/main:docs/plans` (861 plans, and 1720 plan files in one count that included subdirectories): 0 `unread_branch_items` before the change and 0 after. No delivery in this repository starts or stops refusing when the change lands. The measurement over an adopting project's plans, where issue #2859 comes from (`ewz-kus-billing`, German `Umsetzung:` lines and bold branch names), is not yet taken.

## Design

### Approach

- **`[decision-trailing-strip]` `unread_branch_token` strips trailing punctuation and markup before its file-path and glob tests.** After the match it removes a trailing run of `.`, `!`, `?`, `;`, `'`, `"`, `]`, `}` and `>` from the token. Inside the single-quoted awk program of `plot-plan-meta.sh` (`:387`), `'` is written `\047` and `"` is written `\042`; a literal `'` ends the bash string and breaks the whole script. `_` is not in the set: the boundary class `[^A-Za-z0-9_/-]` keeps `_bug/foo_` and `__bug/foo__` from matching the prefix at all, so a `_` strip never acts. A token that is empty after the prefix skips. The `.` test and the `*` test then run on the stripped token, so `bug/foo.` reads `bug/foo`, `"bug/foo"` reads `bug/foo`, and `docs/plans/x.md` and `bug/foo.bar` still skip. The reported `branch` is the stripped token.
- **`[decision-star-pair]` A trailing `*` run strips only where a `*` opens before the token.** Where the boundary character the match consumed ahead of the prefix is `*` (`**bug/foo**`, `*bug/foo*`), the strip set also takes a trailing `*` run. Otherwise every token that holds a `*` stays a glob and skips, as today: `bug/*`, `bug/foo-*`, `bug/fix*` and `bug/pref*` give no entry.
- **`[decision-claimed-excluded]` The claimed test applies per token, at emit time.** `unread_branch_token` returns every non-skipped branch token on the line in line order, separated by a space, and `record_unread_branch_item` stores that list in `unread_branch_item_branch`. `emit_record` builds the set of `branches` for the whole plan, because a claim can follow the item in its slice, and rewrites each item's `branch` to its first token that no claim reads. It drops an item only where every token on it is claimed. A deferred claim is a claim for this test. The field then means what `schema.ts` and `ports/plan-store.ts` already say: a branch no claim reads.
- **`[decision-per-token-claim]` Per token, not per item — the operator juror's finding stands.** Under a per-item filter, `- bug/x replaces the reader, see bug/y in billing` under a claim of `bug/x` is dropped whole, `bug/y` is never reported, delivery passes, and 24c prints its "(none — …)" line, which reads the same as a clean plan. The factory-fit juror found the per-item filter correct, but its fixtures held one branch per line and could not reach this case; that view loses.
- **`[decision-shell-lines-paid]` The slice pays its shell growth with a `print_or` helper in `plot-reconcile-scan.sh`.** `scripts/check-shell-lines.sh pr` refuses any growth of the command count of shipped shell. Measured at `4f27712ec`: `plot-plan-meta.sh` counts 919 commands, and the jurors' scratch implementations of this design counted 938 and 943 (+19 to +24). `plot-reconcile-scan.sh` counts 1821; replacing its 23 SC2015 lines with `print_or "$x" "<fallback>"` and adding the three-line helper `print_or() { if [ -n "$1" ]; then printf '%b' "$1"; else echo "$2"; fi; }` counts 1783 (−38). The slice is therefore within budget by about 14 commands, and `scripts/check-shell-lines.sh pr` passing is one of its tests. The helper's output equals the old lines' output on every successful `printf`. The severity question is decided as blocking, the correctness juror's rating; the factory-fit juror's rating as "the main factory gap" differs in degree only and leads to the same amendment.
- **`[decision-moved-documented]` The three texts name `<!-- moved -->` beside `<!-- deferred: … -->`.** The field comment in `plot-plan-meta.sh`, the 24c comment in `plot-reconcile-scan.sh`, and `skills/plot-reconcile/SKILL.md` say that either marker excludes an item. The code is unchanged.
- **`[decision-shell-only]` The change is shell and test only.** The wire field keeps its shape, so `PlanRecord`, `PlanSchema`, `deliver` and the corpus pair stay unchanged. A changeset names `plot` patch with `bumps: skills: plot-reconcile: patch`.
- **`[decision-links-out-of-scope]` A markdown link stays out of scope.** `[bug/foo](https://…)` reads `bug/foo](https` before and after, because the token runs to the `:` and no trailing character strips. A test pins that reading, so a later change to it is deliberate.

### Kept behaviour

- A claim line (`branch_claim_re`), a file path such as `docs/plans/x.md`, `idea/<plan>`, and a glob such as `bug/*`, `bug/foo-*` or `bug/fix*` give no `unread_branch_items` (`test/reconcile/parser.test.mjs:2977-2987`).
- A boundary character ahead of the prefix keeps `mifeature/x` from matching (`unread_branch_token`).
- The 3853 lines verbatim give six `unread_branch_items` and none for the `vnull` line (`parser.test.mjs:2911-2927`), and the German, French and `siehe` lines give one each (`:2972-2974`).
- A real plan in `docs/plans` gives no `unread_branch_items` (`parser.test.mjs:3018`).
- Section 24c stays above `== blocking sections end ==`, and its counter keeps the name `unread_branch_items=`.
- Each of the 23 sections that `print_or` serves prints the same text as before, findings or fallback.

### Open Questions

- [x] `[question-sc2015]` The 23 lines `[ -n "$x" ] && printf '%b' "$x" || echo "…"` in `plot-reconcile-scan.sh` run `echo` when `printf` fails, for example on a closed pipe. **Answer:** the alternative — one helper `print_or` that takes the text and the fallback, which replaces the 23 lines with 23 calls. It removes the SC2015 finding and pays this slice's shell growth (`[decision-shell-lines-paid]`).
- [ ] `[question-same-name-other-repo]` A plan can claim `bug/foo` in one repository and cite `bug/foo` in prose for another repository, where the claim does not read the cited branch. `[decision-claimed-excluded]` skips that token. Recommendation: accept, because the plan already names the branch in a claim and a same-name branch in two repositories is rare; no instance exists in `docs/plans` today.

## Slices

### Branch token

- `bug/unread-branch-token-strips-trailing-markup` — the parser strips trailing punctuation and paired markup from each token, reads every branch token on an item and reports the first one no claim reads, documents the `moved` marker, and pays its shell growth with `print_or` <!-- builds: unread_branch_token, record_unread_branch_item and emit_record in plot-plan-meta.sh, the field comment, the 24c comment and the print_or helper replacing the 23 SC2015 lines in plot-reconcile-scan.sh, skills/plot-reconcile/SKILL.md, a changeset --> <!-- tests: tests that fail before the change. test/reconcile/parser.test.mjs: a list item `- Umsetzung: bug/foo.` gives one unread_branch_items entry with branch bug/foo (fails before: none); `- **bug/foo** in repo` gives branch bug/foo (fails before: none); `- *bug/foo* italic` gives bug/foo (fails before: none); `- "bug/foo" quoted` gives bug/foo (fails before: bug/foo"); `- see bug/foo, then bug/bar)` gives bug/foo (kept behaviour, passes before); `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*`, `- every bug/fix* branch`, `- see bug/pref* for all` and `idea/x.` give none; `[bug/foo](https://x)` gives bug/foo](https (kept behaviour, pins the link reading); under `### X (Branch: bug/x)` the item `- bug/x replaces the old reader` gives none (fails before: one entry); under a claim of `bug/x` the item `- bug/x replaces the reader, see bug/y in billing` gives exactly one entry with branch bug/y (fails before: branch bug/x); `- bug/x and bug/w` with both claimed gives none; a claim line `- \`bug/y\` — repo: ...` followed by the item `- bug/y is cited here` gives none; a branch claimed in a later slice and cited earlier gives none, in two fixtures — heading dialect, the item under `### One (Branch: bug/v)` and the claim in a later `### Two (Branch: bug/w)` heading, and list dialect, the item before a later list claim line `- \`bug/w\` — ...` (a `### ` heading with no `Branch:` claims nothing and is not a fixture for this); an item naming `bug/z`, which no claim reads, still gives one entry. test/reconcile/scan-unread-branch-items.test.mjs: the scan over a plan with `- **bug/foo** in repo` prints the finding and counts unread_branch_items=1 (fails before: 0); the scan over a plan with a claim line for `bug/foo` and a prose item naming `bug/foo` prints `(none — every list item naming a branch is a claim or a deferral)` and counts unread_branch_items=0 (fails before: 1), so delivery no longer refuses `slices-unread` for it; the scan's 23 `print_or` sections print the same fallback text for an empty section. scripts/check-shell-lines.sh pr passes against the merge base. --> → TBD

## Notes

Created on 2026-12-10 from issue #2859, triaged the same day. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

Amended 2026-12-10 from panel round 1 (10 amendments).

**Docs to update:** the `unread_branch_items` field comment and the `unread_branch_token` comment in `plot-plan-meta.sh`; the 24c comment in `plot-reconcile-scan.sh`; the section 24c paragraph in `skills/plot-reconcile/SKILL.md`; a changeset with `bumps: skills: plot-reconcile: patch`. Rebuild the board bundle with `pnpm build:board` for local tests only and commit no generated bundle.

**Proposed MoSCoW tier:** Should.
