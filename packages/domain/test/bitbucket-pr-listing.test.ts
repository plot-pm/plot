import { afterEach, describe, expect, it } from 'vitest';

import { bitbucketPrListing } from '../src/adapters/host/bitbucket-pr-listing.ts';
import { emptySnapshot, PrIndexRowSchema } from '../src/package-entry.ts';
import type { PrListing } from '../src/ports/host.ts';
import { recordReading } from '../src/rules/snapshot-record.ts';
import {
  bitbucketReplayClient,
  startBitbucketReplay,
  type BitbucketReplay,
} from './fixtures/bitbucket-replay.ts';

const SHA = (c: string): string => c.repeat(40);

/** One pull request as Bitbucket exports it; `over` replaces top-level keys. */
const pr = (id: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  title: `Change ${id}`,
  state: 'OPEN',
  draft: false,
  updated_on: '2026-10-01T00:00:00.123456+00:00',
  links: { html: { href: `https://bitbucket.org/ws/repo/pull-requests/${id}` } },
  author: { nickname: 'dev' },
  source: { branch: { name: `feature/c-${id}` }, commit: { hash: SHA('a') } },
  destination: { branch: { name: 'main' } },
  ...over,
});

const page = (values: unknown[], over: Record<string, unknown> = {}): { status: number; body: unknown } => ({
  status: 200,
  body: { pagelen: 50, page: 1, size: values.length, values, ...over },
});

let replay: BitbucketReplay | null = null;
let cleanups: (() => void)[] = [];

afterEach(async () => {
  await replay?.close();
  replay = null;
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** Serves `answers` in order, whatever the path, and returns a listing over them. */
const serve = async (answers: { status: number; body: unknown }[] | ((base: string) => { status: number; body: unknown }[])) => {
  const exchanges: never[] = [];
  let given: { status: number; body: unknown }[] = [];
  replay = await startBitbucketReplay(exchanges, (_path, index) => given[index] ?? { status: 500, body: { error: 'unexpected request' } });
  given = typeof answers === 'function' ? answers(replay.base) : answers;
  const { api, cleanup } = bitbucketReplayClient(replay.base);
  cleanups.push(cleanup);
  return { listing: bitbucketPrListing(api), sent: replay.sent, base: replay.base };
};

describe('a refusal in the middle of a walk', () => {
  it('is never whole: rows read so far come back partial with every state possibly-truncated', async () => {
    const first = Array.from({ length: 50 }, (_, i) => pr(i + 1));
    const { listing } = await serve((base) => [
      page(first, { next: `${base}/repositories/ws/repo/pullrequests?state=MERGED&pagelen=50&page=2` }),
      { status: 500, body: { error: 'boom' } },
    ]);
    const read: PrListing = await listing.prListing({ state: 'merged', limit: 200 });
    expect(read.answer).toBe('partial');
    expect(read.rows).toHaveLength(50);
    expect(read.complete).toEqual({ merged: 'possibly-truncated' });
    expect(read.refusal?.kind).toBe('failed');
  });

  it('stops every later state of the call', async () => {
    const { listing, sent } = await serve([{ status: 500, body: {} }]);
    const read = await listing.prListing({ state: 'all', limit: 100 });
    expect(read.answer).toBe('failed');
    expect(read.rows).toEqual([]);
    expect(Object.values(read.complete).every((word) => word === 'possibly-truncated')).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

describe('a next link', () => {
  it('outside the base URL is refused and never requested', async () => {
    const { listing, sent } = await serve([page([pr(1)], { next: 'https://evil.example/2.0/repositories/ws/repo/pullrequests?page=2' })]);
    const read = await listing.prListing({ state: 'merged', limit: 100 });
    expect(read.answer).toBe('partial');
    expect(read.refusal).not.toBeNull();
    expect(read.complete).toEqual({ merged: 'possibly-truncated' });
    expect(sent).toHaveLength(1);
  });
});

describe('a window read', () => {
  it('that comes back short of its reported size is refused rather than claimed whole', async () => {
    const { listing } = await serve([page([pr(1), pr(2)], { size: 5 })]);
    const read = await listing.prListing({ state: 'merged', since: '2026-10-01T00:00:00Z' });
    expect(read.refusal).not.toBeNull();
    expect(read.complete.merged).toBe('possibly-truncated');
  });

  it('that comes back at its reported size is whole', async () => {
    const { listing } = await serve([page([pr(2, { state: 'MERGED' }), pr(1, { state: 'MERGED' })], { size: 2 })]);
    const read = await listing.prListing({ state: 'merged', since: '2026-10-01T00:00:00Z' });
    expect(read.answer).toBe('answered');
    expect(read.complete.merged).toBe('whole');
    expect(read.rows.map((r) => r.number)).toEqual([1, 2]);
  });
});

describe('the mergeability of an open row', () => {
  it('reads unknown on a rich read, with no merge of its own', async () => {
    const { listing, sent } = await serve([page([pr(7)]), page([])]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.rows[0]?.mergeable).toBe('unknown');
    expect(sent).toHaveLength(2);
  });
});

describe('the build statuses of an open row', () => {
  const status = (key: string, state: string, at: string) => ({ key, state, created_on: at, updated_on: at });

  it('folds the head commit\'s statuses into the row and leaves a settled row alone', async () => {
    const { listing, sent } = await serve([
      page([pr(7), pr(8, { state: 'MERGED' })]),
      page([status('ci/test', 'FAILED', '2026-10-01T01:00:00Z'), status('plot/review', 'SUCCESSFUL', '2026-10-01T02:00:00Z')]),
    ]);
    const read = await listing.prListing({ state: 'all', rich: true, limit: 50 });
    expect(read.rows[0]).toMatchObject({ checks: 'failing', checksSha: SHA('a'), failing_checks: ['ci/test'] });
    expect(read.rows[1]).toMatchObject({ checks: 'unknown', failing_checks: [] });
    expect(read.rows[1]).not.toHaveProperty('checksSha');
    expect(sent).toHaveLength(2);
    expect(decodeURIComponent(sent[1] ?? '')).toContain(`/commit/${SHA('a')}/statuses?sort=-created_on&pagelen=50&fields=next,values.key`);
  });

  it('walks every page of statuses', async () => {
    const { listing, sent } = await serve((base) => [
      page([pr(7)]),
      page([status('ci/a', 'SUCCESSFUL', '2026-10-01T01:00:00Z')], { next: `${base}/repositories/ws/repo/commit/${SHA('a')}/statuses?page=2` }),
      page([status('ci/b', 'INPROGRESS', '2026-10-01T01:00:00Z')]),
    ]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.rows[0]).toMatchObject({ checks: 'pending', checksSha: SHA('a') });
    expect(sent).toHaveLength(3);
  });

  it('reads a row whose statuses read failed broken, and keeps the listing answered', async () => {
    const { listing } = await serve([page([pr(7)]), { status: 500, body: { error: 'boom' } }]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.answer).toBe('answered');
    expect(read.rows[0]).toMatchObject({ checks: 'unknown', checksSha: '', checksLookup: 'broken' });
  });

  it('reads no statuses for a plain listing', async () => {
    const { listing, sent } = await serve([page([pr(7)])]);
    await listing.prListing({ state: 'open' });
    expect(sent).toHaveLength(1);
  });
});

describe('the plot/review of an open row', () => {
  const status = (key: string, state: string, at: string) => ({ key, state, created_on: at, updated_on: at });

  it('folds plot/review and ciChecks from the same statuses read, with no request of its own', async () => {
    const { listing, sent } = await serve([
      page([pr(7)]),
      page([status('ci/test', 'SUCCESSFUL', '2026-10-01T01:00:00Z'), status('plot/review', 'INPROGRESS', '2026-10-01T02:00:00Z')]),
    ]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.rows[0]).toMatchObject({
      checks: 'green', ciChecks: 'green', checksSha: SHA('a'),
      plotReview: 'pending', plotReviewSha: SHA('a'), plotReviewAt: '2026-10-01T02:00:00Z',
    });
    expect(sent).toHaveLength(2);
  });

  it('reads a head with no plot/review as absent', async () => {
    const { listing } = await serve([page([pr(7)]), page([status('ci/test', 'SUCCESSFUL', '2026-10-01T01:00:00Z')])]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.rows[0]).toMatchObject({ plotReview: 'absent' });
    expect(read.rows[0]).not.toHaveProperty('plotReviewSha');
  });

  it('carries no plotReview on a row whose statuses read failed', async () => {
    const { listing } = await serve([page([pr(7)]), { status: 500, body: { error: 'boom' } }]);
    const read = await listing.prListing({ state: 'open', rich: true });
    expect(read.rows[0]).not.toHaveProperty('plotReview');
    expect(read.rows[0]).not.toHaveProperty('ciChecks');
  });
});

describe('the index row', () => {
  /** The rich rows one read of `prs` returns, narrowed to the keys the store's row schema names and parsed by it. */
  const rowsOf = async (prs: Record<string, unknown>[]) => {
    const { listing } = await serve([page(prs)]);
    const read = await listing.prListing({ state: 'all', rich: true, limit: 50 });
    const known = new Set(Object.keys(PrIndexRowSchema.shape));
    return read.rows.map((row) => PrIndexRowSchema.parse(Object.fromEntries(Object.entries(row).filter(([key]) => known.has(key)))));
  };

  const recorded = (rows: unknown[]) => recordReading(emptySnapshot(), 'prs', { state: 'read', readAt: 1, value: rows as never }).snapshot;
  const changedBy = (before: unknown[], after: unknown[]) => recordReading(recorded(before), 'prs', { state: 'read', readAt: 2, value: after as never }).changed;

  const cases: [string, Record<string, unknown>, Record<string, unknown>?][] = [
    ['number', { id: 8 }],
    ['head', { source: { branch: { name: 'feature/other' }, commit: { hash: SHA('a') } } }],
    ['state', { state: 'DECLINED' }],
    ['draft', { draft: true }],
    ['url', { links: { html: { href: 'https://bitbucket.org/ws/repo/pull-requests/other' } } }],
    ['author', { author: { nickname: 'someone-else' } }],
    ['updatedAt', { updated_on: '2026-10-02T00:00:00.123456+00:00' }],
    ['headSha', { source: { branch: { name: 'feature/c-7' }, commit: { hash: SHA('d') } } }],
    ['mergedAt', { state: 'MERGED' }],
  ];

  for (const [field, over] of cases) {
    it(`reports a change to ${field} alone as changed: ['prs']`, async () => {
      const before = await rowsOf([pr(7)]);
      const after = await rowsOf([pr(7, over)]);
      const moved = Object.keys(after[0] ?? {}).filter((key) => JSON.stringify((after[0] as Record<string, unknown>)[key]) !== JSON.stringify((before[0] as Record<string, unknown>)[key]));
      expect(moved, field).toContain(field);
      expect(changedBy(before, after)).toEqual(['prs']);
    });
  }

  it('reports no change for the same read twice', async () => {
    const before = await rowsOf([pr(7)]);
    const after = await rowsOf([pr(7)]);
    expect(changedBy(before, after)).toEqual([]);
  });

  it('sets the standing answers Bitbucket gives for what it cannot say', async () => {
    const [row] = await rowsOf([pr(7, { state: 'MERGED' })]);
    expect([row?.checks, row?.review, row?.failing_checks]).toEqual(['unknown', '', []]);
  });
});
