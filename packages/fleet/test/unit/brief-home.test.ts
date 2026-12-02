// The brief gate and the brief ask for a plan that lives in a planning
// repository: the gate reads the clone's State branch and default branch, and
// the ask names the clone and the planning repository.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { briefHomeOf, findMissingBriefs, type BriefHome } from '../../src/shared/auto-dispatch.js';
import { briefAskPrompt } from '../../src/shared/brief-ask.js';
import { removeTree } from '../rm-tree.mjs';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

/** A planning clone whose origin holds one brief on `main` and one on `plot/state`, and a code repository with none. */
const estate = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-brief-home-')));
  roots.push(root);
  const bare = path.join(root, 'plans.git');
  const clone = path.join(root, 'plans');
  const code = path.join(root, 'code');
  git(root, 'init', '-q', '--bare', '-b', 'main', bare);
  git(root, 'clone', '-q', bare, clone);
  fs.mkdirSync(path.join(clone, '.plot', 'briefs'), { recursive: true });
  fs.writeFileSync(path.join(clone, '.plot', 'briefs', 'on-main.md'), 'brief\n');
  git(clone, 'add', '-A');
  git(clone, 'commit', '-qm', 'main brief');
  git(clone, 'push', '-q', 'origin', 'HEAD:main');
  fs.writeFileSync(path.join(clone, '.plot', 'briefs', 'on-state.md'), 'brief\n');
  git(clone, 'add', '-A');
  git(clone, 'commit', '-qm', 'state brief');
  git(clone, 'push', '-q', 'origin', 'HEAD:plot/state');
  git(clone, 'fetch', '-q', 'origin');
  git(root, 'init', '-q', '-b', 'main', code);
  git(code, 'commit', '-q', '--allow-empty', '-m', 'code');
  return { clone, code };
};

describe('findMissingBriefs with a planning clone', () => {
  it('reads the clone’s State branch and default branch, and not the code repository', () => {
    const { clone, code } = estate();
    const home: BriefHome = { root: clone, repo: 'acme/plans', main: 'main', refs: ['origin/plot/state', 'origin/main'] };
    const candidates = ['feature/on-main', 'feature/on-state', 'feature/nowhere'];
    expect(findMissingBriefs(code, candidates, home)).toEqual(new Set(['feature/nowhere']));
  });

  it('reads origin/main of the repository itself where no home is given', () => {
    const { code } = estate();
    expect(findMissingBriefs(code, ['feature/on-main'])).toEqual(new Set(['feature/on-main']));
  });
});

describe('briefHomeOf', () => {
  const source = { kind: 'source', root: '/plans', repo: 'acme/plans', mainBranch: 'trunk', planDir: 'docs/plans/' } as const;
  const reader = (answer: unknown) => ({ read: async () => answer }) as never;

  it('reads the State branch first where the clone declares one', async () => {
    expect(await briefHomeOf({ planningClone: reader({ ...source, stateBranch: 'plot/state' }) })).toEqual({
      root: '/plans',
      repo: 'acme/plans',
      main: 'trunk',
      refs: ['origin/plot/state', 'origin/trunk'],
    });
  });

  it('reads the default branch alone where no State branch is declared', async () => {
    expect((await briefHomeOf({ planningClone: reader({ ...source, stateBranch: '' }) }))?.refs).toEqual(['origin/trunk']);
  });

  it('gives no home with no reader, an own answer or an unknown answer', async () => {
    expect(await briefHomeOf({})).toBeUndefined();
    expect(await briefHomeOf({ planningClone: reader({ kind: 'own' }) })).toBeUndefined();
    expect(await briefHomeOf({ planningClone: reader({ kind: 'unknown', reason: 'fetch-failed', sentence: 'x' }) })).toBeUndefined();
  });
});

describe('briefAskPrompt with a planning clone', () => {
  it('names the clone, the planning repository and the clone’s default branch', () => {
    const prompt = briefAskPrompt('a-plan', 'feature/a-slice', 'trunk', 'abc1234', { root: '/plans', repo: 'acme/plans' });
    expect(prompt).toContain('/plot-implement a-plan --at abc1234');
    expect(prompt).toContain('/plans');
    expect(prompt).toContain('trunk of acme/plans');
    expect(prompt).toContain('.plot/briefs/a-slice.md');
    expect(prompt).toContain('origin/trunk');
  });

  it('is unchanged where no home is given', () => {
    expect(briefAskPrompt('a-plan', 'feature/a-slice', 'main', 'abc1234')).toBe(
      '/plot-implement a-plan --at abc1234 — write the hand-off brief for branch `feature/a-slice` at .plot/briefs/a-slice.md, then commit and push it to main. The dispatch gate reads that path on origin/main, so a brief left uncommitted is invisible to it.',
    );
  });
});
