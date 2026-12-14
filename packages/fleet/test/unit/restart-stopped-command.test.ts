import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fleetStoppedFile } from '@plot-pm/domain/adapters/fleet-stopped/fleet-stopped-file';
import { FLEET_STOPPED_VERSION } from '@plot-pm/domain/entities/fleet-stopped';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import type { FleetReading } from '@plot-pm/domain';
import { run } from '../../src/server/entry/restart-stopped-command.ts';
import type { RestartBranchInput } from '../../src/shared/restart-command.ts';
import type { DeskContinuation } from '../../src/shared/continuation.ts';
import { removeTree as rmTree } from '../rm-tree.mjs';

// `plot-fleetctl.sh --stop` records the branches it stopped, with `--record`;
// `--start` restarts exactly that list through the same restart controller
// wave 1 shipped, then clears the record. These tests exercise `run()`
// directly — the shell wiring is covered by `test/reconcile/fleetctl.test.mjs`.

const pulseOf = (branch: string, worktree: string): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc',
    fetch_failed: false,
    summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
    plans: [{ file: 'docs/plans/p.md', phase: 'Approved', slices: [{ name: 'S', verdict: 'eligible', branches: [{ branch, local_worktree: worktree, worker: 'failed', worker_pid: '', state: 'wip', deferred: false, claimed: '' }] }] }],
  });

describe('the restart-stopped entry — argument handling', () => {
  it('refuses more than one argument, and any argument other than --record', async () => {
    const warned: string[] = [];
    const warn = (s: string) => warned.push(s);
    expect(await run(['--record', 'extra'], '/nonexistent', '/nonexistent', '', () => {}, warn)).toBe(2);
    expect(await run(['--bogus'], '/nonexistent', '/nonexistent', '', () => {}, warn)).toBe(2);
    expect(warned.join('')).toContain('usage: plot-restart-stopped-command.mjs [--record]');
  });

  it('refuses from outside a git repository', async () => {
    const warned: string[] = [];
    const code = await run([], os.tmpdir(), '/nonexistent', '', () => {}, (s) => warned.push(s));
    expect(code).toBe(1);
    expect(warned.join('')).toContain('not a git repository');
  });
});

describe('the restart-stopped entry — on a repository', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
  });

  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  const repoFixture = () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-stopped-')));
    dirs.push(root);
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'config', 'user.email', 't@example.com');
    git(root, 'config', 'user.name', 'T');
    fs.writeFileSync(path.join(root, 'f'), '1');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'init');
    return root;
  };

  it('--record writes the branches given on stdin where no record exists, skipping blank lines', async () => {
    const repo = repoFixture();
    const code = await run(['--record'], repo, '/nonexistent', 'feature/a\n\nfeature/b\n', () => {}, () => {});
    expect(code).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: { v: FLEET_STOPPED_VERSION, branches: ['feature/a', 'feature/b'] } });
  });

  it('--record keeps the desk path given after a tab, keyed by branch', async () => {
    const repo = repoFixture();
    const code = await run(['--record'], repo, '/nonexistent', 'feature/a\t/desks/feature-a\nfeature/b\n', () => {}, () => {});
    expect(code).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({
      ok: true,
      value: { branches: ['feature/a', 'feature/b'], worktrees: { 'feature/a': '/desks/feature-a' } },
    });
  });

  it('--record with no branches on stdin writes no file', async () => {
    const repo = repoFixture();
    const code = await run(['--record'], repo, '/nonexistent', '', () => {}, () => {});
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(repo, '.plot', 'state', 'fleet-stopped.json'))).toBe(false);
  });

  it('a second --record with empty stdin leaves the first list and its at byte for byte', async () => {
    const repo = repoFixture();
    expect(await run(['--record'], repo, '/nonexistent', 'feature/a\t/desks/a\n', () => {}, () => {})).toBe(0);
    const file = path.join(repo, '.plot', 'state', 'fleet-stopped.json');
    const before = fs.readFileSync(file, 'utf8');
    expect(await run(['--record'], repo, '/nonexistent', '', () => {}, () => {})).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('a second --record with a new branch holds both, the existing one first, and moves at', async () => {
    const repo = repoFixture();
    await fleetStoppedFile(repo).write({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/a'],
      worktrees: { 'feature/a': '/desks/a' },
      at: '2026-12-01T00:00:00.000Z',
    });
    expect(await run(['--record'], repo, '/nonexistent', 'feature/b\t/desks/b\n', () => {}, () => {})).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({
      ok: true,
      value: { branches: ['feature/a', 'feature/b'], worktrees: { 'feature/a': '/desks/a', 'feature/b': '/desks/b' } },
    });
    expect(read.ok && read.value?.at).not.toBe('2026-12-01T00:00:00.000Z');
  });

  it('a branch in both keeps the newer desk path, and a row with no path keeps the old one', async () => {
    const repo = repoFixture();
    await fleetStoppedFile(repo).write({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/a', 'feature/b'],
      worktrees: { 'feature/a': '/desks/a', 'feature/b': '/desks/b' },
      at: '2026-12-01T00:00:00.000Z',
    });
    expect(await run(['--record'], repo, '/nonexistent', 'feature/a\t/desks/a2\nfeature/b\t\n', () => {}, () => {})).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({
      ok: true,
      value: { branches: ['feature/a', 'feature/b'], worktrees: { 'feature/a': '/desks/a2', 'feature/b': '/desks/b' } },
    });
  });

  it('--record over a record this Plot cannot parse writes the new list', async () => {
    const repo = repoFixture();
    const file = path.join(repo, '.plot', 'state', 'fleet-stopped.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"v": 99}');
    expect(await run(['--record'], repo, '/nonexistent', 'feature/b\n', () => {}, () => {})).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: { branches: ['feature/b'] } });
  });

  it('restarts nothing and exits 0 where no record was ever written', async () => {
    const repo = repoFixture();
    const written: string[] = [];
    const code = await run([], repo, '/nonexistent', '', (s) => written.push(s), () => {});
    expect(code).toBe(0);
    expect(written.join('')).toContain('no stopped branches recorded');
  });

  it('restarts nothing and exits 0 where the record lists no branches, and leaves no record behind', async () => {
    const repo = repoFixture();
    await fleetStoppedFile(repo).write({ v: FLEET_STOPPED_VERSION, branches: [], at: '2026-10-27T00:00:00.000Z' });
    const written: string[] = [];
    const code = await run([], repo, '/nonexistent', '', (s) => written.push(s), () => {});
    expect(code).toBe(0);
    expect(written.join('')).toContain('no stopped branches recorded');
  });

  it('restarts a branch the record names, reports it, and clears the record', async () => {
    const repo = repoFixture();
    const desk = path.join(repo, '..', 'desk');
    fs.mkdirSync(desk, { recursive: true });
    dirs.push(desk);
    await fleetStoppedFile(repo).write({ v: FLEET_STOPPED_VERSION, branches: ['feature/a'], at: '2026-10-27T00:00:00.000Z' });

    const started: DeskContinuation = { kind: 'started', pid: '4242', previousPid: '', prompt: '', log: '' };
    const calls: RestartBranchInput[] = [];
    const written: string[] = [];
    const code = await run(
      [],
      repo,
      '/nonexistent',
      '',
      (s) => written.push(s),
      () => {},
      { pulse: pulseOf('feature/a', desk), caller: 'person', restartBranch: async (input) => { calls.push(input); return started; } },
    );
    expect(code).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ branch: 'feature/a' });
    // A fleet start is not a person's restart of one slice, so it asks for no person line.
    expect(calls[0]?.runLog).toBeNull();
    expect(written.join('')).toContain('feature/a: restarted pid 4242');
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: null });
  });

  it('passes a recorded desk path to the controller, so a branch restarts with no fresh pulse', async () => {
    // --stop unloads the supervisor, so the bridged pulse goes stale and reads
    // null. The recorded desk path is then the only way to the worktree.
    const repo = repoFixture();
    await fleetStoppedFile(repo).write({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/a', 'feature/old'],
      worktrees: { 'feature/a': '/desks/feature-a' },
      at: '2026-10-27T00:00:00.000Z',
    });
    const started: DeskContinuation = { kind: 'started', pid: '4242', previousPid: '', prompt: '', log: '' };
    const calls: RestartBranchInput[] = [];
    const code = await run([], repo, '/nonexistent', '', () => {}, () => {}, {
      pulse: null,
      caller: 'person',
      restartBranch: async (input) => { calls.push(input); return started; },
      deskExists: () => true,
    });
    expect(code).toBe(0);
    expect(calls.map((c) => [c.branch, c.pulse, c.worktree])).toEqual([
      ['feature/a', null, '/desks/feature-a'],
      ['feature/old', null, undefined],
    ]);
  });

  it('surfaces a refusal by name per branch, rather than skipping or silently succeeding, and keeps the refused branch', async () => {
    const repo = repoFixture();
    await fleetStoppedFile(repo).write({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/live', 'feature/also'],
      at: '2026-10-27T00:00:00.000Z',
    });

    const refusal: DeskContinuation = { kind: 'refused', status: 409, reason: 'loop-alive', detail: 'pid 123 is already running in this worktree' };
    const started: DeskContinuation = { kind: 'started', pid: '555', previousPid: '', prompt: '', log: '' };
    const seen: string[] = [];
    const warned: string[] = [];
    const written: string[] = [];
    const code = await run(
      [],
      repo,
      '/nonexistent',
      '',
      (s) => written.push(s),
      (s) => warned.push(s),
      {
        pulse: null,
        caller: 'person',
        restartBranch: async (input) => {
          seen.push(input.branch);
          return input.branch === 'feature/live' ? refusal : started;
        },
      },
    );
    expect(code).toBe(0);
    expect(seen).toEqual(['feature/live', 'feature/also']);
    expect(warned.join('')).toContain('feature/live: refused loop-alive: pid 123 is already running in this worktree');
    expect(written.join('')).toContain('feature/also: restarted pid 555');
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: { branches: ['feature/live'] } });
  });

  const recordOf = async (repo: string, branches: string[], worktrees: Record<string, string> = {}) =>
    fleetStoppedFile(repo).write({ v: FLEET_STOPPED_VERSION, branches, worktrees, at: '2026-10-27T00:00:00.000Z' });
  const started: DeskContinuation = { kind: 'started', pid: '555', previousPid: '', prompt: '', log: '' } as DeskContinuation;
  const refusedFor = (reason: string): DeskContinuation =>
    ({ kind: 'refused', status: 409, reason, detail: reason }) as DeskContinuation;
  const pass = (repo: string, answer: (branch: string) => DeskContinuation, caller: 'person' | 'unattended' = 'person') =>
    run([], repo, '/nonexistent', '', () => {}, () => {}, {
      pulse: null,
      caller,
      restartBranch: async (input) => answer(input.branch),
      deskExists: () => true,
    });

  it('keeps every branch and its desk path through an unattended pass', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a', 'feature/b'], { 'feature/a': '/desks/a' });
    expect(await pass(repo, () => refusedFor('unattended'), 'unattended')).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({
      ok: true,
      value: { branches: ['feature/a', 'feature/b'], worktrees: { 'feature/a': '/desks/a' } },
    });
  });

  it('keeps a branch whose restart failed, with its desk path, and exits 1', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a', 'feature/b'], { 'feature/a': '/desks/a', 'feature/b': '/desks/b' });
    const failed: DeskContinuation = { kind: 'failed', error: 'cannot open the log' };
    expect(await pass(repo, (branch) => (branch === 'feature/a' ? failed : started))).toBe(1);
    const read = await fleetStoppedFile(repo).read();
    expect(read.ok && read.value).toEqual({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/a'],
      worktrees: { 'feature/a': '/desks/a' },
      at: '2026-10-27T00:00:00.000Z',
    });
  });

  it('drops a restarted branch and a reached-review refusal, and keeps a pr-unanswerable one', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/started', 'feature/review', 'feature/unknown']);
    const answers: Record<string, DeskContinuation> = {
      'feature/started': started,
      'feature/review': refusedFor('reached-review'),
      'feature/unknown': refusedFor('pr-unanswerable'),
    };
    expect(await pass(repo, (branch) => answers[branch] as DeskContinuation)).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: { branches: ['feature/unknown'] } });
  });

  it('clears the record when every branch restarted', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a', 'feature/b'], { 'feature/a': '/desks/a' });
    expect(await pass(repo, () => started)).toBe(0);
    const read = await fleetStoppedFile(repo).read();
    expect(read).toMatchObject({ ok: true, value: null });
  });

  const enoent = (desk: string) =>
    Object.assign(new Error(`ENOENT: no such file or directory, open '${desk}/.plot-worker.continue.lock.1.tmp'`), { code: 'ENOENT' });

  it('skips a recorded desk that is gone, restarts the rest, and clears the record', async () => {
    const repo = repoFixture();
    const gone = path.join(repo, '..', 'gone-desk');
    const deskB = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-desk-'));
    const deskC = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-desk-'));
    dirs.push(deskB, deskC);
    await recordOf(repo, ['feature/a', 'feature/b', 'feature/c'], { 'feature/a': gone, 'feature/b': deskB, 'feature/c': deskC });
    const seen: string[] = [];
    const written: string[] = [];
    const warned: string[] = [];
    const code = await run([], repo, '/nonexistent', '', (s) => written.push(s), (s) => warned.push(s), {
      pulse: null,
      caller: 'person',
      restartBranch: async (input) => {
        if (input.worktree && !fs.existsSync(input.worktree)) throw enoent(input.worktree);
        seen.push(input.branch);
        return started;
      },
      merged: async () => null,
    });
    expect(code).toBe(0);
    expect(seen).toEqual(['feature/b', 'feature/c']);
    expect(written.join('')).toContain('feature/a: skipped — worktree gone\n');
    expect(warned.join('')).toBe('');
    expect(await fleetStoppedFile(repo).read()).toMatchObject({ ok: true, value: null });
  });

  it('names a merged branch in the skipped line of a gone desk', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a'], { 'feature/a': '/desks/gone' });
    const written: string[] = [];
    const code = await run([], repo, '/nonexistent', '', (s) => written.push(s), () => {}, {
      pulse: null,
      caller: 'person',
      restartBranch: async () => { throw new Error('the controller must not be called'); },
      deskExists: () => false,
      merged: async () => 42,
    });
    expect(code).toBe(0);
    expect(written.join('')).toBe('feature/a: skipped — worktree gone, branch merged\n');
    expect(await fleetStoppedFile(repo).read()).toMatchObject({ ok: true, value: null });
  });

  it('keeps a branch whose restart throws for an existing desk, restarts the rest, and exits 1', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a', 'feature/b'], { 'feature/a': '/desks/a', 'feature/b': '/desks/b' });
    const warned: string[] = [];
    const seen: string[] = [];
    const code = await run([], repo, '/nonexistent', '', () => {}, (s) => warned.push(s), {
      pulse: null,
      caller: 'person',
      restartBranch: async (input) => {
        if (input.branch === 'feature/a') throw enoent('/desks/a');
        seen.push(input.branch);
        return started;
      },
      deskExists: () => true,
    });
    expect(code).toBe(1);
    expect(seen).toEqual(['feature/b']);
    expect(warned.join('')).toContain('feature/a: ENOENT');
    const read = await fleetStoppedFile(repo).read();
    expect(read.ok && read.value).toMatchObject({ branches: ['feature/a'], worktrees: { 'feature/a': '/desks/a' } });
  });

  it('exits 1 where the write-back fails', async () => {
    const repo = repoFixture();
    await recordOf(repo, ['feature/a', 'feature/b']);
    const stateDir = path.join(repo, '.plot', 'state');
    const warned: string[] = [];
    const code = await run([], repo, '/nonexistent', '', () => {}, (s) => warned.push(s), {
      pulse: null,
      caller: 'person',
      restartBranch: async (input) => {
        // Make the state directory unwritable before the pass writes back.
        fs.chmodSync(stateDir, 0o500);
        return input.branch === 'feature/a' ? refusedFor('loop-alive') : started;
      },
    });
    fs.chmodSync(stateDir, 0o700);
    expect(code).toBe(1);
    expect(warned.join('')).toContain('could not write back the branches still stopped');
  });
});
