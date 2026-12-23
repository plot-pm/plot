import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ARTIFACT, fetchRaw, makeRepo, rmTree, startServer } from '../helpers.ts';

/**
 * The board's tabs follow the extensions it loads. This repository ships no
 * extension, so a board run from its plugin root, from a copied plugin root and
 * from the npm package layout lists none. The client draws one tab per listed
 * extension beside Discovery and Planning; `board-tabs.browser.test.ts` holds
 * that half. A registered extension whose plugin the project's
 * `.claude/settings.local.json` turns off is not listed.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');
const PACKAGE = path.resolve(here, '../..');

describe('the board lists the tab extensions it loads', () => {
  let scratch: string;
  let registry: string;

  beforeAll(() => {
    scratch = mkdtempSync(path.join(os.tmpdir(), 'plot-board-tabs-'));
    // An empty plugin registry directory, so the operator's own installs stay out.
    registry = path.join(scratch, 'registry');
    mkdirSync(registry);
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const listed = async (artifact: string): Promise<unknown> => {
    const server = await startServer(FIXTURE, { PLOT_PLUGIN_ROOT: registry }, artifact);
    try {
      const answer = await fetchRaw(server.port, '/api/extensions');
      expect(answer.status).toBe(200);
      return JSON.parse(answer.body);
    } finally {
      server.kill();
    }
  };

  it('lists no extension where the board runs from this repository', async () => {
    expect(await listed(ARTIFACT)).toEqual({ extensions: [] });
  });

  it('lists no extension where the plugin root carries no board-extension.json', async () => {
    const elsewhere = path.join(scratch, 'plugin', 'skills', 'plot', 'scripts', 'board');
    mkdirSync(elsewhere, { recursive: true });
    const artifact = path.join(elsewhere, 'board-server.mjs');
    copyFileSync(ARTIFACT, artifact);
    expect(await listed(artifact)).toEqual({ extensions: [] });
  });

  it('lists no extension where the board runs from the npm package layout', async () => {
    // The files `npm pack` ships, laid out as an install puts them, and nothing else.
    const installed = path.join(scratch, 'node_modules', '@plot-pm', 'board');
    const { files } = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as { files: string[] };
    for (const file of ['package.json', ...files]) {
      mkdirSync(path.dirname(path.join(installed, file)), { recursive: true });
      copyFileSync(path.join(PACKAGE, file), path.join(installed, file));
    }
    expect(await listed(path.join(installed, 'dist', 'board-server.mjs'))).toEqual({ extensions: [] });
  });
});

describe("the board leaves out an extension the project's enabledPlugins turns off", () => {
  let scratch: string;
  let registry: string;
  const repos: string[] = [];

  /** A plugin root whose extension has the id `id`. */
  const extensionRoot = (id: string): string => {
    const root = path.join(scratch, id);
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'board-extension.json'), JSON.stringify({ module: 'extension.mjs' }));
    writeFileSync(path.join(root, 'extension.mjs'), `export const id = '${id}';\nexport const label = '${id}';\nexport const routes = [];\n`);
    return root;
  };

  beforeAll(() => {
    scratch = mkdtempSync(path.join(os.tmpdir(), 'plot-board-switch-'));
    registry = path.join(scratch, 'registry');
    mkdirSync(registry);
    writeFileSync(
      path.join(registry, 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          'switched@market': [{ scope: 'user', installPath: extensionRoot('switched') }],
          'kept@market': [{ scope: 'user', installPath: extensionRoot('kept') }],
        },
      }),
    );
  });

  afterAll(() => {
    for (const repo of repos.splice(0)) rmTree(repo);
    rmSync(scratch, { recursive: true, force: true });
  });

  /** The extension ids a board lists for a repository whose local settings hold `settings`, or none. */
  const listedIds = async (settings: unknown): Promise<string[]> => {
    const repo = makeRepo();
    repos.push(repo);
    if (settings !== undefined) {
      mkdirSync(path.join(repo, '.claude'));
      writeFileSync(path.join(repo, '.claude', 'settings.local.json'), JSON.stringify(settings));
    }
    const server = await startServer(repo, { PLOT_PLUGIN_ROOT: registry });
    try {
      const answer = await fetchRaw(server.port, '/api/extensions');
      expect(answer.status).toBe(200);
      return (JSON.parse(answer.body) as { extensions: { id: string }[] }).extensions.map((e) => e.id);
    } finally {
      server.kill();
    }
  };

  it('does not list a user-scope extension set to false in the local settings, and lists its neighbour', async () => {
    expect(await listedIds({ enabledPlugins: { 'switched@market': false } })).toEqual(['kept']);
  });

  it('lists both extensions where the project has no local settings', async () => {
    expect(await listedIds(undefined)).toEqual(['switched', 'kept']);
  });
});
