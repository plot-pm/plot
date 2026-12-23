import { describe, expect, it } from 'vitest';

import { REVIEW_BACKOFF_MS, reviewStartAllowed } from '../src/rules/head-start-budget.ts';

const HEAD = 'a'.repeat(40);
const record = (count: number, lastAt: number) => ({ head: HEAD, count, lastAt });

describe('reviewStartAllowed', () => {
  it('allows a start with no record, a record of another head, or no start so far', () => {
    expect(reviewStartAllowed(null, HEAD, 3, 0)).toBe('ok');
    expect(reviewStartAllowed({ ...record(2, 0), head: 'b'.repeat(40) }, HEAD, 3, 0)).toBe('ok');
    expect(reviewStartAllowed(record(0, 0), HEAD, 3, 0)).toBe('ok');
  });

  it('stops a head that has had the budget of starts', () => {
    expect(reviewStartAllowed(record(3, 0), HEAD, 3, 10 * REVIEW_BACKOFF_MS[1]!)).toBe('budget-spent');
  });

  it('waits the backoff for the count so far, and allows the start once it has passed', () => {
    expect(reviewStartAllowed(record(1, 1000), HEAD, 3, 1000 + REVIEW_BACKOFF_MS[0]! - 1)).toBe('backoff');
    expect(reviewStartAllowed(record(1, 1000), HEAD, 3, 1000 + REVIEW_BACKOFF_MS[0]!)).toBe('ok');
    expect(reviewStartAllowed(record(2, 1000), HEAD, 3, 1000 + REVIEW_BACKOFF_MS[1]! - 1)).toBe('backoff');
  });

  it('keeps the last backoff for a count past the table', () => {
    expect(reviewStartAllowed(record(4, 1000), HEAD, 9, 1000 + REVIEW_BACKOFF_MS[1]! - 1)).toBe('backoff');
    expect(reviewStartAllowed(record(4, 1000), HEAD, 9, 1000 + REVIEW_BACKOFF_MS[1]!)).toBe('ok');
  });
});
