import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launchBrowser } from '../catalogue/index.ts';
import { fetchRaw, REPO_ROOT, startServer } from '../helpers.ts';

// @needs-real-board: the server loads an extension with id delivery and a client from a plugin root outside the repository in place of the in-repo Delivery extension

/**
 * A board extension outside the repository with the id `delivery` and a client
 * module takes over the built-in Delivery tab: the board lists it once, the
 * page shows one Delivery tab that mounts the outside client, and the client
 * receives the board payload, a message of the board's `/api/events` stream
 * and the board's open-plan action through its context.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');
const PLAN_FILE = '2026-03-01-plant-tomatoes.md';
const EVENT = '{"type":"fixture-event"}';

/** The extension module: plain JavaScript with no import at all. */
const MODULE = `
export const id = 'delivery';
export const label = 'Delivery';
export const client = 'client/mount.mjs';
`;

/** The client module: records what reaches it through the context, and opens a plan on a click. */
const CLIENT = `
export const mount = (element, context) => {
  const events = document.createElement('ul');
  events.setAttribute('data-fixture-events', '');
  const board = document.createElement('p');
  board.setAttribute('data-fixture-board', '');
  const opened = document.createElement('p');
  opened.setAttribute('data-fixture-opened', '');
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = 'Open the fixture plan';
  open.onclick = () => { opened.textContent = String(context.openPlanFile(${JSON.stringify(PLAN_FILE)})); };
  element.append(events, board, opened, open);
  const stopEvents = context.onEvent((data) => {
    const item = document.createElement('li');
    item.textContent = data;
    events.append(item);
  });
  const stopBoard = context.onBoard((payload) => {
    board.textContent = payload === null ? 'none' : 'columns ' + payload.columns.length;
  });
  return () => { stopEvents(); stopBoard(); };
};
`;

describe('an outside delivery extension with a client takes over the Delivery tab (real board, real browser)', () => {
  let scratch: string;
  let server: { port: number; kill: () => void } | undefined;
  let browser: Browser | undefined;

  beforeAll(async () => {
    scratch = mkdtempSync(path.join(os.tmpdir(), 'plot-ext-takeover-'));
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

  it('lists one delivery extension, the outside one with its client', async () => {
    const answer = await fetchRaw(server!.port, '/api/extensions');
    expect(JSON.parse(answer.body)).toEqual({ extensions: [{ id: 'delivery', label: 'Delivery', client: true, replaces: [] }] });
  });

  it('serves the outside client module under /api/ext/delivery/', async () => {
    const answer = await fetchRaw(server!.port, '/api/ext/delivery/client.js');
    expect(answer.status).toBe(200);
    expect(answer.body).toBe(CLIENT);
  });

  it('shows one Delivery tab that mounts the outside client, which hears the stream and opens a plan', async () => {
    const page = await browser!.newPage();
    try {
      // The board's one stream answers with a message, as the event hub sends one.
      await page.route('**/api/events', (route) =>
        route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${EVENT}\n\n` }),
      );
      await page.goto(`http://localhost:${server!.port}/?tab=delivery`);
      const nav = page.getByRole('navigation', { name: 'Views' });
      await nav.getByRole('button', { name: 'Delivery' }).waitFor({ timeout: 10_000 });
      await expect.poll(() => nav.locator('[aria-current="page"]').textContent(), { timeout: 10_000 }).toBe('Delivery');
      expect(await nav.getByRole('button', { name: 'Delivery', exact: true }).count()).toBe(1);
      expect(await page.locator('[data-extension-tab="delivery"]').count()).toBe(1);

      const tab = page.locator('[data-extension-tab="delivery"]');
      await expect.poll(() => tab.locator('[data-fixture-events] li').first().textContent(), { timeout: 10_000 }).toBe(EVENT);
      await expect.poll(() => tab.locator('[data-fixture-board]').textContent(), { timeout: 10_000 }).toMatch(/^columns [1-9]/);

      await tab.getByRole('button', { name: 'Open the fixture plan' }).click();
      await expect.poll(() => tab.locator('[data-fixture-opened]').textContent(), { timeout: 10_000 }).toBe('true');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ timeout: 10_000 });
      await expect.poll(() => dialog.textContent(), { timeout: 10_000 }).toContain(`docs/plans/${PLAN_FILE}`);
    } finally {
      await page.close();
    }
  });
});
