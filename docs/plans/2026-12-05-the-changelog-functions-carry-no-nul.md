# The changelog functions carry no NUL

> `.changeset/changelog-functions.js` holds no raw NUL byte, and its backtick protection stops at a line end, so a fenced code block in a changeset keeps its indentation in `CHANGELOG.md`.

## Status

- **State:** Released
- **Type:** infra
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2696
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `infra/the-changelog-functions-carry-no-nul`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- A changeset summary that holds a fenced code block is published into `CHANGELOG.md` with every code line indented under its list item, instead of a closing fence at column 0 that opens a stray code block.
- `.changeset/changelog-functions.js` is a text file again: `git diff` and `grep` read it.

<!-- Board impact: none. Release tooling only. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- `.changeset/changelog-functions.js` holds 2 raw NUL bytes, in the `PLACEHOLDER` template literal on line 15. `git diff` reports the file as binary, and `grep` prints no line of it.
- `BACKTICK_SPAN` (line 14) is `` /`[^`]*`/g ``, which matches across newlines. A fenced block in a changeset summary becomes one multi-line span and one single-line placeholder. `@changesets/changelog-github`'s `getReleaseLine` indents each later line of the summary by two spaces, and the protected lines never receive that indent. After the restore, the code lines and the closing fence start at column 0 under an indented opening fence.
- `CHANGELOG.md` already holds indented fence lines from earlier changesets, so the input occurs.
- `packages/board/test/unit/no-nul-bytes.test.ts` scans only the board package's `src/` and `test/`.

## Design

### Approach

- `PLACEHOLDER` writes the `\0` escape in the template literal, so the runtime value stays a NUL and the file holds none.
- `BACKTICK_SPAN` becomes `` /`[^`\n]*`/g ``: a span never crosses a line end, so a fence passes through the stock function and is indented with its summary.
- The NUL check also scans `.changeset/*.js`.

### Open Questions

None.

## Slices

### Changelog wrapper

- `infra/the-changelog-functions-carry-no-nul` — `PLACEHOLDER` uses the `\0` escape, `BACKTICK_SPAN` stops at a line end, and the NUL test scans `.changeset/*.js` <!-- tests: test/reconcile/changelog-backtick-refs.test.mjs gains a fenced-block case that fails before the fix: a summary with a three-line fenced block gives release lines whose fence and code lines all carry the two-space indent; no-nul-bytes.test.ts fails on main's changelog-functions.js and passes after --> → #3920

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the triage's tier. Release-pipeline hygiene; the 2.42.0 changelog is the first output it changes. One slice; it fits the week.

**Scope:** #2696 holds three MEDIUM and two LOW findings on PR #2695. Two MEDIUM findings are planned. The third MEDIUM, that `hostAndPathOfRemote` accepts only lowercase `https?|ssh` schemes (`packages/domain/src/rules/remote-url.ts:18`), so `git+ssh://` and `HTTPS://` remotes give no slug, still holds on main and stays on the issue: it is a remote-URL change with its own tests, not release tooling. The two LOW findings stay on the issue.
