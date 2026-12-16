import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { clockManual, defaultBranchFile, fleetStateIn, stateHomeAtSync } from '@plot-pm/domain/adapters';
import { startChannel } from '@plot-pm/domain/adapters/channel/channel-socket';
import { DEFAULT_BRANCH_VERSION, type DefaultBranchReading } from '@plot-pm/domain/entities/default-branch';

import {
  bindChannelSlot,
  deskRelayOver,
  handOverWorldForRepo,
  indexMonitorOver,
  mergeMemoOver,
  prsBeat,
  queueWorldForRepo,
  relayBeat,
  run,
  startDaemon,
  stopOnSignals,
  writersFor,
  type ChannelSlot,
  type RunSeams,
} from '../../src/server/entry/registryd-main.ts';
import type { TickReport } from '../../src/server/entry/registryd.ts';
import { startFleetClock } from '../../src/shared/fleet-clock.ts';

import type { RunningChannel } from '../../src/shared/channel-socket.js';
import { hostShell } from '@plot-pm/domain/adapters';
import { removeTree } from '../rm-tree.ts';
import { SOCKET_TEMP_ROOT } from '../socket-root.ts';

const emptySlot = (): ChannelSlot => ({ channel: null, indexMonitor: null, deskRelay: null });
const fakeChannel = (): RunningChannel => ({ stop: async () => undefined }) as unknown as RunningChannel;

describe('the prs beat', () => {
  it('reads the PRs, then the default branch, then runs the monitor', async () => {
    const order: string[] = [];
    const slot: ChannelSlot = {
      channel: fakeChannel(),
      indexMonitor: async () => { order.push('indexMonitor'); },
      deskRelay: null,
    };
    await prsBeat(
      { readPrs: async () => { order.push('readPrs'); }, readDefaultBranch: async () => { order.push('readDefaultBranch'); } },
      slot,
    )();
    expect(order).toEqual(['readPrs', 'readDefaultBranch', 'indexMonitor']);
  });

  it('completes with no channel and no retry, running both reads', async () => {
    const order: string[] = [];
    await prsBeat(
      { readPrs: async () => { order.push('readPrs'); }, readDefaultBranch: async () => { order.push('readDefaultBranch'); } },
      emptySlot(),
    )();
    expect(order).toEqual(['readPrs', 'readDefaultBranch']);
  });

  it('retries the bind after the reads and serves the monitor of the channel it bound', async () => {
    const order: string[] = [];
    const slot = emptySlot();
    const published: string[] = [];
    const retry = () =>
      bindChannelSlot(slot, async () => { order.push('open'); return fakeChannel(); }, () => ({
        indexMonitor: async () => { published.push('monitor-over-new-channel'); },
        deskRelay: async () => { published.push('relay-over-new-channel'); },
      }));
    const beat = prsBeat(
      { readPrs: async () => { order.push('readPrs'); }, readDefaultBranch: async () => { order.push('readDefaultBranch'); } },
      slot,
      retry,
    );
    await beat();
    expect(order).toEqual(['readPrs', 'readDefaultBranch', 'open']);
    expect(slot.channel).not.toBeNull();
    // THE RETRY REPLACED THE LIVE BINDING: the monitor of the new channel ran in the same beat.
    expect(published).toEqual(['monitor-over-new-channel']);
    await relayBeat(slot, () => undefined);
    expect(published).toEqual(['monitor-over-new-channel', 'relay-over-new-channel']);
  });

  it('keeps retrying while the bind fails, and stops once it holds a channel', async () => {
    const slot = emptySlot();
    let opens = 0;
    const retry = () =>
      bindChannelSlot(slot, async () => { opens += 1; return opens < 3 ? null : fakeChannel(); }, () => ({
        indexMonitor: null,
        deskRelay: null,
      }));
    const beat = prsBeat({ readPrs: async () => undefined, readDefaultBranch: async () => undefined }, slot, retry);
    await beat();
    await beat();
    expect(slot.channel).toBeNull();
    await beat();
    await beat();
    expect(opens).toBe(3);
    expect(slot.channel).not.toBeNull();
  });
});

describe('bindChannelSlot — the onBound callback (#1526 bullet 3)', () => {
  it('calls onBound once the slot newly holds a channel', async () => {
    const slot = emptySlot();
    const bound: string[] = [];
    const ok = await bindChannelSlot(
      slot,
      async () => fakeChannel(),
      () => ({ indexMonitor: null, deskRelay: null }),
      () => bound.push('bound'),
    );
    expect(ok).toBe(true);
    expect(bound).toEqual(['bound']);
  });

  it('does not call onBound where the open fails', async () => {
    const slot = emptySlot();
    const bound: string[] = [];
    const ok = await bindChannelSlot(
      slot,
      async () => null,
      () => ({ indexMonitor: null, deskRelay: null }),
      () => bound.push('bound'),
    );
    expect(ok).toBe(false);
    expect(bound).toEqual([]);
  });

  it('does not call onBound where the slot already holds a channel', async () => {
    const slot: ChannelSlot = { channel: fakeChannel(), indexMonitor: null, deskRelay: null };
    const bound: string[] = [];
    const ok = await bindChannelSlot(
      slot,
      async () => fakeChannel(),
      () => ({ indexMonitor: null, deskRelay: null }),
      () => bound.push('bound'),
    );
    expect(ok).toBe(true);
    expect(bound).toEqual([]);
  });
});

describe('indexMonitorOver and deskRelayOver — the "has gone over" case (#1526 bullet 4)', () => {
  let dir = '';
  let channel: RunningChannel | undefined;
  afterEach(async () => {
    await channel?.stop();
    channel = undefined;
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
  });

  it('indexMonitorOver clears a published "default branch red" once the reading settles green', async () => {
    dir = mkdtempSync(join(SOCKET_TEMP_ROOT, 'registryd-index-monitor-over-'));
    execFileSync('git', ['init', '--quiet'], { cwd: dir });
    mkdirSync(join(dir, 'docs', 'plans'), { recursive: true });
    channel = await startChannel({ address: join(dir, 'c.sock') });
    const lines: string[] = [];
    const run_ = indexMonitorOver({ repoRoot: dir, scriptDir: dir }, channel, (l) => lines.push(l));

    const red: DefaultBranchReading = {
      v: DEFAULT_BRANCH_VERSION,
      branch: 'main',
      headSha: 'abc',
      head: 'red',
      settled: { sha: 'abc', state: 'red' },
      failingRuns: [],
      headSince: new Date().toISOString(),
      askedAt: new Date().toISOString(),
      at: new Date().toISOString(),
    };
    await defaultBranchFile(dir).write(red);
    await run_();
    expect(channel.findings().some((f) => f.finding === 'default branch red')).toBe(true);
    expect(lines.some((l) => l.includes('index-monitor publish') && l.includes('default branch red'))).toBe(true);

    // THE READING HAS GONE OVER: main settled green, so the finding no longer holds.
    await defaultBranchFile(dir).write({ ...red, head: 'green', settled: { sha: 'abc', state: 'green' } });
    await run_();
    expect(channel.findings().some((f) => f.finding === 'default branch red')).toBe(false);
    expect(lines.some((l) => l.includes('index-monitor clear') && l.includes('default branch red'))).toBe(true);
  });

  it('deskRelayOver clears a published desk finding once the desk log no longer holds it', async () => {
    dir = mkdtempSync(join(SOCKET_TEMP_ROOT, 'registryd-desk-relay-over-'));
    execFileSync('git', ['init', '--quiet'], { cwd: dir });
    execFileSync('git', ['checkout', '-b', 'feature/one', '--quiet'], { cwd: dir });
    writeFileSync(join(dir, 'README.md'), 'x');
    execFileSync('git', ['add', '-A'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'x', '--quiet'], { cwd: dir });
    channel = await startChannel({ address: join(dir, 'c.sock') });
    const lines: string[] = [];
    const run_ = deskRelayOver({ repoRoot: dir, scriptDir: dir }, channel, (l) => lines.push(l));

    const finding = {
      monitor: 'AgentMonitor',
      branch: 'feature/one',
      worktree: dir,
      finding: 'owes a review',
      since: '2026-10-10T09:00:00Z',
      evidence: '4 commits ahead, no PR',
      measuredAt: '2026-10-10T09:05:00Z',
    };
    writeFileSync(join(dir, '.plot-worker.monitor.agent.jsonl'), `${JSON.stringify(finding)}\n`);
    await run_();
    expect(channel.findings().some((f) => f.finding === 'owes a review')).toBe(true);
    expect(lines.some((l) => l.includes('desk-relay publish') && l.includes('owes a review'))).toBe(true);

    // THE DESK LOG HAS GONE OVER: the finding no longer holds.
    writeFileSync(join(dir, '.plot-worker.monitor.agent.jsonl'), '');
    await run_();
    expect(channel.findings().some((f) => f.finding === 'owes a review')).toBe(false);
    expect(lines.some((l) => l.includes('desk-relay clear'))).toBe(true);
  });
});

describe('the desk relay beat', () => {
  it('warns where the relay throws and returns', async () => {
    const warnings: string[] = [];
    await relayBeat({ deskRelay: async () => { throw new Error('socket gone'); } }, (s) => warnings.push(s));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('desk relay failed: socket gone');
  });

  it('does nothing with no relay', async () => {
    const warnings: string[] = [];
    await relayBeat({ deskRelay: null }, (s) => warnings.push(s));
    expect(warnings).toEqual([]);
  });
});

/** A process stand-in that records its signal handlers and its exit code. */
const fakeProc = (argv: string[] = ['node', 'plot-fleetd.mjs'], repoRoot = '/nonexistent') => {
  const handlers = new Map<string, () => void>();
  const exits: number[] = [];
  const proc = {
    argv,
    env: { PLOT_REPO_ROOT: repoRoot },
    cwd: () => repoRoot,
    on: ((name: string, fn: () => void) => {
      handlers.set(name, fn);
    }) as never,
    exit: ((code: number) => {
      exits.push(code);
    }) as never,
  };
  return { proc, handlers, exits };
};

describe('stopping on a signal', () => {
  it.each(['SIGTERM', 'SIGINT'])('flips stop() and settles requested when %s arrives', async (signal) => {
    const { proc, handlers, exits } = fakeProc();
    const stop = stopOnSignals(proc);
    expect(stop()).toBe(false);
    handlers.get(signal)?.();
    expect(stop()).toBe(true);
    await expect(stop.requested).resolves.toBeUndefined();
    expect(exits).toEqual([]);
  });

  it.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ])('exits at once with %s on a second signal', (signal, code) => {
    const { proc, handlers, exits } = fakeProc();
    stopOnSignals(proc);
    handlers.get(signal)?.();
    handlers.get(signal)?.();
    expect(exits).toEqual([code]);
  });
});

/** A completed supervision tick with nothing decided. */
const completedTick = (): TickReport => ({
  startedAt: 0,
  costMs: 1,
  agents: 0,
  incomplete: '',
  handOver: null,
  decision: {
    outcome: 'decided',
    workflow: 'supervise',
    writes: [],
    detail: { agents: [], left: [], reaping: [], correcting: [], needingAPerson: [], deferred: [], unclaimed: [] },
  },
});

/** Lets every pending promise callback run. */
const settle = async (turns = 5): Promise<void> => {
  for (let i = 0; i < turns; i += 1) await new Promise((r) => setImmediate(r));
};

/** Fires one PR beat (every twelfth beat of the fleet clock) and lets it finish. */
const prBeat = async (clock: ReturnType<typeof clockManual>): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    clock.advance(1);
    await settle(1);
  }
  await settle();
};

/** A flag the test sets, with the `requested` promise `stopOnSignals` gives. */
const manualStop = () => {
  let stopped = false;
  let resolve: () => void = () => undefined;
  const requested = new Promise<void>((r) => {
    resolve = r;
  });
  const flag = Object.assign(() => stopped, { requested });
  return {
    flag,
    set: () => {
      stopped = true;
      resolve();
    },
  };
};

describe('run — the loop wiring', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'registryd-run-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** The seams every run test shares: no scan, no host read, no socket. */
  const quiet = (events: string[], overrides: Partial<RunSeams> = {}): RunSeams => ({
    clock: clockManual(0),
    scan: async () => undefined,
    readPrs: async () => undefined,
    readDefaultBranch: async () => undefined,
    openChannel: (async () => ({
      stop: async () => {
        events.push('channel-stop');
      },
    })) as never,
    overChannel: () => ({
      indexMonitor: null,
      deskRelay: async () => {
        events.push('relay');
      },
    }),
    ...overrides,
  });

  it('runs the relay after a completed tick and after a failed tick', async () => {
    const events: string[] = [];
    const stop = manualStop();
    let ticks = 0;
    const code = await run(
      [],
      dir,
      () => undefined,
      async () => {
        events.push('sleep');
        if (events.filter((e) => e === 'sleep').length === 2) stop.set();
      },
      stop.flag,
      () => undefined,
      dir,
      quiet(events, {
        tick: async () => {
          ticks += 1;
          events.push(ticks === 1 ? 'tick-ok' : 'tick-throws');
          if (ticks === 1) return completedTick();
          throw new Error('host gone');
        },
      }),
    );
    expect(code).toBe(0);
    expect(events).toEqual(['tick-ok', 'relay', 'sleep', 'tick-throws', 'relay', 'sleep', 'channel-stop']);
  });

  it('runs no scan beat under --once, so the automatic writes and their merge never run', async () => {
    const events: string[] = [];
    const clock = clockManual(0);
    let scans = 0;
    await run(
      ['--once'],
      dir,
      () => undefined,
      async () => {
        await prBeat(clock);
      },
      () => true,
      () => undefined,
      dir,
      quiet(events, {
        clock,
        tick: async () => completedTick(),
        scan: async () => {
          scans += 1;
        },
      }),
    );
    expect(scans).toBe(0);
  });

  it('retries a failed bind on a later PR beat, reads the default branch there, and stops the channel it bound', async () => {
    const events: string[] = [];
    const warnings: string[] = [];
    const clock = clockManual(0);
    const stop = manualStop();
    let opens = 0;
    const code = await run(
      [],
      dir,
      () => undefined,
      async () => {
        await prBeat(clock);
        stop.set();
      },
      stop.flag,
      (s) => warnings.push(s),
      dir,
      quiet(events, {
        clock,
        tick: async () => completedTick(),
        readDefaultBranch: async () => {
          events.push('read-default-branch');
        },
        openChannel: (async () => {
          opens += 1;
          if (opens === 1) throw new Error('address in use');
          return {
            stop: async () => {
              events.push('channel-stop');
            },
          };
        }) as never,
      }),
    );
    expect(code).toBe(0);
    expect(opens).toBe(2);
    expect(warnings.filter((w) => w.includes('the channel could not start'))).toHaveLength(1);
    // THE RETRY'S SUCCESS IS LOGGED (#1526 bullet 3): a late bind on a PR beat
    // is otherwise invisible in --once/daemon output.
    expect(warnings.filter((w) => w.includes('channel bound'))).toHaveLength(1);
    expect(events).toContain('read-default-branch');
    expect(events.at(-1)).toBe('channel-stop');
  });

  it('warns where the monitor throws on the PR beat', async () => {
    const events: string[] = [];
    const warnings: string[] = [];
    const clock = clockManual(0);
    const stop = manualStop();
    await run(
      [],
      dir,
      () => undefined,
      async () => {
        await prBeat(clock);
        stop.set();
      },
      stop.flag,
      (s) => warnings.push(s),
      dir,
      quiet(events, {
        clock,
        tick: async () => completedTick(),
        overChannel: () => ({
          indexMonitor: async () => {
            throw new Error('monitor blew up');
          },
          deskRelay: null,
        }),
      }),
    );
    expect(warnings).toContain('plot-fleetd: pr-reader failed: monitor blew up\n');
  });

  it('returns well before the interval when a stop arrives during the wait', async () => {
    const events: string[] = [];
    const stop = manualStop();
    const started = Date.now();
    let entered: () => void = () => undefined;
    const waiting = new Promise<void>((r) => {
      entered = r;
    });
    const pending = run(
      [],
      dir,
      () => undefined,
      () => {
        entered();
        return new Promise<void>(() => undefined);
      },
      stop.flag,
      () => undefined,
      dir,
      quiet(events, { tick: async () => completedTick() }),
    );
    await waiting;
    stop.set();
    expect(await pending).toBe(0);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(events.at(-1)).toBe('channel-stop');
  });

  it('skips the wait when the stop arrives during the tick', async () => {
    const events: string[] = [];
    const stop = manualStop();
    let sleeps = 0;
    const code = await run(
      [],
      dir,
      () => undefined,
      async () => {
        sleeps += 1;
      },
      stop.flag,
      () => undefined,
      dir,
      quiet(events, {
        tick: async () => {
          stop.set();
          return completedTick();
        },
      }),
    );
    expect(code).toBe(0);
    expect(sleeps).toBe(0);
  });
});

describe('run — the PR reader\'s failure reaches the bridge', () => {
  let root = '';
  afterEach(() => {
    vi.unstubAllEnvs();
    removeTree(root);
  });

  /**
   * A repository and a scripts directory: `plot-host.sh` refuses `pr-list`. The scan
   * walks the seeded repository in process; no scan script runs.
   */
  const fixture = () => {
    root = mkdtempSync(join(tmpdir(), 'registryd-pr-error-'));
    const repo = join(root, 'repo');
    const scripts = join(root, 'scripts');
    mkdirSync(repo);
    mkdirSync(scripts);
    // The scan walks the repository in process, so it needs a default branch on
    // an origin to resolve: one empty commit pushed to a bare remote.
    const origin = join(root, 'origin.git');
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: repo });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '--allow-empty', '-m', 'seed'], { cwd: repo });
    execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: repo });
    execFileSync('git', ['push', '--quiet', 'origin', 'main'], { cwd: repo });
    execFileSync('git', ['fetch', '--quiet', 'origin'], { cwd: repo });
    vi.stubEnv('PLOT_PR_INDEX_HOME', join(root, 'pr-index'));
    vi.stubEnv('PLOT_BUDGET_HOME', join(root, 'budget'));
    const reading = JSON.stringify({
      kind: 'reading',
      reading: {
        main: 'main', head: 'abc1234', plans: [],
        summary: {
          plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0,
          waiting: 0, prereq_missing: 0, host: 'unknown',
        },
      },
    });
    writeFileSync(
      join(scripts, 'plot-host.sh'),
      '#!/usr/bin/env bash\ncase "$1" in\n  backend) echo github ;;\n'
      + '  pr-list) echo "the host is unreachable" >&2; exit 3 ;;\nesac\nexit 0\n',
    );
    writeFileSync(join(scripts, 'plot-fleet-scan.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' ${JSON.stringify(reading)}\n`);
    for (const helper of ['plot-config.sh', 'plot-plan-meta.sh']) {
      writeFileSync(join(scripts, helper), '#!/usr/bin/env bash\nexit 0\n');
    }
    for (const f of ['plot-host.sh', 'plot-fleet-scan.sh', 'plot-config.sh', 'plot-plan-meta.sh']) chmodSync(join(scripts, f), 0o755);
    // `run` resolves its scripts directory as the parent of `here`.
    return { repo, here: join(scripts, 'entry') };
  };

  it('bridges the sentence the real PR reader holds after a refused pr-list', async () => {
    const { repo, here } = fixture();
    const clock = clockManual(0);
    const stop = manualStop();
    const state = fleetStateIn(stateHomeAtSync(repo));
    const bridgedError = async (): Promise<string | null> => {
      const read = await state.read();
      return read.ok && read.value !== null ? read.value.prError : null;
    };
    let seen: string | null = null;
    const code = await run(
      [],
      here,
      () => undefined,
      async () => {
        // Beats until a scan has run after the PR beat. The PR read and the scan
        // both spawn real scripts, so each beat waits for them in real time.
        for (let beat = 0; beat < 200 && seen === null; beat += 1) {
          clock.advance(1);
          await new Promise((r) => setTimeout(r, 50));
          seen = await bridgedError();
        }
        stop.set();
      },
      stop.flag,
      () => undefined,
      repo,
      {
        clock,
        // A degraded watch leaves the tick on `--interval`, which this test's sleep drives.
        watch: { arm: () => ({ degraded: true, close: () => undefined }) },
        tick: async () => completedTick(),
        readDefaultBranch: async () => undefined,
        openChannel: (async () => ({ stop: async () => undefined })) as never,
        overChannel: () => ({ indexMonitor: null, deskRelay: null }),
      },
    );
    expect(code).toBe(0);
    expect(seen).toContain('the host is unreachable');
  }, 30_000);
});

describe('startDaemon — the process entry', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'registryd-daemon-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('ends on SIGTERM during the 60 s wait, well before it elapses', async () => {
    const { proc, handlers, exits } = fakeProc(['node', 'plot-fleetd.mjs', '--interval', '60'], dir);
    const events: string[] = [];
    let ticked: () => void = () => undefined;
    const firstTick = new Promise<void>((r) => {
      ticked = r;
    });
    const started = Date.now();
    const pending = startDaemon(proc, dir, () => undefined, () => undefined, {
      clock: clockManual(0),
      scan: async () => undefined,
      readPrs: async () => undefined,
      readDefaultBranch: async () => undefined,
      openChannel: (async () => ({
        stop: async () => {
          events.push('channel-stop');
        },
      })) as never,
      overChannel: () => ({ indexMonitor: null, deskRelay: null }),
      // A THROWING TICK reaches the wait with no spawn in between, so the
      // signal below arrives while the 60 s wait runs.
      tick: async () => {
        ticked();
        throw new Error('host gone');
      },
    });
    await firstTick;
    await settle(20);
    expect(handlers.has('SIGTERM')).toBe(true);
    handlers.get('SIGTERM')?.();
    const code = await Promise.race([
      pending,
      new Promise<string>((r) => setTimeout(() => r('still waiting'), 5_000)),
    ]);
    expect(code).toBe(0);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(events).toEqual(['channel-stop']);
    expect(exits).toEqual([]);
  });
});

describe('a swallowed subscriber throw', () => {
  it('warns with the subscriber name and the reason, and the clock keeps running', async () => {
    const clock = clockManual(0);
    const warnings: string[] = [];
    let scans = 0;
    startFleetClock(
      clock,
      { scan: async () => { scans += 1; }, prs: async () => { throw new Error('monitor blew up'); } },
      (s) => warnings.push(s),
    );
    for (let i = 0; i < 12; i += 1) {
      clock.advance(1);
      await new Promise((r) => setImmediate(r));
    }
    expect(scans).toBe(12);
    expect(warnings).toEqual(['plot-fleetd: pr-reader failed: monitor blew up\n']);
  });
});

describe('the queue world holds on a settled-red default branch', () => {
  const reading = (askedAt: string): DefaultBranchReading => ({
    v: DEFAULT_BRANCH_VERSION,
    branch: 'main',
    headSha: 'abc',
    head: 'red',
    settled: { sha: 'abc', state: 'red' },
    failingRuns: [],
    headSince: askedAt,
    askedAt,
    at: askedAt,
  });
  const iso = (agoMs: number) => new Date(Date.now() - agoMs).toISOString();
  const held = async (file: DefaultBranchReading | null): Promise<boolean> => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-wiring-'));
    try {
      execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
      const home = stateHomeAtSync(dir);
      if (!('home' in home)) throw new Error(`no state home under ${dir}`);
      if (file !== null) await defaultBranchFile(home.home).write(file);
      return await queueWorldForRepo(dir, dir, { calls: 0 }).defaultBranchRed();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('holds on a red reading within Checks wait (default 3600 s)', async () => {
    expect(await held(reading(iso(60_000)))).toBe(true);
  });

  it('holds nothing on a red reading older than Checks wait', async () => {
    expect(await held(reading(iso(2 * 3_600_000)))).toBe(false);
  });

  it('holds nothing with no file', async () => {
    expect(await held(null)).toBe(false);
  });
});

describe('the writers for a mode', () => {
  const capture = () => {
    const lines: string[] = [];
    return { lines, stream: { write: (text: string) => lines.push(text) } };
  };

  it('sends --once to stdout and stderr and opens no log', () => {
    const stdout = capture();
    const stderr = capture();
    const opened: string[] = [];
    const writers = writersFor(['--once'], '/logs', { stdout: stdout.stream, stderr: stderr.stream }, (path) => {
      opened.push(path);
      return { write: () => undefined };
    });
    writers.out('tick\n');
    writers.err('held\n');
    expect(stdout.lines).toEqual(['tick\n']);
    expect(stderr.lines).toEqual(['held\n']);
    expect(opened).toEqual([]);
  });

  it('sends the looping daemon to fleetd.log and fleetd.err and not to the terminal', () => {
    const stdout = capture();
    const stderr = capture();
    const logs = new Map<string, string[]>();
    const writers = writersFor(['--start-agents'], '/logs', { stdout: stdout.stream, stderr: stderr.stream }, (path) => {
      const lines: string[] = [];
      logs.set(path, lines);
      return { write: (text: string) => lines.push(text) };
    });
    writers.out('tick\n');
    writers.err('held\n');
    expect(logs.get('/logs/fleetd.log')).toEqual(['tick\n']);
    expect(logs.get('/logs/fleetd.err')).toEqual(['held\n']);
    expect(stdout.lines).toEqual([]);
    expect(stderr.lines).toEqual([]);
  });
});

describe('the hand-over world asks the host past a held merge reading', () => {
  it('asks the host on every call while the memo holds not-merged, and answers landed once the host says merged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'registryd-hand-over-'));
    try {
      const log = join(dir, 'calls.log');
      const answer = join(dir, 'answer');
      writeFileSync(answer, 'not-merged\n');
      writeFileSync(join(dir, 'plot-host.sh'), `#!/usr/bin/env bash\necho "$*" >> '${log}'\ncat '${answer}'\n`);
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      const calls = () => readFileSync(log, 'utf8').trim().split('\n').length;

      const memo = mergeMemoOver(hostShell({ repoRoot: dir, scriptDir: dir }));
      expect(await memo.ask('feature/one')).toEqual({ ok: true, value: 'not-merged' });
      expect(calls()).toBe(1);

      const handOver = handOverWorldForRepo(dir, dir);
      expect(await handOver.queuedHasLanded('feature/one')).toBe('not-landed');
      expect(calls()).toBe(2);
      writeFileSync(answer, 'merged\n');
      expect(await handOver.queuedHasLanded('feature/one')).toBe('landed');
      expect(calls()).toBe(3);

      memo.clear();
      expect(await memo.ask('feature/one')).toEqual({ ok: true, value: 'not-merged' });
      expect(calls()).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
