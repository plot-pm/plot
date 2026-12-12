import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { answered } from '@plot-pm/domain';

import { buildBoard } from '../../src/server/board.ts';
import { stopFleetRefresh } from '../../src/server/fleet.ts';
import { rmTree } from '../helpers.mjs';

/**
 * `buildBoard` returns the archived stories under the declared `Story directory`
 * as `archivedStories`, and keeps them out of `stories`.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const made: string[] = [];
const savedEnv = {
  index: process.env.PLOT_PR_INDEX_HOME,
  budget: process.env.PLOT_BUDGET_HOME,
  root: process.env.PLOT_REPO_ROOT,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  stopFleetRefresh();
  restore('PLOT_PR_INDEX_HOME', savedEnv.index);
  restore('PLOT_BUDGET_HOME', savedEnv.budget);
  restore('PLOT_REPO_ROOT', savedEnv.root);
  for (const dir of made.splice(0)) rmTree(dir);
});

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

const write = (root: string, rel: string, content: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content, 'utf8');
};

const story = (title: string): string =>
  ['---', `title: ${title}`, 'status: done', '---', '', 'A story.', ''].join('\n');

describe('buildBoard wires the archived stories into its output', () => {
  it('returns `old` in `archivedStories` and not in `stories`, for `Story directory: work/stories`', async () => {
    const home = tmp('plot-board-archived-home-');
    process.env.PLOT_PR_INDEX_HOME = home;
    process.env.PLOT_BUDGET_HOME = home;
    const repoRoot = tmp('plot-board-archived-repo-');
    process.env.PLOT_REPO_ROOT = repoRoot;
    write(repoRoot, 'CLAUDE.md', '# Repo\n\n## Plot Config\n\n- **Story directory:** work/stories\n');
    write(repoRoot, 'docs/plans/.keep', '');
    write(repoRoot, 'work/stories/archived/old/STORY-old.md', story('Old'));
    write(repoRoot, 'work/stories/live/STORY-live.md', story('Live'));

    const board = await buildBoard({
      repoRoot,
      scriptsDir: REAL_SCRIPTS,
      defaultBranchStore: {
        read: async () => answered(null),
        write: async () => answered(undefined),
      },
    });

    expect(board.archivedStories.map((s) => s.slug)).toEqual(['old']);
    expect(board.stories.map((s) => s.slug)).toEqual(['live']);
  });
});
