# An open slice PR shows on the board

> Opening a slice's pull request records its number on the branch that holds the plan, and the board shows an open pull request whose head is a slice branch even where the plan does not yet name it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3836
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Started:** 2026-12-02, Jan Wloka, `bug/the-board-shows-an-unrecorded-slice-pr`
- **Started:** 2026-12-02, Jan Wloka, `bug/opening-a-slice-pr-records-it`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- `plot-open-pr.sh` records the new pull request's `→ #N` on the plan's branch itself, through `plot-record-pr.sh`, so the plan names the PR while it is open and not only after it merges.
- The board shows an open pull request whose head is a slice branch on that slice and on its plan card, marked *not recorded in the plan*, where the plan names no PR for the slice.

<!-- Board impact: yes. The plan card and the slice row gain an unrecorded-PR reading; the plan format does not change. -->

## Motivation

Issue #3836, verified on `origin/main` on 2026-12-02:

- **The shipped worker prompt never records the PR.** `skills/plot/templates/worker-prompt.md:15` tells a worker to open the PR with `plot-open-pr.sh` and stops there. Plot's own project prompt adds *"Then run `skills/plot/scripts/plot-record-pr.sh $PLOT_BRANCH <pr-number>`"* (`.plot/worker-prompt.md:11`, `.plot/worker-prompt.sh:201`), so this repository records the PR on `origin/main` and an adopting repository does not.
- **The skill's duty names no branch.** `skills/plot-implement/SKILL.md:416` says *"When the PR is created, append `→ #<number>` … to this branch's line in the plan"*. On a fleet desk the worker sits on the slice branch, so it commits the edit there, and the record reaches the default branch only when the PR merges.
- **The command that records it on the right branch exists.** `plot-record-pr.sh` appends `→ #N` in a disposable worktree cut from `origin/<default>` (or the sprint branch that holds the plan) and pushes there (`packages/board/src/server/entry/record-pr.ts:1-14`). Only a prompt calls it.
- **The board reads card PRs from the plan only.** `board.ts` builds a card's `prs` from `meta.prs`, the numbers the plan file names at the plan source ref (`packages/board/src/server/board.ts:3048`). The PR store already holds rows keyed by head branch (`prsByHead`, applied at `packages/board/src/server/fleet.ts:3384`), but nothing joins an unrecorded open PR to its slice.
- PR #3834 (`feature/a-slice-record-lands-in-the-planning-repository`, open) moves the `→ owner/repo#N` record into a planning clone where `Plan source` is declared, through the same `record-pr.ts`. This plan makes the record happen at all; #3834 decides where it lands.

## Design

### Approach

- **The opener records.** After `plot-host.sh pr-create` answers a number, `plot-open-pr.sh` runs the record step of `plot-record-pr.mjs` for the branch and that number. A refused record (no bullet, already annotated, rejected push) prints its reason and leaves the PR open with exit 0, because the PR is the deliverable and `/plot-deliver` back-fills a missing annotation. The step goes into the JS entry the launcher already runs, not into new shell lines, because `scripts/check-shell-lines.sh` ratchets the shipped shell.
- **The prose stops asking for a hand edit.** `skills/plot-implement/SKILL.md:416` and both shipped worker prompts say the opener records the PR, and that a worker never edits the plan on its own branch. The project prompt's extra `plot-record-pr.sh` sentence then becomes redundant and is removed.
- **The board joins by head, and says so.** A domain rule takes the slice branches of a plan and the PR store's OPEN rows by head, and answers, per slice that the plan names no PR for, the open PR whose head is that branch, with `recorded: false`. The card and the slice row show it with the words *not recorded in the plan*. The rule reads OPEN rows only and never answers *no PR*: a missing row keeps today's display (the index never says no).

### Open Questions

- [ ] `[question-wait-for-3834]` Does the record slice wait for #3834? Recommended: yes, through `waits:`. Both change the record path in `record-pr.ts` and `slice-pr.ts`; on top of #3834 the opener's record lands in the planning clone with no extra work.
- [ ] `[question-record-failure-exit]` Does a refused record fail `plot-open-pr.sh`? Recommended: no. The PR exists; exit 0 with the record's refusal printed, and `/plot-deliver` back-fills.
- [ ] `[question-unrecorded-scope]` Does the board join every open PR by head, or only for an Approved plan's slices? Recommended: every slice of a plan the board renders, since a Delivered plan with an open PR is also a case the operator must see.

## Slices

### Board

- `bug/the-board-shows-an-unrecorded-slice-pr` — the board shows an open PR whose head is a slice branch on that slice and its plan card, marked not recorded in the plan <!-- builds: unrecordedSlicePrs, a domain rule joining open PR rows to slice branches by head --> <!-- tests: domain tests: a slice with no → #N and an OPEN row on its branch answers that PR with recorded false; a slice with → #N answers the recorded PR only; a MERGED or CLOSED row answers nothing; no row answers nothing; a board unit test renders the not-recorded words from the domain property --> → #3842

### Record

- `bug/opening-a-slice-pr-records-it` — `plot-open-pr.sh` records `→ #N` on the plan's branch through `plot-record-pr.mjs` after the PR opens, and the skill and both shipped worker prompts stop asking for a hand edit <!-- waits: feature/a-slice-record-lands-in-the-planning-repository --> <!-- builds: the record step of the slice PR opener --> <!-- tests: a contract test where plot-open-pr.sh against a stub host leaves the plan on origin/main with the slice line ending in → #N and the slice branch unchanged; a refused record prints its reason and exits 0; --dry-run records nothing; the shipped worker-prompt.md names no plan edit --> → #3847

## Notes

Created on 2026-12-02 from the issue sweep of 2026-12-02, for the sprint plot-builds-axsy.
