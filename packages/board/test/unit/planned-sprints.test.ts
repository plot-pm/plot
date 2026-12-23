import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chipRow } from '@plot-pm/domain/rules/chip-row';
import { rmTree } from '../helpers.ts';
import { buildBoard } from '../../src/server/board.ts';
import {
  activeSprintMembership,
  NO_SPRINT,
  passesSprintFilter,
  shownSprintMembership,
  sprintFilterOptions,
} from '../../src/app/lib/filters.ts';

// Issue #4308: a sprint created in `Planning` has no `active/` link, because
// `plot-sprint-state.sh` links only on the move to `Active`, and `/api/board`
// answered `"sprints": []`. The fixture writes the Planning, Committed and
// Closed sprints with no `active/` link, and the Active one with the link the
// script writes.

const REAL_SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps.splice(0)) rmTree(dir);
});

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

const PLAN = (slug: string, sprint = ''): string =>
  [
    '# Plan ' + slug, '', '## Status', '', '- **Phase:** Approved', '- **Type:** bug',
    ...(sprint === '' ? [] : [`- **Sprint:** ${sprint}`]),
    '', '## Changelog', '', '- a plan', '',
  ].join('\n');

const sprintText = (title: string, state: string, ...members: string[]): string =>
  [
    `# Sprint: ${title}`, '', '## Status', '', `- **State:** ${state}`, '- **Start:** 2026-12-08', '- **End:** 2026-12-19', '',
    '### Must Have', '', ...members.map((member) => `- [ ] [${member}](../plans/2026-12-01-${member}.md) — a member`), '',
  ].join('\n');

const write = (root: string, rel: string, body: string): void => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body, 'utf8');
};

/**
 * A board checkout of `origin/main` holding an Active sprint linked under
 * `active/`, a Planning and a Closed sprint with no link, and one plan per
 * sprint. The Planning sprint also lists `only-planned`, a plan with no
 * `Sprint:` field. The checkout adds a Committed sprint the ref lacks.
 */
const estate = (): { repoRoot: string; scriptsDir: string } => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-planned-sprints-'));
  temps.push(parent);
  const bare = path.join(parent, 'origin.git');
  const author = path.join(parent, 'author');
  const board = path.join(parent, 'board');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['clone', '-q', bare, author], { stdio: 'ignore' });
  run(author, 'config', 'core.symlinks', 'true');
  for (const slug of ['in-active', 'in-closed', 'in-committed', 'only-planned']) write(author, `docs/plans/2026-12-01-${slug}.md`, PLAN(slug));
  write(author, 'docs/plans/2026-12-01-in-planning.md', PLAN('in-planning', 'planned'));
  write(author, 'docs/sprints/2026-W50-running.md', sprintText('Running', 'Active', 'in-active'));
  fs.mkdirSync(path.join(author, 'docs/sprints/active'), { recursive: true });
  fs.symlinkSync('../2026-W50-running.md', path.join(author, 'docs/sprints/active/running.md'));
  write(author, 'docs/sprints/2026-W52-planned.md', sprintText('Planned', 'Planning', 'in-planning', 'only-planned'));
  write(author, 'docs/sprints/2026-W40-done.md', sprintText('Done', 'Closed', 'in-closed'));
  run(author, 'add', '-A');
  run(author, 'commit', '-qm', 'three sprints');
  run(author, 'push', '-q', 'origin', 'HEAD:main');
  execFileSync('git', ['clone', '-q', bare, board], { stdio: 'ignore' });

  write(board, 'docs/sprints/2026-W51-committed.md', sprintText('Committed', 'Committed', 'in-committed'));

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

describe('the board shows a planned sprint', async () => {
  const board = await buildBoard(estate());

  it("buildBoard's sprints carry the Planning and Committed sprints with their state, and not the Closed one", () => {
    expect(board.sprints.map((s) => [s.slug, s.phase]).sort()).toEqual([
      ['committed', 'Committed'],
      ['planned', 'Planning'],
      ['running', 'Active'],
    ]);
  });

  it('sprintFilterOptions over the same board offers the Active sprint first, then the Committed and the Planning one with their state', () => {
    expect(sprintFilterOptions(board)).toEqual([
      { value: 'running', label: 'Running' },
      { value: 'committed', label: 'Committed (Committed)' },
      { value: 'planned', label: 'Planned (Planning)' },
    ]);
  });

  it('the membership App, Board and Swimlanes read holds all three shown sprints', () => {
    expect([...shownSprintMembership(board.sprints)].sort(([a], [b]) => a.localeCompare(b))).toEqual([
      ['committed', new Set(['in-committed'])],
      ['planned', new Set(['in-planning', 'only-planned'])],
      ['running', new Set(['in-active'])],
    ]);
  });

  it('the Planning option passes a plan only the Planning sprint lists, and No sprint does not', () => {
    const card = board.columns.flatMap((c) => c.cards).find((c) => c.slug === 'only-planned');
    expect(card?.sprint ?? null).toBeNull();
    const membership = shownSprintMembership(board.sprints);
    expect(card && [passesSprintFilter(card, ['planned'], membership), passesSprintFilter(card, [NO_SPRINT], membership)]).toEqual([
      true,
      false,
    ]);
  });

  it("the chip row's per-sprint chips over the same sprints name only the Active sprint", () => {
    const row = chipRow({
      sprint: {
        sprints: board.sprints.map((s) => ({ slug: s.slug, title: s.title, phase: s.phase })),
        selected: [],
        membership: activeSprintMembership(board.sprints),
        rows: [],
      },
      mine: { reader: { hostUser: '' }, mode: 'all', visibleRows: [], visibleAgents: [] },
      waitingOnMe: { on: false },
    });
    expect(row.perSprint.map((chip) => chip.label)).toEqual(['Running']);
  });

  it("a plan in the Planning sprint resolves its Sprint: link to that sprint's card and state", () => {
    const card = board.columns.flatMap((c) => c.cards).find((c) => c.slug === 'in-planning');
    const sprints = card?.facts?.lineage.sprints;
    expect(sprints && 'value' in sprints ? sprints.value : sprints).toEqual([
      { kind: 'sprint', slug: 'planned', title: 'Planned', state: 'Planning', release: null },
    ]);
  });
});
