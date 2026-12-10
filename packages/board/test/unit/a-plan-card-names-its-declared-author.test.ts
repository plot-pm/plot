import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { planRecord, refsFixture, type RefsFixture } from '@plot-pm/domain/adapters';
import type { TreeBlob } from '@plot-pm/domain/ports/refs';
import type { BoardInputs } from '@plot-pm/domain/workflows/board-inputs';

import { buildBoard, buildBoardFrom } from '../../src/server/board.js';
import type { Card } from '../../src/contract/schema.js';
import { rmTree } from '../helpers.mjs';

/**
 * A PLAN CARD NAMES ITS DECLARED AUTHOR. A Draft plan with no `Assignee:` and
 * no `Started:` record takes the git author of the commit that added it, where
 * `People` declares that spelling; a failed author read shows `Assignee
 * unknown` on the board's own build and on fleetd's snapshot.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, '../../../../skills/plot/scripts');

const CLAUDE_MD = '# Fixture\n\n## Plot Config\n\n'
  + '- **Branch prefixes:** idea/\n'
  + '- **Plan directory:** docs/plans/\n'
  + '- **Main branch:** main\n'
  + '- **People:** jwloka = Jan Wloka; eins78 = Max Albrecht\n';

const PLAN = [
  '# The fix',
  '',
  '## Status',
  '',
  '- **State:** Draft',
  '- **Type:** bug',
  '',
].join('\n');

const PLAN_PATH = 'docs/plans/2026-12-10-the-fix.md';
const LOCAL_PATH = 'docs/plans/2026-12-11-the-local.md';
const MAIN_TIP = 'b'.repeat(40);
const IDEA_TIP = 'a'.repeat(40);

const made: string[] = [];
const savedRoot = process.env.PLOT_REPO_ROOT;
afterEach(() => {
  if (savedRoot === undefined) delete process.env.PLOT_REPO_ROOT;
  else process.env.PLOT_REPO_ROOT = savedRoot;
  for (const dir of made.splice(0)) rmTree(dir);
});

const repo = (): string => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'declared-author-'));
  made.push(repoRoot);
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'CLAUDE.md'), CLAUDE_MD, 'utf8');
  process.env.PLOT_REPO_ROOT = repoRoot;
  return repoRoot;
};

const blob = (sha: string, at = PLAN_PATH): TreeBlob => ({ mode: '100644', sha, path: at });

/** The plan on `origin/main`. */
const onMain = (repoRoot: string, over: Partial<RefsFixture> = {}): RefsFixture => ({
  repoRoot,
  shas: { 'origin/main^{commit}': MAIN_TIP, 'origin/main': MAIN_TIP },
  trees: { 'origin/main': [blob('sha-plan')] },
  blobs: { 'sha-plan': PLAN },
  files: { [`origin/main:${PLAN_PATH}`]: PLAN },
  ...over,
});

/** The plan only on `origin/idea/the-fix`. */
const onBranch = (repoRoot: string, over: Partial<RefsFixture> = {}): RefsFixture => ({
  repoRoot,
  shas: { 'origin/main^{commit}': MAIN_TIP, 'origin/main': MAIN_TIP },
  tips: { 'idea/the-fix': IDEA_TIP },
  trees: { 'origin/main': [], 'origin/idea/the-fix': [blob('sha-plan')] },
  blobs: { 'sha-plan': PLAN },
  files: { [`origin/idea/the-fix:${PLAN_PATH}`]: PLAN },
  ancestry: { 'origin/idea/the-fix origin/main': 'no' },
  ...over,
});

const ownershipOf = (board: { columns: readonly { cards: readonly Card[] }[] }, at = PLAN_PATH) => {
  const card = board.columns.flatMap((c) => c.cards).find((c) => c.path === at);
  expect(card).toBeDefined();
  return { assignees: card!.facts.ownership.assignees, assignedFrom: card!.facts.ownership.assignedFrom };
};

const AUTHORED = { assignees: { value: ['eins78'] }, assignedFrom: { source: 'authored' } };
const UNKNOWN = { assignees: { unknown: 'failed' }, assignedFrom: null };
const NOBODY = { assignees: { value: [] }, assignedFrom: null };

describe('the board\'s own build', () => {
  it('a default-branch plan takes its declared author', async () => {
    const repoRoot = repo();
    const refs = refsFixture(onMain(repoRoot, { authors: { [PLAN_PATH]: 'Max Albrecht' } }));
    expect(ownershipOf(await buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs }))).toEqual(AUTHORED);
  });

  it('a default-branch plan whose author read failed shows Assignee unknown', async () => {
    const repoRoot = repo();
    const refs = refsFixture(onMain(repoRoot, { failing: ['planAuthors'] }));
    expect(ownershipOf(await buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs }))).toEqual(UNKNOWN);
  });

  it('a working-tree-only plan names nobody although the default branch\'s author read failed', async () => {
    const repoRoot = repo();
    fs.writeFileSync(path.join(repoRoot, LOCAL_PATH), PLAN, 'utf8');
    const refs = refsFixture(onMain(repoRoot, { failing: ['planAuthors'] }));
    expect(ownershipOf(await buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs }), LOCAL_PATH)).toEqual(NOBODY);
  });

  it('a branch-only plan takes the declared author its branch read names', async () => {
    const repoRoot = repo();
    const refs = refsFixture(onBranch(repoRoot, {
      branchAuthors: { 'origin/main..origin/idea/the-fix': { [PLAN_PATH]: 'Max Albrecht' } },
    }));
    expect(ownershipOf(await buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs }))).toEqual(AUTHORED);
  });

  it('a branch-only plan whose branch author read failed shows Assignee unknown', async () => {
    const repoRoot = repo();
    const refs = refsFixture(onBranch(repoRoot, { failing: ['branchPlanAuthors'] }));
    expect(ownershipOf(await buildBoard({ repoRoot, scriptsDir: SCRIPTS_DIR, refs }))).toEqual(UNKNOWN);
  });
});

describe('the build from fleetd\'s snapshot', () => {
  const served = (author: string | undefined): BoardInputs => ({
    defaultBranch: 'main',
    planRef: 'origin/main',
    resolved: MAIN_TIP,
    plans: [],
    authors: {},
    delivered: {},
    branchPlans: [{
      branch: 'idea/the-fix',
      path: PLAN_PATH,
      record: planRecord({ file: PLAN_PATH, phase: 'draft', phaseRaw: 'Draft', type: 'bug', title: 'The fix' }),
      ...(author === undefined ? {} : { author }),
    }],
    sprints: [],
    stories: { live: [], archived: [] },
    refs: [],
  });

  it('a branch-only plan takes the declared author the snapshot carries', async () => {
    const repoRoot = repo();
    const board = await buildBoardFrom({ repoRoot, scriptsDir: SCRIPTS_DIR, refs: refsFixture({ repoRoot }) }, served('Max Albrecht'));
    expect(ownershipOf(board)).toEqual(AUTHORED);
  });

  it('a branch-only plan whose snapshot entry carries no author shows Assignee unknown', async () => {
    const repoRoot = repo();
    const board = await buildBoardFrom({ repoRoot, scriptsDir: SCRIPTS_DIR, refs: refsFixture({ repoRoot }) }, served(undefined));
    expect(ownershipOf(board)).toEqual(UNKNOWN);
  });

  it('a branch-only plan whose snapshot author is empty names nobody', async () => {
    const repoRoot = repo();
    const board = await buildBoardFrom({ repoRoot, scriptsDir: SCRIPTS_DIR, refs: refsFixture({ repoRoot }) }, served(''));
    expect(ownershipOf(board)).toEqual(NOBODY);
  });
});
