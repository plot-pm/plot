# Estate juror: a-plan-card-names-its-declared-author

Lens: ESTATE. Does this already exist? Checked against tracked files at HEAD `c071381c4` (one plan commit past `f4a3f77a4`), the five sibling plans in `docs/plans/active/`, and the four cited PRs on the host.

Position: amend

## 1. Does it already exist?

None found. No `source: 'authored'`, no `declaredPerson` helper, and no `author` reading on `PlanCardFactsReadings` exist in `packages/` (`git grep` returns only this plan). `planCardFacts` reads no author: the only `author` in `plan-card-facts.ts` is the shape-gate letter at `:263-267`. No sibling plan touches card assignees or authors. The pieces the plan reuses exist as stated: `planOwner` with the declared-author step (`packages/domain/src/rules/plan-owner.ts`), `card.author` on the card, and the mine filter reading `card.author`.

One near-precedent: `story-card-facts.ts:170-171` already maps a story's author to an assignee, labelled `{ source: 'assigned' }` and with no `declaresSpelling` gate. That author is a written front-matter field, so it is not the same case. The plan's choice of a new `authored` source over reusing `assigned` is consistent with that difference.

## 2. Factual claims, checked

| Plan claim | Evidence | Holds |
|---|---|---|
| `planCardFacts` `plan-card-facts.ts:364-371`: Assignee, else `newestStart`, else nobody | `:364-371` exactly that | yes |
| `assignedFrom` is `assigned`/`started`/`null`, `card-facts.ts:321` | `:321-324` | yes |
| `planOwner`: Assignee, sprint Owner, approver or author, the last two under `declaresSpelling` | `plan-owner.ts` body | yes |
| Only Release delivery rows call `planOwner` (`release-plan-shown.ts`, `delivery-view.ts:1232`) | callers are those two; `workflow-phases.ts:63` is an unrelated local `Map` named `planOwner` | yes |
| `board.ts:3358-3359` sets `card.author` from `planAuthors` | `:3358-3359` | yes |
| `refs.planAuthors` at `ports/refs.ts:767` | TSDoc starts at `:766`, method signature at `:781` | drifted, cosmetic |
| branch-only fallback at `:2665` and `:2972` | `:2665` and `:2971-2973` | yes |
| `planFactsOf` at `plan-facts.ts:100` passes `card.assignee` and drops `card.author` | function at `:105`, TSDoc at `~:97`; drops author, yes | yes, line drifted |
| `presentAssignees` `card-presentation.ts:580-596` builds label/tooltip from `assignedFrom.source` | `:579-597` | yes |
| Story and ticket cards write `assigned` only (`story-card-facts.ts:171`, `ticket-card-facts.ts:133`) | both lines | yes |
| mine filter reads assignee, author, approver at `ownership.ts:344` | `:344`; board builds the row from `card.author` (`mine-filter.ts:170`), not from facts | yes |
| Four open Draft plans by `eins78`: #3994, #3939, #3935, #3943 | host: all OPEN, author `eins78` (`idea/docs-site`, `idea/the-board-installs-as-an-app`, `idea/plot-runs-as-typescript-on-node-26`, `feature/the-board-serves-under-a-path`) | yes |
| Notes: "the schema change breaks the presentation's exhaustive match until it follows" | `presentAssignees` is a ternary chain whose last arm is plain `label` (`card-presentation.ts:594-595`); `assignedFrom` has one consumer (`:735`). A new literal compiles and renders `@handle` with no tooltip prefix. Nothing breaks. | **no** |

## 3. Slices, tests or decisions resting on a false or unverified claim

- **misleads** — Notes: "The slice stays one branch: the schema literal, the rule and the presentation change together, and the schema change breaks the presentation's exhaustive match until it follows." The match is not exhaustive (see table). The one-branch decision is still reasonable at this size, but its stated reason is false, and no typecheck will catch a missing `authored` arm. The `presentAssignees` test the slice already lists is the only guard; the plan should say so rather than rely on the compiler.
- **misleads** — `[decision-approver-never]`: "the author wrote the plan and the approver reviewed it". In this estate the git author is mostly the identity the agents commit under: `git log --diff-filter=A -- docs/plans/` gives 1051 adds by `Jan Wloka` and 12 by `Max Albrecht`, including fleetd's ticket-plan runs and fleet agents. A declared author therefore often names the operator whose identity an agent used, not who wrote the plan. The tooltip `Authored by @jwloka` then states something the data does not show. The plan should name this and decide whether it accepts it.
- None of the listed tests rests on a false claim. The mine-filter test is sound: the filter reads `card.author` directly, so its answer cannot change.

## 4. What an approver needs to know that the plan does not say

- **misleads** — Scope of the visible change. The plan motivates with four branch-only Drafts, but the fallback has no phase limit. On `main`, the plans with no `Assignee:` and no `Started:` record are 71, all terminal: 50 Released, 15 Rejected, 6 Superseded. Each of those cards gains an author chip, nearly all `@jwloka`. The Changelog and the Board-impact comment do not mention this. The approver should decide whether that is wanted, or whether the slice limits the fallback (for example to non-terminal phases), with a test either way.
- **cosmetic** — The board's mine filter already counts an authored card as mine (`ownership.ts:344`). The visible chip is new, but the ownership semantics it shows are not. `[question-mine-filter]` is in effect already answered: the answer is no.
- **cosmetic** — A card whose `planAuthors` read fails (`read.ok` false, `board.ts:2771`) gets no `card.author` and stays unassigned. That matches the plan's "empty author yields none", but the card does not show that the read failed. This is the same as today.

## Summary

The plan builds nothing that already exists, and its code citations hold apart from two drifted line numbers. One stated reason is false: the presentation match is not exhaustive. Two consequences go unstated: 71 terminal cards gain a chip, and an "author" in this estate is usually the agents' commit identity. Amend the Notes reason, and state and decide the terminal-phase and agent-identity scope before approval.
