## Implementation brief — every-plot-entry-runs-the-installed-plugin (slice: The rule answers a version through one port and one bundle)

- **Plan (canonical):** docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4193 merged
- **Branch:** `bug/the-install-rule-answers-through-one-bundle` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status on the PR head)

This slice is first of four and waits on nothing. Slice 2 (`bug/dispatch-and-hooks-ask-the-install-bundle`) and slice 3 (`bug/launchers-name-the-installed-plugin`) call the bundle this slice ships. Slice 4 (the gate) lands last.

### What to build

PR #4133 made the board resolve its artifact from the install that `installed_plugins.json` names. Five other entries still read the marketplace checkout, a registry of any scope, or a baked path, so a session can run unreleased Plot code. This slice builds the one rule, one port and one bundle that the other slices call. It builds on `applicablePlotInstall` and `plotInstallRecords` in `packages/domain/src/rules/plugin-install.ts`, which already exist.

1. **Rule.** `ApplicableInstall` gains `version: string`, taken from the record's `version`, `''` where the record holds none. `searched` prefers the newest-mtime copy under `cache/` over a `marketplaces/` copy; the `marketplaces/` copy stays last, and the report names which copy answered. Today `searched` returns the first `marketplaces/` copy before it looks at mtime.
2. **Port.** `ports/plugin-registry.ts` declares `read(): PortResult<unknown>`, which answers the parsed registry or `unread`. `adapters/plugin-registry/` reads `<PLOT_PLUGIN_ROOT or ~/.claude/plugins>/installed_plugins.json`. `gate-contract-file.ts` and `packages/board/src/server/entry/plugin-artifact.ts` take their reading through it and stop opening the file.
3. **Bundle.** A new entry `packages/board/src/server/entry/plugin-install.ts`, registered in `packages/board/build.mjs`, ships as `skills/plot/scripts/board/plot-plugin-install.mjs`. It answers `{installPath, scope, version, registry}`. `registry` uses the existing `RegistryReading` words. A missing bundle or an unread registry answers `unread`.
4. **Docs.** `docs/adoption-guide.md:36-39` sets `PLOT_SCRIPTS` to a `marketplaces/` path; point it at the installed copy under `~/.claude/plugins/cache/`. `skills/plot-fleet/SKILL.md:142` and `:145` print `installed: ~/.claude/plugins/marketplaces/plot-marketplace` in a sample; change both to the cache path. Add a row for the bundle to `skills/plot/scripts/README.md`.

### Decisions the plan settles — do not re-derive them

- **One rule, not a second reader.** The registry is read in three places today (`plugin-artifact.ts`, `gate-contract-file.ts`, two shell readers). The shell readers move in slice 2; here only the TypeScript side collapses onto the port. Do not touch `plot-dispatch.sh` or `plot-install-hooks.sh` in this slice.
- **The fallback stays.** A machine with no registry (Cursor, an npm install, a copied plugin) has only the marketplace checkout, so the search keeps it as the last resort. Open question `[question-fallback-marketplace]` proposes this; build it so, and do not make the search refuse.
- **Absent is not false.** A registry that is missing, unparseable or names no install answers `unread` or `no-install`. A shell caller keeps its "cannot verify, proceed" behaviour for `unread` and for no other word. The bundle must never turn an unread registry into `no-install`.
- **Scope order is Claude Code's:** local, project (its `projectPath` equals the main checkout root), user. A `project` entry of another repository does not apply. The rule already does this; the bundle must pass the repository's MAIN checkout root, as a dispatch desk resolves it.
- **Arrow functions with factual TSDoc** in the domain package, per CLAUDE.md "The Domain Package". The TSDoc says what the function returns and how it fails; the reasoning goes in the commit message.
- **Layering.** The domain owns the port and imports no adapter. The entry composes the adapter and calls the rule.

### Done when

The plan's slice `<!-- tests -->` block is the specification:

- `packages/domain/test/plugin-install.test.ts`: `applicablePlotInstall` returns the record's version and `''` for a record with none; the search returns the newest cache copy over a marketplaces copy. Both fail on `main` today.
- `packages/board/test/unit/plugin-install-entry.test.ts` (new): the entry answers all four fields for a user-scope install and `no-install` for a project entry of another repository.
- `packages/board/test/unit/plugin-artifact-entry.test.ts`: the board entry reads through the port. Assert that a fake port reading drives the answer; a test that still writes a real registry file passes without the port.
- A contract test in `test/reconcile/` that the board probe's report names the install version.
- A docs test: `docs/adoption-guide.md` and `skills/plot-fleet/SKILL.md` name no `marketplaces/` path outside the sentence that explains the checkout.

Plus: add a minor changeset for `plot` (description first, `bumps:` block last, `plan:` line inside the block; `./scripts/check-changeset-packages.sh` checks it). The generated bundles stay uncommitted: `scripts/check-no-bundle-diff.sh` refuses a PR that carries one. Run `pnpm build:board` to test locally and do not commit the output.

Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows past its merge base; this slice should touch no `.sh` file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/plugin-install.ts`, `packages/domain/src/ports/plugin-registry.ts`, `packages/domain/src/adapters/plugin-registry/`, `packages/domain/src/adapters/gate-contract/gate-contract-file.ts`, `packages/board/src/server/entry/plugin-artifact.ts` and `plugin-install.ts`, `packages/board/build.mjs`, the docs named above, their tests and the changeset. The three later slices wait on this one: they own `plot-dispatch.sh`, `plot-install-hooks.sh`, `plot-fleetctl.sh`, `verify.ts` and `scripts/check-marketplace-paths.sh`. Touch none of them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
