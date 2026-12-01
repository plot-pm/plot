import { describe, expect, it } from 'vitest';

import { encodeEntry, headroom, spendVerdict, type BudgetEntry } from '../src/entities/budget.js';
import { estimatedRemaining } from '../src/rules/budget-estimate.js';
import { spendRate } from '../src/rules/budget-record.js';

const NOW = 1_788_269_670_000;
const MINUTE = 60 * 1000;
const KEY = { connector: 'bitbucket', account: 'jwloka', bucket: 'api' };

const entry = (at: number, over: Partial<BudgetEntry> = {}): BudgetEntry => ({
  key: KEY,
  at,
  spent: 1,
  limit: 800,
  remaining: null,
  resetAt: null,
  basis: 'predicted',
  ...over,
});

const rateOf = (...entries: readonly BudgetEntry[]) =>
  spendRate(entries.map((one) => encodeEntry(one).trimEnd()), KEY, NOW);

describe('estimatedRemaining', () => {
  it('reads 500 for a predicted limit of 800 and 300 requests in the trailing hour', () => {
    const rate = rateOf(entry(NOW - 30 * MINUTE, { spent: 299 }), entry(NOW - MINUTE));
    expect(estimatedRemaining(rate)).toBe(500);
    expect(rate.reading?.basis).toBe('predicted');
  });

  it('counts nothing for a line older than an hour', () => {
    const rate = rateOf(entry(NOW - 61 * MINUTE, { spent: 400 }), entry(NOW - MINUTE, { spent: 100 }));
    expect(estimatedRemaining(rate)).toBe(700);
  });

  it('sums spent rather than counting lines', () => {
    const rate = rateOf(entry(NOW - 2 * MINUTE, { spent: 3 }), entry(NOW - MINUTE, { spent: 1 }));
    expect(rate.spent).toBe(4);
    expect(estimatedRemaining(rate)).toBe(796);
  });

  it('clamps an over-spent hour to 0', () => {
    expect(estimatedRemaining(rateOf(entry(NOW - MINUTE, { spent: 900 })))).toBe(0);
  });

  it('leaves an actual GitHub line as it stands', () => {
    const github = { connector: 'github', account: 'jwloka', bucket: 'core' };
    const line = entry(NOW - MINUTE, { key: github, limit: 5000, remaining: 4990, basis: 'actual', spent: 30 });
    const rate = spendRate([encodeEntry(line).trimEnd()], github, NOW);
    expect(estimatedRemaining(rate)).toBe(4990);
  });

  it('keeps a remaining a predicted line states', () => {
    const rate = rateOf(entry(NOW - 2 * MINUTE, { spent: 300 }), entry(NOW - MINUTE, { remaining: 120 }));
    expect(estimatedRemaining(rate)).toBe(120);
  });

  it('gives no estimate for an unknown limit, an unknown basis or no reading', () => {
    expect(estimatedRemaining(rateOf(entry(NOW - MINUTE, { limit: null })))).toBeNull();
    expect(estimatedRemaining(rateOf(entry(NOW - MINUTE, { basis: 'unknown' })))).toBeNull();
    expect(estimatedRemaining(rateOf())).toBeNull();
  });

  it('leaves the gate as it was: headroom, spendVerdict and spendRate answer no estimate', () => {
    const line = entry(NOW - MINUTE, { spent: 900 });
    const rate = rateOf(line);
    expect(headroom(line)).toBeNull();
    expect(spendVerdict(line)).toBe('unknown');
    expect(rate.headroom).toBeNull();
    expect(rate.verdict).toBe('unknown');
    expect(rate.reading?.remaining).toBeNull();
    expect(estimatedRemaining(rate)).toBe(0);
  });
});
