import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import { decodeForeignPrIndex, encodeForeignPrIndex, type ForeignPrIndex } from '../../entities/foreign-pr-index.js';
import type { ForeignPrIndexStore } from '../../ports/foreign-pr-index.js';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.js';
import { PR_INDEX_HOME_ENV } from '../pr-index/pr-index-file.js';

/** The store's filename under the index directory. */
const FILENAME = 'foreign-prs.json';

/** The seams a test needs so a suite never touches the operator's own store. */
export interface ForeignPrIndexFileOptions {
  /** The repository to resolve the store for; the process's cwd when omitted. */
  cwd?: string;
  /** The held answers that place the file; this process's own when omitted. */
  answers?: FixedAnswers;
  /** An explicit store directory, bypassing the git lookup. */
  home?: string;
  /** Reads the environment; defaults to `process.env`. */
  env?: Record<string, string | undefined>;
}

/** Whether a failure was the file not being there. */
const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/**
 * Keeps one repository's foreign PR store at
 * `<common git dir>/.plot/state/index/foreign-prs.json`.
 *
 * The directory is the PR index's: `PLOT_PR_INDEX_HOME` overrides it, as it
 * does for `prIndexFile`, so a suite that isolates the PR index isolates this
 * store too.
 *
 * @param options - explicit paths or environment, for tests.
 * @returns a `ForeignPrIndexStore` backed by one file per repository.
 */
export const foreignPrIndexFile = (options: ForeignPrIndexFileOptions = {}): ForeignPrIndexStore => {
  const env = options.env ?? process.env;
  let cached: string | null | undefined;
  const dirOf = async (): Promise<string | null> => {
    if (options.home !== undefined && options.home !== '') return options.home;
    const override = env[PR_INDEX_HOME_ENV];
    if (override !== undefined && override !== '') return override;
    if (cached !== undefined) return cached;
    const run = await (options.answers ?? processAnswers).commonDir(options.cwd);
    const out = run.stdout.trim();
    cached = run.code !== 0 || out === '' ? null : join(resolve(options.cwd ?? process.cwd(), out), '.plot', 'state', 'index');
    return cached;
  };
  const pathOf = async (): Promise<string | null> => {
    const dir = await dirOf();
    return dir === null ? null : join(dir, FILENAME);
  };

  return {
    location: async (): Promise<PortResult<string>> => {
      const path = await pathOf();
      return path === null ? failed<string>() : answered(path);
    },

    read: async (): Promise<PortResult<ForeignPrIndex | null>> => {
      const path = await pathOf();
      if (path === null) return failed<ForeignPrIndex | null>();
      let text: string;
      try {
        text = await readFile(path, 'utf8');
      } catch (error) {
        if (isMissing(error)) return answered(null);
        return failed<ForeignPrIndex | null>();
      }
      return answered(decodeForeignPrIndex(text));
    },

    write: async (index: ForeignPrIndex): Promise<PortResult<void>> => {
      const path = await pathOf();
      if (path === null) return failed<void>();
      const temp = `${path}.${process.pid}.tmp`;
      try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(temp, encodeForeignPrIndex(index), { encoding: 'utf8' });
        await rename(temp, path);
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },
  };
};
