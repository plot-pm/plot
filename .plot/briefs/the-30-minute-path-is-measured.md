## Implementation brief — one-person-one-agent-path (slice: Path measurement)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main` (read at `294302014b5d2946bec39fc3301e2ef9049ba72e`)
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-30-minute-path-is-measured` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention: the Review app (`plot/review`) reads the PR. The PR adds one record file and no code.

This is the first slice in heading order, so nothing waits on a slice above it. Every later slice of the plan reads its record: the stops it lists decide which blockers the plan fixes first, and the second measurement (`docs/the-30-minute-path-is-measured-again`) is compared against it.

### What to build

One file, `docs/internal/path-measurements/2026-12-21.md`: the measured walk of Plot's five-step path in a fresh GitHub test repository. The five steps are `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board showing the plan in Development. The clock starts at `/plot-init`, with the prerequisites already installed (git, `gh` signed in, Node, the plugin). A person approves.

The walk exists because two tickets already show the path does not run today: a fresh board refuses Create plan and Start work (#4288), and the first plan, on an unpushed idea branch, shows no card (#4289). A README rewritten before the walk describes a path nobody has run. The record is what tells the later slices what to fix and in which order.

The record holds:

- a header naming the Plot version (read it from the installed plugin, not from this checkout), the host, the Node version and the total time;
- one table row per step: the command, the time it took, the expected result, the actual result;
- one entry per stop: the step, the symptom, the exact output, and the slice of the plan that covers it, or `uncovered`;
- whether the test repository's branch protection or required checks stopped the plan PR's merge. Name the setting that did it. Measure this on a repository with the protection a real adopter has (a ruleset or branch protection on `main` requiring a pull request), not on a bare repository where nothing can stop a merge.

Then file one GitHub issue for each `uncovered` stop. Do not file an issue for a stop a slice already covers; name the slice in the record instead.

### Settled decisions — do not re-derive them

**The record covers stops, and fixes none of them.** The obvious move is to fix a stop the moment it blocks the walk. That is wrong here: the slices below this one are the fixes, each with a fails-first test, and a fix made inside the walk has no test and hides the stop from the record. Where a stop blocks the next step, record it, apply the smallest workaround by hand, name the workaround in the record, and continue. Where no workaround exists, record the stop as the last row and end the walk there.

**Known stops are expected, not findings.** The slices already cover these: #4288 (Create plan and Start work refused on a fresh board, covered by `bug/plot-init-writes-the-agent-commands`), #4289 (no card for an unpushed plan, covered by `bug/the-board-shows-an-unpushed-plan`), a Node pin below 22 read as supported (`bug/the-stack-rule-names-the-node-floor`), and `skills/plot-approve/SKILL.md` saying a draft plan PR is refused (`docs/the-approve-skill-says-it-readies-a-draft`). Record each as a stop that names its slice. Filing a second issue for them is the failure.

**Approval is a person's step.** Panel round 1 settled that approval readies a draft plan PR and merges it (`packages/board/src/server/entry/approve.ts:1400-1406`); the path stays five steps. An agent does not approve on its own authority. If no person is present for step 3, stop and say so: do not run the walk with `PLOT_UNATTENDED=1` and call it the measured path, because the path's acceptance is a person approving.

**The test repository is private and disposable.** Creating a GitHub repository is outward-facing. Create it private, under the account the person names, with a name that marks it a measurement (for example `plot-path-measurement-2026-12-21`). If no account is named and no person is present to name one, stop and report: do not guess an owner. Leave deleting the repository to the person; record its URL in the header.

**Record what happened, not what the skills say should happen.** The skills describe the intended behaviour, and the record's value is the difference. Copy command output into the record verbatim, trimmed only for length, with each trim marked.

**Rules carried over unchanged.** Absent is not false: a step that printed nothing is `no output`, not `passed`. Read exit codes, not whether stdout was empty. The total time is the sum read from timestamps you took, not an estimate: take `date +%s` before and after each step and record both numbers.

### Done when

The plan's slice says: the record names the Plot version, the host, the Node version and the total time; one table row per step; one entry per stop; an issue per uncovered stop. Tests: none (a record). Assertions a naive walk would pass without:

- **Every one of the five steps has a row,** including a step that never ran. A walk that ends at step 2 and records two rows reads as a complete record of a shorter path. A step not reached gets a row that says `not reached` and names the stop that ended the walk.
- **The version comes from the installed plugin.** The checkout's `package.json` names the development version, which can differ from what an adopter installs. A header that reads the checkout measures the wrong thing.
- **The branch-protection line is present, with the setting named.** The plan requires the answer, and an answer of `no stop` is only worth something when the repository had protection to stop it.
- **Each `uncovered` stop links its issue number,** so the plan's later slices can be amended from the record without a second search.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. It adds no changeset: the plan's one changeset (`'plot': minor`) belongs to `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Do not run `gh pr create`, and do not edit the plan by hand. Push the first real commit as soon as it exists; `--draft` while the walk is still running.

### Scope guard

This branch owns exactly `docs/internal/path-measurements/2026-12-21.md`, plus the issues it files. The directory `docs/internal/` does not exist on `main` yet: `docs/the-docs-index-serves-readers` creates it later and moves the loose internal files into it. This slice creates only the `path-measurements/` subdirectory, so that slice finds it there and leaves it in place. Touch no file under `skills/`, `packages/`, `test/` or `scripts/`.

Later slices in this plan, in heading order: `bug/the-stack-rule-names-the-node-floor`, `bug/the-board-shows-an-unpushed-plan`, `docs/the-approve-skill-says-it-readies-a-draft`, `feature/plot-init-offers-the-board`, `bug/plot-init-writes-the-agent-commands`, `infra/the-30-minute-path-is-tested`, `docs/the-readme-leads-with-the-path`, `docs/the-docs-index-serves-readers`, `docs/the-30-minute-path-is-measured-again`, then the tickets off the path. None of them has a branch yet; none holds a file this slice writes.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
