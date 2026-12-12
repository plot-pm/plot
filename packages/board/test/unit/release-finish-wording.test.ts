import { describe, expect, it } from 'vitest';
import { releaseFinishWording } from '../../src/app/lib/release-finish.ts';

describe('releaseFinishWording', () => {
  it('names the booked plans', () => {
    expect(releaseFinishWording(200, { version: 'v2.36.0', outcome: 'booked', booked: ['alpha', 'beta'] })).toBe('v2.36.0 booked: alpha, beta.');
  });

  it('prints the notes of a booked finish after the booked list', () => {
    expect(
      releaseFinishWording(200, {
        version: 'v2.36.0',
        outcome: 'booked',
        booked: ['alpha'],
        notes: ['not booked, unfinished in sprint w47: m1 (must, approved)'],
      }),
    ).toBe('v2.36.0 booked: alpha. · not booked, unfinished in sprint w47: m1 (must, approved)');
  });

  it('prints the detail of an already-released finish, once', () => {
    const detail = 'nothing remains to book for v2.36.0; sprint w47 stays open: 1 Must plan(s) unfinished: m1 (phase approved). Nothing is written.';
    const out = releaseFinishWording(200, { version: 'v2.36.0', outcome: 'already-released', booked: [], notes: [detail], detail });
    expect(out).toBe(detail);
    expect(out).not.toContain('is already released.');
  });

  it('reports already-released as done where the answer carries no detail', () => {
    expect(releaseFinishWording(200, { version: 'v2.36.0', outcome: 'already-released' })).toBe('v2.36.0 is already released.');
  });

  it('shows the refusal\'s reason and detail', () => {
    expect(releaseFinishWording(409, { version: '2.36.0', reason: 'tag-absent', error: 'no tag v2.36.0' })).toBe('tag-absent: no tag v2.36.0');
    expect(releaseFinishWording(403, { error: 'cross-origin request refused' })).toBe('cross-origin request refused');
    expect(releaseFinishWording(502, {})).toBe('refused (HTTP 502)');
  });
});
