import { describe, expect, it, vi } from 'vitest';

import type { PrIndexRow } from '../src/entities/pr-index.ts';
import type { PortResult } from '../src/port-result.ts';
import type { MergedAnswer } from '../src/ports/host.ts';
import { mergedNameVerdict } from '../src/rules/merged-name.ts';
import { askMergedName } from '../src/workflows/merged-name.ts';

const BRANCH = 'bug/the-name-was-used-before';

const row = (over: Partial<PrIndexRow>): PrIndexRow => ({
  number: 41,
  head: BRANCH,
  state: 'MERGED',
  draft: false,
  checks: 'none',
  review: 'none',
  url: '',
  ...over,
});

const answering = (answer: PortResult<MergedAnswer>) => vi.fn(async (_branch: string) => answer);

describe('mergedNameVerdict', () => {
  it('refuses branch-merged-before naming the branch and the index PR', () => {
    const verdict = mergedNameVerdict(BRANCH, 41, null);
    expect(verdict).toMatchObject({ kind: 'refused', reason: 'branch-merged-before', pr: 41 });
    expect(verdict.kind === 'refused' && verdict.detail).toContain(BRANCH);
    expect(verdict.kind === 'refused' && verdict.detail).toContain('#41');
  });

  it('refuses branch-merged-before with no number where only the host answered merged', () => {
    expect(mergedNameVerdict(BRANCH, null, 'merged')).toMatchObject({ kind: 'refused', reason: 'branch-merged-before', pr: null });
  });

  it('frees a name the host answers not-merged', () => {
    expect(mergedNameVerdict(BRANCH, null, 'not-merged')).toEqual({ kind: 'free' });
  });

  it('refuses unaskable where the host could not say, or was not asked', () => {
    expect(mergedNameVerdict(BRANCH, null, 'unknown')).toMatchObject({ kind: 'refused', reason: 'unaskable' });
    expect(mergedNameVerdict(BRANCH, null, null)).toMatchObject({ kind: 'refused', reason: 'unaskable' });
  });
});

describe('askMergedName', () => {
  it('refuses from a non-draft MERGED index row with no host call', async () => {
    const prMerged = answering({ ok: true, value: 'not-merged' });
    const verdict = await askMergedName(BRANCH, [row({ number: 41 })], prMerged);
    expect(verdict).toMatchObject({ kind: 'refused', reason: 'branch-merged-before', pr: 41 });
    expect(prMerged).not.toHaveBeenCalled();
  });

  it('asks the host exactly once where the index holds no row', async () => {
    const prMerged = answering({ ok: true, value: 'merged' });
    expect(await askMergedName(BRANCH, [], prMerged)).toMatchObject({ kind: 'refused', reason: 'branch-merged-before' });
    expect(prMerged).toHaveBeenCalledTimes(1);
    expect(prMerged).toHaveBeenCalledWith(BRANCH);
  });

  it('asks the host where the only merged row is a draft, or an OPEN row sits beside it', async () => {
    const draft = answering({ ok: true, value: 'not-merged' });
    expect(await askMergedName(BRANCH, [row({ draft: true })], draft)).toEqual({ kind: 'free' });
    expect(draft).toHaveBeenCalledTimes(1);
    const reopened = answering({ ok: true, value: 'not-merged' });
    expect(await askMergedName(BRANCH, [row({}), row({ number: 50, state: 'OPEN' })], reopened)).toEqual({ kind: 'free' });
    expect(reopened).toHaveBeenCalledTimes(1);
  });

  it('frees a name the host answers not-merged', async () => {
    expect(await askMergedName(BRANCH, [], answering({ ok: true, value: 'not-merged' }))).toEqual({ kind: 'free' });
  });

  it('refuses unaskable where the host call fails, answers unknown or throws', async () => {
    const failed = answering({ ok: false, why: 'failed', reason: 'offline' });
    expect(await askMergedName(BRANCH, [], failed)).toMatchObject({ kind: 'refused', reason: 'unaskable' });
    expect(await askMergedName(BRANCH, [], answering({ ok: true, value: 'unknown' }))).toMatchObject({ kind: 'refused', reason: 'unaskable' });
    const thrown = vi.fn(async (_branch: string): Promise<PortResult<MergedAnswer>> => {
      throw new Error('spawn failed');
    });
    expect(await askMergedName(BRANCH, [], thrown)).toMatchObject({ kind: 'refused', reason: 'unaskable' });
    const syncThrow = (_branch: string): Promise<PortResult<MergedAnswer>> => {
      throw new TypeError('prMerged is not a function');
    };
    expect(await askMergedName(BRANCH, [], syncThrow)).toMatchObject({ kind: 'refused', reason: 'unaskable' });
  });
});
