// `plot-ask.mjs merge` appends one `merge` run-log line and one `person` line
// after a merge that landed, read back through the file adapter so a line the decoder drops fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';

import type { MergeResult } from '../../src/server/entry/merge.ts';
import { removeTree } from '../rm-tree.mjs';

const SHA = 'b'.repeat(40);
let answer: MergeResult = { merged: false, reason: 'host-refused', detail: 'stubbed' };
vi.mock('../../src/server/entry/merge.ts', () => ({
  mergeAt: vi.fn(async () => answer),
}));

const { appendHandMergeLine, run } = await import('../../src/server/entry/main.ts');

const LANDED: MergeResult = { merged: true, pr: 41, sha: SHA, branch: 'feature/x', defaultBranchRead: true, unpinned: false };

const made: string[] = [];
const saved = { home: process.env.PLOT_RUN_LOG_HOME, root: process.env.PLOT_REPO_ROOT };
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const tmp = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-merge-log-'));
  made.push(dir);
  return dir;
};
const readBack = async (home: string): Promise<readonly RunLogLine[]> => {
  const read = await runLogFile({ home }).read();
  if (!read.ok) throw new Error('run log unread');
  return read.value;
};

let home = '';
beforeEach(() => {
  home = tmp();
  process.env.PLOT_RUN_LOG_HOME = home;
  // A directory with no repository: the plan read fails and names no plan.
  process.env.PLOT_REPO_ROOT = tmp();
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(() => {
  restore('PLOT_RUN_LOG_HOME', saved.home);
  restore('PLOT_REPO_ROOT', saved.root);
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('plot-ask merge writes a run-log line for a merge by hand', () => {
  it('a landed merge appends its merge line and a person line beside it, both read back through runLogFile', async () => {
    answer = LANDED;
    const out = vi.fn();
    expect(await run(['merge', '41', SHA], '/nonexistent', out)).toBe(0);
    expect(out).toHaveBeenCalledWith(`${JSON.stringify(LANDED)}\n`);
    const lines = await readBack(home);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ plan: '', branch: 'feature/x', pr: '41', head: SHA, step: 'merge', outcome: 'merged by hand' });
    expect(Number.isNaN(Date.parse(lines[0]!.at))).toBe(false);
    expect(lines[1]).toMatchObject({ plan: '', branch: 'feature/x', pr: '41', head: SHA, step: 'person', outcome: 'merge: #41' });
    expect(personOutcome(lines[1]!.outcome)).toEqual({ kind: 'person', act: 'merge', detail: '#41' });
  });

  it('a refused merge appends nothing', async () => {
    answer = { merged: false, reason: 'host-refused', detail: 'stubbed' };
    expect(await run(['merge', '41', SHA], '/nonexistent', vi.fn())).toBe(1);
    expect(fs.existsSync(path.join(home, 'run-log.tsv'))).toBe(false);
  });

  it('a failing append leaves the merge exit code at 0 and says so on stderr', async () => {
    answer = LANDED;
    const blocker = path.join(tmp(), 'a-file');
    fs.writeFileSync(blocker, '');
    process.env.PLOT_RUN_LOG_HOME = path.join(blocker, 'under-a-file');
    const out = vi.fn();
    expect(await run(['merge', '41', SHA], '/nonexistent', out)).toBe(0);
    expect(out).toHaveBeenCalledWith(`${JSON.stringify(LANDED)}\n`);
    expect(process.stderr.write).toHaveBeenCalledWith(expect.stringContaining('could not append'));
  });
});

describe('appendHandMergeLine', () => {
  it('names the plan that names the branch, and the merge time as at', async () => {
    const at = Date.parse('2026-12-08T12:00:00.000Z');
    const appended = await appendHandMergeLine(LANDED, runLogFile({ home }), async () => '2026-12-05-handoffs', () => at);
    expect(appended).toBe(true);
    expect(await readBack(home)).toEqual([
      { plan: '2026-12-05-handoffs', branch: 'feature/x', pr: '41', head: SHA, step: 'merge', outcome: 'merged by hand', at: '2026-12-08T12:00:00.000Z' },
    ]);
  });

  it('a plan read that throws names no plan and still appends', async () => {
    const appended = await appendHandMergeLine(LANDED, runLogFile({ home }), async () => { throw new Error('boom'); });
    expect(appended).toBe(true);
    expect((await readBack(home))[0]).toMatchObject({ plan: '', outcome: 'merged by hand' });
  });
});
