import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DefaultBranchReading, Pr } from '@plot-pm/domain';
import { answered } from '@plot-pm/domain';
import { defaultBranchFile, prHoldPersonFile } from '@plot-pm/domain/adapters';
import { mergeAt as realMergeAt } from '@plot-pm/domain/workflows/merge';

import type { MergePorts } from '../../src/server/entry/merge.ts';
import { removeTree } from '../rm-tree.mjs';
import { gitStateHome } from '../state-home-root.ts';

/**
 * The board's merge ports read a person's hold from the state home.
 *
 * The entry's `mergeAt` is replaced so the test captures the ports
 * `mergePortsFor` composes; the domain's real `mergeAt` then runs over them,
 * with only the host and the script port stubbed. A hold record on disk must
 * reach the refusal: a port wired to an empty store would merge.
 */

const captured: MergePorts[] = [];
vi.mock('../../src/server/entry/merge.ts', () => ({
  mergeAt: vi.fn(async (ports: MergePorts) => {
    captured.push(ports);
    return { merged: false, reason: 'host-refused', detail: 'stubbed' };
  }),
}));

const { run } = await import('../../src/server/entry/main.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const HEAD = 'a'.repeat(40);

const made: string[] = [];
const savedEnv = { root: process.env.PLOT_REPO_ROOT, scripts: process.env.PLOT_SCRIPTS_DIR };
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  captured.splice(0);
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  for (const dir of made.splice(0)) removeTree(dir);
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

/** A clone whose `origin` holds `main` at one commit; returns the clone and that commit. */
const repoWithOrigin = (): { repoRoot: string; tip: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-merge-held-'));
  made.push(base);
  const origin = path.join(base, 'origin.git');
  const repoRoot = path.join(base, 'repo');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'init', '-q', '-b', 'main', repoRoot);
  git(repoRoot, 'remote', 'add', 'origin', origin);
  git(repoRoot, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(repoRoot, 'push', '-q', 'origin', 'main');
  return { repoRoot, tip: git(repoRoot, 'rev-parse', 'HEAD') };
};

const greenAt = (tip: string): DefaultBranchReading => {
  const now = new Date().toISOString();
  return {
    v: 1, branch: 'main', headSha: tip, head: 'green', settled: { sha: tip, state: 'green' },
    failingRuns: [], headSince: now, askedAt: now, at: now,
  };
};

const pr = (base: string): Pr => ({
  number: 7, repo: '', head: 'feature/x', base, state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [],
  url: '', author: '', headSha: HEAD, checksSha: HEAD,
});

/** Runs the domain's `mergeAt` over the entry's ports as a person, with the host answering `lookup`. */
const mergeOver = async (ports: MergePorts, lookup: Pr) => {
  const calls: string[][] = [];
  const out = await realMergeAt(
    {
      ...ports,
      caller: 'person',
      host: {
        backend: async () => answered('github'),
        prState: async () => answered(lookup),
        prReview: async () => answered({ sha: HEAD, state: 'success', description: '', time: '', bypass: false }),
        reviewWriter: async () => answered(''),
        prConversation: async () => answered({ prAuthor: 'author', rows: [] }),
      } as unknown as MergePorts['host'],
      scripts: {
        hostSaid: async (args: string[]) => {
          calls.push(args);
          return { answer: 'answered', said: '' };
        },
      } as unknown as MergePorts['scripts'],
    },
    7,
    HEAD,
  );
  return { out, calls };
};

describe('plot-ask merge reads a person\'s hold of the PR', () => {
  it('refuses person-hold for a held PR into main and into a sprint base, with no pr-merge call', async () => {
    const { repoRoot, tip } = repoWithOrigin();
    const home = gitStateHome(repoRoot);
    expect((await defaultBranchFile(home).write(greenAt(tip))).ok).toBe(true);
    process.env.PLOT_REPO_ROOT = repoRoot;
    process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;

    expect(await run(['merge', '7', HEAD], HERE, vi.fn())).toBe(1);
    const ports = captured[0]!;

    expect((await mergeOver(ports, pr('main'))).out).toMatchObject({ merged: true, pr: 7 });

    expect((await prHoldPersonFile(home).write({ v: 1, pr: 7, act: 'hold', at: '2026-12-06T21:53:00Z', by: 'jwloka', reason: 'demo' })).ok).toBe(true);
    for (const base of ['main', 'sprint/x']) {
      const { out, calls } = await mergeOver(ports, pr(base));
      expect(out).toMatchObject({ merged: false, reason: 'person-hold' });
      expect(calls).toEqual([]);
    }
  });
});
