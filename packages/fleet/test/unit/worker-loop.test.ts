// `readPass` — does this entry gather the table's own readings in the table's
// own order, reading only what the place the pass is in calls for?
import { afterEach, describe, it, expect } from 'vitest';
import { removeTree as rmTree } from '../rm-tree.ts';
import { hostFixture, refsFixture, treesFixture } from '@plot-pm/domain/adapters';
import { agentsFixture } from '@plot-pm/domain/adapters/agents/agents-fixture';
import { buildFixture } from '@plot-pm/domain/adapters/build/build-fixture';
import { deskFixture } from '@plot-pm/domain/adapters/desk/desk-fixture';
import { processesShell } from '@plot-pm/domain/adapters/processes/processes-shell';
import { refusedSlicesFixture } from '@plot-pm/domain/adapters/refused-slices/refused-slices-fixture';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { failed, type BoundedRun } from '@plot-pm/domain';
import { prHoldPersonAt } from '@plot-pm/domain/adapters';
import {
  loopWritesOf,
  prHoldOf,
  readManifestFields,
  readPass,
  readResetRefusals,
  registrationOf,
  type PassConfig,
  type PromptState,
  type WorkerLoopPorts,
} from '../../src/server/entry/worker-loop.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const noBoundedRun: BoundedRun = { run: async () => ({ ok: false, why: 'failed' }) };

const CONFIG: PassConfig = {
  boundSeconds: 28_800,
  maxStartRetries: 3,
  checksWaitSeconds: 1_800,
  correctionBudget: 2,
  sliceMaxRuns: 12,
  sliceMaxSpendUsd: null,
  base: 'origin/main',
};

const RUNNING_NONE: PromptState = { running: null, exit: null, pushedSha: '' };

const ports = (over: Partial<WorkerLoopPorts> = {}): WorkerLoopPorts => ({
  trees: treesFixture(),
  agents: agentsFixture(),
  desk: deskFixture(),
  refs: refsFixture(),
  processes: processesShell({ repoRoot: '/tmp', scriptDir: '/tmp' }),
  boundedRun: noBoundedRun,
  refusedSlices: refusedSlicesFixture(),
  runLog: runLogFixture(),
  build: buildFixture(),
  host: hostFixture(),
  transcriptQuietSeconds: async () => 'unavailable',
  recordSpend: async () => undefined,
  recordRun: async () => null,
  recordLimits: async () => 0,
  sliceCostUsd: async () => null,
  resumeHandleReadings: () => ({ roleSessions: new Set<string>(), head: null }),
  prHold: { read: async () => ({ ok: true, value: { kind: 'absent' } }) },
  ...over,
});

/** Every directory a test made, removed by its exact name after each test. */
const made: string[] = [];
const tempDir = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmTree(dir);
});

const writeManifest = (fields: Record<string, unknown>): string => {
  const dir = tempDir('plot-worker-loop-test-');
  const file = path.join(dir, 'sess.json');
  fs.writeFileSync(file, JSON.stringify(fields, null, 2));
  return file;
};

describe('readManifestFields', () => {
  it('answers every field at its empty value for an empty manifest path', async () => {
    expect(await readManifestFields('')).toEqual({
      session: '',
      worktree: '',
      branch: '',
      base: '',
      attempts: 0,
      correctionAttempts: 0,
      resumeId: '',
      sliceRuns: 0,
    });
  });

  it('answers every field at its empty value for an unreadable file', async () => {
    expect(await readManifestFields('/no/such/file.json')).toEqual({
      session: '',
      worktree: '',
      branch: '',
      base: '',
      attempts: 0,
      correctionAttempts: 0,
      resumeId: '',
      sliceRuns: 0,
    });
  });

  it('reads the fields a manifest carries', async () => {
    const file = writeManifest({
      session: 'sess-1',
      worktree: '/tmp/desk',
      branch: 'infra/x',
      attempts: 2,
      correctionAttempts: 1,
      resumeId: 'resume-1',
    });
    expect(await readManifestFields(file)).toEqual({
      session: 'sess-1',
      worktree: '/tmp/desk',
      branch: 'infra/x',
      base: '',
      attempts: 2,
      correctionAttempts: 1,
      resumeId: 'resume-1',
      sliceRuns: 0,
    });
  });

  it('reads the slice runs recorded for the assigned branch, and none recorded for another', async () => {
    const mine = writeManifest({ branch: 'infra/x', sliceRuns: { branch: 'infra/x', runs: 3 } });
    expect((await readManifestFields(mine)).sliceRuns).toBe(3);
    const other = writeManifest({ branch: 'infra/y', sliceRuns: { branch: 'infra/x', runs: 3 } });
    expect((await readManifestFields(other)).sliceRuns).toBe(0);
  });
});

describe('registrationOf', () => {
  it('answers unset for a hand-started loop (no manifest path)', async () => {
    expect(await registrationOf('')).toBe('unset');
  });

  it('answers gone for a name pointing at nothing', async () => {
    expect(await registrationOf('/no/such/file.json')).toBe('gone');
  });

  it('answers registered for a name that resolves', async () => {
    const file = writeManifest({ session: 'sess-1' });
    expect(await registrationOf(file)).toBe('registered');
  });
});

describe('readResetRefusals', () => {
  it('names a blocked marker', async () => {
    const refusals = await readResetRefusals(
      ports({ trees: treesFixture({ markers: { '/tmp/desk': ['PLOT-BLOCKED.md'] } }) }),
      '/tmp/desk',
    );
    expect(refusals).toEqual(['blocked-marker']);
  });

  it('names uncommitted changes', async () => {
    const refusals = await readResetRefusals(
      ports({ trees: treesFixture({ dirty: { '/tmp/desk': ['a.txt'] } }) }),
      '/tmp/desk',
    );
    expect(refusals).toEqual(['uncommitted-changes']);
  });

  it('answers empty for a clean, unmarked, pushed desk', async () => {
    const refusals = await readResetRefusals(ports(), '/tmp/desk');
    expect(refusals).toEqual([]);
  });
});

describe('readPass — ROWS 1-3, no assignment', () => {
  it('reads the free wait, incrementing across calls through one shared clock', async () => {
    const file = writeManifest({ session: 'sess-1', branch: '' });
    const clock = { since: null as number | null };
    const first = await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(first.assignedBranch).toBe('');
    expect(first.waitedSeconds).toBe(0);
    expect(clock.since).not.toBeNull();
  });

  it('answers gone registration for a manifest file that has vanished', async () => {
    const clock = { since: null as number | null };
    const readings = await readPass(ports(), '/no/such/manifest.json', RUNNING_NONE, CONFIG, clock);
    expect(readings.registration).toBe('gone');
  });

  it('clears the wait clock once an assignment is read', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: Date.now() - 5_000 };
    await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(clock.since).toBeNull();
  });
});

describe('readPass — the SDK runner readings', () => {
  it('reads no hand-back, no local checks and no recorded run, and carries Slice max runs from the config', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const readings = await readPass(ports(), file, RUNNING_NONE, { ...CONFIG, sliceMaxRuns: 7 }, { since: null });
    expect(readings).toMatchObject({
      handBack: null,
      checksResumeId: '',
      handBackSummary: '',
      localChecks: null,
      sliceRuns: 0,
      sliceMaxRuns: 7,
    });
  });
});

describe('readPass — ROW 4, take-up', () => {
  it('reads an unreadable continuation as none when the caller passes no log — #2102', async () => {
    const desk = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-readpass-unreadable-nolog-'));
    made.push(desk);
    fs.mkdirSync(path.join(desk, '.plot-worker.continue.md'));
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: desk });
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, { since: null });
    expect(readings.continuation).toBeNull();
  });

  it('logs a continuation file that is present but unreadable, and reads no continuation — #2102', async () => {
    const desk = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-readpass-unreadable-'));
    made.push(desk);
    fs.mkdirSync(path.join(desk, '.plot-worker.continue.md'));
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: desk });
    const lines: string[] = [];
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, { since: null }, (line) => lines.push(line));
    expect(readings.continuation).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/\.plot-worker\.continue\.md is present but unreadable/);
  });

  it('reads reset refusals and the marker text when the desk holds unlanded work', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const readings = await readPass(
      ports({ trees: treesFixture({ markers: { '/tmp/desk': ['PLOT-BLOCKED.md'] } }) }),
      file,
      RUNNING_NONE,
      CONFIG,
      clock,
    );
    expect(readings.resetRefusals).toEqual(['blocked-marker']);
  });

  it('reads no refusals for a clean desk, ready for the claim', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(readings.resetRefusals).toEqual([]);
    expect(readings.base).toBe('origin/main');
  });

  it('reads the branch the desk is checked out on, alongside the reset refusals', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const readings = await readPass(
      ports({ trees: treesFixture({ branches: { '/tmp/desk': 'infra/x' }, dirty: { '/tmp/desk': ['a.txt'] } }) }),
      file,
      RUNNING_NONE,
      CONFIG,
      clock,
    );
    expect(readings.deskBranch).toBe('infra/x');
  });

  it('reads an empty desk branch for a detached or unreadable checkout', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(readings.deskBranch).toBe('');
  });
});

describe('readPass — ROW 4, the merged-name reading', () => {
  const countingHost = (answer: 'merged' | 'not-merged' | 'fail') => {
    const calls: string[] = [];
    const host = {
      ...hostFixture(),
      prMerged: async (branch: string) => {
        calls.push(branch);
        return answer === 'fail' ? failed('unaskable') : ({ ok: true, value: answer } as const);
      },
    };
    return { host, calls };
  };
  const mergedRow = { number: 41, head: 'infra/x', state: 'MERGED', draft: false, checks: 'none', review: 'none', url: '' };

  it('refuses from a settled index row with no host call', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const { host, calls } = countingHost('not-merged');
    const readings = await readPass(ports({ host, indexRows: async () => [mergedRow] }), file, RUNNING_NONE, CONFIG, { since: null });
    expect(readings.mergedName).toMatchObject({ kind: 'refused', reason: 'branch-merged-before', pr: 41 });
    expect(calls).toEqual([]);
  });

  it('asks the host exactly once where the index holds no row', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const merged = countingHost('merged');
    const refused = await readPass(ports({ host: merged.host, indexRows: async () => [] }), file, RUNNING_NONE, CONFIG, { since: null });
    expect(refused.mergedName).toMatchObject({ kind: 'refused', reason: 'branch-merged-before' });
    expect(merged.calls).toEqual(['infra/x']);
    const fresh = countingHost('not-merged');
    const free = await readPass(ports({ host: fresh.host }), file, RUNNING_NONE, CONFIG, { since: null });
    expect(free.mergedName).toEqual({ kind: 'free' });
    expect(fresh.calls).toEqual(['infra/x']);
  });

  it('reads unaskable where the host fails, and where the index read throws it still asks the host', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const { host, calls } = countingHost('fail');
    const readings = await readPass(
      ports({ host, indexRows: async () => Promise.reject(new Error('unreadable')) }),
      file,
      RUNNING_NONE,
      CONFIG,
      { since: null },
    );
    expect(readings.mergedName).toMatchObject({ kind: 'refused', reason: 'unaskable' });
    expect(calls).toEqual(['infra/x']);
  });

  it('reads nothing of the name with no assignment', async () => {
    const { host, calls } = countingHost('merged');
    const readings = await readPass(ports({ host }), '/no/such/manifest.json', RUNNING_NONE, CONFIG, { since: null });
    expect(readings.mergedName).toEqual({ kind: 'free' });
    expect(calls).toEqual([]);
  });
});

describe('readPass — ROW 4, a continuation answer waiting on the desk', () => {
  it('reads the continuation beside the take-up readings, carrying the manifest resumeId', async () => {
    const dir = tempDir('plot-worker-loop-desk-');
    fs.writeFileSync(path.join(dir, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
    fs.writeFileSync(path.join(dir, '.plot-worker.continue.md'), 'use fetch');
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: dir, resumeId: 'sess-abc123' });
    const clock = { since: null as number | null };
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(readings.continuation).toEqual({ resumeId: 'sess-abc123', text: 'use fetch' });
    expect(readings.deskBranch).toBe('');
  });

  it('reads no continuation where no file sits on the desk, and reads the ordinary take-up fields instead', async () => {
    const dir = tempDir('plot-worker-loop-desk-');
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: dir });
    const clock = { since: null as number | null };
    const readings = await readPass(ports(), file, RUNNING_NONE, CONFIG, clock);
    expect(readings.continuation).toBeNull();
  });
});

describe('readPass — the manifest\'s resumeId', () => {
  const ROLE_HEAD = { firstLine: '{"type":"agent-setting","agentSetting":"unblocker"}', gitBranch: '' };
  const roleReadings = ports({
    resumeHandleReadings: (_wt: string, handle: string) => ({ roleSessions: new Set<string>(), head: handle === 'h-role' ? ROLE_HEAD : null }),
  });

  it('answers an empty resumeId where the manifest names a role transcript', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk', resumeId: 'h-role' });
    const readings = await readPass(roleReadings, file, RUNNING_NONE, CONFIG, { since: null });
    expect(readings.resumeId).toBe('');
  });

  it('keeps the implementer\'s handle', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk', resumeId: 'h-1' });
    const readings = await readPass(roleReadings, file, RUNNING_NONE, CONFIG, { since: null });
    expect(readings.resumeId).toBe('h-1');
  });
});

describe('readPass — ROWS 5-6, a prompt is running', () => {
  it('carries the caller-supplied running reading straight through', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const running: PromptState = {
      running: { verdict: 'idle', transcriptReadable: true },
      exit: null,
      pushedSha: '',
    };
    const readings = await readPass(ports(), file, running, CONFIG, clock);
    expect(readings.running).toEqual({ verdict: 'idle', transcriptReadable: true });
  });
});

describe('readPass — ROWS 7-9, an exit that is not ran', () => {
  it('reads nothing further for unstarted', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk', attempts: 1 });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'unstarted' }, pushedSha: '' };
    const readings = await readPass(ports(), file, prompt, CONFIG, clock);
    expect(readings.exit).toEqual({ answer: 'unstarted' });
    expect(readings.startRetries).toBe(1);
  });
});

describe('readPass — ROW 10, the agent wrote its own marker', () => {
  it('reads the marker text off the worktree root', async () => {
    const dir = tempDir('plot-worker-loop-desk-');
    fs.writeFileSync(path.join(dir, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: a question\n\nmore text\n');
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: dir });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: '' };
    const readings = await readPass(ports(), file, prompt, CONFIG, clock);
    expect(readings.markerWritten).toBe(true);
    expect(readings.markerText).toBe('PLOT-BLOCKED: a question');
  });

  it('reads markerWritten true for a marker file present but empty — empty is not absent', async () => {
    const dir = tempDir('plot-worker-loop-desk-');
    fs.writeFileSync(path.join(dir, 'PLOT-BLOCKED.md'), '');
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: dir });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: '' };
    const readings = await readPass(ports(), file, prompt, CONFIG, clock);
    expect(readings.markerWritten).toBe(true);
    expect(readings.markerText).toBe('');
    expect(readings.resetRefusals).toEqual([]);
  });
});

describe('readPass — ROW 11, unlanded work with no marker', () => {
  it('reads the reset refusals, not sealed', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: '' };
    const readings = await readPass(
      ports({ trees: treesFixture({ dirty: { '/tmp/desk': ['a.txt'] } }) }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.resetRefusals).toEqual(['uncommitted-changes']);
  });
});

describe('readPass — ROW 12a, nothing pushed or no PR open', () => {
  it('reads pushed false when the remote head is absent', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(
      ports({ refs: refsFixture({ branches: [], remoteBranches: [] }) }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.pushed).toBe(false);
    expect(readings.checks).toBeNull();
  });

  it('reads prOpen false when the host has no PR for the branch', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(
      ports({ refs: refsFixture({ remoteBranches: ['infra/x'] }), host: hostFixture({ prs: [] }) }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.pushed).toBe(true);
    expect(readings.prOpen).toBe(false);
    expect(readings.checks).toBeNull();
  });
});

describe('readPass — ROWS 12-18, the CI wait', () => {
  const OPEN_PR = {
    number: 7,
    repo: '',
    head: 'infra/x',
    state: 'OPEN' as const,
    mergedAt: null,
    mergeCommit: '',
    draft: false,
    mergeable: 'unknown' as const,
    review: '' as const,
    checks: 'unknown' as const,
    failingChecks: [],
    url: '',
  };

  const pushedPorts = (over: Partial<WorkerLoopPorts> = {}) =>
    ports({
      refs: refsFixture({ remoteBranches: ['infra/x'], remoteTips: { 'infra/x': 'abc123' } }),
      host: hostFixture({ prs: [OPEN_PR] }),
      ...over,
    });

  it('answers none when Checks wait is disabled', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(pushedPorts(), file, prompt, { ...CONFIG, checksWaitSeconds: 0 }, clock);
    expect(readings.checks).toBe('none');
  });

  it('answers tip-moved when the remote tip is another commit, naming the branch', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(
      pushedPorts({ refs: refsFixture({ remoteBranches: ['infra/x'], remoteTips: { 'infra/x': 'def456' } }) }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.tip).toBe('other');
    expect(readings.checks).toBe('tip-moved');
  });

  it('keeps waiting on an unreadable tip', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(
      pushedPorts({ refs: refsFixture({ remoteBranches: ['infra/x'], remoteTips: {} }) }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.tip).toBe('unknown');
    expect(readings.checks).toBe('wait');
  });

  it('answers settled with the run conclusion once the build connector has one', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const readings = await readPass(
      pushedPorts({
        build: buildFixture({
          shaRuns: { 'infra/x': [{ sha: 'abc123', status: 'completed', conclusion: 'failure', url: '', startedAt: '' }] },
        }),
      }),
      file,
      prompt,
      CONFIG,
      clock,
    );
    expect(readings.checks).toBe('settled');
    expect(readings.checksPassed).toBe(false);
  });

  it('carries the PR mergeable reading from entry, read once and held for the rest of the wait', async () => {
    const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
    const clock = { since: null as number | null };
    const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
    const conflictingPorts = pushedPorts({ host: hostFixture({ prs: [{ ...OPEN_PR, mergeable: 'conflicting' }] }) });
    const readings = await readPass(conflictingPorts, file, prompt, CONFIG, clock);
    expect(readings.mergeable).toBe('conflicting');
  });

  describe('the person hold on row 13', () => {
    const GREEN = buildFixture({
      shaRuns: { 'infra/x': [{ sha: 'abc123', status: 'completed', conclusion: 'success', url: '', startedAt: '' }] },
    });
    const RECORD = { v: 1, pr: 7, at: '2026-12-06T21:53:00.000Z', by: 'jwloka', reason: 'wait for me' };

    const heldAfter = async (store: Pick<WorkerLoopPorts['prHold'], 'read'>): Promise<boolean | undefined> => {
      const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
      const clock = { since: null as number | null };
      const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
      const readings = await readPass(pushedPorts({ build: GREEN, prHold: store }), file, prompt, CONFIG, clock);
      expect(readings.checksPassed).toBe(true);
      return readings.prHeld;
    };

    const onDisk = (text: string | null): WorkerLoopPorts['prHold'] => {
      const dir = tempDir('plot-pr-hold-');
      if (text !== null) fs.writeFileSync(path.join(dir, '7.json'), text);
      return prHoldPersonAt(dir);
    };

    it('reads a hold record on disk as held', async () => {
      expect(await heldAfter(onDisk(JSON.stringify({ ...RECORD, act: 'hold' })))).toBe(true);
    });

    it('reads a lift record as not held', async () => {
      expect(await heldAfter(onDisk(JSON.stringify({ ...RECORD, act: 'lift', reason: '' })))).toBe(false);
    });

    it('reads a missing file as not held', async () => {
      expect(await heldAfter(onDisk(null))).toBe(false);
    });

    it('reads an unparseable file as held', async () => {
      expect(await heldAfter(onDisk('{not json'))).toBe(true);
    });

    it('reads a failing store as held', async () => {
      expect(await heldAfter({ read: async () => failed() })).toBe(true);
    });

    it('reads no record on a pass whose checks did not pass', async () => {
      const asked: number[] = [];
      const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
      const clock = { since: null as number | null };
      const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
      const store = { read: async (pr: number) => (asked.push(pr), failed<never>()) };
      const readings = await readPass(pushedPorts({ prHold: store }), file, prompt, CONFIG, clock);
      expect(readings.prHeld).toBe(false);
      expect(asked).toEqual([]);
    });

    it('reads no record inside a wait that holds no PR number', async () => {
      const asked: number[] = [];
      const file = writeManifest({ session: 'sess-1', branch: 'infra/x', worktree: '/tmp/desk' });
      const clock = { since: Date.now(), pr: null, mergeable: 'mergeable' as const, draft: true, headSha: 'abc123', base: '' };
      const prompt: PromptState = { running: null, exit: { answer: 'ran' }, pushedSha: 'abc123' };
      const store = { read: async (pr: number) => (asked.push(pr), failed<never>()) };
      const readings = await readPass(pushedPorts({ build: GREEN, prHold: store }), file, prompt, CONFIG, clock);
      expect(readings.checksPassed).toBe(true);
      expect(readings.prHeld).toBe(false);
      expect(asked).toEqual([]);
    });
  });
});

describe('loopWritesOf', () => {
  it('answers the writes unchanged where none is checks', () => {
    const writes = [{ kind: 'assignment-clear', session: 's' }] as const;
    expect(loopWritesOf(writes)).toEqual(writes);
  });

  it('leaves a checks write out where the SDK runner runs the checks', () => {
    expect(
      loopWritesOf(
        [
          { kind: 'checks', branch: 'infra/x', worktree: '/w', resumeId: 'r', summary: 's' },
          { kind: 'assignment-clear', session: 's' },
        ],
        true,
      ),
    ).toEqual([{ kind: 'assignment-clear', session: 's' }]);
  });

  it('refuses a checks write without the SDK runner, naming its branch', () => {
    expect(() =>
      loopWritesOf([{ kind: 'checks', branch: 'infra/x', worktree: '/w', resumeId: 'r', summary: 's' }]),
    ).toThrow('a checks write on infra/x without the SDK runner');
  });
});

describe('prHoldOf', () => {
  it('reads the record under the state home', async () => {
    const home = tempDir('plot-state-home-');
    fs.mkdirSync(path.join(home, '.plot', 'state', 'pr-hold'), { recursive: true });
    fs.writeFileSync(
      path.join(home, '.plot', 'state', 'pr-hold', '7.json'),
      JSON.stringify({ v: 1, pr: 7, act: 'hold', at: '2026-12-06T21:53:00.000Z', by: 'jwloka', reason: '' }),
    );
    const read = await prHoldOf({ home: home as never }).read(7);
    expect(read).toMatchObject({ ok: true, value: { kind: 'record' } });
  });

  it('fails every read where the state home is unread', async () => {
    expect((await prHoldOf({ unread: true }).read(7)).ok).toBe(false);
  });
});
