## Implementation brief — plot-undeliver-reads-the-config (slice: Scan test)

- **Plan (canonical):** docs/plans/2026-12-05-plot-undeliver-reads-the-config.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-deliver-scan-test-sees-the-scan-run` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — per repo convention

The three slices touch different files and do not wait on each other. This slice changes one test file and no shipped code.

### What to build

`test/reconcile/deliver-two-format-scan.test.mjs` runs the real `plot-deliver.sh` and then the real `plot-reconcile-scan.sh`. Its helper `deliverThenScan` catches a failed scan and keeps its output (`scanOut = \`${e.stdout}${e.stderr}\``) but drops the exit code. The three two-format tests then assert only `assert.doesNotMatch(r.scanOut, /disagrees with phase/)`. A scan that dies before it prints anything contains no such text, so all three tests pass against a dead scan (#2527, remaining MEDIUM).

Change the helper to return the scan's exit code (`scanCode`, `0` when `execFileSync` returns, `e.status ?? 1` in the catch). In each of the three tests, assert `r.scanCode === 0` with the scan output as the message, and assert `assert.match(r.scanOut, /summary:.*\battention=0\b/)`. Keep the existing `doesNotMatch(/disagrees with phase/)` assertions, which name the original defect (#2439).

`test/reconcile/undeliver-two-format-scan.test.mjs` already asserts exactly this pair (`assert.equal(r.s.code, 0, …)` and `assert.match(r.s.out, /summary:.*\battention=0\b/)`). Copy its assertions and message style; do not invent a new form.

### Settled decisions — do not re-derive

- **Assert the summary line, not only the exit code.** An exit code of 0 says the scan finished; `attention=0` says it found no disagreement. A scan that exits 0 early with no summary passes the exit-code assertion alone, so both are needed.
- **No change to the scan or to `plot-deliver.sh`.** Measured on `0625e302d` by running the three fixtures with the scan's output printed: each prints `summary: drift=0 … attention=0 …` (plus `unreleased_delivered=1`, which is expected for a just-delivered plan). Main's scan already passes the stronger assertions; the test is what was weak.
- **The fourth test (`front matter already Delivered`) does not call the scan.** Leave it unchanged.
- **Do not add `--offline`.** The undeliver test passes it; the deliver test does not, and the scan reports `pr_source=degraded` on the local bare remote with no host. That is today's behaviour and the plan does not change it. If you find the un-flagged scan makes a host call that can hang or flake, report it rather than changing the call.
- **Invariants carried over:** read the exit status, not whether the output is empty. A function you write or rewrite is an arrow function (`deliverThenScan` is already one; keep the new code in that style). Remove temp paths by the exact name `mkdtempSync` returned (the file's `made` list already does).

### Done when

The plan's slice criterion is the specification: the three deliver tests fail when `plot-reconcile-scan.sh` is replaced by a script that exits 1, and pass on main's scan.

Prove the first half rather than assume it: temporarily point `scan` at a script containing `exit 1` (or `echo dead >&2; exit 1`), run the file, and confirm the three tests fail with the scan's output in the message. Also try a stub that exits 0 and prints nothing and confirm the `attention=0` assertion fails. Revert the stub before you commit; a diff that touches only the test file is the correct result.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play. Add a changeset only if `plot-local-checks.mjs` asks for one; a test-only change carries no skill bump.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit message: `plot-deliver: assert the two-format scan ran`.

### Scope guard

This branch owns `test/reconcile/deliver-two-format-scan.test.mjs` and nothing else.

In flight on the same plan and not to be touched here: `bug/plot-undeliver-reads-the-index-config` (#3919: `plot-undeliver.sh`, `test/reconcile/undeliver-reads-slices.test.mjs`) and `bug/an-undelivery-writes-what-it-reports` (#3926: `packages/domain/src/rules/plan-record-edit.ts` and its tests). Neither names the deliver test.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
