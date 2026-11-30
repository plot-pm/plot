## Implementation brief — a-guide-leads-from-install-to-the-first-autonomous-run (wave "The second operator")

- **Plan (canonical):** `docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md` on `main`
- **Approved:** 2026-11-29, jwloka, plan-PR #3633 merged
- **Branch:** `docs/adoption-guide-second-operator` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `fleet-runs-safely-alone`

This is the last wave. Every wave before it is on `main`: the corrections (#3785), the guide page (#3787) and the links (#3788). The plan delivers only when this branch merges.

### What to build

`docs/adoption-guide.md` states in its first paragraph that no second person has run it, and it holds 15 `> Open question:` blockquotes, one per open "Second operator" question of the plan. This branch replaces that state with a second operator's answers. It writes no answer of its own.

**This slice needs a person's run as input, and an agent cannot supply it.** The input is a second operator who performed the 14 steps on a second machine and reported, per step, passed or failed, plus the corrections and the answers to the open questions, and the merged PR number of the run. Look for it in the dispatch prompt, the plan's Notes and the open PR conversation. If none of these holds such a report, write a `PLOT-BLOCKED` marker that names the missing report, push no guide change, and stop. A guide edited from a guess is the failure this slice exists to remove.

With the report in hand, do four things:

1. **Fold each correction into the guide** at the step it concerns. Keep the step's `Do:` and `Check:` lines. The guide still holds exactly 14 numbered steps.
2. **Remove each `> Open question:` blockquote that the run answered**, and write the answer into the step's `Do:` or `Check:` text. An answer that is "unknown" or "not tried" leaves its blockquote in place.
3. **Remove the sentence "not yet run end to end by a second person"** from the guide's first paragraph. Write nothing in its place that claims more than the run showed, such as "run on macOS and Linux" where the run used one.
4. **Add the dated run record to the plan's `## Notes`.** It holds: the date, each of the 14 steps marked passed or failed, the merged PR number of the run, and the count of `Open question:` boxes left in the guide.

### Settled decisions — do not re-derive

**The test and the plan move with the guide, in the same commit.** `test/reconcile/adoption-guide.test.mjs` holds two assertions that this change breaks if only the guide moves:

- Line 87: `assert.match(first, /not yet run end to end by a second person/)`. Removing the sentence fails it, so this branch updates the assertion to say the sentence is absent. Do not leave the sentence in the guide to keep the test green.
- Lines 309-312: the count of `> Open question:` blockquotes in the guide must equal the count of open `- [ ]` boxes under "Second operator" in the plan's `### Open Questions`. Measured on `origin/main` at `21b89da42`: 15 blockquotes, 15 open boxes. For each blockquote removed, tick the matching box in the plan (`- [x]`) and write the answer and the date after it, the way the "Plan mechanics" boxes do. Check the count both ways: removing a blockquote without ticking its box fails the test, and so does the reverse.

**The "Maintainers" questions stay out of the guide.** `question-guide-path` and the four after it are product decisions. This slice ticks none of them unless the operator's report or the PR conversation records a decision by a maintainer. A second operator's run cannot answer them.

**The guide stays public.** It names no client, no person, no internal host, and no App id. The run record in the plan's Notes names the run by its PR number and date, and it does not name the second operator unless the operator agrees in the report. `test/reconcile/adoption-guide.test.mjs` fails on a number of six or more digits.

**One page owns each fact.** A correction about App permissions belongs in `docs/review-status-rollout.md`, one about the supervisor's verbs in `skills/plot-fleet/SKILL.md`, one about the tiers in `docs/automation-spectrum.md`. The guide links to those pages and repeats nothing. If the report corrects one of those pages, report it as out of scope for this branch rather than editing it (see the scope guard).

Rules carried over from related work: absent is not false (a step the operator did not reach is "not run", not "failed"); read the exit code and not the emptiness; find a line by its text and not by its number.

### Done when

The plan's `## Acceptance` list is the specification. The lines this branch makes true:

- The plan's Notes hold the run record: the date, each of the 14 steps marked passed or failed, the merged PR number of the run, and the count of `Open question:` boxes left in the guide. The count equals the number of `> Open question:` lines in the guide: `grep -c '^\s*> Open question:' docs/adoption-guide.md`.
- `grep -c "not yet run end to end by a second person" docs/adoption-guide.md` returns 0.
- `node --test test/reconcile/adoption-guide.test.mjs` passes. It fails if the guide's blockquote count differs from the plan's open "Second operator" box count, which catches a removed blockquote with its box left open, and the reverse.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes, because both pages link each other.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. This branch edits no `.sh` file and no file under `skills/`, so `scripts/check-shell-lines.sh pr` stays equal and no changeset is needed (`Shipped code paths` matches `skills/`, and the guide, the test and the plan sit outside it). `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; commit no `pnpm build:board` output.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`. The run record needs the merged PR number of the run, which is the number of the PR that this branch's report names, not necessarily this branch's own PR.

### Scope guard

This branch owns `docs/adoption-guide.md`, `test/reconcile/adoption-guide.test.mjs` and the plan file's `### Open Questions` boxes and `## Notes`. It owns nothing else.

In flight: no other branch of this plan. `docs/the-repository-requires-plot-main` of plan `github-refuses-a-merge-into-a-red-main` may edit `docs/review-status-rollout.md`; this branch does not. `README.md` and `skills/plot/docs/quickstart.md` carry the guide's links (#3788) and stay untouched.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
