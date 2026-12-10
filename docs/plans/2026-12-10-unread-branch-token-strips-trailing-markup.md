# The unread-branch detector reads a branch token cleanly

> `plot-plan-meta.sh` reads the branch in `bug/foo.` and `**bug/foo**` as `bug/foo`, skips a branch that a claim already reads, and documents the `<!-- moved -->` exclusion beside `<!-- deferred -->`, so section 24c reports each unclaimed branch item once and drops none to punctuation or markup.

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

- A list item that names a branch at the end of a sentence (`- Umsetzung: bug/foo.`) or in bold (`- **bug/foo** in ewz-kus-billing`) reaches `unread_branch_items` and refuses delivery like any other unread branch item.
- A list item that names a branch which a claim in the same plan already reads no longer reaches `unread_branch_items`, and the printed rewrite no longer asks for a second claim line.
- The parser header, the scan comment and `skills/plot-reconcile/SKILL.md` name `<!-- moved -->` beside `<!-- deferred: … -->` as the markers that exclude an item.

<!-- Board impact: none on the plan format, the plan template or the `docs/plans` layout. The board reads `unread_branch_items` through `PlanRecord.unreadBranchItems`; the field keeps its shape and loses the items a claim already reads. Section 24c of `plot-reconcile-scan.sh` prints fewer findings for the same plans. -->

## Motivation

Issue #2859 records the review findings on PR #2858 (`bug/deliver-reads-unread-branch-items`, head `2633e8f`): 0 HIGH, 4 MEDIUM, 4 LOW. Verified on `origin/main` at `13bfe341f` on 2026-12-10:

- **A trailing `.` or `**` drops the item. Holds.** `unread_branch_token` in `skills/plot/scripts/plot-plan-meta.sh:1074-1085` matches `[^ \t,)`:]+` after the prefix, so the token keeps trailing punctuation and markup. The `.` test (`index(rest, ".")`) skips `bug/foo.` as a file path, and the `*` test (`index(tok, "*")`) skips `bug/foo**` as a glob. Run on a scratch plan with the two lines `- Umsetzung: bug/foo.` and `- **bug/foo2** in repo`, the parser reports neither item and reports `- bug/ok-one in repo`.
- **A claimed branch is reported. Holds.** `record_unread_branch_item` (`:1089-1096`) checks the line shape and the `deferred`/`moved` marker and never reads `branches`. Under `### X (Branch: bug/x)` the scratch line `- bug/x replaces the old reader` appears in `unread_branch_items`. `report_unread_pairs` then prints the rewrite "add a claim line" for a branch the plan claims (`plot-reconcile-scan.sh:1474-1476`), and `deliver` refuses `branches-unread` (`packages/domain/src/workflows/deliver.ts:201`) for it.
- **The `moved` exclusion is undocumented. Holds.** The code excludes `<!-- moved -->` (`:1090`), and the field comment at `:246-262`, the section comment at `plot-reconcile-scan.sh:1459-1478` and `skills/plot-reconcile/SKILL.md:208` name `deferred` only. `extract_prs` and the branch-claim handler already treat `moved` as the same answer as `deferred` (`:886`).
- **SC2015 on 24 lines. Holds as stated, and stays open.** `plot-reconcile-scan.sh` still carries 24 lines of the form `[ -n "$x" ] && printf '%b' "$x" || echo "  (none)"`. See `[question-sc2015]`.

Findings dropped as no longer holding:

- **"24c reports after the delivery push" no longer holds.** #2877 (`bug/deliver-refuses-unread-branch-items`) merged: `deliverabilityOf` passes `plan.unreadBranchItems` (`packages/board/src/server/controllers/deliverability.ts:381`), `deliverable` refuses on it (`packages/domain/src/rules/deliverable.ts:274`) and `deliver` refuses `branches-unread` before the phase flip (`deliver.ts:201`). The text "delivery refuses until this line changes" is true.
- **"The pulse plan does not carry the field" no longer holds.** `PlanSchema` carries `unreadBranchItems` (`packages/domain/src/entities/fleet.ts:767`) and `test/reconcile/fleet.test.mjs:1381` asserts it on the pulse output.
- **"One parser test pins an exact repo-wide count" no longer holds.** The test asserts `hits` is empty over `docs/plans` (`test/reconcile/parser.test.mjs:3018-3027`), which is the gate, not a pinned total.
- **"24c lists Delivered and Released plans" is outside the four findings the triage asked for.** It stays with open question 3 of the reviewed plan.

**Shell and domain agree by construction.** The branch token is parsed in one place, the shell. The domain reads the `unread_branch_items` field through `plan-store-shell.ts:181` and counts items (`deliver.ts:201`, `deliverable.ts:274`), and no rule in `packages/domain/src` matches a prose branch token. No duplicate exists, so no corpus pair is owed under CLAUDE.md "A Shell Script Asks The Domain". The one test that holds the field across the seam is `packages/domain/corpus/plan-store.corpus.test.ts:63`, which compares the wire key with `PlanRecord.unreadBranchItems` and stays as it is.

## Design

### Approach

- **`[decision-trailing-strip]` `unread_branch_token` strips trailing punctuation and markup before its file-path and glob tests.** After the match it removes a trailing run of `.`, `*`, `_`, `!`, `?`, `;`, `'`, `"`, `]`, `}` and `>` from the token. A `*` run that follows `-` or `/` is a glob (`bug/foo-*`, `bug/*`) and skips the token, as today. A token that is empty after the prefix skips. The `.` test and the `*` test then run on the stripped token, so `bug/foo.` reads `bug/foo`, `bug/foo**` reads `bug/foo`, and `docs/plans/x.md` and `bug/foo.bar` still skip. The reported `branch` is the stripped token.
- **`[decision-claimed-excluded]` `emit_record` drops an unread item whose branch a claim reads.** The filter runs at emit time, over `branches` for the whole plan, because a claim can follow the item in its slice. An item whose stripped token equals a claimed branch is not emitted, so the field means what `schema.ts` and `ports/plan-store.ts` already say: a branch no claim reads. A deferred claim is a claim for this test.
- **`[decision-moved-documented]` The three texts name `<!-- moved -->` beside `<!-- deferred: … -->`.** The field comment in `plot-plan-meta.sh`, the 24c comment in `plot-reconcile-scan.sh`, and `skills/plot-reconcile/SKILL.md` say that either marker excludes an item. The code is unchanged.
- **`[decision-shell-only]` The change is shell and test only.** The wire field keeps its shape, so `PlanRecord`, `PlanSchema`, `deliver` and the corpus pair stay unchanged. A changeset names `plot` patch with `bumps: skills: plot-reconcile: patch`.

### Kept behaviour

- A claim line (`branch_claim_re`), a file path such as `docs/plans/x.md`, `idea/<plan>`, and a glob such as `bug/*` or `bug/foo-*` give no `unread_branch_items` (`test/reconcile/parser.test.mjs:2977-2987`).
- A boundary character ahead of the prefix keeps `mifeature/x` from matching (`unread_branch_token`).
- The 3853 lines verbatim give six `unread_branch_items` and none for the `vnull` line (`parser.test.mjs:2911-2927`), and the German, French and `siehe` lines give one each (`:2972-2974`).
- A real plan in `docs/plans` gives no `unread_branch_items` (`parser.test.mjs:3018`).
- Section 24c stays above `== blocking sections end ==`, and its counter keeps the name `unread_branch_items=`.

### Open Questions

- [ ] `[question-sc2015]` The 24 lines `[ -n "$x" ] && printf '%b' "$x" || echo "…"` in `plot-reconcile-scan.sh` run `echo` when `printf` fails, for example on a closed pipe. `scripts/check-shell-lines.sh` ratchets the shell's line count, and the `if`/`else` form adds lines, so a repair pays against other lines. Recommendation: leave the idiom, because a failed `printf` on stdout ends the scan's output anyway, and plan no slice. Alternative: one helper `print_or` in the scan that takes the text and the fallback, which replaces 24 lines with 24 calls and adds one function.
- [ ] `[question-same-name-other-repo]` A plan can claim `bug/foo` in one repository and cite `bug/foo` in prose for another repository, where the claim does not read the cited branch. `[decision-claimed-excluded]` drops that item. Recommendation: accept, because the plan already names the branch in a claim and a same-name branch in two repositories is rare; no instance exists in `docs/plans` today.

## Slices

### Branch token

- `bug/unread-branch-token-strips-trailing-markup` — the parser strips trailing punctuation and markup from the token, drops an item whose branch a claim reads, and documents the `moved` marker <!-- builds: unread_branch_token and emit_record in plot-plan-meta.sh, the field comment, the 24c comment in plot-reconcile-scan.sh, skills/plot-reconcile/SKILL.md, a changeset --> <!-- tests: tests that fail before the change. test/reconcile/parser.test.mjs: a list item `- Umsetzung: bug/foo.` gives one unread_branch_items entry with branch bug/foo (fails before: none); `- **bug/foo** in repo` gives branch bug/foo (fails before: none); `- see bug/foo, then bug/bar)` gives bug/foo; `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*` and `idea/x.` give none; under `### X (Branch: bug/x)` the item `- bug/x replaces the old reader` gives none (fails before: one entry); a claim line `- \`bug/y\` — repo: ...` followed by the item `- bug/y is cited here` gives none; a branch claimed in a later slice and cited earlier gives none; an item naming `bug/z`, which no claim reads, still gives one entry. test/reconcile/scan-unread-branch-items.test.mjs: the scan over a plan with `- **bug/foo** in repo` prints the finding and counts unread_branch_items=1 (fails before: 0); the scan over a plan whose item names a claimed branch counts 0 --> → TBD

## Notes

Created on 2026-12-10 from issue #2859, triaged the same day. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Docs to update:** the `unread_branch_items` field comment and the `unread_branch_token` comment in `plot-plan-meta.sh`; the 24c comment in `plot-reconcile-scan.sh`; the section 24c paragraph in `skills/plot-reconcile/SKILL.md`; a changeset with `bumps: skills: plot-reconcile: patch`. Rebuild the board bundle with `pnpm build:board` for local tests only and commit no generated bundle.

**Proposed MoSCoW tier:** Should.
