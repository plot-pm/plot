## Implementation brief — a-release-keeps-old-changelog-lines (slice: A release keeps old changelog lines)

- **Plan (canonical):** `docs/plans/2026-12-29-a-release-keeps-old-changelog-lines.md` on `main`
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4449 merged
- **Branch:** `bug/a-release-keeps-old-changelog-lines` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`)

This is the plan's only slice, and a Should item of the sprint `holds-and-releases-run-clean`. Nothing waits on it.

### What to build

#4439: each release run re-indents the old `<!-- plan: … -->` and `<!-- bumps: … -->` comment blocks in the changelogs by 2 more spaces. The 3.3.1 release commit `ded9a8b99` changed `CHANGELOG.md` +151 −77 (+74 −0 with `git diff -w`) and `packages/board/CHANGELOG.md` +78 −68 (+10 −0 with `-w`). Some blocks now sit about 100 spaces deep and render as code blocks.

The cause is the prettier 2.8.8 copy that `@changesets/apply-release-plan` 7.1.0 runs over every changelog it writes (`writeFormattedMarkdownFile`, used where `config.prettier !== false`). `.changeset/config.json` sets no `prettier` key, so changesets reads it as `true`. That pass is not idempotent on these blocks: on `CHANGELOG.md` at `c4150afff^`, one pass moved the first deep opener from 96 to 98 spaces and a second pass to 100, changing the same 77 lines each time.

Turn the pass off, tidy the new section with a small step of our own, and repair the old blocks once. The plan is canonical; this brief orients.

### The decisions the plan settles — do not re-derive them

**`[decision-changesets-prettier-off]` `"prettier": false` in `.changeset/config.json`.** `@changesets/config` 3.1.3 accepts the key as a boolean. Do not pin, patch or wrap prettier: the copy is a transitive dependency of `@changesets/apply-release-plan`, and a pass that re-indents on every run stays a defect at any version. `.dev/scripts/sync-versions.sh:36-44` reads `.changelog[1].repo` from the same file with `jq`; a new top-level key does not change that read.

**`[decision-tidy-the-new-section]` `scripts/tidy-changelog-head.ts` tidies only what the run adds.** Measured 2026-12-29 in a scratch worktree with `"prettier": false`: `changeset version` added lines only (`CHANGELOG.md` +16 −0, board +9 −0), but the new section had no blank line between `## 3.3.3` and `### Patch Changes`, 3 blank lines before the first entry, and a line of 2 spaces for each blank line inside an entry. Today's shape, which the step must produce, is at `CHANGELOG.md:3-7`: one blank line after each heading and empty blank lines.

- The step takes changelog paths as arguments. In each file it works only on the lines from the first `## ` heading up to (not including) the second `## ` heading, or to the end of the file where there is no second `## ` heading. A file with no `## ` heading stays as it is. The title line is `# …`, one `#`, so it is never a `## ` heading.
- **This differs from the plan text, on purpose (review 3 of #4449, F5).** The plan says a file with fewer than two `## ` headings stays as it is. A package's first changelog, which `changeset version` writes as `# <name>` plus one section, has exactly one `## ` heading, so that rule would skip the only section it exists to tidy, and no later run would reach it. Follow this brief: one `## ` heading means tidy to the end of the file.
- In that section: empty each line that holds only spaces; put exactly one blank line after each `## ` and `### ` heading; turn each run of blank lines into one.
- Leave every line from a fence marker to its closing marker as it is, the markers included. A fence marker is a line whose first non-space characters are ` ``` ` or `~~~`. The generator writes a summary's fenced code into the entry indented 2 spaces (`test/reconcile/changelog-backtick-refs.test.ts:57-58`).
- It changes no text and no indent of a non-blank line. A second run changes nothing.
- Write it as a `.ts` file under `scripts/`, run with `node` (type stripping). `scripts/tsconfig.node-ts.json` already includes `scripts/**/*.ts`, so it is typechecked under `strict`. Functions are arrows. Export the pure function that tidies one file's text (the plan's `builds:` names it `tidyChangelogHead`) so the test can call it without the filesystem, and keep the file reading and writing in a small CLI part.
- Prettier on the new section alone was rejected: it keeps the formatter that caused the bug in the release path.

**`pnpm run version`** becomes `bash .dev/scripts/bump-skill-versions.sh && changeset version && node scripts/tidy-changelog-head.ts CHANGELOG.md packages/*/CHANGELOG.md && bash .dev/scripts/sync-versions.sh`. The glob covers `packages/domain/CHANGELOG.md` (`@plot-pm/domain`, private, 0.3.5), which `changeset version` also writes; the second plan review found that it was missing. The release workflow step `version: pnpm run version` (`.github/workflows/release.yml:121`) does not change.

**`[decision-repair-to-item-indent]` One whitespace-only repair of the old blocks.** (A comment block 4 or more spaces past its item's content indent after a blank line renders as code; the plan's Motivation says "more than 4", which review 3 flagged as F6. The test is stricter either way: no opener past the content indent.) For each `<!--` opener indented 20 spaces or more in `CHANGELOG.md` and `packages/board/CHANGELOG.md`, find the list item above it: the nearest line above that starts with spaces and `- `. The target indent is that marker's column plus 2. Move every line of the comment block, opener to `-->`, left by (opener indent − target), so the keys inside keep their relative indent. Measured at `main`: 12 openers in `CHANGELOG.md` and 14 in the board changelog; the target is 2 for 25 of them and 4 for one under a nested item in the board changelog.

- Do **not** use "the nearest non-blank line above" as the reference. At `CHANGELOG.md:13654` that line is a lazy continuation at indent 0 inside an item that starts at 2; the block below it at `:13656` belongs at 2.
- No other comment opener in any changelog sits past its item's content indent, so nothing else moves. `packages/domain/CHANGELOG.md` needs no repair.
- Do the repair with a one-off script in your scratch space and commit only the result. `git diff -w origin/main -- CHANGELOG.md packages/board/CHANGELOG.md` must report no line.

**`[decision-test-holds-both]` One test under `test/reconcile/`.** It asserts:

- `.changeset/config.json` sets `prettier` to `false`.
- The tidy function, on a fixture in the shape measured above (no blank after `## x.y.z`, 3 blank lines before the first entry, 2-space blank lines inside an entry, and an entry with a fenced code block that holds two blank lines in a row and a line starting `### `), returns today's shape; the fenced block is byte for byte unchanged; a second fixture with only a `# <name>` title and one `## ` section in the same untidy shape is tidied too (F5); a text with no `## ` heading comes back unchanged; lines after the second `## ` heading are unchanged; a second run returns the same text.
- No `<!--` line in `CHANGELOG.md` or any `packages/*/CHANGELOG.md` is indented past the content indent of the list item above it. This assertion must fail at `origin/main` (26 openers) and pass on the branch; run it against `origin/main`'s files once to see it fail.

Rules carried over: absent is not false; read the exit code, not the emptiness; new functions are arrows in tests too.

### Done when

The plan's slice line is the specification. The assertions a naive change would pass without:

- **The fence case in the fixture.** Catches a tidy step that collapses blank lines or adds a blank line after a `### ` line inside a code block.
- **The lines after the second `## ` heading are unchanged.** Catches a step that tidies the whole file, which would re-create the churn this slice removes.
- **The one-section fixture.** Catches the plan's original rule, which leaves a new package's first changelog untidy for good.
- **The idempotence check.** Catches a step that adds a blank line after a heading on every run.
- **The list-item reference in the repair.** Catches the block at `CHANGELOG.md:13656` moved to indent 0.
- **The trial run.** In a scratch worktree (not your desk), add one changeset each for `plot`, `@plot-pm/board` and `@plot-pm/domain`, each summary starting with a line `pr: 4446` so `@changesets/changelog-github` can look the PR up without your commit on GitHub, commit them, and run `GITHUB_TOKEN=$(gh auth token) pnpm run version`. `git diff` must show added lines only in all three changelogs, and each new section must have one blank line after each heading, no two blank lines in a row and no line of only spaces. Report the `git diff --numstat` in the PR body. Remove the scratch worktree afterwards.

Plus: a changeset `'plot': patch`, description first, then a comment block with `plan: docs/plans/2026-12-29-a-release-keeps-old-changelog-lines.md` and no `bumps:` block; run `./scripts/check-changeset-packages.sh`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses growth of shell under `skills/`; this slice touches no `.sh` file under `skills/`. `scripts/check-js-allowlist.sh` refuses a new `.js`/`.mjs` file, so the step is `.ts`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `.changeset/config.json`, the `version` script line in `package.json`, `scripts/tidy-changelog-head.ts`, the whitespace of the deep comment blocks in `CHANGELOG.md` and `packages/board/CHANGELOG.md`, one new test file under `test/reconcile/`, and one changeset. It changes no entry text and no other changelog line, and it does not touch `.changeset/changelog-functions.js` or `.dev/scripts/*.sh`.

Other work of the sprint `holds-and-releases-run-clean` is planned but not in flight: #4441, #4417 and #4416 (Should), #4431 and #4422 (Could). Issue #4450 (approve flow lift advice) touches `packages/domain/src/workflows/approve.ts` and has no plan yet. None of these touches the files above.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
