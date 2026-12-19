## Implementation brief — public-plot-narrows-to-planning (slice: Docs describe the planning core)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`, slice heading "Docs describe the planning core"
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `docs/docs-describe-the-planning-core` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` by the Review app (5317669), which the `main` ruleset requires. Open the PR as a draft; a person holds and lifts it per `[decision-removal-waits]`.

This is the last slice of the plan. Every removal slice (`infra/remove-the-agent-runtime` #4293, `infra/remove-the-autonomous-rules` #4297) has merged. Nothing waits on this slice except release 3.1.0, which a person approves only after this slice merges (`[decision-major]`).

### What to build

The docs still describe a system that this repository no longer contains. Measured on `origin/main` at `b0e310435`: `CLAUDE.md` and `AGENTS.md` have 790 lines each, `CLAUDE.md` names `packages/fleet` 9 times, `fleetd` 21 times and `registryd` once, `README.md` names `fleetd` 4 times, and `skills/plot/scripts/README.md` names `fleetd` 3 times and `registryd` once. The names of the six removed skills and of `plot-follow` appear 0 times in these four files, so `check-planning-core.sh` rule (3) already passes. That rule only matches skill, script and bundle names, so it does not see the prose that is wrong. The work of this slice is that prose.

Do three things:

1. **Rewrite `CLAUDE.md` so it describes the planning core only.** Cut the sections and paragraphs on the removed parts: `A Decision Reads The Index` (the whole section); the removed controllers, holds and fleet rules inside `The Master Agent Uses The Controllers` (keep `approve`, `deliver`, `release`, `needs-design`, `supersede`, `story-status`, `merge`, `release-approve`, `release-finish`, the person PR hold, and the controller gate for them); the Worker, Agent, Machine and Registry vocabulary in `The Domain Package` (keep the arrow-function rule, the factual-API-documentation rule and the `Slice` terminology that kept code still uses); the fleet half of `The Layering Rule` (keep the direction rule, the connector rule for `host` and `tracker`, and the purity gate; the spawn ratchet counts must match what `ci.yml` now holds, so read the numbers from `ci.yml` and do not copy the old ones); and the `Architecture` table rows for removed skills, if any remain. Re-measure every number you keep.
2. **Remove the `## Plot Config` keys that no kept code reads.** The plan names `Worker command`, `Worker bound`, the `Auto-*` switches, `Release hold` and `Merger app`. `Review app` stays as the condition of `[decision-review-check]`. Before you delete any other key, grep for its reader (`plot-config.sh get "<key>"` in shell, the config reader in `packages/*/src` and the board entries). A key that a kept reader still takes stays, and a key you remove is named in the changeset. The `Idea command`, `Story command` and similar keys are read by the board's idea and story routes: check them, do not assume.
3. **Regenerate `AGENTS.md`, update the two READMEs and `docs/`, and add the one changeset.** Run `./scripts/check-agents-md.sh --write` after the last `CLAUDE.md` edit. Remove from the root `README.md` and from `skills/plot/scripts/README.md` the rows and sentences that name removed parts. Under `docs/`, remove or rewrite the pages that describe only removed parts (candidates measured on `origin/main`: `docs/fleet-user-test.md`, `docs/process-census.md`, `docs/automation-spectrum.md`, `docs/reaped-2026-09-04.md`, `docs/notes/the-worker-loop-runs-in-js-baseline.md`). Check each one for an inbound link from a kept page before you delete it, and fix the link in the same change. Leave dated release test lists, release checklists, research notes and the plan, story and sprint directories as they are: they are history, and the plan promises no history rewrite.

### Decisions the plan settles — do not re-derive them

- **The changeset is `'plot': minor`, and the plan's own slice line is stale.** The slice line and its test line say `'plot': major`. `[decision-major]` and `## Changelog` say minor 3.1.0, decided by jwloka on 2026-12-16 although semver would call the removals major. The decision wins. Write one changeset with `'plot': minor`, and a `bumps:` block with no skill level above `minor` (`scripts/check-changeset-packages.sh` refuses `plot-level-below-bumps`). Do not edit the plan's slice line: a plan edit needs its own approval path, and the report below names the stale text.
- **The changeset description names every removal.** An adopter who reads the changelog must see the breaking change. Name: `packages/fleet`, the board's Delivery tab, the skills `plot-dispatch`, `plot-fleet`, `plot-pulse`, `plot-merge-queue`, `plot-reslice` and `ralph-plot-sprint`, the `plot-follow` mod, the `plot-ask.mjs` subcommands `edit-hold`, `edit-hold-lift`, `route-decide`, `ticket-plan-retry`, `repair-pr`, `release-hold` and `release-hold-lift`, the `Worker command`-family config keys that stop being read, and the domain rules that decide an autonomous action. Name the additions as well: the board's tab extension point, the Release view and the public hand merge. Put the description first and the `bumps:` block last, with the description at least 20 characters; the gate refuses the other order. Add a `plan:` line inside the block, after the description.
- **No removal slice carried a changeset, so this is the only one.** Do not add a second file, and do not add an `@plot-pm/board` entry (`check-changeset-packages.sh` requires none). Check that `.changeset/` holds no other changeset that this plan owns before you write.
- **The plan walk, the hand merge and the removal gate are not yours to change.** This slice edits prose, one config block, generated `AGENTS.md`, two READMEs, files under `docs/` and one changeset. A code change here means the scope is wrong; report it.
- **Release 3.1.0 never ships half-cut.** The plan froze release approval from the merge of `infra/remove-the-agent-runtime` until this slice merges. Do not approve or merge a release PR.
- **Gates rule, not prose, for what must hold.** Rule (3) of `scripts/check-planning-core.sh` is the gate for names. It cannot see a sentence that describes a fleet by another name. Search by concept, not by name: `fleetd`, `registryd`, `worker`, `agent loop`, `desk`, `pulse`, `dispatch`, `PLOT-BLOCKED`, `claim`, `PR index`, `rate-limit`, `budget`, `ledger`, `fixer`, `repair`. A hit is not always wrong. `Slice`, `claim` of a branch in `plot-implement` prose, `desk-root` (kept: the `Worktree root` key) and `Review app` stay.

### Rules carried over unchanged

- **Absent is not false; read the exit code, not the emptiness.** Where you edit prose that describes a script or bundle answer, keep its exit-code wording.
- **A claim names its measurement.** Where a kept paragraph says a number, re-measure it on the tree you edit or cut the number.
- **`AGENTS.md` is generated.** Never edit it by hand. The gate refuses a mirror that differs.
- **No generated bundle in the diff.** `scripts/check-no-bundle-diff.sh` refuses it. This slice builds none.
- **Prose never hard-wraps.** One paragraph or list item is one line.

### Done when

The plan's slice tests are the specification: `check-planning-core.sh` rule (3) over `CLAUDE.md`, `README.md` and `AGENTS.md` refuses a removed skill, script or bundle name; `check-agents-md.sh` and `check-helper-table.sh` pass; `check-changeset-packages.sh` passes with the changeset. Note that "fails before: CLAUDE.md names plot-fleetd.mjs" no longer holds on `main`: the name count is 0 today. Do not invent a failing state for it. Instead add the proof that this slice needs and that a naive edit passes without:

- **A concept grep that returns nothing.** Run the search list from the decisions above over `CLAUDE.md`, `README.md`, `skills/plot/scripts/README.md` and the pages you keep under `docs/`, and list each remaining hit with the reason it stays. A pass of rule (3) alone proves nothing here, because it matches names only and the prose already passes it.
- **No dangling link.** Every relative link in the four edited files and in every kept `docs/` page you touched resolves to a file in the tree. A page deletion that leaves a link fails this, and no existing gate checks it.
- **Every kept Plot Config key has a reader.** For each key left in `## Plot Config`, name the kept file that reads it. Put that list in the PR body. A key removed with a kept reader breaks that reader silently, with the default value, and no test needs to fail for it.
- **`CLAUDE.md` and `AGENTS.md` have the same text apart from the file name.** `./scripts/check-agents-md.sh` passes with no `--write` after you regenerate.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you find you must edit a `.sh` file, remove an equal number of command lines elsewhere in the same change, because the gate has no override.

### Bookkeeping

Open the PR with `plot-open-pr.sh --draft` while the work moves, and `plot-open-pr.sh` when it is ready. It records `→ #<number>` in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`, or a plain description for repo-level files. The PR body lists the key-reader table from "Done when" and the concept-grep hits that stay.

### Scope guard

This branch owns: `CLAUDE.md`, `AGENTS.md`, `README.md`, `skills/plot/scripts/README.md`, files under `docs/` outside `docs/plans/`, `docs/stories/` and `docs/sprints/`, the `## Plot Config` block inside `CLAUDE.md`, and one new file in `.changeset/`. It does not own any file under `packages/`, `skills/*/SKILL.md`, `scripts/`, `hooks/` or `ci.yml`.

Other slices of this plan have all merged, so no collision comes from them. A plan edit that adds this slice's `→ #<number>` comes from `plot-open-pr.sh` on the default branch, not from this branch. Where a later `Local checks` or `CI suites` change by another plan touches the `## Plot Config` block, rebase on `origin/main` and re-read the block before you remove a key.

If you find something the plan did not anticipate, report it rather than improvising outside scope. Report these now: (1) the slice line and its test line in the plan say `'plot': major` while `[decision-major]` says minor; (2) the slice's `fails before: CLAUDE.md names plot-fleetd.mjs` no longer holds on `main`.
