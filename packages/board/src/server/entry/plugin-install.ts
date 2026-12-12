// THROUGH THE NARROW PATH, not the package root, for the reason
// `agent-settings.ts` gives: the root import bundles every entity and rule.
import { pluginInstall, type PluginInstall } from '@plot-pm/domain/rules/plugin-install';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { pluginRegistryFile } from '@plot-pm/domain/adapters/plugin-registry/plugin-registry-file';
import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';

/**
 * The `node` entry point a shell caller runs to learn which Plot install
 * applies to a repository.
 *
 * ```
 * node plot-plugin-install.mjs <main checkout root> [<plugin root>]
 * installed\tuser\t2.45.0\t<plugin root>/cache/plot-marketplace/plot/2.45.0
 *
 * node plot-plugin-install.mjs --json <main checkout root> [<plugin root>]
 * {"registry":"installed","scope":"user","version":"2.45.0","installPath":"…"}
 * ```
 *
 * One line, four tab-separated fields: what the registry said (`installed`,
 * `unread`, `no-install` where it holds no Plot record, or `other-install`
 * where its Plot records all belong to other repositories), the install's
 * scope, its version and its
 * `installPath`, each `-` where empty. `-` rather than an empty field, because
 * a tab is IFS whitespace in bash's `read`. The plugin root defaults to
 * `PLOT_PLUGIN_ROOT`, else `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins`. The
 * caller passes the MAIN checkout root, the one `plot_repo_root` answers from
 * a dispatch desk too. A shell caller that finds no bundle reads `unread`.
 *
 * The choice is `pluginInstall`'s, in
 * `packages/domain/src/rules/plugin-install.ts`; this reads the registry for
 * it through the `PluginRegistry` port.
 */

export const EXIT = {
  /** The rule answered. */
  ok: 0,
  /** The caller named no repository root. */
  usage: 2,
} as const;

/**
 * Read the registry and ask the rule.
 *
 * @param repoRoot - the repository's main checkout root.
 * @param registry - the registry reader.
 * @returns the rule's answer.
 */
export const answer = (repoRoot: string, registry: PluginRegistry): PluginInstall => {
  const reading = registry.read();
  return pluginInstall(reading.ok ? reading.value : null, repoRoot);
};

/**
 * @param args - `[--json] <main checkout root> [<plugin root>]`.
 * @param write - where the answer goes.
 * @param registry - the registry reader; `installed_plugins.json` under the plugin root by default.
 * @returns the process exit code.
 */
export const run = (
  args: readonly string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
  registry?: PluginRegistry,
): number => {
  const json = args[0] === '--json';
  const [repoRoot = '', pluginRoot = ''] = json ? args.slice(1) : args;
  if (repoRoot.trim() === '') return EXIT.usage;
  const reader = registry ?? pluginRegistryFile(pluginRoot.trim() === '' ? {} : { pluginRoot });
  const a = answer(repoRoot, reader);
  write(
    json
      ? `${JSON.stringify({ registry: a.registry, scope: a.scope, version: a.version, installPath: a.installPath })}\n`
      : `${a.registry}\t${a.scope || '-'}\t${a.version || '-'}\t${a.installPath || '-'}\n`,
  );
  return EXIT.ok;
};

// Only when RUN, never when imported. `pathToFileURL` over the realpath, for
// the reason `agent-settings.ts` records: on macOS `/tmp` is a symlink.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void endEntry(run(process.argv.slice(2)));
}
