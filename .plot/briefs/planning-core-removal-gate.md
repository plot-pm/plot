## Implementation brief — public-plot-narrows-to-planning (slice: Removal gate)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/planning-core-removal-gate` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is the second slice of eleven. It follows `feature/board-loads-a-tab-extension` (#4264, merged 2026-12-16) by heading order and waits on nothing else. Every later slice uses this gate: the four seam slices may only make its counts fall, and each removal slice flips one group from `present` to `removed`. It deletes nothing and cuts no import.

### What to build

Public Plot is removing the parts that run work autonomously (`[decision-move-set]`, 942 source files on `0d43a2b00`), and nothing today stops a kept file from importing one of them in the meantime, or a new file from joining the set. Measured 2026-12-15 by deleting the move set in a throwaway worktree: 88 kept domain files, 70 kept board files and 8 node-ts files fail typecheck, 6 kept shell scripts load a removed script, and `ci.yml` names `packages/fleet` or `@plot-pm/fleet` on 20 lines. Those are the numbers the gate starts from and must drive to zero. Build the gate that holds them, per `[decision-removal-gate]`:

1. **`scripts/planning-core-removals.txt`** — the manifest. One line per move-set group (`runtime`, `board`, `domain`, `tests`), each with its globs, its kept exceptions and its state, `present` or `removed`. Generate it from the plan's `### Move set` table and its "Kept although a glob above matches it" list (45 files); read the table in the plan, because the rules row is long and this brief does not repeat it. Every group reads `present` in this slice.
2. **`scripts/check-planning-core.sh`** — the check. It fails where:
   - **(1)** a file outside the set imports, sources or spawns a path in the set, counted per directory — `packages/domain/src` (outside `adapters/`), `packages/domain/src/adapters`, `packages/board/src`, `skills/plot/scripts`, `.github/workflows` — against the merge base, allowed only to fall. The later slices name these counts separately (domain seam: "`packages/domain/src` without `adapters/`"; host slice: "`packages/domain/src/adapters` and `skills/plot/scripts`").
   - **(2)** the number of tracked files in the set grows against the merge base.
   - **(3)** for a group marked `removed`, a public `SKILL.md`, `README.md`, `CLAUDE.md`, `AGENTS.md` or `hooks/hooks.json` names one of its skills, scripts or bundles.
   - **(4)** for a group marked `removed`, `packages/board/dist/bundle-inputs.json` lists one of its sources for a shipped bundle. A missing map prints one line naming the skip and passes this rule; CI runs the check after the `gates` job's "Build the board bundles" step, so the map exists there.
3. **Wiring.** Add a `Local checks` entry (`** = ./scripts/check-planning-core.sh`, in the `## Plot Config` list of `CLAUDE.md`, then `./scripts/check-agents-md.sh --write` so `AGENTS.md` matches) and a step in the `gates` job of `.github/workflows/ci.yml` after "Build the board bundles". It runs on `pull_request` against the merge base with `origin/<base>`, and on `push` to `main` it reports and does not refuse, as `check-shell-lines.sh` does (`push <before>`); copy that script's header and mode structure, not its counting.

### Decisions the plan settles — do not re-derive them

**The gate stores no number.** A ratchet "against the merge base" reads the before-count from git, as `scripts/check-shell-lines.sh` does. Rejected: a baseline file of counts. `check-shell-lines.sh` states why in its header: a stored number drifts, makes two PRs that each shrink the set conflict on one line, and invites a switch that turns it off. There is no override, no allowance literal and no environment variable.

**An import is resolved to a path, then matched against the globs — never grepped by stem.** The globs match file stems in a named directory, and several stems are generic: `queue`, `cadence`, `concurrency`, `channel`, `reaction`, `acting`. A grep for the stem flags kept files that merely contain the word. Resolve each relative specifier (`./queue.js`, `../rules/queue.js`) and each `source`/`.`/`node …mjs` target in shell to a repo path, then test that path against the group's globs minus its kept list. A bare `@plot-pm/fleet` specifier is the path `packages/fleet/**`. The kept list wins over a glob: `rules/merge-*` matches `rules/merge-subject.ts`, which is kept.

**An importer inside the set is not counted.** A set file importing another set file leaves with it. A file on the kept list is a kept file and is counted as an importer. The test list names this: "a kept-list file is not counted" means it is not counted as a set path, not that it escapes rule (1).

**The count in the manifest is checked against the plan's table, never against the tree.** The table is measured on `0d43a2b00` and `main` has moved; rule (2) is what compares the tree to the merge base. "A manifest whose count differs from the table's is refused" means each group line carries the number of files its globs matched on the measured commit, and the gate compares that to the `Removed` column of the move-set table in the plan file. The table's six domain rows, five board rows and runtime rows sum to 942 source files, with tests counted per group as their source leaves. `infra/the-hook-splits-its-gates` adds three work-gate files to the set; that is a later edit of this manifest, and the format you choose here must let it add them without editing the plan's table. Choose, and say in the PR what you chose and why. Measure first: run each glob over `origin/main` today and name every row whose live count differs from the table, so the next slice does not discover it.

**A missing manifest fails the gate.** It does not pass. A gate that passes when its input is absent is the shape `check-shell-lines.sh` and this repository's other gates refuse; it is in the test list.

**A new file inside a set glob is growth and is refused**, even when no kept file imports it. This is rule (2), and it is what stops the set from refilling while the removal slices land.

**Rules (3) and (4) switch on per group and are tested with a `removed` fixture.** On this tree they do nothing, because no group is `removed`; the tests are the only proof they work. Rejected: leaving them for the removal slices to write — the plan puts the logic here and the removal slices only flip a state word. A `SKILL.md` naming `plot-dispatch` must pass while the runtime group reads `present` and be refused once it reads `removed`.

**Absent is not false.** A missing `packages/board/dist/bundle-inputs.json` is "rule (4) not asked", printed as one line, and it is not a pass of rule (4) in the summary a reader sees. Read exit codes, never the emptiness of output, when the check shells out to `git`.

### Done when

The plan's test list for this slice is the specification: `test/reconcile/check-planning-core.test.ts` over fixture repositories, failing first. Each assertion below exists because a naive gate passes without it:

- A kept file that gains an import of a set path is refused naming both, with separate counts for `packages/domain/src`, `packages/board/src` and `skills/plot/scripts`. Catches a gate that sums all directories into one number, which lets an import fall in one place while another grows.
- A kept file whose name merely contains a set stem (an import of `./queue-order.js` against the glob `queue`) is not refused. Catches the stem grep.
- A new file inside a set glob is refused as growth; a file on the kept list is not counted. Catches a gate that counts the kept list into the set.
- A `SKILL.md` naming `plot-dispatch` passes while its group reads `present` and is refused once it reads `removed`. Catches rule (3) that is always on or always off.
- A `bundle-inputs.json` listing a removed group's source for a shipped bundle is refused; a missing `bundle-inputs.json` prints the skip line and passes rule (4). Catches a gate that crashes on a clean checkout.
- A manifest whose count differs from the table's is refused; an unchanged tree passes; a missing manifest fails.
- A fixture where the count falls against the merge base passes, and one where an import moves from one counted directory to another is refused. Catches a ratchet that compares only the total.

Run the gate over the real tree and record in the PR body the five counts it prints today. Plus the repo's gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `board-server.mjs` and the other generated bundles are never committed in a PR (`scripts/check-no-bundle-diff.sh`): run `pnpm build:board` only to test rule (4) against a real map, then restore generated paths before pushing. This slice carries no changeset — the plan books one `'plot': major` changeset in `docs/docs-describe-the-planning-core`. Test helpers are arrow functions, temp directories come from `mkdtempSync` and are removed by the exact name it returned (the owned-run wrapper fails a run on a leaked entry), and a new `scripts/*.sh` must satisfy `scripts/check-bash32-syntax.sh`. The repository refuses an added `.js`, `.mjs` or `.cjs` file: if the check needs a parser, write it as a `.ts` file that Node runs by type stripping.

This slice adds no `.sh` file under `skills/`, so `scripts/check-shell-lines.sh` has nothing to count. If a change does touch one, growth is paid for in the same change; the gate counts commands, not lines.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan — never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`; this PR's title is the slice heading.

### Scope guard

This branch owns: `scripts/check-planning-core.sh`, `scripts/planning-core-removals.txt`, `test/reconcile/check-planning-core.test.ts` and its fixtures, one step in the `gates` job of `.github/workflows/ci.yml`, and one entry in the `## Plot Config` `Local checks` list of `CLAUDE.md` with the regenerated `AGENTS.md`. It touches no file in the plan's move set, no import, no `packages/fleet` file, no `hooks/hooks.json`, and no group's state word — every group reads `present`.

`feature/board-loads-a-tab-extension` is merged (#4264) and shares no path with this branch. `infra/the-hook-splits-its-gates` is next in heading order and edits `planning-core-removals.txt` to add its three work-gate files; the format must allow that. No other slice of this plan is claimed at dispatch.

If you find something the plan did not anticipate — in particular, a glob the table states that no longer matches the count it names, or an import form (dynamic `import()`, `require`, a spawn built from a variable) the gate cannot resolve to a path — report it rather than improvising outside scope.
