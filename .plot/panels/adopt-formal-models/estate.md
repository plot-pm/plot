Position: amend

Lens: ESTATE. Checkout 5d7ed5310. Findings below; "none found" where nothing exists.

Cites (README says 76bd0003b, which exists locally)
- `bash docs/domain/model/cite.sh` prints "all 46 citations match": every cited line still holds at this checkout. approve.ts:662 is `const decision = approve(` (re-run on the text it writes, within the 655-685 block); the plan's cite is accurate in spirit.
- `Refs.claimBranch` (packages/domain/src/adapters/refs/refs-remote-git.ts:65): non-test callers none found. Only packages/domain/test/refs-remote-tip.test.ts:201-215 call it. The plan's "has no caller" holds. skills/*.mjs bundles hold no call either (grep).
- `bash docs/domain/model/repro-booking.sh` run here: F1, F2 (Approved), F2 (Delivered), F10 all REPRODUCED; all controls AS EXPECTED. Claims 1-3 of Motivation are true of today's bundles.
- deliver.ts does fetch origin/main (463, 516, 992), so the stale read is of the plan text, not of the commits; consistent with the plan, but the plan should say so (the fetch exists and does not fix it).

(a) Already exists or planned elsewhere
- `a-rerun-finishes-what-a-crash-left`: the plan's split target. Exists as plan file on branch origin/idea/a-rerun-finishes-what-a-crash-left (docs/plans/2026-12-19-a-rerun-finishes-what-a-crash-left.md, active symlink). It is NOT on this branch or main, so the plan links to a plan this PR cannot see. State what merges first.
- Sibling sprint plans (public-plot-narrows-to-planning, stale-tally-whole-slugs, one-lift-ends-every-hold, old-merged-row-does-not-settle) touch none of deliver/needs-design booking, claim or the model folder. No overlap found. public-plot-narrows line 99 keeps `entry/ladder.ts` (commitAndPush) public and lists `board/plot-slice-claims.mjs` kept; line 86/89 move `claim` and fleet-claim runtime out. `Refs.claimBranch` is in packages/domain adapters/refs and is not in any removal glob I read, but plan's `[question-fleet-round]` says the "claim take-up" left; verify claimBranch's home survives the sprint's removals (check-planning-core.sh).
- 2026-09-06-a-stale-plan-file-does-not-travel (Released) is a different defect (staged index + pull); no overlap.
- Gate for commitAndPush callers: none found. test/reconcile/main-checkout-writers.test.ts mentions commitAndPush (line 12, 170) but only for the main-checkout question, and proves ladder-real-repo.test.ts. It is the closest template for the proposed caller gate; reuse its source-text style.

(b) Contradicted claims
- Slice 4 `waits: docs/the-30-minute-path-is-measured` and decision text `infra/the-30-minute-path-is-tested`: grep over docs/ and .plot/ finds the names only in this plan. No plan, branch or sprint item by either name. The only 30-minute hit is docs/plans/2026-10-01-a-handed-slice-reads-as-taken.md. The `waits:` line names a branch no slice carries, so slice 4 never becomes eligible and the "3.2.0 sprint measures it on 2026-12-21" claim has no sibling to confirm it (the active sprint is public-plot-narrows-to-planning, not a 3.2.0 sprint).
- `[decision-claim-commit]` says `Refs.claimBranch` "answers lost for a branch that exists, with or without a commit of its own". Code (refs-remote-git.ts:75-81): push of a new commit onto an existing ref fails, ls-remote finds the ref, returns lost. True. But Motivation line 34 says it "answers won over a branch that exists with no commit of its own"; that contradicts it, unless that sentence means the skill's `git push`. Plan has both statements; fix one. Slice 4 "builds ... answers lost for a branch that exists" is already true today, so that half of the slice builds nothing.
- Review says Type `bug`, Shape `O`, Issue #4303, and the Changelog promises three behaviours; the model folder (docs/domain/model/) is documentation, yet the plan is `bug`: acceptable, flag only.

(c) Missed from the estate
- Seven commitAndPush callers exist, not three: approve.ts:1619, deliver.ts:552 and :1023 (two bookings in deliver), needs-design.ts:482, release-finish.ts:469, story-status-move.ts:208, supersession.ts:421, record-pr.ts:200. Slice 3's table must count deliver's two sites; the plan names only deliver and needs-design.
- `CLAUDE.md` is mirrored to AGENTS.md: the slice that edits CLAUDE.md must run `./scripts/check-agents-md.sh --write`; the plan does not say so. It also needs a changeset (check-changeset-packages.sh) for the skill change.
- cite.sh as a gate (`[question-cite-gate]`): scripts/check-*.sh list is the right home and check-helper-table.sh does not cover docs/domain; no existing gate covers it. Open question, not a defect.
- check-shell-lines.sh ratchets shipped shell line count: the model folder's four .sh scripts sit under docs/, so likely exempt; confirm, since the plan says "no code".

(d) Slice "builds" claims
- Slice 1 (deliver.ts booking re-check): true, absent today (F1 reproduced).
- Slice 2 (needs-design.ts re-decision): true, absent (F2, F10 reproduced).
- Slice 3 (caller table, CLAUDE.md rule, gate): true, no gate exists; the table is in "this plan's Notes" but Notes holds no such table yet.
- Slice 4 (skill claim code block): block exists at skills/plot-implement/SKILL.md:152-159 with `git push -u origin "$BRANCH"`; true, but wait target is unresolvable (see b).
