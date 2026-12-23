# Panel round 2: the-review-nits-of-october-are-fixed

Subject: `docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md` at `e57275c8d` (amended from round 1), verified against `origin/main` at `4f27712ec`. Commitment: `Position` over `proceed,amend,reject`. Lenses and rubric as in round 1, plus a check of the 14 round-1 amendments.

## Reconcile

`unanimous	amend	correctness,operator,factory-fit`

All three verdict files passed the gate on the first attempt (`plot-panel.mjs check`, exit 0). No juror was sent back.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| correctness | amend | Read only, `origin/main` at `4f27712ec`. Checked every item the round-1 moderation called wrong or test-passes-before, plus `rules/cross-repo-probe.ts` and `installIssueIndex`. Ran no tests (no `node_modules` in the worktree). Did not check the slice-3 prose findings or `challenge-the-plan`. |
| operator | amend | Read only. Read the refusal composition of `main-checkout-write.ts` including #4097's diff, `fleet.ts` issue paths, `plot-reject/SKILL.md` whole, `plot-sprint-release.sh`. Ran no tests. |
| factory-fit | amend | Read the cited code, ran `gh pr list --state open` and `gh pr view --json files` for all 15 open PRs, `plot-plan-meta.sh` on the plan, and the three plan checks (all exit 0). Ran no unit tests. |

## Agreement

All three jurors find the defects hold on `origin/main` at `4f27712ec` and the author's round-1 decisions sound: the `git notes --ref list add` correction and the `--sort` reconciliation hold (correctness, operator), and the `waits:` on #4097 parses and is the right protection (factory-fit, correctness). Three findings were reached independently by two or three lenses:

- The same-connector offline test cannot reach `fleet.ts:2672` as written: where `kept` holds rows, `offlineIssueRows` answers `'memory'` before `ticketPlansOf` runs. The case needs `kept` with no `rows` (two failed polls on one entry). Correctness, factory-fit, and operator (non-blocking).
- The domain slice's changeset must bump `plot: patch`: its rules ship through the `skills/plot/scripts/board/` bundles, #4097 bumps `plot: patch` for the same file, and 15 of the last 15 changesets touching `packages/domain/src/rules/` bump the `plot` skill. Operator, factory-fit.
- Citation fixes: `plan_delivery`, not `plot_delivery` (correctness, operator); `transitions/agent.ts:427-439` (correctness, factory-fit).

## Disagreements

1. **Were the round-1 amendments applied correctly?** Factory-fit finds all 14 applied. Correctness finds 4, 5, 6 applied with defects and 8 applied wrongly. Operator finds 10 incomplete. This is a difference of depth, not of reading: factory-fit checked that each amendment's text is present, and the other two checked whether the new text is true. Correctness and operator hold, because each names a concrete fault: amendment 8's new check ("the `gh` stub logs no call") fails after the fix too, because once `PLOT_HOST` is removed the Bitbucket miss falls through `rules/cross-repo-probe.ts` to `gh`; amendment 4 left `tracker-fixture.ts` under two contradictory claims (divisor by connector, and a test that it imports no `ISSUE_PAGE_ROWS`); amendment 5's premise ("`kept === null` means no read of this connector answered") is false for rows installed by `installIssueIndex`, which sets no `entry.issueConnector`; amendment 6 cites `:366` where the line is `:365`; amendment 10 missed step 7's summary line (`plot-reject/SKILL.md:167`).
2. **`[decision-offline-none]` after a fleetd stop.** Correctness offers two remedies: document that the first live poll after fleetd stops can clear same-source rows, or record `index.connector` in `entry.issueConnector` in `installIssueIndex` and test the handover. Operator's round-1 view, which won, wants same-connector rows kept; the second remedy is the one consistent with that decision. The author must choose and say so.
3. **What the unmarked refusal allows.** Operator alone found that `[decision-reset-lines]` leaves every unmarked refusal with one "Allowed:" line, the disposable-worktree re-cut, including the proven-skew refusal from which #2728 removed that sentence because it led #2725's agent around the refusal. Correctness checked `RESET_LINES` and found it correct; it did not read the skew composition. Not a conflict of readings, but a gap in correctness's scope that operator's finding fills.

## Shared blind spot check

For the second round, no juror ran a test: the worktree has no `node_modules`, and every fails-first claim is judged from reading. Two of round 2's faults (amendment 8's check and the offline tests) are fails-first errors that a run would show at once, so the author should run the slice tests before approval, or the brief must tell the implementing agent to prove each fails-first test red on `origin/main` before the fix. No juror has checked the slice-3 prose findings (`MANIFESTO.md`, `intro-to-using-plot.md`, `skills/plot/SKILL.md`, `board-entity-properties.md`, `review-status-rollout.md`, `challenge-the-plan`) in either round. Factory-fit also found that `Type: chore` parses as `""`, which no round-1 juror noticed: the field is outside every lens's subject, and only running the parser shows it.

## Remaining amendments

1. Set `Type:` to `bug` (`chore` is not in `PlanTypeSchema`, `rules/phase.ts:29`; `plot-plan-meta.sh:520` reads `""`).
2. `cross-host-pr-reference.test.mjs`: replace "the `gh` stub logs no call" with "the `bb` stub logs at least one call" while `PLOT_HOST=github` and `PLOT_HOST_FORCE_REST=1` are exported.
3. `offline-issue-rows-into.test.ts`: the earlier-connector case writes an index whose `source` matches the board's own and holds rows, with `withPlans: false`; the same-connector case runs two failed polls on one entry (plans readable, then `withPlans: false`) so `kept` holds no `rows` and the poll reaches `:2672`.
4. `[decision-offline-none]`: decide disagreement 2. Either record `index.connector` in `entry.issueConnector` in `installIssueIndex` and test the handover, or state that the first live poll after fleetd stops can clear same-source rows.
5. `[decision-gh-pages]`: resolve `tracker-fixture.ts`: it selects `GH_PAGE_ROWS` for `github` and `ISSUE_PAGE_ROWS` otherwise and its source test asserts it references `GH_PAGE_ROWS`, or it uses `GH_PAGE_ROWS` alone and the Approach says so.
6. `[decision-reset-lines]`: state what the proven-skew refusal allows, and add a test that a skewed `mainCheckoutWriteRefusal` contains no "disposable worktree".
7. `/plot-reject`: add step 7's summary line (`SKILL.md:167`) under the same `unaskable` rule; make `prs_merged_unaskable` an array of branch names and say whether `prs_merged` keeps the answered branches' numbers; state what to write where step 3 reads `found` and `pr-merge-dest` prints no line.
8. The domain slice's changeset: `plot: patch` under `bumps: skills:`.
9. Board slice summary: replace "the live-scan test proves the scan finished" with "the live-scan test fails when the scan fails", or add an assertion that the scan completed.
10. Small corrections: `plan-source.browser.test.ts:365`; `plan_delivery` (`plot-sprint-release.sh:132-144`); the `plot-plan-meta.sh` comment at `:1009-1011`; `transitions/agent.ts:427-439`; add `git tag -n3` to the read cases or say that `-n<num>` stays a write.
11. Notes: open PR #4115 edits `fleet.ts` with no hunk overlapping the board slice, but shifts its line numbers by about 20 if it merges first; the slice finds its edit points by the quoted text.
