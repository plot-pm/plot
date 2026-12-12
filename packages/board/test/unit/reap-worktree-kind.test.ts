import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answered, failed, type ContinueLockReading, type PortResult } from '@plot-pm/domain';
import type { Processes, Trees, Worktree } from '@plot-pm/domain';
import { runWorktreeKind, type Context } from '../../src/server/entry/reap.ts';

/**
 * What the worktree kind keeps. Each case is a desk the reaper must not remove
 * because work or a live loop is still there.
 */

let root: string;
let desk: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'reap-wt-'));
  desk = path.join(root, 'desk');
  mkdirSync(desk);
  writeFileSync(path.join(desk, '.plot-worker.pid'), '999999999\n');
});

afterEach(() => {
  rmSync(path.join(root), { recursive: true, force: true });
});

/**
 * Makes the desk a git repository with one commit, so its HEAD reads. A desk
 * whose tip cannot be read is kept as `tip-unread`, never reaped.
 */
const deskIsARepository = (): void => {
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
      { cwd: desk, stdio: 'pipe' },
    );
  git('init', '--quiet');
  git('add', '-A');
  git('commit', '--quiet', '--allow-empty', '-m', 'desk');
};

const tree = (): Worktree => ({
  path: desk,
  branch: 'feature/desk-a',
  detached: false,
  isMain: false,
  clean: false,
  agentSession: null,
  prunable: false,
});

/** `kill -0` on this machine, as the processes adapter answers it. */
const pidAnswers = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const idleProcesses = {
  workerState: async () => answered({ state: 'none', pid: '' }),
  isAlive: async (pid: number) => answered(pidAnswers(pid)),
} as unknown as Processes;

const ctxFor = (
  markers: readonly string[],
  dirty: readonly string[],
  lock: PortResult<ContinueLockReading> = answered({ held: false }),
): Context =>
  ({
    repoRoot: root,
    invokedFrom: root,
    scriptDir: '/nowhere',
    refs: { contains: async () => answered('yes'), commitSubjects: async () => answered([]) },
    host: { prMerged: async () => answered('merged'), prMergedHeads: async () => answered([]) },
    scripts: {},
    trees: {
      list: async () => answered([tree()]),
      markers: async () => answered(markers),
      dirtyPathsWithStatus: async () => answered(dirty),
      continueLock: async () => lock,
      unpushedCommits: async () => answered([]),
      unpushedPatches: async () => answered([]),
    } as unknown as Trees,
    processes: idleProcesses,
    fetch: async () => undefined,
  }) as unknown as Context;

const reapArgs = { dryRun: true, yes: false, max: 0, sweepTemp: false };
const dryRunMode = { kind: 'dry-run' as const };

const reapOutput = async (ctx: Context, manifestDir = path.join(root, 'agents')): Promise<string> => {
  const lines: string[] = [];
  await runWorktreeKind(ctx, reapArgs, dryRunMode, 'main', manifestDir, '', (s) => lines.push(s));
  return lines.join('');
};

describe('runWorktreeKind', () => {
  it('reaps a merged, clean desk whose recorded pids are all dead', async () => {
    deskIsARepository();
    expect(await reapOutput(ctxFor([], []))).toContain('would');
  });

  it('keeps a desk whose manifest pid names a live loop while no agent runs', async () => {
    const manifestDir = path.join(root, 'agents');
    mkdirSync(manifestDir);
    writeFileSync(path.join(manifestDir, 'a.json'), JSON.stringify({ worktree: desk, pid: String(process.pid), wrapperPid: '' }));

    const out = await reapOutput(ctxFor([], []), manifestDir);

    expect(out).toContain(`worker alive (pid ${process.pid})`);
  });

  it('keeps a merged, clean desk whose continue lock is held, naming the holder and the time left', async () => {
    const out = await reapOutput(ctxFor([], [], answered({ held: true, pid: 4242, expiresInMs: 41_200 })));

    expect(out).toContain('keep');
    expect(out).toContain('continue lock held by pid 4242, expires in 42 s');
    expect(out).not.toContain('would');
  });

  it('keeps a merged, clean desk whose continue lock cannot be read', async () => {
    const out = await reapOutput(ctxFor([], [], failed()));

    expect(out).toContain('keep');
    expect(out).toContain('continue lock unread');
    expect(out).not.toContain('would');
  });

  it('reads a live wrapper in .plot-worker.pid with no agent under it as no loop', async () => {
    writeFileSync(path.join(desk, '.plot-worker.pid'), `${process.pid}\n`);
    deskIsARepository();

    expect(await reapOutput(ctxFor([], []))).toContain('would');
  });

  it("keeps a desk whose manifest names a live wrapperPid", async () => {
    const manifestDir = path.join(root, 'agents');
    mkdirSync(manifestDir);
    writeFileSync(
      path.join(manifestDir, 'a.json'),
      JSON.stringify({ worktree: desk, pid: '999999999', wrapperPid: String(process.pid) }),
    );

    const out = await reapOutput(ctxFor([], []), manifestDir);

    expect(out).toContain(`worker alive (pid ${process.pid})`);
  });

  it('keeps a desk with edits to a tracked file whose name contains PLOT-BLOCKED', async () => {
    const out = await reapOutput(ctxFor([], [' M docs/PLOT-BLOCKED-notes.md']));

    expect(out).toContain('uncommitted: ');
    expect(out).toContain('PLOT-BLOCKED-notes.md');
  });

  it('does not read a PLOT-BLOCKED-notes.md at the desk root as the marker', async () => {
    deskIsARepository();
    const out = await reapOutput(ctxFor(['PLOT-BLOCKED-notes.md'], []));

    expect(out).not.toContain('PLOT-BLOCKED marker');
    expect(out).toContain('would');
  });

  it('still reads the root PLOT-BLOCKED.md as a marker and keeps the desk', async () => {
    // The desk is no repository, so the marker's commit count cannot be read and
    // the desk is kept; a regression to "no marker" would reap it instead.
    const out = await reapOutput(ctxFor(['PLOT-BLOCKED.md'], ['?? PLOT-BLOCKED.md']));

    expect(out).toContain('keep');
    expect(out).not.toContain('would');
  });

  it('prints a keep row for a tree outside the worktree root with no worker pid, and counts nothing', async () => {
    rmSync(path.join(desk, '.plot-worker.pid'));
    const lines: string[] = [];

    const counters = await runWorktreeKind(
      ctxFor([], []),
      reapArgs,
      dryRunMode,
      'main',
      path.join(root, 'agents'),
      path.join(root, 'elsewhere'),
      (s) => lines.push(s),
    );

    const out = lines.join('');
    expect(out).toContain('keep');
    expect(out).toContain('not a dispatch tree');
    expect(counters.kept).toBe(0);
    expect(counters.unplaced).toBe(0);
  });

  it('keeps a desk whose tip cannot be read in act-scoped mode, and removes nothing', async () => {
    // The desk is no git repository, so its HEAD does not read.
    let removed = 0;
    const base = ctxFor([], []) as unknown as { trees: Record<string, unknown> };
    const ctx = {
      ...base,
      trees: {
        ...base.trees,
        removeOnly: async () => {
          removed += 1;
          return answered(undefined);
        },
        prune: async () => answered(undefined),
      },
    } as unknown as Context;
    const lines: string[] = [];

    const counters = await runWorktreeKind(
      ctx,
      { ...reapArgs, dryRun: false, yes: true },
      { kind: 'act-scoped', branches: new Set(['feature/desk-a']) },
      'main',
      path.join(root, 'agents'),
      '',
      (s) => lines.push(s),
    );

    const out = lines.join('');
    expect(out).toContain('keep');
    expect(out).toContain('the tip could not be read — tip-unread; check git rev-parse HEAD');
    expect(removed).toBe(0);
    expect(counters.reap).toBe(0);
  });
});
