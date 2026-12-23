# Round 2 — correctness juror

Position: amend

Read the amended plan at `a784a3ffc`, round 1's `panel.md`, and the cited code in the `fs-checks` worktree. Ran a Python model of the stated `planShape` read (Status section, front matter, branch-line annotations, all over a port of `mask_code` from `plot-plan-meta.sh:488-498`) over all 851 files in `docs/plans/`, ran `plot-plan-meta.sh` on this plan, and computed the power of the stated minimum sample with a normal approximation. Ran no project tests.

## 1. Round-1 amendments against the plan and main

Amendment 1, unattended authoring, holds at plan:50. The contrast it draws is correct: `skills/plot-idea/SKILL.md:336-341` stops an unattended run without a Type, and `:273-274` defaults Design. The two named outcomes each carry a `PLOT-UNASKED` line, and the plan forbids writing `None:` for a list the agent did not derive.

Amendment 2, the prospective test, holds at plan:65-73, and the tally at plan:60. The primary letter, Fisher's test per plan, the minimum sample, author-against-juror kappa and the baseline are all named before any letter exists.

Amendment 3, masking, holds at plan:47-48 and plan:52. My model reads 0 shape values in all 851 plans. That includes the four Released plans the plan names (`2026-08-17-an-outage-is-not-an-answer.md:19`, `2026-08-26-setup-tells-me-what-it-found.md:305`, `2026-08-26-the-plan-file-states-what-the-board-shows.md:83`, `2026-08-30-two-monitors-watch-the-agent.md:405`) and this plan's own slices, where the backticked `<!-- shape: a -->` in the `-field` tests annotation (plan:104) is masked. No plan in `docs/plans/` has YAML front matter.

The key regex at plan:48 also matches a fifth body line the plan does not list: `docs/plans/2026-08-17-board-watches-for-stuck-branches.md:294`, `*shape* worth surfacing…`. Here `[-*]?` takes the first `*` and `[:*]` takes the second. The line is outside `## Status`, so it reads `NONE` and does no harm. The section restriction is what protects that plan, and the regex does not.

Amendment 4, shell lines, holds at plan:37 and plan:47. `plot-plan-meta.sh` does not change, so `check-shell-lines.sh pr` has nothing to count.

Amendment 5, blindness limits, holds at plan:53: the three places, the shape panel runs first, the caller runs `duplicate-builds`, and the caller writes `Cited original:`.

Amendment 6, coverage and cost, holds at plan:35, plan:55 and plan:56.

Amendment 7 holds. The zero baseline is at plan:33. The lens slice test at plan:124 is now a text test over `challenge-the-plan/SKILL.md` that fails before the slice, and plan:124 names `panel.test.ts` as a regression pin. The README row is at plan:63, which matches `check-helper-table.sh:135-140`. The light rule is at plan:51.

These citations are correct on this tree: `challenge-the-plan/SKILL.md:145`, `:200`, `:205-207`, `:238-240`; `plot-idea/SKILL.md:153`, `:308`, `:311`; `plot-panel/SKILL.md:62-66`; `panel.ts:225-246` (`readJuror`). `plot-plan-meta.sh` parses all seven `builds:` values of this plan correctly.

## 2. Slices: build, order, fail-before tests

The letter rule contradicts its own example and test. Plan:48 says the letter is "the first maximal run of ASCII letters in the value". Plan:48 and the `-field` test (plan:104) also say `A—data model` gives `UNKNOWN`. The em dash is not an ASCII letter, so under the stated rule the first maximal run is `A` and the shape is `A`. `A-data` also gives `A`. A worker who follows the rule fails the test, and a worker who follows the test departs from the rule. The rule has to be one sentence that matches its tests. The gate's own tokenization is a candidate: `readLabel` takes the first whitespace-delimited word (`panel.ts:172`). Under it `A — data` gives `A` and `A—data` gives `UNKNOWN`, the juror's letter and the author's letter are split the same way, and the drift test at plan:124 then holds for tokenization as well as for the alphabet.

"Placeholder" has no definition, and the order of the checks decides the answer. The templates write every optional Status value as an HTML comment (`.plot/templates/plan.md:15-20`), and `plot-plan-meta.sh` treats a value that starts with `<!--` as absent (`strip_placeholder`). Plan:104 says both templates gain the `Shape:` line "with its comment". If that comment lists the letters, for example `<!-- V | A | H | I | O … -->`, the first-letter-run rule reads `V` on every unedited plan. The rule must say that a value that starts with `<!--` is `NONE`, and that this check runs before the letter read. The test must use the template's actual line as its fixture.

"A Status line beats front matter" (plan:104) is ambiguous when the Status line is the template placeholder. Every plan made from the new templates carries that line, so if presence wins, front matter can never be read. The rule must say whether a `NONE` Status line falls through to front matter. Today 0 plans have front matter, so this changes no current answer.

A plan with two `Shape:` lines in Status, for example an author who adds a line instead of editing the placeholder, is unspecified. `planShape` must say which line it reads, and `blindPlanText` must strip every such line. Without that, the corpus pair can disagree on that plan.

The corpus test at plan:112 is vacuous on today's plans. 0 of 851 plans carry a shape value, so `planShape(blindPlanText(plan))` is `NONE` before and after for every real plan, and only the fixtures can fail. The plan states the zero baseline for `duplicate-builds` and should state the same for this test, so a green corpus run is not read as coverage.

The slices can land in the order written. The field slice creates the bundle and its README row, and the builds, blind and tally slices add verbs to it. The author and lens slices depend only on the bundle's verbs. Each test names something absent on main.

## 3. What it can destroy, hide or stall

Nothing is destroyed. No lifecycle decision reads a letter, and `plot-plan-meta.sh` and the board do not change.

The tally can return a wrong letter in two ways. First, the file glob: plan:60 reads "`shape-*.md` verdict files and `shape-panel.md`", and `shape-panel.md` matches `shape-*.md`. A moderation that quotes a juror's `Shape: O` on a line of its own would count as a verdict. The tally must exclude `<prefix>panel.md` by name and read the juror's letter through `readJuror`, so it accepts exactly what the gate accepted. Second, rounds: `/plot-panel` writes the same files for two rounds with the same prefix (`skills/plot-panel/SKILL.md:66`), and plan:54 fixes the prefix at `shape-`. Round 2 therefore overwrites round 1's juror letter in the working tree, and the tally reads only the last round. A later round reads an amended plan, and its Open Points can quote the earlier juror's letter, which breaks blindness through the subject itself. On this tree 295 panel files carry an `r2-` or round marker, so second rounds are common. The plan must name which round's letter is primary (the first round is the one closest to "recorded when the plan is written") and either give each round's prefix a number or have the tally read the first round's verdict from git history.

Kappa is inflated by verdicts that are not blind. Plan:68 excludes a `Cited original: yes` verdict from the primary analysis, but plan:60 computes kappa "over the plans with both letters" and excludes nothing. A juror that read the author's letter agrees with it by construction, and step 3 reads this kappa before it gates on the pair (plan:72). The tally must exclude `Cited original: yes` from kappa, and the tally test must include such a plan.

The outcome is undefined for a plan with no factory PR. Plan:69 defines the outcome as "any of its factory PRs needed a fix". A plan that is never implemented, or that is implemented by hand, has no such PR. The analysis must state that it excludes these plans.

The minimum sample is about right and slightly conservative under its own assumptions. For 64 O plans against 181 others at 31% against 12%, the normal-approximation power is 0.91; Fisher's test is more conservative. The effect size, though, was measured on the 122 plans both readers agreed on (plan:36), which is a selected subset, and the true effect is likely smaller. Plan:73 should name this limit. The I-against-rest test runs at 5% beside the O test with no stated correction and no power figure.

Light plans: the rule (plan:51) is computable from text and picks 11 of 851 current plans. 7 plans have `Type: docs`, and 4 plans have `Impl: same branch`, each with one slice according to `plot-plan-meta.sh`. The 2 plans with `Impl: none` are not light and get both questions. The rule does not say whether that is intended. Plan:3 and plan:20 say a light plan "writes `None: <reason>`", but plan:51 says it writes `None:` only where it touches no existing behaviour. Plan:51 is the correct form. The tally test checks only the docs arm. One case with one slice and `Impl: same branch` should be added.

## 4. Story goal and decisions

The plan serves the story's goal within the scope it states. The kept list and the letter are written by the unattended author, so factory plans carry them with no person involved, and nothing gates on them, so no plan stalls. The plan follows the story's step order and leaves the gates, the disagreement finding and the routes to step 3 (plan:62). The unattended outcomes can be reached and are named. Their tests are presence checks over `plot-idea/SKILL.md` (plan:120), which matches this repository's rule that skills are prose checked by walkthrough. The first observable check of the behaviour is the share of non-light factory plans whose tally row shows an author letter. The plan could name that share as the first reading of the unattended author.

## 5. Missing before slices start

1. Replace the letter rule with one that gives `UNKNOWN` for `A—data model`, or change the example and the test. The gate's whitespace-token rule from `panel.ts:172` is one candidate.
2. Define a placeholder as a value that starts with `<!--`, read before the letter. Use the template's actual `Shape:` line as the test fixture, and state whether a `NONE` Status line falls through to front matter.
3. State that `planShape` reads the first `Shape:` line in Status and that `blindPlanText` strips all of them, and add a fixture with two lines.
4. Have the tally exclude `shape-panel.md` from the verdict glob and read the juror's letter through `readJuror`.
5. Name the primary round of the juror letter, and make round 1's letter survive later rounds.
6. Exclude `Cited original: yes` verdicts from the tally's kappa, and test that exclusion.
7. State that plans with no factory PR are excluded from the outcome, and name the limit of the effect size measured on a selected subset.
8. State the zero baseline of the blind corpus test, and add a tally test case with one slice and `Impl: same branch`.
