## Implementation brief — the-review-nits-of-october-are-fixed (slice: Skills and docs)

- **Plan (canonical):** docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4111 merged
- **Branch:** `docs/the-review-nits-of-october-are-fixed-prose` (base: `main`)
- **Ends as:** one PR to `main`. The PR body ticks the bullets under `Findings > Skills and docs (slice 3)`. It says `Fixes #…` for no ticket unless the plan's Notes name this slice as the last to merge for it: #1643, #1593 and #1835 are partly covered (umbrella members), so the PR names them without `Fixes`; #2801, #2652 and #2650 are partly covered too. The last slice to merge for a ticket carries its `Fixes` line.
- **Review of the code:** per repo convention (`Review: pr`)

The board slice (`-board`, PR #4125) and the contracts slice (`-contracts`, PR #4138) run in parallel with this one and share no file with it. The domain slice runs last and waits on PR #4097.

### What to build

Fifteen prose findings, no code. Line numbers were read at `759755410`; every finding was re-read on `origin/main` at that commit and still holds. Find each edit point by the quoted text. The one finding larger than a wording fix is `plot-reject`: its SKILL.md promises output that no step produces.

**`/plot-reject` gets its merged PR numbers from `pr-merge-dest` (#2801, four bullets).** Step 3 prints only `found`, `none` or `unaskable` per branch. Yet the annotation template (`:125-129`, `merged: #54 #55`), the summary (`:167`, `Branches built: M/N (list merged PRs: #54, #55)`) and the JSON (`:190`, `prs_merged: [{"number": 54}, …}]`) all show numbers that no step reads. Add the source: `plot-host.sh pr-merge-dest <branch>` prints one `number<TAB>base<TAB>sha<TAB>mergedAt` line per merged PR, so one branch can give several numbers.

- **Exit 3 is `unaskable`.** Write `merged: unaskable` in the annotation, `merged PRs: unaskable` in the summary line for that branch, and name the branch in `"prs_merged_unaskable": ["<branch>", …]` in the JSON (an empty array where none did). An empty `merged:` means only that the host answered and no PR merged. `prs_merged` keeps the numbers of the answered branches and is never `null`.
- **Found but no line.** Where step 3 read `found` and `pr-merge-dest` prints no line (the GitHub arm keeps only PRs with a `mergeCommit`), write no number for that branch and name it as `unnumbered: <branch>` beside `merged:`.
- **The Model Guidance table (`:36-40`) stays.** The new lookup is a script call at the Small tier. Do not add a row.
- **State both facts at `:132-135`.** The text says "The plan file carries `State: Rejected`" and that `plot-sprint-release.sh` scores the item `withdrawn`. After `plot-undeliver.sh` the plan reads `Approved` and sits in `active/`, so `plan_delivery` (`plot-sprint-release.sh:132-144`, case at `:142`) answers `false` and the unticked item scores `open`. `withdrawn` is for a plan that reads `rejected` or `superseded`. Say what the skill's own path produces and that the scoring follows the plan's state.

**Eleven wording fixes:**

- `plot-implement/SKILL.md` (~`:294`, #2652): "write no second commit for this slug" — the check is per branch, so say "for this branch".
- `challenge-the-plan/SKILL.md` (~`:537`, #2650): "Commit locally as this skill always has" under the attached arm; state that arm's own steps instead of an appeal to habit.
- `challenge-the-plan/SKILL.md` (~`:582` and `:612`, #2650): `$PLAN_FILE` is set by no step (`grep -n 'PLAN_FILE=' skills/challenge-the-plan/SKILL.md` finds nothing). Set it in the step that names the plan, once, and keep both uses.
- `docs/review-status-rollout.md` (~`:17`, #1835): delete the "ladder bookkeeping micro-PR" table row. No writer sets `bookkeeping: <rung>` (`grep 'bookkeeping: ' packages/` finds nothing). The two later mentions of "bookkeeping" (`:157`, `:168`) describe the Merger App pushing commits and stay.
- `skills/plot-board/README.md` (~`:150`, #1593): `plot-registryd` → `plot-fleetd`.
- `skills/plot/SKILL.md` (~`:220`, `:417`, `:422`, #1643): "Phase field" → "`State:` field". `:422` is inside a comment line of a code block; change that too.
- `skills/plot/MANIFESTO.md` (~`:104`, #1643): the activity table's last column "Plot phase" holds plan states; name it "Plan state".
- `skills/plot/MANIFESTO.md` (~`:118`, #1643): "A fifth artifact" under "Five phases, five artifacts", for the session log → "A further artifact".
- `skills/plot/intro-to-using-plot.md` (~`:9`, #1643): "four activities" above a five-row table; count the rows and write the number.
- `docs/board-entity-properties.md` (~`:38` and `:154`, #1643): `Discovery` is not a plan's `phase`. Write a declared phase name (default Design, Development, Testing, Released) with the source `State:` + `Workflow phases`. Leave `:171` (`DONE admitted a Discovery plan`) alone unless it contradicts the corrected table; if it does, report it rather than widen the slice.

A corrected line states what the text means now. It carries no history, no line numbers of other files and no plan names (`[decision-comments-state-behaviour]`).

### Settled decisions — do not re-derive

- **`pr-merge-dest`, not `plot-pr-merged.sh`, is the source of the numbers.** `plot-pr-merged.sh` answers a yes/no on `mergedAt` and carries no number. `pr-merge-dest` exists (`plot-host.sh:109`, dispatch at `:4079`) and its exit 3 is the code the whole `pr-merged` family uses for "the host cannot answer" (`:1120`). Do not invent a new lookup, and do not read ancestry: squash-merge rewrites the commits, and git disagreed with the host on ten of ten branches measured 2026-09-04 (`CLAUDE.md`, *One Answer To "Did This Land"*).
- **Keep `unaskable` apart from `none`.** The skill already says so at `:84`. The new text must keep the three answers distinct: a number, an empty list (the host said none merged), and `unaskable` (the host could not say). An empty list that stands for a failed lookup is the defect measured in `CLAUDE.md` (*empty result read as no PRs refused four fully-merged plans*).
- **No tests beyond what exists.** The plan's slice says so: `scripts/check-skill-script-paths.sh` and the skill-parse test cover the prose, and `plot-reject` names `pr-merge-dest`, which exists. Do not add a test that greps the prose.
- **No script changes.** A script edit here would add shell, and `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice writes none.
- **Model Guidance tables.** `CLAUDE.md` says a changed step updates its table. `plot-reject`'s step 3 gains a script call at the Small tier; the table already covers that tier for step 3, so leave it unchanged.
- **Rules carried over:** absent is not false; read exit codes, not emptiness.

### Done when

The plan's `Findings > Skills and docs (slice 3)` bullets are the specification. Then the checks a naive pass skips:

- In `plot-reject/SKILL.md`, every place that shows a PR number (annotation, step 7 summary, JSON) names `pr-merge-dest` as its source and shows the `unaskable` form. Grep the file for `#54` and `"number"`: no example shows a number the steps cannot produce.
- `grep -n 'Phase field' skills/plot/SKILL.md` finds nothing; `grep -n 'registryd' skills/plot-board/README.md` finds nothing; `grep -n 'PLAN_FILE=' skills/challenge-the-plan/SKILL.md` finds the assignment before its first use.
- `docs/review-status-rollout.md` has no row naming a "ladder bookkeeping micro-PR".
- `intro-to-using-plot.md` names the number of rows its table holds.

Plus the repo gates. The changeset is `plot`, patch, with `plot-reject`, `plot-implement`, `challenge-the-plan` and `plot` at patch in the `bumps:` block (`[decision-changesets]`). `skills/plot-board/README.md` is developer documentation and bumps nothing. Write the description first and the `bumps:` block last (a description under 20 characters or a `bumps:` block first is refused by `scripts/check-changeset-packages.sh`), and name the plan on a `plan:` line in the same trailing comment block. Every skill you edit keeps its `metadata.version` untouched: do not edit versions by hand. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Where `AGENTS.md` mirrors a changed `CLAUDE.md` (this slice changes none), run `./scripts/check-agents-md.sh --write`.

### Scope guard

This branch owns: `skills/plot-reject/SKILL.md`, `skills/plot-implement/SKILL.md`, `skills/challenge-the-plan/SKILL.md`, `skills/plot/SKILL.md`, `skills/plot/MANIFESTO.md`, `skills/plot/intro-to-using-plot.md`, `skills/plot-board/README.md`, `docs/review-status-rollout.md`, `docs/board-entity-properties.md`, and one changeset.

Other branches in flight on this plan: `-board` (PR #4125; `packages/board`), `-contracts` (PR #4138; `plot-plan-meta.sh`, `plot-config.sh`, `plot-host.sh`, `plot-boardctl.sh`, `ci.yml` and four test files; no file shared), `-domain` (`packages/domain`; waits on PR #4097). Verified at dispatch: no commit on `origin/main` since `759755410` touches any file this slice owns.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
