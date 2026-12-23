// The release cell's one button: each disabled state, in order.
import { describe, expect, it } from 'vitest';

import type { ReleaseHoldView } from '../src/entities/held-release.ts';
import { passkeyOriginReason } from '../src/rules/passkey-settings.ts';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST, type ReleasePrReading } from '../src/rules/release-approvable.ts';
import { APPROVE_HOLD_UNREAD, APPROVE_NO_DEFAULT_ROW, releaseApproveButton } from '../src/rules/release-approve-button.ts';

const HEAD = 'e150fd7c1'.padEnd(40, '0');
const SHORT = HEAD.slice(0, 9);
const LOCAL = 'http://localhost:4173';
const TAILNET = 'https://zio.taile33394.ts.net';

const ready: ReleasePrReading = {
  open: true, headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  plotReview: 'success', plotReviewSha: HEAD, plotReviewJudged: 'success', plotReviewCheckedSha: HEAD,
};

const viewOf = (holdable: ReleaseHoldView['holdable']): ReleaseHoldView => ({
  hold: { holds: false, reason: 'no-record' },
  holdable,
  pr: holdable === 'no-row' ? null : 3719,
  head: holdable === 'no-row' ? null : HEAD,
  held: [],
});

const holdable = viewOf('holdable');
const registered = { registered: true, port: 4173 };

describe('releaseApproveButton', () => {
  it('disables off origin with the local route before any other condition', () => {
    const reason = passkeyOriginReason(TAILNET, 4173)!;
    expect(reason).toContain('http://localhost:4173');
    expect(reason).toContain('ssh -L 4173:localhost:4173');
    // Off origin and no reading at once: the origin wins.
    expect(releaseApproveButton(TAILNET, registered, null, null)).toEqual({ state: 'disabled', reason });
  });

  it('disables with no reading before the hold view', () => {
    expect(releaseApproveButton(LOCAL, registered, null, null)).toEqual({ state: 'disabled', reason: 'The board has not read the release PR yet' });
  });

  it('disables a PR that is not open', () => {
    expect(releaseApproveButton(LOCAL, registered, { ...ready, open: false }, holdable)).toEqual({ state: 'disabled', reason: 'The release PR is not open' });
  });

  it('disables while CI runs, before the review', () => {
    const pending = { ...ready, ciChecks: 'pending' as const, plotReview: undefined, plotReviewJudged: undefined };
    expect(releaseApproveButton(LOCAL, registered, pending, holdable)).toEqual({ state: 'disabled', reason: `CI is still running on ${SHORT}` });
  });

  it('disables a head with no review, which the hold alone would accept', () => {
    const absent = { ...ready, plotReview: undefined, plotReviewSha: undefined, plotReviewJudged: undefined, plotReviewCheckedSha: undefined };
    expect(holdable.holdable).toBe('holdable');
    expect(releaseApproveButton(LOCAL, registered, absent, holdable)).toEqual({ state: 'disabled', reason: `No review on ${SHORT} yet` });
  });

  it('disables a head whose review is still running', () => {
    const pending = { ...ready, plotReview: 'pending' as const, plotReviewJudged: undefined };
    expect(releaseApproveButton(LOCAL, registered, pending, holdable)).toEqual({ state: 'disabled', reason: `The review is still running on ${SHORT}` });
  });

  it('disables a release PR whose base is not the default branch, before the passkey', () => {
    const view = viewOf('no-row');
    expect(releaseApproveButton(LOCAL, { registered: false, port: 4173 }, ready, view)).toEqual({ state: 'disabled', reason: APPROVE_NO_DEFAULT_ROW });
  });

  it('disables a foreign release head, before the passkey', () => {
    const view = viewOf('release-head-foreign');
    expect(releaseApproveButton(LOCAL, null, ready, view)).toEqual({ state: 'disabled', reason: 'the release head changes more than the version step writes' });
  });

  it('disables while the passkey answer is unread, at any origin', () => {
    expect(releaseApproveButton(TAILNET, null, ready, holdable)).toEqual({ state: 'disabled', reason: APPROVE_PENDING });
  });

  it('disables where no passkey is registered', () => {
    expect(releaseApproveButton(LOCAL, { registered: false, port: 4173 }, ready, holdable)).toEqual({ state: 'disabled', reason: APPROVE_REGISTER_FIRST });
  });

  it('enables where the hold and the approval both pass', () => {
    expect(releaseApproveButton(LOCAL, registered, ready, holdable)).toEqual({ state: 'enabled', reason: '' });
  });

  it('reads an unread hold view as disabled, never as enabled', () => {
    expect(releaseApproveButton(LOCAL, registered, ready, null)).toEqual({ state: 'disabled', reason: APPROVE_HOLD_UNREAD });
  });

  it('stays enabled while a hold already holds', () => {
    const view: ReleaseHoldView = { ...holdable, hold: { holds: true, pr: 3719, head: HEAD, since: Date.parse('2026-12-01T10:00:00.000Z'), end: Date.parse('2026-12-01T11:00:00.000Z') } };
    expect(releaseApproveButton(LOCAL, registered, ready, view).state).toBe('enabled');
  });
});
