# Panel Round 1

Subject: `docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md` (plan PR #4109, issue #2859), checked against `origin/main` at `f2cf27e5f` on 2026-12-10.

## Reconcile Answer

```
unanimous	amend	correctness,operator,factory-fit
```

All three verdicts passed the gate (`plot-panel.mjs check Position proceed,amend,reject <lens>`, exit 0) at the first attempt. No juror was sent back.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| correctness | amend | Read and ran. Patched a scratch copy of `plot-plan-meta.sh` to the plan's design, ran it over a scratch plan and over the repository's real plans (0 hits before and after), ran the 8 existing `unread_branch_items` parser tests (pass), and counted the shell-lines gate: `plot-plan-meta.sh` went from 919 to 943 counted commands. |
| operator | amend | Read and ran. Patched a scratch parser, ran it over 1720 plan files on `origin/main` (0 `unread_branch_items` before and after) and over a scratch plan. Read `deliver.ts` and found the refusal reason is `slices-unread` (`deliver.ts:210`), not the plan's `branches-unread`. |
| factory-fit | amend | Read and ran. Patched a scratch parser, ran it over 861 real plans (0 before and after) and over claim fixtures (heading, list, later slice, deferred). Listed open `Plan:` PRs and open PRs that touch the two scripts: #4111 edits `plot-plan-meta.sh` near line 1017, in another function, and does not collide. Did not run the parser tests against the patched code. |

## Agreements

- All three found the three defects true as stated on `origin/main`, with the cited file:lines correct.
- All three found that the strip set's `'` (and `"`) must be written as `\047` (and `\042`) inside the single-quoted awk program. Two jurors broke their first scratch parser exactly this way.
- Two jurors (correctness, factory-fit) found that the `scripts/check-shell-lines.sh pr` gate refuses the slice as planned: the change grows the shipped shell, and the plan names no lines that pay for the growth. An unattended agent meets this refusal only after it finishes the work.
- Two jurors (correctness, factory-fit) found that the new glob rule turns `bug/pref*`/`bug/fix*` into the branch `bug/pref`/`bug/fix`, which today is skipped as a glob and after the change refuses delivery.
- All three found that `_` in the strip set never acts: a leading `_` stops the prefix match, so `__bug/foo__` never reaches the strip.

## Disagreements

- **Whether the claimed-branch filter is safe.** The operator juror found a new defect that the other two did not test: `unread_branch_token` records only the first branch token on a line, so under a claim of `bug/x` the item `- bug/x replaces the reader, see bug/y in billing` is dropped whole, `bug/y` is never reported, delivery passes, and section 24c prints its "(none — …)" line, which reads the same as a clean plan. The factory-fit juror tested the filter for heading, list, later-slice and deferred claims and found it correct for single-token lines. The two findings do not contradict each other. The factory-fit fixtures held one branch per line and so could not reach the case. The moderation takes the operator finding as standing, because it is the one failure in this round that a person would read as success.
- **Severity of the shell-lines gate.** The correctness juror rated it blocking. The factory-fit juror rated it the main factory gap. The operator juror did not raise it. All three agree that the plan must name it.

## Shared Blind Spot

All three jurors measured the change against this repository's `docs/plans` and found 0 items before and after. Issue #2859 comes from a plan in an adopting project (`ewz-kus-billing`), where the German `Umsetzung:` lines and bold branch names occur. No juror ran the parser over an adopting project's plans, so the panel cannot say how many deliveries start or stop refusing there when the change lands. No juror checked the board's rendering of `unreadBranchItems` either. The plan states that the field keeps its shape, which makes that risk small.

## Amendments

1. Replace `branches-unread` with `slices-unread` everywhere in the plan (`deliver.ts:210`).
2. Apply `[decision-claimed-excluded]` per token rather than per item: drop an item only when every branch token on its line is claimed. This also requires `unread_branch_token` to read every token on the line, or the plan must state that it reads the first unclaimed one. Add a fails-first test for `- bug/x replaces the reader, see bug/y in billing` under a claim of `bug/x`, which must report `bug/y`.
3. Keep every token that holds a `*` that is not part of a markup pair as a glob. Strip a trailing `*` run only when a matching `*` run opens before the token (`**bug/foo**`). Add tests for `bug/fix*` and `bug/pref*`, which must give no entry.
4. Name the `scripts/check-shell-lines.sh pr` cost in the slice: either state which existing lines the slice removes to pay for its growth, or require a line-neutral change, so that the refusal does not reach the agent only at the end.
5. Remove `_` from the strip set, or name a token it acts on.
6. State in `[decision-trailing-strip]` that `'` and `"` are written as `\047` and `\042` inside the awk program.
7. Say which plan dialect the "branch claimed in a later slice" fixture uses: a `### ` heading with `(Branch: …)` or a list claim line. A heading with no `Branch:` claims nothing.
8. Add tests that pin `"bug/foo"` to `bug/foo`, and that `[bug/foo](https://…)` still gives `bug/foo](https`, or state that markdown links stay out of scope.
9. Add a scan or domain test that a claim plus a prose mention of the same branch does not refuse delivery.
10. Record in the plan that the change adds no finding over this repository's `docs/plans` (0 before and after, measured by three jurors), and name the adopting-project measurement as not yet taken.
