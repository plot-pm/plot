## Implementation brief — one-person-one-agent-path (slice: Second measurement)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main` (read at `f8b897d3d8711120549a41e3148d989eb061543f`)
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-30-minute-path-is-measured-again` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention: the Review app (`plot/review`) reads the PR. The PR adds one record file and no code.

Every slice above this one in heading order has merged (#4341 to #4375), so nothing waits on a slice above it. Only `feature/plot-init-asks-who-owns-sprints` comes after it, and it is off the path. This slice is the plan's acceptance: the plan delivers when its record shows every step passing in 30 minutes or less.

### What to build

One file, `docs/internal/path-measurements/<date of the walk>.md`: the second measured walk of the five-step path, in a fresh GitHub test repository, following only the README. The first walk (`docs/internal/path-measurements/2026-12-21.md`) took 7m21s and 8m3s and found three stops (#4351, #4352, #4359) and five findings (#4353 to #4357). All eight are fixed on `main`. This walk shows whether the README now describes a path that runs, and whether the fixes hold outside their own tests.

The five steps are `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board showing the plan in Development. The clock starts at `/plot-init`, with the prerequisites installed (git, `gh` signed in, Node 22.18 or newer, Claude Code, the plugin). A person approves.

The record uses the shape of `2026-12-21.md`: a setup table, one steps table per run, a total time, the plan-PR merge line, a stops section and a findings section. Give the file its own date. Do not edit `2026-12-21.md`.

### Settled decisions — do not re-derive them

**Follow only the README.** Open `README.md` on `main` and run its prerequisites and its five steps in order, with the commands as written. Do not read the skills, the plan or the first record during the walk. A step that needs knowledge the README does not give is a stop, whatever the skill says. The first record is compared against after the walk, never during it.

**The README's "When it differs" text is under test too.** The README still lists stops that the fixes removed (#4351 as a port that init does not try a free one, #4352 as the fleet question, #4359 as the missing slice heading). Where the walk does not meet a described stop, record `not met` and file nothing. Where the README describes behaviour that no longer happens, or omits behaviour that does, record it as a stop and name `docs/the-readme-leads-with-the-path` in the entry. Do not edit the README inside the walk.

**The measured route is `in-session`, same branch.** jwloka decided on 2026-12-21 that the measured path is the route `/plot-idea` recommends for a one-slice plan (review `in-session`, implementation on the `same branch`, no plan PR). Take the recommendation at step 2. The plan-PR route is the second documented route and is not this slice's acceptance. If the walk takes it by accident, record that as a stop in the README's wording.

**The Plot version under test is a decision, and 3.1.0 cannot answer it.** The first walk measured `main` through `claude --plugin-dir <checkout>`, because the fixes sat in no release (jwloka, 2026-12-21). That holds again: the installed 3.1.0 lacks every fix this plan made, so a walk on 3.1.0 re-finds the first walk's stops. Load `main` with `--plugin-dir` at the commit the PR's base names, and record the commit, the declared plugin version and the installed one, as in the first record. Read the versions from the plugin directory and the installed plugin, never from a development checkout's `package.json`. The README says to install with `/plugin install plot@plot-marketplace`, which gives 3.1.0 until 3.2.0 ships. Record that mismatch as a finding, with a reference to the release plan. Do not file it as a stop.

**Turn the installed plugins off for the test project,** with the same `.claude/settings.local.json` the first record gives verbatim. Then check that #4355 and #4357 hold: `/plot-board --start` starts the board beside the session's plugin, and the board loads no extension the project turned off. A board that still serves the installed 3.1.0 is a stop.

**A stop is recorded, not fixed.** Where a stop blocks the next step, apply the smallest workaround by hand, name it, and continue. Where none exists, record the stop and mark the later steps `not reached`. A fix made inside the walk has no fails-first test and hides the stop from the record. File one GitHub issue per stop and per finding that no slice of the plan covers, and add the issue to a new slice of the plan (the plan's step 3). Do not edit the plan by hand: add the slice through the plan's own route, and tell the person which command you used.

**Approval is a person's step.** An agent does not approve on its own authority. With no person present for step 3, stop and say so. Do not run the walk under `PLOT_UNATTENDED=1` and call it the measured path.

**The test repository is private and disposable.** Create it private under the account the person names, with a name that marks it a measurement (`plot-path-measurement-<date>`). With no account named and nobody to name one, stop and report; do not guess an owner. Leave deletion to the person and record its URL in the header. First walk, second run: a ruleset needs a public repository on the organisation's plan, so measure the protected case on a public one, and say so in the header. This slice's acceptance needs the protected case once, because the README makes claims about it (the adoption PR, the state-sync PR at delivery). Make the repository public only with the person's yes.

**The clock is read from timestamps.** Take `date +%s` before and after each step and record both numbers. The total is their sum, never an estimate. Copy command output into the record verbatim, trimmed only for length, with each trim marked. A step that printed nothing is `no output`, not `passed`. Read exit codes, not the emptiness of stdout.

**The 30 minutes exclude the prerequisites and nothing else.** The first walk took 7 to 8 minutes. A walk that takes 25 minutes passes the plan's bar and is still a finding: say which step took the time.

### Done when

The plan's slice says: the slice is done when the record shows every step passing and a total time of 30 minutes or less; a stop found instead becomes an issue and a slice of this plan before delivery. Tests: none (a record). Assertions a naive walk would pass without:

- **Every one of the five steps has a row,** `not reached` included, with the stop that ended the walk. A walk that ends at step 3 and records three rows reads as a complete record of a shorter path.
- **The walk follows the README as it stands on the base commit.** Record that commit. A README edited during the walk measures a README that no one reads.
- **The header names the Plot commit under test, the declared and installed versions, the host, the Node version and the total time.** The plan's test line asks for exactly these.
- **The protected-repository line is present, with the setting named,** and says which pull requests the route took (adoption, implementation, state sync). An answer of `no stop` is worth something only where the repository had a ruleset that could stop it.
- **Each stop and finding links its issue number or names the slice that covers it,** so the plan can be amended from the record without a second search.
- **A passing record is the plan's delivery condition.** If any step fails or the total exceeds 30 minutes, the PR states that the slice is not done, and a new slice exists before the PR merges. Do not mark the slice done on a record that shows a stop.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. It adds no changeset: the plan's one changeset (`'plot': minor`) shipped with `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Do not run `gh pr create`, and do not edit the plan by hand. Push the first real commit as soon as it exists; `--draft` while the walk is still running.

### Scope guard

This branch owns exactly one new file under `docs/internal/path-measurements/`, plus the issues it files. Touch no file under `skills/`, `packages/`, `test/` or `scripts/`, and not `README.md`: a README fix is a slice of its own, found by this record. No other branch holds a file this slice writes. `feature/plot-init-asks-who-owns-sprints` has no branch yet and touches `skills/plot-init`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
