import { describe, expect, it } from 'vitest';

import { releaseRowPr } from '../src/rules/release-row-pr.js';

const TIP = '0123456789abcdef0123456789abcdef01234567';
const OLD = 'fedcba9876543210fedcba9876543210fedcba98';

describe('releaseRowPr', () => {
  it('answers none for a merged PR whose head is an earlier commit', () => {
    expect(releaseRowPr(TIP, { number: 110, state: 'MERGED', headSha: OLD })).toBe('none');
  });

  it('answers the PR whose head is the tip', () => {
    const pr = { number: 116, state: 'MERGED', headSha: TIP };
    expect(releaseRowPr(TIP, pr)).toBe(pr);
  });

  it('matches a 12-character head by prefix', () => {
    const pr = { number: 7, state: 'MERGED', headSha: TIP.slice(0, 12) };
    expect(releaseRowPr(TIP, pr)).toBe(pr);
  });

  it('answers unread where the tip is unknown', () => {
    expect(releaseRowPr(null, { headSha: TIP })).toBe('unread');
    expect(releaseRowPr(undefined, { headSha: TIP })).toBe('unread');
  });

  it('answers unread where the head is unknown', () => {
    expect(releaseRowPr(TIP, {})).toBe('unread');
    expect(releaseRowPr(TIP, { headSha: '' })).toBe('unread');
  });

  it('answers none where no PR is known', () => {
    expect(releaseRowPr(TIP, null)).toBe('none');
  });
});
