import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { fleetStateFile } from '@plot-pm/domain/adapters/fleet-state/fleet-state-file';
import { ENDING_FILENAME, readEnding } from '@plot-pm/domain/entities/ending';
import { killedWorkerEnding } from '@plot-pm/domain/rules/ending-action';
import type { FleetReading } from '@plot-pm/domain';
import { run } from '../../src/server/entry/restart-command.ts';
import { adapterReaders, restartAnswer, RESTART_ANSWER, restartBranch, type RestartReaders } from '../../src/shared/restart-command.ts';
import { continueOnDesk } from '../../src/shared/continuation.ts';
import { removeTree as rmTree } from '../rm-tree.ts';
import { runLogFile } from '@plot-pm/domain/adapters/run-log/run-log-file';
import type { RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';

/** The `person` lines of a repository's run log, read back through the run-log decoder. */
const personLines = async (repo: string): Promise<readonly RunLogLine[]> => {
  const read = await runLogFile({ cwd: repo }).read();
  if (!read.ok) throw new Error('run log unread');
  return read.value.filter((line) => line.step === 'person');
};

// The restart controller with no board: its refusals come from the pulse alone,
// and its start replaces a dead worker under the desk's continue lock.

const scriptDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
const monitors = { stop: () => ({ ok: true }) } as never;
const deadWorker: RestartReaders = {
  merged: async () => null,
  pr: async () => ({ reachedReview: false, number: 0, state: '' }),
  worker: async () => ({ state: 'failed', pid: '', exitCode: '143', activity: 'idle' }),
};

const pulseOf = (branch: string, worktree: string): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc',
    fetch_failed: false,
    summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
    plans: [{ file: 'docs/plans/p.md', phase: 'Approved', slices: [{ name: 'S', verdict: 'eligible', branches: [{ branch, local_worktree: worktree, worker: 'failed', worker_pid: '', state: 'wip', deferred: false, claimed: '' }] }] }],
  });

describe('the restart entry', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
  });

  it('exits 1 naming no-pulse where there is no pulse and no worktree', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-nopulse-'));
    dirs.push(repo);
    execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
    const warned: string[] = [];
    const code = await run(['nope'], repo, scriptDir, { pulse: () => null, worktree: '', caller: 'person' }, () => {}, (s) => warned.push(s));
    expect(code).toBe(1);
    expect(warned.join('')).toContain('plot-restart-command: no-pulse: no current fleet reading to look the branch up in');
  });

  it('exits 2 for no branch, an empty branch and an extra argument', async () => {
    const warned: string[] = [];
    const warn = (s: string) => warned.push(s);
    expect(await run([], '/nonexistent', '/nonexistent', {}, () => {}, warn)).toBe(2);
    expect(await run([''], '/nonexistent', '/nonexistent', {}, () => {}, warn)).toBe(2);
    expect(await run(['feature/x', 'extra'], '/nonexistent', '/nonexistent', {}, () => {}, warn)).toBe(2);
    expect(warned.join('')).toContain('usage: plot-restart-command.mjs <branch>');
  });
});

describe('restartBranch', () => {
  const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent' };

  it('refuses unknown-branch with 404 where the pulse does not list the branch and git names no desk', async () => {
    const r = await restartBranch({ opts, pulse: pulseOf('feature/other', '/w/other'), branch: 'feature/nope', caller: 'person' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'unknown-branch' });
  });

  it('refuses no-pulse where there is no pulse and no named worktree', async () => {
    const r = await restartBranch({ opts, pulse: null, branch: 'feature/nope', caller: 'person' });
    expect(r).toEqual({ kind: 'refused', status: 404, reason: 'no-pulse', detail: 'no current fleet reading to look the branch up in' });
  });

  it('does not refuse no-pulse where the caller names the worktree', async () => {
    const r = await restartBranch({ opts, pulse: null, branch: 'x', worktree: '/w/x', caller: 'unattended' });
    expect(r).toMatchObject({ kind: 'refused', status: 409, reason: 'unattended' });
  });

  it('refuses pulse-partial with 404 where a partial pulse and the last finished one both miss the branch', async () => {
    const r = await restartBranch({ opts, pulse: pulseOf('feature/other', '/w/other'), pulseComplete: false, lastCompletePulse: null, branch: 'nope', caller: 'person' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'pulse-partial' });
  });

  it('a named worktree still restarts past a partial pulse', async () => {
    const r = await restartBranch({ opts, pulse: pulseOf('feature/other', '/w/other'), pulseComplete: false, lastCompletePulse: null, branch: 'nope', worktree: '/w/nope', caller: 'unattended' });
    expect(r).toMatchObject({ kind: 'refused', status: 409, reason: 'unattended' });
  });

  it('reads the desk from the last finished pulse, so an empty worktree there asks origin for the desk', async () => {
    const asked: string[] = [];
    const r = await restartBranch({
      opts,
      pulse: pulseOf('feature/other', '/w/other'),
      pulseComplete: false,
      lastCompletePulse: pulseOf('no-desk', ''),
      branch: 'no-desk',
      caller: 'person',
      originDesk: async (input) => {
        asked.push(input.branch);
        return { kind: 'refused', status: 404, reason: 'no-worktree', detail: 'origin holds no ref' };
      },
    });
    expect(asked).toEqual(['no-desk']);
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'no-worktree' });
  });

  it('refuses origin-unreadable where the pulse lists the branch with no desk and the repository cannot be read', async () => {
    const r = await restartBranch({ opts, pulse: pulseOf('feature/no-desk', ''), branch: 'feature/no-desk', caller: 'person' });
    expect(r).toMatchObject({ kind: 'refused', status: 409, reason: 'origin-unreadable' });
  });
});

const hostRoots: string[] = [];
afterEach(() => {
  for (const d of hostRoots.splice(0)) rmTree(d);
});

describe('restartAnswer', () => {
  it('names the PR and its Not done list for an open draft', () => {
    const answer = restartAnswer({ reachedReview: true, draft: true, number: 3267, state: 'OPEN' });
    expect(answer).toContain('#3267');
    expect(answer).toContain('Not done');
    expect(answer.startsWith(RESTART_ANSWER)).toBe(true);
  });

  it('is the plain text where there is no PR or a non-draft one', () => {
    expect(restartAnswer({ reachedReview: false, draft: false, number: 0, state: '' })).toBe(RESTART_ANSWER);
    expect(restartAnswer({ reachedReview: true, draft: false, number: 5, state: 'OPEN' })).toBe(RESTART_ANSWER);
  });
});

describe('adapterReaders under --offline', () => {
  const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent' };

  it('answers no PR without asking the host, unlike a real call that fails', async () => {
    const reading = await adapterReaders(opts, true).pr('feature/x');
    expect(reading).toEqual({ reachedReview: false, draft: false, number: 0, state: '' });
  });

  const hostAnswering = (body: string) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-host-'));
    hostRoots.push(root);
    fs.writeFileSync(path.join(root, 'plot-host.sh'), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    return { repoRoot: root, scriptsDir: root };
  };

  it('carries the draft flag of an answered PR', async () => {
    const draft = await adapterReaders(hostAnswering(`printf '{"number":9,"state":"OPEN","draft":true}'`)).pr('feature/x');
    expect(draft).toEqual({ reachedReview: true, draft: true, number: 9, state: 'OPEN' });
    const ready = await adapterReaders(hostAnswering(`printf '{"number":9,"state":"OPEN"}'`)).pr('feature/x');
    expect(ready).toEqual({ reachedReview: true, draft: false, number: 9, state: 'OPEN' });
  });

  it('asks the host when offline is false, and a host with no backend reads unanswerable', async () => {
    const reading = await adapterReaders(opts, false).pr('feature/x');
    expect(reading.reachedReview).toBe('unanswerable');
  });
});

describe('the restart on a desk', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
  });

  const branch = 'feature/dead-desk';
  const fixture = (workerCommand: string) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-restart-desk-')));
    dirs.push(root);
    const repo = path.join(root, 'repo');
    const desk = path.join(root, 'desk');
    const manifests = path.join(root, 'manifests');
    for (const d of [repo, desk, manifests]) fs.mkdirSync(d, { recursive: true });
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
    git(repo, 'init', '-q', '-b', 'main');
    // AN ORIGIN/MAIN WITH NO PLAN: a local restart reads the plan naming the
    // branch, and finds none.
    git(repo, '-c', 'user.email=t@example.com', '-c', 'user.name=T', 'commit', '-q', '--allow-empty', '-m', 'trunk');
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    git(desk, 'init', '-q', '-b', 'main');
    git(desk, 'config', 'user.email', 't@example.com');
    git(desk, 'config', 'user.name', 'T');
    fs.mkdirSync(path.join(desk, '.plot/briefs'), { recursive: true });
    fs.writeFileSync(path.join(desk, '.plot/briefs/dead-desk.md'), '# Brief\n');
    git(desk, 'add', '-A');
    git(desk, 'commit', '-qm', 'trunk');
    git(desk, 'checkout', '-qb', branch);
    fs.writeFileSync(path.join(desk, '.plot-worker.exit'), '143');
    fs.writeFileSync(
      path.join(desk, ENDING_FILENAME),
      JSON.stringify({ reason: 'stopped', actor: 'person', branch, detail: '', refusedAssignment: '', resumeId: '' }),
    );
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n- **Worker command:** ${workerCommand}\n- **Agent registry:** ${manifests}\n`);
    return { repo, desk };
  };

  const waitFor = async (file: string): Promise<string> => {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`${file} never appeared`);
  };

  it('starts a new pid on a stopped desk whose worker exited 143', async () => {
    const { repo, desk } = fixture('true');
    const out: string[] = [];
    const warned: string[] = [];
    const code = await run([branch], repo, scriptDir, {
      pulse: () => pulseOf(branch, desk),
      readers: deadWorker,
      monitors,
      caller: 'person',
    }, (s) => out.push(s), (s) => warned.push(s));
    expect(warned.join('')).toBe('');
    expect(code).toBe(0);
    const pid = /pid (\d+)/.exec(out.join(''))?.[1];
    expect(pid).toBeDefined();
    expect(fs.readFileSync(path.join(desk, '.plot-worker.pid'), 'utf8').trim()).toBe(pid);
  });

  it('records the base the plan declares in the manifest, over an older manifest that names none', async () => {
    const { repo, desk } = fixture('true');
    const manifests = path.join(path.dirname(repo), 'manifests');
    fs.writeFileSync(
      path.join(manifests, 'old123.json'),
      `${JSON.stringify({ session: 'old123', branch, worktree: desk, command: 'true', pid: '', attempts: 0, startedAt: '2026-12-14T10:00:00Z' }, null, 2)}\n`,
    );
    const r = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: deadWorker,
      monitors,
      planOf: async () => ({ kind: 'named', file: 'docs/plans/p.md', phase: 'approved', deferred: false, base: 'integration/x' }),
    });
    expect(r.kind).toBe('started');
    const written = fs
      .readdirSync(manifests)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(manifests, f), 'utf8')) as Record<string, unknown>)
      .filter((m) => m.worktree === desk);
    expect(written.length).toBeGreaterThan(0);
    for (const m of written) expect(m.base).toBe('integration/x');
  });

  it('refuses origin-unreadable where the plan naming the branch declares a base that cannot be read', async () => {
    const { repo, desk } = fixture('true');
    const r = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: deadWorker,
      monitors,
      planOf: async () => ({ kind: 'held', home: '' }),
    });
    expect(r).toMatchObject({ kind: 'refused', reason: 'origin-unreadable' });
  });

  it('keeps the manifest base and starts where the plan listing cannot be read', async () => {
    const { repo, desk } = fixture('true');
    const r = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: deadWorker,
      monitors,
      planOf: async () => ({ kind: 'unreadable' }),
    });
    expect(r.kind).toBe('started');
  });

  it('a landed restart appends exactly one person line, restart: <branch>, that the reader decodes', async () => {
    const { repo, desk } = fixture('true');
    const code = await run([branch], repo, scriptDir, { pulse: () => pulseOf(branch, desk), readers: deadWorker, monitors, caller: 'person' }, () => {}, () => {});
    expect(code).toBe(0);
    const lines = await personLines(repo);
    expect(lines).toEqual([{ plan: '', branch, pr: '', head: '', step: 'person', outcome: `restart: ${branch}`, at: expect.any(String) }]);
    expect(personOutcome(lines[0]!.outcome)).toEqual({ kind: 'person', act: 'restart', detail: branch });
  });

  it('a loop-alive refusal appends no person line', async () => {
    const { repo, desk } = fixture('true');
    fs.writeFileSync(path.join(desk, '.plot-worker.pid'), String(process.pid));
    const out = await restartBranch({ opts: { repoRoot: repo, scriptsDir: scriptDir }, pulse: pulseOf(branch, desk), branch, caller: 'person', readers: deadWorker, monitors });
    expect(out).toMatchObject({ kind: 'refused', reason: 'loop-alive' });
    expect(await personLines(repo)).toEqual([]);
  });

  it('runLog null, the fleet start, appends no person line for a landed restart', async () => {
    const { repo, desk } = fixture('true');
    const started = await restartBranch({ opts: { repoRoot: repo, scriptsDir: scriptDir }, pulse: pulseOf(branch, desk), branch, caller: 'person', readers: deadWorker, monitors, runLog: null });
    expect(started.kind).toBe('started');
    expect(await personLines(repo)).toEqual([]);
  });

  it('restarts a desk whose PR is an open draft, telling the worker reader no PR reached review', async () => {
    const { repo, desk } = fixture('true');
    const seen: boolean[] = [];
    const readers: RestartReaders = {
      merged: async () => null,
      pr: async () => ({ reachedReview: true, draft: true, number: 3267, state: 'OPEN' }),
      worker: async (_worktree, hasPr) => {
        seen.push(hasPr);
        return { state: hasPr ? 'finished' : 'failed', pid: '', exitCode: '143', activity: 'idle' };
      },
    };
    const started = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers,
      monitors,
    });
    expect(started.kind).toBe('started');
    expect(seen).toEqual([false]);
    expect(fs.readFileSync(path.join(desk, '.plot-worker.continue.md'), 'utf8')).toContain('#3267');
  });

  it('refuses reached-review for a non-draft open PR', async () => {
    const { repo, desk } = fixture('true');
    const readers: RestartReaders = {
      merged: async () => null,
      pr: async () => ({ reachedReview: true, draft: false, number: 3267, state: 'OPEN' }),
      worker: async () => ({ state: 'finished', pid: '', exitCode: '0', activity: 'idle' }),
    };
    const out = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers,
      monitors,
    });
    expect(out).toMatchObject({ kind: 'refused', reason: 'reached-review' });
  });

  it('refuses merged, naming the PR, where the index settles the branch as merged, and starts nothing', async () => {
    const { repo, desk } = fixture('true');
    const out = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: { ...deadWorker, merged: async () => 77 },
      monitors,
    });
    expect(out).toMatchObject({ kind: 'refused', status: 409, reason: 'merged' });
    expect(out.kind === 'refused' ? out.detail : '').toContain('PR #77');
    expect(fs.existsSync(path.join(desk, '.plot-worker.pid'))).toBe(false);
  });

  it('refuses edit-held where a person holds the branch, and starts nothing', async () => {
    const { repo, desk } = fixture('true');
    const asked: string[] = [];
    const out = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: { ...deadWorker, editHeld: async (b) => (asked.push(b), true) },
      monitors,
    });
    expect(out).toMatchObject({ kind: 'refused', status: 409, reason: 'edit-held' });
    expect(asked).toEqual([branch]);
    expect(fs.existsSync(path.join(desk, '.plot-worker.pid'))).toBe(false);
  });

  it('refuses merged rather than worker-alive where the process table cannot be read', async () => {
    const { repo, desk } = fixture('true');
    const out = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: { ...deadWorker, merged: async () => 77, worker: async () => null },
      monitors,
    });
    expect(out).toMatchObject({ kind: 'refused', reason: 'merged' });
  });

  it('refuses an unattended caller by name and starts nothing', async () => {
    const { repo, desk } = fixture('true');
    const warned: string[] = [];
    const code = await run([branch], repo, scriptDir, {
      pulse: () => pulseOf(branch, desk),
      readers: deadWorker,
      monitors,
      caller: 'unattended',
    }, () => {}, (s) => warned.push(s));
    expect(code).toBe(1);
    expect(warned.join('')).toContain('plot-restart-command: unattended:');
    expect(fs.existsSync(path.join(desk, '.plot-worker.pid'))).toBe(false);
  });

  it('accepts a fleetd caller and proceeds past the refusal unattended would hit', async () => {
    const { repo, desk } = fixture('true');
    const warned: string[] = [];
    const code = await run([branch], repo, scriptDir, {
      pulse: () => pulseOf(branch, desk),
      readers: deadWorker,
      monitors,
      caller: 'fleetd',
    }, () => {}, (s) => warned.push(s));
    expect(warned.join('')).toBe('');
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(desk, '.plot-worker.pid'))).toBe(true);
  });

  it('removes the stopped ending, so a restarted worker killed without one reads as killed', async () => {
    const { repo, desk } = fixture('exit 143');
    const started = await restartBranch({
      opts: { repoRoot: repo, scriptsDir: scriptDir },
      pulse: pulseOf(branch, desk),
      branch,
      caller: 'person',
      readers: deadWorker,
      monitors,
    });
    expect(started.kind).toBe('started');
    expect(fs.existsSync(path.join(desk, ENDING_FILENAME))).toBe(false);
    // The previous exit record is replaced by the new worker's own: wait for it.
    const exit = await waitFor(path.join(desk, '.plot-worker.exit'));
    expect(exit.trim()).toBe('143');
    const ending = killedWorkerEnding({
      ending: readEnding(null),
      exit,
      loopAlive: false,
      branch,
    });
    expect(ending).toMatchObject({ reason: 'unreadable', actor: 'supervisor', branch });
  });

  it('serialises with a continue on one desk: both at once start one new pid', async () => {
    const { repo, desk } = fixture('sleep 5');
    fs.writeFileSync(path.join(desk, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?');
    let open: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const opts = { repoRoot: repo, scriptsDir: scriptDir };
    const common = { opts, branch, worktree: desk, main: 'main', previousPid: '', monitors };
    // The restart takes the lock first and holds it; its precondition is the
    // rule's decision, given directly so the marker the continue needs is allowed.
    const restart = continueOnDesk({
      ...common,
      answer: 'restart',
      restart: async () => ({ ok: true }),
      onLocked: async () => {
        locked();
        await held;
      },
    });
    await isLocked;
    const cont = await continueOnDesk({ ...common, answer: 'use the shell adapter' });
    expect(cont).toMatchObject({ kind: 'refused', reason: 'loop-alive' });
    open();
    const started = await restart;
    expect(started.kind).toBe('started');
    const pids = fs.readdirSync(desk).filter((f) => f === '.plot-worker.pid');
    expect(pids).toHaveLength(1);
    const pid = fs.readFileSync(path.join(desk, '.plot-worker.pid'), 'utf8').trim();
    try {
      process.kill(Number(pid), 'SIGTERM');
    } catch {
      /* the sleep may already be gone */
    }
  });
});
