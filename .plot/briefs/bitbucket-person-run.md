## Implementation brief — plot-runs-in-a-bitbucket-code-repository (slice: Run)

- **Plan (canonical):** `docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `docs/bitbucket-person-run` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `plot-builds-axsy`

All three earlier slices are on `main`: `bug/bitbucket-checks-read-build-statuses` (#3821), `bug/auto-deliver-refuses-a-restricted-default-branch` (#3832) and `docs/adoption-guide-bitbucket-code-repository` (#3835). `bug/fixes-from-the-bitbucket-run` waits on this branch and takes its input from the record this branch writes.

### What to build

No person has run Plot on Bitbucket. The guide's steps were run once, by an agent in a sandbox with no host, apps, ruleset, passkey or launchd (slice `docs/adoption-guide-second-operator`, PR #3792). The measured case, `quatico/axsy-integrationlayer` read on 2026-12-01, ran fleetd with no credentials: `host reads: shell (no credentials: BB_EMAIL and BB_TOKEN are unset …)`, 1112 requests an hour against `bb`'s 800 ceiling, `plot/main success was not written (unaskable)` for PR #53, and `head: unknown` in `.plot/state/default-branch.json`.

This slice turns a person's run of `docs/adoption-guide.md` (section "A Bitbucket code repository") in that repository into a dated record. The branch writes **documents only**:

1. **The run record in the plan's `## Notes`.** It holds the run's date, each step passed, failed or not run with its reason, the number of the merged slice pull request, and the spend per hour read from the budget record. Steps are the guide's steps 1 to 6 and the Bitbucket section's five subsections (Credentials, `CI`, `State branch`, `plot/review`, What the board shows). It names which credential the run used.
2. **The five `Bitbucket run` boxes in the plan's `### Open Questions`.** For each question the run answered, tick the box (`- [x]`) and write the answer and the date after it, the way the "Plan mechanics" boxes read. Leave a box open where the run did not reach its step.
3. **The matching `> Open question:` blockquotes in `docs/adoption-guide.md`.** Remove the blockquote of each ticked box and replace it, where the run changed what a person does, with the verified instruction. Where the run was not reached, the blockquote stays.
4. **The guide's unrun wording.** When at least one step ran, the section's first line (`Nobody has run this section on Bitbucket yet: …`) and the scope sentence in the guide's first paragraph (`which nobody has run on Bitbucket yet`) no longer hold. Rewrite both to say what ran and when, in the same commit as the assertions that pin them (see below).
5. **A report for each failed step**, as one line in the record naming the step and the observed output. The slice `bug/fixes-from-the-bitbucket-run` fixes the failures that no other plan owns, and it reads these lines.

### Settled decisions — do not re-derive

**This branch fabricates nothing, and it cannot run the guide.** The run needs a Bitbucket repository, a Bitbucket API token, a Jenkins instance and a second machine with no Plot state. `question-run-person` recommends a person who did not write the guide. An agent on this branch has none of those. The input is the person's report: their terminal output, the fleetd log, the budget record and the merged PR number. **Where the report does not exist in the PR conversation, the dispatch prompt or a file the person points at, stop and report that: write no record.** A record with an invented step, a guessed spend figure or a PR number that the host does not show is worse than none, because `bug/fixes-from-the-bitbucket-run` builds on it. Measured 2026-12-02: the plan holds no run figure; the only figures are the 2026-12-01 read cited above.

**Absent is not false.** A step the person did not reach is `not run`, with the reason. It is not `failed`, and its box stays open. This is the rule `adoption-guide-second-operator` carried, and the one an optimistic tick breaks first.

**The spend per hour comes from the budget record, not from memory.** `question-budget-overrun` recommends that the run records the spend per hour and that an overrun becomes an issue with that figure. If the run's figure exceeds 800 requests an hour, `question-bitbucket-read-spend` is answered *no* and its box is ticked with the figure and the credential. File the overrun as an issue with `ai-generated` not applying (it is a GitHub issue, not Jira), and cite its number in the record. A figure with no credential name is not a record: the spend depends on whether `BB_EMAIL` and `BB_TOKEN` were set.

**The guide stays public.** It names no client, no person, no internal host and no App id. The measured repository's name belongs in the plan's Notes (the plan's Motivation already holds it) and never in `docs/adoption-guide.md`. `test/reconcile/adoption-guide.test.mjs` fails on a number of six or more digits, and a PR number of six digits does not exist here; a Bitbucket repository id or a request count above 99999 would trip it.

**Do not edit what other pages own.** A correction to `docs/review-status-rollout.md` (the Bitbucket merge check), `skills/plot-fleet/SKILL.md` (supervisor verbs) or `docs/automation-spectrum.md` (tiers) is reported in the record as a failed step for the Fixes slice, and not edited here. `question-bitbucket-merge-check` is answered, if at all, by the person's try of a merge check; its answer goes in the guide's section and links the rollout page, and the rollout page itself stays untouched.

**The assertions that pin the unrun wording move with the guide, in the same commit.** `test/reconcile/adoption-guide.test.mjs` holds two: line 90, `Bitbucket is covered only by [...](#a-bitbucket-code-repository), which nobody has run on Bitbucket yet`, and line 339, `^Nobody has run this section on Bitbucket yet`. Removing the wording fails them, so update both to the new wording and say so in the PR body. Do not leave `nobody has run` in the guide to keep the test green. The test's `tested on Bitbucket` refusal (line 342) stays: say `ran on Bitbucket on <date>`, not `tested`.

**The blockquote count and the open-box count must agree, both ways.** `test/reconcile/adoption-guide.test.mjs` line 319 asserts that the guide's `> Open question:` blockquotes equal the open "Second operator" questions plus the open "Bitbucket run" questions of this plan. Ticking a box without removing its blockquote fails it, and so does the reverse. The four non-run boxes (`question-checks-source` is ticked; `question-deliver-refusal`, `question-budget-overrun` and `question-run-person` are open) sit outside the "Bitbucket run" list and the count. Tick `question-run-person` only with the person's statement that they did not write the guide; the other two follow the run's figures.

**One plan, one record.** The plan's `## Notes` is the only place for the record. Do not add a second file under `docs/` or `.plot/` for it, and do not copy the budget record into the repository: cite the figure and the hour it covers.

Rules carried over: read the exit code, not the emptiness; find a line by its text and not its number (the test line numbers above are from `origin/main` at `56e3c474c`; search for the quoted text); an index never says `pr: none`.

### Done when

The plan's slice line is the specification: a person runs the guide in the measured case from install to one merged slice pull request, and the plan's Notes hold the dated record — each step passed, failed or not run with its reason, the merged pull request, and the spend per hour. The test line: `the Notes hold the record; the guide's open-question count matches`. The assertions that exist because a naive edit would pass without them:

- `grep -c '^\s*> Open question:' docs/adoption-guide.md` equals the number of open `- [ ]` boxes under "Second operator" plus under "Bitbucket run". `node --test test/reconcile/adoption-guide.test.mjs` fails in either direction of the mismatch.
- The record names a merged pull request that the host shows as merged. Check it with `skills/plot/scripts/plot-host.sh` or `bb pr view`, not from the report's text alone; a number the host does not show as merged is not a record.
- The record's spend line names a credential and an hour. The test cannot catch an absent one, so check it by reading.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes, because the guide and that page link each other.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e`. This branch edits no `.sh` file and nothing under `skills/`, so `scripts/check-shell-lines.sh pr` stays equal and no changeset is needed. `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; commit no `pnpm build:board` output.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`. The run's merged slice PR is a different pull request from this branch's own: the record names the run's, and this branch's `→ #<number>` names its own.

### Scope guard

This branch owns `docs/adoption-guide.md`, `test/reconcile/adoption-guide.test.mjs`, and the plan file's `### Open Questions` boxes and `## Notes`. It owns nothing else.

In flight: no other branch of this plan runs now; `bug/fixes-from-the-bitbucket-run` waits on this one. Plan `a-fleet-implements-a-plan-from-a-planning-repository` is separate and this plan does not wait on it. Plan `the-bitbucket-client-sends-an-access-token` is Approved and its Plot slice still waits on a deferred branch in another repository: the guide does not describe an access token as available. `README.md` and `skills/plot/docs/quickstart.md` carry the guide's links and stay untouched.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
