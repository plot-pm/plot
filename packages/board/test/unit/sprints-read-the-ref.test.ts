import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { liveFleetdHeartbeat, rmTree } from '../helpers.mjs';
import { buildBoard } from '../../src/server/board.ts';
import { activeSprints, buildFleet, sprintMembership, stopFleetRefresh } from '../../src/server/fleet.ts';

// Issue #4230: a plan joined a sprint on `origin/main` while the checkout
// lagged 2 commits, and `/api/board` and `/api/fleet` listed 7 members where
// the ref held 8. The sprint is indexed as `plot-sprint-state.sh` writes it:
// `docs/sprints/active/<slug>.md` is a mode-120000 link to `../<dated>.md`.
// A fixture that wrote `active/` as regular files would pass without the fix.

const REAL_SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');

const temps: string[] = [];
afterEach(() => stopFleetRefresh());
afterAll(() => {
  for (const dir of temps.splice(0)) rmTree(dir);
});

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

const SLUGS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
const planFileOf = (slug: string): string => `docs/plans/2026-12-01-${slug}.md`;
const PLAN = (slug: string): string =>
  ['# Plan ' + slug, '', '## Status', '', '- **Phase:** Approved', '- **Type:** bug', '', '## Changelog', '', '- a plan', ''].join('\n');

const sprintText = (title: string, members: readonly string[]): string =>
  [
    `# Sprint: ${title}`, '', '## Status', '', '- **State:** Active', '- **Start:** 2026-12-08', '- **End:** 2026-12-19', '',
    '### Must Have', '',
    ...members.map((slug) => `- [ ] [${slug}](../plans/2026-12-01-${slug}.md) — a member`),
    '',
  ].join('\n');

const write = (root: string, rel: string, body: string): void => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body, 'utf8');
};

/** A sprint written as `plot-sprint-state.sh` writes it: a dated file and an `active/` symlink to it. */
const writeSprint = (root: string, slug: string, dated: string, body: string): void => {
  write(root, `docs/sprints/${dated}`, body);
  fs.mkdirSync(path.join(root, 'docs/sprints/active'), { recursive: true });
  fs.symlinkSync(`../${dated}`, path.join(root, `docs/sprints/active/${slug}.md`));
};

/**
 * A board checkout 2 commits behind `origin/main`: the checkout's sprint lists
 * p1..p7, the ref's lists p1..p8. The checkout also holds a sprint the ref lacks.
 */
const lagging = (): { repoRoot: string; scriptsDir: string } => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-sprints-ref-'));
  temps.push(parent);
  const bare = path.join(parent, 'origin.git');
  const author = path.join(parent, 'author');
  const board = path.join(parent, 'board');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['clone', '-q', bare, author], { stdio: 'ignore' });
  run(author, 'config', 'core.symlinks', 'true');
  for (const slug of SLUGS.slice(0, 7)) write(author, planFileOf(slug), PLAN(slug));
  writeSprint(author, 'the-sprint', '2026-W50-the-sprint.md', sprintText('The sprint', SLUGS.slice(0, 7)));
  run(author, 'add', '-A');
  run(author, 'commit', '-qm', 'seven members');
  run(author, 'push', '-q', 'origin', 'HEAD:main');
  execFileSync('git', ['clone', '-q', bare, board], { stdio: 'ignore' });

  write(author, planFileOf('p8'), PLAN('p8'));
  run(author, 'add', '-A');
  run(author, 'commit', '-qm', 'the eighth plan');
  write(author, 'docs/sprints/2026-W50-the-sprint.md', sprintText('The sprint', SLUGS));
  run(author, 'add', '-A');
  run(author, 'commit', '-qm', 'the eighth member');
  run(author, 'push', '-q', 'origin', 'HEAD:main');
  run(board, 'fetch', '-q', 'origin');

  writeSprint(board, 'local-only', '2026-W51-local-only.md', sprintText('Local only', ['p1']));

  const scripts = path.join(parent, 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  const ctl = path.join(scripts, 'plot-fleetctl.sh');
  fs.writeFileSync(ctl, '#!/usr/bin/env bash\necho "summary: supervisor=up"\nexit 0\n');
  fs.chmodSync(ctl, 0o755);
  for (const helper of fs.readdirSync(REAL_SCRIPTS)) {
    if (helper !== 'plot-fleetctl.sh') fs.symlinkSync(path.join(REAL_SCRIPTS, helper), path.join(scripts, helper));
  }
  return { repoRoot: board, scriptsDir: scripts };
};

const slugsOf = (members: readonly { slug: string }[]): string[] => members.map((m) => m.slug);

describe('sprints read origin/main through the active/ links', () => {
  it('the board build lists the 8 members the ref holds, and keeps a sprint only the checkout holds', async () => {
    const opts = lagging();
    const onDisk = fs.readFileSync(path.join(opts.repoRoot, 'docs/sprints/2026-W50-the-sprint.md'), 'utf8');
    expect(onDisk).not.toContain('[p8]');
    const board = await buildBoard(opts);
    expect(board.planSource.behind).toBe(2);
    const sprint = board.sprints.find((s) => s.slug === 'the-sprint');
    expect(sprint && slugsOf(sprint.members)).toEqual(SLUGS);
    expect(board.sprints.map((s) => s.slug)).toContain('local-only');
  });

  it('sprintMembership maps the eighth plan and activeSprints counts it, with the checkout unpulled', async () => {
    const opts = lagging();
    const membership = await sprintMembership(opts);
    expect(membership.get('p8')).toBe('the-sprint');
    const active = await activeSprints(opts, null, true);
    expect(active.find((s) => s.slug === 'the-sprint')?.counts.total).toBe(8);
  });

  it("/api/fleet's sprints count the eighth member while the checkout lags", async () => {
    const opts = lagging();
    fs.mkdirSync(path.join(opts.repoRoot, '.plot/state'), { recursive: true });
    fs.writeFileSync(path.join(opts.repoRoot, '.plot/state/last-pulse.json'), JSON.stringify({
      version: 1, at: Date.now(),
      pulse: { main: 'main', head: 'abc1234', read_ref: 'abc1234', local_head: 'abc1234', plans: [], summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 } },
      ages: [], branchUrlBase: '', approvedAt: [], ideaPlans: [],
    }));
    liveFleetdHeartbeat(opts.repoRoot);
    const fleet = await buildFleet(opts);
    expect(fleet.sprints.find((s) => s.slug === 'the-sprint')?.counts.total).toBe(8);
  });
});
