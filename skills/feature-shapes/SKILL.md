---
name: feature-shapes
description: Cuts a feature or a plan into slices with the five feature shapes (V, A, H, I, O), checks a plan's slices for overlap and for gaps, and finds whether the hard part of a feature is its interface, its technology or its domain rules. Use when slicing a feature or a plan, or when a plan's slices overlap, leave a scenario uncovered or read as tasks.
globs: []
license: CC0-1.0
metadata:
  author: jwloka
  repo: https://github.com/plot-pm/plot
  version: 1.2.0
compatibility: Designed for Claude Code and Cursor. Works on any plan, spec, story or Gherkin feature; needs no Plot conventions.
---

# Feature Shapes

A feature shape names the layer of the stack that holds the most expected complexity of a feature. The shape predicts how the feature's vertical slicing goes wrong, so it tells an agent which slices the plan must have and which checks to run on them. The six anti-patterns below are those checks. Each one is a question an agent asks of a plan on its own.

The method works without Plot. In Plot, the feature is the plan and a vertical slice is a slice (one branch); a plan can record its shape.

For a prospective test of whether the shape predicts rework, `../plot/scripts/board/plot-plan-checks.mjs shape-tally [plan-dir]` prints each plan's recorded letter beside the blind shape juror's letter of the newest shape round, and Cohen's kappa over the pairs; `plan-dir` takes the `Plan directory` config value and defaults to `docs/plans/`.

The "Shape and slices" lens of `/challenge-the-plan` is the hook that records the blind shape juror's letter, in `.plot/panels/<subject>/shape-r<N>-shape-and-slices.md`.

## When to Use

- Before a plan's slices are written: classify the shape, then slice by its rule.
- When a plan is questioned: run the six anti-pattern checks and behaviour slicing.
- When two people or agents argue about a feature's shape: read the argument as a finding (see Feature Fragment).

Do not use it to label each slice. A vertical slice touches every layer by definition, so a letter on every slice predicts nothing new.

## The Five Shapes

The method uses three layers: the interface at the component boundary (user interface or service protocol), the domain logic, and the data model with its technology.

| Shape | Where the complexity is | Slicing risk | What the plan needs before its slices |
|---|---|---|---|
| V | Interface at the component boundary: many interactions or a non-trivial protocol on the same backend logic | Slices depend on artifacts of earlier slices | A groundwork slice first; acceptance criteria from the outside |
| A | Data model and technology (Kafka, Solr, Hibernate); a single or trivial entry point | Slices too indistinct, gaps between them; external technology risk | The technology in place in its simplest form first, then increments |
| H | Some complexity in every layer, nothing that needs an expert | Too little value per slice; an inconsistent user experience in partial releases | Further slicing: H is not a target shape |
| I | Little complexity in any layer; a new entry point or a small increment | Slices too small to carry value; task lists instead of slices | Usually one or two slices |
| O | Domain logic; needs a domain expert | Hard to slice and to estimate; user value unclear | Concrete domain examples from a domain expert first |

The hexagonal (ports and adapters) model maps onto the layers by knowledge, not by ring: V is the driving adapters and ports at the component boundary, O is the domain model with its entities, aggregates and invariants, and A is the persistence model, the infrastructure adapters and their technology. The component boundary (who owns the state and its lifecycle) is the aggregate or bounded context, not the adapter ring.

The shapes were calibrated on team features of several days. An agent's slice takes hours, so a feature that a team reads as one shape can hold an A slice for an agent.

## A Versus O

The line between A and O is the kind of knowledge that resolves the complexity, not the layer of code that holds it. A feature is A when the hard part is the technology, and O when the hard part is what things mean in the domain. Two tests separate them:

1. **Who resolves it.** For A, a technology expert. For O, a domain expert or a user.
2. **Can "correct" be stated without domain knowledge.** For A, yes: correctness is a technical quality (latency, throughput, consistency, index freshness) that a benchmark or load test checks. For O, no: correctness is a business rule or a user expectation that only domain examples or user feedback check.

Examples:

- A search box is A: fast results, a sensible order and paging are technical qualities that Solr solves.
- Chart data computed from a source is O: the code can be algorithmic, but the hard part is what the numbers mean.
- Transactional logic, and subscription models with configuration validation, are O: the hard part is the business rules.

A feature can hold both. A search whose relevance depends on legal or medical judgment is A for the index and O for the ranking. Split it into two features: an A feature that puts the technology in place in its simplest form, then an O feature for the ranking rules.

What follows for an agent:

- **A:** the agent resolves the uncertainty with a spike against the technology, checked by a benchmark. The first slice of an A plan is a tracer bullet; see the `tracer-bullets` skill.
- **O:** the gap is knowledge, not code, and an agent cannot close it alone. An O slice is ready when a domain expert supplies concrete examples: Gherkin scenarios or example tables with real domain values. Without them, ask for them before slicing.

## Slicing by Shape

1. **One shape per plan.** A plan that needs two shapes holds two features. Split the plan; do not give it two letters.
2. **The shape decides which slices the plan must have**, not a label on each slice: a groundwork slice first for V, a technology tracer first for A, domain examples before the first slice for O, one or two slices for I.
3. **H is not ready.** Split an H plan into separate plans until each part has the shape V, A, I or O. Each part becomes a plan with its own shape, and the parts replace the H plan.
4. **A slice can carry its own letter** only when the letter differs from the plan's, and only A or O: for example, an A slice (a new search index) in a V plan (a new search results view). Check it: either the risk is contained and the slice comes first (its tracer or its examples slice), or the slice holds a second feature and the plan is split.
5. **An I plan has no slice letters.** One or two slices leave nothing to distinguish.

Which tool applies where:

| Finding | Repair |
|---|---|
| The plan has shape H, or needs two shapes | Split into separate plans, each with its own shape |
| One slice heading holds several branches | Split the heading into one slice per branch |
| A later slice depends on a V groundwork slice | No defect: the groundwork slice sits above the others in the order. It is a defect only when the groundwork slice carries no value of its own |
| The first slice of an A plan | `tracer-bullets` |

INVEST asks for independent stories, and a plan orders its slices on purpose. A dependency on a groundwork slice that ships value is an ordering. A dependency on a slice that ships nothing is an Incomplete Slice.

## The Anti-Patterns

Three anti-patterns concern horizontal slicing (system functionality into features), and three concern vertical slicing (a feature into slices). Run each check on its own and record each finding with the scenario or slice it names.

### Feature Gap

- **Kind:** horizontal. **Most at risk:** all shapes; hardest to see in A and O.
- **Shows as:** the scenarios name only new elements and no element of the increment before.
- **Check:** for each scenario, name the existing element it starts from or changes. A scenario that touches nothing that exists leaves a gap between the increments.

### Feature Overlap

- **Kind:** horizontal. **Most at risk:** all shapes; hardest to see in A and O.
- **Shows as:** acceptance criteria contradict those of an earlier increment, or a slice changes behaviour that already exists.
- **Check:** list the existing behaviour the plan touches and must keep. For each slice, read the code it changes and confirm that each listed behaviour still holds after the slice. This is the most frequent cause of a fix after review.

### Feature Fragment

- **Kind:** horizontal. **Most at risk:** all shapes except I.
- **Shows as:** the feature has no interaction with the system; it reads as a task or a technical capability.
- **Check:** name the interaction at the system boundary that the feature adds or changes. A long argument about the feature's shape is itself a sign: the feature holds two features.

### Scattered Slices

- **Kind:** vertical. **Most at risk:** A, O and large H.
- **Shows as:** aspects of the feature map to no slice, so a technical decision fills them or nothing does.
- **Check:** map every scenario to the slice that delivers it. A scenario with no slice is a finding.

### Obfuscated Slices

- **Kind:** vertical. **Most at risk:** all shapes; A and O most often.
- **Shows as:** slices name no design element, or two slices name the same one, so ownership of a change is unclear.
- **Check:** name the design element each slice builds. Two slices that build the same element, or a slice that names none, are a finding. In Plot, two slices with the same `builds:` value show it.

### Incomplete Slices

- **Kind:** vertical. **Most at risk:** V, O and A; a too-small I.
- **Shows as:** a slice is not end to end and reads as a task: only the data model, only the API, only the button.
- **Check:** for each slice, name the user or caller who sees a result when it merges. A slice whose result nobody can observe is a finding.

## Shape Gates in the Plot Factory

This section is the Plot factory's use of the method; the method above works without Plot and needs none of it. In Plot, [`/plot-approve`](../plot-approve/SKILL.md) reads the plan's author letter and the blind juror's letter from the newest shape round of [`/challenge-the-plan`](../challenge-the-plan/SKILL.md#the-shape-panel), under the `## Plot Config` key `Shape gates`. An absent key, `off` and `false` read `off`, and the approval reads no letter. Any word other than `on`, `true`, `disagree`, `all`, `off` and `false` refuses `shape-gates-unrecognised`: set the key to one of the six.

| Level | What it turns on | Refusal and next step |
|---|---|---|
| `on` (or `true`) | The H refusal and the slice-letter refusals of Slicing by Shape | `shape-h`: replace the plan with separate plans, one shape each. `shape-i-slices`: merge the slices to two, or change the letter. `shape-slice-letter-on-i`: remove the slice letter. `shape-slice-letter-invalid`: write `A` or `O`, or remove it. `shape-slice-exception-not-first`: move the lettered slice first, or split the plan |
| `disagree` | `on`, and a person for a plan whose author letter and juror letter differ | `review-human` naming both letters: a person approves with `--who <handle>` |
| `all` | `disagree`, and a person for a plan with an O letter | `shape-o-expert-unnamed`: name the domain expert in `## Status`. `shape-o-examples-absent`: add `### Domain examples` to `## Design` |

**jwloka moves the key, at a sprint close, and only after reading the tally.** `../plot/scripts/board/plot-plan-checks.mjs shape-tally` gives two readings, and each moves one level:

- **From `on` to `disagree`:** an author-against-juror Cohen's kappa 0.70 or more over at least 50 plans that carry both letters.
- **From `disagree` to `all`:** a significant result of Fisher's exact test, O against the rest, over at least 64 plans whose juror letter is O.

A reading that falls short keeps the level.

## Behaviour Slicing

Behaviour slicing finds the scenarios a plan forgot. Pair each scenario with its counterpart and confirm that the counterpart exists:

| Pair | Ask |
|---|---|
| Input against output | Each action that produces an output: does its reverse produce the matching output? |
| Success against failure | Each success path: what happens on invalid input, a missing permission, a failed dependency? |

A counterpart with no scenario is a missing scenario; a scenario with no slice is Scattered Slices. State the feature keeps but its shape does not admit (a V feature that must remember who did what) is a hidden data-model element and often a Feature Gap.

## Worked Example

A registration feature with five slices holds five slice defects, two scenario defects and a three-slice repair. Read [registration-example.md](registration-example.md) before applying the checks for the first time.

## Quick Reference

| Step | Question |
|---|---|
| Shape | Which layer holds the hard part? Who resolves it? Can "correct" be stated without domain knowledge? |
| Rule | Does the plan have the slices its shape needs (groundwork, tracer, examples, one or two)? |
| H or two shapes | Split into plans |
| Anti-patterns | Gap, Overlap, Fragment, Scattered, Obfuscated, Incomplete: one check each |
| Behaviour slicing | Input against output, success against failure |

## Common Mistakes

- **A letter on every slice.** The shape belongs to the plan. Give a slice its own letter only for an A or O exception.
- **Two letters for one plan.** Split the plan instead.
- **Reading A as "complex backend logic".** Backend business rules are O. A is storing, indexing, transporting and retrieving.
- **Slicing an O plan without domain examples.** Ask for the examples first.
- **Treating every dependency as a defect.** A groundwork slice that ships value is an ordering.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| List a plan's scenarios and slices; map scenarios to slices | Mid | Structured reading with rules |
| Classify the shape (the two A-versus-O tests) | Frontier | Judgement about where the complexity is and who resolves it; a smaller model proposes and asks a person |
| Run the six anti-pattern checks and behaviour slicing | Frontier | Semantic gap and overlap detection against the code and earlier increments |
| Choose the repair (split, reslice, order, tracer) | Frontier | A smaller model names the finding and asks |
| Name a shape-gate refusal's next step | Small | Look the refusal word up in the Shape Gates table |
