import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import { decodeMainRunBlocking, encodeMainRunBlocking, type MainRunBlocking } from '../../entities/main-run-blocking.js';
import type { StateHome } from '../../entities/state-home.js';
import type { MainRunBlockingStore } from '../../ports/default-branch.js';

/** Where the file lives under a state home, beside `default-branch.json`. */
export const mainRunBlockingPath = (home: StateHome): string => join(home, '.plot', 'state', 'main-run-blocking.json');

/**
 * Keeps the runs the default branch's head waits behind in `.plot/state/main-run-blocking.json`.
 *
 * @param home - the state home the file lives under.
 * @returns a `MainRunBlockingStore` over that one file.
 */
export const mainRunBlockingFile = (home: StateHome): MainRunBlockingStore => {
  const path = mainRunBlockingPath(home);
  return {
    read: async (): Promise<PortResult<MainRunBlocking | null>> => {
      let text: string;
      try {
        text = await readFile(path, 'utf8');
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') return answered(null);
        return failed<MainRunBlocking | null>();
      }
      return answered(decodeMainRunBlocking(text));
    },

    write: async (reading: MainRunBlocking): Promise<PortResult<void>> => {
      const temp = `${path}.${process.pid}.tmp`;
      try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(temp, encodeMainRunBlocking(reading), { encoding: 'utf8' });
        await rename(temp, path);
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },

    remove: async (): Promise<PortResult<void>> => {
      try {
        await rm(path, { force: true });
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },
  };
};
