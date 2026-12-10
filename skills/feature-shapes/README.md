# feature-shapes

## Purpose

Holds the slicing method in a form an agent runs against a plan: the five feature shapes (V, A, H, I, O), the two tests that separate A from O, the slicing rule per shape, the six slicing anti-patterns as checks, behaviour slicing, and the registration example with its defects and its corrected slicing. Works standalone on any plan, spec, story or Gherkin feature.

## Tier

Reusable / Publishable — project-agnostic. CC0, like the rest of Plot.

## Provenance

- **Method:** the Quatico team's unpublished article drafts "The Role of Feature Shapes in Story Slicing". The skill restates every point it uses, so it reads without them.
- **Design:** story `docs/stories/feature-shapes/STORY-feature-shapes.md` and plan `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md`.
- **Why it exists:** of 296 Plot factory PRs, 25 needed fix commits after the first review; about 11 of those broke behaviour that existed before (Feature Overlap) and 7 missed a failure or edge scenario (behaviour slicing). No skill named these classes, so no plan step or review lens could ask for them.

## Files

| File | Holds |
|---|---|
| `SKILL.md` | The shapes, A versus O, slicing by shape, the six anti-pattern checks (one heading each), the shape gates in the Plot factory, behaviour slicing, Model Guidance |
| `registration-example.md` | The worked example: five slice defects, two scenario defects, the three-slice corrected slicing |

## Relation to Other Skills

- `tracer-bullets` — the first slice of an A plan is a tracer bullet. This skill refers to it and does not restate it.
- `/plot-reslice` — repairs a slice heading that holds several branches.
- An H plan, or a plan that needs two shapes, is split into separate plans; no skill does that for the author.

## Testing

Contract test: `node --test test/reconcile/feature-shapes-skill.test.mjs`. It asserts the frontmatter, the Model Guidance table, one heading per anti-pattern, both halves of the worked example, the rows in the root `README.md` and the `CLAUDE.md` Architecture table, the `skills add . --list` listing, and `scripts/check-prose-says-slice.sh`.

Behavioural check, manual: give an agent the skill and the five proposed slices of `registration-example.md` without its answer sections, and confirm that it finds the Overlap, the uncovered cancel scenario, the Incomplete Slice and the missing failure scenarios.
