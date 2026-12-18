import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ARTIFACT, fetchRaw, startServer } from '../helpers.ts';

/**
 * The board's tabs follow the extensions it loads: with this repository's own
 * Delivery extension registered it lists `delivery`, and a board whose plugin
 * root carries no `board-extension.json` lists none. The client draws one tab
 * per listed extension beside Discovery and Planning; `board-tabs.browser.test.ts`
 * holds that half. The npm package `@plot-pm/board` runs from its own `dist/`
 * and ships its own `board-extension.json`, so a board installed that way lists
 * Delivery too.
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

  it('lists the in-repo Delivery extension where the plugin root registers it', async () => {
    expect(await listed(ARTIFACT)).toEqual({ extensions: [{ id: 'delivery', label: 'Delivery', client: false, replaces: [] }] });
  });

  it('lists no extension where the plugin root carries no board-extension.json', async () => {
    const elsewhere = path.join(scratch, 'plugin', 'skills', 'plot', 'scripts', 'board');
    mkdirSync(elsewhere, { recursive: true });
    const artifact = path.join(elsewhere, 'board-server.mjs');
    copyFileSync(ARTIFACT, artifact);
    expect(await listed(artifact)).toEqual({ extensions: [] });
  });

  it('lists the Delivery extension where the board runs from the npm package layout', async () => {
    // The files `npm pack` ships, laid out as an install puts them, and nothing else.
    const installed = path.join(scratch, 'node_modules', '@plot-pm', 'board');
    const { files } = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as { files: string[] };
    for (const file of ['package.json', ...files]) {
      mkdirSync(path.dirname(path.join(installed, file)), { recursive: true });
      copyFileSync(path.join(PACKAGE, file), path.join(installed, file));
    }
    expect(await listed(path.join(installed, 'dist', 'board-server.mjs'))).toEqual({
      extensions: [{ id: 'delivery', label: 'Delivery', client: false, replaces: [] }],
    });
  });
});
