## Implementation brief — one-person-one-agent-path (slice: Board probe prefers its own install)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-board-probe-prefers-its-own-install` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** PR review, per the plan's `Review: pr`

Ordering: the slice has no `waits:` line. The next slice, `bug/the-board-stop-reads-its-own-port`, changes `plot-boardctl.sh` and shares no file with this one.

### What to build

The measured path of 2026-12-21 ran Plot from a checkout of `main` (`claude --plugin-dir <checkout>`) with the installed 3.1.0 plugin turned off for the project. `/plot-board --start` still started the installed plugin's board, `~/.claude/plugins/cache/plot-marketplace/plot/3.1.0/skills/plot/scripts/board/board-server.mjs`. The board came from 3.1.0 with an installed extension (a Delivery tab, fleet controls, a "Fleet scan blind" banner in a single-person project) and every skill ran from `main` (#4355). The cause is the plugin route in `plot-board-probe.sh` (lines 289-328): it asks the registry (`installed_plugins.json`) first, and the registry names the installed version whatever the running session loaded.

With no `Board artifact` declared, the probe must answer the board that ships beside the script asking: `$here/board/board-server.mjs`, where `$here` is the probe's own directory. The registry's install is the answer only where that file is missing. A declared `Board artifact` still wins first and does not change.

Build it in the domain, not in the shell:

- `pluginArtifact` (`packages/domain/src/rules/plugin-install.ts:165`) takes the own-install artifact as one more reading (its path, and whether it exists, through the `exists` it already takes) and answers it before it asks the registry. `RegistryReading` gets one more value for it. Name it for what it says (`own-install`), and add it to the doc comment above the type.
- `packages/board/src/server/entry/plugin-artifact.ts` takes the path as an optional third argument. A caller that passes two arguments gets today's behaviour, so the two-argument tests stay valid.
- `plot-board-probe.sh` passes `"$here/board/board-server.mjs"` as that argument on the `node "$bundle" ...` line it already has (line 324). Do not add a shell branch.
- The generated bundle `skills/plot/scripts/board/plot-plugin-artifact.mjs` is built by `pnpm build:board` for testing only. Do not commit it (`check-no-bundle-diff.sh`).

### Decisions the plan settles — do not re-derive them

**The own install is `$here/board/board-server.mjs`, not `$git_root/skills/plot/...`.** The fourth route (`checkout`, line 340) reads the repository's tree and answers only when nothing else did. The own install is the tree the running skill loaded from, which is the plugin cache copy for an installed plugin and the checkout for `--plugin-dir`. The two differ, and #4355 is the case where they differ.

**The registry stays, as the fallback.** It answers when the own board is missing: Cursor, an npm install, a copied plugin that dropped `board/`. Removing it would turn #4355 into a regression for those. The slice's test says so: with A's board absent, the probe answers B.

**Do not make the probe read `enabledPlugins`.** The tempting fix is "skip the registry's plugin when the project turned it off". It is a second answer to the question the script's own location already answers, and it needs the settings merge across user, project and local scope. `#4357` owns that merge for extensions and is a separate slice.

**Absent is not false.** A missing own board falls through to the registry reading; it does not set `artifact_registry` to an error. `artifact_registry` stays the one place that says which route answered, so a fallback to another version is never silent (the probe's own comment, lines 308-310).

**Do not guard on `$artifact` being empty.** The existing guard is `[ -z "$_declared" ]` (line 319), and its comment says why: a declared key whose file is missing must not resume the search. The own-install check lives inside that guard.

### Open call for the implementer

`artifact_source` is `plugin | npm | checkout | none`. An own board found under a checkout is not a plugin. Grep the consumers of `artifact_source` (`plot-boardctl.sh`, the board setup skill, `board-offer`) before you decide; keep `plugin` if a consumer branches on it, and record the choice in the PR body. Do not add a fifth source without reading every consumer.

### Done when

The plan's slice test is the specification: probe from install A while the registry names install B answers A; with A's board absent it answers B. Fails first, so write it before the change and show it red.

Lift these, because a naive test passes without them:

- **Test against a copied script, not the repository's.** `test/reconcile/boardprobe.test.ts` runs the repository's own probe, and `skills/plot/scripts/board/board-server.mjs` is present there. After this change every existing plugin-route test in that file answers the own board and stops testing the registry. Copy `plot-board-probe.sh` and the files it sources into a temp install A (with or without `board/board-server.mjs`), run that copy, and point `PLOT_PLUGIN_ROOT` at a registry naming B. Without it the new test passes on the old code too.
- **The registry names B, and B's artifact exists.** Otherwise "answers A" also holds when the registry route finds nothing.
- **A declared `Board artifact` still answers `checkout`** with A and B both present.
- **The two-argument entry** answers as before: `packages/board/test/unit/plugin-artifact-entry.test.ts` and `packages/domain/test/plugin-install.test.ts` keep passing unchanged, and the domain test gains the own-install cases (present, absent, present with a registry that does not parse).

Plus:

- `skills/plot/scripts/README.md` rows for `plot-board-probe.sh` and `board/plot-plugin-artifact.mjs` state the new order (declared key, own install, registry, search, npm, checkout) and the third argument. `check-helper-table.sh` gates the table.
- One changeset for `plot` as a patch (`'plot': patch`), description first and the `bumps:` block last, naming `plot-board` and `plot-board-setup` if their text changes; `./scripts/check-changeset-packages.sh` checks it.
- `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice should add no shell line: the argument goes on an existing line. Joining statements with `;` or `&&` is not a payment, so do not.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, from this skill's `../plot/scripts` directory, and run what it prints. The suites in `CI suites` run in CI; do not run `test:e2e` locally.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. The PR body quotes the red run of the new test against the unchanged probe.

### Scope guard

This branch owns `skills/plot/scripts/plot-board-probe.sh`, `packages/domain/src/rules/plugin-install.ts`, `packages/board/src/server/entry/plugin-artifact.ts`, their tests (`test/reconcile/boardprobe.test.ts`, `packages/domain/test/plugin-install.test.ts`, `packages/board/test/unit/plugin-artifact-entry.test.ts`), the two README rows and the changeset.

Other slices of this plan touch other files: `bug/the-board-stop-reads-its-own-port` owns `plot-boardctl.sh`, and `bug/the-board-respects-a-turned-off-extension` owns `applicableRoots` and `loadAndStartExtensions`. Do not edit those here. If the open call above makes you change `plot-boardctl.sh`, stop and report it rather than editing it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
