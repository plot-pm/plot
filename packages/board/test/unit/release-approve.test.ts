import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../src/contract/schema.ts';
import { approveRelease, releaseReadingOf, type ReleaseApproveCalls } from '../../src/app/lib/release-approve.ts';

const HEAD = 'f'.repeat(40);

type Answer = { status: number; body: Record<string, unknown> };

/** Records every call in order; `ceremony` and `approve` choose how the authenticator and the approval route answer. */
const recorder = (over: { ceremony?: () => Promise<Record<string, string>>; approve?: Answer } = {}) => {
  const seen: { call: string; body?: unknown }[] = [];
  const calls: ReleaseApproveCalls = {
    post: async (url, body) => {
      seen.push({ call: url, body });
      return over.approve ?? { status: 200, body: { approved: true, credentialId: 'cred' } };
    },
    challenge: async (what) => {
      seen.push({ call: 'challenge', body: what });
      return { challenge: 'c', rpId: 'localhost', credentialId: 'cred' };
    },
    assertWith: async () => {
      seen.push({ call: 'credentials.get' });
      return over.ceremony === undefined ? { signature: 'sig' } : over.ceremony();
    },
  };
  return { calls, seen, order: () => seen.map((s) => s.call) };
};

describe('approving a release with one click', () => {
  it('runs the ceremony and approves, in that order, and posts no hold', async () => {
    const r = recorder();
    const done = await approveRelease(412, HEAD, r.calls);
    expect(r.order()).toEqual(['challenge', 'credentials.get', '/api/release-approve']);
    expect(r.seen[0]!.body).toEqual({ action: 'release-approve', pr: 412, sha: HEAD });
    expect(r.seen[2]!.body).toEqual({ pr: 412, sha: HEAD, assertion: { signature: 'sig' } });
    expect(done).toContain('#412');
  });

  it('shows the reason and posts no approval when the ceremony is cancelled', async () => {
    const r = recorder({ ceremony: async () => { throw new Error('The operation either timed out or was not allowed.'); } });
    const done = await approveRelease(412, HEAD, r.calls);
    expect(r.order()).toEqual(['challenge', 'credentials.get']);
    expect(done).toBe('Not approved: The operation either timed out or was not allowed.');
  });

  it("shows the server's refusal of the approval in words", async () => {
    const r = recorder({ approve: { status: 409, body: { approved: false, reason: 'head-moved', detail: 'the head is now abc.' } } });
    expect(await approveRelease(412, HEAD, r.calls)).toBe('Not approved: head-moved. the head is now abc.');
  });

  it('reads the row without inventing a review the payload did not carry', () => {
    const pr = { number: 7, url: '', draft: false, state: 'green', states: ['green'], author: '' } as AgentRow['pr'];
    const reading = releaseReadingOf(pr);
    expect(reading).toMatchObject({ open: false, plotReview: undefined, plotReviewSha: undefined });
    expect(releaseReadingOf(null)).toBeNull();
  });
});
