// `deskMergedWords`: the third field of `plot-ask.mjs desk-states`, read from
// the PR index's file through `prIndexRowsOf` and never from the host.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prIndexFile } from '@plot-pm/domain/adapters';
import { PR_INDEX_VERSION, type PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import { prIndexRowsOf } from '@plot-pm/fleet/shared/walk-index';

import { deskMergedWords } from '../../src/server/entry/main.js';
import { removeTree } from '../rm-tree.mjs';

const row = (number: number, head: string, state: string, draft = false): PrIndexRow => ({
  number,
  head,
  state,
  draft,
  checks: 'none',
  review: '',
  url: '',
});

const host = { backend: async () => ({ ok: true, value: 'github' }) } as unknown as Host;

describe('deskMergedWords', () => {
  let home = '';
  const desks = ['/desk/a', '/desk/b'];
  const branchOf = async (desk: string) => ({ ok: true as const, value: desk === '/desk/a' ? 'bug/a' : 'feature/b' });
  const words = () => deskMergedWords(desks, branchOf, prIndexRowsOf(host, prIndexFile({ home, env: {} })));
  const writeStore = (body: string): void => fs.writeFileSync(path.join(home, 'github.json'), body);
  const storeOf = (rows: readonly PrIndexRow[], v = PR_INDEX_VERSION): string =>
    JSON.stringify({ v, connector: 'github', watermark: null, complete: true, at: '2026-12-04T05:00:00Z', rows });

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-desk-merged-words-'));
  });

  afterEach(() => {
    removeTree(home);
  });

  it('names the PR a settled merged row holds for the desk branch', async () => {
    writeStore(storeOf([row(77, 'bug/a', 'MERGED')]));
    expect(await words()).toEqual(['merged (PR #77)', '']);
  });

  it('names nothing where no store is held', async () => {
    expect(await words()).toEqual(['', '']);
  });

  it('names nothing where the store holds no row for the branch', async () => {
    writeStore(storeOf([row(5, 'feature/other', 'MERGED')]));
    expect(await words()).toEqual(['', '']);
  });

  it('names nothing for a store of another version', async () => {
    writeStore(storeOf([row(77, 'bug/a', 'MERGED')], PR_INDEX_VERSION + 1));
    expect(await words()).toEqual(['', '']);
  });

  it('names nothing for a store it cannot parse', async () => {
    writeStore('{not json');
    expect(await words()).toEqual(['', '']);
  });

  it('names nothing where an OPEN row stands beside the merged one, or the merged row is a draft', async () => {
    writeStore(storeOf([row(77, 'bug/a', 'MERGED'), row(78, 'bug/a', 'OPEN'), row(80, 'feature/b', 'MERGED', true)]));
    expect(await words()).toEqual(['', '']);
  });

  it('names nothing for a desk whose branch cannot be read or is detached', async () => {
    writeStore(storeOf([row(77, 'bug/a', 'MERGED')]));
    const unread = async (desk: string) =>
      desk === '/desk/a' ? ({ ok: false as const, error: { kind: 'failed' } } as never) : ({ ok: true as const, value: '' });
    expect(await deskMergedWords(desks, unread, prIndexRowsOf(host, prIndexFile({ home, env: {} })))).toEqual(['', '']);
  });

  it('reads nothing for no desks', async () => {
    let read = false;
    expect(await deskMergedWords([], branchOf, async () => { read = true; return []; })).toEqual([]);
    expect(read).toBe(false);
  });
});
