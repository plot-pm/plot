import { describe, expect, it } from 'vitest';

import { REFUSED_RETRY_MS, refusedRetryDue } from '../src/rules/refused-retry.js';

const AT = '2026-12-08T08:26:00.000Z';
const T0 = Date.parse(AT);
const RESET = "the desk reset at take-up was refused: fatal: invalid reference: origin/main, claim: unknown";

describe('refusedRetryDue', () => {
  it('answers due at the bound', () => {
    expect(refusedRetryDue(AT, RESET, 0, T0 + REFUSED_RETRY_MS)).toBe('due');
  });

  it('answers waiting below the bound', () => {
    expect(refusedRetryDue(AT, RESET, 0, T0 + REFUSED_RETRY_MS - 1)).toBe('waiting');
  });

  it('answers spent after one retry', () => {
    expect(refusedRetryDue(AT, RESET, 1, T0 + 2 * REFUSED_RETRY_MS)).toBe('spent');
  });

  it.each(['', 'the commit at take-up was refused', 'refused by hand', 'r'])('never answers due for the reason %j', (reason) => {
    expect(refusedRetryDue(AT, reason, 0, T0 + 10 * REFUSED_RETRY_MS)).toBe('spent');
  });

  it.each([
    "the desk reset at take-up was refused: fatal: 'bug/x' is already checked out at '/desks/a', claim: unknown",
    "the desk reset at take-up was refused: fatal: 'bug/x' is already used by worktree at '/desks/a', claim: unknown",
  ])('answers spent at once for a cause naming a held branch: %s', (reason) => {
    expect(refusedRetryDue(AT, reason, 0, T0)).toBe('spent');
    expect(refusedRetryDue(AT, reason, 0, T0 + REFUSED_RETRY_MS)).toBe('spent');
  });

  it('answers spent for a refusal with no parseable time', () => {
    expect(refusedRetryDue('', RESET, 0, T0 + REFUSED_RETRY_MS)).toBe('spent');
  });

  it('retries the reason written before the cause was carried', () => {
    expect(refusedRetryDue(AT, 'the desk reset at take-up was refused, claim: unknown', 0, T0 + REFUSED_RETRY_MS)).toBe('due');
  });
});
