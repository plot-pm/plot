# Panel: a-plan-card-names-its-declared-author

Round 1, unattended. Four lenses, siblings read: 5 read, 0 unread (no sprint is active; the five unfinished plans in `docs/plans/active/`).

Reading: **divided** — `amend`: estate, contradiction, cost. `proceed`: deliverable.

## What divides the panel

The disagreement is whether the plan's inaccuracies and gaps must be fixed before approval. The deliverable juror found the slice buildable as written and rated every finding cosmetic or `misleads`. The three `amend` jurors found the same false reason in the Notes and added gaps the deliverable juror did not look for: scope of the visible change, a third owner rule, and the branch-only evidence. No juror found a blocker. Nothing is acted on.

## Findings several lenses reached

- **The "exhaustive match" reason is false.** Estate, contradiction, cost, deliverable and the shape juror all read `presentAssignees` (`card-presentation.ts:589-590`) as a ternary chain that falls through to the bare label. A missing `authored` arm compiles and shows `@handle`; only the named `presentAssignees` test catches it. The one-branch decision stands; its stated reason does not.
- **A third owner rule exists.** `ownerOf` (`delivery-row-facts.ts:68-75`) takes assignee, approver, author as written, with no `declaresSpelling`. Contradiction and cost found it; both say the plan's "two rules cannot disagree" is wrong. Checked by the moderator: the code reads as cited.
- **The four motivating plans are branch-only.** Cost found that #3994, #3939, #3935 and #3943 exist only on their branches, so their author comes from the branch-only path. `[question-branch-only]` holds the main evidence; no listed test covers that path.

## Findings one lens reached

- Estate: 71 terminal plans on `main` (50 Released, 15 Rejected, 6 Superseded) have no `Assignee:` and no `Started:` record, and each gains a chip. The Changelog does not say so.
- Estate: 1051 of 1063 plan files were added under the git identity `Jan Wloka`, which agents also commit under, so `Authored by @jwloka` often names the operator and not the writer.
- Contradiction: `docs/domain/card-grammar.md:43` says a plan's assignee comes from `Assignee:` and is not in "Docs to update". Story cards mark their `author:` as `assigned`; plan cards will mark theirs `authored`.
- Cost: the chip, the avatar and the accessible name read the same for `assigned`, `started` and `authored`; only the tooltip differs.
- Deliverable: the mine-filter, `planOwner`, undeclared, empty, Assignee-wins, Started-wins and approver-alone cases pass before the change, so they are regression guards and not tests that fail first; `presentAssignees` is not exported, so its test goes through `presentCard`.

## What the lenses had in common

All four read the plan against code on `HEAD` and none ran the board, so none saw the chip render. Four plans on four branches are the only evidence, and no juror opened a branch-only card in a running board. The panel did not settle the agent-identity point either: it counted authors on `main`, not on the four Drafts, whose commit author is `Max Albrecht` (cost).

## What each juror looked at

Estate: tracked files, the five siblings and the four PRs on the host. Contradiction: tests, TSDoc, docs and readers of `assignees`. Deliverable: the named files and test names. Cost: the git-call path and every reader of `ownership`. The shape juror read a blind copy and the code, and did not cite the original.

## Shape

The juror commits `Shape: I`; the plan carries no author letter, so no letters disagree. See `shape-r1-panel.md`.
