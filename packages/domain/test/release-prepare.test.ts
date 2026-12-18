import { describe, expect, it } from 'vitest';

import type { PrIndexRow } from '../src/entities/pr-row.ts';
import type { Sprint } from '../src/entities/sprint.ts';
import { workflowOfCheck } from '../src/rules/default-branch.ts';
import type { FileChange } from '../src/ports/refs.ts';
import type { RunLogLine } from '../src/entities/run-log-line.ts';
import {
  encodeNotifyOutcome,
  groupChangesets,
  lastNotifiedChangesets,
  releasePrepareNext,
  releaseStage,
  type ReleasePrepareReadings,
  releaseStageView,
  releaseStageViewOf,
} from '../src/rules/release-prepare.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const NOW = Date.parse('2026-10-30T12:00:00Z');
const BRANCH = 'changeset-release/main';

/**
 * The writer check's judgment the index would hold for a rollup that reads
 * `success` or `failure` on the head. A test names `plotReviewJudged` itself,
 * or `undefined` to model a row no pass has judged.
 */
const judged = (r: PrIndexRow, over: Partial<PrIndexRow>): PrIndexRow =>
  'plotReviewJudged' in over || (r.plotReview !== 'success' && r.plotReview !== 'failure') || r.plotReviewSha === undefined
    ? r
    : { ...r, plotReviewJudged: r.plotReview, plotReviewCheckedSha: r.headSha, plotReviewCheckedAt: r.plotReviewAt };

const row = (over: Partial<PrIndexRow> = {}): PrIndexRow => judged({
  number: 9,
  head: BRANCH,
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: HEAD,
  checksSha: HEAD,
  ciChecks: 'green',
  plotReview: 'success',
  plotReviewSha: HEAD,
  ...over,
}, over);

const greenRuns = { read: 'runs', runs: [{ workflow: 'CI', status: 'completed', conclusion: 'success' }] } as const;

const line = (over: Partial<RunLogLine> = {}): RunLogLine => ({
  plan: 'sprint',
  branch: BRANCH,
  pr: '9',
  head: HEAD,
  step: 'release-notified',
  outcome: encodeNotifyOutcome('sent', ['a.md']),
  at: '2026-10-30T11:00:00Z',
  ...over,
});

const CLEAN_HEAD: readonly FileChange[] = [
  { path: '.changeset/a.md', status: 'deleted', hunks: [] },
  { path: 'package.json', status: 'modified', hunks: [{ section: '', removed: ['  "version": "1.0.0",'], added: ['  "version": "1.1.0",'] }] },
];
const FOREIGN_HEAD: readonly FileChange[] = [
  ...CLEAN_HEAD,
  { path: '.github/workflows/ci.yml', status: 'modified', hunks: [{ section: '', removed: ['a'], added: ['b'] }] },
];

const readings = (over: Partial<ReleasePrepareReadings> = {}): ReleasePrepareReadings => ({
  scope: { read: 'scope', sprint: {} as Sprint, slugs: ['x', 'y'], branches: [] },
  phases: new Map([['x', 'delivered'], ['y', 'delivered']]),
  pr: row(),
  checks: greenRuns,
  headChanges: CLEAN_HEAD,
  changesets: [{ file: 'a.md', plan: '2026-10-29-x' }],
  log: [],
  reviewRun: null,
  reviewStarts: null,
  finish: 'none',
  config: { requiredWorkflow: 'CI', reviewBoundMs: 3_600_000, startBudget: 3 },
  now: NOW,
  ...over,
});

describe('releaseStage — a job-form Default branch checks value', () => {
  it('reads the workflow part, so CI/validate still matches the release PR\'s CI runs', () => {
    const config = (requiredWorkflow: string) => ({ requiredWorkflow, reviewBoundMs: 3_600_000, startBudget: 3 });
    const ready = releaseStage(readings());
    expect(releaseStage(readings({ config: config(workflowOfCheck('CI/validate', true)) }))).toBe(ready);
    expect(releaseStage(readings({ config: config('CI/validate') }))).not.toBe(ready);
  });
});

describe('releasePrepareNext — the release head provenance', () => {
  const needsReview = { pr: row({ plotReview: 'absent', plotReviewSha: undefined }) };

  it('holds the review start and the stage on a foreign head whose CI run succeeded', () => {
    const r = readings({ ...needsReview, headChanges: FOREIGN_HEAD });
    expect(releaseStage(r)).toBe('release-head-foreign');
    expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'release-head-foreign' });
    expect(releaseStageView('release-head-foreign').approvable).toBe(false);
    expect(releaseStageViewOf('release-head-foreign')).not.toBeNull();
  });

  it('starts the review on the same head with only the version step\'s changes', () => {
    expect(releasePrepareNext(readings(needsReview))).toEqual({ step: 'review', head: HEAD });
  });

  it('holds review-writer-unchecked for a success no judgment covers, and never reads it as ready', () => {
    const r = readings({ pr: row({ plotReviewJudged: undefined }) });
    expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'review-writer-unchecked' });
  });

  it('starts a review where the only success came from a foreign writer', () => {
    const r = readings({ pr: row({ plotReviewJudged: 'absent', plotReviewCheckedSha: HEAD }) });
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: HEAD });
  });

  it('holds a reviewed foreign head from ready and from the notice', () => {
    const r = readings({ headChanges: FOREIGN_HEAD });
    expect(releaseStage(r)).toBe('release-head-foreign');
    expect(releasePrepareNext(r).step).toBe('hold');
  });

  it('holds unaskable, and is not ready, where the diff failed or is empty', () => {
    for (const headChanges of ['unaskable', []] as const) {
      const r = readings({ ...needsReview, headChanges });
      expect(releaseStage(r)).toBe('preparing');
      expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'unaskable' });
    }
  });

  it('skips the check where the host has no release workflows', () => {
    expect(releasePrepareNext(readings({ ...needsReview, headChanges: null }))).toEqual({ step: 'review', head: HEAD });
  });
});

describe('releasePrepareNext', () => {
  it('a head whose only CI success is outside what GitHub counts reads preparing, not ready', () => {
    expect(releaseStage(readings({ pr: row({ ciChecks: 'none' }) }))).toBe('preparing');
    expect(releaseStage(readings({ pr: row({ ciChecks: undefined }) }))).toBe('preparing');
    expect(releaseStage(readings({ pr: row({ ciChecks: 'pending' }) }))).toBe('preparing');
    expect(releaseStage(readings({ pr: row({ ciChecks: 'green', checksSha: OLD }) }))).toBe('preparing');
  });

  it('holds on a scope read as none, never ready', () => {
    const r = readings({ scope: { read: 'none', why: 'no-active-sprint' } });
    expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'waiting-scope' });
    expect(releaseStage(r)).toBe('waiting-scope');
  });

  it('holds while one scope plan is still Approved', () => {
    const r = readings({ phases: new Map([['x', 'delivered'], ['y', 'approved']]) });
    expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'waiting-scope' });
  });

  it('holds unaskable where the plans could not be read', () => {
    expect(releasePrepareNext(readings({ phases: 'unaskable' }))).toEqual({ step: 'hold', reason: 'unaskable' });
  });

  it('holds, and never says no release PR, on a PR read that failed', () => {
    expect(releaseStage(readings({ pr: 'unaskable' }))).toBe('preparing');
    expect(releasePrepareNext(readings({ pr: 'unaskable' }))).toEqual({ step: 'hold', reason: 'unaskable' });
    expect(releasePrepareNext(readings({ pr: 'none' }))).toEqual({ step: 'none', why: 'no-release-pr' });
  });

  it('holds unaskable when the changesets or the log cannot be read at ready', () => {
    expect(releasePrepareNext(readings({ changesets: 'unaskable' }))).toEqual({ step: 'hold', reason: 'unaskable' });
    expect(releasePrepareNext(readings({ log: 'unaskable' }))).toEqual({ step: 'hold', reason: 'unaskable' });
  });

  it('starts a review for a green head with no review', () => {
    const r = readings({ pr: row({ plotReview: 'absent', plotReviewSha: undefined }) });
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: HEAD });
    expect(releaseStage(r)).toBe('preparing');
  });

  it('reads plotReview success with a stale plotReviewSha as not reviewed on this head', () => {
    const r = readings({ pr: row({ plotReview: 'success', plotReviewSha: OLD }) });
    expect(releaseStage(r)).toBe('preparing');
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: HEAD });
  });

  it('starts no review before the required workflow is green', () => {
    const pending = { read: 'runs', runs: [{ workflow: 'CI', status: 'in_progress', conclusion: null }] } as const;
    const r = readings({ checks: pending, pr: row({ plotReview: 'absent', plotReviewSha: undefined }) });
    expect(releasePrepareNext(r)).toEqual({ step: 'none', why: 'checks-pending' });
  });

  it('starts no second review while one is live on the head', () => {
    const r = readings({
      pr: row({ plotReview: 'absent', plotReviewSha: undefined }),
      reviewRun: { head: HEAD, pid: 1, startedAt: NOW, live: true },
    });
    expect(releasePrepareNext(r)).toEqual({ step: 'none', why: 'review-in-flight' });
  });

  it('notifies once the head can be approved', () => {
    expect(releasePrepareNext(readings())).toMatchObject({ step: 'notify', head: HEAD, first: true });
    expect(releaseStage(readings())).toBe('ready');
  });

  it('sends no second notification for an unchanged changeset list on a moved head', () => {
    const r = readings({ pr: row({ headSha: OLD, checksSha: OLD, plotReviewSha: OLD }), log: [line()] });
    expect(releasePrepareNext(r)).toEqual({ step: 'none', why: 'notified' });
  });

  it('notifies again where the changeset list differs', () => {
    const r = readings({ log: [line({ outcome: encodeNotifyOutcome('sent', ['z.md']) })] });
    expect(releasePrepareNext(r)).toMatchObject({ step: 'notify', first: false });
  });

  it('reaches ready and notifies with a changeset from outside the scope', () => {
    const r = readings({
      changesets: [
        { file: 'a.md', plan: '2026-10-29-x' },
        { file: 'b.md', plan: '2026-10-29-elsewhere' },
        { file: 'c.md', plan: '' },
      ],
    });
    expect(releaseStage(r)).toBe('ready');
    expect(releasePrepareNext(r)).toMatchObject({
      step: 'notify',
      changesets: { scope: ['a.md'], outside: ['b.md', 'c.md'] },
    });
  });

  it('counts a failed send as no notification', () => {
    const r = readings({ log: [line({ outcome: encodeNotifyOutcome('failed 1', ['a.md']) })] });
    expect(releasePrepareNext(r)).toMatchObject({ step: 'notify', first: true });
  });

  it('does nothing for a merged PR and names the finish stage', () => {
    expect(releaseStage(readings({ pr: row({ state: 'MERGED' }) }))).toBe('merged');
    expect(releaseStage(readings({ pr: row({ state: 'MERGED' }), finish: 'publishing' }))).toBe('publishing');
    expect(releaseStage(readings({ finish: 'released' }))).toBe('released');
    expect(releaseStage(readings({ finish: 'failed' }))).toBe('failed');
    expect(releasePrepareNext(readings({ pr: row({ state: 'MERGED' }) }))).toEqual({ step: 'none', why: 'merged' });
  });

  it('derives readiness from the readings and not from an earlier notification line', () => {
    expect(releaseStage(readings({ log: [line()], phases: new Map([['x', 'approved'], ['y', 'delivered']]) }))).toBe(
      'waiting-scope',
    );
  });
});

describe('release changeset record', () => {
  it('groups by scope slug', () => {
    expect(groupChangesets([{ file: 'q.md', plan: '2026-10-29-x' }], ['x'])).toEqual({ scope: ['q.md'], outside: [] });
  });
  it('reads the newest counted line for the branch', () => {
    const log = [line(), line({ outcome: encodeNotifyOutcome('unaskable', ['b.md', 'a.md']) }), line({ branch: 'other', outcome: 'sent: z.md' })];
    expect(lastNotifiedChangesets(log, BRANCH)).toEqual(['a.md', 'b.md']);
    expect(lastNotifiedChangesets([], BRANCH)).toBeNull();
  });
});

describe('releaseStageView', () => {
  it('enables the approval only at ready', () => {
    const stages = ['waiting-scope', 'preparing', 'ready', 'merged', 'publishing', 'released', 'failed'] as const;
    expect(stages.filter((stage) => releaseStageView(stage).approvable)).toEqual(['ready']);
  });

  it('reads no view from an empty or unknown word', () => {
    expect(releaseStageViewOf('')).toBeNull();
    expect(releaseStageViewOf('toString')).toBeNull();
    expect(releaseStageViewOf('ready')?.label).toBe('ready to approve');
  });
});

describe('releasePrepareNext, remaining arms', () => {
  const unreviewed = { plotReview: 'absent', plotReviewSha: undefined } as const;

  it('names each finish stage and reads a merged PR as merged', () => {
    for (const finish of ['failed', 'released', 'publishing'] as const) {
      expect(releaseStage(readings({ finish }))).toBe(finish);
      expect(releasePrepareNext(readings({ finish }))).toEqual({ step: 'none', why: finish });
    }
    expect(releaseStage(readings({ pr: row({ state: 'MERGED' }) }))).toBe('merged');
  });

  it('prepares, not ready, for a PR with no head, a closed PR or an absent PR', () => {
    expect(releaseStage(readings({ pr: row({ headSha: undefined }) }))).toBe('preparing');
    expect(releaseStage(readings({ pr: row({ state: 'CLOSED' }) }))).toBe('preparing');
    expect(releasePrepareNext(readings({ pr: 'none' }))).toEqual({ step: 'none', why: 'no-release-pr' });
    expect(releasePrepareNext(readings({ pr: row({ headSha: undefined }) }))).toEqual({ step: 'hold', reason: 'unaskable' });
  });

  it('holds where the runs could not be read and says why while they fail', () => {
    expect(releasePrepareNext(readings({ checks: { read: 'unaskable' } }))).toEqual({ step: 'hold', reason: 'unaskable' });
    const failed = { read: 'runs', runs: [{ workflow: 'CI', status: 'completed', conclusion: 'failure' }] } as const;
    expect(releasePrepareNext(readings({ checks: failed }))).toEqual({ step: 'none', why: 'checks-not-green' });
  });

  it('starts nothing for a review never asked, a review in its bound, and a spent budget', () => {
    expect(releasePrepareNext(readings({ pr: row({ plotReview: undefined }) }))).toEqual({ step: 'none', why: 'not-asked' });
    const fresh = row({ plotReview: 'pending', plotReviewAt: new Date(NOW - 1000).toISOString() });
    expect(releasePrepareNext(readings({ pr: fresh }))).toEqual({ step: 'none', why: 'review-pending' });
    const spent = readings({ pr: row(unreviewed), reviewStarts: { head: HEAD, count: 3, lastAt: NOW - 1 } });
    expect(releasePrepareNext(spent)).toEqual({ step: 'none', why: 'budget-spent' });
  });

  it('restarts a review that stayed pending past the bound or ended in error', () => {
    const stale = row({ plotReview: 'pending', plotReviewAt: new Date(NOW - 7_200_000).toISOString() });
    expect(releasePrepareNext(readings({ pr: stale }))).toEqual({ step: 'review', head: HEAD });
    expect(releasePrepareNext(readings({ pr: row({ plotReview: 'error' }) }))).toEqual({ step: 'review', head: HEAD });
    const noTime = row({ plotReview: 'pending', plotReviewAt: undefined });
    expect(releasePrepareNext(readings({ pr: noTime }))).toEqual({ step: 'none', why: 'review-pending' });
  });

  it('keeps a live run on another head from blocking a start', () => {
    const r = readings({ pr: row(unreviewed), reviewRun: { head: OLD, pid: 1, startedAt: NOW, live: true } });
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: HEAD });
  });

  it('holds on an unread scope and not as waiting when the phases are unread', () => {
    expect(releasePrepareNext(readings({ phases: 'unaskable' }))).toEqual({ step: 'hold', reason: 'unaskable' });
  });
});

describe('release changeset record, remaining arms', () => {
  it('reads a bare status, an empty list and a line of another step', () => {
    expect(lastNotifiedChangesets([line({ outcome: 'sent' })], BRANCH)).toEqual([]);
    expect(lastNotifiedChangesets([line({ outcome: 'sent: ' })], BRANCH)).toEqual([]);
    expect(lastNotifiedChangesets([line({ step: 'release-review' })], BRANCH)).toBeNull();
  });

  it('counts a changeset naming no plan as outside work', () => {
    expect(groupChangesets([{ file: 'o.md', plan: '' }], ['x'])).toEqual({ scope: [], outside: ['o.md'] });
  });
});

describe('releasePrepareNext — the review while the scope waits', () => {
  const unfinished = { phases: new Map([['x', 'delivered'], ['y', 'approved']]) };
  const unreviewed = row({ plotReview: 'absent', plotReviewSha: undefined });
  const waiting = { step: 'hold', reason: 'waiting-scope' };

  it('answers review for a green unreviewed head in waiting-scope, and the stage stays waiting-scope', () => {
    const r = readings({ ...unfinished, pr: unreviewed });
    expect(releaseStage(r)).toBe('waiting-scope');
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: HEAD });
  });

  it('answers hold waiting-scope for a head reviewed on this head', () => {
    expect(releasePrepareNext(readings(unfinished))).toEqual(waiting);
  });

  it('answers hold waiting-scope, not none, for red or pending checks', () => {
    const failed = { read: 'runs', runs: [{ workflow: 'CI', status: 'completed', conclusion: 'failure' }] } as const;
    const pending = { read: 'runs', runs: [{ workflow: 'CI', status: 'in_progress', conclusion: null }] } as const;
    for (const checks of [failed, pending]) {
      expect(releasePrepareNext(readings({ ...unfinished, pr: unreviewed, checks }))).toEqual(waiting);
    }
  });

  it('answers hold unaskable for unread phases, and hold waiting-scope for a scope read as none', () => {
    expect(releasePrepareNext(readings({ phases: 'unaskable', pr: unreviewed }))).toEqual({ step: 'hold', reason: 'unaskable' });
    const none = readings({ scope: { read: 'none', why: 'no-active-sprint' }, pr: unreviewed });
    expect(releasePrepareNext(none)).toEqual(waiting);
  });

  it('answers hold release-head-foreign for a foreign head, which the stage does not name', () => {
    const r = readings({ ...unfinished, pr: unreviewed, headChanges: FOREIGN_HEAD });
    expect(releaseStage(r)).toBe('waiting-scope');
    expect(releasePrepareNext(r)).toEqual({ step: 'hold', reason: 'release-head-foreign' });
  });

  it('answers hold unaskable where the head changes could not be read or are empty', () => {
    for (const headChanges of ['unaskable', []] as const) {
      expect(releasePrepareNext(readings({ ...unfinished, pr: unreviewed, headChanges }))).toEqual({ step: 'hold', reason: 'unaskable' });
    }
  });

  it('never answers notify over a green, reviewed, clean head whose changesets differ from the log', () => {
    const r = readings({ ...unfinished, log: [line({ outcome: encodeNotifyOutcome('sent', ['old.md']) })] });
    expect(releasePrepareNext(readings({ log: r.log })).step).toBe('notify');
    expect(releasePrepareNext(r)).toEqual(waiting);
  });

  it('answers hold waiting-scope for an absent, unread, closed or headless PR', () => {
    for (const pr of ['none', 'unaskable', row({ ...unreviewed, state: 'CLOSED' }), row({ ...unreviewed, headSha: undefined })] as const) {
      expect(releasePrepareNext(readings({ ...unfinished, pr }))).toEqual(waiting);
    }
  });

  it('starts a review with an unreadable run log or changeset list, which gate only the notification', () => {
    expect(releasePrepareNext(readings({ ...unfinished, pr: unreviewed, log: 'unaskable' }))).toEqual({ step: 'review', head: HEAD });
    expect(releasePrepareNext(readings({ ...unfinished, pr: unreviewed, changesets: 'unaskable' }))).toEqual({ step: 'review', head: HEAD });
  });

  it('spends the same per-head budget as preparing', () => {
    const r = readings({ ...unfinished, pr: unreviewed, reviewStarts: { head: HEAD, count: 3, lastAt: NOW - 1 } });
    expect(releasePrepareNext(r)).toEqual(waiting);
  });

  it('answers review for the 2026-11-26 readings of #3719 at 8e1373e0f', () => {
    const sha = '8e1373e0f3d1bb2f2ab93bb90c912f6a3c1e8345';
    const slugs = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const r = readings({
      scope: { read: 'scope', sprint: {} as Sprint, slugs, branches: [] },
      phases: new Map(slugs.map((slug) => [slug, 'approved'])),
      pr: row({ number: 3719, headSha: sha, checksSha: sha, plotReview: 'absent', plotReviewSha: undefined }),
      checks: { read: 'runs', runs: [{ workflow: 'CI', status: 'completed', conclusion: 'success' }] },
      now: Date.parse('2026-11-26T21:00:00Z'),
    });
    expect(releaseStage(r)).toBe('waiting-scope');
    expect(releasePrepareNext(r)).toEqual({ step: 'review', head: sha });
  });
});
