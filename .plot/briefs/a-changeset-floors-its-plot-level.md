## Implementation brief — a-changeset-floors-its-plot-level

- **Plan (canonical):** docs/plans/2026-12-11-a-changeset-floors-its-plot-level.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4155 merged
- **Branch:** `bug/a-changeset-floors-its-plot-level` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the declared channel (`Review: pr`)

One slice, nothing above it, no `waits:` line.

### What to build

A changeset can declare `minor` skill bumps under `'plot': patch` and pass CI. Release PR #4116 computed 2.45.1 against the sprint's declared 2.46.0 for that reason, and a person raised `.changeset/the-board-serves-under-a-path.md` to `'plot': minor` by hand in #4149. CLAUDE.md "Versioning" already states the floor ("at least as high as the largest skill bump"); no gate holds it.

Build the gate on top of what exists:

- `parseChangeset` (`packages/domain/src/rules/changeset.ts`) reads frontmatter package names and drops the level. Add `levels: Record<string, string>` to `ChangesetParts`, read from the same frontmatter lines that yield `packages`, with quotes stripped from the name and from the value. Both return branches of `parseChangeset` need the field, including the no-frontmatter branch (empty record).
- `ChangesetParts.bumps` already carries the `bumps:` block levels. Do not re-parse them.
- `checkChangeset(text, workspacePackages)` gains a third parameter, the root package name, and a refusal `plot-level-below-bumps` added to `ChangesetRefusal`. Detail names the skill, the skill's level and the package level.
- `scripts/check-changeset-packages.sh` hands the rule the root name and adds an `explain` entry that prints the repair: raise the frontmatter level to the skill's level. The `::error file=` annotation already names the file.
- CLAUDE.md "Versioning" names the check beside the sentence at the end of that section ("at least as high as the largest skill bump"). Regenerate the mirror with `./scripts/check-agents-md.sh --write`.
- Update the TSDoc of `ChangesetParts`, `checkChangeset` and `ChangesetRefusal`. State behaviour only; reasoning goes in the commit message (the domain package's TSDoc rule).

### Decisions the plan settles — do not re-derive them

- **The rule lives in `checkChangeset`, not in the script.** The script has no tests; the domain runs under a 100% coverage gate. The script stays a reader that turns refusals into exit codes, and it keeps its single `if`.
- **The root name is a parameter and is not hardcoded.** The script today builds `valid` from the root `package.json` plus `packages/*/package.json` and runs `sort -u`, so the root name is not distinguishable in `valid`. Read the root name separately (`node -pe "require('./package.json').name"` already runs for the root) and pass it in as its own env variable. Read it from the root being checked, since the script takes an optional root argument for fixtures; import the rule from the script's own repository, as the existing code does.
- **Order is `patch < minor < major`.** The floor is the highest level in `bumps:`. A level outside those three words (a typo in a `bumps:` line) compares as absent and is not this rule's business; the existing skill-name check stays where it is.
- **Per changeset.** Changesets takes the highest level across all pending changesets, so each changeset holding its own floor makes the release hold it. Do not aggregate across files.
- **A missing root entry reads as no level and is refused under the same name, level shown as `none`.** This is plan open question `[question-absent-level]`; its recommendation is "refuse", because a skill bump with no plugin bump ships a skill version the plugin never announces, which is the measured defect. Implement the recommendation. A changeset with no skill bumps at all passes whatever its frontmatter says.
- **Hard failure from the first run, no allowed count.** `[question-ratchet]`. `.changeset/` held no pending changeset on `origin/main` at `ca979a6b9` (only README, `_template`, `changelog-functions.js`, `config.json`). Re-measure with `ls .changeset` after you branch; if a pending file exists and would fail, fix that file in this slice rather than adding a ratchet.
- Alternatives rejected: a check inside `.dev/scripts/bump-skill-versions.sh` (it applies bumps at release time, after CI is green, and leaves the plugin version alone by design); a check in CI YAML (a second implementation of a rule the domain already owns).

Rules carried over unchanged: read the refusal, not whether stdout is empty; absent is not false (an absent level is `none`, refused only where a skill bump exists); the description-first order rule and the `OPEN`/`CLOSE` assembled-marker trick in `changeset.test.ts` — write a literal comment-open marker inside a fixture and tools that read the file as markdown see an open comment.

### Done when

The plan's `## Done when` / test list is the specification. Tests that fail before the change:

- `packages/domain/test/changeset.test.ts`:
  - `'plot': patch` with a `minor` skill bump is refused `plot-level-below-bumps` with the skill, `minor` and `patch` in the detail. Fails before: no such refusal.
  - `'plot': minor` with a `minor` bump passes; `'plot': minor` with a `patch` bump passes; `'plot': major` with a `minor` bump passes. These catch an implementation that compares for equality or ignores order.
  - No root entry (only `'@plot-pm/board'`) with a `patch` bump is refused with level `none`.
  - A mixed block refuses on its highest level and names that skill. This catches an implementation that checks the first skill only.
  - A block with no skills passes.
  - `parseChangeset` returns `levels` with quotes stripped, for single and double quotes.
  - The existing `wellFormed` fixture (`'plot': patch` with `plot: patch`) must still pass.
- `test/reconcile/changeset-level-floor.test.mjs`: against a fixture root, the script exits 1 and prints the file, both levels and the skill for `'plot': patch` with a `minor` bump, and exits 0 for `'plot': minor` with a `minor` bump. Model the fixture on `test/reconcile/changeset-link-count.test.mjs`. Create temp directories with `mkdtempSync` and remove them by the exact name it returned.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints (resolve the path from the repo root); the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Run `./scripts/check-changeset-packages.sh` and `./scripts/check-agents-md.sh` locally. Add a changeset for this PR (`'plot': patch`, description first, `bumps:` block last, `plan:` line inside the block). Raise the frontmatter level if the change touches a skill and bumps it above patch — this very rule applies to your own changeset. Do not commit rebuilt bundles (`scripts/check-no-bundle-diff.sh`).

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `scripts/check-changeset-packages.sh`, which lies outside `skills/`, so the gate does not count it; if you touch any `.sh` file under `skills/`, pay for growth in the same change. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>` for cross-cutting changes.

### Scope guard

This branch owns `packages/domain/src/rules/changeset.ts`, `packages/domain/test/changeset.test.ts`, `scripts/check-changeset-packages.sh`, `test/reconcile/changeset-level-floor.test.mjs`, the "Versioning" section of CLAUDE.md with its regenerated AGENTS.md, and the changeset file. Do not change `.dev/scripts/bump-skill-versions.sh`, `.dev/scripts/sync-versions.sh`, the board, the plan format or the sprint file. Other slices touching these paths: none known at dispatch; `git log origin/main -- packages/domain/src/rules/changeset.ts scripts/check-changeset-packages.sh` is the check.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
