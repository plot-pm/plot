import { describe, it, expect } from 'vitest';
import { merge, mergeAt, readStack, type MergeReadings, type MergePorts } from '../src/package-entry.ts';
import { readUnsettled } from '../src/workflows/unsettled-line.ts';
import { mergeArm, type SlicePrNextReadings } from '../src/rules/slice-pr-next.ts';
import type { Pr } from '../src/entities/pr.ts';
import type { DefaultBranchReading } from '../src/entities/default-branch.ts';
import type { PrReviewReading } from '../src/ports/host.ts';
import type { RepairRecord } from '../src/entities/repair-record.ts';
import type { RepairMergeReading } from '../src/rules/repair-pr.ts';
import type { PrHoldPersonStore } from '../src/ports/pr-hold-person.ts';

/** A PR hold store with no file for any PR: it holds nothing. */
const NO_PR_HOLD: PrHoldPersonStore = { read: async () => ({ ok: true, value: { kind: 'absent' } }), write: async () => ({ ok: true, value: undefined }) };

const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const WAIT_MS = 3_600_000;
/** Thirty minutes after the fixture reading's `askedAt`, inside `Checks wait`. */
const CLOCK = { now: Date.parse('2026-10-10T00:30:00Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };

/** An open, ready PR whose green checks name its head — every refusal passes. */
const pr = (over: Partial<Pr> = {}): Pr => ({
  number: 42,
  repo: '',
  head: 'feature/x',
  base: 'main',
  state: 'OPEN',
  mergedAt: null,
  mergeCommit: '',
  draft: false,
  mergeable: 'mergeable',
  review: '',
  checks: 'green',
  failingChecks: [],
  url: '',
  author: '',
  headSha: HEAD,
  checksSha: HEAD,
  ...over,
});

const reading = (state: 'red' | 'green' | 'pending'): DefaultBranchReading => ({
  v: 1,
  branch: 'main',
  headSha: OTHER,
  head: state,
  headSince: '2026-10-10T00:00:00Z',
  settled: { sha: OTHER, state },
  failingRuns: [],
  askedAt: '2026-10-10T00:00:00Z',
  at: '2026-10-10T00:00:00Z',
});

/** A `plot/review` reading that passes on the fixture PR's head. */
const review = (over: Partial<PrReviewReading> = {}): PrReviewReading => ({
  sha: HEAD,
  state: 'success',
  description: '',
  time: '',
  bypass: false,
  ...over,
});

const readings = (over: Partial<MergeReadings> = {}): MergeReadings => ({
  pr: pr(),
  defaultBranch: reading('green'),
  defaultBranchTip: OTHER,
  review: review(),
  conversation: { prAuthor: 'author', rows: [] },
  caller: 'person',
  prHold: { kind: 'absent' },
  ...over,
});

const refusalOf = (r: MergeReadings, sha = HEAD, minHexLen = CLOCK.minHexLen) => {
  const out = merge(r, { pr: 42, sha, ...CLOCK, minHexLen });
  return out.outcome === 'refused' ? out.reason : out.outcome;
};

describe('merge — the controller for a PR merge', () => {
  it('decides one merge pinned to the head the caller read', () => {
    const out = merge(readings(), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
    if (out.outcome === 'refused') return;
    expect(out.writes).toEqual([{ kind: 'pr-merge', pr: 42, deleteBranch: false, sha: HEAD }]);
    expect(out.detail).toEqual({ pr: 42, sha: HEAD, defaultBranchRead: true });
  });

  it('refuses a host head that is not the caller’s commit', () => {
    // The host head differs: the pin is what makes a late push fail at the host.
    expect(refusalOf(readings({ pr: pr({ headSha: OTHER, checksSha: OTHER }) }))).toBe('head-moved');
  });

  it('merges a sha typed in a different case than the host’s lowercase head', () => {
    // Same commit, different case: not a moved head, so this must not refuse.
    const out = merge(readings(), { pr: 42, sha: HEAD.toUpperCase(), ...CLOCK });
    expect(out.outcome).not.toBe('refused');
    if (out.outcome === 'refused') return;
    expect(out.writes).toEqual([{ kind: 'pr-merge', pr: 42, deleteBranch: false, sha: HEAD }]);
  });

  it('pins a short caller sha to the host’s full head at the 7+ floor, never to the short form', () => {
    // A caller-chosen floor of 7 admits a short caller sha, and the write
    // still pins to the host's full-length head, never to the short form.
    const out = merge(readings(), { pr: 42, sha: HEAD.slice(0, 12), ...CLOCK });
    expect(out.outcome).not.toBe('refused');
    if (out.outcome === 'refused') return;
    expect(out.writes).toEqual([{ kind: 'pr-merge', pr: 42, deleteBranch: false, sha: HEAD }]);
  });

  it('refuses a short caller sha at a raised floor', () => {
    // A caller that raises the floor to 40 (because its host's head is always
    // full-length) refuses a 12-character caller sha as head-moved instead of
    // pinning to a cheap, collision-prone prefix.
    expect(refusalOf({ ...readings() }, HEAD.slice(0, 12), 40)).toBe('head-moved');
  });

  it('merges a full 40-character caller sha at a raised floor', () => {
    const out = merge(readings(), { pr: 42, sha: HEAD, ...CLOCK, minHexLen: 40 });
    expect(out.outcome).not.toBe('refused');
  });

  it('refuses a release PR and names release-approve', () => {
    const r = readings({ pr: pr({ head: 'changeset-release/main' }) });
    const out = merge(r, { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome === 'refused' ? out.reason : out.outcome).toBe('release-pr');
    expect(out.outcome === 'refused' ? out.detail : '').toContain('release-approve');
  });

  it('does not treat a feature branch that merely contains the release segment as a release PR', () => {
    expect(refusalOf(readings({ pr: pr({ head: 'feature/changeset-release-notes' }) }))).toBe('decided');
  });

  it('merges a release PR when release-approve hands it over', () => {
    const r = readings({ pr: pr({ head: 'changeset-release/main' }) });
    const out = merge(r, { pr: 42, sha: HEAD, ...CLOCK, viaReleaseApprove: true });
    expect(out.outcome).toBe('decided');
  });

  it('refuses unaskable when the host did not answer', () => {
    expect(refusalOf(readings({ pr: 'unaskable' }))).toBe('unaskable');
  });

  it('refuses unaskable when the host names no head branch, never passing the release-pr check', () => {
    expect(refusalOf(readings({ pr: pr({ head: '' }) }))).toBe('unaskable');
    const out = merge(readings({ pr: pr({ head: '' }) }), { pr: 42, sha: HEAD, ...CLOCK, viaReleaseApprove: true });
    expect(out.outcome === 'refused' ? out.reason : out.outcome).toBe('unaskable');
  });

  it('refuses unaskable when the host names no head', () => {
    expect(refusalOf(readings({ pr: pr({ headSha: undefined }) }))).toBe('unaskable');
    expect(refusalOf(readings({ pr: pr({ headSha: '' }) }))).toBe('unaskable');
  });

  it('refuses pr-not-open for an unknown, merged or closed PR', () => {
    expect(refusalOf(readings({ pr: null }))).toBe('pr-not-open');
    expect(refusalOf(readings({ pr: pr({ state: 'MERGED' }) }))).toBe('pr-not-open');
    expect(refusalOf(readings({ pr: pr({ state: 'CLOSED' }) }))).toBe('pr-not-open');
  });

  it('refuses a draft', () => {
    expect(refusalOf(readings({ pr: pr({ draft: true }) }))).toBe('draft');
  });

  it.each(['pending', 'failing', 'none', 'unknown'] as const)('refuses checks %s', (checks) => {
    expect(refusalOf(readings({ pr: pr({ checks }) }))).toBe('checks-not-green');
  });

  it('refuses green checks that name no commit or another commit', () => {
    expect(refusalOf(readings({ pr: pr({ checksSha: undefined }) }))).toBe('checks-unbound');
    expect(refusalOf(readings({ pr: pr({ checksSha: OTHER }) }))).toBe('checks-unbound');
  });

  describe('the named merge checks', () => {
    const run = (name: string, status: string, conclusion = '') => ({ name, status, conclusion });
    const named = (r: MergeReadings) => merge(r, { pr: 42, sha: HEAD, ...CLOCK, mergeChecks: ['validate'] });

    it('refuses a green rollup with no run of a named check on the head, as pending', () => {
      // PR #3365, 2026-11-10: a re-run removed `validate` from the check list and every other run read success.
      const out = named(readings({ pr: pr({ checkRuns: [run('build', 'COMPLETED', 'SUCCESS')] }) }));
      expect(out).toMatchObject({ outcome: 'refused', reason: 'checks-not-green' });
      expect(JSON.stringify(out)).toContain(`the check 'validate' of PR #42 reads 'pending' at ${HEAD.slice(0, 12)}: no run`);
    });

    it('refuses a named check that is still running, and one that completed without success', () => {
      expect(named(readings({ pr: pr({ checkRuns: [run('validate', 'IN_PROGRESS')] }) }))).toMatchObject({ reason: 'checks-not-green' });
      const skipped = named(readings({ pr: pr({ checkRuns: [run('validate', 'COMPLETED', 'SKIPPED')] }) }));
      expect(JSON.stringify(skipped)).toContain(`reads 'failing'`);
    });

    it('refuses a named check where the host reported no rollup items at all', () => {
      expect(named(readings())).toMatchObject({ outcome: 'refused', reason: 'checks-not-green' });
    });

    it('merges where every named check completed with success on the head', () => {
      expect(named(readings({ pr: pr({ checkRuns: [run('validate', 'COMPLETED', 'SUCCESS')] }) })).outcome).not.toBe('refused');
    });

    it('requires no named check where none is declared', () => {
      expect(refusalOf(readings({ pr: pr({ checkRuns: [] }) }))).not.toBe('checks-not-green');
    });
  });

  it('refuses while the default branch is red', () => {
    expect(refusalOf(readings({ defaultBranch: reading('red') }))).toBe('default-branch-red');
  });

  it.each(['pending', 'unknown'] as const)('refuses default-branch-red while a re-run of the red tip reads %s, for every caller', (head) => {
    // A re-run puts the red commit's runs back to queued; the settled part still names it red.
    const rerun: DefaultBranchReading = { ...reading('red'), head, headSince: '2026-10-09T22:00:00Z' };
    expect(refusalOf(readings({ defaultBranch: rerun, defaultBranchTip: OTHER }))).toBe('default-branch-red');
    expect(refusalOf(readings({ caller: 'fleetd', defaultBranch: rerun, defaultBranchTip: OTHER }))).toBe('default-branch-red');
  });

  it('names the branch and its settled sha when the default branch is red', () => {
    const out = merge(readings({ defaultBranch: reading('red') }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).toBe('refused');
    expect(JSON.stringify(out)).toContain(`main is red on ${OTHER.slice(0, 12)}`);
  });

  it('refuses a red reading older than Checks wait as stale', () => {
    const late = { now: Date.parse('2026-10-10T01:00:01Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
    const out = merge(readings({ defaultBranch: reading('red') }), { pr: 42, sha: HEAD, ...late });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-stale');
  });

  it('refuses a green reading older than Checks wait, and names its age', () => {
    const days = { now: Date.parse('2026-10-13T00:00:00Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
    const out = merge(readings({ defaultBranch: reading('green') }), { pr: 42, sha: HEAD, ...days });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-stale');
    expect(out.outcome === 'refused' && out.detail).toContain('the reading of main is 259200 s old; Checks wait is 3600 s.');
  });

  it('merges on a green reading exactly at the Checks wait bound', () => {
    const edge = { now: Date.parse('2026-10-10T01:00:00Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
    const out = merge(readings({ defaultBranch: reading('green') }), { pr: 42, sha: HEAD, ...edge });
    expect(out.outcome).not.toBe('refused');
  });

  it('refuses a reading whose askedAt does not parse, and quotes it', () => {
    const out = merge(readings({ defaultBranch: { ...reading('green'), askedAt: 'soon' } }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-stale');
    expect(out.outcome === 'refused' && out.detail).toContain("has an askedAt that does not parse ('soon')");
  });

  it('refuses on a red reading exactly at the Checks wait bound', () => {
    const edge = { now: Date.parse('2026-10-10T01:00:00Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
    const out = merge(readings({ defaultBranch: reading('red') }), { pr: 42, sha: HEAD, ...edge });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-red');
  });

  describe('an unread state home', () => {
    it('refuses state-home-unread for a PR into the default branch and into sprint/x', () => {
      expect(refusalOf(readings({ stateHome: 'unaskable', defaultBranchName: 'main' }))).toBe('state-home-unread');
      expect(refusalOf(readings({ stateHome: 'unaskable', defaultBranchName: 'main', pr: pr({ base: 'sprint/x' }) }))).toBe('state-home-unread');
    });

    it('refuses state-home-unread where the default branch name is unread', () => {
      expect(refusalOf(readings({ stateHome: 'unaskable', pr: pr({ base: 'feature/y' }) }))).toBe('state-home-unread');
    });

    it('names the PR into its base where the base is unread', () => {
      const out = merge(readings({ stateHome: 'unaskable', defaultBranchName: 'main', pr: pr({ base: '' }) }), { pr: 42, sha: HEAD, ...CLOCK });
      expect(out.outcome === 'refused' && out.reason).toBe('state-home-unread');
      expect(out.outcome === 'refused' && out.detail).toContain('PR #42 into its base needs');
    });

    it('names the base branch of the PR in the refusal', () => {
      const out = merge(readings({ stateHome: 'unaskable', defaultBranchName: 'main', pr: pr({ base: 'sprint/x' }) }), { pr: 42, sha: HEAD, ...CLOCK });
      expect(out.outcome === 'refused' && out.detail).toContain('PR #42 into sprint/x needs');
    });

    it('leaves a PR into another base to the other refusals', () => {
      expect(refusalOf(readings({ stateHome: 'unaskable', defaultBranchName: 'main', pr: pr({ base: 'feature/y' }), defaultBranch: null }))).toBe('decided');
    });

    it('answers a found home with no reading as before', () => {
      const out = merge(readings({ stateHome: 'read', defaultBranch: null }), { pr: 42, sha: HEAD, ...CLOCK });
      expect(out.outcome).toBe('decided');
      if (out.outcome === 'refused') return;
      expect(out.detail.defaultBranchRead).toBe(false);
    });
  });

  it('refuses unaskable when the default-branch read failed', () => {
    expect(refusalOf(readings({ defaultBranch: 'unaskable' }))).toBe('unaskable');
  });

  it('merges when the default-branch reading has no settled commit', () => {
    const { settled: _settled, ...unsettled } = reading('red');
    const out = merge(readings({ defaultBranch: unsettled }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
  });

  it('reports a missing default-branch reading instead of treating it as permission', () => {
    const out = merge(readings({ defaultBranch: null }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
    if (out.outcome === 'refused') return;
    expect(out.detail.defaultBranchRead).toBe(false);
  });

  it('names the sha it saw in a refusal', () => {
    const out = merge(readings({ pr: pr({ headSha: OTHER }) }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome === 'refused' && out.detail).toContain(OTHER.slice(0, 12));
  });

  it('refuses an unattended caller before any other reading is asked', () => {
    // 'unaskable' would otherwise win here — the refusal must come first.
    expect(refusalOf(readings({ caller: 'unattended', pr: 'unaskable' }))).toBe('unattended');
  });

  it('accepts a fleetd caller and proceeds past the refusal unattended would hit', () => {
    const out = merge(readings({ caller: 'fleetd' }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
  });

  it('decides for a person, same as an unset caller', () => {
    const out = merge(readings({ caller: 'person' }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
  });

  it('refuses default-branch-unsettled on a pending head past a green settled commit', () => {
    // The head is pending while a DIFFERENT, older commit is the last one that
    // settled green — a naive check reading only `settled.state` would pass.
    const settledOld = { ...reading('green'), headSha: 'c'.repeat(40), head: 'pending' as const };
    expect(refusalOf(readings({ defaultBranch: settledOld, defaultBranchTip: 'c'.repeat(40) }))).toBe('default-branch-unsettled');
  });

  describe('an unknown default-branch head', () => {
    const TIP = 'c'.repeat(40);
    /** A head that reads unknown since `headSince`, past a green commit that settled earlier. */
    const unknownHead = (headSince: string, over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
      ...reading('green'), headSha: TIP, head: 'unknown', headSince, askedAt: '2026-10-10T00:20:00Z', ...over,
    });
    const LONG = '2026-10-09T22:00:00Z';

    it('passes a person\u2019s merge past a head that reads unknown longer than Checks wait', () => {
      expect(refusalOf(readings({ defaultBranch: unknownHead(LONG), defaultBranchTip: TIP }))).toBe('decided');
    });

    it('refuses a person\u2019s merge past a head that reads pending longer than Checks wait', () => {
      // A run that waits in the concurrency group has tested nothing yet.
      expect(refusalOf(readings({ defaultBranch: unknownHead(LONG, { head: 'pending' }), defaultBranchTip: TIP }))).toBe('default-branch-unsettled');
    });

    it('keeps default-branch-unsettled for fleetd on the same reading', () => {
      expect(refusalOf(readings({ caller: 'fleetd', defaultBranch: unknownHead(LONG), defaultBranchTip: TIP }))).toBe('default-branch-unsettled');
    });

    it('keeps default-branch-unsettled at exactly Checks wait of unknown age', () => {
      const since = new Date(CLOCK.now - WAIT_MS).toISOString();
      expect(refusalOf(readings({ defaultBranch: unknownHead(since), defaultBranchTip: TIP }))).toBe('default-branch-unsettled');
    });

    it('keeps default-branch-unsettled when the tip is not the reading\u2019s head', () => {
      expect(refusalOf(readings({ defaultBranch: unknownHead(LONG), defaultBranchTip: 'd'.repeat(40) }))).toBe('default-branch-unsettled');
    });

    it('keeps default-branch-red on a red settled reading whatever the head reads', () => {
      const red = unknownHead(LONG, { settled: { sha: OTHER, state: 'red' } });
      expect(refusalOf(readings({ defaultBranch: red, defaultBranchTip: TIP }))).toBe('default-branch-red');
    });
  });

  describe('a tip past the settled commit by Plot commits only', () => {
    const SETTLED_SHA = 'c'.repeat(40);
    const NEWER = 'd'.repeat(40);
    const behind = (over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
      ...reading('green'), headSha: NEWER, head: 'pending', settled: { sha: SETTLED_SHA, state: 'green' }, ...over,
    });
    const past = (files: readonly string[] | 'unknown', over: Partial<MergeReadings> = {}) =>
      readings({
        defaultBranch: behind(),
        defaultBranchTip: NEWER,
        pathSet: ['docs/plans/'],
        unsettled: { headSha: NEWER, commits: [{ sha: NEWER, files }] },
        ...over,
      });

    it('decides the merge where every commit past the settled one lies in the set', () => {
      expect(refusalOf(past(['docs/plans/p.md']))).toBe('decided');
    });

    it('decides the merge of a disjoint PR onto one code commit, and refuses stack-full and paths-overlap', () => {
      const code = ['packages/a.ts'];
      const clean = { stack: { prPaths: ['packages/z.ts'], mergeTree: [] } };
      expect(refusalOf(past(code, clean))).toBe('decided');
      expect(refusalOf(past(code, { stack: { prPaths: ['packages/a.ts'], mergeTree: [] } }))).toBe('paths-overlap');
      const two = { headSha: NEWER, commits: [{ sha: NEWER, files: code }, { sha: 'e'.repeat(40), files: ['packages/b.ts'] }] };
      expect(refusalOf(past(code, { ...clean, unsettled: two }))).toBe('stack-full');
      expect(refusalOf(past(code, { stack: { prPaths: 'unread', mergeTree: [] } }))).toBe('default-branch-unsettled');
      expect(refusalOf(past(code))).toBe('default-branch-unsettled');
      expect(refusalOf(past(code, { ...clean, pathSet: undefined }))).toBe('default-branch-unsettled');
    });

    it('refuses default-branch-unsettled for one code commit, an unread diff and an absent line', () => {
      expect(refusalOf(past(['docs/plans/p.md', 'packages/a.ts']))).toBe('default-branch-unsettled');
      expect(refusalOf(past('unknown'))).toBe('default-branch-unsettled');
      expect(refusalOf(past(['docs/plans/p.md'], { unsettled: undefined }))).toBe('default-branch-unsettled');
      expect(refusalOf(past(['docs/plans/p.md'], { unsettled: 'unread' }))).toBe('default-branch-unsettled');
    });

    it('refuses where the line ends at another tip than the one read', () => {
      expect(refusalOf(past(['docs/plans/p.md'], { defaultBranchTip: NEWER, unsettled: { headSha: 'e'.repeat(40), commits: [{ sha: 'e'.repeat(40), files: ['docs/plans/p.md'] }] } }))).toBe('default-branch-unsettled');
    });

    it('keeps the strict requirement for a repair-admitted merge on a red reading', () => {
      const LAST_GREEN = 'e'.repeat(40);
      const repair: RepairMergeReading = {
        record: {
          v: 1, branch: 'main', state: 'idle', lastGreenSha: LAST_GREEN, firstRedSha: 'f'.repeat(40),
          redSince: '2026-10-10T00:00:00Z', candidates: [], rerun: 'none', preRevertRerun: 'none',
          repairPr: 42, at: '2026-10-10T00:00:00Z',
        },
        episode: 'open',
        redRuns: 'red',
      };
      const onBranch = { pr: pr({ head: `bug/main-repair-${LAST_GREEN.slice(0, 12)}` }) };
      const red = (headSha: string) => behind({ headSha, settled: { sha: SETTLED_SHA, state: 'red' } });
      const strict = merge(readings({ ...onBranch, defaultBranch: red(SETTLED_SHA), defaultBranchTip: SETTLED_SHA, repair }), { pr: 42, sha: HEAD, ...CLOCK });
      expect(strict.outcome === 'refused' ? strict.reason : strict.outcome).toBe('decided');
      expect(refusalOf(past(['docs/plans/p.md'], { ...onBranch, defaultBranch: red(NEWER), repair }))).toBe('default-branch-unsettled');
      const stack = { prPaths: ['packages/z.ts'], mergeTree: [] };
      expect(refusalOf(past(['packages/a.ts'], { ...onBranch, defaultBranch: red(NEWER), repair, stack }))).toBe('default-branch-unsettled');
    });
  });

  it('refuses default-branch-unsettled when the tip moved past the reading', () => {
    // The reading still names the pre-merge head; a naive check comparing the
    // reading with itself would pass.
    expect(refusalOf(readings({ defaultBranchTip: 'c'.repeat(40) }))).toBe('default-branch-unsettled');
  });

  it('refuses unaskable when the default-branch tip read fails, never a pass and never default-branch-unsettled', () => {
    expect(refusalOf(readings({ defaultBranchTip: 'unaskable' }))).toBe('unaskable');
  });

  it('refuses default-branch-unread when requireReading is set and no reading exists', () => {
    const out = merge(readings({ defaultBranch: null }), { pr: 42, sha: HEAD, ...CLOCK, requireReading: true });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-unread');
  });

  it('merges on a missing reading when requireReading is not set', () => {
    const out = merge(readings({ defaultBranch: null }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).not.toBe('refused');
  });

  it.each(['absent', 'failure', 'pending'])('refuses review-not-passed for review state %s', (state) => {
    expect(refusalOf(readings({ review: review({ state }) }))).toBe('review-not-passed');
  });

  it('refuses review-not-passed when plot/review success names a different sha than the pinned head', () => {
    expect(refusalOf(readings({ review: review({ sha: OTHER }) }))).toBe('review-not-passed');
  });

  it('refuses review-foreign-writer where a foreign status is newer than the Review app\'s success', () => {
    const statuses = [
      { state: 'success', description: '', time: 't2', writer: 'jwloka' },
      { state: 'success', description: '', time: 't1', writer: 'plot-review[bot]' },
    ];
    expect(refusalOf(readings({ review: review({ statuses }), reviewWriter: 'plot-review[bot]' }))).toBe('review-foreign-writer');
  });

  it('refuses review-foreign-writer where the only success is a foreign one', () => {
    const statuses = [{ state: 'success', description: '', time: 't', writer: 'jwloka' }];
    expect(refusalOf(readings({ review: review({ statuses }), reviewWriter: 'plot-review[bot]' }))).toBe('review-foreign-writer');
  });

  it('refuses review-writer-unread where the Review app\'s login could not be resolved', () => {
    expect(refusalOf(readings({ reviewWriter: 'unaskable' }))).toBe('review-writer-unread');
  });

  it('passes a success the Review app wrote', () => {
    const statuses = [{ state: 'success', description: '', time: 't', writer: 'plot-review[bot]' }];
    expect(refusalOf(readings({ review: review({ statuses }), reviewWriter: 'plot-review[bot]' }))).toBe('decided');
  });

  it('refuses review-not-passed when the review read fails', () => {
    expect(refusalOf(readings({ review: 'unaskable' }))).toBe('review-not-passed');
  });

  it('refuses review-not-passed on a green checks rollup with plot/review absent, never reading the rollup instead', () => {
    // Checks are green (the fixture default); only the review state is absent.
    expect(refusalOf(readings({ review: review({ state: 'absent' }) }))).toBe('review-not-passed');
  });
});

describe('mergeAt — the workflow wired to its ports', () => {
  const HEAD2 = 'a'.repeat(40);
  const NOW = Date.parse('2026-10-11T12:00:00Z');
  const WAIT_MS2 = 3_600_000;

  const settled = (state: 'red' | 'green', askedAt: string): DefaultBranchReading => ({
    v: 1, branch: 'main', headSha: 'c'.repeat(40), head: state,
    settled: { sha: 'c'.repeat(40), state }, failingRuns: [],
    headSince: askedAt, askedAt, at: askedAt,
  });
  const red = (askedAt: string): DefaultBranchReading => settled('red', askedAt);

  type Read = { ok: true; value: DefaultBranchReading | null } | { ok: false; why: 'failed' };

  const prFixture = (over: Partial<Pr> = {}): Pr => ({
    number: 7, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
    draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [],
    url: '', author: '', headSha: HEAD2, checksSha: HEAD2, ...over,
  });

  /** Ports that answer as given and record every script call. */
  const ports = (lookup: Pr | 'unaskable', answer: 'answered' | 'failed' = 'answered', read: Read = { ok: true, value: null }, backend = 'github') => {
    const calls: string[][] = [];
    const p = {
      host: {
        backend: async () => ({ ok: true, value: backend }),
        prState: async () => (lookup === 'unaskable'
          ? { ok: false, why: 'unaskable' as const }
          : { ok: true, value: lookup }),
        prReview: async () => ({ ok: true, value: { sha: lookup === 'unaskable' ? '' : (lookup?.headSha ?? ''), state: 'success', description: '', time: '', bypass: false } }),
        reviewWriter: async () => ({ ok: true, value: '' }),
        prConversation: async () => ({ ok: true, value: { prAuthor: 'author', rows: [] } }),
      },
      scripts: {
        hostSaid: async (args: string[]) => {
          calls.push(args);
          return { answer, said: answer === 'answered' ? '' : 'GraphQL: head moved' };
        },
      },
      defaultBranch: { read: async () => read },
      refs: {
        remoteSha: async () => ({ ok: true, value: read.ok && read.value !== null ? { sha: read.value.headSha } : 'unknown' }),
        defaultBranch: async () => ({ ok: true, value: 'main' }),
      },
      checksWaitMs: WAIT_MS2,
      now: () => NOW,
      caller: 'person',
      prHold: NO_PR_HOLD,
    } as unknown as MergePorts;
    return { p, calls };
  };

  it('refuses state-home-unread over an unread home and reads no store and no review', async () => {
    const throwing = { read: async () => { throw new Error('store read'); } };
    const asked: string[] = [];
    for (const base of ['main', 'sprint/x']) {
      const unread = ports(prFixture({ base }));
      unread.p.stateHome = 'unaskable';
      unread.p.defaultBranch = throwing as never;
      unread.p.repair = throwing as never;
      unread.p.baseBranch = () => throwing as never;
      unread.p.baseRepair = () => throwing as never;
      unread.p.host.prReview = async () => { asked.push('prReview'); throw new Error('review'); };
      expect(await mergeAt(unread.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'state-home-unread' });
      expect(unread.calls).toEqual([]);
    }
    expect(asked).toEqual([]);
  });

  describe('the person hold', () => {
    const store = (read: unknown, asked: number[] = []) =>
      ({ read: async (n: number) => { asked.push(n); return read; }, write: async () => ({ ok: true, value: undefined }) }) as unknown as MergePorts['prHold'];
    const hold = (n = 7) => ({
      ok: true,
      value: { kind: 'record', record: { v: 1, pr: n, act: 'hold', at: '2026-12-06T21:53:00Z', by: 'jwloka', reason: 'waits on the demo' } },
    });

    it('refuses person-hold for caller person, names by, since and reason, and makes no pr-merge call', async () => {
      const held = ports(prFixture());
      const asked: number[] = [];
      held.p.prHold = store(hold(), asked);
      const review: string[] = [];
      held.p.host.prReview = async () => { review.push('prReview'); throw new Error('review'); };
      const out = await mergeAt(held.p, 7, HEAD2);
      expect(out).toMatchObject({ merged: false, reason: 'person-hold' });
      if (out.merged) return;
      expect(out.detail).toContain('jwloka');
      expect(out.detail).toContain('2026-12-06T21:53:00Z');
      expect(out.detail).toContain('waits on the demo');
      expect(out.detail).toContain('nothing was merged');
      expect(asked).toEqual([7]);
      expect(review).toEqual([]);
      expect(held.calls.filter((c) => c[0] === 'pr-merge')).toEqual([]);
    });

    it('names no reason given for a hold whose reason is empty', async () => {
      const held = ports(prFixture());
      const bare = hold();
      held.p.prHold = store({ ...bare, value: { ...bare.value, record: { ...bare.value.record, reason: '' } } });
      const out = await mergeAt(held.p, 7, HEAD2);
      expect(out).toMatchObject({ merged: false, reason: 'person-hold' });
      if (out.merged) return;
      expect(out.detail).toContain('no reason given');
    });

    it('refuses a held PR into a sprint/* base as well', async () => {
      const held = ports(prFixture({ base: 'sprint/x' }));
      held.p.prHold = store(hold());
      expect(await mergeAt(held.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'person-hold' });
      expect(held.calls.filter((c) => c[0] === 'pr-merge')).toEqual([]);
    });

    it('refuses an unattended caller as unattended, which wins over the hold, and makes no pr-merge call', async () => {
      const held = ports(prFixture());
      held.p.prHold = store(hold());
      held.p.caller = 'unattended';
      expect(await mergeAt(held.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'unattended' });
      expect(held.calls.filter((c) => c[0] === 'pr-merge')).toEqual([]);
    });

    it('refuses pr-hold-unreadable for a file that does not decode and for a failed read', async () => {
      const bad = ports(prFixture());
      bad.p.prHold = store({ ok: true, value: { kind: 'unreadable' } });
      expect(await mergeAt(bad.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'pr-hold-unreadable' });
      const failedRead = ports(prFixture());
      failedRead.p.prHold = store({ ok: false, why: 'failed' });
      expect(await mergeAt(failedRead.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'pr-hold-unreadable' });
      expect([...bad.calls, ...failedRead.calls].filter((c) => c[0] === 'pr-merge')).toEqual([]);
    });

    it('merges where the file is missing or holds a lift', async () => {
      const missing = ports(prFixture());
      missing.p.prHold = store({ ok: true, value: { kind: 'absent' } });
      expect(await mergeAt(missing.p, 7, HEAD2)).toMatchObject({ merged: true });
      const lifted = ports(prFixture());
      const lift = hold();
      lifted.p.prHold = store({ ...lift, value: { ...lift.value, record: { ...lift.value.record, act: 'lift', reason: '' } } });
      expect(await mergeAt(lifted.p, 7, HEAD2)).toMatchObject({ merged: true });
    });

    it('refuses a held draft as draft, and a held PR before its checks', () => {
      const prHold = hold().value as MergeReadings['prHold'];
      expect(refusalOf(readings({ prHold, pr: pr({ draft: true }) }))).toBe('draft');
      expect(refusalOf(readings({ prHold, pr: pr({ checks: 'failing' }) }))).toBe('person-hold');
    });
  });

  it('merges a PR into another base over an unread home, reading no store', async () => {
    const throwing = { read: async () => { throw new Error('store read'); } };
    const other = ports(prFixture({ base: 'feature/y' }));
    other.p.stateHome = 'unaskable';
    other.p.defaultBranch = throwing as never;
    other.p.baseBranch = () => throwing as never;
    expect(await mergeAt(other.p, 7, HEAD2)).toMatchObject({ merged: true, defaultBranchRead: false });
  });

  it('reads the diff only for a PR from the state branch to the default branch', async () => {
    const target = { kind: 'state', pushRef: 'refs/heads/plot/state', trackRef: 'origin/plot/state', defaultRef: 'origin/main', isBranch: true } as unknown as import('../src/rules/write-target.ts').StateWriteTarget;
    const diffs: string[] = [];
    const gate = (files: readonly string[] | 'unknown') => ({
      target, pathSet: ['docs/plans/'], defaultBranch: 'main',
      diff: async (sha: string) => { diffs.push(sha); return files; },
    });
    const sync = ports(prFixture({ head: 'plot/state' }));
    sync.p.stateSync = gate(['packages/x.ts']);
    expect(await mergeAt(sync.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'sync-path-outside-set' });
    expect(sync.calls).toEqual([]);
    expect(diffs).toEqual([HEAD2]);
    const other = ports(prFixture());
    other.p.stateSync = gate(['packages/x.ts']);
    expect(await mergeAt(other.p, 7, HEAD2)).toMatchObject({ merged: true });
    expect(diffs).toEqual([HEAD2]);
  });

  it('refuses a PR from the state branch while the default branch is unread, and merges any other PR', async () => {
    const target = { kind: 'state', pushRef: 'refs/heads/plot/state', trackRef: 'origin/plot/state', defaultRef: 'origin/', isBranch: true } as unknown as import('../src/rules/write-target.ts').StateWriteTarget;
    const unread = { unread: 'default-branch', target, defaultBranch: 'unknown' } as const;
    const sync = ports(prFixture({ head: 'plot/state' }));
    sync.p.stateSync = unread;
    expect(await mergeAt(sync.p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'sync-gate-unread' });
    expect(sync.calls).toEqual([]);
    const other = ports(prFixture());
    other.p.stateSync = unread;
    expect(await mergeAt(other.p, 7, HEAD2)).toMatchObject({ merged: true });
  });

  it('asks the host only for the PR when the tip differs from the settled SHA', async () => {
    const fresh = new Date(NOW - 60_000).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: settled('green', fresh) });
    const asked: string[] = [];
    const host = p.host as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    for (const name of ['prState', 'prReview', 'reviewWriter', 'backend']) {
      const real = host[name]!;
      host[name] = async (...a) => { asked.push(name); return real(...a); };
    }
    (p.refs as unknown as { remoteSha: () => Promise<unknown> }).remoteSha = async () => ({ ok: true, value: { sha: 'd'.repeat(40) } });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
    expect(asked).toEqual(['prState']);
    expect(calls).toEqual([]);
  });

  describe('a tip past the settled commit by Plot commits only', () => {
    const TIP2 = 'd'.repeat(40);
    const fresh = () => new Date(NOW - 60_000).toISOString();
    const commit = (sha: string) => ({ sha, tree: '', parents: [], subject: '' });
    type Over = {
      line?: 'fail' | readonly string[];
      files?: Record<string, readonly string[] | 'fail'>;
      prPaths?: readonly string[] | 'fail';
      mergeTree?: readonly string[] | 'fail';
    };
    const wired = (over: Over) => {
      const reading = { ...settled('green', fresh()), headSha: TIP2, head: 'pending' as const };
      const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: reading });
      const refs = p.refs as unknown as Record<string, unknown>;
      refs.remoteSha = async () => ({ ok: true, value: { sha: TIP2 } });
      refs.firstParentCommits = async () => (over.line === 'fail'
        ? { ok: false, why: 'failed' }
        : { ok: true, value: (over.line ?? [TIP2]).map(commit) });
      refs.commitFiles = async (sha: string) => {
        const f = over.files?.[sha] ?? ['docs/plans/p.md'];
        return f === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: f };
      };
      const gitAsked: string[] = [];
      refs.headChanges = async (sha: string) => {
        gitAsked.push(`headChanges ${sha}`);
        const paths = over.prPaths ?? ['packages/board/src/z.ts'];
        return paths === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: paths.map((path) => ({ path, status: 'modified', hunks: [] })) };
      };
      refs.conflictPaths = async (base: string, branch: string) => {
        gitAsked.push(`conflictPaths ${base} ${branch}`);
        const paths = over.mergeTree ?? [];
        return paths === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: paths };
      };
      p.plotPaths = ['docs/plans/', '.plot/briefs/', 'skills/plot/scripts/board/board-server.mjs'];
      const asked: string[] = [];
      const host = p.host as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
      const real = host.prReview!;
      host.prReview = async (...a) => { asked.push('prReview'); return real(...a); };
      return { p, calls, asked, gitAsked };
    };

    it('merges onto a tip whose only unsettled commits are a bundle commit and a bookkeeping commit', async () => {
      const B = 'e'.repeat(40);
      const { p } = wired({
        line: [TIP2, B],
        files: { [TIP2]: ['skills/plot/scripts/board/board-server.mjs'], [B]: ['docs/plans/p.md', '.plot/briefs/p.md'] },
      });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true });
    });

    const sixLine = [TIP2, ...['1', '2', '3', '4', '5'].map((c) => c.repeat(40))];

    it('merges onto a tip past a line of six bookkeeping commits', async () => {
      const { p } = wired({ line: sixLine });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true });
    });

    it('refuses stack-full past a line of six with one code commit, with no prReview call', async () => {
      const { p, asked, gitAsked } = wired({ line: sixLine, files: { [sixLine[5]!]: ['docs/plans/p.md', 'packages/a.ts'] } });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'stack-full' });
      expect(asked).toEqual([]);
      expect(gitAsked).toEqual([]);
    });

    it('merges a disjoint PR onto one code commit, reading its paths and the merge-tree once each', async () => {
      const { p, gitAsked } = wired({ files: { [TIP2]: ['docs/plans/p.md', 'packages/a.ts'] } });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true });
      expect(gitAsked).toEqual([`headChanges ${HEAD2}`, `conflictPaths ${TIP2} ${HEAD2}`]);
    });

    it('refuses stack-full for two code commits, with no prReview call and no PR read', async () => {
      const B = 'e'.repeat(40);
      const { p, asked, gitAsked } = wired({ line: [TIP2, B], files: { [TIP2]: ['packages/a.ts'], [B]: ['packages/b.ts'] } });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'stack-full' });
      expect(asked).toEqual([]);
      expect(gitAsked).toEqual([]);
    });

    it('refuses paths-overlap naming the shared path and the commit, with no prReview call', async () => {
      const { p, asked } = wired({ files: { [TIP2]: ['packages/a.ts'] }, prPaths: ['packages/a.ts', 'packages/z.ts'] });
      const out = await mergeAt(p, 7, HEAD2);
      expect(out).toMatchObject({ merged: false, reason: 'paths-overlap' });
      expect(!out.merged && out.detail).toContain('packages/a.ts');
      expect(!out.merged && out.detail).toContain(TIP2.slice(0, 7));
      expect(asked).toEqual([]);
    });

    it('refuses paths-overlap for a merge-tree that is not clean', async () => {
      const { p } = wired({ files: { [TIP2]: ['packages/a.ts'] }, mergeTree: ['packages/y.ts'] });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'paths-overlap' });
    });

    it('refuses default-branch-unsettled where the PR paths or the merge-tree are unread', async () => {
      for (const over of [{ prPaths: 'fail' as const }, { mergeTree: 'fail' as const }]) {
        const { p, asked } = wired({ files: { [TIP2]: ['packages/a.ts'] }, ...over });
        expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
        expect(asked).toEqual([]);
      }
    });

    // [question-plot-ask]: fleetd's arm and `plot-ask.mjs merge` answer one stack with one reason.
    it('answers as fleetd’s merge arm does for an admitted, a full and an overlapping stack', async () => {
      const B = 'e'.repeat(40);
      const cases: { over: Over; arm: string; at: string }[] = [
        { over: { files: { [TIP2]: ['packages/a.ts'] } }, arm: 'merge', at: 'merged' },
        { over: { line: [TIP2, B], files: { [TIP2]: ['packages/a.ts'], [B]: ['packages/b.ts'] } }, arm: 'stack-full', at: 'stack-full' },
        { over: { files: { [TIP2]: ['packages/a.ts'] }, prPaths: ['packages/a.ts'] }, arm: 'paths-overlap', at: 'paths-overlap' },
      ];
      for (const { over, arm, at } of cases) {
        const { p } = wired(over);
        const reading = (await p.defaultBranch.read()) as { ok: true; value: DefaultBranchReading };
        const settledSha = reading.value.settled!.sha;
        const unsettled = await readUnsettled(p.refs, settledSha, TIP2);
        const stack = await readStack(p.refs, TIP2, HEAD2);
        const row = {
          number: 7, head: 'feature/x', base: 'main', state: 'OPEN', draft: false, checks: 'green', review: '', url: '',
          headSha: HEAD2, checksSha: HEAD2, ciChecks: 'green', plotReview: 'success', plotReviewSha: HEAD2,
          plotReviewJudged: 'success', plotReviewCheckedSha: HEAD2,
        };
        const step = mergeArm({
          row, newestMerged: null, defaultBranch: reading.value, defaultBranchName: 'main', unsettled, stack,
          pathSet: p.plotPaths, backend: 'bitbucket', config: { checksWaitMs: WAIT_MS2 }, now: NOW,
        } as unknown as SlicePrNextReadings);
        const out = await mergeAt(p, 7, HEAD2);
        expect(step.step === 'merge' ? 'merge' : step.step === 'hold' ? step.reason : step.step).toBe(arm);
        expect(out.merged ? 'merged' : out.reason).toBe(at);
      }
    });

    it('refuses on a failed line read and a failed diff read', async () => {
      for (const over of [
        { line: 'fail' as const },
        { files: { [TIP2]: 'fail' as const } },
      ]) {
        const { p, asked } = wired(over);
        expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
        expect(asked).toEqual([]);
      }
    });

    it('refuses when the adapter supplies no path set', async () => {
      const { p } = wired({});
      p.plotPaths = undefined;
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
    });
  });

  it('refuses review-writer-unread when the Review app writer cannot be resolved', async () => {
    const { p, calls } = ports(prFixture());
    (p.host as unknown as { reviewWriter: () => Promise<unknown> }).reviewWriter = async () => ({ ok: false, why: 'unaskable' });
    const out = await mergeAt(p, 7, HEAD2);
    expect(out).toMatchObject({ merged: false, reason: 'review-writer-unread' });
    expect(calls).toEqual([]);
  });

  it('passes the head the caller read to the host as --match-head', async () => {
    const { p, calls } = ports(prFixture());
    const out = await mergeAt(p, 7, HEAD2);
    expect(out).toMatchObject({ merged: true, pr: 7, sha: HEAD2, defaultBranchRead: false, unpinned: false });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
  });

  it('names the head branch prState read on a landed merge', async () => {
    const { p } = ports(prFixture());
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, branch: prFixture().head });
  });

  it('refuses an unattended caller, asking the host nothing', async () => {
    const { p, calls } = ports(prFixture());
    p.caller = 'unattended';
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'unattended' });
    expect(calls).toEqual([]);
  });

  it('passes the declared merge checks to the decision', async () => {
    const { p, calls } = ports(prFixture({ checkRuns: [{ name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' }] }));
    p.mergeChecks = ['validate'];
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'checks-not-green' });
    expect(calls).toEqual([]);
  });

  it('accepts a fleetd caller and proceeds past the refusal unattended would hit', async () => {
    const { p } = ports(prFixture());
    p.caller = 'fleetd';
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, pr: 7, sha: HEAD2 });
  });

  it('asks the host for checks, which Bitbucket reads only when asked', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: null }, 'bitbucket');
    const asked: unknown[] = [];
    (p.host as { prState: unknown }).prState = async (_ref: number, opts?: { withChecks?: boolean }) => {
      asked.push(opts);
      return { ok: true, value: prFixture({ checks: opts?.withChecks === true ? 'green' : 'unknown' }) };
    };
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, pr: 7, sha: HEAD2 });
    expect(asked).toEqual([{ withChecks: true }]);
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
  });

  it('pins on bitbucket too, via a head re-read', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: null }, 'bitbucket');
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, pr: 7, sha: HEAD2, unpinned: false });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
  });

  it('keeps the pin where the backend does not answer', async () => {
    const { p, calls } = ports(prFixture());
    p.host.backend = async () => ({ ok: false, why: 'failed' });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
  });

  describe('a PR the host reads as conflicting', () => {
    it('refuses conflicting and makes no pr-merge call and no conversation read', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting' }));
      let conversations = 0;
      (p.host as { prConversation: unknown }).prConversation = async () => {
        conversations += 1;
        return { ok: true, value: { prAuthor: 'author', rows: [] } };
      };
      const out = await mergeAt(p, 7, HEAD2);
      expect(out).toMatchObject({ merged: false, reason: 'conflicting' });
      expect(out.merged === false && out.detail).toContain('#7');
      expect(calls).toEqual([]);
      expect(conversations).toBe(0);
    });

    it('refuses conflicting for a fleetd caller too', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting' }));
      p.caller = 'fleetd';
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'conflicting' });
      expect(calls).toEqual([]);
    });

    it('still merges a PR whose mergeability reads unknown', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'unknown' }));
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, pr: 7, sha: HEAD2 });
      expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
    });

    // draft comes first: marking the PR ready is the person's next step either
    // way, and the existing draft refusal keeps its name.
    it('refuses draft for a PR that is both draft and conflicting', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting', draft: true }));
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'draft' });
      expect(calls).toEqual([]);
    });

    it('refuses head-moved for a conflicting PR whose head moved', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting', headSha: 'b'.repeat(40), checksSha: 'b'.repeat(40) }));
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'head-moved' });
      expect(calls).toEqual([]);
    });

    it('refuses pr-not-open for a closed PR that reads conflicting', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting', state: 'CLOSED' }));
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'pr-not-open' });
      expect(calls).toEqual([]);
    });

    it('refuses conflicting before checks-not-green', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting', checks: 'failing' }));
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'conflicting' });
      expect(calls).toEqual([]);
    });

    it('refuses conflicting before review-not-passed', async () => {
      const { p, calls } = ports(prFixture({ mergeable: 'conflicting' }));
      p.host.prReview = async () => ({ ok: true, value: { sha: HEAD2, state: 'failure', description: '', time: '', bypass: false } });
      expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'conflicting' });
      expect(calls).toEqual([]);
    });
  });

  it('calls no script when the domain refuses', async () => {
    const { p, calls } = ports(prFixture({ headSha: 'b'.repeat(40) }));
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'head-moved' });
    expect(calls).toEqual([]);
  });

  it('merges on a Bitbucket-short 12-character head matching the caller’s full sha', async () => {
    const { p, calls } = ports(prFixture({ headSha: HEAD2.slice(0, 12), checksSha: HEAD2.slice(0, 12) }), 'answered', { ok: true, value: null }, 'bitbucket');
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, pr: 7, sha: HEAD2 });
    // The pin is the host's own form of the head, so the host's re-read compares like with like.
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2.slice(0, 12)]]);
  });

  it('pins a 12-character caller sha to the host’s 40-character head on Bitbucket', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: null }, 'bitbucket');
    expect(await mergeAt(p, 7, HEAD2.slice(0, 12))).toMatchObject({ merged: true, pr: 7 });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD2]]);
  });

  it('refuses a 12-character caller sha on GitHub, whose head is always full-length', async () => {
    const { p, calls } = ports(prFixture());
    expect(await mergeAt(p, 7, HEAD2.slice(0, 12))).toMatchObject({ merged: false, reason: 'head-moved' });
    expect(calls).toEqual([]);
  });

  it('refuses unaskable when the host lookup fails', async () => {
    const { p, calls } = ports('unaskable');
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(calls).toEqual([]);
  });

  it('reports host-refused with the host’s words and never retries without the pin', async () => {
    const { p, calls } = ports(prFixture(), 'failed');
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({
      merged: false, reason: 'host-refused', detail: 'GraphQL: head moved',
    });
    expect(calls).toHaveLength(1);
  });

  it('refuses unaskable when the default-branch read fails, and merges nothing', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: false, why: 'failed' });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(calls).toEqual([]);
  });

  it('merges when no default-branch reading exists', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: null });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, defaultBranchRead: false });
    expect(calls).toHaveLength(1);
  });

  it('refuses on a red reading within Checks wait', async () => {
    const fresh = new Date(NOW - WAIT_MS2 + 60_000).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: red(fresh) });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-red' });
    expect(calls).toEqual([]);
  });

  it('refuses a red reading older than Checks wait as stale, and merges nothing', async () => {
    const old = new Date(NOW - WAIT_MS2 - 60_000).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: red(old) });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-stale' });
    expect(calls).toEqual([]);
  });

  it('refuses a days-old green reading as stale, and merges nothing', async () => {
    const old = new Date(NOW - 3 * 24 * WAIT_MS2).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: settled('green', old) });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-stale' });
    expect(calls).toEqual([]);
  });

  it('merges on a green reading within Checks wait', async () => {
    const fresh = new Date(NOW - WAIT_MS2 + 60_000).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: settled('green', fresh) });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: true, defaultBranchRead: true });
    expect(calls).toHaveLength(1);
  });

  it('refuses unaskable when the remote tip read fails on a settled reading', async () => {
    const fresh = new Date(NOW - WAIT_MS2 + 60_000).toISOString();
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: settled('green', fresh) });
    (p.refs as { remoteSha: unknown }).remoteSha = async () => ({ ok: false, why: 'failed' });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(calls).toEqual([]);
  });

  it('holds a merge with requireReading when no reading exists', async () => {
    const { p, calls } = ports(prFixture(), 'answered', { ok: true, value: null });
    p.requireReading = true;
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'default-branch-unread' });
    expect(calls).toEqual([]);
  });

  it('refuses review-not-passed when the host cannot answer whether the review passed', async () => {
    const { p, calls } = ports(prFixture());
    (p.host as { prReview: unknown }).prReview = async () => ({ ok: false, why: 'failed' });
    expect(await mergeAt(p, 7, HEAD2)).toMatchObject({ merged: false, reason: 'review-not-passed' });
    expect(calls).toEqual([]);
  });
});

describe('merge — the repair PR on a red default branch', () => {
  const LAST_GREEN = 'e'.repeat(40);
  const FIRST_RED = 'f'.repeat(40);
  const REPAIR_BRANCH = `bug/main-repair-${LAST_GREEN.slice(0, 12)}`;
  const record = (over: Partial<RepairRecord> = {}): RepairRecord => ({
    v: 1, branch: 'main', state: 'idle', lastGreenSha: LAST_GREEN, firstRedSha: FIRST_RED,
    redSince: '2026-10-10T00:00:00Z', candidates: [], rerun: 'none', preRevertRerun: 'none',
    repairPr: 42, at: '2026-10-10T00:00:00Z', ...over,
  });
  const repair = (over: Partial<RepairMergeReading> = {}): RepairMergeReading => ({
    record: record(), episode: 'open', redRuns: 'red', ...over,
  });
  const onRed = (over: Partial<MergeReadings> = {}) =>
    readings({ pr: pr({ head: REPAIR_BRANCH }), defaultBranch: reading('red'), repair: repair(), ...over });

  it('admits the PR the record names, pinned to its head, and says so in the detail', () => {
    const out = merge(onRed(), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).toBe('decided');
    if (out.outcome === 'refused') return;
    expect(out.writes).toEqual([{ kind: 'pr-merge', pr: 42, deleteBranch: false, sha: HEAD }]);
    expect(out.detail).toEqual({ pr: 42, sha: HEAD, defaultBranchRead: true, repair: 'repair' });
  });

  it('admits a revert PR the record names on a bug/revert-<pr> branch', () => {
    const out = merge(onRed({ pr: pr({ head: 'bug/revert-2937' }), repair: repair({ record: record({ repairPr: undefined, revertPr: 42, revertedPr: 2937 }) }) }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome === 'decided' && out.detail.repair).toBe('revert');
  });

  it('refuses default-branch-red for a PR the record does not name, and with no record', () => {
    expect(refusalOf(onRed({ repair: repair({ record: record({ repairPr: 7 }) }) }))).toBe('default-branch-red');
    expect(refusalOf(onRed({ repair: repair({ record: null }) }))).toBe('default-branch-red');
    expect(refusalOf(onRed({ repair: undefined }))).toBe('default-branch-red');
  });

  it('refuses repair-branch-mismatch for the named PR on another branch', () => {
    expect(refusalOf(onRed({ pr: pr({ head: 'bug/queue-and-scan-agree-on-a-started-slice' }) }))).toBe('repair-branch-mismatch');
  });

  it('refuses repair-episode-closed and repair-red-unconfirmed', () => {
    expect(refusalOf(onRed({ repair: repair({ episode: 'closed' }) }))).toBe('repair-episode-closed');
    expect(refusalOf(onRed({ repair: repair({ redRuns: 'green' }) }))).toBe('repair-red-unconfirmed');
  });

  it('keeps every earlier refusal for the named PR', () => {
    expect(refusalOf(onRed({ pr: pr({ head: REPAIR_BRANCH, checks: 'failing' }) }))).toBe('checks-not-green');
    expect(refusalOf(onRed({ pr: pr({ head: REPAIR_BRANCH, checksSha: OTHER }) }))).toBe('checks-unbound');
    expect(refusalOf(onRed({ review: review({ state: 'pending' }) }))).toBe('review-not-passed');
    expect(refusalOf(onRed({ pr: pr({ head: REPAIR_BRANCH, headSha: OTHER, checksSha: OTHER }) }))).toBe('head-moved');
    expect(refusalOf(onRed({ caller: 'unattended' }))).toBe('unattended');
  });

  it('refuses default-branch-stale for the named PR on an old red reading', () => {
    const late = { now: Date.parse('2026-10-10T01:00:01Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
    const out = merge(onRed(), { pr: 42, sha: HEAD, ...late });
    expect(out.outcome === 'refused' && out.reason).toBe('default-branch-stale');
  });

  it('refuses default-branch-unsettled for the named PR when the tip moved past the red reading', () => {
    expect(refusalOf(onRed({ defaultBranchTip: 'c'.repeat(40) }))).toBe('default-branch-unsettled');
  });
});

describe('mergeAt — the repair PR on a red default branch', () => {
  const NOW = Date.parse('2026-10-11T12:00:00Z');
  const WAIT = 3_600_000;
  const LAST_GREEN = 'e'.repeat(40);
  const FIRST_RED = 'f'.repeat(40);
  const BUNDLE = 'c'.repeat(40);
  const REPAIR_BRANCH = `bug/main-repair-${LAST_GREEN.slice(0, 12)}`;
  const at = new Date(NOW - 60_000).toISOString();
  /** A bundle commit settled red on top of the first red SHA. */
  const red: DefaultBranchReading = {
    v: 1, branch: 'main', headSha: BUNDLE, head: 'red', settled: { sha: BUNDLE, state: 'red' },
    failingRuns: [], headSince: at, askedAt: at, at,
  };
  const record = (over: Partial<RepairRecord> = {}): RepairRecord => ({
    v: 1, branch: 'main', state: 'repairing', lastGreenSha: LAST_GREEN, firstRedSha: FIRST_RED,
    redSince: at, candidates: [], rerun: 'asked', preRevertRerun: 'none', repairPr: 7, at, ...over,
  });
  const runs = (conclusion: string) => [{ sha: BUNDLE, status: 'completed', conclusion, url: '', workflow: 'CI' }];

  const ports = (over: { record?: RepairRecord | null | 'fail'; line?: readonly string[] | 'fail'; runs?: ReturnType<typeof runs> | 'fail'; build?: boolean; head?: string } = {}) => {
    const calls: string[][] = [];
    const asked: string[] = [];
    const head = 'a'.repeat(40);
    const lookup: Pr = {
      number: 7, repo: '', head: over.head ?? REPAIR_BRANCH, base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
      draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '', headSha: head, checksSha: head,
    };
    const stored = over.record === undefined ? record() : over.record;
    const p = {
      host: {
        backend: async () => ({ ok: true, value: 'github' }),
        prState: async () => ({ ok: true, value: lookup }),
        prReview: async () => ({ ok: true, value: { sha: head, state: 'success', description: '', time: '', bypass: false } }),
        reviewWriter: async () => ({ ok: true, value: '' }),
        prConversation: async () => ({ ok: true, value: { prAuthor: 'author', rows: [] } }),
      },
      scripts: { hostSaid: async (args: string[]) => { calls.push(args); return { answer: 'answered', said: '' }; } },
      defaultBranch: { read: async () => ({ ok: true, value: red }) },
      refs: {
        remoteSha: async () => ({ ok: true, value: { sha: BUNDLE } }),
        defaultBranch: async () => ({ ok: true, value: 'main' }),
        firstParentLine: async (sha: string) => {
          asked.push(`line ${sha}`);
          const line = over.line ?? [BUNDLE, FIRST_RED, LAST_GREEN];
          return line === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: line };
        },
      },
      repair: { read: async () => (stored === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: stored }), write: async () => ({ ok: true, value: undefined }) },
      ...(over.build === false ? {} : {
        build: {
          runsForSha: async (branch: string, sha: string) => {
            asked.push(`runs ${branch} ${sha}`);
            const answer = over.runs ?? runs('failure');
            return answer === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: answer };
          },
        },
      }),
      checks: ['CI'],
      checksWaitMs: WAIT,
      now: () => NOW,
      caller: 'person',
      prHold: NO_PR_HOLD,
    } as unknown as MergePorts;
    return { p, calls, asked, head };
  };

  it('merges the named repair PR after a bundle commit settled red on top of the red SHA', async () => {
    const { p, calls, asked, head } = ports();
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: true, pr: 7, sha: head });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', head]]);
    expect(asked).toEqual([`line ${BUNDLE}`, `runs main ${BUNDLE}`]);
  });

  it('refuses repair-red-unconfirmed when the re-asked red commit reads green, and merges nothing', async () => {
    const { p, calls, head } = ports({ runs: runs('success') });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'repair-red-unconfirmed' });
    expect(calls).toEqual([]);
  });

  it('folds only the declared checks of the red commit', async () => {
    const { p, head } = ports({ runs: [...runs('success'), { sha: BUNDLE, status: 'completed', conclusion: 'failure', url: '', workflow: 'Release' }] });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'repair-red-unconfirmed' });
  });

  it('folds every run where no checks are declared', async () => {
    const { p, head } = ports();
    delete (p as { checks?: unknown }).checks;
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: true });
  });

  it('refuses repair-episode-closed when the first red SHA is not on the settled commit’s first-parent line', async () => {
    const { p, asked, head } = ports({ line: [BUNDLE, LAST_GREEN] });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'repair-episode-closed' });
    expect(asked).toEqual([`line ${BUNDLE}`]);
  });

  it('refuses repair-branch-mismatch for a named PR off the repair branch', async () => {
    const { p, head } = ports({ head: 'bug/queue-and-scan-agree-on-a-started-slice' });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'repair-branch-mismatch' });
  });

  it('refuses default-branch-red for a PR the record does not name, and walks nothing', async () => {
    const { p, asked, head } = ports({ record: record({ repairPr: 8 }) });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'default-branch-red' });
    expect(asked).toEqual([]);
  });

  it('merges the repair PR an exhausted record names', async () => {
    const { p, calls, head } = ports({ record: record({ state: 'exhausted' }) });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: true, pr: 7, sha: head });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', head]]);
  });

  it('refuses default-branch-red for a PR an exhausted record does not name', async () => {
    const { p, asked, head } = ports({ record: record({ state: 'exhausted', repairPr: 8 }) });
    expect(await mergeAt(p, 7, head)).toMatchObject({ merged: false, reason: 'default-branch-red' });
    expect(asked).toEqual([]);
  });

  it('refuses default-branch-red where the record read fails or no record exists', async () => {
    const failed = ports({ record: 'fail' });
    expect(await mergeAt(failed.p, 7, failed.head)).toMatchObject({ merged: false, reason: 'default-branch-red' });
    const none = ports({ record: null });
    expect(await mergeAt(none.p, 7, none.head)).toMatchObject({ merged: false, reason: 'default-branch-red' });
  });

  it('refuses unaskable where the walk, the re-ask, or the CI connector is missing', async () => {
    const walk = ports({ line: 'fail' });
    expect(await mergeAt(walk.p, 7, walk.head)).toMatchObject({ merged: false, reason: 'unaskable' });
    const reask = ports({ runs: 'fail' });
    expect(await mergeAt(reask.p, 7, reask.head)).toMatchObject({ merged: false, reason: 'unaskable' });
    const noBuild = ports({ build: false });
    expect(await mergeAt(noBuild.p, 7, noBuild.head)).toMatchObject({ merged: false, reason: 'unaskable' });
  });
});

describe('merge — the sync PR path gate', () => {
  const SET = ['docs/plans/', 'docs/sprints/'];
  const merged = (sync?: MergeReadings['sync']) => refusalOf(readings(sync ? { sync } : {}));

  it('merges a sync PR whose diff lies inside the set', () => {
    expect(merged({ files: ['docs/plans/2026-11-07-x.md'], set: SET })).toBe('decided');
  });

  it('refuses a sync PR that touches packages/, naming the path, whatever its title says', () => {
    const out = merge(
      readings({ pr: pr({ head: 'plot/state', title: 'plot: sync records' } as Partial<Pr>), sync: { files: ['docs/plans/a.md', 'packages/domain/src/x.ts'], set: SET } }),
      { pr: 42, sha: HEAD, ...CLOCK },
    );
    expect(out).toMatchObject({ outcome: 'refused', reason: 'sync-path-outside-set' });
    if (out.outcome === 'refused') expect(out.detail).toContain('packages/domain/src/x.ts');
  });

  it('refuses a sync PR whose diff could not be read', () => {
    expect(merged({ files: 'unknown', set: SET })).toBe('sync-diff-unread');
  });

  it('changes nothing for a PR with no sync reading', () => {
    expect(merged()).toBe('decided');
  });

  it('refuses a PR that could be a sync PR while the gate is unread', () => {
    const out = merge(readings({ sync: 'unknown' }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out).toMatchObject({ outcome: 'refused', reason: 'sync-gate-unread' });
  });
});

describe('merge — an unanswered human comment', () => {
  const ask = { kind: 'issue' as const, id: 1, login: 'max', type: 'User', time: '2026-11-09T14:32:00Z', body: 'why not CC-0?' };
  const reply = { ...ask, id: 2, login: 'jan', time: '2026-11-09T15:00:00Z', body: 'because MIT' };

  it('refuses an unanswered comment and names it', () => {
    const out = merge(readings({ conversation: { prAuthor: 'jan', rows: [ask] } }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome).toBe('refused');
    if (out.outcome !== 'refused') return;
    expect(out.reason).toBe('human-comment-open');
    expect(out.detail).toContain('max');
    expect(out.detail).toContain('why not CC-0?');
  });

  it('merges once another person replied', () => {
    expect(refusalOf(readings({ conversation: { prAuthor: 'jan', rows: [ask, reply] } }))).toBe('decided');
  });

  it('refuses an unread conversation', () => {
    expect(refusalOf(readings({ conversation: 'unaskable' }))).toBe('human-comment-unread');
  });

  it('names a deleted account, one other and several others', () => {
    const gone = { ...ask, login: '' };
    const detail = (rows: typeof ask[]) => {
      const out = merge(readings({ conversation: { prAuthor: 'jan', rows } }), { pr: 42, sha: HEAD, ...CLOCK });
      return out.outcome === 'refused' ? out.detail : '';
    };
    expect(detail([gone])).toContain('a deleted account');
    expect(detail([gone, { ...gone, id: 3, time: '2026-11-09T14:40:00Z' }])).toContain(' and 1 other.');
    expect(detail([gone, { ...gone, id: 3, time: '2026-11-09T14:40:00Z' }, { ...gone, id: 4, time: '2026-11-09T14:41:00Z' }])).toContain(' and 2 others.');
  });

  it('reports a failing review before the question', () => {
    expect(refusalOf(readings({ review: review({ state: 'failure' }), conversation: { prAuthor: 'jan', rows: [ask] } }))).toBe('review-not-passed');
  });

  it('reports the question before a red default branch', () => {
    expect(refusalOf(readings({ defaultBranch: reading('red'), conversation: { prAuthor: 'jan', rows: [ask] } }))).toBe('human-comment-open');
  });
});

describe('mergeAt — the conversation read', () => {
  const NOW = Date.parse('2026-10-11T12:00:00Z');
  const ask = { kind: 'issue', id: 1, login: 'max', type: 'User', time: '2026-11-09T14:32:00Z', body: 'why not CC-0?' };
  const build = (conversation: unknown, over: { draft?: boolean; checks?: string; reviewState?: string; state?: string; noPr?: boolean; reviewFailed?: boolean } = {}) => {
    const calls: string[][] = [];
    const read: number[] = [];
    const p = {
      host: {
        backend: async () => ({ ok: true, value: 'github' }),
        prState: async () => ({ ok: true, value: over.noPr ? null : {
          number: 7, repo: '', head: 'feature/x', base: 'main', state: over.state ?? 'OPEN', mergedAt: null, mergeCommit: '',
          draft: over.draft ?? false, mergeable: 'mergeable', review: '', checks: over.checks ?? 'green', failingChecks: [],
          url: '', author: '', headSha: HEAD, checksSha: HEAD,
        } }),
        prReview: async () => over.reviewFailed ? { ok: false, why: 'failed' } : ({ ok: true, value: { sha: HEAD, state: over.reviewState ?? 'success', description: '', time: '', bypass: false } }),
        reviewWriter: async () => ({ ok: true, value: '' }),
        prConversation: async (n: number) => { read.push(n); return conversation; },
      },
      scripts: { hostSaid: async (args: string[]) => { calls.push(args); return { answer: 'answered', said: '' }; } },
      defaultBranch: { read: async () => ({ ok: true, value: null }) },
      refs: { remoteSha: async () => ({ ok: true, value: 'unknown' }), defaultBranch: async () => ({ ok: true, value: 'main' }) },
      checksWaitMs: 3_600_000,
      now: () => NOW,
      caller: 'person',
      prHold: NO_PR_HOLD,
    } as unknown as MergePorts;
    return { p, calls, read };
  };

  it('refuses human-comment-open, carries conversationAt and makes no merge call', async () => {
    const { p, calls } = build({ ok: true, value: { prAuthor: 'jan', rows: [ask] } });
    expect(await mergeAt(p, 7, HEAD)).toMatchObject({ merged: false, reason: 'human-comment-open', conversationAt: '2026-11-09T14:32:00.000Z' });
    expect(calls).toEqual([]);
  });

  it('refuses human-comment-unread on a failed and on an unaskable read, with no merge call', async () => {
    for (const answer of [{ ok: false, why: 'failed' }, { ok: false, why: 'unaskable' }]) {
      const { p, calls } = build(answer);
      expect(await mergeAt(p, 7, HEAD)).toMatchObject({ merged: false, reason: 'human-comment-unread' });
      expect(calls).toEqual([]);
    }
  });

  it('merges a PR whose comment was answered', async () => {
    const reply = { ...ask, id: 2, login: 'jan', time: '2026-11-09T15:00:00Z' };
    const { p, calls } = build({ ok: true, value: { prAuthor: 'jan', rows: [ask, reply] } });
    expect(await mergeAt(p, 7, HEAD)).toMatchObject({ merged: true });
    expect(calls).toEqual([['pr-merge', '7', '--match-head', HEAD]]);
  });

  it('reads no conversation for a draft, a red PR, an unreviewed PR or a merged PR, a missing PR or an unread review', async () => {
    for (const over of [{ draft: true }, { checks: 'failing' }, { reviewState: 'pending' }, { state: 'MERGED' }, { noPr: true }, { reviewFailed: true }]) {
      const { p, read } = build({ ok: true, value: { prAuthor: 'jan', rows: [] } }, over);
      expect(await mergeAt(p, 7, HEAD)).toMatchObject({ merged: false });
      expect(read).toEqual([]);
    }
  });
});

describe('merge — the default-branch holds read the PR base', () => {
  const SPRINT = 'sprint/idle-and-supersede';
  const LATE = { now: Date.parse('2026-10-10T01:00:01Z'), checksWaitMs: WAIT_MS, minHexLen: 7 };
  const into = (base: string, over: Partial<MergeReadings> = {}) =>
    readings({ pr: pr({ base }), defaultBranchName: 'main', ...over });
  const decideAt = (r: MergeReadings, clock = CLOCK, requireReading = false) => {
    const out = merge(r, { pr: 42, sha: HEAD, ...clock, requireReading });
    return out.outcome === 'refused' ? out.reason : out.outcome;
  };

  /** Each default-branch hold: its readings, its clock, whether a reading is required, and the refusal it gives. */
  const holds: readonly [string, Partial<MergeReadings>, typeof CLOCK, boolean, string][] = [
    ['red', { defaultBranch: reading('red') }, CLOCK, false, 'default-branch-red'],
    ['stale', { defaultBranch: reading('green') }, LATE, false, 'default-branch-stale'],
    ['unsettled', { defaultBranchTip: 'c'.repeat(40) }, CLOCK, false, 'default-branch-unsettled'],
    ['missing, with requireReading', { defaultBranch: null }, CLOCK, true, 'default-branch-unread'],
    ['unread', { defaultBranch: 'unaskable' }, CLOCK, false, 'unaskable'],
    ['tip unread', { defaultBranchTip: 'unaskable' }, CLOCK, false, 'unaskable'],
  ];

  it.each(holds)('merges a PR into another branch on a %s default-branch reading', (_name, over, clock, require) => {
    expect(decideAt(into(SPRINT, over), clock, require)).toBe('decided');
  });

  it.each(holds)('refuses a PR into the default branch on a %s default-branch reading', (_name, over, clock, require, reason) => {
    expect(decideAt(into('main', over), clock, require)).toBe(reason);
  });

  it('keeps the holds where the base is empty or the default branch name is unread or absent', () => {
    expect(decideAt(into('', { defaultBranch: reading('red') }))).toBe('default-branch-red');
    expect(decideAt(into(SPRINT, { defaultBranch: reading('red'), defaultBranchName: 'unaskable' }))).toBe('default-branch-red');
    expect(decideAt(into(SPRINT, { defaultBranch: reading('red'), defaultBranchName: '' }))).toBe('default-branch-red');
    expect(decideAt(readings({ pr: pr({ base: SPRINT }), defaultBranch: reading('red') }))).toBe('default-branch-red');
  });

  it('keeps every other refusal for a PR into another branch', () => {
    const red = { defaultBranch: reading('red') as DefaultBranchReading };
    expect(decideAt(into(SPRINT, { ...red, pr: pr({ base: SPRINT, checks: 'failing' }) }))).toBe('checks-not-green');
    expect(decideAt(into(SPRINT, { ...red, pr: pr({ base: SPRINT, checksSha: OTHER }) }))).toBe('checks-unbound');
    expect(decideAt(into(SPRINT, { ...red, pr: pr({ base: SPRINT, draft: true }) }))).toBe('draft');
    expect(decideAt(into(SPRINT, { ...red, pr: pr({ base: SPRINT, headSha: OTHER, checksSha: OTHER }) }))).toBe('head-moved');
    expect(decideAt(into(SPRINT, { ...red, pr: pr({ base: SPRINT, head: 'changeset-release/main' }) }))).toBe('release-pr');
    expect(decideAt(into(SPRINT, { ...red, review: review({ state: 'pending' }) }))).toBe('review-not-passed');
    expect(decideAt(into(SPRINT, { ...red, caller: 'unattended' }))).toBe('unattended');
  });

  describe('the base holds', () => {
    const sprintRed = (over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
      ...(reading('red') as DefaultBranchReading), branch: SPRINT, ...over,
    });
    it('refuses base-branch-red for a fresh settled-red base, and names the base', () => {
      const out = merge(into(SPRINT, { baseReading: sprintRed() }), { pr: 42, sha: HEAD, ...CLOCK });
      expect(out).toMatchObject({ outcome: 'refused', reason: 'base-branch-red' });
      expect(out.outcome === 'refused' && out.detail).toContain(`${SPRINT} is red on `);
    });
    it('holds nothing for a base reading older than Checks wait, an absent one, or one naming another branch', () => {
      expect(decideAt(into(SPRINT, { baseReading: sprintRed() }), LATE)).toBe('decided');
      expect(decideAt(into(SPRINT, { baseReading: null }))).toBe('decided');
      expect(decideAt(into(SPRINT))).toBe('decided');
      expect(decideAt(into(SPRINT, { baseReading: sprintRed({ branch: 'sprint/other' }) }))).toBe('decided');
    });
    it('refuses unaskable where the base read failed', () => {
      expect(decideAt(into(SPRINT, { baseReading: 'unaskable' }))).toBe('unaskable');
    });
    it('does not read the base reading for a PR into the default branch', () => {
      expect(decideAt(into('main', { baseReading: sprintRed() }))).toBe('decided');
    });
    it('gives the repair PR into a sprint branch no admission on a red base', () => {
      const repair: RepairMergeReading = {
        record: {
          v: 1, branch: 'main', state: 'repairing', lastGreenSha: 'e'.repeat(40), firstRedSha: 'f'.repeat(40),
          redSince: '2026-10-10T00:00:00Z', candidates: [], rerun: 'asked', preRevertRerun: 'none', repairPr: 42, at: '2026-10-10T00:00:00Z',
        },
        episode: 'open',
        redRuns: 'red',
      };
      const r = into(SPRINT, { pr: pr({ head: `bug/main-repair-${'e'.repeat(12)}`, base: SPRINT }), baseReading: sprintRed(), repair });
      expect(decideAt(r)).toBe('base-branch-red');
    });
    describe("the base's repair PR", () => {
      const LAST_GREEN = 'e'.repeat(40);
      const baseRepair = (over: Partial<RepairMergeReading> = {}): RepairMergeReading => ({
        record: {
          v: 1, branch: SPRINT, state: 'repairing', lastGreenSha: LAST_GREEN, firstRedSha: 'f'.repeat(40),
          redSince: '2026-10-10T00:00:00Z', candidates: [], rerun: 'asked', preRevertRerun: 'none', repairPr: 42, at: '2026-10-10T00:00:00Z',
        },
        episode: 'open',
        redRuns: 'red',
        scope: 'base',
        ...over,
      });
      const repairInto = (over: Partial<RepairMergeReading> = {}, head = `bug/sprint-repair-${LAST_GREEN.slice(0, 12)}`) =>
        into(SPRINT, { pr: pr({ head, base: SPRINT }), baseReading: sprintRed(), baseRepair: baseRepair(over) });

      it('admits the PR the base record names on a red base, as a repair', () => {
        const out = merge(repairInto(), { pr: 42, sha: HEAD, ...CLOCK });
        expect(out.outcome === 'decided' && out.detail.repair).toBe('repair');
      });
      it('refuses by name where the episode is closed', () => {
        expect(decideAt(repairInto({ episode: 'closed' }))).toBe('repair-episode-closed');
      });
      it('refuses where the base record names a branch other than the sprint repair branch', () => {
        expect(decideAt(repairInto({}, `bug/main-repair-${LAST_GREEN.slice(0, 12)}`))).toBe('repair-branch-mismatch');
      });
    });
  });

  it('still admits the repair PR into the default branch on a red reading', () => {
    const LAST_GREEN = 'e'.repeat(40);
    const branch = `bug/main-repair-${LAST_GREEN.slice(0, 12)}`;
    const repair: RepairMergeReading = {
      record: {
        v: 1, branch: 'main', state: 'repairing', lastGreenSha: LAST_GREEN, firstRedSha: 'f'.repeat(40),
        redSince: '2026-10-10T00:00:00Z', candidates: [], rerun: 'asked', preRevertRerun: 'none', repairPr: 42, at: '2026-10-10T00:00:00Z',
      },
      episode: 'open',
      redRuns: 'red',
    };
    const out = merge(into('main', { pr: pr({ head: branch, base: 'main' }), defaultBranch: reading('red'), repair }), { pr: 42, sha: HEAD, ...CLOCK });
    expect(out.outcome === 'decided' && out.detail.repair).toBe('repair');
  });
});

describe('mergeAt — the default-branch holds read the PR base', () => {
  const SPRINT = 'sprint/idle-and-supersede';
  const SHA = 'a'.repeat(40);
  const NOW = Date.parse('2026-10-11T12:00:00Z');
  const WAIT = 3_600_000;
  const at = (ageMs: number) => new Date(NOW - ageMs).toISOString();
  const readingOf = (state: 'red' | 'green', askedAt: string): DefaultBranchReading => ({
    v: 1, branch: 'main', headSha: 'c'.repeat(40), head: state,
    settled: { sha: 'c'.repeat(40), state }, failingRuns: [], headSince: askedAt, askedAt, at: askedAt,
  });

  const ports = (base: string, read: DefaultBranchReading | null, over: { caller?: 'person' | 'fleetd'; tip?: string; name?: string | 'fail' } = {}) => {
    const calls: string[][] = [];
    const asked: string[] = [];
    const lookup: Pr = {
      number: 9, repo: '', head: 'feature/y', base, state: 'OPEN', mergedAt: null, mergeCommit: '',
      draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '', headSha: SHA, checksSha: SHA,
    };
    const p = {
      host: {
        backend: async () => ({ ok: true, value: 'github' }),
        prState: async () => { asked.push('prState'); return { ok: true, value: lookup }; },
        prReview: async () => { asked.push('prReview'); return { ok: true, value: { sha: SHA, state: 'success', description: '', time: '', bypass: false } }; },
        reviewWriter: async () => ({ ok: true, value: '' }),
        prConversation: async () => ({ ok: true, value: { prAuthor: '', rows: [] } }),
      },
      scripts: { hostSaid: async (args: string[]) => { calls.push(args); return { answer: 'answered', said: '' }; } },
      defaultBranch: { read: async () => ({ ok: true, value: read }) },
      refs: {
        remoteSha: async () => ({ ok: true, value: { sha: over.tip ?? 'c'.repeat(40) } }),
        defaultBranch: async () => { asked.push('defaultBranch'); return over.name === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: over.name ?? 'main' }; },
        firstParentLine: async () => { asked.push('firstParentLine'); return { ok: true, value: [] }; },
      },
      repair: { read: async () => { asked.push('repair'); return { ok: true, value: null }; }, write: async () => ({ ok: true, value: undefined }) },
      checksWaitMs: WAIT,
      now: () => NOW,
      caller: over.caller ?? 'person',
      ...(over.caller === 'fleetd' ? { requireReading: true } : {}),
      prHold: NO_PR_HOLD,
    } as unknown as MergePorts;
    return { p, calls, asked };
  };

  /** Each default-branch hold as `mergeAt` reads it: the reading, the tip, and the refusal it gives. */
  const holds: readonly [string, DefaultBranchReading | null, string | undefined, string][] = [
    ['red', readingOf('red', at(60_000)), undefined, 'default-branch-red'],
    ['stale', readingOf('green', at(WAIT + 60_000)), undefined, 'default-branch-stale'],
    ['unsettled', readingOf('green', at(60_000)), 'd'.repeat(40), 'default-branch-unsettled'],
  ];

  it.each(holds)('merges a person’s PR into another branch on a %s reading, and reads no repair record', async (_name, read, tip) => {
    const { p, calls, asked } = ports(SPRINT, read, { ...(tip ? { tip } : {}) });
    expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: true, pr: 9, sha: SHA });
    expect(calls).toEqual([['pr-merge', '9', '--match-head', SHA]]);
    expect(asked).not.toContain('repair');
    expect(asked.slice(0, 2)).toEqual(['prState', 'defaultBranch']);
  });

  it.each(holds)('refuses a person’s PR into the default branch on a %s reading', async (_name, read, tip, reason) => {
    const { p, calls } = ports('main', read, { ...(tip ? { tip } : {}) });
    expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason });
    expect(calls).toEqual([]);
  });

  it('refuses default-branch-unsettled for a default-branch PR after one prState call and no prReview call', async () => {
    const { p, calls, asked } = ports('main', readingOf('green', at(60_000)), { tip: 'd'.repeat(40) });
    expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
    expect(asked).toEqual(['prState', 'defaultBranch']);
    expect(calls).toEqual([]);
  });

  describe('the base reading', () => {
    const baseOf = (state: 'red' | 'green', askedAt: string): DefaultBranchReading => ({ ...readingOf(state, askedAt), branch: SPRINT });
    const withBase = (read: DefaultBranchReading | null | 'fail') => {
      const made = ports(SPRINT, readingOf('red', at(60_000)));
      const opened: string[] = [];
      (made.p as unknown as { baseBranch: (b: string) => unknown }).baseBranch = (b: string) => {
        opened.push(b);
        return { read: async () => (read === 'fail' ? { ok: false, why: 'failed' } : { ok: true, value: read }) };
      };
      return { ...made, opened };
    };
    it('refuses base-branch-red on a fresh red base reading, and merges nothing', async () => {
      const { p, calls, opened } = withBase(baseOf('red', at(60_000)));
      expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason: 'base-branch-red' });
      expect(opened).toEqual([SPRINT]);
      expect(calls).toEqual([]);
    });
    describe("the base's repair record", () => {
      const withRepair = (read: unknown) => {
        const made = withBase(baseOf('red', at(60_000)));
        const opened: string[] = [];
        (made.p as unknown as { baseRepair: (b: string) => unknown }).baseRepair = (b: string) => {
          opened.push(b);
          return { read: async () => read, write: async () => ({ ok: true, value: undefined }) };
        };
        return { ...made, openedRepair: opened };
      };
      it('opens the base record only for a fresh red base, and holds base-branch-red where it names no PR', async () => {
        const { p, calls, openedRepair } = withRepair({ ok: true, value: null });
        expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason: 'base-branch-red' });
        expect(openedRepair).toEqual([SPRINT]);
        expect(calls).toEqual([]);
      });
      it('admits nothing on a failed base record read, and holds base-branch-red', async () => {
        const { p, calls } = withRepair({ ok: false, why: 'failed' });
        expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason: 'base-branch-red' });
        expect(calls).toEqual([]);
      });
      it('opens no base record where the base reading is not red', async () => {
        const made = withBase(baseOf('green', at(60_000)));
        const opened: string[] = [];
        (made.p as unknown as { baseRepair: (b: string) => unknown }).baseRepair = (b: string) => { opened.push(b); return { read: async () => ({ ok: true, value: null }) }; };
        expect(await mergeAt(made.p, 9, SHA)).toMatchObject({ merged: true });
        expect(opened).toEqual([]);
      });
    });
    it('merges where the base reading is older than Checks wait or absent', async () => {
      expect(await mergeAt(withBase(baseOf('red', at(WAIT + 60_000))).p, 9, SHA)).toMatchObject({ merged: true });
      expect(await mergeAt(withBase(null).p, 9, SHA)).toMatchObject({ merged: true });
    });
    it('refuses unaskable on a failed base read', async () => {
      expect(await mergeAt(withBase('fail').p, 9, SHA)).toMatchObject({ merged: false, reason: 'unaskable' });
    });
    it('opens no base file for a PR into the default branch', async () => {
      const made = ports('main', readingOf('green', at(60_000)));
      const opened: string[] = [];
      (made.p as unknown as { baseBranch: (b: string) => unknown }).baseBranch = (b: string) => { opened.push(b); return { read: async () => ({ ok: true, value: null }) }; };
      await mergeAt(made.p, 9, SHA);
      expect(opened).toEqual([]);
    });
  });

  it('keeps the holds for a PR into another branch where the default branch name is unread', async () => {
    const { p, calls } = ports(SPRINT, readingOf('red', at(60_000)), { name: 'fail' });
    expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason: 'default-branch-red' });
    expect(calls).toEqual([]);
  });

  describe('fleetd, which requires a reading', () => {
    it.each([...holds, ['missing', null, undefined, 'default-branch-unread'] as const])(
      'never merges a PR into the default branch past a %s reading', async (_name, read, tip, reason) => {
        const { p, calls } = ports('main', read, { caller: 'fleetd', ...(tip ? { tip } : {}) });
        expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: false, reason });
        expect(calls).toEqual([]);
      });

    it('merges a PR into a sprint branch on a missing reading', async () => {
      const { p, calls } = ports(SPRINT, null, { caller: 'fleetd' });
      expect(await mergeAt(p, 9, SHA)).toMatchObject({ merged: true });
      expect(calls).toHaveLength(1);
    });
  });
});
