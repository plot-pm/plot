import { describe, expect, it } from 'vitest';

import { PR_INDEX_VERSION, type PrIndex, type PrIndexRow } from '../src/entities/pr-index.js';
import type { PrListing } from '../src/ports/host.js';
import { OPEN_SWEEP_MS, openSweepDue, vanishedOpenNumbers } from '../src/rules/open-sweep.js';

const row = (number: number, over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number, head: `feature/n${number}`, state: 'OPEN', draft: false, checks: 'green', review: '',
  url: `https://example.test/pr/${number}`, ...over,
});

const store = (rows: PrIndexRow[]): PrIndex => ({
  v: PR_INDEX_VERSION, connector: 'github', watermark: null, complete: true, at: '2026-12-07T10:00:00Z', rows,
} as PrIndex);

const listing = (numbers: number[], over: Partial<PrListing> = {}): PrListing => ({
  answer: 'answered',
  rows: numbers.map((number) => ({ number, state: 'OPEN' })),
  complete: { open: 'whole' },
  refusal: null,
  ...over,
});

describe('vanishedOpenNumbers', () => {
  it('names a stored OPEN row a whole open listing lacks, and not one it holds', () => {
    expect(vanishedOpenNumbers(store([row(7), row(8)]), listing([8]))).toEqual([7]);
  });

  it('names a stored draft OPEN row the same way', () => {
    expect(vanishedOpenNumbers(store([row(7, { draft: true })]), listing([]))).toEqual([7]);
  });

  it('never names a stored MERGED or CLOSED row', () => {
    const held = store([row(7, { state: 'MERGED', mergedAt: '2026-12-07T09:00:00Z' }), row(8, { state: 'CLOSED' })]);
    expect(vanishedOpenNumbers(held, listing([9]))).toEqual([]);
  });

  it('names nothing from a partial, failed or possibly-truncated listing', () => {
    const held = store([row(7), row(8)]);
    expect(vanishedOpenNumbers(held, listing([8], { answer: 'partial' }))).toEqual([]);
    expect(vanishedOpenNumbers(held, listing([], { answer: 'failed', refusal: { said: 'boom' } as PrListing['refusal'] }))).toEqual([]);
    expect(vanishedOpenNumbers(held, listing([8], { complete: { open: 'possibly-truncated' } }))).toEqual([]);
  });

  it('names every stored OPEN row from an answered listing with no rows and no refusal', () => {
    const held = store([row(7), row(9), row(8, { state: 'MERGED' })]);
    expect(vanishedOpenNumbers(held, listing([], { complete: { open: 'possibly-truncated' } }))).toEqual([9, 7]);
  });

  it('names nothing from an empty listing that carries a refusal', () => {
    const refusal = { said: 'rate limited' } as PrListing['refusal'];
    expect(vanishedOpenNumbers(store([row(7)]), listing([], { complete: { open: 'possibly-truncated' }, refusal }))).toEqual([]);
  });

  it('names nothing for a null store', () => {
    expect(vanishedOpenNumbers(null, listing([]))).toEqual([]);
  });
});

describe('openSweepDue', () => {
  const T0 = Date.parse('2026-12-07T10:00:00Z');

  it('is due where no sweep is recorded', () => {
    expect(openSweepDue(null, T0)).toBe(true);
  });

  it('is not due at 59 minutes and due at 60 minutes', () => {
    expect(OPEN_SWEEP_MS).toBe(60 * 60_000);
    expect(openSweepDue(T0, T0 + 59 * 60_000)).toBe(false);
    expect(openSweepDue(T0, T0 + 60 * 60_000)).toBe(true);
  });
});
