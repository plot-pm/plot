import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { PR_INDEX_VERSION } from '@plot-pm/domain/entities/pr-index';
import { hostFixture, prIndexFile } from '@plot-pm/domain/adapters';
import { foreignPrIndexFile } from '@plot-pm/domain/adapters/foreign-pr-index/foreign-pr-index-file';

import type { BuildBoardOptions } from '../../src/server/board.ts';
import { boardScanWalk } from '../../src/server/fleet.ts';
import { removeTree } from '../rm-tree.ts';

/**
 * THE BOARD'S DISPLAY SCAN READS THE PR INDEX AND THE FOREIGN PR STORE (#3769).
 *
 * After a board restart under a throttled Bitbucket, merged slices read
 * `unknown` because the board's walk was handed no index rows.
 */

const made: string[] = [];
const saved = process.env.PLOT_PR_INDEX_HOME;

afterEach(() => {
  if (saved === undefined) delete process.env.PLOT_PR_INDEX_HOME;
  else process.env.PLOT_PR_INDEX_HOME = saved;
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('boardScanWalk', () => {
  it('passes the PR index rows and the foreign PR store to the walk, and writes neither', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-scan-'));
    const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-repo-'));
    made.push(home, repoRoot);
    process.env.PLOT_PR_INDEX_HOME = home;
    const row = { number: 7, head: 'feature/gone', state: 'MERGED', draft: false, checks: 'none', review: 'none', url: '', headSha: 'abcdef123456' };
    await prIndexFile({ home }).write('bitbucket', { v: PR_INDEX_VERSION, connector: 'bitbucket', watermark: null, complete: true, at: '2026-11-28T10:00:00Z', rows: [row] });
    await foreignPrIndexFile({ home }).write({ v: 1, at: '2026-11-28T10:00:00Z', rows: [{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '2026-11-28T10:00:00Z' }] });
    const before = fs.readdirSync(home).map((name) => [name, fs.statSync(path.join(home, name)).mtimeMs]);

    const walk = boardScanWalk({ repoRoot, scriptsDir: repoRoot, hostAdapter: hostFixture({ backend: 'bitbucket' }) } as BuildBoardOptions);

    expect(walk.prIndexRows).toBeDefined();
    expect(walk.foreignMerged).toBeDefined();
    expect((await walk.prIndexRows!()).map((r) => r.head)).toEqual(['feature/gone']);
    expect([...(await walk.foreignMerged!())]).toEqual(['ws/portal#31']);
    expect(fs.readdirSync(home).map((name) => [name, fs.statSync(path.join(home, name)).mtimeMs])).toEqual(before);
  });
});
