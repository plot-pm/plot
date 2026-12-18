import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fetchBoard, makeRepo, REPO_ROOT, rmTree, SCRIPTS_DIR, startServer } from '../helpers.ts';

// @needs-real-board: the server starts an extension from a plugin root outside the repository, and the extension registers a pulse and a fleet state through the registry the board hands it

/**
 * An extension bundled apart from the board registers its readings through the
 * `registerReadings` its server `start` receives. The board's `/api/board`
 * answers with the registered pulse, and `plot-ask.mjs` answers what the board
 * answers: the same cards, the registered fleet state, and the mock estate
 * under `PLOT_BOARD_MOCK=1`.
 */

const PLAN_FILE = '2026-12-01-a-garden-bed.md';
const SLUG = 'a-garden-bed';

const PLAN = `# A garden bed

## Status

- **Phase:** Approved
- **Type:** feature

## Slices

### Bed

- \`feature/garden-bed\` — dig the bed

## Changelog

- Planted.
`;

/** The extension module: plain JavaScript with no import, registering its readings at start. */
const MODULE = `
const pulse = {
  main: 'main', head: 'abc1234', read_ref: 'abc1234', local_head: 'abc1234',
  plans: [{
    file: ${JSON.stringify(PLAN_FILE)}, phase: 'approved',
    slices: [{ name: 'Bed', verdict: 'complete', branches: [{
      branch: 'feature/garden-bed', state: 'merged', deferred: false, claimed: '', local_dirty: false, local_worktree: '',
    }] }],
  }],
  summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
};
export const id = 'fixture-runtime';
export const label = 'Fixture runtime';
export const start = (context) => {
  context.registerReadings({
    pulse: () => pulse,
    pulseComplete: () => true,
    lastCompletePulse: () => pulse,
    fleetState: async () => ({ fixture: context.id }),
  });
};
`;

const cardsOf = (board: any) =>
  board.columns
    .flatMap((c: any) => c.cards)
    .map((c: any) => ({ slug: c.slug, status: c.status, deliverable: c.deliverable ?? null }))
    .sort((a: any, b: any) => a.slug.localeCompare(b.slug));

describe('an extension that registers its readings at start', () => {
  let scratch: string;
  let repo: string;
  let base: NodeJS.ProcessEnv;
  let withExtension: NodeJS.ProcessEnv;

  beforeAll(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ext-start-'));
    // The host answers nothing, so no card reads a merge from it.
    const scripts = path.join(scratch, 'scripts');
    fs.mkdirSync(scripts);
    for (const name of fs.readdirSync(SCRIPTS_DIR)) {
      if (name === 'plot-host.sh') continue;
      fs.symlinkSync(path.join(SCRIPTS_DIR, name), path.join(scripts, name));
    }
    fs.writeFileSync(path.join(scripts, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 2\n', { mode: 0o755 });

    const plugin = path.join(scratch, 'plugin');
    fs.mkdirSync(plugin);
    fs.writeFileSync(path.join(plugin, 'board-extension.json'), JSON.stringify({ module: 'extension.mjs' }));
    fs.writeFileSync(path.join(plugin, 'extension.mjs'), MODULE);
    const registry = path.join(scratch, 'registry');
    const empty = path.join(scratch, 'empty-registry');
    for (const dir of [registry, empty]) fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(registry, 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: { 'fixture@market': [{ scope: 'user', installPath: plugin }] } }),
    );

    repo = makeRepo({ plans: [{ name: PLAN_FILE, content: PLAN }] });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    git('init', '--quiet', '--initial-branch=main');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '--quiet', '-m', 'plant');

    base = {
      PLOT_SCRIPTS_DIR: scripts,
      PLOT_PLUGIN_ROOT: empty,
      PLOT_PR_INDEX_HOME: path.join(scratch, 'pr-index'),
      PLOT_ISSUE_INDEX_HOME: path.join(scratch, 'issue-index'),
    };
    withExtension = { ...base, PLOT_PLUGIN_ROOT: registry };
  });

  afterAll(() => {
    rmTree(repo);
    rmTree(scratch);
  });

  const ask = (env: NodeJS.ProcessEnv, question: string): any => {
    const run = spawnSync(process.execPath, [path.join(SCRIPTS_DIR, 'board/plot-ask.mjs'), question], {
      cwd: repo,
      env: { ...process.env, PLOT_REPO_ROOT: repo, ...env, PLOT_SCRIPTS_DIR: env.PLOT_SCRIPTS_DIR ?? SCRIPTS_DIR },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status, run.stderr).toBe(0);
    return JSON.parse(run.stdout);
  };

  it('lies outside the repository', () => {
    const relative = path.relative(fs.realpathSync(REPO_ROOT), fs.realpathSync(scratch));
    expect(relative.startsWith('..') || path.isAbsolute(relative)).toBe(true);
  });

  it('answers /api/board with the pulse the extension registered', async () => {
    const server = await startServer(repo, withExtension);
    try {
      const card = cardsOf(await fetchBoard(server.port)).find((c: any) => c.slug === SLUG);
      expect(card).toEqual({ slug: SLUG, status: 'deliverable', deliverable: true });
    } finally {
      server.kill();
    }
  });

  it('offers no Deliver with no extension, where the host answers nothing', async () => {
    const server = await startServer(repo, base);
    try {
      const card = cardsOf(await fetchBoard(server.port)).find((c: any) => c.slug === SLUG);
      expect(card).toEqual({ slug: SLUG, status: 'approved', deliverable: null });
    } finally {
      server.kill();
    }
  });

  it('answers plot-ask.mjs board with the cards /api/board answers', async () => {
    const server = await startServer(repo, withExtension);
    try {
      expect(cardsOf(ask(withExtension, 'board'))).toEqual(cardsOf(await fetchBoard(server.port)));
    } finally {
      server.kill();
    }
  });

  it('answers plot-ask.mjs fleet with the fleet state the extension registered', () => {
    expect(ask(withExtension, 'fleet')).toEqual({ fixture: 'fixture-runtime' });
  });

  it('answers plot-ask.mjs board with the mock estate under PLOT_BOARD_MOCK=1', async () => {
    const mock = { ...base, PLOT_BOARD_MOCK: '1' };
    const server = await startServer(repo, mock);
    try {
      const served = cardsOf(await fetchBoard(server.port));
      expect(served.map((c: any) => c.slug)).toContain('fleet-scan-asks-the-host');
      expect(cardsOf(ask(mock, 'board'))).toEqual(served);
    } finally {
      server.kill();
    }
  });
});
