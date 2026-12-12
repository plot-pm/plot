// THROUGH THE NARROW PATH, not the package root, for the reason
// `agent-settings.ts` gives: the root import bundles every entity and rule.
import {
  marketplaceRefusal,
  pluginInstall,
  staleUnitLine,
  unitFleetd,
  unitReload,
  type PluginInstall,
} from '@plot-pm/domain/rules/plugin-install';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { pluginRegistryFile, pluginRootOf } from '@plot-pm/domain/adapters/plugin-registry/plugin-registry-file';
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
 * Four verbs answer a launcher's question about the same install, each
 * taking the main checkout root and the optional plugin root after its first
 * argument:
 *
 * ```
 * node plot-plugin-install.mjs --refuse-marketplace <script path> <root> [<plugin root>]
 * node plot-plugin-install.mjs --fleetd <scripts dir> <root> [<plugin root>]
 * installed\t<install path>/skills/plot/scripts/board/plot-fleetd.mjs
 * node plot-plugin-install.mjs --stale-unit <loaded bundle> <root> [<plugin root>]
 * <running agents> | node plot-plugin-install.mjs --reload <loaded bundle> <root> <plugin root> <label>
 * ```
 *
 * `--refuse-marketplace` exits 3 and prints `marketplaceRefusal`'s line on
 * stderr where a script runs from a marketplace checkout while an install
 * applies, and exits 0 otherwise. `--fleetd` prints `unitFleetd`'s registry
 * word and bundle path. `--stale-unit` prints `staleUnitLine`'s lines, or
 * nothing. `--reload` reads one line per running agent on stdin and asks
 * `unitReload`: it prints `1` for `reload` and `0` for `keep` on stdout, the
 * notice or the refusal on stderr, and exits 1 for `refuse`. `--stale-unit`
 * and `--reload` take an empty bundle path, which answers nothing to reload.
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
  /** `--reload`: an agent runs, and the reload would stop it. */
  refused: 1,
  /** `--refuse-marketplace`: the script runs from a marketplace checkout while an install applies. */
  marketplace: 3,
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

/** The verbs that take a path before the repository root. */
const VERBS = ['--refuse-marketplace', '--fleetd', '--stale-unit', '--reload'] as const;
type Verb = (typeof VERBS)[number];

/**
 * @param args - `[--json] <main checkout root> [<plugin root>]`, or a verb, its path, the root and the plugin root.
 * @param write - where the answer goes.
 * @param registry - the registry reader; `installed_plugins.json` under the plugin root by default.
 * @param warn - where a refusal goes.
 * @param exists - whether a file exists; asked of an install's supervisor bundle.
 * @param input - the running agents `--reload` reads; stdin by default.
 * @returns the process exit code.
 */
export const run = (
  args: readonly string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
  registry?: PluginRegistry,
  warn: (s: string) => void = (s) => process.stderr.write(s),
  exists: (path: string) => boolean = existsSync,
  input: () => string = () => readFileSync(0, 'utf8'),
): number => {
  const verb = VERBS.find((v) => v === args[0]) as Verb | undefined;
  const json = args[0] === '--json';
  const [subject = '', repoRoot = '', pluginRoot = '', label = ''] = verb !== undefined ? args.slice(1) : ['', ...(json ? args.slice(1) : args)];
  if (repoRoot.trim() === '' || (verb !== undefined && verb !== '--stale-unit' && verb !== '--reload' && subject.trim() === '')) return EXIT.usage;
  const root = pluginRootOf(pluginRoot.trim() === '' ? {} : { pluginRoot });
  const a = answer(repoRoot, registry ?? pluginRegistryFile({ pluginRoot: root }));
  if (verb === '--refuse-marketplace') {
    const refusal = marketplaceRefusal(subject, root, a);
    if (refusal === '') return EXIT.ok;
    warn(`${refusal}\n`);
    return EXIT.marketplace;
  }
  if (verb === '--fleetd') {
    const unit = unitFleetd(a, subject, exists);
    write(`${unit.registry}\t${unit.fleetd}\n`);
    return EXIT.ok;
  }
  if (verb === '--stale-unit') {
    const line = staleUnitLine(subject, a, exists);
    if (line !== '') write(`${line}\n`);
    return EXIT.ok;
  }
  if (verb === '--reload') {
    const reload = unitReload(subject, a, exists, label, input());
    if (reload.text !== '') warn(`${reload.text}\n`);
    if (reload.verdict === 'refuse') return EXIT.refused;
    write(reload.verdict === 'reload' ? '1\n' : '0\n');
    return EXIT.ok;
  }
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
