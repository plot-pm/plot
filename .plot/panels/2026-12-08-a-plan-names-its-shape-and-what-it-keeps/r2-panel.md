# Panel round 2: a-plan-names-its-shape-and-what-it-keeps

Reconciled 2026-12-08. Mechanism: `divided` — amend (correctness, operator), proceed (factory-fit), on the plan as amended at `a784a3ffc`. All three confirmed that the seven round-1 amendments hold and the citations match. correctness modelled the shape read over all 851 plans with code masked (no shape value anywhere, as the plan claims); factory-fit counted plan arrivals and Draft reviews on `origin/main`. None ran the project's tests.

## The disagreement

The jurors do not disagree about whether the plan is sound — all three say the slices can land and nothing gates or destroys anything. They disagree about whether the remaining defects must be fixed before the first author letter is recorded. factory-fit's two requested sentences (secondary/exploratory labels, gitignored outcome data) are additions it accepts after approval. correctness and operator name defects that change what the instrument records: a letter rule that contradicts its own test, a tally that can read the wrong file and an inflated kappa that step 3 gates on. Once letters are recorded under a wrong rule they cannot be re-read, so these belong before the first letter, which makes the panel's effective position amend.

## What the amend jurors found

- **The tally reads the wrong juror letter (correctness, operator's round-1 point carried).** `shape-*.md` also matches the moderation `shape-panel.md`; a second review round with the fixed `shape-` prefix overwrites the first round's letter (`plot-panel/SKILL.md:66`) and the plan does not say which round counts; kappa includes verdicts marked `Cited original: yes`, inflating the agreement step 3 gates on. The same file collision is the defect step 3's round-2 operator found (`shape-juror-ambiguous` on every questioned plan).
- **The letter rule contradicts its example (correctness).** "First maximal run of ASCII letters" reads `A—data model` as `A`, but the plan and its test say `UNKNOWN`; "placeholder" is undefined, and a template comment listing the letters would read `V` on every unedited plan. Treat a value starting with `<!--` as `NONE` first, then take the first whitespace word as `readLabel` does (`panel.ts:172`).
- **Three operator-facing gaps (operator).** The extra `shape-` panel call would add to `Rounds:` a second time (`plot-panel/SKILL.md:173,183`); the tally does not show whether `### Kept behaviour` holds items, `None:`, `Not derived:` or nothing, so a skipped list is invisible; the light-plan rule reads two ways (lines 20 and 51).

## What factory-fit adds

The test can answer `[question-shape-hypothesis]` in about 3 to 5.5 months (45–80 juror letters a month against 245; 29% of recent plans got a Draft review across both engines, panels alone 16%), so running the lens on both engines matters. Label the author-letter analysis secondary and non-blind and the I-against-rest test exploratory; state that outcomes come from gitignored review logs on one machine and that plans without a factory PR drop out (correctness also flags the latter). The lens does not pay for itself in avoided fixes (about 0.05 fix rounds per review) and the plan says so; its value is the instrument. Moving the tally slice after the lens slice is recommended, not required.

## A shared blind spot

All three treated the shape panel's files as this plan's own. Step 3's gate reads the same files, so the naming of the shape round (prefix, round number, which file is the juror's) is a contract between two plans and belongs in one place. Define it here, once, and have step 3 cite it.

## Required amendments

1. Define the shape round's file contract here: juror files exclude `shape-panel.md`, a round number in the prefix (`shape-r<N>-`), and the newest round counts; step 3 cites it.
2. Exclude `Cited original: yes` verdicts from kappa and from the primary analysis.
3. Fix the letter rule: `<!--` reads `NONE` first, then the first whitespace word, with the `A—data model` case tested.
4. State that the `shape-` call records no round, with a test.
5. Add a kept-list column (items, `None:`, `Not derived:`, absent) to the tally.
6. Make the light-plan rule read one way.
7. Add factory-fit's labels and limits to `### Prospective test`, and state that the blind-copy corpus test passes vacuously on today's plans.

Verdicts: `r2-correctness.md`, `r2-operator.md`, `r2-factory-fit.md` in this directory; round 1 in `panel.md`.
