# Correctness juror

Position: amend

## (a) Defect statement

The plan states the three defects truly against origin/main `f2cf27e5f`. `git diff 13bfe341f origin/main` is empty for `plot-plan-meta.sh`, `plot-reconcile-scan.sh`, `skills/plot-reconcile/SKILL.md`, `parser.test.mjs`, `scan-unread-branch-items.test.mjs`, `deliver.ts` and `deliverable.ts`, so the plan's base still describes main. Every cited file:line holds: `unread_branch_token` at `plot-plan-meta.sh:1074-1085` with the token class `[^ \t,)`:]+`, `record_unread_branch_item` at `:1089-1096` with the `deferred|moved` test and no read of `branches`, the field comment at `:246-262` naming only `deferred`, section 24c at `plot-reconcile-scan.sh:1459-1478`, `SKILL.md:208`, `deliver.ts:201`, `deliverable.ts:274`, `deliverability.ts:381`, `fleet.ts:767`, `fleet.test.mjs:1381`, `plan-store-shell.ts:181` and the corpus pair at `plan-store.corpus.test.ts:63`. A scratch run of the origin/main parser confirms the behaviour: `- Umsetzung: bug/foo.` and `- **bug/foo2** in repo` give no item, and `- bug/x replaces the old reader` under `### X (Branch: bug/x)` gives one item although `branches` is `['bug/x']`. The parser is the only producer of the field (`git grep` finds no second reader of a prose branch token in `packages/` or the shell), so the "no corpus pair owed" claim holds.

## (b) Approach

The two code changes fix the defects. A scratch implementation of `[decision-trailing-strip]` and `[decision-claimed-excluded]` on a copy of the origin/main parser reports `bug/foo` for `bug/foo.`, `bug/foo2` for `**bug/foo2**`, keeps skipping `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*` and `idea/x.`, drops the item that names the heading's own branch, and drops an item cited before a later list-dialect claim. Filtering at emit time over the whole plan's `branches` is correct, because `branches` holds both the heading claims (`:1452`) and the list claims (`:1386`) and is reset per file (`:566`). The patched parser gives zero `unread_branch_items` over all 861 plans in origin/main `docs/plans` (the same as unpatched), and 134 of 135 tests in `parser.test.mjs` pass against it; the one failure (`the plan templates document agent:`) comes from my scratch tree, which lacks `skills/plot/templates`, and does not touch this field. The corpus synthetic plan (`bug/the-absorbed-slice` under `Branch: bug/the-absorbing-slice`) still yields one item, so the corpus comparison stays non-vacuous. No layering rule is touched: the change is shell only and the wire shape is unchanged.

Three defects remain in the approach as written:

1. **The slice cannot pass `scripts/check-shell-lines.sh pr`.** That gate refuses any growth of the command count of shipped shell under `skills/`, with no allowance, and it is in `Local checks` and in CI. The awk body of `plot-plan-meta.sh` counts. My scratch implementation moved the file from 919 to 943 commands; a tidier one still adds several (a strip, a glob test, an empty test, and a filter loop in `emit_record`). The plan mentions the ratchet only for `[question-sc2015]` and names no lines this slice removes, so the slice as planned is refused at its first push.
2. **A trailing `*` after a letter changes meaning.** The current comment says "a name holding `*` is a glob". Under the design, `bug/pref*` (a prefix glob written without `-`) strips to `bug/pref` and is reported as an unread branch, which then refuses delivery. No current plan carries this shape (the 861-plan sweep is clean), but the design widens the detector past the bold case it aims at, and no test pins the choice.
3. **The `'` in the strip set cannot be written literally.** The awk program sits inside a single-quoted bash string (`plot-plan-meta.sh:387`); my first scratch patch with a literal `'` broke the whole script (`syntax error near unexpected token`). The implementer must write `\047`. This fails loudly in any test, so it is a note rather than a risk. Separately, `_` in the strip set does nothing for italic markup: the boundary class `[^A-Za-z0-9_/-]` makes `_bug/foo_` never match the prefix at all, so `_` only strips from a token like `bug/foo_`.

## (c) Slices and tests

One slice is the right size. The named tests are fails-first where the plan says so: on the origin/main parser `bug/foo.` and `**bug/foo**` give none, and the claimed-branch item gives one entry; after the change they give the expected answer. The `- see bug/foo, then bug/bar)` case already passes today and is correctly not marked fails-first. One fixture needs care: in the heading dialect, a list claim under a `### ` heading with no `Branch:` lands in `unread_heading_items`, not in `branches` (verified: `- \`bug/later\` — the claim` under `### Y` after a `(Branch: bug/x)` heading leaves `branches` as `['bug/x']`). The "claimed in a later slice and cited earlier" test passes only if the later claim is a list-dialect claim or a `(Branch: …)` heading; the plan does not say which, and a heading-dialect fixture with a branch-less heading would assert the wrong thing. No test pins the trailing-`*` decision (defect 2).

## (d) Amendments before approval

1. Add to the slice's builds how it pays for the shell growth under `scripts/check-shell-lines.sh pr`: name the shipped shell lines it removes, at least as many commands as it adds, or move the strip and filter out of the counted shell. Without this the slice is refused by a gate it cannot override.
2. Decide the trailing-`*` case explicitly: either strip a trailing `*` run only where an opening `*` run of the same length precedes the token (`**bug/foo**`), and otherwise skip it as a glob, or keep the stated rule and document that `bug/foo*` reads as `bug/foo`. Add a parser test for the chosen answer (`- see bug/pref* for all` gives none, or gives `bug/pref`).
3. State the dialect of the "claimed in a later slice" fixture (list claims under branch-less `### ` headings, or a `### Two (Branch: bug/w)` heading), so the test proves the emit-time filter and not the heading-dialect attribution.
4. Note in `[decision-trailing-strip]` that `'` is written as `\047` inside the single-quoted awk program, and drop `_` from the strip set or say what case it covers.

## Evidence

- Read the plan at `docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md` (worktree head `5fd578ce3`).
- `git diff --stat 13bfe341f origin/main -- <the seven cited files>`: empty.
- `git show origin/main:` for `plot-plan-meta.sh` (lines 240-265, 560-582, 790-802, 884-888, 1055-1121, 1375-1503), `plot-reconcile-scan.sh:1455-1480`, `SKILL.md:206-209`, `deliver.ts`, `deliverable.ts`, `deliverability.ts`, `fleet.ts`, `fleet.test.mjs:1340-1385`, `plan-store-shell.ts`, `plan-store.corpus.test.ts:60-65,140-175,390-406`, `scripts/check-shell-lines.sh:1-77`.
- `git grep unread_branch_items|unread_branch_token|unreadBranchItems` over origin/main: the parser is the only producer; consumers only count or map the field.
- Scratch tree from `git archive origin/main skills/plot/scripts docs/plans CLAUDE.md test/reconcile` in a mktemp directory; patched a copy of `plot-plan-meta.sh` with the plan's strip and emit-time filter.
- Fixture p1 (heading dialect): origin/main reports `bug/x`, `bug/foo3`, `bug/z`, `bug/later`; patched reports `bug/foo`, `bug/foo2`, `bug/foo3`, `bug/z`, `bug/later` (claim under a branch-less heading is not in `branches`), `bug/pref` (from `bug/pref*`).
- Fixture p2 (list dialect): origin/main reports `bug/y` and `bug/w` with both claimed; patched reports none.
- Sweep of 861 plans in origin/main `docs/plans` with both parsers: zero `unread_branch_items` each.
- `node --test test/reconcile/parser.test.mjs` against the patched parser (Node 26.13.1): 135 tests, 134 pass, 1 fail unrelated (templates missing from the scratch tree); the 8 `unread_branch_items` tests pass.
- `check-shell-lines.sh` count awk (`LC_ALL=C`) over the file: 919 commands on origin/main, 943 with the scratch patch.
- A first scratch patch with a literal `'` in the awk regex broke the script with a bash syntax error at line 1163.
- Removed the scratch directory after the runs.
