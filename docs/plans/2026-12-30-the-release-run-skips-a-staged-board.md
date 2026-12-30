# The release run skips a staged board

> A Release run on a changeset-free push exits 0 when npm refuses the board publish because that version is already on the registry or staged there.

## Status

- **State:** Delivered
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4441
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the release script's publish step; nobody special
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4454 merged
- **Started:** 2026-12-30, Jan Wloka, `bug/the-release-run-skips-a-staged-board`
- **Delivered:** 2026-12-30

## Changelog

- A Release run that follows a release booking no longer fails when npm still hides the board version it has just published. The run reads npm's refusal to publish that same version again, names the version as staged or published, and skips.

<!-- Board impact: none. The change is in `.dev/scripts/` and a contract test; it touches no plan format, template, helper script under skills/plot/scripts/ or docs/plans layout. -->

## Motivation

The Release workflow ran twice for 3.3.1 (#4441). The run on the release merge `667e2466f` published `@plot-pm/board` 0.39.0 at about 14:03 UTC. The run on the booking commit `63ee33175` (`plot: record v3.3.1`) started at 14:05:14. It is a changeset-free push to `main`, so `changesets/action` runs `.dev/scripts/create-release.sh` again. The tag guard and the GitHub release guard skipped. The npm guard at `.dev/scripts/create-release.sh:126` asked `npm view "@plot-pm/board@0.39.0" version`, the registry did not answer with the version yet, and the script ran `npm publish`. The registry refused it:

```
npm error code E409
npm error 409 Conflict - PUT https://registry.npmjs.org/@plot-pm%2fboard - Cannot publish over previously staged version "0.39.0".
```

The release was complete, but run 52311166820 shows red on `main`. Every release whose booking commit lands within the registry's read delay repeats this.

## Design

### Approach

`npm view` is a read with a delay, so a guard that only asks it cannot be correct in the window after a publish. The registry's refusal of the publish itself is the authoritative answer: it says the version exists. The fix reads that refusal.

- `[decision-move-the-publish-step]` Move the board publish block of `create-release.sh` (lines 101-133) into its own script, `.dev/scripts/publish-board.sh <board-dir>`. `create-release.sh` calls it with `"$REPO_ROOT/packages/board"` at the same place, after the GitHub release step. The move makes the step testable with a stub `npm` on `PATH`: no test reaches `create-release.sh` today, because it tags the repository and calls `gh`. The script keeps the block's comment, which says why each guard exists.
- `[decision-read-the-refusal]` The script runs `npm publish --provenance --access public` with its output captured and also printed. On a non-zero exit, it skips with exit 0 only when the output names the same version as already present. Two refusal texts count, each only where the quoted or listed version equals `BOARD_VERSION`:
  - E409 `Cannot publish over previously staged version "<v>"` (the text of run 52311166820). The version is the text between the double quotes.
  - E403 `You cannot publish over the previously published versions: <v>.` (the text npm gives once the version is visible). The versions are the text after `versions:`, split at commas, each with spaces and one trailing `.` removed. The skip needs `BOARD_VERSION` to be one of them, compared as whole strings, so `0.39.0` does not match `0.39.01`.
- `[decision-skip-names-the-state]` The skip line uses npm's own word for what it found, so it never says more than the registry said:
  - E409: `npm: @plot-pm/board@<v> is staged on the registry (npm refused the publish: E409) — skipping`;
  - E403: `npm: @plot-pm/board@<v> is already published (npm refused the publish: E403) — skipping`.
  A staged version from the earlier publish is the release's own publish: the run before it ran `npm publish` with provenance for the same commit. In run 52311166820 the staged 0.39.0 became visible to `npm view` afterwards (#4441). The script does not wait for that, and does not claim it.
- `[decision-other-failures-fail]` Every other non-zero exit fails the run with npm's exit code. This includes an E409 or E403 that names a different version, an E409 or E403 text from which no version reads, and every other error code.
- The `npm view` guard stays in front: it still avoids a publish attempt in the common case where the version is visible.

### Kept behaviour

- The prerelease skip: a board version with `-` does not publish to `latest` — `.dev/scripts/create-release.sh`, board publish block.
- The changeset gate: a board version with no `## <v>` line in `packages/board/CHANGELOG.md` does not publish — same block.
- The `npm view` skip with the line `npm: @plot-pm/board@<v> already published — skipping` — same block.
- The publish itself: `npm publish --provenance --access public` run in the board directory, tokenless through OIDC — same block, and the `id-token: write` permission that `test/reconcile/release-pr-ci.test.ts` holds on the `release` job.
- The order of `create-release.sh`: tags, then the GitHub release, then the board publish, then `Done.`
- `release.yml:122` calls `bash .dev/scripts/create-release.sh` as the `changesets/action` publish command; that line does not change.

### Open Questions

- [x] `[question-2fa-warning]` The run also printed `npm tokens that bypass 2FA are being restricted`. The publish is tokenless through OIDC, and the warning did not cause the failure. Out of scope.

## Slices

### Staged version skip

- `bug/the-release-run-skips-a-staged-board` — move the board publish into `.dev/scripts/publish-board.sh`, skip on an E409 or E403 refusal for the same version, and test it with a stub `npm` <!-- builds: publish-board.sh, the board publish step of a release --> → #4455

## Done when

- `test/reconcile/publish-board.test.ts` runs `publish-board.sh` against a temporary board directory with a stub `npm` first on `PATH`, and asserts each case by exit code and output line:
  - `npm view` answers the version → exit 0, `already published — skipping`, and the stub records no `publish` call;
  - `npm view` answers nothing, `npm publish` exits 1 with the E409 staged text for the same version → exit 0 and the E409 `is staged on the registry` skip line;
  - the same with the E403 text `You cannot publish over the previously published versions: <v>.`, trailing period included, for the same version → exit 0 and the E403 `is already published` skip line;
  - the same with an E403 list of two versions, `0.38.0, <v>.` → exit 0 and the E403 skip line;
  - `npm publish` refuses with E409 for a different version → non-zero exit;
  - `npm publish` refuses with E403 for a different version, including a version that only starts with `<v>`, such as `<v>1` → non-zero exit;
  - `npm publish` refuses with an E409 or E403 text from which no version reads → non-zero exit;
  - `npm publish` fails with any other error, for example E401 → non-zero exit, and npm's output is printed;
  - `npm publish` succeeds → exit 0 and `✓ Published`;
  - a prerelease version and a version with no CHANGELOG entry → exit 0, their skip lines, and no `npm` call except `--version`.
- `create-release.sh` holds no `npm publish` line and calls `publish-board.sh` once, after the GitHub release step.
- The test removes each temporary directory by the exact path `mkdtempSync` returned.

## Notes

- 2026-12-30: plan written for #4441.
