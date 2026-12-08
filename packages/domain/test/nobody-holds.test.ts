import { describe, expect, it } from 'vitest';

import type { RunLogLine } from '../src/ports/run-log.js';
import { nobodyHolds } from '../src/rules/nobody-holds.js';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const BRANCH = 'feature/slice-a';

const line = (over: Partial<RunLogLine>): RunLogLine => ({
  plan: '2026-12-05-handoffs',
  branch: BRANCH,
  pr: '12',
  head: HEAD,
  step: 'nobody',
  outcome: 'sent: ci-red-attempts-spent',
  at: '2026-12-08T10:00:00Z',
  ...over,
});

const ROW = { headSha: HEAD, open: true, branch: BRANCH };

describe('nobodyHolds', () => {
  it('answers the cause, head and time of a nobody line on the row head', () => {
    expect(nobodyHolds(ROW, [line({})])).toEqual({ cause: 'ci-red-attempts-spent', head: HEAD, at: '2026-12-08T10:00:00Z' });
  });

  it('a line on an older head holds nothing', () => {
    expect(nobodyHolds(ROW, [line({ head: OLD })])).toBeUndefined();
  });

  it('a moved line on the branch after the nobody line holds nothing', () => {
    const moved = line({ step: 'fixer-start', outcome: 'moved: ci-red pid 4242', at: '2026-12-08T10:05:00Z' });
    expect(nobodyHolds(ROW, [line({}), moved])).toBeUndefined();
    expect(nobodyHolds(ROW, [line({}), line({ step: 'review-start', outcome: 'moved' })])).toBeUndefined();
  });

  it('a moved line on another branch does not end it', () => {
    const other = line({ branch: 'feature/slice-b', step: 'fixer-start', outcome: 'moved' });
    expect(nobodyHolds(ROW, [line({}), other])?.cause).toBe('ci-red-attempts-spent');
  });

  it('a moved line before the nobody line does not end it', () => {
    const earlier = line({ step: 'review-start', outcome: 'moved', at: '2026-12-08T09:00:00Z' });
    expect(nobodyHolds(ROW, [earlier, line({})])?.cause).toBe('ci-red-attempts-spent');
  });

  it('a notified line on the branch does not end it', () => {
    expect(nobodyHolds(ROW, [line({}), line({ step: 'notified', outcome: 'moved' })])?.cause).toBe('ci-red-attempts-spent');
  });

  it('a failed step on the branch does not end it', () => {
    expect(nobodyHolds(ROW, [line({}), line({ step: 'fixer-start', outcome: 'failed: role-files-failed' })])?.cause)
      .toBe('ci-red-attempts-spent');
  });

  it('a closed PR holds nothing', () => {
    expect(nobodyHolds({ ...ROW, open: false }, [line({})])).toBeUndefined();
  });

  it('the newest of two nobody lines on the same head wins', () => {
    const lines = [line({}), line({ outcome: 'sent: role-files-failed', at: '2026-12-08T11:00:00Z' })];
    expect(nobodyHolds(ROW, lines)).toEqual({ cause: 'role-files-failed', head: HEAD, at: '2026-12-08T11:00:00Z' });
  });

  it('a line whose outcome holds no ": " holds nothing', () => {
    expect(nobodyHolds(ROW, [line({ outcome: 'sent' })])).toBeUndefined();
  });

  it('an empty line head holds nothing', () => {
    expect(nobodyHolds(ROW, [line({ head: '' })])).toBeUndefined();
  });

  it('an empty row headSha holds nothing', () => {
    expect(nobodyHolds({ ...ROW, headSha: '' }, [line({ head: '' })])).toBeUndefined();
  });

  it('a nobody line on another branch holds nothing', () => {
    expect(nobodyHolds(ROW, [line({ branch: 'feature/slice-b' })])).toBeUndefined();
  });
});
