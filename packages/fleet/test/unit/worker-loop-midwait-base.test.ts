// The checks wait's mid-wait conflict read against a base that moved on origin
// (#2620): the real `treesGit.mergeConflict` and `refsRemoteGit.fetchRemoteHead`
// over a bare origin and a desk whose `origin/main` nobody else fetches.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hostFixture, refsFixture, refsRemoteGit, treesFixture, treesGit } from '@plot-pm/domain/adapters';
import { agentsFixture } from '@plot-pm/domain/adapters/agents/agents-fixture';
import { buildFixture } from '@plot-pm/domain/adapters/build/build-fixture';
import { deskFixture } from '@plot-pm/domain/adapters/desk/desk-fixture';
import { refusedSlicesFixture } from '@plot-pm/domain/adapters/refused-slices/refused-slices-fixture';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import type { Pr, Refs, Trees } from '@plot-pm/domain';
import { removeTree } from '../rm-tree.ts';
import { PASS_INTERVAL_MS, readPass, type WorkerLoopPorts } from '../../src/server/entry/worker-loop.ts';

const BRANCH = 'bug/x';

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) removeTree(dir);
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

const commitFile = (cwd: string, file: string, text: string, subject: string): void => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-q', '-m', subject);
};

/**
 * A bare origin, a clone holding the desk as a worktree on {@link BRANCH}, and
 * a second clone that pushes to origin's `main` without touching the first.
 */
const estate = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-midwait-base-'));
  made.push(dir);
  const origin = path.join(dir, 'origin.git');
  const repo = path.join(dir, 'repo');
  const other = path.join(dir, 'other');
  const desk = path.join(dir, 'desk');
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, repo);
  git(repo, 'checkout', '-q', '-b', 'main');
  commitFile(repo, 'a.txt', 'one\n', 'base');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'worktree', 'add', '-q', '-b', BRANCH, desk, 'origin/main');
  commitFile(desk, 'a.txt', 'branch\n', 'branch edit');
  git(desk, 'push', '-q', 'origin', BRANCH);
  git(dir, 'clone', '-q', origin, other);
  const landConflict = (): void => {
    commitFile(other, 'a.txt', 'main\n', 'conflicting edit');
    git(other, 'push', '-q', 'origin', 'main');
  };
  return { dir, repo, desk, landConflict };
};

const config = () => ({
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

/** The ports a pass reads, with `trees` and `refs` supplied by the test. */
const portsWith = (trees: Trees, refs: Refs): WorkerLoopPorts => {
  const pr: Pr = { number: 7, head: BRANCH, state: 'OPEN', mergeable: 'mergeable', base: 'main' } as Pr;
  return {
    trees,
    agents: agentsFixture({}),
    desk: deskFixture({}),
    refs,
    processes: {
      isAlive: async () => ({ ok: true, value: true }),
      workerState: async () => ({ ok: false, why: 'failed' }),
      startedAt: async () => ({ ok: false, why: 'failed' }),
      uptimeSeconds: async () => ({ ok: true, value: null }),
      childrenOf: async () => ({ ok: true, value: [100] }),
      activity: async () => ({ ok: true, value: 'idle' }),
    },
    boundedRun: { run: async () => ({ ok: false, why: 'failed' }) },
    refusedSlices: refusedSlicesFixture(),
    runLog: runLogFixture(),
    build: buildFixture({ shaRuns: { [BRANCH]: [{ sha: 'sha-1', status: 'in_progress', conclusion: null, url: 'u', startedAt: '' }] } }),
    host: hostFixture({ prs: [pr] }),
    transcriptQuietSeconds: async () => 5000,
    recordSpend: async () => undefined,
    recordRun: async () => null,
    recordLimits: async () => 0,
    sliceCostUsd: async () => null,
    resumeHandleReadings: () => ({ roleSessions: new Set<string>(), head: null }),
    prHold: { read: async () => ({ ok: true, value: { kind: 'absent' } }) },
  } as WorkerLoopPorts;
};

const writeManifest = (dir: string, desk: string): string => {
  const file = path.join(dir, 'sess.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ session: 'sess-1', worktree: desk, branch: BRANCH, attempts: 0, correctionAttempts: 0, resumeId: '' }),
  );
  return file;
};

const ran = { running: null, exit: { answer: 'ran' as const, status: 0, ranSeconds: 5 }, pushedSha: 'sha-1' } as never;

describe('the checks wait reads mergeability against a fetched base (#2620)', () => {
  it('answers conflicting on a later pass when a conflicting commit lands on origin main mid-wait', async () => {
    const e = estate();
    const context = { repoRoot: e.repo, scriptDir: path.join(e.repo, 'skills/plot/scripts') };
    const real = { trees: treesGit(context), refs: refsRemoteGit(context) };
    const fixtureTrees = treesFixture({ quiet: { [e.desk]: 5000 }, commits: { [e.desk]: 'no' } });
    const fixtureRefs = refsFixture({ ahead: { [BRANCH]: 0 }, shas: { HEAD: 'sha-1' }, remoteBranches: [BRANCH], remoteTips: { [BRANCH]: 'sha-1' } });
    const ports = portsWith(
      { ...fixtureTrees, mergeConflict: real.trees.mergeConflict },
      { ...fixtureRefs, fetchRemoteHead: real.refs.fetchRemoteHead },
    );
    const manifest = writeManifest(e.dir, e.desk);
    const clock = { since: null, pr: null, mergeable: null, base: '' };

    const entry = await readPass(ports, manifest, ran, config(), clock);
    expect(entry).toMatchObject({ pr: 7, mergeable: 'mergeable' });
    expect(clock.since).not.toBeNull();

    e.landConflict();
    const before = git(e.repo, 'rev-parse', 'origin/main');

    const midWait = await readPass(ports, manifest, ran, config(), clock);
    expect(midWait).toMatchObject({ pr: 7, mergeable: 'conflicting' });
    expect(git(e.repo, 'rev-parse', 'origin/main')).not.toBe(before);
  });

  it('keeps the entry reading and asks no merge-tree when the base fetch answers unknown', async () => {
    const e = estate();
    let asked = 0;
    const trees: Trees = {
      ...treesFixture({ quiet: { [e.desk]: 5000 }, commits: { [e.desk]: 'no' } }),
      mergeConflict: async () => {
        asked += 1;
        return { ok: true, value: 'conflicting' as const };
      },
    };
    const refs: Refs = {
      ...refsFixture({ ahead: { [BRANCH]: 0 }, shas: { HEAD: 'sha-1' }, remoteBranches: [BRANCH], remoteTips: { [BRANCH]: 'sha-1' } }),
      fetchRemoteHead: async () => ({ ok: true, value: 'unknown' as const }),
    };
    const ports = portsWith(trees, refs);
    const manifest = writeManifest(e.dir, e.desk);
    const clock = { since: null, pr: null, mergeable: null, base: '' };

    await readPass(ports, manifest, ran, config(), clock);
    const midWait = await readPass(ports, manifest, ran, config(), clock);
    expect(asked).toBe(0);
    expect(midWait).toMatchObject({ pr: 7, mergeable: 'mergeable' });
  });
});
