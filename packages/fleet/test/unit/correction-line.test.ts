import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runLogFile } from '@plot-pm/domain/adapters';

import { correctionLine } from '../../src/server/entry/worker-loop.js';
import { removeTree } from '../rm-tree.mjs';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) removeTree(dir);
});

/** Appends the correction line for `feature/x` and reads the run log back through the file adapter. */
const appendAndRead = async (deps: Parameters<typeof correctionLine>[0]): Promise<string[][]> => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-correction-log-'));
  made.push(home);
  const runLog = runLogFile({ home });
  await runLog.append(await correctionLine(deps, 'feature/x'));
  const read = await runLog.read();
  if (!read.ok) throw new Error('the run log did not read');
  return read.value.map((l) => [l.plan, l.branch, l.step, l.outcome]);
};

const planOf = async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : '');

describe('correctionLine', () => {
  it('names PLOT_SLUG where the launcher gave one', async () => {
    expect(await appendAndRead({ slug: 'the-slug', ports: { planOf } })).toEqual([['the-slug', 'feature/x', 'correction', 'moved']]);
  });

  it('names the plan that names the branch where PLOT_SLUG is unset', async () => {
    expect(await appendAndRead({ slug: '', ports: { planOf } })).toEqual([['2026-12-05-plan-a', 'feature/x', 'correction', 'moved']]);
    expect(await appendAndRead({ ports: { planOf } })).toEqual([['2026-12-05-plan-a', 'feature/x', 'correction', 'moved']]);
  });

  it('writes an empty plan where no plan names the branch, and the line reads back', async () => {
    expect(await appendAndRead({ slug: '', ports: { planOf: async () => '' } })).toEqual([['', 'feature/x', 'correction', 'moved']]);
  });

  it('writes an empty plan where the lookup is absent or rejects', async () => {
    expect(await appendAndRead({ slug: '', ports: {} })).toEqual([['', 'feature/x', 'correction', 'moved']]);
    expect(await appendAndRead({ slug: '', ports: { planOf: async () => Promise.reject(new Error('unread')) } })).toEqual([
      ['', 'feature/x', 'correction', 'moved'],
    ]);
  });
});
