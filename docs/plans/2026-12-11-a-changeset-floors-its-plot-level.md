# A changeset floors its plot level

> `scripts/check-changeset-packages.sh` checks package names and description order and never compares levels, so a changeset that bumps skills to `minor` under `'plot': patch` passes CI and the release PR computes a patch version; the rule reads the frontmatter levels and refuses a `plot` level below the highest level of the changeset's own `bumps:` block, naming the file, both levels and the skill.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #4153
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- `checkChangeset` refuses `plot-level-below-bumps` for a changeset whose frontmatter level for the root package is lower than the highest level in its `bumps:` block. The refusal names the skill, both levels and, through the script, the file.
- `scripts/check-changeset-packages.sh` prints the repair: raise the frontmatter level to the skill's level.
- CLAUDE.md "Versioning" names the check beside the sentence that already states the floor.

<!-- Board impact: none on the plan format, the template, the board or the `docs/plans` layout. The change touches a CI gate, a domain rule and a contract test. -->

## Motivation

CLAUDE.md "Versioning" states that the plugin version is "at least as high as the largest skill bump" in a release. No gate holds that sentence. `changeset version` sets the `package.json` version from the frontmatter levels alone, `.dev/scripts/bump-skill-versions.sh` applies the `bumps:` block to each skill's `metadata.version` and leaves the plugin version alone, and `.dev/scripts/sync-versions.sh` copies the `package.json` version to the two plugin metadata files.

Measured 2026-12-11 on release PR #4116: the pending changesets declared `minor` skill bumps and every frontmatter said `'plot': patch`, so the release computed 2.45.1 against the sprint's declared 2.46.0. PR #4149 (`5a3be3433`) raised `.changeset/the-board-serves-under-a-path.md` to `'plot': minor` by hand, and the release then computed 2.46.0.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11. The issue holds and no merged PR since 2026-12-10 adds a level check:

- `parseChangeset` (`packages/domain/src/rules/changeset.ts`) reads package names from the frontmatter and drops the level. `ChangesetParts.bumps` already carries the skill levels from the `bumps:` block.
- `checkChangeset` returns `unknown-package` and `no-description` only.
- `scripts/check-changeset-packages.sh` hands the rule the workspace package names and the file text, and maps each refusal to a message in its `explain` table.
- #4149 repaired one changeset by hand and added no gate.
- `.changeset/` holds no pending changeset on `origin/main` after the 2.46.0 release, so the new refusal fails no file in flight.

## Design

### Approach

- **`[decision-parse-levels]` `parseChangeset` returns the frontmatter level per package.** `ChangesetParts` gains `levels: Record<string, string>`, read from the same frontmatter lines that yield `packages`, with quotes stripped from the name and the value. `packages` keeps its order and meaning.
- **`[decision-one-rule]` The rule lives in `checkChangeset`.** It gains the refusal `plot-level-below-bumps`, and `scripts/check-changeset-packages.sh` stays a reader that translates refusals into exit codes. `checkChangeset` takes the root package name as a third parameter, because the rule must not hardcode `plot`; the script passes the name it already reads from the root `package.json`.
- **`[decision-order]` Levels order `patch < minor < major`.** The floor is the highest level in `bumps:`. A level outside the three words (a typo in a `bumps:` line) is not this rule's business and compares as absent; the script's existing skill-name check stays where it is.
- **`[decision-per-changeset]` The check is per changeset.** Changesets takes the highest level across all pending changesets, so each changeset that holds its own floor makes the release hold it.
- **`[decision-detail]` The refusal detail names the skill, the skill's level and the package level.** The script adds the file through its existing `::error file=` annotation. A missing frontmatter entry for the root package reads as no level and is refused under the same name, with the level shown as `none`.

### Open Questions

- [ ] `[question-absent-level]` A changeset with skill bumps and no entry for the root package at all (only `'@plot-pm/board'`) contributes no plot bump. Does it refuse as `none` below the lowest skill level, or only when a level exists and is too low? Recommendation: refuse. A skill bump with no plugin bump ships a skill version the plugin version never announces, which is the same defect as the measured one.
- [ ] `[question-patch-floor]` A `patch` skill bump under `'plot': patch` passes by the order. The slice confirms no changeset mixes a `patch` skill bump with a missing frontmatter entry in the template (`.changeset/_template` carries both `'plot': patch` and `plot: patch`). Recommendation: keep the template as is.
- [ ] `[question-ratchet]` The refusal is a hard failure from the first run. `.changeset/` holds no pending file on `origin/main`, so no ratchet is needed. The slice re-measures the pending count when it branches. Recommendation: hard failure, no allowed count.

## Slices

### The changeset check compares levels

- `bug/a-changeset-floors-its-plot-level` — `parseChangeset` reads frontmatter levels and `checkChangeset` refuses `plot-level-below-bumps`; the script explains the repair; CLAUDE.md "Versioning" names the check <!-- builds: levels in ChangesetParts and the refusal in packages/domain/src/rules/changeset.ts, the root-name argument and the explain entry in scripts/check-changeset-packages.sh, the sentence in CLAUDE.md "Versioning" with its AGENTS.md mirror --> <!-- tests: tests that fail before the change. packages/domain/test/changeset.test.ts: a changeset with 'plot': patch and a minor skill bump is refused plot-level-below-bumps with the skill, minor and patch in the detail (fails before: no such refusal); 'plot': minor with a minor bump passes; 'plot': minor with a patch bump passes; 'plot': major with a minor bump passes; no root entry with a patch bump is refused with level none; the mixed block refuses on its highest level and names that skill; a block with no skills passes; parseChangeset returns levels with quotes stripped. test/reconcile/changeset-level-floor.test.mjs: against a fixture root, the script exits 1 and prints the file, both levels and the skill for 'plot': patch with a minor bump, and exits 0 for 'plot': minor with a minor bump --> → TBD

## Notes

Created on 2026-12-11 from issue #4153. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

One slice, because the parser change, the rule and the script message are one behaviour and the tests need all three.

The check enforces a sentence CLAUDE.md already states, so the slice amends no rule. The AGENTS.md mirror regenerates with `./scripts/check-agents-md.sh --write`.

**Docs to update:** the TSDoc of `ChangesetParts`, `checkChangeset` and `ChangesetRefusal`; the "Versioning" section of CLAUDE.md.

**Proposed MoSCoW tier:** Should. The defect misleads a person and nearly shipped 2.46.0 as 2.45.1; it loses no work, merges nothing wrongly and does not block the fleet.
