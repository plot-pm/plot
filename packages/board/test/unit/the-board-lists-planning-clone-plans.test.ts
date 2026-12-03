import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { refsFixture } from '@plot-pm/domain/adapters';
import { planStoreRef } from '@plot-pm/domain/adapters/plan-store/plan-store-ref';
import type { PlanningCloneAnswer, PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { shellContext } from '@plot-pm/domain/adapters/scripts';

import type { BoardInputs } from '@plot-pm/domain/workflows/board-inputs';

import { buildBoard, buildBoardFrom } from '../../src/server/board.js';
import { rmTree } from '../helpers.mjs';

/**
 * THE BOARD LISTS A PLANNING CLONE'S PLANS. Under a `Plan source` verdict of
 * `source` the clone's plans join this repository's, and each clone card names
 * the clone's `owner/repo`. Under `unknown` the board lists no plan and carries
 * the clone sentence. With no key the payload carries neither field.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, '../../../../skills/plot/scripts');
const REPO_ROOT = path.resolve(HERE, '../../../..');

const plan = (title: string, state: string): string => [
  `# ${title}`, '', '## Status', '', `- **State:** ${state}`, '- **Type:** feature', '- **Review:** in-session', '',
].join('\n');

const made: string[] = [];
const savedRoot = process.env.PLOT_REPO_ROOT;
afterEach(() => {
  if (savedRoot === undefined) delete process.env.PLOT_REPO_ROOT;
  else process.env.PLOT_REPO_ROOT = savedRoot;
  for (const dir of made.splice(0)) rmTree(dir);
});

const reader = (answer: PlanningCloneAnswer): PlanningCloneReader => ({
  refresh: async () => {},
  read: async () => answer,
} as PlanningCloneReader);

const cloneSource = (): PlanningCloneAnswer => {
  const refs = refsFixture({
    shas: { 'origin/main': 'm1' },
    trees: { m1: [{ mode: '100644', sha: 'sha-c', path: 'docs/plans/2026-11-01-clone-plan.md' }] },
    blobs: { 'sha-c': plan('The clone plan', 'Draft') },
  });
  const context = shellContext(REPO_ROOT);
  return {
    kind: 'source', root: '/clones/plans', repo: 'acme/plans', mainBranch: 'main', planDir: 'docs/plans/',
    activeDir: 'docs/plans/active/', deliveredDir: 'docs/plans/delivered/', prefixes: [], stateBranch: '', refs, context,
    plans: (ref) => planStoreRef(refs, context, ref, 'docs/plans'),
  };
};

const boardOf = async (planningClone?: PlanningCloneReader) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'planning-clone-board-'));
  made.push(repoRoot);
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'docs/plans/2026-10-01-own-plan.md'), plan('The own plan', 'Delivered'), 'utf8');
  process.env.PLOT_REPO_ROOT = repoRoot;
  return buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs: refsFixture({}), ...(planningClone ? { planningClone } : {}) });
};

const repoOf = () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'planning-clone-board-'));
  made.push(repoRoot);
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'docs/plans/2026-10-01-own-plan.md'), plan('The own plan', 'Delivered'), 'utf8');
  process.env.PLOT_REPO_ROOT = repoRoot;
  return repoRoot;
};

const cardsOf = (board: Awaited<ReturnType<typeof buildBoard>>) => board.columns.flatMap((c) => c.cards);

describe('the board under a Plan source', () => {
  it('carries no planning field anywhere with no key', async () => {
    const board = await boardOf();
    expect(board).not.toHaveProperty('planningRepoRefusal');
    expect(JSON.stringify(board)).not.toContain('planningRepo');
  });

  it('names the clone repository on the clone plan only, beside an own Delivered plan', async () => {
    const board = await boardOf(reader(cloneSource()));
    const cards = cardsOf(board);
    const own = cards.find((c) => c.title === 'The own plan');
    const clone = cards.find((c) => c.title === 'The clone plan');
    expect(own?.facts?.ownership).not.toHaveProperty('planningRepo');
    expect(clone?.facts?.ownership.planningRepo).toBe('acme/plans');
    expect(board).not.toHaveProperty('planningRepoRefusal');
  });

  it('lists no plan and carries the clone sentence under an unknown verdict', async () => {
    const sentence = 'Plan source ../plans is not a git clone';
    const board = await boardOf(reader({ kind: 'unknown', reason: 'not-a-clone', sentence } as PlanningCloneAnswer));
    expect(cardsOf(board)).toEqual([]);
    expect(board.planningRepoRefusal).toBe(sentence);
  });

  it('lists the same plans with fleetd\'s snapshot as without it', async () => {
    const repoRoot = repoOf();
    const opts = { repoRoot, scriptsDir: SCRIPTS_DIR, refs: refsFixture({}), planningClone: reader(cloneSource()) };
    // fleetd's snapshot under a declared source holds the clone's estate alone; the build does not read it.
    const served = {} as BoardInputs;
    const titles = (b: Awaited<ReturnType<typeof buildBoard>>) => cardsOf(b).map((c) => c.title).sort();
    expect(titles(await buildBoardFrom(opts, served))).toEqual(titles(await buildBoard(opts)));
    expect(titles(await buildBoard(opts))).toEqual(['The clone plan', 'The own plan']);
  });
});
