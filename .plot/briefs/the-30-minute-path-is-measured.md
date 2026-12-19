## Implementation brief — one-person-one-agent-path (slice: Path measurement)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-30-minute-path-is-measured` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention. The PR is a record, so the reviewer reads it for truth against the transcript, not for style.

This slice is first in heading order and waits on nothing. Every later slice of the plan waits on it, because the plan's rule is that a stop the measurement finds, and no slice covers, becomes a slice before the README work.

### What to build

One file: `docs/internal/path-measurements/2026-12-21.md`. It records a timed walk of the five-step path in a fresh GitHub test repository. The five steps are `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board showing the plan in Development. The clock starts at `/plot-init`, with the prerequisites already installed. A person approves.

The file names the Plot version, the git host, the Node version and the total time. It holds one row per step (command, time, expected result, actual result) and one entry per stop. Every stop names a slice of this plan or an issue number. A stop that no slice covers gets an issue, filed in this slice. That is the check that makes "file an issue for each stop" verifiable.

The record also answers these questions, which the panel found the plan does not settle:

- Does the test repository's branch protection or a required check stop the plan PR's merge? Record it for the repository as walked. Where the default branch is unprotected, say so, so the README does not promise what was not tested.
- What `artifact_source` does `/plot-board --start` read for a plugin install? `skills/plot-board/SKILL.md:99` refuses on `none`. The README must never tell a reader to run `pnpm build:board`.
- Does the project's own `.nvmrc` stop board setup? Give the test repository an `.nvmrc` of 20 and record the outcome. `plot-board-probe.sh:122-132` reads the project's pin as `node_floor`, and `skills/plot-board-setup/SKILL.md:124` stops on `node.supported` false.
- Which board setup questions repeat what `/plot-init` just asked (git host, CI, tracker, state branch)? Record each, since the 30-minute clock pays for them.
- Does the draft plan PR stop step 3? The code readies a draft on approval (`packages/board/src/server/entry/approve.ts:1400-1406`); `skills/plot-approve/SKILL.md:102,143` still says it refuses. Record what the person sees.
- Does `/plot-approve` refuse `reviewer-undeclared`, because a fresh repository has no `People` key? Record the refusal and what the person must do.
- Which board buttons, if any, the path touches. The panel doubted that Create plan and Start work (#4288) are on the path.
- Does step 5 show a card in Development after step 3 alone, or only after step 4? Record what the card shows after each.

### Decisions the plan settles — do not re-derive them

- **Walk the path as the README will ask, with the person's real acts.** Installing the plugin and approving are a person's acts. A run that approves with a script in the agent's own session measures nothing a first-time adopter meets. The person approves, and the record says who did each step.
- **Record stops; do not fix them here.** This slice changes no skill, script or rule. A stop that the plan's slices cover is named with its slice. A stop none covers becomes an issue, and the plan owner turns it into a slice. Fixing a stop inside this branch hides it from the second measurement's comparison.
- **The record is the whole deliverable.** The plan's `tests:` line says `none (a record)`. No fails-first test exists for this slice, and none is wanted.
- **A refusal is the end of that action.** Where a controller refuses (`reviewer-undeclared`, `review-human`, `unattended`), the walk records the refusal by name and takes the route the refusal names. It never edits the `State:` line, or any lifecycle field, by hand. `plot-state-gate.sh` stops that at the commit anyway.
- **Absent is not false.** A step that did not run, or a reading that did not answer, is written as "not run" or "unaskable", never as a pass.
- **Date the file by the walk.** The plan names `2026-12-21.md`. If the walk happens on another day, use that day's date and say so in the PR body. Do not backdate.

### Done when

The plan's slice has no `Done when` list beyond its `tests:` line: the record names the Plot version, the host, the Node version and the total time. Beyond that, the record is complete when:

- every one of the five steps has a row with command, time, expected result and actual result, and a step that did not run says why;
- every stop names a slice of the plan or an issue number, and each such issue exists and links back to the plan;
- the questions in "What to build" each have an answer or the words "not observed" with the reason;
- the total time is the sum a reader can recompute from the rows.

Plus the repo's gates. The slice adds one markdown file, so no bundle, changeset or skill version changes. The plan's one changeset belongs to the README slice. Before each push, run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. Do not run `test:e2e` locally: CI runs it. `scripts/check-shell-lines.sh` is not in play, because the slice touches no `.sh` file.

Write the prose to the repo's Writing rules: one paragraph or list item per line, no hard wrapping, active voice, measured numbers.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the walk is in progress). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `docs/internal/path-measurements/` and nothing else. `docs/internal/` does not exist on `main` yet. The `docs/the-docs-index-serves-readers` slice creates it for the loose internal files, and it must leave `path-measurements/` in place. No other branch of this plan is in flight, and no branch matching `the-30-minute`, `one-person` or `plot-init` exists on `origin` at dispatch.

The walk needs a fresh GitHub repository. Creating one is outward-facing and the person's account owns it. Ask the person before `gh repo create`, state whether it is public or private, and name its owner in the record. Do not install anything into the person's everyday projects for the walk.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
