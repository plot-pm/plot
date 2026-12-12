import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeImplementHolder, encodeImplementHolder, type ImplementHolder } from '@plot-pm/domain';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';
import { boardRunsSettled } from '../../src/shared/board-run.ts';
import { IMPLEMENT_COMMAND_KEY, implementLockPath, liveCheckoutRuns, startImplement } from '../../src/shared/implement-run.ts';
import { removeTree as rmTree } from '../rm-tree.mjs';

// Reproduction + regression test for the 2026-10-20 incident
// (docs/plans/2026-10-24-implement-leaves-the-main-checkout-on.md): an
// `/api/implement` run's agent process is spawned `cwd`'d directly into the
// main checkout with no branch isolation, so an agent that checks out a
// slice branch (whether or not `--brief-only` tells it to) leaves the
// checkout there once it ends — on EVERY exit path, not only success.
//
// Each fragment below runs a REAL `git checkout` to a slice branch, so the
// "it moved the checkout" half of this test is a genuine reproduction, not a
// simulation. What's asserted is that `startImplement` restores the tree to
// the branch it found checked out BEFORE the run, regardless of how the run
// ended.

const SLUG = 'a-plan-the-checkout-restores-for';

const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });

let tmp: string;
let repo: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-implement-checkout-'));
  repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(repo, 'README.md'), 'estate\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'init');
});

afterEach(async () => {
  await boardRunsSettled();
  rmTree(tmp);
});

const configured =
  (command: string) =>
  (_opts: unknown, key: string, fallback: string): string =>
    key === IMPLEMENT_COMMAND_KEY ? command : fallback;

const opts = () => ({ repoRoot: repo, scriptsDir: path.resolve(__dirname, '../../../../skills/plot/scripts') });

/** The two-half assertion `main-checkout-writers.test.mjs` uses, plus the branch check this slice adds. */
const assertRestored = (label: string): void => {
  const porcelain = git(repo, 'status', '--porcelain');
  expect(porcelain, `${label}: checkout is not clean:\n${porcelain}`).toBe('');
  expect(() => git(repo, 'diff', 'HEAD', '--quiet'), `${label}: HEAD's tree does not match the working tree`).not.toThrow();
  const branch = git(repo, 'branch', '--show-current').trim();
  expect(branch, `${label}: checkout was left on the wrong branch`).toBe('main');
};

describe('startImplement restores the checkout', () => {
  it('restores main after a run that checks out a slice branch and succeeds', async () => {
    // The trailing `; :` consumes the prompt `agentRunCommand` appends as a
    // positional argument, the same way `claude -p` consumes its own prompt
    // without passing it through to a git command it runs internally.
    const fragment = 'git checkout -qb bug/some-slice ; :';
    const exitCodes: number[] = [];
    const started = startImplement(opts(), SLUG, fragment, (code) => exitCodes.push(code), configured(fragment));
    expect(started).toHaveProperty('log');

    await vi.waitFor(() => expect(exitCodes).toHaveLength(1), { timeout: 10_000 });
    expect(exitCodes[0]).toBe(0);
    await boardRunsSettled();

    assertRestored('success path');
  });

  it('restores main after a run that checks out a slice branch and then fails', async () => {
    const fragment = 'git checkout -qb bug/some-other-slice ; false';
    const exitCodes: number[] = [];
    const started = startImplement(opts(), SLUG, fragment, (code) => exitCodes.push(code), configured(fragment));
    expect(started).toHaveProperty('log');

    await vi.waitFor(() => expect(exitCodes).toHaveLength(1), { timeout: 10_000 });
    expect(exitCodes[0]).not.toBe(0);
    await boardRunsSettled();

    assertRestored('failure path');
  });

  it('restores main after a run that checks out a slice branch and is killed mid-flight, as a bound timeout kills it', async () => {
    // `IMPLEMENT_TIMEOUT_MS` is five real minutes and is not an injectable
    // parameter of `startImplement` — waiting it out is not a reasonable
    // unit test. The timeout bound ends a run the SAME way this test does:
    // `boundedRunProcess` kills the child's process tree on its timer
    // (bounded-run-process.ts), landing in the identical `onEnd` callback as
    // every other ending (board-run.ts's `finish`). Killing the agent here
    // mid-checkout exercises that exact callback with a run that never
    // reached its own `git checkout`'s matching completion — an authentic
    // "ended uncleanly while on a slice branch" case, which is what a bound
    // kill produces in production.
    const fragment = 'git checkout -qb bug/killed-slice; sleep 30 ; :';
    const exitCodes: number[] = [];
    const started = startImplement(opts(), SLUG, fragment, (code) => exitCodes.push(code), configured(fragment));
    expect(started).toHaveProperty('log');

    const lockPath = implementLockPath(repo, SLUG);
    await vi.waitFor(
      () => {
        const holder = decodeImplementHolder(fs.readFileSync(lockPath, 'utf8'));
        expect(holder?.agent?.pid).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    const holder = decodeImplementHolder(fs.readFileSync(lockPath, 'utf8'));
    const agentPid = holder?.agent?.pid;
    expect(agentPid).toBeTruthy();

    // Give the agent's shell time to run its checkout before it is killed.
    await vi.waitFor(
      () => {
        const branch = git(repo, 'branch', '--show-current').trim();
        expect(branch).toBe('bug/killed-slice');
      },
      { timeout: 10_000 },
    );

    if (agentPid !== undefined) process.kill(agentPid, 'SIGKILL');

    await vi.waitFor(() => expect(exitCodes).toHaveLength(1), { timeout: 10_000 });
    await boardRunsSettled();

    assertRestored('killed mid-flight (bound-equivalent) path');
  });
});

/** Writes a lock for `slug` that this test process holds, as a sibling run's lock reads. */
const holdSiblingLock = (slug: string, over: Partial<ImplementHolder> = {}): string => {
  const lock = implementLockPath(repo, slug);
  const startedAt = processProbeSystem().startedAt(process.pid) ?? Date.now();
  fs.writeFileSync(
    lock,
    encodeImplementHolder({ pid: process.pid, startedAt, pgid: null, at: Date.now(), agent: null, run: 'implement', tree: repo, ...over }),
  );
  return lock;
};

/** The lock a detached run leaves: its agent, here this test process, is the holder. */
const detachedHolder = (): Partial<ImplementHolder> => {
  const startedAt = processProbeSystem().startedAt(process.pid) ?? Date.now();
  return { agent: { pid: process.pid, startedAt } };
};

const branchOf = (): string => git(repo, 'branch', '--show-current').trim();

/** Runs `fragment` for `slug` and resolves with its log once the run has ended. */
const runToEnd = async (slug: string, fragment: string, whileStarted: () => void = () => undefined): Promise<string> => {
  const exitCodes: number[] = [];
  const started = startImplement(opts(), slug, fragment, (code) => exitCodes.push(code), configured(fragment));
  if (!('log' in started)) throw new Error(`run did not start: ${started.failure.detail}`);
  whileStarted();
  await vi.waitFor(() => expect(exitCodes).toHaveLength(1), { timeout: 10_000 });
  await boardRunsSettled();
  return fs.readFileSync(started.log, 'utf8');
};

describe('startImplement restores only its own move', () => {
  it('counts a live lock of another plan and leaves out its own', () => {
    holdSiblingLock('plan-b');
    expect(liveCheckoutRuns(repo, 'plan-a')).toBe(1);
    expect(liveCheckoutRuns(repo, 'plan-b')).toBe(0);
  });

  it('leaves out a brief run and a detached run, which never settle the checkout', () => {
    holdSiblingLock('plan-b', { run: 'brief' });
    holdSiblingLock('plan-c', detachedHolder());
    expect(liveCheckoutRuns(repo, 'plan-a')).toBe(0);
  });

  it('restores its starting branch while only a brief run and a detached run hold the checkout', async () => {
    holdSiblingLock('plan-b', { run: 'brief' });
    holdSiblingLock('plan-c', detachedHolder());
    const log = await runToEnd('plan-a', 'git checkout -qb bug/a ; :');
    expect(branchOf()).toBe('main');
    expect(log).toContain('checkout: found bug/a, restored main');
  });

  it('leaves the restore to the sibling run that ends last', async () => {
    const go = path.join(tmp, 'go');
    const waiting = `while [ ! -f '${go}' ]; do sleep 0.1; done ; :`;
    const siblingCodes: number[] = [];
    const sibling = startImplement(opts(), 'plan-b', waiting, (code) => siblingCodes.push(code), configured(waiting));
    if (!('log' in sibling)) throw new Error(`sibling did not start: ${sibling.failure.detail}`);
    // Not `runToEnd`: `boardRunsSettled` would wait for the sibling too. The
    // checkout is settled before `onExit` is called.
    const moving = 'git checkout -qb bug/a ; :';
    const codes: number[] = [];
    const run = startImplement(opts(), 'plan-a', moving, (code) => codes.push(code), configured(moving));
    if (!('log' in run)) throw new Error(`run did not start: ${run.failure.detail}`);
    await vi.waitFor(() => expect(codes).toHaveLength(1), { timeout: 10_000 });
    expect(branchOf()).toBe('bug/a');
    expect(fs.readFileSync(run.log, 'utf8')).toContain('checkout: found bug/a, kept (another-run)');
    fs.writeFileSync(go, '');
    await vi.waitFor(() => expect(siblingCodes).toHaveLength(1), { timeout: 10_000 });
    await boardRunsSettled();
    expect(branchOf()).toBe('main');
    expect(fs.readFileSync(sibling.log, 'utf8')).toContain('checkout: found bug/a, restored main');
  });

  it('keeps the checkout on its move while a sibling run holds the same checkout', async () => {
    let sibling = '';
    const log = await runToEnd('plan-a', 'git checkout -qb bug/a ; :', () => {
      sibling = holdSiblingLock('plan-b');
    });
    expect(branchOf()).toBe('bug/a');
    expect(log).toContain('checkout: found bug/a, kept (another-run)');
    fs.rmSync(sibling, { force: true });
  });

  it('restores the default branch for a run that started on a sibling run\'s move', async () => {
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    git(repo, 'checkout', '-qb', 'bug/a');
    const sibling = holdSiblingLock('plan-a');
    const log = await runToEnd('plan-b', ':', () => fs.rmSync(sibling, { force: true }));
    expect(branchOf()).toBe('main');
    expect(log).toContain('checkout: found bug/a, restored main');
  });

  it('names git\'s reason in the log when the restore is refused', async () => {
    const fragment = 'git checkout -qb bug/x && echo changed > README.md && git commit -qam x && echo dirty > README.md ; :';
    const log = await runToEnd('plan-a', fragment);
    expect(branchOf()).toBe('bug/x');
    expect(log).toMatch(/checkout: could not restore main: .*local changes/);
  });
});
