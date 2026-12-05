## Implementation brief — the-changelog-functions-carry-no-nul

- **Plan (canonical):** docs/plans/2026-12-05-the-changelog-functions-carry-no-nul.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `infra/the-changelog-functions-carry-no-nul` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** PR review (`Review: pr`)

One slice, no slice above or below it, no `waits:` line.

### What to build

`.changeset/changelog-functions.js` holds 2 raw NUL bytes, in the `PLACEHOLDER` template literal on line 15, so `git diff` reports it as binary and `grep` prints nothing from it. Second, `BACKTICK_SPAN` (`` /`[^`]*`/g ``) matches across newlines, so a fenced code block in a changeset summary becomes one multi-line span and one single-line placeholder. `@changesets/changelog-github` indents each later line of the summary by two spaces, and the protected lines never receive that indent: after the restore, the code lines and the closing fence sit at column 0 under an indented opening fence and open a stray code block in `CHANGELOG.md`. `CHANGELOG.md` already holds indented fence lines from earlier changesets, so the input occurs.

Three edits:

- `PLACEHOLDER` writes the `\0` escape in the template literal. The runtime value stays a NUL; the file holds none.
- `BACKTICK_SPAN` becomes `` /`[^`\n]*`/g ``. A span never crosses a line end, so a fence passes through the stock function and is indented with its summary.
- The NUL check scans `.changeset/*.js` as well. `packages/board/test/unit/no-nul-bytes.test.ts` scans only `src` and `test`, with roots relative to the board package, so the new root is `../../.changeset`.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Keep NUL as the placeholder delimiter.** The choice is right: NUL cannot occur in a summary, so the placeholder cannot collide. The defect is writing it as a raw byte, not using it. Fix the spelling and leave the value.
- **Fix the regex, do not reimplement `getReleaseLine`.** The wrapper's stated design is to pass the stock function a line it cannot mangle. Making spans line-bound is the smallest change that lets a fence reach the stock indenter.
- **Absent is not false for the test input.** A test that passes on a summary without a fence proves nothing. The new case must fail on main's file before the fix.
- **Out of scope:** `hostAndPathOfRemote` in `packages/domain/src/rules/remote-url.ts` (the third MEDIUM finding of #2696) and the two LOW findings stay on the issue.

### Done when

The plan's slice line is the specification:

- `test/reconcile/changelog-backtick-refs.test.mjs` gains a fenced-block case. A summary with a three-line fenced block gives release lines whose fence lines and code lines all carry the two-space indent. It fails on main's `changelog-functions.js` (the closing fence and code lines sit at column 0) and passes after the fix. Run it against the real module, as the existing cases do.
- `no-nul-bytes.test.ts` fails on main's `changelog-functions.js` and passes after. Confirm the failure before the fix.
- The existing four cases still pass: a backticked `#2065` stays literal, a bare `#2065` is linkified, a reference inside a markdown link stays, and `getDependencyReleaseLine` still gives the stock list.
- After the change, `grep -c . .changeset/changelog-functions.js` prints a count and `git diff` shows text.

Plus: add a changeset (`'plot': patch`, description first, `bumps:` block last if any; `./scripts/check-changeset-packages.sh` checks it). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Never run `gh pr create`.

### Scope guard

This branch owns `.changeset/changelog-functions.js`, `test/reconcile/changelog-backtick-refs.test.mjs`, `packages/board/test/unit/no-nul-bytes.test.ts` and one new file under `.changeset/`. Sprint `plot-runs-axsy-unattended` holds other slices; none of them names these files. Verify with `git diff --stat origin/main` before opening the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
