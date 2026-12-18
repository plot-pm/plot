import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launchBrowser } from '../catalogue/index.ts';
import { fetchRaw, REPO_ROOT, startServer } from '../helpers.ts';

// @needs-real-board: the server imports an extension module from a plugin root outside the repository, answers its route under /api/ext/ and serves its client module

/**
 * A board extension that lives outside the repository and imports nothing
 * under `packages/board/src` adds a tab: the plugin registry names its plugin
 * root, the board imports its module, answers its route under
 * `/api/ext/<id>/`, serves its client module, and the page mounts that module
 * into the tab.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');

/** The extension module: plain JavaScript with no import at all. */
const MODULE = `
export const id = 'fixture';
export const label = 'Fixture';
export const client = 'client/mount.mjs';
export const routes = [
  { method: 'GET', path: 'hello', handle: ({ query }) => ({ status: 200, body: { hello: query.name ?? 'world' } }) },
];
`;

/** The client module: mounts a line that reads the extension's own route through the context. */
const CLIENT = `
export const mount = (element, context) => {
  const line = document.createElement('p');
  line.setAttribute('data-fixture-extension', context.id);
  element.append(line);
  fetch(context.apiBase + 'hello?name=board')
    .then((res) => res.json())
    .then((body) => { line.textContent = 'fixture says ' + body.hello; });
  return () => line.remove();
};
`;

describe('a board extension outside the repository (real board, real browser)', () => {
  let scratch: string;
  let server: { port: number; kill: () => void } | undefined;
  let browser: Browser | undefined;

  beforeAll(async () => {
    scratch = mkdtempSync(path.join(os.tmpdir(), 'plot-ext-outside-'));
    const plugin = path.join(scratch, 'plugin');
    mkdirSync(path.join(plugin, 'client'), { recursive: true });
    writeFileSync(path.join(plugin, 'board-extension.json'), JSON.stringify({ module: 'extension.mjs' }));
    writeFileSync(path.join(plugin, 'extension.mjs'), MODULE);
    writeFileSync(path.join(plugin, 'client', 'mount.mjs'), CLIENT);
    const registry = path.join(scratch, 'registry');
    mkdirSync(registry);
    writeFileSync(
      path.join(registry, 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: { 'fixture@market': [{ scope: 'user', installPath: plugin }] } }),
    );
    server = await startServer(FIXTURE, { PLOT_PLUGIN_ROOT: registry });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    server?.kill();
    rmSync(scratch, { recursive: true, force: true });
  });

  it('lies outside the repository', () => {
    const relative = path.relative(realpathSync(REPO_ROOT), realpathSync(scratch));
    expect(relative.startsWith('..') || path.isAbsolute(relative)).toBe(true);
  });

  it('lists the extension beside the in-repo Delivery extension', async () => {
    const answer = await fetchRaw(server!.port, '/api/extensions');
    expect(JSON.parse(answer.body)).toEqual({
      extensions: [
        { id: 'delivery', label: 'Delivery', client: false, replaces: [] },
        { id: 'fixture', label: 'Fixture', client: true, replaces: [] },
      ],
    });
  });

  it('answers its route under /api/ext/<id>/', async () => {
    const answer = await fetchRaw(server!.port, '/api/ext/fixture/hello?name=test');
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({ hello: 'test' });
  });

  it('serves its client module', async () => {
    const answer = await fetchRaw(server!.port, '/api/ext/fixture/client.js');
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toMatch(/^text\/javascript/);
    expect(answer.body).toBe(CLIENT);
  });

  it('shows its tab and mounts its client module into it', async () => {
    const page = await browser!.newPage();
    try {
      await page.goto(`http://localhost:${server!.port}/?tab=fixture`);
      const nav = page.getByRole('navigation', { name: 'Views' });
      await nav.getByRole('button', { name: 'Fixture' }).waitFor({ timeout: 10_000 });
      await expect.poll(() => nav.locator('[aria-current="page"]').textContent(), { timeout: 10_000 }).toBe('Fixture');
      const line = page.locator('[data-extension-tab="fixture"] [data-fixture-extension="fixture"]');
      await expect.poll(() => line.textContent(), { timeout: 10_000 }).toBe('fixture says board');

      await nav.getByRole('button', { name: 'Planning' }).click();
      await expect.poll(() => line.count(), { timeout: 10_000 }).toBe(0);
    } finally {
      await page.close();
    }
  });
});
