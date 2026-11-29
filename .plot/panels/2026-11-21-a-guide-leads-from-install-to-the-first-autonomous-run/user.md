# Juror: USER lens

Plan: `docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md` (PR #3633). Read as a second operator who has never run the fleet and wants to hand the software development of a home automation repository to Plot. Facts checked against `origin/main` on 2026-11-23.

Position: amend

## 1. Fit with the sprint goal

- The plan serves the clause "a second operator follows Plot's own documents to an unattended run". No current document lists the steps in order: `docs/adoption-guide.md` does not exist, and `README.md:31-59` ends at one optional line about the board and the fleet.
- The plan does not serve the clause "that run has a spend cap and a delivery measure". The guide names neither. Cost stays an open question (`[question-first-run-cost]`) and no step sets a cap. From the user's seat, this is the gap that stops me before step 7: I would not start an unattended `claude -p` loop with `--permission-mode bypassPermissions` on my own account without a stated ceiling.
- Tier one (levels 1 and 2) does not serve this goal directly, but it is cheap and it gives a safe stopping point. Keep it.

## 2. Load-bearing claims on current main

1. `skills/plot/units/README.md:33` and `:96` say "Node 24": true, same lines.
2. `docs/review-status-rollout.md:19-23` says the release step has no instrumentable call site: true (line 20). `:87` "Open question, not yet resolved" and `:137` "deliberately **not yet added**": true; the plan cites 87-92 and 132-141, the text sits at 87 and 137.
3. fleetd's release tick starts the review through `startReview` and logs `skipped: auto-review-off`: true (`packages/fleet/src/shared/release-tick.ts:23`, `:46`, `:65-67`, `:130`).
4. `RP_ID = 'localhost'`: true, moved (now `packages/board/src/server/passkey.ts` near line 16, unchanged meaning). The notice text "A passkey works only on http://localhost:<port>" is true (`packages/domain/src/rules/passkey-settings.ts:45`).
5. `merger-app-missing` hold: true (`packages/domain/src/rules/merge-identity.ts:12`, `:40`).
6. Worker prompt runs `--permission-mode bypassPermissions`: true (`skills/plot/templates/worker-prompt.sh:188`).
7. `/plot-init` writes `Worker command: PLOT_UNATTENDED=1 plot-worker-loop.sh`: true (`skills/plot-init/SKILL.md:625`); the App pointer is at `:689`: true.
8. `/plot-fleet` needs Node at the `.nvmrc` major and launchd or systemd: true (`skills/plot-fleet/SKILL.md` frontmatter `compatibility`).
9. git floor 2.42 in `plot-board-probe.sh`: true, moved (the comment now sits near line 31-32 of a reworded header). `docs/fleet-user-test.md:59` states 2.38: true.
10. `Agent max spend` and `Slice max spend` bound only the SDK runner: true (`skills/plot/scripts/plot-config.sh:163-168`).
11. `Auto-dispatch` defaults off: true (`packages/fleet/src/shared/fleet-settings-store.ts:56`, `:68`).
12. `/plot-sprint` gate on `Tracker` / `Sprint owner`: true (`skills/plot-sprint/SKILL.md:15-40`).
13. README "Which stacks Plot drives": true (`README.md:158`); "Configuration" at `README.md:152`.

No claim I checked is false. Two citations moved by a few lines; the slice brief should cite text, not line numbers.

## 3. Slices

- `docs/rollout-page-matches-the-ruleset`: small, checkable (the grep acceptance lines). Independent. Fine.
- `docs/adoption-guide-page`: one agent run can write it, and the acceptance list is mechanical (14 steps, Do and Check lines, links resolve). The acceptance does not check that a step's order is safe; see change 2.
- `docs/readme-links-the-adoption-guide`: small, but it collides with `plots-documents-describe-the-automation-that-runs`, which rewrites the quickstart to install the plugin and edits README "Configuration" (see section 5).
- `docs/adoption-guide-second-operator` (deferred): this is the only slice that proves the goal clause. Deferred slices do not block delivery, so the plan can deliver before any second operator runs it.
- Nothing duplicates existing work: no adoption guide exists; `docs/fleet-user-test.md` is a pre-release protocol, not an adoption path.

## 4. Open questions

Blocking before approval:

- `[question-first-run-cost]`: recommend the guide names `Slice max tokens` (from `the-default-runner-has-a-spend-cap`) as a required step before `/plot-fleet --start`, gives a starting value, and says how to read spend from `.plot/state/slice-spend.jsonl`. Until that plan merges, the guide says plainly that the default runner has no cap except `Worker bound` and `Correction budget`.
- `[question-publish-bypass-permissions]`: recommend yes, and the guide must say more than "accept bypass mode": an agent in bypass mode runs as the operator's user and can read `~/.config/plot/plot-merger.<id>.private-key.pem` and the Writer key, which bypasses the ruleset. A home automation repository also tends to hold secrets (`secrets.yaml`, tokens). Recommend a dedicated OS user or machine for the fleet, and a statement of what the agent can reach.
- `[question-stop-at-level-3-first]`: recommend yes; a second operator should run level 3 for at least one plan before creating Apps.
- `[question-deferred-slice-after-delivery]`: recommend the plan waits for the last slice (undefer before `/plot-deliver`), because the sprint goal is that a second operator completes the path.

Can stay open into implementation (they become `Open question:` boxes): path duration, App form fields, App owner, ruleset labels, Writer App versus `State branch`, two machines, per-operator keys, headless approval, non-changeset release, approval identity, unit after plugin update, Linux end to end, first plan example, operator roles, guide path, Writer App as default, Node lines beyond units (recommend: fix them in slice 1, it is four lines).

## 5. Overlaps with related plans

- `plots-documents-describe-the-automation-that-runs` (PR #3631) rewrites `skills/plot/docs/quickstart.md` (it "installs the plugin"), edits `README.md` "Configuration", `docs/fleet-user-test.md` and creates `docs/automation-spectrum.md`. This plan's slice 3 appends a line to the same quickstart and edits the same README section. Order: #3631's slices first, then slice 3 of this plan. Slice 2 links `docs/automation-spectrum.md`, so it waits for that page or adds the link in slice 3.
- `github-refuses-a-merge-into-a-red-main` (on main) slice `docs/the-repository-requires-plot-main` edits `docs/review-status-rollout.md` and adds `plot/main` to the required checks of ruleset `main`. This plan's slice 1 edits the same file, and step 12 lists the required checks without `plot/main`. Step 12 must say whether an adopter adds `plot/main`, and slice 1 must merge before or rebase after that slice.
- `the-default-runner-has-a-spend-cap` (draft PR #3698) adds `Slice max tokens`: the guide's step 6 or 7 should set it. `delivery-is-measured-from-the-plan-files` (same PR): the guide should name where the operator reads the delivery measure after step 14.

## 6. Gaps a second operator hits

- The machine must stay on and awake. Step 7 covers Linux `enable-linger` but says nothing for macOS: a launchd `gui/` unit needs a logged-in session, and a sleeping laptop stops fleetd and the board. No document on main mentions sleep. The guide must state what must stay running (fleetd, and the board for passkey approval at `localhost`) and what happens to in-flight slices when it stops.
- Credentials of the agent itself: the guide checks `command -v claude` but not that `claude -p` is signed in, which account or plan it bills, and what its rate limit does to three parallel agents. Step 1 should check `claude -p "ok"` non-interactively and name the account it spends.
- Order defect between steps 12 and 13: step 12 adds the ruleset that requires `plot/review`, and step 13 switches `Auto-review` on afterwards. The release PR's `plot/review` writer is the release tick, which writes nothing with `Auto-review` off. So between 12 and 13 every slice PR and the release PR are blocked, which is exactly what `docs/review-status-rollout.md:75-85` warns against. Switch `Auto-review` on (and prove a release-PR review) before the ruleset.
- Step 8 asks for an approved plan before step 14 approves one; name the scratch plan once (the first-plan question) so the reader does not invent a second.
- "Back to a person" lacks an emergency stop that a non-expert finds fast: put `/plot-fleet --stop` and switching `Auto-dispatch` off at the top of tier two, not at the end.

## 7. Required changes, most important first

1. Add a cost and blast-radius step before `/plot-fleet --start`: set `Slice max tokens` (or state that no cap exists yet and name `Worker bound`), say how to read spend, and state that bypass-mode agents run as the operator's user and can read the App keys and repository secrets; recommend a dedicated user or machine.
2. Fix the step order: switch on `Auto-review` and prove the release-PR writer before adding the ruleset, and state whether step 12 adds `plot/main` (coordinate with `github-refuses-a-merge-into-a-red-main`).
3. Make the second-operator run part of delivery (undefer the last slice before `/plot-deliver`), add machine-availability facts (macOS sleep and login session, what must stay running), and order slice 3 after #3631's quickstart and README edits.
