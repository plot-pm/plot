## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Method skill)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-skill` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

First of seven slices, in heading order: Method skill → Shape field → Duplicate builds → Blind copy → Shape tally → Author step → Shape and slices lens. Nothing waits on this slice by `waits:`, but the later Shape tally and lens slices each add one paragraph to the skill this slice creates, and the sibling plan `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` (step 3) and `docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md` (step 1) cite `feature-shapes` from their charters. Keep the section headings stable so they can cite them.

### What to build

A new companion skill, `skills/feature-shapes/`, that holds the slicing method in a form an agent can run against a plan: the five feature shapes (V, A, H, I, O), the two tests that separate A from O, the six slicing anti-patterns as checks, behaviour slicing, and the registration example with its defects and its corrected slicing.

The failure it serves: of 296 factory PRs, 25 needed fix commits after the first review; 11 of those 25 broke behaviour that existed before (Feature Overlap) and 7 missed a failure or edge scenario. No skill names these classes, so neither `/plot-idea` nor the panel can ask for them. This slice writes only the method; the later slices hook it into `/plot-idea` and `challenge-the-plan`.

Source material: `docs/stories/feature-shapes/STORY-feature-shapes.md`, sections "The shapes, read for agents", "A versus O", "Shape per plan and per slice", "Skill home", "The anti-patterns" and "Worked example: the registration slices". Distill those into the skill; do not copy the story's measurement sections, session log or decision IDs. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **One copy, in this repo, beside `tracer-bullets`** (`[decision-skill-home-plot]`). No second copy in another repo: two copies of one method drift apart. CC0 like the rest of Plot (`license: CC0-1.0` in the frontmatter, as `skills/tracer-bullets/SKILL.md` has).
- **Method half only** (`[decision-skill-and-hooks]`). The factory half — shape gates, the O examples gate, shape-based routes, drift after approval — is step 3's plan and is not written here. Do not describe the `Shape:` field parser, the blind juror or the tally as existing: none of them exists until later slices land. At most, name that a plan can record a shape, without promising mechanics.
- **`tracer-bullets` stays unchanged.** The new skill states that the first slice of an A plan is a tracer bullet and refers to `tracer-bullets`; it does not restate its content and does not edit it.
- **Which tool applies where** is part of the content: an H plan is split into separate plans, each with its own shape (`[decision-h-parts-are-plans]`; H is not a target shape); a slice heading with several branches goes to `/plot-reslice`; a V groundwork slice is a slice above the others, not an INVEST defect.
- **The registration example is a worked answer** (`[decision-slices-puzzle-answer]`): the five slice defects, the scenario defects (hidden state, behaviour slicing), and the three-slice corrected slicing of feature 1, from the story's last section.
- **Companion, not spoke.** Rows go in the root `README.md` skills list (next to `tracer-bullets`, `README.md:205`) and the `CLAUDE.md` Architecture table as `Companion` "usable standalone, not a plot spoke" (`CLAUDE.md:216` is the model). After editing `CLAUDE.md`, run `./scripts/check-agents-md.sh --write` so `AGENTS.md` matches; CI refuses a mismatch.

**Carried-over rules a naive draft breaks:**

- **Never write the word "wave" in `SKILL.md` prose.** `scripts/check-prose-says-slice.sh` scans every `skills/*/SKILL.md`, frontmatter included, and refuses `wave` as a case-insensitive substring outside inline code and fences. The plan's own wording "wave-or-defect rule" must become "a groundwork slice above the others" in the skill.
- `SKILL.md` needs `metadata.version` in its frontmatter and a `## Model Guidance` table (`tracer-bullets` has none, so take the shape from a spoke such as `skills/plot-idea/SKILL.md`). The method steps are judgement: classifying a shape and running the anti-pattern checks are Frontier; listing a plan's scenarios and slices is Mid.
- Third person, no account-specific data, progressive disclosure: the overview in `SKILL.md`; a longer worked example may sit in a referenced file under `skills/feature-shapes/`.
- Use `/writing-skills` when authoring the skill (repo rule).
- Write prose to ASD-STE100 style; one paragraph per line, no hard wrap.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write `test/reconcile/feature-shapes-skill.test.mjs` first and see it fail. It asserts:

- `skills/feature-shapes/SKILL.md` exists with `metadata.version` and a `## Model Guidance` table.
- It names each of the six anti-patterns (Feature Gap, Feature Overlap, Feature Fragment, Scattered Slices, Obfuscated Slices, Incomplete Slices) **under its own heading** — a single table listing all six passes a substring test and fails this one, which is the point: each is a check an agent runs on its own.
- It holds the worked example with the five slice defects and the corrected slicing — assert both parts, so an example that lists only the defects does not pass.
- `skills/feature-shapes/README.md` exists.
- The root `README.md` and the `CLAUDE.md` Architecture table each name `feature-shapes`.
- `pnpm test` (`skills add . --list`) lists `feature-shapes`.
- `./scripts/check-prose-says-slice.sh` passes on the new files.

Plus: a changeset for package `plot` with the description first and the `bumps:` block last, `skills: feature-shapes: minor`, optionally with `plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` in the same comment block; `./scripts/check-changeset-packages.sh` must pass.

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`. The shell gate `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base; this slice should add no `.sh` file, and if it does, pay for the growth in the same change (joining statements with `;` or `&&` is not a payment).

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `skills/feature-shapes/**`, `test/reconcile/feature-shapes-skill.test.mjs`, one row in `README.md`, one row in `CLAUDE.md` (plus the regenerated `AGENTS.md`), and one `.changeset/*.md`.

Do not touch: `skills/tracer-bullets/`, `skills/plot-idea/`, `skills/challenge-the-plan/`, either plan template, `packages/**`, or the story file. Those belong to later slices of this plan or to sibling plans.

In flight, verified 2026-12-08 at `origin/main` `055d35d90`: no branch of this plan exists on origin. The sibling plans of story `feature-shapes` (`a-finding-gets-a-route-inside-its-sprint`, `a-sprint-ticket-joins-its-sprint`, `a-cycle-plan-is-questioned-before-it-joins`, `the-shape-gates-hold-approval`) are Approved with no `Started:` record and no branch on origin. None of them owns `skills/feature-shapes/`. The `README.md` and `CLAUDE.md` rows are the only shared files, and a one-line conflict there is likely only if another skill is added at the same time.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
