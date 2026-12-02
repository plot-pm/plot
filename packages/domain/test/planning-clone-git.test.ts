// `planningCloneGit` against real repositories: a code repository whose
// `Plan source` names a local clone of a planning repository.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { planningCloneGit, type PlanningCloneAnswer } from '../src/adapters/plan-store/planning-clone-git.js';
import { answered, failed } from '../src/port-result.js';
import type { Trees } from '../src/ports/trees.js';

const SCRIPT_DIR = new URL('../../../skills/plot/scripts', import.meta.url).pathname;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const planText = (lines: readonly string[]): string =>
  ['# A plan', '', '## Status', '', '- **State:** Approved', '', '## Slices', '', '### Only slice', '', ...lines, ''].join('\n');

const SOURCE_LINES = ['- `feature/native` — acme/code: ship it', '- `feature/unplaced` — ship it'];

const fetchOk: Pick<Trees, 'fetch'> = { fetch: async () => answered(undefined) };
const fetchFails: Pick<Trees, 'fetch'> = { fetch: async () => failed<void>() };

/** Branch names the answer's plans hold at the clone's `origin/<default>`. */
const branchesOf = async (answer: PlanningCloneAnswer): Promise<string[]> => {
  if (answer.kind !== 'source') throw new Error(`expected a source, got ${JSON.stringify(answer)}`);
  const store = answer.plans(`origin/${answer.mainBranch}`);
  const files = await store.listPlans();
  if (!files.ok) throw new Error('listPlans failed');
  const records = await store.readPlans(files.value);
  if (!records.ok) throw new Error('readPlans failed');
  return records.value.flatMap((r) => r.slices.flatMap((s) => s.branches.map((b) => b.branch)));
};

// Each case builds three repositories and runs the config script several times.
describe('planningCloneGit', { timeout: 30_000 }, () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  /**
   * A bare planning repository with one plan, a clone of it whose origin URL
   * names `acme/plans`, and a code repository whose origin names `acme/code`.
   */
  const estate = (opts: { ownPlan?: boolean; source?: (root: string) => string } = {}) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-planning-clone-')));
    roots.push(root);
    const plansBare = path.join(root, 'plans.git');
    const plansWork = path.join(root, 'plans-work');
    const clone = path.join(root, 'plans');
    git(root, 'init', '-q', '--bare', '-b', 'main', plansBare);
    git(root, 'clone', '-q', plansBare, plansWork);
    fs.mkdirSync(path.join(plansWork, 'docs/plans'), { recursive: true });
    fs.writeFileSync(path.join(plansWork, 'docs/plans/2026-12-01-a-plan.md'), planText(SOURCE_LINES));
    git(plansWork, 'add', '-A');
    git(plansWork, 'commit', '-q', '-m', 'plan');
    git(plansWork, 'push', '-q', 'origin', 'HEAD:main');
    git(root, 'clone', '-q', plansBare, clone);
    // A URL that names the repository and that no fetch reaches.
    git(clone, 'remote', 'set-url', 'origin', 'https://plans.invalid/acme/plans.git');

    const codeBare = path.join(root, 'code.git');
    const code = path.join(root, 'code');
    git(root, 'init', '-q', '--bare', '-b', 'main', codeBare);
    git(root, 'clone', '-q', codeBare, code);
    const declared = opts.source === undefined ? clone : opts.source(root);
    fs.writeFileSync(path.join(code, 'CLAUDE.md'), `# Code\n\n## Plot Config\n\n- **Plan source:** ${declared}\n`);
    if (opts.ownPlan === true) {
      fs.mkdirSync(path.join(code, 'docs/plans'), { recursive: true });
      fs.writeFileSync(path.join(code, 'docs/plans/2026-11-30-own.md'), planText(['- `feature/own` — ship it']));
    }
    git(code, 'add', '-A');
    git(code, 'commit', '-q', '-m', 'code');
    git(code, 'push', '-q', 'origin', 'HEAD:main');
    git(code, 'fetch', '-q', 'origin');
    git(code, 'remote', 'set-url', 'origin', 'https://code.invalid/acme/code.git');
    return { root, clone, code, plansWork };
  };

  const readerOf = (code: string, trees: Pick<Trees, 'fetch'> = fetchOk) => planningCloneGit({ repoRoot: code, scriptDir: SCRIPT_DIR }, trees);

  it('reads the clone’s plans at origin/<default> after a fetch, with the clone’s repository', async () => {
    const { code } = estate();
    const reader = readerOf(code);
    await reader.refresh();
    const answer = await reader.read();
    expect(answer).toMatchObject({ kind: 'source', repo: 'acme/plans', mainBranch: 'main', planDir: 'docs/plans/' });
    expect(await branchesOf(answer)).toEqual(['feature/native', 'feature/unplaced']);
  });

  it('reads origin/<default>, not the clone’s working tree', async () => {
    const { clone, code } = estate();
    fs.writeFileSync(path.join(clone, 'docs/plans/2026-12-01-a-plan.md'), planText(['- `feature/tree-only` — acme/code: ship it']));
    git(clone, 'commit', '-q', '-am', 'local only');
    const reader = readerOf(code);
    await reader.refresh();
    expect(await branchesOf(await reader.read())).toEqual(['feature/native', 'feature/unplaced']);
  });

  it('reads a moved origin/<default> after the next fetch', async () => {
    const { clone, code, plansWork } = estate();
    const reader = readerOf(code);
    await reader.refresh();
    expect(await branchesOf(await reader.read())).toEqual(['feature/native', 'feature/unplaced']);
    fs.writeFileSync(path.join(plansWork, 'docs/plans/2026-12-01-a-plan.md'), planText(['- `feature/moved` — acme/code: ship it']));
    git(plansWork, 'commit', '-q', '-am', 'moved');
    git(plansWork, 'push', '-q', clone, 'HEAD:refs/remotes/origin/main');
    await reader.refresh();
    expect(await branchesOf(await reader.read())).toEqual(['feature/moved']);
  });

  it('answers unknown before the first fetch', async () => {
    const { code } = estate();
    expect(await readerOf(code).read()).toMatchObject({ kind: 'unknown', reason: 'not-fetched' });
  });

  it('answers unknown on a failed fetch and does not fall back to this repository’s plans', async () => {
    const { code } = estate();
    const reader = readerOf(code, fetchFails);
    await reader.refresh();
    const answer = await reader.read();
    expect(answer).toMatchObject({ kind: 'unknown', reason: 'fetch-failed' });
    expect(answer.kind === 'unknown' ? answer.sentence : '').toContain('could not be fetched');
  });

  it('answers unknown on a real fetch that reaches no host', async () => {
    const { code } = estate();
    const reader = planningCloneGit({ repoRoot: code, scriptDir: SCRIPT_DIR });
    await reader.refresh();
    expect(await reader.read()).toMatchObject({ kind: 'unknown', reason: 'fetch-failed' });
  });

  it('reads the clone’s refs as they are on an offline read', async () => {
    const { code } = estate();
    expect(await branchesOf(await readerOf(code).read({ offline: true }))).toEqual(['feature/native', 'feature/unplaced']);
  });

  it('answers unknown for a path that holds no repository', async () => {
    const { code } = estate({ source: (root) => path.join(root, 'missing') });
    expect(await readerOf(code).read({ offline: true })).toMatchObject({ kind: 'unknown', reason: 'clone-unreadable' });
  });

  it('answers unknown for a clone with no origin', async () => {
    const { clone, code } = estate();
    git(clone, 'remote', 'remove', 'origin');
    expect(await readerOf(code).read({ offline: true })).toMatchObject({ kind: 'unknown', reason: 'no-origin' });
  });

  it('refuses a key that names this repository’s own path', async () => {
    const { code } = estate({ source: (root) => path.join(root, 'code') });
    expect(await readerOf(code).read({ offline: true })).toMatchObject({ kind: 'unknown', reason: 'same-repository' });
  });

  it('refuses two homes: this repository still holds an unfinished plan', async () => {
    const { code } = estate({ ownPlan: true });
    const reader = readerOf(code);
    await reader.refresh();
    expect(await reader.read()).toMatchObject({ kind: 'unknown', reason: 'two-homes' });
  });

  it('reads this repository where the key is absent, and fetches nothing', async () => {
    const { code } = estate();
    fs.writeFileSync(path.join(code, 'CLAUDE.md'), '# Code\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
    let fetches = 0;
    const reader = planningCloneGit({ repoRoot: code, scriptDir: SCRIPT_DIR }, { fetch: async () => { fetches += 1; return answered(undefined); } });
    await reader.refresh();
    expect(await reader.read()).toEqual({ kind: 'own' });
    expect(fetches).toBe(0);
  });
});
