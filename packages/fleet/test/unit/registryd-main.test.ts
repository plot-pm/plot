import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { channelAddressFor, transcriptDirFor, TRANSCRIPT_HOME_ENV } from '@plot-pm/domain/adapters';
import { refusedSlicesFixture } from '@plot-pm/domain/adapters/refused-slices/refused-slices-fixture';
import { refusedRetriesFixture } from '@plot-pm/domain/adapters/refused-retries/refused-retries-fixture';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { answerRecordFile, ANSWER_RECORD_HOME_ENV } from '@plot-pm/domain/adapters/answer-record/answer-record-file';
import type { AgentRun, AgentRunEnd, AgentRunRequest, AgentRunResult } from '@plot-pm/domain/ports/agent-run';
import { UNBLOCKER_BOUND_SECONDS, unblockerDue } from '@plot-pm/domain/rules/unblocker-due';
import { MERGE_REASK_MS } from '@plot-pm/domain/rules/merge-reading';
import { prRefreshMsFor } from '../../src/shared/pr-refresh.ts';
import { QUESTION_MAX } from '../../src/shared/worker-question.ts';
import { join } from 'node:path';
import { connect, createServer } from 'node:net';

import {
  accountRate,
  argsFrom,
  sweepTempIfDue,
  startFreshAgents,
  startNothingDoneReleases,
  freshAgentDeskReads,
  mergeMemoOver,
  settledMergedHeadsFrom,
  reusedBranchNamesFrom,
  escalationWorldForRepo,
  notifierFor,
  notifyEscalations,
  queueWorldForRepo,
  readRegistry,
  reportTick,
  run,
  probeBeforeStarting,
  settleOnce,
  spendForTick,
  startAgents,
  unblockWorldForRepo,
  unblockPortsFor,
  worldForRepo,
  treeReadingOf,
  writersFor,
  writeSupervisionReport,
} from '../../src/server/entry/registryd-main.ts';
import { escalationMemory, readEscalations, ESCALATION_MEMORY_LIMIT } from '../../src/shared/escalations.ts';
import type { Notifier } from '@plot-pm/domain/ports/notifier';
import type { MergedAnswer } from '@plot-pm/domain/ports/host';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { PortResult } from '@plot-pm/domain';
import { whyNotReady } from '@plot-pm/domain/rules/queue';
import { readQueue, type QueueWorld, type HandOverWorld } from '../../src/shared/queue-reading.ts';
import type { Performer } from '@plot-pm/domain/ports/performer';
import type { ProbePrompt, WriteProbe } from '@plot-pm/domain/ports/write-probe';
import { startPromptOf, type StartPromptReadings } from '../../src/shared/probe-prompt.ts';
import type { HostAnswer, Scripts } from '@plot-pm/domain/ports/scripts';
import { QUEUE_HOLDS, type HeldSlice } from '@plot-pm/domain/rules/queue';
import { answered, failed, unaskable, PR_INDEX_VERSION } from '@plot-pm/domain';
import { reapProblems } from '@plot-pm/domain/rules/reapable';
import { TICK_INTERVAL_MS, applyUnblockDecisions, tick, type TickReport } from '../../src/server/entry/registryd.ts';
import { readTick, worldFrom, type SupervisorWorld } from '../../src/shared/supervisor.ts';
import type { AgentEntry } from '../../src/shared/registry.ts';
import type { UnblockWrite } from '@plot-pm/domain/workflows/decision';
import { SOCKET_TEMP_ROOT } from '../socket-root.ts';

const manifest = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    session: 'a1b2c3',
    resumeId: 'a1b2c3',
    branch: 'feature/one',
    worktree: '/estate/one',
    command: 'plot-worker-loop.sh',
    pid: '4242',
    attempts: 0,
    startedAt: '2026-09-04T10:00:00Z',
    ...over,
  });

describe('the daemon’s arguments', () => {
  it('loops by default, unbounded, at the measured interval, starting nothing', () => {
    expect(argsFrom([])).toEqual({
      once: false,
      max: 0,
      intervalMs: TICK_INTERVAL_MS,
      startAgents: false,
      sweepTemp: false,
    });
  });

  it('sweeps no temp path unless asked', () => {
    expect(argsFrom([])?.sweepTemp).toBe(false);
    expect(argsFrom(['--once'])?.sweepTemp).toBe(false);
    expect(argsFrom(['--sweep-temp'])?.sweepTemp).toBe(true);
  });

  it('starts no agent unless asked — deciding is the default, performing is opt-in', () => {
    // THE ONE WRITE THIS ARTIFACT PERFORMS, and it starts detached processes
    // that outlive the daemon. Off by default is what keeps *the tick decides
    // and performs nothing* true of every run that did not ask otherwise —
    // including a `--once` an operator types to see what the supervisor thinks.
    expect(argsFrom([])?.startAgents).toBe(false);
    expect(argsFrom(['--start-agents'])?.startAgents).toBe(true);
  });

  it('reads --dry-run and --start-agents as independent, not as opposites', () => {
    // A run without --start-agents already writes nothing, so --dry-run keeps
    // describing it. Refusing the pair would be a third state to reason about
    // for behaviour anyone can express by leaving the other flag off.
    expect(argsFrom(['--dry-run', '--start-agents'])?.startAgents).toBe(true);
  });

  it('takes --once', () => {
    expect(argsFrom(['--once'])?.once).toBe(true);
  });

  it('accepts --dry-run and changes nothing, because every run is one', () => {
    // The tick performs nothing, so refusing the flag would make an operator
    // think it changed something and omitting it would make them think it was
    // not considered.
    expect(argsFrom(['--dry-run'])).toEqual(argsFrom([]));
  });

  it('takes a bound', () => {
    expect(argsFrom(['--max', '3'])?.max).toBe(3);
  });

  it('refuses a bound that is not a whole number', () => {
    expect(argsFrom(['--max', 'lots'])).toBeNull();
    expect(argsFrom(['--max', '-1'])).toBeNull();
    expect(argsFrom(['--max', '1.5'])).toBeNull();
  });

  it('takes an interval in seconds', () => {
    expect(argsFrom(['--interval', '30'])?.intervalMs).toBe(30_000);
  });

  it('refuses an interval of zero, which would be a spin', () => {
    expect(argsFrom(['--interval', '0'])).toBeNull();
    expect(argsFrom(['--interval', 'soon'])).toBeNull();
  });

  it('refuses an argument it does not take rather than ignoring it', () => {
    expect(argsFrom(['--reap-everything'])).toBeNull();
  });
});

describe('reading the registry', () => {
  it('reads every manifest, in a stable order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registry-'));
    try {
      writeFileSync(join(dir, 'b.json'), manifest({ branch: 'feature/b' }));
      writeFileSync(join(dir, 'a.json'), manifest({ branch: 'feature/a' }));
      const entries = await readRegistry(dir, () => {});
      expect(entries.map((e) => e.branch)).toEqual(['feature/a', 'feature/b']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads a missing registry as no agents rather than as an error', async () => {
    // A repository that has dispatched nothing has no directory, and a
    // supervisor over no agents has nothing to do rather than being broken.
    expect(await readRegistry(join(tmpdir(), 'plot-no-such-registry'), () => {})).toEqual([]);
  });

  it('skips a manifest that does not parse, and says which', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registry-'));
    const warned: string[] = [];
    try {
      writeFileSync(join(dir, 'good.json'), manifest({ branch: 'feature/good' }));
      writeFileSync(join(dir, 'broken.json'), 'not json');
      const entries = await readRegistry(dir, (s) => warned.push(s));
      // ONE BAD FILE MUST NOT STOP THE TICK. Every other agent is still picked
      // up, and the file is named rather than silently dropped.
      expect(entries.map((e) => e.branch)).toEqual(['feature/good']);
      expect(warned.join('')).toContain('broken.json');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores files that are not manifests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registry-'));
    try {
      writeFileSync(join(dir, 'notes.md'), '# not a manifest');
      writeFileSync(join(dir, 'one.json'), manifest());
      expect(await readRegistry(dir, () => {})).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a world may hold a reading for one tick and no longer', () => {
  /**
   * THE MEASURED REASON THIS EXISTS. The first working daemon read the plan
   * estate once per agent and a tick over three agents cost 10.0-11.5 s;
   * `readPlans` walks 172 files. Read once per tick it is 3.5 s.
   *
   * A memo that outlived the tick would make the daemon hold state, which is the
   * one property this design does not have.
   */
  const worldWithMemo = () => {
    let walks = 0;
    let memo: number | null = null;
    const world: SupervisorWorld = {
      beginTick: () => {
        memo = null;
      },
      workerAlive: async () => false,
      merge: async () => 'merged',
      dirtyPath: async () => '',
      blockedMarker: async () => '',
      changesets: async () => [],
      workspacePackages: async () => ['plot'],
      usesChangesets: async () => 'uses' as const,
      planLine: async () => {
        if (memo === null) {
          walks += 1;
          memo = walks;
        }
        return null;
      },
      madeProgress: async () => true,
      headroom: async () => 'clear',
      deskFile: () => null,
      transcriptFound: () => false,
    };
    return { world, walks: () => walks };
  };

  const entries = [
    { branch: 'feature/a', worktree: '/estate/a', resumeId: '', attempts: 0 },
    { branch: 'feature/b', worktree: '/estate/b', resumeId: '', attempts: 0 },
    { branch: 'feature/c', worktree: '/estate/c', resumeId: '', attempts: 0 },
  ] as unknown as AgentEntry[];

  it('walks once for three agents in one tick', async () => {
    const { world, walks } = worldWithMemo();
    await readTick(entries, world);
    expect(walks()).toBe(1);
  });

  it('walks again on the next tick, so a change reaches it', async () => {
    const { world, walks } = worldWithMemo();
    await readTick(entries, world);
    await readTick(entries, world);
    expect(walks()).toBe(2);
  });

  it('works for a world that holds nothing and defines no beginTick', async () => {
    const built = worldFrom({
      repoRoot: '/estate',
      isAlive: async () => false,
      prMerged: async () => 'merged',
      dirtyPaths: async () => [],
      markers: async () => [],
      planLine: async () => null,
      workspacePackages: async () => [],
      usesChangesets: async () => 'uses' as const,
      madeProgress: async () => true,
      spawnCostMs: async () => 4,
      recordedPid: () => null,
    });
    await expect(readTick(entries, built)).resolves.toBeDefined();
  });

  it('calls beginTick before any reading is taken', async () => {
    const order: string[] = [];
    const world: SupervisorWorld = {
      beginTick: () => order.push('begin'),
      workerAlive: async () => {
        order.push('read');
        return false;
      },
      merge: async () => 'merged',
      dirtyPath: async () => '',
      blockedMarker: async () => '',
      changesets: async () => [],
      workspacePackages: async () => {
        order.push('read');
        return [];
      },
      usesChangesets: async () => 'uses' as const,
      planLine: async () => null,
      madeProgress: async () => true,
      headroom: async () => {
        order.push('read');
        return 'clear';
      },
      deskFile: () => null,
      transcriptFound: () => false,
    };
    await readTick(entries, world);
    expect(order[0]).toBe('begin');
  });
});

describe('where a tick’s report goes', () => {
  /** A completed tick, as `tick` builds one. */
  const completed = (): TickReport => ({
    startedAt: 0,
    costMs: 250,
    agents: 1,
    incomplete: '',
    // NULL IS *NOBODY ASKED*: this fixture is a supervision-only tick, which is
    // what a daemon given no queue world runs. An empty decision here would say
    // the queue was read and held nothing.
    handOver: null,
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: {
        agents: [],
        left: ['feature/one'],
        reaping: [],
        correcting: [],
        needingAPerson: [],
        deferred: [],
        unclaimed: [],
      },
    },
  });

  /** A tick that could not complete, as `tick` builds one. */
  const incomplete = (reason: string): TickReport => ({
    ...completed(),
    agents: 0,
    incomplete: reason,
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: {
        agents: [],
        left: [],
        reaping: [],
        correcting: [],
        needingAPerson: [],
        deferred: [],
        unclaimed: [],
      },
    },
  });

  /** A tick whose queue refused everything, as `matchQueue` reports one. */
  const refused = (): TickReport => ({
    ...completed(),
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: [],
      detail: {
        assignments: [],
        held: [
          { branch: 'feature/a', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' },
          { branch: 'feature/b', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' },
          { branch: 'feature/c', hold: 'already-merged', waitsOn: [], waitHeld: '', assignedTo: '' },
        ],
        idle: ['sess-1'],
        scaling: null,
      },
    },
  });

  it('names the held slices under their hold, so `--once` says what to fix', () => {
    // THE OPERATOR'S INSPECTION PATH. The summary line carries the counts a
    // daemon logs every 60 s; the names belong here, where somebody asked.
    const out: string[] = [];
    reportTick(refused(), (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text).toContain('held on no-brief (2):');
    expect(text).toContain('feature/a');
    expect(text).toContain('feature/b');
    expect(text).toContain('held on already-merged (1):');
    expect(text).toContain('feature/c');
  });

  it('names the prerequisite and why it held, under `held on waits`', () => {
    // THE EXACT FORM IS GREPPED. A reader acting on this line needs the
    // prerequisite's name and whether it is unmerged or unreachable — the
    // branch alone, as every other hold prints it, says neither.
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: {
          assignments: [],
          held: [
            {
              branch: 'bug/the-queue-reads-the-merge-subject',
              hold: 'waits',
              waitsOn: ['bug/the-merge-subject-is-one-rule'],
              waitHeld: 'unmerged',
              assignedTo: '',
            },
          ],
          idle: [],
          scaling: null,
        },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text).toContain('held on waits (1):');
    expect(text).toContain(
      '    bug/the-queue-reads-the-merge-subject — waits on bug/the-merge-subject-is-one-rule (unmerged)',
    );
  });

  it('joins several still-held prerequisites with a comma, one `waitHeld` word', () => {
    // ONE WORD IS ENOUGH: `prerequisiteAnswer` answers `unmerged` or
    // `unreachable` from the single flag `listingWhole`, so it reads the same
    // for every prerequisite on the branch.
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: {
          assignments: [],
          held: [
            {
              branch: 'bug/a-slice-waits-on-every-branch-it-names',
              hold: 'waits',
              waitsOn: ['bug/prereq-a', 'bug/prereq-b'],
              waitHeld: 'unmerged',
              assignedTo: '',
            },
          ],
          idle: [],
          scaling: null,
        },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text).toContain(
      '    bug/a-slice-waits-on-every-branch-it-names — waits on bug/prereq-a, bug/prereq-b (unmerged)',
    );
  });

  const heldReport = (held: readonly object[]): TickReport => ({
    ...completed(),
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: [],
      detail: { assignments: [], held: held as never, idle: [], scaling: null },
    },
  });
  const plain = { waitsOn: [], waitHeld: '', assignedTo: '' };

  it('names who refused, why and when, under `held on refused`', () => {
    const out: string[] = [];
    reportTick(
      heldReport([
        {
          branch: 'bug/x',
          hold: 'refused',
          ...plain,
          refusal: { session: 'sess-1', reason: 'the desk reset was refused', at: '2026-10-18T10:00:00.000Z' },
        },
      ]),
      (s) => out.push(s),
      () => {},
    );
    const text = out.join('');
    expect(text).toContain('held on refused (1):');
    expect(text).toContain('    bug/x — refused by sess-1: the desk reset was refused (2026-10-18T10:00:00.000Z); a dispatch of this slice releases it: plot-dispatch-command.mjs <plan-slug> --branch bug/x\n');
  });

  it('prints a refused hold with no recorded reason as refused, with the release sentence', () => {
    const out: string[] = [];
    reportTick(
      heldReport([
        { branch: 'bug/old', hold: 'refused', ...plain },
        { branch: 'bug/oldest', hold: 'refused', ...plain, refusal: { session: '', reason: '', at: '' } },
      ]),
      (s) => out.push(s),
      () => {},
    );
    const text = out.join('');
    expect(text).toContain(
      'held on refused (2):\n'
        + '    bug/old — refused; a dispatch of this slice releases it: plot-dispatch-command.mjs <plan-slug> --branch bug/old\n'
        + '    bug/oldest — refused; a dispatch of this slice releases it: plot-dispatch-command.mjs <plan-slug> --branch bug/oldest\n',
    );
    expect(text).not.toContain('undefined');
  });

  it('names the ref and path a no-brief hold read, in the words plot-dispatch.sh prints', () => {
    const out: string[] = [];
    reportTick(
      heldReport([
        { branch: 'bug/a', hold: 'no-brief', ...plain, briefAt: 'refs/remotes/origin/plot/state:.plot/briefs/a.md' },
      ]),
      (s) => out.push(s),
      () => {},
    );
    expect(out.join('')).toContain('held on no-brief (1):\n    bug/a — no brief at refs/remotes/origin/plot/state:.plot/briefs/a.md\n');
  });

  it('leaves the other holds\' lines unchanged beside a refused one', () => {
    const out: string[] = [];
    reportTick(
      heldReport([
        { branch: 'bug/a', hold: 'no-brief', ...plain },
        { branch: 'bug/b', hold: 'refused', ...plain, refusal: { session: 's', reason: 'r', at: '' } },
      ]),
      (s) => out.push(s),
      () => {},
    );
    const text = out.join('');
    expect(text).toContain('held on no-brief (1):\n    bug/a\n');
    expect(text).toContain('held on refused (1):\n    bug/b — refused by s: r; a dispatch of this slice releases it: plot-dispatch-command.mjs <plan-slug> --branch bug/b\n');
    expect(text.indexOf('held on refused')).toBeLessThan(text.indexOf('held on no-brief'));
  });

  it('names the agent a live manifest holds this branch for, under `held on assigned`', () => {
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: {
          assignments: [],
          held: [
            { branch: 'bug/x', hold: 'assigned', waitsOn: [], waitHeld: '', assignedTo: 'sess-1' },
          ],
          idle: [],
          scaling: null,
        },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text).toContain('held on assigned (1):');
    expect(text).toContain('    bug/x: assigned to sess-1');
  });

  it('names an orphaned claim and its release command, and reports the count', () => {
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: {
          assignments: [],
          held: [],
          idle: [],
          scaling: null,
          orphanedClaims: ['bug/stale-claim'],
        },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text).toContain('orphaned-claims=1');
    expect(text).toContain(
      '  bug/stale-claim: claim with no agent — plot-dispatch.sh --release bug/stale-claim',
    );
  });

  it('prints `orphaned-claims=0` once asked, rather than omitting the field', () => {
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: { assignments: [], held: [], idle: [], scaling: null, orphanedClaims: [] },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    expect(out.join('')).toContain('orphaned-claims=0');
  });

  it('omits `orphaned-claims=` when nobody asked', () => {
    // NULL IS *NOBODY ASKED*, the rule every other queue field follows: a tick
    // run without this reading must not claim the estate has zero orphans.
    const out: string[] = [];
    reportTick(refused(), (s) => out.push(s), () => {});
    expect(out.join('')).not.toContain('orphaned-claims=');
  });

  it('names a dead claim once, on the orphaned-claim line, with no separate dead-claim count', () => {
    const held: TickReport = {
      ...completed(),
      handOver: {
        outcome: 'decided',
        workflow: 'assign',
        writes: [],
        detail: {
          assignments: [],
          held: [],
          idle: [],
          scaling: null,
          orphanedClaims: ['bug/stale-claim'],
          deadClaims: ['bug/stale-claim'],
        },
      },
    };
    const out: string[] = [];
    reportTick(held, (s) => out.push(s), () => {});
    const text = out.join('');
    expect(text.match(/^ {2}bug\/stale-claim:/gm)).toHaveLength(1);
    expect(text).toContain(
      '  bug/stale-claim: claim with no agent — plot-dispatch.sh --release bug/stale-claim',
    );
    expect(text).not.toContain('dead-claims=');
  });

  it('omits a hold that refused nothing, where the summary line prints its zero', () => {
    // THE TWO PATHS DIFFER ON PURPOSE. A zero is a measurement on the counted
    // line and noise in a list of names — there are no slices to name.
    const out: string[] = [];
    reportTick(refused(), (s) => out.push(s), () => {});
    expect(out.join('')).not.toContain('held on not-claimable');
  });

  it('names nothing on a tick that never read a queue', () => {
    const out: string[] = [];
    reportTick(completed(), (s) => out.push(s), () => {});
    expect(out.join('')).not.toContain('held on ');
  });

  it('sends a completed tick to stdout', () => {
    const out: string[] = [];
    const err: string[] = [];
    expect(reportTick(completed(), (s) => out.push(s), (s) => err.push(s))).toBe(0);
    expect(out.join('')).toContain('agents=1');
    expect(err).toEqual([]);
  });

  it('sends an incomplete tick to stderr, which both units log separately', () => {
    // A person watching the error stream alone sees exactly the ticks that
    // could not be taken — which is what they look at when the supervisor is
    // not supervising.
    const out: string[] = [];
    const err: string[] = [];
    reportTick(incomplete('spawn git ENOMEM'), (s) => out.push(s), (s) => err.push(s));
    expect(out).toEqual([]);
    expect(err.join('')).toContain('incomplete');
    expect(err.join('')).toContain('spawn git ENOMEM');
  });

  it('says a one-shot run failed, so an operator’s exit code is honest', () => {
    expect(reportTick(incomplete('spawn git ENOMEM'), () => {}, () => {})).toBe(1);
    expect(reportTick(completed(), () => {}, () => {})).toBe(0);
  });

  it('says the next tick re-reads, because that is the whole recovery', () => {
    // No journal, no lock file, no resume path: the line names what happens
    // next so a reader does not go looking for one.
    const err: string[] = [];
    reportTick(incomplete('scandir failed'), () => {}, (s) => err.push(s));
    expect(err.join('')).toContain('next=re-reads');
  });
});

describe('what a looping tick prints does not follow what grows', () => {
  // `registryd.log` reached 69,776,046 bytes in seven days while `board.log`
  // beside it — same machine, same week, same kind of daemon — is 16,745. Each
  // test here grows ONE input and asserts the line count does not follow it.
  // Three inputs, three tests: they are proportional to different things, and a
  // single "grow the estate" test can never fire on the registry one.

  /** A supervision-only tick, as `tick` builds one. */
  const base = (): TickReport => ({
    startedAt: 0,
    costMs: 250,
    agents: 1,
    incomplete: '',
    handOver: null,
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: {
        agents: [],
        left: ['feature/one'],
        reaping: [],
        correcting: [],
        needingAPerson: [],
        deferred: [],
        unclaimed: [],
      },
    },
  });

  /** A tick holding `n` slices under `hold`. */
  const holding = (n: number, hold: HeldSlice['hold']): TickReport => ({
    ...base(),
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: [],
      detail: {
        assignments: [],
        held: Array.from({ length: n }, (_, i) => ({
          branch: `feature/b${i}`,
          hold,
          waitsOn: [],
          waitHeld: '' as const,
          assignedTo: '',
        })),
        idle: [],
        scaling: null,
      },
    },
  });

  /** A tick carrying `n` worktrees nobody dispatched. */
  const unclaiming = (n: number): TickReport => {
    const report = base();
    return {
      ...report,
      decision: {
        ...report.decision,
        detail: {
          ...report.decision.detail,
          unclaimed: Array.from({ length: n }, (_, i) => ({
            path: `/private/tmp/wt${i}`,
            branch: '',
            dirtyCount: 0,
            disposition: 'remove' as const,
            command: `git worktree remove /private/tmp/wt${i}`,
          })),
        },
      },
    };
  };

  /** What a looping tick wrote, as lines. */
  const looped = (report: TickReport): string[] => {
    const out: string[] = [];
    reportTick(report, (s) => out.push(s), () => {}, true);
    return out.join('').split('\n').filter((line) => line !== '');
  };

  it('does not follow the held-branch count, which is the 69 MB', () => {
    // `not-claimable` is a hold over the WHOLE ESTATE'S BACKLOG — 165 branches
    // here, re-enumerated 7,333 times. Growing it 20× must not grow the output
    // at all: the count is on the summary line, where it costs one field.
    expect(looped(holding(400, 'not-claimable')).length).toBe(
      looped(holding(20, 'not-claimable')).length,
    );
  });

  it('does not follow the undispatched-worktree count, which was 10.26%', () => {
    // PINNED SEPARATELY, and that is the point. `unclaimedLines` was 38,174
    // lines and 7,132,536 bytes under a comment claiming the unclaimed trees
    // "were twelve at their worst"; an earlier draft of the plan missed it
    // entirely, so a single combined test would let a partial fix pass.
    expect(looped(unclaiming(60)).length).toBe(looped(unclaiming(2)).length);
  });

  it('does not follow the unparseable-manifest count, which is zero bytes today', async () => {
    // THE ONE A "GROW THE ESTATE" TEST COULD NEVER FIRE. This emitter is
    // proportional to the REGISTRY, and it wrote none of the 69 MB — no
    // manifest was unparseable. It was found by enumerating every emitter
    // rather than by measuring output, and one malformed file makes it a
    // permanent per-tick line.
    const lines = async (n: number): Promise<number> => {
      const dir = mkdtempSync(join(tmpdir(), 'plot-registry-'));
      try {
        for (let i = 0; i < n; i += 1) writeFileSync(join(dir, `bad${i}.json`), 'not json');
        const err: string[] = [];
        await readRegistry(dir, (s) => err.push(s), true);
        return err.length;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    expect(await lines(50)).toBe(await lines(5));
  });

  it('caps a kept class rather than exempting it, at the peak one host outage makes', () => {
    // `whyNotReady` tests `merge-unknown` SECOND, before the claimable split,
    // and `landed` answers `unknown` for every slice when the host cannot be
    // asked — so ONE host outage moves the entire queue into a class this file
    // preserves. 574 is the measured peak here. Kept is not unbounded.
    const out = looped(holding(574, 'merge-unknown'));
    expect(out.length).toBeLessThan(20);
    expect(out.join('\n')).toContain('… and 562 more');
  });

  it('still names every queue-level class, because a debugger reads them', () => {
    // CATCHES OVER-DELETION, the failure mode of the draft that deleted all
    // five holds to fix one. Each of these is a refusal about a slice that was
    // actually queued: small, churning, and what somebody reads at 3am.
    //
    // `prior-unknown` IS NAMED FOR THAT REASON AND NOT BY DEFAULT. It is the
    // hold an operator is waiting on a branch for, and under HTTP 429 the slice
    // they waited for appeared only as a count (#1094) — because the word was
    // `not-claimable`, the one class below that is counted and never named.
    for (const hold of [
      'already-merged',
      'merge-unknown',
      'no-brief',
      'slice-unnamed',
      'prior-unknown',
      'no-free-agent',
    ] as const) {
      const text = looped(holding(3, hold)).join('\n');
      expect(text).toContain(`held on ${hold} (3):`);
      expect(text).toContain('feature/b0');
      expect(text).toContain('feature/b2');
    }
  });

  it('names no branch for the estate-wide class, and still counts it', () => {
    // The header carries the count for every class. What goes is the
    // enumeration under the one class that grows with the backlog.
    const text = looped(holding(400, 'not-claimable')).join('\n');
    expect(text).toContain('held on not-claimable (400):');
    expect(text).not.toContain('feature/b0');
  });

  it('keeps every key the counted summary has, since a zero is a measurement', () => {
    // A `no-brief=0` says the hold was tested and nothing hit it; a MISSING key
    // says this build has no such hold. Absent is not false, and the quieter
    // tick must not have quietened the line that carries the answer.
    const summary = looped(holding(400, 'not-claimable'))[0];
    for (const hold of QUEUE_HOLDS) expect(summary).toContain(`${hold}=`);
    expect(summary).toContain('held=400');
  });

  it('leaves `--once` byte-identical, which is the path a person runs', () => {
    // THE DEFAULT IS `--once`'s FULL OUTPUT. A caller that says nothing gets
    // everything, so the nine tests above this block pin the unchanged path
    // without being touched.
    const full = (report: TickReport): string => {
      const out: string[] = [];
      reportTick(report, (s) => out.push(s), () => {});
      return out.join('');
    };
    const explicit = (report: TickReport): string => {
      const out: string[] = [];
      reportTick(report, (s) => out.push(s), () => {}, false);
      return out.join('');
    };
    for (const report of [holding(30, 'not-claimable'), unclaiming(9), base()]) {
      expect(full(report)).toBe(explicit(report));
      expect(full(report)).toContain('plot-fleetd tick');
    }
    expect(full(holding(30, 'not-claimable'))).toContain('feature/b29');
    expect(full(unclaiming(9))).toContain('/private/tmp/wt8');
    expect(full(holding(30, 'not-claimable'))).not.toContain('… and');
  });

  it('names every unparseable manifest on `--once`, however many there are', async () => {
    // The registry emitter's `--once` path, pinned beside the loop's cap for
    // the same reason: a person who asked wants the list.
    //
    // `await` INSIDE THE `try`, NOT A RETURNED PROMISE. A `finally` fires when
    // the block exits synchronously, so returning the promise deletes the
    // directory while `readRegistry` is still reading it — `readdir` then
    // throws, the function answers `[]` by its no-registry path, and the
    // assertion sees no warnings at all. That passed here on a warm disk and
    // failed in CI on a slow one.
    const dir = mkdtempSync(join(tmpdir(), 'plot-registry-'));
    try {
      for (let i = 0; i < 9; i += 1) writeFileSync(join(dir, `bad${i}.json`), 'not json');
      const err: string[] = [];
      await readRegistry(dir, (s) => err.push(s));
      expect(err).toHaveLength(9);
      expect(err.join('')).toContain('bad8.json');
      expect(err.join('')).not.toContain('… and');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a tick it could not complete, looping or not', () => {
    // UNCHANGED BY THIS BLOCK. An incomplete tick is one line on stderr and it
    // is the supervisor's failure signal — the quieter path must not have
    // reached it.
    const err: string[] = [];
    const report: TickReport = { ...base(), incomplete: 'spawn git ENOMEM' };
    expect(reportTick(report, () => {}, (s) => err.push(s), true)).toBe(1);
    expect(err.join('')).toContain('incomplete');
    expect(err.join('')).toContain('spawn git ENOMEM');
    expect(err.join('')).toContain('next=re-reads');
  });
});


describe('starting agents is the one write this daemon performs', () => {
  /** A tick whose hand-over named `n` starts. */
  const withStarts = (n: number): TickReport => ({
    startedAt: 0,
    costMs: 10,
    agents: 0,
    incomplete: '',
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: {
        agents: [],
        left: [],
        reaping: [],
        correcting: [],
        needingAPerson: [],
        deferred: [],
        unclaimed: [],
      },
    },
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: [
        // A WRITE THIS APPLIER DOES NOT OWN, sitting first on purpose: the tick
        // names reaps and corrections too, and none of them is performed here.
        { kind: 'manifest-clear', worktree: '/estate/gone' },
        ...Array.from({ length: n }, () => ({
          kind: 'worker-start' as const,
          branch: '',
          worktree: '',
        })),
      ],
      detail: {
        assignments: [],
        held: [],
        idle: [],
        scaling: {
          start: n,
          requested: n,
          running: 0,
          headroom: 'clear' as const,
          shortfall: '',
        },
      },
    },
  });

  /** A performer that records what it was asked to start. */
  const spy = (answer: () => ReturnType<Performer['startFreeAgent']>) => {
    const asked: string[] = [];
    const performer: Performer = {
      startFreeAgent: (worktree) => {
        asked.push(worktree);
        return answer();
      },
    };
    return { performer, asked };
  };

  /**
   * A hand-over world whose fresh readings always clear the check — a fresh
   * tick, an absent ref and no landing — so a test asserting on the
   * PERFORMER's behaviour is not also asserting on the hand-over check.
   */
  const handOverReady: HandOverWorld = {
    remoteHead: async () => 'absent',
    queuedHasLanded: async () => 'not-landed',
    now: () => 0,
  };

  /** A tick that decided one hand-over and one start. */
  const withAssign = (): TickReport => ({
    ...withStarts(0),
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: [
        { kind: 'agent-assign', session: 'sess-1', worktree: '/estate/a', branch: 'feature/a', slug: 'a-plan', base: '' },
        { kind: 'worker-start', branch: '', worktree: '/estate/free' },
      ],
      detail: {
        assignments: [{ session: 'sess-1', worktree: '/estate/a', branch: 'feature/a', slug: 'a-plan', base: '' }],
        held: [],
        idle: [],
        scaling: null,
      },
    },
  });

  it('performs the hand-over the tick decided, not only the start', async () => {
    // THE MEASURED DEFECT — 2026-09-06. A tick reported `handed=8` while all
    // eight agents stayed `branch: ""`, because this applier filtered to
    // `worker-start`. Six were written by hand, twice in one day.
    const assigned: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async (session, branch) => {
        assigned.push(`${session}:${branch}`);
        return answered(true);
      },
    };

    await startAgents(withAssign(), performer, handOverReady, () => {}, () => {});
    expect(assigned).toEqual(['sess-1:feature/a']);
  });

  it('hands a sprint slice\'s base to the manifest write', async () => {
    const bases: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async (_session, branch, _slug, base) => {
        bases.push(`${branch}:${base ?? ''}`);
        return answered(true);
      },
    };
    const report = withAssign();
    const writes = report.handOver!.writes.map((write) =>
      write.kind === 'agent-assign' ? { ...write, base: 'sprint/s' } : write,
    );
    await startAgents({ ...report, handOver: { ...report.handOver!, writes } }, performer, handOverReady, () => {}, () => {});
    expect(bases).toEqual(['feature/a:sprint/s']);
  });

  it('reports a hand-over the agent had since outgrown, and does not count it', async () => {
    // AN AGENT MAY HAVE TAKEN WORK BETWEEN THE READING AND THE WRITE. Silence
    // here would report a hand-over that never happened.
    const out: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async () => answered(false),
    };

    await startAgents(withAssign(), performer, handOverReady, (s) => out.push(s), (s) => out.push(s));
    expect(out.join('')).toContain('feature/a');
  });

  it('names the agent and the missing manifest when a hand-over cannot be written', async () => {
    // MEASURED 2026-11-12: `infra/ci-cancels-superseded-runs could not be handed
    // over` seven times, with no cause, while the write looked in the wrong registry.
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async () => unaskable<boolean>('no manifest at /registry/sess-1.json'),
    };
    const err: string[] = [];
    await startAgents(withAssign(), performer, handOverReady, () => {}, (s) => err.push(s));
    expect(err.join('')).toContain(
      'feature/a could not be handed over to sess-1: no manifest at /registry/sess-1.json; the next tick re-derives the queue',
    );
  });

  it('names an unreadable or unwritable manifest when a hand-over fails', async () => {
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async () => failed<boolean>(),
    };
    const err: string[] = [];
    await startAgents(withAssign(), performer, handOverReady, () => {}, (s) => err.push(s));
    expect(err.join('')).toContain('feature/a could not be handed over to sess-1: its manifest could not be read or written');
  });

  it('starts one agent per `worker-start` write and reports the count', async () => {
    const { performer, asked } = spy(async () => answered(1));
    const out: string[] = [];
    const started = await startAgents(withStarts(2), performer, handOverReady, (s) => out.push(s), () => {});
    expect(started).toBe(2);
    expect(asked).toHaveLength(2);
    expect(out.join('')).toContain('started 2 free agent(s)');
  });

  it('performs no other write kind, however many the tick named', async () => {
    // NAMING THE KIND RATHER THAN FALLING THROUGH. This slice owns starting an
    // agent and nothing else; a reap or a correction is left for whoever does.
    const { performer, asked } = spy(async () => answered(1));
    await startAgents(withStarts(1), performer, handOverReady, () => {}, () => {});
    expect(asked).toHaveLength(1);
  });

  it('reports what to configure when nothing starts agents in this repository', async () => {
    // `unaskable` IS A FIRST-CLASS ANSWER. `Worker command: none` means asked,
    // and answered *we start them by hand* — not an error to chase every tick.
    const { performer } = spy(async () => unaskable<number>());
    const err: string[] = [];
    const started = await startAgents(withStarts(1), performer, handOverReady, () => {}, (s) => err.push(s));
    expect(started).toBe(0);
    expect(err.join('')).toContain('Worker command');
    // A command that is not the loop answers `unaskable` too (#1124), so the
    // line names the value to set rather than only the key.
    expect(err.join('')).toContain('`PLOT_UNATTENDED=1 plot-worker-loop.sh`');
  });

  it('reports a failed start and lets the next tick re-derive it', async () => {
    // A START THAT FAILS COSTS ONE TICK. There is nothing to retry and nothing
    // to remember: the next tick reads the queue and the fleet from disk again.
    const { performer } = spy(async () => failed<number>());
    const err: string[] = [];
    expect(await startAgents(withStarts(1), performer, handOverReady, () => {}, (s) => err.push(s))).toBe(0);
    expect(err.join('')).toContain('the next tick re-derives');
  });

  it('starts nothing for a tick that named no start', async () => {
    const { performer, asked } = spy(async () => answered(1));
    const out: string[] = [];
    expect(await startAgents(withStarts(0), performer, handOverReady, (s) => out.push(s), () => {})).toBe(0);
    expect(asked).toEqual([]);
    expect(out).toEqual([]);
  });

  it('withholds a hand-over whose branch merged after the reading, and asks no further question', async () => {
    // THE MEASURED DEFECT THIS SLICE CLOSES — #1149. The fresh readings say
    // the branch landed, so `assignSlice` is never called.
    const assigned: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async (session, branch) => {
        assigned.push(`${session}:${branch}`);
        return answered(true);
      },
    };
    const world: HandOverWorld = {
      remoteHead: async () => 'absent',
      queuedHasLanded: async () => 'landed',
      now: () => 0,
    };
    const out: string[] = [];
    await startAgents(withAssign(), performer, world, (s) => out.push(s), () => {});
    expect(assigned).toEqual([]);
    expect(out.join('')).toContain('feature/a: not handed — landed');
  });

  it('withholds a hand-over from a reading over five minutes old, asking neither fresh reading', async () => {
    const assigned: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async (session, branch) => {
        assigned.push(`${session}:${branch}`);
        return answered(true);
      },
    };
    const asked: string[] = [];
    const world: HandOverWorld = {
      remoteHead: async (branch) => {
        asked.push(`remoteHead:${branch}`);
        return 'absent';
      },
      queuedHasLanded: async (branch) => {
        asked.push(`queuedHasLanded:${branch}`);
        return 'not-landed';
      },
      now: () => 301_000,
    };
    const out: string[] = [];
    const report = { ...withAssign(), startedAt: 0 };
    await startAgents(report, performer, world, (s) => out.push(s), () => {});
    expect(assigned).toEqual([]);
    expect(out.join('')).toContain('feature/a: not handed — stale');
    expect(asked).toEqual([]);
  });

  it('still hands over a slice that passes the check', async () => {
    const assigned: string[] = [];
    const performer: Performer = {
      startFreeAgent: async () => answered(1),
      assignSlice: async (session, branch) => {
        assigned.push(`${session}:${branch}`);
        return answered(true);
      },
    };
    const out: string[] = [];
    await startAgents(withAssign(), performer, handOverReady, (s) => out.push(s), () => {});
    expect(assigned).toEqual(['sess-1:feature/a']);
    expect(out.join('')).toContain('feature/a: handed to sess-1');
  });
});

describe('probeBeforeStarting — a refused write never reaches startAgents', () => {
  /** A tick whose hand-over named `n` starts. */
  const withStarts = (n: number): TickReport => ({
    startedAt: 0,
    costMs: 10,
    agents: 0,
    incomplete: '',
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: { agents: [], left: [], reaping: [], correcting: [], needingAPerson: [], deferred: [], unclaimed: [] },
    },
    handOver: {
      outcome: 'decided',
      workflow: 'assign',
      writes: Array.from({ length: n }, () => ({ kind: 'worker-start' as const, branch: '', worktree: '' })),
      detail: {
        assignments: [],
        held: [],
        idle: [],
        scaling: { start: n, requested: n, running: 0, headroom: 'clear' as const, shortfall: '' },
      },
    },
  });

  const probeAnswering = (answer: unknown, asked: string[] = [], prompts: ProbePrompt[][] = []): WriteProbe =>
    ({
      check: async (command: string, given: readonly ProbePrompt[]) => {
        asked.push(command);
        prompts.push([...given]);
        return answer;
      },
    }) as unknown as WriteProbe;

  /** Every start resolves the main checkout's fallback prompt. */
  const promptsOf = async (writes: readonly unknown[]): Promise<readonly ProbePrompt[]> =>
    writes.map(() => ({ file: '/repo/.plot/worker-prompt.sh', charter: null }));

  it('never reads the configured command when the tick starts nothing', async () => {
    let readCalls = 0;
    const proceed = await probeBeforeStarting(
      withStarts(0),
      probeAnswering({ ok: true, value: 'yes' }),
      async () => {
        readCalls += 1;
        return 'claude -p';
      },
      () => {},
      promptsOf,
    );
    expect(proceed).toBe(true);
    expect(readCalls).toBe(0);
  });

  it('proceeds without probing when the Worker command is none (#2778)', async () => {
    const asked: string[] = [];
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: true, value: 'no' }, asked),
      async () => 'none',
      () => {},
      promptsOf,
    );
    expect(proceed).toBe(true);
    expect(asked).toHaveLength(0);
  });

  it('proceeds on a stale print and warns with the template refresh (#2778)', async () => {
    const warned: string[] = [];
    const reason = 'stale-print: .plot/worker-prompt.sh has no PLOT_PRINT_INVOCATION block';
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: false, why: 'unaskable', reason }),
      async () => 'claude -p',
      (s) => warned.push(s),
      promptsOf,
    );
    expect(proceed).toBe(true);
    expect(warned.join('')).toMatch(/^plot-fleetd: The write probe did not run/);
    expect(warned.join('')).toContain('skills/plot/templates/worker-prompt.sh');
  });

  it('proceeds without probing when no Worker command is configured', async () => {
    const asked: string[] = [];
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: true, value: 'yes' }, asked),
      async () => '',
      () => {},
      promptsOf,
    );
    expect(proceed).toBe(true);
    expect(asked).toHaveLength(0);
  });

  it('proceeds and asks with the configured command on an observed yes', async () => {
    const asked: string[] = [];
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: true, value: 'yes' }, asked),
      async () => 'claude -p',
      () => {},
      promptsOf,
    );
    expect(proceed).toBe(true);
    expect(asked).toEqual(['claude -p']);
  });

  it('refuses on an observed no, and reports the refusal', async () => {
    const warnings: string[] = [];
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: true, value: 'no' }),
      async () => 'claude -p',
      (s) => warnings.push(s),
      promptsOf,
    );
    expect(proceed).toBe(false);
    expect(warnings.join('')).toMatch(/refused every write/);
  });

  it('proceeds on an unanswerable probe, never refusing it as a permission fault', async () => {
    const proceed = await probeBeforeStarting(
      withStarts(1),
      probeAnswering({ ok: false, why: 'unaskable' }),
      async () => 'claude -p',
      () => {},
      promptsOf,
    );
    expect(proceed).toBe(true);
  });

  describe('the memo — one probe per command and prompt file, then a backoff', () => {
    const MIN = 60_000;
    /** A memory over a fixed hash per file and a settable clock. */
    const memoryOf = (hashes: Record<string, string>, clock: { now: number }) => ({
      memo: new Map(),
      hashOf: async (file: string) => hashes[file],
      now: () => clock.now,
    });

    it('runs one probe over two ticks after a no, and the second tick still refuses', async () => {
      const asked: string[] = [];
      const warned: string[] = [];
      const clock = { now: Date.UTC(2026, 11, 4, 10, 0, 0) };
      const memory = memoryOf({ '/repo/.plot/worker-prompt.sh': 'h1' }, clock);
      const probe = probeAnswering({ ok: true, value: 'no' }, asked);
      const first = await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', (s) => warned.push(s), promptsOf, memory);
      clock.now += MIN;
      const second = await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', (s) => warned.push(s), promptsOf, memory);
      expect([first, second]).toEqual([false, false]);
      expect(asked).toHaveLength(1);
      expect(warned).toHaveLength(2);
      expect(warned[1]).toMatch(/refused every write/);
      expect(warned[1]).toContain('in 4 min');
    });

    it('probes again once the backoff has passed', async () => {
      const asked: string[] = [];
      const clock = { now: 0 };
      const memory = memoryOf({ '/repo/.plot/worker-prompt.sh': 'h1' }, clock);
      const probe = probeAnswering({ ok: true, value: 'no' }, asked);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      clock.now = 5 * MIN;
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      expect(asked).toHaveLength(2);
    });

    it('runs one probe over two ticks after an unanswerable, and both proceed', async () => {
      const asked: string[] = [];
      const clock = { now: 0 };
      const memory = memoryOf({ '/repo/.plot/worker-prompt.sh': 'h1' }, clock);
      const probe = probeAnswering({ ok: false, why: 'unaskable' }, asked);
      const first = await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      clock.now += MIN;
      const second = await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      expect([first, second]).toEqual([true, true]);
      expect(asked).toHaveLength(1);
    });

    it('probes again at once when the prompt file is edited between two ticks', async () => {
      const asked: string[] = [];
      const hashes = { '/repo/.plot/worker-prompt.sh': 'h1' };
      const memory = memoryOf(hashes, { now: 0 });
      const probe = probeAnswering({ ok: true, value: 'no' }, asked);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      hashes['/repo/.plot/worker-prompt.sh'] = 'h2';
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      expect(asked).toHaveLength(2);
    });

    it('probes again at once when the Worker command changes between two ticks', async () => {
      const asked: string[] = [];
      const memory = memoryOf({ '/repo/.plot/worker-prompt.sh': 'h1' }, { now: 0 });
      const probe = probeAnswering({ ok: true, value: 'no' }, asked);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p --model opus', () => {}, promptsOf, memory);
      expect(asked).toEqual(['claude -p', 'claude -p --model opus']);
    });

    it('probes every tick where the prompt file cannot be read', async () => {
      const asked: string[] = [];
      const memory = memoryOf({}, { now: 0 });
      const probe = probeAnswering({ ok: true, value: 'no' }, asked);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      await probeBeforeStarting(withStarts(1), probe, async () => 'claude -p', () => {}, promptsOf, memory);
      expect(asked).toHaveLength(2);
    });

    it('names the next probe time and that editing the prompt file probes at once', async () => {
      const warned: string[] = [];
      const memory = memoryOf({ '/repo/.plot/worker-prompt.sh': 'h1' }, { now: Date.UTC(2026, 11, 4, 10, 0, 0) });
      await probeBeforeStarting(
        withStarts(1),
        probeAnswering({ ok: true, value: 'no' }),
        async () => 'claude -p',
        (s) => warned.push(s),
        promptsOf,
        memory,
      );
      expect(warned.join('')).toContain('The next probe runs at 2026-12-04T10:05:00.000Z (in 5 min)');
      expect(warned.join('')).toContain('editing the prompt file probes at once');
    });
  });

  describe('the prompt each start sources', () => {
    /** A tick whose hand-over starts the given writes. */
    const startingWrites = (writes: { branch: string; worktree: string }[]): TickReport => {
      const base = withStarts(0);
      return {
        ...base,
        handOver: { ...base.handOver!, writes: writes.map((w) => ({ kind: 'worker-start' as const, ...w })) },
      } as TickReport;
    };

    /** The prompt entry's answer: `reviewer` declares its own file, `ghost` is refused, every other name falls back. */
    const resolvePrompt = (root: string, name: string): string =>
      name === 'reviewer'
        ? 'declared\t.plot/prompts/reviewer.sh\treviewer\n'
        : name === 'ghost'
          ? "refused\t\tno agent 'ghost' in the registry\n"
          : 'fallback\t.plot/worker-prompt.sh\tno charter\n';

    const readings = (overrides: Partial<StartPromptReadings> = {}): StartPromptReadings => ({
      repoRoot: '/repo',
      sliceAgent: (branch) => (branch === 'feature/review' ? 'reviewer' : branch === 'feature/ghost' ? 'ghost' : null),
      resolvePrompt,
      exists: () => true,
      ...overrides,
    });

    const probedFor = async (writes: { branch: string; worktree: string }[], r: StartPromptReadings) => {
      const prompts: ProbePrompt[][] = [];
      await probeBeforeStarting(
        startingWrites(writes),
        probeAnswering({ ok: true, value: 'yes' }, [], prompts),
        async () => 'claude -p',
        () => {},
        async (ws) => ws.map((w) => startPromptOf(w, r)),
      );
      return prompts;
    };

    it("probes a chartered slice's declared file and never the fallback prompt", async () => {
      const prompts = await probedFor([{ branch: 'feature/review', worktree: '/repo/.worktrees/desk-1' }], readings());
      expect(prompts).toEqual([[{ file: '/repo/.plot/prompts/reviewer.sh', charter: 'reviewer' }]]);
      expect(JSON.stringify(prompts)).not.toContain('worker-prompt.sh');
    });

    it('probes the desk copy where the main checkout lacks the prompt', async () => {
      const desk = '/repo/.worktrees/desk-1';
      const prompts = await probedFor(
        [{ branch: 'feature/review', worktree: desk }],
        readings({ exists: (path) => path.startsWith(desk) }),
      );
      expect(prompts).toEqual([[{ file: `${desk}/.plot/prompts/reviewer.sh`, charter: 'reviewer' }]]);
    });

    it("probes the fallback prompt for a free agent's start", async () => {
      const prompts = await probedFor([{ branch: '', worktree: '' }], readings());
      expect(prompts).toEqual([[{ file: '/repo/.plot/worker-prompt.sh', charter: null }]]);
    });

    it("hands a refused charter's reason to the probe", async () => {
      const prompts = await probedFor([{ branch: 'feature/ghost', worktree: '' }], readings());
      expect(prompts).toEqual([[{ refused: "no agent 'ghost' in the registry" }]]);
    });
  });
});

/**
 * THE FOUR PINS `a-failed-tick-must-not-end-the-daemon` PROMISED.
 *
 * Its slice said: "Tests pin that a throwing tick leaves the loop running,
 * that the next tick is attempted, that `--once` does not swallow it, and that
 * the report is empty rather than partial." None was written, and a delivery
 * panel refuted the delivery for exactly that — the seam was already built and
 * the tests were simply absent. `run` takes `write`, `sleep`, `stop` and
 * `warn` as parameters, and the `import.meta.url` guard exists so an importer
 * gets no loop.
 *
 * WHAT THESE ACTUALLY REACH. `world` is constructed inside `run` and cannot be
 * injected, so a tick cannot be forced to throw from here. What CAN be driven
 * is the loop's own shape: that a run against an unreadable estate reports
 * rather than dying, that `stop()` ends it, and that `--once` returns its own
 * exit code. Those are the observable halves of the same contract.
 *
 * THIS IS LESS THAN THE SLICE PROMISED, and saying so is the point: a
 * throwing-tick pin needs `world` injectable, which is a change to `run`'s
 * signature and a different slice. The promise is recorded as partially kept
 * rather than quietly dropped.
 */
describe('run — a failed tick must not end the daemon', () => {
  const sandbox = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registryd-loop-'));
    writeFileSync(join(dir, 'not-a-manifest.json'), '{ this is not json');
    return dir;
  };

  it('returns rather than throwing when the estate cannot be read', async () => {
    const dir = sandbox();
    try {
      const warnings: string[] = [];
      const code = await run(
        ['--once'],
        dir,
        () => {},
        async () => {},
        () => false,
        (s) => warnings.push(s),
      );
      // The contract's own words: a tick that cannot complete REPORTS. Whatever
      // the code, the call resolved — it did not reject, which is the death the
      // guard exists to prevent.
      expect(typeof code).toBe('number');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stops when stop() says so, without running a tick', async () => {
    const dir = sandbox();
    try {
      let ticks = 0;
      const code = await run(
        [],
        dir,
        () => {},
        async () => { ticks += 1; },
        () => true,
        () => {},
        dir,
      );
      // `run` returns 0 when `stop()` ends it before any tick — the clean
      // shutdown path, distinct from the 2 it returns for a bad argument.
      expect(code).toBe(0);
      // `stop()` is tested at the TOP of the loop, so a run that is stopped
      // before its first tick sleeps zero times.
      expect(ticks).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('binds under the repo root it is given, never under PLOT_REPO_ROOT', async () => {
    const dir = sandbox();
    const operator = mkdtempSync(join(SOCKET_TEMP_ROOT, 'plot-registryd-op-'));
    mkdirSync(join(operator, '.plot'));
    const address = channelAddressFor(operator);
    const listener = createServer((socket) => socket.end());
    await new Promise<void>((resolve) => listener.listen(address, resolve));
    const before = process.env.PLOT_REPO_ROOT;
    process.env.PLOT_REPO_ROOT = operator;
    try {
      const warnings: string[] = [];
      const code = await run([], dir, () => {}, async () => {}, () => true, (s) => warnings.push(s), dir);
      expect(code).toBe(0);
      // The run never asked for the operator's path: no start was refused there.
      expect(warnings.filter((w) => w.includes(operator))).toEqual([]);
      expect(existsSync(address)).toBe(true);
      const client = connect(address);
      await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve);
        client.once('error', reject);
      });
      client.destroy();
    } finally {
      if (before === undefined) delete process.env.PLOT_REPO_ROOT;
      else process.env.PLOT_REPO_ROOT = before;
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      rmSync(operator, { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not loop under --once, whatever the tick reported', async () => {
    const dir = sandbox();
    try {
      let sleeps = 0;
      await run(
        ['--once'],
        dir,
        () => {},
        async () => { sleeps += 1; },
        () => false,
        () => {},
      );
      // `--once` returns after one tick, so the loop's sleep is never reached.
      // Without this, a failed tick under `--once` could fall through to the
      // sleep and loop forever — which is the swallowing the slice named.
      expect(sleeps).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('probes the App keys once at start, across two passes', async () => {
    const dir = sandbox();
    try {
      let sleeps = 0;
      const probed: string[] = [];
      await run(
        [],
        dir,
        () => {},
        async () => { sleeps += 1; },
        () => sleeps >= 2,
        () => {},
        dir,
        { probeAppKeys: (_root, _scripts, write) => { probed.push('probe'); write('App key line'); } },
      );
      expect(sleeps).toBe(2);
      expect(probed).toEqual(['probe']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes the probe line on warn, prefixed', async () => {
    const dir = sandbox();
    try {
      const warnings: string[] = [];
      await run(['--once'], dir, () => {}, async () => {}, () => false, (s) => warnings.push(s), dir, {
        probeAppKeys: (_root, _scripts, write) => write("App key 'Merger app' is not usable: x"),
      });
      expect(warnings).toContain("plot-fleetd: App key 'Merger app' is not usable: x\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a probe that throws does not stop the loop', async () => {
    const dir = sandbox();
    try {
      let sleeps = 0;
      const warnings: string[] = [];
      const code = await run([], dir, () => {}, async () => { sleeps += 1; }, () => sleeps >= 2, (s) => warnings.push(s), dir, {
        probeAppKeys: () => { throw new Error('probe broke'); },
      });
      expect(code).toBe(0);
      expect(sleeps).toBe(2);
      expect(warnings.some((w) => w.includes('the App key probe failed — probe broke'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes nothing to stdout that is not a report', async () => {
    const dir = sandbox();
    try {
      const out: string[] = [];
      await run(
        ['--once'],
        dir,
        (s) => out.push(s),
        async () => {},
        () => false,
        () => {},
      );
      // The report is empty rather than partial: whatever is written is a
      // complete line, never a truncated tick.
      for (const line of out) {
        expect(line.endsWith('\n') || line === '').toBe(true);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // THE `args.startAgents` HALF OF THE GATE, at the level `run()` can prove it:
  // `sandbox()` is a registry with no manifests, so `report.trees` names no
  // candidate and `startFreshAgents` is a guaranteed no-op by its own contract
  // (`candidates.length === 0` returns before touching `deps.ports` at all —
  // pinned directly in the `startFreshAgents` tests below). What THIS proves
  // is narrower and still real: `run()` reaches the call with `--start-agents`
  // set and the daemon does not throw or hang reaching it, on the one fixture
  // this file can build cheaply. `report.trees` populated with a genuine
  // candidate is a git-backed fixture out of proportion to this slice — the
  // factory's ports being skipped FOR A NAMED CANDIDATE is covered where
  // `freshAgentDeskReads`'s own gating is pinned (`fresh-agent-tick.test.ts`).
  it('reaches the fresh-agent step with --start-agents and a registry with no candidates', async () => {
    const dir = sandbox();
    try {
      const out: string[] = [];
      const warnings: string[] = [];
      const code = await run(
        ['--once', '--start-agents'],
        dir,
        (s) => out.push(s),
        async () => {},
        () => false,
        (s) => warnings.push(s),
      );
      expect(code).toBe(0);
      expect(out.join('')).not.toContain('fresh-agent');
      expect(warnings.join('')).not.toContain('fresh-agent');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('warns and assumes github where the git host probe cannot answer, rather than misreporting the connector silently', async () => {
    const dir = sandbox();
    try {
      const warnings: string[] = [];
      const code = await run(
        ['--once'],
        dir,
        () => {},
        async () => {},
        () => true,
        (s) => warnings.push(s),
        dir,
      );
      expect(code).toBe(0);
      expect(warnings.some((w) => w.includes('git host probe') && w.includes('assuming github'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // THE CALL THE LOOP-LEVEL TRY/CATCH CANNOT SEE: `notifyEscalations` runs
  // AFTER `runTick`'s own try/catch has already closed (`:2252-2292` above).
  // A notifier whose command throws rather than resolving `{ok: false}` would
  // be an unhandled rejection there, with nothing at the loop level to catch
  // it — unless the call is independently guarded. `seams.tick` hands back a
  // report carrying one `notify` write so `notifyEscalations` actually calls
  // the notifier instead of returning early on an empty list; `seams.notifier`
  // hands back a `Notifier` whose `notify()` rejects, which the real
  // `notifierCommand` adapter can never do (it always resolves `{ok: true}`
  // or `{ok: false, ...}`), so a seam is the only way to drive this case.
  it('survives a notifier that rejects, and takes its next tick', async () => {
    const dir = sandbox();
    try {
      const report: TickReport = {
        startedAt: 0,
        costMs: 1,
        agents: 1,
        incomplete: '',
        handOver: null,
        decision: {
          outcome: 'decided',
          workflow: 'supervise',
          writes: [
            {
              kind: 'notify',
              worktree: '/desks/feature-x',
              askedAt: '2020-01-01T00:00:00.000Z',
              rung: 'notified-1',
              message: 'hi',
            },
          ],
          detail: {
            agents: [],
            left: [],
            reaping: [],
            correcting: [],
            needingAPerson: [],
            deferred: [],
            unclaimed: [],
          },
        },
      };
      let ticks = 0;
      const warnings: string[] = [];
      const code = await run(
        [],
        dir,
        () => {},
        async () => {},
        // Stops AFTER the second tick, so the run proves it reached a tick
        // following the one whose notifier rejected.
        () => ticks >= 2,
        (s) => warnings.push(s),
        dir,
        {
          tick: async () => {
            ticks += 1;
            return report;
          },
          notifier: async () => ({
            notify: async () => {
              throw new Error('notifier boom');
            },
          }),
        },
      );
      expect(code).toBe(0);
      expect(ticks).toBe(2);
      expect(warnings.some((w) => w.includes('escalation notify failed') && w.includes('notifier boom'))).toBe(
        true,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // THE RESET PLACEMENT (#2716): `tally.calls` is zeroed after the spend
  // reading, not at the top of the tick. The fresh-agent/nothing-done steps
  // run AFTER that reading, so a COMPLETED tick's `tick=` line reports what
  // the PRIOR tick's steps added to the tally, not its own — the reset at the
  // bottom is what hands that number to the next tick's reading rather than
  // wiping it first.
  //
  // Each completed tick names one `nothing-done` desk whose one commit is an
  // empty claim marker (no commit beyond the claim), so
  // `startNothingDoneReleases` asks the stubbed host's `pr-state` exactly
  // once per completed tick — one host call, 60/hr at the default interval
  // (`boardSharePerHour`, confirmed above: "two host calls a tick ... is the
  // 120/hr ceiling"). Tick 1 reports `tick=0/hr` (nothing ran before it) and
  // then adds its own one call to the tally; tick 2 THROWS before reaching
  // the bottom-of-loop reset, so without the catch block's OWN reset tick 1's
  // call would still be sitting in `tally.calls` when tick 3 reads it —
  // reporting `tick=60/hr` for a call that happened two ticks ago. The catch
  // block resets the tally itself, so tick 3 reads a clean `0` and reports
  // `tick=0/hr`, exactly as tick 1 did.
  it('counts only the completing tick\'s own calls, even after a tick in between threw', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registryd-reset-'));
    try {
      const worktree = join(dir, 'desk');
      mkdirSync(worktree, { recursive: true });
      writeFileSync(
        join(worktree, '.plot-worker.ending.json'),
        JSON.stringify({ reason: 'nothing-done', actor: 'agent', branch: 'feature/x', detail: '' }),
      );
      // A real git tree whose only commit beyond `origin/main` is an empty
      // claim marker — `commitBeyondClaim` (real git, not the stubbed host)
      // reads that as `'no'`, which is what makes the step go on to ask
      // `prOpen` at all.
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: worktree });
      execFileSync('git', ['config', 'user.email', 't@t.example'], { cwd: worktree });
      execFileSync('git', ['config', 'user.name', 't'], { cwd: worktree });
      execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: worktree });
      execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'plot: claim feature/x'], { cwd: worktree });
      const base = execFileSync('git', ['rev-parse', 'HEAD~1'], { cwd: worktree }).toString().trim();
      execFileSync('git', ['update-ref', 'refs/remotes/origin/main', base], { cwd: worktree });
      writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\necho \'{"state":"NONE"}\'\nexit 0\n');
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const desk = {
        path: worktree,
        branch: 'feature/x',
        isMain: false,
        prunable: false,
        registered: false,
        planNamed: true,
        plan: '2026-10-05-a-plan',
        dirtyCount: 0,
      };
      const completeReport: TickReport = {
        startedAt: 0,
        costMs: 1,
        agents: 1,
        incomplete: '',
        handOver: null,
        trees: [desk],
        decision: {
          outcome: 'decided',
          workflow: 'supervise',
          writes: [],
          detail: { agents: [], left: [], reaping: [], correcting: [], needingAPerson: [], deferred: [], unclaimed: [] },
        },
      };
      let ticks = 0;
      const lines: string[] = [];
      const code = await run(
        ['--start-agents'],
        dir,
        (s) => lines.push(s),
        async () => {},
        () => ticks >= 3,
        () => {},
        dir,
        {
          tick: async () => {
            ticks += 1;
            if (ticks === 2) throw new Error('mid-run tick failure');
            return completeReport;
          },
        },
      );
      expect(code).toBe(0);
      expect(ticks).toBe(3);
      // Tick 2 threw before ever reaching `reportTick`, so only ticks 1 and 3
      // print a `tick=` line.
      const mineLines = lines.filter((l) => l.includes('tick=')).map((l) => /tick=(\d+)\/hr/.exec(l)?.[1]);
      // Both read `0`: tick 1 because nothing ran before it, tick 3 because
      // the catch block cleared tick 1's one call rather than letting it
      // leak past the throwing tick 2. A reset left only at the top of the
      // tick (the bug) would instead leave tick 3 reading `60` — tick 1's
      // call, still sitting in `tally.calls` two ticks later.
      expect(mineLines).toEqual(['0', '0']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * ACCEPTANCE, PER TICK (#2716): with N leftover worktrees and no manifest, of
 * which M hold `nothing-done` with no commit beyond the claim, the step makes
 * M `pr-state` calls that tick against N before — and `tick=` for the NEXT
 * tick's reading (which is where a completed tick's own calls surface, see
 * above) equals 60 times the calls counted since the previous reading.
 */
describe('acceptance — the step asks the host once per nothing-done desk with no commit beyond its claim, out of every leftover desk', () => {
  it('makes M host calls for M of N desks, and reports them on the following tick over the window they accrued in', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-registryd-acceptance-'));
    try {
      // A REAL GIT TREE PER DESK: `commitBeyondClaim` reads real git, never
      // the stubbed host. A desk whose only commit beyond `origin/main` is an
      // empty claim marker reads `'no'` (asks `prOpen`); one with a real,
      // non-claim commit reads `'yes'` (never asks).
      const deskWithNoCommitBeyondClaim = (name: string, branch: string) => {
        const worktree = join(dir, name);
        mkdirSync(worktree, { recursive: true });
        writeFileSync(
          join(worktree, '.plot-worker.ending.json'),
          JSON.stringify({ reason: 'nothing-done', actor: 'agent', branch, detail: '' }),
        );
        execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: worktree });
        execFileSync('git', ['config', 'user.email', 't@t.example'], { cwd: worktree });
        execFileSync('git', ['config', 'user.name', 't'], { cwd: worktree });
        execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: worktree });
        execFileSync('git', ['commit', '-q', '--allow-empty', '-m', `plot: claim ${branch}`], { cwd: worktree });
        const base = execFileSync('git', ['rev-parse', 'HEAD~1'], { cwd: worktree }).toString().trim();
        execFileSync('git', ['update-ref', 'refs/remotes/origin/main', base], { cwd: worktree });
        return { path: worktree, branch, isMain: false, prunable: false, registered: false, planNamed: true, plan: `2026-10-05-${name}`, dirtyCount: 0 };
      };
      const deskWithRealWorkBeyondClaim = (name: string, branch: string) => {
        const worktree = join(dir, name);
        mkdirSync(worktree, { recursive: true });
        writeFileSync(
          join(worktree, '.plot-worker.ending.json'),
          JSON.stringify({ reason: 'nothing-done', actor: 'agent', branch, detail: '' }),
        );
        execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: worktree });
        execFileSync('git', ['config', 'user.email', 't@t.example'], { cwd: worktree });
        execFileSync('git', ['config', 'user.name', 't'], { cwd: worktree });
        execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: worktree });
        writeFileSync(join(worktree, 'a-file.txt'), 'real work');
        execFileSync('git', ['add', 'a-file.txt'], { cwd: worktree });
        execFileSync('git', ['commit', '-q', '-m', 'real work on the slice'], { cwd: worktree });
        const base = execFileSync('git', ['rev-parse', 'HEAD~1'], { cwd: worktree }).toString().trim();
        execFileSync('git', ['update-ref', 'refs/remotes/origin/main', base], { cwd: worktree });
        return { path: worktree, branch, isMain: false, prunable: false, registered: false, planNamed: true, plan: `2026-10-05-${name}`, dirtyCount: 0 };
      };
      const deskWithOtherEnding = (name: string, branch: string) => {
        const worktree = join(dir, name);
        mkdirSync(worktree, { recursive: true });
        writeFileSync(
          join(worktree, '.plot-worker.ending.json'),
          JSON.stringify({ reason: 'spent', actor: 'monitor', branch, detail: '' }),
        );
        return { path: worktree, branch, isMain: false, prunable: false, registered: false, planNamed: true, plan: `2026-10-05-${name}`, dirtyCount: 0 };
      };

      // N = 4 leftover desks; M = 2 are `nothing-done` with no commit beyond
      // the claim (the two the step must ask about); one has real work beyond
      // its claim (`nothing-done` but must NOT be asked `prOpen`); one ended
      // some other way entirely (must not be asked anything).
      const trees = [
        deskWithNoCommitBeyondClaim('desk-a', 'feature/a'),
        deskWithNoCommitBeyondClaim('desk-b', 'feature/b'),
        deskWithRealWorkBeyondClaim('desk-c', 'feature/c'),
        deskWithOtherEnding('desk-d', 'feature/d'),
      ];
      writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\necho \'{"state":"NONE"}\'\nexit 0\n');
      chmodSync(join(dir, 'plot-host.sh'), 0o755);

      const completeReport: TickReport = {
        startedAt: 0,
        costMs: 1,
        agents: 1,
        incomplete: '',
        handOver: null,
        trees,
        decision: {
          outcome: 'decided',
          workflow: 'supervise',
          writes: [],
          detail: { agents: [], left: [], reaping: [], correcting: [], needingAPerson: [], deferred: [], unclaimed: [] },
        },
      };
      let ticks = 0;
      const lines: string[] = [];
      const before = Date.now();
      const code = await run(
        ['--start-agents'],
        dir,
        (s) => lines.push(s),
        async () => {},
        () => ticks >= 2,
        () => {},
        dir,
        {
          tick: async () => {
            ticks += 1;
            return completeReport;
          },
        },
      );
      expect(code).toBe(0);
      expect(ticks).toBe(2);
      const mineLines = lines.filter((l) => l.includes('tick=')).map((l) => /tick=(\d+)\/hr/.exec(l)?.[1]);
      const elapsedMs = Date.now() - before;
      // Tick 1 reports `0` (nothing ran before it); tick 2 reports what tick
      // 1's own nothing-done step added. The stub's `pr-state` does not
      // answer, so each of the M = 2 desks costs its `prOpen` call plus the
      // one `pr-state` call of its local-evidence release: 4 calls, priced
      // over the window since the tick's calls were last counted, which is
      // shorter than the whole run.
      expect(mineLines).toHaveLength(2);
      expect(mineLines[0]).toBe('0');
      expect(Number(mineLines[1])).toBeGreaterThanOrEqual(Math.floor((4 * 3_600_000) / elapsedMs));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * THE REPORT THE DAEMON WRITES — the one channel to the board.
 *
 * Before this the tick computed a `SupervisionCause` per desk and printed it to
 * stdout, and `/api/fleet` carried no cause at all: measured 2026-09-27, 31,240
 * bytes over 22 rows. These assert the PRODUCER half — that the file says what
 * the tick decided, that a `leave` row survives into it though the log drops it,
 * and that a write nobody can perform costs a field rather than a tick.
 */
describe('the supervision report', () => {
  const judged = (
    rows: readonly { branch: string; verdict: string; cause: string }[],
    startedAt = 1_700_000_000_000,
  ): TickReport => ({
    startedAt,
    costMs: 250,
    agents: rows.length,
    incomplete: '',
    handOver: null,
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [],
      detail: {
        agents: rows.map((r) => ({
          branch: r.branch,
          worktree: `/estate/${r.branch}`,
          boundedOut: false,
          supervision: {
            verdict: r.verdict, cause: r.cause, branch: r.branch,
            worktree: `/estate/${r.branch}`, session: 's1', failures: [],
            correction: '', resume: 'available', nextAttempts: 1,
          },
        })),
        left: [], reaping: [], correcting: [], needingAPerson: [], deferred: [],
        unclaimed: [],
      },
    },
  } as never);

  /** A store that records what it was handed and reaches nothing. */
  const recorder = () => {
    const written: unknown[] = [];
    return {
      written,
      store: {
        location: async () => ({ ok: true, value: '/fake/supervision.json' }),
        read: async () => ({ ok: true, value: null }),
        write: async (report: unknown) => {
          written.push(report);
          return { ok: true, value: undefined };
        },
      } as never,
    };
  };

  it('writes the verdict and cause the tick decided, with the tick’s clock', async () => {
    const { written, store } = recorder();
    const warnings: string[] = [];
    await writeSupervisionReport(
      judged([{ branch: 'bug/a', verdict: 'defer', cause: 'no-headroom' }]),
      store,
      (s) => warnings.push(s),
    );
    expect(warnings).toEqual([]);
    expect(written).toEqual([{
      v: 1,
      at: 1_700_000_000_000,
      rows: [{ branch: 'bug/a', worktree: '/estate/bug/a', verdict: 'defer', cause: 'no-headroom' }],
    }]);
  });

  /**
   * `reportTick` DROPS `leave` AND THIS MUST NOT. A log of a quiet estate should
   * be quiet; a reader asking what a desk owes needs the opposite, because an
   * absent row has to mean only *the tick did not judge this desk*. Filtering the
   * live ones out here would give that absence a second meaning.
   */
  it('keeps a live worker’s row, which the log filters out', async () => {
    const { written, store } = recorder();
    await writeSupervisionReport(
      judged([
        { branch: 'bug/live', verdict: 'leave', cause: 'worker-alive' },
        { branch: 'bug/deferred', verdict: 'defer', cause: 'no-headroom' },
      ]),
      store,
      () => {},
    );
    const rows = (written[0] as { rows: { branch: string }[] }).rows;
    expect(rows.map((r) => r.branch)).toEqual(['bug/live', 'bug/deferred']);
  });

  /**
   * AN INCOMPLETE TICK JUDGED NOTHING, AND THE ROWS SAY SO. Such a tick carries
   * an empty decision by contract, so the report is empty with a CURRENT clock —
   * *the supervisor ran and placed no desk*. Leaving the previous tick's file in
   * place would let a report the estate has moved past keep answering.
   */
  it('writes an empty report for a tick that could not complete', async () => {
    const { written, store } = recorder();
    const report = judged([]);
    await writeSupervisionReport({ ...report, incomplete: 'git would not fork' }, store, () => {});
    expect(written[0]).toEqual({ v: 1, at: 1_700_000_000_000, rows: [] });
  });

  it('names a failed write on the warning stream and does not throw', async () => {
    const warnings: string[] = [];
    await writeSupervisionReport(
      judged([{ branch: 'bug/a', verdict: 'defer', cause: 'no-headroom' }]),
      { location: async () => ({ ok: false }), read: async () => ({ ok: false }),
        write: async () => ({ ok: false }) } as never,
      (s) => warnings.push(s),
    );
    // A FAILED WRITE COSTS A FIELD, NEVER A TICK. The daemon's job is to
    // supervise; a read-only filesystem must not end its loop.
    expect(warnings.join('')).toContain('could not write the supervision report');
  });

  it('survives a store that throws', async () => {
    const warnings: string[] = [];
    await expect(writeSupervisionReport(
      judged([{ branch: 'bug/a', verdict: 'defer', cause: 'no-headroom' }]),
      { location: async () => ({ ok: false }), read: async () => ({ ok: false }),
        write: async () => { throw new Error('EROFS'); } } as never,
      (s) => warnings.push(s),
    )).resolves.toBeUndefined();
    expect(warnings.join('')).toContain('EROFS');
  });
});

describe('the tick reads the account rate from the spend record', () => {
  /** A scripts adapter whose `plot-host.sh spend-rate` says `answer`. */
  const saying = (answer: HostAnswer): Pick<Scripts, 'hostSaid'> & { asked: string[][] } => {
    const asked: string[][] = [];
    return {
      asked,
      hostSaid: async (args) => {
        asked.push([...args]);
        return answer;
      },
    };
  };
  const record = (perHour: unknown) =>
    saying({ answer: 'answered', stdout: JSON.stringify({ connector: 'bitbucket', perHour, basis: 'actual' }) });

  it('reads perHour from a saturated stub record through spend-rate', async () => {
    const scripts = record(2825.4);
    expect(await accountRate(scripts)).toBe(2825.4);
    expect(scripts.asked).toEqual([['spend-rate']]);
  });

  it('reads no evidence as null, never as zero', async () => {
    // A window with no span, a failed call, an unaskable host and a torn line.
    expect(await accountRate(record(null))).toBeNull();
    expect(await accountRate(saying({ answer: 'failed', said: 'no such file' }))).toBeNull();
    expect(await accountRate(saying({ answer: 'unaskable', said: 'no host' }))).toBeNull();
    expect(await accountRate(saying({ answer: 'answered', stdout: '{"perHour":' }))).toBeNull();
  });

  it('prices each loop\'s own share at its own calls over its own interval', async () => {
    // Two host calls a tick at 60 s is the 120/hr ceiling the plan measured.
    expect(
      await spendForTick(record(2825), [{ name: 'tick', calls: 2, intervalMs: TICK_INTERVAL_MS }]),
    ).toEqual({
      accountPerHour: 2825,
      perLoop: { tick: 120 },
    });
    expect(
      (await spendForTick(record(null), [{ name: 'tick', calls: 0, intervalMs: TICK_INTERVAL_MS }])).perLoop.tick,
    ).toBe(0);
  });

  it('prices every loop named, each at its own interval', async () => {
    const spend = await spendForTick(record(2825), [
      { name: 'tick', calls: 2, intervalMs: TICK_INTERVAL_MS },
      { name: 'scan', calls: 1, intervalMs: 5_000 },
      { name: 'pr-reader', calls: 1, intervalMs: 60_000 },
      { name: 'issue-reader', calls: 1, intervalMs: 120_000 },
    ]);
    expect(spend.perLoop).toEqual({ tick: 120, scan: 720, 'pr-reader': 60, 'issue-reader': 30 });
  });
});

describe('the worlds count the host calls a tick makes', () => {
  it('adds one per host call, answered or not, across both worlds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-tally-'));
    try {
      // A HOST THAT ANSWERS `merged` to one question and fails the other: a
      // refused call spent quota too, so both count.
      writeFileSync(
        join(dir, 'plot-host.sh'),
        '#!/usr/bin/env bash\n[ "$1" = pr-merged ] && { echo merged; exit 0; }\nexit 1\n',
      );
      const tally = { calls: 0 };
      const world = worldForRepo(dir, dir, tally);
      const queue = queueWorldForRepo(dir, dir, tally);
      await world.merge('feature/a');
      await queue.mergedBranches();
      await queue.sliceHasMerged('feature/b');
      expect(tally.calls).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a desk with no branch asks the host nothing', () => {
  // A STUB HOST THAT LOGS every call, so a guard placed after the call fails
  // here even though it returns the right word.
  const stubbed = (body: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-not-asked-'));
    const log = join(dir, 'calls.log');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      `#!/usr/bin/env bash\necho "$*" >> '${log}'\n${body}\n`,
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
    const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
    return { dir, calls };
  };

  it('answers not-asked for an empty branch, calls no host and spends nothing', async () => {
    const { dir, calls } = stubbed('echo merged; exit 0');
    try {
      const tally = { calls: 0 };
      const world = worldForRepo(dir, dir, tally);
      expect(await world.merge('')).toBe('not-asked');
      expect(calls()).toEqual([]);
      expect(tally.calls).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the three answers a named branch gets, each spending one call', async () => {
    const cases = [
      ['echo merged; exit 0', 'merged'],
      ['echo not-merged; exit 0', 'not-merged'],
      ['exit 1', 'unreachable'],
    ] as const;
    for (const [body, expected] of cases) {
      const { dir, calls } = stubbed(body);
      try {
        const tally = { calls: 0 };
        const world = worldForRepo(dir, dir, tally);
        expect(await world.merge('feature/a')).toBe(expected);
        expect(calls()).toHaveLength(1);
        expect(tally.calls).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe('a tick asks the host about a branch once', () => {
  // A STUB HOST THAT COUNTS. The duplicate this guards against has no visible
  // effect on a tick's decision — only on its cost — so a test that checks the
  // decision alone passes with the duplicate still present.
  const countingHost = (answer: () => PortResult<MergedAnswer>) => {
    const asked: string[] = [];
    return {
      asked,
      prMerged: async (branch: string) => {
        asked.push(branch);
        return answer();
      },
    };
  };

  // The adapters these worlds build reach nothing until one is called, so a
  // path that holds no repository is enough for the members under test.
  const worlds = (host: ReturnType<typeof countingHost>, now: () => number = Date.now) => {
    const root = mkdtempSync(join(tmpdir(), 'plot-merge-memo-'));
    const merges = mergeMemoOver(host, async () => new Set(), now);
    return {
      root,
      world: worldForRepo(root, root, { calls: 0 }, merges),
      queue: queueWorldForRepo(root, root, { calls: 0 }, merges),
    };
  };

  it('answers a branch the index settles as merged with no host call, and asks the host for every other', async () => {
    const host = countingHost(() => answered('not-merged'));
    const memo = mergeMemoOver(host, async () => new Set(['feature/done']));
    expect(await memo.ask('feature/done')).toEqual(answered('merged'));
    expect(await memo.ask('feature/busy')).toEqual(answered('not-merged'));
    expect(host.asked).toEqual(['feature/busy']);
  });

  it('reads the settled heads from the store the backend word keys, and none where the backend is unread', async () => {
    const rows = [
      { number: 1, head: 'feature/done', state: 'MERGED', draft: false },
      { number: 2, head: 'feature/reopened', state: 'MERGED', draft: false },
      { number: 3, head: 'feature/reopened', state: 'OPEN', draft: false },
    ];
    const index = { read: async (backend: string) => answered(backend === 'github' ? { rows } : null) } as unknown as PrIndexStore;
    expect([...(await settledMergedHeadsFrom({ backend: async () => answered('github') }, index)())]).toEqual(['feature/done']);
    expect([...(await settledMergedHeadsFrom({ backend: async () => failed() }, index)())]).toEqual([]);
  });

  // A REUSED NAME HOLDS: the merged row may be another plan's PR, so the
  // reaper must not read it as this desk's landing.
  it('answers a reused branch the index settles as held, asks no host, and the reaper keeps its desk', async () => {
    const host = countingHost(() => answered('merged'));
    const memo = mergeMemoOver(host, async () => new Set(['bug/x', 'bug/y']), Date.now, async () => new Set(['bug/x']));
    const root = mkdtempSync(join(tmpdir(), 'plot-merge-memo-'));
    try {
      const word = await worldForRepo(root, root, { calls: 0 }, memo).merge('bug/x');
      expect(word).toBe('unreachable');
      expect(host.asked).toEqual([]);
      const desk = {
        branch: 'bug/x',
        defaultBranch: 'main',
        isMain: false,
        workerPid: null,
        dirtyPath: '',
        blockedMarker: false,
        merge: word === 'not-asked' ? 'unreachable' : word,
      } as const;
      expect(reapProblems(desk).map((p) => p.refusal)).toContain('no-merged-pr');
      expect(reapProblems({ ...desk, merge: 'merged' })).toEqual([]);
      expect(await memo.ask('bug/y')).toEqual(answered('merged'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('turns the host\'s merged answer for a reused branch the index does not settle into the hold', async () => {
    const host = countingHost(() => answered('merged'));
    const memo = mergeMemoOver(host, async () => new Set(), Date.now, async () => new Set(['bug/x']));
    const answer = await memo.ask('bug/x');
    expect(answer.ok).toBe(false);
    expect(host.asked).toEqual(['bug/x']);
  });

  it('parses the plans once per bound, keeps the last set on a failed read, and lifts the hold once a slice is renamed', async () => {
    let now = 0;
    let reads = 0;
    let named = ['bug/x', 'bug/x'];
    let fail = false;
    const plans = {
      listPlans: async () => (reads += 1, fail ? failed<readonly string[]>() : answered(['a.md', 'b.md'])),
      readPlans: async () => answered([
        { file: 'a.md', phase: 'released', slices: [{ branches: [{ branch: named[0] }] }] },
        { file: 'b.md', phase: 'approved', slices: [{ branches: [{ branch: named[1] }] }] },
      ] as never),
    };
    const reader = reusedBranchNamesFrom(plans, () => now, 1000);
    expect([...(await reader())]).toEqual(['bug/x']);
    now = 999;
    await reader();
    expect(reads).toBe(1);
    now = 1000;
    fail = true;
    expect([...(await reader())]).toEqual(['bug/x']);
    fail = false;
    named = ['bug/x', 'bug/x-again'];
    expect([...(await reader())]).toEqual([]);
  });

  it('asks the host for every branch where the index read fails', async () => {
    const host = countingHost(() => answered('merged'));
    const memo = mergeMemoOver(host, async () => {
      throw new Error('unreadable');
    });
    await memo.ask('feature/done');
    expect(host.asked).toEqual(['feature/done']);
  });

  it('reads the index once per tick and again after clear', async () => {
    const host = countingHost(() => answered('not-merged'));
    let reads = 0;
    const memo = mergeMemoOver(host, async () => {
      reads += 1;
      return new Set(['feature/done']);
    });
    await Promise.all([memo.ask('feature/done'), memo.ask('feature/other')]);
    expect(reads).toBe(1);
    memo.clear();
    await memo.ask('feature/done');
    expect(reads).toBe(2);
    expect(host.asked).toEqual(['feature/other']);
  });

  it('holds a not-merged reading across five ticks and asks again once the clock passes the bound', async () => {
    const start = Date.parse('2026-12-10T12:00:00.000Z');
    let now = start;
    const host = countingHost(() => answered('not-merged'));
    const memo = mergeMemoOver(host, async () => new Set(), () => now);
    const branches = ['feature/one', 'feature/two', 'feature/three'];
    for (let tick = 0; tick < 5; tick += 1) {
      memo.clear();
      now = start + tick * 60_000;
      for (const branch of branches) expect(await memo.ask(branch)).toEqual(answered('not-merged'));
    }
    expect(host.asked).toEqual(branches);
    memo.clear();
    now = start + MERGE_REASK_MS;
    for (const branch of branches) await memo.ask(branch);
    expect(host.asked).toEqual([...branches, ...branches]);
  });

  it('asks once about a branch read merged, across five ticks and a clock 24 hours later', async () => {
    const start = Date.parse('2026-12-10T12:00:00.000Z');
    let now = start;
    const host = countingHost(() => answered('merged'));
    const memo = mergeMemoOver(host, async () => new Set(), () => now);
    for (let tick = 0; tick < 5; tick += 1) {
      memo.clear();
      now = start + tick * 60_000;
      expect(await memo.ask('feature/done')).toEqual(answered('merged'));
    }
    memo.clear();
    now = start + 24 * 60 * 60 * 1000;
    expect(await memo.ask('feature/done')).toEqual(answered('merged'));
    expect(host.asked).toEqual(['feature/done']);
  });

  it('reuses an unanswered reading below the bound as unanswered, never as not-merged', async () => {
    const start = Date.parse('2026-12-10T12:00:00.000Z');
    let now = start;
    const host = countingHost(() => failed());
    const tally = { calls: 0 };
    const memo = mergeMemoOver(host, async () => new Set(), () => now);
    const world = worldForRepo('/nonexistent', '/nonexistent', tally, memo);
    const queue = queueWorldForRepo('/nonexistent', '/nonexistent', tally, memo);
    world.beginTick?.();
    expect(await world.merge('feature/busy')).toBe('unreachable');
    world.beginTick?.();
    now = start + MERGE_REASK_MS - 1;
    const held = await memo.ask('feature/busy');
    expect(held.ok).toBe(false);
    expect(await world.merge('feature/busy')).toBe('unreachable');
    expect(await queue.sliceHasMerged('feature/busy')).toBe(false);
    expect(await queue.queuedHasLanded('feature/busy')).toBe('unknown');
    expect(host.asked).toEqual(['feature/busy']);
  });

  it('asks the host zero times about a branch the index settles as merged, tick after tick', async () => {
    let now = Date.parse('2026-12-10T12:00:00.000Z');
    const host = countingHost(() => answered('not-merged'));
    const memo = mergeMemoOver(host, async () => new Set(['feature/done']), () => now);
    for (let tick = 0; tick < 5; tick += 1) {
      memo.clear();
      now += MERGE_REASK_MS;
      expect(await memo.ask('feature/done')).toEqual(answered('merged'));
    }
    expect(host.asked).toEqual([]);
  });

  it('asks once for a branch the supervisor and the queue both read', async () => {
    const host = countingHost(() => answered('not-merged'));
    const { root, world, queue } = worlds(host);
    try {
      world.beginTick?.();
      // CONCURRENT, AS `readAgent` ASKS: the memo holds the Promise, so a
      // second reader arriving before the first answer shares the call.
      await Promise.all([world.merge('feature/busy'), world.merge('feature/busy')]);
      await queue.sliceHasMerged('feature/busy');
      await queue.queuedHasLanded('feature/busy');
      expect(host.asked).toEqual(['feature/busy']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('asks again in a later tick once the held reading reaches the bound', async () => {
    // A MEMO THAT NEVER RE-ASKS passes a one-tick test and freezes merge state
    // for the life of the daemon.
    let now = Date.parse('2026-12-10T12:00:00.000Z');
    const host = countingHost(() => answered('not-merged'));
    const { root, world, queue } = worlds(host, () => now);
    try {
      for (let tick = 0; tick < 2; tick += 1) {
        world.beginTick?.();
        await world.merge('feature/busy');
        await queue.sliceHasMerged('feature/busy');
        now += MERGE_REASK_MS;
      }
      expect(host.asked).toEqual(['feature/busy', 'feature/busy']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('asks separately about different branches', async () => {
    const host = countingHost(() => answered('merged'));
    const { root, world, queue } = worlds(host);
    try {
      world.beginTick?.();
      await world.merge('feature/one');
      await queue.queuedHasLanded('feature/two');
      expect(host.asked.sort()).toEqual(['feature/one', 'feature/two']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps each consumer’s silence word when the host call fails', async () => {
    // A MEMO OF BOOLEANS would pass every count above and read an outage as
    // *not merged* here. The memo holds the raw answer, and each consumer
    // derives its own word from it.
    const host = countingHost(() => failed());
    const { root, world, queue } = worlds(host);
    try {
      world.beginTick?.();
      expect(await world.merge('feature/busy')).toBe('unreachable');
      expect(await queue.sliceHasMerged('feature/busy')).toBe(false);
      expect(await queue.queuedHasLanded('feature/busy')).toBe('unknown');
      expect(host.asked).toEqual(['feature/busy']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('holds a slice whose merge state is unreadable, through the memo', async () => {
    const host = countingHost(() => failed());
    const { root, world, queue } = worlds(host);
    try {
      world.beginTick?.();
      const stub: QueueWorld = {
        plans: async () => [
          {
            file: 'docs/plans/2026-09-29-a-plan.md',
            phase: 'approved',
            slices: [{ name: 'A named slice', branches: [{ branch: 'feature/one', deferred: false, waitsOn: [] }] }],
          } as never,
        ],
        claimedBranches: async () => new Set<string>(),
        mergedBranches: async () => ({ merged: new Set<string>(), whole: false, kind: 'failed' as const, failed: true }),
        prIndexRows: async () => [],
        viewLanded: async () => 'unknown',
        briefPresent: async () => true,
        sliceHasMerged: queue.sliceHasMerged,
        subjectProven: async () => null,
        queuedHasLanded: queue.queuedHasLanded,
        workerAlive: async () => true,
        blocked: async () => false,
        refused: async () => false,
        remoteHead: async () => 'absent',
        commitSubjects: async () => ({ ok: true, value: [] }),
        now: () => 0,
        defaultBranch: async () => 'main',
      };
      const { slices } = await readQueue([], stub);
      expect(slices.map((slice) => whyNotReady(slice))).toEqual(['merge-unknown']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // #1374: `run()` routes `freshAgentDeskReads`'s `prMerged` through the
  // SAME per-tick memo the queue and supervisor worlds share
  // (`(branch) => merges.ask(branch)`), so a branch the queue already asked
  // about this tick answers the fresh-agent step from cache rather than the
  // host. The tally still counts it: a memo hit is still a question THIS
  // CALLER asked, which is the "count per question asked" rule
  // `freshAgentDeskReads`'s own tally wrapper follows. One host call, two
  // tally increments.
  it('counts a repeat branch once per asker within a tick, even though the memo answers the second from cache', async () => {
    const host = countingHost(() => answered('not-merged'));
    const { root, world } = worlds(host);
    try {
      const tally = { calls: 0 };
      const merges = mergeMemoOver(host);
      const queue = queueWorldForRepo(root, root, tally, merges);
      const freshReads = freshAgentDeskReads(
        { repoRoot: root, scriptDir: root },
        { asked: async () => ({ ok: true, value: false }) },
        (branch) => merges.ask(branch),
        tally,
      );
      world.beginTick?.();
      await queue.sliceHasMerged('feature/busy');
      expect(await freshReads.asks.prMerged('feature/busy')).toBe('not-merged');
      expect(host.asked).toEqual(['feature/busy']);
      expect(tally.calls).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the queue world asks a known PR by number when the listing fails (#1140)', () => {
  // A STUB HOST SHAPED LIKE THE MEASURED OUTAGE: the merged listing refuses
  // with HTTP 429, while a lookup by number answers.
  const outage = (listing: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-by-number-'));
    const log = join(dir, 'calls.log');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      [
        '#!/usr/bin/env bash',
        `echo "$*" >> '${log}'`,
        'case "$1" in',
        '  backend) echo bitbucket ;;',
        `  pr-list) ${listing} ;;`,
        '  pr-state) [ "$2" = 12 ] && { echo \'{"number":12,"state":"MERGED","draft":false,"url":"","mergeCommit":"abc"}\'; exit 0; }',
        '            echo "HTTP 429 Rate limit for this resource has been exceeded" >&2; exit 5 ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
    const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
    return { dir, calls };
  };
  const refused = 'echo "HTTP 429 Rate limit for this resource has been exceeded" >&2; exit 5';
  const row = { number: 12, head: 'feature/one', state: 'OPEN', draft: false, checks: 'none', review: '', url: '' };
  const index = (connectors: string[]): PrIndexStore => ({
    location: async () => answered(''),
    read: async (connector) => {
      connectors.push(connector);
      return answered({ v: PR_INDEX_VERSION, connector, watermark: null, complete: false, at: '', rows: [row] });
    },
    write: async () => answered(undefined),
  });

  it('reads a refused listing as not whole, and the view by number as landed', async () => {
    const { dir, calls } = outage(refused);
    try {
      const tally = { calls: 0 };
      const connectors: string[] = [];
      const queue = queueWorldForRepo(dir, dir, tally, undefined, index(connectors));
      // A FAILED REQUEST NAMES ITS OWN REFUSAL, so the tick line can print
      // `unaskable(throttled)` rather than leaving an operator to infer a rate
      // limit from a count of held slices (#1094).
      //
      // `throttled` IS THE STUB'S EXIT 5, WHICH IS #1094'S OWN CASE: a spent
      // quota behind an HTTP 429. It is not `failed`, and the two recover
      // differently — a quota returns at its reset, an auth error never does.
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(),
        whole: false,
        kind: 'throttled',
        failed: true,
        path: 'plain',
        plainReason: 'incomplete',
        storeComplete: false,
        requests: 1,
      });
      expect(await queue.prIndexRows()).toEqual([row]);
      // TWO READS, NOT ONE: `mergedBranches` now reads the index itself, to
      // decide full vs. delta against the store — same file, no host call, so
      // `tally.calls` below is unaffected. `prIndexRows` is a second, separate
      // read of the same store for a different question.
      expect(connectors).toEqual(['bitbucket', 'bitbucket']);
      expect(await queue.viewLanded(12)).toBe('landed');
      expect(await queue.viewLanded(13)).toBe('unknown');
      // 50, NOT 500: the stub's `backend` answers `bitbucket`, so the limit the
      // call carries is the narrower one `mergedBranches` chose for it.
      expect(calls().filter((c) => c.startsWith('pr-'))).toEqual(['pr-list --state merged --limit 50', 'pr-state 12', 'pr-state 13']);
      expect(tally.calls).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the rows of a partial listing and reads it as not whole', async () => {
    const { dir } = outage(`echo '{"number":3,"head":"feature/a","state":"MERGED"}'; echo "pr-list: state open refused" >&2; exit 7`);
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, index([]));
      // `failed: false` IS WHAT SEPARATES THIS FROM THE CASE ABOVE. The
      // listing ANSWERED — its row is here — and left a refusal behind, so the
      // tick line reads `partial(<kind>)` and not `unaskable`.
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/a']),
        whole: false,
        kind: 'failed',
        failed: false,
        path: 'plain',
        plainReason: 'incomplete',
        storeComplete: false,
        requests: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads a whole listing as whole', async () => {
    const { dir } = outage(`echo '{"number":3,"head":"feature/a","state":"MERGED"}'`);
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, index([]));
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/a']),
        whole: true,
        kind: null,
        failed: false,
        path: 'plain',
        plainReason: 'incomplete',
        storeComplete: false,
        requests: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('offers the slice behind a merged one through the real join', async () => {
    const { dir } = outage(refused);
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, index([]));
      const { slices } = await readQueue([], {
        ...queue,
        plans: async () => [
          {
            file: 'docs/plans/2026-10-01-a-plan.md',
            phase: 'approved',
            slices: [
              { name: 'First slice', branches: [{ branch: 'feature/one', deferred: false, waitsOn: [] }] },
              { name: 'Second slice', branches: [{ branch: 'feature/two', deferred: false, waitsOn: [] }] },
            ],
          } as never,
        ],
        claimedBranches: async () => new Set<string>(),
        briefPresent: async () => true,
        queuedHasLanded: async () => 'not-landed',
        // THE PLAN FILE IS A STUB no ref holds, so its `Base:` line is not read here.
        sliceBase: async () => ({ kind: 'based', home: '', base: '' }),
      });
      expect(slices.map((slice) => [slice.branch, whyNotReady(slice)])).toEqual([['feature/two', null]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads no index where the backend cannot be named', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-no-backend-'));
    try {
      writeFileSync(join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 3\n');
      const connectors: string[] = [];
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, index(connectors));
      expect(await queue.prIndexRows()).toEqual([]);
      expect(connectors).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads no rows from a missing store', async () => {
    const { dir } = outage(refused);
    try {
      const empty: PrIndexStore = { ...index([]), read: async () => answered(null) };
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, empty);
      expect(await queue.prIndexRows()).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('mergedBranches asks the merged-PR limit backend chooses', () => {
  // A STUB THAT LOGS ITS CALLS AND ANSWERS WHATEVER `backend` NAMES, so the
  // same fixture proves both arms: GitHub keeps the 500 #707/#710 needed, and
  // Bitbucket's own paged walk (`bb_state_listing`'s row-limit mode) stays
  // inside the 3-request-per-refresh budget at 50 instead.
  const stubBackend = (backend: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-queue-limit-'));
    const log = join(dir, 'calls.log');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      [
        '#!/usr/bin/env bash',
        `echo "$*" >> '${log}'`,
        'case "$1" in',
        `  backend) echo ${backend} ;;`,
        '  pr-list) exit 0 ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
    const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
    return { dir, calls };
  };
  // AN EXPLICIT EMPTY STORE: the default `prIndexFile` reads
  // `PLOT_PR_INDEX_HOME`, which another test file can leave pointing at a
  // complete store, and a complete store turns the full read into a delta.
  // A store that answers `null` means "ask the host".
  const empty: PrIndexStore = {
    location: async () => answered(''),
    read: async () => answered(null),
    write: async () => answered(undefined),
  };

  it('asks GitHub for 500 merged rows', async () => {
    const { dir, calls } = stubBackend('github');
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, empty);
      await queue.mergedBranches();
      expect(calls().filter((c) => c.startsWith('pr-list'))).toEqual(['pr-list --state merged --limit 500']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks Bitbucket for 50 merged rows, not 500', async () => {
    const { dir, calls } = stubBackend('bitbucket');
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, empty);
      await queue.mergedBranches();
      expect(calls().filter((c) => c.startsWith('pr-list'))).toEqual(['pr-list --state merged --limit 50']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('mergedBranches reads a current store as a delta against the host', () => {
  // A CURRENT, COMPLETE, VERSION-5 STORE lets `mergedBranches` narrow its one
  // host call to `--since <watermark - 60s>`, and union the delta's heads
  // with the store's own merged rows — rather than asking for the whole
  // 500-row page every tick.
  const storeOf = (rows: ReturnType<typeof row>[], over: Record<string, unknown> = {}): PrIndexStore => ({
    location: async () => answered(''),
    read: async (connector) =>
      answered({
        v: PR_INDEX_VERSION,
        connector,
        watermark: '2026-10-20T12:34:56Z',
        complete: true,
        at: '2026-10-20T12:35:00Z',
        rows,
        ...over,
      } as never),
    write: async () => answered(undefined),
  });
  function row(number: number, head: string, state: string, draft = false) {
    return { number, head, state, draft, checks: 'none' as const, review: '', url: '' };
  }
  const fakeHost = (dir: string, listing: string) => {
    writeFileSync(
      join(dir, 'plot-host.sh'),
      [
        '#!/usr/bin/env bash',
        'case "$1" in',
        '  backend) echo github ;;',
        `  pr-list) ${listing} ;;`,
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
  };

  // A FLEETD START ASKS THE PLAIN LISTING FIRST, so a delta test runs one
  // aged tick before the tick it measures, then forgets its calls.
  const primed = async (queue: ReturnType<typeof queueWorldForRepo>, tally: { calls: number }, log?: string) => {
    await queue.mergedBranches();
    tally.calls = 0;
    if (log !== undefined) writeFileSync(log, '');
  };

  it('asks one delta call and unions its heads with the store\'s merged rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-delta-'));
    try {
      fakeHost(dir, 'echo \'{"number":99,"head":"feature/fresh","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'');
      const store = storeOf([
        row(1, 'feature/old', 'MERGED'),
        row(2, 'feature/open', 'OPEN'),
        row(3, 'feature/closed', 'CLOSED'),
        row(4, 'feature/draft', 'MERGED', true),
      ]);
      const tally = { calls: 0 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, store);
      await primed(queue, tally);
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/fresh', 'feature/old']),
        whole: true,
        kind: 'delta',
        failed: false,
        path: 'delta',
        storeComplete: true,
        since: '2026-10-20T12:33:56Z',
        requests: 1,
      });
      expect(tally.calls).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks since the watermark minus the overlap, rendered in the host stamp format', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-delta-since-'));
    const log = join(dir, 'calls.log');
    try {
      writeFileSync(
        join(dir, 'plot-host.sh'),
        ['#!/usr/bin/env bash', `echo "$*" >> '${log}'`, 'case "$1" in', '  backend) echo github ;;', '  pr-list) echo -n "" ;;', 'esac'].join(
          '\n',
        ) + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const tally = { calls: 0 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf([]));
      await primed(queue, tally, log);
      await queue.mergedBranches();
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls).toContain('pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls through to the full call where the delta request fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-delta-fail-'));
    const log = join(dir, 'calls.log');
    try {
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          `echo "$*" >> '${log}'`,
          'case "$1" in',
          '  backend) echo github ;;',
          '  pr-list)',
          '    if echo "$*" | grep -q -- --since; then',
          '      echo "HTTP 429 Rate limit for this resource has been exceeded" >&2; exit 5',
          '    else',
          '      echo \'{"number":1,"head":"feature/old","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
          '    fi',
          '    ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const tally = { calls: 0 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf([row(1, 'feature/old', 'MERGED')]));
      await primed(queue, tally, log);
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/old']),
        whole: true,
        kind: null,
        failed: false,
        path: 'plain',
        plainReason: 'delta-failed',
        storeComplete: true,
        since: '2026-10-20T12:33:56Z',
        requests: 2,
      });
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls.filter((c) => c.startsWith('pr-list'))).toEqual([
        'pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z',
        'pr-list --state merged --limit 500',
      ]);
      expect(tally.calls).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls through to the full call where the delta answers exactly 500 rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-delta-truncated-'));
    const log = join(dir, 'calls.log');
    try {
      const fivehundred = Array.from({ length: 500 }, (_, i) => `feature/pr-${i}`)
        .map((head, i) => `{"number":${i},"head":"${head}","state":"MERGED","draft":false,"url":"","mergeCommit":""}`)
        .join('\\n');
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          `echo "$*" >> '${log}'`,
          'case "$1" in',
          '  backend) echo github ;;',
          '  pr-list)',
          '    if echo "$*" | grep -q -- --since; then',
          `      echo -e '${fivehundred}'`,
          '    else',
          '      echo \'{"number":1,"head":"feature/one","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
          '    fi',
          '    ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const tally = { calls: 0 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf([]));
      await primed(queue, tally, log);
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/one']),
        whole: true,
        kind: null,
        failed: false,
        path: 'plain',
        plainReason: 'delta-full',
        storeComplete: true,
        since: '2026-10-20T12:33:56Z',
        requests: 2,
      });
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls.filter((c) => c.startsWith('pr-list')).length).toBe(2);
      expect(tally.calls).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('counts one request for a delta and two for a delta that reached the limit, from a shared tally', async () => {
    // THE TALLY IS SHARED WITH OTHER LOOPS, so the count is the read's own
    // growth of it and never its total.
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-requests-'));
    try {
      const fifty = Array.from({ length: 50 }, (_, i) => `{"number":${100 + i},"head":"feature/pr-${i}","state":"MERGED","draft":false,"url":"","mergeCommit":""}`).join('\n');
      writeFileSync(join(dir, 'delta.jsonl'), '{"number":99,"head":"feature/fresh","state":"MERGED","draft":false,"url":"","mergeCommit":""}\n');
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          'case "$1" in',
          '  backend) echo bitbucket ;;',
          '  pr-list)',
          '    if echo "$*" | grep -q -- --since; then',
          `      cat '${join(dir, 'delta.jsonl')}'`,
          '    else',
          '      echo \'{"number":1,"head":"feature/one","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
          '    fi',
          '    ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const tally = { calls: 40 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf([]));
      await queue.mergedBranches();
      tally.calls += 7;
      const delta = await queue.mergedBranches();
      expect(delta.path).toBe('delta');
      expect(delta.requests).toBe(1);
      writeFileSync(join(dir, 'delta.jsonl'), fifty + '\n');
      const full = await queue.mergedBranches();
      expect(full.path).toBe('plain');
      expect(full.plainReason).toBe('delta-full');
      expect(full.requests).toBe(2);
      expect(tally.calls).toBe(51);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks the unconditional full listing, with no --since, for a full window', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-full-'));
    const log = join(dir, 'calls.log');
    try {
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          `echo "$*" >> '${log}'`,
          'case "$1" in',
          '  backend) echo github ;;',
          '  pr-list) echo \'{"number":1,"head":"feature/one","state":"MERGED","draft":false,"url":"","mergeCommit":""}\' ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const tally = { calls: 0 };
      // complete: false — the refusal ladder's own `full` case.
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf([], { complete: false }));
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/one']),
        whole: true,
        kind: null,
        failed: false,
        path: 'plain',
        plainReason: 'incomplete',
        storeComplete: false,
        requests: 1,
      });
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls.filter((c) => c.startsWith('pr-list'))).toEqual(['pr-list --state merged --limit 500']);
      expect(tally.calls).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks a Bitbucket delta, not the 50-row listing, over a truncated store with 50 merged rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-truncated-'));
    const log = join(dir, 'calls.log');
    try {
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          `echo "$*" >> '${log}'`,
          'case "$1" in',
          '  backend) echo bitbucket ;;',
          '  pr-list) echo \'{"number":99,"head":"feature/fresh","state":"MERGED","draft":false,"url":"","mergeCommit":""}\' ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const merged = Array.from({ length: 50 }, (_, i) => row(i + 1, `feature/m${i + 1}`, 'MERGED'));
      const tally = { calls: 0 };
      const queue = queueWorldForRepo(dir, dir, tally, undefined, storeOf(merged, { complete: false, truncated: true }));
      await primed(queue, tally, log);
      const answer = await queue.mergedBranches();
      expect(answer.kind).toBe('delta');
      expect(answer.merged.has('feature/fresh')).toBe(true);
      expect(answer.merged.has('feature/m1')).toBe(true);
      expect(answer.merged.has('feature/never-listed')).toBe(false);
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls.filter((c) => c.startsWith('pr-list'))).toEqual(['pr-list --state merged --limit 50 --since 2026-10-20T12:33:56Z']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks the 50-row Bitbucket listing over a truncated store with 49 merged rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-truncated-short-'));
    const log = join(dir, 'calls.log');
    try {
      writeFileSync(
        join(dir, 'plot-host.sh'),
        ['#!/usr/bin/env bash', `echo "$*" >> '${log}'`, 'case "$1" in', '  backend) echo bitbucket ;;', '  pr-list) exit 0 ;;', 'esac'].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const merged = Array.from({ length: 49 }, (_, i) => row(i + 1, `feature/m${i + 1}`, 'MERGED'));
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf(merged, { complete: false, truncated: true }));
      await primed(queue, { calls: 0 }, log);
      await queue.mergedBranches();
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls.filter((c) => c.startsWith('pr-list'))).toEqual(['pr-list --state merged --limit 50']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('mergedBranches asks the plain listing once an hour', () => {
  // GITHUB'S SEARCH INDEX UPDATES LATE: a merged PR whose `updatedAt` lies
  // below the next watermark is in no delta, and only a plain listing names it.
  const HOUR = 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const store: PrIndexStore = {
    location: async () => answered(''),
    read: async (connector) =>
      answered({
        v: PR_INDEX_VERSION,
        connector,
        watermark: '2026-10-20T12:34:56Z',
        complete: true,
        at: '2026-10-20T12:35:00Z',
        rows: [{ number: 1, head: 'feature/old', state: 'MERGED', draft: false, checks: 'none' as const, review: '', url: '' }],
      } as never),
    write: async () => answered(undefined),
  };
  // THE PLAIN LISTING NAMES `feature/missed`; THE DELTA NAMES `feature/fresh`.
  // A `fail-plain` file in the directory makes the plain listing answer 429.
  const fakeHost = () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-aged-'));
    const log = join(dir, 'calls.log');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      [
        '#!/usr/bin/env bash',
        `echo "$*" >> '${log}'`,
        'case "$1" in',
        '  backend) echo github ;;',
        '  pr-list)',
        '    if echo "$*" | grep -q -- --since; then',
        '      echo \'{"number":3,"head":"feature/fresh","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
        `    elif [ -e '${join(dir, 'fail-plain')}' ]; then`,
        '      echo "HTTP 429 Rate limit for this resource has been exceeded" >&2; exit 5',
        '    else',
        '      echo \'{"number":2,"head":"feature/missed","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
        '    fi',
        '    ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
    const listings = () => {
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      writeFileSync(log, '');
      return calls.filter((c) => c.startsWith('pr-list'));
    };
    return { dir, listings };
  };

  it('keeps a merge only the plain listing names, on the aged tick and on the next delta tick', async () => {
    const { dir, listings } = fakeHost();
    try {
      let now = Date.parse('2026-12-05T12:00:00Z');
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, store, undefined, undefined, undefined, () => now);
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/missed']),
        whole: true,
        kind: 'aged',
        failed: false,
        path: 'aged',
        storeComplete: true,
        requests: 1,
      });
      expect(listings()).toEqual(['pr-list --state merged --limit 500']);
      now += MINUTE;
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/fresh', 'feature/old', 'feature/missed']),
        whole: true,
        kind: 'delta',
        failed: false,
        path: 'delta',
        storeComplete: true,
        since: '2026-10-20T12:33:56Z',
        requests: 1,
      });
      expect(listings()).toEqual(['pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z']);
      now += HOUR;
      expect((await queue.mergedBranches()).kind).toBe('aged');
      expect(listings()).toEqual(['pr-list --state merged --limit 500']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers a failed aged listing with the delta and the carried heads, and waits an hour to ask again', async () => {
    const { dir, listings } = fakeHost();
    try {
      let now = Date.parse('2026-12-05T12:00:00Z');
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, store, undefined, undefined, undefined, () => now);
      await queue.mergedBranches();
      listings();
      writeFileSync(join(dir, 'fail-plain'), '');
      now += HOUR;
      expect(await queue.mergedBranches()).toEqual({
        merged: new Set(['feature/fresh', 'feature/old', 'feature/missed']),
        whole: true,
        kind: 'delta',
        failed: false,
        path: 'delta',
        storeComplete: true,
        since: '2026-10-20T12:33:56Z',
        requests: 2,
      });
      expect(listings()).toEqual([
        'pr-list --state merged --limit 500',
        'pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z',
      ]);
      now += MINUTE;
      await queue.mergedBranches();
      expect(listings()).toEqual(['pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('mergedBranches answers from a store the PR pass wrote within its interval', () => {
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const START = Date.parse('2026-12-05T12:00:00Z');
  // THE STORE'S `at` IS SET PER TEST: the PR pass rewrites it on every fold.
  const storeAt = (at: () => number): PrIndexStore => ({
    location: async () => answered(''),
    read: async (connector) =>
      answered({
        v: PR_INDEX_VERSION,
        connector,
        watermark: '2026-12-05T11:58:00Z',
        complete: true,
        at: new Date(at()).toISOString(),
        rows: [
          { number: 1, head: 'feature/stored', state: 'MERGED', draft: false, checks: 'none' as const, review: '', url: '' },
          { number: 4, head: 'feature/open', state: 'OPEN', draft: false, checks: 'none' as const, review: '', url: '' },
        ],
      } as never),
    write: async () => answered(undefined),
  });
  // THE PLAIN LISTING NAMES `feature/carried`; THE DELTA NAMES `feature/fresh`.
  const fakeHost = (backend: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-merged-store-'));
    const log = join(dir, 'calls.log');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      [
        '#!/usr/bin/env bash',
        `echo "$*" >> '${log}'`,
        'case "$1" in',
        `  backend) echo ${backend} ;;`,
        '  pr-list)',
        '    if echo "$*" | grep -q -- --since; then',
        '      echo \'{"number":3,"head":"feature/fresh","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
        '    else',
        '      echo \'{"number":2,"head":"feature/carried","state":"MERGED","draft":false,"url":"","mergeCommit":""}\'',
        '    fi',
        '    ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(dir, 'plot-host.sh'), 0o755);
    const listings = () => {
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      writeFileSync(log, '');
      return calls.filter((c) => c.startsWith('pr-list'));
    };
    return { dir, listings };
  };
  /** A queue world over the fake host, a settable clock, a store `age` old and a bound. */
  const worldOver = (backend: string, bound: number) => {
    const host = fakeHost(backend);
    const clock = { now: START, age: 30 * SECOND };
    const tally = { calls: 0 };
    const queue = queueWorldForRepo(
      host.dir, host.dir, tally, undefined, storeAt(() => clock.now - clock.age), undefined, undefined, undefined,
      () => clock.now, () => bound,
    );
    return { ...host, clock, tally, queue };
  };

  for (const backend of ['github', 'bitbucket']) {
    it(`a ${backend} tick over a complete store 30 s old asks the host nothing and holds the stored and carried heads`, async () => {
      const w = worldOver(backend, MINUTE);
      try {
        await w.queue.mergedBranches();
        w.listings();
        w.tally.calls = 0;
        w.clock.now += MINUTE;
        expect(await w.queue.mergedBranches()).toEqual({
          merged: new Set(['feature/stored', 'feature/carried']),
          whole: true,
          kind: 'store',
          failed: false,
          path: 'store',
          storeComplete: true,
          requests: 0,
        });
        expect(w.listings()).toEqual([]);
        expect(w.tally.calls).toBe(0);
      } finally {
        rmSync(w.dir, { recursive: true, force: true });
      }
    });
  }

  it('the next tick over the same store 70 s old asks one delta', async () => {
    const w = worldOver('github', MINUTE);
    try {
      await w.queue.mergedBranches();
      w.clock.now += MINUTE;
      expect((await w.queue.mergedBranches()).kind).toBe('store');
      w.listings();
      w.clock.now += 40 * SECOND;
      w.clock.age = 70 * SECOND;
      const answer = await w.queue.mergedBranches();
      expect(answer.kind).toBe('delta');
      expect(answer.requests).toBe(1);
      expect(w.listings()).toEqual(['pr-list --state merged --limit 500 --since 2026-12-05T11:57:00Z']);
    } finally {
      rmSync(w.dir, { recursive: true, force: true });
    }
  });

  it('an aged tick over a fresh store asks the plain listing', async () => {
    const w = worldOver('github', MINUTE);
    try {
      expect((await w.queue.mergedBranches()).kind).toBe('aged');
      expect(w.listings()).toEqual(['pr-list --state merged --limit 500']);
      w.clock.now += 60 * MINUTE;
      expect((await w.queue.mergedBranches()).kind).toBe('aged');
      expect(w.listings()).toEqual(['pr-list --state merged --limit 500']);
    } finally {
      rmSync(w.dir, { recursive: true, force: true });
    }
  });

  it('a branch absent from the store reads not merged and the answer carries no pr none', async () => {
    const w = worldOver('github', MINUTE);
    try {
      await w.queue.mergedBranches();
      w.clock.now += MINUTE;
      const answer = await w.queue.mergedBranches();
      expect(answer.kind).toBe('store');
      expect(answer.merged.has('feature/open')).toBe(false);
      expect(answer.merged.has('feature/unknown')).toBe(false);
      expect(JSON.stringify({ ...answer, merged: [...answer.merged] })).not.toMatch(/none/);
    } finally {
      rmSync(w.dir, { recursive: true, force: true });
    }
  });

  it('a slowed PR pass: a store older than 60 s and younger than the stretched interval answers store', async () => {
    const stretched = prRefreshMsFor('bitbucket', { perHour: 900 });
    expect(stretched).toBeGreaterThan(MINUTE);
    const w = worldOver('bitbucket', stretched);
    try {
      await w.queue.mergedBranches();
      w.listings();
      w.clock.now += MINUTE;
      w.clock.age = stretched - 5 * SECOND;
      expect((await w.queue.mergedBranches()).kind).toBe('store');
      expect(w.listings()).toEqual([]);
    } finally {
      rmSync(w.dir, { recursive: true, force: true });
    }
  });
});

describe('the hourly temp sweep', () => {
  const HOUR = 60 * 60 * 1000;
  const sweepOver = (lastAt: number | null, result = answered('temp-summary: swept=1 removed=1')) => {
    const calls: number[] = [];
    return {
      calls,
      port: {
        lastAt: async () => lastAt,
        sweep: async () => { calls.push(1); return result; },
      },
    };
  };

  it('runs when no sweep has run', async () => {
    const s = sweepOver(null);
    const out: string[] = [];
    expect(await sweepTempIfDue(s.port, 10 * HOUR, (x) => out.push(x), () => {})).toBe(true);
    expect(s.calls).toHaveLength(1);
    expect(out.join('')).toMatch(/temp-summary: swept=1/);
  });

  it('runs at most once an hour', async () => {
    const now = 10 * HOUR;
    const recent = sweepOver(now - HOUR + 1);
    expect(await sweepTempIfDue(recent.port, now, () => {}, () => {})).toBe(false);
    expect(recent.calls).toHaveLength(0);
    const due = sweepOver(now - HOUR);
    expect(await sweepTempIfDue(due.port, now, () => {}, () => {})).toBe(true);
    expect(due.calls).toHaveLength(1);
  });

  it('reports a failed sweep on stderr and does not throw', async () => {
    const s = sweepOver(null, failed());
    const err: string[] = [];
    expect(await sweepTempIfDue(s.port, 0, () => {}, (x) => err.push(x))).toBe(true);
    expect(err.join('')).toMatch(/temp sweep did not run/);
  });
});

describe('notifierFor — the Notifier an empty Notify command answers unaskable', () => {
  it('answers unaskable for an empty value, same as a tracker nobody declared', async () => {
    expect(await notifierFor('').notify('x')).toEqual({ ok: false, why: 'unaskable' });
    expect(await notifierFor('   ').notify('x')).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('notifyEscalations — applies the tick\'s notify writes, once each', () => {
  const notifyTick = (worktree: string, rung: 'notified-1' | 'notified-2' | 'notified-3'): TickReport => ({
    startedAt: 0,
    costMs: 1,
    agents: 1,
    incomplete: '',
    handOver: null,
    decision: {
      outcome: 'decided',
      workflow: 'supervise',
      writes: [
        { kind: 'notify', worktree, askedAt: '2020-01-01T00:00:00.000Z', rung, message: 'hi' },
      ],
      detail: {
        agents: [],
        left: [],
        reaping: [],
        correcting: [],
        needingAPerson: [],
        deferred: [],
        unclaimed: [],
      },
    },
  });

  const dirs: string[] = [];
  const repo = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-notify-escalations-'));
    dirs.push(dir);
    return dir;
  };

  it('records sent on a successful send', async () => {
    const root = repo();
    const sent: string[] = [];
    const notifier: Notifier = { notify: async (m) => { sent.push(m); return { ok: true }; } };
    await notifyEscalations(notifyTick('/estate/a', 'notified-1'), root, async () => notifier, escalationMemory(), () => {}, () => {});
    expect(sent).toEqual(['hi']);
    const records = readEscalations(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ worktree: '/estate/a', rung: 'notified-1', status: 'sent' });
  });

  it('records unaskable without sending, when no Notify command is configured', async () => {
    const root = repo();
    const notifier: Notifier = { notify: async () => ({ ok: false, why: 'unaskable' }) };
    await notifyEscalations(notifyTick('/estate/a', 'notified-1'), root, async () => notifier, escalationMemory(), () => {}, () => {});
    expect(readEscalations(root)[0]).toMatchObject({ status: 'unaskable' });
  });

  it('records failed with the exit code on a broken command', async () => {
    const root = repo();
    const notifier: Notifier = { notify: async () => ({ ok: false, why: 'failed', code: 7 }) };
    await notifyEscalations(notifyTick('/estate/a', 'notified-1'), root, async () => notifier, escalationMemory(), () => {}, () => {});
    expect(readEscalations(root)[0]).toMatchObject({ status: 'failed 7' });
  });

  it('sends every notify write concurrently, so the slowest send bounds the pass', async () => {
    const root = repo();
    let inFlight = 0;
    let peak = 0;
    const notifier: Notifier = {
      notify: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 20));
        inFlight -= 1;
        return { ok: true };
      },
    };
    const report = notifyTick('/estate/a', 'notified-1');
    const writes = ['/estate/a', '/estate/b', '/estate/c'].map((worktree) => ({
      kind: 'notify' as const,
      worktree,
      askedAt: '2020-01-01T00:00:00.000Z',
      rung: 'notified-1' as const,
      message: worktree,
    }));
    await notifyEscalations(
      { ...report, decision: { ...report.decision, writes } },
      root,
      async () => notifier,
      escalationMemory(),
      () => {},
      () => {},
    );
    expect(peak).toBe(3);
    expect(readEscalations(root)).toHaveLength(3);
  });

  it('asks for the notifier only where the tick holds a notify write', async () => {
    const root = repo();
    let asked = 0;
    const report = notifyTick('/estate/a', 'notified-1');
    await notifyEscalations(
      { ...report, decision: { ...report.decision, writes: [] } },
      root,
      async () => {
        asked += 1;
        return { notify: async () => ({ ok: true }) };
      },
      escalationMemory(),
      () => {},
      () => {},
    );
    expect(asked).toBe(0);
  });

  it('holds a rung in memory and reports once where the record cannot be appended', async () => {
    const root = repo();
    // `.plot/state` IS A FILE, so `mkdirSync` and the append both throw.
    mkdirSync(join(root, '.plot'));
    writeFileSync(join(root, '.plot', 'state'), '');
    const memory = escalationMemory();
    const warned: string[] = [];
    const notifier: Notifier = { notify: async () => ({ ok: true }) };
    await notifyEscalations(notifyTick('/estate/a', 'notified-1'), root, async () => notifier, memory, () => {}, (s) => warned.push(s));
    await notifyEscalations(notifyTick('/estate/b', 'notified-1'), root, async () => notifier, memory, () => {}, (s) => warned.push(s));
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/could not append/);
    const world = escalationWorldForRepo(root, '/nonexistent', memory);
    expect([...(await world.recordedRungs('/estate/a', '2020-01-01T00:00:00.000Z'))]).toEqual(['notified-1']);
  });

  it('stops growing past ESCALATION_MEMORY_LIMIT across many ticks\' worth of escalations', async () => {
    const root = repo();
    const memory = escalationMemory();
    const notifier: Notifier = { notify: async () => ({ ok: true }) };
    const total = ESCALATION_MEMORY_LIMIT + 50;
    for (let i = 0; i < total; i += 1) {
      await notifyEscalations(notifyTick(`/estate/${i}`, 'notified-1'), root, async () => notifier, memory, () => {}, () => {});
    }
    // One rung per tick, `total` ticks — a memory with no bound would hold
    // every one of them. It holds the bound instead, and the most recent
    // rung is still present: the oldest was dropped, not a random one.
    expect(memory.records.length).toBe(ESCALATION_MEMORY_LIMIT);
    expect(memory.records.at(-1)).toMatchObject({ worktree: `/estate/${total - 1}` });
  });

  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
});

describe('startFreshAgents', () => {
  const desk = {
    path: '/estate/.worktrees/feature-x',
    branch: 'feature/x',
    isMain: false,
    prunable: false,
    registered: false,
    planNamed: true,
    plan: '2026-10-05-a-plan',
    dirtyCount: 0,
  };
  const report = (trees: readonly (typeof desk)[]) =>
    ({ incomplete: '', trees }) as unknown as Parameters<typeof startFreshAgents>[0];
  const spentDeskFile = (_worktree: string, name: string): string | null =>
    name === '.plot-worker.ending.json'
      ? JSON.stringify({ reason: 'corrections-spent', actor: 'agent', branch: 'feature/x', detail: '' })
      : null;

  const deps = (calls: string[], runLog = runLogFixture()) => ({
    deskFile: spentDeskFile,
    record: { rowsFor: async () => ({ ok: true as const, value: [] }) },
    heldFiles: async (): Promise<readonly string[] | null> => [],
    hasMarker: async () => false,
    asks: {
      endingAt: async () => '2026-10-05T11:00:00.000Z',
      record: { asked: async () => ({ ok: true as const, value: false }) },
      prMerged: async () => 'not-merged' as const,
      editHeld: async () => false,
      pathChangedAt: async () => 'no-time' as const,
    },
    budget: 2,
    ports: {
      record: { append: async () => ({ ok: true as const, value: undefined }) },
      asks: { append: async () => ({ ok: true as const, value: undefined }) },
      desk: { writeBlockedMarker: async () => ({ ok: true as const, value: undefined }) },
      runLog,
      now: () => new Date('2026-10-05T12:00:00.000Z'),
      start: async (input: { branch: string; beforeStart: () => Promise<boolean> }) => {
        calls.push(input.branch);
        return { kind: 'started' as const, pid: '9', previousPid: '', prompt: '', log: '' };
      },
    },
  });

  it('starts nothing and reads no desk where the tick named no candidate', async () => {
    const calls: string[] = [];
    const applied = await startFreshAgents(report([{ ...desk, registered: true }]), deps(calls), () => {}, () => {});
    expect(applied).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('starts a fresh session for a spent desk and reports it on the log', async () => {
    const calls: string[] = [];
    const out: string[] = [];
    const runLog = runLogFixture();
    const applied = await startFreshAgents(report([desk]), deps(calls, runLog), (s) => out.push(s), () => {});
    expect(calls).toEqual(['feature/x']);
    expect(applied.map((a) => a.outcome)).toEqual(['started']);
    expect(out.join('')).toContain('fresh-agent feature/x: started');
    expect(runLog.lines).toHaveLength(1);
    expect(runLog.lines[0]).toMatchObject({ branch: 'feature/x', step: 'fresh-agent', outcome: 'moved' });
  });

  it('reports a refusal on the error stream', async () => {
    const calls: string[] = [];
    const errors: string[] = [];
    const refusing = deps(calls);
    refusing.ports.start = async () =>
      ({ kind: 'refused', status: 409, reason: 'no-manifest', detail: 'no manifest names it' }) as never;
    await startFreshAgents(report([desk]), refusing, () => {}, (s) => errors.push(s));
    expect(errors.join('')).toContain('continue refused (no-manifest)');
  });

  it('reports a step that throws and does not rethrow', async () => {
    const errors: string[] = [];
    const broken = deps([]);
    broken.record = {
      rowsFor: async () => {
        throw new Error('the record exploded');
      },
    } as never;
    const applied = await startFreshAgents(report([desk]), broken, () => {}, (s) => errors.push(s));
    expect(applied).toEqual([]);
    expect(errors.join('')).toContain('the fresh-agent step failed: the record exploded');
  });

  it('treats a tick that carries no trees as having no candidates', async () => {
    const calls: string[] = [];
    const applied = await startFreshAgents(
      { incomplete: '' } as unknown as Parameters<typeof startFreshAgents>[0],
      deps(calls),
      () => {},
      () => {},
    );
    expect(applied).toEqual([]);
  });
});

describe('startNothingDoneReleases', () => {
  const desk = {
    path: '/estate/.worktrees/feature-x',
    branch: 'feature/x',
    isMain: false,
    prunable: false,
    registered: false,
    planNamed: true,
    plan: '2026-10-05-a-plan',
    dirtyCount: 0,
  };
  const report = (trees: readonly (typeof desk)[]) =>
    ({ incomplete: '', trees }) as unknown as Parameters<typeof startNothingDoneReleases>[0];
  const nothingDoneDeskFile = (_worktree: string, name: string): string | null =>
    name === '.plot-worker.ending.json'
      ? JSON.stringify({ reason: 'nothing-done', actor: 'agent', branch: 'feature/x', detail: '' })
      : null;

  const deps = (released: string[]) => ({
    deskFile: nothingDoneDeskFile,
    ports: {
      commitBeyondClaim: async (): Promise<'yes' | 'no' | 'unanswerable'> => 'no',
      prOpen: async (): Promise<boolean | 'unanswerable'> => false,
      priorFreshSessions: async (): Promise<number> => 0,
      release: async (branch: string) => {
        released.push(branch);
        return { released: true, detail: 'released' };
      },
    },
  });

  it('starts nothing and reads no desk where the tick named no candidate', async () => {
    const released: string[] = [];
    const applied = await startNothingDoneReleases(
      report([{ ...desk, registered: true }]),
      deps(released),
      () => {},
      () => {},
    );
    expect(applied).toEqual([]);
    expect(released).toEqual([]);
  });

  it('releases the claim for a clean nothing-done desk and reports it on the log', async () => {
    const released: string[] = [];
    const out: string[] = [];
    const applied = await startNothingDoneReleases(report([desk]), deps(released), (s) => out.push(s), () => {});
    expect(released).toEqual(['feature/x']);
    expect(applied.map((a) => a.outcome)).toEqual(['released']);
    expect(out.join('')).toContain('nothing-done feature/x: released');
  });

  it('leaves a desk with a commit beyond its claim alone', async () => {
    const released: string[] = [];
    const left = deps(released);
    left.ports.commitBeyondClaim = async () => 'yes';
    const applied = await startNothingDoneReleases(report([desk]), left, () => {}, () => {});
    expect(applied).toEqual([]);
    expect(released).toEqual([]);
  });

  it('leaves a desk with an open PR alone', async () => {
    const released: string[] = [];
    const left = deps(released);
    left.ports.prOpen = async () => true;
    const applied = await startNothingDoneReleases(report([desk]), left, () => {}, () => {});
    expect(applied).toEqual([]);
    expect(released).toEqual([]);
  });

  it('releases a claim-only desk on local evidence when the host could not say whether a PR is open', async () => {
    const released: string[] = [];
    const evidence: (true | undefined)[] = [];
    const unasked = deps(released);
    unasked.ports.prOpen = async () => 'unanswerable';
    const release = unasked.ports.release;
    unasked.ports.release = async (branch, localEvidence) => {
      evidence.push(localEvidence);
      return release(branch, localEvidence);
    };
    const applied = await startNothingDoneReleases(report([desk]), unasked, () => {}, () => {});
    expect(released).toEqual(['feature/x']);
    expect(evidence).toEqual([true]);
    expect(applied.map((a) => a.branch)).toEqual(['feature/x']);
  });

  it('leaves a desk with a commit beyond its claim alone when the host could not say whether a PR is open', async () => {
    const released: string[] = [];
    const left = deps(released);
    left.ports.prOpen = async () => 'unanswerable';
    left.ports.commitBeyondClaim = async () => 'yes';
    const applied = await startNothingDoneReleases(report([desk]), left, () => {}, () => {});
    expect(applied).toEqual([]);
    expect(released).toEqual([]);
  });

  it('releases the refused assignment of a take-up holding-work and never the desk\'s own branch (#1281)', async () => {
    const released: string[] = [];
    const takeUp = deps(released);
    takeUp.deskFile = (_worktree: string, name: string): string | null =>
      name === '.plot-worker.ending.json'
        ? JSON.stringify({ reason: 'holding-work', actor: 'agent', branch: 'feature/x', detail: '', refusedAssignment: 'infra/assigned' })
        : null;
    const applied = await startNothingDoneReleases(report([desk]), takeUp, () => {}, () => {});
    expect(released).toEqual(['infra/assigned']);
    expect(applied.map((a) => a.branch)).toEqual(['infra/assigned']);
  });

  it('releases nothing for a holding-work ending that refused no assignment', async () => {
    const released: string[] = [];
    const held = deps(released);
    held.deskFile = (_worktree: string, name: string): string | null =>
      name === '.plot-worker.ending.json'
        ? JSON.stringify({ reason: 'holding-work', actor: 'agent', branch: 'feature/x', detail: '' })
        : null;
    expect(await startNothingDoneReleases(report([desk]), held, () => {}, () => {})).toEqual([]);
    expect(released).toEqual([]);
  });

  it('reports a refusal on the error stream without retrying it', async () => {
    const errors: string[] = [];
    let calls = 0;
    const refusing = deps([]);
    refusing.ports.release = async () => {
      calls += 1;
      return { released: false, detail: 'a live worker still holds this desk' };
    };
    await startNothingDoneReleases(report([desk]), refusing, () => {}, (s) => errors.push(s));
    expect(errors.join('')).toContain('a live worker still holds this desk');
    expect(calls).toBe(1);
  });

  it('reports a step that throws and does not rethrow', async () => {
    const errors: string[] = [];
    const broken = deps([]);
    broken.ports.commitBeyondClaim = async () => {
      throw new Error('git exploded');
    };
    const applied = await startNothingDoneReleases(report([desk]), broken, () => {}, (s) => errors.push(s));
    expect(applied).toEqual([]);
    expect(errors.join('')).toContain('the nothing-done step failed: git exploded');
  });

  it('treats a tick that carries no trees as having no candidates', async () => {
    const released: string[] = [];
    const applied = await startNothingDoneReleases(
      { incomplete: '' } as unknown as Parameters<typeof startNothingDoneReleases>[0],
      deps(released),
      () => {},
      () => {},
    );
    expect(applied).toEqual([]);
  });
});

describe('queueWorldForRepo — the refused reading', () => {
  it('reads the record the worker loop writes, under the common git dir', async () => {
    // THE WRITER RESOLVES `--git-common-dir`; a reader at the checkout's own
    // `.plot/state/` never sees the line, and the slice is handed out again.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'plot-refused-reader-')));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      mkdirSync(join(dir, '.git', '.plot', 'state'), { recursive: true });
      writeFileSync(join(dir, '.git', '.plot', 'state', 'refused-slices.tsv'), 'bug/held\n');
      const queue = queueWorldForRepo(dir, dir, { calls: 0 });
      expect(await queue.refused('bug/held')).toBe(true);
      expect(await queue.refused('bug/free')).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks the refused-slice record it is given, by branch', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-refused-reader-'));
    try {
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, refusedSlicesFixture(['bug/held']));
      expect(await queue.refused('bug/held')).toBe(true);
      expect(await queue.refused('bug/free')).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('releases a due desk-reset refusal once and not a second time', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-refused-retry-'));
    try {
      const record = refusedSlicesFixture();
      await record.record('bug/held', { session: 's1', reason: 'the desk reset at take-up was refused: fatal: invalid reference: origin/main, claim: unknown' });
      let releases = 0;
      const counting = { ...record, release: async (branch: string) => ((releases += 1), record.release(branch)) };
      const marks = refusedRetriesFixture();
      const warned: string[] = [];
      // The fixture stamps 2026-01-01T00:00:00Z; 11 minutes later the retry is due.
      const now = () => Date.parse('2026-01-01T00:11:00.000Z');
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, counting, undefined, undefined, now, undefined, marks, (l) => warned.push(l));
      expect(await queue.refused('bug/held')).toBe(false);
      expect(releases).toBe(1);
      expect(marks.branches).toEqual(['bug/held']);
      expect(warned.join('')).toContain('released once for a retry');
      // THE SECOND REFUSAL of the same branch finds the mark and stays held.
      await record.record('bug/held', { session: 's2', reason: 'the desk reset at take-up was refused: fatal: invalid reference: origin/main, claim: unknown' });
      expect(await queue.refused('bug/held')).toBe(true);
      expect(await queue.refused('bug/held')).toBe(true);
      expect(releases).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the hold below the bound, and for a held-branch cause', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-refused-retry-'));
    try {
      const record = refusedSlicesFixture();
      await record.record('bug/early', { session: 's', reason: 'the desk reset at take-up was refused, claim: unknown' });
      await record.record('bug/worktree', { session: 's', reason: "the desk reset at take-up was refused: fatal: 'bug/worktree' is already used by worktree at '/d', claim: unknown" });
      const marks = refusedRetriesFixture();
      const early = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, record, undefined, undefined, () => Date.parse('2026-01-01T00:09:59.000Z'), undefined, marks);
      expect(await early.refused('bug/early')).toBe(true);
      const late = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, record, undefined, undefined, () => Date.parse('2026-01-02T00:00:00.000Z'), undefined, marks);
      expect(await late.refused('bug/worktree')).toBe(true);
      expect(marks.branches).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names unreadable retry marks and keeps the hold rather than reading them as spent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-refused-retry-'));
    try {
      const record = refusedSlicesFixture();
      await record.record('bug/held', { session: 's', reason: 'the desk reset at take-up was refused, claim: unknown' });
      const warned: string[] = [];
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, record, undefined, undefined, () => Date.parse('2026-01-02T00:00:00.000Z'), undefined, refusedRetriesFixture([], true), (l) => warned.push(l));
      expect(await queue.refused('bug/held')).toBe(true);
      expect(warned.join('')).toContain('retry marks (refused-retries.tsv) are unreadable');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // THE CALLER'S CACHE, NOT THE WORLD'S OWN. `defaultBranchRed` used to read
  // `Checks wait` with its own `readConfigAsync` call every time it was asked;
  // `run()`'s loop and its `defaultBranchWorld` each asked it independently,
  // two spawns of `plot-config.sh` for one value every tick. The fix shares
  // ONE thunk between both callers — this proves the world's half of that
  // contract: given a `checksWaitMs` thunk, `defaultBranchRed()` calls it
  // exactly once per ask, however many times the world itself is asked within
  // that one call. A mutant that re-reads instead of using the passed thunk's
  // settled value would call it more than once here and fail the assertion.
  it('reads `checksWaitMs` through the thunk it is given, once per ask', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-checks-wait-thunk-'));
    try {
      execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
      const reading = {
        // The literal `DefaultBranchReadingSchema.v` requires — see
        // `DEFAULT_BRANCH_VERSION` in `@plot-pm/domain/entities/default-branch`,
        // not re-exported from the package root.
        v: 1 as const,
        branch: 'main',
        headSha: 'r'.repeat(40),
        head: 'red' as const,
        settled: { sha: 'r'.repeat(40), state: 'red' as const },
        failingRuns: [],
        headSince: new Date().toISOString(),
        askedAt: new Date().toISOString(),
        at: new Date().toISOString(),
      };
      mkdirSync(join(dir, '.plot', 'state'), { recursive: true });
      writeFileSync(join(dir, '.plot', 'state', 'default-branch.json'), JSON.stringify(reading));
      let calls = 0;
      const checksWaitMs = async () => {
        calls += 1;
        return 3600_000;
      };
      const queue = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, undefined, undefined, checksWaitMs);
      expect(await queue.defaultBranchRed()).toBe(true);
      expect(calls).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('settleOnce — --once must not cut off a write still draining (#1539)', () => {
  it('ends through the given end function with the daemon run its code', async () => {
    // A pipe reporting backpressure: `write` returns `false` — `endEntry`
    // itself is what waits for a backed-up write to drain, and `settleOnce`
    // only needs to hand it the daemon's own code.
    const writers = writersFor(['--once'], '/unused', {
      stdout: { write: () => false },
      stderr: { write: () => false },
    });
    writers.out('whole output line\n');

    const ends: number[] = [];
    const end = (code: number): Promise<never> => {
      ends.push(code);
      return new Promise<never>(() => undefined);
    };

    await settleOnce(Promise.resolve(0), end, () => {});

    expect(ends).toEqual([0]);
  });

  it('still reports and ends with code 1 on a start failure, before the loop is reached', async () => {
    const ends: number[] = [];
    const end = (code: number): Promise<never> => {
      ends.push(code);
      return new Promise<never>(() => undefined);
    };
    const err: string[] = [];

    await settleOnce(Promise.reject(new Error('missing registry directory')), end, (s) => err.push(s));

    expect(ends).toEqual([1]);
    expect(err.join('')).toContain('plot-fleetd failed to start: missing registry directory');
  });
});

describe('unblockWorldForRepo and unblockPortsFor — the production wiring', () => {
  const dirs: string[] = [];
  // A SCRATCH `repoRoot` IS NOT A GIT REPOSITORY, so `answerRecordFile`'s own
  // `git rev-parse --git-common-dir` (`answer-record-file.ts:90`) finds no
  // record directory — the override env var is the same escape
  // `continuation.test.ts` uses for the same reason.
  const recordHome = mkdtempSync(join(tmpdir(), 'plot-unblock-wiring-record-'));
  beforeAll(() => {
    process.env[ANSWER_RECORD_HOME_ENV] = recordHome;
  });
  afterAll(() => {
    delete process.env[ANSWER_RECORD_HOME_ENV];
    dirs.push(recordHome);
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * A repository that is its own main checkout (`mainCheckout` returns
   * `repoRoot` with no git history needed) and a `scripts/` directory whose
   * `plot-config.sh` answers `Worker command` with `true` and everything
   * else with the caller's own fallback — the same minimal config fixture
   * `continueOnDesk accepts a fleetd caller` (`continuation.test.ts:147`)
   * uses inline, built here as real scripts because `unblockPortsFor` reads
   * config through `scriptsShell`, not through an injectable `readCfg`.
   */
  const fixture = (): { repoRoot: string; scriptsDir: string } => {
    const repoRoot = mkdtempSync(join(tmpdir(), 'plot-unblock-wiring-repo-'));
    const scriptsDir = mkdtempSync(join(tmpdir(), 'plot-unblock-wiring-scripts-'));
    dirs.push(repoRoot, scriptsDir);
    writeFileSync(
      join(scriptsDir, 'plot-config.sh'),
      '#!/usr/bin/env bash\nif [ "$2" = "Worker command" ]; then echo true; else echo "$3"; fi\n',
    );
    chmodSync(join(scriptsDir, 'plot-config.sh'), 0o755);
    return { repoRoot, scriptsDir };
  };

  /**
   * Waits until the detached worker wrapper started on `desk` has made its last
   * two writes: one line in `.plot-worker.monitor.worker.jsonl`, then the exit
   * code in `.plot-worker.exit`.
   *
   * @param desk the worktree the wrapper writes to.
   * @param boundMs how long to wait before failing.
   * @throws when the wrapper has not finished within `boundMs`, naming the desk and the bound.
   */
  const reporterFinished = async (desk: string, boundMs = 10_000): Promise<void> => {
    const findings = join(desk, '.plot-worker.monitor.worker.jsonl');
    const exit = join(desk, '.plot-worker.exit');
    const deadline = Date.now() + boundMs;
    const filled = (file: string): boolean => existsSync(file) && readFileSync(file, 'utf8').trim() !== '';
    const done = (): boolean => filled(findings) && filled(exit);
    while (!done()) {
      if (Date.now() >= deadline) throw new Error(`the wrapper on ${desk} did not finish within ${boundMs} ms`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };

  /**
   * Writes the files the default reader reads for an agent that has ended: a
   * recorded pid that no process holds and exit code 0.
   *
   * @param desk the worktree to write to.
   */
  const deadAgentOn = async (desk: string): Promise<void> => {
    const child = spawn(process.execPath, ['-e', '']);
    await new Promise((r) => child.on('exit', r));
    writeFileSync(join(desk, '.plot-worker.pid'), `${child.pid}\n`);
    writeFileSync(join(desk, '.plot-worker.exit'), '0\n');
  };

  /**
   * Asks the world's `deskDead` and `marker` through `unblockerDue` for a desk.
   *
   * @param desk the worktree, whose files name the agent.
   * @param scriptsDir the fixture's scripts directory.
   * @returns the decision.
   */
  const dueOn = async (desk: string, scriptsDir: string) => {
    const world = unblockWorldForRepo(desk, scriptsDir);
    return unblockerDue({
      marker: await world.marker(desk),
      deskDead: await world.deskDead(desk),
      liveFixer: false,
      recordedOutcomes: [],
      startedCount: 0,
      answerCap: 2,
    });
  };

  it('unblockWorldForRepo reads a blocked desk with a dead agent as waiting', async () => {
    const { repoRoot, scriptsDir } = fixture();
    writeFileSync(join(repoRoot, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
    await deadAgentOn(repoRoot);
    expect(await dueOn(repoRoot, scriptsDir)).toEqual({ start: true });
  });

  it('unblockWorldForRepo reads a blocked desk with a live agent as live', async () => {
    const { repoRoot, scriptsDir } = fixture();
    writeFileSync(join(repoRoot, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
    writeFileSync(join(repoRoot, '.plot-worker.pid'), `${process.pid}\n`);
    expect(await dueOn(repoRoot, scriptsDir)).toEqual({ start: false, why: 'not-waiting' });
  });

  it('unblockWorldForRepo reads a real marker and answerCap through real config', async () => {
    const { repoRoot, scriptsDir } = fixture();
    writeFileSync(join(repoRoot, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
    const world = unblockWorldForRepo(repoRoot, scriptsDir);
    const marker = await world.marker(repoRoot);
    expect(marker?.firstLine).toBe('PLOT-BLOCKED: which adapter?');
    expect(await world.answerCap()).toBe(2);
    expect(await world.startedCount(repoRoot)).toBe(0);
    expect(await world.liveFixer(repoRoot)).toBe(false);
  });

  it(
    'the production-built options builder returns a defined unblock, and a tick with an ' +
      'untagged marker on a waiting desk yields one unblock write, one run call and a started row',
    async () => {
      const { repoRoot, scriptsDir } = fixture();
      writeFileSync(join(repoRoot, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');

      // `continueOnDesk` refuses `no-manifest` unless some agent registry entry
      // names this worktree (`deskManifestFor`, `manifest-stamp.ts:248`) — a real
      // file under a real `manifestDir`, matching `deskWithMarker`'s fixture in
      // `continuation.test.ts:337`.
      const manifestDir = mkdtempSync(join(tmpdir(), 'plot-unblock-wiring-manifests-'));
      dirs.push(manifestDir);
      writeFileSync(join(manifestDir, 'sess.json'), JSON.stringify({ session: 'sess', branch: 'feature/waiting', worktree: repoRoot, pid: '424242' }));

      // The desk reads `waiting` through the default reader: a dead pid, exit 0 and a
      // marker, with no PR assumed.
      await deadAgentOn(repoRoot);
      const unblock = unblockWorldForRepo(repoRoot, scriptsDir);
      expect(unblock).toBeDefined();

      let runCalls = 0;
      const ports = unblockPortsFor({
        repoRoot,
        scriptsDir,
        // `workerStart`: the shipped start `pnpm build:board` builds, since the fixture's scripts directory holds no bundle.
        boardOpts: { repoRoot, scriptsDir, manifestDir, workerStart: join(import.meta.dirname, '../../../../skills/plot/scripts/board/plot-worker-start.mjs') } as unknown as { repoRoot: string; scriptsDir: string },
        // THE ROLE RUN ITSELF IS STUBBED: proving `unblockWorldForRepo`'s and
        // `unblockPortsFor`'s own wiring does not require a real `.claude/agents`
        // definition or a real `claude` binary on PATH — `unblockOutcome`'s
        // parser and `agentRunCommand`'s spawn are each tested on their own.
        trees: { fetch: async () => ({ ok: true, value: undefined }) },
        refs: { defaultBranch: async () => ({ ok: true, value: 'main' }), showFile: async () => ({ ok: false, why: 'failed' }) },
      });
      ports.run = async () => {
        runCalls += 1;
        return { ok: true, output: 'ANSWER\nuse the shell adapter' };
      };

      const report = await tick({
        registry: async () => [
          {
            session: 'a1b2c3',
            resumeId: 'a1b2c3',
            identity: 'manifest',
            branch: 'feature/waiting',
            worktree: repoRoot,
            command: 'plot-worker-loop.sh',
            startedAt: '2026-11-03T10:00:00Z',
            pid: '4242',
            previousPid: '',
            relaunches: 0,
            attempts: 0,
            state: 'none',
          } as AgentEntry,
        ],
        world: {
          workerAlive: async () => true,
          merge: async () => 'merged',
          dirtyPath: async () => '',
          blockedMarker: async () => '',
          changesets: async () => [],
          workspacePackages: async () => [],
          usesChangesets: async () => 'uses' as const,
          planLine: async () => ({ prs: [], deferred: false, deferredReason: '' }),
          madeProgress: async () => true,
          headroom: async () => 'clear',
          deskFile: () => null,
          transcriptFound: () => true,
        } as SupervisorWorld,
        unblock,
      });
      const writes = report.decision.writes.filter((w): w is UnblockWrite => w.kind === 'unblock');
      expect(writes).toHaveLength(1);
      expect(writes[0]!.worktree).toBe(repoRoot);

      const applied = await applyUnblockDecisions(writes, ports);
      expect(runCalls).toBe(1);
      expect(applied).toHaveLength(1);
      expect(applied[0]!.outcome, applied[0]?.detail).toBe('started');
      // THE STARTED WORKER'S REPORTER IS DETACHED AND OUTLIVES THIS CALL by
      // design; it appends to the desk after `true` exits, so it must finish
      // before `afterAll` removes the desk.
      await reporterFinished(repoRoot);
    },
  );
});

describe('unblockPortsFor — the role run the unblocker gets', () => {
  const dirs: string[] = [];
  const recordHome = mkdtempSync(join(tmpdir(), 'plot-unblock-run-record-'));
  dirs.push(recordHome);
  beforeAll(() => {
    process.env[ANSWER_RECORD_HOME_ENV] = recordHome;
  });
  afterAll(() => {
    delete process.env[ANSWER_RECORD_HOME_ENV];
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  // `.claude/agents/unblocker.md` FROM THIS CHECKOUT, so `roleAgentsJson` and
  // `roleCommand` read the real definition.
  const roleText = readFileSync(join(__dirname, '../../../../.claude/agents/unblocker.md'), 'utf8');
  const question3048 = readFileSync(join(__dirname, '../fixtures/unblocked-question-3048.txt'), 'utf8');

  const ranResult = (end: AgentRunEnd, finalText: string): PortResult<AgentRunResult> =>
    answered({
      sessionId: 's',
      end,
      usageByModel: {},
      costUsd: null,
      costUsdByModel: {},
      turns: 1,
      limitReadings: [],
      account: null,
      finalText,
    } as unknown as AgentRunResult);

  const setup = (
    end: AgentRunEnd,
    finalText: string,
    over: { fetchOk?: boolean; originText?: string; onRun?: (request: AgentRunRequest) => void } = {},
  ) => {
    const repoRoot = mkdtempSync(join(tmpdir(), 'plot-unblock-run-repo-'));
    const scriptsDir = mkdtempSync(join(tmpdir(), 'plot-unblock-run-scripts-'));
    dirs.push(repoRoot, scriptsDir);
    writeFileSync(join(repoRoot, 'PLOT-BLOCKED.md'), question3048);
    const seen: { fragment: string; request: AgentRunRequest | null } = { fragment: '', request: null };
    let starts = 0;
    const loads: string[] = [];
    const ports = unblockPortsFor({
      repoRoot,
      scriptsDir,
      boardOpts: { repoRoot, scriptsDir },
      trees: {
        fetch: async (_dir, branch) => {
          loads.push(`fetch ${String(branch)}`);
          return over.fetchOk === false ? { ok: false, why: 'failed' } : { ok: true, value: undefined };
        },
      },
      refs: {
        defaultBranch: async () => ({ ok: true, value: 'main' }),
        showFile: async (ref, file) => {
          loads.push(`read ${ref}:${file}`);
          return { ok: true, value: file.endsWith('.md') ? (over.originText ?? roleText) : '{"hooks":{}}' };
        },
      },
      agentSettingsFile: (main) => join(main, '.plot', 'agent-settings.json'),
      agentRun: (fragment) => {
        seen.fragment = fragment;
        return {
          run: async (request: AgentRunRequest) => {
            seen.request = request;
            over.onRun?.(request);
            return ranResult(end, finalText);
          },
        } as unknown as AgentRun;
      },
    });
    ports.start = async ({ beforeStart }) => {
      starts += 1;
      await beforeStart();
      return { kind: 'started', pid: '4242', previousPid: '', prompt: '', log: '' };
    };
    const write: UnblockWrite = {
      kind: 'unblock',
      worktree: repoRoot,
      branch: 'feature/the-scan-script-is-a-launcher',
      askedAt: '2026-11-03T09:21:39.000Z',
    };
    return { repoRoot, ports, seen, write, loads, starts: () => starts };
  };

  it('puts the marker`s whole question in the prompt and the `started` row, not the 120-character note (#3048)', async () => {
    const { repoRoot, ports, seen, write } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nclose the gaps here');
    const whole = question3048.trim();
    expect(whole.length).toBeGreaterThan(QUESTION_MAX);

    const applied = await applyUnblockDecisions([write], ports);

    expect(applied[0]!.outcome, applied[0]?.detail).toBe('started');
    expect(seen.request?.prompt).toBe(whole);
    const rows = await answerRecordFile({ cwd: repoRoot }).rowsForDesk(repoRoot);
    expect(rows.ok && rows.value.map((row) => [row.outcome, row.question])).toEqual([['started', whole]]);
  });

  it('starts from the origin text and its maxTurns, with the settings file the loader wrote', async () => {
    const originText = roleText.replace(/^maxTurns:.*$/m, 'maxTurns: 13').replace(/^(---\n[\s\S]*?\n---\n)[\s\S]*$/, '$1Origin body.\n');
    expect(originText).toContain('maxTurns: 13');
    const { repoRoot, ports, seen, write } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nyes', { originText });
    await applyUnblockDecisions([write], ports);
    expect(seen.fragment).toContain('--max-turns 13');
    expect(seen.fragment).toContain(join(repoRoot, '.plot', 'state', 'unblocker', 'settings.json'));
    const agents = JSON.parse(readFileSync(join(repoRoot, '.plot', 'state', 'unblocker', 'agents.json'), 'utf8'));
    expect(agents.unblocker.prompt).toBe('Origin body.');
  });

  it('records the transcript the run started in the desk`s gitdir, and no transcript that was there before', async () => {
    const home = mkdtempSync(join(tmpdir(), 'plot-unblock-run-home-'));
    dirs.push(home);
    process.env[TRANSCRIPT_HOME_ENV] = home;
    try {
      let transcripts = '';
      const { repoRoot, ports, write } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nyes', {
        onRun: () => writeFileSync(join(transcripts, 'sess-unblocker.jsonl'), '{}\n'),
      });
      mkdirSync(join(repoRoot, '.git'));
      transcripts = transcriptDirFor(repoRoot, home);
      mkdirSync(transcripts, { recursive: true });
      writeFileSync(join(transcripts, 'sess-asking.jsonl'), '{}\n');

      await applyUnblockDecisions([write], ports);

      expect(readFileSync(join(repoRoot, '.git', 'plot-role-sessions'), 'utf8')).toBe('sess-unblocker\n');
    } finally {
      delete process.env[TRANSCRIPT_HOME_ENV];
    }
  });

  it('fetches the default branch before it reads the role file', async () => {
    const { ports, write, loads } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nyes');
    await applyUnblockDecisions([write], ports);
    expect(loads[0]).toBe('fetch main');
    expect(loads[1]).toBe('read origin/main:.claude/agents/unblocker.md');
  });

  it('records `failed default-branch-unfetched`, runs nothing and writes no role file when the fetch fails', async () => {
    const { repoRoot, ports, seen, write, starts } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nyes', { fetchOk: false });
    const applied = await applyUnblockDecisions([write], ports);
    expect(applied).toEqual([{ branch: write.branch, outcome: 'failed', detail: 'default-branch-unfetched' }]);
    expect(seen.request).toBeNull();
    expect(starts()).toBe(0);
    expect(existsSync(join(repoRoot, '.plot', 'state', 'unblocker'))).toBe(false);
  });

  it('bounds the run in time and adds the agent settings as a second `--settings`', async () => {
    const { repoRoot, ports, seen, write } = setup({ answer: 'ran', handBack: null }, 'ANSWER\nyes');
    await applyUnblockDecisions([write], ports);
    expect(UNBLOCKER_BOUND_SECONDS).toBeGreaterThan(0);
    expect(seen.request?.boundSeconds).toBe(UNBLOCKER_BOUND_SECONDS);
    expect(seen.fragment).toContain(`--settings '${join(repoRoot, '.plot', 'agent-settings.json')}'`);
  });

  it('records `failed run ended bound` for a run that reached its bound, and never parses its output', async () => {
    const { repoRoot, ports, write, starts } = setup({ answer: 'bound' }, 'ANSWER\nhalf an answer');
    const applied = await applyUnblockDecisions([write], ports);
    expect(applied).toEqual([{ branch: write.branch, outcome: 'failed', detail: 'run ended bound' }]);
    expect(starts()).toBe(0);
    const rows = await answerRecordFile({ cwd: repoRoot }).rowsForDesk(repoRoot);
    expect(rows.ok && rows.value.map((row) => row.outcome)).toEqual(['failed run ended bound']);
  });
});

describe('unblockWorldForRepo — an unread answer record', () => {
  it('reads `null` outcomes and a `null` started count where the record does not read', async () => {
    const home = mkdtempSync(join(tmpdir(), 'plot-unblock-unread-'));
    const repoRoot = mkdtempSync(join(tmpdir(), 'plot-unblock-unread-repo-'));
    // A DIRECTORY WHERE THE FILE BELONGS: `readFile` fails with EISDIR, not ENOENT.
    mkdirSync(join(home, 'answers.tsv'));
    process.env[ANSWER_RECORD_HOME_ENV] = home;
    try {
      const world = unblockWorldForRepo(repoRoot, repoRoot);
      expect(await world.recordedOutcomes(repoRoot, '2026-11-03T09:21:39.000Z')).toBeNull();
      expect(await world.startedCount(repoRoot)).toBeNull();
    } finally {
      delete process.env[ANSWER_RECORD_HOME_ENV];
      rmSync(home, { recursive: true, force: true });
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it('answers `liveFixer` from the live-run reading it is given', async () => {
    const repoRoot = mkdtempSync(join(tmpdir(), 'plot-unblock-live-repo-'));
    try {
      expect(await unblockWorldForRepo(repoRoot, repoRoot, () => true).liveFixer(repoRoot)).toBe(true);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });
});

describe('a tick asks the dirt only of a tree nothing claims', () => {
  const lines = new Map([['feature/planned', { plan: '2026-11-15-a-plan' }]]);
  const counting = () => {
    const asked: string[] = [];
    return { asked, dirtOf: async (path: string) => (asked.push(path), 3) };
  };
  const tree = (path: string, branch: string, isMain = false) => ({ path, branch, isMain, prunable: false });

  it('skips the main checkout and a plan-named tree, and asks an unplanned one', async () => {
    const { asked, dirtOf } = counting();
    const main = await treeReadingOf(tree('/r', 'main', true), lines, dirtOf);
    const planned = await treeReadingOf(tree('/r/.worktrees/a', 'feature/planned'), lines, dirtOf);
    const loose = await treeReadingOf(tree('/r/.worktrees/b', 'feature/loose'), lines, dirtOf);
    const detached = await treeReadingOf(tree('/r/.worktrees/c', ''), lines, dirtOf);
    expect(asked).toEqual(['/r/.worktrees/b', '/r/.worktrees/c']);
    expect([main.dirtyCount, planned.dirtyCount, loose.dirtyCount, detached.dirtyCount]).toEqual([0, 0, 3, 3]);
    expect(planned).toMatchObject({ planNamed: true, plan: '2026-11-15-a-plan' });
    expect(loose).toMatchObject({ planNamed: false, plan: '' });
  });
});

describe('the queue reads a brief at the ref plot-dispatch.sh reads it at (#4143)', () => {
  const SCRIPTS = new URL('../../../../skills/plot/scripts', import.meta.url).pathname;
  const run = (cwd: string, ...args: string[]): void => {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
  };
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  /**
   * A bare origin and a clone of it. `onMain` books the brief on `main`,
   * `onState` on `plot/state`, `onSprint` on `sprint/s`; the clone fetches.
   */
  const estate = (where: { onMain?: boolean; onState?: boolean; onSprint?: boolean; stateRef?: boolean }): string => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'plot-brief-ref-')));
    roots.push(root);
    const bare = join(root, 'origin.git');
    const author = join(root, 'author');
    const local = join(root, 'local');
    run(root, 'init', '-q', '--bare', '-b', 'main', bare);
    run(root, 'clone', '-q', bare, author);
    run(author, 'config', 'user.email', 't@t');
    run(author, 'config', 'user.name', 't');
    const book = (branch: string, brief: boolean): void => {
      run(author, 'checkout', '-q', '-B', branch, 'main');
      if (brief) {
        mkdirSync(join(author, '.plot/briefs'), { recursive: true });
        writeFileSync(join(author, '.plot/briefs/alpha.md'), '# Brief\n');
        run(author, 'add', '.plot/briefs/alpha.md');
      }
      run(author, 'commit', '-q', '--allow-empty', '-m', `book on ${branch}`);
      run(author, 'push', '-q', 'origin', branch);
    };
    writeFileSync(join(author, 'f.txt'), 'x\n');
    run(author, 'add', 'f.txt');
    run(author, 'commit', '-q', '-m', 'init');
    run(author, 'push', '-q', 'origin', 'main');
    if (where.onState || where.stateRef) book('plot/state', where.onState === true);
    if (where.onSprint) book('sprint/s', true);
    if (where.onMain) book('main', true);
    run(root, 'clone', '-q', bare, local);
    run(local, 'fetch', '-q', 'origin');
    return local;
  };
  const worldOf = (local: string, stateBranch: string) =>
    queueWorldForRepo(local, SCRIPTS, { calls: 0 }, undefined, undefined, undefined, undefined, undefined, Date.now,
      () => 0, undefined, () => {}, async () => stateBranch);

  it('answers true where the state ref holds the brief and origin/main does not', async () => {
    const world = worldOf(estate({ onState: true }), 'plot/state');
    expect(await world.briefPresent('feature/alpha', '')).toBe(true);
    expect(await world.briefAt!('feature/alpha', '')).toBe('refs/remotes/origin/plot/state:.plot/briefs/alpha.md');
  });

  it('answers true where only origin/main holds the brief', async () => {
    const world = worldOf(estate({ onMain: true, stateRef: true }), 'plot/state');
    expect(await world.briefPresent('feature/alpha', '')).toBe(true);
  });

  it('answers false where neither holds it, and names origin/main as the ref read', async () => {
    const world = worldOf(estate({ stateRef: true }), 'plot/state');
    expect(await world.briefPresent('feature/alpha', '')).toBe(false);
    expect(await world.briefAt!('feature/alpha', '')).toBe('origin/main:.plot/briefs/alpha.md');
  });

  it('reads origin/main where no State branch is declared', async () => {
    const local = estate({ onState: true });
    expect(await worldOf(local, '').briefPresent('feature/alpha', '')).toBe(false);
    expect(await worldOf(estate({ onMain: true }), '').briefPresent('feature/alpha', '')).toBe(true);
  });

  it('reads origin/main where the declared state ref is absent from the clone', async () => {
    const world = worldOf(estate({ onMain: true }), 'plot/state');
    expect(await world.briefPresent('feature/alpha', '')).toBe(true);
    expect(await world.briefAt!('feature/alpha', '')).toBe('origin/main:.plot/briefs/alpha.md');
  });

  it('reads the sprint ref for a slice with a non-empty base', async () => {
    const world = worldOf(estate({ onSprint: true, onState: true }), 'plot/state');
    expect(await world.briefPresent('feature/alpha', 'sprint/s')).toBe(true);
    expect(await world.briefAt!('feature/alpha', 'sprint/s')).toBe('origin/sprint/s:.plot/briefs/alpha.md');
    const without = worldOf(estate({ onState: true }), 'plot/state');
    expect(await without.briefPresent('feature/alpha', 'sprint/s')).toBe(false);
  });
});
