## Implementation brief — plots-documents-describe-the-automation-that-runs (wave 3: Self-description)

- **Plan (canonical):** docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3631 merged
- **Branch:** `docs/stale-self-description-corrections` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head

This branch waits on `infra/root-entries-are-allow-listed`, which is on `main` (PR #3637), and on `docs/automation-spectrum-page`, which is on `main` (PR #3783): `docs/automation-spectrum.md` exists, so the quickstart link resolves. The slices of plan #3633 that link the quickstart wait on this branch.

### What to build

Four files describe Plot as it was in March, not as it is. `CLAUDE.md` says `merge` has no endpoint, in the same line that lists `merge` through `plot-ask.mjs merge <pr> <sha>`. It counts 75 contract-test files where `test/reconcile/` holds 216 `*.test.mjs` files (2026-11-29). It says the skills have no unit tests and gives the version as 1.0.0-beta.3, where `package.json:3` reads 2.38.0. `AGENTS.md` repeats all four lines because `scripts/check-agents-md.sh` keeps it equal to `CLAUDE.md`. `skills/plot/README.md` says "No automated test suite". `skills/plot/docs/quickstart.md` installs by symlink and names six skills, and it never mentions the plugin, `/plot-init` or the fleet. This branch corrects those lines. The plan is canonical; this is orientation.

Edit these places and no others. Find each line by its text, not its number: the numbers below come from `a48da18a5` and move.

- `CLAUDE.md`, the line that starts "**These actions exist as controller endpoints today**" (555): delete the sentence "`merge` has no endpoint." and change nothing else on that line.
- `CLAUDE.md`, "(75 files)" after `pnpm run test:contracts` (647): the comment becomes "contract tests for the helper estate + CI gates (`test/reconcile/*.test.mjs`)". Write no count: a count is what went stale.
- `CLAUDE.md`, "**Behavioral testing is manual.**" (688): say that the skills are prose, so a lifecycle walkthrough checks them; that the helper estate has contract tests (`test:contracts`); that the packages have unit tests; and that `test:e2e` runs the lifecycle in sandbox repositories. Keep the sentences about the walkthrough, `skills/plot/README.md` and the board's tests only where they stay true.
- `CLAUDE.md`, "Version 1.0.0-beta.3." under `## Status` (788): "The version is in `package.json`." Keep "Experimental, evolving through real-world usage" and the origin dates.
- `AGENTS.md`: run `./scripts/check-agents-md.sh --write`. Do not edit it by hand.
- `skills/plot/README.md`, "Known Gaps": delete the line "No automated test suite; validation is manual via end-to-end lifecycle testing." and replace the last line of the list with "Completeness verification in `/plot-deliver` still relies on LLM judgment of pull request diffs; `/plot-deliver --verify` adds a panel verdict." **Keep the line "No multi-repo support".** The plan removes it only after a maintainer confirms that a plan in one repository with slices in another works end to end (`[question-multi-repo-line]`, still open).
- `skills/plot/docs/quickstart.md`: section "1. Install the Skills" becomes the plugin install: `/plugin marketplace add plot-pm/plot`, `/plugin install plot@plot-marketplace`, then `/plot-init`. The symlink route moves under a heading "Other ways to install". Replace the closing section "What's Next" with "Next", the last `##` section of the page. Its first link is to `docs/automation-spectrum.md` ("what can run by itself"), written relative to `skills/plot/docs/` so it resolves (`../../../docs/automation-spectrum.md`). The board (`/plot-board-setup`) follows. Keep the other bullets of "What's Next" if they stay true. The page stays a plans-only path of five minutes: do not add fleet setup steps. Plan #3633 adds its guide link below the page link after this branch merges, so leave room and add no link of its.
- One changeset in `.changeset/`: `'plot': patch`, the description first and the `bumps:` block last (`skills: plot: patch`), as in `.changeset/config-comments-match-the-code.md`. `./scripts/check-changeset-packages.sh` refuses the other order. The branch touches `skills/`, so it needs one.

### Settled decisions — do not re-derive

**Do not delete the multi-repo line.** The plan's own text first said "replace `:122-123`", and the settled reading after panel round 1 is: remove it only after a maintainer's confirmation. The quickstart and the plan template suggest that it works, and no end-to-end run is recorded. A deletion without that confirmation states an unverified capability.

**Write no number that a file count can change.** "75 files" was true once and was wrong within weeks. The replacement names the glob, which stays true.

**Do not hand-edit `AGENTS.md`.** CI refuses a mirror that differs from `CLAUDE.md` with its name rewritten. `--write` regenerates it.

**Do not touch `README.md`, `skills/plot/MANIFESTO.md` or `skills/plot/scripts/plot-config.sh`.** Other slices own them (`docs/readme-describes-what-runs`, `docs/manifesto-names-the-merge-arm`, `docs/plot-config-lists-every-key`). The version line in the MANIFESTO is that slice's.

**Change no behavior and no default.** The plan's out-of-scope list holds.

**Leave the other stale sentences of `CLAUDE.md` alone** unless this list names them. `CLAUDE.md` is long and every line another slice finds wrong is its own change. The plan requires each stale statement of its "Motivation" to be either changed or named in the PR description as deliberately kept: name the multi-repo line there, and `README.md`, the MANIFESTO and `plot-config.sh` as other slices' lines.

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; find a line by its text and not by its number.

### Done when

The plan's `## Acceptance` list is the specification. The lines that this branch makes true:

- `grep -n "has no endpoint" CLAUDE.md AGENTS.md` returns nothing.
- `grep -n "75 files\|skills have no unit tests" CLAUDE.md AGENTS.md` returns nothing. Editing `:647` alone passes half of it and leaves `:688`; the grep catches that.
- `grep -n "1.0.0-beta" CLAUDE.md AGENTS.md` returns nothing.
- `grep -n "No automated test suite" skills/plot/README.md` returns nothing.
- `skills/plot/docs/quickstart.md` contains `/plugin marketplace add plot-pm/plot`, `/plugin install plot@plot-marketplace` and `/plot-init`, and its last `##` section is "Next", whose first link is to `docs/automation-spectrum.md`.
- `./scripts/check-agents-md.sh` exits 0. It catches a `CLAUDE.md` edit with no regenerated `AGENTS.md`.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes. It resolves every relative link target in `skills/plot/README.md` and `skills/plot/docs/quickstart.md`, so a link written as `docs/automation-spectrum.md` inside `skills/` fails it. Write each link relative to the file that holds it.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. `scripts/check-shell-lines.sh pr` refuses growth of shell under `skills/`; this branch edits no `.sh` file, so it stays equal. `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; commit no `pnpm build:board` output. `scripts/check-repo-root.sh` holds the allow-list of root entries (`scripts/repo-root.allowed`): add no new file at the repository root.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>` for cross-cutting changes.

### Scope guard

This branch owns `CLAUDE.md`, `AGENTS.md`, `skills/plot/README.md`, `skills/plot/docs/quickstart.md` and one new file in `.changeset/`.

Other slices of the plan hold the rest: `docs/readme-describes-what-runs` owns `README.md` (except `:138-148`), the merge-queue skill, the intro and `docs/fleet-user-test.md` (PR #3784). `docs/plot-config-lists-every-key` owns `skills/plot/scripts/plot-config.sh` (it waits on `docs/config-comments-match-the-code`, #3634). `docs/manifesto-names-the-merge-arm` owns `skills/plot/MANIFESTO.md` and `README.md:138-148`. No other slice edits this branch's files. Plan #3633 edits the quickstart after this branch merges.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
