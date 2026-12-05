## Implementation brief — the-shell-runs-on-an-adopter-machine (slice: Bash 3.2 gate)

- **Plan (canonical):** docs/plans/2026-12-05-the-shell-runs-on-an-adopter-machine.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-bash32-gate-reads-past-a-hash` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`)

This slice sits second under the plan and touches different files from `bug/the-ticket-probe-runs-on-mawk` (PR #3924, `plot-detect-repo.sh`). Neither waits on the other.

### What to build

`scripts/check-bash32-syntax.sh` passes lines it must refuse. `[ $# -gt 0 ] && mapfile -t a < f` passes today because the comment strip at `:141`, `sed -E 's/(^|[^\\])#.*$/\1/'`, cuts the line at the `#` of `$#` and never sees `mapfile`. The same strip cuts at `${#arr[@]}`, `${x#pre}` and a quoted `'#'`. Three fixes, all inside the gate (issue #2681):

1. **Comment start.** A `#` starts a comment only at line start or after whitespace: `(^|[[:space:]])#.*$`. Keep the full-line-comment `case` above it as is.
2. **Path filters.** `:81` (the `file_count` pipeline) and `:158` (the `grep -rEn` pipeline) run `grep -v '/scripts/board/'` and `grep -vE '(^|/)(test|tests|__tests__)/'` over the whole `file:line:body` text, so a code line that mentions `$ROOT/scripts/board/x` is dropped. Apply the filters to the file name only (`${hit%%:*}`). In the `grep -rEn` loop, move the exclusion into the `while` body before the comment strip, or filter the file list before grepping.
3. **Associative arrays.** `:110` matches `declare[[:space:]]+-A`. Match `local`, `typeset` and `declare` with any flag group holding `A`: `(declare|local|typeset)[[:space:]]+-[a-zA-Z]*A`. Keep the label `declare -A`.

### Decisions the plan settles — do not re-derive them

**`(^|[[:space:]])#`, not a shell tokenizer.** The false negatives come from `#` inside a parameter expansion, and in bash a `#` that starts a comment always follows whitespace or begins the line. A real tokenizer is out of scope: measured, the shipped tree holds no real bash-4 construct today, so the gate needs fewer false negatives and not a parser. The remaining spellings stay on the issues: `|&` and `@Q` variants, `${x^}`, grep errors read as clean, the marker that satisfies its own guard, stale comments, test-file problems. Do not fix them here.

**Filter on the file name, not on the hit.** Filtering the whole `file:line:body` text is the defect, so a fixture line mentioning `$ROOT/scripts/board/x` must be refused. A file under `skills/plot/scripts/board/` stays excluded: that is bundler output.

**Rules carried over unchanged:**
- The gate excludes its own file (`SELF`). Its pattern table spells every construct, so keep that exclusion.
- A deliberate use still needs both the `plot-bash32: deliberate —` marker and a `BASH_VERSINFO` mention within five lines above. Do not weaken it.
- An absent tree stays a gate failure (exit 2), and the shipped tree must still read clean. Run the gate on the repo after the change: a newly visible line in the shipped tree is a finding to report, not a pattern to loosen.
- Do not stray into `${x^}` or `|&` extensions: scope guard below.

### Done when

The plan's `## Slices` entry for this branch is the specification. Cases in `test/reconcile/bash32-gate.test.mjs` that must fail before the fix, each caught by a fixture through the existing `treeWith` and `run` helpers:
- `[ $# -gt 0 ] && mapfile -t a < f` is refused. It catches the cut at `$#`.
- `n=${#a[@]}; declare -A m` is refused. It catches the cut at `${#…}` hiding a later construct.
- `local -A m` is refused, and also a `typeset -A` and a `declare -gA` fixture. They catch the narrow `declare -A` pattern.
- A fixture line mentioning `$ROOT/scripts/board/x` together with `mapfile` is refused. It catches the filter over the whole hit.
- A trailing real comment (`x=1 # mapfile`) and a full-line comment stay clean, and so does `${x#pre}` with no construct. They catch an over-correction.
- The existing cases still pass, including the `plot-fleetctl.sh:1144` false positive and the real defect commit, and the shipped tree reads clean.

Write each new test as an arrow function if it needs a helper; the repo's rule follows the diff.

Plus: add a changeset under `.changeset/` for package `plot` (description first, `bumps:` block last; run `./scripts/check-changeset-packages.sh`). Do not commit generated board bundles. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite, and not `test:e2e`.

Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `scripts/check-bash32-syntax.sh`, which sits outside `skills/`, so measure with the gate and do not assume. If a line count grows under `skills/`, pay for it in the same change by removing shell elsewhere or writing the rule in the domain. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `scripts/check-bash32-syntax.sh`, `test/reconcile/bash32-gate.test.mjs` and one changeset. The sibling slice `bug/the-ticket-probe-runs-on-mawk` (PR #3924) owns `skills/plot/scripts/plot-detect-repo.sh` and `test/reconcile/init.test.mjs`, so a collision is not expected. If you find something the plan did not anticipate, report it rather than improvising outside scope.
