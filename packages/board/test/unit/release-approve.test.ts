import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../src/contract/schema.ts';
import { approveRelease, releaseReadingOf, type ReleaseApproveCalls } from '../../src/app/lib/release-approve.ts';

const HEAD = 'f'.repeat(40);

type Answer = { status: number; body: Record<string, unknown> };

/** Records every call in order; `hold` and `ceremony` choose how the hold route and the authenticator answer. */
const recorder = (over: { hold?: Answer; ceremony?: () => Promise<Record<string, string>>; approve?: Answer } = {}) => {
  const seen: { call: string; body?: unknown }[] = [];
  const calls: ReleaseApproveCalls = {
    post: async (url, body) => {
      seen.push({ call: url, body });
      if (url === '/api/release-hold') return over.hold ?? { status: 200, body: { ok: true, act: 'hold', pr: 412, head: HEAD, at: 'now', end: 'later' } };
      if (url === '/api/release-hold-lift') return { status: 200, body: { ok: true, act: 'lift', pr: 412, head: HEAD, at: 'now' } };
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
  it('holds, runs the ceremony and approves, in that order', async () => {
    const r = recorder();
    const done = await approveRelease(412, HEAD, r.calls);
    expect(r.order()).toEqual(['/api/release-hold', 'challenge', 'credentials.get', '/api/release-approve']);
    expect(r.seen[0]!.body).toEqual({ sha: HEAD, ceremony: true });
    expect(r.seen[1]!.body).toEqual({ action: 'release-approve', pr: 412, sha: HEAD });
    expect(r.seen[3]!.body).toMatchObject({ pr: 412, sha: HEAD, assertion: { signature: 'sig' }, hold: true });
    expect(done).toContain('#412');
  });

  it('posts the lift for the held head when the ceremony is cancelled, and shows the reason', async () => {
    const r = recorder({ ceremony: async () => { throw new Error('The operation either timed out or was not allowed.'); } });
    const done = await approveRelease(412, HEAD, r.calls);
    expect(r.order()).toEqual(['/api/release-hold', 'challenge', 'credentials.get', '/api/release-hold-lift']);
    expect(r.seen[3]!.body).toEqual({ sha: HEAD });
    expect(done).toBe('Not approved: The operation either timed out or was not allowed.');
  });

  it('continues past already-held and posts no lift, even when the ceremony fails', async () => {
    const already = { status: 409, body: { ok: false, reason: 'already-held', detail: 'release #412 already holds merges until 10:02 UTC.' } };
    const ok = recorder({ hold: already });
    await approveRelease(412, HEAD, ok.calls);
    expect(ok.order()).toEqual(['/api/release-hold', 'challenge', 'credentials.get', '/api/release-approve']);
    expect(ok.seen[3]!.body).toMatchObject({ hold: false });

    const cancelled = recorder({ hold: already, ceremony: async () => { throw new Error('cancelled'); } });
    expect(await approveRelease(412, HEAD, cancelled.calls)).toBe('Not approved: cancelled');
    expect(cancelled.order()).not.toContain('/api/release-hold-lift');
  });

  it('ends the click on any other hold refusal with its reason and starts no ceremony', async () => {
    const r = recorder({ hold: { status: 409, body: { ok: false, reason: 'head-moved', detail: 'the head moved.' } } });
    const done = await approveRelease(412, HEAD, r.calls);
    expect(r.order()).toEqual(['/api/release-hold']);
    expect(done).toBe('refused: head-moved: the head moved.');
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
