import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { pinnedTipsFile } from '../src/adapters/pinned-tips/pinned-tips-file.js';
import { isAnswered, type PortResult } from '../src/port-result.js';
import { tempDirs } from './fixtures/temp-dirs.js';

const tempDir = tempDirs();

const answer = <T>(result: PortResult<T>): T => {
  expect(isAnswered(result)).toBe(true);
  if (!isAnswered(result)) throw new Error('unreachable: asserted above');
  return result.value;
};

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** Whether `ref` resolves in `repo`. */
const refExists = (repo: string, ref: string): boolean => {
  try {
    git(repo, 'rev-parse', '--verify', '--quiet', ref);
    return true;
  } catch {
    return false;
  }
};

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-05T12:00:00.000Z');
const daysAgo = (days: number): string => new Date(NOW.getTime() - days * DAY).toISOString();

let repo = '';
let home = '';
let sha = '';

beforeEach(() => {
  repo = tempDir('plot-pinned-tips-repo-');
  home = tempDir('plot-pinned-tips-home-');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, '-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'init');
  sha = git(repo, 'rev-parse', 'HEAD');
});

/** Writes the record's rows as given, one `ref\tsha\tat` line each. */
const writeRows = (rows: readonly (readonly [string, string])[]): void => {
  writeFileSync(join(home, 'reaped.tsv'), `${rows.map(([ref, at]) => `${ref}\t${sha}\t${at}`).join('\n')}\n`);
};

const rowsLeft = (): string[] => readFileSync(join(home, 'reaped.tsv'), 'utf8').split('\n').filter(Boolean);

describe('prune and a ref two rows name', () => {
  it('keeps a stale row\'s ref while a younger row names the same ref', async () => {
    const ref = `refs/plot/reaped/feature/x/${sha}`;
    git(repo, 'update-ref', ref, sha);
    writeRows([
      [ref, daysAgo(31)],
      [ref, daysAgo(1)],
    ]);

    const removed = answer(await pinnedTipsFile({ cwd: repo, home }).prune(30 * DAY, NOW));

    expect(removed).not.toContain(ref);
    expect(refExists(repo, ref)).toBe(true);
    expect(rowsLeft()).toEqual([`${ref}\t${sha}\t${daysAgo(1)}`]);
  });

  it('deletes a stale row\'s ref that no younger row names', async () => {
    const old = `refs/plot/reaped/feature/old/${sha}`;
    const young = `refs/plot/reaped/feature/young/${sha}`;
    git(repo, 'update-ref', old, sha);
    git(repo, 'update-ref', young, sha);
    writeRows([
      [old, daysAgo(31)],
      [young, daysAgo(1)],
    ]);

    const removed = answer(await pinnedTipsFile({ cwd: repo, home }).prune(30 * DAY, NOW));

    expect(removed).toEqual([old]);
    expect(refExists(repo, old)).toBe(false);
    expect(refExists(repo, young)).toBe(true);
    expect(rowsLeft()).toEqual([`${young}\t${sha}\t${daysAgo(1)}`]);
  });
});
