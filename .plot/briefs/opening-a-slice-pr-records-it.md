## Implementation brief — an-open-slice-pr-shows-on-the-board (slice: Record)

- **Plan (canonical):** docs/plans/2026-12-02-an-open-slice-pr-shows-on-the-board.md on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/opening-a-slice-pr-records-it` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice has no ordering dependency on the Board slice (`bug/the-board-shows-an-unrecorded-slice-pr`, PR #3842, already merged). Its `waits:` prerequisite, `feature/a-slice-record-lands-in-the-planning-repository` (PR #3834), is MERGED on the host, so the opener's record lands in the planning clone where `Plan source` is declared with no extra work.

### What to build

Today a PR opened with `plot-open-pr.sh` is never recorded in the plan unless the project's own worker prompt adds a second step. The shipped `skills/plot/templates/worker-prompt.md` stops at "Open the pull request with `{scripts}/plot-open-pr.sh`", so an adopting repository records nothing. Plot's own `.plot/worker-prompt.md` and `.plot/worker-prompt.sh` add "Then run `skills/plot/scripts/plot-record-pr.sh $PLOT_BRANCH <pr-number>`", which hides the gap in this repository. `skills/plot-implement/SKILL.md` ("When the PR is created, append `→ #<number>`…") tells a worker to edit the plan by hand, and on a fleet desk that edit lands on the slice branch and reaches `main` only when the PR merges. Issue #3836.

Build three things:

1. **The opener records.** After `plot-host.sh pr-create` prints the PR URL, `plot-open-pr.sh` extracts the PR number from that URL and runs `plot-record-pr.mjs <branch> <number>` (the bundle behind `plot-record-pr.sh`; `packages/board/src/server/entry/record-pr.ts`). Pass `--branch <name>` only where the plan's location needs it; without it `planBaseFor` reads the plan's base. A refused record (no bullet, already annotated, rejected push, unreadable planning clone) prints the record's reason to stderr and the opener still exits 0, because the PR is the deliverable and `/plot-deliver` back-fills. `--dry-run` records nothing and does not reach `pr-create`.
2. **The prose stops asking for a hand edit.** Change `skills/plot-implement/SKILL.md` (the `→ #<number>` paragraph near line 416) and `skills/plot/templates/worker-prompt.md` to say that the opener records the PR and that a worker never edits the plan on its own branch. Update `.plot/worker-prompt.md` and `.plot/worker-prompt.sh` (both declare themselves duplicates; change both together) and remove the now redundant `plot-record-pr.sh` sentence. Update the Model Guidance table and the skill's README if either names the manual step.
3. **Bookkeeping for the plan.** The plan's slice line gets its `→ #N` through the opener itself once this PR opens; do not edit the plan by hand.

### The decisions the plan settles — do not re-derive them

**A refused record does not fail the opener.** The PR exists once `pr-create` answers; failing the script would make a worker retry and hit the "branch already carries a PR" refusal. Plan question `question-record-failure-exit`, recommended answer: exit 0, print the reason.

**The record goes through `plot-record-pr.mjs` and never through a direct `git` write.** `record-pr.ts` writes, commits and pushes in one disposable worktree cut from `origin/<default>` or the sprint branch, so the bytes on disk and in the commit are the same. A hand edit on the slice branch is the failure this slice removes, and a write into the main checkout left it permanently dirty on 2026-10-23 (`test/reconcile/record-pr.test.mjs` header).

**Do not add a second record path.** #3834 decides where the record lands (planning clone, long form `→ owner/repo#N`); the opener only calls the same entry. Do not copy its logic into shell.

**Shell grows only by payment.** The plan said the step goes "into the JS entry the launcher already runs". `plot-open-pr.sh` is not a launcher: it carries the readings and the `pr-create` call in shell, so the record call is a new shell command. `scripts/check-shell-lines.sh` refuses a PR whose shipped shell is longer than at its merge base, counts commands and not lines, and has no override. Keep the added call to one command plus the URL-to-number extraction, and pay for it in the same change by removing shell elsewhere in `plot-open-pr.sh` — for example the three `node -e` field extractions of `$answer` (`title`, `body`, `notice`, `closed_prs`) fold into one call. Joining statements with `;` or `&&` pays nothing. If an honest payment is not available, move the extraction into a bundle and report it rather than fighting the gate.

**Absent is not false; read the exit code, not the emptiness.** `pr-create` prints a URL on success and the number is the trailing integer of that URL. If the URL is empty or has no trailing number, record nothing and say so on stderr; never guess a number from a `pr-list` call.

### Done when

The plan's `Record` slice names these tests, and they are the specification:

- A contract test where `plot-open-pr.sh` against a stub host leaves the plan on `origin/main` with the slice line ending in `→ #N` and the slice branch unchanged. A naive implementation that edits the plan on the working branch passes a "plan contains `→ #N`" assertion; the assertion that matters is that `git show origin/main:<plan file>` holds it and the slice branch's tip is the same sha as before.
- A refused record prints its reason and the opener exits 0. Use a plan whose slice line already ends in `→ #N`; the reason must appear on stderr and `pr-create` must still have been called once.
- `--dry-run` records nothing: `origin/main` is unchanged and no worktree is left behind.
- The shipped `worker-prompt.md` names no plan edit. Assert the absence of `plot-record-pr` and of "append" in the prompt text, so a later edit that restores the sentence fails.

Extend `test/reconcile/openpr.test.mjs` (its sandbox builds the plan, origin and stub host) rather than starting a new harness. `test/reconcile/record-pr.test.mjs` shows how the record side is asserted.

Plus: add a changeset (`'plot': patch`, description first, `bumps:` block last, naming `plot-implement` and `plot` skills as changed; `plan:` line pointing at this plan), and never edit versions by hand. Add no generated bundle to the diff (`scripts/check-no-bundle-diff.sh`). The repository's `Local checks` run what `node skills/plot/scripts/board/plot-local-checks.mjs` prints: run it before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction; do not run `test:e2e`. Run `./scripts/check-agents-md.sh --write` only if you change `CLAUDE.md`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` and no `gh pr create`. Once this change lands, that command records `→ #N` itself; until it is merged, the old two-step prompt still applies in this repository, so run `skills/plot/scripts/plot-record-pr.sh bug/opening-a-slice-pr-records-it <number>` after opening this one PR. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot/scripts/plot-open-pr.sh`, `skills/plot/templates/worker-prompt.md`, `.plot/worker-prompt.md`, `.plot/worker-prompt.sh`, `skills/plot-implement/SKILL.md` (and its README and Model Guidance table), `test/reconcile/openpr.test.mjs`, a changeset, and `skills/plot/scripts/README.md` if the opener's row changes.

It does not own: `packages/board/src/server/entry/record-pr.ts` and the record-home rules (#3834 settled them; change them only to fix a defect the new test exposes, and report it), and the board's unrecorded-PR display (the Board slice, merged in #3842). If you find something the plan did not anticipate, report it rather than improvising outside scope.
