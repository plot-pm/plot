import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { foreignPrIndexFile } from '../src/adapters/foreign-pr-index/foreign-pr-index-file.ts';
import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.ts';
import { FOREIGN_PR_INDEX_VERSION, decodeForeignPrIndex, encodeForeignPrIndex, type ForeignPrIndex } from '../src/entities/foreign-pr-index.ts';
import { isAnswered } from '../src/port-result.ts';
import type { PlanRecordBranch } from '../src/ports/plan-store.ts';
import { foldForeignPrs, foreignMergedBranches, foreignPrKey, foreignStoreMerged, namedForeignReferences } from '../src/rules/foreign-pr-store.ts';

const store = (rows: ForeignPrIndex['rows']): ForeignPrIndex => ({ v: FOREIGN_PR_INDEX_VERSION, at: '2026-11-28T10:00:00Z', rows });
const branch = (name: string, line: string, waitsOn: string[] = []): PlanRecordBranch =>
  ({ branch: name, deferred: false, deferredReason: '', claimed: '', waitsOn, line });

describe('decodeForeignPrIndex', () => {
  it('round-trips a store', () => {
    const index = store([{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '2026-11-28T09:00:00Z' }]);
    expect(decodeForeignPrIndex(encodeForeignPrIndex(index))).toEqual(index);
  });

  it('reads no store from empty text, bad JSON, another version or another shape', () => {
    expect(decodeForeignPrIndex('')).toBeNull();
    expect(decodeForeignPrIndex('{not json')).toBeNull();
    expect(decodeForeignPrIndex(JSON.stringify({ ...store([]), v: 2 }))).toBeNull();
    expect(decodeForeignPrIndex(JSON.stringify({ v: 1, at: '', rows: [{ repo: 'ws/portal', number: 31 }] }))).toBeNull();
  });
});

describe('foreignStoreMerged', () => {
  it('answers the keys of this backend only, and the empty set with no store', () => {
    const index = store([
      { backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '' },
      { backend: 'github', repo: 'acme/other', number: 4, at: '' },
    ]);
    expect([...foreignStoreMerged(index, 'bitbucket')]).toEqual(['ws/portal#31']);
    expect(foreignStoreMerged(index, '').size).toBe(0);
    expect(foreignStoreMerged(null, 'bitbucket').size).toBe(0);
  });

  it('spells a key with the repository in lower case', () => {
    expect(foreignPrKey({ repo: 'WS/Portal', number: 31 })).toBe('ws/portal#31');
  });
});

describe('namedForeignReferences', () => {
  it('names the arrows of live plans and of a finished plan\'s branch a live plan waits on', () => {
    const plans = [
      planRecord({ phase: 'approved', slices: [{ name: 'a', branches: [branch('feature/p', '- `feature/p` — x → WS/Portal#31'), branch('feature/n', '- `feature/n` — y', ['feature/old'])] }] }),
      planRecord({ phase: 'released', slices: [{ name: 'b', branches: [branch('feature/old', '- `feature/old` — z → ws/api#5'), branch('feature/gone', '- `feature/gone` — w → ws/api#6')] }] }),
      planRecord({ phase: 'draft', slices: [{ name: 'c', branches: [branch('feature/dup', '- `feature/dup` — v → ws/portal#31'), branch('feature/own', '- `feature/own` — u → acme/repo#9')] }] }),
    ];
    expect(namedForeignReferences(plans, 'acme/repo').map(foreignPrKey).sort()).toEqual(['ws/api#5', 'ws/portal#31']);
  });
});

describe('foldForeignPrs', () => {
  const portal = { repo: 'ws/portal', number: 31 };
  const api = { repo: 'ws/api', number: 5 };

  it('adds a named merged PR, keeps a held one with its first time, and drops one no live plan names', () => {
    const held = store([
      { backend: 'bitbucket', repo: 'ws/api', number: 5, at: '2026-11-01T00:00:00Z' },
      { backend: 'bitbucket', repo: 'ws/old', number: 1, at: '2026-11-01T00:00:00Z' },
      { backend: 'github', repo: 'ws/old', number: 1, at: '2026-11-01T00:00:00Z' },
    ]);
    const next = foldForeignPrs(held, { backend: 'bitbucket', named: [portal, api], merged: [portal, api], at: '2026-11-28T10:00:00Z' });
    expect(next).toEqual(store([
      { backend: 'github', repo: 'ws/old', number: 1, at: '2026-11-01T00:00:00Z' },
      { backend: 'bitbucket', repo: 'ws/api', number: 5, at: '2026-11-01T00:00:00Z' },
      { backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '2026-11-28T10:00:00Z' },
    ]));
  });

  it('holds no PR that no live plan names, merged or not', () => {
    expect(foldForeignPrs(null, { backend: 'bitbucket', named: [], merged: [portal], at: 'now' }).rows).toEqual([]);
  });
});

describe('foreignPrIndexFile', () => {
  const home = mkdtempSync(join(tmpdir(), 'plot-foreign-pr-'));
  afterAll(() => rmSync(home, { recursive: true, force: true }));

  it('reads no store where the file is missing or does not decode, and reads back what it wrote', async () => {
    const file = foreignPrIndexFile({ home });
    const missing = await file.read();
    expect(isAnswered(missing) && missing.value).toBeNull();
    writeFileSync(join(home, 'foreign-prs.json'), '{"v":99}');
    const other = await file.read();
    expect(isAnswered(other) && other.value).toBeNull();
    const index = store([{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: 'now' }]);
    expect(isAnswered(await file.write(index))).toBe(true);
    const back = await file.read();
    expect(isAnswered(back) && back.value).toEqual(index);
    expect(JSON.parse(readFileSync(join(home, 'foreign-prs.json'), 'utf8')).rows).toHaveLength(1);
  });
});

describe('foreignMergedBranches', () => {
  it('names a foreign branch whose arrow the store holds merged, and no other — a branch without a line included', () => {
    const plans = [
      planRecord({
        phase: 'approved',
        slices: [{
          name: 'a',
          branches: [
            branch('feature/merged', '- `feature/merged` — x → WS/Portal#31'),
            branch('feature/open', '- `feature/open` — y → ws/portal#32'),
            branch('feature/own', '- `feature/own` — z → acme/repo#31'),
            branch('feature/local', '- `feature/local` — w'),
            { branch: 'feature/unread', deferred: false, deferredReason: '', claimed: '', waitsOn: [] },
          ],
        }],
      }),
    ];
    expect([...foreignMergedBranches(plans, 'acme/repo', new Set(['ws/portal#31', 'acme/repo#31']))]).toEqual(['feature/merged']);
    expect(foreignMergedBranches(plans, 'acme/repo', new Set()).size).toBe(0);
  });
});
