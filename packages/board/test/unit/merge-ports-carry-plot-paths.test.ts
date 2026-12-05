import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DefaultBranchReading, Pr } from '@plot-pm/domain';
import { answered } from '@plot-pm/domain';
import { mergeAt as realMergeAt } from '@plot-pm/domain/workflows/merge';

import type { BuildBoardOptions } from '../../src/server/board.js';
import type { MergePorts } from '../../src/server/entry/merge.js';
import { mergePortsFor } from '../../src/server/entry/merge-ports.js';
import { BOOKKEEPING_TAIL, CODE_TAIL, SIX_BOOKKEEPING_TAIL, SIX_CODE_TAIL, type WindowInstant } from '../fixtures/main-window-2026-11-24.js';
import { removeTree } from '../rm-tree.mjs';
import { gitStateHome } from '../state-home-root.js';

/**
 * `plot-ask.mjs merge` AND THE RELEASE APPROVAL CARRY THE PLOT PATH SET.
 *
 * `mergeAt` accepts a tip past the settled commit only where `plotPaths` is
 * set. The replay reads `plotPaths` off the ports `mergePortsFor` composes and
 * feeds each fixture interval's line, newest first, through the refs port, so
 * a test passes only where the composition carries the set.
 */

const captured: MergePorts[] = [];
vi.mock('../../src/server/entry/merge.js', () => ({
  mergeAt: vi.fn(async (ports: MergePorts) => {
    captured.push(ports);
    return { merged: false, reason: 'host-refused', detail: 'stubbed' };
  }),
}));

const { run } = await import('../../src/server/entry/main.js');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const REAL_BUILD = path.resolve(HERE, '../../build.mjs');
const HEAD = 'b'.repeat(40);

const made: string[] = [];
const savedEnv = {
  root: process.env.PLOT_REPO_ROOT,
  scripts: process.env.PLOT_SCRIPTS_DIR,
  unattended: process.env.PLOT_UNATTENDED,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  captured.splice(0);
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_UNATTENDED', savedEnv.unattended);
  for (const dir of made.splice(0)) removeTree(dir);
});

/** A repository holding this checkout's `packages/board/build.mjs`, so the path set names the bundles. */
const repo = (): BuildBoardOptions => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-merge-paths-'));
  made.push(repoRoot);
  gitStateHome(repoRoot);
  fs.mkdirSync(path.join(repoRoot, 'packages/board'), { recursive: true });
  fs.copyFileSync(REAL_BUILD, path.join(repoRoot, 'packages/board/build.mjs'));
  return { repoRoot, scriptsDir: REAL_SCRIPTS };
};

const readingOf = (instant: WindowInstant, state: 'green' | 'red'): DefaultBranchReading => ({
  v: 1,
  branch: 'main',
  headSha: instant.tip,
  head: 'pending',
  settled: { sha: instant.settled.sha, state },
  failingRuns: [],
  headSince: instant.from,
  askedAt: instant.settled.askedAt,
  at: instant.settled.askedAt,
});

const pr: Pr = {
  number: 3708, repo: '', head: 'bug/the-board-reader-reads-main', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [],
  url: '', author: '', headSha: HEAD, checksSha: HEAD,
};

/** `mergeAt` over the composed ports, with the reading, the tip, the line, the host and the script port replayed. */
const replay = async (ports: MergePorts, instant: WindowInstant, state: 'green' | 'red' = 'green') => {
  const files = new Map(instant.line.commits.map((c) => [c.sha, c.files]));
  return realMergeAt(
    {
      ...ports,
      caller: 'person',
      now: () => Date.parse(instant.from) + 60_000,
      defaultBranch: { ...ports.defaultBranch, read: async () => answered(readingOf(instant, state)) },
      refs: {
        ...ports.refs,
        remoteSha: async () => answered({ sha: instant.tip }),
        defaultBranch: async () => answered('main'),
        firstParentCommits: async (range: string) => {
          expect(range).toBe(`${instant.settled.sha}..${instant.tip}`);
          return answered(instant.line.commits.map((c) => ({ sha: c.sha, tree: '', subject: '', forward: false })));
        },
        commitFiles: async (sha: string) => {
          const changed = files.get(sha);
          return changed === undefined || changed === 'unknown' ? { ok: false, why: 'unaskable' } : answered(changed);
        },
      } as MergePorts['refs'],
      host: {
        backend: async () => answered('github'),
        prState: async () => answered(pr),
        prReview: async () => answered({ sha: HEAD, state: 'success', description: '', time: '', bypass: false }),
        reviewWriter: async () => answered(''),
        prConversation: async () => answered({ prAuthor: 'author', rows: [] }),
      } as unknown as MergePorts['host'],
      scripts: { hostSaid: async () => ({ answer: 'answered', said: '' }) } as unknown as MergePorts['scripts'],
      repair: undefined,
      build: undefined,
      stateSync: undefined,
    } as MergePorts,
    pr.number,
    HEAD,
  );
};

/** The ports `plot-ask.mjs merge` composes, captured through the entry. */
const askPorts = async (opts: BuildBoardOptions): Promise<MergePorts> => {
  process.env.PLOT_REPO_ROOT = opts.repoRoot;
  process.env.PLOT_SCRIPTS_DIR = opts.scriptsDir;
  delete process.env.PLOT_UNATTENDED;
  expect(await run(['merge', String(pr.number), HEAD], HERE, vi.fn())).toBe(1);
  expect(captured).toHaveLength(1);
  return captured[0]!;
};

describe('the merge ports carry the plot path set', () => {
  it('plot-ask merge passes the bookkeeping tail', async () => {
    const ports = await askPorts(repo());
    expect(ports.plotPaths).toContain('skills/plot/scripts/board/plot-ask.mjs');
    expect(BOOKKEEPING_TAIL.line.commits).toHaveLength(2);
    expect(await replay(ports, BOOKKEEPING_TAIL)).toMatchObject({ merged: true, pr: pr.number, sha: HEAD });
  });

  it('plot-ask merge refuses the code tail', async () => {
    const ports = await askPorts(repo());
    expect(await replay(ports, CODE_TAIL)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
  });

  it('plot-ask merge passes a bookkeeping tail of six commits', async () => {
    const ports = await askPorts(repo());
    expect(SIX_BOOKKEEPING_TAIL.line.commits).toHaveLength(6);
    expect(await replay(ports, SIX_BOOKKEEPING_TAIL)).toMatchObject({ merged: true, pr: pr.number, sha: HEAD });
  });

  it('plot-ask merge refuses a tail of six commits with one code path', async () => {
    const ports = await askPorts(repo());
    expect(SIX_CODE_TAIL.line.commits).toHaveLength(6);
    expect(await replay(ports, SIX_CODE_TAIL)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
  });

  it('the release approval\'s ports carry the set and pass the bookkeeping tail', async () => {
    const opts = repo();
    // passkey.ts composes its ports by this call.
    const ports = await mergePortsFor(opts, 'person');
    expect(ports.plotPaths).toEqual((await askPorts(opts)).plotPaths);
    expect(await replay(ports, BOOKKEEPING_TAIL)).toMatchObject({ merged: true });
    expect(await replay(ports, CODE_TAIL)).toMatchObject({ merged: false, reason: 'default-branch-unsettled' });
  });

  it('a red settled reading is not covered on a bookkeeping tail', async () => {
    const ports = await askPorts(repo());
    expect(await replay(ports, BOOKKEEPING_TAIL, 'red')).toMatchObject({ merged: false, reason: 'default-branch-red' });
  });
});
