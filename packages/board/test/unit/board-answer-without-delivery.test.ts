// A board process that registers no Delivery readings answers the Discovery
// tab, the Planning tab and the Release view, and its payload carries no fleet.
// The kept board code reads the fleet only through `deliveryReadings()`; with
// no provider registered it reads `NO_DELIVERY_READINGS`, and absent is not
// false.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Host } from '@plot-pm/domain/ports/host';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BoardSchema } from '../../src/contract/schema.ts';
import { buildBoard } from '../../src/server/board.ts';
import { boardAnswer } from '../../src/server/controllers/board-answer.ts';
import { deliveryReadingsRegistered, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';
import { realEstate } from '../../src/server/estate.ts';
import { forgetReleaseView, readReleaseView } from '../../src/server/release-view-reading.ts';
import { rmTree } from '../helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const made: string[] = [];
const savedEnv: Record<string, string | undefined> = {};

const setEnv = (name: string, value: string): void => {
  if (!(name in savedEnv)) savedEnv[name] = process.env[name];
  process.env[name] = value;
};

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: 'ignore',
  });
};

const PLAN = (title: string, phase: string): string =>
  `# ${title}\n\n## Status\n\n- **State:** ${phase}\n- **Type:** feature\n\n## Slices\n\n### One\n\n- \`feature/${title.toLowerCase().replace(/\s+/g, '-')}\`\n`;

/** The real scripts, with a `plot-host.sh` that answers nothing and reaches no host. */
const scriptsWithSilentHost = (): string => {
  const dir = tmp('plot-no-delivery-scripts-');
  for (const name of fs.readdirSync(REAL_SCRIPTS)) {
    if (name === 'plot-host.sh') continue;
    fs.symlinkSync(path.join(REAL_SCRIPTS, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 0\n');
  fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

/** A git estate: one Delivered and one Approved plan on main, a sprint and a story. */
const estateRepo = (): string => {
  const home = tmp('plot-no-delivery-home-');
  setEnv('PLOT_PR_INDEX_HOME', home);
  setEnv('PLOT_BUDGET_HOME', home);
  const repo = tmp('plot-no-delivery-repo-');
  git(repo, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(repo, 'docs/plans'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'docs/sprints/active'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'docs/stories/s'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), '# P\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  fs.writeFileSync(path.join(repo, 'docs/plans/2026-10-01-alpha.md'), PLAN('Alpha', 'Delivered'));
  fs.writeFileSync(path.join(repo, 'docs/plans/2026-10-02-beta.md'), PLAN('Beta', 'Approved'));
  fs.writeFileSync(
    path.join(repo, 'docs/sprints/2026-W45-s.md'),
    '# Sprint: S\n\n## Status\n\n- **State:** Active\n\n### Must Have\n\n- [ ] [beta]\n',
  );
  fs.symlinkSync('../2026-W45-s.md', path.join(repo, 'docs/sprints/active/2026-W45-s.md'));
  fs.writeFileSync(path.join(repo, 'docs/stories/s/STORY-s.md'), '---\ntitle: S\nstatus: active\n---\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'plans');
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  return repo;
};

/** A host that holds no release PR. */
const hostWithNoReleasePr = {
  backend: async () => ({ ok: true, value: 'github' }),
  reviewWriter: async () => ({ ok: true, value: '' }),
  prState: async () => ({ ok: true, value: null }),
  prReview: async () => ({ ok: false, error: 'unread' }),
} as unknown as Host;

beforeEach(() => {
  registerDeliveryReadings(null);
});

afterEach(() => {
  forgetReleaseView();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    delete savedEnv[name];
  }
  for (const dir of made.splice(0)) rmTree(dir);
});

describe('a board with no Delivery readings', () => {
  it('registers no provider unless the fleet group is imported', () => {
    expect(deliveryReadingsRegistered()).toBe(false);
  });

  it('answers the Planning and Discovery parts from boardAnswer, with no fleet key', async () => {
    const repoRoot = estateRepo();
    const opts = { repoRoot, scriptsDir: scriptsWithSilentHost() };
    const answer = await boardAnswer(opts, realEstate(opts), 'localhost', 0, false);

    expect(BoardSchema.safeParse(answer).success).toBe(true);
    expect('fleet' in answer).toBe(false);

    // Planning: the plans reach their columns and the sprint is read.
    expect(answer.plansUnreadable).toBe(false);
    const slugs = answer.columns.flatMap((c) => c.cards.map((card) => card.slug));
    expect(slugs).toEqual(expect.arrayContaining(['alpha', 'beta']));
    expect(answer.sprints.map((s) => s.title)).toEqual(['S']);

    // Discovery: the story and its lanes are read; the ticket lanes are null, never an error.
    expect(answer.stories.map((s) => s.title)).toEqual(['S']);
    expect(Array.isArray(answer.storyLanes)).toBe(true);
    expect(answer.tickets ?? null).toBeNull();
    expect(answer.issueError ?? null).toBeNull();

    // The fleet's own facts are absent, not false.
    expect(answer.planRefAgeSeconds).toBeUndefined();
    expect(answer.editHolds).toBeUndefined();
    expect(answer.releaseHold).toBeUndefined();
    for (const flag of ['continue', 'restart', 'reslice', 'drop'] as const) {
      expect(answer[flag]).toEqual({ available: false, reason: '' });
    }
  });

  it('builds the board with buildBoard alone', async () => {
    const repoRoot = estateRepo();
    const board = await buildBoard({ repoRoot, scriptsDir: scriptsWithSilentHost() });

    expect('fleet' in board).toBe(false);
    expect(board.plansUnreadable).toBe(false);
    expect(board.columns.flatMap((c) => c.cards.map((card) => card.slug))).toEqual(
      expect.arrayContaining(['alpha', 'beta']),
    );
    expect(board.stories.map((s) => s.title)).toEqual(['S']);
  });

  it('answers the Release view from git and the host', async () => {
    const repoRoot = estateRepo();
    const opts = { repoRoot, scriptsDir: scriptsWithSilentHost() };
    const reading = await readReleaseView(opts, { host: hostWithNoReleasePr, refs: realEstate(opts).refs });

    expect(reading.pr).toBe('none');
    expect(reading.unbooked).not.toBe('unaskable');
  });
});
