import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
 * holds that half.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');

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
    expect(await listed(ARTIFACT)).toEqual({ extensions: [{ id: 'delivery', label: 'Delivery', client: false }] });
  });

  it('lists no extension where the plugin root carries no board-extension.json', async () => {
    const elsewhere = path.join(scratch, 'plugin', 'skills', 'plot', 'scripts', 'board');
    mkdirSync(elsewhere, { recursive: true });
    const artifact = path.join(elsewhere, 'board-server.mjs');
    copyFileSync(ARTIFACT, artifact);
    expect(await listed(artifact)).toEqual({ extensions: [] });
  });
});
