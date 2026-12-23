// `plot-ask.mjs merge` prints the hand-merge answer as one JSON line and exits 0 on a landed
// merge, 1 on a refusal. It writes no run-log line: the board has no run log.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HandMergeResult } from '../../src/server/entry/merge.ts';
import { removeTree } from '../rm-tree.ts';

const SHA = 'b'.repeat(40);
let answer: HandMergeResult = { merged: false, reason: 'host-refused', detail: 'stubbed' };
vi.mock('../../src/server/entry/merge.ts', () => ({
  handMergeAt: vi.fn(async () => answer),
}));

const { run } = await import('../../src/server/entry/main.ts');

const LANDED: HandMergeResult = { merged: true, pr: 41, sha: SHA, branch: 'feature/x' };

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

let home = '';
beforeEach(() => {
  home = tmp();
  process.env.PLOT_RUN_LOG_HOME = home;
  process.env.PLOT_REPO_ROOT = tmp();
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(() => {
  restore('PLOT_RUN_LOG_HOME', saved.home);
  restore('PLOT_REPO_ROOT', saved.root);
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('plot-ask merge by hand writes no run-log line', () => {
  it('a landed merge prints its answer, exits 0 and writes nothing under the log home', async () => {
    answer = LANDED;
    const out = vi.fn();
    expect(await run(['merge', '41', SHA], '/nonexistent', out)).toBe(0);
    expect(out).toHaveBeenCalledWith(`${JSON.stringify(LANDED)}\n`);
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it('a refused merge exits 1 and writes nothing under the log home', async () => {
    answer = { merged: false, reason: 'host-refused', detail: 'stubbed' };
    expect(await run(['merge', '41', SHA], '/nonexistent', vi.fn())).toBe(1);
    expect(fs.readdirSync(home)).toEqual([]);
  });
});
