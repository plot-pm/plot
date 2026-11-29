# Estate juror: a-guide-leads-from-install-to-the-first-autonomous-run

Position: amend

Lens: estate. Claims checked against `origin/main` at `e15c9d319` (2026-11-23), the plan read from its worktree, and the related plans read from their branches (`idea/plots-documents-describe-the-automation-that-runs`, `idea/batch-the-default-runner-has-a-spend-cap`) and from main (`docs/plans/2026-11-23-github-refuses-a-merge-into-a-red-main.md`).

## 1. Sprint goal

- The plan serves "a second operator follows Plot's own documents to an unattended run". No file on main lists the steps in order; `docs/` holds no adoption or install guide (checked `git ls-tree origin/main docs/ skills/plot/docs/`: only `quickstart.md` and `unattended.md` under `skills/plot/docs/`, and `docs/plot-in-the-pipeline.md` describes layers, not steps).
- The plan does not serve "that run has a spend cap". It leaves the cap as `[question-first-run-cost]` and names only `Agent max spend` / `Slice max spend`, which bound the SDK runner. The sibling plan `the-default-runner-has-a-spend-cap` (PR #3698) adds `Slice max tokens` for the default `command` runner. The guide has no step that sets a cap, so a second operator who follows it reaches an unattended run with no cap.
- The plan does not serve "and a delivery measure". PR #3698's `plot-ask.mjs metrics` is the measure; the guide has no step that reads it.
- The slice that proves the goal clause "a second operator follows" is the one slice the plan defers (`docs/adoption-guide-second-operator`). As written, the plan can deliver with slices 1-3 and the goal still unproven.

## 2. Load-bearing claims on current main

1. `docs/review-status-rollout.md:19-23` says the release step has no instrumentable call site — true, still at `:19-23` (text at `:20`).
2. `docs/review-status-rollout.md:87-92` "Open question, not yet resolved" on pinning — true, at `:87`.
3. `docs/review-status-rollout.md:132-141` "deliberately **not yet added**" — true, moved slightly: the phrase sits at `:137`, the section "For this repository" at `:131-141`.
4. `skills/plot/units/README.md:33` and `:96` "the daemon needs Node 24" — true, both lines unchanged. `.nvmrc` reads `26`, `package.json` engines `>=26` — true.
5. Other Node lines: `skills/plot-board/SKILL.md:14-15` "Node >= 20" — true; `skills/plot-board-setup/SKILL.md:146` "Detected: Node 24" — true; `plot-fleetctl.sh:158` and `plot-board-probe.sh:103` say engines read `>=24` — true (both stale against `>=26`).
6. `RP_ID = 'localhost'` in `packages/board/src/server/passkey.ts` — true, moved: now line 13, not 16. Notice text "A passkey works only on http://localhost:<port>" — true (`passkey-settings.ts:45`). `Register` action and "Passkey registered on <time>" — true (`:52`, `:58`). `.gitignore:30` `.plot/state/` — true.
7. `RELEASE_BRANCH = /^changeset-release\//` at `release-branch.ts:13` — true.
8. `sprint-scope.ts` refusals `no-active-sprint` and `multiple-active-sprints` — true (`:10-11`, `:94-95`).
9. `merge-identity.ts:12` and `:40` `merger-app-missing` — true. `app-key-start-lines.ts` "App key '<key>' is not usable: <reason>" — true (`:33`).
10. `worker-prompt.sh:187` `--permission-mode bypassPermissions` — moved to `:188` (the `tail_args` line); comment at `:184`.
11. `review.ts:423-430` reviewer.md refusal — true (`:428`, `:430`).
12. Four role files `reviewer`, `fixer`, `unblocker`, `main-repair` — true (`ROLE_NAMES`, `packages/domain/src/rules/role-command.ts:15`); `adoption-roles.ts:6-8` describes the `.claude/settings/<role>.json` rule — true.
13. `Parallel agents` default 3 — true (`fleet-settings-store.ts:73`). Run-log outcome `merged as app` — true (`auto-merge.ts:88`, rollout `:158`, `:223`).
14. git 2.42 floor in `plot-board-setup/SKILL.md:15` and `plot-board-probe.sh:29-32` — true (the probe reports and compares nothing; fleetd and the board refuse). `/plot-fleet --once`, `--restart`, launchd/systemd at `skills/plot-fleet/SKILL.md:15`, `:40-46` — true.
15. `python3` callers: the plan names `plot-merge-queue.sh`, `plot-context.sh`, `plot-detect-repo.sh` — true; `plot-dispatch.sh` matches `grep python3` only in a comment (`:2009`), so the claim holds.
16. `README.md:31-59` "Start here" — true (`## Start here` at `:31`, the board/fleet line at `:57`); "Configuration" at `:152`. `skills/plot-init/SKILL.md:689` and `skills/plot-board-setup/SKILL.md:693` point to the rollout page — true (the board-setup line is `:693`, inside the cited range).
17. Live ruleset: validate + `plot/review` required, Writer App and integration `5173644` on bypass — consistent with the red-main plan (`docs/plans/2026-11-23-github-refuses-a-merge-into-a-red-main.md:23`). That plan's slice 2 adds a third required check, `plot/main`; once it lands, the guide's step 12 and the plan's ruleset description are incomplete.

Verdict on facts: no claim is false; three line numbers moved (items 3, 6, 10). The facts the design depends on hold.

## 3. Slices

- `docs/rollout-page-matches-the-ruleset`: independent, small, checkable (the Acceptance greps for the three phrases and "Node 24"). It should also take the four Node lines of item 5, or `[question-node-lines-beyond-units]` stays open while the guide says "Node 26" beside a skill that says ">= 20". Two of those lines are comments in shipped `.sh` files, so `check-shell-lines.sh` is neutral (edits, no added lines).
- `docs/adoption-guide-page`: one agent run; Acceptance is checkable (14 steps, Do/Check, links resolve, `/plot-` names are skill directories). It duplicates nothing on main. It overlaps in concept with PR #3631's `docs/automation-spectrum.md`, which also "opens with two tiers: Plot without a fleet ... and the fleet". Two pages defining the same two tiers is the drift the plan's own "one page owns each fact" rule forbids.
- `docs/readme-links-the-adoption-guide`: small, but it collides with PR #3631 on two files (see 5). Done-when "the quickstart ends with a link to the guide" contradicts #3631's done-when for the same last line.
- `docs/adoption-guide-second-operator`: deferred, so it does not block `/plot-deliver`. This is the slice that proves the sprint goal; deferring it lets the plan deliver while the goal is unmet.

## 4. Open questions

Blocking before approval:

- `[question-automation-page-order]` — answer: the guide slice waits for #3631's page slice (`waits:` once #3631's branch names are fixed; they are now on its branch), and the guide links the page rather than defining the tiers itself.
- `[question-rollout-page-overlap]` — answer: this plan's slice 1 and red-main slice 2 (`docs/the-repository-requires-plot-main`) both edit `docs/review-status-rollout.md`; red-main slice 1 is already #3695. Order this plan's slice 1 first (it edits `:19-23`, `:87-92`, `:131-141`; red-main adds a new section), and make step 12 name `plot/main` as a required check conditional on that section.
- `[question-deferred-slice-after-delivery]` — answer: undefer before `/plot-deliver`, or the sprint goal's "a second operator follows" has no evidence in the plan. Alternatively move the second-operator run into the sprint's own goal check and say so in Notes.
- `[question-first-run-cost]` — answer: add a step between 13 and 14 that sets `Slice max tokens` (from #3698) and reads `plot-ask.mjs metrics`; mark it waiting on #3698.
- `[question-node-lines-beyond-units]` — answer: yes, slice 1 corrects all six Node lines.
- `[question-guide-path]` — answer: keep `docs/adoption-guide.md`; it does not collide with any file on main.

Can stay open into implementation: every "Second operator" question (they are answered by doing, and the guide boxes them), `[question-stop-at-level-3-first]`, `[question-publish-bypass-permissions]`, `[question-publish-headless-gap]`, `[question-writer-app-as-default]`.

## 5. Overlaps with related plans

- PR #3631 (`plots-documents-describe-the-automation-that-runs`): `skills/plot/docs/quickstart.md` — #3631 rewrites its install section and sets its last line to "Next: the board ..., and what can run by itself (`docs/automation-spectrum.md`)", and states it "adds no link to a fleet guide"; this plan's slice 3 makes the last line a link to the guide. Direct conflict. `README.md` "Configuration" (`:152-156`) — both add a link there. The two-tier framing — both define it. `docs/fleet-user-test.md` — #3631 adds a banner; this plan cites `:59` and `:13`, which the banner shifts.
- `github-refuses-a-merge-into-a-red-main` (Approved, on main): `docs/review-status-rollout.md` edited by both; step 12's required-check list misses `plot/main` once that slice lands.
- PR #3698 (`the-default-runner-has-a-spend-cap`, `delivery-is-measured-from-the-plan-files`): no shared file, but the guide is the natural place an adopter learns `Slice max tokens` and `plot-ask.mjs metrics`; the plan names neither.

## 6. Required changes, most important first

1. Resolve the collision with PR #3631: make `docs/automation-spectrum.md` the one owner of the tier definitions and of the quickstart's last line, add `waits:` from `docs/adoption-guide-page` and `docs/readme-links-the-adoption-guide` on #3631's page and quickstart slices, and change slice 3's done-when to "the quickstart's Next line names the guide beside the automation page" so the two plans' Acceptance agree.
2. Cover the goal's spend cap and delivery measure: add a level-4 step that sets `Slice max tokens` and reads `plot-ask.mjs metrics`, waiting on #3698, and make step 12 list `plot/main` as a required check once red-main's slice 2 lands.
3. Undefer `docs/adoption-guide-second-operator` or state in Notes that the plan does not deliver until a second operator has run the guide; and extend slice 1 to the four remaining Node lines (`skills/plot-board/SKILL.md:14-15`, `skills/plot-board-setup/SKILL.md:146`, `plot-fleetctl.sh:158`, `plot-board-probe.sh:103`). Refresh the three moved citations (`passkey.ts:13`, `worker-prompt.sh:188`, rollout `:137`).
