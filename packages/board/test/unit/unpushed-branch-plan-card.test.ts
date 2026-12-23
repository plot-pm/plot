import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { buildBoard, planEstate } from '../../src/server/board.ts';
import type { Card } from '../../src/contract/schema.ts';
import { rmTree } from '../helpers.ts';

// A plan `/plot-idea` wrote on a local `idea/<slug>` branch that nobody pushed
// (#4289). Each case builds a real repository: `origin/*` refs are written with
// `update-ref`, so no remote and no network is involved.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, '../../../../skills/plot/scripts');
const PLAN = 'docs/plans/2026-12-19-first-plan.md';

const made: string[] = [];
const savedRoot = process.env.PLOT_REPO_ROOT;
afterEach(() => {
  if (savedRoot === undefined) delete process.env.PLOT_REPO_ROOT;
  else process.env.PLOT_REPO_ROOT = savedRoot;
  for (const dir of made.splice(0)) rmTree(dir);
});

const planText = (title: string, assignee = 'Ada Lovelace'): string => [
  `# ${title}`, '', '## Status', '', '- **Phase:** Draft', '- **Type:** feature', `- **Assignee:** ${assignee}`, '',
  '## Slices', '', '### Only', '', '- `feature/first-plan` — the work', '',
].join('\n');

/** A repository whose `origin/main` holds no plan, and a git runner in it. */
const repo = (): { dir: string; git: (...args: string[]) => string; commitPlan: (branch: string, text: string) => void } => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unpushed-plan-card-'));
  made.push(dir);
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'Plot Test');
  git('config', 'commit.gpgsign', 'false');
  fs.writeFileSync(
    path.join(dir, 'CLAUDE.md'),
    '# Fixture\n\n## Plot Config\n\n- **Branch prefixes:** idea/, feature/\n- **Plan directory:** docs/plans/\n- **Main branch:** main\n',
  );
  fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs/plans/.keep'), '');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const commitPlan = (branch: string, text: string): void => {
    git('checkout', '-q', branch);
    fs.writeFileSync(path.join(dir, PLAN), text);
    git('add', '-A');
    git('commit', '-q', '-m', 'plan');
    git('checkout', '-q', 'main');
  };
  process.env.PLOT_REPO_ROOT = dir;
  return { dir, git, commitPlan };
};

const cardsOf = async (dir: string): Promise<Card[]> =>
  (await buildBoard({ repoRoot: dir, scriptsDir: SCRIPTS_DIR })).columns.flatMap((c) => [...c.cards]);

const planCards = async (dir: string): Promise<Card[]> => (await cardsOf(dir)).filter((c) => c.slug === 'first-plan');

/** The phase column that holds the plan's card. */
const columnOf = async (dir: string): Promise<string[]> =>
  (await buildBoard({ repoRoot: dir, scriptsDir: SCRIPTS_DIR })).columns
    .filter((c) => c.cards.some((card) => card.slug === 'first-plan'))
    .map((c) => c.phase);

describe('the board shows a plan that only a local branch carries', () => {
  it('a plan only on a local idea branch yields one Draft card marked not pushed', async () => {
    const { dir, git, commitPlan } = repo();
    git('branch', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('First plan'));
    const cards = await planCards(dir);
    expect(cards).toHaveLength(1);
    expect(await columnOf(dir)).toEqual(['Design']);
    expect(cards[0]!.path).toBe(PLAN);
    expect(cards[0]!.notPushed).toBe(true);
  });

  it('a local branch equal to its remote yields one card, not marked', async () => {
    const { dir, git, commitPlan } = repo();
    git('branch', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('First plan'));
    git('update-ref', 'refs/remotes/origin/idea/first-plan', 'idea/first-plan');
    const cards = await planCards(dir);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.notPushed).toBeUndefined();
  });

  it('a local branch ahead of its remote yields one card read at the local tip', async () => {
    const { dir, git, commitPlan } = repo();
    git('branch', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('Pushed title'));
    git('update-ref', 'refs/remotes/origin/idea/first-plan', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('Local title'));
    const cards = await planCards(dir);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.title).toBe('Local title');
    expect(cards[0]!.notPushed).toBe(true);
  });

  it('a local idea branch whose plan the default branch now holds yields no card of its own', async () => {
    const { dir, git, commitPlan } = repo();
    git('branch', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('First plan'));
    // The squash merge: a new commit on main carries the file, so the branch
    // tip is not contained in main, and the branch's remote is gone.
    fs.writeFileSync(path.join(dir, PLAN), planText('First plan'));
    git('add', '-A');
    git('commit', '-q', '-m', 'Squashed: first plan (#1)');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const cards = await planCards(dir);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.notPushed).toBeUndefined();
  });

  it('a local plan branch that gains a commit, with no remote tip moving, is read again', async () => {
    const { dir, git, commitPlan } = repo();
    git('branch', 'idea/first-plan');
    commitPlan('idea/first-plan', planText('Before'));
    expect((await planCards(dir)).map((c) => c.title)).toEqual(['Before']);
    expect((await planEstate({ repoRoot: dir, scriptsDir: SCRIPTS_DIR }, null, true)).fieldsBySlug.get('first-plan')?.assignee).toBe('Ada Lovelace');
    commitPlan('idea/first-plan', planText('After', 'Grace Hopper'));
    expect((await planCards(dir)).map((c) => c.title)).toEqual(['After']);
    expect((await planEstate({ repoRoot: dir, scriptsDir: SCRIPTS_DIR }, null, true)).fieldsBySlug.get('first-plan')?.assignee).toBe('Grace Hopper');
  });
});
