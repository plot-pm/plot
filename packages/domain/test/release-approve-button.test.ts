// The release cell's one button: each disabled state in order, and the bound of a hold the button takes.
import { describe, expect, it } from 'vitest';

import { answered } from '../src/port-result.ts';
import type { PrIndexRow } from '../src/entities/pr-index.ts';
import type { ReleaseHoldPersonRecord, ReleaseHoldView } from '../src/entities/release-hold-person.ts';
import type { ReleaseHoldPersonStore } from '../src/ports/release-hold-person.ts';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST, type ReleasePrReading } from '../src/rules/release-approvable.ts';
import { APPROVE_HOLD_UNREAD, APPROVE_NO_DEFAULT_ROW, releaseApproveButton } from '../src/rules/release-approve-button.ts';
import { passkeyOriginReason, releaseHoldView, releasePersonHold } from '../src/rules/release-hold-person.ts';
import { releaseHoldAt } from '../src/workflows/release-hold.ts';

const HEAD = 'e150fd7c1'.padEnd(40, '0');
const SHORT = HEAD.slice(0, 9);
const LOCAL = 'http://localhost:4173';
const TAILNET = 'https://zio.taile33394.ts.net';
const WAIT = 3_600_000;
const TTL = 120_000;
const T = Date.parse('2026-12-01T10:00:00.000Z');

const ready: ReleasePrReading = {
  open: true, headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  plotReview: 'success', plotReviewSha: HEAD, plotReviewJudged: 'success', plotReviewCheckedSha: HEAD,
};

const releaseRow = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 3719, head: 'changeset-release/main', base: 'main', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u',
  headSha: HEAD, checksSha: HEAD, ciChecks: 'green', ...over,
});

const viewOf = (rows: PrIndexRow[], foreign = false): ReleaseHoldView =>
  releaseHoldView(rows, null, 'main', T, WAIT, foreign ? [{ path: 'src/x.ts', added: ['x'], removed: [] }] as never : null);

const holdable = viewOf([releaseRow()]);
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
    const view = viewOf([releaseRow({ base: 'sprint/x' })]);
    expect(view.holdable).toBe('no-row');
    expect(releaseApproveButton(LOCAL, { registered: false, port: 4173 }, ready, view)).toEqual({ state: 'disabled', reason: APPROVE_NO_DEFAULT_ROW });
  });

  it('disables a foreign release head, before the passkey', () => {
    const view = viewOf([releaseRow()], true);
    expect(view.holdable).toBe('release-head-foreign');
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
    const record: ReleaseHoldPersonRecord = { v: 1, pr: 3719, act: 'hold', head: HEAD, at: new Date(T).toISOString(), by: 'jwloka' };
    const view = releaseHoldView([releaseRow()], record, 'main', T + 1, WAIT, null);
    expect(view.hold.holds).toBe(true);
    expect(releaseApproveButton(LOCAL, registered, ready, view).state).toBe('enabled');
  });
});

describe('the bound of a hold the button takes', () => {
  const memory = () => {
    let held: ReleaseHoldPersonRecord | null = null;
    const store: ReleaseHoldPersonStore = {
      read: async () => answered(held),
      write: async (record) => { held = record; return answered(undefined); },
    };
    return { store, current: () => held };
  };

  it('records the bound and ends the hold at it, not at Checks wait', async () => {
    const m = memory();
    const result = await releaseHoldAt({
      caller: 'person', who: 'jwloka', store: m.store, rows: async () => answered([releaseRow()]),
      defaultBranchName: async () => answered('main'), checksWaitMs: WAIT, now: () => T,
    }, HEAD, TTL);
    expect(result).toMatchObject({ ok: true, end: new Date(T + TTL).toISOString() });
    expect(m.current()?.boundMs).toBe(TTL);
    const rows = [releaseRow()];
    expect(releasePersonHold(rows, m.current(), 'main', T + TTL - 1, WAIT).holds).toBe(true);
    expect(releasePersonHold(rows, m.current(), 'main', T + TTL, WAIT)).toEqual({ holds: false, reason: 'bound-passed' });
  });

  it('keeps Checks wait for a hold that records no bound', async () => {
    const m = memory();
    await releaseHoldAt({
      caller: 'person', who: 'jwloka', store: m.store, rows: async () => answered([releaseRow()]),
      defaultBranchName: async () => answered('main'), checksWaitMs: WAIT, now: () => T,
    }, HEAD);
    expect(m.current()?.boundMs).toBeUndefined();
    expect(releasePersonHold([releaseRow()], m.current(), 'main', T + TTL, WAIT).holds).toBe(true);
  });

  it('ends a button hold when the release merges', () => {
    const record: ReleaseHoldPersonRecord = { v: 1, pr: 3719, act: 'hold', head: HEAD, at: new Date(T).toISOString(), by: 'jwloka', boundMs: TTL };
    expect(releasePersonHold([releaseRow()], record, 'main', T + 1, WAIT, 'merged')).toEqual({ holds: false, reason: 'stage-ended' });
    expect(releasePersonHold([releaseRow({ state: 'MERGED' })], record, 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'not-open' });
  });
});
