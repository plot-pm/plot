import type { PortResult } from '../port-result.js';

/**
 * Reads Claude Code's plugin registry, `installed_plugins.json`.
 *
 * The reading and nothing derived from it: `rules/plugin-install.ts` decides
 * which install applies from the value this returns.
 */
export interface PluginRegistry {
  /**
   * Reads and parses the registry.
   *
   * @returns the parsed registry, of any shape; `unaskable` with the reason
   *   `unread` where the file is absent, unreadable or does not parse.
   */
  read(): PortResult<unknown>;
}
