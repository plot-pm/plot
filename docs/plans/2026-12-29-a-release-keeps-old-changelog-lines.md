# A release keeps old changelog lines

> `changeset version` writes every changelog without a prettier pass, and a small step tidies only the section it adds, so a release run adds its new entries and changes no existing line. The comment blocks that earlier runs indented are put back under their list items, where Markdown hides them.

## Status

- **State:** Delivered
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4439
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one config key, one tidy step for the new changelog section and a one-time whitespace repair of two changelogs: `.changeset/config.json`, `package.json`, `scripts/tidy-changelog-head.ts`, `CHANGELOG.md`, `packages/board/CHANGELOG.md`, one test under `test/reconcile/` and one changeset; nobody special
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4449 merged
- **Started:** 2026-12-30, Jan Wloka, `bug/a-release-keeps-old-changelog-lines`
- **Delivered:** 2026-12-30

## Changelog

- A release run no longer re-indents the old comment blocks in `CHANGELOG.md` and `packages/board/CHANGELOG.md`, so the release PR shows only the new entries. The comment blocks that earlier releases indented are hidden again when the changelogs are rendered.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to .changeset/config.json, the version script in package.json, scripts/tidy-changelog-head.ts, the two changelogs, one test and one changeset. -->

## Motivation

#4439 measured the 3.3.1 release commit `ded9a8b99` (release PR #4413): `CHANGELOG.md` +151 −77, and +74 −0 with `git diff -w`; `packages/board/CHANGELOG.md` +78 −68, and +10 −0 with `git diff -w`. Every deleted line is a whitespace-only re-indent of a `<!-- plan: … -->` or `<!-- bumps: … -->` block. The hand review of the 3.3.2 release PR #4443 found the same churn as F1.

- **The cause.** `pnpm run version` runs `changeset version`, and `@changesets/apply-release-plan` 7.1.0 writes each changelog through `writeFormattedMarkdownFile`. Where `config.prettier !== false`, that function formats the whole file with the bundled prettier 2.8.8 (`apply-release-plan.cjs.js:339` and `:477-480`). `.changeset/config.json` sets no `prettier` key, and `@changesets/config` 3.1.3 reads an absent key as `true` (`changesets-config.cjs.js:358`).
- **Each pass adds 2 spaces.** Measured on `CHANGELOG.md` at `c4150afff^` (before the 3.3.2 release): one prettier 2.8.8 pass with the markdown parser changes 77 lines and moves the first deep comment opener from 96 to 98 spaces; a second pass changes the same 77 lines again and moves it to 100. The pass is not idempotent on these blocks, so the indent grows with every release.
- **The deep blocks.** At `main` today, `CHANGELOG.md` holds 12 comment openers indented 20 spaces or more (77 lines in those blocks), and `packages/board/CHANGELOG.md` holds 14 (69 lines). The first sits at `CHANGELOG.md:9925`, 98 spaces deep, under the #747 entry. A block indented more than 4 spaces past its list item after a blank line renders as a code block that shows the comment text.
- **The new section without prettier.** Measured 2026-12-29 in a scratch worktree at `origin/main` with one changeset per package and `"prettier": false`: `changeset version` adds lines only (`CHANGELOG.md` +16 −0, `packages/board/CHANGELOG.md` +9 −0), but the section it adds has no blank line between `## 3.3.3` and `### Patch Changes`, 3 blank lines before the first entry, and a line of 2 spaces for each blank line inside an entry. The same run with prettier on gives one blank line after each heading and empty blank lines, and changes 77 and 68 old lines.
- **Three changelogs.** `changeset version` writes `CHANGELOG.md` (`plot`), `packages/board/CHANGELOG.md` (`@plot-pm/board`) and `packages/domain/CHANGELOG.md` (`@plot-pm/domain`, private, 0.3.5, a `workspace:*` dependency of the board at `packages/board/package.json:47`). The domain changelog holds no comment opener indented 5 spaces or more, so only the first two need the repair, but all three get the untidy new section once prettier is off.
- **No other formatter.** The repository has no prettier config and no other step that formats the changelogs. `.dev/scripts/sync-versions.sh:36-44` only removes the self-attribution text from `CHANGELOG.md`.

## Design

### Approach

- **`[decision-changesets-prettier-off]` Turn off the changesets prettier pass.** `.changeset/config.json` gets `"prettier": false`, a key that `@changesets/config` 3.1.3 validates as a boolean (`changesets-config.cjs.js:303`). `apply-release-plan` then writes the prepended entries as the changelog generator returns them and leaves the rest of the file byte for byte. Pinning or patching prettier was rejected: the bundled version is a transitive dependency of `@changesets/apply-release-plan`, and a pass that is not idempotent on this input stays a defect at any pin.
- **`[decision-tidy-the-new-section]` A step tidies only the section the run adds.** `scripts/tidy-changelog-head.ts` takes the changelog paths. In each file it reads the lines from the first `## ` heading up to the second `## ` heading, and leaves every other line as it is. In that section it empties each line that holds only spaces, puts one blank line after each `## ` and `### ` heading, and turns each run of blank lines into one. It leaves every line between a fence marker (a line whose first non-space characters are ` ``` ` or `~~~`) and its closing marker as it is, the markers included, because the generator writes a summary's fenced code into the entry indented 2 spaces (`test/reconcile/changelog-backtick-refs.test.ts:57-58`). It changes no text and no indent of a non-blank line. A file with fewer than two `## ` headings is left as it is. `pnpm run version` runs it on `CHANGELOG.md` and every `packages/*/CHANGELOG.md` after `changeset version` and before `sync-versions.sh`, so a new package's changelog is tidied with no plan change. A second run changes nothing. Running prettier on the new section alone was rejected: it would keep a formatter that is not idempotent on these blocks in the release path, for a job of three whitespace rules.
- **`[decision-repair-to-item-indent]` Put each deep block back under its item.** Each line of a comment block whose opener is indented 20 spaces or more moves left by the same number of spaces, so the opener sits at the content indent of the list item above it (the column of its `- ` marker plus 2), and the keys inside keep their relative indent. Measured at `main`: that target is 2 for 25 deep blocks and 4 for one block under a nested item in `packages/board/CHANGELOG.md`. The nearest non-blank line is the wrong reference: the block at `CHANGELOG.md:13656` sits under a lazy continuation line at indent 0 (`:13654`), inside the item that starts at 2. No other comment opener in either file sits past its item's content indent, so nothing else moves. The repair changes whitespace only, so `git diff -w` of the repair commit reports no line for either file.
- **`[decision-test-holds-both]` One test holds the key and the indent.** A test under `test/reconcile/` asserts that `.changeset/config.json` sets `prettier` to `false`, and that no `<!--` line in `CHANGELOG.md` or any `packages/*/CHANGELOG.md` is indented past the content indent of the list item above it. The second assertion fails on the files at `main` today and passes after the repair, so a future formatter that indents the blocks again fails CI on the release PR.

### Kept behaviour

- The changelog generator — `.changeset/changelog-functions.js` (the backtick protection around `getReleaseLine`) and its `repo` option; the config's `changelog` entry is unchanged.
- The version sequence — `pnpm run version` in `package.json` keeps `bump-skill-versions.sh`, `changeset version` and `sync-versions.sh` in that order, with the tidy step added between the last two; the release workflow step `version: pnpm run version` at `.github/workflows/release.yml:121` is unchanged.
- The new section's shape — one blank line after each heading and empty blank lines inside entries, as prettier writes it today (`CHANGELOG.md:3-7`).
- The self-attribution strip — `.dev/scripts/sync-versions.sh:36-44` reads `.changelog[1].repo` from `.changeset/config.json`; a new top-level key does not change that read.
- The release-head rule — `packages/domain/src/rules/release-head.ts:70` matches `CHANGELOG.md` and any `packages/<name>/CHANGELOG.md` by path; their content does not change its answer.
- Every entry's text — the repair moves whitespace in the deep blocks only.

## Slices

### A release keeps old changelog lines

- `bug/a-release-keeps-old-changelog-lines` — `.changeset/config.json` sets `"prettier": false`; `scripts/tidy-changelog-head.ts` tidies the section between the first and second `## ` headings of each changelog it is given (lines of only spaces emptied, one blank line after each `## ` and `### ` heading, runs of blank lines turned into one, fenced code left as it is), and `pnpm run version` runs it on `CHANGELOG.md` and every `packages/*/CHANGELOG.md` after `changeset version`; each comment block in `CHANGELOG.md` and `packages/board/CHANGELOG.md` whose opener is indented 20 spaces or more moves left to the content indent of the list item above it (its `- ` marker's column plus 2), with the keys inside keeping their relative indent; a test under `test/reconcile/` asserts the key, runs the tidy step on a fixture with the shape `changeset version` writes without prettier, including an entry with a fenced code block that holds two blank lines in a row and a line starting `### `, and checks the result, that the fence is unchanged and that a second run changes nothing, and asserts that no `<!--` line in `CHANGELOG.md` or any `packages/*/CHANGELOG.md` is indented past the content indent of the list item above it; a changeset `'plot': patch` with a `plan:` line and no `bumps:` block <!-- builds: tidyChangelogHead, a step that tidies the new changelog section --> <!-- tests: the new test fails at origin/main (26 deep openers) and passes on the branch; git diff -w origin/main -- CHANGELOG.md packages/board/CHANGELOG.md reports no line; a local `pnpm run version` run in a scratch worktree with one changeset for each of `plot`, `@plot-pm/board` and `@plot-pm/domain` (a `pr:` line in each summary, so the generator can look the PR up) adds lines only to all three changelogs, and each added section has one blank line after each heading, no two blank lines in a row and no line of only spaces --> → #4452

## Notes

- 2026-12-29: planned at jwloka's request from #4439. The plan turns off the changesets prettier pass and repairs the deep blocks once, with one slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR.
- 2026-12-29: the hand review of #4449 found HIGH 0, MEDIUM 1, LOW 1. A run with prettier off confirmed F1: the new section loses its blank lines after headings and gains blank-line stacks and lines of 2 spaces. The plan adds the tidy step, its test and the shape check in the dry run, and the `Shape:` line names every file.
- 2026-12-29: the second hand review of #4449 found HIGH 0, MEDIUM 1, LOW 1. The tidy step now runs on every `packages/*/CHANGELOG.md` (F3: `packages/domain/CHANGELOG.md` was left out) and leaves fenced code as it is (F4); the `release-head.ts` line now says what it matches.
