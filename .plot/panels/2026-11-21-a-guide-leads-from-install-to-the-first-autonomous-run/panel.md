# Panel: a-guide-leads-from-install-to-the-first-autonomous-run

Round 1, 2026-11-23. Subject: plan PR #3633 at `48ef214ed` (author eins78). Lenses: estate, testability, user. Commitment: `Position: proceed|amend|reject`. The gate committed all three files.

**Reconciliation:** unanimous `amend` (estate, testability, user). No juror rejects.

## What each juror looked at

- **Estate** checked 17 claims against `origin/main` at `e15c9d319`: none false, three citations moved (`passkey.ts:13`, `worker-prompt.sh:188`, `docs/review-status-rollout.md:137`). It searched for the deliverables and found none built.
- **Testability** checked 17 claims (none false, four moved) and asked what check holds each acceptance line.
- **User** checked 13 claims (none false, two moved) and read the 14 steps as a second operator.

All three read the plan and current main. None ran a command of the guide.

## Where the three agree

1. **The overlap with #3631 must be settled in both plans.** Both plans define the two tiers, both add a link to README "Configuration", and they disagree on the last line of `skills/plot/docs/quickstart.md`: #3631 links `docs/automation-spectrum.md` there and says it "adds no link to a fleet guide", while slice 3 here links the guide. `docs/automation-spectrum.md` owns the tier definitions, and slices 2 and 3 here wait on #3631's page slice.
2. **The second-operator slice must count.** It is deferred, so the plan can be delivered without the run the sprint goal names. Undefer it, or state that the plan delivers only after a second operator's run, with a dated run record (each step passed or failed, the merged PR of the run, the open-question boxes left).
3. **Step 12 must name `plot/main`** once `github-refuses-a-merge-into-a-red-main` adds it to ruleset `main`, and slice 1 here and that plan's slice 2 both edit `docs/review-status-rollout.md`, so one waits on the other.

## Where they differ

- **User alone** finds a defect in the step order: step 12 adds the ruleset that requires `plot/review` before step 13 switches `Auto-review` on, so slice PRs and the release PR block in between. The rollout page warns against this order. This is a correctness defect in the guide, not a preference, and the other two lenses did not test the order.
- **User alone** asks for a risk step: agents in bypass mode run as the operator's user and can read the Merger and Writer keys under `~/.config/plot/`, which bypass the ruleset. It recommends a separate user or machine for the fleet, and the launchd and sleep facts.
- **Testability alone** asks for a test file (`test/reconcile/adoption-guide.test.mjs`) that checks the step count, the Do and Check lines, links, skill flags, config keys, the Node major and the git floor, and for citations without line numbers.
- **Estate alone** asks slice 1 to correct the four other stale Node lines (`skills/plot-board/SKILL.md`, `skills/plot-board-setup/SKILL.md`, `plot-fleetctl.sh`, `plot-board-probe.sh`).

## A shared blind spot

All three ask the guide to set the spend cap (`Slice max tokens`) and read the delivery measure (`plot-ask.mjs metrics`). That demand comes from the brief, not from the plan: the sprint goal was widened on 2026-11-23, after this plan was written, and the keys it names exist only in draft plan PR #3698. Making the guide wait on two unapproved plans would hold a Must Have on two Should Haves. The moderation takes the user juror's narrower form: the guide states that the default runner has no cap until `Slice max tokens` exists, and adds the step when #3698 delivers.

## Changes for the author, in order

1. Fix the order of steps 12 and 13 (`Auto-review` before the required `plot/review`).
2. Settle the overlap with #3631 (one owner of the tiers and of the quickstart's last line; `waits:` annotations).
3. Undefer the second-operator slice, or make delivery wait for its run record.
4. Add the risk step (bypass mode, key access, separate user or machine, launchd and sleep) and the "no cap yet" statement.
5. Name the guide's test file, and name `plot/main` in step 12.
6. Extend slice 1 to the four other Node lines, and update the moved citations.
