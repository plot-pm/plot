import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import { decodeScanListingIndex, encodeScanListingIndex, type ScanListingIndex } from '../../entities/scan-listing-index.js';
import type { ScanListingIndexStore } from '../../ports/scan-listing-index.js';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.js';
import { ISSUE_INDEX_HOME_ENV } from '../issue-index/issue-index-file.js';

/**
 * The environment variable that names the file's directory: the issue index's
 * own, since both files live in `.plot/state/index/`. A suite that sets it
 * never touches the operator's file.
 */
export const SCAN_LISTING_HOME_ENV = ISSUE_INDEX_HOME_ENV;

/** The file's name under `.plot/state/index/`. */
export const SCAN_LISTING_FILENAME = 'scan-listing.json';

/** The seams a test needs so a suite never touches the operator's file. */
export interface ScanListingFileOptions {
  /** The repository to resolve the file for; the process's cwd when omitted. */
  cwd?: string;
  /** The held answers that place the file; this process's own when omitted. */
  answers?: FixedAnswers;
  /** An explicit directory, bypassing the git lookup and the environment. */
  home?: string;
  /** Reads the environment; defaults to `process.env`. */
  env?: Record<string, string | undefined>;
}

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/**
 * Keeps one repository's scan listing file, resolved from the common git dir
 * so that a removed worktree never takes the file with it.
 *
 * @param options - explicit paths or environment, for tests.
 * @returns a store over `.plot/state/index/scan-listing.json`.
 */
export const scanListingFile = (options: ScanListingFileOptions = {}): ScanListingIndexStore => {
  const env = options.env ?? process.env;
  let cached: string | null | undefined;
  const dirOf = async (): Promise<string | null> => {
    if (options.home !== undefined && options.home !== '') return options.home;
    const override = env[SCAN_LISTING_HOME_ENV];
    if (override !== undefined && override !== '') return override;
    if (cached !== undefined) return cached;
    const run = await (options.answers ?? processAnswers).commonDir(options.cwd);
    const out = run.stdout.trim();
    cached = run.code !== 0 || out === '' ? null : join(resolve(options.cwd ?? process.cwd(), out), '.plot', 'state', 'index');
    return cached;
  };
  const pathOf = async (): Promise<string | null> => {
    const dir = await dirOf();
    return dir === null ? null : join(dir, SCAN_LISTING_FILENAME);
  };

  return {
    read: async (): Promise<PortResult<ScanListingIndex | null>> => {
      const path = await pathOf();
      if (path === null) return failed<ScanListingIndex | null>();
      try {
        return answered(decodeScanListingIndex(await readFile(path, 'utf8')));
      } catch (error) {
        return isMissing(error) ? answered(null) : failed<ScanListingIndex | null>();
      }
    },

    write: async (index: ScanListingIndex): Promise<PortResult<void>> => {
      const path = await pathOf();
      if (path === null) return failed<void>();
      const temp = `${path}.${process.pid}.tmp`;
      try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(temp, encodeScanListingIndex(index), { encoding: 'utf8' });
        await rename(temp, path);
        return answered(undefined);
      } catch {
        await rm(temp, { force: true }).catch(() => undefined);
        return failed<void>();
      }
    },
  };
};
