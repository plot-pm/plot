import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { SnapshotLink } from '@plot-pm/domain/rules/snapshot-link';
import type { HeldSnapshot } from '@plot-pm/domain/rules/snapshot-sync';
import { boardInputsFrom, type BoardInputs } from '@plot-pm/domain/workflows/board-inputs';

/** What the board passes a `boardInputs` reading: the hub's copy of fleetd's snapshot. */
interface SnapshotOptions {
  readonly channelSnapshot?: () => { link: SnapshotLink; held: HeldSnapshot | undefined };
}

/** The census extension's tab id. */
export const id = 'census-runtime';

/** The census extension's tab label. */
export const label = 'Census runtime';

/**
 * The board inputs an agent runtime extension answers: the plan-card inputs of
 * fleetd's snapshot, keyed by its epoch and generation, while the hub's link
 * is current and the snapshot holds every reading the cards read.
 *
 * @param opts - the board's options.
 * @returns the inputs and their key, or null where the board reads for itself.
 */
const boardInputs = async (opts: SnapshotOptions): Promise<{ key: string; inputs: BoardInputs } | null> => {
  const channel = opts.channelSnapshot?.();
  if (channel === undefined || channel.link.state !== 'current' || channel.held === undefined) return null;
  const answer = boardInputsFrom(channel.held.snapshot);
  return 'inputs' in answer
    ? { key: `snapshot ${channel.held.epoch} ${channel.held.snapshot.generation}`, inputs: answer.inputs }
    : null;
};

/** The readings this extension answers for the board. */
export const readings = { boardInputs };

/**
 * Writes a plugin root whose `board-extension.json` names this module, and the
 * plugin registry that installs it for every repository.
 *
 * @param dir - an empty directory the caller owns.
 * @returns the directory to pass as `PLOT_PLUGIN_ROOT`.
 */
export const installCensusExtension = (dir: string): string => {
  const root = join(dir, 'census-extension');
  const registry = join(dir, 'plugins');
  mkdirSync(root, { recursive: true });
  mkdirSync(registry, { recursive: true });
  const self = pathToFileURL(join(import.meta.dirname, 'census-board-extension.ts')).href;
  writeFileSync(join(root, 'ext.ts'), `export { id, label, readings } from ${JSON.stringify(self)};\n`);
  writeFileSync(join(root, 'board-extension.json'), JSON.stringify({ module: 'ext.ts' }));
  writeFileSync(
    join(registry, 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins: { 'census-runtime@census': [{ scope: 'user', installPath: root }] } }),
  );
  return registry;
};
