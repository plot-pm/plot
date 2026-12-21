import { pluginRegistryFile } from '@plot-pm/domain/adapters/plugin-registry/plugin-registry-file';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';

import { registerMockEstate } from './estate.ts';
import {
  loadBoardExtensions,
  ownRootOf,
  projectEnabledPlugins,
  startBoardExtensions,
  type LoadedExtension,
} from './extensions.ts';
import { mockEstate } from './mock-estate.ts';
import { registerPlanningReadings } from './planning-readings.ts';

/**
 * Registers the readings Discovery and Planning show and the mock estate. The
 * board server and `plot-ask.mjs` call it before either chooses its estate, so
 * both answer from the same readings.
 */
export const registerBoardReadings = (): void => {
  registerPlanningReadings();
  registerMockEstate(mockEstate);
};

/**
 * Loads the board extensions of the root that ships `here` and of every
 * install the plugin registry names for `repoRoot` whose plugin the project's
 * `enabledPlugins` does not turn off, then registers their readings and starts
 * them ({@link startBoardExtensions}).
 *
 * @param repoRoot - the checkout the process serves; the loader reads its main checkout's root.
 * @param here - the directory that holds the running artifact.
 * @param log - where a skipped or failed extension is named.
 * @returns the loaded extensions, in root order.
 */
export const loadAndStartExtensions = async (
  repoRoot: string,
  here: string,
  log: (line: string) => void,
): Promise<LoadedExtension[]> => {
  const home = stateHomeAtSync(repoRoot);
  const root = 'home' in home ? home.home : repoRoot;
  const extensions = await loadBoardExtensions({
    registry: pluginRegistryFile(),
    repoRoot: root,
    ownRoot: ownRootOf(here),
    log,
    enabledPlugins: projectEnabledPlugins(root, log),
  });
  await startBoardExtensions(extensions, log);
  return extensions;
};
