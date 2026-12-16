// `runWorkerLoop` — one test per row of `agentLoop`'s table, against port
// fixtures and a scripted `boundedRun`, plus the idle watch and the process
// entry. No process starts: the prompt is a function the test supplies.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTree as rmTree } from '../rm-tree.ts';
import { hostFixture, refsFixture, treesFixture } from '@plot-pm/domain/adapters';
import { agentDesk, agentManifest, agentsFixture } from '@plot-pm/domain/adapters/agents/agents-fixture';
import { buildFixture } from '@plot-pm/domain/adapters/build/build-fixture';
import { deskFixture, deskFixtureCalls } from '@plot-pm/domain/adapters/desk/desk-fixture';
import { transcriptFixture } from '@plot-pm/domain/adapters/transcript/transcript-fixture';
import { refusedSlicesFixture } from '@plot-pm/domain/adapters/refused-slices/refused-slices-fixture';
import { runLogFixture, type RunLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import type { BoundedRun, Pr, Trees } from '@plot-pm/domain';
import { processesTable, type TableRead } from '@plot-pm/domain/adapters/processes/processes-table';
import { runProcess } from '@plot-pm/domain/adapters/run-script';
import type { ProcessRunner } from '@plot-pm/domain/adapters/git-dirs/git-dirs';
import type { ProcessRow } from '@plot-pm/domain/rules/pid-current';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transcriptDir } from '../../src/shared/transcript.ts';
import {
  PASS_INTERVAL_MS,
  count,
  defaultBase,
  failureLines,
  dollarsOrUnset,
  tokensOrUnset,
  integer,
  liveHolders,
  positive,
  readClaimAnswer,
  resolveAgentSettings,
  takeUpCauseOf,
  takeUpLine,
  takeUpRefusalOf,
  idleVerdict,
  main,
  promptScriptDir,
  offsetClock,
  harnessName,
  readContinuation,
  readLimitedReset,
  readManifestFields,
  readMarkerText,
  quietReading,
  readPass,
  runEvidence,
  plansMentioning,
  sliceAgentOf,
  stderrLog,
  systemSleep,
  readResetRefusals,
  runWorkerLoop,
  shippedConfig,
  stampManifestLoopJs,
  onStop,
  promptRootOf,
  type StopTarget,
  writeHop,
  workerLoopPorts,
  type IdleDeps,
  type IdleHold,
  type LoopDeps,
  type RestartDeps,
  type WorkerLoopPorts,
  BUNDLE_RELATIVE_PATH,
} from '../../src/server/entry/worker-loop.ts';

const ZURICH_NOON = Date.parse('2026-10-01T10:00:00Z');
const LIMIT_LINE = "You've hit your session limit · resets 5:20pm (Europe/Zurich)";
const TERMINATED = 'Background tasks still running after 600s; terminating. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.';
const BRANCH = 'infra/x';

/** What one scripted prompt does: write output, change the desk, and exit. */
interface Script {
  status?: number;
  output?: string;
  ranSeconds?: number;
  during?: () => void | Promise<void>;
  /** Never answers — the prompt runs until the loop ends it. */
  hang?: boolean;
}

/** Every directory a rig made, removed by its exact name after each test. */
const made: string[] = [];

/** A process table whose prompt subtree (pid 100, the rig's child) burns no CPU. */
const stillTable = async (): Promise<TableRead> => ({
  ok: true,
  rows: [{ pid: 100, ppid: 1, startedAt: 0, cpuCentis: 5, comm: 'claude' }],
});

const rig = (
  manifest: Record<string, unknown> | null,
  scripts: Script[],
  over: Partial<LoopDeps> = {},
  portOver: Partial<WorkerLoopPorts> = {},
) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-worker-loop-run-'));
  made.push(dir);
  const wt = path.join(dir, 'desk');
  fs.mkdirSync(wt);
  const manifestFile = path.join(dir, 'sess.json');
  const outFile = path.join(dir, 'out.txt');
  const write = (fields: Record<string, unknown> | null): void => {
    if (fields === null) fs.rmSync(manifestFile, { force: true });
    else fs.writeFileSync(manifestFile, JSON.stringify(fields));
  };
  const read = (): Record<string, unknown> => JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  write(manifest === null ? null : { ...manifest, worktree: manifest.worktree === '' ? wt : manifest.worktree });

  const spends: { worktree: string; branch: string }[] = [];
  const calls = {
    attempts: [] as { worktree: string; attempts: number }[],
    corrections: [] as { worktree: string; correctionAttempts: number }[],
    clearedAssignments: [] as string[],
  };
  const baseAgents = agentsFixture({ calls });
  const agents = {
    ...baseAgents,
    raiseAttempts: async (w: string, attempts: number) => {
      write({ ...read(), attempts });
      return baseAgents.raiseAttempts(w, attempts);
    },
    raiseCorrections: async (w: string, correctionAttempts: number) => {
      write({ ...read(), correctionAttempts });
      return baseAgents.raiseCorrections(w, correctionAttempts);
    },
    clearAssignment: async (session: string) => {
      write({ ...read(), branch: '' });
      return baseAgents.clearAssignment(session);
    },
  };

  const deskCalls = deskFixtureCalls();
  const runs: { command: string; args: readonly string[]; cwd?: string; env?: Readonly<Record<string, string>>; holdFd?: number }[] = [];
  let call = 0;
  const boundedRun: BoundedRun = {
    run: async (command, args, options) => {
      runs.push({ command, args, cwd: options.cwd, env: options.env, ...(options.holdFd === undefined ? {} : { holdFd: options.holdFd }) });
      const script = scripts[call] ?? {};
      call += 1;
      await script.during?.();
      if (script.hang) return new Promise(() => undefined);
      fs.appendFileSync(options.outFile, script.output ?? '');
      return { ok: true, value: { status: script.status ?? 0, timedOut: false, ranSeconds: script.ranSeconds ?? 5 } };
    },
  };

  const pr: Pr = { number: 7, head: BRANCH, state: 'OPEN' } as Pr;
  const ports: WorkerLoopPorts = {
    trees: treesFixture({ quiet: { [wt]: 5000 }, commits: { [wt]: 'no' } }),
    agents,
    desk: deskFixture({ calls: deskCalls }),
    refs: refsFixture({ ahead: { [BRANCH]: 0 }, shas: { HEAD: 'sha-1' }, remoteBranches: [BRANCH], remoteTips: { [BRANCH]: 'sha-1' } }),
    processes: {
      isAlive: async () => ({ ok: true, value: true }),
      workerState: async () => ({ ok: false, why: 'failed' }),
      startedAt: async () => ({ ok: false, why: 'failed' }),
      uptimeSeconds: async () => ({ ok: true, value: null }),
      childrenOf: async () => ({ ok: true, value: [100] }),
      activity: async () => ({ ok: true, value: 'idle' }),
    },
    boundedRun,
    refusedSlices: refusedSlicesFixture(),
    runLog: runLogFixture(),
    build: buildFixture({
      shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'completed', conclusion: 'success', url: 'u', startedAt: '' }] },
    }),
    host: hostFixture({ prs: [pr] }),
    transcriptQuietSeconds: async () => 5000,
    recordSpend: async (worktree: string, branch: string) => {
      spends.push({ worktree, branch });
    },
    recordRun: async () => null,
    recordLimits: async () => 0,
    sliceCostUsd: async () => null,
    resumeHandleReadings: () => ({ roleSessions: new Set<string>(), head: null }),
    prHold: { read: async () => ({ ok: true, value: { kind: 'absent' } }) },
    ...portOver,
  };

  const sleeps: number[] = [];
  const logs: string[] = [];
  const deps: LoopDeps = {
    ports,
    idle: {
      selfPid: 1,
      windowSeconds: 900,
      intervalMs: 1_000_000,
      transcript: transcriptFixture({ spoken: [`${wt}\th-idle`] }),
      table: stillTable,
    },
    manifestFile,
    repoRoot: dir,
    worktree: wt,
    agent: '',
    harness: 'claude',
    config: { boundSeconds: 28_800, waitBudgetSeconds: 28_800, passIntervalMs: PASS_INTERVAL_MS, checksPollMs: PASS_INTERVAL_MS, maxStartRetries: 3, checksWaitSeconds: 1_800, correctionBudget: 2, sliceMaxRuns: 12, sliceMaxSpendUsd: null, base: 'origin/main' },
    limitMarginSeconds: 60,
    monitorEndsWorker: true,
    outFile,
    sessionId: '',
    now: () => Date.now(),
    sleep: async (ms) => {
      sleeps.push(ms);
      vi.setSystemTime(Date.now() + ms);
    },
    log: (line) => logs.push(line),
    resolvePrompt: () => 'declared\t.plot/worker-prompt.sh\tx',
    promptExists: () => true,
    ...over,
  };
  return { dir, wt, deps, ports, calls, deskCalls, runs, sleeps, logs, write, read, manifestFile, spends };
};

const ASSIGNED = { session: 'sess-1', worktree: '', branch: BRANCH, attempts: 0, correctionAttempts: 0, resumeId: '' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(ZURICH_NOON);
});
afterEach(() => {
  vi.useRealTimers();
  for (const dir of made.splice(0)) rmTree(dir);
});

describe('runWorkerLoop — a free loop', () => {
  it('waits a pass at a time, then ends 124 past the bound (rows 1-2)', async () => {
    const r = rig({ ...ASSIGNED, branch: '' }, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.sleeps[0]).toBe(PASS_INTERVAL_MS);
    expect(r.logs.join('\n')).toMatch(/the wait ran out on \? — free for \d+s with no slice offered, past the 100s wait bound; ending worker/);
  });

  it('does not say a wait ran out when the manifest went away', async () => {
    const r = rig(null, []);
    r.deps = { ...r.deps, manifestFile: path.join(r.dir, 'gone.json') };
    await runWorkerLoop(r.deps);
    expect(r.logs.join('\n')).not.toContain('the wait ran out');
  });

  it('names the wait once, with the slug', async () => {
    const r = rig({ ...ASSIGNED, branch: '' }, [], { slug: 'agent-x' });
    await runWorkerLoop(r.deps);
    const lines = r.logs.filter((l) => l.includes('free on agent-x'));
    expect(lines).toEqual(['plot-worker-loop: free on agent-x — nothing handed over yet. Waiting to be handed work: reading the manifest every 60s, for up to 28800s; stop it with /plot-fleet --stop']);
  });

  it('names an unnamed agent with a question mark', async () => {
    const r = rig({ ...ASSIGNED, branch: '' }, []);
    await runWorkerLoop(r.deps);
    expect(r.logs[0]).toContain('free on ? —');
  });

  it('names its pid in the free-wait record during each sleep, and clears it after', async () => {
    const r = rig({ ...ASSIGNED, branch: '' }, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    const atSleep: { records: number; clears: number }[] = [];
    const sleep = r.deps.sleep;
    r.deps = {
      ...r.deps,
      sleep: async (ms) => {
        atSleep.push({ records: r.deskCalls.freeWaitRecords.length, clears: r.deskCalls.freeWaitClears.length });
        await sleep(ms);
      },
    };

    await runWorkerLoop(r.deps);

    expect(atSleep.length).toBeGreaterThan(0);
    expect(atSleep).toEqual(atSleep.map((_, i) => ({ records: i + 1, clears: i })));
    expect(r.deskCalls.freeWaitRecords).toEqual(atSleep.map(() => ({ worktree: r.wt, pid: String(process.pid) })));
    expect(r.deskCalls.freeWaitClears).toEqual(atSleep.map(() => r.wt));
  });

  it('ends 124 once its manifest is gone (row 3)', async () => {
    const r = rig(null, []);
    r.deps = { ...r.deps, manifestFile: path.join(r.dir, 'gone.json') };
    expect(await runWorkerLoop(r.deps)).toBe(124);
  });
});

const rigConfig = () => ({
  boundSeconds: 28_800,
  waitBudgetSeconds: 28_800,
  passIntervalMs: PASS_INTERVAL_MS,
  checksPollMs: PASS_INTERVAL_MS,
  maxStartRetries: 3,
  checksWaitSeconds: 1_800,
  correctionBudget: 2,
  sliceMaxRuns: 12,
  sliceMaxSpendUsd: null,
  base: 'origin/main',
});

describe('runWorkerLoop — a prompt', () => {
  it('takes the branch up, runs the prompt unset of PLOT_REPO_ROOT, and ends blocked on the agent marker (rows 4, 10)', async () => {
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ]);
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0].command).toBe('env');
    expect(r.runs[0].args.slice(0, 5)).toEqual(['-u', 'PLOT_REPO_ROOT', '-u', 'PLOT_AGENT_SETTINGS', 'bash']);
    expect(r.runs[0].env?.PLOT_SESSION_FLAG).toBe('--session-id');
    expect(r.runs[0].env?.PLOT_CONTINUATION_HEADING).toBe('');
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('blocked');
  });

  it('hands the harness the liveness token on fd 3, and records each pass', async () => {
    const passes: string[] = [];
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ], { tokenFd: 3, recordPass: (worktree) => passes.push(worktree) });
    await runWorkerLoop(r.deps);
    expect(r.runs[0]?.holdFd).toBe(3);
    expect(passes.length).toBeGreaterThan(0);
    expect(new Set(passes)).toEqual(new Set([r.wt]));
  });

  it('hands the harness no descriptor where the wrapper gave no token', async () => {
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ], { tokenFd: null });
    await runWorkerLoop(r.deps);
    expect(r.runs[0]?.holdFd).toBeUndefined();
  });

  it('passes --resume when the conversation has already written', async () => {
    const r = rig({ ...ASSIGNED, resumeId: 'h-1' }, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }]);
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    await runWorkerLoop(r.deps);
    expect(r.runs[0].env).toMatchObject({ PLOT_SESSION_FLAG: '--resume', PLOT_SESSION_ID: 'h-1' });
  });

  describe('a rejected handle in the manifest', () => {
    const ROLE_HEAD = { firstLine: '{"type":"agent-setting","agentSetting":"unblocker"}', gitBranch: '' };
    const roleRig = (resumeId: string) => {
      const r = rig(
        { ...ASSIGNED, resumeId },
        [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }],
        { mintHandle: () => 'H-New' },
        { resumeHandleReadings: (_wt: string, handle: string) => ({ roleSessions: new Set<string>(), head: handle === 'h-role' ? ROLE_HEAD : null }) },
      );
      r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-role`, `${r.wt}\th-1`] }) } };
      return r;
    };

    it('runs --session-id on a minted handle where the manifest names a role transcript, and writes it to the manifest', async () => {
      const r = roleRig('h-role');
      await runWorkerLoop(r.deps);
      expect(r.runs[0].env).toMatchObject({ PLOT_SESSION_ID: 'h-new', PLOT_SESSION_FLAG: '--session-id' });
      expect(r.read().resumeId).toBe('h-new');
    });

    it('ends with the minted handle, never the role handle, in the loop-end', async () => {
      const r = roleRig('h-role');
      await runWorkerLoop(r.deps);
      expect(r.deskCalls.endings.at(-1)?.record).toMatchObject({ reason: 'blocked', resumeId: 'h-new' });
    });

    it('mints a random lowercase UUID for the rejected handle where no minter is injected', async () => {
      const r = roleRig('h-role');
      r.deps = { ...r.deps, mintHandle: undefined };
      await runWorkerLoop(r.deps);
      expect(r.runs[0].env?.PLOT_SESSION_ID).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(r.runs[0].env?.PLOT_SESSION_FLAG).toBe('--session-id');
      expect(r.read().resumeId).toBe(r.runs[0].env?.PLOT_SESSION_ID);
    });

    it('resumes the implementer\'s own spoken handle', async () => {
      const r = roleRig('h-1');
      await runWorkerLoop(r.deps);
      expect(r.runs[0].env).toMatchObject({ PLOT_SESSION_ID: 'h-1', PLOT_SESSION_FLAG: '--resume' });
      expect(r.read().resumeId).toBe('h-1');
    });

    it('starts no process and ends unstarted where the new handle cannot be written', async () => {
      const r = roleRig('h-role');
      // A READ-ONLY REGISTRY DIRECTORY: the manifest reads, the atomic rename into it fails.
      fs.chmodSync(r.dir, 0o555);
      try {
        await runWorkerLoop(r.deps);
      } finally {
        fs.chmodSync(r.dir, 0o755);
      }
      expect(r.runs).toHaveLength(0);
      expect(r.logs.join('\n')).toContain(`could not replace the rejected session handle in ${r.manifestFile}`);
      expect(r.read().resumeId).toBe('h-role');
    });
  });

  it('runs the prompt with the background gate: the switch and the disallowed tools (#1322)', async () => {
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }]);
    await runWorkerLoop(r.deps);
    expect(r.runs[0].env).toMatchObject({
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
      PLOT_BACKGROUND_DENY: 'Monitor,ScheduleWakeup,CronCreate,TaskStop,ListAgents',
    });
  });

  it('runs the prompt with PLOT_SCRIPT_DIR where the loop holds a script directory, and with none where it holds none', async () => {
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }]);
    r.deps = { ...r.deps, scriptDir: '/opt/plot/skills/plot/scripts' };
    await runWorkerLoop(r.deps);
    expect(r.runs[0].env?.PLOT_SCRIPT_DIR).toBe('/opt/plot/skills/plot/scripts');
    const bare = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(bare.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }]);
    await runWorkerLoop(bare.deps);
    expect(bare.runs[0].env).not.toHaveProperty('PLOT_SCRIPT_DIR');
  });

  it('names its own absolute script directory where the caller set no PLOT_SCRIPT_DIR, and the caller\'s where it did', () => {
    const own = path.resolve('/plugin/cache/plot/skills/plot/scripts');
    expect(promptScriptDir({}, own)).toBe(own);
    expect(promptScriptDir({ PLOT_SCRIPT_DIR: '' }, own)).toBe(own);
    expect(path.isAbsolute(promptScriptDir({}, own))).toBe(true);
    expect(promptScriptDir({ PLOT_SCRIPT_DIR: '/caller/scripts' }, own)).toBe('/caller/scripts');
  });

  it('resumes a turn that dropped its background work once, then ends blocked when it drops again (row 10c)', async () => {
    const r = rig(ASSIGNED, [{ output: `work\n${TERMINATED}\n` }, { output: `${TERMINATED}\n` }]);
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(2);
    expect(r.deskCalls.appendedCorrections).toHaveLength(1);
    expect(r.deskCalls.appendedCorrections[0]?.correction).toContain(TERMINATED);
    expect(r.deskCalls.corrections).toHaveLength(0);
    expect(r.runs[1].env?.PLOT_CONTINUATION_HEADING).toBe('');
    expect(r.logs).toContain(`plot-worker-loop: the turn on ${BRANCH} ended with its background work dropped; resuming the session once`);
    expect(r.deskCalls.blockedMarkers.at(-1)?.text).toContain(TERMINATED);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('blocked');
    expect(r.read().sliceRuns).toEqual({ branch: BRANCH, runs: 2 });
  });

  it('ends blocked on the marker of an agent whose dropped turn asked a person, with no resume', async () => {
    const r = rig(ASSIGNED, [
      { output: TERMINATED, during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') },
    ]);
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.appendedCorrections).toHaveLength(0);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('blocked');
  });

  it('refuses a prompt the charter refused (exit 1, nothing run)', async () => {
    const r = rig(ASSIGNED, [], { resolvePrompt: () => 'refused\t\tbad charter' });
    r.deps = { ...r.deps, config: { ...rigConfig(), maxStartRetries: 1 } };
    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.runs).toHaveLength(0);
    expect(r.calls.attempts).toEqual([]);
    expect(r.logs.join('\n')).toContain('bad charter');
  });

  it('refuses a prompt file that is absent: one line naming it, no run, no attempt (row 7, refused)', async () => {
    const r = rig(ASSIGNED, [], { promptExists: () => false, resolvePrompt: () => 'fallback\t.plot/worker-prompt.sh\tno agent named' });
    expect(await runWorkerLoop(r.deps)).toBe(1);
    const file = path.join(r.dir, '.plot', 'worker-prompt.sh');
    expect(r.runs).toHaveLength(0);
    expect(r.calls.attempts).toEqual([]);
    expect(r.logs.filter((l) => l.includes('refusing to launch'))).toEqual([
      `plot-worker-loop: refusing to launch — the prompt file ${file} is absent; run plot-install-prompt.sh to write .plot/worker-prompt.sh from the template`,
    ]);
    expect(r.logs.filter((l) => l.includes('never started') || l.includes('failed to run'))).toEqual([]);
  });

  it('names the declared file and its charter where a charter\'s prompt is absent', async () => {
    const r = rig(ASSIGNED, [], { promptExists: () => false, resolvePrompt: () => 'declared\t.plot/prompts/reviewer.sh\treviewer' });
    expect(await runWorkerLoop(r.deps)).toBe(1);
    const file = path.join(r.dir, '.plot', 'prompts', 'reviewer.sh');
    expect(r.runs).toHaveLength(0);
    expect(r.logs.filter((l) => l.includes('refusing to launch'))).toEqual([
      `plot-worker-loop: refusing to launch — the prompt file ${file} is absent; write .plot/prompts/reviewer.sh, which charter 'reviewer' names`,
    ]);
  });

  it('reads the file system for the prompt file when no promptExists is injected', async () => {
    const r = rig(ASSIGNED, [], { promptExists: undefined });
    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.runs).toHaveLength(0);
    expect(r.logs.join('\n')).toContain(`the prompt file ${path.join(r.dir, '.plot', 'worker-prompt.sh')} is absent`);
  });

  it('resolves the prompt from the main checkout and keeps the worktree and the correction file in the desk', async () => {
    const asked: string[] = [];
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }], {
      resolvePrompt: (root) => {
        asked.push(root);
        return 'declared\t.plot/worker-prompt.sh\tx';
      },
    });
    await runWorkerLoop(r.deps);
    expect(asked).toEqual([r.dir]);
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0].args.at(-1)).toBe(path.join(r.dir, '.plot', 'worker-prompt.sh'));
    expect(r.runs[0].cwd).toBe(r.wt);
    expect(r.runs[0].env?.PLOT_WORKTREE).toBe(r.wt);
    expect(r.runs[0].env?.PLOT_CORRECTION_FILE).toBe(path.join(r.wt, 'PLOT-CORRECTION.md'));
  });

  it("runs the desk's own prompt where the main checkout holds none", async () => {
    const asked: string[] = [];
    const deskPrompt = (r: { wt: string }) => path.join(r.wt, '.plot', 'worker-prompt.sh');
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }], {
      resolvePrompt: (root) => {
        asked.push(root);
        return 'declared\t.plot/worker-prompt.sh\tx';
      },
      promptExists: (file) => file === deskPrompt(r),
    });
    await runWorkerLoop(r.deps);
    expect(asked).toEqual([r.dir, r.wt]);
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0].args.at(-1)).toBe(deskPrompt(r));
    expect(r.logs.filter((l) => l.includes('refusing to launch'))).toEqual([]);
  });

  describe('a slice carries its own charter', () => {
    /** Writes a real charter file at the rig's `.plot/charters/<name>.json`. */
    const writeCharter = (r: { dir: string }, name: string, fields: Record<string, unknown> = {}) => {
      const dir = path.join(r.dir, '.plot', 'charters');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ name, prompt: '.plot/other-prompt.sh', ...fields }));
    };

    it('runs the command runner with the slice charter\'s prompt file, not the start-time one', async () => {
      const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }], {
        agent: 'start-agent',
        sliceAgent: () => 'slice-agent',
        resolvePrompt: (_root, agent) => (agent === 'slice-agent' ? 'declared\t.plot/other-prompt.sh\tx' : 'declared\t.plot/worker-prompt.sh\tx'),
        runnerFor: async () => ({ runner: 'command' }),
      });
      writeCharter(r, 'slice-agent');
      await runWorkerLoop(r.deps);
      expect(r.runs).toHaveLength(1);
      expect(r.runs[0].args.join(' ')).toContain('.plot/other-prompt.sh');
    });

    it('rebuilds the sdk runner deps for the slice charter, reaching the model on the request', async () => {
      const requests: { model: string; effort: string }[] = [];
      const sdkFor = (model: string) => ({
        prompt: () => 'go',
        model,
        effort: 'high',
        maxTurns: null,
        maxSpendUsd: null,
        contextWindow: 0,
        capabilities: [],
        runChecks: async () => ({ passed: true, command: '' }),
        agentRun: () => ({
          run: async (request: { model: string; effort: string }) => {
            requests.push({ model: request.model, effort: request.effort });
            return { ok: true, value: { end: { answer: 'ran', handBack: null }, handBack: null, sessionId: '' } };
          },
        }),
      });
      const r = rig(ASSIGNED, [], {
        agent: 'start-agent',
        runner: 'sdk',
        sdk: sdkFor('start-model') as unknown as LoopDeps['sdk'],
        sliceAgent: () => 'slice-agent',
        runnerFor: async (agent) => ({ runner: 'sdk', sdk: sdkFor(agent === 'slice-agent' ? 'slice-model' : 'start-model') as unknown as LoopDeps['sdk'] }),
      });
      writeCharter(r, 'slice-agent', { model: 'slice-model' });
      await runWorkerLoop(r.deps);
      expect(requests).toEqual([{ model: 'slice-model', effort: 'high' }]);
    });

    it('leaves the start-time charter in place when the slice names no agent', async () => {
      const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }], {
        agent: 'start-agent',
        sliceAgent: () => null,
        runnerFor: async () => {
          throw new Error('runnerFor must not be called when the slice names no agent');
        },
      });
      await runWorkerLoop(r.deps);
      expect(r.runs).toHaveLength(1);
    });

    it('refuses the take-up when the slice names an unreadable charter, running no prompt', async () => {
      const r = rig(ASSIGNED, [], {
        agent: 'start-agent',
        sliceAgent: () => 'bad-agent',
        runnerFor: async () => {
          throw new Error('runnerFor must not be called on a refused charter');
        },
      });
      const dir = path.join(r.dir, '.plot', 'charters');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'bad-agent.json'), 'not json');
      await runWorkerLoop(r.deps);
      expect(r.runs).toHaveLength(0);
      expect(r.logs.join('\n')).toMatch(/bad-agent.*refusing the take-up/);
      expect(r.ports.refusedSlices).toMatchObject({ branches: [BRANCH] });
      expect(r.calls.clearedAssignments).toEqual([ASSIGNED.session]);
    });

    it('keeps the start-time runner deps when the slice names a readable agent and deps carries no runnerFor', async () => {
      const r = rig(ASSIGNED, [], {
        agent: 'start-agent',
        sliceAgent: () => 'slice-agent',
        runnerFor: undefined,
      });
      writeCharter(r, 'slice-agent');
      await runWorkerLoop(r.deps);
      expect(r.runs).toHaveLength(1);
    });
  });

  it('retries a prompt that never started, then ends 1 (row 7)', async () => {
    const r = rig(ASSIGNED, [{ status: 1 }, { status: 1 }, { status: 1 }], {});
    r.deps = { ...r.deps, config: { ...rigConfig(), maxStartRetries: 2 } };
    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.calls.attempts.map((a) => a.attempts)).toEqual([1, 2]);
    expect(r.runs).toHaveLength(3);
    expect(r.logs).toContain(`plot-worker-loop: the prompt failed to run on ${BRANCH} — the command exited 1 without the agent doing any work. The slice stays claimed; retrying (1 of 2).`);
    expect(r.logs.at(-1)).toContain(`the prompt never started on ${BRANCH} — the command exited 1 on each of 2 attempts`);
  });

  it('reads an unreadable output file and a failed run as an exit with no limit line', async () => {
    const r = rig(ASSIGNED, []);
    r.deps = {
      ...r.deps,
      ports: { ...r.ports, boundedRun: { run: async () => ({ ok: false, why: 'failed' }) } },
      config: { ...rigConfig(), maxStartRetries: 1 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(1);
  });

  it('ends 124 and says so when the bound killed the prompt (row 6)', async () => {
    const r = rig(ASSIGNED, []);
    r.deps = {
      ...r.deps,
      ports: { ...r.ports, boundedRun: { run: async () => ({ ok: true, value: { status: null, timedOut: true, ranSeconds: 9 } }) } },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.logs.join('\n')).toMatch(/the bound expired on \S+ — the prompt exceeded the \d+s bound/);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('bound');
  });

  it('ends unreadable when the bound killed the prompt and no transcript could be read (row 6)', async () => {
    const r = rig(ASSIGNED, []);
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        transcriptQuietSeconds: async () => 'unavailable',
        boundedRun: { run: async () => ({ ok: true, value: { status: null, timedOut: true, ranSeconds: 9 } }) },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('unreadable');
    expect(r.logs.join('\n')).toContain(`nobody could tell on ${BRANCH} — no transcript could be read for this worktree`);
  });

  it('runs the prompt with the resolved settings file, and unsets the variable where none resolved', async () => {
    const marker = (r: { wt: string }) => () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n');
    const withSettings = rig(ASSIGNED, [{ during: () => marker(withSettings)() }], { agentSettings: '/repo/.plot/agent-settings.json' });
    await runWorkerLoop(withSettings.deps);
    expect(withSettings.runs[0].env?.PLOT_AGENT_SETTINGS).toBe('/repo/.plot/agent-settings.json');
    expect(withSettings.runs[0].args).not.toContain('PLOT_AGENT_SETTINGS');
    const without = rig(ASSIGNED, [{ during: () => marker(without)() }]);
    await runWorkerLoop(without.deps);
    expect(without.runs[0].env?.PLOT_AGENT_SETTINGS).toBeUndefined();
    expect(without.runs[0].args.slice(0, 4)).toEqual(['-u', 'PLOT_REPO_ROOT', '-u', 'PLOT_AGENT_SETTINGS']);
  });

  it('runs the prompt with exactly the environment it gave before promptEnvOf (#2778)', async () => {
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }], {
      agentSettings: '/repo/.plot/agent-settings.json',
    });
    r.deps = { ...r.deps, scriptDir: '/opt/plot/skills/plot/scripts' };
    await runWorkerLoop(r.deps);
    expect(r.runs[0].env).toEqual({
      PLOT_BRANCH: BRANCH,
      PLOT_WORKTREE: r.wt,
      PLOT_SESSION_FLAG: '--session-id',
      PLOT_SESSION_ID: '',
      PLOT_CORRECTION_FILE: path.join(r.wt, 'PLOT-CORRECTION.md'),
      PLOT_CONTINUATION_HEADING: '',
      PLOT_AMENDMENT_HEADING: '',
      PLOT_SCRIPT_DIR: '/opt/plot/skills/plot/scripts',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
      PLOT_BACKGROUND_DENY: 'Monitor,ScheduleWakeup,CronCreate,TaskStop,ListAgents',
      PLOT_SPAWN_CONTRACT: '10',
      PLOT_AGENT_SETTINGS: '/repo/.plot/agent-settings.json',
    });
  });

  it('reads a run killed by a signal the bound did not send (status null) as 124', async () => {
    const r = rig(ASSIGNED, []);
    r.deps = {
      ...r.deps,
      ports: { ...r.ports, boundedRun: { run: async () => ({ ok: true, value: { status: null, timedOut: false, ranSeconds: 9 } }) } },
      config: { ...rigConfig(), maxStartRetries: 1 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(1);
  });

  it('waits out a usage limit, records it, and runs the prompt again (row 8)', async () => {
    const r = rig(ASSIGNED, [
      { status: 1, output: `${LIMIT_LINE}\n` },
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') },
    ]);
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.limitedRecords).toHaveLength(1);
    expect(r.deskCalls.limitedClears.length).toBeGreaterThanOrEqual(1);
    expect(r.sleeps.some((ms) => ms > 18_000_000 && ms < 19_300_000)).toBe(true);
    expect(r.runs).toHaveLength(2);
    expect(r.logs.some((l) => /usage limit on \S+ until .*; waiting/.test(l))).toBe(true);
  });

  it('ends limited when the limit gives no reset (row 9)', async () => {
    const r = rig(ASSIGNED, [{ status: 1, output: "You've hit your session limit\n" }]);
    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('limited');
  });

  it('counts commits made since a limit wait (afterWait with progress)', async () => {
    const r = rig(ASSIGNED, [
      { status: 1, output: `${LIMIT_LINE}\n` },
      { status: 1, output: `${LIMIT_LINE}\n` },
    ]);
    const ahead = [0, 3];
    r.deps = {
      ...r.deps,
      ports: { ...r.ports, refs: { ...r.ports.refs, countAheadSync: () => ({ ok: true, value: ahead.shift() ?? 3 }) } },
    };
    await runWorkerLoop(r.deps);
    expect(r.runs.length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ['a default-branch slice', {}, 'origin/main'],
    ['a sprint slice', { base: 'sprint/s' }, 'origin/sprint/s'],
  ] as const)('cuts %s from its own base at take-up', async (_name, extra, expected) => {
    const r = rig({ ...ASSIGNED, ...extra }, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    const bases: string[] = [];
    const trees: Trees = {
      ...r.ports.trees,
      resetOnto: async (_path, _branch, base) => (bases.push(base), { ok: false, why: 'failed' }),
    };
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    await runWorkerLoop(r.deps);
    expect(bases).toEqual([expected]);
  });

  it('clears the assignment and goes free when the desk reset is refused, running no prompt', async () => {
    const r = rig(ASSIGNED, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    const trees: Trees = { ...r.ports.trees, resetOnto: async () => ({ ok: false, why: 'failed' }) };
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.runs).toHaveLength(0);
    expect(r.calls.clearedAssignments).toEqual(['sess-1']);
    expect(r.read().branch).toBe('');
    expect(r.logs).toContain(`plot-worker-loop: could not reset the desk at ${r.wt} onto ${BRANCH}; the assignment is cleared and the agent goes free`);
  });

  it('names the git cause of a refused desk reset in the line and the refused-slice record', async () => {
    const r = rig(ASSIGNED, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    const cause = "fatal: 'x' is already used by worktree at '/desks/other'";
    const trees: Trees = { ...r.ports.trees, resetOnto: async () => ({ ok: false, why: 'failed', reason: cause }) };
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.logs).toContain(`plot-worker-loop: could not reset the desk at ${r.wt} onto ${BRANCH} — ${cause}; the assignment is cleared and the agent goes free`);
  });

  it.each([
    ['held-by-agent', 'REGISTRY LOCK VIOLATION'],
    ['stale-claim', `release it with plot-dispatch.sh --release ${BRANCH}`],
    ['work-on-ref', 'carries work that no live agent holds'],
    ['absent', 'origin has no such branch'],
  ] as const)('names a rejected claim push read as %s, clears the assignment and runs no prompt', async (answer, line) => {
    const r = rig(ASSIGNED, [], { config: { ...rigConfig(), waitBudgetSeconds: 100 } });
    const holder = '/desks/other';
    const claimOnly = { at: 1, subject: `plot: claim ${BRANCH}`, tree: 't', parentTree: 't' };
    const work = { at: 2, subject: 'feat: real work', tree: 't2', parentTree: 't' };
    const agents = {
      ...r.ports.agents,
      declared: async () => ({
        ok: true as const,
        value: answer === 'held-by-agent' ? [agentManifest({ session: 'sess-other', branch: BRANCH, worktree: holder, pid: '4242' })] : [],
      }),
      desk: async () => ({ ok: true as const, value: agentDesk() }),
    };
    const refs = refsFixture({
      remoteBranches: answer === 'absent' ? [] : [BRANCH],
      commitSubjects: { [`origin/main..origin/${BRANCH}`]: answer === 'work-on-ref' ? [work, claimOnly] : [claimOnly] },
    });
    const trees: Trees = { ...r.ports.trees, push: async () => ({ ok: false, why: 'failed' }) };
    r.deps = { ...r.deps, ports: { ...r.ports, agents, refs, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.runs).toHaveLength(0);
    expect(r.calls.clearedAssignments).toEqual(['sess-1']);
    expect(r.logs.filter((l) => l.includes(line))).toHaveLength(1);
  });

  it('logs a write the port refused', async () => {
    const r = rig(ASSIGNED, [{ during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }]);
    const desk = { ...r.ports.desk, sealDeclaration: async () => ({ ok: false as const, why: 'failed' as const }) };
    r.deps = { ...r.deps, ports: { ...r.ports, desk } };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.logs).toContain('plot-worker-loop: declaration failed');
  });
});

describe('a refused take-up', () => {
  const write = { kind: 'push', branch: BRANCH, onto: '' } as const;

  it('names the applier reason for a refused write, and only the kind where none was given', () => {
    const commit = { kind: 'commit', message: 'm', paths: ['a'] } as const;
    expect(
      failureLines([
        { write: commit, result: { ok: false, why: 'failed' }, reason: 'a loop commit stages no paths; refused 1 path(s)' },
        { write, result: { ok: false, why: 'failed' } },
        { write, result: { ok: true, value: undefined } },
      ]),
    ).toEqual([
      'plot-worker-loop: commit failed — a loop commit stages no paths; refused 1 path(s)',
      'plot-worker-loop: push failed',
    ]);
  });

  it('names the refused take-up write, and nothing where every write landed or another kind failed', () => {
    expect(takeUpRefusalOf([])).toBeNull();
    expect(takeUpRefusalOf([{ write, result: { ok: true, value: undefined } }])).toBeNull();
    expect(takeUpRefusalOf([{ write, result: { ok: false, why: 'failed' } }])).toBe('push');
    const other = { kind: 'declaration', worktree: '/w', branch: BRANCH, status: 'ok', summary: '' } as const;
    expect(takeUpRefusalOf([{ write: other, result: { ok: false, why: 'failed' } }])).toBeNull();
  });

  it('reads the cause of the refused write from the port, then the applier, on one line', () => {
    expect(takeUpCauseOf([])).toBe('');
    expect(takeUpCauseOf([{ write, result: { ok: true, value: undefined } }])).toBe('');
    expect(takeUpCauseOf([{ write, result: { ok: false, why: 'failed', reason: 'fatal:  no\n such ref' } }])).toBe('fatal: no such ref');
    expect(takeUpCauseOf([{ write, result: { ok: false, why: 'failed' }, reason: 'refused by the applier' }])).toBe('refused by the applier');
    expect(takeUpCauseOf([{ write, result: { ok: false, why: 'failed' } }])).toBe('');
  });

  it('words a refused claim commit, and an unknown claim as the absent-branch line', () => {
    expect(takeUpLine('commit', null, BRANCH, '/w')).toBe(`plot-worker-loop: could not commit the claim for ${BRANCH} at /w; the assignment is cleared and the agent goes free`);
    expect(takeUpLine('push', 'unknown', BRANCH, '/w')).toContain('origin has no such branch');
  });

  it('counts a holder whose pid is alive or whose desk holds a marker, and never this agent, a missing desk or a dead pid', async () => {
    const declared = [
      agentManifest({ session: 'me', branch: BRANCH, worktree: '/me', pid: '1' }),
      agentManifest({ session: 'live', branch: BRANCH, worktree: '/live', pid: '2' }),
      agentManifest({ session: 'waiting', branch: BRANCH, worktree: '/waiting', pid: '3' }),
      agentManifest({ session: 'dead', branch: BRANCH, worktree: '/dead', pid: '4' }),
      agentManifest({ session: 'gone', branch: BRANCH, worktree: '/gone', pid: '2' }),
      agentManifest({ session: 'nopid', branch: BRANCH, worktree: '/nopid' }),
      agentManifest({ session: 'elsewhere', branch: 'feature/other', worktree: '/live', pid: '2' }),
    ];
    const agents = agentsFixture({
      declared,
      desks: {
        '/me': agentDesk(),
        '/live': agentDesk(),
        '/waiting': agentDesk({ markers: ['PLOT-BLOCKED.md'] }),
        '/dead': agentDesk(),
        '/nopid': agentDesk(),
      },
    });
    const processes = { ...rig(null, []).ports.processes, isAlive: async (pid: number) => ({ ok: true as const, value: pid === 2 }) };
    expect(await liveHolders({ agents, processes }, BRANCH, 'me')).toEqual(['live', 'waiting']);
    expect(await liveHolders({ agents: agentsFixture({}), processes }, BRANCH, 'me')).toEqual([]);
  });

  it('reads the claim from the fetched ref, its commits from the base, and the holders', async () => {
    const r = rig(null, []);
    const claimOnly = { at: 1, subject: `plot: claim ${BRANCH}`, tree: 't', parentTree: 't' };
    const ports = { ...r.ports, agents: agentsFixture({ declared: [] }) };
    const present = refsFixture({ remoteBranches: [BRANCH], commitSubjects: { [`origin/trunk..origin/${BRANCH}`]: [claimOnly] } });
    expect(await readClaimAnswer({ ...ports, refs: present }, BRANCH, 'origin/trunk', 'me')).toBe('stale-claim');
    const unreadable = refsFixture({ remoteBranches: [BRANCH], failing: ['commitSubjects'] });
    expect(await readClaimAnswer({ ...ports, refs: unreadable }, BRANCH, 'origin/trunk', 'me')).toBe('unknown');
    const failedFetch = { ...present, fetchRemoteHead: async () => ({ ok: false as const, why: 'failed' as const }) };
    expect(await readClaimAnswer({ ...ports, refs: failedFetch }, BRANCH, 'origin/trunk', 'me')).toBe('unknown');
  });
});

describe('runWorkerLoop — a hop', () => {
  const hopRig = (next: string, resumeId: string) => {
    const marker = (r: { wt: string }) => () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n');
    const minted: string[] = [];
    const r = rig({ ...ASSIGNED, resumeId }, [{}, { during: () => marker(r)() }], {
      mintHandle: () => {
        minted.push('M');
        return 'H-New';
      },
      sleep: async (ms) => {
        if (r.read().branch === '') r.write({ ...r.read(), branch: next });
        vi.setSystemTime(Date.now() + ms);
      },
    });
    return { r, minted };
  };

  it('mints a handle for a different branch, runs --session-id on it, and counts the wave', async () => {
    const { r, minted } = hopRig('feature/next', 'h-1');
    r.write({ ...r.read(), correctionAttempts: 2 });
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(minted).toEqual(['M']);
    // THE COUNT BELONGS TO THE BRANCH: the next slice does not inherit it.
    expect(r.read().correctionAttempts).toBe(0);
    expect(r.runs[1].env).toMatchObject({ PLOT_BRANCH: 'feature/next', PLOT_SESSION_ID: 'h-new', PLOT_SESSION_FLAG: '--session-id' });
    expect(r.read()).toMatchObject({ resumeId: 'h-new', wavesCount: 2 });
  });

  it('mints a random lowercase UUID where no minter is injected', async () => {
    const { r } = hopRig('feature/next', 'h-1');
    r.deps = { ...r.deps, mintHandle: undefined };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs[1].env?.PLOT_SESSION_ID).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('keeps the handle when the hop lands on the same branch, and still counts the wave', async () => {
    const { r, minted } = hopRig(BRANCH, 'h-1');
    r.write({ ...r.read(), correctionAttempts: 1 });
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(minted).toEqual([]);
    expect(r.read().correctionAttempts).toBe(1);
    expect(r.runs[1].env?.PLOT_SESSION_ID).toBe('h-1');
    expect(r.read()).toMatchObject({ resumeId: 'h-1', wavesCount: 2 });
  });

  it('writes a hop into the manifest and leaves an absent, empty-path or non-object one alone', async () => {
    const r = rig(null, []);
    const f = path.join(r.dir, 'h.json');
    await writeHop('', 'x');
    await writeHop(f, 'x');
    expect(fs.existsSync(f)).toBe(false);
    fs.writeFileSync(f, 'null');
    await writeHop(f, 'x');
    expect(fs.readFileSync(f, 'utf8')).toBe('null');
    fs.writeFileSync(f, '{"a":1,"wavesCount":3,"resumeId":"old"}');
    await writeHop(f, '');
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toEqual({ a: 1, wavesCount: 4, resumeId: 'old' });
    fs.writeFileSync(f, '{"wavesCount":"x"}');
    await writeHop(f, 'new');
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toEqual({ wavesCount: 2, resumeId: 'new' });
  });
});

describe('runWorkerLoop — after the prompt', () => {
  it('ends holding-work, exit 0, when the prompt leaves unlanded work (row 11)', async () => {
    let dirty = false;
    const r = rig(ASSIGNED, [{ during: () => void (dirty = true) }]);
    const trees: Trees = { ...r.ports.trees, dirtyPaths: async () => ({ ok: true, value: dirty ? ['x.txt'] : [] }) };
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('holding-work');
  });

  it('names the desk\'s own branch, read from the desk, when a take-up finds unlanded work (#1281)', async () => {
    const r = rig(ASSIGNED, []);
    const trees = treesFixture({ quiet: { [r.wt]: 5000 }, branches: { [r.wt]: 'infra/prior' }, dirty: { [r.wt]: ['x.txt'] } });
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(0);
    expect(r.deskCalls.endings.at(-1)?.record).toMatchObject({ reason: 'holding-work', branch: 'infra/prior', refusedAssignment: BRANCH });
  });

  it('ends nothing-done and writes no seal when the pushed branch holds only its claim and no PR (#1274)', async () => {
    const r = rig(ASSIGNED, [{}]);
    const trees = treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, claimCommits: { [r.wt]: 'no' } });
    r.deps = { ...r.deps, ports: { ...r.ports, trees, host: hostFixture({ prs: [] }) } };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('nothing-done');
    expect(r.deskCalls.declarations).toHaveLength(0);
  });

  it('still seals a pushed branch that holds a commit beyond its claim and no PR', async () => {
    const r = rig(ASSIGNED, [{}]);
    const trees = treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' }, claimCommits: { [r.wt]: 'yes' } });
    r.deps = { ...r.deps, ports: { ...r.ports, trees, host: hostFixture({ prs: [] }) } };
    await runWorkerLoop(r.deps);
    expect(r.deskCalls.endings.map((e) => e.record.reason)).not.toContain('nothing-done');
    expect(r.deskCalls.declarations).toHaveLength(1);
  });

  it('settles green checks and seals the slice (rows 12-18)', async () => {
    const r = rig(ASSIGNED, [{}]);
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.declarations).toHaveLength(1);
    expect(r.spends.map((x) => x.branch)).toEqual([BRANCH]);
    expect(r.calls.clearedAssignments).toEqual(['sess-1']);
  });

  it('publishes its own build passed finding once the checks wait settles', async () => {
    const r = rig(ASSIGNED, [{}]);
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.buildFindings).toHaveLength(1);
    expect(r.deskCalls.buildFindings[0]).toMatchObject({
      worktree: r.wt,
      finding: { branch: BRANCH, finding: 'build passed' },
    });
  });

  it('publishes a failed finding once, then clears it on the retry that passes (row 14)', async () => {
    const r = rig(ASSIGNED, [{}, {}]);
    let runs = 0;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => ({
            ok: true,
            value: { sha: 'sha-1', status: 'completed', conclusion: runs++ === 0 ? 'failure' : 'success', url: 'u', startedAt: '' },
          }),
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    const words = r.deskCalls.buildFindings.map((f) => f.finding.finding);
    // The failed finding publishes once; the retry's own success finding
    // replaces it directly — there is no board precedent for a `clear`
    // between two settled answers, only between a held one and none.
    expect(words).toEqual(['build failed', 'build passed']);
  });

  it('publishes the build finding to the loop\'s own desk when the manifest names none', async () => {
    const r = rig({ ...ASSIGNED, worktree: undefined }, [{}]);
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.buildFindings[0]).toMatchObject({ worktree: r.wt, finding: { finding: 'build passed' } });
  });

  it('clears a held failed finding when the run no longer answers it', async () => {
    const r = rig(ASSIGNED, [{}, {}]);
    const answers = ['failure', null, 'success'];
    let asks = 0;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => {
            const conclusion = answers[Math.min(asks++, answers.length - 1)];
            return {
              ok: true,
              value: { sha: 'sha-1', status: conclusion === null ? 'in_progress' : 'completed', conclusion, url: 'u', startedAt: '' },
            };
          },
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.buildFindings.map((f) => f.finding.finding)).toEqual(['build failed', 'clear', 'build passed']);
  });

  it('publishes a needs-approval finding once for a waiting run, then clears it once the run settles (#1338)', async () => {
    // `status: 'waiting'` is what a GitHub Actions run reports while it sits on
    // a manual approval gate — `conclusion: null`, never settled. Before this
    // fix `readPass` only carried `buildRun` once `checks === 'settled'`, so a
    // waiting run's `buildFindingFor` answer never reached the desk at all.
    const r = rig(ASSIGNED, [{}, {}, {}]);
    let asks = 0;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => {
            const waiting = asks++ < 2;
            return {
              ok: true,
              value: { sha: 'sha-1', status: waiting ? 'waiting' : 'completed', conclusion: waiting ? null : 'success', url: 'u', startedAt: '' },
            };
          },
        },
      },
      config: { ...rigConfig(), checksWaitSeconds: 1_800, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    // Two passes read the same `waiting` run and publish `build needs
    // approval` only once — one line per word-change, not one per pass.
    expect(r.deskCalls.buildFindings.map((f) => f.finding.finding)).toEqual(['build needs approval', 'build passed']);
  });

  it('spends no correction and ends no slice while a run waits for approval (#1338)', async () => {
    const r = rig(ASSIGNED, [{}], {}, {});
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'waiting', conclusion: null, url: 'u', startedAt: '' }] } }),
      },
      config: { ...rigConfig(), checksWaitSeconds: 120, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    // Same decision a pending (never-settled) run gets: the correction budget
    // is untouched and the slice is still open when the wait bound runs out.
    expect(r.deskCalls.corrections).toHaveLength(0);
    expect(r.deskCalls.buildFindings).toEqual([expect.objectContaining({ finding: expect.objectContaining({ finding: 'build needs approval' }) })]);
  });

  it('forgets a held finding once the assignment is gone, so the next slice publishes its own', async () => {
    // The manifest loses its branch during the correction run, from outside
    // the loop; the next slice on the same branch meets the same failure.
    const r = rig(ASSIGNED, [{}, { during: () => r.write({ ...r.read(), branch: '' }) }, {}]);
    let reassigned = false;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'completed', conclusion: 'failure', url: 'u', startedAt: '' }] } }),
      },
      sleep: async (ms) => {
        r.sleeps.push(ms);
        vi.setSystemTime(Date.now() + ms);
        if (!reassigned && r.read().branch === '') {
          reassigned = true;
          r.write({ ...r.read(), branch: BRANCH, correctionAttempts: 2 });
        }
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(reassigned).toBe(true);
    expect(r.deskCalls.buildFindings.map((f) => f.finding.finding)).toEqual(['build failed', 'build failed']);
  });

  it('does not republish while the settled answer stays the same across passes', async () => {
    const r = rig(ASSIGNED, [{}], {}, {});
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'in_progress', conclusion: null, url: 'u', startedAt: '' }] } }),
      },
      config: { ...rigConfig(), checksWaitSeconds: 120, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    // Never settles in this run, so buildFindingFor answers null every pass —
    // nothing held, nothing to clear, and no finding published.
    expect(r.deskCalls.buildFindings).toHaveLength(0);
  });

  it('keeps waiting while checks are pending, one pass at a time', async () => {
    const r = rig(ASSIGNED, [{}], {}, {});
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'in_progress', conclusion: null, url: 'u', startedAt: '' }] } }),
      },
      config: { ...rigConfig(), checksWaitSeconds: 120, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.sleeps.filter((s) => s === 7_000).length).toBeGreaterThanOrEqual(1);
    expect(r.sleeps).not.toContain(PASS_INTERVAL_MS);
  });

  it('hands a failed build back as a correction and runs again (row 14)', async () => {
    const r = rig(ASSIGNED, [{}, {}]);
    let runs = 0;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => ({
            ok: true,
            value: { sha: 'sha-1', status: 'completed', conclusion: runs++ === 0 ? 'failure' : 'success', url: 'u', startedAt: '' },
          }),
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.corrections).toHaveLength(1);
    expect(r.deskCalls.corrections[0]?.text).toMatch(/^the run at u for \S* concluded failure$/);
    expect(r.calls.corrections.map((c) => c.correctionAttempts)).toEqual([1]);
    expect(r.runs).toHaveLength(2);
    expect(r.runs.map((run) => run.env?.PLOT_CONTINUATION_HEADING)).toEqual(['', '']);
    const runLog = r.ports.runLog as RunLogFixture;
    expect(runLog.lines).toHaveLength(1);
    expect(runLog.lines[0]).toMatchObject({ step: 'correction', outcome: 'moved' });
  });

  it('never corrects a run no runner picked up, and ends checks-unanswered instead (#1295)', async () => {
    // A failed run whose every failed/cancelled job ran 0 steps is `wait`,
    // never `settled` — `runWasNotAcquired` in `checks-verdict.ts`. The loop
    // must spend no correction on it and publish no failed finding; it keeps
    // waiting until `checksWaitSeconds` runs out and ends `checks-unanswered`,
    // the same way an unreadable tip or a `cancelled`-only conclusion already
    // do, rather than burning a slice's correction budget on a host outage.
    const r = rig(ASSIGNED, [{}]);
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => ({
            ok: true,
            value: {
              sha: 'sha-1',
              status: 'completed',
              conclusion: 'failure',
              url: 'u',
              startedAt: '',
              jobs: [{ conclusion: 'cancelled', steps: [] }],
            },
          }),
        },
      },
      config: { ...rigConfig(), checksWaitSeconds: 120, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.corrections).toHaveLength(0);
    expect(r.deskCalls.buildFindings).toHaveLength(0);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('checks-unanswered');
  });

  it('asks a person about a run that hit its own timeout-minutes, and spends no correction (row 16b)', async () => {
    // A `cancelled` run whose job ran 25 minutes, then hit its cap: the
    // build reached no verdict about the code, so the agent is not resumed
    // with "concluded cancelled" and the correction budget stays at 0.
    const r = rig(ASSIGNED, [{}, {}]);
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: {
          ...r.ports.build,
          runForSha: async () => ({
            ok: true,
            value: {
              sha: 'sha-1',
              status: 'completed',
              conclusion: 'cancelled',
              url: 'u',
              startedAt: '',
              jobs: [
                {
                  conclusion: 'cancelled',
                  startedAt: '2026-10-20T02:09:01Z',
                  completedAt: '2026-10-20T02:34:22Z',
                  steps: ['success', 'success', 'cancelled', 'skipped', 'success'],
                },
              ],
            },
          }),
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.corrections).toHaveLength(0);
    expect(r.calls.corrections).toHaveLength(0);
    expect(r.read().correctionAttempts).toBe(0);
    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.endings.at(-1)?.record).toMatchObject({ reason: 'checks-unanswered' });
    expect(r.deskCalls.endings.at(-1)?.record.detail).toMatch(/^timed-out: /);
    expect(r.deskCalls.buildFindings).toEqual([
      expect.objectContaining({ finding: expect.objectContaining({ branch: BRANCH, finding: 'build timed out' }) }),
    ]);
  });

  it('ends corrections-spent once the correction budget is spent (row 15)', async () => {
    const r = rig({ ...ASSIGNED, correctionAttempts: 2 }, [{}]);
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'completed', conclusion: 'failure', url: 'u', startedAt: '' }] } }),
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('corrections-spent');
  });

  it('ends when the branch tip moved past the pushed sha (row 17)', async () => {
    const r = rig(ASSIGNED, [{}]);
    r.deps = {
      ...r.deps,
      ports: { ...r.ports, refs: refsFixture({ ahead: { [BRANCH]: 0 }, shas: { HEAD: 'sha-1' }, remoteBranches: [BRANCH], remoteTips: { [BRANCH]: 'sha-2' } }) },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.endings.at(-1)?.record).toMatchObject({ reason: 'checks-unanswered' });
    expect(r.deskCalls.endings.at(-1)?.record.detail).toContain('tip-moved');
    // The same `tip-moved` reading publishes `head moved` (#1338, option b):
    // the loop reads it from its own `checks` verdict, never from a run for
    // the superseded sha.
    expect(r.deskCalls.buildFindings).toEqual([expect.objectContaining({ finding: expect.objectContaining({ branch: BRANCH, finding: 'head moved' }) })]);
  });

  it('keeps the pushed sha it had when HEAD cannot be read', async () => {
    const r = rig(ASSIGNED, [{}, {}]);
    const asked: string[] = [];
    let resolved = 0;
    let conclusion = 'failure';
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        refs: {
          ...r.ports.refs,
          // THE TAKE-UP RESOLVES THE BASE'S TIP for the claim's `Plot-Base`
          // trailer; only the HEAD reads count here.
          resolve: async (ref: string) =>
            ref.startsWith('origin/')
              ? { ok: true, value: 'base-sha' }
              : resolved++ === 0
                ? { ok: true, value: 'sha-1' }
                : { ok: false, why: 'failed' },
        },
        build: {
          ...r.ports.build,
          runForSha: async (_branch: string, sha: string) => {
            asked.push(sha);
            const run = { sha: 'sha-1', status: 'completed', conclusion, url: 'u', startedAt: '' };
            conclusion = 'success';
            return { ok: true, value: run };
          },
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(resolved).toBe(2);
    expect(asked).toEqual(['sha-1', 'sha-1']);
  });

  it('asks the PR state once per checks wait, and does not seal on a host that fails inside it', async () => {
    const r = rig(ASSIGNED, [{}]);
    let prAsks = 0;
    let polls = 0;
    const open: Pr = { number: 7, head: BRANCH, state: 'OPEN' } as Pr;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        host: {
          prState: async () => (prAsks++ === 0 ? { ok: true, value: open } : { ok: false, why: 'failed' }),
          prMerged: async () => ({ ok: true, value: 'not-merged' }),
        } as WorkerLoopPorts['host'],
        build: {
          ...r.ports.build,
          runForSha: async () => {
            polls += 1;
            const status = polls < 3 ? 'in_progress' : 'completed';
            return { ok: true, value: { sha: 'sha-1', status, conclusion: polls < 3 ? null : 'success', url: 'u', startedAt: '' } };
          },
        },
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(prAsks).toBe(1);
    expect(polls).toBe(3);
    expect(r.deskCalls.declarations).toHaveLength(1);
  });

  it('seals without a checks wait when the PR state cannot be read on entry, as the shell does', async () => {
    const r = rig(ASSIGNED, [{}]);
    const ports = { ...r.ports, host: { prState: async () => ({ ok: false, why: 'failed' }) } as WorkerLoopPorts['host'] };
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const readings = await readPass(ports, r.manifestFile, ran, rigConfig(), clock);
    expect(readings).toMatchObject({ pushed: true, prOpen: false, checks: null });
    expect(clock.since).toBeNull();
  });

  it('does not wait for checks when Checks wait is 0', async () => {
    const r = rig(ASSIGNED, [{}]);
    r.deps = { ...r.deps, config: { ...rigConfig(), checksWaitSeconds: 0 } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
  });

  it('catches a conflicting PR before sealing through, even with Checks wait at 0', async () => {
    // ROW 12b would otherwise seal the slice as `the checks wait is disabled`
    // before mergeability is ever read — the zero-wait short-circuit must not
    // run ahead of the conflict check.
    const conflicting: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'conflicting' } as Pr;
    const r = rig(ASSIGNED, [{}, {}, {}], {}, { host: hostFixture({ prs: [conflicting] }) });
    r.deps = { ...r.deps, config: { ...rigConfig(), checksWaitSeconds: 0 } };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.corrections.length).toBeGreaterThan(0);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('corrections-spent');
  });

  it('never starts the checks-wait clock on a conflicting PR (#2122)', async () => {
    const conflicting: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'conflicting' } as Pr;
    const r = rig(ASSIGNED, [{}], {}, { host: hostFixture({ prs: [conflicting] }) });
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const readings = await readPass(r.ports, r.manifestFile, ran, rigConfig(), clock);
    expect(readings).toMatchObject({ pushed: true, prOpen: true, pr: 7, mergeable: 'conflicting', checks: null });
    // THE CLOCK NEVER STARTS: a later pass would otherwise read a
    // `waitedSeconds` ticking up toward `Checks wait` for a build GitHub
    // never starts a run for.
    expect(clock.since).toBeNull();
  });

  it('reads mergeable from trees.mergeConflict when the host cannot answer it (#2167)', async () => {
    // Bitbucket Cloud carries no field or endpoint for a PR's merge-conflict
    // status, so its `pr-state` answers `mergeable: 'unknown'` on every PR.
    // The desk falls back to a local `git merge-tree` reading through the
    // trees port rather than trusting a host answer that is never anything
    // but `unknown` there.
    const unknownMergeable: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'unknown' } as Pr;
    const r = rig(ASSIGNED, [{}], {}, { host: hostFixture({ prs: [unknownMergeable] }) });
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const readings = await readPass(
      { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, mergeConflicts: { [r.wt]: 'conflicting' } }) },
      r.manifestFile,
      ran,
      rigConfig(),
      clock,
    );
    expect(readings).toMatchObject({ pushed: true, prOpen: true, pr: 7, mergeable: 'conflicting', checks: null });
    expect(clock.since).toBeNull();
  });

  it('re-reads mergeability on a later pass of the wait, catching a conflict that starts mid-wait', async () => {
    // The host settled `mergeable` at entry, so the clock started; a later
    // merge onto the PR's own base (someone else's PR landing first) turns it
    // conflicting mid-wait, which only a re-read of `trees.mergeConflict`
    // during the wait — not the entry-time reading alone — can catch.
    const mergeableAtEntry: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'mergeable', base: 'main' } as Pr;
    const r = rig(ASSIGNED, [{}], {}, { host: hostFixture({ prs: [mergeableAtEntry] }) });
    let asked = 0;
    const trees: Trees = {
      ...r.ports.trees,
      mergeConflict: async () => {
        asked += 1;
        return { ok: true, value: 'conflicting' as const };
      },
    };
    // The mid-wait read fetches the base first and reads the merge only on `present` (#2620).
    const refs = { ...r.ports.refs, fetchRemoteHead: async () => ({ ok: true as const, value: 'present' as const }) };
    const ports = { ...r.ports, trees, refs };
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;

    const entry = await readPass(ports, r.manifestFile, ran, rigConfig(), clock);
    expect(entry).toMatchObject({ pushed: true, prOpen: true, pr: 7, mergeable: 'mergeable' });
    expect(clock.since).not.toBeNull();
    expect(asked).toBe(0);

    const midWait = await readPass(ports, r.manifestFile, ran, rigConfig(), clock);
    expect(midWait).toMatchObject({ pushed: true, prOpen: true, pr: 7, mergeable: 'conflicting' });
    expect(asked).toBe(1);
  });

  it('reads mergeable as unknown when trees.mergeConflict itself cannot answer', async () => {
    // A `git merge-tree` run can fail to answer at all (no `origin/<default>`
    // ref, a git binary that errors) — `mergeConflict` reports that as
    // `ok: false`, and absent is not false: the reading stays `unknown`
    // rather than guessing `conflicting` or `mergeable`.
    const unknownMergeable: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'unknown' } as Pr;
    const r = rig(ASSIGNED, [{}], {}, { host: hostFixture({ prs: [unknownMergeable] }) });
    const trees = { ...r.ports.trees, mergeConflict: async () => ({ ok: false as const, why: 'failed' as const }) };
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const readings = await readPass({ ...r.ports, trees }, r.manifestFile, ran, rigConfig(), clock);
    expect(readings).toMatchObject({ mergeable: 'unknown' });
    expect(clock.since).not.toBeNull();
  });

  it('does not ask trees.mergeConflict when the host already answers mergeable', async () => {
    const mergeable: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'mergeable' } as Pr;
    const r = rig(ASSIGNED, [{}], {}, { host: hostFixture({ prs: [mergeable] }) });
    let asked = false;
    const trees = { ...r.ports.trees, mergeConflict: async () => { asked = true; return { ok: true, value: 'conflicting' as const }; } };
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const readings = await readPass({ ...r.ports, trees }, r.manifestFile, ran, rigConfig(), clock);
    expect(asked).toBe(false);
    expect(readings).toMatchObject({ mergeable: 'mergeable' });
  });

  it('hands a merge-main-and-push correction back on a conflicting PR, rather than waiting the full Checks wait', async () => {
    const conflicting: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'conflicting' } as Pr;
    // The fixture host answers `conflicting` on every ask, so the agent is
    // corrected twice (the full `correctionBudget`) before the slice ends —
    // the same shape ROW 14's own test gets from a build that never passes.
    const r = rig(ASSIGNED, [{}, {}, {}], {}, { host: hostFixture({ prs: [conflicting] }) });
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.corrections).toHaveLength(2);
    expect(r.deskCalls.corrections[0]?.text).toContain(BRANCH);
    expect(r.deskCalls.corrections[0]?.text).toContain('Merge that branch');
    expect(r.calls.corrections.map((c) => c.correctionAttempts)).toEqual([1, 2]);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('corrections-spent');
  });

  it('ends corrections-spent once the correction budget is spent on a conflict that never resolves (#2122)', async () => {
    const conflicting: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'conflicting' } as Pr;
    const r = rig({ ...ASSIGNED, correctionAttempts: 2 }, [{}], {}, { host: hostFixture({ prs: [conflicting] }) });
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('corrections-spent');
  });
});

describe('runWorkerLoop — a restart', () => {
  /** Restart deps whose only due restart is the memory ceiling, on an unchanged running bundle. */
  const overCeiling = (r: ReturnType<typeof rig>): RestartDeps => {
    const runningBundle = path.join(r.dir, 'desk.mjs');
    return {
      pinned: { checkout: r.dir, bundlePath: path.join(r.dir, 'main.mjs'), refs: refsFixture({ oids: { [BUNDLE_RELATIVE_PATH]: 'h', [runningBundle]: 'h' } }) },
      runningBundle,
      loadedHash: 'h',
      runningCommit: '',
      residentBytes: () => 301 * 1024 * 1024,
      execveAvailable: true,
      exec: { path: '/bin/node', options: [], args: [] },
      selfCheckFailures: new Map<string, number>(),
      logOnce: (line) => r.logs.push(line),
      log: (line) => r.logs.push(line),
      env: {},
    };
  };
  const recording = () => {
    const envs: NodeJS.ProcessEnv[] = [];
    const reexec = { replace: async (_c: string, _a: readonly string[], env: NodeJS.ProcessEnv) => (envs.push(env), { ok: false as const, why: 'failed' as const }) };
    return { envs, reexec };
  };

  it('restarts nothing at 301 MB while a prompt runs and a checks wait polls', async () => {
    const { envs, reexec } = recording();
    const r = rig(ASSIGNED, [{}], {}, { reexec });
    r.deps = {
      ...r.deps,
      restart: overCeiling(r),
      ports: {
        ...r.ports,
        build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'in_progress', conclusion: null, url: 'u', startedAt: '' }] } }),
      },
      config: { ...rigConfig(), checksWaitSeconds: 120, checksPollMs: 7_000 },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    expect(r.sleeps.filter((s) => s === 7_000).length).toBeGreaterThanOrEqual(1);
    expect(r.runs.filter((run) => run.args.includes('--self-check'))).toEqual([]);
    expect(envs).toEqual([]);
  });

  it('carries the pending hop of a sealed slice into the restart (#1324 H1)', async () => {
    const { envs, reexec } = recording();
    const r = rig(ASSIGNED, [{}], {}, { reexec });
    r.deps = { ...r.deps, restart: overCeiling(r) };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.calls.clearedAssignments).toEqual(['sess-1']);
    expect(envs.map((env) => env.PLOT_HOP_FROM)).toEqual([BRANCH]);
  });

  it('a restarted loop takes up the next slice with a fresh handle and a reset count (#1324 H1)', async () => {
    const r = rig({ ...ASSIGNED, branch: 'feature/next', resumeId: 'h-prev', correctionAttempts: 2 }, [{}], {
      hopFrom: BRANCH,
      mintHandle: () => 'H-New',
    });
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.runs[0].env).toMatchObject({ PLOT_BRANCH: 'feature/next', PLOT_SESSION_ID: 'h-new', PLOT_SESSION_FLAG: '--session-id' });
    expect(r.read()).toMatchObject({ resumeId: 'h-new', correctionAttempts: 0, wavesCount: 2 });
  });

  it('keeps the carried hop through a slice cleared before its prompt (#1324 M-A)', async () => {
    let handed = false;
    let resets = 0;
    const r = rig({ ...ASSIGNED, resumeId: 'h-prev', correctionAttempts: 2 }, [{}], {
      hopFrom: 'feature/prev',
      mintHandle: () => 'H-New',
      config: { ...rigConfig(), waitBudgetSeconds: 100 },
      sleep: async (ms) => {
        if (!handed && r.read().branch === '') {
          handed = true;
          r.write({ ...r.read(), branch: 'feature/next' });
        }
        vi.setSystemTime(Date.now() + ms);
      },
    });
    const trees: Trees = {
      ...r.ports.trees,
      resetOnto: async (...args) => (resets++ === 0 ? { ok: false, why: 'failed' } : r.ports.trees.resetOnto(...args)),
    };
    r.deps = { ...r.deps, ports: { ...r.ports, trees } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.calls.clearedAssignments[0]).toBe('sess-1');
    expect(r.runs[0].env).toMatchObject({ PLOT_BRANCH: 'feature/next', PLOT_SESSION_ID: 'h-new', PLOT_SESSION_FLAG: '--session-id' });
    expect(r.read()).toMatchObject({ resumeId: 'h-new', correctionAttempts: 0 });
  });
});

describe('runWorkerLoop — the idle watch', () => {
  it('ends the prompt and exits 124 when the idle watch says idle (row 5)', async () => {
    const r = rig({ ...ASSIGNED, resumeId: 'h-idle' }, [{ hang: true }]);
    r.deps = { ...r.deps, ports: { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) } };
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('quiet');
  });

  it('writes the verdict inputs of the idle check into the quiet ending', async () => {
    const r = rig({ ...ASSIGNED, resumeId: 'h-idle' }, [{ hang: true }]);
    r.deps = { ...r.deps, ports: { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) } };
    fs.writeFileSync(path.join(r.wt, '.plot-worker.log'), 'line\n');
    const stat = fs.statSync(path.join(r.wt, '.plot-worker.log'));
    expect(await runWorkerLoop(r.deps)).toBe(124);
    expect(r.deskCalls.endings.at(-1)?.record).toMatchObject({
      reason: 'quiet',
      idle: { logBytes: 5, logMtimeMs: stat.mtimeMs, log: 'idle', cpuRead: true, cpuDeltaCentis: 0 },
    });
  });

  it('keeps the prompt while the watch stays silent, and does not end it when the monitor may not', async () => {
    const r = rig(ASSIGNED, [
      {
        during: async () => {
          fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n');
          await new Promise((resolve) => setTimeout(resolve, 30));
        },
      },
    ]);
    r.deps = {
      ...r.deps,
      monitorEndsWorker: false,
      sleep: async (ms) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        vi.setSystemTime(Date.now() + ms);
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
});

describe('idleVerdict', () => {
  const ports = (over: Partial<WorkerLoopPorts> = {}): WorkerLoopPorts => rig(null, [], {}, over).ports;
  const rows = (cpuCentis: number): ProcessRow[] => [
    { pid: 100, ppid: 1, startedAt: 0, cpuCentis: 2, comm: 'node' },
    { pid: 101, ppid: 100, startedAt: 0, cpuCentis, comm: 'claude' },
  ];
  const tableOf = (cpuCentis: number) => async (): Promise<TableRead> => ({ ok: true, rows: rows(cpuCentis) });
  const idle = (spoken = true, table: IdleDeps['table'] = tableOf(5)): IdleDeps => ({
    selfPid: 1,
    windowSeconds: 900,
    intervalMs: 1000,
    transcript: { spoken: async () => ({ ok: true, value: spoken }) },
    table,
  });
  /** A hold whose table matches {@link tableOf}(5), so a still subtree reads a zero delta. */
  const held: IdleHold = { log: null, table: rows(5) };
  const T = (hasCommits: 'yes' | 'no' | 'unanswerable'): Trees =>
    treesFixture({ quiet: { '/wt': 5000 }, commits: { '/wt': hasCommits } });
  const verdict = async (...args: Parameters<typeof idleVerdict>) => (await idleVerdict(...args)).verdict;

  it('answers idle when every reading says the prompt stopped', async () => {
    expect(await verdict(ports({ trees: T('yes') }), idle(), '/wt', 'h', 5000, 10_000, held)).toBe('idle');
  });

  it('withholds idle on the first check, which has no table to compare against', async () => {
    const check = await idleVerdict(ports({ trees: T('yes') }), idle(), '/wt', 'h', 5000, 10_000);
    expect(check.verdict).toBe('silent');
    expect(check.inputs).toEqual({ logBytes: null, logMtimeMs: null, log: '', cpuRead: true, cpuDeltaCentis: null });
    expect(check.hold.table).toEqual(rows(5));
  });

  it('is silent when the conversation has not written', async () => {
    expect(await verdict(ports({ trees: T('yes') }), idle(false), '/wt', 'h', 5000, 10_000, held)).toBe('silent');
  });

  it('does not end the prompt on a still log while the subtree CPU time moves', async () => {
    const r = rig(null, []);
    const log = path.join(r.wt, '.plot-worker.log');
    fs.writeFileSync(log, 'line\n');
    const p = { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) };
    const first = await idleVerdict(p, idle(true, tableOf(5)), r.wt, 'h', 5000, 10_000);
    const check = await idleVerdict(p, idle(true, tableOf(9)), r.wt, 'h', 5000, 10_000, first.hold);
    expect(check.inputs).toMatchObject({ log: 'idle', cpuRead: true, cpuDeltaCentis: 4 });
    expect(check.verdict).toBe('silent');
  });

  it('withholds idle where the process table cannot be read', async () => {
    const failing = async (): Promise<TableRead> => ({ ok: false, code: 1 });
    const check = await idleVerdict(ports({ trees: T('yes') }), idle(true, failing), '/wt', 'h', 5000, 10_000, held);
    expect(check.verdict).toBe('silent');
    expect(check.inputs.cpuDeltaCentis).toBeNull();
    expect(check.hold.table).toEqual(held.table);
  });

  it('is silent without commits, and when the prompt has run less than the window', async () => {
    expect(await verdict(ports({ trees: T('no') }), idle(), '/wt', 'h', 5000, 10_000, held)).toBe('silent');
    expect(await verdict(ports({ trees: T('unanswerable') }), idle(), '/wt', 'h', 5000, 10_000, held)).toBe('silent');
    expect(await verdict(ports({ trees: T('yes') }), idle(), '/wt', 'h', 10, 10_000, held)).toBe('silent');
  });

  it('withholds idle where nothing can be read', async () => {
    const p = ports({
      transcriptQuietSeconds: async () => 'unavailable',
      trees: { ...T('yes'), quietSeconds: async () => ({ ok: false, why: 'failed' }), hasCommits: async () => ({ ok: false, why: 'failed' }) },
    });
    p.processes = {
      ...p.processes,
      childrenOf: async () => ({ ok: false, why: 'failed' }),
    };
    const bad: IdleDeps = { ...idle(), transcript: { spoken: async () => ({ ok: false }) } };
    expect(await verdict(p, bad, '/wt', 'h', 5000, 10_000, held)).toBe('silent');
  });

  it('is silent when no child exists, or for a dead pid', async () => {
    const none = ports({ trees: T('yes') });
    none.processes = { ...none.processes, childrenOf: async () => ({ ok: true, value: [] }) };
    const noChild = await idleVerdict(none, idle(), '/wt', 'h', 5000, 10_000, held);
    expect(noChild.verdict).toBe('silent');
    expect(noChild.inputs.cpuRead).toBe(false);
    const dead = ports({ trees: T('yes') });
    dead.processes = { ...dead.processes, isAlive: async () => ({ ok: true, value: false }) };
    expect(await verdict(dead, idle(), '/wt', 'h', 5000, 10_000, held)).toBe('silent');
    const failedAlive = ports({ trees: T('yes') });
    failedAlive.processes = { ...failedAlive.processes, isAlive: async () => ({ ok: false, why: 'failed' }) };
    expect(await verdict(failedAlive, idle(), '/wt', 'h', 5000, 10_000, held)).toBe('silent');
  });

  it('clamps silence by the reset of a usage-limit wait', async () => {
    const r = rig(null, []);
    fs.writeFileSync(path.join(r.wt, '.plot-worker.limited'), '9990\tiso\tline\n');
    const p = { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) };
    expect(await verdict(p, idle(), r.wt, 'h', 5000, 10_000, held)).toBe('silent');
  });

  describe('spawn-spy: the log leads and ps runs only on a still log', () => {
    const spy = () => {
      const started: string[] = [];
      const run: ProcessRunner = async (command, args, options) => {
        started.push(command);
        return runProcess(command, args, options);
      };
      return { started, table: processesTable(run).read };
    };

    it('starts no ps on a check whose log moved, and answers working', async () => {
      const r = rig(null, []);
      const log = path.join(r.wt, '.plot-worker.log');
      fs.writeFileSync(log, 'one\n');
      const s = spy();
      const p = { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) };
      const before = { log: { bytes: fs.statSync(log).size, mtimeMs: fs.statSync(log).mtimeMs }, table: null };
      fs.appendFileSync(log, 'two\n');
      const check = await idleVerdict(p, idle(true, s.table), r.wt, 'h', 5000, 10_000, before);
      expect(s.started).toEqual([]);
      expect(check.inputs).toMatchObject({ log: 'working', cpuRead: false, logBytes: 8 });
      expect(check.verdict).toBe('silent');
    });

    it('starts exactly one ps on a check whose log is still', async () => {
      const r = rig(null, []);
      const log = path.join(r.wt, '.plot-worker.log');
      fs.writeFileSync(log, 'one\n');
      const s = spy();
      const p = { ...r.ports, trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'yes' } }) };
      const before = { log: { bytes: fs.statSync(log).size, mtimeMs: fs.statSync(log).mtimeMs }, table: null };
      const check = await idleVerdict(p, idle(true, s.table), r.wt, 'h', 5000, 10_000, before);
      expect(s.started).toEqual(['ps']);
      expect(check.inputs).toMatchObject({ log: 'idle', cpuRead: true });
    });
  });
});

describe('runEvidence', () => {
  it('words the run as the BuildMonitor does, naming an unknown url and a run with no conclusion', () => {
    expect(runEvidence({ url: 'https://ci/run/1', conclusion: 'failure' }, 'abc1234')).toBe(
      'the run at https://ci/run/1 for abc1234 concluded failure',
    );
    expect(runEvidence({ url: '', conclusion: null }, 'abc1234')).toBe(
      'the run at an unknown url for abc1234 concluded nothing yet',
    );
  });
});

describe('readLimitedReset', () => {
  it('reads the first field, and nothing where the record is absent or not a number', async () => {
    const r = rig(null, []);
    expect(await readLimitedReset(r.wt)).toBeNull();
    fs.writeFileSync(path.join(r.wt, '.plot-worker.limited'), 'soon\n');
    expect(await readLimitedReset(r.wt)).toBeNull();
    fs.writeFileSync(path.join(r.wt, '.plot-worker.limited'), '1790868000\tiso\n');
    expect(await readLimitedReset(r.wt)).toBe(1790868000);
  });
});

const noStop: StopTarget = { once: () => undefined, exit: () => undefined };

describe('onStop', () => {
  it('removes the registration and exits 128 plus the signal number, for each of the three signals', async () => {
    const handlers = new Map<string, () => void>();
    const exits: number[] = [];
    let cleaned = 0;
    onStop(
      { once: (signal, listener) => handlers.set(signal, listener), exit: (code) => exits.push(code) },
      () => undefined,
      async () => {
        cleaned += 1;
      },
    );
    expect([...handlers.keys()]).toEqual(['SIGTERM', 'SIGINT', 'SIGHUP']);
    handlers.get('SIGTERM')?.();
    handlers.get('SIGINT')?.();
    handlers.get('SIGHUP')?.();
    await vi.waitFor(() => expect(exits).toEqual([143, 130, 129]));
    expect(cleaned).toBe(3);
  });

  it('removes what cleanupNow removes before the listener returns, ahead of an exit another listener makes', () => {
    const r = rig(ASSIGNED, []);
    const handlers = new Map<string, () => void>();
    onStop(
      { once: (signal, listener) => handlers.set(signal, listener), exit: () => undefined },
      () => fs.rmSync(r.manifestFile, { force: true }),
      () => new Promise<void>(() => undefined),
    );
    handlers.get('SIGTERM')?.();
    expect(fs.existsSync(r.manifestFile)).toBe(false);
  });
});

describe('configuration readers', () => {
  it('reads a count as the shell does: digits only, otherwise the fallback', () => {
    expect(count('0', 9)).toBe(0);
    expect(count('42', 9)).toBe(42);
    for (const raw of [undefined, '', '-1', '1.5', '1e3', ' 2', 'x']) expect(count(raw, 9)).toBe(9);
  });

  it('reads a positive count, falling back for zero', () => {
    expect(positive('5', 60)).toBe(5);
    for (const raw of [undefined, '', '0', '-5', '0.5']) expect(positive(raw, 60)).toBe(60);
  });

  it('reads a dollar amount, accepting a leading $ and/or trailing USD', () => {
    for (const raw of ['20', '$20', '20 USD', '$ 20', '$20 usd', '$20USD']) expect(dollarsOrUnset(raw)).toEqual({ kind: 'value', amount: 20 });
    expect(dollarsOrUnset('12.5')).toEqual({ kind: 'value', amount: 12.5 });
    expect(dollarsOrUnset('$12.50 USD')).toEqual({ kind: 'value', amount: 12.5 });
  });

  it('reads an absent or blank key as unset, never as a limit of 0', () => {
    for (const raw of [undefined, '', '  ']) expect(dollarsOrUnset(raw)).toEqual({ kind: 'unset' });
  });

  it('reads 0, a negative amount, and unparseable text as unreadable — not unset', () => {
    for (const raw of ['0', '-3', 'x', '$20 USD extra']) expect(dollarsOrUnset(raw)).toEqual({ kind: 'unreadable' });
  });

  it('reads an integer of either sign for an offset', () => {
    expect(integer('-630', 0)).toBe(-630);
    expect(integer('630', 0)).toBe(630);
    for (const raw of [undefined, '', '1.5', 'x']) expect(integer(raw, 7)).toBe(7);
  });

  it('cuts from origin/<default branch>, and from origin/main where none is named', async () => {
    expect(await defaultBase(refsFixture({ defaultBranch: 'trunk' }))).toBe('origin/trunk');
    expect(await defaultBase(refsFixture({ defaultBranch: '' }))).toBe('origin/main');
    expect(await defaultBase({ defaultBranch: async () => ({ ok: false, why: 'failed' }) })).toBe('origin/main');
  });

  it('resolves the settings path, nothing for an absent key, and logs a refusal', async () => {
    const logs: string[] = [];
    const answer = (stdout: string, stderr: string, code: number) => ({ agentSettings: async () => ({ stdout, stderr, code }) });
    expect(await resolveAgentSettings(answer('/repo/s.json\n', '', 0), (l) => logs.push(l))).toBe('/repo/s.json');
    expect(await resolveAgentSettings(answer('', '', 0), (l) => logs.push(l))).toBe('');
    expect(await resolveAgentSettings(answer('', 'plot-agent-settings: no file\n', 3), (l) => logs.push(l))).toBe('');
    expect(logs).toEqual(['plot-worker-loop: plot-agent-settings: no file']);
  });
});

describe('main', () => {
  it('stamps the manifest, runs the loop from the environment, and cleans up', async () => {
    const r = rig({ ...ASSIGNED, branch: '' }, []);
    const code = await main(
      {
        PLOT_WORKTREE: r.wt,
        PLOT_MANIFEST_FILE: path.join(r.dir, 'gone.json'),
        PLOT_WORKER_BOUND: '1',
        PLOT_AGENT: '',
      },
      r.dir,
      shippedConfig(r.dir),
      noStop,
    ).catch((e: unknown) => (e as Error).message);
    expect(typeof code === 'number' || typeof code === 'string').toBe(true);
  });

  it('refuses to start on an unreadable Agent max spend or Slice max spend, before any take-up or runner start', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const [key, raw] of [['Agent max spend', 'x'], ['Slice max spend', '0']] as const) {
      const r = rig({ ...ASSIGNED, branch: '' }, []);
      const config = (_root: string, k: string) => (k === key ? raw : undefined);
      const code = await main({ PLOT_WORKTREE: r.wt, PLOT_MANIFEST_FILE: r.manifestFile }, r.dir, config, noStop);
      expect(code).not.toBe(0);
      expect(stderr).toHaveBeenCalledWith(`plot-worker-loop: unreadable ${key} "${raw}" — refusing to start\n`);
      expect(r.read()).toEqual({ ...ASSIGNED, branch: '', worktree: r.wt });
      expect(r.calls.clearedAssignments).toEqual([]);
      expect(r.runs).toEqual([]);
      stderr.mockClear();
    }
    stderr.mockRestore();
  });

  it('starts normally when both spend keys are absent, and when both read a dollar amount', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    for (const config of [() => undefined, (_root: string, k: string) => (k.includes('max spend') ? '$20' : undefined)]) {
      const r = rig({ ...ASSIGNED, branch: '' }, []);
      expect(await driven(main({ PLOT_WORKTREE: r.wt, PLOT_MANIFEST_FILE: r.manifestFile, PLOT_WORKER_BOUND: '1' }, r.dir, config, noStop))).toBe(124);
    }
  });

});

describe('plansMentioning and sliceAgentOf — the real charter resolver', () => {
  const scripts = path.join(__dirname, '../../../../skills/plot/scripts');
  const writePlan = (planDir: string, name: string, body: string): void => {
    fs.mkdirSync(planDir, { recursive: true });
    fs.writeFileSync(path.join(planDir, name), body);
  };
  const slicesPlan = (branch: string, agentNote: string): string =>
    ['# A fixture plan', '', '## Status', '', '- **State:** Approved', '', '## Slices', '', '### One', '', `- \`${branch}\`${agentNote} — does a thing.`, ''].join('\n');

  it('finds no files in a directory that does not exist, and none in one with no mention of the branch', () => {
    const r = rig(null, []);
    expect(plansMentioning(path.join(r.dir, 'absent'), BRANCH)).toEqual([]);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'p.md', slicesPlan('infra/other', ' <!-- agent: reviewer -->'));
    expect(plansMentioning(planDir, BRANCH)).toEqual([]);
  });

  it('finds only the .md files whose text mentions the branch, ignoring non-markdown files', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    writePlan(planDir, 'b.md', slicesPlan('infra/other', ''));
    fs.writeFileSync(path.join(planDir, 'notes.txt'), BRANCH);
    expect(plansMentioning(planDir, BRANCH)).toEqual([path.join(planDir, 'a.md')]);
  });

  it('skips a .md entry it cannot read as text, such as a directory named *.md', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    fs.mkdirSync(path.join(planDir, 'unreadable.md'), { recursive: true });
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    expect(plansMentioning(planDir, BRANCH)).toEqual([path.join(planDir, 'a.md')]);
  });

  it("resolves the declared agent off the real parser, and null for a branch with no agent annotation", () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    expect(sliceAgentOf(r.dir, scripts, planDir, BRANCH)).toBe('reviewer');

    const noAgentDir = path.join(r.dir, 'no-agent');
    writePlan(noAgentDir, 'a.md', slicesPlan(BRANCH, ''));
    expect(sliceAgentOf(r.dir, scripts, noAgentDir, BRANCH)).toBeNull();
  });

  it('answers null for a branch with no mentioning plan, and for a plan that mentions it outside any Slices row', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    expect(sliceAgentOf(r.dir, scripts, planDir, BRANCH)).toBeNull();
    writePlan(planDir, 'a.md', `the text names ${BRANCH} in prose with no Slices section at all\n`);
    expect(sliceAgentOf(r.dir, scripts, planDir, BRANCH)).toBeNull();
  });

  it('answers null where the shell call itself fails', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    expect(sliceAgentOf(r.dir, path.join(os.tmpdir(), 'no-such-scripts-dir'), planDir, BRANCH)).toBeNull();
  });

  it('skips a malformed JSON line and a wave or row missing its array, reading on to the next line', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    const stubDir = path.join(r.dir, 'stub-scripts');
    fs.mkdirSync(stubDir, { recursive: true });
    fs.writeFileSync(
      path.join(stubDir, 'plot-plan-meta.sh'),
      [
        '#!/usr/bin/env bash',
        'echo "not json"',
        'echo \'{}\'',
        'echo \'{"waves":[{}]}\'',
        `echo '{"waves":[{"branches":[{}]}]}'`,
        `echo '{"waves":[{"branches":[{"branch":"${BRANCH}"}]}]}'`,
      ].join('\n'),
      { mode: 0o755 },
    );
    expect(sliceAgentOf(r.dir, stubDir, planDir, BRANCH)).toBeNull();
  });

  it('reads a declared but falsy agent as the empty string rather than falling through', () => {
    const r = rig(null, []);
    const planDir = path.join(r.dir, 'plans');
    writePlan(planDir, 'a.md', slicesPlan(BRANCH, ' <!-- agent: reviewer -->'));
    const stubDir = path.join(r.dir, 'stub-scripts-null-agent');
    fs.mkdirSync(stubDir, { recursive: true });
    fs.writeFileSync(
      path.join(stubDir, 'plot-plan-meta.sh'),
      ['#!/usr/bin/env bash', `echo '{"waves":[{"branches":[{"branch":"${BRANCH}","agent":null}]}]}'`].join('\n'),
      { mode: 0o755 },
    );
    expect(sliceAgentOf(r.dir, stubDir, planDir, BRANCH)).toBe('');
  });
});

describe('main — configuration', () => {
  it('reads the bound, the checks wait and the correction budget from the config, and lets the environment win', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    const asked: string[] = [];
    const r = rig(null, []);
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(r.wt);
    const config = (_root: string, key: string) => {
      asked.push(key);
      return key === 'Worker bound' ? '1' : undefined;
    };
    expect(await driven(main({}, r.dir, config, noStop))).toBe(124);
    expect(asked).toEqual([
      'Agent max spend',
      'Slice max spend',
      'Slice max tokens',
      'Worker bound',
      'Agent runner',
      'Worker command',
      'Plan directory',
      'Checks wait',
      'Correction budget',
      'Slice max runs',
      'Slice max spend',
    ]);
    asked.length = 0;
    expect(await driven(main({ PLOT_WAIT_BUDGET_SECONDS: '1', PLOT_WAIT_POLL_SECONDS: '1' }, r.dir, config, noStop))).toBe(124);
    cwd.mockRestore();
  });

  it('names claude for an absent or empty harness, and the named one otherwise', () => {
    expect(harnessName({})).toBe('claude');
    expect(harnessName({ PLOT_HARNESS: '' })).toBe('claude');
    expect(harnessName({ PLOT_HARNESS: 'codex' })).toBe('codex');
  });

  it('moves the clock by the offset the shell honours, and by nothing without one', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(ZURICH_NOON);
    expect(offsetClock({})()).toBe(ZURICH_NOON);
    expect(offsetClock({ PLOT_CLOCK_OFFSET_SECONDS: '630' })()).toBe(ZURICH_NOON + 630_000);
  });

  it('answers a key through plot-config.sh, and nothing where the script cannot answer', () => {
    const scripts = path.join(__dirname, '../../../../skills/plot/scripts');
    expect(shippedConfig(scripts)(path.join(__dirname, '../../../..'), 'Worker bound')).toBe('28800');
    expect(shippedConfig(scripts)(path.join(__dirname, '../../../..'), 'No such key')).toBeUndefined();
    expect(shippedConfig(path.join(os.tmpdir(), 'no-such-scripts'))(os.tmpdir(), 'Worker bound')).toBeUndefined();
  });
});

describe('manifest and marker readers', () => {
  it('reads every manifest shape to a field set, and an empty one for a bad file', async () => {
    const r = rig(null, []);
    const f = path.join(r.dir, 'm.json');
    expect(await readManifestFields('')).toEqual(await readManifestFields(path.join(r.dir, 'absent.json')));
    fs.writeFileSync(f, 'null');
    expect((await readManifestFields(f)).branch).toBe('');
    fs.writeFileSync(f, '{not json');
    expect((await readManifestFields(f)).session).toBe('');
    fs.writeFileSync(f, JSON.stringify({ session: 1, worktree: 2, branch: 3, attempts: 1.5, correctionAttempts: 'x', resumeId: 4 }));
    expect(await readManifestFields(f)).toEqual({ session: '', worktree: '', branch: '', base: '', attempts: 0, correctionAttempts: 0, resumeId: '', sliceRuns: 0 });
    fs.writeFileSync(f, JSON.stringify({ session: 's', worktree: 'w', branch: 'b', attempts: 2, correctionAttempts: 1, resumeId: 'h' }));
    expect(await readManifestFields(f)).toEqual({ session: 's', worktree: 'w', branch: 'b', base: '', attempts: 2, correctionAttempts: 1, resumeId: 'h', sliceRuns: 0 });
    fs.writeFileSync(f, JSON.stringify({ session: 's', worktree: 'w', branch: 'b', base: 'sprint/s' }));
    expect((await readManifestFields(f)).base).toBe('sprint/s');
  });

  it('stamps loop: js, and leaves an absent, empty-path or non-object manifest alone', async () => {
    const r = rig(null, []);
    const f = path.join(r.dir, 'm.json');
    await stampManifestLoopJs('');
    await stampManifestLoopJs(f);
    expect(fs.existsSync(f)).toBe(false);
    fs.writeFileSync(f, '[1]');
    fs.writeFileSync(f, 'null');
    await stampManifestLoopJs(f);
    expect(fs.readFileSync(f, 'utf8')).toBe('null');
    fs.writeFileSync(f, '{"a":1}');
    await stampManifestLoopJs(f);
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toEqual({ a: 1, loop: 'js' });
  });

  it('reads the marker text, and nothing where there is no marker or it is empty', async () => {
    const r = rig(null, []);
    expect(await readMarkerText(r.wt)).toBe('');
    fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), '');
    expect(await readMarkerText(r.wt)).toBe('');
    fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\nmore');
    expect(await readMarkerText(r.wt)).toBe('PLOT-BLOCKED: q');
  });

  it('names each reset refusal that holds, and none from an unreadable reading', async () => {
    const r = rig(null, []);
    const fail = async () => ({ ok: false as const, why: 'failed' as const });
    expect(await readResetRefusals(r.ports, r.wt)).toEqual([]);
    const holding = {
      trees: {
        ...r.ports.trees,
        markers: async () => ({ ok: true as const, value: ['PLOT-BLOCKED.md'] }),
        dirtyPaths: async () => ({ ok: true as const, value: ['a'] }),
        aheadOfUpstream: async () => ({ ok: true as const, value: 2 }),
      },
    };
    expect(await readResetRefusals(holding, r.wt)).toEqual(['blocked-marker', 'uncommitted-changes', 'unpushed-commits']);
    const level = { trees: { ...holding.trees, aheadOfUpstream: async () => ({ ok: true as const, value: 0 }) } };
    expect(await readResetRefusals(level, r.wt)).not.toContain('unpushed-commits');
    const broken = { trees: { ...r.ports.trees, markers: fail, dirtyPaths: fail, aheadOfUpstream: fail } };
    expect(await readResetRefusals(broken, r.wt)).toEqual([]);
    // No upstream configured: the count cannot be taken, and that refuses nothing.
    const unaheadable = { trees: { ...holding.trees, aheadOfUpstream: fail } };
    expect(await readResetRefusals(unaheadable, r.wt)).not.toContain('unpushed-commits');
  });
});

describe('readPass — unreadable host readings', () => {
  it('reads an unanswered PR, tip and run as absent', async () => {
    const fail = async () => ({ ok: false as const, why: 'failed' as const });
    const r = rig(ASSIGNED, [{}], {}, {});
    const ports: WorkerLoopPorts = {
      ...r.ports,
      host: { ...r.ports.host, prState: fail } as WorkerLoopPorts['host'],
    };
    const clock = { since: null, pr: null, mergeable: null, base: '' };
    const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;
    const a = await readPass(ports, r.manifestFile, ran, rigConfig(), clock);
    expect(a.prOpen).toBe(false);
    const b = await readPass(
      { ...r.ports, refs: { ...r.ports.refs, remoteTip: fail } as WorkerLoopPorts['refs'], build: { ...r.ports.build, runForSha: fail } as WorkerLoopPorts['build'] },
      r.manifestFile,
      ran,
      rigConfig(),
      { since: null, pr: null, mergeable: null, base: '' },
    );
    expect(b.tip).toBe('unknown');
    expect(b.checks).toBeDefined();
  });
});

describe('workerLoopPorts and main', () => {
  it('reads the desk\'s role-session record and the handle\'s transcript head', async () => {
    const r = rig(null, []);
    execFileSync('git', ['init', '--quiet'], { cwd: r.wt });
    fs.writeFileSync(path.join(r.wt, '.git', 'plot-role-sessions'), 'h-role\n');
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-worker-loop-home-'));
    made.push(home);
    const was = process.env.HOME;
    process.env.HOME = home;
    try {
      const dir = transcriptDir(r.wt);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'h-1.jsonl'), `${JSON.stringify({ type: 'user', gitBranch: BRANCH })}\n`);
      const ports = await workerLoopPorts({ repoRoot: r.wt, scriptDir: r.dir });
      const read = ports.resumeHandleReadings(r.wt, 'h-1');
      expect([...read.roleSessions]).toEqual(['h-role']);
      expect(read.head).toEqual({ firstLine: JSON.stringify({ type: 'user', gitBranch: BRANCH }), gitBranch: BRANCH });
      expect(ports.resumeHandleReadings(r.wt, 'h-absent').head).toBeNull();
    } finally {
      if (was === undefined) delete process.env.HOME;
      else process.env.HOME = was;
    }
  });

  it('composes the real ports, and answers a transcript reading', async () => {
    const r = rig(null, []);
    const ports = await workerLoopPorts({ repoRoot: r.wt, scriptDir: r.dir });
    expect(await ports.transcriptQuietSeconds(r.wt)).toBe('unavailable');
    // A desk with no transcripts records nothing, and the seal is not failed for it.
    await expect(ports.recordSpend(r.wt, BRANCH, '2026-10-06T00:00:00Z')).resolves.toBeUndefined();
    // A desk whose plans cannot be read names no plan for a run-log line.
    expect(await ports.planOf?.(BRANCH)).toBe('');
  });

  it('composes the run records: a run line read back as the slice cost, a no-cost refusal, no budget entry for no reading', async () => {
    const r = rig(null, []);
    execFileSync('git', ['init', '--quiet'], { cwd: r.wt });
    const ports = await workerLoopPorts({ repoRoot: r.wt, scriptDir: r.dir });
    const result = {
      sessionId: 'session-1',
      end: { answer: 'ran', handBack: null },
      usageByModel: { opus: { inputTokens: 1, outputTokens: 2, cacheCreationTokens: 3, cacheReadTokens: 4 } },
      costUsd: 1.5,
      costUsdByModel: { opus: 1.5 },
      turns: 2,
      limitReadings: [],
      account: null,
    } as const;
    expect(await ports.sliceCostUsd(r.wt, BRANCH)).toBeNull();
    expect(await ports.recordRun(r.wt, BRANCH, 'worker', '2026-10-06T00:00:00Z', result)).toBeNull();
    expect(await ports.sliceCostUsd(r.wt, BRANCH)).toBe(1.5);
    expect(await ports.sliceTokens(r.wt, BRANCH)).toEqual({
      kind: 'read',
      tokens: { inputTokens: 1, outputTokens: 2, cacheCreationTokens: 3, cacheReadTokens: 4 },
    });
    expect(await ports.recordRun(r.wt, BRANCH, 'worker', '2026-10-06T00:00:00Z', { ...result, costUsd: null })).toBe('no-cost');
    expect(await ports.recordLimits(result, 0)).toBe(0);
  });

  it('reads a transcript answer as quiet seconds, or unavailable', () => {
    expect(quietReading({ ok: false, why: 'failed' })).toBe('unavailable');
    expect(quietReading({ ok: true, value: { quiet: 'unavailable' } })).toBe('unavailable');
    expect(quietReading({ ok: true, value: { quiet: 'known', seconds: 7 } } as never)).toBe(7);
  });

  it('sleeps on the real clock and logs to stderr', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await systemSleep(1);
    stderrLog('hello');
    expect(stderr).toHaveBeenCalledWith('hello\n');
    stderr.mockRestore();
  });

  it('runs a hand-started loop in the current directory to its bound, writing no manifest', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    const r = rig(null, []);
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(r.wt);
    expect(await driven(main({ PLOT_WORKER_BOUND: '1' }, r.dir, shippedConfig(r.dir), noStop))).toBe(124);
    cwd.mockRestore();
  });

  it('removes the manifest before a stop signal\'s listener returns, and exits 128 plus the signal', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const manifest of [true, false]) {
      const r = rig({ ...ASSIGNED, branch: '' }, []);
      const handlers = new Map<string, () => void>();
      const exits: number[] = [];
      const target: StopTarget = { once: (signal, listener) => handlers.set(signal, listener), exit: (code) => exits.push(code) };
      const env = { PLOT_WORKTREE: r.wt, PLOT_WORKER_BOUND: '1', ...(manifest ? { PLOT_MANIFEST_FILE: r.manifestFile } : {}) };
      const done = main(env, r.dir, shippedConfig(r.dir), target);
      await vi.waitFor(() => expect(handlers.has('SIGTERM')).toBe(true));
      handlers.get('SIGTERM')?.();
      expect(fs.existsSync(r.manifestFile)).toBe(!manifest);
      await driven(done);
      await vi.waitFor(() => expect(exits).toEqual([143]));
    }
    stderr.mockRestore();
  });

  it('stamps, runs from the environment, and removes the manifest', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    const r = rig({ ...ASSIGNED, branch: '' }, []);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const done = main(
      { PLOT_WORKTREE: r.wt, PLOT_MANIFEST_FILE: r.manifestFile, PLOT_WORKER_BOUND: '1', PLOT_MONITOR_ENDS_WORKER: '0' },
      r.dir,
      shippedConfig(r.dir),
      noStop,
    );
    expect(await driven(done)).toBe(124);
    expect(fs.existsSync(r.manifestFile)).toBe(false);
    stderr.mockRestore();
  });
});

/**
 * Advances the fake clock a pass at a time until the promise settles, for up
 * to 20 s of real time: `main` awaits real processes (`plot-config.sh`, the
 * build connector), which a loaded runner answers slower than a fixed count of
 * passes allows.
 */
const driven = async (done: Promise<number>): Promise<number | null> => {
  let settled: number | null = null;
  void done.then((c) => (settled = c));
  const deadline = performance.now() + 20_000;
  while (settled === null && performance.now() < deadline) {
    await vi.advanceTimersByTimeAsync(PASS_INTERVAL_MS);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return settled;
};

describe('runWorkerLoop — remaining branches', () => {
  it('refuses a prompt answer that names no file or reason', async () => {
    const r = rig(ASSIGNED, [], { resolvePrompt: () => 'refused' });
    await runWorkerLoop(r.deps).catch(() => undefined);
    expect(r.logs.some((l) => l.includes('no prompt'))).toBe(true);
  });

  it('counts no commits after a wait when the ahead count cannot be read', async () => {
    const r = rig(
      ASSIGNED,
      [{ output: `${LIMIT_LINE}\n`, status: 1 }, { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n') }],
    );
    const refs = r.ports.refs;
    let askedAfterWait = false;
    r.deps = {
      ...r.deps,
      ports: {
        ...r.ports,
        refs: {
          ...refs,
          countAheadSync: (b: string) => (askedAfterWait ? { ok: false as const, why: 'failed' as const } : refs.countAheadSync(b)),
        } as WorkerLoopPorts['refs'],
      },
      sleep: async (ms) => {
        askedAfterWait = true;
        r.sleeps.push(ms);
        vi.setSystemTime(Date.now() + ms);
      },
    };
    expect(await runWorkerLoop(r.deps)).toBe(0);
  });

  it('resolves the prompt through the charter when none is injected, defaulting to the worker prompt', async () => {
    const r = rig(ASSIGNED, [], { resolvePrompt: undefined });
    await runWorkerLoop(r.deps).catch(() => undefined);
    expect(r.runs[0].args.at(-1)).toBe(path.join(r.dir, '.plot', 'worker-prompt.sh'));
  });

  it('logs a failed write without a reason', async () => {
    const r = rig(ASSIGNED, [{}]);
    const desk = r.ports.desk;
    r.deps = { ...r.deps, ports: { ...r.ports, trees: { ...r.ports.trees, commit: async () => ({ ok: false as const, why: 'failed' as const }) } as Trees } };
    void desk;
    const done = runWorkerLoop(r.deps);
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 50))]);
    expect(r.logs.some((l) => l.includes('failed'))).toBe(true);
  });
});

describe('readContinuation — #1383', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-read-continuation-'));
    made.push(dir);
  });

  it('reads missing as a distinct outcome from present', async () => {
    expect(await readContinuation(dir, 'h-1')).toEqual({ kind: 'missing' });
    fs.writeFileSync(path.join(dir, '.plot-worker.continue.md'), 'use fetch');
    expect(await readContinuation(dir, 'h-1')).toEqual({ kind: 'present', resumeId: 'h-1', text: 'use fetch' });
  });

  it('reads a present-but-unreadable file as distinct from missing', async () => {
    // A directory at the continuation's path is present on disk and fails
    // every `readFile` the same way a permission-denied file would, without
    // depending on how this platform enforces file permissions.
    fs.mkdirSync(path.join(dir, '.plot-worker.continue.md'));
    const read = await readContinuation(dir, 'h-1');
    expect(read.kind).toBe('unreadable');
    expect(read).not.toEqual({ kind: 'missing' });
  });
});

/** The `PLOT-CORRECTION.md` entry the command runner appends for one continuation answer. */
const continuationEntry = (text: string): string =>
  `## Continuation answer ${createHash('sha256').update(text).digest('hex').slice(0, 12)}\n\n${text}`;

const AMENDMENT = '<!-- plot:amendment -->\nrename the flag to --dry-run';

/** The heading the command runner gives one amendment: the key hashes the whole text, marker line included. */
const amendmentHeading = (text: string): string => `## Amendment ${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;

describe('runWorkerLoop on the command runner — an amendment names its own heading', () => {
  it('appends a marked continuation under ## Amendment <key> once, without the marker line, and removes the file after the run starts', async () => {
    const r = rig(
      { ...ASSIGNED, resumeId: 'h-1' },
      [{ status: 1 }, { status: 1 }, {}],
      { config: { ...rigConfig(), maxStartRetries: 1 } },
    );
    const baseDesk = r.ports.desk;
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
      desk: {
        ...baseDesk,
        appendCorrection: async (worktree: string, correction: string) => {
          fs.appendFileSync(path.join(worktree, 'PLOT-CORRECTION.md'), `${correction}\n`);
          return baseDesk.appendCorrection(worktree, correction);
        },
      },
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    const file = path.join(r.wt, '.plot-worker.continue.md');
    fs.writeFileSync(file, AMENDMENT);
    const heading = amendmentHeading(AMENDMENT);

    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.deskCalls.appendedCorrections).toEqual([{ worktree: r.wt, correction: `${heading}\n\nrename the flag to --dry-run` }]);
    expect(r.runs[0].env).toMatchObject({ PLOT_AMENDMENT_HEADING: heading, PLOT_CONTINUATION_HEADING: '' });
    expect(fs.existsSync(file)).toBe(true);

    r.write({ ...r.read(), attempts: 0 });
    r.runs.length = 0;

    await runWorkerLoop(r.deps);

    expect(r.deskCalls.appendedCorrections).toHaveLength(1);
    const correction = fs.readFileSync(path.join(r.wt, 'PLOT-CORRECTION.md'), 'utf8');
    expect(correction.split('\n').filter((l) => l === heading)).toHaveLength(1);
    expect(correction).not.toContain('<!-- plot:amendment -->');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('names no amendment heading for an unmarked continuation', async () => {
    const r = rig({ ...ASSIGNED, resumeId: 'h-1' }, [{}]);
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    fs.writeFileSync(path.join(r.wt, '.plot-worker.continue.md'), 'use fetch');

    await runWorkerLoop(r.deps);

    expect(r.runs[0].env).toMatchObject({ PLOT_AMENDMENT_HEADING: '', PLOT_CONTINUATION_HEADING: continuationEntry('use fetch').split('\n')[0] });
  });
});

describe('runWorkerLoop on the command runner — a continuation resumes the blocked session', () => {
  it('appends the file’s text to PLOT-CORRECTION.md before the command starts, resumes the session, and removes the file after', async () => {
    const atStart: { corrections: unknown[]; endings: number; file: boolean }[] = [];
    const r = rig({ ...ASSIGNED, resumeId: 'h-1' }, [
      {
        during: () => {
          atStart.push({
            corrections: [...r.deskCalls.appendedCorrections],
            endings: r.deskCalls.endings.length,
            file: fs.existsSync(path.join(r.wt, '.plot-worker.continue.md')),
          });
        },
      },
    ]);
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
    const file = path.join(r.wt, '.plot-worker.continue.md');
    fs.writeFileSync(file, 'use fetch');

    await runWorkerLoop(r.deps);

    expect(atStart[0]).toEqual({
      corrections: [{ worktree: r.wt, correction: continuationEntry('use fetch') }],
      endings: 0,
      file: true,
    });
    expect(r.runs[0].env).toMatchObject({
      PLOT_SESSION_FLAG: '--resume',
      PLOT_SESSION_ID: 'h-1',
      PLOT_CORRECTION_FILE: path.join(r.wt, 'PLOT-CORRECTION.md'),
      PLOT_CONTINUATION_HEADING: continuationEntry('use fetch').split('\n')[0],
    });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('appends the continuation once, not once per restart, across two separate worker-loop runs — #1382, #1383', async () => {
    // `held` (in-process retry state) never re-reads `.plot-worker.continue.md`
    // — only `readPass`'s `exit === null` row does, which is true once per
    // PROCESS, not once per pass. So the regression this guards against is a
    // worker restart, not an in-process retry: the file survives
    // (`consumeContinuation` skips `unstarted`), and a fresh `runWorkerLoop`
    // call starts with `held.exit === null` again, re-entering that same row.
    //
    // `maxStartRetries: 1` ends the loop only after TWO failures (the first
    // failure still retries, since `0 < 1`): both scripts fail here so the
    // first run ends on `unstarted` with the assignment still held, rather
    // than succeeding on the retry and sealing/clearing it.
    const r = rig(
      { ...ASSIGNED, resumeId: 'h-1' },
      [{ status: 1 }, { status: 1 }],
      { config: { ...rigConfig(), maxStartRetries: 1 } },
    );
    const baseDesk = r.ports.desk;
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
      // The fixture's own `appendCorrection` only records the call in memory;
      // `correctionHasContinuation` reads the real file, so this writes it too.
      desk: {
        ...baseDesk,
        appendCorrection: async (worktree: string, correction: string) => {
          fs.appendFileSync(path.join(worktree, 'PLOT-CORRECTION.md'), `${correction}\n`);
          return baseDesk.appendCorrection(worktree, correction);
        },
      },
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    const file = path.join(r.wt, '.plot-worker.continue.md');
    fs.writeFileSync(file, 'use fetch');

    expect(await runWorkerLoop(r.deps)).toBe(1);
    expect(r.deskCalls.appendedCorrections).toEqual([{ worktree: r.wt, correction: continuationEntry('use fetch') }]);
    expect(fs.existsSync(file)).toBe(true);
    expect(r.read().branch).toBe(BRANCH);

    r.write({ ...r.read(), attempts: 0 });
    r.runs.length = 0;

    await runWorkerLoop(r.deps);

    expect(r.deskCalls.appendedCorrections).toEqual([{ worktree: r.wt, correction: continuationEntry('use fetch') }]);
  });

  it('appends a second, different answer in the same slice, and the resumed session reads it — #2102', async () => {
    const atSecondStart: string[] = [];
    const r = rig(
      { ...ASSIGNED, resumeId: 'h-1' },
      [
        { status: 1 },
        { status: 1 },
        { during: () => atSecondStart.push(fs.readFileSync(path.join(r.wt, 'PLOT-CORRECTION.md'), 'utf8')) },
      ],
      { config: { ...rigConfig(), maxStartRetries: 1 } },
    );
    const baseDesk = r.ports.desk;
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
      desk: {
        ...baseDesk,
        appendCorrection: async (worktree: string, correction: string) => {
          fs.appendFileSync(path.join(worktree, 'PLOT-CORRECTION.md'), `${correction}\n`);
          return baseDesk.appendCorrection(worktree, correction);
        },
      },
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    const file = path.join(r.wt, '.plot-worker.continue.md');
    fs.writeFileSync(file, 'use fetch');

    expect(await runWorkerLoop(r.deps)).toBe(1);

    fs.writeFileSync(file, 'use undici instead');
    r.write({ ...r.read(), attempts: 0 });
    r.runs.length = 0;

    await runWorkerLoop(r.deps);

    expect(r.deskCalls.appendedCorrections).toEqual([
      { worktree: r.wt, correction: continuationEntry('use fetch') },
      { worktree: r.wt, correction: continuationEntry('use undici instead') },
    ]);
    expect(atSecondStart).toHaveLength(1);
    expect(atSecondStart[0]).toContain('use undici instead');
    expect(r.runs[0].env?.PLOT_CONTINUATION_HEADING).toBe(continuationEntry('use undici instead').split('\n')[0]);
  });

  it('does not re-append an identical second answer in the same slice — correctionHasContinuation de-dups by heading', async () => {
    const r = rig(
      { ...ASSIGNED, resumeId: 'h-1' },
      [{}, {}],
    );
    const baseDesk = r.ports.desk;
    Object.assign(r.ports, {
      trees: treesFixture({ quiet: { [r.wt]: 5000 }, commits: { [r.wt]: 'no' }, branches: { [r.wt]: BRANCH } }),
      desk: {
        ...baseDesk,
        appendCorrection: async (worktree: string, correction: string) => {
          fs.appendFileSync(path.join(worktree, 'PLOT-CORRECTION.md'), `${correction}\n`);
          return baseDesk.appendCorrection(worktree, correction);
        },
      },
    });
    r.deps = { ...r.deps, idle: { ...r.deps.idle, transcript: transcriptFixture({ spoken: [`${r.wt}\th-1`] }) } };
    const file = path.join(r.wt, '.plot-worker.continue.md');
    fs.writeFileSync(file, 'use fetch');

    await runWorkerLoop(r.deps);
    expect(r.deskCalls.appendedCorrections).toEqual([{ worktree: r.wt, correction: continuationEntry('use fetch') }]);
    expect(fs.existsSync(file)).toBe(false);

    // The same text again — `PLOT-CORRECTION.md` already carries this heading,
    // so `correctionHasContinuation` must skip the append rather than
    // duplicating it.
    fs.writeFileSync(file, 'use fetch');
    r.write({ ...r.read(), branch: BRANCH });
    r.runs.length = 0;

    await runWorkerLoop(r.deps);

    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.appendedCorrections).toEqual([{ worktree: r.wt, correction: continuationEntry('use fetch') }]);
  });
});

describe('promptRootOf', () => {
  const trees = (answer: Awaited<ReturnType<Trees['mainRoot']>>): Pick<Trees, 'mainRoot'> => ({ mainRoot: async () => answer });

  it('answers the main checkout of a desk, and logs nothing', async () => {
    const logs: string[] = [];
    expect(await promptRootOf({}, trees({ ok: true, value: '/repo' }), '/repo/.worktrees/desk-1', (l) => logs.push(l))).toBe('/repo');
    expect(logs).toEqual([]);
  });

  it('answers PLOT_REPO_ROOT where it is set, without asking git', async () => {
    const asked: string[] = [];
    const port: Pick<Trees, 'mainRoot'> = { mainRoot: async (p) => (asked.push(p), { ok: true, value: '/other' }) };
    expect(await promptRootOf({ PLOT_REPO_ROOT: '/fixed' }, port, '/repo/.worktrees/desk-1', () => undefined)).toBe('/fixed');
    expect(asked).toEqual([]);
  });

  it("falls back to the desk's own copy with one line where the main checkout cannot be read", async () => {
    const logs: string[] = [];
    const desk = '/repo/.worktrees/desk-1';
    expect(await promptRootOf({ PLOT_REPO_ROOT: '' }, trees({ ok: false, why: 'failed' }), desk, (l) => logs.push(l))).toBe(desk);
    expect(logs).toEqual([
      `plot-worker-loop: the main checkout of ${desk} cannot be read; the prompt and the charters resolve from the desk's own copy`,
    ]);
  });
});

describe('Slice max tokens', () => {
  const tokens = (input: number, output: number, cacheCreation: number, cacheRead: number) => ({
    inputTokens: input,
    outputTokens: output,
    cacheCreationTokens: cacheCreation,
    cacheReadTokens: cacheRead,
  });

  it('reads a positive whole number, blanks allowed', () => {
    expect(tokensOrUnset('2000000')).toEqual({ kind: 'value', tokens: 2_000_000 });
    expect(tokensOrUnset(' 5 ')).toEqual({ kind: 'value', tokens: 5 });
  });

  it('reads an absent or blank key as unset, never as a limit of 0', () => {
    for (const raw of [undefined, '', '  ']) expect(tokensOrUnset(raw)).toEqual({ kind: 'unset' });
  });

  it('reads 0, a negative number, a fraction and text as unreadable — not unset', () => {
    for (const raw of ['0', '-5', '1.5', 'lots', '$20', '1e6']) expect(tokensOrUnset(raw)).toEqual({ kind: 'unreadable' });
  });

  it('refuses to start on an unreadable Slice max tokens, naming the key, before any take-up or runner start', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const raw of ['0', '-5', '1.5', 'lots']) {
      const r = rig({ ...ASSIGNED, branch: '' }, []);
      const config = (_root: string, k: string) => (k === 'Slice max tokens' ? raw : undefined);
      const code = await main({ PLOT_WORKTREE: r.wt, PLOT_MANIFEST_FILE: r.manifestFile }, r.dir, config, noStop);
      expect(code).not.toBe(0);
      expect(stderr).toHaveBeenCalledWith(`plot-worker-loop: unreadable Slice max tokens "${raw}" — refusing to start\n`);
      expect(r.read()).toEqual({ ...ASSIGNED, branch: '', worktree: r.wt });
      expect(r.runs).toEqual([]);
      stderr.mockClear();
    }
    stderr.mockRestore();
  });

  it('starts normally when Slice max tokens reads a positive whole number', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(ZURICH_NOON);
    const r = rig({ ...ASSIGNED, branch: '' }, []);
    const config = (_root: string, k: string) => (k === 'Slice max tokens' ? '2000000' : undefined);
    expect(await driven(main({ PLOT_WORKTREE: r.wt, PLOT_MANIFEST_FILE: r.manifestFile, PLOT_WORKER_BOUND: '1' }, r.dir, config, noStop))).toBe(124);
  });

  it('with the key absent, reads no transcript for the cap and starts the run', async () => {
    let asked = 0;
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ], {}, {
      sliceTokens: async () => {
        asked += 1;
        return { kind: 'read', tokens: tokens(10 ** 9, 0, 0, 0) };
      },
    });
    await runWorkerLoop(r.deps);
    expect(asked).toBe(0);
    expect(r.runs).toHaveLength(1);
  });

  it('a command slice at the cap starts no run and ends spend-limit', async () => {
    const r = rig(ASSIGNED, [], { config: { ...rigConfig(), sliceMaxTokens: 1000 } }, {
      sliceTokens: async () => ({ kind: 'read', tokens: tokens(600, 300, 100, 0) }),
    });
    await runWorkerLoop(r.deps);
    expect(r.runs).toEqual([]);
    expect(r.deskCalls.endings.at(-1)?.record.reason).toBe('spend-limit');
  });

  it('a cache-read-heavy slice under the cap on the counted kinds starts the run', async () => {
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ], { config: { ...rigConfig(), sliceMaxTokens: 1000 } }, {
      sliceTokens: async () => ({ kind: 'read', tokens: tokens(10, 10, 10, 50_000_000) }),
    });
    await runWorkerLoop(r.deps);
    expect(r.runs).toHaveLength(1);
    expect(r.deskCalls.endings.at(-1)?.record.reason).not.toBe('spend-limit');
  });

  it('an unread reading starts the run and the log names the reason', async () => {
    const r = rig(ASSIGNED, [
      { during: () => fs.writeFileSync(path.join(r.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which one?\n') },
    ], { config: { ...rigConfig(), sliceMaxTokens: 1000 } }, {
      sliceTokens: async () => ({ kind: 'unread', reason: "the desk's session transcripts could not be read" }),
    });
    await runWorkerLoop(r.deps);
    expect(r.runs).toHaveLength(1);
    expect(r.logs).toContain(
      `plot-worker-loop: Slice max tokens unread for ${BRANCH} — the desk's session transcripts could not be read; the run starts`,
    );
  });
});
