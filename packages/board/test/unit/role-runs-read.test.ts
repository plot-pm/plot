import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readRoleRuns } from '../../src/server/fleet.ts';

let root = '';
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'role-runs-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const state = (name: string, body: string): void => {
  const file = join(root, '.plot', 'state', name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, body);
};

const lock = (name: string, body: string): void => {
  const dir = join(root, '.git', 'plot', 'state', 'reviews');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), body);
};

describe('readRoleRuns', () => {
  it('reads one agent per source and leaves the rest when one file is unparseable', async () => {
    const now = Date.now();
    state('review-in-flight.json', JSON.stringify([{ pr: 7, head: 'abcdef123', pid: process.pid, startedAt: now, mode: 'review' }]));
    state('fixer-attempts/8.json', 'not json');
    state('auto-design-in-flight.json', '{bad');
    const runs = await readRoleRuns(root, now);
    expect(runs.map((r) => r.role)).toEqual(['reviewer']);
  });

  it('reads a live plot-review run lock as a reviewer run for its PR', async () => {
    const sha = 'abcdef1234567890abcdef1234567890abcdef12';
    lock(`42-${sha}.lock`, `${process.pid}\trun-1\n`);
    const runs = await readRoleRuns(root, Date.now());
    expect(runs.map((r) => [r.role, r.pr, r.head])).toEqual([['reviewer', 42, sha]]);
  });

  it('merges a lock and an in-flight entry on the same head into one run', async () => {
    const now = Date.now();
    const sha = 'abcdef1234567890abcdef1234567890abcdef12';
    state('review-in-flight.json', JSON.stringify([{ pr: 42, head: sha.slice(0, 7), pid: process.pid, startedAt: now, mode: 'review' }]));
    lock(`42-${sha}.lock`, `${process.pid}\trun-1\n`);
    expect((await readRoleRuns(root, now)).filter((r) => r.role === 'reviewer')).toHaveLength(1);
  });

  it('keeps the in-flight runs when the lock directory is missing', async () => {
    const now = Date.now();
    state('review-in-flight.json', JSON.stringify([{ pr: 7, head: 'abcdef123', pid: process.pid, startedAt: now, mode: 'review' }]));
    expect((await readRoleRuns(root, now)).map((r) => [r.role, r.pr])).toEqual([['reviewer', 7]]);
  });

  it('reads no agent from an empty state directory', async () => {
    expect(await readRoleRuns(root, Date.now())).toEqual([]);
  });
});
