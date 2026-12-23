# Juror: the maintainer

Position: amend

Lens: the maintainer of this repository. The questions are CLAUDE.md's rules, the gates the slices will hit, and whether each slice is one reviewable branch.

## 1. Does the sliced plan make the five-step path work in 30 minutes?

Partly. Steps 1, 3 and 5 have slices. Three stops have no slice or a weak one:

- **Step 2 (`/plot-idea`) is covered only for the board's Create plan button.** #4289 was measured on the board's Create plan action, whose agent did not push (#4289 body, step 1). The README path runs `/plot-idea` in a session, and `/plot-idea` step 7 already pushes and opens a draft PR. Nothing says which of the two the README uses. If it is the session command, `bug/the-board-shows-an-unpushed-plan` is not on the path.
- **Step 3 (`/plot-approve`) on `Review: pr` meets the draft-PR stop.** #4249 G009 says `/plot-approve` refuses a draft PR and no step marks it ready. That fix sits in `bug/plan-state-leaves-no-hand-step` together with three fixes that are not on the path (G002 auto-deliver, G003 reconcile, G023 plan-less `infra/` open-pr). The path's stop is buried in an off-path slice.
- **The Node prerequisite is wrong for the board.** The plan's README slice names "Node 22.18 or newer". `skills/plot-board-setup/SKILL.md:16,94,674` stops where the Node major differs from the one `.nvmrc` pins, and `plot-board-probe.sh:113-134` reads `.nvmrc` from the adopter's repository. 22.18 is the floor for scripts and bundles only (CLAUDE.md, Testing). The measurement must state which Node the board accepts in a repository with and without `.nvmrc`, and the README must say that.

## 2. Is the slice order right?

No. Each `### ` heading waits for every heading above it, so `docs/the-readme-leads-with-the-path` waits for #4251 (board order by age), #4295 (MoSCoW tier), #4305 (passkey replacement), #4267 (dependency advisories), #4247 and #4244. None of them is a stop on the five-step path: there is no sprint, no passkey and no second repository on it. They delay the README and the path test behind unrelated work.

- **Too high:** Board order by age, MoSCoW tier, Replace a lost passkey, Bundled dependencies, Scripts take a repository argument, One entry for lifecycle pushes. Move them below the path test, or into a second plan.
- **Too low:** Path test. It sits after the README, so the README merges before anything locks the path. Put it directly after the path fixes and before the README.
- **Needn't wait:** Started mark waits on Init offers the board for no reason; it depends only on the measurement's answer to `[question-started-mark]`.

## 3. Does each slice's builds/tests line say when it is done, and does its test fail first?

Mostly, with four defects:

- **Init offers the board.** "A contract test drives plot-init's board step" — `/plot-init` is a SKILL, which is prose. A contract test can drive only a script or bundle. The slice must name the entry point it adds (for example a bundle that runs setup and start) and add its row in `skills/plot/scripts/README.md` (`check-helper-table.sh`). Without that, the test cannot be written.
- **Init writes the agent commands.** "plot-init's config writer" is not named; no writer exists for these keys today. Name the script or bundle, or the test has no subject.
- **Path test.** "Fails on main before the path's fixes" cannot be shown when the suite merges last. State how: run it with the #4288 and #4289 fixes reverted, and record the failing run in the PR.
- **Bundled dependencies.** "Rebuilt bundles on main" — a PR must carry no bundle (`check-no-bundle-diff.sh`). The done line must be the audit on the lockfile, not a committed rebuild.

## 4. What does the plan promise that the code cannot do, or leave out?

- **The docs move breaks running code.** The plan moves `docs/releases/` to `docs/internal/`. `docs/releases/` is the default `Release directory`: `packages/board/src/server/board.ts:3212` reads it for the Testing badge, `packages/domain/src/rules/state-sync.ts:41` declares `DEFAULT_RELEASE_DIR = 'docs/releases/'`, `rules/release-checklist.ts:2` names it, and `/plot-release` writes checklists there. The "Kept behaviour" list protects plans, sprints, stories and panels and omits releases. Keep `docs/releases/` in place, or add `Release directory: docs/internal/releases/` to this repository's `## Plot Config` in the same slice.
- **The docs move breaks a contract test.** `test/reconcile/automation-spectrum.test.ts:340` lists `docs/fleet-user-test.md` in `LINKED_FILES`. Moving the file fails that test unless the slice edits it. `skills/challenge-the-plan/README.md:28` links `docs/research/…`; `plot-detect-repo.sh:213` probes `docs/sessionlogs`. The slice's test line names only a link check over `README.md` and `docs/`; extend it to `skills/**`, `test/**` and `CLAUDE.md`/`AGENTS.md`, and run `check-marketplace-paths.sh`.
- **#4288 contradicts the shipped rule unless the slice changes it.** `skills/plot-init/SKILL.md:672` says the `Implement command` "is not written" because Plot ships no harness-neutral command. #4288 itself says a default "must not decide for every adopter" and proposes one question naming the permission mode, five keys, and a named gap when declined. The slice says "single-session defaults" for two keys. Amend it to: ask one question, show the permission mode the command carries (`bypassPermissions` in every observed value), write `Idea command` and `Implement command` only on confirmation, name each unset key and the button it disables when declined, and rewrite `SKILL.md:672` in the same branch. The Model Guidance table of plot-init changes with it.
- **#4289 changes what other readers count, unless scoped.** `readBranchPlans` in `packages/domain/src/workflows/board-card-reads.ts:86` and `readEstate` in `workflows/plan-walk-estate.ts:88` both read `refs/remotes/origin/<prefix>/*`; `plan-walk-branches.ts:347` reads the same remote tips for slice state. Adding `refs/heads/` to a shared reader changes what delivery, reconcile and the deliverable answer see: a local `idea/` branch whose PR closed and whose remote ref was deleted would come back as a Draft card, and a local branch ahead of its remote would give a different plan text than origin. Amend the slice: local branches feed the board's card read only, never the estate walk, delivery or reconcile; a local branch with an origin counterpart reads origin; and add tests for (a) a local-only branch whose remote was deleted after its PR closed, (b) a local branch ahead of origin, (c) the delivery and reconcile readers returning the same answer before and after. The card's "local" mark must be a domain property (`plan-card-facts.ts`), per "every rendered state is a domain property".
- **The started mark already exists.** `decidePlanStatus` returns `in-progress` where `started_raw` is non-empty (`packages/domain/src/rules/phase.ts:86`, `packages/board/src/server/board.ts:1361,1381-1393`), and `card-presentation.ts:311` renders it as "In progress". `[question-started-mark]` is answered by reading the code: defer the slice now, and have the path test assert `status: "in-progress"` in `/api/board`.
- **#4247 and #4244 are fleet-pilot tickets.** Both bodies say "Found in a Plot fleet pilot" and describe a coordinator working across repositories in auto mode. #4247 asks for a repo argument on the dispatch script, which `scripts/planning-core-removals.txt:24,57` lists as removed. #4244 asks for a narrow entry for every lifecycle push and a bulk prune — "every lifecycle push site … a gate refuses a new direct push" is several branches of work, not one reviewable slice. Neither is on the one-agent path. Move both out of this plan.
- **Positioning and the manifesto.** The README slice is consistent with `check-planning-core.sh` rule 3 (no removed-group names in public docs). That is a useful gate; keep it on the test line.

## 5. The most likely way the sprint ends with a README that promises a failing step

The README states the session path (`/plot-init` → `/plot-idea` → `/plot-approve` → `/plot-implement` → board), and the e2e path test drives scripts and bundles, not the skills. The test cannot see the skills' prose: that `/plot-init` asks the board question, that `/plot-approve` meets a draft plan PR (#4249 G009), or that `plot-board-setup` stops on a Node major that differs from `.nvmrc`. With the README merging before the path test and the measurement done once on 2026-12-21, a fix landed after the measurement is never re-walked. The README then promises step 3 or step 1, and the first adopter meets the stop.

## Amendments

1. Move Board order by age, MoSCoW tier, Replace a lost passkey, Bundled dependencies, #4247 and #4244 out of this plan, or below the path test.
2. Order the path slices: measurement → #4288 → `/plot-approve` marks the plan PR ready (G009 split out of #4249) → #4289 (if the measurement hits it) → Init offers the board → Path test → README → Docs.
3. Defer the started-mark slice now; the path test asserts `status: "in-progress"`.
4. Rewrite #4288's slice to the ticket's ask-once design, with the permission mode shown and `skills/plot-init/SKILL.md:672` changed in the same branch.
5. Scope #4289 to the board's card read, with the three tests named in section 4, and the local mark as a domain property.
6. Name the script or bundle that `Init offers the board` and `Init writes the agent commands` add, with helper-table rows.
7. Keep `docs/releases/` (or set `Release directory`), update `automation-spectrum.test.ts:340`, and extend the link check to `skills/`, `test/`, `CLAUDE.md` and `AGENTS.md`.
8. State the board's Node rule in the README prerequisites from the measurement, not 22.18 alone.
9. Re-walk the five steps by hand after the last path fix and before the README merges; record it beside the 2026-12-21 measurement.
