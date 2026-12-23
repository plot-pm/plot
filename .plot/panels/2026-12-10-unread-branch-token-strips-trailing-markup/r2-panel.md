# Panel Round 2

Subject: `docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md` at `0e858c36b` (plan PR #4109, issue #2859), checked against `origin/main` at `4f27712ec` on 2026-12-10. The round-1 moderation is `panel.md`.

## Reconcile Answer

```
divided	proceed=correctness	amend=operator,factory-fit
```

All three verdicts passed the gate (`plot-panel.mjs check Position proceed,amend,reject <lens>`, exit 0) at the first attempt. No juror was sent back.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| correctness | proceed | Read and ran. Patched a scratch parser to the amended design and ran 20 fixtures before and after: every fails-first test fails before and passes after, every kept-behaviour test passes on both. Ran the full `parser.test.mjs` and `scan.test.mjs` on the patched parser and the `print_or` scan (346 of 346 pass). Counted the shell-lines gate: per-token parser 946 (+27), scan 1783 (−38). |
| operator | amend | Read and ran. Patched a scratch parser and ran the 3853 fixture (`LINES_3853`, one branch named across six repositories) plus one claim line: 6 items before, 0 after. Ran the 10 `unread_branch_items` parser tests (pass) and the 861-plan sweep (0 before and after). Ran typographic quotes: `„bug/de“` reads `bug/de“`. Counted the per-token parser at +31. |
| factory-fit | amend | Read and ran. Patched a scratch parser (27 of 27 parser tests, 284 of 284 scan tests pass). Counted the per-token parser at 949 (+30). Found that no current test asserts any of the 23 fallback strings and that a 24th SC2015 line exists at `plot-reconcile-scan.sh:2816` (`printf '%s\n'`). Listed open PRs: none touches the slice's files; #4111 edits `plot-plan-meta.sh:1017` in another function. |

## Round-1 Amendments

All three jurors found all 10 round-1 amendments applied, and verified each against the plan text and, where it changes behaviour, against a scratch run. All three found `[decision-per-token-claim]` right on its merits against the per-item filter.

## Disagreements

- **Whether the claimed-branch exclusion is safe to ship.** The operator juror found a silent pass that the per-token rule still allows: plan 3853 names one branch name across six repositories, so after one claim line for that name the amended filter treats every item as claimed, 24c prints its "(none — …)" line, and delivery passes with five repositories' branches unread. The correctness juror held `proceed` and did not test a same-name, multi-repository plan; its fixtures each claim a branch in one repository. The findings do not contradict each other, and the moderation takes the operator finding as standing, because it is the one failure in this round that a person reads as success, and it falsifies the plan's recommendation to accept `[question-same-name-other-repo]` as rare.
- **Severity of the stale shell-lines margin.** All three found the plan's "+19 to +24" and "about 14" measured on the per-item design; the per-token design counts +27 to +31, a net of −7 to −11. The correctness juror rated it non-blocking; the factory-fit juror asked for a checkable ceiling. All agree the slice still passes the gate and the figure must change.

## Shared Blind Spot

No juror ran the parser over an adopting project's plans, where issue #2859 comes from, so the round-1 blind spot stays open. The 3853 finding shows the risk is real: the adopting-project plan shape (one branch name in several repositories) is exactly the shape the claimed exclusion mishandles, and this repository's `docs/plans` holds no instance, so every 0-before-0-after sweep is blind to it. No juror checked the board's rendering of `unreadBranchItems`.

## Remaining Amendments

1. Close the 3853 silent pass: either restrict the claimed exclusion so that a claim excludes a token only where the item names no repository other than the claim's, or move `[decision-claimed-excluded]` and `[decision-per-token-claim]` into their own plan and ship the strip and the documentation alone. Add a fails-first test: `LINES_3853` plus one claim line of `BRANCH_3853` for one repository gives at least 5 `unread_branch_items`.
2. Answer `[question-same-name-other-repo]` with the 3853 evidence and tick it; it is not rare.
3. Reword the 24c fallback "(none — every list item naming a branch is a claim or a deferral)", which becomes untrue, to name every reason an item gives no finding, and update the scan test that pins it.
4. Replace "+19 to +24" and "about 14" in `[decision-shell-lines-paid]` with the per-token measurement (946 to 949, net −8 to −11), and state a ceiling the agent can check while it works (`plot-plan-meta.sh` at or below 957 with `print_or` landed).
5. Specify the `print_or` test: a direct helper test (empty text prints the fallback and a newline; non-empty prints the `%b` expansion with no newline added) and a scan fixture that names the unconditional sections it asserts; state that it passes before and after.
6. Correct the SC2015 note: 24 lines carry the shape, 23 with `printf '%b'` and one with `printf '%s\n'` at `plot-reconcile-scan.sh:2816`, which the slice leaves as it is.
7. Add typographic closing quotes (`“`, `”`, `»`, `’`, `›`) to the strip set as byte sequences with a test for `„bug/de“` and `«bug/ch»`, or state them out of scope beside `[decision-links-out-of-scope]` and pin the current reading.
8. Optional: pin `- **bug/foo**.` to `bug/foo`, and name `**bug/fix***` (a bold glob reads `bug/fix`) as a known residue in `[decision-star-pair]`.
