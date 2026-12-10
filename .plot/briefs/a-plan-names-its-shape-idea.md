## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Author step)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-idea` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Sixth of seven slices, in heading order. Every slice above it has merged: Method skill #4050, Shape field #4054, Duplicate builds #4055, Blind copy #4058, Shape tally #4059. The Shape and slices lens slice waits on this one only by heading order; it edits `challenge-the-plan`, not `plot-idea`.

### What to build

`skills/plot-idea/SKILL.md` gains the author's half of the shape feature. The failure it serves: of 296 factory PRs, 25 needed fix commits after the first review, and 11 of those 25 broke behaviour that existed before. No plan names that behaviour, because no template asks for it, and the `Idea command` that writes the factory's plans runs `claude -p` under `PLOT_UNATTENDED=1`. A list that only an attended author writes is absent from exactly the plans that produced the 11 fixes.

Four changes, all to the skill and the two templates:

1. **A shape question** in step 4 (ceremony questions): the author gives three parts — the letter (V, A, H, I, O), the layer that holds the complexity, and who resolves it (a technology expert, a domain expert or user, or nobody special). Step 6 writes the answer on the plan's existing `- **Shape:**` Status line, for example `- **Shape:** A — data model and its technology; a technology expert`. Both templates already carry that line with its comment (`.plot/templates/plan.md:21`, `skills/plot/templates/plan.md:15`); do not add it again.
2. **A `### Kept behaviour` list** under `## Design`, written in step 6 from the author's answer to "which existing behaviour does this plan touch and must keep": one list item per behaviour, naming the behaviour and where it lives (file and symbol, or command). Both templates gain the subsection. `.plot/templates/plan.md` has `### Approach` and `### Open Questions`; `skills/plot/templates/plan.md` has `### Approach` and `### Open Points` — add the subsection in the same place in both, and keep `scripts/check-plan-headings.sh` green.
3. **A `duplicate-builds` report** after step 6, run as `plot-plan-checks.mjs duplicate-builds` over `plot-plan-meta.sh` JSONL of the new plan. It sits beside the deliverable search of step 3 (`skills/plot-idea/SKILL.md:153`) and, like it, is a report: exit 0 whether or not it finds a shared name. The verb exists on `main` (#4055). Check its exact invocation in `skills/plot/scripts/README.md` and `packages/board/src/server/entry/` before writing the call; resolve the bundle path the way the skill's other calls do, so `./scripts/check-skill-script-paths.sh` passes.
4. **Unattended behaviour and Model Guidance** — see the decisions below.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The unattended author answers for itself** (`[decision-unattended-author]`). Do not copy the Type and Design pattern ("stop unless given in `$ARGUMENTS`", `skills/plot-idea/SKILL.md:336-341`, `:273-274`). That pattern exists because a guess about Type propagates into release notes. The shape and the kept list are the author's own proposal, and the agent that writes the plan is the author, so its proposal is the answer and no prompt line is needed. Under `PLOT_UNATTENDED=1` the agent writes the three-part `Shape:` line and drafts `### Kept behaviour` from the code its slices touch: the files and symbols each slice names, and the callers of each symbol it changes.
- **Two named outcomes, and only two, cover what the agent cannot do.** Where no letter fits, it writes no `Shape:` line and logs `PLOT-UNASKED: What shape is this plan? — default — proceeded; no Shape line, <reason>`. Where it cannot locate the code, it writes `Not derived: <reason>` under `### Kept behaviour` and logs `PLOT-UNASKED: What existing behaviour does this plan keep? — default — proceeded; Not derived, <reason>`. **It never writes `None:` for a list it did not derive.** A `None:` line is a claim that the plan touches no existing behaviour; an agent that did not look has no claim to make, and the juror reads `Not derived:` as an open Overlap question and checks the code itself, while it reads `None:` as settled.
- **Light plans get no shape question and still write the list** (`[decision-light-plans]`). A light plan is Type `docs`, or one slice with `Impl: same branch`. It writes no `Shape:` line. Its `### Kept behaviour` holds the list where it touches existing behaviour and `None: <reason>` only where it touches none. The obvious shortcut — "light plan, so `None:`" — is the defect: a one-slice same-branch plan can change existing behaviour, and the test asserts that such a plan writes the list. The prospective test excludes light plans and says so; do not widen the exclusion.
- **No parser reads the list and no gate refuses a plan without it** (`[decision-keeps-list]`). It is prose for the panel's juror. Do not add a check, a hook or a `plot-plan-meta.sh` key. `plot-plan-meta.sh` stays unchanged byte for byte; `check-shell-lines.sh pr` must see no added line. The slice adds no `.sh` file.
- **Nothing acts on the shape.** The disagreement finding, the O examples gate and the H split finding are step 3 (`the-shape-gates-hold-approval`). Do not describe them as existing, and do not add an approval refusal for a missing or odd letter.
- **The `Shape:` value grammar is the domain rule's** (`planShape`, #4054): the first whitespace-separated word is the letter, so `A—data model` (no spaces around the dash) reads `UNKNOWN`. Write the skill's example with spaces around the dash, and say the letter comes first and alone as a word.
- **`builds:` stays as it is.** The duplicate report runs beside the `builds:` annotation of step 6 (`skills/plot-idea/SKILL.md:309-311`); it does not change the annotation's format. Measured 2026-12-08: 752 slices in 328 plans carry a `builds:` value and 0 names are shared, so an empty report is the expected reading.
- **Rules carried over:** an absent value is not a false one (no `Shape:` line reads `NONE`, not "no shape needed"); read exit codes, not emptiness, in any shell call the skill adds.

### Done when

The slice line's `tests:` annotation in the plan is the specification. Write `test/reconcile/plot-idea-shape.test.mjs` first and see it fail. It asserts that `skills/plot-idea/SKILL.md`:

- names the Shape question with its three parts (letter, layer, who resolves it);
- names the `### Kept behaviour` list with `None:` and `Not derived:`;
- states the light-plan rule (Type `docs`, or one slice with `Impl: same branch`) with no shape question, **and** that a light plan that touches existing behaviour writes the list and not `None:` — assert both halves, so the shortcut above fails the test;
- calls `plot-plan-checks.mjs duplicate-builds`;
- says in its Unattended text for the shape that the agent writes its own three-part `Shape:` line, and names the outcome `no Shape line` with its `PLOT-UNASKED` line;
- says in its Unattended text for the list that the agent drafts it from the code its slices touch, names the outcome `Not derived` with its `PLOT-UNASKED` line, and says it never writes `None:` for a list it did not derive;
- has Model Guidance rows for the shape proposal and for the kept-list draft.

Both plan templates carry a `### Kept behaviour` subsection under `## Design` (assert both files).

Plus: update the Model Guidance table in `skills/plot-idea/SKILL.md` (steps 4 and 6 change, so the repo rule applies): the shape proposal is Mid (a Small model asks the author), the kept-list draft from code is Frontier (naming which callers a change reaches is judgement; a Small model writes `Not derived:`). `./scripts/check-skill-script-paths.sh` passes. Add a changeset for package `plot` with the description first and the `bumps:` block last, `skills: plot-idea: minor`, optionally with the `plan:` line in the same comment block; `./scripts/check-changeset-packages.sh` passes. Bump nothing by hand. The skill's `README.md` (`skills/plot-idea/README.md`) is dev docs and gets the new step if it lists steps. Write prose to ASD-STE100 style, one paragraph per line; third person; the word "wave" stays out of `SKILL.md` prose (`scripts/check-prose-says-slice.sh`).

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and if it does, pay for the growth in the same change (the gate counts commands, so joining statements with `;` or `&&` is not a payment).

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `skills/plot-idea/SKILL.md`, `skills/plot-idea/README.md`, both plan templates (`.plot/templates/plan.md`, `skills/plot/templates/plan.md`), `test/reconcile/plot-idea-shape.test.mjs`, and one `.changeset/*.md`.

Do not touch: `skills/challenge-the-plan/` (the lens slice, `feature/a-plan-names-its-shape-lens`, owns it), `skills/feature-shapes/` (the lens slice adds one hook paragraph there), `packages/**`, `skills/plot/scripts/**` (the `Shape:` line in the templates already exists; the bundle already has `shape`, `duplicate-builds`, `blind` and `shape-tally`), `plot-plan-meta.sh`, or the story file.

In flight, verified 2026-12-09 at `origin/main` `1f30a1159`: no branch of this plan other than the lens slice (not started) touches `skills/plot-idea/` or the templates. The sibling plan `the-shape-gates-hold-approval` (step 3) is Approved with a worktree but cites this slice's output rather than editing these files. A conflict is possible only in the templates if another plan edits them at the same time.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
