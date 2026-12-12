import { appendFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import type { SliceRefusal, RefusedSliceRecord } from '../../ports/refused-slices.ts';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.ts';

/**
 * The environment variable naming the record's directory, for tests.
 *
 * A suite that wrote to the operator's own record would hold a real slice in
 * the operator's queue.
 */
export const REFUSED_SLICES_HOME_ENV = 'PLOT_REFUSED_SLICES_HOME';

/** The record's filename, under the common git dir's `.plot/state/`. */
const FILE = 'refused-slices.tsv';

/** The seams the adapter needs so a test never touches the operator's own file. */
export interface RefusedSlicesFileOptions {
  /** The checkout to resolve the record for; the process's cwd when omitted. */
  cwd?: string;
  /** The held answers that place the file; this process's own when omitted. */
  answers?: FixedAnswers;
  /** An explicit record directory, bypassing the git lookup. */
  home?: string;
  /** Reads the environment; defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The clock stamped on a new line; defaults to the system clock. */
  now?: () => Date;
}

/** Whether a failure was the file simply not being there. */
const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/** The lines a record's text holds, blank lines dropped. */
const linesIn = (text: string): readonly string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** The branch a line names: its first column. */
const branchOf = (line: string): string => line.split('\t')[0].trim();

/** The branches a record's text holds. */
const branchesIn = (text: string): readonly string[] => linesIn(text).map(branchOf);

/** One column's text on one line, so it cannot split a row. */
const oneColumn = (text: string): string => text.replace(/[\t\r\n]+/g, ' ').trim();

/**
 * Reads, appends and releases `.plot/state/refused-slices.tsv` for ONE repository.
 *
 * **THE PATH COMES FROM `--git-common-dir`**, resolved against `cwd`, so a
 * desk and the main checkout name the same file. See {@link RefusedSliceRecord}.
 *
 * @param options - explicit paths or environment, for tests.
 * @returns a {@link RefusedSliceRecord} backed by one file per repository.
 */
export const refusedSlicesFile = (options: RefusedSlicesFileOptions = {}): RefusedSliceRecord => {
  const env = options.env ?? process.env;

  /** The record's directory, from the COMMON git dir — cached per instance. */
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
    // `--git-common-dir` answers relatively in the checkout it is run from.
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
    has: async (branch: string): Promise<PortResult<boolean>> => {
      const dir = await dirOf();
      if (dir === null) return answered(false);
      const text = await textOf(join(dir, FILE));
      if (text === null) return failed<boolean>();
      return answered(branchesIn(text).includes(branch));
    },

    refusal: async (branch: string): Promise<PortResult<SliceRefusal | null>> => {
      const dir = await dirOf();
      if (dir === null) return answered(null);
      const text = await textOf(join(dir, FILE));
      if (text === null) return failed<SliceRefusal | null>();
      const line = linesIn(text).find((l) => branchOf(l) === branch);
      if (line === undefined) return answered(null);
      const [, session = '', reason = '', at = ''] = line.split('\t');
      return answered({ session, reason, at });
    },

    record: async (branch, detail): Promise<PortResult<void>> => {
      if (branch === '') return answered(undefined);
      const dir = await dirOf();
      if (dir === null) return failed<void>();
      const path = join(dir, FILE);
      const text = await textOf(path);
      if (text === null) return failed<void>();
      if (branchesIn(text).includes(branch)) return answered(undefined);
      try {
        await mkdir(dirname(path), { recursive: true });
        // A file whose last line has no newline gets one first, so the
        // appended branch never joins the previous line.
        const lead = text === '' || text.endsWith('\n') ? '' : '\n';
        const columns =
          detail === undefined
            ? ''
            : `\t${oneColumn(detail.session)}\t${oneColumn(detail.reason)}\t${(options.now?.() ?? new Date()).toISOString()}`;
        await appendFile(path, `${lead}${branch}${columns}\n`, { encoding: 'utf8' });
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },

    release: async (branch): Promise<PortResult<void>> => {
      const dir = await dirOf();
      if (dir === null) return failed<void>();
      const path = join(dir, FILE);
      const text = await textOf(path);
      if (text === null) return failed<void>();
      const kept = text.split('\n').filter((line) => line.trim() === '' || branchOf(line) !== branch);
      const next = kept.join('\n');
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
