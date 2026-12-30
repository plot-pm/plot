## Implementation brief — the-reconcile-scan-ends-in-minutes (slice: Open issue list)

- **Plan (canonical):** `docs/plans/2026-12-30-the-reconcile-scan-ends-in-minutes.md` on `main`
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4457 merged
- **Issue:** #4417
- **Branch:** `bug/open-issues-are-read-in-one-list` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the second of two slices. It starts after `bug/the-index-lookup-is-one-join` merges; build on `main` with that slice in it.

### What to build

Section 23 of `plot-reconcile-scan.sh` (`:2788`) asks `plot-host.sh issue-view` once per issue key: 638 distinct keys, about 0.6 s each, 383 s of the 2815 s sweep measured on 2026-12-30. Build two things:

1. **A plain closed read in `plot-host.sh issue-list`** (`[decision-plain-closed-list]`). Today `--state closed` needs `--since` (`:3992`) and the GitHub arm then adds `--search "closed:>=$since"` (`:4213`), which goes through GitHub search. Measured 2026-12-30: `issue-list --state closed --since 1970-01-01 --limit 5000` returned exactly 1000 rows (#1684 to #4444) in 12 s, exit 0, with no truncation line. A closed read with no `--since` that reaches the `gh` arm must run `gh issue list --state closed --limit <L>` with no `--search`. Measured the same day: that plain read returns all 1338 closed issues in 8 s.
2. **Two list reads in section 23** (`[decision-two-lists]`). Where section 23 asks the GitHub host, read the open list (`issue-list --state open --limit <L>`, `L` at least 500) and the closed list (`issue-list --state closed --limit <L>`, `L` at least 5000, no `--since`) once, then answer each key from presence alone. A key in the open list is open and reported. A key in the closed list is closed and gives no finding. Any other key goes to `issue-view` as today.

The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

**Presence alone answers.** A row is proof on its own. Do not test whether a list is complete: a list cut short only sends more keys to `issue-view`. No key reads as clean because a list did not hold it.

**Which callers read the lists.** The git host as the issue source (`oi_ask=git-host`), and `Tracker: github-issues` on a GitHub host, which reaches the same `gh` arm (`plot-host.sh:4178`). A Jira tracker reads no list and keeps today's per-key reads exactly (`[decision-jira-per-key]`): its open read is scoped by person or project (`:4039`), `PLOT_JIRA_JQL` replaces it whole (`:4073`), and an unpaged read over 100 rows exits 2 (`:4135`).

**The three outcomes stay apart.** Exit 4 from either list prints the no-tracker line once and asks no key. Another non-zero exit makes that list answer no key, and its keys go to `issue-view`. A failed `issue-view` marks that key alone as unchecked. Nothing reads as closed because a read failed.

**Corrections from the plan's third review (LOW, on `1fddaf1`), folded into this brief:**

- **F11, where the plain read is allowed.** The guard at `:3992` runs before `issue_source` (`:3999`) and before the Jira/GitHub split (`:4005`, `:4178`), so at that point the script does not yet know which arm will run. A GitHub git host with `Tracker: jira` has `be=github`. Do not relax the guard on `be` alone: a closed read with no `--since` would then reach the Jira arm and build `resolved >= ""` (`:4093`). Allow the missing `--since` only where the read reaches the `gh` arm (the git host, or `github-issues` on GitHub), and keep the refusal for every other issue source, a Jira tracker on a GitHub host included.
- **F10, board impact.** `plot-host.sh issue-list` is shared with the board's tracker adapters. Every existing caller passes `--since`, so no existing read changes and the board impact stays none. Say so in the PR body and the changeset, naming the `plot-host.sh` change.
- **F12, the estimate.** Measured 2026-12-30: the 11 open and 1338 closed issues together hold all 638 keys, so neither list misses a key and section 23 makes no `issue-view` call on this repository. Expect section 23 at about 8–10 s.

**Rules carried over:** `plot-host.sh` is the one place that talks to `gh` (`scripts/check-host-cli-callers.sh`); the scan calls `plot-host.sh`, never `gh`. Bash 3.2. Read exit codes, not the emptiness of output. Absent is not false.

### Done when

The plan's `## Done when` list is the specification. The cases that exist because a naive implementation passes without them:

- **A key in the open list** gives the `still open` finding and makes no `issue-view` call; **a key in the closed list** gives no finding and no `issue-view` call. The stub host must record its calls so the test can assert both.
- **A key in neither list** makes one `issue-view` call, and where that call fails the key reads *not checked*. Catches a scan that reads absence as clean.
- **A list cut at `L` rows** still answers the keys it holds. **A list that exits non-zero other than 4** answers no key, and the findings equal today's.
- **Exit 4 from either list** prints the no-tracker line once and asks no key.
- **`Tracker: github-issues` on a GitHub host** reads the same two lists.
- **A Jira tracker** reads no list and makes one `issue-view` call per distinct key.
- **`plot-host.sh issue-list --state closed` with no `--since`** calls `gh issue list` with no `--search` where the read reaches the `gh` arm; **a Jira tracker on a GitHub host** still refuses it at `:3992` (F11); with `--since` the call is unchanged on every backend.
- The PR body states the measured row count and time of the plain closed read, the section 23 time and the total. The total must be under 300 s with `== 1.` under 60 s.

Test conventions: section 23 cases live with the existing ones in `test/reconcile/scan.test.ts`; `issue-list` cases in `test/reconcile/host.test.ts`. Every helper is an arrow function. Remove each temporary directory by the exact path `mkdtempSync` returned, never by a glob.

Plus the repo's gates: a changeset `.changeset/open-issues-are-read-in-one-list.md` with `'plot': patch`, the description first and a `plan: docs/plans/2026-12-30-the-reconcile-scan-ends-in-minutes.md` line in the trailing comment block. Update the `issue-list` usage comment in `plot-host.sh` (`:332`) to state the plain closed read. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds shell to `plot-reconcile-scan.sh` and `plot-host.sh`: pay the growth in the same change by removing shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines; joining statements with `;` or folding `fi` onto the line before is not a payment.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`; it records `→ #<number>` in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns section 23 of `skills/plot/scripts/plot-reconcile-scan.sh`, the `issue-list` closed read in `skills/plot/scripts/plot-host.sh`, their tests and its changeset. Section 1 and the index join belong to `bug/the-index-lookup-is-one-join`. If you find something the plan did not anticipate, report it rather than improvising outside scope.
