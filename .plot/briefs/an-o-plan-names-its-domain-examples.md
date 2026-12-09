## Implementation brief — the-shape-gates-hold-approval (slice: O needs a person and examples)

- **Plan (canonical):** docs/plans/2026-12-08-the-shape-gates-hold-approval.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/an-o-plan-names-its-domain-examples` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, person merges release PRs only)

This slice is the sixth in heading order. Slices 1 to 4 (#4066, #4072, #4073 and the disagreement slice) are merged on `main`, so `shapeGatesOf`, `shapeReadingAt`, `approvalArm(plan, shape)`, `personCause`, the `shape-h` refusal and `shapeSliceRefusal` exist and this slice extends them. The slice `feature/the-plan-card-names-the-shape-refusal` waits on nothing here and may run in parallel; it owns the card, this slice does not touch it.

### What to build

Under `Shape gates: all`, a plan whose author letter, juror letter or any slice letter is O owes a person, and the person's approval must carry a named domain expert and domain examples. Today `approvalArm` (`packages/domain/src/rules/approval-arm.ts`) sends only a disagreement to `person` (`shapeDisputed`), and `personCause` (`rules/person-cause.ts`) answers `shape-disagree`, `design` or `in-session`. An O plan whose two letters agree therefore approves on the `pr` arm with no expert and no examples. That is the failure this slice closes. The story's evidence is that 10 of 32 O plans needed a fix (31%) against 12% of the rest.

Build, in this order:

1. **`shapeOwed(shape)`** (or the name that fits `shapeDisputed`'s neighbours) in `approval-arm.ts`: true under `all` where the author letter is O, the juror letter is O, or any entry of `reading.slices` has `shape === 'O'`. `approvalArm` answers `person` for it, also where the letters agree.
2. **`personCause`** gains `shape-o`. Precedence is `shape-disagree`, `shape-o`, `design`, `in-session` (`[decision-cause-precedence]`). Extend `shapeLetters` and `personCauseDetail` so the `shape-o` sentence names both letters and the head, for example `author O, juror O on 1a2b3c4`. `shapeLetters` returns `''` today unless the reading is disputed and the juror read a letter, so it needs a form for an agreed O reading, for an O slice letter and for a juror-absent plan. All four callers word their refusal from `personCauseDetail`: `workflows/approve.ts`, `transitions/plan.ts`, `packages/board/src/server/approve.ts` and `packages/board/src/server/entry/approve.ts`. Check each one, not one and assume the rest.
3. **Two refusals** in `workflows/approve.ts`: `shape-o-expert-unnamed` where `## Status` holds no `Domain expert:` ("add `- **Domain expert:** <name>` to `## Status`"), and `shape-o-examples-absent` where `## Design` holds no `### Domain examples` section with at least one Gherkin `Scenario:` line or one example table row ("add a `### Domain examples` section with a scenario or an example table"). Add both to `ApproveRefusal` and to every exhaustive switch over it, including the entry's refusal-to-status mapping (`entry/approve.ts`, the `case 'shape-h':` neighbourhood) and the board route's.
4. **The plan parser** reads `Domain expert:` and the `### Domain examples` section. Find the parser the other `## Status` fields use (the one that yields `approved_raw`) and add the two there, as optional fields, so the refusals read parsed values and not a regex over file text. A placeholder or HTML comment value reads as absent, the way `Shape:` does (`rules/plan-shape.ts`).
5. **`.plot/templates/plan.md`** documents both in a comment, the way the `Shape:` line is documented at line 21. `skills/plot-idea/SKILL.md` names `Domain expert:` and `### Domain examples` for an O plan.

### Decisions the plan settles — do not re-derive them

- **O is a person arm and not a refusal, and agreement does not lift it.** `[decision-a-versus-o]`: either letter O, or an O slice letter, answers `person` also where both letters agree. A refusal for "O" alone would stop a plan a person can legitimately approve. The gate exists to put a named person and the examples in front of the approval.
- **An O slice letter owes the same as an O plan.** The story's O evidence is about domain complexity wherever it sits, so a contained O slice on a V or A plan counts. Do not limit the arm to the plan letter.
- **The check reads that the examples exist, not that they are good.** A section with one `Scenario:` line or one table row passes. The person who approves confirms they are the domain expert's. A prose-quality check here would be a second judge nobody asked for.
- **The shape-o refusals sit after `demandPerson` and before `confirmRefusal`** (`[decision-refusal-order]`): `state-*`, `slice-unnamed`, `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable`, `shape-h`, the four slice-letter refusals, the review-channel switch with `demandPerson` and its cause, `shape-o-expert-unnamed`, `shape-o-examples-absent`, then `confirmRefusal`, the PR readings and the writes. A refused O plan must never merge a plan PR. Assert that a refusal makes no PR read and no write, as the existing `shape-juror-ambiguous` test does.
- **H wins over O.** A plan reading H refuses `shape-h` first, so an H-and-O plan never reaches the O refusals. Do not move the `shape-h` check.
- **The O arm applies only under `all`.** Under `disagree` an agreed O plan takes the arm it takes today (`pr`), and a disputed one takes the `shape-disagree` person arm without the examples check. `all` waits for step 2's minimum sample (about 64 juror-O plans, `[decision-o-arms-window]`), so Plot's own config stays `on`. Do not set `Shape gates: all` in `CLAUDE.md`; a person moves that key only after reading the tally (`[decision-tally-reader]`).
- **An approval keeps its shape** (`[decision-approval-fixes-the-shape]`). Nothing after approval reads the O letter to refuse or route the plan. Do not add an O check to the admission cycle, `/plot-implement` or fleetd.
- **`juror-only` counts.** Where the author letter is `NONE` or `UNKNOWN` and the juror reads O, the juror letter is the plan's letter (`[decision-unread-is-explicit]`), so an author who writes no readable `Shape:` line does not escape the O arm. `author-only` O counts too. A plan with no letter at all reads `unread` and approves as today (`[question-shape-required]`).
- **Rules carried over:** absent is not false (no `Domain expert:` line and an empty one both read unnamed); read an exit code and not an emptiness; `shapeGatesOf` answers `unrecognised` for any other word, and `approve` refuses it before this slice's checks.

### Done when

The plan's slice line for this branch is the specification: under `Shape gates: all`, either letter O or an O slice letter answers `person` with the cause `shape-o`; `approve` refuses `shape-o-expert-unnamed` and `shape-o-examples-absent` with their next steps; the parser reads `Domain expert:` and `### Domain examples`; the template documents both.

Tests that fail first, from the plan:

- `packages/domain/test/approval-arm.test.ts`: a draft `pr` plan with `agree` on O under `all` answers `person` (fails before: `pr`); the same plan under `disagree` answers `pr`; a V plan with an O slice letter under `all` answers `person`.
- `packages/domain/test/workflows-approve.test.ts`: an O plan under `all` with a declared `who` and no `Domain expert` refuses `shape-o-expert-unnamed`; with an expert and no `### Domain examples` section refuses `shape-o-examples-absent`; with a section holding one `Scenario:` line approves; with a section holding one table row approves.
- `packages/board/test/unit/approve.test.ts`: the entry under `PLOT_UNATTENDED=1` refuses an agreed O plan under `all` with "author O, juror O".

Assertions a naive implementation would pass without. Add each:

- An agreed O plan under `on` and under `disagree` still answers `pr`. This catches an arm that ignores the level.
- A disputed plan that also reads O answers cause `shape-disagree`, not `shape-o`. This catches a wrong precedence.
- A `Scenario:` line inside a fenced code block elsewhere in `## Design`, outside `### Domain examples`, does not satisfy the check. This catches a whole-file search.
- An H plan with an O slice letter refuses `shape-h`, not `shape-o-*`.
- A refused O plan writes nothing and reads no PR.
- The transition (`transitions/plan.ts`) and the board route (`server/approve.ts`) answer the `shape-o` sentence too, each with its own test; the plan names three test files but there are four callers.
- A `Domain expert:` value that is a template comment or empty reads unnamed.

Plus the repo's gates. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add a changeset with the description first and the `bumps:` block last: package `plot`, with `plot-approve` and `plot-idea` bumped `minor` and `plot-idea` where the skill text changes. Do not edit versions by hand. Run `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it. Where the slice touches a `.sh` file, `scripts/check-shell-lines.sh` refuses growth, so remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle; this slice should need no shell. If you edit `CLAUDE.md`, run `./scripts/check-agents-md.sh --write`. The slice plan's Docs-to-update list names the template, `plot-idea/SKILL.md` and the `approvalArm` TSDoc; `CLAUDE.md`'s `Shape gates: on` line belongs to the slice-letters slice and is already merged.

Style: arrow functions in everything you write (`export const f = (…) => …`), factual TSDoc that says what an export does, returns and how it fails, with no history of the decision. A new `Wave` word is banned; the unit is `Slice`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. If the PR needs a hand fix later, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json` first.

### Scope guard

This branch owns: `packages/domain/src/rules/approval-arm.ts`, `rules/person-cause.ts`, the plan parser file that reads `## Status` fields, `workflows/approve.ts` (the two refusals and their order), `transitions/plan.ts` (cause wording), `packages/board/src/server/approve.ts` and `server/entry/approve.ts` (cause wording and refusal mapping), `.plot/templates/plan.md`, `skills/plot-idea/SKILL.md` and its tests.

In flight or merged beside it, verified at dispatch on 2026-12-09:

- #4066, #4072 and #4073 (juror read, H refusal, slice letters) are merged. Re-read `workflows/approve.ts` `shapeRefusal` before you edit; do not rework it.
- `feature/the-plan-card-names-the-shape-refusal` adds `shape-refused` and `shape-person` to `ReasonSchema` and `planCardFacts`. It reads `personCause`, so a new `PersonCause` member can break its exhaustive switch; keep your `shape-o` member additive and tell the slice's PR in your own PR body.
- `feature/implement-reports-shape-drift` and `feature/the-shape-lens-applies-the-slicing-rule` touch `skills/plot-implement/SKILL.md`, `skills/plot-approve/SKILL.md` and `challenge-the-plan`. Leave those files alone; this slice edits `skills/plot-idea/SKILL.md` only.
- `a-ticket-plan-without-a-juror-takes-the-person-arm` (on `origin/feature/a-ticket-plan-without-a-juror-takes-the-person-arm`) belongs to the follow-up plan and inserts `shape-juror-absent` after `shape-disagree` in the cause list. Your `shape-o` goes after `shape-disagree` too; whichever lands second resolves the one-line merge.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
