# Panel: a-plan-names-its-shape-and-what-it-keeps

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit). All three read the plan, the story and the cited code on `origin/main`; correctness ran `duplicateBuilds`' rule over all 752 slices and the shape read over the four Released plans with body `shape:` lines; operator counted plan files and `builds:` values. None ran the project's tests. All three found the citations correct and the `shape-` panel within `/plot-panel`'s contract.

## What all three found

- **Unattended authoring is undefined (operator, factory-fit; correctness via the blind copy).** The factory writes its plans through the `Idea command` under `PLOT_UNATTENDED=1`, and the plan asks only for "a PLOT-UNASKED default that proceeds". If that default writes no letter and `None` for kept behaviour, the fix for the 44% Feature Overlap class is missing from exactly the plans that produced those fixes, and the prospective test has nothing to read. The plan must say that an unattended author writes its own `Shape:` line and drafts `### Kept behaviour` from the code its slices touch, and what it writes when it cannot.
- **The duplicate-builds check would have found nothing (all three).** 0 shared names across 752 slices in 328 plans (correctness) and 851 plans with 774 annotations (operator). It is cheap and worth keeping; the plan must state the zero baseline so its absence of findings is not read as success.
- **The lens slice's "fails before" test already passes (all three).** `panel.test.ts:200-266` validates a second commitment label today; the slice needs a test that fails before it.

## Where they add to each other

- correctness: the branch-annotation read copies `builds:` and so takes the last marker on a line without masking backticks (`plot-plan-meta.sh:454-458`, `:951`) — on this plan, the `-field` slice reads as shape `A` and the `-blind` slice as `…`, from examples inside test annotations. Both the awk read and `blindPlanText` must run over `mask_code`, and as an undeclared duplicate the pair needs a corpus test asserting every plan's blind copy reads `shape: NONE`. The shell-line cost is underestimated: the `rounds` read the plan cites at about six commands is about 13, and the shape read needs 12–15, with no saving named; nothing in this plan reads `shape` from shell, so the read can move into a domain rule shared with `blindPlanText`.
- correctness and operator: the juror is blind only by instruction — the original plan sits at the same basename in `docs/plans/`, the idea branch's history holds the `Shape:` line, and the other jurors' files may quote it. Brief it to stay out of those places, run the shape panel first, record when a verdict cites the original, and have the caller (not the juror) run `duplicate-builds` on the blind copy.
- operator: about 12 plan files a day; each Draft round gains a juror. Say whether the attended interview path also runs the shape lens, what a refused shape juror does to the round (record and continue fits a check that gates nothing), and where the juror's cost is recorded.
- factory-fit: define the prospective test before any letter is recorded — the blind juror's letter as primary (kappa 0.80 was blind against blind), Fisher's test per plan, a minimum sample of about 64 O plans or 245 plans in all, and author-against-juror agreement recorded because step 3 gates on that pair. The juror letter exists only where a panel runs (252 panel directories against 668 plans), so realistic gain is nearer 2% of factory PRs than the 6% ceiling. The before/after baseline does not exist yet: name the story's review-log classification as the baseline and say what one sprint's number cannot show. The README row for `plot-plan-checks.mjs` is required (`check-helper-table.sh:135-140`), and light plans need a weight rule to write `None: <reason>`.

## A shared blind spot

All three examined how letters are recorded. None asked who reads them before step 3 lands: with nothing gated and no report, the letters accumulate in plan files and panel directories with no rollup, and the prospective test is a query nobody has written. The plan should name the reader — a script or bundle that tallies author and juror letters per plan against the route record — so the test can be run, not only fed.

## Required amendments

1. Define unattended authoring: the `Idea command` writes its own `Shape:` line and drafts `### Kept behaviour` from the code its slices touch, with a named outcome when it cannot.
2. Define the prospective test now: blind juror letter primary, the analysis, the minimum sample, author-versus-juror agreement recorded, the baseline named, and a tally that reads the letters.
3. Mask code in both the shape read and the blind strip; add the corpus test for the pair; or move the shape read into a domain rule and skip the shell cost.
4. Restate the shell-line cost truthfully and name the saving, or remove the shell read.
5. State the juror's blindness limits and brief it accordingly; run the shape panel first; the caller runs `duplicate-builds`.
6. State coverage and cost: whether interview reviews run the lens, what a refused shape juror does, where cost is recorded, and the realistic gain.
7. State the zero baseline of duplicate-builds; replace the passing lens test; add the README row; add a weight rule for light plans.

Verdicts: `correctness.md`, `operator.md`, `factory-fit.md` in this directory.
