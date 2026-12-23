## Implementation brief — one-person-one-agent-path (slice: Idea writes an approvable plan)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-idea-writes-an-approvable-plan` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`
- **Ticket:** #4359

This slice sits after `### Init speaks to one person` … `### Board respects a turned-off extension` in heading order and before `### Init ignores Plot's runtime state`. It touches no file those slices own.

### What to build

`/plot-idea` creates a plan whose branch line sits under `## Slices` with no `### ` heading, and `/plot-approve` refuses it. Both measured runs of the 30-minute path on 2026-12-21 hit it. The refusal reads `plan 'tally-median' names a branch under no slice heading: 'feature/tally-median'`, and each session repaired it with a hand commit (`plot: name the slice of tally-median`). The first plan a new person writes fails at approval every time.

Two places cause it, and the fix touches both:

1. `skills/plot/templates/plan.md` is the template every adopting repository receives (a repository with no `Plan template` key gets it). Its `## Slices` section holds only commented examples and the comment "Give each branch its own `### ` subheading". It does not say that a single slice needs a heading, and it carries no live heading to fill. `.plot/templates/plan.md` (this repository's own) already says "EVERY slice gets a `### <Name>` heading, including a plan with only one", so the two copies differ on exactly the point that breaks.
2. `skills/plot-idea/SKILL.md` step 6 ("Create the Plan") names the `builds:` annotation on "that slice's branch line" and shows `- \`feature/<slug>\` — <description>` with no heading above it (the example near line 363). Nothing in step 6 tells the agent to write `### <Name>` first. The agent follows the example it is shown.

Build: write every slice under a `### <Name>` heading, in the template (both copies) and in step 6's instruction and example, so that a plan created the way `/plot-idea` does passes the approval's slice check. The heading text is the slice's name on the board and its PR title, so step 6 says what makes a good name: what the slice is for, not the branch.

The check lives in `packages/domain/src/rules/slice-name.ts` (`unnamedBranches`, `unnamedBranchDetail`). It already refuses correctly. Do not change it.

### Decisions the plan settles — do not re-derive them

**The approval's check stays as it is.** Loosening it to accept an unnamed single slice would make the board render an empty name cell and a PR title taken from a commit subject; the template comment records that failure. The plan's fix is on the writing side: `/plot-idea` writes the heading. The refusal's own text already names the repair (`add '### <name> (Branch: <branch>)' above it under '## Slices'`).

**Shell-script change is not wanted.** No script writes the plan: the plan is written by the skill's agent from the template. The fix is prose in a skill and a template. Do not add a script or a bundle to "insert the heading". `scripts/check-shell-lines.sh` would also bill any `.sh` growth.

**Rules carried over unchanged:**

- An annotation (`builds:`, `waits:`, `deferred:`) stays on the SAME line as the backticked branch name. The heading goes above the branch line; it never moves an annotation.
- Heading order is the order rule. A one-slice plan has one heading; a plan with several keeps one heading per branch.
- The template and the skill say "slice", never "wave" for a branch of a plan. `scripts/check-prose-says-slice.sh` and `test/reconcile/templates-say-slice.test.ts` enforce this on both templates.
- Read exit codes, not the emptiness of output.

### Done when

The plan's slice line is the specification: **a one-slice plan created the way `plot-idea` does passes the approval script's slice check.** The test it names fails first.

Assertions that exist because a naive change would pass without them:

- **Write the plan from the shipped template, not from a hand-written fixture.** `test/reconcile/approve.test.ts` builds its plans from inline strings (`UNNAMED_PLAN`, line 224). A fixture string that already carries a heading passes whatever the template says. The new test fills `skills/plot/templates/plan.md` the way step 6 does (substitute `<title>` and `<slug>`, replace the branch placeholder) and runs the approval's slice check on the result. It catches a template that still teaches an unnamed slice.
- **Run it on both templates.** `templates-say-slice.test.ts` already walks `['skills/plot/templates/plan.md', '.plot/templates/plan.md']`. Add the heading requirement there too, so the two copies cannot drift apart on this point again (they did: only one carried the sentence).
- **Assert on step 6 of `skills/plot-idea/SKILL.md`.** A test reads step 6 and finds the `### ` heading instruction and a branch-line example that sits under a heading. It catches a template fixed while the skill's example still shows a bare branch line.
- **Fail first.** Run the new tests against `origin/main` before the fix and record the failing output in the PR body.

Plus the repo's gates:

- Add a changeset: `'plot': patch`, description first, then the `bumps:` block last with `skills: plot-idea: patch`. Add `plan: docs/plans/2026-12-19-one-person-one-agent-path.md` inside the block, above `bumps:`. Do not edit `metadata.version` by hand.
- Do not commit a rebuilt board artifact: `scripts/check-no-bundle-diff.sh` refuses it.
- Keep the Model Guidance table of `plot-idea` in step if a step changes tier; this change does not.
- Write skill prose in the third person and keep paragraphs on one line.
- `.plot/templates/plan.md` and `skills/plot/templates/plan.md` are two files; edit both.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan. Do not edit the plan by hand, and do not run `gh pr create`. Push the first real commit as soon as it exists. Where a project board is configured, set the new PR to "Ready" with `plot-update-board.sh`.

Create the branch from `origin/main` and push it yourself (`git push -u origin bug/plot-idea-writes-an-approvable-plan`); this brief claims nothing.

### Scope guard

This branch owns:

- `skills/plot/templates/plan.md` and `.plot/templates/plan.md` (the `## Slices` section only)
- `skills/plot-idea/SKILL.md` step 6 (and its README, where the README repeats the example)
- `test/reconcile/templates-say-slice.test.ts`, `test/reconcile/skills-say-slices.test.ts` and one new or extended test that fills the template and runs the approval's slice check
- one changeset

In flight, checked at dispatch: the open PR #4316 is the `changeset-release/main` release PR; it edits `skills/plot-idea/SKILL.md` for a version bump only. Do not touch the `metadata.version` field, and the merge stays clean. No other open PR touches `skills/plot-idea`, `templates/plan.md` or `slice-name.ts`. The sibling slices `bug/plot-init-*` own `skills/plot-init/`.

If you find something the plan did not anticipate (for example a second place that writes an unnamed branch line, such as `plot-sprint` or a story template), report it rather than improvising outside scope.
