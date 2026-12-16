import { describe, expect, it } from 'vitest';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST } from '../src/rules/release-approvable.ts';
import type { ReleaseUnbooked } from '../src/rules/release-unbooked.ts';
import {
  RELEASE_VIEW_UNREAD,
  releaseViewOf,
  type ReleaseViewPr,
  type ReleaseViewReading,
} from '../src/rules/release-view.ts';

const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const LOCAL = 'http://localhost:7777';
const REGISTERED = { registered: true, credentialId: 'cred-1', port: 7777 } as const;

const openPr = (over: Partial<ReleaseViewPr> = {}): ReleaseViewPr => ({
  number: 42,
  head: 'changeset-release/main',
  headSha: HEAD,
  url: 'https://example.test/pull/42',
  ciChecks: 'green',
  checksSha: HEAD,
  plotReview: 'success',
  plotReviewSha: HEAD,
  plotReviewJudged: 'success',
  plotReviewCheckedSha: HEAD,
  ...over,
});

const owed = (over: Partial<ReleaseUnbooked> = {}): ReleaseUnbooked => ({
  version: 'v1.4.0',
  plans: ['plan-a', 'plan-b'],
  sprintOpen: null,
  sprintHeld: null,
  ...over,
});

const reading = (over: Partial<ReleaseViewReading> = {}): ReleaseViewReading => ({
  pr: openPr(),
  unbooked: owed(),
  reviewApp: true,
  ciAsked: true,
  ...over,
});

describe('releaseViewOf: the approve action', () => {
  it('is enabled over an open release PR with CI and review on its head and a registered passkey', () => {
    const view = releaseViewOf(reading(), REGISTERED, LOCAL);
    expect(view.approve).toMatchObject({ state: 'enabled', reason: '', pr: 42, sha: HEAD });
  });

  it('is enabled with no Review app configured and no plot/review status', () => {
    const pr = openPr({ plotReview: undefined, plotReviewSha: undefined, plotReviewJudged: undefined, plotReviewCheckedSha: undefined });
    const view = releaseViewOf(reading({ pr, reviewApp: false }), REGISTERED, LOCAL);
    expect(view.approve.state).toBe('enabled');
  });

  it('is disabled for a missing review where a Review app is configured', () => {
    const pr = openPr({ plotReview: undefined, plotReviewSha: undefined, plotReviewJudged: undefined, plotReviewCheckedSha: undefined });
    const view = releaseViewOf(reading({ pr }), REGISTERED, LOCAL);
    expect(view.approve).toMatchObject({ state: 'disabled', reason: `No review on ${HEAD.slice(0, 9)} yet` });
  });

  it("is disabled where the Review app's login did not read", () => {
    const view = releaseViewOf(reading({ reviewApp: 'unaskable' }), REGISTERED, LOCAL);
    expect(view.approve).toMatchObject({ state: 'disabled', reason: "the board could not read whether a Review app is configured" });
  });

  it('skips the CI criterion on a host that reports no CI rollup', () => {
    const pr = openPr({ ciChecks: undefined, checksSha: undefined });
    expect(releaseViewOf(reading({ pr, ciAsked: false }), REGISTERED, LOCAL).approve.state).toBe('enabled');
    expect(releaseViewOf(reading({ pr }), REGISTERED, LOCAL).approve).toMatchObject({
      state: 'disabled', reason: `CI has not reported on ${HEAD.slice(0, 9)}`,
    });
  });

  it('is disabled with the CI wording where CI fails on the head', () => {
    const view = releaseViewOf(reading({ pr: openPr({ ciChecks: 'failing' }) }), REGISTERED, LOCAL);
    expect(view.approve).toMatchObject({ state: 'disabled', reason: `CI is failing on ${HEAD.slice(0, 9)}` });
  });

  it('is disabled where the review names another head', () => {
    const view = releaseViewOf(reading({ pr: openPr({ plotReviewSha: OTHER }) }), REGISTERED, LOCAL);
    expect(view.approve.state).toBe('disabled');
    expect(view.approve.reason).toContain('older head');
  });

  it('is disabled while the passkey registration is unread, and where none is registered', () => {
    expect(releaseViewOf(reading(), null, LOCAL).approve).toMatchObject({ state: 'disabled', reason: APPROVE_PENDING });
    expect(releaseViewOf(reading(), { registered: false, port: 7777 }, LOCAL).approve).toMatchObject({
      state: 'disabled', reason: APPROVE_REGISTER_FIRST,
    });
  });

  it('is disabled on an origin the passkey does not verify on', () => {
    const view = releaseViewOf(reading(), REGISTERED, 'http://zio:7777');
    expect(view.approve.state).toBe('disabled');
    expect(view.approve.reason).toContain('http://localhost:7777');
  });

  it('never reads an unread or unaskable PR as no release', () => {
    expect(releaseViewOf(null, REGISTERED, LOCAL).approve).toMatchObject({ state: 'disabled', reason: RELEASE_VIEW_UNREAD });
    expect(releaseViewOf(null, REGISTERED, LOCAL).pr).toEqual({ state: 'unread' });
    const unaskable = releaseViewOf(reading({ pr: 'unaskable' }), REGISTERED, LOCAL);
    expect(unaskable.pr).toEqual({ state: 'unaskable' });
    expect(unaskable.approve).toMatchObject({ state: 'disabled', reason: 'the host did not answer for the release PR' });
    const none = releaseViewOf(reading({ pr: 'none' }), REGISTERED, LOCAL);
    expect(none.pr).toEqual({ state: 'none' });
    expect(none.approve).toMatchObject({ state: 'disabled', reason: 'no release PR is open' });
  });

  it('is disabled where the PR head did not read', () => {
    const view = releaseViewOf(reading({ pr: openPr({ headSha: undefined }) }), REGISTERED, LOCAL);
    expect(view.approve).toMatchObject({ state: 'disabled', reason: "the board has not read the release PR's head yet" });
  });

  it('is disabled while an approval runs', () => {
    const view = releaseViewOf(reading(), REGISTERED, LOCAL, { running: 'approve' });
    expect(view.approve).toMatchObject({ state: 'disabled', reason: 'the approval runs' });
  });
});

describe('releaseViewOf: the Book as Released action', () => {
  it('is enabled where the newest release owes plans, and names the version and the plans', () => {
    const view = releaseViewOf(reading(), REGISTERED, LOCAL);
    expect(view.finish).toMatchObject({ state: 'enabled', reason: '', label: 'Book as Released', version: 'v1.4.0' });
    expect(view.unbooked).toEqual({ state: 'owed', version: 'v1.4.0', status: 'unbooked · v1.4.0 · 2 plans', names: 'plan-a, plan-b' });
  });

  it('names an open sprint of the release beside the plans', () => {
    const view = releaseViewOf(reading({ unbooked: owed({ plans: ['plan-a'], sprintOpen: 's-1' }) }), REGISTERED, LOCAL);
    expect(view.unbooked).toMatchObject({ status: 'unbooked · v1.4.0 · 1 plan', names: 'plan-a · sprint s-1 open' });
    expect(view.finish.state).toBe('enabled');
  });

  it('is disabled where unfinished Must plans hold the sprint and no plan is owed', () => {
    const held = owed({ plans: [], sprintOpen: 's-1', sprintHeld: { slug: 's-1', musts: ['plan-m', '[docs]'] } });
    const view = releaseViewOf(reading({ unbooked: held }), REGISTERED, LOCAL);
    expect(view.finish).toMatchObject({
      state: 'disabled',
      reason: 'sprint s-1 held open by unfinished Must: plan-m, [docs]; close it with /plot-sprint close',
    });
    expect(view.unbooked).toMatchObject({ names: 'sprint s-1 held open' });
  });

  it('is disabled with "nothing is owed" where the newest release owes no plan and no sprint', () => {
    const view = releaseViewOf(reading({ unbooked: owed({ plans: [], sprintOpen: null }) }), REGISTERED, LOCAL);
    expect(view.finish).toMatchObject({ state: 'disabled', reason: 'nothing is owed', version: 'v1.4.0' });
  });

  it('is disabled with "nothing is owed" where the release owes nothing', () => {
    const view = releaseViewOf(reading({ unbooked: 'none' }), REGISTERED, LOCAL);
    expect(view.unbooked).toEqual({ state: 'none' });
    expect(view.finish).toMatchObject({ state: 'disabled', reason: 'nothing is owed' });
  });

  it('never reads an unaskable or unread booking as nothing owed', () => {
    const view = releaseViewOf(reading({ unbooked: 'unaskable' }), REGISTERED, LOCAL);
    expect(view.unbooked).toEqual({ state: 'unaskable' });
    expect(view.finish).toMatchObject({ state: 'disabled', reason: 'the board could not read the release tag, sprints, plans or changesets' });
    expect(releaseViewOf(null, REGISTERED, LOCAL).finish).toMatchObject({ state: 'disabled', reason: RELEASE_VIEW_UNREAD });
  });

  it('is disabled while a booking runs', () => {
    expect(releaseViewOf(reading(), REGISTERED, LOCAL, { running: 'finish' }).finish).toMatchObject({ state: 'disabled', reason: 'booking runs' });
  });

  it('needs no passkey and no open PR', () => {
    expect(releaseViewOf(reading({ pr: 'none' }), null, 'http://zio:7777').finish.state).toBe('enabled');
  });
});

describe('releaseViewOf: the hand merge command', () => {
  it('fills the open PR number and head into the command', () => {
    expect(releaseViewOf(reading(), REGISTERED, LOCAL).merge.command).toBe(`plot-ask.mjs merge 42 ${HEAD}`);
  });

  it('is disabled for a release PR, which plot-ask.mjs merge refuses as release-pr', () => {
    const view = releaseViewOf(reading(), REGISTERED, LOCAL);
    expect(view.merge.state).toBe('disabled');
    expect(view.merge.reason).toContain('release-pr');
  });

  it('carries no command where no PR head was read', () => {
    expect(releaseViewOf(reading({ pr: 'none' }), REGISTERED, LOCAL).merge).toMatchObject({ state: 'disabled', command: '', reason: 'no release PR is open' });
    expect(releaseViewOf(reading({ pr: openPr({ headSha: undefined }) }), REGISTERED, LOCAL).merge).toMatchObject({
      state: 'disabled', command: '', reason: "the board has not read the release PR's head yet",
    });
  });
});

describe('releaseViewOf: the PR facts', () => {
  it('names the PR, its head and what CI and the review read', () => {
    expect(releaseViewOf(reading(), REGISTERED, LOCAL).pr).toEqual({
      state: 'open', number: 42, url: 'https://example.test/pull/42', branch: 'changeset-release/main',
      head: HEAD.slice(0, 9), checks: 'CI green', review: 'review success',
    });
  });

  it('says no Review app is configured and that the host reports no CI rollup', () => {
    const pr = openPr({ ciChecks: undefined, checksSha: undefined, plotReview: undefined, plotReviewSha: undefined, plotReviewJudged: undefined, plotReviewCheckedSha: undefined });
    expect(releaseViewOf(reading({ pr, reviewApp: false, ciAsked: false }), REGISTERED, LOCAL).pr).toMatchObject({
      checks: 'CI not reported by this host', review: 'no Review app configured',
    });
  });
});
