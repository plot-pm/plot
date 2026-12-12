// THROUGH THE NARROW PATH, not the package root, for the reason
// `agent-settings.ts` gives: the root import bundles every entity and rule.
import { pluginArtifact, type FoundArtifact, type PluginArtifact } from '@plot-pm/domain/rules/plugin-install';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { pluginRegistryFile } from '@plot-pm/domain/adapters/plugin-registry/plugin-registry-file';
import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';

/**
 * The `node` entry point `plot-board-probe.sh` runs for the plugin route, once
 * per operator command.
 *
 * ```
 * node plot-plugin-artifact.mjs <main checkout root> <plugin root>
 * installed\t<plugin root>/cache/plot-marketplace/plot/2.45.0/skills/plot/scripts/board/board-server.mjs\t<installPath>\t2.45.0
 * ```
 *
 * One line, four tab-separated fields: what the registry said, the artifact
 * (`-` where the plugin route has none), the applicable install's
 * `installPath` and its `version` (each `-` where none applies). The registry
 * is read through the `PluginRegistry` port. `-` rather than an empty field,
 * because a tab is IFS whitespace in bash's `read`: two in a row collapse into
 * one separator and the next field moves left. The choice is `pluginArtifact`'s,
 * in `packages/domain/src/rules/plugin-install.ts`; this reads the disk for it.
 *
 * **ITS OWN BUNDLE**, for the reason `propose-stack.ts` gives: a probe asking
 * which artifact the plugin route names should not load the fleet controller.
 */

export const EXIT = {
  /** The rule answered. */
  ok: 0,
  /** The caller named no repository root or no plugin root. */
  usage: 2,
} as const;

/**
 * Every regular `board-server.mjs` under the plugin root inside a `board/`
 * directory — the files `find "$plugin_root" -type f -name board-server.mjs
 * -path '*\/board/*'` listed before this entry existed. `lstat`, so a symlink
 * is not followed, as `find` does not follow one.
 */
const search = (pluginRoot: string): FoundArtifact[] => {
  let names: string[];
  try {
    names = readdirSync(pluginRoot, { recursive: true, encoding: 'utf8' });
  } catch {
    return [];
  }
  const marketplaces = join(pluginRoot, 'marketplaces') + sep;
  const found: FoundArtifact[] = [];
  for (const name of names) {
    if (!name.endsWith(`${sep}board${sep}board-server.mjs`)) continue;
    const path = join(pluginRoot, name);
    try {
      const stat = lstatSync(path);
      if (!stat.isFile()) continue;
      found.push({ path, mtimeMs: stat.mtimeMs, underMarketplaces: path.startsWith(marketplaces) });
    } catch {
      // Gone between the listing and the stat: not a candidate.
    }
  }
  // The listing's order is the filesystem's; sorting makes "the first copy
  // under marketplaces/" one answer on every machine.
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
};

/**
 * Read the disk and ask the rule.
 *
 * @param repoRoot - the repository's main checkout root.
 * @param pluginRoot - the plugin root, `PLOT_PLUGIN_ROOT` or `~/.claude/plugins`.
 * @param registry - the registry reader; `installed_plugins.json` under `pluginRoot` by default.
 * @returns the rule's answer.
 */
export const answer = (
  repoRoot: string,
  pluginRoot: string,
  registry: PluginRegistry = pluginRegistryFile({ pluginRoot }),
): PluginArtifact => {
  const reading = registry.read();
  return pluginArtifact({
    registry: reading.ok ? reading.value : null,
    repoRoot,
    exists: (path) => existsSync(path),
    found: search(pluginRoot),
  });
};

/**
 * @param args - `<main checkout root> <plugin root>`.
 * @param write - where the answer goes.
 * @param registry - the registry reader; `installed_plugins.json` under the plugin root by default.
 * @returns the process exit code.
 */
export const run = (
  args: readonly string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
  registry?: PluginRegistry,
): number => {
  const [repoRoot = '', pluginRoot = ''] = args;
  if (repoRoot.trim() === '' || pluginRoot.trim() === '') return EXIT.usage;
  const a = answer(repoRoot, pluginRoot, registry);
  write(`${a.registry}\t${a.artifact || '-'}\t${a.installPath || '-'}\t${a.version || '-'}\n`);
  return EXIT.ok;
};

// Only when RUN, never when imported. `pathToFileURL` over the realpath, for
// the reason `agent-settings.ts` records: on macOS `/tmp` is a symlink.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void endEntry(run(process.argv.slice(2)));
}
