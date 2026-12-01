# A written gate is verified where it runs

> `plot-install-hooks.sh --verify` answers `missing` with the path for every written gate command whose script does not exist, and the installer writes a repository-relative gate only where the skills are vendored at that path.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3793
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3799 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/a-written-gate-is-verified-where-it-runs`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- `plot-install-hooks.sh --verify` reports a gate entry in `.claude/settings.json` whose script does not exist as `missing <path>` and exits 3. It no longer reports `verified` because a copy of the gate exists beside the installer.
- `plot-install-hooks.sh` writes a `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/<gate>` entry only where that script exists in the repository. Elsewhere it names the plugin route and writes nothing.

<!-- Board impact: none. The plan format, the template, the docs/plans layout and the board's inputs do not change; one helper script and its contract tests change. -->

## Motivation

The simulated second-operator run of 2026-11-30 (`docs/runs/2026-11-30-adoption-guide-simulated-run.md:57`, step 3) copied the plugin from an archive instead of a marketplace install. `/plot-init` (`skills/plot-init/SKILL.md:753-755`) ran the installer, which wrote `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/plot-gates.sh` (`gate_command`, `skills/plot/scripts/plot-install-hooks.sh:144-146`). The project has no `skills/` directory, so the hook command names a file that does not exist, and Claude Code reads the exit of a missing script as non-blocking (`plot-install-hooks.sh:390-394`). `--verify` printed `verified` and exited 0.

The cause is `gate_path` (`plot-install-hooks.sh:252-259`): it drives the written path where that file exists, else the sibling `$script_dir/<gate>` beside the installer. The 2026-09-25 fix (`:205-226`) added the written reading and kept the sibling one so that a plugin install, where `${CLAUDE_PLUGIN_ROOT}` is unset during a hand run, stays green. So `--verify` answers `verified` whenever the written script is absent and the installer that runs `--verify` has the gate scripts beside it. That is the case for every copied, not installed, plugin: the installer runs from the copy. The contract test `--verify still verifies a plugin install, where only the sibling holds the script` (`test/reconcile/install-hooks.test.mjs:557-572`) pins this behaviour.

The write side has the same gap: the installer writes repository-relative entries for every install, including a marketplace install that already gets its gates from `hooks/hooks.json` (`${CLAUDE_PLUGIN_ROOT}`). There the written entries are inert.

## Design

### Approach

- **One reading per written command.** `--verify` resolves each Plot entry in `.claude/settings.json` to a path (`written_path`). Where that file does not exist, the gate reads `missing <path>`, the verdict is `unverified` and the exit is 3, whatever the sibling holds. The sibling is driven only for a gate whose written entry is `${CLAUDE_PLUGIN_ROOT}`-rooted, which `[question-plugin-route]` settles.
- **The installer decides the write, not the skill.** Before it writes, `plot-install-hooks.sh` tests `$root/skills/plot/scripts/<gate>` for each missing gate. Where every script exists, it writes as today. Where one does not, it writes nothing and prints one line that names the plugin route (`/plugin install`, whose `hooks/hooks.json` registers the gates) and the vendoring path. The outcome word is `present`-like and exits 3, per `[question-outcome-word]`. `/plot-init` reports that line and continues, as it already does for `unverified` (`skills/plot-init/SKILL.md:807-809`).
- **`--check` answers the same.** `--check` reports the write it would refuse, so `/plot-init` can show it before it asks.
- **The plot-init prose follows the script.** `skills/plot-init/SKILL.md:758-790` states that the installer writes a repository-relative gate only for vendored skills, and that a plugin install takes its gates from the plugin. The skill's version bump goes in the changeset `bumps:` block.
- **Tests replace the pinned behaviour.** The test at `install-hooks.test.mjs:557` changes to expect `missing`; new tests cover the refused write and `--check`.

### Open Questions

- [ ] `[question-plugin-route]` How does `--verify` treat a marketplace install with no written entry? Recommended: report each gate as `unprobed` with the reason "registered by the plugin's hooks/hooks.json, which a settings.json probe cannot prove", and only where the installer's plugin root equals an `installPath` in `~/.claude/plugins/installed_plugins.json`. Elsewhere an unregistered gate stays `unverified` (`plot-install-hooks.sh:378-381`). A copied plugin has no such record, so it can never read as a plugin install.
- [ ] `[question-outcome-word]` Which word does the refused write print? Recommended: `present`, exit 3, because the vocabulary is `plot-install-commit-record.sh`'s (`plot-install-hooks.sh:11-14`) and a fourth word for "not written" is drift. The line names both routes.
- [ ] `[question-missing-word]` Is `missing` a new per-gate word or a reason under `unverified`? Recommended: a per-gate word in the report (`missing     plot-gates.sh — <path> does not exist`), with the overall verdict `unverified`, so the three verdict words stay unchanged.
- [ ] `[risk-existing-entries]` Repositories that adopted before this fix hold inert entries. Recommended: `--verify` now reports them as `missing`, which is the true answer; the line names the entry to remove, and the installer removes nothing it did not write in this run.

## Slices

### Verify the written path

- `bug/a-written-gate-is-verified-where-it-runs` — `--verify` answers `missing` with the path for every written command whose script does not exist, and the installer writes a repository-relative gate only where the skills are vendored at that path, else names the plugin route and writes nothing <!-- builds: a missing reading in plot-install-hooks.sh --verify and a vendoring check before its write --> <!-- tests: contract tests in test/reconcile/install-hooks.test.mjs that a project with no skills/plot/scripts/ and a written entry reads missing with the path and exits 3 although the sibling holds the gate; that the install and --check write nothing there and name the plugin route; that a vendored project still reads written and verified; and that a ${CLAUDE_PLUGIN_ROOT} entry follows question-plugin-route --> → #3810

## Notes

Created on 2026-11-30 from issue #3793, for the sprint fleet-runs-safely-alone.
