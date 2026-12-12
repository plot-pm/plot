import { describe, expect, it } from 'vitest';

import {
  bindReviewRows,
  bindStatusRows,
  foldStatuses,
  reviewOfStatuses,
  reviewRowsToRead,
  rowsToRead,
  statusRowFields,
} from '../src/adapters/host/bitbucket-build-statuses.ts';
import { SHA_LOOKUPS_PER_PASS } from '../src/rules/jenkins-pr-checks.ts';

const status = (key: string, state: string, created_on = '2026-12-01T10:00:00Z') => ({ key, state, created_on });

describe('foldStatuses', () => {
  it.each([
    ['SUCCESSFUL', 'green', 'abc123'],
    ['INPROGRESS', 'pending', 'abc123'],
    ['STOPPED', 'unknown', 'abc123'],
  ])('reads a lone %s as %s, bound to the head', (state, checks, sha) => {
    expect(foldStatuses([status('ci/build', state)], 'abc123')).toEqual({ checks, checksSha: sha, failing_checks: [] });
  });

  it('reads a FAILED status as failing and names its key', () => {
    expect(foldStatuses([status('ci/build', 'SUCCESSFUL'), status('ci/lint', 'FAILED')], 'abc123')).toEqual({
      checks: 'failing',
      checksSha: 'abc123',
      failing_checks: ['ci/lint'],
    });
  });

  it('reads INPROGRESS beside SUCCESSFUL as pending', () => {
    expect(foldStatuses([status('a', 'SUCCESSFUL'), status('b', 'INPROGRESS')], 's').checks).toBe('pending');
  });

  it('reads a commit with no status as unknown and unbound', () => {
    expect(foldStatuses([], 's')).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [] });
  });

  it('reads the newest status of a key, not its history', () => {
    expect(foldStatuses([
      status('ci/build', 'FAILED', '2026-12-01T09:00:00Z'),
      status('ci/build', 'SUCCESSFUL', '2026-12-01T10:00:00Z'),
    ], 's').checks).toBe('green');
  });

  it('prefers updated_on over created_on for a status written again', () => {
    expect(foldStatuses([
      { key: 'ci/build', state: 'SUCCESSFUL', created_on: '2026-12-01T10:00:00Z' },
      { key: 'ci/build', state: 'FAILED', created_on: '2026-12-01T09:00:00Z', updated_on: '2026-12-01T11:00:00Z' },
    ], 's').checks).toBe('failing');
  });

  it('excludes plot/review: a head whose only status is the review reads unknown', () => {
    expect(foldStatuses([status('plot/review', 'SUCCESSFUL')], 's')).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [] });
  });

  it('excludes plot/review: a failing build beside a successful review reads failing', () => {
    expect(foldStatuses([status('plot/review', 'SUCCESSFUL'), status('ci/build', 'FAILED')], 's')).toEqual({
      checks: 'failing',
      checksSha: 's',
      failing_checks: ['ci/build'],
    });
  });

  it('keeps the newer status when an older one of the same key comes after it', () => {
    expect(foldStatuses([
      status('ci/build', 'SUCCESSFUL', '2026-12-01T10:00:00Z'),
      status('ci/build', 'FAILED', '2026-12-01T09:00:00Z'),
    ], 's').checks).toBe('green');
  });

  it('reads a status with no key and no stamp as one context', () => {
    expect(foldStatuses([{ state: 'FAILED' }, { state: 'SUCCESSFUL' }], 's')).toEqual({
      checks: 'failing',
      checksSha: 's',
      failing_checks: [''],
    });
  });

  it('excludes plot/review: a pending review beside a green build reads green', () => {
    expect(foldStatuses([status('plot/review', 'INPROGRESS'), status('ci/build', 'SUCCESSFUL')], 's').checks).toBe('green');
  });
});

const row = (i: number, sha = `sha${i}`) => ({
  headRefName: `b${i}`,
  headRefOid: sha,
  updatedAt: `2026-12-01T10:${String(i).padStart(2, '0')}:00Z`,
});

describe('rowsToRead', () => {
  it('names at most SHA_LOOKUPS_PER_PASS rows, most recently updated first', () => {
    const rows = Array.from({ length: 50 }, (_, i) => row(i));
    const named = rowsToRead(rows);
    expect(named).toHaveLength(SHA_LOOKUPS_PER_PASS);
    expect(named.map((r) => r.branch)).toEqual(['b49', 'b48', 'b47', 'b46', 'b45']);
  });

  it('puts rows already bound to their current head last', () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(i));
    const bound = { b6: 'sha6', b5: 'sha5' };
    expect(rowsToRead(rows, bound).map((r) => r.branch)).toEqual(['b4', 'b3', 'b2', 'b1', 'b0']);
  });

  it('skips a row with no head sha', () => {
    expect(rowsToRead([row(1, '')])).toEqual([]);
  });

  it('skips a row whose head sha is absent', () => {
    expect(rowsToRead([{ headRefName: 'b1', headRefOid: null }])).toEqual([]);
  });
});

describe('bindStatusRows', () => {
  it('reads named rows from their answer, the rest skipped, a failed read broken', () => {
    const rows = [...Array.from({ length: 7 }, (_, i) => row(i)), row(9, '')];
    const out = bindStatusRows(rows, {}, {
      b6: [status('ci', 'SUCCESSFUL')],
      b5: [status('ci', 'FAILED')],
      b4: [],
      b3: [status('ci', 'INPROGRESS')],
    });
    expect(out.b6).toEqual({ checks: 'green', checksSha: 'sha6', failing_checks: [], ciChecks: 'green', plotReview: 'absent' });
    expect(out.b5).toEqual({ checks: 'failing', checksSha: 'sha5', failing_checks: ['ci'], ciChecks: 'failing', plotReview: 'absent' });
    expect(out.b4).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [], ciChecks: 'unknown', plotReview: 'absent' });
    expect(out.b3?.checks).toBe('pending');
    expect(out.b2).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [], checksLookup: 'broken' });
    expect(out.b1).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [], checksLookup: 'skipped' });
    expect(out.b9).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [] });
  });

  it('reads a row past the cap with an absent head sha as plain unknown', () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => row(i)), { headRefName: 'gone', headRefOid: null }];
    expect(bindStatusRows(rows, {}, {}).gone).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [] });
  });
});

describe('reviewOfStatuses', () => {
  it('reads a head with no plot/review status as absent, with no sha or time', () => {
    expect(reviewOfStatuses([status('ci/build', 'SUCCESSFUL')], 'head1')).toEqual({ plotReview: 'absent' });
  });

  it.each([
    ['SUCCESSFUL', 'success'],
    ['FAILED', 'failure'],
    ['INPROGRESS', 'pending'],
    ['STOPPED', 'error'],
  ])('reads %s as %s, on the head the statuses were read for', (state, plotReview) => {
    expect(reviewOfStatuses([status('ci/build', 'FAILED'), status('plot/review', state, '2026-12-01T10:05:00Z')], 'head1')).toEqual({
      plotReview,
      plotReviewSha: 'head1',
      plotReviewAt: '2026-12-01T10:05:00Z',
    });
  });

  it('reads a state with no mapping as absent, as pr-review does', () => {
    expect(reviewOfStatuses([status('plot/review', 'WHATEVER')], 'head1')).toEqual({ plotReview: 'absent' });
  });

  it('reads the newest plot/review status, by updated_on over created_on', () => {
    expect(reviewOfStatuses([
      { key: 'plot/review', state: 'INPROGRESS', created_on: '2026-12-01T10:00:00Z' },
      { key: 'plot/review', state: 'SUCCESSFUL', created_on: '2026-12-01T09:00:00Z', updated_on: '2026-12-01T11:00:00Z' },
    ], 'h')).toEqual({ plotReview: 'success', plotReviewSha: 'h', plotReviewAt: '2026-12-01T11:00:00Z' });
  });
});

describe('statusRowFields', () => {
  it('keeps the CI colour green beside a pending review', () => {
    const out = statusRowFields([status('plot/review', 'INPROGRESS'), status('ci/build', 'SUCCESSFUL')], 'h');
    expect(out).toMatchObject({ checks: 'green', ciChecks: 'green', checksSha: 'h', plotReview: 'pending', plotReviewSha: 'h' });
  });

  it('keeps the CI colour failing beside a successful review', () => {
    const out = statusRowFields([status('plot/review', 'SUCCESSFUL'), status('ci/build', 'FAILED')], 'h');
    expect(out).toMatchObject({ checks: 'failing', ciChecks: 'failing', plotReview: 'success' });
  });

  it('leaves plot/main out of ciChecks, as GitHub\'s ci_checks_of does', () => {
    const out = statusRowFields([status('plot/main', 'INPROGRESS'), status('ci/build', 'SUCCESSFUL')], 'h');
    expect(out.ciChecks).toBe('green');
  });
});

const checkedRow = (i: number, checks: string, checksSha = `sha${i}`) => ({ ...row(i), checks, checksSha });

describe('reviewRowsToRead', () => {
  it('names only the rows whose checks are green on their head', () => {
    const rows = [checkedRow(1, 'green'), checkedRow(2, 'pending'), checkedRow(3, 'green', 'older'), checkedRow(4, 'failing'), checkedRow(5, 'green', '')];
    expect(reviewRowsToRead(rows).map((r) => r.branch)).toEqual(['b1']);
  });

  it('names at most SHA_LOOKUPS_PER_PASS rows', () => {
    const rows = Array.from({ length: 9 }, (_, i) => checkedRow(i, 'green'));
    expect(reviewRowsToRead(rows)).toHaveLength(SHA_LOOKUPS_PER_PASS);
  });
});

describe('bindReviewRows', () => {
  it('answers the review fields of each named row read, and nothing for a row not read', () => {
    const rows = [checkedRow(1, 'green'), checkedRow(2, 'green'), checkedRow(3, 'pending')];
    const out = bindReviewRows(rows, {}, {
      b1: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'SUCCESSFUL')],
      b3: [status('plot/review', 'FAILED')],
    });
    expect(out).toEqual({ b1: { plotReview: 'success', plotReviewSha: 'sha1', plotReviewAt: '2026-12-01T10:00:00Z' } });
  });
});
