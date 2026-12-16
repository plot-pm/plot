import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { fleetStateIn } from '@plot-pm/domain/adapters/fleet-state/fleet-state-file';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import { transcriptDirFor, TRANSCRIPT_HOME_ENV } from '@plot-pm/domain/adapters';
import { answerRecordFile, ANSWER_RECORD_HOME_ENV } from '@plot-pm/domain/adapters/answer-record/answer-record-file';
import { isAnswered, type FleetReading } from '@plot-pm/domain';
import { run } from '../../src/server/entry/continue-command.ts';
import { branchFromPulse, lookupBranch } from '@plot-pm/domain';
import { continueBranch } from '../../src/shared/continue-command.ts';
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

// The refusals the continue controller keeps, with no board: they are answered
// from the pulse value alone, before any agent starts.

const pulse = {
  main: 'abc',
  plans: [
    {
      file: 'docs/plans/p.md',
      slices: [
        {
          name: 'one',
          branches: [
            { branch: 'feature/has-desk', local_worktree: '/w/has-desk', worker: 'waiting', worker_pid: '41' },
            { branch: 'feature/no-desk', local_worktree: '', worker: 'elsewhere', worker_pid: '' },
          ],
        },
      ],
    },
  ],
} as unknown as FleetReading;

const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent' };

describe('continueBranch', () => {
  it('refuses unknown-branch with 404 where the pulse does not list the branch', async () => {
    const r = await continueBranch({ opts, pulse, branch: 'feature/nope', caller: 'person', answer: 'yes' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'unknown-branch' });
  });

  it('refuses pulse-partial with 404 where a partial pulse and the last finished one both miss the branch', async () => {
    const r = await continueBranch({ opts, pulse, pulseComplete: false, lastCompletePulse: null, branch: 'feature/nope', caller: 'person', answer: 'yes' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'pulse-partial' });
  });

  it('refuses no-pulse where there is no pulse at all', async () => {
    const r = await continueBranch({ opts, pulse: null, branch: 'feature/has-desk', caller: 'person', answer: 'yes' });
    expect(r).toEqual({
      kind: 'refused',
      status: 404,
      reason: 'no-pulse',
      detail: 'no current fleet reading to look the branch up in',
    });
  });

  it('refuses no-pulse before unattended where there is no pulse', async () => {
    const r = await continueBranch({ opts, pulse: null, branch: 'feature/has-desk', caller: 'unattended', answer: 'yes' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'no-pulse' });
  });

  it('lookupBranch answers no-pulse, unknown-branch or the desk', () => {
    expect(lookupBranch(null, 'feature/has-desk')).toEqual({ kind: 'no-pulse' });
    expect(lookupBranch(pulse, 'nope')).toEqual({ kind: 'unknown-branch' });
    expect(lookupBranch(pulse, 'feature/has-desk')).toMatchObject({
      kind: 'found',
      desk: { worktree: '/w/has-desk', pid: '41' },
    });
  });

  it('refuses no-worktree with 404 where the branch holds no desk on this machine', async () => {
    const r = await continueBranch({ opts, pulse, branch: 'feature/no-desk', caller: 'person', answer: 'yes' });
    expect(r).toMatchObject({ kind: 'refused', status: 404, reason: 'no-worktree' });
  });

  it('refuses unattended with 409 before any lookup detail matters', async () => {
    const r = await continueBranch({ opts, pulse, branch: 'feature/has-desk', caller: 'unattended', answer: 'yes' });
    expect(r).toMatchObject({ kind: 'refused', status: 409, reason: 'unattended' });
  });

  it('finds a branch by the pulse record and returns its desk', () => {
    expect(branchFromPulse(pulse, 'feature/has-desk')).toMatchObject({ worktree: '/w/has-desk', pid: '41' });
  });
});

describe('the continue entry', () => {
  it('exits 2 for missing arguments and for an empty answer', async () => {
    const warned: string[] = [];
    expect(await run([], '/nonexistent', '/nonexistent', {}, () => {}, (s) => warned.push(s))).toBe(2);
    expect(await run(['feature/x', ''], '/nonexistent', '/nonexistent', {}, () => {}, (s) => warned.push(s))).toBe(2);
    expect(warned.join('')).toContain('usage: plot-continue-command.mjs');
  });

  it('exits 2 for --who with no handle following it', async () => {
    const warned: string[] = [];
    expect(await run(['--who'], '/nonexistent', '/nonexistent', {}, () => {}, (s) => warned.push(s))).toBe(2);
    expect(warned.join('')).toContain('usage: plot-continue-command.mjs');
  });

  it.each(['', '   '])('exits 2 for --who %j before reading any pulse', async (handle) => {
    const warned: string[] = [];
    expect(await run(['--who', handle, 'feature/x', 'an answer'], '/nonexistent', '/nonexistent', {}, () => {}, (s) => warned.push(s))).toBe(2);
    expect(warned.join('')).toContain('usage: plot-continue-command.mjs');
  });
});

describe('the continue entry maps PLOT_UNATTENDED to the caller', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
  });

  it('PLOT_UNATTENDED=1 with no caller override refuses as unattended, never as fleetd', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-unattended-')));
    dirs.push(root);
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
    const warned: string[] = [];
    const previous = process.env.PLOT_UNATTENDED;
    process.env.PLOT_UNATTENDED = '1';
    let code: number;
    try {
      code = await run(
        ['feature/has-desk', 'yes'],
        repo,
        '/nonexistent',
        { pulse: () => pulse },
        () => {},
        (s) => warned.push(s),
      );
    } finally {
      if (previous === undefined) delete process.env.PLOT_UNATTENDED;
      else process.env.PLOT_UNATTENDED = previous;
    }
    expect(code).toBe(1);
    expect(warned.join('')).toContain('unattended');
    expect(await personLines(repo)).toEqual([]);
  });
});

describe('the continue entry', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
  });

  it('refuses no-pulse where the bridge holds no fleet reading', async () => {
    const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-nopulse-')));
    dirs.push(repo);
    execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
    const warned: string[] = [];
    const code = await run(['x', 'yes'], repo, '/nonexistent', { pulse: () => null, caller: 'person' }, () => {}, (s) => warned.push(s));
    expect(code).toBe(1);
    expect(warned.join('')).toContain('plot-continue-command: no-pulse: no current fleet reading to look the branch up in');
  });
});

describe('the continue entry on a desk holding PLOT-BLOCKED', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmTree(d);
    delete process.env[TRANSCRIPT_HOME_ENV];
  });

  // A blocked desk the bridged pulse lists; `resumeId` goes into its manifest, and `transcripts` writes the desk's transcripts.
  const startBlocked = async (resumeId: string, transcripts: (dir: string) => void = () => {}) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-blocked-')));
    dirs.push(root);
    const repo = path.join(root, 'repo');
    const desk = path.join(root, 'desk');
    const manifests = path.join(root, 'manifests');
    for (const d of [repo, desk, manifests]) fs.mkdirSync(d, { recursive: true });
    const branch = 'feature/blocked-desk';
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
    git(repo, 'init', '-q', '-b', 'main');
    git(desk, 'init', '-q', '-b', 'main');
    git(desk, 'config', 'user.email', 't@example.com');
    git(desk, 'config', 'user.name', 'T');
    fs.mkdirSync(path.join(desk, '.plot/briefs'), { recursive: true });
    fs.writeFileSync(path.join(desk, '.plot/briefs/blocked-desk.md'), '# Brief\n');
    git(desk, 'add', '-A');
    git(desk, 'commit', '-qm', 'trunk');
    git(desk, 'checkout', '-qb', branch);
    fs.writeFileSync(path.join(desk, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?');
    fs.writeFileSync(path.join(desk, '.plot-worker.pid'), '424242');
    fs.writeFileSync(path.join(manifests, 'sess.json'), `${JSON.stringify({ session: 'sess', branch, worktree: desk, pid: '424242', startedAt: '', resumeId }, null, 2)}\n`);
    const home = path.join(root, 'home');
    process.env[TRANSCRIPT_HOME_ENV] = home;
    const transcriptDir = transcriptDirFor(desk, home);
    fs.mkdirSync(transcriptDir, { recursive: true });
    transcripts(transcriptDir);
    fs.mkdirSync(path.join(repo, '.plot'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n- **Worker command:** true\n- **Agent registry:** ${manifests}\n`);
    const reading = FleetReadingSchema.parse({
      main: 'main',
      head: 'abc',
      fetch_failed: false,
      summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
      plans: [{ file: 'docs/plans/p.md', phase: 'Approved', slices: [{ name: 'S', verdict: 'eligible', branches: [{ branch, local_worktree: desk, worker: 'waiting', worker_pid: '424242', state: 'wip', deferred: false, claimed: '' }] }] }],
    });
    const wrote = await fleetStateIn(stateHomeAtSync(repo)).write({
      at: Date.now(),
      pulse: reading,
      ages: new Map(),
      branchUrlBase: '',
      approvedAt: new Map(),
      ideaPlans: new Map(),
      prError: null,
    });
    expect(wrote.ok).toBe(true);
    const out: string[] = [];
    const warned: string[] = [];
    // No `pulse` dep: the default bridged-pulse reader is under test.
    // `caller` is pinned to 'person' because the host running this test may itself
    // carry PLOT_UNATTENDED=1 (an unattended worker's own environment).
    const code = await run([branch, 'use the shell adapter'], repo, path.resolve(__dirname, '../../../../skills/plot/scripts'), {
      caller: 'person',
      monitors: { stop: () => ({ ok: true }) } as never,
    }, (s) => out.push(s), (s) => warned.push(s));
    expect(warned.join('')).toBe('');
    expect(code).toBe(0);
    const pid = /pid (\d+)/.exec(out.join(''))?.[1];
    expect(pid).toBeDefined();
    expect(pid).not.toBe('424242');
    return { out: out.join(''), repo };
  };

  it('starts a new pid through the default bridged pulse, in a fresh session where the manifest names none', async () => {
    expect((await startBlocked('')).out).toMatch(/^fresh session [0-9a-f-]{36}$/m);
  });

  it('names the session it resumes', async () => {
    const { out } = await startBlocked('sess-i', (dir) => fs.writeFileSync(path.join(dir, 'sess-i.jsonl'), `${JSON.stringify({ type: 'user', gitBranch: 'feature/blocked-desk' })}\n`));
    expect(out).toMatch(/^resumes sess-i$/m);
  });

  it('names a fresh session and each rejected handle with its reason', async () => {
    const { out } = await startBlocked('sess-r', (dir) =>
      fs.writeFileSync(path.join(dir, 'sess-r.jsonl'), `${JSON.stringify({ type: 'agent-setting', agentSetting: 'unblocker', sessionId: 'sess-r' })}\n`),
    );
    expect(out).toMatch(/^fresh session [0-9a-f-]{36} \(sess-r: role-transcript\)$/m);
  });


  it('a landed continue appends exactly one person line, continue: <branch>, that the reader decodes', async () => {
    const { repo } = await startBlocked('');
    const lines = await personLines(repo);
    expect(lines).toEqual([
      { plan: '', branch: 'feature/blocked-desk', pr: '', head: '', step: 'person', outcome: 'continue: feature/blocked-desk', at: expect.any(String) },
    ]);
    expect(personOutcome(lines[0]!.outcome)).toEqual({ kind: 'person', act: 'continue', detail: 'feature/blocked-desk' });
  });

  it('--who jwloka writes author=jwloka on the answered row', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-who-')));
    dirs.push(root);
    const repo = path.join(root, 'repo');
    const desk = path.join(root, 'desk');
    const manifests = path.join(root, 'manifests');
    for (const d of [repo, desk, manifests]) fs.mkdirSync(d, { recursive: true });
    const branch = 'feature/blocked-desk';
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
    git(repo, 'init', '-q', '-b', 'main');
    git(desk, 'init', '-q', '-b', 'main');
    git(desk, 'config', 'user.email', 't@example.com');
    git(desk, 'config', 'user.name', 'T');
    fs.mkdirSync(path.join(desk, '.plot/briefs'), { recursive: true });
    fs.writeFileSync(path.join(desk, '.plot/briefs/blocked-desk.md'), '# Brief\n');
    git(desk, 'add', '-A');
    git(desk, 'commit', '-qm', 'trunk');
    git(desk, 'checkout', '-qb', branch);
    fs.writeFileSync(path.join(desk, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?');
    fs.writeFileSync(path.join(desk, '.plot-worker.pid'), '424242');
    fs.writeFileSync(path.join(manifests, 'sess.json'), `${JSON.stringify({ session: 'sess', branch, worktree: desk, pid: '424242', startedAt: '' }, null, 2)}\n`);
    fs.mkdirSync(path.join(repo, '.plot'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n- **Worker command:** true\n- **Agent registry:** ${manifests}\n`);
    const reading = FleetReadingSchema.parse({
      main: 'main',
      head: 'abc',
      fetch_failed: false,
      summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
      plans: [{ file: 'docs/plans/p.md', phase: 'Approved', slices: [{ name: 'S', verdict: 'eligible', branches: [{ branch, local_worktree: desk, worker: 'waiting', worker_pid: '424242', state: 'wip', deferred: false, claimed: '' }] }] }],
    });
    const wrote = await fleetStateIn(stateHomeAtSync(repo)).write({
      at: Date.now(),
      pulse: reading,
      ages: new Map(),
      branchUrlBase: '',
      approvedAt: new Map(),
      ideaPlans: new Map(),
      prError: null,
    });
    expect(wrote.ok).toBe(true);
    const recordHome = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-answer-record-'));
    dirs.push(recordHome);
    const previousRecordHome = process.env[ANSWER_RECORD_HOME_ENV];
    process.env[ANSWER_RECORD_HOME_ENV] = recordHome;
    const out: string[] = [];
    const warned: string[] = [];
    let code: number;
    try {
      code = await run(['--who', 'jwloka', branch, 'use the shell adapter'], repo, path.resolve(__dirname, '../../../../skills/plot/scripts'), {
        caller: 'person',
        monitors: { stop: () => ({ ok: true }) } as never,
      }, (s) => out.push(s), (s) => warned.push(s));
    } finally {
      if (previousRecordHome === undefined) delete process.env[ANSWER_RECORD_HOME_ENV];
      else process.env[ANSWER_RECORD_HOME_ENV] = previousRecordHome;
    }
    expect(warned.join('')).toBe('');
    expect(code).toBe(0);
    const rows = await answerRecordFile({ home: recordHome }).rowsForDesk(desk);
    expect(isAnswered(rows) && rows.value.at(-1)?.author).toBe('jwloka');
  });
});
