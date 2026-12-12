## Implementation brief — every-plot-entry-runs-the-installed-plugin (slice: The shell readers ask the bundle)

- **Plan (canonical):** `docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md` on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4193 merged
- **Branch:** `bug/dispatch-and-hooks-ask-the-install-bundle` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status on the PR head)

Slice 1 (`bug/the-install-rule-answers-through-one-bundle`, #4194) is merged and this slice builds on it. Slice 3 (`bug/launchers-name-the-installed-plugin`) waits on this one.

### What to build

Two shell scripts still read `installed_plugins.json` by hand, and both count installs that do not apply to the repository. Replace both readers with a call to the bundle slice 1 shipped, `skills/plot/scripts/board/plot-plugin-install.mjs`.

- **`plot-dispatch.sh`** (`plugin_registry` :631, awk reader `plugin_install_paths` :659-713, `implement_skill_reach` :719-731, plus the two report helpers :741 and :766 that call them). The awk reader takes every `installPath` under any `plot@*` key, whatever its scope or `projectPath`. The `no-implement-skill` refusal therefore passes for a repository whose own install lacks `skills/plot-implement/` when another repository's install has it. Delete `plugin_install_paths` and rewrite `implement_skill_reach` over the bundle, keeping its 0 (reachable) / 1 (unreachable) / 2 (cannot verify) contract. `implement_unreachable_report` and `implement_unverifiable_note` name the applicable install (path, scope, version) instead of listing every install.
- **`plot-install-hooks.sh`** (:224-229). `jq -r '.. | .installPath?'` runs over `$HOME/.claude/plugins/installed_plugins.json`, with no scope or `projectPath` test, and ignores `PLOT_PLUGIN_ROOT`. Replace it with the bundle's `installPath`, compared with `plugin_root` (:226). `recorded=1` only where the applicable install's path equals the script's plugin root.

The bundle's contract (`packages/board/src/server/entry/plugin-install.ts`): `node plot-plugin-install.mjs <main checkout root> [<plugin root>]` prints one line of four tab-separated fields, `registry<TAB>scope<TAB>version<TAB>installPath`, each `-` where empty (never an empty field: a tab is IFS whitespace in `read`). `registry` is `installed`, `unread` or `no-install`. The plugin root defaults to `PLOT_PLUGIN_ROOT`, else `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins`. Pass the MAIN checkout root, which `plot_repo_root` answers from a dispatch desk too. A missing bundle reads as `unread`.

### Decisions the plan settles — do not re-derive them

- **One reader, not a second shell parser.** The awk reader's long comment records why it flattens JSON by tokens (measured 2026-09-07: a compact registry made the line-based read find no install). That cost disappears once the bundle parses with `JSON.parse` in the domain. Do not port the awk or a `jq` read; delete it.
- **Fail toward allowing stays, for `unread` only.** Map `unread` (and a missing bundle, and a bundle that exits non-zero) to the current "cannot verify, proceed" behaviour: dispatch's answer 2, and the hooks' `recorded=0` with no new refusal. A project that runs Plot from a checkout with no registry is a supported shape. Never collapse `unread` into 0 or 1.
- **`installed` decides.** The applicable install's own `skills/plot-implement/` decides 0 or 1. Another repository's project-scope entry must not rescue it. This is the plan's `[question-project-scope]` (proposed: refuse), and the plan's test requires it.
- **Honour `PLOT_PLUGIN_ROOT` in the hooks installer.** `plot-dispatch.sh` and the board probe already do. The bundle takes the plugin root as its second argument, so pass `${PLOT_PLUGIN_ROOT:-}` through and let the bundle default the rest. Do not re-implement the default in shell.
- **Shell shrinks.** `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. Deleting the 55-line awk reader pays for the bundle call. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi`/`done` onto the line before, is not a payment. Report net-negative output of the gate in the PR.

**One gap to resolve before you write the tests.** The plan's first test needs a registry holding only ANOTHER repository's `plot@` project entry to answer 1 (refuse) for this repository. The bundle answers `no-install` for that case, and `no-install` is also what an empty or `plot@`-free registry answers, which today is 2 (allowed, `plugin_install_paths` finds nothing). The bundle cannot tell the two apart. The two must stay distinct: a registry with no Plot entry at all is "cannot verify" (a checkout-only project), and a registry whose Plot entries all belong to other projects is a refusal. Recommended resolution: extend `pluginInstall` and the entry with one more registry word for "Plot records exist, none applies" (`other-install` is a candidate name), with a domain test in `packages/domain/test/plugin-install.test.ts` and an entry test in `packages/board/test/unit/plugin-install-entry.test.ts`, and update the entry's TSDoc. Slice 1 and the board probe read `no-install` today, so keep that word's meaning for "no Plot record at all" and check `pluginArtifact` and `gateContractFile` still behave. If you pick another resolution, say which in the PR body. Do not make `no-install` mean refuse: it would break checkout-only projects.

Rules carried over: absent is not false; read the bundle's exit code and its first field, never whether stdout is empty; `unread` allows and says so.

### Done when

The plan's slice tests are the specification. The existing files are `test/reconcile/dispatch.test.mjs` (registry fixtures at :306 and :931) and `test/reconcile/install-hooks.test.mjs` (`recorded` cases from :434). The plan names `dispatch-implement-skill.test.mjs` and `install-hooks-recorded.test.mjs`; add the cases to the existing files, or create those two files, but do not duplicate the fixture helpers. Each test below must fail before the change:

- A `plot@` project entry for ANOTHER repository whose install carries `skills/plot-implement/` makes `implement_skill_reach` answer 1 for this repository (fails before: 0).
- A user-scope entry without the skill, plus another repository's project entry with it, still answers 1. This catches a fix that only handles the project-only case.
- A registry that cannot be read, and a registry with no `plot@` record, still answer 2, and the dispatch run proceeds and prints the unverifiable note. This catches a fix that turns "cannot verify" into a refusal.
- A plugin root equal to the `installPath` of another repository's project entry reads `recorded=0` (fails before: 1).
- `PLOT_PLUGIN_ROOT` redirects the registry the hooks installer reads (fails before: it reads `$HOME`).
- A user-scope or this-repository project entry whose `installPath` equals the plugin root still reads `recorded=1`.

Plus: a patch `plot` changeset (description first, `bumps:` block last; `./scripts/check-changeset-packages.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI. Do not run `test:e2e` locally. Leave generated bundles uncommitted (`scripts/check-no-bundle-diff.sh`): `plot-plugin-install.mjs` is built by `pnpm build:board`, and the shell tests need it built, so build it locally to test and do not commit it. `scripts/check-shell-lines.sh pr`, `check-bundle-resolution.sh` and `check-launcher-bundles.sh` apply because the scripts now call a bundle: resolve the bundle path the way the other launchers do.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `skills/plot/scripts/plot-dispatch.sh`, `skills/plot/scripts/plot-install-hooks.sh`, the matching tests under `test/reconcile/`, one changeset, and, only for the registry-word gap above, `packages/domain/src/rules/plugin-install.ts`, `packages/board/src/server/entry/plugin-install.ts` and their tests. It does not touch `plot-fleetctl.sh`, `verify.ts`, `runningFromMarketplace` or the launcher prologue (slice 3, `bug/launchers-name-the-installed-plugin`) or `scripts/check-marketplace-paths.sh` (slice 4, `bug/a-gate-refuses-marketplace-paths`). Neither of those branches exists yet. Slice 1's files (the docs, the port, the board probe) are merged; change them only through the gap above.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
