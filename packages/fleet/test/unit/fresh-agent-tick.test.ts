import type { EditHoldReading, PrIndexRow } from '@plot-pm/domain';
import { mkdtempSync, writeFileSync, utimesSync, readFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, afterEach } from 'vitest';
import { removeTree as rmTree } from '../rm-tree.ts';

import type { RegisteredTreeReadings } from '@plot-pm/domain/rules/unclaimed';
import type { PortResult } from '@plot-pm/domain';
import type { FreshAgentRecord, FreshAgentRecordStore } from '@plot-pm/domain/ports/fresh-agent-record';
import { ENDING_FILENAME } from '@plot-pm/domain/entities/ending';
import { DECLARATION_FILENAME } from '@plot-pm/domain/entities/declaration';
import { freshAgentRecordFile } from '@plot-pm/domain/adapters/fresh-agent-record/fresh-agent-record-file';
import { endingAskRecordFile } from '@plot-pm/domain/adapters/ending-ask-record/ending-ask-record-file';
import { deskFs } from '@plot-pm/domain/adapters/desk/desk-fs';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import { runLogFixture, type RunLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { PrMergedReading, PrOpenReading, UnpushedReading } from '@plot-pm/domain/rules/ending-action';
import type { CommitReading } from '@plot-pm/domain/rules/sample';
import { deskFixture, deskFixtureCalls } from '@plot-pm/domain/adapters/desk/desk-fixture';
import { questionEscalation, parseQuestionEscalation } from '@plot-pm/domain/rules/question-escalation';

import {
  freshAgentCandidateTrees,
  runFromEndingDetail,
  readFreshAgentCandidates,
  freshAgentDecisions,
  applyFreshAgentDecisions,
  freshAgentLines,
  markerTextFor,
  prMergedReading,
  killedWorkerEndings,
  type KilledWorkerReads,
  EXIT_FILENAME,
  type FreshAgentDecision,
  type FreshAgentPorts,
  type FreshAgentAskReads,
  type FreshAgentCandidateReadings,
  type PathChangedAt,
  editedAfterEndingReading,
} from '../../src/server/entry/registryd.ts';
import { continueOnDesk, type DeskContinuation } from '../../src/shared/continuation.ts';
import {
  startFreshSession,
  freshAgentDeskReads,
  startFreshAgents,
  startNothingDoneReleases,
  killedWorkerReads,
  pathChangedAt,
} from '../../src/server/entry/registryd-main.ts';
import { markerReading } from '../../src/shared/worker-question.ts';
import { agentsFixture } from '@plot-pm/domain/adapters/agents/agents-fixture';

const PLAN = '2026-10-05-a-plan';

const tree = (over: Partial<RegisteredTreeReadings> = {}): RegisteredTreeReadings => ({
  path: '/estate/.worktrees/feature-x',
  branch: 'feature/x',
  isMain: false,
  prunable: false,
  registered: false,
  planNamed: true,
  plan: PLAN,
  dirtyCount: 0,
  ...over,
});

const CORRECTION_FILENAME = 'PLOT-CORRECTION.md';

describe('freshAgentCandidateTrees', () => {
  it('names an unregistered, plan-named, non-main desk', () => {
    expect(freshAgentCandidateTrees([tree()])).toEqual([tree()]);
  });

  it('excludes the main checkout', () => {
    expect(freshAgentCandidateTrees([tree({ isMain: true })])).toEqual([]);
  });

  it('excludes a desk a manifest already names — supervise already sees that one', () => {
    expect(freshAgentCandidateTrees([tree({ registered: true })])).toEqual([]);
  });

  it('excludes a desk no plan names — isUnclaimedTree already sees that one', () => {
    expect(freshAgentCandidateTrees([tree({ planNamed: false })])).toEqual([]);
  });
});

describe('runFromEndingDetail', () => {
  it('reads the run URL and the conclusion out of the shell\'s own sentence', () => {
    const detail =
      'the build failed on each of 2 corrections; the last was: the run at https://github.com/plot-pm/plot/actions/runs/123 for a1b2c3d concluded failure';
    expect(runFromEndingDetail(detail)).toEqual({
      runUrl: 'https://github.com/plot-pm/plot/actions/runs/123',
      conclusion: 'failure',
    });
  });

  it('answers empty strings for a detail that does not hold the sentence', () => {
    expect(runFromEndingDetail('something else entirely')).toEqual({ runUrl: '', conclusion: '' });
  });
});

const answeredRows = (rows: readonly FreshAgentRecord[]): PortResult<readonly FreshAgentRecord[]> => ({
  ok: true,
  value: rows,
});

const emptyStore: Pick<FreshAgentRecordStore, 'rowsFor'> = {
  rowsFor: async () => answeredRows([]),
};

const noHeldFiles = async (): Promise<readonly string[] | null> => [];
const noMarker = async (): Promise<boolean> => false;
const noAsks: FreshAgentAskReads = {
  endingAt: async () => null,
  record: { asked: async () => ({ ok: true, value: false }) },
  prMerged: async () => 'unanswerable',
  commitBeyondClaim: async () => 'unanswerable',
  prOpen: async () => 'unanswerable',
  unpushedCommits: async () => 'unanswerable',
  editHeld: async () => false,
  pathChangedAt: async () => 'no-time',
};

const endingFile = (reason: string, detail = '') =>
  JSON.stringify({ reason, actor: 'agent', branch: 'feature/x', detail });

describe('readFreshAgentCandidates', () => {
  it('reads the ending reason off the desk', async () => {
    const deskFile = (worktree: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('corrections-spent') : null;
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.ending).toBe('corrections-spent');
  });

  it('reads null where no ending file was written — the tick writes a killed worker\'s ending before it reads', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.ending).toBeNull();
  });

  it('reads null where an ending file exists and does not parse', async () => {
    const deskFile = (worktree: string, name: string) => (name === ENDING_FILENAME ? 'not json' : null);
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.ending).toBeNull();
  });

  it('reads the corrections file text verbatim', async () => {
    const deskFile = (worktree: string, name: string) =>
      name === CORRECTION_FILENAME ? '## Correction 1 of 2\n\n' : null;
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.correctionsText).toContain('Correction 1 of 2');
  });

  it('a missing corrections file reads as empty text, never a failure', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.correctionsText).toBe('');
  });

  it('counts the rows the store answers for this branch', async () => {
    const store: Pick<FreshAgentRecordStore, 'rowsFor'> = {
      rowsFor: async (plan, branch) =>
        answeredRows(
          plan === PLAN && branch === 'feature/x'
            ? [{ plan, branch, worktree: tree().path, at: '2026-10-05T12:00:00.000Z', runUrl: '' }]
            : [],
        ),
    };
    const [reading] = await readFreshAgentCandidates([tree()], () => null, store, noHeldFiles, noMarker, noAsks);
    expect(reading?.priorFreshSessions).toBe(1);
  });

  it('an unanswerable store reads as zero, never as a session already run', async () => {
    const failedStore: Pick<FreshAgentRecordStore, 'rowsFor'> = {
      rowsFor: async () => ({ ok: false, why: 'failed' }),
    };
    const [reading] = await readFreshAgentCandidates([tree()], () => null, failedStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.priorFreshSessions).toBe(0);
  });

  it('reads the detail the ending carries', async () => {
    const deskFile = (worktree: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('run-limit', 'Slice max runs reached: 5') : null;
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.detail).toBe('Slice max runs reached: 5');
  });

  it('reads no ending for a desk whose checked-out branch does not match the ending file\'s own branch — finding 2 of #1843', async () => {
    // The ending file names 'feature/old' — a branch a prior worker on this
    // worktree held — while the tree checked out now is 'feature/x', per
    // tree()'s default. endingAsksFreshStart (ending-action.ts) already
    // guards this exact mismatch with `ending.ending.branch !== branch`;
    // readFreshAgentCandidates carries no equivalent check.
    const deskFile = (worktree: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('corrections-spent').replace('feature/x', 'feature/old') : null;
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.ending).toBeNull();
  });
});

describe('freshAgentDecisions', () => {
  it('decides start-fresh and composes an answer for a first spent budget', () => {
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'corrections-spent',
          refusedAssignment: '',
          correctionsText: '## Correction 1 of 2\n\n',
          runUrl: 'https://github.com/plot-pm/plot/actions/runs/123',
          conclusion: 'failure',
          detail: '',
          priorFreshSessions: 0,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
          commitBeyondClaim: 'unanswerable',
          prOpen: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('start-fresh');
    expect(decision?.answer).toContain('Correction 1 of 2');
    expect(decision?.answer).toContain('https://github.com/plot-pm/plot/actions/runs/123');
  });

  it('decides needs-a-person and composes no answer on a second spent budget', () => {
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'corrections-spent',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 1,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
          commitBeyondClaim: 'unanswerable',
          prOpen: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('needs-a-person');
    expect(decision?.answer).toBe('');
  });

  it('leaves every other ending alone', () => {
    // `spent` is a finding about the agent, not a stranded session: no row
    // of the table answers it.
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'spent',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 0,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
          commitBeyondClaim: 'unanswerable',
          prOpen: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('leave');
    expect(decision?.answer).toBe('');
  });

  it('decides start-fresh for a first turn-limit ending, with a turn-limit answer rather than the corrections wording', () => {
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'turn-limit',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 0,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('start-fresh');
    expect(decision?.answer).toContain('Agent max turns');
    expect(decision?.answer).not.toContain('correction budget');
  });

  it('decides needs-a-person on a second turn-limit ending for the same slice', () => {
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'turn-limit',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 1,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('needs-a-person');
    expect(decision?.answer).toBe('');
  });

  it('a slice that already spent its fresh session on corrections-spent answers needs-a-person on a later turn-limit', () => {
    // THE CROSS-RULE COMPOSITION THE BRIEF NAMES: two separate allowances must
    // not let one slice start two fresh sessions. `priorFreshSessions` counts
    // every fresh session this slice had regardless of which ending earned
    // it, so a turn-limit reading after a corrections-spent fresh session
    // already carries `priorFreshSessions: 1` and must not re-earn a second.
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'turn-limit',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 1,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('needs-a-person');
  });

  it('a slice that already spent its fresh session on turn-limit answers needs-a-person on a later corrections-spent', () => {
    const [decision] = freshAgentDecisions(
      [
        {
          plan: PLAN,
          escalated: false,
          branch: 'feature/x',
          worktree: tree().path,
          ending: 'corrections-spent',
          refusedAssignment: '',
          correctionsText: '',
          runUrl: '',
          conclusion: '',
          detail: '',
          priorFreshSessions: 1,
          heldFiles: [],
          endingAt: '',
          endingAsked: false,
          prMerged: 'unanswerable',
        },
      ],
      2,
    );
    expect(decision?.verdict).toBe('needs-a-person');
  });

  const needsPersonReading = (ending: FreshAgentCandidateReadings['ending'], priorFreshSessions: number): FreshAgentCandidateReadings => ({
    plan: PLAN,
    escalated: false,
    branch: 'feature/x',
    worktree: tree().path,
    ending,
    refusedAssignment: '',
    correctionsText: '',
    runUrl: '',
    conclusion: '',
    detail: 'the detail',
    priorFreshSessions,
    heldFiles: [],
    endingAt: '',
    endingAsked: false,
    prMerged: 'unanswerable',
    freeWait: false,
    editHeld: false,
    editedAfterEnding: false,
  });

  it('answers needs-a-person for after-prompt holding-work, corrections-spent and turn-limit on their second reach, together with the five outright reasons — no row keyed on ending alone', () => {
    // A TABLE, SO A ROW KEYED LOOSELY ON `ending` ALONE (ignoring
    // `priorFreshSessions`) FAILS HERE RATHER THAN IN PRODUCTION:
    // after-prompt holding-work, corrections-spent and turn-limit need one
    // prior fresh session to reach needs-a-person; the five outright reasons
    // need none.
    const earnedFirst = (['holding-work', 'corrections-spent', 'turn-limit'] as const).map((ending) =>
      needsPersonReading(ending, 1),
    );
    const outright = (['blocked', 'spend-limit', 'unstarted', 'run-limit', 'checks-unanswered'] as const).map((ending) =>
      needsPersonReading(ending, 0),
    );
    const decisions = freshAgentDecisions([...earnedFirst, ...outright], 2);
    expect(decisions.map((d) => d.verdict)).toEqual(Array(decisions.length).fill('needs-a-person'));
    expect(decisions.map((d) => d.escalate)).toEqual(Array(decisions.length).fill(true));
    expect(decisions.every((d) => d.markerText !== '')).toBe(true);
  });
});

describe('readFreshAgentCandidates, the marker and the plan', () => {
  it('reads a worktree the marker reader names as already escalated', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, async () => true, noAsks);
    expect(reading?.escalated).toBe(true);
  });

  it('reads a worktree with no marker as not escalated', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.escalated).toBe(false);
  });

  it('reads escalated off the marker even where a stale blocked declaration says otherwise — a declaration is no longer the source', async () => {
    // THE BUG A DECLARATION-BASED READ WOULD HIDE: a run-limit desk from
    // before this change may hold a `status: 'ok'` declaration (or none at
    // all) and still need a marker written for the first time.
    const deskFile = (_worktree: string, name: string) =>
      name === 'PLOT-DECLARATION.md' ? JSON.stringify({ branch: 'feature/x', status: 'ok' }) : null;
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, async () => true, noAsks);
    expect(reading?.escalated).toBe(true);
  });

  it('carries the plan the tree names', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.plan).toBe(PLAN);
  });

  it('reads an empty plan where the tree names none', async () => {
    const [reading] = await readFreshAgentCandidates([tree({ plan: undefined })], () => null, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.plan).toBe('');
  });
});

const spentReading = (over: Partial<FreshAgentCandidateReadings> = {}): FreshAgentCandidateReadings => ({
  plan: PLAN,
  branch: 'feature/x',
  worktree: '/estate/.worktrees/feature-x',
  ending: 'corrections-spent',
  refusedAssignment: '',
  correctionsText: '## Correction 1 of 2\n\nCI reported: x\n',
  runUrl: 'https://github.com/plot-pm/plot/actions/runs/123',
  conclusion: 'failure',
  detail: '',
  priorFreshSessions: 0,
  escalated: false,
  heldFiles: [],
  unpushedCommits: 'unanswerable',
  endingAt: '',
  endingAsked: false,
  prMerged: 'unanswerable',
  commitBeyondClaim: 'unanswerable',
  prOpen: 'unanswerable',
  freeWait: false,
  editHeld: false,
  editedAfterEnding: false,
  ...over,
});

describe('a quiet ending and a killed worker\'s supervisor ending', () => {
  const supervisorEnding = JSON.stringify({
    reason: 'unreadable',
    actor: 'supervisor',
    branch: 'feature/x',
    detail: 'the worker exited 143 and wrote no ending',
  });
  const killed = async (over: Partial<FreshAgentCandidateReadings> = {}) => {
    const deskFile = (_w: string, name: string) => (name === ENDING_FILENAME ? supervisorEnding : null);
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.ending).toBe('unreadable');
    return { ...reading!, ...over };
  };

  it('starts a fresh session for a first quiet ending whose branch holds a commit beyond its claim', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'quiet', commitBeyondClaim: 'yes' })], 2);
    expect(decision?.verdict).toBe('start-fresh');
    expect(decision?.answer).toContain('ended mid-session');
  });

  it('releases the claim of a quiet ending whose branch holds nothing', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'quiet', commitBeyondClaim: 'no', prOpen: false })], 2);
    expect(decision).toMatchObject({ verdict: 'release-claim', releaseBranch: 'feature/x' });
  });

  it('starts a fresh session for a killed worker whose branch holds a commit beyond its claim', async () => {
    const [decision] = freshAgentDecisions([await killed({ commitBeyondClaim: 'yes', prMerged: 'not-merged' })], 2);
    expect(decision?.verdict).toBe('start-fresh');
  });

  it('asks a person when a killed worker follows a spent fresh session', async () => {
    const [decision] = freshAgentDecisions([await killed({ commitBeyondClaim: 'yes', priorFreshSessions: 1 })], 2);
    expect(decision?.verdict).toBe('needs-a-person');
  });

  it('leaves a killed worker whose PR merged', async () => {
    const [decision] = freshAgentDecisions([await killed({ commitBeyondClaim: 'yes', prMerged: 'merged' })], 2);
    expect(decision?.verdict).toBe('leave');
  });

  it('never releases the claim on a failed read of the branch — absent is not false', async () => {
    const [decision] = freshAgentDecisions([await killed({ commitBeyondClaim: 'unanswerable', prOpen: 'unanswerable' })], 2);
    expect(decision?.verdict).toBe('start-fresh');
  });

  it('asks a person on a second quiet ending, with the second-fresh-session marker', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'quiet', commitBeyondClaim: 'yes', priorFreshSessions: 1 })], 2);
    expect(decision).toMatchObject({ verdict: 'needs-a-person', escalate: true });
    expect(decision?.markerText).toContain('already had its one fresh session (quiet)');
  });

  it('starts nothing for a desk whose PLOT-BLOCKED marker is still open — the question stays the person\'s', () => {
    for (const ending of ['bound', 'unreadable', 'quiet'] as const) {
      const [decision] = freshAgentDecisions([spentReading({ ending, commitBeyondClaim: 'yes', escalated: true })], 2);
      expect(decision, ending).toMatchObject({ verdict: 'leave', escalate: false, answer: '', releaseBranch: '' });
    }
  });
});

describe('killedWorkerEndings', () => {
  const desk = (files: Record<string, string>) => (_w: string, name: string) => files[name] ?? null;
  const PID = '.plot-worker.pid';
  const found = (over: Partial<KilledWorkerReads> = {}) => {
    const calls: string[] = [];
    const reads: KilledWorkerReads = {
      deskDead: async () => (calls.push('deskDead'), { dead: true }),
      commitBeyondClaim: async () => (calls.push('commit'), 'yes' as const),
      prState: async () => (calls.push('prState'), { ok: true as const, value: null }),
      hasPr: new Set<string>(),
      ...over,
    };
    return { calls, reads };
  };

  it('names the ending a candidate desk owes for a non-zero exit with no ending and no live loop', async () => {
    const owed = await killedWorkerEndings([tree()], desk({ [EXIT_FILENAME]: '143' }), () => false, found().reads);
    expect(owed).toEqual([
      {
        worktree: tree().path,
        ending: {
          reason: 'unreadable',
          actor: 'supervisor',
          branch: 'feature/x',
          detail: 'the worker exited 143 and wrote no ending',
          refusedAssignment: '',
          resumeId: '',
        },
      },
    ]);
  });

  it('makes no dead-desk, git or host ask for a non-zero exit', async () => {
    const { calls, reads } = found();
    await killedWorkerEndings([tree()], desk({ [EXIT_FILENAME]: '143' }), () => false, reads);
    expect(calls).toEqual([]);
  });

  it('owes nothing for a stopped desk, a desk cut by hand, a clean exit with no launch record or a live loop', async () => {
    const stopped = JSON.stringify({ reason: 'stopped', actor: 'operator', branch: 'feature/x', detail: 'plot-dispatch --stop' });
    const { calls, reads } = found();
    expect(await killedWorkerEndings([tree()], desk({ [EXIT_FILENAME]: '143', [ENDING_FILENAME]: stopped }), () => false, reads)).toEqual([]);
    expect(await killedWorkerEndings([tree()], desk({}), () => false, reads)).toEqual([]);
    expect(await killedWorkerEndings([tree()], desk({ [EXIT_FILENAME]: '0' }), () => false, reads)).toEqual([]);
    expect(await killedWorkerEndings([tree()], desk({ [EXIT_FILENAME]: '143' }), () => true, reads)).toEqual([]);
    expect(await killedWorkerEndings([tree()], desk({ [PID]: '4242' }), () => true, reads)).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('asks about the loop only for a desk whose ending file is absent', async () => {
    const asked: string[] = [];
    await killedWorkerEndings([tree()], desk({ [ENDING_FILENAME]: endingFile('bound') }), (w) => {
      asked.push(w);
      return false;
    }, found().reads);
    expect(asked).toEqual([]);
  });

  it('owes an ending for a launched dead desk with work and no pull request, whether the exit is 0 or missing', async () => {
    for (const files of [{ [PID]: '4242\n', [EXIT_FILENAME]: '0' }, { [PID]: '4242' }]) {
      const { calls, reads } = found();
      const owed = await killedWorkerEndings([tree()], desk(files), () => false, reads);
      expect(owed.map((o) => o.ending.detail)).toEqual([
        EXIT_FILENAME in files
          ? 'the worker exited 0 and wrote no ending; its branch holds work and no pull request'
          : 'the worker left no exit record and no ending; its branch holds work and no pull request',
      ]);
      expect(calls).toEqual(['deskDead', 'commit', 'prState']);
    }
  });

  it('stops at the first reading that composes nothing', async () => {
    const files = desk({ [PID]: '4242' });
    const live = found({ deskDead: async () => ({ dead: false, why: 'live' }) });
    expect(await killedWorkerEndings([tree()], files, () => false, live.reads)).toEqual([]);
    expect(live.calls).toEqual([]);
    for (const answer of ['no', 'unanswerable'] as const) {
      const noWork = found({ commitBeyondClaim: async () => (noWork.calls.push('commit'), answer) });
      expect(await killedWorkerEndings([tree()], files, () => false, noWork.reads)).toEqual([]);
      expect(noWork.calls).toEqual(['deskDead', 'commit']);
    }
  });

  it('owes nothing when the host answers a pull request in any state, or fails', async () => {
    const files = desk({ [PID]: '4242' });
    for (const state of ['OPEN', 'MERGED', 'CLOSED']) {
      const { reads } = found({ prState: async () => ({ ok: true as const, value: { state } as never }) });
      expect(await killedWorkerEndings([tree()], files, () => false, reads), state).toEqual([]);
    }
    const failed = found({ prState: async () => ({ ok: false as const, error: 'boom' } as never) });
    expect(await killedWorkerEndings([tree()], files, () => false, failed.reads)).toEqual([]);
  });

  it('asks the host once for a launch that has a pull request, and again after a failed call', async () => {
    const files = desk({ [PID]: '4242' });
    let asked = 0;
    const open = found({ prState: async () => (asked++, { ok: true as const, value: { state: 'OPEN' } as never }) });
    await killedWorkerEndings([tree()], files, () => false, open.reads);
    await killedWorkerEndings([tree()], files, () => false, open.reads);
    expect(asked).toBe(1);
    // A NEW LAUNCH WRITES A NEW PID, so it is a new key.
    await killedWorkerEndings([tree()], desk({ [PID]: '4343' }), () => false, open.reads);
    expect(asked).toBe(2);

    let failedAsks = 0;
    const failing = found({ prState: async () => (failedAsks++, { ok: false as const, error: 'boom' } as never) });
    await killedWorkerEndings([tree()], files, () => false, failing.reads);
    await killedWorkerEndings([tree()], files, () => false, failing.reads);
    expect(failedAsks).toBe(2);
  });
});

describe('the holding-work readings and decisions', () => {
  const holdingFile = (refusedAssignment: string) =>
    JSON.stringify({ reason: 'holding-work', actor: 'agent', branch: 'feature/x', detail: '', refusedAssignment });

  it('reads the refused assignment off the ending', async () => {
    const deskFile = (_w: string, name: string) => (name === ENDING_FILENAME ? holdingFile('feature/y') : null);
    const [reading] = await readFreshAgentCandidates([tree()], deskFile, emptyStore, noHeldFiles, noMarker, noAsks);
    expect(reading?.refusedAssignment).toBe('feature/y');
  });

  it('reads the held files the desk reports', async () => {
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, async () => ['a.ts'], noMarker, noAsks);
    expect(reading?.heldFiles).toEqual(['a.ts']);
  });

  it('composes the held-work answer, naming each held file, for an after-prompt holding-work', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'holding-work', heldFiles: ['a.ts'] })], 2);
    expect(decision?.verdict).toBe('start-fresh');
    expect(decision?.answer).toMatch(/^- a\.ts$/m);
    expect(decision?.answer).not.toContain('correction budget');
  });

  it('a take-up holding-work gives release-claim, no answer, and no start', async () => {
    const reading = spentReading({ ending: 'holding-work', refusedAssignment: 'feature/y', heldFiles: ['a.ts'] });
    const decisions = freshAgentDecisions([reading], 2);
    expect(decisions.map((d) => [d.verdict, d.answer, d.escalate])).toEqual([['release-claim', '', false]]);
    const { starts, releases, calls, ports } = rig(started);
    expect(await applyFreshAgentDecisions(decisions, ports)).toEqual([]);
    expect(releases).toEqual([]);
    expect(starts).toEqual([]);
    expect(calls.blockedMarkers).toEqual([]);
  });
});

describe('an edit-held desk', () => {
  const holding = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('holding-work') : null);

  it('answers leave for an after-prompt holding-work desk a person holds, and starts nothing', async () => {
    const { tickOver, world, starts, releases, calls } = rig(started);
    world.heldFiles = ['a.ts'];
    world.editHeld = true;
    expect(await tickOver(holding)).toEqual([]);
    expect(starts).toEqual([]);
    expect(releases).toEqual([]);
    expect(calls.blockedMarkers).toEqual([]);
  });

  it('starts a fresh agent on the same desk once the hold is lifted', async () => {
    const { tickOver, world, starts } = rig(started);
    world.heldFiles = ['a.ts'];
    await tickOver(holding);
    expect(starts.map((s) => s.branch)).toEqual(['feature/x']);
  });

  it('decides leave with no answer, no marker and no release before the ending is asked', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'holding-work', heldFiles: ['a.ts'], editHeld: true })], 2);
    expect(decision).toMatchObject({ verdict: 'leave', answer: '', escalate: false, markerText: '', releaseBranch: '' });
  });

  it('reads the hold for each candidate branch', async () => {
    const asked: string[] = [];
    const [reading] = await readFreshAgentCandidates([tree()], () => null, emptyStore, noHeldFiles, noMarker, {
      ...noAsks,
      editHeld: async (branch) => (asked.push(branch), true),
    });
    expect(reading?.editHeld).toBe(true);
    expect(asked).toEqual([tree().branch]);
  });
});

describe('a desk edited after its ending', () => {
  const holding = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('holding-work') : null);
  const after = Date.parse('2026-10-05T11:30:00.000Z');

  it.each([
    ['an after-prompt holding-work', holding],
    ['a bound', boundDesk()],
  ])('starts no session and writes no marker for %s desk whose dirty file changed after the ending', async (_name, desk) => {
    const { tickOver, world, starts, releases, calls } = rig(started);
    world.heldFiles = ['a.ts'];
    world.commitBeyondClaim = 'yes';
    world.pathChangedAt = async () => after;
    expect(await tickOver(desk)).toEqual([]);
    expect(starts).toEqual([]);
    expect(releases).toEqual([]);
    expect(calls.blockedMarkers).toEqual([]);
  });

  it('starts no session where a dirty path could not be read', async () => {
    const { tickOver, world, starts } = rig(started);
    world.heldFiles = ['a.ts'];
    world.pathChangedAt = async () => 'unreadable';
    expect(await tickOver(holding)).toEqual([]);
    expect(starts).toEqual([]);
  });

  it('starts no session where the ending file\'s time could not be read', async () => {
    const { tickOver, world, starts } = rig(started);
    world.heldFiles = ['a.ts'];
    world.endingAt = null;
    expect(await tickOver(holding)).toEqual([]);
    expect(starts).toEqual([]);
  });

  it('reads no path time for an ending whose row does not read the answer', async () => {
    const { tickOver, world, starts } = rig(started);
    const asked: string[] = [];
    world.heldFiles = ['a.ts'];
    world.pathChangedAt = async (_w, path) => (asked.push(path), after);
    await tickOver(spentDesk());
    expect(asked).toEqual([]);
    expect(starts).toHaveLength(1);
  });

  describe('on a real desk', () => {
    const ENDED = new Date('2026-10-05T11:00:00.000Z');
    const desk = () => {
      const home = mkdtempSync(join(tmpdir(), 'plot-edited-desk-'));
      homes.push(home);
      writeFileSync(join(home, ENDING_FILENAME), endingFile('holding-work'));
      utimesSync(join(home, ENDING_FILENAME), ENDED, ENDED);
      return home;
    };
    const tickOn = async (home: string, held: readonly string[]) => {
      const { tickOver, world, starts } = rig(started);
      world.heldFiles = held;
      world.endingAt = ENDED.toISOString();
      world.pathChangedAt = pathChangedAt;
      await tickOver(holding, home);
      return starts;
    };

    it('starts no session where the dirty file changed after the ending file', async () => {
      const home = desk();
      writeFileSync(join(home, 'a.ts'), 'edited\n');
      utimesSync(join(home, 'a.ts'), new Date(ENDED.getTime() + 60_000), new Date(ENDED.getTime() + 60_000));
      expect(await tickOn(home, ['a.ts'])).toEqual([]);
    });

    it('starts the session where the dirty file predates the ending file', async () => {
      const home = desk();
      writeFileSync(join(home, 'a.ts'), 'left\n');
      utimesSync(join(home, 'a.ts'), new Date(ENDED.getTime() - 60_000), new Date(ENDED.getTime() - 60_000));
      expect((await tickOn(home, ['a.ts'])).map((s) => s.branch)).toEqual(['feature/x']);
    });

    it('starts the session where the only change is a deletion made before the ending', async () => {
      const home = desk();
      mkdirSync(join(home, 'src'));
      const before = new Date(ENDED.getTime() - 60_000);
      utimesSync(join(home, 'src'), before, before);
      expect(await pathChangedAt(home, 'src/gone.ts')).toBe(before.getTime());
      expect((await tickOn(home, ['src/gone.ts'])).map((s) => s.branch)).toEqual(['feature/x']);
    });

    it('starts no session where a deletion moved its parent directory after the ending', async () => {
      const home = desk();
      mkdirSync(join(home, 'src'));
      const later = new Date(ENDED.getTime() + 60_000);
      utimesSync(join(home, 'src'), later, later);
      expect(await tickOn(home, ['src/gone.ts'])).toEqual([]);
    });

    it('reads no time for a deleted path whose nearest parent is the desk root', async () => {
      expect(await pathChangedAt(desk(), 'gone.ts')).toBe('no-time');
    });

    it('reads a rename\'s new path and an unquoted path', async () => {
      const home = desk();
      writeFileSync(join(home, 'b c.ts'), 'x\n');
      utimesSync(join(home, 'b c.ts'), ENDED, ENDED);
      expect(await pathChangedAt(home, 'a.ts -> "b c.ts"')).toBe(ENDED.getTime());
    });
  });
});

describe('editedAfterEndingReading', () => {
  const ending = '2026-10-05T11:00:00.000Z';
  const at = (iso: string) => Date.parse(iso);

  it('answers true where any path changed after the ending, even beside an unreadable one', () => {
    expect(editedAfterEndingReading(ending, [at('2026-10-05T10:00:00.000Z'), 'unreadable', at('2026-10-05T11:00:00.001Z')])).toBe(true);
  });

  it('answers false where every path changed at or before the ending, or had no time to read', () => {
    expect(editedAfterEndingReading(ending, [at(ending), 'no-time'])).toBe(false);
  });

  it('compares a path time at the ending time\'s whole-millisecond precision', () => {
    expect(editedAfterEndingReading(ending, [at(ending) + 0.7])).toBe(false);
    expect(editedAfterEndingReading(ending, [at(ending) + 1])).toBe(true);
  });

  it('answers unanswerable for an unreadable path, an unread ending time and an unparseable one', () => {
    expect(editedAfterEndingReading(ending, ['unreadable'])).toBe('unanswerable');
    expect(editedAfterEndingReading(null, [at('2026-10-05T10:00:00.000Z')])).toBe('unanswerable');
    expect(editedAfterEndingReading('not a time', ['no-time'])).toBe('unanswerable');
  });

  it('answers false for a desk that listed no path, whatever the ending time', () => {
    expect(editedAfterEndingReading(null, [])).toBe(false);
  });
});

describe('the tick over a holding-work desk whose pull request merged', () => {
  const holdingDesk = () => (_w: string, name: string) =>
    name === ENDING_FILENAME
      ? JSON.stringify({ reason: 'holding-work', actor: 'agent', branch: 'feature/x', detail: '', refusedAssignment: '' })
      : null;

  it('asks the host prMerged, and writes no marker and starts nothing for a merged, clean desk', async () => {
    const { world, tickOver, starts, calls } = rig(started);
    world.merged = 'merged';
    world.heldFiles = [];
    expect(await tickOver(holdingDesk())).toEqual([]);
    expect(world.mergedAsks).toBe(1);
    expect(starts).toEqual([]);
    expect(calls.blockedMarkers).toEqual([]);
  });

  it('keeps today\'s answer for a merged desk that holds a file', async () => {
    const { world, tickOver, starts } = rig(started);
    world.merged = 'merged';
    world.heldFiles = ['a.ts'];
    const applied = await tickOver(holdingDesk());
    expect(applied.map((a) => a.outcome)).toEqual(['started']);
    expect(starts).toHaveLength(1);
  });

  it('keeps today\'s answer for a merged desk whose held-files read failed', async () => {
    const { world, tickOver, starts } = rig(started);
    world.merged = 'merged';
    world.heldFiles = null;
    const applied = await tickOver(holdingDesk());
    expect(applied.map((a) => a.outcome)).toEqual(['started']);
    expect(starts).toHaveLength(1);
  });
});

describe('freshAgentDecisions, escalation', () => {
  it('escalates a second spent budget once and not again after the declaration exists', () => {
    const [first] = freshAgentDecisions([spentReading({ priorFreshSessions: 1 })], 2);
    const [second] = freshAgentDecisions([spentReading({ priorFreshSessions: 1, escalated: true })], 2);
    expect(first?.escalate).toBe(true);
    expect(second?.verdict).toBe('needs-a-person');
    expect(second?.escalate).toBe(false);
  });

  it('never escalates a first spent budget or an ending that stays leave', () => {
    const decisions = freshAgentDecisions(
      [spentReading(), spentReading({ ending: 'spent', priorFreshSessions: 3 })],
      2,
    );
    expect(decisions.map((d) => d.escalate)).toEqual([false, false]);
  });

  it('escalates outright for unstarted, with no prior fresh session needed', () => {
    const [decision] = freshAgentDecisions([spentReading({ ending: 'unstarted', detail: 'exit 1' })], 2);
    expect(decision?.verdict).toBe('needs-a-person');
    expect(decision?.escalate).toBe(true);
    expect(decision?.markerText).toContain('never ran a slice');
  });
});

/** Every directory `rig` created, removed by its exact name after each test. */
const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmTree(home);
});

/** A tick's worth of the real record in a private directory, with fake continue and desk ports. */
const rig = (continues: (input: Parameters<FreshAgentPorts['start']>[0]) => Promise<DeskContinuation>) => {
  const home = mkdtempSync(join(tmpdir(), 'plot-fresh-tick-'));
  homes.push(home);
  const record = freshAgentRecordFile({ home });
  const asks = endingAskRecordFile({ home });
  /** What the tick reads of the ending's time and the host; a test changes them between ticks. */
  const world: {
    endingAt: string | null;
    merged: PrMergedReading;
    mergedAsks: number;
    commitBeyondClaim: CommitReading;
    prOpen: PrOpenReading;
    heldFiles: readonly string[] | null;
    unpushed: UnpushedReading;
    workAsks: number;
    editHeld: boolean;
    pathChangedAt: (worktree: string, path: string) => Promise<PathChangedAt>;
  } = {
    endingAt: '2026-10-05T11:00:00.000Z',
    merged: 'not-merged',
    mergedAsks: 0,
    commitBeyondClaim: 'no',
    prOpen: false,
    heldFiles: [],
    unpushed: 'none',
    workAsks: 0,
    editHeld: false,
    pathChangedAt: async () => Date.parse('2026-10-05T10:00:00.000Z'),
  };
  const starts: { branch: string; answer: string }[] = [];
  const releases: string[] = [];
  // MUTATED AFTER EACH WRITE, so a marker written on tick N makes tick N+1's
  // read see `escalated: true` — the same no-overwrite behaviour a real
  // `PLOT-BLOCKED.md` file gives through `hasMarker`.
  const markedWorktrees = new Set<string>();
  const calls = deskFixtureCalls();
  const runLog = runLogFixture();
  const ports: FreshAgentPorts = {
    record,
    asks,
    desk: {
      writeBlockedMarker: async (worktree, text) => {
        const result = await deskFixture({ markedWorktrees: [...markedWorktrees], calls }).writeBlockedMarker(worktree, text);
        markedWorktrees.add(worktree);
        return result;
      },
    },
    runLog,
    now: () => new Date('2026-10-05T12:00:00.000Z'),
    start: async (input) => {
      starts.push({ branch: input.branch, answer: input.answer });
      return continues(input);
    },
    release: async (branch) => {
      releases.push(branch);
      return { released: true, detail: `released ${branch}` };
    },
  };
  /** One tick over one desk: read through the real record, decide, apply. */
  const tickOver = async (deskFile: (worktree: string, name: string) => string | null, path = tree().path) => {
    const readings = await readFreshAgentCandidates(
      freshAgentCandidateTrees([tree({ path })]),
      deskFile,
      record,
      async () => world.heldFiles,
      async (worktree) => markedWorktrees.has(worktree),
      {
        endingAt: async () => world.endingAt,
        record: asks,
        prMerged: async () => {
          world.mergedAsks += 1;
          return world.merged;
        },
        commitBeyondClaim: async () => {
          world.workAsks += 1;
          return world.commitBeyondClaim;
        },
        prOpen: async () => {
          world.workAsks += 1;
          return world.prOpen;
        },
        unpushedCommits: async () => world.unpushed,
        editHeld: async () => world.editHeld,
        pathChangedAt: (worktree, path) => world.pathChangedAt(worktree, path),
      },
    );
    return applyFreshAgentDecisions(freshAgentDecisions(readings, 2), ports);
  };
  return { record, asks, world, ports, calls, markedWorktrees, starts, releases, tickOver, runLog };
};

const boundDesk = (reason: 'bound' | 'unreadable' | 'quiet' = 'bound') => (_worktree: string, name: string) =>
  name === ENDING_FILENAME ? endingFile(reason) : null;

const spentDesk = () => (_worktree: string, name: string) => {
  if (name === ENDING_FILENAME) {
    return endingFile(
      'corrections-spent',
      'the build failed on each of 2 corrections; the last was: the run at https://github.com/plot-pm/plot/actions/runs/123 for a1b2c3d concluded failure',
    );
  }
  if (name === CORRECTION_FILENAME) return '## Correction 1 of 2\n\nCI reported: gate\n';
  return null;
};

const started = (input: { beforeStart: () => Promise<boolean> }): Promise<DeskContinuation> =>
  input.beforeStart().then((ok) =>
    ok
      ? { kind: 'started', pid: '4242', previousPid: '', prompt: '/p', log: '/l' }
      : { kind: 'failed', error: 'stopped' },
  );

describe('the tick starts one fresh session through continue', () => {
  it('starts one continue with the composed answer for a spent desk', async () => {
    const { starts, tickOver, runLog } = rig(started);
    const applied = await tickOver(spentDesk());
    expect(applied.map((a) => a.outcome)).toEqual(['started']);
    expect(starts).toHaveLength(1);
    expect(starts[0]?.branch).toBe('feature/x');
    expect(starts[0]?.answer).toContain('CI reported: gate');
    expect(starts[0]?.answer).toContain('https://github.com/plot-pm/plot/actions/runs/123');
    expect(runLog.lines).toHaveLength(1);
    expect(runLog.lines[0]).toMatchObject({ branch: 'feature/x', step: 'fresh-agent', outcome: 'moved' });
  });

  it('starts none on the next tick once the start is recorded, and writes a marker asking a person', async () => {
    const { starts, calls, tickOver } = rig(started);
    await tickOver(spentDesk());
    const second = await tickOver(spentDesk());
    expect(starts).toHaveLength(1);
    expect(second.map((a) => a.outcome)).toEqual(['escalated']);
    expect(calls.blockedMarkers).toEqual([
      { worktree: tree().path, text: expect.stringContaining('already had its one fresh session') },
    ]);
  });

  it('writes the marker once: a desk the marker already names gets a second-tick no-op with the text unchanged', async () => {
    const { starts, calls, tickOver } = rig(started);
    await tickOver(spentDesk());
    await tickOver(spentDesk());
    const third = await tickOver(spentDesk());
    expect(third).toEqual([]);
    expect(calls.blockedMarkers).toHaveLength(1);
    expect(starts).toHaveLength(1);
  });

  it('a tick that throws after the record write leaves one row and the next tick starts none', async () => {
    let calls = 0;
    const { record, starts, tickOver } = rig(async (input) => {
      calls += 1;
      await input.beforeStart();
      throw new Error('the spawn died after the record was written');
    });
    const first = await tickOver(spentDesk());
    expect(first.map((a) => a.outcome)).toEqual(['threw']);
    const rows = await record.rowsFor(PLAN, 'feature/x');
    expect(rows.ok && rows.value.length).toBe(1);
    await tickOver(spentDesk());
    expect(calls).toBe(1);
    expect(starts).toHaveLength(1);
  });

  it('records nothing and reports the reason where continue refuses the desk', async () => {
    const { record, tickOver } = rig(async () => ({
      kind: 'refused',
      status: 409,
      reason: 'no-manifest',
      detail: 'no manifest names /estate/.worktrees/feature-x',
    }));
    const applied = await tickOver(spentDesk());
    expect(applied).toEqual([
      {
        branch: 'feature/x',
        outcome: 'refused',
        detail: 'continue refused (no-manifest): no manifest names /estate/.worktrees/feature-x',
      },
    ]);
    const rows = await record.rowsFor(PLAN, 'feature/x');
    expect(rows.ok && rows.value.length).toBe(0);
  });

  it('reports a failed start and a failed record write', async () => {
    const failed = rig(async () => ({ kind: 'failed', error: 'cannot write the prompt' }));
    expect((await failed.tickOver(spentDesk())).map((a) => a.outcome)).toEqual(['start-failed']);

    const stopped = rig(started);
    stopped.ports.record = { append: async () => ({ ok: false, why: 'failed' }) };
    expect((await stopped.tickOver(spentDesk())).map((a) => a.outcome)).toEqual(['start-failed']);
  });

  it('reports a marker that could not be written', async () => {
    const { ports, tickOver } = rig(started);
    ports.desk = { writeBlockedMarker: async () => ({ ok: false, why: 'failed' }) };
    await tickOver(spentDesk());
    expect((await tickOver(spentDesk())).map((a) => a.outcome)).toEqual(['escalation-failed']);
  });

  it('starts nothing but writes a marker for an unstarted desk — it asks a person outright, with no fresh session first', async () => {
    const { starts, calls, tickOver } = rig(started);
    const applied = await tickOver((_w, name) => (name === ENDING_FILENAME ? endingFile('unstarted', 'exit 1: boom') : null));
    expect(applied.map((a) => a.outcome)).toEqual(['escalated']);
    expect(starts).toEqual([]);
    expect(calls.blockedMarkers).toHaveLength(1);
    expect(calls.blockedMarkers[0]?.text).toContain('never ran a slice');
  });

  it('writes a marker for an unstarted desk that the real questionEscalation rule lists and later notifies on', async () => {
    // THE REAL DESK ADAPTER AND THE REAL MARKER READER: the marker this tick
    // writes is the file `escalationWrites` reads, with its own `askedAt`.
    const desk = mkdtempSync(join(tmpdir(), 'plot-fresh-marker-'));
    homes.push(desk);
    const { ports, tickOver } = rig(started);
    ports.desk = deskFs({} as Trees);
    const applied = await tickOver((_w, name) => (name === ENDING_FILENAME ? endingFile('unstarted', 'exit 1: boom') : null), desk);
    expect(applied.map((a) => a.outcome)).toEqual(['escalated']);
    const marker = await markerReading(desk);
    expect(marker?.firstLine).toContain('never ran a slice');

    const ages = parseQuestionEscalation('15m, 1h, 4h');
    const askedMs = Date.parse(marker?.askedAt ?? '');
    expect(questionEscalation({ marker: marker!, ageMs: Date.now() - askedMs, ages, recordedRungs: new Set() })).toEqual({
      rung: 'listed',
      isNew: false,
    });
    expect(questionEscalation({ marker: marker!, ageMs: 60 * 60_000, ages, recordedRungs: new Set() })).toEqual({
      rung: 'notified-1',
      isNew: true,
    });
  });

  it('starts one fresh session for a turn-limit desk, and none on the next tick', async () => {
    const { starts, calls, tickOver } = rig(started);
    const turnLimit = (_w: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('turn-limit', 'the run reached Agent max turns') : null;
    const first = await tickOver(turnLimit);
    const second = await tickOver(turnLimit);
    expect(first.map((a) => a.outcome)).toEqual(['started']);
    expect(starts).toHaveLength(1);
    expect(starts[0]?.answer).toContain('Agent max turns');
    expect(second.map((a) => a.outcome)).toEqual(['escalated']);
    expect(calls.blockedMarkers).toHaveLength(1);
  });

  it('writes a marker outright for a spend-limit or run-limit desk, with no fresh session started — a declaration-only read would miss this', async () => {
    // THE EXACT BUG A DECLARATION-BASED `escalated` READ WOULD HIDE: this desk
    // never ran a fresh session and holds no declaration at all, yet still
    // needs the marker on the FIRST tick it is seen, because these two
    // reasons skip straight to needs-a-person.
    for (const reason of ['spend-limit', 'run-limit']) {
      const { starts, calls, tickOver } = rig(started);
      const applied = await tickOver((_w, name) => (name === ENDING_FILENAME ? endingFile(reason, 'limit detail') : null));
      expect(applied.map((a) => a.outcome)).toEqual(['escalated']);
      expect(starts).toEqual([]);
      expect(calls.blockedMarkers).toHaveLength(1);
    }
  });

  it('a desk asked once and then answered is not asked again about the same ending, and is asked about a newer one', async () => {
    const { calls, markedWorktrees, world, tickOver } = rig(started);
    const runLimit = (_w: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('run-limit', 'Slice max runs reached: 5') : null;
    expect((await tickOver(runLimit)).map((a) => a.outcome)).toEqual(['escalated']);
    // THE PERSON ANSWERS: the continuation deletes the marker, the loop it
    // started exits on the bound and writes no ending, so the old one stays.
    markedWorktrees.delete(tree().path);
    expect(await tickOver(runLimit)).toEqual([]);
    expect(calls.blockedMarkers).toHaveLength(1);
    // A NEW ENDING IS A NEW QUESTION.
    world.endingAt = '2026-10-05T13:00:00.000Z';
    expect((await tickOver(runLimit)).map((a) => a.outcome)).toEqual(['escalated']);
    expect(calls.blockedMarkers).toHaveLength(2);
  });

  it('records the ask for a marker the loop wrote itself, so the answered desk is not asked again either', async () => {
    const { asks, calls, markedWorktrees, tickOver } = rig(started);
    const unstarted = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('unstarted', 'exit 1') : null);
    markedWorktrees.add(tree().path);
    expect(await tickOver(unstarted)).toEqual([]);
    expect(await asks.asked(PLAN, 'feature/x', '2026-10-05T11:00:00.000Z')).toEqual({ ok: true, value: true });
    markedWorktrees.delete(tree().path);
    expect(await tickOver(unstarted)).toEqual([]);
    expect(calls.blockedMarkers).toEqual([]);
  });

  it('asks again where the ask could not be recorded, and says so', async () => {
    const { ports, calls, markedWorktrees, tickOver } = rig(started);
    ports.asks = { append: async () => ({ ok: false, why: 'failed' }) };
    const runLimit = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('run-limit', 'r') : null);
    const first = await tickOver(runLimit);
    expect(first.map((a) => [a.outcome, a.detail])).toEqual([
      ['escalation-failed', 'the ask could not be recorded in ending-asks.tsv; the next tick asks again'],
    ]);
    markedWorktrees.delete(tree().path);
    expect((await tickOver(runLimit)).map((a) => a.outcome)).toEqual(['escalation-failed']);
    expect(calls.blockedMarkers).toHaveLength(2);
  });

  it('writes no marker for an outright ending whose PR merged, and asks where the host could not say', async () => {
    const merged = rig(started);
    merged.world.merged = 'merged';
    const runLimit = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('run-limit', 'r') : null);
    expect(await merged.tickOver(runLimit)).toEqual([]);
    expect(merged.calls.blockedMarkers).toEqual([]);
    expect(merged.world.mergedAsks).toBe(1);

    const unknown = rig(started);
    unknown.world.merged = 'unanswerable';
    expect((await unknown.tickOver(runLimit)).map((a) => a.outcome)).toEqual(['escalated']);
  });

  it('asks the host about a merge only for an outright needs-a-person ending', async () => {
    const { world, tickOver } = rig(started);
    await tickOver(spentDesk());
    expect(world.mergedAsks).toBe(0);
  });

  it('writes the marker for a run-limit desk that holds a blocked declaration and no marker', async () => {
    const { calls, tickOver } = rig(started);
    const deskFile = (_w: string, name: string) => {
      if (name === ENDING_FILENAME) return endingFile('run-limit', 'Slice max runs reached: 5');
      if (name === DECLARATION_FILENAME) return JSON.stringify({ branch: 'feature/x', status: 'blocked' });
      return null;
    };
    expect((await tickOver(deskFile)).map((a) => a.outcome)).toEqual(['escalated']);
    expect(calls.blockedMarkers[0]?.text).toContain('run limit');
  });

  it('reports a thrown non-Error by its text', async () => {
    const { tickOver } = rig(async () => {
      throw 'plain string';
    });
    expect((await tickOver(spentDesk()))[0]?.detail).toBe('plain string');
  });
});

describe('a stranded desk through the tick', () => {
  for (const reason of ['bound', 'unreadable', 'quiet'] as const) {
    it(`starts one fresh session for a ${reason} desk with a dirty tree and no commit, naming the held files`, async () => {
      const { starts, tickOver, world } = rig(started);
      world.heldFiles = ['a.ts', 'b.ts'];
      const applied = await tickOver(boundDesk(reason));
      expect(applied.map((a) => a.outcome)).toEqual(['started']);
      expect(starts).toHaveLength(1);
      expect(starts[0]?.answer).toContain('- a.ts');
      expect(starts[0]?.answer).toContain('- b.ts');
    });

    it(`releases the claim for a ${reason} desk with nothing beyond the claim`, async () => {
      const { tickOver, starts, releases, calls } = rig(started);
      const applied = await tickOver(boundDesk(reason));
      expect(releases).toEqual([tree().branch]);
      expect(applied).toEqual([{ branch: tree().branch, outcome: 'released', detail: `released ${tree().branch}` }]);
      expect(starts).toEqual([]);
      expect(calls.blockedMarkers).toEqual([]);
    });

    it(`starts a fresh session rather than releasing where a ${reason} desk's facts could not be read`, async () => {
      const { starts, tickOver, world } = rig(started);
      world.commitBeyondClaim = 'unanswerable';
      world.prOpen = 'unanswerable';
      world.heldFiles = null;
      const applied = await tickOver(boundDesk(reason));
      expect(applied.map((a) => a.outcome)).toEqual(['started']);
      expect(starts).toHaveLength(1);
      expect(starts[0]?.answer).toContain('could not be listed');
    });

    it(`asks a person on a second ${reason} time-out, through the same marker path`, async () => {
      const { starts, calls, tickOver, world } = rig(started);
      world.heldFiles = ['a.ts'];
      await tickOver(boundDesk(reason));
      const second = await tickOver(boundDesk(reason));
      expect(starts).toHaveLength(1);
      expect(second.map((a) => a.outcome)).toEqual(['escalated']);
      expect(calls.blockedMarkers).toEqual([
        { worktree: tree().path, text: expect.stringContaining('already had its one fresh session') },
      ]);
    });

    it(`reports a refused release for a ${reason} desk and starts nothing`, async () => {
      const { tickOver, starts, ports } = rig(started);
      ports.release = async () => ({ released: false, detail: 'a live worker pid holds the desk' });
      const applied = await tickOver(boundDesk(reason));
      expect(applied).toEqual([{ branch: tree().branch, outcome: 'refused', detail: 'a live worker pid holds the desk' }]);
      expect(starts).toEqual([]);
    });

    it(`reads no branch work for a ${reason} ending a person was already asked about`, async () => {
      const { tickOver, starts, releases, world } = rig(started);
      world.heldFiles = ['a.ts'];
      await tickOver(boundDesk(reason));
      await tickOver(boundDesk(reason));
      const asksBefore = world.workAsks;
      const third = await tickOver(boundDesk(reason));
      expect(world.workAsks).toBe(asksBefore);
      expect(third).toEqual([]);
      expect(starts).toHaveLength(1);
      expect(releases).toEqual([]);
    });

    it(`starts nothing, releases nothing and rewrites no marker for a ${reason} desk whose PLOT-BLOCKED marker is still open`, async () => {
      const { starts, releases, calls, asks, markedWorktrees, tickOver, world } = rig(started);
      world.heldFiles = ['a.ts'];
      markedWorktrees.add(tree().path);
      expect(await tickOver(boundDesk(reason))).toEqual([]);
      expect(starts).toEqual([]);
      expect(releases).toEqual([]);
      expect(calls.blockedMarkers).toEqual([]);
      expect(await asks.asked(PLAN, 'feature/x', '2026-10-05T11:00:00.000Z')).toEqual({ ok: true, value: false });
    });

    it(`does not start a fresh session for a merged ${reason} branch`, async () => {
      const { starts, calls, tickOver, world } = rig(started);
      world.heldFiles = ['a.ts'];
      world.merged = 'merged';
      const applied = await tickOver(boundDesk(reason));
      expect(applied).toEqual([]);
      expect(starts).toEqual([]);
      expect(calls.blockedMarkers).toEqual([]);
      expect(world.mergedAsks).toBe(1);
    });
  }

  it('shares its one fresh session with holding-work and corrections-spent: a prior session on either answers needs-a-person for a bound desk', async () => {
    const { starts, calls, tickOver, world } = rig(started);
    await tickOver(spentDesk());
    world.heldFiles = ['a.ts'];
    const second = await tickOver((w, name) => {
      if (name === ENDING_FILENAME) return endingFile('bound');
      return null;
    });
    expect(starts).toHaveLength(1);
    expect(second.map((a) => a.outcome)).toEqual(['escalated']);
    expect(calls.blockedMarkers).toHaveLength(1);
  });
});

describe('one desk\'s missing marker text', () => {
  it('composes no text for an ending the composer refuses, instead of throwing for the tick', () => {
    expect(markerTextFor(spentReading({ ending: 'spent' }))).toBe('');
  });

  it('reports that desk and still applies the next one', async () => {
    const { ports, calls } = rig(started);
    const decision = (worktree: string, markerText: string): FreshAgentDecision => ({
      plan: PLAN,
      branch: 'feature/x',
      worktree,
      verdict: 'needs-a-person',
      answer: '',
      runUrl: '',
      escalate: true,
      markerText,
      endingAt: '',
      releaseBranch: '',
    });
    const applied = await applyFreshAgentDecisions([decision('/a', ''), decision('/b', 'a question')], ports);
    expect(applied.map((a) => a.outcome)).toEqual(['escalation-failed', 'escalated']);
    expect(calls.blockedMarkers).toEqual([{ worktree: '/b', text: 'a question' }]);
  });
});

describe('freshAgentDeskReads', () => {
  describe('the edit hold', () => {
    const amend = {
      kind: 'record' as const,
      record: { v: 1, branch: 'feature/x', pr: 7, head: 'a'.repeat(40), at: '2026-12-07T10:00:00Z', by: 'jwloka', pid: 4242 },
    };
    const readsWith = (reading: EditHoldReading | 'unaskable', rows: PrIndexRow[], read: string[]) =>
      freshAgentDeskReads(
        { repoRoot: '/nowhere', scriptDir: '/nonexistent' },
        { asked: async () => ({ ok: true, value: false }) },
        async () => ({ ok: true, value: 'not-merged' }),
        undefined,
        undefined,
        async () => reading,
        async () => (read.push('rows'), rows),
      ).asks;

    it('holds a failed read and a person hold without reading the index', async () => {
      const read: string[] = [];
      expect(await readsWith('unaskable', [], read).editHeld('feature/x')).toBe(true);
      const person = { kind: 'record' as const, record: { v: 1, branch: 'feature/x', act: 'hold' as const, at: '2026-12-07T10:00:00Z', by: 'jwloka', reason: '' } };
      expect(await readsWith({ person, amend: { kind: 'absent' }, pid: 'unread' }, [], read).editHeld('feature/x')).toBe(true);
      expect(read).toEqual([]);
    });

    it('ends a dead amendment run whose PR row carries a new head, reading the index once', async () => {
      const read: string[] = [];
      const row = { number: 7, head: 'feature/x', state: 'OPEN', headSha: 'b'.repeat(40) } as PrIndexRow;
      const asks = readsWith({ person: { kind: 'absent' }, amend, pid: 'dead' }, [row], read);
      expect(await asks.editHeld('feature/x')).toBe(false);
      expect(await asks.editHeld('feature/x')).toBe(false);
      expect(read).toEqual(['rows']);
    });
  });

  const reads = () =>
    freshAgentDeskReads(
      { repoRoot: '/nowhere', scriptDir: '/nowhere' },
      { asked: async () => ({ ok: true, value: false }) },
      async () => ({ ok: true, value: 'merged' }),
    );

  it('reads a PLOT-BLOCKED.md marker on the desk as escalated, and its absence as not', async () => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-fresh-reads-'));
    homes.push(desk);
    expect(await reads().hasMarker(desk)).toBe(false);
    writeFileSync(join(desk, 'PLOT-BLOCKED.md'), 'which adapter?\n');
    expect(await reads().hasMarker(desk)).toBe(true);
  });

  it('reads the ending file\'s time, and null where there is no ending', async () => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-fresh-reads-'));
    homes.push(desk);
    expect(await reads().asks.endingAt(desk)).toBeNull();
    writeFileSync(join(desk, ENDING_FILENAME), endingFile('run-limit'));
    const at = new Date('2026-10-05T11:00:00.000Z');
    utimesSync(join(desk, ENDING_FILENAME), at, at);
    expect(await reads().asks.endingAt(desk)).toBe('2026-10-05T11:00:00.000Z');
  });

  it('maps the host\'s merge answer to a reading', async () => {
    expect(await reads().asks.prMerged('feature/x')).toBe('merged');
  });

  // #1394's LOW: `asked` re-read the whole TSV on every candidate. One
  // `freshAgentDeskReads` call is already scoped to one tick (its production
  // call site at `registryd-main.ts` builds it fresh inside the per-tick
  // `if` block), so a memo keyed by plan/branch/endingAt and scoped to this
  // one call reads the file once per distinct question, however many
  // candidates ask it — finding 5 of #1843, the per-tick-re-read half.
  it('reads the ending-ask record once per distinct question, not once per candidate asking it — finding 5 of #1843', async () => {
    let calls = 0;
    const withMemo = freshAgentDeskReads(
      { repoRoot: '/nowhere', scriptDir: '/nowhere' },
      {
        asked: async () => {
          calls += 1;
          return { ok: true, value: false };
        },
      },
      async () => ({ ok: true, value: 'merged' }),
    );
    expect(await withMemo.asks.record.asked('2026-10-07-a-plan', 'infra/x', '2026-10-08T10:00:00.000Z')).toEqual({
      ok: true,
      value: false,
    });
    expect(await withMemo.asks.record.asked('2026-10-07-a-plan', 'infra/x', '2026-10-08T10:00:00.000Z')).toEqual({
      ok: true,
      value: false,
    });
    expect(calls).toBe(1);
    expect(await withMemo.asks.record.asked('2026-10-07-a-plan', 'infra/y', '2026-10-08T10:00:00.000Z')).toEqual({
      ok: true,
      value: false,
    });
    expect(calls).toBe(2);
  });

  // THE TALLY: `freshAgentDeskReads` is where #1374's bug lived — `prMerged`
  // and `prOpen` each asked the host without adding to the tick's
  // `HostTally`, so `report.spend` under-reported real usage. The convention
  // this codebase already follows (`worldForRepo`'s `prMerged`,
  // `queuedHasLandedOf`) is to count per QUESTION ASKED, not per network
  // round-trip — a memo hit still counts, because the question was still put
  // to the caller the tally represents. These pin that `freshAgentDeskReads`
  // follows the same rule for both reads a fix could forget one of.
  it('counts one call for prMerged and one for prOpen, whether a memo answers or the host does', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-fresh-tally-'));
    homes.push(dir);
    writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\necho \'{"state":"OPEN"}\'; exit 0\n');
    const tally = { calls: 0 };
    const withTally = freshAgentDeskReads(
      { repoRoot: dir, scriptDir: dir },
      { asked: async () => ({ ok: true, value: false }) },
      async () => ({ ok: true, value: 'merged' }),
      tally,
    );
    expect(await withTally.asks.prMerged('feature/x')).toBe('merged');
    expect(tally.calls).toBe(1);
    expect(await withTally.asks.prOpen('feature/x')).toBe(true);
    expect(tally.calls).toBe(2);
  });

  it('reads a failed prState as unanswerable, never as no', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-fresh-tally-'));
    homes.push(dir);
    writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 1\n');
    const tally = { calls: 0 };
    const withTally = freshAgentDeskReads(
      { repoRoot: dir, scriptDir: dir },
      { asked: async () => ({ ok: true, value: false }) },
      async () => ({ ok: true, value: 'merged' }),
      tally,
    );
    expect(await withTally.asks.prOpen('feature/x')).toBe('unanswerable');
    expect(tally.calls).toBe(1);
  });

  // THE GATING `readFreshAgentCandidates` ALREADY HAD, AND THIS PINS RATHER
  // THAN CHANGES: a bound ending a person was already asked about reads no
  // branch work (`FreshAgentAskReads`'s own `!endingAsked` guards). Wired
  // through the REAL `freshAgentDeskReads` and a real `tally` — not the
  // rig's hand-rolled counters elsewhere in this file — this is the one test
  // that would catch a fix moving the tally increment ahead of the gate: a
  // host-side counter can stay honest while a tally placed before the
  // `!endingAsked` check still grows on an ending the gate was meant to skip.
  it('asks the host nothing, and adds nothing to the tally, for an already-asked ending', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-fresh-tally-'));
    homes.push(dir);
    // A SCRIPT THAT WOULD BE CAUGHT: if the gate failed to skip the host, this
    // answers so the test does not instead fail on the scaffolding.
    writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\necho \'{"state":"OPEN"}\'; exit 0\n');
    const desk = mkdtempSync(join(tmpdir(), 'plot-fresh-tally-desk-'));
    homes.push(desk);
    writeFileSync(join(desk, ENDING_FILENAME), endingFile('run-limit'));
    const tally = { calls: 0 };
    const record = freshAgentRecordFile({ home: dir });
    const withTally = freshAgentDeskReads(
      { repoRoot: dir, scriptDir: dir },
      { asked: async () => ({ ok: true, value: true }) },
      async () => ({ ok: true, value: 'merged' }),
      tally,
    );
    const deskFile = (worktree: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('run-limit') : null;
    const readings = await readFreshAgentCandidates(
      freshAgentCandidateTrees([tree({ path: desk })]),
      deskFile,
      record,
      async () => [],
      async () => false,
      withTally.asks,
    );
    expect(readings[0]?.prMerged).toBe('unanswerable');
    expect(readings[0]?.prOpen).toBe('unanswerable');
    expect(tally.calls).toBe(0);
  });
});

describe('readFreshAgentCandidates asks a bound desk\'s work only where it decides', () => {
  const counting = (merged: PrMergedReading) => {
    const asked = { prOpen: 0, commitBeyondClaim: 0 };
    const asks: FreshAgentAskReads = {
      ...noAsks,
      prMerged: async () => merged,
      prOpen: async () => {
        asked.prOpen += 1;
        return false;
      },
      commitBeyondClaim: async () => {
        asked.commitBeyondClaim += 1;
        return 'no';
      },
    };
    return { asked, asks };
  };
  const unreadable = (_worktree: string, name: string) => (name === ENDING_FILENAME ? endingFile('unreadable') : null);

  it('asks no open-PR and no commit question for an unreadable ending whose PR merged', async () => {
    const { asked, asks } = counting('merged');
    const [reading] = await readFreshAgentCandidates([tree()], unreadable, emptyStore, noHeldFiles, noMarker, asks);
    expect(asked).toEqual({ prOpen: 0, commitBeyondClaim: 0 });
    expect(freshAgentDecisions([reading!], 2)[0]?.verdict).toBe('leave');
  });

  it('asks no open-PR question for a marked unreadable desk', async () => {
    const { asked, asks } = counting('not-merged');
    await readFreshAgentCandidates([tree()], unreadable, emptyStore, noHeldFiles, async () => true, asks);
    expect(asked.prOpen).toBe(0);
  });

  it('still asks both for an unmerged, unmarked unreadable ending', async () => {
    const { asked, asks } = counting('not-merged');
    const [reading] = await readFreshAgentCandidates([tree()], unreadable, emptyStore, noHeldFiles, noMarker, asks);
    expect(asked).toEqual({ prOpen: 1, commitBeyondClaim: 1 });
    expect(freshAgentDecisions([reading!], 2)[0]?.verdict).toBe('release-claim');
  });
});

describe('prMergedReading', () => {
  it('reads merged and not-merged as the host said, and a failed or unknown answer as unanswerable — never merged', () => {
    expect(prMergedReading({ ok: true, value: 'merged' })).toBe('merged');
    expect(prMergedReading({ ok: true, value: 'not-merged' })).toBe('not-merged');
    expect(prMergedReading({ ok: true, value: 'unknown' })).toBe('unanswerable');
    expect(prMergedReading({ ok: false, why: 'failed' })).toBe('unanswerable');
  });
});

describe('freshAgentLines', () => {
  it('sends started, escalated and released to the log and every other outcome to the error stream', () => {
    const lines = freshAgentLines([
      { branch: 'a', outcome: 'started', detail: 'ok' },
      { branch: 'b', outcome: 'escalated', detail: 'ok' },
      { branch: 'c', outcome: 'refused', detail: 'no' },
      { branch: 'd', outcome: 'released', detail: 'ok' },
    ]);
    expect(lines.map((l) => l.error)).toEqual([false, false, true, false]);
    expect(lines[2]?.line).toBe('plot-fleetd fresh-agent c: refused — no');
  });
});

describe('startFreshSession registers the agent a spent desk lacks', () => {
  const calls = () => ({
    attempts: [],
    corrections: [],
    clearedAssignments: [],
    registered: [] as { session: string; branch: string; worktree: string; command: string }[],
    deregistered: [] as string[],
  });
  const wiring = (
    c: ReturnType<typeof calls>,
    continueDesk: Parameters<typeof startFreshSession>[1]['continueDesk'],
    registerFails = false,
  ): Parameters<typeof startFreshSession>[1] => ({
    agents: agentsFixture({ calls: c, registerFails }),
    command: 'loop.sh',
    newSession: () => 'new-session',
    continueDesk,
    opts: { repoRoot: '/r', scriptsDir: '/s' },
  });
  const input = (beforeStart: () => Promise<boolean>) => ({
    branch: 'feature/x',
    worktree: tree().path,
    answer: 'the composed answer',
    main: 'main',
    beforeStart,
  });

  it('a spent desk with no manifest gets one registration and one continue with the composed answer', async () => {
    const c = calls();
    const seen: { answer: string; fresh?: boolean }[] = [];
    const result = await startFreshSession(
      input(async () => true),
      wiring(c, async (i) => {
        seen.push({ answer: i.answer, fresh: i.fresh });
        return { kind: 'started', pid: '7', previousPid: '', prompt: '', log: '' };
      }),
    );
    expect(result.kind).toBe('started');
    expect(c.registered).toEqual([
      { session: 'new-session', branch: 'feature/x', worktree: tree().path, command: 'loop.sh' },
    ]);
    expect(seen).toEqual([{ answer: 'the composed answer', fresh: true }]);
    expect(c.deregistered).toEqual([]);
  });

  it('a failed registration starts nothing and leaves no row', async () => {
    const c = calls();
    let continues = 0;
    const rigged = rig(async (i) =>
      startFreshSession(
        { ...input(i.beforeStart) },
        wiring(
          c,
          async () => {
            continues += 1;
            return { kind: 'started', pid: '7', previousPid: '', prompt: '', log: '' };
          },
          true,
        ),
      ),
    );
    const applied = await rigged.tickOver(spentDesk());
    expect(applied.map((a) => a.outcome)).toEqual(['start-failed']);
    expect(continues).toBe(0);
    const rows = await rigged.record.rowsFor(PLAN, 'feature/x');
    expect(rows.ok && rows.value.length).toBe(0);
  });

  it('a continue refusal after the registration removes the manifest', async () => {
    const c = calls();
    const result = await startFreshSession(
      input(async () => true),
      wiring(c, async () => ({ kind: 'refused', status: 409, reason: 'no-question', detail: 'x' })),
    );
    expect(result.kind).toBe('refused');
    expect(c.registered).toHaveLength(1);
    expect(c.deregistered).toEqual(['new-session']);
  });

  it('a failed continue removes the manifest too', async () => {
    const c = calls();
    await startFreshSession(
      input(async () => true),
      wiring(c, async () => ({ kind: 'failed', error: 'x' })),
    );
    expect(c.deregistered).toEqual(['new-session']);
  });

  it('a throw after the registration removes the manifest and rethrows', async () => {
    const c = calls();
    await expect(
      startFreshSession(
        input(async () => true),
        wiring(c, async () => {
          throw new Error('spawn died');
        }),
      ),
    ).rejects.toThrow('spawn died');
    expect(c.deregistered).toEqual(['new-session']);
  });
});

describe('continueOnDesk reads endingAsksFreshStart for a bound/unreadable ending', () => {
  const desks: string[] = [];
  afterEach(() => {
    for (const desk of desks.splice(0)) rmTree(desk);
  });

  const deskFor = (reason: 'bound' | 'unreadable', branch: string) => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-continue-fresh-'));
    desks.push(desk);
    writeFileSync(
      join(desk, ENDING_FILENAME),
      JSON.stringify({ reason, actor: 'agent', branch, detail: '', refusedAssignment: '' }),
      'utf8',
    );
    return desk;
  };

  for (const reason of ['bound', 'unreadable'] as const) {
    it(`accepts a fresh start on a ${reason} desk's own branch with no marker`, async () => {
      const worktree = deskFor(reason, 'feature/x');
      const result = await continueOnDesk({
        opts: { repoRoot: '/r', scriptsDir: '/s' },
        branch: 'feature/x',
        worktree,
        main: '',
        previousPid: '',
        answer: 'the answer',
        fresh: true,
        readCfg: () => '',
      });
      // No `Worker command` is configured, so a precondition that passed
      // surfaces as the NEXT refusal in the chain, never `no-question` —
      // proving `endingAsksFreshStart` accepted this desk.
      expect(result.kind === 'refused' ? result.reason : result.kind).not.toBe('no-question');
    });

    it(`refuses a fresh start on a ${reason} desk written for a different branch`, async () => {
      const worktree = deskFor(reason, 'feature/other');
      const result = await continueOnDesk({
        opts: { repoRoot: '/r', scriptsDir: '/s' },
        branch: 'feature/x',
        worktree,
        main: '',
        previousPid: '',
        answer: 'the answer',
        fresh: true,
        readCfg: () => '',
      });
      expect(result).toEqual({
        kind: 'refused',
        status: 409,
        reason: 'no-question',
        detail: 'no unanswered PLOT-BLOCKED marker in that worktree — nothing is waiting on an answer',
      });
    });
  }
});

describe('a killed worker and a stopped worker through startFreshSession and continueOnDesk', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmTree(root);
  });

  /** One desk on disk, a private registry and records, and the real start path with `true` as the `Worker command`. */
  const estate = () => {
    const root = mkdtempSync(join(tmpdir(), 'plot-killed-desk-'));
    roots.push(root);
    const repo = join(root, 'repo');
    const desk = join(root, 'desk');
    const manifests = join(root, 'manifests');
    for (const dir of [repo, desk, manifests]) mkdirSync(dir, { recursive: true });
    const record = freshAgentRecordFile({ home: root });
    const asks = endingAskRecordFile({ home: root });
    const releases: string[] = [];
    const starts: string[] = [];
    // The repo is no git checkout, so its state home is unread; the edit hold reads as absent here.
    const reads = freshAgentDeskReads(
      { repoRoot: repo, scriptDir: '/nonexistent' },
      asks,
      async () => ({ ok: true, value: 'not-merged' }),
      undefined,
      undefined,
      async () => ({ person: { kind: 'absent' }, amend: { kind: 'absent' }, pid: 'unread' }),
    );
    // The shipped start `pnpm build:board` builds: the same wrapper a dispatch runs.
    const workerStart = fileURLToPath(new URL('../../../../skills/plot/scripts/board/plot-worker-start.mjs', import.meta.url));
    const opts = { repoRoot: repo, scriptsDir: '/nonexistent', manifestDir: manifests, workerStart };
    const runLog = runLogFixture();
    const ports: FreshAgentPorts = {
      record,
      asks,
      desk: deskFs({} as Trees),
      runLog,
      now: () => new Date('2026-10-11T12:00:00.000Z'),
      start: async ({ branch, worktree, answer, beforeStart }) => {
        starts.push(branch);
        return startFreshSession(
          { branch, worktree, answer, main: 'main', beforeStart },
          {
            agents: agentsFs({ repoRoot: repo, scriptDir: '/nonexistent' }, { manifestDir: manifests }),
            command: 'true',
            newSession: () => `fresh-${starts.length}`,
            continueDesk: (input) =>
              continueOnDesk({
                ...input,
                readCfg: (_opts, key, fallback) => (key === 'Worker command' ? 'true' : fallback),
                monitors: { stop: () => ({ ok: true }) } as never,
              }),
            opts,
          },
        );
      },
      release: async (branch) => {
        releases.push(branch);
        return { released: true, detail: `released ${branch}` };
      },
    };
    const asked: string[] = [];
    const killedReads: KilledWorkerReads = {
      ...killedWorkerReads({ repoRoot: repo, scriptDir: '/nonexistent' }, new Set<string>()),
      commitBeyondClaim: async () => (asked.push('commit'), 'yes' as const),
      prState: async () => (asked.push('prState'), { ok: true as const, value: null }),
    };
    const realDeskDead = killedReads.deskDead;
    killedReads.deskDead = async (worktree) => (asked.push('deskDead'), realDeskDead(worktree));
    const deps = {
      ...reads,
      killedReads,
      writeEnding: deskFs({} as Trees).writeEnding,
      record,
      heldFiles: async () => ['a.ts'],
      asks: {
        ...reads.asks,
        record: asks,
        prMerged: async () => 'not-merged' as const,
        commitBeyondClaim: async () => 'yes' as const,
        prOpen: async () => false,
      },
      ports,
      budget: 2,
    };
    const candidate = { ...tree({ path: desk }), registered: false };
    const report = { incomplete: '', trees: [candidate] } as unknown as Parameters<typeof startFreshAgents>[0];
    const out: string[] = [];
    /** One tick of the fresh-agent step and the nothing-done step, in the daemon's order. */
    const tickOnce = async () => {
      const fresh = await startFreshAgents(report, deps, (line) => out.push(line), (line) => out.push(line));
      await startNothingDoneReleases(
        report,
        {
          deskFile: reads.deskFile,
          ports: {
            commitBeyondClaim: async () => 'yes',
            prOpen: async () => false,
            priorFreshSessions: async () => 0,
            release: ports.release,
          },
        },
        (line) => out.push(line),
        (line) => out.push(line),
      );
      return fresh;
    };
    /** Waits for the spawned `true` to record its exit, so nothing writes into the desk after the test removes it. */
    const settled = async () => {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline && !existsSync(join(desk, EXIT_FILENAME))) await new Promise((r) => setTimeout(r, 20));
      expect(readFileSync(join(desk, EXIT_FILENAME), 'utf8')).toBe('0');
    };
    return { desk, manifests, record, starts, releases, out, tickOnce, settled, runLog, asked };
  };

  it('writes the supervisor ending, starts one fresh agent, records one row, and the next tick asks a person instead', async () => {
    const { desk, manifests, record, starts, releases, out, tickOnce, settled, runLog } = estate();
    writeFileSync(join(desk, EXIT_FILENAME), '143');

    const first = await tickOnce();
    expect(first.map((a) => a.outcome), out.join('')).toEqual(['started']);
    expect(runLog.lines).toHaveLength(1);
    expect(runLog.lines[0]).toMatchObject({ branch: 'feature/x', step: 'fresh-agent', outcome: 'moved' });
    expect(JSON.parse(readFileSync(join(desk, ENDING_FILENAME), 'utf8'))).toMatchObject({
      reason: 'unreadable',
      actor: 'supervisor',
      branch: 'feature/x',
      detail: 'the worker exited 143 and wrote no ending',
    });
    expect(out.join('')).toContain('fresh-agent feature/x: recorded — the worker exited 143 and wrote no ending');
    const rows = await record.rowsFor(PLAN, 'feature/x');
    expect(rows.ok && rows.value.length).toBe(1);
    expect(readdirSync(manifests)).toEqual(['fresh-1.json']);
    await settled();

    // THE FRESH AGENT'S LOOP ENDS: its manifest goes, its exit record stays.
    rmSync(join(manifests, 'fresh-1.json'));
    const second = await tickOnce();
    expect(second.map((a) => a.outcome), out.join('')).toEqual(['escalated']);
    expect(starts).toHaveLength(1);
    expect(releases).toEqual([]);
    expect(readFileSync(join(desk, 'PLOT-BLOCKED.md'), 'utf8')).toContain('already had its one fresh session (unreadable)');
    const after = await record.rowsFor(PLAN, 'feature/x');
    expect(after.ok && after.value.length).toBe(1);
  });

  it('writes no ending while a loop is alive on the desk', async () => {
    const { desk, starts, tickOnce } = estate();
    writeFileSync(join(desk, EXIT_FILENAME), '143');
    writeFileSync(join(desk, '.plot-worker.pid'), String(process.pid));
    expect(await tickOnce()).toEqual([]);
    expect(existsSync(join(desk, ENDING_FILENAME))).toBe(false);
    expect(starts).toEqual([]);
  });

  it('leaves a desk a person stopped: no fresh agent, no marker, and the claim kept', async () => {
    const { desk, starts, releases, record, tickOnce } = estate();
    writeFileSync(join(desk, EXIT_FILENAME), '143');
    const stopped = '{"reason":"stopped","actor":"operator","branch":"feature/x","detail":"plot-dispatch --stop"}\n';
    writeFileSync(join(desk, ENDING_FILENAME), stopped);
    expect(await tickOnce()).toEqual([]);
    expect(await tickOnce()).toEqual([]);
    expect(starts).toEqual([]);
    expect(releases).toEqual([]);
    expect(existsSync(join(desk, 'PLOT-BLOCKED.md'))).toBe(false);
    expect(readFileSync(join(desk, ENDING_FILENAME), 'utf8')).toBe(stopped);
    const rows = await record.rowsFor(PLAN, 'feature/x');
    expect(rows.ok && rows.value.length).toBe(0);
  });

  it('leaves a desk cut by hand, which no worker ever ran: no ending written, no release', async () => {
    const { desk, starts, releases, tickOnce, asked } = estate();
    expect(await tickOnce()).toEqual([]);
    expect(existsSync(join(desk, ENDING_FILENAME))).toBe(false);
    expect(starts).toEqual([]);
    expect(releases).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('leaves a desk cut by hand on a plan-named branch with work and no pull request: no ending, no session, zero asks', async () => {
    const { desk, starts, asked, out, tickOnce } = estate();
    writeFileSync(join(desk, 'work.txt'), 'commits beyond the claim');
    expect(await tickOnce()).toEqual([]);
    expect(existsSync(join(desk, ENDING_FILENAME))).toBe(false);
    expect(starts).toEqual([]);
    expect(asked).toEqual([]);
    expect(out.join('')).not.toContain('recorded');
  });

  it('starts one fresh agent in the tick that finds a launched dead desk with work and no pull request, then asks a person', async () => {
    const { desk, manifests, starts, asked, out, tickOnce, settled } = estate();
    writeFileSync(join(desk, '.plot-worker.pid'), '2147483646');
    const first = await tickOnce();
    expect(first.map((a) => a.outcome), out.join('')).toEqual(['started']);
    expect(asked.slice(0, 3)).toEqual(['deskDead', 'commit', 'prState']);
    expect(JSON.parse(readFileSync(join(desk, ENDING_FILENAME), 'utf8'))).toMatchObject({
      reason: 'unreadable',
      actor: 'supervisor',
      detail: 'the worker left no exit record and no ending; its branch holds work and no pull request',
    });
    await settled();
    rmSync(join(manifests, 'fresh-1.json'));
    const second = await tickOnce();
    expect(second.map((a) => a.outcome), out.join('')).toEqual(['escalated']);
    expect(starts).toHaveLength(1);
    expect(readFileSync(join(desk, 'PLOT-BLOCKED.md'), 'utf8')).toContain('already had its one fresh session (unreadable)');
  });
});

describe('a merged holding-work desk with a real unpushed commit', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmTree(root);
  });

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' });

  /** A checkout whose only commit is pushed, plus one more local commit when `unpushed` is set. */
  const desk = (unpushed: boolean) => {
    const root = mkdtempSync(join(tmpdir(), 'plot-unpushed-desk-'));
    roots.push(root);
    const remote = join(root, 'remote.git');
    const path = join(root, 'desk');
    mkdirSync(path, { recursive: true });
    git(root, 'init', '--bare', '-b', 'main', remote);
    git(path, 'init', '-b', 'main');
    git(path, 'remote', 'add', 'origin', remote);
    writeFileSync(join(path, 'a.txt'), 'a');
    git(path, 'add', '.');
    git(path, 'commit', '-m', 'first');
    git(path, 'push', 'origin', 'main');
    if (unpushed) {
      writeFileSync(join(path, 'b.txt'), 'b');
      git(path, 'add', '.');
      git(path, 'commit', '-m', 'second');
    }
    return path;
  };

  /**
   * A desk whose branch `feature/x` the host merged by rewriting its commit
   * onto `main` and then deleted, read after a `fetch --prune`: no remote ref
   * holds the desk's own commit any more. `unpushed` adds one local commit
   * made after the push.
   */
  const rewrittenDesk = (unpushed: boolean) => {
    const root = mkdtempSync(join(tmpdir(), 'plot-rewritten-desk-'));
    roots.push(root);
    const remote = join(root, 'remote.git');
    const path = join(root, 'desk');
    const host = join(root, 'host');
    git(root, 'init', '--bare', '-b', 'main', remote);
    git(root, 'clone', '-q', remote, path);
    writeFileSync(join(path, 'a.txt'), 'a');
    git(path, 'add', '.');
    git(path, 'commit', '-m', 'first');
    git(path, 'push', '-q', 'origin', 'main');
    git(path, 'checkout', '-q', '-b', 'feature/x');
    writeFileSync(join(path, 'b.txt'), 'b');
    git(path, 'add', '.');
    git(path, 'commit', '-m', 'feature');
    git(path, 'push', '-q', 'origin', 'feature/x');
    const pushedHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path, encoding: 'utf8' }).trim();
    git(root, 'clone', '-q', remote, host);
    // A committer of its own makes the merged commit a new sha, as a host's squash does.
    execFileSync('git', ['-c', 'user.name=merger', '-c', 'user.email=m@m', 'cherry-pick', 'origin/feature/x'], { cwd: host, stdio: 'pipe' });
    git(host, 'push', '-q', 'origin', 'main', ':feature/x');
    git(path, 'fetch', '-q', '--prune', 'origin');
    git(path, 'remote', 'set-head', 'origin', 'main');
    if (unpushed) {
      writeFileSync(join(path, 'c.txt'), 'c');
      git(path, 'add', '.');
      git(path, 'commit', '-m', 'after the merge');
    }
    return { path, pushedHead };
  };

  const decide = async (path: string, heads: readonly string[] = [], branch = 'feature/x') => {
    const reads = freshAgentDeskReads(
      { repoRoot: path, scriptDir: '/nonexistent' },
      endingAskRecordFile({ home: path + '-home' }),
      async () => ({ ok: true, value: 'merged' }),
      { calls: 0 },
      async () => ({ ok: true, value: heads }),
    );
    const deskFile = (_w: string, name: string) =>
      name === ENDING_FILENAME ? endingFile('holding-work') : null;
    const readings = await readFreshAgentCandidates(
      [tree({ path, branch })],
      deskFile,
      emptyStore,
      noHeldFiles,
      noMarker,
      { ...noAsks, prMerged: async () => 'merged', unpushedCommits: reads.asks.unpushedCommits },
    );
    return freshAgentDecisions(readings, 2);
  };

  it('a merged desk with a clean tree and an unpushed commit asks a person and starts no agent', async () => {
    const [decision] = await decide(desk(true));
    expect(decision?.verdict).toBe('needs-a-person');
    expect(decision?.escalate).toBe(true);
    expect(decision?.answer).toBe('');
  });

  it('a merged desk with a clean tree and every commit pushed still leaves', async () => {
    const [decision] = await decide(desk(false));
    expect(decision?.verdict).toBe('leave');
  });

  it('a desk whose rewritten, pruned branch carried its merged PR head still leaves', async () => {
    const { path, pushedHead } = rewrittenDesk(false);
    const [decision] = await decide(path, [pushedHead]);
    expect(decision?.verdict).toBe('leave');
  });

  it('a desk whose rewritten, pruned branch the host names no head for leaves by patch id', async () => {
    const { path } = rewrittenDesk(false);
    const [decision] = await decide(path, []);
    expect(decision?.verdict).toBe('leave');
  });

  it('a desk with a commit past its rewritten, pruned branch\'s merged head asks a person', async () => {
    const { path, pushedHead } = rewrittenDesk(true);
    const [decision] = await decide(path, [pushedHead]);
    expect(decision?.verdict).toBe('needs-a-person');
  });

  it('a desk whose rewritten, pruned branch the plain range reads as unpushed', () => {
    const { path } = rewrittenDesk(false);
    const plain = execFileSync('git', ['rev-list', 'HEAD', '--not', '--remotes'], { cwd: path, encoding: 'utf8' }).trim();
    expect(plain).not.toBe('');
  });

  it('a host that cannot name the merged heads reads as unanswerable and asks a person', async () => {
    const { path } = rewrittenDesk(false);
    const reads = freshAgentDeskReads(
      { repoRoot: path, scriptDir: '/nonexistent' },
      endingAskRecordFile({ home: path + '-home' }),
      async () => ({ ok: true, value: 'merged' }),
      { calls: 0 },
      async () => ({ ok: false, why: 'failed' }),
    );
    expect(await reads.asks.unpushedCommits(path, 'feature/x')).toBe('unanswerable');
  });

  it('reads the unpushed commits of a merged, clean holding-work desk and no other', async () => {
    const asked: string[] = [];
    const asks = { ...noAsks, prMerged: async () => 'merged' as const, unpushedCommits: async (w: string) => (asked.push(w), 'none' as const) };
    const holding = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('holding-work') : null);
    const turnLimit = (_w: string, name: string) => (name === ENDING_FILENAME ? endingFile('turn-limit') : null);
    await readFreshAgentCandidates([tree()], turnLimit, emptyStore, noHeldFiles, noMarker, asks);
    await readFreshAgentCandidates([tree()], holding, emptyStore, async () => ['x.ts'], noMarker, asks);
    expect(asked).toEqual([]);
    await readFreshAgentCandidates([tree()], holding, emptyStore, noHeldFiles, noMarker, asks);
    expect(asked).toEqual(['/estate/.worktrees/feature-x']);
  });
});
