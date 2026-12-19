import { describe, expect, it } from 'vitest';

import type { PrIndexRow } from '../src/entities/pr-row.ts';
import { releaseHoldable, releaseStage } from '../src/rules/release-prepare.ts';

const RELEASE_HEAD = 'e150fd7c1'.padEnd(40, '0');
const NEXT_HEAD = 'a232b0959'.padEnd(40, '0');

const releaseRow = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 3719,
  head: 'changeset-release/main',
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: RELEASE_HEAD,
  checksSha: RELEASE_HEAD,
  ciChecks: 'green',
  ...over,
});


describe('releaseHoldable', () => {
  it('answers holdable for a green, unreviewed head in waiting-scope', () => {
    const row = releaseRow();
    const stage = releaseStage({
      finish: 'none',
      pr: row,
      scope: { read: 'none', why: 'no-active-sprint' },
      phases: new Map(),
      checks: 'unaskable',
      headChanges: null,
      config: { requiredWorkflow: 'validate' },
    } as never);
    expect(stage).toBe('waiting-scope');
    expect(releaseHoldable(row, null, 'main')).toBe('holdable');
  });

  it('answers holdable for a pending and a passed review on the head, and for a review on another head', () => {
    expect(releaseHoldable(releaseRow({ plotReview: 'pending', plotReviewSha: RELEASE_HEAD }), null, 'main')).toBe('holdable');
    const passed = releaseRow({
      plotReview: 'success', plotReviewSha: RELEASE_HEAD,
      plotReviewJudged: 'success', plotReviewCheckedSha: RELEASE_HEAD,
    });
    expect(releaseHoldable(passed, null, 'main')).toBe('holdable');
    expect(releaseHoldable(releaseRow({ plotReview: 'failure', plotReviewSha: NEXT_HEAD }), null, 'main')).toBe('holdable');
  });

  it('names the first unmet criterion', () => {
    expect(releaseHoldable(releaseRow({ state: 'MERGED' }), null, 'main')).toBe('not-open');
    expect(releaseHoldable(releaseRow({ head: 'feature/x' }), null, 'main')).toBe('not-release-branch');
    expect(releaseHoldable(releaseRow({ base: 'sprint/x' }), null, 'main')).toBe('not-into-default-branch');
    expect(releaseHoldable(releaseRow(), null, 'unaskable')).toBe('not-into-default-branch');
    expect(releaseHoldable(releaseRow({ headSha: undefined }), null, 'main')).toBe('no-head');
    expect(releaseHoldable(releaseRow({ ciChecks: 'pending' }), null, 'main')).toBe('checks-not-counted');
    expect(releaseHoldable(releaseRow({ ciChecks: undefined }), null, 'main')).toBe('checks-not-counted');
    expect(releaseHoldable(releaseRow({ checksSha: NEXT_HEAD }), null, 'main')).toBe('checks-not-counted');
    const failedReview = releaseRow({
      plotReview: 'failure', plotReviewSha: RELEASE_HEAD,
      plotReviewJudged: 'failure', plotReviewCheckedSha: RELEASE_HEAD,
    });
    expect(releaseHoldable(failedReview, null, 'main')).toBe('review-failed');
    expect(releaseHoldable(releaseRow({ plotReview: 'success', plotReviewSha: RELEASE_HEAD }), null, 'main')).toBe('review-writer-unchecked');
    const foreign = [{ path: 'src/x.ts', added: ['x'], removed: [] }] as never;
    expect(releaseHoldable(releaseRow(), foreign, 'main')).toBe('release-head-foreign');
  });

  it('counts a failed or empty head read as unread', () => {
    expect(releaseHoldable(releaseRow(), 'unaskable', 'main')).toBe('holdable');
    expect(releaseHoldable(releaseRow(), [], 'main')).toBe('holdable');
  });
});
