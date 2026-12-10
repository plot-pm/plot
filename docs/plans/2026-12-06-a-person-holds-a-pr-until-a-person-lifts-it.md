# A person holds a PR until a person lifts it

> A person records a hold on one PR, every merge path refuses it by name as `person-hold`, the agent loop leaves it as it is, and only a person lifts it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3946
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Started:** 2026-12-06, Jan Wloka, `bug/a-person-holds-a-pr-in-a-record`
- **Started:** 2026-12-06, Jan Wloka, `bug/a-held-pr-refuses-every-merge`
- **Started:** 2026-12-06, Jan Wloka, `bug/the-loop-does-not-mark-a-held-pr-ready`
- **Started:** 2026-12-06, Jan Wloka, `bug/the-board-holds-and-lifts-a-pr`
- **Started:** 2026-12-06, Jan Wloka, `bug/the-gate-refuses-a-shell-merge-of-a-held-pr`
- **Delivered:** 2026-12-06
- **Released:** 2026-12-07, v2.42.0

## Changelog

- A person can hold one pull request from the board or with `plot-ask.mjs pr-hold <pr>`. fleetd's merge arm, `plot-ask.mjs merge`, the board's merges and a shell `gh pr merge` refuse a held PR as `person-hold`, the agent loop does not mark a held PR ready, and the hold lasts until a person lifts it. A draft is not a hold, and the board says so on a draft row.

<!-- Board impact: yes. The Delivery tab shows a PR hold line and a Hold / Lift control on every open PR row, and the board gains two routes (`POST /api/pr-hold`, `POST /api/pr-hold-lift`). No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `5cbec3543` on 2026-12-06.

PR #3940 (`bug/a-bookkeeping-push-starts-no-main-ci`), read from the host's timeline:

| Time (UTC) | Event | Actor |
|---|---|---|
| 21:42:43 | PR created, not a draft | `jwloka` |
| 21:53:42 | `ConvertToDraftEvent` | `jwloka` (the person) |
| 22:05:14 | commit `910be42` (the agent's CI fix) | — |
| 22:27:11 | `ReadyForReviewEvent` | `jwloka` (the agent loop, on the person's `gh` token) |
| 22:58:58 | `MergedEvent` | `plot-merger` (fleetd's merge arm) |

#3945 reverts it.

- `packages/domain/src/rules/mark-ready.ts:38-43` (`markReadyDecision`) answers `true` where the worker is `finished`, the PR is open and a draft, and its head names the agent's last push. `packages/domain/src/workflows/agent-loop.ts:512-523` turns that answer into a `pr-ready` write on the seal.
- The draft did hold the merge until 22:27: `guardArm` (`rules/slice-pr-next.ts:241`) answers `none('draft')`, and `merge()` (`workflows/merge.ts:364`) refuses `draft`. The loop's `pr-ready` removed the only thing that held it.
- #3940 was opened ready, so the person's draft was the only draft it ever had. `plot-open-pr.sh:52` sets `draft=0` and opens a draft only with `--draft`; the worker prompt (`skills/plot/templates/worker-prompt.md:15`) calls `plot-open-pr.sh` without it.
- The two `jwloka` events carry the same login because the agent runs on the person's token. No reader can tell a person's draft or ready from the agent's by the actor.
- Other writers of `pr-ready` exist: `workflows/approve.ts:466` and `:671`, and `packages/board/src/server/entry/approve.ts:1325`. Any process with the token can also run `gh pr ready`.

## Design

### Approach

**`[decision-explicit-hold]` The plan records an explicit per-PR person hold, and does not read the draft as a hold.** The issue names two mechanisms. The plan picks (b), the hold record, for these reasons:

- (a) *A draft with provenance*: the loop or `openSlicePr` records that it opened a PR as a draft, and the loop marks ready only that draft. This fixes the #3940 sequence, but the draft then still carries the hold. Every `pr-ready` writer above, and any `gh pr ready` on the person's token, lifts it, and the host records the same login for each. The person cannot know that no fleet path lifts the draft, which is the issue's requirement. A draft also cannot hold a PR that is already a draft, carries no reason, and has no lift that the domain can tell from an agent's ready.
- (b) *An explicit hold record*: only person-gated writers write it, and every merge path reads it. A process with the token can still mark the PR ready, but it cannot merge it through Plot. This is the model of `.plot/state/release-hold-person.json` (`rules/release-hold-person.ts`, CLAUDE.md "A person's hold of a release…"), which the plan follows except where noted.

**`[decision-record]` The record.** One file per PR: `.plot/state/pr-hold/<pr>.json` under the common git dir, the state home that `release-hold-person.json` uses. Content `{v, pr, act, at, by, reason}`, where `act` is `hold` or `lift`. It holds a person's last act, not a verdict. One file per PR means two writers on different PRs never read-modify-write the same file.

**`[decision-rule]` The rule.** `prPersonHold(pr, record)` (new, `rules/pr-hold-person.ts`) answers `{holds: true, pr, since, by, reason}` or `{holds: false, reason}`. It differs from the release hold in three places, each for one reason:

- **No time bound.** The release hold ends after `Checks wait` because it holds every other PR. A PR hold holds one PR, and the issue requires it to last until a person lifts it.
- **No index row.** The hold holds while the record reads `hold`, whatever the index row says. A merged or closed PR cannot be merged, so the record holds nothing that matters; a reopened PR is held again. The index never says no.
- **Fail closed.** A file at `pr-hold/<pr>.json` that does not parse, or that has another version, holds the PR as `pr-hold-unreadable`. The file name gives the PR number even where the content is unreadable, and a merge cannot be undone. A missing file holds nothing.

**`[decision-writers]` The writers.** `prHoldAt` and `prHoldLiftAt` (new, `workflows/pr-hold.ts`) are the only writers:

- Board: `POST /api/pr-hold {"pr":<n>,"reason":"<text>"}` and `POST /api/pr-hold-lift {"pr":<n>}`.
- No board: `plot-ask.mjs pr-hold <pr> [--reason <text>] [--who <name>]` and `plot-ask.mjs pr-hold-lift <pr> [--who <name>]`.
- Both refuse `unattended` under `PLOT_UNATTENDED=1`. A hold refuses `already-held` and does not move `at`. A lift refuses `not-held`. A hold refuses `pr-not-open` where the host reports the PR as merged or closed, and `unaskable` where the host cannot answer.
- The controller gate (`rules/controller-gate.ts`) adds `pr-hold` and `pr-hold-lift` to `ControllerAction`. It refuses a shell `POST /api/pr-hold` or `POST /api/pr-hold-lift` with no receipt escape, as it does for `release-hold`, and names the `plot-ask.mjs` command.

**`[decision-readers]` Every merge path reads it.**

- `mergeArm` (`rules/slice-pr-next.ts:521`) answers `hold('person-hold')` for a held row, before the default-branch holds and on both base paths.
- `mergeAt` (`workflows/merge.ts:644`) reads the record after `prState` and refuses `person-hold`, naming `by`, `at` and the reason. This covers every caller: fleetd's `auto-merge.ts:302`, `plot-ask.mjs merge`, the board's merge ports (`entry/merge-ports.ts`) and `release-approve` (`workflows/release-approve.ts:215`).
- `MergePorts.prHold` is a **required** port. The compiler then names every caller that does not wire it. The optional `baseBranch` port shows the cost of the other choice: CLAUDE.md records that `plot-ask.mjs merge` "wires no base reading yet".
- The controller gate refuses `gh pr merge <n>` and `plot-host.sh pr-merge <n>` for a held `<n>` as `person-hold`, so an agent session that passes the head pin still cannot merge a held PR.

**`[decision-loop]` The agent loop.** `MarkReadyReadings` gains `held: boolean`, and `markReadyDecision` answers `false` where it is `true`. The loop still seals the slice: it declares `ok`, records the spend and clears the assignment, with no `pr-ready` write. A held PR stays a draft if it is one. A lift does not mark the PR ready. The person does that, or the next agent pass does once the hold is gone. Review and fixer arms are not changed (`[question-review-while-held]`).

**`[decision-board]` The board.** Every open PR row on the Delivery tab shows a Hold control or a Lift control, never neither:

- `prHoldAction(row, hold)` (new, in `rules/pr-hold-person.ts`) decides which control shows, whether it is enabled and the disabled reason. For example, Hold is disabled on a merged or closed row with the reason `merged` or `closed`.
- A held row shows `held by <by> since <HH:MM UTC> · <reason>` (a domain function, like `releaseHoldRowLine`) and is placed under *Waiting on you*.
- A draft row that is not held shows the line `a draft does not hold this PR`, so a person who converts a PR to draft on the host learns where the hold is.

**`[decision-dot-plot-hold]` Relation to `.plot/hold`.** `.plot/hold` (`HOLD_FILE`, `rules/hold-clear.ts`) is a committed file of `<branch> <reason>` lines. `holdRefusal` (`rules/phase-gate.ts:150`) reads it to refuse implementation commits on a branch under plan review, and `clearHolds` removes the entries when a plan is approved. It holds commits on a branch while a plan is reviewed, and it is written by a commit. The PR hold holds a merge, is written by a person's controller act, and is per clone. The plan does not reuse `.plot/hold`:

- A write to it is a commit to the default branch.
- Approval clears it.
- Its subject is a branch, not a PR.

The new record has a different file name and a different refusal name (`person-hold`).

### Open Questions

- [ ] `[question-review-while-held]` Should a hold also stop the review arm and the fixer on that PR? The plan leaves them running: a hold is about the merge, and a reviewed head is ready when the person lifts the hold. A person who wants no more spend stops the slice's agent.
- [ ] `[question-draft-provenance]` Should the loop also stop lifting a draft it did not open? The plan says no, by `[decision-explicit-hold]`. The board's draft line is the answer to a person who converts a PR to draft.
- [ ] `[risk-per-clone]` The record lives in one clone's common git dir, as `release-hold-person.json` does. It holds the fleetd and the board that share that clone. A `plot-ask.mjs pr-hold` on another machine does not reach a fleetd on this one. Today fleetd and the board run on one machine.

## Slices

### The hold record

- `bug/a-person-holds-a-pr-in-a-record` — the record, its adapter at `.plot/state/pr-hold/<pr>.json`, `prPersonHold`, `prHoldAt` / `prHoldLiftAt`, and `plot-ask.mjs pr-hold` / `pr-hold-lift` with their refusals <!-- builds: prPersonHold, the PR hold rule and its record --> <!-- tests: packages/domain/test/pr-hold-person.test.ts (new; fails first because the module does not exist): a hold record holds; a lift holds nothing; a missing file holds nothing; an unparseable or other-version file holds as pr-hold-unreadable; workflows-pr-hold.test.ts: unattended, already-held, not-held, pr-not-open refusals --> → #3949

### Every merge refuses a held PR

- `bug/a-held-pr-refuses-every-merge` — `mergeArm` holds `person-hold`, `mergeAt` refuses `person-hold`, and `MergePorts.prHold` is required and wired in fleetd's `auto-merge.ts`, `plot-ask.mjs merge`, the board's merge ports and `release-approve` <!-- tests: packages/domain/test/slice-pr-next.test.ts: a green, reviewed row with a hold record answers hold('person-hold') on the default-branch path and on another base; packages/domain/test/workflows-merge.test.ts: mergeAt refuses person-hold for caller person and unattended and makes no pr-merge call --> → #3957

### The loop leaves a held PR alone

- `bug/the-loop-does-not-mark-a-held-pr-ready` — `markReadyDecision` reads `held` and answers `false`; the worker loop reads the record and the seal carries no `pr-ready` write <!-- tests: packages/domain/test/mark-ready.test.ts: a finished worker, open draft PR and matching head with held true answers false; packages/domain/test/workflows-agent-loop.test.ts: the checks-passed seal of a held PR carries no pr-ready write and still clears the assignment --> → #3959

### The board holds and lifts a PR

- `bug/the-board-holds-and-lifts-a-pr` — `POST /api/pr-hold` and `POST /api/pr-hold-lift`, the controller gate's refusal of both from a shell, `prHoldAction` and the held and draft row lines, and the Hold / Lift control on every open PR row <!-- tests: packages/domain/test/pr-hold-action.test.ts (new): Hold enabled on an open unheld row, Lift on a held row, Hold disabled with merged or closed; packages/domain/test/controller-gate.test.ts: a curl POST /api/pr-hold refuses with no receipt escape and names plot-ask.mjs pr-hold; one board test that the Lift control shows the domain's line --> → #3962

### The gate refuses a shell merge of a held PR

- `bug/the-gate-refuses-a-shell-merge-of-a-held-pr` — the controller gate reads the hold record for the PR number in `gh pr merge <n>` and `plot-host.sh pr-merge <n>` and refuses `person-hold` <!-- tests: packages/domain/test/controller-gate.test.ts: gh pr merge 3940 --match-head-commit <sha> with a hold record for 3940 refuses person-hold; the same call for an unheld PR passes; plot-host.sh pr-merge 3940 --match-head <sha> refuses the same way --> → #3964

## Docs

- `CLAUDE.md`: a new paragraph after "A person's hold of a release…", "A person's hold of a PR reads no index row, and only a person writes it", that states the record, the rule, the writers, the readers and the loop's behaviour. Then run `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`.
- `CLAUDE.md`, section "The Master Agent Uses The Controllers": add `pr-hold` and `pr-hold-lift` to the actions that `plot-ask.mjs` runs and that the gate refuses from a shell with no receipt escape.
- `skills/plot/scripts/README.md`: the `board/plot-ask.mjs` row names the two new verbs.
- A `.changeset/*.md` for `plot`, patch, with the Changelog line above as its description and `plan: docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md` in its comment block.

## Notes

Created on 2026-12-06 from issue #3946. The issue names sprint `plot-runs-axsy-unattended`; the sprint writer adds the `Sprint:` field.

Correction to the issue: it says the slice agent opened #3940 as a draft. The timeline shows the PR was created ready and the person's conversion was its only draft.
