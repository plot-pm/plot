# A release keeps old changelog lines

> `changeset version` writes both changelogs without a prettier pass, so a release run adds its new entries and changes no existing line. The comment blocks that earlier runs indented are put back under their list items, where Markdown hides them.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4439
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one config key and a one-time whitespace repair of two changelogs, `.changeset/config.json`, `CHANGELOG.md` and `packages/board/CHANGELOG.md`; nobody special

## Changelog

- A release run no longer re-indents the old comment blocks in `CHANGELOG.md` and `packages/board/CHANGELOG.md`, so the release PR shows only the new entries. The comment blocks that earlier releases indented are hidden again when the changelogs are rendered.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to .changeset/config.json, the two changelogs, one test and one changeset. -->

## Motivation

#4439 measured the 3.3.1 release commit `ded9a8b99` (release PR #4413): `CHANGELOG.md` +151 −77, and +74 −0 with `git diff -w`; `packages/board/CHANGELOG.md` +78 −68, and +10 −0 with `git diff -w`. Every deleted line is a whitespace-only re-indent of a `<!-- plan: … -->` or `<!-- bumps: … -->` block. The hand review of the 3.3.2 release PR #4443 found the same churn as F1.

- **The cause.** `pnpm run version` runs `changeset version`, and `@changesets/apply-release-plan` 7.1.0 writes each changelog through `writeFormattedMarkdownFile`. Where `config.prettier !== false`, that function formats the whole file with the bundled prettier 2.8.8 (`apply-release-plan.cjs.js:339` and `:477-480`). `.changeset/config.json` sets no `prettier` key, and `@changesets/config` 3.1.3 reads an absent key as `true` (`changesets-config.cjs.js:358`).
- **Each pass adds 2 spaces.** Measured on `CHANGELOG.md` at `c4150afff^` (before the 3.3.2 release): one prettier 2.8.8 pass with the markdown parser changes 77 lines and moves the first deep comment opener from 96 to 98 spaces; a second pass changes the same 77 lines again and moves it to 100. The pass is not idempotent on these blocks, so the indent grows with every release.
- **The deep blocks.** At `main` today, `CHANGELOG.md` holds 12 comment openers indented 20 spaces or more (77 lines in those blocks), and `packages/board/CHANGELOG.md` holds 14 (69 lines). The first sits at `CHANGELOG.md:9925`, 98 spaces deep, under the #747 entry. A block indented more than 4 spaces past its list item after a blank line renders as a code block that shows the comment text.
- **No other formatter.** The repository has no prettier config and no other step that formats the changelogs. `.dev/scripts/sync-versions.sh:36-44` only removes the self-attribution text from `CHANGELOG.md`.

## Design

### Approach

- **`[decision-changesets-prettier-off]` Turn off the changesets prettier pass.** `.changeset/config.json` gets `"prettier": false`, a key that `@changesets/config` 3.1.3 validates as a boolean (`changesets-config.cjs.js:303`). `apply-release-plan` then writes the prepended entries as the changelog generator returns them and leaves the rest of the file byte for byte. The entry shape does not depend on prettier: `@changesets/changelog-github` already writes each entry as `- …` with its continuation lines indented 2 spaces, which is the shape of every entry at 2 spaces in the files today. Pinning or patching prettier was rejected: the bundled version is a transitive dependency of `@changesets/apply-release-plan`, and a pass that is not idempotent on this input stays a defect at any pin.
- **`[decision-repair-to-item-indent]` Put each deep block back under its item.** Each line of a comment block whose opener is indented 20 spaces or more moves left by the same number of spaces, so the opener sits at the content indent of the list item above it (the column of its `- ` marker plus 2), and the keys inside keep their relative indent. Measured at `main`: that target is 2 for 25 deep blocks and 4 for one block under a nested item in `packages/board/CHANGELOG.md`. The nearest non-blank line is the wrong reference: the block at `CHANGELOG.md:13656` sits under a lazy continuation line at indent 0 (`:13654`), inside the item that starts at 2. No other comment opener in either file sits past its item's content indent, so nothing else moves. The repair changes whitespace only, so `git diff -w` of the repair commit reports no line for either file.
- **`[decision-test-holds-both]` One test holds the key and the indent.** A test under `test/reconcile/` asserts that `.changeset/config.json` sets `prettier` to `false`, and that no `<!--` line in either changelog is indented past the content indent of the list item above it. The second assertion fails on the files at `main` today and passes after the repair, so a future formatter that indents the blocks again fails CI on the release PR.

### Kept behaviour

- The changelog generator — `.changeset/changelog-functions.js` (the backtick protection around `getReleaseLine`) and its `repo` option; the config's `changelog` entry is unchanged.
- The version sequence — `pnpm run version` in `package.json` (`bump-skill-versions.sh`, `changeset version`, `sync-versions.sh`) and the release workflow step `version: pnpm run version` at `.github/workflows/release.yml:121`.
- The self-attribution strip — `.dev/scripts/sync-versions.sh:36-44` reads `.changelog[1].repo` from `.changeset/config.json`; a new top-level key does not change that read.
- The release-head rule — `packages/domain/src/rules/release-head.ts:70` names both changelog paths; their content does not change its answer.
- Every entry's text — the repair moves whitespace in the deep blocks only.

## Slices

### A release keeps old changelog lines

- `bug/a-release-keeps-old-changelog-lines` — `.changeset/config.json` sets `"prettier": false`; each comment block in `CHANGELOG.md` and `packages/board/CHANGELOG.md` whose opener is indented 20 spaces or more moves left to the content indent of the list item above it (its `- ` marker's column plus 2), with the keys inside keeping their relative indent; a test under `test/reconcile/` asserts the key and that no `<!--` line in either changelog is indented past the content indent of the list item above it; a changeset `'plot': patch` with a `plan:` line and no `bumps:` block <!-- builds: no new element; one config key, a whitespace repair and one test --> <!-- tests: the new test fails at origin/main (26 deep openers) and passes on the branch; git diff -w origin/main -- CHANGELOG.md packages/board/CHANGELOG.md reports no line; a local `changeset version` dry run in a scratch clone with one changeset prepends the new entry and leaves every existing changelog line unchanged (git diff shows only added lines) -->

## Notes

- 2026-12-29: planned at jwloka's request from #4439. The plan turns off the changesets prettier pass and repairs the deep blocks once, with one slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR.
