import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { planStoreRef } from '../src/adapters/plan-store/plan-store-ref.ts';
import { refsGit } from '../src/adapters/refs/refs-git.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import { isAnswered } from '../src/port-result.ts';
import { readBranchPlans } from '../src/workflows/board-card-reads.ts';
import { readEstate } from '../src/workflows/plan-walk-estate.ts';
import { tempDirs } from './fixtures/temp-dirs.ts';

const tempDir = tempDirs();
const PLOT_ROOT = new URL('../../..', import.meta.url).pathname;

const planText = (title: string, branch: string): string =>
  [`# ${title}`, '', '## Status', '', '- **Phase:** Draft', '', '## Slices', '', '### Only slice', '', `- \`${branch}\` — the work`, ''].join('\n');

/**
 * A repository whose `origin/main` holds no plan, whose `origin/idea/pushed`
 * holds `pushed.md`, and whose local-only `idea/unpushed` holds `unpushed.md`.
 */
const repoWithLocalOnlyPlan = (): string => {
  const dir = tempDir('origin-readers-');
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  git('config', 'commit.gpgsign', 'false');
  mkdirSync(join(dir, 'docs/plans'), { recursive: true });
  writeFileSync(join(dir, 'docs/plans/.keep'), '');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  for (const [branch, file] of [['idea/pushed', 'pushed'], ['idea/unpushed', 'unpushed']] as const) {
    git('checkout', '-q', '-b', branch, 'main');
    writeFileSync(join(dir, `docs/plans/2026-12-19-${file}.md`), planText(file, branch));
    git('add', '-A');
    git('commit', '-q', '-m', `plan: ${file}`);
  }
  git('update-ref', 'refs/remotes/origin/idea/pushed', 'idea/pushed');
  git('branch', '-q', '-D', 'idea/pushed');
  git('checkout', '-q', 'main');
  return dir;
};

describe('the origin-ref readers do not read a local-only plan branch', () => {
  it('readEstate reads the pushed branch plan and not the local-only one', async () => {
    const dir = repoWithLocalOnlyPlan();
    const refs = refsGit(shellContext(dir));
    const store = planStoreRef(refs, shellContext(PLOT_ROOT), 'origin/main', 'docs/plans');
    const estate = await readEstate(refs, store, {
      mainBranch: 'main',
      planDir: 'docs/plans/',
      activeDir: 'docs/plans/active/',
      deliveredDir: 'docs/plans/delivered/',
      prefixes: ['idea'],
    });
    if (!isAnswered(estate)) throw new Error('readEstate should answer');
    expect(estate.value.plans.map((p) => [p.blob.source, p.record.file])).toEqual([
      ['idea/pushed', 'docs/plans/2026-12-19-pushed.md'],
    ]);
  });

  it('the shared readBranchPlans reads the pushed branch plan and not the local-only one', async () => {
    const dir = repoWithLocalOnlyPlan();
    const refs = refsGit(shellContext(dir));
    const main = await refs.resolve('origin/main');
    if (!main.ok) throw new Error('origin/main should resolve');
    const store = planStoreRef(refs, shellContext(PLOT_ROOT), 'origin/main', 'docs/plans');
    const read = await readBranchPlans(refs, store, {
      mainBranch: 'main',
      mainSha: main.value,
      planDir: 'docs/plans/',
      prefixes: ['idea'],
      recordSource: { stateBranch: '', defaultBranch: 'main' },
    });
    if (!isAnswered(read)) throw new Error('readBranchPlans should answer');
    expect(read.value.map((plan) => [plan.branch, plan.path])).toEqual([
      ['idea/pushed', 'docs/plans/2026-12-19-pushed.md'],
    ]);
  });
});
