import { describe, expect, it } from 'vitest';

import { DEFAULT_BRANCH_VERSION, type DefaultBranchReading } from '../src/entities/default-branch.js';
import { REPAIR_RECORD_VERSION, type RepairRecord } from '../src/entities/repair-record.js';
import {
  episodeOpen,
  failingJobsOf,
  failsInOtherJobs,
  mergedRevertStep,
  redMainPicker,
  redMainStep,
  repairBoundReached,
  skippedCandidate,
  type RedMainCandidate,
  type RedMainStepInput,
} from '../src/rules/repair.js';

const AT = '2026-10-10T00:00:00.000Z';
const WAIT = 3_600_000;
const BOUND = 3_600_000;

const reading = (over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
  v: DEFAULT_BRANCH_VERSION,
  branch: 'main',
  headSha: 'r'.repeat(40),
  head: 'red',
  settled: { sha: 'r'.repeat(40), state: 'red' },
  failingRuns: [],
  headSince: AT,
  askedAt: AT,
  at: AT,
  ...over,
});

const record = (over: Partial<RepairRecord> = {}): RepairRecord => ({
  v: REPAIR_RECORD_VERSION,
  branch: 'main',
  state: 'idle',
  lastGreenSha: 'g'.repeat(40),
  firstRedSha: 'r'.repeat(40),
  redSince: AT,
  candidates: [],
  rerun: 'none',
  preRevertRerun: 'none',
  at: AT,
  ...over,
});

const input = (over: Partial<RedMainStepInput> = {}): RedMainStepInput => ({
  now: Date.parse(AT),
  checksWaitMs: WAIT,
  mainRepairBoundMs: BOUND,
  descendsFromRecordedRed: 'yes',
  pickerAnswer: 'unknown',
  rerunSettled: 'none',
  repairInFlight: false,
  lastGreenRerunSettled: 'none',
  ...over,
});

describe('episodeOpen', () => {
  it('is open when the settled SHA is the record’s own first red SHA', () => {
    expect(episodeOpen(reading(), record(), 'yes')).toBe(true);
  });

  it('is open when a moved red SHA still descends from the recorded red', () => {
    const moved = reading({ settled: { sha: 'm'.repeat(40), state: 'red' } });
    expect(episodeOpen(moved, record(), 'yes')).toBe(true);
  });

  it('closes once a green has settled', () => {
    const green = reading({ settled: { sha: 'g'.repeat(40), state: 'green' } });
    expect(episodeOpen(green, record(), 'yes')).toBe(false);
  });

  it('closes when the moved SHA does not descend from the recorded red', () => {
    const moved = reading({ settled: { sha: 'm'.repeat(40), state: 'red' } });
    expect(episodeOpen(moved, record(), 'no')).toBe(false);
  });

  it('closes when there is no settled reading at all', () => {
    expect(episodeOpen(reading({ settled: undefined }), record(), 'yes')).toBe(false);
  });
});

describe('redMainStep', () => {
  it('a stale red reading never reverts — holds instead', () => {
    const stale = reading({ askedAt: new Date(Date.parse(AT) - 2 * WAIT).toISOString() });
    const answer = redMainStep(
      stale,
      record({ state: 'reverting', preRevertRerun: 'asked', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ now: Date.parse(AT), lastGreenRerunSettled: 'green' }),
    );
    expect(answer).toBe('hold');
  });

  it('a pending head blocks the revert', () => {
    const pendingHead = reading({ headSha: 'n'.repeat(40) });
    const answer = redMainStep(
      pendingHead,
      record({ state: 'reverting', preRevertRerun: 'asked', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ lastGreenRerunSettled: 'green', pickerAnswer: { pr: 42 } }),
    );
    expect(answer).toBe('hold');
  });

  it('a moved red SHA in the same episode still answers revert', () => {
    const moved = reading({ settled: { sha: 'm'.repeat(40), state: 'red' }, headSha: 'm'.repeat(40) });
    const answer = redMainStep(
      moved,
      record({ state: 'reverting', preRevertRerun: 'asked', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ descendsFromRecordedRed: 'yes', lastGreenRerunSettled: 'green', pickerAnswer: { pr: 42 } }),
    );
    expect(answer).toBe('revert');
  });

  it('a settled green answers close-prs', () => {
    const green = reading({ settled: { sha: 'g'.repeat(40), state: 'green' } });
    expect(redMainStep(green, record({ state: 'repairing' }), input())).toBe('close-prs');
  });

  it('a pending re-run answers await-rerun', () => {
    expect(redMainStep(reading(), record({ state: 'rerun' }), input({ rerunSettled: 'pending' }))).toBe('await-rerun');
  });

  it('a green re-run with a settled green answers close-prs (the episode ends with no agent)', () => {
    const green = reading({ settled: { sha: 'g'.repeat(40), state: 'green' } });
    expect(redMainStep(green, record({ state: 'rerun' }), input({ rerunSettled: 'green' }))).toBe('close-prs');
  });

  it('a green re-run of the first red SHA with a later SHA settled red answers a repair step', () => {
    const later = reading({ headSha: 'l'.repeat(40), settled: { sha: 'l'.repeat(40), state: 'red' } });
    expect(redMainStep(later, record({ state: 'rerun' }), input({ rerunSettled: 'green' }))).toBe('start-repair');
    expect(redMainStep(later, record({ state: 'idle' }), input({ rerunSettled: 'green' }))).toBe('start-repair');
  });

  it('a green re-run of the first red SHA while that SHA settles red awaits the next reading', () => {
    expect(redMainStep(reading(), record({ state: 'rerun' }), input({ rerunSettled: 'green' }))).toBe('await-rerun');
  });

  it('red with no record answers hold', () => {
    expect(redMainStep(reading(), null, input())).toBe('hold');
  });

  it('no record and a reading that is not red answers none', () => {
    const green = reading({ settled: { sha: 'g'.repeat(40), state: 'green' } });
    expect(redMainStep(green, null, input())).toBe('none');
  });

  it('a merged revert with main still red answers exhausted', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'reverting', revertPr: 99, redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ lastGreenRerunSettled: 'green' }),
    );
    expect(answer).toBe('exhausted');
  });

  it('an overdue re-run answers start-repair in idle and rerun, on the first red SHA and on a later one', () => {
    const later = reading({ headSha: 'l'.repeat(40), settled: { sha: 'l'.repeat(40), state: 'red' } });
    for (const state of ['idle', 'rerun'] as const) {
      expect(redMainStep(reading(), record({ state }), input({ rerunSettled: 'overdue' }))).toBe('start-repair');
      expect(redMainStep(later, record({ state }), input({ rerunSettled: 'overdue' }))).toBe('start-repair');
    }
  });

  it('an overdue re-run on a stale reading holds', () => {
    const stale = reading({ askedAt: new Date(Date.parse(AT) - 2 * WAIT).toISOString() });
    expect(redMainStep(stale, record({ state: 'rerun' }), input({ rerunSettled: 'overdue' }))).toBe('hold');
  });

  it('a repairing record whose attempt started recently awaits the repair after redSince + bound', () => {
    const started = new Date(Date.parse(AT) - 60_000).toISOString();
    const rec = record({
      state: 'repairing',
      redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString(),
      attempt: { branch: 'bug/main-repair-gggggggggggg', startedAt: started },
    });
    expect(redMainStep(reading(), rec, input({ repairInFlight: true, pickerAnswer: { pr: 9 } }))).toBe('await-repair');
    const atBound = input({ now: Date.parse(started) + BOUND, repairInFlight: true, pickerAnswer: { pr: 9 } });
    expect(redMainStep(reading({ askedAt: new Date(atBound.now).toISOString() }), rec, atBound)).toBe('revert');
  });

  it('a repairing record whose attempt has no startedAt measures the bound from redSince', () => {
    const rec = record({
      state: 'repairing',
      redSince: new Date(Date.parse(AT) - BOUND).toISOString(),
      attempt: { branch: 'bug/main-repair-gggggggggggg' },
    });
    expect(redMainStep(reading(), rec, input({ repairInFlight: true, pickerAnswer: { pr: 9 } }))).toBe('revert');
  });

  it('a red re-run read on the first red SHA moves to start-repair', () => {
    expect(redMainStep(reading(), record({ state: 'idle' }), input({ rerunSettled: 'red' }))).toBe('start-repair');
  });

  it('a red pre-revert re-run of the last green SHA answers exhausted', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'reverting', preRevertRerun: 'asked', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ lastGreenRerunSettled: 'red' }),
    );
    expect(answer).toBe('exhausted');
  });

  it('a terminal record (done) answers none even on a red reading', () => {
    expect(redMainStep(reading(), record({ state: 'done' }), input())).toBe('none');
  });

  it('a terminal record (exhausted) answers none even on a red reading', () => {
    expect(redMainStep(reading(), record({ state: 'exhausted' }), input())).toBe('none');
  });

  it('an attempt in flight under repairing answers await-repair before the bound', () => {
    expect(redMainStep(reading(), record({ state: 'repairing' }), input({ repairInFlight: true }))).toBe('await-repair');
  });

  it('repairing with no attempt yet answers start-repair before the bound', () => {
    expect(redMainStep(reading(), record({ state: 'repairing' }), input({ repairInFlight: false }))).toBe('start-repair');
  });

  it('the bound reached with the picker answering unknown answers exhausted, never revert', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'repairing', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ pickerAnswer: 'unknown' }),
    );
    expect(answer).toBe('exhausted');
  });

  it('the bound reached with the picker answering hold answers hold, never exhausted', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'repairing', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ pickerAnswer: 'hold' }),
    );
    expect(answer).toBe('hold');
  });

  it('the bound reached, fresh reading, head at settled, picker names a cancelled commit: exhausted', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'repairing', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ pickerAnswer: { cancelled: 'c'.repeat(40) } }),
    );
    expect(answer).toBe('exhausted');
  });

  it('the bound reached, fresh reading, head at settled, picker names a PR: revert', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'repairing', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ pickerAnswer: { pr: 7 } }),
    );
    expect(answer).toBe('revert');
  });
});

const candidate = (over: Partial<RedMainCandidate> = {}): RedMainCandidate => ({
  sha: 'c'.repeat(40),
  subject: 'Fix the thing (#12)',
  prMerged: true,
  hostMergeCommit: 'c'.repeat(40),
  runs: 'red',
  touchesState: false,
  plotDataOnly: false,
  ...over,
});

describe('redMainStep — a later red that fails in other jobs', () => {
  const FIRST_RED = '35539a20c'.padEnd(40, '0');
  const LATER_RED = '501d32861'.padEnd(40, '0');
  const later = reading({ headSha: LATER_RED, settled: { sha: LATER_RED, state: 'red' } });
  const first = reading({ headSha: FIRST_RED, settled: { sha: FIRST_RED, state: 'red' } });
  const opened = (over: Partial<RepairRecord> = {}): RepairRecord =>
    record({ firstRedSha: FIRST_RED, firstRedFailing: ['board-integration', 'validate'], ...over });
  const elsewhere = ['ports-real-state', 'validate'];

  it('answers start-repair for the 2026-11-06 job names while the re-run is pending', () => {
    expect(redMainStep(later, opened({ state: 'rerun', rerun: 'asked' }), input({ rerunSettled: 'pending', settledFailing: elsewhere }))).toBe('start-repair');
  });

  it.each(['pending', 'none', 'green', 'red', 'overdue'] as const)('answers start-repair with rerunSettled %s', (rerunSettled) => {
    expect(redMainStep(later, opened(), input({ rerunSettled, settledFailing: elsewhere }))).toBe('start-repair');
    expect(redMainStep(later, opened({ state: 'rerun', rerun: 'asked' }), input({ rerunSettled, settledFailing: elsewhere }))).toBe('start-repair');
  });

  it('answers await-rerun where the later red fails in the same jobs', () => {
    expect(redMainStep(later, opened(), input({ rerunSettled: 'pending', settledFailing: ['board-integration', 'validate'] }))).toBe('await-rerun');
  });

  it('compares the names without regard to their order', () => {
    expect(redMainStep(later, opened(), input({ rerunSettled: 'pending', settledFailing: ['validate', 'board-integration'] }))).toBe('await-rerun');
  });

  it('compares nothing for a record without firstRedFailing', () => {
    expect(redMainStep(later, record({ firstRedSha: FIRST_RED }), input({ rerunSettled: 'pending', settledFailing: elsewhere }))).toBe('await-rerun');
  });

  it('compares nothing where the settled commit has no failing job names read', () => {
    expect(redMainStep(later, opened(), input({ rerunSettled: 'pending' }))).toBe('await-rerun');
  });

  it('reads an empty first-red list as a measured fact, not as absent', () => {
    expect(redMainStep(later, opened({ firstRedFailing: [] }), input({ rerunSettled: 'pending', settledFailing: elsewhere }))).toBe('start-repair');
  });

  it('answers await-rerun where the settled commit is the first red SHA itself', () => {
    expect(redMainStep(first, opened(), input({ rerunSettled: 'pending', settledFailing: elsewhere }))).toBe('await-rerun');
  });
});

describe('failsInOtherJobs', () => {
  it.each([
    [undefined, ['a'], false],
    [['a'], undefined, false],
    [['a', 'b'], ['b', 'a'], false],
    [['a'], ['a', 'b'], true],
    [[], ['a'], true],
    [[], [], false],
  ] as const)('first %j against settled %j is %s', (firstRed, settled, answer) => {
    expect(failsInOtherJobs(firstRed, settled)).toBe(answer);
  });
});

describe('failingJobsOf', () => {
  const run = (workflow: string, failingJobs?: readonly string[]) =>
    ({ sha: 's', workflow, status: 'completed', conclusion: 'failure', url: 'u', startedAt: '', ...(failingJobs ? { failingJobs } : {}) });

  it('is absent where no run carries failing job names', () => {
    expect(failingJobsOf([run('CI'), run('CI/validate')])).toBeUndefined();
  });

  it('is the sorted, distinct union of the runs that carry them', () => {
    expect(failingJobsOf([run('CI', ['validate', 'checks']), run('Other', ['checks']), run('CI/validate')])).toEqual(['checks', 'validate']);
  });

  it('keeps an empty list as a measured answer', () => {
    expect(failingJobsOf([run('CI', [])])).toEqual([]);
  });
});

describe('repairBoundReached', () => {
  const start = Date.parse(AT);
  const attempt = (startedAt?: string) => ({ branch: 'bug/main-repair-gggggggggggg', ...(startedAt ? { startedAt } : {}) });

  it('measures from attempt.startedAt where it parses', () => {
    const rec = record({ redSince: new Date(start - BOUND).toISOString(), attempt: attempt(AT) });
    expect(repairBoundReached(rec, start + BOUND - 1, BOUND)).toBe(false);
    expect(repairBoundReached(rec, start + BOUND, BOUND)).toBe(true);
  });

  it('measures from redSince where the attempt has no startedAt, or one that does not parse', () => {
    for (const rec of [record({ attempt: attempt() }), record({ attempt: attempt('x') }), record()]) {
      expect(repairBoundReached(rec, start + BOUND - 1, BOUND)).toBe(false);
      expect(repairBoundReached(rec, start + BOUND, BOUND)).toBe(true);
    }
  });

  it('is never reached where neither time parses', () => {
    expect(repairBoundReached(record({ redSince: 'x', attempt: attempt('y') }), start * 2, BOUND)).toBe(false);
  });
});

describe('redMainPicker', () => {
  it('answers the PR number for one qualifying squash-merge candidate', () => {
    expect(redMainPicker([candidate()])).toEqual({ pr: 12 });
  });

  it('answers unknown with no candidates', () => {
    expect(redMainPicker([])).toBe('unknown');
  });

  it('answers unknown for a direct push with no PR number in the subject', () => {
    expect(redMainPicker([candidate({ subject: 'Fix the thing directly' })])).toBe('unknown');
  });

  it('answers unknown when the subject names a PR but the mergeCommit points elsewhere', () => {
    expect(redMainPicker([candidate({ hostMergeCommit: 'd'.repeat(40) })])).toBe('unknown');
  });

  const at = (n: number, over: Partial<RedMainCandidate> = {}) =>
    candidate({ sha: String(n).repeat(40), subject: `Change ${n} (#${n})`, hostMergeCommit: String(n).repeat(40), ...over });

  // Candidates are supplied newest first, the order the repair record stores them.
  it('names the oldest PR where M1 and M2 both settle red', () => {
    expect(redMainPicker([at(2), at(1)])).toEqual({ pr: 1 });
  });

  it('names M2 where M1 settles green and M2 red', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'green' })])).toEqual({ pr: 2 });
  });

  it('answers unknown where every candidate is green', () => {
    expect(redMainPicker([at(2, { runs: 'green' }), at(1, { runs: 'green' })])).toBe('unknown');
  });

  it.each(['pending', 'unknown'] as const)('holds on a first non-green candidate whose runs read %s, never skipping to a later red', (runs) => {
    expect(redMainPicker([at(2), at(1, { runs })])).toBe('hold');
  });

  it('skips a cancelled candidate that changes only Plot data and names the next red candidate', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'cancelled', plotDataOnly: true })])).toEqual({ pr: 2 });
  });

  it('answers the sha of a cancelled candidate that changes code, never a later red PR', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'cancelled', plotDataOnly: false })])).toEqual({ cancelled: '1'.repeat(40) });
  });

  it('skips a green candidate before a cancelled code candidate', () => {
    expect(redMainPicker([at(3), at(2, { runs: 'cancelled' }), at(1, { runs: 'green' })])).toEqual({ cancelled: '2'.repeat(40) });
  });

  it.each(['pending', 'unknown'] as const)('holds where the oldest non-green candidate reads %s, before a cancelled one', (runs) => {
    expect(redMainPicker([at(2, { runs: 'cancelled' }), at(1, { runs })])).toBe('hold');
  });

  it('skips a run-less candidate that changes only Plot data and names the next red candidate', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'none', plotDataOnly: true })])).toEqual({ pr: 2 });
  });

  it('holds on a run-less candidate that changes code, never naming a later red PR', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'none', plotDataOnly: false })])).toBe('hold');
  });

  it('holds on an unknown candidate that changes only Plot data', () => {
    expect(redMainPicker([at(2), at(1, { runs: 'unknown', plotDataOnly: true })])).toBe('hold');
  });

  it.each([
    ['green', false, true],
    ['cancelled', true, true],
    ['none', true, true],
    ['cancelled', false, false],
    ['none', false, false],
    ['unknown', true, false],
    ['pending', true, false],
    ['red', true, false],
  ] as const)('skippedCandidate reads runs %s with plotDataOnly %s as %s', (runs, plotDataOnly, skipped) => {
    expect(skippedCandidate({ runs, plotDataOnly })).toBe(skipped);
  });

  it('names the PR merge, not a red bundle commit above it', () => {
    const bundle = candidate({ sha: 'b'.repeat(40), subject: 'plot: build the board artifact', prMerged: false, hostMergeCommit: '' });
    expect(redMainPicker([bundle, at(1)])).toEqual({ pr: 1 });
  });

  it('answers unknown where the first red candidate is a Plot-path commit with a red PR merge above it', () => {
    const plot = candidate({ sha: 'b'.repeat(40), subject: 'plot: book the plan', prMerged: false, hostMergeCommit: '' });
    expect(redMainPicker([at(2), plot])).toBe('unknown');
  });

  it('answers unknown where the first red candidate changes a State: line', () => {
    expect(redMainPicker([at(2), at(1, { touchesState: true })])).toBe('unknown');
  });

  it('reads the list from its end: the oldest is the last element', () => {
    expect(redMainPicker([at(1), at(2)])).toEqual({ pr: 2 });
  });

  it('parses GitHub’s merge-commit subject form', () => {
    const c = candidate({ subject: 'Merge pull request #20 from acme/fix-branch' });
    expect(redMainPicker([c])).toEqual({ pr: 20 });
  });

  it('parses Bitbucket’s merge-commit subject form', () => {
    const c = candidate({ subject: 'Merged in fix-branch (pull request #21)' });
    expect(redMainPicker([c])).toEqual({ pr: 21 });
  });

  it('answers unknown when the candidate touches a State: line', () => {
    expect(redMainPicker([candidate({ touchesState: true })])).toBe('unknown');
  });

  it('answers unknown when the only candidate is green', () => {
    expect(redMainPicker([candidate({ runs: 'green' })])).toBe('unknown');
  });

  it('answers unknown when the host does not read the PR as merged', () => {
    expect(redMainPicker([candidate({ prMerged: false })])).toBe('unknown');
  });

  it('reverting before the bound answers await-repair', () => {
    expect(redMainStep(reading(), record({ state: 'reverting' }), input({ lastGreenRerunSettled: 'green' }))).toBe('await-repair');
  });

  it('reverting past the bound with the last-green re-run pending answers await-repair', () => {
    const answer = redMainStep(
      reading(),
      record({ state: 'reverting', redSince: new Date(Date.parse(AT) - 2 * BOUND).toISOString() }),
      input({ lastGreenRerunSettled: 'pending', pickerAnswer: { pr: 42 } }),
    );
    expect(answer).toBe('await-repair');
  });
});

describe('mergedRevertStep', () => {
  const MERGE = 'm'.repeat(40);

  it('awaits the revert while the settled commit is the older red one', () => {
    expect(mergedRevertStep(reading({ headSha: MERGE, head: 'pending' }), MERGE, 'no')).toBe('await-revert');
  });

  it('exhausts once the settled commit is the merge commit and reads red', () => {
    expect(mergedRevertStep(reading({ headSha: MERGE, settled: { sha: MERGE, state: 'red' } }), MERGE, 'unknown')).toBe('exhausted');
  });

  it('exhausts once the settled commit contains the merge commit', () => {
    expect(mergedRevertStep(reading({ settled: { sha: 'n'.repeat(40), state: 'red' } }), MERGE, 'yes')).toBe('exhausted');
  });

  it('holds with no settled commit, no merge commit, or an unknown ancestry answer', () => {
    expect(mergedRevertStep(null, MERGE, 'yes')).toBe('hold');
    expect(mergedRevertStep(reading({ settled: undefined }), MERGE, 'yes')).toBe('hold');
    expect(mergedRevertStep(reading(), '', 'yes')).toBe('hold');
    expect(mergedRevertStep(reading(), MERGE, 'unknown')).toBe('hold');
  });
});
