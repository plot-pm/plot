import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { answered } from '@plot-pm/domain';
import { prHoldPersonFile } from '@plot-pm/domain/adapters';

import type { HandMergePorts } from '../../src/server/entry/merge.ts';
import { removeTree } from '../rm-tree.ts';
import { gitStateHome } from '../state-home-root.ts';

/**
 * `plot-ask.mjs merge` RUN FROM A LINKED WORKTREE reads the state files under
 * the main checkout. The workflow is replaced, so nothing reaches a host: the test captures the
 * ports the entry builds and reads through them.
 */

const merged: HandMergePorts[] = [];
vi.mock('../../src/server/entry/merge.ts', () => ({
  handMergeAt: vi.fn(async (ports: HandMergePorts) => {
    merged.push(ports);
    return { merged: false, reason: 'host-refused', detail: 'stubbed' };
  }),
}));

const { run } = await import('../../src/server/entry/main.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const SHA = 'a'.repeat(40);

const HOLD = { v: 1, pr: 7, act: 'hold', at: '2026-11-21T07:00:00Z', by: 'jwloka', reason: 'demo' } as const;

const made: string[] = [];
const savedEnv = {
  root: process.env.PLOT_REPO_ROOT,
  scripts: process.env.PLOT_SCRIPTS_DIR,
  unattended: process.env.PLOT_UNATTENDED,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  merged.splice(0);
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_UNATTENDED', savedEnv.unattended);
  for (const dir of made.splice(0)) removeTree(dir);
});

/** A main checkout holding a person's hold, and a linked worktree with no state of its own. */
const deskOverMain = async (): Promise<string> => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-desk-')));
  made.push(base);
  const main = path.join(base, 'main');
  fs.mkdirSync(main);
  const home = gitStateHome(main);
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'one'], { cwd: main, stdio: 'ignore' });
  const desk = path.join(main, '.worktrees', 'desk');
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'slice', desk], { cwd: main, stdio: 'ignore' });
  expect((await prHoldPersonFile(home).write(HOLD)).ok).toBe(true);
  expect(fs.existsSync(path.join(desk, '.plot', 'state'))).toBe(false);
  process.env.PLOT_REPO_ROOT = desk;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_UNATTENDED;
  return desk;
};

describe('plot-ask run from a linked worktree', () => {
  it('merge reads a person\'s hold from the main checkout\'s state home', async () => {
    await deskOverMain();
    expect(await run(['merge', '7', SHA], HERE, vi.fn())).toBe(1);
    expect(merged).toHaveLength(1);
    expect(await merged[0]!.prHold.read(7)).toEqual(answered({ kind: 'record', record: HOLD }));
  });
});
