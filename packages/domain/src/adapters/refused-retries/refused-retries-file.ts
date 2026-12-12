import { appendFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import type { RefusedRetryMarks } from '../../ports/refused-retries.ts';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.ts';
import { REFUSED_SLICES_HOME_ENV } from '../refused-slices/refused-slices-file.ts';

/** The record's filename, under the common git dir's `.plot/state/`, beside `refused-slices.tsv`. */
const FILE = 'refused-retries.tsv';

/** The seams the adapter needs so a test never touches the operator's own file. */
export interface RefusedRetriesFileOptions {
  /** The checkout to resolve the record for; the process's cwd when omitted. */
  cwd?: string;
  /** The held answers that place the file; this process's own when omitted. */
  answers?: FixedAnswers;
  /** An explicit record directory, bypassing the git lookup. */
  home?: string;
  /** Reads the environment; defaults to `process.env`. `PLOT_REFUSED_SLICES_HOME` places this file too. */
  env?: Record<string, string | undefined>;
  /** The clock stamped on a new line; defaults to the system clock. */
  now?: () => Date;
}

/** Whether a failure was the file simply not being there. */
const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/** The branch a line names: its first column. */
const branchOf = (line: string): string => line.split('\t')[0].trim();

/** The branches a record's text holds, blank lines dropped. */
const branchesIn = (text: string): readonly string[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(branchOf);

/**
 * Reads and writes `.plot/state/refused-retries.tsv` for ONE repository. The
 * path comes from `--git-common-dir` resolved against `cwd`, so a desk and the
 * main checkout name the same file. See {@link RefusedRetryMarks}.
 *
 * @param options - explicit paths or environment, for tests.
 * @returns a {@link RefusedRetryMarks} backed by one file per repository.
 */
export const refusedRetriesFile = (options: RefusedRetriesFileOptions = {}): RefusedRetryMarks => {
  const env = options.env ?? process.env;

  let cached: string | null | undefined;
  const dirOf = async (): Promise<string | null> => {
    if (options.home !== undefined && options.home !== '') return options.home;
    const override = env[REFUSED_SLICES_HOME_ENV];
    if (override !== undefined && override !== '') return override;
    if (cached !== undefined) return cached;
    const run = await (options.answers ?? processAnswers).commonDir(options.cwd);
    const out = run.stdout.trim();
    if (run.code !== 0 || out === '') {
      cached = null;
      return cached;
    }
    cached = join(resolve(options.cwd ?? process.cwd(), out), '.plot', 'state');
    return cached;
  };

  /** The record's text; `''` for a missing file, `null` for any other read error. */
  const textOf = async (path: string): Promise<string | null> => {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      return isMissing(error) ? '' : null;
    }
  };

  return {
    retries: async (branch): Promise<PortResult<number>> => {
      const dir = await dirOf();
      if (dir === null) return failed<number>();
      const text = await textOf(join(dir, FILE));
      if (text === null) return failed<number>();
      return answered(branchesIn(text).includes(branch) ? 1 : 0);
    },

    mark: async (branch): Promise<PortResult<void>> => {
      if (branch === '') return answered(undefined);
      const dir = await dirOf();
      if (dir === null) return failed<void>();
      const path = join(dir, FILE);
      const text = await textOf(path);
      if (text === null) return failed<void>();
      if (branchesIn(text).includes(branch)) return answered(undefined);
      try {
        await mkdir(dirname(path), { recursive: true });
        const lead = text === '' || text.endsWith('\n') ? '' : '\n';
        await appendFile(path, `${lead}${branch}\t${(options.now?.() ?? new Date()).toISOString()}\n`, { encoding: 'utf8' });
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },

    clear: async (branch): Promise<PortResult<void>> => {
      const dir = await dirOf();
      if (dir === null) return failed<void>();
      const path = join(dir, FILE);
      const text = await textOf(path);
      if (text === null) return failed<void>();
      const next = text
        .split('\n')
        .filter((line) => line.trim() === '' || branchOf(line) !== branch)
        .join('\n');
      if (next === text) return answered(undefined);
      const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
      try {
        await writeFile(temp, next, { encoding: 'utf8' });
        await rename(temp, path);
        return answered(undefined);
      } catch {
        await unlink(temp).catch(() => undefined);
        return failed<void>();
      }
    },
  };
};
