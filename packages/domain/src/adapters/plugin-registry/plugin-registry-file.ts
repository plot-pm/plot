import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { answered, unaskable, type PortResult } from '../../port-result.ts';
import type { PluginRegistry } from '../../ports/plugin-registry.ts';

/** The seams a test needs so a suite never reads the operator's own plugin registry. */
export interface PluginRegistryFileOptions {
  /** The plugin root that holds `installed_plugins.json`; overrides the environment. */
  pluginRoot?: string;
  /** Reads the environment; defaults to `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
}

/**
 * The plugin root: the option, else `PLOT_PLUGIN_ROOT`, else
 * `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins`.
 *
 * @param options - an explicit root or environment.
 * @returns the directory that holds `installed_plugins.json`.
 */
export const pluginRootOf = (options: PluginRegistryFileOptions = {}): string => {
  const env = options.env ?? process.env;
  if (options.pluginRoot !== undefined) return options.pluginRoot;
  if (env.PLOT_PLUGIN_ROOT !== undefined && env.PLOT_PLUGIN_ROOT !== '') return env.PLOT_PLUGIN_ROOT;
  return join(env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'plugins');
};

/**
 * A `PluginRegistry` over `<plugin root>/installed_plugins.json`.
 *
 * @param options - an explicit plugin root or environment, for tests.
 * @returns a reader that reads the file on every call; an absent, unreadable
 *   or unparseable file answers `unaskable` with the reason `unread`.
 */
export const pluginRegistryFile = (options: PluginRegistryFileOptions = {}): PluginRegistry => {
  const path = join(pluginRootOf(options), 'installed_plugins.json');
  return {
    read: (): PortResult<unknown> => {
      try {
        return answered(JSON.parse(readFileSync(path, 'utf8')) as unknown);
      } catch {
        return unaskable<unknown>('unread');
      }
    },
  };
};
