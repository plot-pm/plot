# Round 2 Juror: Correctness

Lens: correctness — does the amended design fix the defect on current origin/main code; are citations true; do the fails-first tests fail before and pass after; are the layering rules kept.

Subject: `docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md` at `0e858c36b`, checked against `origin/main` at `4f27712ec`.

Position: proceed

## (a) Defect And Citations

- All three defects hold on `origin/main` at `4f27712ec`. `plot-plan-meta.sh` on `origin/main` is byte-identical to the copy at `4f27712ec` the plan cites.
- `unread_branch_token` is at `plot-plan-meta.sh:1074-1085`, `record_unread_branch_item` at `:1089-1096`, the `moved` marker test at `:1090`, the field comment at `:246-262`, the `moved` note at `:886`, the awk program start at `:387`. All true.
- `plot-reconcile-scan.sh:1459-1478` (24c comment and call) and `:1474-1476` (the rewrite text) are true. The scan carries exactly 23 lines of the form `[ -n "$x" ] && printf '%b' "$x" || echo "…"`, the plan's count.
- `deliver.ts:201-211` refuses `slices-unread`; `deliverable.ts:274`, `deliverability.ts:381`, `fleet.ts:767`, `fleet.test.mjs:1381`, `plan-store-shell.ts:181`, `plan-store.corpus.test.ts:63`, `skills/plot-reconcile/SKILL.md:208`, and `parser.test.mjs:2911`, `:2972`, `:2977` are true. `parser.test.mjs:3018` lands one line inside the test that starts at `:3017`; that is close enough.
- `ports/plan-store.ts:64` documents the field as "names a branch no claim reads", so `[decision-claimed-excluded]` aligns the parser with the port's own contract.

## (b) Approach

I patched a scratch copy of `plot-plan-meta.sh` to the amended design (strip set with `\047`/`\042`, the `*` pair rule keyed on the consumed boundary character, every token returned space-separated, the per-token claimed filter in `emit_record`) and ran it against the unpatched copy over 20 fixtures.

| Fixture | Before | After |
|---|---|---|
| `- Umsetzung: bug/foo.` | none | `bug/foo` |
| `- **bug/foo** in repo` | none | `bug/foo` |
| `- *bug/foo* italic` | none | `bug/foo` |
| `- "bug/foo" quoted` | `bug/foo"` | `bug/foo` |
| `- 'bug/foo' quoted` | `bug/foo'` | `bug/foo` |
| `- see bug/foo, then bug/bar)` | `bug/foo` | `bug/foo` |
| `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*`, `bug/fix*`, `bug/pref*`, `idea/x.`, `**bug/***` | none | none |
| `[bug/foo](https://x)` | `bug/foo](https` | `bug/foo](https` |
| heading `bug/x`, item `- bug/x replaces the old reader` | `bug/x` | none |
| heading `bug/x`, item `- bug/x replaces the reader, see bug/y in billing` | `bug/x` | `bug/y` |
| headings `bug/x` and `bug/w`, item `- bug/x and bug/w` | `bug/x` | none |
| list claim `bug/y`, item `- bug/y is cited here` | `bug/y` | none |
| later-slice claim, heading dialect | `bug/w` | none |
| later-slice claim, list dialect | `bug/w` | none |
| deferred claim of `bug/d`, item citing `bug/d` | `bug/d` | none |
| unclaimed `bug/z` | `bug/z` | `bug/z` |

- Every fails-first test the slice names fails on the unpatched parser and passes on the patched one, and every kept-behaviour test passes on both. The design fixes all three defects.
- The 10 existing `unread_branch_items` parser tests pass on the patched parser, including the 3853, 3819, German/French and `docs/plans` = 0 tests.
- The three existing scan suites for 24, 24b and 24c pass with the patched parser and the `print_or` scan (11 of 11).
- One residue, not a new defect: `**bug/fix***` (a bold glob) reads `bug/fix`, because the pair rule cannot tell a closing `**` from a glob `*` plus `**`. No such line exists in `docs/plans`; the test list does not need it, but the `[decision-star-pair]` text could name it.
- Layering holds. The token is parsed in the shell only, no rule under `packages/domain/src` reads a prose branch token, and the wire field keeps its shape, so no corpus pair is owed under "A Shell Script Asks The Domain" and no adapter or port changes under "The Layering Rule".

## (c) Slices And Tests

- One slice is the right size: the parser change, the docs and the shell-lines payment ship together, and the payment cannot land in a separate slice without one of the two refusing the gate.
- Test-writing note for the agent: in the heading dialect a list claim line naming a branch other than the heading's goes to `unread_heading_items` and is not a claim. The fixture "`- bug/x and bug/w` with both claimed" therefore needs both branches claimed by `### … (Branch: …)` headings or both by list claim lines in the list dialect. My first fixture mixed the two and read `bug/w` as unread.

## Round-1 Amendments

1. Applied. `branches-unread` occurs 0 times; `slices-unread` is cited at `deliver.ts:210`.
2. Applied. `[decision-claimed-excluded]` reads every token and filters per token; the `bug/y` test is present and fails first.
3. Applied. `[decision-star-pair]` keys the `*` strip on a `*` boundary; `bug/fix*` and `bug/pref*` tests are present.
4. Applied. `[decision-shell-lines-paid]` names the payment and makes `check-shell-lines.sh pr` a test.
5. Applied. `_` is out of the strip set, with the reason.
6. Applied. `\047` and `\042` are named.
7. Applied. Both dialects are named, and the heading-with-no-`Branch:` case is excluded.
8. Applied. `"bug/foo"` and the link are pinned; links are out of scope.
9. Applied as a scan test. The domain reads the same field, so a scan count of 0 is the same reading `deliver` makes.
10. Applied under "Measured blast radius".

## Amender Decisions

- `[decision-per-token-claim]` is right on the merits. The fixture table above shows the per-item filter would drop `bug/y`, and the per-token filter reports it.
- `[question-sc2015]` is right. The script runs under `set -uo pipefail` with no `set -e` (`plot-reconcile-scan.sh:297`), so a failed `printf` inside `print_or` does not abort the scan, and the helper's output equals the old lines' output on every successful `printf`.
- `[decision-shell-lines-paid]`: the arithmetic holds. Under `LC_ALL=C` with the `COUNT_AWK` program: `plot-reconcile-scan.sh` counts 1821 on `origin/main` and 1783 after the 23 replacements plus a three-line helper (1775 plus 8); `plot-plan-meta.sh` counts 919. The plan's "+19 to +24" comes from round-1 scratch parsers of the per-item design. My per-token scratch counts 946 (+27), so the net is −11 rather than "about 14". The slice stays within budget; the margin figure in the plan is stale by about 3 to 8 commands.

## (d) Amendments

None blocks approval. Two are worth making in the same edit:

1. In `[decision-shell-lines-paid]`, replace "within budget by about 14 commands" with a figure measured on the per-token design (a scratch of it counts 946, net −11), or say the +19 to +24 figure was measured on the per-item design.
2. Section 24c's fallback text "(none — every list item naming a branch is a claim or a deferral)" becomes untrue after the change: a prose item naming a claimed branch is neither a claim nor a deferral, and it now prints that line. Reword it, for example "(none — every branch a list item names is claimed or deferred)", and update the scan test that pins the text.

## Evidence

**Read:** the juror brief; the plan at `0e858c36b`; `panel.md` and the three round-1 juror files; `git diff ea04a87df 0e858c36b` stat; `origin/main:skills/plot/scripts/plot-plan-meta.sh` lines 240-265, 380-420, 570-600, 790-805, 880-890, 1060-1100, 1370-1395, 1440-1500; `origin/main:skills/plot/scripts/plot-reconcile-scan.sh` lines 290-340 and 1455-1480, and the 23 SC2015 lines; `scripts/check-shell-lines.sh` lines 1-120; `deliver.ts:198-212`; the cited lines of `deliverable.ts`, `deliverability.ts`, `fleet.ts`, `fleet.test.mjs`, `plan-store-shell.ts`, `plan-store.corpus.test.ts`, `parser.test.mjs`, `ports/plan-store.ts`, `skills/plot-reconcile/SKILL.md`.

**Ran:** `git fetch -q origin main` (head `4f27712ec`); a diff of `plot-plan-meta.sh` at `4f27712ec` against `origin/main` (identical); `git archive origin/main skills/plot/scripts docs/plans CLAUDE.md test/reconcile skills/plot-reconcile .plot/templates package.json` into a `mktemp -d` directory; the `COUNT_AWK` program extracted from `check-shell-lines.sh`, under `LC_ALL=C`, over both scripts before and after; a scratch patch of `plot-plan-meta.sh` to the amended design (first attempt had a ternary-over-regex-literal bug, fixed; `bash -n` passes); a scratch `print_or` rewrite of `plot-reconcile-scan.sh` (23 replacements, `bash -n` passes); a Node fixture runner over 20 plans against the unpatched and patched parsers; `node --test` on the 10 `unread_branch_items` parser tests (10 pass) and on `scan-unread-branch-items`, `scan-unread-heading-items` and `scan-unread-headings` (11 pass). The full `scan.test.mjs` and `parser.test.mjs` on the patched scratch: 345 pass, 1 fail. The one failure ("the plan templates document `agent:`") came from my archive, which left out `skills/plot/templates/plan.md`. After I extracted that directory into the scratch, the test passes. All 346 pass on the patched parser and the `print_or` scan.
