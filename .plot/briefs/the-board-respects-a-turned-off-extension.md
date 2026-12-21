## Implementation brief — one-person-one-agent-path (slice: Board respects a turned-off extension)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`, slice `### Board respects a turned-off extension`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-board-respects-a-turned-off-extension` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review; the Review app `plot/review` must pass before merge)

Slice order: this slice waits on none, and no slice waits on it. `bug/the-board-stop-reads-its-own-port` (#4370) is merged. The remaining slices touch init, the plan template, docs and the e2e suite, not `packages/board/src/server/extensions.ts`.

### What to build

A project that turns a plugin off still gets that plugin's board extension. Measured on 2026-12-21 in the 30-minute path run (`docs/internal/path-measurements/2026-12-21.md`, #4357): the test project set `"enabledPlugins": { "<extension plugin>": false }` in `.claude/settings.local.json`, and its Claude Code session loaded none of those plugins. Its board still showed the installed extension's Delivery tab, fleet controls and a "Fleet scan blind" banner, both from the installed board and from a board started from `main`.

The cause is in two places:

- `applicableRoots` (`packages/board/src/server/extensions.ts`) walks `Object.values(registry.plugins)`, so it drops each plugin's registry key (`<name>@<marketplace>`) before it picks an install. A `user`-scope install applies to every repository on the machine, and nothing asks the project's settings.
- `loadBoardExtensions` reads only the registry and the running board's `ownRoot`. No code in `packages/` reads `enabledPlugins`.

The fix:

- Carry the registry key through `applicableRoots`: `Object.entries`, not `Object.values`. The key is the string `enabledPlugins` uses, so no name mapping is needed.
- Read `enabledPlugins` from the project's `.claude/settings.local.json` and `.claude/settings.json` under `repoRoot`, and skip a plugin whose key reads `false`. Settings precedence is Claude Code's: `local` over `project`. The first of the two files that names the key decides, so a `true` in the local file wins over a `false` in the shared one.
- Put the decision in the domain as a rule that takes the two parsed `enabledPlugins` objects as values (a reading, not a port: the domain's shape rule). The board's `ExtensionSources` gains the read (a function or the two values) the way it already carries `registry` and `repoRoot`, so a unit test passes settings in without a filesystem. The rule is an arrow function with a TSDoc block that states the precedence and what absent means.
- `loadAndStartExtensions` (`board-composition.ts`) passes the real read.

### Decisions the plan settles — do not re-derive them

**Only an explicit `false` excludes.** Absent is not false. A plugin with no entry, an entry of `true`, a non-boolean value, a missing settings file and a file that does not parse each load the extension. A file that exists and does not parse is named once in the log, and it excludes nothing. The test's second half pins this: without the setting, the extension loads.

**The running board's own root is not filtered.** `ownRoot` has no registry key. It is the plugin that ships the running board, and a project that turned Plot itself off does not stop its own board from starting. Do not invent a key for it.

**The scope is the project's settings.** The plan names `enabledPlugins` in the project's two files. A `false` in `~/.claude/settings.json` is not built here, and neither is a managed-settings layer. Name that as a gap in the PR body; do not add it quietly.

**Do not filter by plugin name or by `board-extension.json` contents.** The registry key is the one identity Claude Code itself uses for the switch. A filter on the extension's `id` would pass a test that names the id and miss a plugin whose extension id differs from its key.

**The registry's records are not changed.** `applicablePlotInstall` and `plugin-install.ts` stay as they are: they answer which install of one plugin applies, and the switch is a different question.

**Exit code, not emptiness, and a log line, not silence.** Skipping a plugin names it once in the log with the reason (`turned off in .claude/settings.local.json`), the way the loader already names a skipped extension (`[board] board extension skipped: ...`). A loader that drops a plugin with no line is the failure that cost this measurement its hour.

### Done when

The plan's slice line is the specification: the board loads an extension only where the project's `enabledPlugins` does not turn its plugin off. Its test line says: fails first — a user-scope extension set to `false` in the project's local settings is not loaded; without that setting it is.

Assertions a naive implementation would pass without:

- **The registry fixture needs the plugin key.** `registryOf` in `packages/board/test/unit/board-extension.test.ts` names plugins `fixture-<i>@market` with `scope: 'user'`. Set `false` under exactly that key, and assert that a second plugin in the same registry still loads. A fix that drops every extension, or drops by `scope`, fails the second half.
- **Local wins over project.** A `false` in the shared file and a `true` in the local file loads the extension; the reverse excludes it. Without this case a fix that ORs the two files passes.
- **Unparseable and absent files exclude nothing.** One case each, and the unparseable one asserts the log line.
- **A `project`- or `local`-scope install is excluded the same way.** The switch applies to the plugin, whatever scope its install came from.
- **The existing cases pass unchanged.** `load(...)` in that test file passes `repoRoot: '/repo'`, a directory with no settings files. Keep that call shape working: where `ExtensionSources` gains a field, it is optional or the helper supplies it.
- **One integration reading.** Extend or add beside `packages/board/test/integration/board-tabs-follow-extensions.test.ts` so the served `/api/board` or the extension listing omits the turned-off extension. The domain rule carries the decision; this test proves the board shows it.
- **Fails first:** run the new tests against the merge base of `extensions.ts` and record that output in the PR body.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally, and do not run board tests while an operator's board is open. Add a changeset under `.changeset/` (description first, the `bumps:` block last, package name `plot` or `@plot-pm/board`). Copy the shape of a recent changeset that changes `packages/board`.

`packages/domain/src/**` runs the stricter style: arrow functions, factual TSDoc, no history in comments, and the domain imports `zod` and nothing else outside `adapters/`. If you add a reader for the two settings files, it is an adapter or lives in the board's `server/` code, never in `rules/`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit style: `plot-board: <description>`. The PR body names #4357.

### Scope guard

This branch owns: `packages/board/src/server/extensions.ts`, `packages/board/src/server/board-composition.ts`, one new rule and its test under `packages/domain/src/rules/` (and its test directory), `packages/board/test/unit/board-extension.test.ts`, one integration test under `packages/board/test/integration/`, and one changeset. It does not touch `skills/plot/scripts/board/` (generated bundles; `check-no-bundle-diff.sh` refuses a diff there), `rules/plugin-install.ts`, or the plugin-registry adapter.

In flight at dispatch: the only other branch on `origin` under the plan's prefixes is `feature/board-origins-config`, which does not name these files. Other slices of this plan do not touch `extensions.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
