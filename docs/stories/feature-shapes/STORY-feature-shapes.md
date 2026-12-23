---
title: Feature Shapes for agents
author: jwloka
status: done
archived: 2026-12-19
created: 2026-12-08
updated: 2026-12-08
---

# Feature Shapes for agents

## Objective

Teach agents the feature-shape classification (V, A, H, I, O) and the slicing anti-patterns that the Quatico team has used in agile planning for years. Agents use them to slice a plan, to question it, to judge its size and to route the findings of a sprint, so that a factory (an unattended agent fleet) completes a sprint without a person.

The factory's main measure is sprint-goal completion: the sprint goal is met with only the factory's two escape hatches, the fixer agent and tickets opened during the sprint, and no person between sprint start and sprint review (`[decision-factory-measures]`). Completion counts the findings the sprint raises, not only its goal items: each finding gets a route inside the sprint (`[decision-sprint-reach]`). Per slice, a factory one-shots a slice when the slice's PR merges with no commit by a person after the factory's last push, and no later bug or reject points back at it (`[decision-one-shot-definition]`); a fixer commit does not break a one-shot.

This story is the place to brainstorm where the shapes apply and how. It ends when the design of the change to the planning workflow is approved: a `feature-shapes` skill in plot-pm/plot with hooks in existing Plot skills (`[decision-skill-and-hooks]`, `[decision-skill-home-plot]`), delivered in the order of "Delivery order".

## Current state

On 2026-12-08 the design is decided and waits for approval; two questions wait for data from new factory runs.

- Supported by data (plot-pm/plot): the triage routes and the anti-pattern checks. Overlap with existing behaviour (44%) and missing scenarios (28%) are the plan-level classes of the 25 fixes ("Factory failures"); two agents agree on routes with kappa 0.63 ("Slow findings").
- Supported in direction: the shape letters. Two agents agree on them with kappa 0.80, and on the plans both readers agree on, O plans needed a fix more often (10 of 32) and I plans less often (1 of 37) than the others ("Shape kappa test"). The forward-looking test and the transfer test stay open.
- Main measure: sprint-goal completion with the findings counted (`[decision-sprint-reach]`); it becomes computable with the route record.
- First pass: 87% of factory PRs merge at the first reviewed commit, but 48% of those carry open MEDIUM findings; the MEDIUM-free first pass is 46%.
- Next step after the author's approval: the step-1 plan (routes and admission) as a Draft plan in plot-pm/plot, reviewed there by Plot's maintainer ("Delivery order", `[decision-approver]`).
- Open: `[question-shape-hypothesis]` and `[question-transfer]`.

## Sources

The method comes from two unpublished drafts of the Quatico team's article "The Role of Feature Shapes in Story Slicing". Draft A is short: iteration planning, the five shapes, the registration example. Draft B is longer: feature versus story grooming, behaviour slicing, INVEST, the component boundary, and six slicing anti-patterns. Both drafts are unfinished and stay with the team; this story restates every point it uses, so it reads without them.

## The shapes, read for agents

A shape names the layer of the stack that holds the most expected complexity. The drafts use three layers: the interface at the component boundary (user interface or service protocol), the domain logic, and the data model with its technology.

| Shape | Where the complexity is | Slicing risk the drafts name | What a factory needs before it starts |
|---|---|---|---|
| V | Interface at the component boundary: many interactions or a non-trivial protocol on the same backend logic | Slices depend on artifacts of earlier slices | A groundwork slice first; acceptance criteria from the outside |
| A | Data model and technology (Kafka, Solr, Hibernate); single or trivial entry point | Slices too indistinct, gaps between them; external technology risk | The technology in place in its simplest form first, then increments |
| H | Some complexity in every layer, nothing that needs an expert | Too little value per slice; inconsistent user experience in partial releases | Further slicing first: H means not fully sliced (`[decision-h-needs-slicing]`) |
| I | Little complexity in any layer; a new entry point or a small increment | Slices too small to carry value; task lists instead of slices | Usually one or two slices |
| O | Domain logic; needs a domain expert | Hard to slice and to estimate; user value unclear | Concrete domain examples from a domain expert first (`[decision-a-versus-o]`) |

The last column is a proposal, not drafts content: the drafts write for teams and say nothing about factories.

H is not a target shape (`[decision-h-needs-slicing]`). The team knows H as a feature that is not fully sliced yet: an H plan carries too much complexity or ambiguity on all three layers at once. An H plan therefore gets sliced further until each part has the shape V, A, I or O. Each part becomes a separate plan with its own shape (`[decision-h-parts-are-plans]`); the H plan is replaced by them. This team knowledge goes beyond the drafts, which describe H as the "most indifferent" shape and a good indicator of velocity.

The drafts calibrate the shapes on team features and stories of several days. Factory slices take hours, so a feature that a team reads as one shape can hold an A slice for an agent.

The hexagonal (ports and adapters) model maps onto the three layers by knowledge, not by ring ("A versus O"): V is the driving adapters and ports at the component boundary, O is the domain model with its entities, aggregates and invariants, and A is the persistence model, the infrastructure adapters and their technology. Draft B's component boundary (who owns the state and its lifecycle) is the aggregate or bounded context, not the adapter ring.

## A versus O

Draft B describes A as "the data modeling layer", as "complex application logic in the backend", and as expert knowledge of a technology (Kafka, Solr, Hibernate). The second phrase overlaps with O, "the domain logic". This story reads it as backend machinery (storing, indexing, transporting, retrieving), not as business rules. The phrase "data model" is ambiguous too: it can mean the persistence model or the domain model.

The line between A and O is the kind of knowledge that resolves the complexity, not the layer of code that holds it (`[decision-a-versus-o]`). A feature is A when the hard part is the technology, and O when the hard part is what things mean in the domain. Two tests separate them:

1. Who resolves it: for A a technology expert, for O a domain expert or a user.
2. Whether "correct" can be stated without domain knowledge: for A yes, because correctness is a technical quality (latency, throughput, consistency, index freshness) that a benchmark or load test checks; for O no, because correctness is a business rule or a user expectation that only domain examples or user feedback check.

The drafts' examples follow the line:

- Search box (A): fast results, a sensible order and paging are technical qualities that Solr solves.
- Chart data computed from a source (O): the code can be algorithmic, but the hard part is what the numbers mean.
- Transactional logic, and subscription models with configuration validation (O): the hard part is the business rules.

A feature can hold both. A search whose relevance depends on legal or medical judgment is A for the index and O for the ranking. A long argument about A or O is the drafts' sign of a Feature Fragment, and the repair is two features: an A feature that puts the technology in place in its simplest form, then an O feature for the ranking rules.

Consequence for the factory:

- An A slice: an agent resolves the uncertainty with a spike against the technology, checked by a benchmark. A needs a tracer slice first, not a person.
- An O slice: the gap is knowledge, not code, and an agent cannot close it alone. An O slice becomes a one-shot candidate when a domain expert supplies concrete examples (Gherkin scenarios or example tables with real domain values). The plan review must refuse an O plan without such examples, once the shape gates apply (step 3 of "Delivery order").

## Shape per plan and per slice

The drafts give the shape to the feature (the horizontal increment) and use it to predict the risks of its vertical slicing. A vertical slice touches every layer by definition, so a shape on every slice restates its complexity and predicts nothing new. In Plot terms the feature is the plan, and a story or vertical slice is a slice (one wave, one branch).

The rule (`[decision-shape-per-plan]`):

1. Each plan names one shape, and the shape is required. A plan that needs two shapes holds two features, which is a Feature Fragment or a hidden second feature. The repair is to split the plan, not to give it two letters. A long argument about the plan's letter is the same sign.
2. Slices inherit the plan's shape. The shape does not label the slices; it decides which slices the plan must have: a groundwork slice first for V, a technology tracer first for A, domain examples before the first slice for O, one or two slices for I. An H plan is not ready: it is split into separate plans until each has the shape V, A, I or O (`[decision-h-needs-slicing]`, `[decision-h-parts-are-plans]`).
3. A slice can carry its own letter only when the letter differs from the plan's, and only A or O, for example an A slice (a new search index) in a V plan (a new search results view). This exception covers the granularity gap: a feature that a team reads as one shape can hold an A slice for an agent. The different letter triggers a check with two outcomes: the risk is contained and the slice becomes the plan's first wave (its tracer or its examples slice), or the slice holds a second feature and the plan is split.
4. An I plan has no slice letters: one or two slices leave nothing to distinguish.

A letter on every slice is wrong for a factory for three reasons:

- A factory needs readiness per slice (groundwork merged, tracer in place, examples present). The plan's shape and the wave order give readiness; a letter per slice does not.
- A letter per slice multiplies the drafts' Fragment sign, the argument about the shape, by the number of slices.
- Measurement still works per slice: each slice counts under its inherited or its exception letter, so the first-pass rate per shape (`[decision-factory-measures]`) is measurable at slice level.

The letter is written as an optional parsed Plot field (`[decision-skill-home-plot]`).

## Who sets the shape

In the drafts a team sets the shape together in grooming, and a long argument about the shape is the sign of a Feature Fragment. The disagreement is information, so the process produces it on purpose.

The rule (`[decision-who-sets-shape]`):

1. The plan author proposes the shape in `/plot-idea`, when the plan is written. The author is the person or agent who writes the plan. The proposal has three parts from the tests in "A versus O": the letter, the layer that holds the complexity, and who resolves it (a technology expert, a domain expert or user, or nobody special). A bare letter is a label nobody can check.
2. In the Draft review, one `challenge-the-plan` panel juror classifies the plan blind: its brief does not contain the author's letter or reason. The juror gives its own letter and reason and names any A or O slice (the exception in `[decision-shape-per-plan]`). The juror works blind because a juror who sees the letter anchors on it and confirms it.
3. When the two readings agree, the shape stands without a person, except for O.
4. When they disagree, the disagreement is a finding: a Feature Fragment or a hidden second feature. A person decides whether one letter is correct, whether the plan must be split, or whether the slice exception applies. Under `PLOT_UNATTENDED=1` the review stops with a `PLOT-UNASKED` line and the plan does not go to approval.
5. An O shape always needs a person, also when both readings agree. The person names the domain expert and confirms that the domain examples exist before approval (`[decision-a-versus-o]`).
6. Approval fixes the shape. A change of shape after approval is drift, which the staleness preflight of `/plot-implement` must report.

Gate condition (`[decision-delivery-order]`): points 2 to 5 act as a gate only when two agents agree on the letters (Cohen's kappa). A disagreement between unreliable readers is noise, not a Feature Fragment. The condition is met: two blind readers agree with kappa 0.80 on 144 plans ("Shape kappa test", `[decision-shape-kappa]`). At 85% agreement, about one plan in seven gets a disagreement finding. The gates still come in step 3 of "Delivery order", because they need the `Shape` field of step 2.

Rejected alternatives:

- The author alone: the author defends its own letter, which is the bias that hides a Feature Fragment.
- A person always: it blocks the factory on every plan; a person adds value only where knowledge is missing (O) or the readings disagree.
- N jurors and a majority: a majority averages the disagreement away, which `/plot-panel` forbids. Two readings produce the signal at the lowest cost.

## Skill and hooks

Plot 2.36.1 already covers about half of the material. The change reuses that coverage and adds only what is missing (`[decision-skill-and-hooks]`).

| Element | Existing coverage in Plot 2.36.1 | Gap |
|---|---|---|
| A rule: technology in place in its simplest form first | `tracer-bullets`: one thin vertical slice through all layers, production code, triggered by technical uncertainty | None; reuse unchanged |
| Incomplete Slices | `tracer-bullets` anti-patterns ("building one layer first", "skipping layers"); the panel's Deliverable lens ("does every slice name something that ships") | Partial: nothing checks that each slice goes through all layers |
| Feature Overlap | The panel's Contradiction lens (disagreement with a sibling plan or a decision) | Covered across plans, not between the increments of one plan |
| Feature Fragment | The Deliverable lens | Partial: nothing checks for the missing interaction at the system boundary |
| Obfuscated Slices | `/plot-idea` writes a `builds:` annotation per slice | The data exists, nothing checks it; two slices with the same `builds:` value are a finding a script can detect |
| Feature Gap | None | New |
| Scattered Slices (a scenario maps to no slice) | None | New |
| Behaviour-slicing symmetry | None | New |
| The shape, the blind juror, the O examples gate, V groundwork independence, the H finding (split the plan) | None | New |
| Fixer only for a contained fix (`[decision-triage-routes]`) | `fleetd` starts the fixer by rule on every HIGH finding and every red CI run of a dead desk | New: the reviewer routes each finding and the fixer confirms the route (`[decision-fixer-trigger]`) |

The change has four parts:

1. A new skill, `feature-shapes`, holds the knowledge: the five shapes, the tests in "A versus O", the slicing rule per shape, the six anti-patterns as checks, the behaviour-slicing check, and the registration example. The hooks need one source for their rubric; without the skill, every hook copies the rubric.
2. A new panel lens in `challenge-the-plan`, "Shape and slices": the juror classifies the plan blind (`[decision-who-sets-shape]`) and runs only the checks that nothing else covers: Feature Overlap with behaviour already in the code (the largest failure class in "Factory failures"), Feature Gap, Scattered Slices, symmetry, the slicing rule of the shape, the O examples gate, and an H shape as a finding that the plan must be split. Overlap between plans stays with the Contradiction lens, and Feature Fragment with the Deliverable lens.
3. A new step in `/plot-idea`: the author proposes the shape with its layer and who resolves it, and a script checks the slices for duplicate `builds:` values (Obfuscated).
4. `tracer-bullets` stays unchanged. The skill states that the first wave of an A plan is a tracer bullet and refers to it.

Constraints:

- All four parts live in the Plot repo (plot-pm/plot), see "Skill home". They are upstream contributions that Plot's maintainer must accept.
- `challenge-the-plan` calls its four lenses "a guess nobody has measured". A fifth lens must come with a measurement: the first-pass rate and the share of fixes in each anti-pattern class, before and after the lens (`[decision-factory-measures]`).

## Delivery order

The parts reach plot-pm/plot in three steps (`[decision-delivery-order]`, revised by `[decision-routes-first]`). The order follows the evidence: the largest sprint-level gap is a person admitting 5 to 6 tickets per sprint ("Sprint-goal data"); the checks lens saves at most a fixer round on about 6% of PRs ("Factory failures"); the shape letters are reliable and predict in direction, with the gates waiting for the `Shape` field ("Shape kappa test").

1. Routes and admission: the route record for findings of every severity (`[decision-route-record]`), the fixer trigger (`[decision-fixer-trigger]`), and the admission cycle for same-sprint tickets ("Admission cycle").
2. Checks and instrument: the method half of the skill (anti-patterns, behaviour slicing, the worked example), a list in each plan of the existing behaviour it touches and must keep (the drafts' remedy for Feature Overlap, written in `/plot-idea`), a lens with the checks the data supports (Feature Overlap with behaviour already in the code, behaviour-slicing symmetry, Scattered Slices, Feature Gap, and the duplicate-`builds:` check for Obfuscated), and the optional `Shape` field with the author step in `/plot-idea`. The author and the blind juror record their letters; nothing is gated on them. This starts the prospective test of `[question-shape-hypothesis]`. The route record of step 1 measures the lens.
3. Shape gates (their condition, two agents agreeing on the letters, is met with kappa 0.80, `[decision-shape-kappa]`): the disagreement finding of `[decision-who-sets-shape]`, the O examples gate, the H finding (split the plan), the shape-specific slicing rules, and the shape-based triage routes.

Each step is one plan in plot-pm/plot. The author approves this design; each plan then goes to plot-pm/plot as a Draft plan through Plot's own review channel, where Plot's maintainer accepts or amends it (`[decision-approver]`).

## Admission cycle

A ticket joins the running sprint without a person only when it comes from a finding on a PR of a current sprint item (`[decision-admission-sprint-item]`). The rule is narrow and mechanical: the sprint already committed to that item, so a fix of its PR serves the sprint goal without a judgement about the goal text.

The cycle admits a ticket when all of these hold:

1. The ticket's finding comes from the review of a PR whose plan is an item of the current sprint.
2. The reviewer, and where it ran the fixer, routed the finding `ticket` (same sprint), not `next-sprint` (`[decision-fixer-trigger]`).
3. The ticket's plan passes the checks of step 2 once they exist; until then, the plan names the existing behaviour it must keep and its `Done when`.

The cycle writes the scope-change line "Added [slug] … admitted by the cycle: finding on #<PR> of [<sprint item>]" instead of "approved by <person>". Every other ticket waits for the next sprint planning, where a person admits it as today.

The W43 and W44 burst (375 finding tickets in two weeks, "Slow findings") would not pass this rule unchanged: findings outside current sprint items wait for planning. A capacity bound is not part of the rule; the route record shows whether one is needed.

## Skill home

The skill lives in the Plot repo (plot-pm/plot), beside `tracer-bullets`, as its single home (`[decision-skill-home-plot]`). No second copy exists in a Quatico repo: two copies of one method drift apart.

The skill has two halves:

| Half | Works without Plot | Use |
|---|---|---|
| Method: the shapes, the tests in "A versus O", the six anti-patterns, behaviour slicing, the registration example | Yes | Gherkin features, ticket triage, discovery hand-offs |
| Factory integration: the shape on the plan, the blind juror, slice exceptions, the O examples gate, the first-pass rate per shape, drift after approval | No | Needs a plan, its slices, the panel and a shape field |

The objective of this story is the second half, so the skill belongs where plans live. Plot already hosts method skills beside its lifecycle (`tracer-bullets`, `challenge-the-plan`, `story-tracking`), and in Plot every hook is internal to one repo.

The shape becomes an optional parsed Plot field from the start: a `- **Shape:**` line in `## Status` (or `shape:` in YAML front matter), normalized to `V|A|H|I|O|UNKNOWN|NONE` like the other fields, and a `<!-- shape: A -->` annotation on a slice's branch line for the exception in `[decision-shape-per-plan]`. Like `Sprint:` and `Story:`, an absent field costs nothing. The field is the instrument of the shape test: the blind juror compares against it, slice exceptions refer to it, the first-pass rate is counted per value, and the preflight of `/plot-implement` reports a change after approval. Until the shape gates pass their test, it gates nothing (`[decision-delivery-order]`). The backbone of the design is the route record (`[decision-route-record]`).

The Quatico team keeps the unpublished article drafts and the measurement data from its customer repositories.

Consequences:

- The method becomes public under CC0, the license of Plot. The author accepted this on 2026-12-08.
- The skill, the field, the lens, the `/plot-idea` step and the drift check are upstream contributions that Plot's maintainer must accept.

## The anti-patterns

Draft B names three for horizontal slicing (system functionality into features) and three for vertical slicing (a feature into stories or slices). Each is a check an agent can run on a plan.

| Anti-pattern | Kind | How it shows in a plan | Shapes most at risk |
|---|---|---|---|
| Feature Gap | horizontal | Scenarios name only new elements and no element of the increment before | all; hardest to see in A and O |
| Feature Overlap | horizontal | Acceptance criteria contradict those of an earlier increment | all; A and O hardest to see |
| Feature Fragment | horizontal | No interaction with the system; reads as a task or a technical capability | all except I; a long argument about the shape is itself a sign |
| Scattered Slices | vertical | Aspects of the feature map to no slice, so technical decisions fill them | A, O, large H |
| Obfuscated Slices | vertical | Slices name no design element, or the same one, so ownership of a change is unclear | all; A and O most often |
| Incomplete Slices | vertical | A slice is not end to end and reads as a task (only the data model, only the API) | V, O, A; too-small I |

## Remaining brainstorm points

The four brainstorm areas (slicing, interrogation, estimating, triage of findings) are decided in the sections above. Points still open for the skill's text:

- How the shape rules relate to `/plot-reslice` (one branch per wave): an H plan is split into plans (`[decision-h-parts-are-plans]`), a wave with several branches is resliced; the skill must say which tool applies when.
- INVEST asks for independent stories; Plot waves order slices on purpose. The V groundwork slice is a Plot wave 1. The skill must say when a dependency is a wave and when it is a defect.
- The estimating rules per shape stay proposals until the shape gates apply (step 3 of "Delivery order"): I slices with outside acceptance criteria are one-pass candidates; H slices are not (split the plan); V slices only after the groundwork slice merges; A slices after an agent's technology spike; O slices after domain examples from a domain expert.

## Factory failures

Measured on 2026-12-08 in plot-pm/plot, the only repository with a factory history: 2,423 `plot: claim` commits. The other local Plot repositories have 11 claims or fewer each. Source: the automated review logs `.plot/logs/review-<PR>-<sha>.log` and the merged PRs from `gh pr list` (`[decision-factory-failures]`).

| Set | Count |
|---|---|
| Merged PRs with an automated review | 573 |
| Of these, on a factory branch (with a `plot: claim` commit) | 296 |
| Merged at the commit the first review read (first-pass rate) | 258 (87%) |
| Of these, merged with MEDIUM findings of the first review open | 123 (48% of the 258); none had a HIGH finding |
| Merged at the first reviewed commit with no MEDIUM or HIGH finding (MEDIUM-free first pass) | 135 (46%) |
| With own fix commits after the first review (first-parent, without main merges and bookkeeping) | 25 (8%) |

Limits of this proxy:

- All commits have the same author and the same `Co-Authored-By` trailer, so a fix by a person and a fix by the factory's fixer agent look the same. The 87% is therefore the first-pass rate; the one-shot rate is at least 87% (`[decision-factory-measures]`).
- Commits before the first review are not visible.
- Later bugs that point back at a PR are not counted.

Classification of the 25 fixes (`[decision-blind-fix-classification]`): two agents read the first review of each PR without the earlier labels and classified its most severe finding. They agree on 24 of 25 (96%, Cohen's kappa 0.94).

| Class | PRs (both readers) | Share | Anti-pattern |
|---|---|---|---|
| Overlap: the change breaks behaviour that existed before (#3502, #3934, #3431, #3695, #3981, #3826, #4011 and others) | 11 | 44% | Feature Overlap |
| Missing scenario: a failure, edge or concurrency case the change did not consider (#3916, #3500, #3942, #3671, #3890, #3653 and others) | 7 | 28% | Behaviour slicing (success against failure), Scattered Slices |
| Wrong target: the intended thing at the wrong place or object (#3211, #3234, #3704, #3868) | 4 | 16% | None; an implementation slip for tests and the fixer |
| Source contradiction (#3603) | 1 | 4% | None; the consistency pass of `challenge-the-plan` covers it |
| No finding in the first review (#4015) | 1 | 4% | — |
| Split between wrong target and missing scenario (#3420) | 1 | 4% | — |

An earlier, preliminary classification by one reader from the headlines, not blind, had the same totals per class, but 9 of its 16 labels differ from the blind result (three Overlap are missing scenarios, three missing scenarios are Overlap, three of four source contradictions are other classes). Matching totals hid the errors per item; measures in this story need checks per item.

Consequences:

1. Feature Overlap is the largest failure class (44% of the fixes), and Plot does not cover it: the Contradiction lens compares a plan with sibling plans and decisions, not with behaviour already in the code. Proposal: the plan names the existing behaviour it touches and must keep, as the drafts ask ("mention a change of existing functionality in the feature description"), and the "Shape and slices" lens checks that list.
2. Behaviour slicing is the second lever (28% of the fixes).
3. Source contradictions are rare (1 of 25), so the consistency pass matters less here than first assumed. Implementation slips (16%) are not plan defects: neither shapes nor anti-pattern checks catch them; tests and the fixer do.
4. The first shape test did not show that the shape letters help; the kappa test on the plans both readers agree on does, in direction: O plans need a fix more often, I plans less often ("Shape kappa test"). The anti-pattern checks and the triage routes stay the parts with the most data.
5. The checks have a limit: fixes are 8% of factory PRs, and the plan-level classes (Overlap and missing scenario) are 72% of them, about 6% of factory PRs. Perfect checks raise the first-pass rate from 87% to about 93% at most. The main measure is sprint-goal completion (see "Sprint-goal data").
6. All data comes from one repository, Plot, which builds its own tooling. There, O means Plot's own process rules and the user is the operator. The results may not transfer to customer repositories (`[question-transfer]`).

## Shape hypothesis test

A retrospective test on 2026-12-08 does not show that the shape predicts the first-pass rate (`[decision-shape-test-inconclusive]`). The result is inconclusive, not negative, and the author expected it.

Method: four agents classified the 144 plans behind 290 mapped factory PRs of plot-pm/plot blind, without the outcomes; the result was joined with the first-pass outcome of each PR.

| Shape | PRs | Fixed | First-pass |
|---|---|---|---|
| I | 50 | 1 | 98.0% |
| A | 86 | 7 | 91.9% |
| V | 40 | 4 | 90.0% |
| H | 40 | 4 | 90.0% |
| O | 74 | 9 | 87.8% |

- Chi-square 4.18 with 4 degrees of freedom (p about 0.38; the 5% threshold is 9.49). With high-confidence calls only (97 PRs), the range narrows to 87.5% to 93.3%.
- The direction matches the drafts: I is the easy shape, O the shape that needs knowledge of the intention. Two O fixes concern the Mine filter and the assignee, which are questions of intention.

Weaknesses:

1. Each agent read only part of each plan (title, goal, Changelog or Done when), and no agreement between two readers was measured. The letter counts differ per batch (13 V in one batch, 0 in another); the kappa test shows that the plans differ, not the readers: the batches are cut by date, and the early plans are board and UI work ("Shape kappa test").
2. 25 fixes against a first-pass base of 91% leave little room for a difference.
3. The 40 PRs classified H come from plans that, by `[decision-h-needs-slicing]`, were not fully sliced; the test treats H as a shape like the others.

Stronger test, the next step of `[question-shape-hypothesis]`:

1. Two blind full-text readings per plan with an agreement measure (Cohen's kappa), the mechanism of `[decision-who-sets-shape]`. Done: see "Shape kappa test".
2. A prospective test: record the shape when the plan is written and measure over the next sprints.
3. More outcomes than first-pass: escape-hatch use, in particular whether O findings route to next-sprint tickets. The shape can predict the route of a finding better than the need for a fix.

## Shape kappa test

Two agents agree on the shape letters, and on the plans both agree on, O and I predict the fix rate in the direction the drafts state (`[decision-shape-kappa]`). Method: eight agents, two independent blind readers for each of four batches of 36 plans (the 144 plans behind 290 factory PRs of plot-pm/plot), without outcomes or the other reader's output.

| Batch | Plans | Agreement | Kappa |
|---|---|---|---|
| aa | 36 | 86% | 0.82 |
| ab | 36 | 75% | 0.65 |
| ac | 36 | 86% | 0.81 |
| ad | 36 | 92% | 0.89 |
| All | 144 | 85% | 0.80 |

The disagreements are small and spread: A against I 6 times, H against O 3 times, V against H 2 times. Both readers of batch aa found 11 and 10 V plans, both readers of batch ab 1 and 0: the per-batch difference of the first test came from the plans, not from the readers.

Prediction on the 122 plans both readers agree on (236 PRs):

| Shape | PRs | Fixed | First-pass | Plans with a fix |
|---|---|---|---|---|
| I | 55 | 1 | 98.2% | 1 of 37 |
| H | 16 | 1 | 93.8% | 1 of 4 |
| V | 28 | 2 | 92.9% | 2 of 12 |
| A | 72 | 7 | 90.3% | 7 of 37 |
| O | 65 | 11 | 83.1% | 10 of 32 |

- O against the rest: 31% of O plans needed a fix, 12% of the other plans (Fisher's test, p about 0.03 per plan, about 0.02 per PR).
- I against the rest: 1 of 37 I plans needed a fix (p about 0.004 per plan).
- The drafts and this story's estimating proposal stated the direction before the test: I is the easy shape, O the shape that needs a domain expert's examples.

Limits:

- Several readers did not read every plan in full: they read Motivation, Design and Slices, some only the first 16 to 45 lines. Kappa 0.80 holds despite that.
- Two shapes compared against the rest, with p near 0.02: the data supports the direction, not a large effect.
- Plot only, retrospective; H has only 4 agreed plans.

Consequences:

1. The shape letters are a reliable instrument: the gate condition of `[decision-who-sets-shape]` is met.
2. The O examples gate has data behind it: fixes concentrate in O plans.
3. The forward-looking test (shape recorded at plan time) and the transfer test stay open (`[question-shape-hypothesis]`, `[question-transfer]`).

## Triage of findings

The factory completes a sprint with two escape hatches: (i) the fixer agent, which `fleetd` starts unattended on a HIGH review finding or a red CI run (two attempts per PR, then one ticket), and (ii) tickets opened during the sprint. The supervisor agent must balance the two: fix a problem in place when the solution is obvious and causes no drift, and defer other work into a ticket that is triaged and planned into the same sprint or the next one (`[decision-triage-routes]`).

| Route | When | Test from this story |
|---|---|---|
| Fixer, in place | The solution is obvious and causes no drift | The fix stays inside the slice's own design elements (its `builds:`) and its `Done when`, and changes no behaviour the plan does not name: an I-shaped, contained fix |
| Ticket, same sprint | An automated cycle can plan, slice and estimate the work, and the work clearly contributes to the sprint goal | Shape V, I or A: an agent has the knowledge (A gets its tracer or spike first); an H ticket is sliced further first; the ticket passes the shape and slicing checks without a person |
| Ticket, next sprint | The work needs human judgement or new insight into the intention | Shape O (domain meaning, which needs a domain expert's examples), two readings of the shape disagree (the Fragment sign), or the work does not contribute to the sprint goal |

A fix drifts when it changes a design element of another slice (Obfuscated Slices) or behaviour that the plan does not name (Feature Overlap).

Until the shape gates apply (step 3 of "Delivery order"), the routes use only the shape-free tests: the slice's `builds:`, its `Done when`, and whether the intended behaviour is open (`[decision-fixer-trigger]`). The shape column of the table is the step-3 refinement.

The failure classes in "Factory failures" route as follows:

- Source contradiction: the obvious fix follows the source; fixer.
- Wrong target (an implementation slip): the fix moves the action to the right place or object; fixer.
- Missing edge case: fixer when existing behaviour implies the expected outcome; otherwise the outcome is a question of intention, and a ticket.
- Feature Overlap: fixer when the earlier behaviour is the agreed contract and the fix restores it; next sprint when the two expectations conflict, because a person decides which one wins. The drafts' remedy prevents this case upstream: the plan names the existing behaviour it touches.

The factory has three measures (`[decision-factory-measures]`):

1. First-pass rate: the PR merges at the commit the first review read, with no fixer round. It measures plan quality and is the measure for `[question-shape-hypothesis]`. Measured: 87%. A MEDIUM finding does not block a merge, so the rate counts 123 PRs merged with open MEDIUM findings as passes; the MEDIUM-free first pass is 46% (`[decision-medium-free-first-pass]`). Both readings are reported, and the route record gives every MEDIUM finding a route.
2. Escape-hatch use: the share of findings routed to the fixer, to a same-sprint ticket and to a next-sprint ticket. It measures the supervisor's balance: a fixer fix that later causes a bug was drift; a next-sprint ticket that had an obvious fix was over-cautious.
3. Sprint-goal completion: the sprint goal is met with only the two escape hatches, and every finding the sprint raises has a route (`[decision-sprint-reach]`). It is the factory's main measure; the one-shot rate per slice (`[decision-one-shot-definition]`) is a detail under it.

## Sprint-goal data

Measured on 2026-12-08 in plot-pm/plot `docs/sprints/` (42 sprint files, W34 to W51, 40 closed) and in its GitHub issues (`[decision-sprint-goal-data]`).

By checkbox, sprint goals are almost always met:

| Reading | Result |
|---|---|
| Closed sprints with every Must Have ticked | 37 of 40 |
| Misses | W39 (29 of 30 Musts), W49, W50 |
| Items added during a sprint | 182; mean per sprint 0.6 in W34 to W39 (before the fleet), 6.2 in W40 to W45, 5.3 in W46 to W51 |
| Items moved, removed or carried over | 25 |

The checkbox does not measure the definition. It records that planned items were delivered, not that no person acted. The one Must that tested the definition ("a second person runs the Bitbucket run sheet in a customer repository, and the fleet takes one slice … to a merged pull request with no person writing the brief, reviewing or merging") missed in W49, W50 and the active W50 sprint, each time with "the run did not happen". The fixes it needed shipped; the run was not scheduled.

A person acts at three points today:

1. Admission of tickets during a sprint: scope-change lines read "Added [slug] … approved 2026-12-07" or "approved by jwloka". Escape hatch (ii) passes through a person, about 5 to 6 times per sprint since the fleet started.
2. Release and merge operations, from the retrospectives: "the release pull request gets no checks of its own until a person approves the bot's CI run" (W41), "a person merged #3053" (W44), "the operator stopped the fleet for hours to approve" (W47).
3. Recovery and bookkeeping: "a person recovered the desk by hand" (W40), "all 11 were booked by hand" (W47); W48 records "no plan was booked by hand".

The sprint files do not record person touches systematically; about 16 of 42 have a retrospective.

With the findings counted, the reach of the sprints is much smaller. Tickets whose body cites a review finding (`"review finding"` or `plot-review`), matched to sprint windows by creation date:

| Reading | Count |
|---|---|
| Finding tickets opened during a sprint | 543 |
| Closed within the same sprint | 203 (37%) |
| Closed in a later sprint | 304 (56%) |
| Still open | 36 (7%) |
| Recorded as an item in the same sprint's file | 11 |

- Close reasons: 423 completed (median 5 days to close; 239 within 5 days, 158 after more than 14 days), 84 not planned.
- The findings come in bursts: W41 "the gates and the review findings" 237, W43 "bugfix 2-28-2" 199, W44 64; 96 tickets on 2026-10-24 alone.
- Limits: the severity is not readable reliably from the ticket bodies; sprint windows overlap where two sprints run in parallel; "closed" counts the ticket, not the PR that fixed it.

Consequences:

1. The sprints did much finding work that their records do not show: 203 tickets closed inside their sprint, 11 of them in a sprint file.
2. About a third of the findings had no timely route: 158 took more than two sprints and 36 are still open, about 35% together. By `[decision-triage-routes]` each needed the fixer, a same-sprint ticket, or a next-sprint ticket with a reason. The share is mostly an artifact of one burst: 185 of the 194 slow tickets were filed in W43 and W44, before the fixer started; since W45 only 20 finding tickets were filed at all. Most of the slow tickets had an in-sprint route (see "Slow findings").
3. The largest person touch is the admission of tickets, about 5 to 6 per sprint. The automated plan, slice and estimate cycle of `[decision-triage-routes]` is what can replace that approval. This gives the checks and the triage routes a role that the first-pass data could not show: at 87% first pass, plan quality is not the bottleneck; admission of new scope without a person is. The shapes join that cycle only with the shape gates (step 3 of "Delivery order").
4. Release approvals, merges and desk recovery are outside this story; Plot's fleet work owns them (W51 "the fleet stops only where it must").

The sprint measure counts the findings a sprint raises (`[decision-sprint-reach]`). For each sprint:

1. Goal items delivered without a person.
2. Findings born in the sprint, each with its route: fixed in the sprint (fixer or same-sprint ticket), deferred to the next sprint with a reason (intention or human judgement), or dropped (not planned) with a reason.
3. Findings without a route: open, or deferred with no recorded reason. This share is the defect the measure counts; over W41 to W50 it was about 35%, mostly from the W43 and W44 burst ("Slow findings").

The route of each finding is also its escape-hatch use, so measure 2 of `[decision-factory-measures]` becomes computable once the route is recorded (`[decision-route-record]`).

## Slow findings

Most of the slow finding tickets belonged in their own sprint (`[decision-slow-findings]`). Two agents read the full text of the 194 tickets (158 that took more than 14 days, 36 still open) independently, without dates or outcomes, and routed each by `[decision-triage-routes]`.

| Result | Count |
|---|---|
| Agreement of the two readers | 78% (Cohen's kappa 0.63; 0.74 and 0.53 on the two halves) |
| Both readers: fixer or same-sprint ticket | 159 (82%) |
| Both readers: fixer | 63 (32%) |
| Both readers: next sprint | 7 (4%) |
| At least one reader: next sprint | 17 (9%) |
| Open tickets (36) | 20 same sprint, 11 fixer, 1 next sprint, 4 split |

The main disagreement is DROP against FIXER (14 tickets): one reader dropped 17 tickets that the other would fix.

The slow tickets cluster in one burst:

| Week | Finding tickets | Slow |
|---|---|---|
| W41 | 82 | 0 |
| W42 | 66 | 8 |
| W43 | 271 | 98 |
| W44 | 104 | 87 |
| W45 to W50 | 20 | 1 |

Consequences:

1. The slow tail was a problem of capacity and routing, not of hard cases: four in five fixes fit in the sprint, but the burst of 375 tickets in two weeks exceeded what a sprint takes in, and nothing routed the findings.
2. The fixer has largely closed the gap: since it answers HIGH findings, few finding tickets are filed.
3. The fixer creates a blind spot: a finding it absorbs leaves no ticket and no record; the route record closes it (`[decision-route-record]`).
4. Route classification is a usable instrument today: two agents agree on routes with kappa 0.63, and on shape letters with kappa 0.80 ("Shape kappa test").

Limits: the readers saw the ticket text, not the code; agents wrote the tickets with cause and expected behaviour, which can make a fix look more obvious than it is.

## Route record

Plot records most route events today, but machine-local and without the reason; the sprint file records only admitted items (`[decision-route-record]`).

| Record (Plot 2.36.1) | Content | Location | Durable |
|---|---|---|---|
| Run log `.plot/state/run-log.tsv` | One line per fleet action: `fixer-start`, `fixer-end`, `ci-rerun`, `ticket-open`, `ticket-status`, `review-start`, `merge`, `merge-hold`, `nobody` and others, with plan, branch, PR, head, outcome and time | Machine-local | No; not tracked, and the W51 sprint goal names 69% of it as never read back |
| Fixer attempts `.plot/state/fixer-attempts/<pr>.json` | The fixer's attempts and re-runs per PR | Machine-local | No |
| Ticket records `.plot/state/tickets/<pr>.json` | The ticket `fleetd` opened after two failed fixer attempts | Machine-local | No |
| Review logs `.plot/logs/review-<pr>-<sha>.log` | The findings with severity | Machine-local | No |
| Sprint file `### Scope Changes` | "Added [slug] … approved 2026-12-07" | Tracked | Yes, admitted items only, as prose |
| Ticket body | A `Sprint: <slug>` line (for example #4033) | GitHub | Yes |

Missing: the reason for a route, the findings the fixer absorbs (only in machine-local logs), and person touches (only "approved by" in scope changes).

The record has three parts:

1. The fleet logs each route when it happens, with two new run-log steps. `route` has the outcome `fixer`, `same-sprint`, `next-sprint` or `drop` and a reason; the supervisor writes it when it routes a finding. `person` names what a person did; it is written where a gate or hold already sees a person act: an approval, a hold a person lifted, a merge outside the merge step of `fleetd`. The run log already has the line shape (plan, branch, PR, head, step, outcome, time), so the change is two step values, not a new record.
2. The sprint close writes the summary into the tracked sprint file. `/plot-sprint close` generates a `## Findings` section from the run log, the fixer attempts, the ticket records and the review logs, one row per finding (PR, severity, route, reason, result), and a `### Person touches` list. The data becomes durable, shared across machines and countable across sprints, and the run log gets a reader.
3. Tickets carry their route: next to the `Sprint:` line, a `Route: next-sprint — <reason>` line. A same-sprint ticket that the automated cycle admits gets the scope-change line "admitted by the cycle" instead of "approved by <person>", which shows whether the person touch at admission is gone.

Placement:

- The route record belongs to step 1 of "Delivery order" (`[decision-routes-first]`): it measures today's routes before the checks lens of step 2, and then the routes before and after the lens and the share of findings without a route. It records findings of every severity, MEDIUM included (`[decision-medium-free-first-pass]`).
- The `handoffs` plan of Plot's W51 sprint carries the run-log repairs and the `nobody` hold. The `route` and `person` steps belong in that run-log work, not in a parallel change.
- The change is fleet work in plot-pm/plot and an upstream contribution like the other parts.

## Fixer trigger

The reviewer and the fixer apply the drift test of `[decision-triage-routes]`, not a rule in `fleetd` (`[decision-fixer-trigger]`). The rules in `fleetd` are deterministic and read host facts; whether a fix is contained is a judgement that needs the plan, the slice and the diff, and the reviewer already reads them.

Today in plot-pm/plot:

- `highArm` (`packages/domain/src/rules/slice-pr-next.ts`, arm 4) starts the fixer on a review status `failure` on the PR's head (any HIGH finding) until the attempt budget is spent; after two failed attempts `fleetd` opens a ticket. The arm reads nothing about the content of the finding.
- The fixer role (`.claude/agents/fixer.md`) "fixes one pull request's review findings". Its hooks deny merges, protected files and closing an issue; nothing limits a fix to the slice's scope.
- The reviewer reports findings by severity, and `fleetd` parses its last line `Findings: HIGH n, MEDIUM n, LOW n`.

Every HIGH goes to the fixer, also a finding that needs a person's decision. That is where drift comes from.

The design has four parts:

1. The reviewer routes each finding. Next to the severity, each finding gets a route with a reason from the triage tests: `fixer` (the fix stays inside the slice's `builds:` elements and its `Done when`), `ticket` (an agent can plan the fix, but it reaches beyond the slice), or `next-sprint` (the intended behaviour is open, or two behaviours conflict). The last line adds `Routes: fixer n, ticket n, next-sprint n`, which `fleetd` parses like the severities. A HIGH finding never gets `drop`; the routing readers disagreed most between drop and fixer ("Slow findings").
2. `fleetd` acts on the routes, as an extension of `highArm`. When every HIGH is routed `fixer`, the fixer starts as today, and MEDIUM findings routed `fixer` go along in the same run. A HIGH routed `ticket` spends no fixer attempt: `fleetd` opens the ticket at once through the existing `ticket-open` path with a `Route:` line, the PR stays held, the automated cycle plans the fix, and the slice's own agent gets it as a correction. A HIGH routed `next-sprint` holds the PR with the reason and puts a ticket in the next sprint, because a person decides which behaviour wins.
3. The fixer confirms the route before it commits. A new rule in `fixer.md`: when the fix must change something outside the slice's `builds:` elements, or behaviour that `Done when` does not name, the fixer stops without a commit and writes the route `ticket` with its reason. `fleetd` records `fixer-end` with the outcome `rerouted` and opens the ticket. The reviewer predicts and the fixer confirms, so one wrong call meets a second check.
4. Every route, from the reviewer and from the fixer, is a `route` line in the run log (`[decision-route-record]`), and the sprint close counts it.

Two routing agents agree with kappa 0.63 ("Slow findings"): enough to route, not enough to route without a second check, which point 3 supplies.

The drift test uses no shape letter, only the slice's `builds:`, its `Done when` and the question of intention. It belongs to step 1 of "Delivery order", together with the route record and the admission cycle (`[decision-routes-first]`). The shape-based routes (O to the next sprint, an H ticket split first) belong to step 3.

## Transfer to customer repositories

The transfer of the results to customer repositories cannot be measured yet (`[decision-transfer-test]`). Counted on 2026-12-08:

| Repositories | Factory branches (`plot: claim`) | Merged PRs | Automated review logs |
|---|---|---|---|
| Four customer repositories on Bitbucket | 22 (2 to 11 per repository) | 21 | 0 |

- The automated review did not run on Bitbucket: `fleetd` dropped every Bitbucket row as `base-unread` until the W49 sprint "plot builds axsy" (2.41.0). The 21 PRs have no first review, so no first-pass rate, no findings and no failure classes.
- Persons reviewed and merged: the W49 sprint goal says "a person still wrote the brief, reviewed and merged". The unattended proof run in a customer repository has carried over three times without taking place.
- 21 PRs are too few even with full data: the Plot test with 290 PRs already had too few failures to separate the shapes.

A hypothesis from the branch names, not data: the shapes fit their original meaning better in customer repositories than in Plot. Branches that name domain rules about quotes and providers read as O, branches for a page or a list view as V, and a branch for an external API version as A. In Plot, O means Plot's own process rules and the user is the operator; in a customer repository, O is a business rule that a domain expert decides. The shapes can therefore predict better there, which a test must show.

The transfer test, the next step of `[question-transfer]`:

1. Precondition: the Bitbucket auto-review runs (2.41.0) and the route record of step 1 of "Delivery order" exists, so that first reviews, findings and routes are recorded.
2. Entry point: the carried-over Must, the unattended run in a customer repository, the first factory run in a customer repository without a person in the loop.
3. Measures, with the methods used in Plot: first-pass rate, blind two-reader classification of the fixes, routes of the findings, blind shape classification with kappa.
4. Comparison only after about 100 factory PRs across the customer repositories. Below that, the failure classes can be compared, the shapes cannot.

Until then, the results of this story hold for Plot only.

## Worked example: the registration slices

The drafts end the registration example with "what's wrong with the slices?" and give no answer. This section is the answer (`[decision-slices-puzzle-answer]`) and the worked example for the skill.

Feature 1, "Registration for information events", has three scenarios: a student selects an event, a logged-in student registers (acknowledgement, email to registration@, cancel button), and the student cancels the registration.

### Defects in the five slices

1. Feature Overlap: slices 3, 4 and 5 (details UI for any user, validation, pre-fill for logged-in users) implement the scenarios of feature 2, "Registration with custom details", not of feature 1. The V-shape reasoning has the same error: "validates user input, displays a warning" describes feature 2, because feature 1 has no input fields.
2. Scattered Slices: the scenario "Student cancels registration" maps to no slice, so a technical decision fills it or nothing does.
3. Incomplete Slice: slice 1 adds a button and a confirmation but registers nothing. It is UI only, not end to end, and it confirms to the user something that did not happen.
4. Dependency between V slices: every later slice needs the button of slice 1. The drafts ask for groundwork that keeps the other slices independent; here the groundwork slice carries no value of its own.
5. Obfuscated Slices: slices 3, 4 and 5 change the same design element, the registration form, so ownership of that element is unclear.

### Defects in the scenarios

6. Hidden state: after registration the event shows a "cancel registration" button, so the portal must remember who registered. Feature 1 only sends an email, and the "list of attendees" first appears in feature 2. Draft B's boundary rule (who owns the state) shows a data-model element that the V-shape does not admit. This is also a Feature Gap between the two features.
7. Behaviour slicing (Draft B section 1) finds missing scenarios:
   - Input against output: registration sends an email; cancellation sends nothing.
   - Success against failure: "selects an event" shows the button to any user, but registration needs a login, and no scenario covers an anonymous click or a failed email.

### Corrected slicing of feature 1

1. A logged-in student registers for an event: the event shows a register button; the click stores the registration, sends the email and shows the acknowledgement; the event then shows the cancel button. This end-to-end slice is the groundwork and already carries value.
2. A logged-in student cancels a registration: the click shows the acknowledgement, sends a cancellation email and shows the register button again.
3. A visitor who is not logged in clicks register: the portal asks for a login or hides the button. The choice is a product decision.

Feature 2 gets slices 3 to 5 of the drafts, each rewritten to name the part of the form it changes.

## Open questions

- `[question-shape-hypothesis]` Does the shape predict the first-pass rate or the route of a finding? The kappa test answers the retrospective part: the letters are reliable (kappa 0.80), and O and I predict the fix rate in direction (`[decision-shape-kappa]`). Open: the forward-looking test with the shape recorded at plan time (step 2 of "Delivery order"), and whether the shape predicts the route of a finding.
- `[question-transfer]` Do the failure classes and the shapes hold in a customer repository with product features and real users? Not measurable yet: 21 factory PRs across four customer repositories, none with an automated review (`[decision-transfer-test]`). The next step is the transfer test in "Transfer to customer repositories", with the unattended customer-repository run as its entry point.

## Decisions

| Decision | Reason |
|---|---|
| `[decision-story-home]` The story lives in `docs/stories/feature-shapes/` of plot-pm/plot | Moved on 2026-12-08 from a Quatico repository, where it started; a story belongs to the unit that owns the outcome, and every part of the design lives in plot-pm/plot. The unpublished drafts and the data from customer repositories stay with the Quatico team |
| `[decision-one-shot-definition]` A factory one-shots a slice when its PR merges with no commit by a person after the factory's last push, and no later bug or reject points back at it | Measurable from git and Plot records today, per slice; "delivered, not rejected" measures plans and misses fixes inside a PR |
| `[decision-slices-puzzle-answer]` The registration slices show Feature Overlap, Scattered, Incomplete and Obfuscated slices, a V dependency, hidden state and missing scenarios; the section "Worked example: the registration slices" holds the answer and a corrected slicing | Confirmed by the author on 2026-12-08; it closes `question-slices-puzzle` and serves as the skill's worked example |
| `[decision-a-versus-o]` A and O differ by the knowledge that resolves the complexity: technology for A, domain meaning for O; the section "A versus O" holds the tests and the factory consequence | Confirmed by the author on 2026-12-08; it closes `question-a-versus-o`, removes the overlap in Draft B's wording, and tells a factory which slices an agent can de-risk alone |
| `[decision-shape-per-plan]` Each plan names one required shape; slices inherit it; a slice carries its own letter only as an A or O exception that triggers a check; the section "Shape per plan and per slice" holds the rule | Confirmed by the author on 2026-12-08; it closes `question-shape-per-slice`, follows the drafts (shape on the feature), covers the granularity gap, and keeps the one-shot rate measurable per slice |
| `[decision-who-sets-shape]` The author proposes the shape with a reason in `/plot-idea`; one blind juror classifies it in the Draft review; disagreement is a finding a person resolves; O always needs a person; approval fixes the shape; the section "Who sets the shape" holds the rule | Confirmed by the author on 2026-12-08; it closes `question-who-sets-shape`, turns the drafts' disagreement sign into a check, and involves a person only where knowledge is missing or readings disagree |
| `[decision-skill-and-hooks]` A small `feature-shapes` skill holds the knowledge; one new panel lens "Shape and slices", one new `/plot-idea` step and the unchanged `tracer-bullets` are its hooks; the section "Skill and hooks" holds the coverage table | Confirmed by the author on 2026-12-08; it closes `question-skill-or-lenses`, reuses what Plot 2.36.1 covers, and gives the hooks one source for their rubric |
| `[decision-skill-home-plot]` The skill lives in plot-pm/plot beside `tracer-bullets` as its single home; `Shape` becomes an optional parsed Plot field; the Quatico team keeps the drafts and the customer data; the section "Skill home" holds the rule | Confirmed by the author on 2026-12-08; it closes `question-skill-home`; the factory half needs plans and a shape field, every hook becomes internal to one repo, and one copy cannot drift; the method becomes public under CC0 |
| `[decision-factory-failures]` In plot-pm/plot, 258 of 296 factory PRs (87%) merged at the first reviewed commit; the 25 with own fixes match Feature Overlap (about 11), behaviour slicing and Scattered Slices (about 8), and source contradictions (about 4); the section "Factory failures" holds the data | Confirmed by the author on 2026-12-08; it closes `question-factory-failures`; the anti-pattern checks are supported by data, the shape letters stay a hypothesis (`question-shape-hypothesis`) |
| `[decision-factory-measures]` The fixer and same-sprint tickets are part of the factory; the factory has three measures: first-pass rate (plan quality), escape-hatch use (the supervisor's balance) and sprint-goal completion (the main measure); the one-shot rate per slice is a detail under it | Confirmed by the author on 2026-12-08; it closes `question-fixer-in-factory`; `fleetd` starts the fixer unattended, so a fixer commit is factory work, but a fixer round still shows a plan defect |
| `[decision-triage-routes]` The supervisor routes each finding to the fixer (obvious, no drift), a same-sprint ticket (automated plan, slice and estimate; contributes to the sprint goal) or a next-sprint ticket (human judgement or new insight into intentions); the section "Triage of findings" holds the tests | Stated by the author on 2026-12-08; the shape and the anti-patterns give the supervisor testable criteria for its balance |
| `[decision-shape-test-inconclusive]` The retrospective blind test (144 plans, 290 PRs) shows no significant difference in first-pass rate per shape (chi-square 4.18, p about 0.38); the direction matches the drafts; the section "Shape hypothesis test" holds the data and the stronger test | Confirmed by the author on 2026-12-08, who expected the result; the classification was partial, and 25 fixes are too few events; the claim of inconsistent readers is corrected by `[decision-shape-kappa]` |
| `[decision-h-needs-slicing]` H is not a target shape: an H plan has too much complexity or ambiguity on all three layers and is sliced further until each part has the shape V, A, I or O | Team knowledge stated by the author on 2026-12-08; it goes beyond the drafts and turns an H classification into a slicing finding |
| `[decision-delivery-order]` The design reaches plot-pm/plot in three plans: the data-supported checks first, the optional `Shape` field as an instrument second, the shape gates last and only after two agents agree on the letters; the section "Delivery order" holds the steps | Confirmed by the author on 2026-12-08 after the second challenge; agent classifiers seemed to disagree at random, so a shape gate now would send most plans to a person; corrected by `[decision-shape-kappa]`: readers agree with kappa 0.80 |
| `[decision-sprint-goal-data]` By checkbox, 37 of 40 closed sprints met their Musts; with the findings counted, 203 of 543 finding tickets (37%) closed in their own sprint, 11 appear in a sprint file, and about 35% had no timely route; a person admits each ticket added during a sprint; the section "Sprint-goal data" holds the data | Confirmed by the author on 2026-12-08; it closes `question-sprint-goal-data`; the checkbox measured the sprint too shallowly |
| `[decision-sprint-reach]` Sprint-goal completion counts the findings a sprint raises: goal items without a person, each finding born in the sprint with a route, and the share of findings without a route as the defect | Confirmed by the author on 2026-12-08; it makes escape-hatch use computable and measures the supervisor's balance where it acts |
| `[decision-slow-findings]` Of 194 slow or open finding tickets, both readers routed 159 (82%) to the fixer or a same-sprint ticket and 7 (4%) to the next sprint (kappa 0.63); 185 come from the W43 and W44 burst before the fixer; the section "Slow findings" holds the data | Confirmed by the author on 2026-12-08; it closes `question-slow-findings`; the slow tail was capacity and routing, not hard cases, and route classification is reliable enough to use |
| `[decision-route-record]` The fleet logs `route` and `person` steps in the run log; `/plot-sprint close` writes a `## Findings` section and a `### Person touches` list into the tracked sprint file; tickets carry a `Route:` line; the section "Route record" holds the design | Confirmed by the author on 2026-12-08; it closes `question-route-record`, reuses the run log's line shape, makes sprint-goal completion and escape-hatch use computable, and measures step 1 of the delivery order |
| `[decision-blind-fix-classification]` Two blind readers (kappa 0.94) classify the 25 fixes as Overlap 11, missing scenario 7, wrong target 4, source contradiction 1, no finding 1, split 1; it replaces the preliminary table in "Factory failures" | Confirmed by the author on 2026-12-08; it closes `question-blind-fix-classification`; Overlap and missing scenario stay the levers, source contradictions are rare, implementation slips are not plan defects, and 9 of 16 preliminary labels were wrong |
| `[decision-fixer-trigger]` The reviewer routes each finding (`fixer`, `ticket`, `next-sprint`, with a reason); `fleetd` starts the fixer only for fixer-routed HIGH findings and opens a ticket at once for the others; the fixer stops and reroutes when a fix leaves the slice's scope; the section "Fixer trigger" holds the design | Confirmed by the author on 2026-12-08; it closes `question-fixer-trigger`; the drift judgement needs the plan, the slice and the diff, which the reviewer reads, and two-agent routing (kappa 0.63) needs the fixer's second check |
| `[decision-transfer-test]` Transfer to customer repositories is not measurable yet (21 factory PRs in four repositories, no automated review on Bitbucket before 2.41.0); the transfer test starts with the unattended customer-repository run and compares after about 100 factory PRs; the section "Transfer to customer repositories" holds the test | Confirmed by the author on 2026-12-08; `question-transfer` stays open with this test as its next step; until then the results hold for Plot only |
| `[decision-routes-first]` Step 1 of the delivery order is routes and admission (route record, fixer trigger, admission cycle); step 2 is the checks lens with the keeps list and the `Shape` field as instrument; step 3 the shape gates | Confirmed by the author on 2026-12-08 in the third challenge; the largest sprint-level gap is the admission of 5 to 6 tickets per sprint by a person, while the checks lens saves at most a fixer round on about 6% of PRs |
| `[decision-admission-sprint-item]` A ticket joins the running sprint without a person only when it comes from a finding on a PR of a current sprint item, routed same-sprint; every other ticket waits for sprint planning; the section "Admission cycle" holds the rule | Confirmed by the author on 2026-12-08; narrow and mechanical, no judgement about the goal text |
| `[decision-approver]` The author approves the design; each step's plan then goes to plot-pm/plot as a Draft plan through Plot's review channel, where Plot's maintainer accepts or amends it | Confirmed by the author on 2026-12-08; the maintainer reviews a concrete plan, not the whole story |
| `[decision-medium-free-first-pass]` The first-pass rate is reported twice: merged at the first reviewed commit (87%) and with no open MEDIUM or HIGH finding (46%); the route record covers MEDIUM findings | Measured in the third challenge on 2026-12-08: 123 of 258 first-pass PRs merged with open MEDIUM findings |
| `[decision-shape-kappa]` Two blind readers agree on the shape letters with kappa 0.80 (144 plans); on the 122 agreed plans, O plans needed a fix more often (10 of 32) and I plans less often (1 of 37) than the others (p about 0.03 and 0.004 per plan); the section "Shape kappa test" holds the data | Run on 2026-12-08 on request of the author; the gate condition of the shape gates is met, and the earlier claim of inconsistent readers was a misreading of a per-batch difference in the plans |
| `[decision-h-parts-are-plans]` Splitting an H plan produces separate plans, each with one shape; the H plan is replaced by them | Confirmed by the author on 2026-12-08; it keeps one shape per plan intact and keeps the slice exception a separate, small mechanism |

## Session log

- 2026-12-08: Story created on request in a Quatico repository. Both article drafts copied in as sources there. Shapes, anti-patterns and brainstorm areas written down from the drafts; proposals marked as proposals.
- 2026-12-08: Story challenged. One-shot defined (`[decision-one-shot-definition]`). End condition widened from "a skill" to "the change to the planning workflow". Candidate answers recorded for the slices puzzle, A versus O and shape per slice. Estimating proposal corrected: V depends on its groundwork slice, A is agent-resolvable by a spike. Hexagonal mapping challenged. Behaviour slicing, INVEST against waves, `[question-skill-or-lenses]` and `[question-who-sets-shape]` added.
- 2026-12-08: Slices puzzle answered and closed (`[decision-slices-puzzle-answer]`); the answer and a corrected slicing are the worked example.
- 2026-12-08: A versus O answered and closed (`[decision-a-versus-o]`); the hexagonal mapping and the estimating proposal follow from it.
- 2026-12-08: Shape per slice answered and closed (`[decision-shape-per-plan]`).
- 2026-12-08: Who sets the shape answered and closed (`[decision-who-sets-shape]`).
- 2026-12-08: Skill or lenses answered and closed (`[decision-skill-and-hooks]`) after a read of `tracer-bullets`, `challenge-the-plan` and `plot-idea` in Plot 2.36.1.
- 2026-12-08: Skill home answered and closed (`[decision-skill-home-plot]`). A Quatico skill calling `/plot-panel` with its own lens was considered; it was rejected because the factory half needs plans and a parsed `Shape` field, and two copies would drift.
- 2026-12-08: Factory failures measured in plot-pm/plot and closed (`[decision-factory-failures]`). Feature Overlap with existing behaviour added to the "Shape and slices" lens. `[question-shape-hypothesis]` and `[question-fixer-in-factory]` opened.
- 2026-12-08: Fixer in factory answered and closed (`[decision-factory-measures]`). The author named the two escape hatches and the supervisor's balance between fix and defer; recorded as `[decision-triage-routes]` with a fourth brainstorm area, "Triage of findings". The factory's main measure is now sprint-goal completion.
- 2026-12-08: Retrospective shape test run with four blind classifiers on 144 plans; inconclusive (`[decision-shape-test-inconclusive]`), `[question-shape-hypothesis]` stays open with a stronger test. The author added that H means not fully sliced (`[decision-h-needs-slicing]`); the shapes table, the slicing rule, the estimating proposal, the triage routes and the lens follow it.
- 2026-12-08: Story challenged again. Fixed contradictions: the Objective's closed question, the lens text on Overlap, "one-shot rate per shape" in four places, the O and I rows of the shapes table, the H plan in the slice-exception example. Decided the delivery order (`[decision-delivery-order]`) and that H parts are plans (`[decision-h-parts-are-plans]`). Gated the who-sets-shape disagreement on a kappa test. Added the `fleetd` fixer trigger as a gap and four open questions: blind fix classification, sprint-goal data, fixer trigger, transfer to customer repositories.
- 2026-12-08: Sprint-goal data measured from 42 sprint files and 543 finding tickets in plot-pm/plot and closed (`[decision-sprint-goal-data]`). The author asked whether the checkbox measured too shallowly; it did. Sprint-goal completion now counts the findings a sprint raises (`[decision-sprint-reach]`). `[question-route-record]` and `[question-slow-findings]` opened.
- 2026-12-08: Slow findings classified by four agents (two readers per half, full text, blind to dates and outcomes) and closed (`[decision-slow-findings]`). The "about 35% without a route" consequence now names the W43 and W44 burst and the fixer.
- 2026-12-08: Route record answered and closed (`[decision-route-record]`) after a read of the run-log, fixer-attempt and ticket-record code in plot-pm/plot. Added to step 1 of the delivery order.
- 2026-12-08: Blind fix classification by two readers and closed (`[decision-blind-fix-classification]`). The preliminary table in "Factory failures" is replaced; its consequences now name wrong target as a class, source contradictions as rare, and a ceiling of about 93% first pass for the checks.
- 2026-12-08: Fixer trigger answered and closed (`[decision-fixer-trigger]`) after a read of `highArm`, `fixer.md` and `reviewer.md` in plot-pm/plot. Added to step 2 of the delivery order.
- 2026-12-08: Transfer counted in four customer repositories (21 factory PRs, no automated review) and recorded as not measurable yet (`[decision-transfer-test]`); `[question-transfer]` stays open with a transfer test.
- 2026-12-08: Story updated to its current state: Objective widened to anti-patterns and the routing of findings; a "Current state" section added; the hexagonal proposal and its challenge merged into one statement; the brainstorm areas replaced by "Remaining brainstorm points"; the O examples gate and the shape-based routes marked as step 3; the list of existing behaviour a plan must keep added to step 1; stale references to `question-route-record` replaced.
- 2026-12-08: Third challenge. Found that 123 of 258 first-pass PRs merged with open MEDIUM findings (`[decision-medium-free-first-pass]`). Reordered the delivery: routes and admission first (`[decision-routes-first]`). Designed the admission cycle (`[decision-admission-sprint-item]`). Named the approver (`[decision-approver]`). The `Shape` field is now called the instrument, not the backbone. Proposed, not done: move the measurement sections into an auxiliary file `analysis-factory-data.md`.
- 2026-12-08: Shape kappa test run with eight blind readers (two per batch of 36 plans): kappa 0.80; on agreed plans O and I predict the fix rate in direction (`[decision-shape-kappa]`). Corrected five places that relied on "inconsistent classifiers": Current state, the gate condition in "Who sets the shape", weakness 1 of "Shape hypothesis test", consequence 4 of "Slow findings", and the reasons of `[decision-delivery-order]` and `[decision-shape-test-inconclusive]`.
- 2026-12-08: Story moved to plot-pm/plot (`[decision-story-home]`), cleaned for a public repository: no customer repository names, no article drafts; the drafts and the customer data stay with the Quatico team.
