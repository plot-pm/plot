// The fixer tick: fleetd's own HIGH/CI-red arm starts. `highArm`/`ciRedArm`
// pick the step; this tick supplies their readings from the worker table,
// the ending file and the attempts record, then carries out a `fixer` step:
// it re-asks the host, creates a detached worktree at the head, records the
// attempt with its in-flight mark, launches the role with a prompt, and logs
// each step. A later tick clears the mark and removes the worktree once the
// fixer's process has ended.
import { afterEach, describe, it, expect, vi } from 'vitest';
import { FIXER_BOUND_SECONDS, fixerAttemptsSpent } from '@plot-pm/domain/rules/fixer-attempts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { FixerAttempt, FixerAttemptsRecord, FixerInFlight } from '@plot-pm/domain/entities/fixer-attempts';
import type { PidCheck } from '@plot-pm/domain/rules/role-run-alive';
import type { ShaRun } from '@plot-pm/domain/entities/build';
import { RUN_47238382825_ATTEMPT_1, RUN_47238382825_ATTEMPT_2 } from '../../../domain/test/fixtures/runner-failure-runs.ts';
import { runLogFile } from '@plot-pm/domain/adapters';
import { notifierFixture } from '@plot-pm/domain/adapters/notifier/notifier-fixture';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { execFileSync } from 'node:child_process';
import { treesGit } from '@plot-pm/domain/adapters';
import { removeTree as rmTree } from '../rm-tree.ts';
import { takeContinueLock, releaseContinueLock } from '../../src/shared/continue-lock.ts';
import {
  fixerTick,
  deskDeadFromWorkerState,
  fixerRunDir,
  fixerLockDir,
  runAutoFixerPass,
  type FixerTickWorld,
  type FixerTickReadings,
} from '../../src/shared/auto-fixer.ts';
import type { RouteDecisionFileReading } from '@plot-pm/domain/entities/route-decision';
import { routeLinesTick } from '../../src/shared/route-lines.ts';

const made: string[] = [];
afterEach(() => {
  while (made.length) rmTree(made.pop()!);
});

const HEAD = 'a'.repeat(40);
const OTHER_HEAD = 'b'.repeat(40);
const NOW = 5_000_000_000;

const FIXER_MD = '---\ndescription: Fixes one review finding.\nmaxTurns: 7\n---\n\nFix the finding.\n';
const FINDINGS = '**HIGH 1: nothing calls fixerTick.**\n';

const baseRow: PrIndexRow = {
  number: 7,
  head: 'feature/x',
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'https://host/pr/7',
  headSha: HEAD,
};

const highRow: PrIndexRow = { ...baseRow, plotReview: 'failure', plotReviewSha: HEAD, plotReviewJudged: 'failure', plotReviewCheckedSha: HEAD };
const ciRedRow: PrIndexRow = { ...baseRow, ciChecks: 'failing', checksSha: HEAD, failing_checks: ['unit', 'lint'] };

/** A record whose one re-run on `head` ran and was seen, so CI red goes to the fixer. */
const rerunSeen = (head: string, record: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [] }): FixerAttemptsRecord => ({
  ...record,
  reruns: [{ headSha: head, at: '2026-11-22T10:00:00.000Z', answer: 'asked', cleared: '2026-11-22T10:01:00.000Z' }],
});

const baseReadings: FixerTickReadings = {
  newestMerged: null,
  defaultBranchName: 'main',
  reviewRun: null,
  reviewStarts: null,
  verdict: { read: 'absent' },
  defaultBranch: null,
  config: { autoReview: false, reviewBoundMs: 3_600_000, startBudget: 3, checksWaitMs: 3_600_000 },
  now: NOW,
  slot: { held: [], headroom: async () => 'clear' as const, machineOverride: false },
  steps: { runnerSteps: [], aggregateSteps: [] },
};

interface WorldOptions {
  /** `forBranch`'s answer; a worktree present on this machine, none, or a failed listing. */
  deskPath?: string | null | 'fail';
  /** The commits `commitSubjects` answers; one fresh claim marker by default. */
  claims?: { at: number; subject: string; tree: string; parentTree: string }[] | 'fail';
  /** Every range `commitSubjects` was asked about. */
  claimRanges?: string[];
  /** The branches the registry's manifests name; `feature/x` by default, so the branch is desk-owned. */
  manifests?: string[] | 'fail';
  workerState?: 'running' | 'waiting' | 'finished' | 'failed' | 'ended' | 'none' | 'elsewhere' | 'fail';
  endingText?: string | null;
  freshRows?: number;
  /** The attempts record the store starts with; the store keeps what the tick writes. */
  attempts?: FixerAttemptsRecord | 'none' | 'unreadable';
  /** The record one PR starts with, taking precedence over `attempts`. */
  attemptsByPr?: Record<number, FixerAttemptsRecord | 'none' | 'unreadable'>;
  appendOk?: boolean;
  appendCalls?: { pr: number; headSha: string }[];
  markOk?: boolean;
  markCalls?: { pr: number; index: number; mark: FixerInFlight | null }[];
  prState?: { number: number; state: 'OPEN' | 'MERGED' | 'CLOSED'; headSha?: string; mergeable?: 'mergeable' | 'conflicting' | 'unknown' } | null | 'fail';
  addOk?: boolean;
  /** The fixer definition `origin/<default>` holds; `null` where the file is not there. */
  roleText?: string | null;
  /** Every fetch and role-file read, in order. */
  loads?: string[];
  /** Whether the default branch fetch completes; `false` fails it. */
  defaultFetchOk?: boolean;
  /** What `resolve` answers for each ref; an absent ref fails. */
  resolved?: Record<string, string>;
  /** Every ref `resolve` was asked about. */
  resolveCalls?: string[];
  /** The verdict file's text; `null` for a file that cannot be read. */
  verdictText?: string | null;
  verdictFiles?: string[];
  pidCheck?: (pid: string) => PidCheck;
  agentRunStarts?: { pid: number; prompt: string; worktree: string }[];
  /** How the started agent run settles: launches a pid, or fails to spawn at all. */
  agentRunOutcome?: 'starts' | 'never-spawns' | 'exits-unstarted' | 'rejects';
  /** The text of the fixer's log. */
  logText?: string | null;
  /** A held result the started run settles with once the test resolves it; the run calls `onStarted` first. */
  runResult?: Promise<never>;
  /** Every path `add` was asked to create, with its start. */
  addCalls?: string[];
  /** Every path `removeOnly` was asked to remove. */
  removeCalls?: string[];
  /** Every call that changed something, in order. */
  order?: string[];
  /** The agent settings file path the main checkout holds; `null` for an absent file. */
  agentSettings?: string | null;
  /** Every request and fragment the agent run received. */
  runRequests?: { fragment: string; boundSeconds: number; env: Record<string, string> }[];
  /** What `rerunFailed` answers; accepted by default. */
  rerunAnswer?: 'accepted' | 'unaskable' | 'failed';
  /** Every `rerunFailed` call, as `<branch>@<sha>`. */
  rerunCalls?: string[];
  /** Whether `markRerun` lands; `true` by default. */
  rerunMarkOk?: boolean;
  /** What `runsForSha` answers: the runs' conclusions, or a refusal; one `failure` run by default. */
  shaRuns?: readonly (string | null)[] | 'unaskable' | 'failed';
  /** Whole runs, with their jobs, `runsForSha` answers; takes precedence over `shaRuns`. */
  runs?: readonly ShaRun[];
}

const STARTER_PID = 4100;

type Started = NonNullable<WorldOptions['agentRunStarts']>[number];

const world = (opts: WorldOptions = {}): FixerTickWorld => {
  const records = new Map<number, FixerAttemptsRecord | 'none' | 'unreadable'>();
  const recordOf = (pr: number): FixerAttemptsRecord | 'none' | 'unreadable' => records.get(pr) ?? opts.attemptsByPr?.[pr] ?? opts.attempts ?? 'none';
  return {
    trees: () => ({
      forBranch: async () =>
        opts.deskPath === 'fail'
          ? { ok: false, why: 'failed' }
          : opts.deskPath === undefined || opts.deskPath === null
            ? { ok: true, value: null }
            : { ok: true, value: { path: opts.deskPath, branch: 'feature/x', detached: false } },
      // Behaves like `git worktree add --detach`: refuses a target that exists
      // and is not empty, and leaves a `.git` file in the tree it creates.
      add: async (dir, start) => {
        opts.addCalls?.push(`${dir}@${start}`);
        opts.order?.push('add');
        if (opts.addOk === false) return { ok: false, why: 'failed' };
        if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) return { ok: false, why: 'failed' };
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, '.git'), 'gitdir: elsewhere\n');
        return { ok: true, value: undefined };
      },
      fetch: async (_dir, branch) => {
        opts.loads?.push(`fetch ${String(branch)}`);
        if (branch === 'main' && opts.defaultFetchOk === false) return { ok: false, why: 'failed' };
        return { ok: true, value: undefined };
      },
      prune: async () => ({ ok: true, value: undefined }),
      removeOnly: async (dir) => {
        opts.removeCalls?.push(dir);
        opts.order?.push('remove');
        rmTree(dir);
        return { ok: true, value: undefined };
      },
    }),
    host: () => ({
      prState: async () => {
        opts.order?.push('host');
        if (opts.prState === 'fail') return { ok: false, why: 'unaskable' };
        if (opts.prState === undefined) return { ok: true, value: { number: 7, state: 'OPEN', headSha: HEAD } as never };
        return { ok: true, value: opts.prState as never };
      },
    }),
    worker: () => ({
      workerState: async () =>
        opts.workerState === undefined
          ? { ok: true, value: { state: 'none' } as never }
          : opts.workerState === 'fail'
            ? { ok: false, why: 'failed' }
            : { ok: true, value: { state: opts.workerState } as never },
    }),
    attempts: () => ({
      read: async (pr) => {
        const record = recordOf(pr);
        return record === 'unreadable' ? { ok: false, why: 'failed' } : { ok: true, value: record };
      },
      append: async (pr, attempt) => {
        const record = recordOf(pr);
        opts.appendCalls?.push({ pr, headSha: attempt.headSha });
        opts.order?.push('append');
        if (opts.appendOk === false || record === 'unreadable') return { ok: false, why: 'failed' };
        const attempts: FixerAttempt[] = record === 'none' ? [] : record.attempts;
        records.set(pr, { v: 1, pr, attempts: [...attempts, attempt] });
        return { ok: true, value: undefined };
      },
      markInFlight: async (pr, index, mark) => {
        const record = recordOf(pr);
        opts.markCalls?.push({ pr, index, mark });
        opts.order?.push(mark === null ? 'clear' : 'mark');
        if (opts.markOk === false || record === 'none' || record === 'unreadable') return { ok: false, why: 'failed' };
        const target = record.attempts[index];
        if (target === undefined) return { ok: false, why: 'failed' };
        const { inFlight: _cleared, ...kept } = target;
        const changed: FixerAttempt = mark === null ? kept : { ...kept, inFlight: mark };
        records.set(pr, { ...record, attempts: record.attempts.map((a, at) => (at === index ? changed : a)) });
        return { ok: true, value: undefined };
      },
      markPushed: async (pr, index, sha) => {
        const record = recordOf(pr);
        opts.order?.push('pushed');
        if (record === 'none' || record === 'unreadable' || record.attempts[index] === undefined) return { ok: false, why: 'failed' };
        records.set(pr, { ...record, attempts: record.attempts.map((a, at): FixerAttempt => (at === index ? { ...a, pushedSha: sha } : a)) });
        return { ok: true, value: undefined };
      },
      markRerun: async (pr, rerun) => {
        const record = recordOf(pr);
        opts.order?.push(`rerun-${rerun.answer}`);
        if (opts.rerunMarkOk === false || record === 'unreadable') return { ok: false, why: 'failed' };
        const base: FixerAttemptsRecord = record === 'none' ? { v: 1, pr, attempts: [] } : record;
        const reruns = base.reruns ?? [];
        const same = reruns.findIndex((r) => r.headSha === rerun.headSha && r.at === rerun.at);
        records.set(pr, { ...base, reruns: same === -1 ? [...reruns, rerun] : reruns.map((r, i) => (i === same ? rerun : r)) });
        return { ok: true, value: undefined };
      },
      markRerunCleared: async (pr, head, at) => {
        const record = recordOf(pr);
        opts.order?.push('rerun-cleared');
        if (record === 'none' || record === 'unreadable' || !(record.reruns ?? []).some((r) => r.headSha === head)) return { ok: false, why: 'failed' };
        const reruns = record.reruns ?? [];
        const last = reruns.reduce((found, r, i) => (r.headSha === head ? i : found), -1);
        records.set(pr, { ...record, reruns: reruns.map((r, i) => (i === last && r.cleared === undefined ? { ...r, cleared: at } : r)) });
        return { ok: true, value: undefined };
      },
      markRerouted: async (pr, index, reroute) => {
        const record = recordOf(pr);
        opts.order?.push('rerouted');
        if (record === 'none' || record === 'unreadable' || record.attempts[index] === undefined) return { ok: false, why: 'failed' };
        records.set(pr, { ...record, attempts: record.attempts.map((a, at): FixerAttempt => (at === index && a.rerouted === undefined ? { ...a, rerouted: reroute } : a)) });
        return { ok: true, value: undefined };
      },
      markStart: async (pr, index) => {
        const record = recordOf(pr);
        opts.order?.push('start-failed');
        if (record === 'none' || record === 'unreadable' || record.attempts[index] === undefined) return { ok: false, why: 'failed' };
        records.set(pr, { ...record, attempts: record.attempts.map((a, at): FixerAttempt => (at === index ? { ...a, start: 'failed' } : a)) });
        return { ok: true, value: undefined };
      },
    }),
    build: () => ({
      runsForSha: async (_branch, sha) => {
        opts.order?.push('runs-read');
        if (opts.runs !== undefined) return { ok: true, value: opts.runs.map((run) => ({ ...run, workflow: 'CI' })) };
        const runs = opts.shaRuns ?? ['failure'];
        if (runs === 'unaskable' || runs === 'failed') return { ok: false, why: runs };
        return { ok: true, value: runs.map((conclusion) => ({ sha, status: conclusion === null ? 'in_progress' : 'completed', conclusion, url: '', startedAt: '', workflow: 'CI' })) };
      },
      rerunFailed: async (branch, sha) => {
        opts.rerunCalls?.push(`${branch}@${sha}`);
        opts.order?.push('rerun-call');
        const answer = opts.rerunAnswer ?? 'accepted';
        return answer === 'accepted' ? { ok: true, value: null } : { ok: false, why: answer };
      },
    }),
    freshAgents: () => ({
      rowsFor: async () => ({ ok: true, value: Array.from({ length: opts.freshRows ?? 0 }, () => ({}) as never) }),
    }),
    readEndingFile: () => (opts.endingText === undefined ? null : opts.endingText),
    agents: () => ({
      declared: async () =>
        opts.manifests === 'fail'
          ? { ok: false, why: 'failed' }
          : { ok: true, value: (opts.manifests ?? ['feature/x']).map((branch) => ({ branch }) as never) },
    }),
    refs: () => ({
      defaultBranch: async () => ({ ok: true, value: 'main' }),
      resolve: async (ref) => {
        opts.resolveCalls?.push(ref);
        const sha = opts.resolved?.[ref];
        return sha === undefined ? { ok: false, why: 'failed' } : { ok: true, value: sha };
      },
      commitSubjects: async (range) => {
        opts.claimRanges?.push(range);
        if (opts.claims === 'fail') return { ok: false, why: 'failed' };
        return { ok: true, value: opts.claims ?? [{ at: NOW, subject: 'plot: claim feature/x', tree: 't', parentTree: 't' }] };
      },
      showFile: async (ref, file) => {
        opts.loads?.push(`read ${ref}:${file}`);
        const text = opts.roleText === undefined ? FIXER_MD : opts.roleText;
        if (file.endsWith('.md')) return text === null ? { ok: false, why: 'failed' } : { ok: true, value: text };
        return { ok: true, value: '{"hooks":{}}' };
      },
    }),
    agentSettingsFile: () => (opts.agentSettings === undefined ? '/main/.plot/agent-settings.json' : opts.agentSettings),
    readLogFile: () => (opts.logText === undefined ? null : opts.logText),
    readVerdictFile: (file) => {
      opts.verdictFiles?.push(file);
      return opts.verdictText === undefined ? FINDINGS : opts.verdictText;
    },
    pidCheck: opts.pidCheck ?? (() => 'alive'),
    starterPid: STARTER_PID,
    agentRun: (_opts, fragment) => ({
      run: (request) => {
        opts.runRequests?.push({ fragment, boundSeconds: request.boundSeconds, env: request.env ?? {} });
        const outcome = opts.agentRunOutcome ?? 'starts';
        opts.order?.push('launch');
        if (outcome === 'rejects') return Promise.reject(new Error('spawn failed'));
        if (outcome === 'never-spawns') return Promise.resolve({ ok: false, why: 'failed' } as never);
        if (outcome === 'exits-unstarted') return Promise.resolve({ ok: true, value: { end: { answer: 'unstarted', detail: 'x' } } } as never);
        const pid = 9000 + (opts.agentRunStarts?.length ?? 0) + 1;
        opts.agentRunStarts?.push({ pid, prompt: request.prompt, worktree: request.worktree });
        request.onStarted?.(pid);
        // THE RUN NEVER ENDS here: a tick that awaited it would never return.
        return opts.runResult ?? new Promise<never>(() => undefined);
      },
    }),
  };
};

const fixture = () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-autofix-'));
  made.push(repoRoot);
  return { repoRoot, scriptsDir: repoRoot, runLog: runLogFixture() };
};

describe('fixerTick', () => {
  it('starts the fixer for a HIGH finding on the current head', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const w = world({ agentRunStarts: starts, appendCalls });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'high' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(starts).toHaveLength(1);
    expect(appendCalls).toEqual([{ pr: 7, headSha: HEAD }]);
  });

  it('does not start on a HIGH finding whose head has gone stale', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const row = { ...highRow, plotReviewSha: OTHER_HEAD, plotReviewCheckedSha: OTHER_HEAD };
    const starts: Started[] = [];
    const w = world({ agentRunStarts: starts });
    const [result] = await fixerTick([row], baseReadings, { repoRoot, scriptsDir }, w);
    // slicePrNext falls through to reviewArm's own `none` when every arm
    // answers none (autoReview is off here) — so only the tick-level
    // behavior is asserted, not the discarded arm-specific reason.
    expect(result!.step.step).not.toBe('fixer');
    expect(starts).toHaveLength(0);
    expect(result!.started).toBeUndefined();
  });

  it('refuses the start, with no spawn, when the attempt append fails', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ appendOk: false, agentRunStarts: starts });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'append-failed' });
    expect(starts).toHaveLength(0);
  });

  it('refuses the start when the host reports the head moved since the row was read', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ prState: { number: 7, state: 'OPEN', headSha: OTHER_HEAD }, agentRunStarts: starts });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'head-moved' });
    expect(starts).toHaveLength(0);
  });

  it('refuses the start when the PR closed since the row was read', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ prState: { number: 7, state: 'CLOSED', headSha: HEAD } });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'pr-not-open' });
  });

  it('starts on CI red once the desk is dead', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'failed', agentRunStarts: starts, attempts: rerunSeen(HEAD) });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
  });

  // `ciRedArm`'s own `none('desk-alive')` is never the step `slicePrNext`
  // returns for these two cases: no arm answers non-none, so (by design —
  // "the review arm's `none` is returned, because it names the reason")
  // `reviewArm`'s own `none` surfaces instead. `highArm`/`ciRedArm` are still
  // exercised directly in the domain's own `slice-pr-next.test.ts`; what this
  // tick-level test proves is that no start happens.
  it('starts nothing on CI red while the desk is alive, mid-turn', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'running', agentRunStarts: starts });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step.step).not.toBe('fixer');
    expect(starts).toHaveLength(0);
  });

  it('starts nothing on CI red for a desk waiting on something other than corrections-spent', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'waiting', agentRunStarts: starts });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step.step).not.toBe('fixer');
    expect(starts).toHaveLength(0);
  });

  it('starts on CI red for a desk waiting with corrections spent and no fresh session left', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const ending = JSON.stringify({ reason: 'corrections-spent', actor: 'agent' });
    const w = world({
      deskPath: path.join(repoRoot, 'desk'),
      workerState: 'waiting',
      endingText: ending,
      freshRows: 1,
      agentRunStarts: starts,
      attempts: rerunSeen(HEAD),
    });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
  });

  it('holds on CI red once the attempts budget is exhausted', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const record: FixerAttemptsRecord = {
      v: 1,
      pr: 7,
      attempts: [
        { headSha: HEAD, finding: { kind: 'ci', runId: HEAD } },
        { headSha: HEAD, finding: { kind: 'ci', runId: HEAD } },
      ],
    };
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'failed', attempts: record });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'hold', reason: 'ci-red-attempts-spent' });
    expect(result!.started).toBeUndefined();
  });

  it('holds with an unread fixer record while the attempts store is unreadable', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'failed', attempts: 'unreadable' });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'hold', reason: 'unread' });
  });

  it('starts normally on a PR with no prior fixer attempt', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const w = world({ deskPath: path.join(repoRoot, 'desk'), workerState: 'failed', attempts: rerunSeen(HEAD), agentRunStarts: starts });
    const [result] = await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
  });

  it('returns once the process launches, while the run is still going', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const results = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world());
    expect(results[0]!.started).toEqual({ started: true, pid: 9001 });
  });

  it('refuses the start with the connector reason when the run could not be started', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ agentRunOutcome: 'never-spawns' });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'failed' });
  });

  it('refuses the start by name when the process reports ok but never calls onStarted', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ agentRunOutcome: 'exits-unstarted' });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'command-exited-unstarted' });
  });

  it('refuses the start with the rejection message when the run call itself throws', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ agentRunOutcome: 'rejects' });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'spawn failed' });
  });

  it('refuses the start when the worktree cannot be created', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ addOk: false });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'worktree-failed' });
  });

  it('refuses the start when the role file cannot be read', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const w = world({ roleText: null });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: false, why: 'role-files-failed' });
  });

  it('starts with the origin text and its maxTurns, not the main checkout copy', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const agentsDir = path.join(repoRoot, '.claude', 'agents');
    fs.mkdirSync(agentsDir, { recursive: true });
    fs.writeFileSync(path.join(agentsDir, 'fixer.md'), '---\ndescription: Dirty copy.\nmaxTurns: 99\n---\n\nDirty body.\n');
    const runRequests: NonNullable<WorldOptions['runRequests']> = [];
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ runRequests }));
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(runRequests[0]!.fragment).toContain('--max-turns 7');
    expect(runRequests[0]!.fragment).not.toContain('--max-turns 99');
    const agents = JSON.parse(fs.readFileSync(path.join(repoRoot, '.plot', 'state', 'fixer', '7', 'agents.json'), 'utf8'));
    expect(agents.fixer.prompt).toBe('Fix the finding.');
    expect(runRequests[0]!.fragment).toContain(path.join(repoRoot, '.plot', 'state', 'fixer', '7', 'settings.json'));
  });

  it("starts with the definition's tools as --allowedTools", async () => {
    const { repoRoot, scriptsDir } = fixture();
    const roleText = '---\ndescription: Fixes one review finding.\ntools:\n  - Read\n  - Write\n  - Bash\nmaxTurns: 7\n---\n\nFix the finding.\n';
    const runRequests: NonNullable<WorldOptions['runRequests']> = [];
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ runRequests, roleText }));
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    const fragment = runRequests[0]!.fragment;
    expect(fragment).toContain("--allowedTools 'Read,Write,Bash'");
    expect(fragment.indexOf('--allowedTools')).toBeLessThan(fragment.indexOf('--settings'));
  });

  it('fetches the default branch before it reads the role file', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const loads: string[] = [];
    await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ loads }));
    expect(loads.indexOf('fetch main')).toBeGreaterThanOrEqual(0);
    expect(loads.indexOf('fetch main')).toBeLessThan(loads.indexOf('read origin/main:.claude/agents/fixer.md'));
  });

  it('refuses the start, writes no role file and spends no attempt when the default branch cannot be fetched', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const starts: Started[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const dir = path.join(repoRoot, '.plot', 'state', 'fixer', '7');
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ defaultFetchOk: false, agentRunStarts: starts, appendCalls }));
    expect(result!.started).toEqual({ started: false, why: 'role-files-failed' });
    expect(starts).toHaveLength(0);
    expect(appendCalls).toEqual([]);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('creates the worktree at a run directory that does not exist yet, and leaves no lock behind', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const addCalls: string[] = [];
    const w = world({ addCalls });
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, w);
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(addCalls).toEqual([`${fixerRunDir(repoRoot, 7)}@${HEAD}`]);
    expect(fs.readdirSync(fixerRunDir(repoRoot, 7))).toEqual(['.git']);
    expect(fs.readdirSync(fixerLockDir(repoRoot, 7))).toEqual([]);
  });

  it('refuses the start as lock-held while another start holds the PR lock', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const lockDir = fixerLockDir(repoRoot, 7);
    fs.mkdirSync(lockDir, { recursive: true });
    const held = takeContinueLock(lockDir);
    expect(held).not.toBeNull();
    try {
      const addCalls: string[] = [];
      const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ addCalls }));
      expect(result!.started).toEqual({ started: false, why: 'lock-held' });
      expect(addCalls).toEqual([]);
    } finally {
      releaseContinueLock(lockDir, held!);
    }
  });

  it('starts over a run directory an earlier failed start left empty or holding only its lock files', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const runDir = fixerRunDir(repoRoot, 7);
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, '.plot-worker.continue.lock'), 'stale');
    fs.writeFileSync(path.join(runDir, '.plot-worker.continue.lock.guard'), '');
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world());
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(fs.readdirSync(runDir)).toEqual(['.git']);
  });

  it('refuses the start as worktree-leftover where the run directory holds anything else, and removes nothing', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const runDir = fixerRunDir(repoRoot, 7);
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, '.git'), 'gitdir: elsewhere\n');
    const addCalls: string[] = [];
    const removeCalls: string[] = [];
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ addCalls, removeCalls }));
    expect(result!.started).toEqual({ started: false, why: 'worktree-leftover' });
    expect(addCalls).toEqual([]);
    expect(removeCalls).toEqual([]);
    expect(fs.readdirSync(runDir)).toEqual(['.git']);
  });

  it('removes the worktree it created when the start fails after creating it, so the next start succeeds', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const removeCalls: string[] = [];
    const [failed] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ appendOk: false, removeCalls }));
    expect(failed!.started).toEqual({ started: false, why: 'append-failed' });
    expect(removeCalls).toEqual([fixerRunDir(repoRoot, 7)]);
    expect(fs.existsSync(fixerRunDir(repoRoot, 7))).toBe(false);

    const [retried] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world());
    expect(retried!.started).toEqual({ started: true, pid: 9001 });
  });

  it('removes nothing when the start fails before it created the worktree', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const removeCalls: string[] = [];
    const [result] = await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir }, world({ prState: 'fail', removeCalls }));
    expect(result!.started).toEqual({ started: false, why: 'unaskable' });
    expect(removeCalls).toEqual([]);
  });
});

describe('fixerTick logs each step to the run log', () => {
  it('logs a started fixer as fixer-start, moved', async () => {
    const opts = fixture();
    await fixerTick([highRow], baseReadings, opts, world());
    expect(opts.runLog.lines).toEqual([
      { plan: '', branch: 'feature/x', pr: '7', head: HEAD, step: 'fixer-start', outcome: 'moved', at: new Date(NOW).toISOString() },
    ]);
  });

  it('logs a refused start once per PR, head and reason, across ticks', async () => {
    const opts = fixture();
    const logged = new Set<string>();
    const w = world({ prState: { number: 7, state: 'CLOSED', headSha: HEAD } });
    await fixerTick([highRow], baseReadings, opts, w, logged);
    await fixerTick([highRow], baseReadings, opts, w, logged);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['fixer-start', 'failed: pr-not-open']]);
  });

  it('names the plan that names the branch on fixer-start, read back through the file adapter', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const runLog = runLogFile({ home: path.join(repoRoot, 'run-log') });
    const planOf = async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : '');
    await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir, runLog, planOf }, world());
    const read = await runLog.read();
    expect(read.ok && read.value.map((l) => [l.plan, l.branch, l.step, l.outcome])).toEqual([['2026-12-05-plan-a', 'feature/x', 'fixer-start', 'moved']]);
  });

  it('writes an empty plan on fixer-start where no plan names the branch, and the line reads back', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const runLog = runLogFile({ home: path.join(repoRoot, 'run-log') });
    await fixerTick([highRow], baseReadings, { repoRoot, scriptsDir, runLog, planOf: async () => '' }, world());
    const read = await runLog.read();
    expect(read.ok && read.value.map((l) => [l.plan, l.branch, l.step])).toEqual([['', 'feature/x', 'fixer-start']]);
  });

  it('logs nothing for a row whose step is not a fixer start', async () => {
    const opts = fixture();
    await fixerTick([baseRow], baseReadings, opts, world());
    expect(opts.runLog.lines).toEqual([]);
  });
});

describe('fixerTick — nobody', () => {
  const spentRecord: FixerAttemptsRecord = {
    v: 1,
    pr: 7,
    attempts: [
      { headSha: HEAD, finding: { kind: 'ci', runId: HEAD } },
      { headSha: HEAD, finding: { kind: 'ci', runId: HEAD } },
    ],
  };
  const spentWorld = () => world({ workerState: 'failed', attempts: spentRecord });
  const nobodyOf = async (runLog: ReturnType<typeof runLogFile>) => {
    const read = await runLog.read();
    expect(read.ok).toBe(true);
    return read.ok ? read.value.filter((l) => l.step === 'nobody') : [];
  };
  const setup = (failCode = 0) => {
    const { repoRoot, scriptsDir } = fixture();
    const home = path.join(repoRoot, 'run-log');
    const sent: string[] = [];
    const opts = {
      repoRoot,
      scriptsDir,
      runLog: runLogFile({ home }),
      planOf: async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : ''),
      notifier: async () => notifierFixture({ sent, failCode }),
    };
    return { opts, home, sent };
  };

  it('appends one nobody line and sends one notification for a ci-red-attempts-spent hold, read back through the file adapter', async () => {
    const { opts, sent } = setup();
    const [result] = await fixerTick([ciRedRow], baseReadings, opts, spentWorld());
    expect(result!.step).toEqual({ step: 'hold', reason: 'ci-red-attempts-spent' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('#7');
    expect(sent[0]).toContain('ci-red-attempts-spent');
    const lines = await nobodyOf(opts.runLog);
    expect(lines).toEqual([
      {
        plan: '2026-12-05-plan-a',
        branch: 'feature/x',
        pr: '7',
        head: HEAD,
        step: 'nobody',
        outcome: 'sent: ci-red-attempts-spent',
        at: new Date(NOW).toISOString(),
      },
    ]);
  });

  it('sends nothing on a second tick on the same head, and nothing after a restart reads the same log', async () => {
    const { opts, home, sent } = setup();
    await fixerTick([ciRedRow], baseReadings, opts, spentWorld());
    await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, spentWorld());
    // A fleetd restart: new options, a new run-log instance, a new refusal set.
    const restarted = { ...opts, runLog: runLogFile({ home }) };
    await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 120_000 }, restarted, spentWorld(), new Set());
    expect(sent).toHaveLength(1);
    expect(await nobodyOf(restarted.runLog)).toHaveLength(1);
  });

  it('sends one notification for a new head', async () => {
    const { opts, sent } = setup();
    await fixerTick([ciRedRow], baseReadings, opts, spentWorld());
    const moved: PrIndexRow = { ...ciRedRow, headSha: OTHER_HEAD, checksSha: OTHER_HEAD };
    const movedRecord: FixerAttemptsRecord = {
      ...spentRecord,
      attempts: [...spentRecord.attempts, { headSha: OTHER_HEAD, finding: { kind: 'ci', runId: OTHER_HEAD } }],
    };
    await fixerTick([moved], baseReadings, opts, world({ workerState: 'failed', attempts: movedRecord }));
    expect(sent).toHaveLength(2);
    expect((await nobodyOf(opts.runLog)).map((l) => l.head)).toEqual([HEAD, OTHER_HEAD]);
  });

  it('appends the line for a send that fails, and the next tick sends nothing', async () => {
    const { opts, sent } = setup(3);
    await fixerTick([ciRedRow], baseReadings, opts, spentWorld());
    await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, spentWorld());
    expect(sent).toHaveLength(1);
    expect((await nobodyOf(opts.runLog)).map((l) => l.outcome)).toEqual(['failed 3: ci-red-attempts-spent']);
  });

  it('writes unaskable and sends nothing where no notifier is threaded', async () => {
    const { opts } = setup();
    const { notifier: _none, ...bare } = opts;
    await fixerTick([ciRedRow], baseReadings, bare, spentWorld());
    expect((await nobodyOf(bare.runLog)).map((l) => l.outcome)).toEqual(['unaskable: ci-red-attempts-spent']);
  });

  it('notifies once for a fixer start held after a failed start', async () => {
    const { opts, sent } = setup();
    const record: FixerAttemptsRecord = rerunSeen(HEAD, {
      v: 1,
      pr: 7,
      attempts: [{ headSha: HEAD, finding: { kind: 'ci', runId: HEAD }, start: 'failed' }],
    });
    const w = world({ deskPath: path.join(opts.repoRoot, 'desk'), workerState: 'failed', attempts: record });
    const [result] = await fixerTick([ciRedRow], baseReadings, opts, w);
    expect(result!.started).toEqual({ started: false, why: 'fixer-start-failed' });
    expect(sent).toHaveLength(1);
    await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, w);
    expect(sent).toHaveLength(1);
    expect((await nobodyOf(opts.runLog)).map((l) => l.outcome)).toEqual(['sent: fixer-start-failed']);
  });

  it('writes nothing for a hold the next tick can clear', async () => {
    const { opts, sent } = setup();
    await fixerTick([highRow], baseReadings, opts, world({ prState: { number: 7, state: 'CLOSED', headSha: HEAD } }));
    expect(sent).toHaveLength(0);
    expect(await nobodyOf(opts.runLog)).toEqual([]);
  });

  it('keeps every result where the run-log append fails', async () => {
    const { opts, sent } = setup();
    const failing = { ...opts, runLog: { read: async () => ({ ok: true, value: [] }), append: async () => ({ ok: false, why: 'failed' }) } as never };
    const results = await fixerTick([ciRedRow, { ...highRow, number: 8 }], baseReadings, failing, spentWorld());
    expect(results.map((r) => r.pr)).toEqual([7, 8]);
    expect(sent).toHaveLength(1);
  });
});

describe('runAutoFixerPass', () => {
  it('runs the fixer tick over the rows its reading returns', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const results = await runAutoFixerPass(opts, new Set(), NOW, world({ agentRunStarts: starts }), async () => ({
      rows: [highRow],
      readings: baseReadings,
    }));
    expect(results?.map((r) => r.started)).toEqual([{ started: true, pid: 9001 }]);
    expect(starts).toHaveLength(1);
  });

  it('starts nothing where the reading has nothing to act on', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    expect(await runAutoFixerPass(opts, new Set(), NOW, world({ agentRunStarts: starts }), async () => null)).toBeNull();
    expect(starts).toHaveLength(0);
  });
});

describe('fixerTick keeps one fixer per PR', () => {
  it('records the attempt with an in-flight mark before the launch, then marks the fixer pid', async () => {
    const opts = fixture();
    const order: string[] = [];
    const markCalls: { pr: number; index: number; mark: FixerInFlight | null }[] = [];
    await fixerTick([highRow], baseReadings, opts, world({ order, markCalls }));
    expect(order).toEqual(['host', 'add', 'append', 'launch', 'mark']);
    expect(markCalls).toEqual([{ pr: 7, index: 0, mark: { pid: 9001, startedAt: new Date(NOW).toISOString() } }]);
  });

  it('holds a second tick while the fixer runs, and spends no second attempt', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const w = world({ agentRunStarts: starts, appendCalls });
    await fixerTick([highRow], baseReadings, opts, w);
    const [second] = await fixerTick([highRow], baseReadings, opts, w);
    expect(second!.step).toEqual({ step: 'hold', reason: 'fixer-in-flight' });
    expect(second!.started).toBeUndefined();
    expect(appendCalls).toHaveLength(1);
    expect(starts).toHaveLength(1);
  });

  it('holds while the starter pid stands in for a fixer whose pid was not recorded', async () => {
    const opts = fixture();
    const appendCalls: { pr: number; headSha: string }[] = [];
    const w = world({ markOk: false, appendCalls });
    await fixerTick([highRow], baseReadings, opts, w);
    const [second] = await fixerTick([highRow], baseReadings, opts, w);
    expect(second!.step).toEqual({ step: 'hold', reason: 'fixer-in-flight' });
    expect(appendCalls).toHaveLength(1);
  });

  it('once the fixer has ended, removes its worktree, clears the mark, logs fixer-end, and can start attempt 2', async () => {
    const opts = fixture();
    let check: PidCheck = 'alive';
    const removeCalls: string[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const starts: Started[] = [];
    const w = world({ pidCheck: () => check, removeCalls, appendCalls, agentRunStarts: starts });
    await fixerTick([highRow], baseReadings, opts, w);
    expect(fs.existsSync(fixerRunDir(opts.repoRoot, 7))).toBe(true);

    check = 'dead';
    const [second] = await fixerTick([highRow], baseReadings, opts, w);
    expect(removeCalls).toEqual([fixerRunDir(opts.repoRoot, 7)]);
    expect(second!.started).toEqual({ started: true, pid: 9002 });
    expect(appendCalls).toHaveLength(2);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([
      ['fixer-start', 'moved'],
      ['fixer-end', 'moved'],
      ['fixer-start', 'moved'],
    ]);

    const [third] = await fixerTick([highRow], baseReadings, opts, w);
    expect(third!.step.step).not.toBe('fixer');
    expect(appendCalls).toHaveLength(2);
    expect(starts).toHaveLength(2);
  });

  it('starts a fixer on the red head an ended fixer pushed, while the desk reads elsewhere', async () => {
    const opts = fixture();
    const record: FixerAttemptsRecord = {
      v: 1,
      pr: 7,
      attempts: [{ headSha: HEAD, finding: { kind: 'ci', runId: HEAD }, inFlight: { pid: 4242, startedAt: 't' } }],
    };
    const starts: Started[] = [];
    const w = world({ pidCheck: () => 'dead', attempts: rerunSeen(OTHER_HEAD, record), workerState: 'elsewhere', agentRunStarts: starts, prState: { number: 7, state: 'OPEN', headSha: OTHER_HEAD } });
    const pushedRed: PrIndexRow = { ...ciRedRow, headSha: OTHER_HEAD, checksSha: OTHER_HEAD };
    const [first] = await fixerTick([pushedRed], baseReadings, opts, w);
    expect(first!.step).toEqual({ step: 'fixer', head: OTHER_HEAD, evidence: 'ci-red' });
    expect(first!.started).toEqual({ started: true, pid: 9001 });
  });

  it('does not start a fixer on a red head no ended fixer pushed, while the desk reads elsewhere', async () => {
    const opts = fixture();
    const record: FixerAttemptsRecord = {
      v: 1,
      pr: 7,
      attempts: [{ headSha: HEAD, finding: { kind: 'ci', runId: HEAD }, inFlight: { pid: 4242, startedAt: 't' } }],
    };
    const starts: Started[] = [];
    const w = world({ pidCheck: () => 'dead', attempts: record, workerState: 'elsewhere', agentRunStarts: starts });
    const [first] = await fixerTick([ciRedRow], baseReadings, opts, w);
    expect(first!.step.step).not.toBe('fixer');
    expect(starts).toHaveLength(0);
  });

  it('keeps the fixer in flight while the process table cannot answer for its pid', async () => {
    const opts = fixture();
    const removeCalls: string[] = [];
    const w = world({ pidCheck: () => 'unanswerable', removeCalls });
    await fixerTick([highRow], baseReadings, opts, w);
    const [second] = await fixerTick([highRow], baseReadings, opts, w);
    expect(second!.step).toEqual({ step: 'hold', reason: 'fixer-in-flight' });
    expect(removeCalls).toEqual([]);
  });

  it('spends no attempt on a refusal before the launch', async () => {
    for (const refusal of [
      { prState: { number: 7, state: 'CLOSED' as const, headSha: HEAD }, why: 'pr-not-open' },
      { prState: { number: 7, state: 'OPEN' as const, headSha: OTHER_HEAD }, why: 'head-moved' },
      { prState: 'fail' as const, why: 'unaskable' },
      { addOk: false, why: 'worktree-failed' },
      { roleText: null, why: 'role-files-failed' },
      { verdictText: null, why: 'findings-unread' },
      { verdictText: '  \n', why: 'findings-empty' },
    ]) {
      const opts = fixture();
      const appendCalls: { pr: number; headSha: string }[] = [];
      const { why, ...options } = refusal;
      const [result] = await fixerTick([highRow], baseReadings, opts, world({ ...options, appendCalls }));
      expect(result!.started).toEqual({ started: false, why });
      expect(appendCalls).toEqual([]);
    }
  });

  it('spends the attempt and clears its mark when the launch never starts a process', async () => {
    const opts = fixture();
    const appendCalls: { pr: number; headSha: string }[] = [];
    const markCalls: { pr: number; index: number; mark: FixerInFlight | null }[] = [];
    const removeCalls: string[] = [];
    const w = world({ agentRunOutcome: 'never-spawns', appendCalls, markCalls, removeCalls });
    const [result] = await fixerTick([highRow], baseReadings, opts, w);
    expect(result!.started).toEqual({ started: false, why: 'failed' });
    expect(appendCalls).toHaveLength(1);
    expect(markCalls).toEqual([{ pr: 7, index: 0, mark: null }]);
    expect(removeCalls).toEqual([fixerRunDir(opts.repoRoot, 7)]);
    const [next] = await fixerTick([highRow], baseReadings, opts, w);
    expect(next!.started).toEqual({ started: false, why: 'failed' });
    expect(appendCalls).toHaveLength(2);
  });

  it('marks the attempt it appended, after earlier attempts in the record', async () => {
    const opts = fixture();
    const markCalls: { pr: number; index: number; mark: FixerInFlight | null }[] = [];
    const record: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ headSha: OTHER_HEAD, finding: { kind: 'high', hash: 'h' } }] };
    await fixerTick([highRow], baseReadings, opts, world({ attempts: record, markCalls }));
    expect(markCalls.map((c) => c.index)).toEqual([1]);
  });
});

describe('fixerTick gives the fixer its evidence', () => {
  it('starts a HIGH fixer with the PR, its head and the review findings of that head', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const verdictFiles: string[] = [];
    await fixerTick([highRow], baseReadings, opts, world({ agentRunStarts: starts, verdictFiles }));
    expect(verdictFiles).toEqual([path.join(opts.repoRoot, '.git', 'plot', 'state', 'reviews', `7-${HEAD}.md`)]);
    const prompt = starts[0]!.prompt;
    expect(prompt).toContain('pull request #7 (https://host/pr/7)');
    expect(prompt).toContain(`head ${HEAD}`);
    expect(prompt).toContain('`git push origin HEAD:feature/x`');
    expect(prompt).toContain(FINDINGS.trim());
  });

  it('starts a CI-red fixer with the failing checks, and reads no verdict file', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const verdictFiles: string[] = [];
    const w = world({ deskPath: path.join(opts.repoRoot, 'desk'), workerState: 'failed', agentRunStarts: starts, verdictFiles, attempts: rerunSeen(HEAD) });
    await fixerTick([ciRedRow], baseReadings, opts, w);
    expect(starts[0]!.prompt).toContain('The failing checks: unit, lint.');
    expect(verdictFiles).toEqual([]);
  });

  it('refuses a HIGH start whose findings cannot be read before it asks the host', async () => {
    const opts = fixture();
    const order: string[] = [];
    const [result] = await fixerTick([highRow], baseReadings, opts, world({ verdictText: null, order }));
    expect(result!.started).toEqual({ started: false, why: 'findings-unread' });
    expect(order).toEqual([]);
  });
});

describe('fixerTick against a real git repository', () => {
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();

  const repo = () => {
    const repoRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-autofix-git-')));
    made.push(repoRoot);
    git(repoRoot, 'init', '-q', '-b', 'main');
    git(repoRoot, 'commit', '-q', '--allow-empty', '-m', 'init');
    const head = git(repoRoot, 'rev-parse', 'HEAD');
    return { repoRoot, head };
  };

  const realWorld = (repoRoot: string, head: string, options: WorldOptions = {}): FixerTickWorld => {
    const fake = world({ prState: { number: 7, state: 'OPEN', headSha: head }, ...options });
    const real = treesGit({ repoRoot, scriptDir: repoRoot });
    return { ...fake, trees: (o) => ({ ...real, forBranch: fake.trees(o).forBranch, fetch: fake.trees(o).fetch }) };
  };

  it('creates the fixer worktree detached at the head, and removes it after a failed start so a retry succeeds', async () => {
    const { repoRoot, head } = repo();
    const row: PrIndexRow = { ...highRow, headSha: head, plotReviewSha: head, plotReviewCheckedSha: head };
    const runDir = fixerRunDir(repoRoot, 7);
    const opts = { repoRoot, scriptsDir: repoRoot, runLog: runLogFixture() };

    const [failed] = await fixerTick([row], baseReadings, opts, realWorld(repoRoot, head, { appendOk: false }));
    expect(failed!.step).toEqual({ step: 'fixer', head, evidence: 'high' });
    expect(failed!.started).toEqual({ started: false, why: 'append-failed' });
    expect(fs.existsSync(runDir)).toBe(false);

    const [started] = await fixerTick([row], baseReadings, opts, realWorld(repoRoot, head));
    expect(started!.started).toEqual({ started: true, pid: 9001 });
    expect(git(runDir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
    expect(git(runDir, 'rev-parse', 'HEAD')).toBe(head);
  });

  it('starts a CI-red fixer while the dead desk worktree still holds the branch', async () => {
    const { repoRoot, head } = repo();
    const desk = path.join(repoRoot, '.worktrees', 'desk-x');
    git(repoRoot, 'worktree', 'add', '-q', '-b', 'feature/x', desk, head);
    // THE GIT REFUSAL THE START MUST NOT DEPEND ON: a second worktree cannot take the branch.
    expect(() => git(repoRoot, 'worktree', 'add', '-q', '-B', 'feature/x', path.join(repoRoot, 'other'), head)).toThrow();

    const row: PrIndexRow = { ...ciRedRow, headSha: head, checksSha: head };
    const opts = { repoRoot, scriptsDir: repoRoot, runLog: runLogFixture() };
    const starts: Started[] = [];
    const w = realWorld(repoRoot, head, { deskPath: desk, workerState: 'failed', agentRunStarts: starts, attempts: rerunSeen(head) });
    const [result] = await fixerTick([row], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'fixer', head, evidence: 'ci-red' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    const runDir = fixerRunDir(repoRoot, 7);
    expect(starts[0]!.worktree).toBe(runDir);
    expect(git(runDir, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(desk, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('feature/x');
  });

  it('removes the ended fixer worktree through git, so the next start can create it again', async () => {
    const { repoRoot, head } = repo();
    const row: PrIndexRow = { ...highRow, headSha: head, plotReviewSha: head, plotReviewCheckedSha: head };
    const opts = { repoRoot, scriptsDir: repoRoot, runLog: runLogFixture() };
    let check: PidCheck = 'alive';
    const starts: Started[] = [];
    const w = realWorld(repoRoot, head, { pidCheck: () => check, agentRunStarts: starts });
    await fixerTick([row], baseReadings, opts, w);
    check = 'dead';
    const [second] = await fixerTick([row], baseReadings, opts, w);
    expect(second!.started).toEqual({ started: true, pid: 9002 });
    expect(git(repoRoot, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length).toBe(2);
  });
});

describe('fixerTick bounds the fixer', () => {
  const secondRow: PrIndexRow = { ...highRow, number: 8, head: 'feature/y', url: 'https://host/pr/8' };

  it('passes the run bound, the role branch and the role gate in the request', async () => {
    const opts = fixture();
    const runRequests: NonNullable<WorldOptions['runRequests']> = [];
    await fixerTick([highRow], baseReadings, opts, world({ runRequests }));
    expect(runRequests).toHaveLength(1);
    expect(runRequests[0]!.boundSeconds).toBe(FIXER_BOUND_SECONDS);
    expect(FIXER_BOUND_SECONDS).toBeGreaterThan(0);
    expect(runRequests[0]!.env.PLOT_ROLE_BRANCH).toBe('feature/x');
    expect(runRequests[0]!.env.PLOT_ROLE_GATE).toContain('plot-work-gate.mjs');
  });

  it('clears the mark of a run that reached the bound and logs the bound as the cause', async () => {
    const opts = fixture();
    let check: PidCheck = 'alive';
    const w = world({ pidCheck: () => check });
    await fixerTick([highRow], { ...baseReadings, now: NOW - FIXER_BOUND_SECONDS * 1000 }, opts, w);
    check = 'dead';
    await fixerTick([highRow], baseReadings, opts, w);
    const end = opts.runLog.lines.find((l) => l.step === 'fixer-end');
    expect(end?.outcome).toMatch(/^failed: bound/);
    expect(JSON.stringify(opts.runLog.lines)).toContain('bound');
  });

  it('logs a run that ended inside the bound without the bound as its cause', async () => {
    const opts = fixture();
    let check: PidCheck = 'alive';
    const w = world({ pidCheck: () => check });
    await fixerTick([highRow], baseReadings, opts, w);
    check = 'dead';
    await fixerTick([highRow], baseReadings, opts, w);
    expect(JSON.stringify(opts.runLog.lines.filter((l) => l.step === 'fixer-end'))).not.toContain('bound');
  });

  const bothInScope: FixerTickReadings = baseReadings;

  it('holds a second PR as fixer-busy while the first fixer runs, then starts it once the first has ended', async () => {
    const opts = fixture();
    let check: PidCheck = 'alive';
    const starts: Started[] = [];
    const w = world({ pidCheck: () => check, agentRunStarts: starts, manifests: ['feature/x', 'feature/y'] });
    const [first, second] = await fixerTick([highRow, secondRow], bothInScope, opts, w);
    expect(first!.started?.started).toBe(true);
    expect(second!.started).toEqual({ started: false, why: 'fixer-busy' });
    expect(starts).toHaveLength(1);

    // The cap lifts: a cap that blocks forever fails here.
    check = 'dead';
    const results = await fixerTick([secondRow], bothInScope, opts, w);
    expect(results[0]!.started?.started).toBe(true);
    expect(starts).toHaveLength(2);
  });

  it('starts nothing without a free machine slot and names the reason once', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const logged = new Set<string>();
    const w = world({ agentRunStarts: starts });
    const starved = { ...baseReadings, slot: { held: [], headroom: async () => 'starved' as const, machineOverride: false } } as const;
    const [one] = await fixerTick([highRow], starved, opts, w, logged);
    await fixerTick([highRow], starved, opts, w, logged);
    expect(one!.started).toEqual({ started: false, why: 'starved' });
    expect(starts).toHaveLength(0);
    expect(opts.runLog.lines.filter((l) => l.outcome.includes('starved'))).toHaveLength(1);
  });

  it('starts nothing while no queue pass has been read', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const [one] = await fixerTick([highRow], { ...baseReadings, slot: null }, opts, world({ agentRunStarts: starts }));
    expect(one!.started).toEqual({ started: false, why: 'queue-unread' });
    expect(starts).toHaveLength(0);
  });

  it('adds the agent settings beside the role settings', async () => {
    const opts = fixture();
    const runRequests: NonNullable<WorldOptions['runRequests']> = [];
    await fixerTick([highRow], baseReadings, opts, world({ runRequests, agentSettings: '/main/.plot/agent-settings.json' }));
    expect(runRequests[0]!.fragment).toContain("--settings '/main/.plot/agent-settings.json'");
    expect(runRequests[0]!.fragment.match(/--settings/g)).toHaveLength(2);
  });

  it('starts with the role settings alone and says so once where the agent settings are absent', async () => {
    const opts = fixture();
    const runRequests: NonNullable<WorldOptions['runRequests']> = [];
    const logged = new Set<string>();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const w = world({ runRequests, agentSettings: null });
    let check: PidCheck = 'alive';
    const w2 = { ...w, pidCheck: () => check };
    await fixerTick([highRow], baseReadings, opts, w2, logged);
    check = 'dead';
    await fixerTick([highRow], baseReadings, opts, w2, logged);
    const said = err.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('agent-settings'));
    err.mockRestore();
    expect(runRequests).toHaveLength(2);
    expect(runRequests[0]!.fragment.match(/--settings/g)).toHaveLength(1);
    expect(said).toHaveLength(1);
  });
});

describe('deskDeadFromWorkerState', () => {
  it('reads elsewhere, waiting and running as not dead, and the rest as dead', () => {
    expect(deskDeadFromWorkerState('elsewhere')).toEqual({ dead: false, why: 'elsewhere' });
    expect(deskDeadFromWorkerState('waiting')).toEqual({ dead: false, why: 'waiting' });
    expect(deskDeadFromWorkerState('running')).toEqual({ dead: false, why: 'live' });
    expect(deskDeadFromWorkerState('finished')).toEqual({ dead: true });
    expect(deskDeadFromWorkerState('failed')).toEqual({ dead: true });
    expect(deskDeadFromWorkerState('ended')).toEqual({ dead: true });
    expect(deskDeadFromWorkerState('none')).toEqual({ dead: true });
  });
});

describe('fixerRunDir', () => {
  it('names a worktree inside the repo, under .plot/fixer/<pr>', () => {
    expect(fixerRunDir('/repo', 7)).toBe(path.join('/repo', '.plot', 'fixer', '7'));
  });
});

const REFUSAL_LOG = "--agent 'fixer' not found. Available agents: claude, Explore, general-purpose\n";

/** A run result the test resolves by hand: the refused start `launchFixer` reads `finalText` from. */
const heldRefusal = () => {
  let resolve: (value: never) => void = () => undefined;
  const promise = new Promise<never>((r) => {
    resolve = r;
  });
  const refuse = () => resolve({ ok: true, value: { end: { answer: 'unstarted', detail: 'x' }, finalText: REFUSAL_LOG } } as never);
  return { promise, refuse };
};

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

describe('fixerTick records a failed start', () => {
  const run = async (order: 'reap-first' | 'result-first') => {
    const logged = new Set<string>();
    const opts = fixture();
    let check: PidCheck = 'alive';
    const held = heldRefusal();
    const w = world({ pidCheck: () => check, runResult: held.promise, logText: REFUSAL_LOG });
    await fixerTick([highRow], baseReadings, opts, w, logged);
    check = 'dead';
    if (order === 'result-first') {
      held.refuse();
      await settle();
    }
    const [reap] = await fixerTick([highRow], baseReadings, opts, w, logged);
    if (order === 'reap-first') {
      held.refuse();
      await settle();
    }
    const record = await w.attempts(opts).read(7);
    return { opts, w, reap, logged, record: record.ok ? record.value : null };
  };

  it.each(['reap-first', 'result-first'] as const)('writes the same record and one failed-start line, %s', async (order) => {
    const { opts, record } = await run(order);
    expect(record).toEqual({ v: 1, pr: 7, attempts: [{ headSha: HEAD, finding: expect.anything(), start: 'failed' }] });
    const ends = opts.runLog.lines.filter((l) => l.step === 'fixer-end' && l.outcome.startsWith('failed-start'));
    expect(ends.map((l) => l.outcome)).toEqual(["failed-start: --agent 'fixer' not found."]);
  });

  it('reads the refusal from the log where the result never arrives', async () => {
    const logged = new Set<string>();
    const opts = fixture();
    let check: PidCheck = 'alive';
    const w = world({ pidCheck: () => check, logText: REFUSAL_LOG });
    await fixerTick([highRow], baseReadings, opts, w, logged);
    check = 'dead';
    await fixerTick([highRow], baseReadings, opts, w, logged);
    const record = await w.attempts(opts).read(7);
    expect(record.ok && record.value !== 'none' && record.value !== 'unreadable' ? record.value.attempts[0]!.start : null).toBe('failed');
  });

  it('settles an ended attempt with no refusal in the log as moved and spends it', async () => {
    const logged = new Set<string>();
    const opts = fixture();
    let check: PidCheck = 'alive';
    const w = world({ pidCheck: () => check, logText: 'turn 60\nError: crashed\n' });
    await fixerTick([highRow], baseReadings, opts, w, logged);
    check = 'dead';
    await fixerTick([highRow], baseReadings, opts, w, logged);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome]).filter(([step]) => step === 'fixer-end')).toEqual([['fixer-end', 'moved']]);
  });

  it('holds the head once, and starts normally on a new head', async () => {
    const { opts, w, reap, logged } = await run('result-first');
    expect(reap.started).toEqual({ started: false, why: 'fixer-start-failed' });
    const [again] = await fixerTick([highRow], baseReadings, opts, w, logged);
    expect(again!.started).toEqual({ started: false, why: 'fixer-start-failed' });
    expect(opts.runLog.lines.filter((l) => l.outcome === 'failed: fixer-start-failed')).toHaveLength(1);

    const newHead: PrIndexRow = { ...highRow, headSha: OTHER_HEAD, plotReviewSha: OTHER_HEAD, plotReviewCheckedSha: OTHER_HEAD };
    const fresh = world({ attempts: (await w.attempts(opts).read(7)).ok ? ((await w.attempts(opts).read(7)) as { value: FixerAttemptsRecord }).value : 'none', prState: { number: 7, state: 'OPEN', headSha: OTHER_HEAD } });
    const [next] = await fixerTick([newHead], baseReadings, opts, fresh, logged);
    expect(next!.started).toMatchObject({ started: true });
  });
});

describe('fixerTick reads the fixer scope', () => {
  const HOUR = 3_600_000;
  const work = { at: NOW - 2 * HOUR, subject: 'fix: a thing', tree: 't2', parentTree: 't' };
  const deskless: PrIndexRow = { ...ciRedRow, headSince: new Date(NOW - 2 * HOUR).toISOString() };

  it('starts a fixer on a red PR no agent owns once its head stands for an hour', async () => {
    const starts: Started[] = [];
    const claimRanges: string[] = [];
    const [result] = await fixerTick([deskless], baseReadings, fixture(), world({ claims: [work], manifests: [], agentRunStarts: starts, claimRanges, attempts: rerunSeen(HEAD) }));
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(claimRanges).toEqual(['origin/main..origin/feature/x']);
  });

  it('holds a red PR no agent owns while a person pushed its head within the hour', async () => {
    const starts: Started[] = [];
    const recent: PrIndexRow = { ...ciRedRow, headSince: new Date(NOW - 10 * 60_000).toISOString() };
    const [result] = await fixerTick([recent], baseReadings, fixture(), world({ claims: [work], manifests: [], agentRunStarts: starts }));
    expect(result!.step).toEqual({ step: 'none', why: 'person-pushed-recently', leftMs: 50 * 60_000 });
    expect(starts).toHaveLength(0);
  });

  it('reads a manifest naming the branch as an agent owning it', async () => {
    const recent: PrIndexRow = { ...ciRedRow, headSince: new Date(NOW - 10 * 60_000).toISOString() };
    const [result] = await fixerTick([recent], baseReadings, fixture(), world({ claims: [work], manifests: ['feature/x'] }));
    expect(result!.step).not.toMatchObject({ why: 'person-pushed-recently' });
  });

  it.each([
    ['the worktree listing', { deskPath: 'fail' as const }],
    ['the registry', { manifests: 'fail' as const }],
    ['the claim commits', { claims: 'fail' as const }],
  ])('answers owner-unread and starts nothing where %s cannot be read', async (_name, over) => {
    const starts: Started[] = [];
    const [result] = await fixerTick([deskless], baseReadings, fixture(), world({ ...over, agentRunStarts: starts }));
    expect(result!.step).toEqual({ step: 'none', why: 'owner-unread' });
    expect(starts).toHaveLength(0);
  });

  it('answers base-unread for a row with no base, and reads no claim commits', async () => {
    const claimRanges: string[] = [];
    const { base: _base, ...bare } = ciRedRow;
    const [result] = await fixerTick([bare], baseReadings, fixture(), world({ claimRanges }));
    expect(result!.step).toEqual({ step: 'none', why: 'base-unread' });
    expect(claimRanges).toHaveLength(0);
  });

  it('answers base-unread where the default branch name is unread', async () => {
    const { defaultBranchName: _name, ...unread } = baseReadings;
    const [result] = await fixerTick([ciRedRow], unread, fixture(), world());
    expect(result!.step).toEqual({ step: 'none', why: 'base-unread' });
  });

  it('leaves a release PR and a PR into another base out of scope', async () => {
    const release: PrIndexRow = { ...ciRedRow, number: 8, head: 'changeset-release/main' };
    const other: PrIndexRow = { ...ciRedRow, number: 9, base: 'release/1' };
    const results = await fixerTick([release, other], baseReadings, fixture(), world());
    expect(results.map((r) => r.step)).toEqual([
      { step: 'none', why: 'release-pr' },
      { step: 'none', why: 'base-out-of-scope' },
    ]);
  });
});

describe('fixerTick on a conflicting PR', () => {
  const TIP = 'c'.repeat(40);
  const NEW_TIP = 'd'.repeat(40);
  const conflictRow: PrIndexRow = { ...baseRow, mergeable: 'conflicting' };
  const conflicting = { number: 7, state: 'OPEN' as const, headSha: HEAD, mergeable: 'conflicting' as const };
  const deadDesk = (repoRoot: string): WorldOptions => ({ deskPath: path.join(repoRoot, 'desk'), workerState: 'failed', prState: conflicting });
  const readRecord = async (w: FixerTickWorld, opts: ReturnType<typeof fixture>) => {
    const read = await w.attempts(opts).read(7);
    return read.ok ? read.value : 'unread';
  };

  it('fetches the base, reads its tip and records a conflict attempt on the head and tip', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const loads: string[] = [];
    const resolveCalls: string[] = [];
    const w = world({ ...deadDesk(opts.repoRoot), resolved: { 'origin/main': TIP }, agentRunStarts: starts, loads, resolveCalls });
    const [result] = await fixerTick([conflictRow], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'conflict' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(loads[0]).toBe('fetch main');
    expect(resolveCalls).toEqual(['origin/main']);
    expect(starts[0]!.prompt).toContain('git merge origin/main');
    const record = await readRecord(w, opts);
    expect(record).toMatchObject({ attempts: [{ headSha: HEAD, finding: { kind: 'conflict', head: HEAD, baseTip: TIP } }] });
  });

  it.each([
    ['the base tip does not resolve', {}],
    ['the base fetch fails', { resolved: { 'origin/main': TIP }, defaultFetchOk: false }],
    ['the base tip resolves empty', { resolved: { 'origin/main': '  ' } }],
  ])('answers unread and starts nothing where %s', async (_name, over) => {
    const opts = fixture();
    const starts: Started[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const w = world({ ...deadDesk(opts.repoRoot), ...over, agentRunStarts: starts, appendCalls });
    const [result] = await fixerTick([conflictRow], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'hold', reason: 'unread' });
    expect(result!.started).toBeUndefined();
    expect(starts).toHaveLength(0);
    expect(appendCalls).toHaveLength(0);
  });

  it('reads no base tip for a row that is not conflicting', async () => {
    const opts = fixture();
    const resolveCalls: string[] = [];
    const loads: string[] = [];
    await fixerTick([{ ...baseRow, mergeable: 'mergeable' }, baseRow], baseReadings, opts, world({ ...deadDesk(opts.repoRoot), resolveCalls, loads }));
    expect(resolveCalls).toEqual([]);
    expect(loads.filter((l) => l.startsWith('fetch'))).toEqual([]);
  });

  it('refuses not-conflicting where the host no longer answers conflicting, and leaves the record unchanged', async () => {
    const opts = fixture();
    const earlier: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ headSha: OTHER_HEAD, finding: { kind: 'ci', runId: OTHER_HEAD } }] };
    const starts: Started[] = [];
    const addCalls: string[] = [];
    const w = world({
      ...deadDesk(opts.repoRoot),
      prState: { ...conflicting, mergeable: 'unknown' },
      attempts: earlier,
      resolved: { 'origin/main': TIP },
      agentRunStarts: starts,
      addCalls,
    });
    const before = await readRecord(w, opts);
    const [result] = await fixerTick([conflictRow], baseReadings, opts, w);
    expect(result!.started).toEqual({ started: false, why: 'not-conflicting' });
    expect(await readRecord(w, opts)).toEqual(before);
    expect(before).toEqual(earlier);
    expect(starts).toHaveLength(0);
    expect(addCalls).toHaveLength(0);
  });

  it('holds a failed start on the same head and tip, and starts on a new base tip', async () => {
    const opts = fixture();
    const failed: FixerAttemptsRecord = {
      v: 1,
      pr: 7,
      attempts: [{ headSha: HEAD, finding: { kind: 'conflict', head: HEAD, baseTip: TIP }, start: 'failed' }],
    };
    const held = world({ ...deadDesk(opts.repoRoot), attempts: failed, resolved: { 'origin/main': TIP } });
    const [same] = await fixerTick([conflictRow], baseReadings, opts, held);
    expect(same!.started).toEqual({ started: false, why: 'fixer-start-failed' });

    const starts: Started[] = [];
    const moved = world({ ...deadDesk(opts.repoRoot), attempts: failed, resolved: { 'origin/main': NEW_TIP }, agentRunStarts: starts });
    const [next] = await fixerTick([conflictRow], baseReadings, opts, moved);
    expect(next!.started).toEqual({ started: true, pid: 9001 });
  });

  it('does not hold a conflict step on a failed CI-red start on the same head', async () => {
    const opts = fixture();
    const failed: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ headSha: HEAD, finding: { kind: 'ci', runId: HEAD }, start: 'failed' }] };
    const starts: Started[] = [];
    const w = world({ ...deadDesk(opts.repoRoot), attempts: failed, resolved: { 'origin/main': TIP }, agentRunStarts: starts });
    const [result] = await fixerTick([conflictRow], baseReadings, opts, w);
    expect(result!.started).toEqual({ started: true, pid: 9001 });
  });

  it('holds conflict-attempted once a conflict attempt ran on the head and tip', async () => {
    const opts = fixture();
    const ran: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ headSha: HEAD, finding: { kind: 'conflict', head: HEAD, baseTip: TIP } }] };
    const starts: Started[] = [];
    const w = world({ ...deadDesk(opts.repoRoot), attempts: ran, resolved: { 'origin/main': TIP }, agentRunStarts: starts });
    const [result] = await fixerTick([conflictRow], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'hold', reason: 'conflict-attempted' });
    expect(starts).toHaveLength(0);
  });
});

describe('deskDeadFromWorkerState never reads elsewhere as dead', () => {
  it('answers not dead for elsewhere, so a desk on another machine never counts as gone by itself', () => {
    expect(deskDeadFromWorkerState('elsewhere')).toEqual({ dead: false, why: 'elsewhere' });
  });
});

describe('fixerTick re-runs a red head once before a fixer starts', () => {
  const dead = (o: WorldOptions = {}): WorldOptions => ({ deskPath: path.join(os.tmpdir(), 'desk'), workerState: 'failed', ...o });
  const pendingRow: PrIndexRow = { ...ciRedRow, ciChecks: 'pending' };

  it('names the plan that names the branch on ci-rerun, read back through the file adapter', async () => {
    const { repoRoot, scriptsDir } = fixture();
    const runLog = runLogFile({ home: path.join(repoRoot, 'run-log') });
    const planOf = async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : '');
    await fixerTick([ciRedRow], baseReadings, { repoRoot, scriptsDir, runLog, planOf }, world(dead()));
    const read = await runLog.read();
    expect(read.ok && read.value.map((l) => [l.plan, l.step, l.outcome])).toEqual([['2026-12-05-plan-a', 'ci-rerun', 'moved: asked']]);
  });

  it('writes the re-run record before it calls rerunFailed, once, with the branch and head', async () => {
    const opts = fixture();
    const order: string[] = [];
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const [result] = await fixerTick([ciRedRow], baseReadings, opts, world(dead({ order, rerunCalls, agentRunStarts: starts })));
    expect(result!.step).toEqual({ step: 'rerun', head: HEAD });
    expect(order).toEqual(['runs-read', 'rerun-asked', 'rerun-call']);
    expect(rerunCalls).toEqual([`feature/x@${HEAD}`]);
    expect(starts).toHaveLength(0);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', 'moved: asked']]);
  });

  it('starts no fixer and makes no second call on a tick that reads the same stale failing row', async () => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ rerunCalls, agentRunStarts: starts }));
    await fixerTick([ciRedRow], baseReadings, opts, w);
    const [second] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, w);
    expect(second!.step).toEqual({ step: 'hold', reason: 'rerun-running' });
    expect(rerunCalls).toHaveLength(1);
    expect(starts).toHaveLength(0);
  });

  it('starts the fixer once a pending reading clears the re-run and the head reads failing again', async () => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ rerunCalls, agentRunStarts: starts }));
    await fixerTick([ciRedRow], baseReadings, opts, w);
    await fixerTick([pendingRow], { ...baseReadings, now: NOW + 60_000 }, opts, w);
    const [third] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 120_000 }, opts, w);
    expect(third!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(rerunCalls).toHaveLength(1);
    expect(starts).toHaveLength(1);
    expect(starts[0]!.prompt).toContain(`fleetd re-ran the failed jobs once on ${HEAD}, and they failed again.`);
  });

  it('starts the fixer once Checks wait passes with no cleared reading', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const w = world(dead({ agentRunStarts: starts }));
    await fixerTick([ciRedRow], baseReadings, opts, w);
    const [late] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + baseReadings.config.checksWaitMs + 1 }, opts, w);
    expect(late!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
  });

  it.each(['unaskable', 'failed'] as const)('records an %s re-run and starts the fixer on the next tick without the re-ran line', async (answer) => {
    const opts = fixture();
    const order: string[] = [];
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ order, rerunCalls, rerunAnswer: answer, agentRunStarts: starts }));
    await fixerTick([ciRedRow], baseReadings, opts, w);
    expect(order).toEqual(['runs-read', 'rerun-asked', 'rerun-call', `rerun-${answer}`]);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', `failed: ${answer}`]]);
    const [next] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, w);
    expect(next!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(rerunCalls).toHaveLength(1);
    expect(starts[0]!.prompt).toContain(`No re-run of the failed jobs ran on ${HEAD}`);
    expect(starts[0]!.prompt).not.toContain('fleetd re-ran the failed jobs');
  });

  it('holds with no record and no call while a run on the head has not concluded, and asks once it has', async () => {
    const opts = fixture();
    const order: string[] = [];
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const going = { order, rerunCalls, agentRunStarts: starts, shaRuns: ['failure', null] as const };
    const [first] = await fixerTick([ciRedRow], baseReadings, opts, world(dead(going)));
    expect(first!.step).toEqual({ step: 'rerun', head: HEAD });
    expect(order).toEqual(['runs-read']);
    expect(rerunCalls).toEqual([]);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', 'held: run-not-concluded']]);
    const [second] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, world(dead({ ...going, shaRuns: ['failure', 'success'] })));
    expect(second!.step).toEqual({ step: 'rerun', head: HEAD });
    expect(rerunCalls).toEqual([`feature/x@${HEAD}`]);
    expect(starts).toHaveLength(0);
  });

  it.each([
    ['no run concluded failure', ['timed_out', 'success'], 'no-failed-run'],
    ['no run at all', [], 'no-failed-run'],
    ['an unaskable read', 'unaskable', 'unaskable'],
    ['a failed read', 'failed', 'failed'],
  ] as const)('records %s without a call and starts the fixer on the next tick without the re-ran line', async (_name, shaRuns, answer) => {
    const opts = fixture();
    const order: string[] = [];
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ order, rerunCalls, shaRuns, agentRunStarts: starts }));
    await fixerTick([ciRedRow], baseReadings, opts, w);
    expect(order).toEqual(['runs-read', `rerun-${answer}`]);
    expect(rerunCalls).toEqual([]);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', `failed: ${answer}`]]);
    const [next] = await fixerTick([ciRedRow], { ...baseReadings, now: NOW + 60_000 }, opts, w);
    expect(next!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts[0]!.prompt).toContain(`No re-run of the failed jobs ran on ${HEAD}`);
    expect(starts[0]!.prompt).not.toContain('fleetd re-ran the failed jobs');
  });

  it('calls no re-run where the record cannot be written', async () => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    await fixerTick([ciRedRow], baseReadings, opts, world(dead({ rerunCalls, rerunMarkOk: false })));
    expect(rerunCalls).toEqual([]);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', 'failed: record-not-written']]);
  });

  it('re-runs a new head once more, and spends no fixer attempt', async () => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    const appendCalls: unknown[] = [];
    const w = world(dead({ rerunCalls, appendCalls, attempts: rerunSeen(HEAD), prState: { number: 7, state: 'OPEN', headSha: OTHER_HEAD } }));
    const [result] = await fixerTick([{ ...ciRedRow, headSha: OTHER_HEAD, checksSha: OTHER_HEAD }], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'rerun', head: OTHER_HEAD });
    expect(rerunCalls).toEqual([`feature/x@${OTHER_HEAD}`]);
    expect(appendCalls).toEqual([]);
  });
});

describe('fixerTick re-runs a runner failure and spends no fixer attempt', () => {
  const PLAYWRIGHT = 'Install Playwright system packages';
  const AGGREGATE = 'Require the selected jobs';
  const runnerReadings: FixerTickReadings = { ...baseReadings, steps: { runnerSteps: [PLAYWRIGHT], aggregateSteps: [AGGREGATE] } };
  const at = (ms: number): FixerTickReadings => ({ ...runnerReadings, now: ms });
  const dead = (o: WorldOptions = {}): WorldOptions => ({ deskPath: path.join(os.tmpdir(), 'desk'), workerState: 'failed', ...o });
  const pendingRow: PrIndexRow = { ...ciRedRow, ciChecks: 'pending' };
  const recordOf = async (w: FixerTickWorld, opts: ReturnType<typeof fixture>): Promise<FixerAttemptsRecord> => {
    const read = await w.attempts(opts).read(7);
    if (!read.ok || read.value === 'none') throw new Error('no record');
    return read.value;
  };
  const changeRun: ShaRun = {
    ...RUN_47238382825_ATTEMPT_2,
    jobs: [
      {
        name: 'unit',
        conclusion: 'failure',
        steps: ['success', 'failure', 'success'],
        stepNames: ['Set up job', 'Unit tests', 'Complete job'],
      },
    ],
  };

  it.each([
    ['attempt 1, a cancelled run whose gates job hit its time limit', RUN_47238382825_ATTEMPT_1],
    ['attempt 2, a failed Playwright step', RUN_47238382825_ATTEMPT_2],
  ])('replays run 47238382825 %s: re-runs, records cause runner, spends no ci attempt', async (_label, run) => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ runs: [run], rerunCalls, agentRunStarts: starts }));
    const [result] = await fixerTick([ciRedRow], runnerReadings, opts, w);
    expect(result!.step).toEqual({ step: 'rerun', head: HEAD });
    expect(rerunCalls).toEqual([`feature/x@${HEAD}`]);
    expect(starts).toHaveLength(0);
    const record = await recordOf(w, opts);
    expect(record.reruns).toEqual([{ headSha: HEAD, at: new Date(NOW).toISOString(), answer: 'asked', cause: 'runner' }]);
    expect(fixerAttemptsSpent(record, 'ci')).toBe(0);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toEqual([['ci-rerun', 'moved: asked, cause runner']]);
  });

  it('reads the Playwright step as the change where Runner steps is unset, and starts the fixer naming that cause', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const w = world(dead({ runs: [RUN_47238382825_ATTEMPT_2], agentRunStarts: starts }));
    const unset: FixerTickReadings = { ...baseReadings, steps: { runnerSteps: [], aggregateSteps: [AGGREGATE] } };
    await fixerTick([ciRedRow], unset, opts, w);
    await fixerTick([pendingRow], { ...unset, now: NOW + 60_000 }, opts, w);
    const [third] = await fixerTick([ciRedRow], { ...unset, now: NOW + 120_000 }, opts, w);
    expect(third!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
    expect(starts[0]!.prompt).toContain(`fleetd read the failed jobs' steps on ${HEAD}: at least one job failed in a step of the change, not in a runner step.`);
    const record = await recordOf(w, opts);
    expect(record.reruns?.[0]?.cause).toBeUndefined();
    expect(fixerAttemptsSpent(record, 'ci')).toBe(1);
  });

  it('reads a run with no job facts as unknown, and starts the fixer with one attempt naming that cause', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const { jobs: _, ...bare } = RUN_47238382825_ATTEMPT_2;
    const w = world(dead({ runs: [bare], agentRunStarts: starts }));
    await fixerTick([ciRedRow], runnerReadings, opts, w);
    await fixerTick([pendingRow], at(NOW + 60_000), opts, w);
    const [third] = await fixerTick([ciRedRow], at(NOW + 120_000), opts, w);
    expect(third!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
    expect(starts[0]!.prompt).toContain(`fleetd could not tell from the failed jobs' steps on ${HEAD} whether the change or the runner caused the failure.`);
    expect(fixerAttemptsSpent(await recordOf(w, opts), 'ci')).toBe(1);
  });

  it('re-runs a runner failure twice, the second not before Checks wait after the first cleared, then holds ci-runner-failure', async () => {
    const opts = fixture();
    const rerunCalls: string[] = [];
    const starts: Started[] = [];
    const w = world(dead({ runs: [RUN_47238382825_ATTEMPT_2], rerunCalls, agentRunStarts: starts }));
    const wait = runnerReadings.config.checksWaitMs;
    const cleared = NOW + 60_000;
    const [first] = await fixerTick([ciRedRow], at(NOW), opts, w);
    expect(first!.step).toEqual({ step: 'rerun', head: HEAD });
    await fixerTick([pendingRow], at(cleared), opts, w);
    const [early] = await fixerTick([ciRedRow], at(cleared + wait - 1), opts, w);
    expect(early!.step).toEqual({ step: 'hold', reason: 'ci-rerun-waiting' });
    expect(rerunCalls).toHaveLength(1);
    const [second] = await fixerTick([ciRedRow], at(cleared + wait), opts, w);
    expect(second!.step).toEqual({ step: 'rerun', head: HEAD });
    expect(rerunCalls).toHaveLength(2);
    await fixerTick([pendingRow], at(cleared + wait + 60_000), opts, w);
    const [third] = await fixerTick([ciRedRow], at(cleared + wait + 120_000), opts, w);
    expect(third!.step).toEqual({ step: 'hold', reason: 'ci-runner-failure' });
    expect(rerunCalls).toHaveLength(2);
    expect(starts).toHaveLength(0);
    const record = await recordOf(w, opts);
    expect(record.reruns?.map((r) => r.cause)).toEqual(['runner', 'runner']);
    expect(fixerAttemptsSpent(record, 'ci')).toBe(0);
    expect(opts.runLog.lines.map((l) => [l.step, l.outcome])).toContainEqual(['ci-rerun', 'held: ci-runner-failure']);
  });

  it('starts the fixer with exactly one attempt where the head reads as the change after a runner re-run', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const w = world(dead({ runs: [RUN_47238382825_ATTEMPT_2], agentRunStarts: starts }));
    await fixerTick([ciRedRow], runnerReadings, opts, w);
    await fixerTick([pendingRow], at(NOW + 60_000), opts, w);
    const changed = world(dead({ runs: [changeRun], agentRunStarts: starts, attempts: await recordOf(w, opts) }));
    const [result] = await fixerTick([ciRedRow], at(NOW + 120_000), opts, changed);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'ci-red' });
    expect(starts).toHaveLength(1);
    const record = await recordOf(changed, opts);
    expect(record.attempts).toHaveLength(1);
    expect(fixerAttemptsSpent(record, 'ci')).toBe(1);
  });
});

describe('fixerTick — routes', () => {
  const ROUTES_TAIL = (h: string, m: string) =>
    `Routes: HIGH ${h}; MEDIUM ${m}; LOW fixer 0 ticket 0 next-sprint 0 drop 0\n`;
  const NEXT_SPRINT_HIGH =
    'F1 HIGH leaks a token Route: next-sprint — outside the slice\n' +
    'Findings: HIGH 1, MEDIUM 0, LOW 0\n' +
    ROUTES_TAIL('fixer 0 ticket 0 next-sprint 1', 'fixer 0 ticket 0 next-sprint 0 drop 0');
  const FIXER_BOTH =
    'F1 HIGH nothing calls fixerTick Route: fixer — inside the slice\n' +
    'F2 MEDIUM a stale comment Route: fixer — same file\n' +
    'Findings: HIGH 1, MEDIUM 1, LOW 0\n' +
    ROUTES_TAIL('fixer 1 ticket 0 next-sprint 0', 'fixer 1 ticket 0 next-sprint 0 drop 0');

  const setup = () => {
    const { repoRoot, scriptsDir } = fixture();
    const sent: string[] = [];
    const opts = {
      repoRoot,
      scriptsDir,
      runLog: runLogFile({ home: path.join(repoRoot, 'run-log') }),
      planOf: async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : ''),
      notifier: async () => notifierFixture({ sent }),
    };
    return { opts, sent };
  };
  const linesOf = async (runLog: ReturnType<typeof runLogFile>, step: string) => {
    const read = await runLog.read();
    expect(read.ok).toBe(true);
    return read.ok ? read.value.filter((l) => l.step === step) : [];
  };

  it('starts no fixer and spends no attempt on a HIGH routed next-sprint, and leaves nobody to move it', async () => {
    const { opts } = setup();
    const starts: Started[] = [];
    const appendCalls: { pr: number; headSha: string }[] = [];
    const w = world({ verdictText: NEXT_SPRINT_HIGH, agentRunStarts: starts, appendCalls });
    const [result] = await fixerTick([highRow], baseReadings, opts, w);
    await fixerTick([highRow], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    expect(starts).toEqual([]);
    expect(appendCalls).toEqual([]);
    expect((await linesOf(opts.runLog, 'nobody')).map((l) => [l.head, l.outcome.endsWith('route-next-sprint')])).toEqual([[HEAD, true]]);
  });

  it('starts one fixer for a HIGH and a MEDIUM routed fixer, names both keys, and the writer adds two route lines', async () => {
    const { opts } = setup();
    const starts: Started[] = [];
    const w = world({ verdictText: FIXER_BOTH, agentRunStarts: starts });
    const [result] = await fixerTick([highRow], baseReadings, opts, w);
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(starts).toHaveLength(1);
    expect(starts[0]!.prompt).toContain('- F1 HIGH, route fixer: inside the slice');
    expect(starts[0]!.prompt).toContain('- F2 MEDIUM, route fixer: same file');
    await routeLinesTick([highRow], opts, NOW, { readVerdictFile: () => FIXER_BOTH });
    expect((await linesOf(opts.runLog, 'route')).map((l) => l.outcome)).toEqual(['fixer HIGH F1: inside the slice', 'fixer MEDIUM F2: same file']);
  });

  it('starts the fixer on a held head with a spent budget where a person decided fixer', async () => {
    const { opts } = setup();
    const starts: Started[] = [];
    const spent: FixerAttemptsRecord = {
      v: 1,
      pr: 7,
      attempts: [
        { headSha: HEAD, finding: { kind: 'high', hash: 'h1' } },
        { headSha: HEAD, finding: { kind: 'high', hash: 'h2' } },
      ],
    };
    const decision: RouteDecisionFileReading = {
      kind: 'record',
      record: { v: 1, pr: 7, head: HEAD, decision: 'fixer', at: '2026-12-09T08:00:00.000Z', by: 'jwloka', attempts: 2 },
    };
    const held = await fixerTick([highRow], baseReadings, opts, world({ verdictText: NEXT_SPRINT_HIGH, attempts: spent }));
    expect(held[0]!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    const w: FixerTickWorld = {
      ...world({ verdictText: NEXT_SPRINT_HIGH, agentRunStarts: starts, attempts: spent }),
      routeDecisions: () => ({ read: async () => ({ ok: true as const, value: decision }) }),
    };
    const [result] = await fixerTick([highRow], baseReadings, opts, w);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'high' });
    expect(result!.started).toEqual({ started: true, pid: 9001 });
    expect(starts).toHaveLength(1);
  });
});

describe('fixerTick — a PLOT-REROUTE marker', () => {
  const TWO_HIGH =
    'F1 HIGH nothing calls fixerTick Route: fixer — inside the slice\n' +
    'F2 HIGH the merge arm skips a hold Route: fixer — inside the slice\n' +
    'Findings: HIGH 2, MEDIUM 0, LOW 0\n' +
    'Routes: HIGH fixer 2 ticket 0 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0\n';

  const endWith = async (marker: string, row: PrIndexRow, extra: Partial<WorldOptions> = {}) => {
    const opts = fixture();
    let check: PidCheck = 'alive';
    const starts: Started[] = [];
    const w = world({ verdictText: TWO_HIGH, pidCheck: () => check, agentRunStarts: starts, ...extra });
    await fixerTick([highRow], baseReadings, opts, w);
    fs.writeFileSync(path.join(fixerRunDir(opts.repoRoot, 7), 'PLOT-REROUTE'), marker);
    check = 'dead';
    const [result] = await fixerTick([row], baseReadings, opts, w);
    const read = await w.attempts(opts).read(7);
    const record = read.ok && typeof read.value === 'object' ? read.value : null;
    return { opts, starts, result, record };
  };
  const stepsOf = (opts: ReturnType<typeof fixture>) => opts.runLog.lines.map((l) => [l.step, l.outcome]);

  it('records a reroute to ticket with no new commit, writes one same-sprint line per HIGH, and starts no second fixer', async () => {
    const { opts, starts, result, record } = await endWith('ticket: changes the merge arm\n', highRow);
    expect(record?.attempts[0]?.rerouted).toEqual({ route: 'ticket', reason: 'changes the merge arm' });
    expect(stepsOf(opts)).toEqual([
      ['fixer-start', 'moved'],
      ['route', 'same-sprint HIGH F1 by fixer: changes the merge arm'],
      ['route', 'same-sprint HIGH F2 by fixer: changes the merge arm'],
      ['fixer-end', 'rerouted'],
    ]);
    expect(starts).toHaveLength(1);
    expect(result!.step.step).not.toBe('fixer');
  });

  it('holds the head as route-next-sprint after a reroute to next-sprint', async () => {
    const { opts, starts, result, record } = await endWith('next-sprint: needs a new port', highRow);
    expect(record?.attempts[0]?.rerouted).toEqual({ route: 'next-sprint', reason: 'needs a new port' });
    expect(stepsOf(opts).filter(([step]) => step === 'route').map(([, o]) => o)).toEqual([
      'next-sprint HIGH F1 by fixer: needs a new port',
      'next-sprint HIGH F2 by fixer: needs a new port',
    ]);
    expect(result!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    expect(starts).toHaveLength(1);
  });

  it('refuses a marker beside a pushed commit and sets no field', async () => {
    const pushed: PrIndexRow = { ...highRow, headSha: OTHER_HEAD, plotReviewSha: OTHER_HEAD, plotReviewCheckedSha: OTHER_HEAD };
    const { opts, record } = await endWith('ticket: changes the merge arm', pushed);
    expect(record?.attempts[0]?.rerouted).toBeUndefined();
    expect(stepsOf(opts)).toContainEqual(['fixer-end', 'failed: reroute-after-commit']);
    expect(stepsOf(opts).filter(([step]) => step === 'route')).toEqual([]);
  });

  it('refuses a marker with a bad route or an empty reason and sets no field', async () => {
    for (const marker of ['later: no such route', 'ticket:   ', 'no colon at all']) {
      const { opts, record } = await endWith(marker, highRow);
      expect(record?.attempts[0]?.rerouted).toBeUndefined();
      expect(stepsOf(opts)).toContainEqual(['fixer-end', 'failed: reroute-unreadable']);
    }
  });

  it('settles a reroute on a verdict with no keys and writes no by-fixer line', async () => {
    const { opts, record } = await endWith('ticket: changes the merge arm', highRow, { verdictText: FINDINGS });
    expect(record?.attempts[0]?.rerouted).toEqual({ route: 'ticket', reason: 'changes the merge arm' });
    expect(stepsOf(opts)).toEqual([
      ['fixer-start', 'moved'],
      ['fixer-end', 'rerouted'],
    ]);
  });

  it('names the slice\'s builds: value in the HIGH prompt where a plan names the branch', async () => {
    const opts = fixture();
    const starts: Started[] = [];
    const plan = '# A plan\n\n## Slices\n\n- `feature/x` — the fixer slice <!-- builds: the fixer arm, fixerTick -->\n';
    const w: FixerTickWorld = { ...world({ agentRunStarts: starts }), planText: async () => plan };
    await fixerTick([highRow], baseReadings, opts, w);
    expect(starts[0]!.prompt).toContain('--- scope rule ---\nThe slice builds: the fixer arm, fixerTick\n');
    expect(starts[0]!.prompt).toContain('PLOT-REROUTE');
  });
});
