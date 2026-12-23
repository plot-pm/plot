# The plan header names its status

> The plan window's header names only Path, Approver and Cost, so a person reads a plan's State, Sprint, Issue and Shape only after scrolling to its `## Status` section; the header also names those four, each only where the plan declares it, from one domain property with a unit test and one browser test.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4317
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — a small increment on the plan window header and the plan card wire contract; nobody special
- **Approved:** 2026-12-19, jwloka, plan-PR #4318 merged
- **Started:** 2026-12-19, Jan Wloka, `bug/the-plan-header-names-its-status`
- **Delivered:** 2026-12-19
- **Released:** 2026-12-21, v3.2.0

## Changelog

- The plan window's header names the plan's State, Sprint, Issue(s) and Shape letter beside Path and Approver, each only where the plan declares it.
- One domain rule decides the header rows, and the board renders what it answers.

<!-- Board impact: the plan window (`PlanModal`) gains up to four header rows, and the plan card on the wire gains the plan's shape letter. No change to the plan format, the template, the helper scripts or the `docs/plans` layout. -->

## Motivation

Issue #4317, measured 2026-12-19: opening `one-person-one-agent-path` on the board showed Path and Approver in the header, and the person read the plan's properties as missing until they found the Status section in the body.

Verified on `origin/main` at `4c3591533` on 2026-12-19:

- **The header names three rows.** `packages/board/src/app/components/PlanModal.tsx:80-95` renders a `<dl data-plan-details>` with Path (`data-plan-path`), Approver (`data-plan-approver`, where `card.approver` is set) and Cost (`data-plan-cost`, where `presentDetails` answers one). No row names the state, the sprint, the issues or the shape.
- **The decision sits in the component.** `PlanModal.tsx:45` calls `presentDetails` (`packages/board/src/app/lib/card-presentation.ts:770`) for the path and the cost, and decides the Approver row itself from `card.approver`. CLAUDE.md, "Every rendered state is a domain property", rules out a row decided in `.tsx`.
- **Three of the four values reach the card today; the shape does not.** `CardSchema` (`packages/board/src/contract/schema.ts:488`) carries `sprint` (`:494`) and `issues` (`:763`), and `facts.progress.state` carries the plan's `State:` as `PlanStateSchema` (`packages/domain/src/entities/card-facts.ts:42`, `:111`). The card carries no shape letter: the board reads a plan's shape only for the shape gates of a Draft or Design plan (`cardShapeOf`, `packages/board/src/server/board.ts:988`), and `planShape` (`packages/domain/src/rules/plan-shape.ts`) is the reader of the `- **Shape:**` line.
- **No merged change since the issue was filed touches the header.** `git log origin/main --since=2026-12-18` holds no commit on `PlanModal.tsx` or `presentDetails`.

## Design

### Approach

- **`[decision-domain-rows]` One domain rule answers the header rows.** A new `planHeaderRows` in `packages/domain/src/rules/plan-header.ts` takes the plan's state, sprint, issues, shape read, path and approver, and answers the rows in a fixed order: Path, State, Sprint, Issue(s), Shape, Approver. A row whose value the plan does not declare is absent: an empty `Sprint:` gives no Sprint row, no issue gives no Issue row, and a shape read of `NONE` or `UNKNOWN` gives no Shape row. The Issue row's label is `Issue` for one issue and `Issues` for more. The rule is an arrow function with factual TSDoc, per "The Domain Package".
- **`[decision-shape-on-card]` The plan card carries its shape letter.** The server reads `planShape(planText).shape` for every plan it builds a card for, in every state, and the card carries `shape` as a `ShapeLetter` or absent. The read does not depend on `Shape gates`, because the header names what the plan declares and decides no approval. `cardShapeOf` is unchanged.
- **`[decision-component-renders]` `PlanModal` renders the rows it is given.** The component maps each row to a `<dt>`/`<dd>` pair with a `data-plan-<row>` attribute (`data-plan-state`, `data-plan-sprint`, `data-plan-issues`, `data-plan-shape`; `data-plan-path` and `data-plan-approver` keep their names) and decides no row itself. Cost stays from `presentDetails`.
- **`[decision-state-word]` The State row names the plan's `State:` word, not the board column.** `card.phase` is the board's column from the declared phase map, and a plan in `plan:approved` reads `Development` there. The header names the plan's own word (`Approved`), which is what the Status section shows.

### Open Questions

- [ ] `[question-issue-links]` Does the Issue row link each issue to the tracker? The card's `issues` holds the keys only. Recommendation: plain text in this slice; a link needs the tracker URL rule the card does not carry yet.
- [ ] `[question-shape-wording]` Does the Shape row show the letter alone or the letter and the shape's name (`V — vertical`)? Recommendation: the letter alone, as the issue asks; a name needs a word list the domain does not hold yet.

## Slices

### The header names the plan's status

- `bug/the-plan-header-names-its-status` — `planHeaderRows` decides the header rows, the plan card carries its shape letter, and `PlanModal` renders the rows it is given <!-- builds: planHeaderRows in packages/domain/src/rules/plan-header.ts with its export from the package index, the shape field on CardSchema and its fill from planShape in the board's plan card build, the PlanModal header rendering the rows --> <!-- tests: tests that fail before the change. packages/domain/test: planHeaderRows answers Path, State, Sprint, Issue, Shape and Approver in that order for a plan that declares all four; answers no Sprint row for an empty sprint; answers Issues for two issues; answers no Shape row for NONE and UNKNOWN (fails before: the export is missing). packages/board/test/unit: the plan card built from a plan with `- **Shape:** V` carries shape V, and one with no Shape line carries none (fails before: the field is missing). packages/board/test/integration/plan-card-grammar.browser.test.ts: opening a plan with State, Sprint, Issue and Shape shows data-plan-state, data-plan-sprint, data-plan-issues and data-plan-shape in the dialog, and opening a plan with an empty Sprint shows no data-plan-sprint (fails before: the rows are absent) --> → #4320

## Notes

Created on 2026-12-19 from issue #4317. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the rule, the card field and the component change together, and the browser test needs all three.

**Docs to update:** the TSDoc of `PlanModal` and `presentDetails`, which name the header as Path, Approver and Cost.

The tier is Should: the defect misleads a person, who reads a plan's declared properties as missing, and it loses no work, merges or deletes nothing, and does not block the fleet.

**Proposed MoSCoW tier:** Should.
