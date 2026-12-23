# Every Plot entry runs the installed plugin

> PR #4133 made the board resolve its artifact from the installed plugin that `installed_plugins.json` names; five other entries still read the marketplace checkout, a registry of any scope, or a copy path baked at start time, so a session can run unreleased or superseded Plot code; every entry must resolve the install through one domain rule and one bundle, and a caller that is not the applicable install must say so.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:**
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4193 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/the-install-rule-answers-through-one-bundle`
- **Started:** 2026-12-12, Jan Wloka, `bug/dispatch-and-hooks-ask-the-install-bundle`
- **Started:** 2026-12-12, Jan Wloka, `bug/launchers-name-the-installed-plugin`
- **Started:** 2026-12-12, Jan Wloka, `bug/a-gate-refuses-marketplace-paths`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- `applicablePlotInstall` answers `{scope, installPath, version}`, and one bundle, `plot-plugin-install.mjs`, answers `{installPath, scope, version, registry}` for shell and TypeScript callers.
- `docs/adoption-guide.md` and the `plot-fleet` sample name the installed copy under `~/.claude/plugins/cache/`, never `marketplaces/`.
- `plot-dispatch.sh` and `plot-install-hooks.sh` ask the bundle and no longer read `installed_plugins.json` themselves; a `plot@*` install of another scope or project no longer counts as present.
- The fleetd unit names the installed plugin's `installPath`, `plot-verify` reports a running bundle that is not the applicable install, and a Plot script run from `marketplaces/` refuses by name.
- `scripts/check-marketplace-paths.sh` fails when a shipped script builds a path from `marketplaces/`.

<!-- Board impact: none on the plan format, the template, or the `docs/plans` layout. The board's artifact probe changes its fallback order only; the board reads no new field. -->

## Motivation

The maintainer asked on 2026-12-12 that every use of Plot from the plugin run the installed version. No issue exists. PR #4133 (commit `3fd95e8ac`) did this for the board: `pluginArtifact` in `packages/domain/src/rules/plugin-install.ts` reads the applicable install (scope order local, project, user) and `plot-plugin-artifact.mjs` answers it. Measured 2026-12-10 with plot@plot-marketplace 2.45.0 installed, the probe answered the marketplace checkout, which tracks the marketplace's default branch.

Verified on `origin/main` at `b11720c62` on 2026-12-12. These findings hold:

- **The adoption guide names the marketplace checkout.** `docs/adoption-guide.md:36-39` sets `PLOT_SCRIPTS=~/.claude/plugins/marketplaces/plot-marketplace/skills/plot/scripts` for the checks in steps 3, 6 and 10, one sentence after it says the installed copy is the `installPath`. `skills/plot-fleet/SKILL.md:142` and `:145` print `installed: ~/.claude/plugins/marketplaces/plot-marketplace` in its sample output.
- **`plot-dispatch.sh` counts any `plot@*` install.** `plugin_registry` (`:631`), the awk reader `plugin_install_paths` (`:659`) and `implement_skill_reach` (`:719-731`) take every `installPath` under a `plot@` key, whatever its scope or `projectPath`. The `no-implement-skill` refusal therefore passes for a repository whose own install lacks `skills/plot-implement/` when another repository's install has it.
- **`plot-install-hooks.sh` reads the registry by hand.** `:224-229` runs `jq -r '.. | .installPath?'` over `$HOME/.claude/plugins/installed_plugins.json` and compares every path with the script's own plugin root, with no scope and no `projectPath` test, and it ignores `PLOT_PLUGIN_ROOT`, which `plot-dispatch.sh` and the probe honour.
- **The fleetd unit bakes the path of the copy that ran `--start`.** `plot-fleetctl.sh:136` sets `fleetd="$script_dir/board/plot-fleetd.mjs"` and the fill step writes it into `__FLEETD__` of `skills/plot/units/com.plot-pm.fleetd.plist:42`. A start from `~/.claude/plugins/cache/plot-marketplace/plot/<version>/` writes that versioned directory into the unit, and a start from `marketplaces/` writes the checkout. Nothing re-reads the registry, so the unit keeps launching the old directory after `/plugin update`.
- **verify's fallback trusts the running bundle's directory.** `installRootOf` (`packages/board/src/server/entry/verify.ts:303`) takes the installed root as three levels above the running scripts directory. The root is the applicable install only where the cache copy was launched; a run started from `marketplaces/` reports the checkout's version as the installed Plot's.
- **The board probe's fallback still prefers `marketplaces/`.** `searched` (`plugin-install.ts`) returns the first copy under `marketplaces/` before the newest by mtime, and the registry readings `unread`, `no-install` and `install-missing-artifact` all reach it.
- **`applicablePlotInstall` answers no version, and no adapter port reads the registry.** The registry is read in three places: `plugin-artifact.ts` (board entry), `gate-contract-file.ts` (adapter), and the two shell readers above.

Dropped as no longer holding: "`Worker command` and the other `*command` defaults start with a repo-relative `skills/plot/scripts/...` path". `/plot-init` writes the bare name `PLOT_UNATTENDED=1 plot-worker-loop.sh` (`skills/plot-init/SKILL.md:675`), and `plot-dispatch.sh:985-1000` resolves the bare name against its own `$script_dir`. The `*command` defaults of `/plot-init` carry no script path. Only this repository's own `## Plot Config` writes `skills/plot/scripts/plot-worker-loop.sh`, which exists here and is correct here. An operator who writes an absolute `marketplaces/` path is caught by slice 4's gate in shipped docs and by slice 3's refusal at run time.

Also already done and not repeated: `applicablePlotInstall` and `plotInstallRecords` exist since #4133, and `pluginArtifact` and `gateContractFile` call them. Slice 1 extends them and does not write them.

## Design

### Approach

- **`[decision-one-rule]` `applicablePlotInstall(records, repoRoot)` answers `{scope, installPath, version}`.** `version` is the record's `version` string, `''` where it holds none. `pluginArtifact` stays a thin caller of it. The rule stays arrow-function code with factual TSDoc in `packages/domain/src/rules/plugin-install.ts`.
- **`[decision-one-port]` One adapter port reads `installed_plugins.json`.** `ports/plugin-registry.ts` declares `read(): PortResult<unknown>`, answering the parsed registry or `unread`; `adapters/plugin-registry/` reads `<PLOT_PLUGIN_ROOT or ~/.claude/plugins>/installed_plugins.json`. `gate-contract-file.ts` and the board entry take the reading through it and no longer open the file.
- **`[decision-one-bundle]` One bundle, `plot-plugin-install.mjs`, answers `{installPath, scope, version, registry}`.** Shell scripts call it where they now read the registry. `registry` carries the existing `RegistryReading` words. A missing bundle or an unread registry answers `unread`, and a shell caller keeps its current "cannot verify, proceed" behaviour for that word and for no other.
- **`[decision-fallback-order]` The artifact search prefers the newest copy under `cache/` over `marketplaces/`.** The `marketplaces/` copy stays last, and the probe report names which one answered. [question-fallback-marketplace] asks whether it stays at all.
- **`[decision-unit-path]` The fleetd unit names the applicable install.** `plot-fleetctl.sh --start` asks the bundle for `installPath` and fills `__FLEETD__` from `<installPath>/skills/plot/scripts/board/plot-fleetd.mjs` where the registry answers `installed`; where it answers anything else, it fills from its own `$script_dir` as today and prints the registry word. `--status` reports a loaded unit whose path is not the applicable install, and `--start` on a loaded unit reloads it, as it does for a changed label. [question-unit-upgrade] asks whether a plugin update must reload the unit by itself.
- **`[decision-verify-reports]` `plot-verify` names the install source.** `installRootOf` stays the root of the running bundle. The `installed` report adds the applicable install's version and path, and a line `running bundle is not the applicable install: <running> vs <applicable>` where they differ.
- **`[decision-marketplaces-refuse]` A Plot script started from `marketplaces/` refuses and names the installed copy.** Re-executing would run a second process with a different `$script_dir` under the same operator command and hide the cause. The refusal prints `plot: running from the marketplace checkout <path>; run <installPath>/skills/plot/scripts/<name> (plot@<marketplace> <version>, <scope> scope)`. The check sits in the launcher's shared prologue and holds nothing when the registry answers `unread`, `no-install` or `install-missing-artifact`, because a machine with no install has only the checkout. [question-reexec] asks the maintainer to confirm refuse over re-exec.
- **`[decision-gate]` `scripts/check-marketplace-paths.sh` is the gate, added last.** It fails on a shipped script or skill that builds a path from `marketplaces/`, with the allowlist the domain rule and the probe's fallback need, and it joins `Local checks` and `skills/plot/scripts/README.md` if it is a helper.
- **`[decision-arrows]` Code written in these slices is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package". Shell deletions count against `scripts/check-shell-lines.sh`, which a net-negative diff satisfies.

### Open Questions

- [ ] `[question-fallback-marketplace]` Does the `marketplaces/` copy stay as the artifact search's last resort, or does the search refuse? — Proposed: stays last and is named in the report, because a machine with no registry has only that copy.
- [ ] `[question-unit-upgrade]` Must `/plugin update` reload the fleetd unit by itself? — Proposed: no; `--status` names the stale path and the operator runs `--start`, because a hook that restarts a supervisor under a running fleet is a larger change.
- [ ] `[question-reexec]` Refuse or re-exec from `marketplaces/`? — Proposed: refuse, for the reason in `[decision-marketplaces-refuse]`.
- [ ] `[question-project-scope]` Does `plot-dispatch.sh` refuse where the applicable install lacks `skills/plot-implement/` even if another repository's install has it? — Proposed: yes; that is the behaviour the rule gives and the refusal names the applicable install.

## Slices

### The rule answers a version through one port and one bundle

- `bug/the-install-rule-answers-through-one-bundle` — `applicablePlotInstall` returns `version`, one port reads the registry, `plot-plugin-install.mjs` answers `{installPath, scope, version, registry}`, the board probe and the gate-contract adapter use it, and the adoption guide and the `plot-fleet` sample name the cache copy <!-- builds: version in ApplicableInstall and the cache-before-marketplaces order of `searched` in packages/domain/src/rules/plugin-install.ts; ports/plugin-registry.ts and adapters/plugin-registry/; the entry packages/board/src/server/entry/plugin-install.ts, its bundle in packages/board/build.mjs and the shipped skills/plot/scripts/board/plot-plugin-install.mjs; plugin-artifact.ts and gate-contract-file.ts onto the port; PLOT_SCRIPTS and the installed-copy sentence in docs/adoption-guide.md:36-39; the sample at skills/plot-fleet/SKILL.md:142-145; a README row; a minor changeset for plot. The generated bundles stay uncommitted (scripts/check-no-bundle-diff.sh). --> <!-- tests: tests that fail before the change. packages/domain/test/plugin-install.test.ts: applicablePlotInstall returns the record's version and `''` for a record with none (fails before: no version field); the search returns the newest cache copy over a marketplaces copy (fails before: marketplaces first). packages/board/test/unit/plugin-install-entry.test.ts: the entry answers all four fields for a user-scope install and `no-install` for a project entry of another repository (fails before: no entry). packages/board/test/unit/plugin-artifact-entry.test.ts: the board entry reads through the port. A contract test in test/reconcile/ that the probe's report names the install version. A docs test that docs/adoption-guide.md and skills/plot-fleet/SKILL.md name no `marketplaces/` path outside the sentence that explains the checkout. --> → TBD → #4194

### The shell readers ask the bundle

- `bug/dispatch-and-hooks-ask-the-install-bundle` — `plot-dispatch.sh` and `plot-install-hooks.sh` call `plot-plugin-install.mjs` and drop their own registry readers <!-- builds: in skills/plot/scripts/plot-dispatch.sh the removal of `plugin_install_paths` (the awk reader, :659-713) and the rewrite of `plugin_registry` and `implement_skill_reach` over the bundle, keeping the 0/1/2 answer; in skills/plot/scripts/plot-install-hooks.sh the jq read at :224-229 over the bundle, honouring PLOT_PLUGIN_ROOT; a patch changeset for plot. The change deletes more shell lines than it adds (scripts/check-shell-lines.sh). --> <!-- tests: tests that fail before the change. test/reconcile/dispatch-implement-skill.test.mjs: a registry holding a `plot@` project entry for another repository whose install carries skills/plot-implement/ makes `implement_skill_reach` answer 1 for this repository (fails before: 0); a user-scope entry without the skill and a project entry for another repository with it still answers 1. test/reconcile/install-hooks-recorded.test.mjs: a plugin root that equals the installPath of another repository's project entry reads `recorded=0` (fails before: 1), and PLOT_PLUGIN_ROOT redirects the registry (fails before: reads $HOME). --> → TBD → #4195

### Launchers name the installed plugin

- `bug/launchers-name-the-installed-plugin` — the fleetd unit names the applicable install, `plot-verify` reports a running bundle that is not the applicable install, and a script run from `marketplaces/` refuses by name <!-- builds: in skills/plot/scripts/plot-fleetctl.sh the `__FLEETD__` fill at :136 and :1191-1204 over the bundle, and a `--status` line for a loaded unit whose path differs from the applicable install; in packages/board/src/server/entry/verify.ts the install report beside installRootOf (:303); a rule `runningFromMarketplace(scriptDir, pluginRoot)` in packages/domain/src/rules/plugin-install.ts and its prologue call in the launcher scripts that source skills/plot/scripts/plot-desk-root.sh or the shared prologue the plan names at build time; a patch changeset for plot. --> <!-- tests: tests that fail before the change. test/reconcile/fleetctl-unit-path.test.mjs: `--start --dry-run` from a copy under `cache/<marketplace>/plot/2.39.0/` with a registry naming `2.46.0` prints the 2.46.0 fleetd path (fails before: the 2.39.0 path); with an `unread` registry it prints its own path and the word. packages/board/test/unit/verify-install-report.test.ts: a running scripts directory that is not the applicable install adds the mismatch line (fails before: no line). packages/domain/test/plugin-install.test.ts: runningFromMarketplace is true under `<plugins>/marketplaces/<m>/` and false under `cache/` and for a checkout. test/reconcile/marketplace-refusal.test.mjs: a launcher copied under marketplaces/ with a registry answering `installed` exits non-zero naming the installed path, and with `no-install` runs. --> → TBD → #4196

### A gate keeps marketplace paths out of shipped scripts

- `bug/a-gate-refuses-marketplace-paths` — `scripts/check-marketplace-paths.sh` fails on a shipped script or skill that builds a path from `marketplaces/` <!-- builds: scripts/check-marketplace-paths.sh beside scripts/check-bundle-resolution.sh with a declared allowlist (the domain rule, the probe's fallback, tests); its step in .github/workflows/ci.yml next to :2143; the entry in the `Local checks` value of CLAUDE.md and AGENTS.md (scripts/check-agents-md.sh --write); a row in skills/plot/scripts/README.md if the gate is listed there (scripts/check-helper-table.sh); added last, after slices 1 to 3 leave the tree clean. --> <!-- tests: tests that fail before the change. test/reconcile/check-marketplace-paths.test.mjs: a fixture script holding `~/.claude/plugins/marketplaces/x/skills/plot/scripts` fails the gate and names the file and line (fails before: no gate); a fixture holding only the allowlisted rule passes; the gate passes on this repository's tree. --> → TBD → #4206

## Notes

Created on 2026-12-12 from the maintainer's request that every use of Plot from the plugin run the installed version, after PR #4133. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The four slices run in the order listed. Slice 2 needs the bundle from slice 1, slice 3 needs the bundle and the `runningFromMarketplace` rule, and slice 4 lands last so its first run passes on a clean tree.

**Docs to update:** `docs/adoption-guide.md`, `skills/plot-fleet/SKILL.md`, `skills/plot/units/README.md` (unit path), `skills/plot/scripts/README.md` (new bundle and gate rows), and the `## Plot Config` and Layering notes of CLAUDE.md only if a slice changes a documented behaviour. Each slice's changeset is a `plot` changeset with the description first and the `bumps:` block last.

**Proposed MoSCoW tier:** Should.
