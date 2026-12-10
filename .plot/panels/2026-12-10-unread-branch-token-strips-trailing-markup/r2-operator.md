# Operator juror, round 2

Position: amend

Lens: what a person who runs the fleet and the board sees before and after the change, the wording of findings and refusals, and whether a failure can read as success.

## (a) Defect stated truly

Yes. `origin/main` is `4f27712ec`. The cited lines hold: `unread_branch_token` at `plot-plan-meta.sh:1074-1085`, `record_unread_branch_item` at `:1089-1096` with the `deferred|moved` test at `:1090`, the emit at `:800`, the 24c section at `plot-reconcile-scan.sh:1456-1478`, and `deliver.ts:201-211` refusing `slices-unread`. On a scratch plan the current parser drops `- Umsetzung: bug/foo.`, `- **bug/foo2** in repo` and `- *bug/foo3* italic`, reports `"bug/foo4"` as `bug/foo4"`, and reports `- bug/x replaces the old reader` under `### One (Branch: bug/x)`. The plan names `slices-unread` and no longer names `branches-unread` (0 hits).

## (b) Approach

I patched a scratch copy of `plot-plan-meta.sh` to the amended design: the trailing strip with `\047` and `\042`, the `*` strip only after a `*` boundary, every token returned in line order, and an emit-time per-token claim filter over the whole plan's `branches`. The 10 existing `unread_branch_items` parser tests pass on both the original and the patched parser. Over the 861 plans in `origin/main:docs/plans` both give 0 items. On my scratch plan the patched parser reads `bug/foo`, `bug/foo2`, `bug/foo3` and `bug/foo4`. It reports `bug/y` for `- bug/x replaces the reader, see bug/y in billing`, and it drops `- bug/x replaces the old reader` and `- bug/x and bug/w`. It keeps `docs/plans/x.md`, `bug/foo.bar`, `bug/fix*`, `bug/pref*`, `bug/*`, `bug/foo-*` and `idea/x.` out, and it keeps `[bug/link](https://x)` as `bug/link](https`. The strip, the glob rule and the per-token rule work as written.

**A new silent pass: the per-token claim test breaks the incident that 24c exists for.** The parser test's own fixture comment says it: "ewz-kus-portal plan 3853 names one branch across six repositories in six such items" (`parser.test.mjs:2894-2899`, `BRANCH_3853`). Today 24c prints six findings for those lines and gives the operator the rewrite "either a claim line (- `infra/EWZKUS-3853-monotonie-waechter` — <repo>: …) or <!-- deferred -->". Suppose the operator follows that advice once and adds one claim line for `ewz-kus-contracts`. I ran this. The current parser still reports 6 items. The amended parser reports 0, so 24c prints "(none — every list item naming a branch is a claim or a deferral)" and `deliver` passes with five of the six repositories' branches never read. A plan can carry the same branch name in two claim lines for two repositories (I measured `branches: ['bug/s']`, `prs: [1, 2]` on such a plan), so the correct repair exists. The amended filter removes the pressure to make it after the first claim line. The amended filter also makes 24c's own repair advice into the step that hides the defect. `[question-same-name-other-repo]` calls this case rare, with "no instance exists in `docs/plans` today". This repository holds single-repository plans. The case comes from the adopting project that issue #2859 also comes from, and that project's motivating plan is exactly this shape. The question is unticked. Its recommendation ("accept") must not be ticked as written.

**The 24c fallback wording becomes false.** After the change, "(none — every list item naming a branch is a claim or a deferral)" also prints for a plan whose prose items name only claimed branches. Those items are neither claims nor deferrals. The slice's scan test asserts this exact text for that case, so the test pins the wrong sentence. The text names neither `<!-- moved -->` nor the claimed case, although the plan now documents `moved` everywhere else.

**Typographic quotes are not in the strip set.** The issue's project writes German. Both parsers report `„bug/de“` as `bug/de“` and `«bug/ch» zitiert.` as `bug/ch»`. This over-reports, so the failure is loud and not silent. But after the change, a prose `«bug/x»` under a claim of `bug/x` keeps refusing delivery with a branch name the operator cannot find in any claim, and the printed rewrite proposes a claim line for `bug/x»`. The plan neither covers this case nor declares it out of scope, as it does for links.

## (c) Slices and tests

One slice is the right size, and the named tests fail before the change where they say so. The list-dialect later-claim fixture behaves as the plan says: before the change it reports `bug/w`, after the change it reports nothing. A list claim line placed under a heading-dialect section claims nothing (I measured `bug/v` absent from `branches`), so the plan does right to separate the two fixtures. No test covers the 3853 lines plus one claim, which is the case in (b).

## Round-1 amendments

1. `slices-unread`: applied.
2. Per token: applied, with the fails-first test for `bug/y`. Applied correctly against round 1's case. It opens the 3853 case in (b).
3. `*` pair: applied, with the `bug/fix*` and `bug/pref*` tests. Correct on my scratch run.
4. Shell-lines cost: applied as `[decision-shell-lines-paid]`.
5. `_`: removed, with the reason stated. Correct.
6. `\047`/`\042`: stated. Correct. A literal `'` breaks the script.
7. Fixture dialect: stated, both dialects. Correct.
8. Quote and link tests: applied.
9. Scan test, claim plus prose gives 0: applied, but it asserts the fallback sentence that (b) shows is now false.
10. Blast radius recorded, adopting-project measure named as not taken: applied.

## Decisions taken by the amender

- `[decision-per-token-claim]`: right against round 1's case, and incomplete. Per token, the filter still treats a branch name as one branch across repositories, and that is the 3853 shape.
- `[decision-shell-lines-paid]`: the arithmetic holds. With `COUNT_AWK` under `LC_ALL=C`, `plot-reconcile-scan.sh` counts 1821. The 23 lines rewritten as `print_or` calls count 1775. The helper counts 7 as one line or 8 as three lines, so the total is 1782 or 1783 (−38 or −39). `plot-plan-meta.sh` counts 919. My implementation of the AMENDED design counts 950 (+31). The plan's "+19 to +24" comes from round-1 scratch builds of the per-item design. The margin is therefore about 7, not about 14. The slice still passes, and the gate test in the slice catches any overrun.
- `[question-sc2015]`: sound. The scan runs `set -uo pipefail` without `-e`, so moving the test into a function changes no exit behaviour. Output differs only where `printf` fails, and there the old form printed both the findings and the "(none)" line.

## (d) Amendments

1. Close the 3853 silent pass before approval. Either restrict the claimed exclusion so that a claim excludes an item only where the item names no repository other than the claim's (for example, where the claim's repository word appears on the item, or where the claim names no repository and the item sits in the claim's own slice). Or move `[decision-claimed-excluded]` and `[decision-per-token-claim]` out of this slice into their own plan and ship the strip and the documentation alone. Add a fails-first test either way: the 3853 lines (`LINES_3853`) plus one claim line of `BRANCH_3853` for `ewz-kus-contracts` must give at least 5 `unread_branch_items` (the amended design gives 0).
2. Answer `[question-same-name-other-repo]` with the 3853 evidence and tick it. It must not be accepted as rare.
3. Change the 24c fallback sentence to name every reason an item gives no finding, for example "(none — every list item naming a branch is a claim, a deferral, a move, or names only claimed branches)". Change the scan test to assert the new sentence.
4. Add `“`, `”`, `»`, `’` (and the closing `‹›` forms) to the strip set as byte sequences, with a test for `„bug/de“` and `«bug/ch»`. Otherwise state typographic quotes out of scope beside `[decision-links-out-of-scope]` and pin the current reading with a test.
5. Replace "+19 to +24" and "about 14" in `[decision-shell-lines-paid]` with a measure of the amended design, or state that the margin comes from a different design.

## Evidence

**Read:** the plan at `0e858c36b`; round-1 `panel.md` and `operator.md`; on `origin/main` `4f27712ec`: `plot-plan-meta.sh` `:1059-1096`, `:1370-1395`, `:1440-1502`, `:406-411`, `:795-802`, the `emit_record` signature; `plot-reconcile-scan.sh` `:1455-1520` and the 23 SC2015 lines; `scripts/check-shell-lines.sh` header and `COUNT_AWK`; `deliver.ts:198-212`; `skills/plot-reconcile/SKILL.md:205-210`; `test/reconcile/parser.test.mjs:2880-2990`.

**Ran:** `git fetch -q origin main`; `git archive origin/main skills/plot/scripts docs/plans CLAUDE.md test/reconcile scripts` into a `mktemp -d` directory; `COUNT_AWK` under `LC_ALL=C` on both scripts (919, 1821), on a `perl` rewrite of the 23 lines to `print_or` (1775), on one-line, three-line and seven-line helpers (7, 8, 8), and on my patched parser (950); `grep -c branches-unread` on the plan (0); the original and patched parser on a 20-item scratch plan, on the 3853 lines plus one claim (6 before, 0 after), on a list-dialect later-claim plan, and on a plan with two same-name claims; the 10 `unread_branch_items` parser tests under Node 26.13.1 against both parsers (10 of 10 pass each); both parsers over 861 plans in `docs/plans` (0 and 0). I wrote no repository file other than this verdict. I removed the scratch directory after the run.
