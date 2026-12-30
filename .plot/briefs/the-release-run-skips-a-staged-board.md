## Implementation brief — the-release-run-skips-a-staged-board (slice: Staged version skip)

- **Plan (canonical):** `docs/plans/2026-12-30-the-release-run-skips-a-staged-board.md` on `main`
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4454 merged
- **Issue:** #4441
- **Branch:** `bug/the-release-run-skips-a-staged-board` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the plan's only slice. Nothing waits on it.

### What to build

The Release workflow runs `.dev/scripts/create-release.sh` on every changeset-free push to `main`, so it runs again on the release booking commit about 2 minutes after the release merge published `@plot-pm/board`. For 3.3.1, run 52311166820 on booking commit `63ee33175` asked `npm view "@plot-pm/board@0.39.0" version` (`create-release.sh:126`), got no answer yet, ran `npm publish`, and npm refused with `E409 ... Cannot publish over previously staged version "0.39.0"`. The release was complete; the run showed red.

Build two things:

1. `.dev/scripts/publish-board.sh <board-dir>`: the board publish block of `create-release.sh` (lines 101–133: comment, prerelease skip, CHANGELOG gate, `npm view` skip, publish), moved with its comment, plus the refusal reading below. `create-release.sh` calls `bash "$(dirname "$0")/publish-board.sh" "$REPO_ROOT/packages/board"` where the block was, after the GitHub release step and before `echo "Done."`.
2. `test/reconcile/publish-board.test.ts`: runs the new script against a temporary board directory (a `package.json` with a version and a `CHANGELOG.md`) with a stub `npm` first on `PATH`.

The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

**The refusal is the answer, not `npm view`.** `npm view` reads with a delay, so no amount of retrying or sleeping makes the guard correct in the window after a publish; do not add a wait loop or a retry of `npm view`. Keep the `npm view` guard in front only because it avoids a publish attempt in the common case.

**Capture and print npm's output.** Run `npm publish --provenance --access public` in the board directory, capture its combined output to a variable or temp file, and print it whatever the outcome. A temp file must come from `mktemp` and be removed on every exit path; run `scripts/check-temp-paths.sh` as the local checks print it.

**Two refusal texts skip, and only for the same version** (`[decision-read-the-refusal]`):
- E409 `Cannot publish over previously staged version "<v>"`: the version is the text between the double quotes.
- E403 `You cannot publish over the previously published versions: <v>.`: the versions are the text after `versions:`, split at commas; strip spaces and one trailing `.` from each; `BOARD_VERSION` must equal one of them as a whole string. `0.39.0` must not match `0.39.01`. Do not use a `grep "$BOARD_VERSION"` substring test: that is exactly the bug the `<v>1` case catches.

**The skip line uses npm's word** (`[decision-skip-names-the-state]`):
- E409: `npm: @plot-pm/board@<v> is staged on the registry (npm refused the publish: E409) — skipping`
- E403: `npm: @plot-pm/board@<v> is already published (npm refused the publish: E403) — skipping`

**Everything else fails with npm's exit code** (`[decision-other-failures-fail]`): a different version, a refusal text from which no version reads, any other code. `create-release.sh` runs under `set -euo pipefail`; make sure the captured exit code is what the script exits with, not the exit code of a pipe into `tee`.

**A correction to the plan's wording (review F2, LOW, on `2be02e3`):** the plan's `[decision-skip-names-the-state]` says the earlier run published "for the same commit". It published the same version, 0.39.0, from the release merge `667e2466f`; the failing run was on booking commit `63ee33175`. Do not repeat "same commit" in the script comment or the changeset.

**Rules carried over:** read exit codes, not the emptiness of output. Absent is not false: a stub that prints nothing for `npm view` means "not visible yet", which is the case under test.

### Done when

The plan's `## Done when` list is the specification. The cases that exist because a naive implementation passes without them:

- **E403 for `<v>1`** → non-zero exit. Catches a substring match on the version.
- **E403 list `0.38.0, <v>.`** → skip. Catches a parser that reads only the first version or keeps the trailing period.
- **E409/E403 text with no readable version** → non-zero exit. Catches a script that skips on the error code alone.
- **E401** → non-zero exit and npm's output printed. Catches swallowed output.
- **`npm view` answers the version** → skip with no `publish` call: the stub must record its calls (for example append `$*` to a log file in the temp directory) so the test can assert no `publish` line.
- **Prerelease and no-CHANGELOG versions** → their skip lines and no `npm` call except `--version`.
- `create-release.sh` holds no `npm publish` line and calls `publish-board.sh` once, after the GitHub release step.

Test conventions: copy the shape of `test/reconcile/sync-versions.test.ts` (spawnSync the script, temp fixture). Every helper is an arrow function. Remove each temporary directory by the exact path `mkdtempSync` returned, never by a glob. The stub `npm` is a small bash script written into the temp directory; put that directory first on `PATH` in the child's environment only.

Plus the repo's gates: a changeset `.changeset/the-release-run-skips-a-staged-board.md` with `'plot': patch`, the description first and a `plan: docs/plans/2026-12-30-the-release-run-skips-a-staged-board.md` line in the trailing comment block; no skill bumps. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`.

`scripts/check-shell-lines.sh` counts shell under `skills/` only; `.dev/scripts/` is outside it, so the new script costs nothing there. Do not add shell under `skills/`.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`.

### Scope guard

This branch owns `.dev/scripts/publish-board.sh` (new), `.dev/scripts/create-release.sh` (the board publish block only), `test/reconcile/publish-board.test.ts` (new) and its changeset. Do not touch `.github/workflows/release.yml`, the tag or GitHub release steps of `create-release.sh`, or the npm 2FA warning (`[question-2fa-warning]`, out of scope). Other work in flight: #4453 (changelog tidy step, `scripts/tidy-changelog-head.ts`) has no plan yet and touches different files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
