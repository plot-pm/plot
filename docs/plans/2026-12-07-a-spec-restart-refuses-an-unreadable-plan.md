# A spec restart refuses an unreadable plan

> `plot-design restart` refuses by name when it cannot read the plan on the spec branch, deletes nothing, and pins the spec branch's tip before every delete it still makes.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #1836, #1931
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-spec-restart-refuses-an-unreadable-plan`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- `plot-design restart <slug>` refuses `plan-unreadable` where it cannot list or read the plan on `idea/<slug>-spec`, and deletes nothing. Before, a failed read counted as an empty spec, and the restart deleted a spec branch that held written work. Every delete the restart still makes first pins the branch's tip at `refs/plot/reaped/<branch>/<sha>`, and the restart prints the restore command.

<!-- Board impact: none. The plan format, the template and the docs/plans layout do not change; `plot-design.mjs` is a shipped bundle whose interface gains one refusal word, and the board has no button that runs it. -->

## Motivation

Issue #1931, folded into #1836 (its "From #1931" list, first MEDIUM). Verified on `origin/main` at `4058e7148` on 2026-12-07 in `packages/board/src/server/entry/design.ts`; the lines moved from `:232-235`, `:253-266` to `:234-270`.

- `planFileAt` (`:147-154`) answers `''` both where `git ls-tree` fails and where the ref names no plan.
- `:236` skips `showFile` on `''`, and `:237` sets `written` to false where the plan file is `''`, where `showFile` fails, and where the spec is empty. The three cases read alike.
- With no PR, `written === false` falls through to `:255-266`, which confirms the branch unmerged and calls `deleteRemoteBranch`. A spec branch whose plan read failed is deleted although it may hold a written spec.
- Neither delete (`:202`, `:262`) pins the tip first. The lease on `remoteSha` stops a race but leaves nothing to restore from.

The second MEDIUM in the #1931 list (a failed `Design:` read becomes `''`, `designCommitOf` at `:166-173`) and the LOW findings are not in this plan; they stay open on #1836.

## Design

### Approach

- **The arm is a domain rule.** A new pure function `specRestartArm` in `packages/domain/src/rules/design-work.ts`, beside `specIsEmpty`, takes the readings the entry already makes (`specRef`, `runningHere`, the PR answer, the plan read as `{ kind: 'read', text } | { kind: 'missing' } | { kind: 'unreadable' }`, and the merged answer) and answers one arm: `start`, `delete-then-start`, `pr-opened`, or a refusal word. `restart` in `design.ts` performs the arm the rule names and decides nothing itself.
- **An unreadable plan refuses.** A failed `ls-tree` and a failed `showFile` give `unreadable`, and the rule answers `plan-unreadable`. The entry prints `plot-design: refused plan-unreadable: could not read the plan on 'idea/<slug>-spec' — nothing was deleted` and exits 1. `planFileAt` returns a three-way result instead of `''` so the entry can tell a failed listing from a missing plan.
- **A missing plan keeps today's answer.** A spec branch whose tree holds no plan file has no written spec, so the rule keeps the delete arm for it, as today.
- **Every delete pins first.** Both delete arms resolve the tip through `remoteSha`, pin it through the existing `PinnedTips` port (`pinnedTipsFile`, as `reap.ts:383` uses it), and delete with the lease on that tip. A tip that does not resolve, or a pin that fails, refuses `unpinned` and deletes nothing, the same word `loose-delete` uses. The success line names the pin ref.

### Open Questions

- [ ] `[question-missing-plan]` Should a spec branch with no plan file also refuse rather than delete? Recommended: no. The branch was cut from the default branch, which holds the plan, so a missing file means the branch never carried the plan; its tip is pinned before the delete in any case.

## Slices

### Refuse

- `bug/a-spec-restart-refuses-an-unreadable-plan` — `specRestartArm` decides the restart arm, an unreadable plan refuses `plan-unreadable`, and every delete pins the tip first <!-- builds: specRestartArm, a domain rule naming the spec restart's arm --> <!-- tests: failing first: packages/board/test/unit/design-restart-unreadable.test.ts — a spec branch with a written spec and no PR, where `git ls-tree` on the spec ref fails (a ref the fixture makes unreadable), exits 1 with `refused plan-unreadable` and the branch still exists on origin; a second case with an empty spec deletes the branch and `refs/plot/reaped/idea/<slug>-spec/<sha>` holds the old tip; a third case where `remoteSha` answers `unknown` refuses `unpinned` and deletes nothing. packages/domain/test/design-work.test.ts covers specRestartArm for every arm, including `unreadable` against `missing`. --> → #3970

## Notes

Created on 2026-12-07 from the triage of #1836 and #1931 for the sprint plot-proves-axsy-unattended. Docs to update: the `board/plot-design.mjs` row in `skills/plot/scripts/README.md` (line 108) names the `plan-unreadable` refusal and the pin before each delete; `skills/plot-fleet/SKILL.md` line 123 names only the restart command and needs no change.
