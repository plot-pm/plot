## Implementation brief — plot-undeliver-reads-the-config (slice: Index and reads)

- **Plan (canonical):** `docs/plans/2026-12-05-plot-undeliver-reads-the-config.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/plot-undeliver-reads-the-index-config` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR
- **Issue:** #2796

This slice is first in heading order. `bug/an-undelivery-writes-what-it-reports` (domain, `plan-record-edit.ts`) and `bug/the-deliver-scan-test-sees-the-scan-run` (one test file) wait on it only by heading order and touch none of its files.

### What to build

`skills/plot/scripts/plot-undeliver.sh` has three defects, all in the script. Each one lets an undelivery succeed on a plan it did not check:

1. **Fixed index paths (`:130-132`).** The script runs `mkdir -p "$plan_dir/active"`, links `../<file>` there and removes `$plan_dir/delivered/$slug.md`. `Active index` and `Delivered index` are their own config keys. A repository that sets either key elsewhere keeps its delivered entry and gains a stray `docs/plans/active/` directory.
2. **A failed branch read passes (`:86`).** The loop is `for b in $(bash plot-plan-meta.sh … | jq … | sort -u)`. A failure inside the substitution is invisible to `set -e`, the loop runs zero times, `n=0` reaches the domain, and the domain decides Approved. That is the case `refs-unknown` exists to refuse.
3. **`--why` is not checked (`:110`).** The header line is `on\twhy\tslug\tn`. A newline in `--why` moves the rest of the reason, the readings and the plan into the bundle's `content`, and the script writes that text into the plan file.

The change:

- Read `Active index` and `Delivered index` with `plot-config.sh get`, defaults `docs/plans/active/` and `docs/plans/delivered/` (the form `plot-dispatch.sh:2476` and `plot-sprint-release.sh:27` use). Compute the link target relative to the active index directory. Resolve a relative key against `repo_root`, as `plan_dir` already is.
- Capture the branch list into a variable first, with its exit status checked. On failure print the cause, exit 1 and write nothing.
- Refuse a `--why` holding `\n` or `\t` before any read. Name the character in the message.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Fix the script, not the domain.** The bundle already refuses `refs-unknown`. The defect is that the script hands it a false `n=0`. Do not add a "zero branches" rule to the domain: a plan that names no branches is legitimate and decides Approved.
- **Refuse on a failed read, do not decide on an empty one.** Absent is not false: an empty result from a failed read is not "the plan names no branches" (measured 2026-08-27: an empty result read as *no PRs* refused four fully-merged plans). Read the exit code, not the emptiness.
- **Today's paths stay the defaults.** A repository that sets neither key must behave as before: link at `<plan dir>/active/<slug>.md`, `../<file>` target, delivered entry removed.
- **macOS has bash 3.2 and BSD tools.** `scripts/check-bash32-syntax.sh` gates the syntax. `realpath --relative-to` is not portable there. Compute the relative path with a method that runs on both, such as `node -e` (`docs/shell-and-domain.md`: 34 ms, and this script runs once per operator command), or build it from the two directory depths.
- **The reason check lives in the shell.** It guards the bundle's own wire format, so it runs before any read and before the bundle starts. A domain rule cannot see a field the wire has already split.
- **Out of scope:** `reverseDelivery` (slice 2), the deliver scan test (slice 3), and #2796's LOW findings (the header comment, `requestFrom`'s unchecked reading values, the `gh` stub's `--state closed` filter, the `plan-undeliver.ts` usage example).

### Done when

The plan's `## Done when` list and the slice's `tests:` comment are the specification. The test file is `test/reconcile/undeliver-reads-slices.test.mjs`, which has a `sandbox` helper (throwaway repo, local bare origin, `gh` stub). Three cases fail before the fix and exist because a naive implementation passes without them:

- **A repo whose Plot Config sets `Active index` to `docs/index/active/` and `Delivered index` to `docs/index/done/`** gets its link in `docs/index/active/` with a target that resolves to the plan, its `docs/index/done/<slug>.md` entry removed, and **no `docs/plans/active/` directory**. Catches a script that reads the keys for one of the two paths, or one that still creates the old directory.
- **A `plot-plan-meta.sh` stub that exits 1** makes the script exit 1 with the plan file byte-identical, no receipt and the index untouched. Catches a failed substitution read as zero branches. Put the stub where the script looks (`$script_dir`), or the test exercises nothing.
- **`--why "a\nb"` and a `--why` with a tab** each exit 1 with the plan unchanged. Catches a check that covers only one character.

Keep a case for the unchanged default: no config keys, link in `docs/plans/active/`. Existing cases in the file keep passing.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh pr` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-undeliver.sh` and adds lines (two config reads, a relative path, a status check, a `--why` check), so remove as many shell commands elsewhere in the same change: the header comment's prose does not count, as the gate counts commands. The gate stores no number and has no override. Joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. Where the payment is not found in this script, ask the domain through a bundle instead.

Add a changeset: description first, `bumps:` block last, `plan:` line inside the block, `'plot': patch` and `skills: plot: patch`. Update the `plot-undeliver.sh` row in `skills/plot/scripts/README.md` if its text names the fixed paths. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot/scripts/plot-undeliver.sh`, `test/reconcile/undeliver-reads-slices.test.mjs`, the README row and the changeset.

In flight on other branches of this plan: `bug/an-undelivery-writes-what-it-reports` owns `packages/domain/src/rules/plan-record-edit.ts` and its domain tests; `bug/the-deliver-scan-test-sees-the-scan-run` owns `test/reconcile/deliver-two-format-scan.test.mjs`. Do not touch them. Verified at dispatch: neither branch has a ref on `origin` yet.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
