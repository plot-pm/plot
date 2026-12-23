## Implementation brief — one-person-one-agent-path (slice: README leads with the path)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-readme-leads-with-the-path` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** PR review, per the plan's `Review: pr`

Ordering: the slice has no `waits:` line. It follows the path test (`infra/the-30-minute-path-is-tested`, #4374, merged) in heading order, and `docs/the-30-minute-path-is-measured-again` follows it and walks the README this slice writes, so every claim in the README must be one a person can follow cold.

### What to build

Rewrite the front of `README.md` around the five-step path that the 2026-12-21 measurement walked (`docs/internal/path-measurements/2026-12-21.md`: 7m21s and 8m03s to step 5). Today's README argues from "five agents run at the same time" (`## Why`), sends the reader to "the first autonomous run" (`README.md:59`), lists the fleet and runtime stories in its stories table, and runs a second reader's guide, `skills/plot/intro-to-using-plot.md`, with `/plot-dispatch`, `Worker command` and `plot-worker-loop.sh` sections (lines 145-187). A first-time reader meets Plot as a multi-agent runtime that this repository no longer ships (3.1.0 is the planning core).

The README must hold:

- **Who Plot is for:** one person and their coding agent. Teams and several agents appear later, as how it scales, with no promise of a runtime in this repository.
- **Prerequisites, each with a command that checks it:** git, `gh` signed in (`gh auth status`), Node 22.18 or newer (`node --version`; the floor is `plot_node_floor` in `plot-tmp.sh`), the plugin installed. The adoption guide and `skills/plot-board-setup` already name 22.18.
- **The five steps, each with its command, its expected result and what to do when the result differs:** `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, the board shows the plan in Development. Take the "expected" and "differs" text from the measurement's Stops and Differences sections, not from memory.
- **Steps only a person can do are marked** (installing the plugin, approving) so an agent hands them to the person instead of doing them.
- **A short second-route section:** the plan-PR route (draft plan PR that `/plot-approve` readies and merges), when to choose it (a team reviews the plan before work starts), and what a repository that requires pull requests adds: the adoption PR and the state-sync PR at delivery (measured run 2: three PRs from adoption to delivery).
- **Runtime mentions leave** the README (link titles included), the stories table and `skills/plot/intro-to-using-plot.md`. The plugin description (`.claude-plugin/plugin.json:3`) and the marketplace descriptions (`.claude-plugin/marketplace.json:3,11`) match the new positioning.
- **One changeset**, `'plot': minor`: the release is 3.2.0.

### Decisions the plan settles — do not re-derive them

**The measured path is review `in-session`, implementation on the same branch.** Both runs took the route `/plot-idea` recommends for a one-slice plan, and jwloka decided on 2026-12-21 that this route is the path. Under it, step 2 produces a plan on a work branch and **no plan PR**; approval is the person's answer in the session; `/plot-implement` books the brief and the `Started:` record. Writing step 2 as "an `idea/` branch with a draft PR" describes the unmeasured route and fails the cold walk. The README says which ceremony answers give which result.

**The plan-PR route is documented and unmeasured.** Say so by naming it the second route, not by describing its timings. No number in the README may come from it.

**The README does not wait for the open tickets.** The plan's panel order puts the path test and the README before the tickets off the path. Where a stop is still open when you write (check `gh issue view` for #4351 board port, #4352 fleet words, #4359 slice heading), describe the behaviour that exists on `main` today and the command that works around it. The measured-again slice turns a remaining stop into an issue; this slice does not hide one.

**Do not move `docs/` content here.** `docs/the-docs-index-serves-readers` (#4336, merged) owns the index, `docs/internal/` and the adoption guide. Fix the README's links to what that slice moved; do not reorganise.

**Positioning words are the user's.** "Planning for one person and their coding agent" is jwloka's phrase. Teams and several agents are a later section. No public text names the repository, plugin or components the multi-agent runtime moved to. Naming Claude Code, Codex, `gh`, git, Node and this plugin is allowed. Codex only reads the README; Claude Code runs Plot.

**Keep what the gates already hold.** `check-planning-core.sh` rule 3 refuses a public README, SKILL.md or `intro-to-using-plot.md` that names a removed group's skill, script or bundle (`scripts/planning-core-removals.txt`, group `runtime`). `Absent is not false`: run the gate before you decide a sentence is clean, and do not weaken the manifest to pass.

### Done when

The plan's slice tests are the specification:

- `scripts/check-planning-core.sh` rule 3 and the README skill-table check pass.
- **A test reads each command and check the README's path names and finds its skill or script.** Write it so it fails where a command is renamed: extract the commands from the five steps and the prerequisites, and assert each `/plot-*` resolves to `skills/<name>/SKILL.md` and each script path to a file. A test that greps for the word "plot-init" passes without checking anything.
- **A grep over the README and the reader docs finds no runtime skill name.** Take the names from the manifest's `runtime` group and the skills that group removed, not from a list you write by hand, so a name added to the manifest later is caught. Include link titles, which the plan's panel found were missed.
- `test/reconcile/docs-links.test.ts` passes: every relative link in `README.md` resolves, and `docs/README.md` stays the index of `docs/`.
- `test/reconcile/automation-spectrum.test.ts` still passes: the README's link title to `docs/automation-spectrum.md` is one of the strings it reads.

Plus: the changeset (description first, `bumps:` block last, `plot-init` and any other skill whose text changes named; `./scripts/check-changeset-packages.sh` checks it). `./scripts/check-agents-md.sh --write` only if you touch `CLAUDE.md`, which this slice does not need to. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `README.md`, `skills/plot/intro-to-using-plot.md`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, the new README test, and the changeset. The `package.json` description follows the plugin's if it differs; the plugin version in the three metadata files comes from the release, not from this branch.

No other slice of this plan is open on a branch at dispatch: the remote holds `feature/board-origins-config`, `fix/board-free-desks-unknown`, `idea/a-rerun-finishes-what-a-crash-left` and `idea/docs-site`. `idea/docs-site` may touch `README.md` or `docs/`; run `git diff origin/main...origin/idea/docs-site --stat` before you start and report an overlap instead of resolving it by editing theirs.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
