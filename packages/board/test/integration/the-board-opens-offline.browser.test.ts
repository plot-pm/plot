// @needs-real-board: the service worker, which the real server serves at `/sw.js` and the catalogue's mock does not, and its copy of the real server's answers
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Browser, type BrowserContext, type Page } from 'playwright';
import { rmTree, startServer } from '../helpers.ts';
import { launchBrowser } from '../catalogue/index.ts';
import { OFFLINE_REASON } from '../../src/app/lib/offline-copy.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');
const PREFIX = '/boards/garden';
const OFFLINE_LINE = /^Offline: showing the board as read \d+ (s|min) ago$/;

interface Proxy {
  /** `http://127.0.0.1:<port>`, the origin a browser opens. */
  origin: string;
  /** Serve the board at `port` under `prefix`, or move `prefix` to another board. */
  mount: (prefix: string, port: number) => void;
  close: () => Promise<void>;
}

/**
 * A reverse proxy that serves each mounted board under its prefix and strips
 * the prefix before it forwards, as `tailscale serve --set-path` does. A mount
 * can move to another board, so one origin serves first one board and then
 * another.
 */
const startProxy = async (): Promise<Proxy> => {
  const mounts = new Map<string, number>();
  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    const pathname = url.split('?')[0];
    const prefix = [...mounts.keys()].find((p) => p === '' || pathname === p || pathname.startsWith(`${p}/`));
    if (prefix === undefined) {
      res.writeHead(404).end();
      return;
    }
    const rest = url.slice(prefix.length);
    const upstream = http.request(
      { host: '127.0.0.1', port: mounts.get(prefix), method: req.method, path: rest.startsWith('/') ? rest : `/${rest}`, headers: req.headers },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    mount: (prefix, target) => {
      mounts.set(prefix, target);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};

/**
 * Opens the board at `address`, waits until the worker controls the page, and
 * waits until the worker holds the page and `/api/board`.
 */
const openAndKeep = async (context: BrowserContext, address: string): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(address);
  await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 });
  // The board's reads before the worker took control went past it; a reload
  // reads them through it.
  await page.reload();
  await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const scope = (await navigator.serviceWorker.ready).scope;
          for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            if ((await cache.match(scope)) && (await cache.match(new URL('api/board', scope).href))) return true;
          }
          return false;
        }),
      { timeout: 30_000, message: 'the worker keeps the page and the board' },
    )
    .toBe(true);
  return page;
};

/** Every cache name on the page's origin. */
const cacheNames = (page: Page): Promise<string[]> => page.evaluate(() => caches.keys());

describe('the board opens offline', () => {
  let server: { port: number; kill: () => void };
  let browser: Browser;
  let root: string;

  beforeAll(async () => {
    server = await startServer(FIXTURE);
    root = `http://localhost:${server.port}/`;
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.kill();
  });

  it('shows no offline line while the board answers, and a write reaches the board', async () => {
    const context = await browser.newContext();
    try {
      const page = await openAndKeep(context, root);
      await page.reload();
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      expect(await page.locator('[data-offline-line]').count()).toBe(0);
      expect(await page.locator('[data-action-reason]', { hasText: OFFLINE_REASON }).count()).toBe(0);
      expect(await page.getByRole('button', { name: 'Approve', exact: true }).first().getAttribute('aria-disabled')).toBeNull();
      const write = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/fleet-controls'));
      const status = await page.evaluate(async () => {
        const res = await fetch('api/fleet-controls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '"not an object"' });
        return res.status;
      });
      expect(status).toBe(400);
      expect((await write).fromServiceWorker()).toBe(false);
    } finally {
      await context.close();
    }
  }, 120_000);

  it('opens from the copy offline, says how old it is, and disables every write control with the reason', async () => {
    const context = await browser.newContext();
    try {
      const page = await openAndKeep(context, root);
      // The controls the page offers while live, by name: offline, each one is
      // still shown and disabled with the offline reason.
      const writeNames = ['Approve', 'Dispatch'];
      const live = await page.getByRole('button', { name: new RegExp(`^(${writeNames.join('|')})`) }).count();
      await context.setOffline(true);
      await page.reload();
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      const line = page.locator('[data-offline-line]');
      await line.waitFor({ timeout: 30_000 });
      expect((await line.textContent())?.trim()).toMatch(OFFLINE_LINE);
      expect(await page.locator('[data-server-repo]').first().textContent()).toContain('tiny-garden');
      // A control names its reason through `aria-describedby`, a tooltip that
      // carries `data-action-reason`; the control is `aria-disabled` or disabled.
      const controls = await page.evaluate((reason) => {
        const reasons = [...document.querySelectorAll<HTMLElement>('[data-action-reason]')].filter(
          (tip) => tip.textContent?.trim() === reason,
        );
        return reasons.map((tip) => {
          const control = document.querySelector<HTMLElement>(`[aria-describedby="${tip.id}"]`);
          return {
            label: control?.textContent?.trim() ?? null,
            inert: control !== null && (control.getAttribute('aria-disabled') === 'true' || (control as HTMLButtonElement).disabled === true),
          };
        });
      }, OFFLINE_REASON);
      expect(controls.length).toBeGreaterThanOrEqual(Math.max(1, live));
      expect(controls.filter((control) => !control.inert)).toEqual([]);
      const approve = await page.getByRole('button', { name: /^Approve/ }).evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('aria-disabled')),
      );
      expect(approve.length).toBeGreaterThan(0);
      expect(approve.every((value) => value === 'true')).toBe(true);
    } finally {
      await context.close();
    }
  }, 120_000);

  it('opens ?tab=delivery offline on the Delivery tab from the kept extension list, and keeps the tab in the URL', async () => {
    const context = await browser.newContext();
    try {
      const page = await openAndKeep(context, root);
      await expect
        .poll(
          () =>
            page.evaluate(async () => {
              const scope = (await navigator.serviceWorker.ready).scope;
              for (const name of await caches.keys()) {
                if (await (await caches.open(name)).match(new URL('api/extensions', scope).href)) return true;
              }
              return false;
            }),
          { timeout: 30_000, message: 'the worker keeps the extension list' },
        )
        .toBe(true);
      await context.setOffline(true);
      await page.goto(`${root}?tab=delivery`);
      const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
      await expect.poll(() => current.textContent(), { timeout: 30_000 }).toBe('Delivery');
      expect(new URL(page.url()).searchParams.get('tab')).toBe('delivery');
    } finally {
      await context.close();
    }
  }, 120_000);

  it('sends a write to the network offline, where it fails', async () => {
    const context = await browser.newContext();
    try {
      const page = await openAndKeep(context, root);
      await context.setOffline(true);
      const answer = await page.evaluate(async () => {
        try {
          const res = await fetch('api/fleet-controls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          return `answered ${res.status}`;
        } catch (error) {
          return (error as Error).name;
        }
      });
      expect(answer).toBe('TypeError');
    } finally {
      await context.close();
    }
  }, 120_000);

  it('shows a plan read while online from the copy, and says offline for a plan never read', async () => {
    const context = await browser.newContext();
    try {
      const page = await openAndKeep(context, root);
      const openPlan = async (title: string) => {
        await page.locator('article', { hasText: title }).locator('[data-card-title]').first().click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor({ state: 'visible', timeout: 5_000 });
        return dialog;
      };
      const kept = await openPlan('Plant heirloom tomatoes');
      await kept.locator('iframe').waitFor({ state: 'attached', timeout: 15_000 });
      await page.keyboard.press('Escape');
      await kept.waitFor({ state: 'hidden', timeout: 5_000 });

      await context.setOffline(true);
      await page.reload();
      await page.locator('[data-offline-line]').first().waitFor({ timeout: 30_000 });

      const again = await openPlan('Plant heirloom tomatoes');
      await again.locator('iframe').waitFor({ state: 'attached', timeout: 15_000 });
      expect((await again.locator('[data-offline-line]').textContent())?.trim()).toMatch(
        /^Offline: showing this plan as read \d+ (s|min) ago$/,
      );
      await page.keyboard.press('Escape');
      await again.waitFor({ state: 'hidden', timeout: 5_000 });

      const never = await openPlan('Deal with the zucchini glut');
      await expect
        .poll(() => never.textContent(), { timeout: 15_000 })
        .toContain("Offline: the board's machine cannot be reached, and this plan was not read while it could be.");
      expect(await never.textContent()).not.toContain('Failed to load');
    } finally {
      await context.close();
    }
  }, 120_000);
});

describe('the board offline behind a proxy', () => {
  let proxy: Proxy;
  let first: { port: number; kill: () => void } | undefined;
  let second: { port: number; kill: () => void } | undefined;
  let copy: string;
  let browser: Browser;

  beforeAll(async () => {
    proxy = await startProxy();
    copy = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-offline-swap-'));
    fs.cpSync(FIXTURE, copy, { recursive: true });
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    first?.kill();
    second?.kill();
    await proxy?.close();
    if (copy) rmTree(copy);
  });

  it('opens from the copy under a path', async () => {
    const server = await startServer(FIXTURE, { PLOT_BOARD_ORIGINS: proxy.origin });
    const context = await browser.newContext();
    try {
      proxy.mount(PREFIX, server.port);
      const base = `${proxy.origin}${PREFIX}/`;
      const page = await openAndKeep(context, base);
      expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(base);
      expect((await cacheNames(page)).every((name) => name.startsWith(`plot-board ${base} `))).toBe(true);
      await context.setOffline(true);
      await page.reload();
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      expect((await page.locator('[data-offline-line]').textContent())?.trim()).toMatch(OFFLINE_LINE);
      expect(page.url()).toBe(base);
    } finally {
      await context.close();
      server.kill();
    }
  }, 120_000);

  it('shows the board that now answers on the origin, and keeps only its copy', async () => {
    const context = await browser.newContext();
    try {
      first = await startServer(FIXTURE, { PLOT_BOARD_ORIGINS: proxy.origin });
      proxy.mount('', first.port);
      const page = await openAndKeep(context, `${proxy.origin}/`);
      const repoA = await page.evaluate(async () => ((await (await fetch('api/board')).json()) as { server: { repo: string } }).server.repo);
      expect((await cacheNames(page)).some((name) => name.endsWith(` ${repoA}`))).toBe(true);

      first.kill();
      first = undefined;
      second = await startServer(copy, { PLOT_BOARD_ORIGINS: proxy.origin });
      proxy.mount('', second.port);

      await page.reload();
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      const repoB = await page.evaluate(async () => ((await (await fetch('api/board')).json()) as { server: { repo: string } }).server.repo);
      expect(repoB).not.toBe(repoA);
      expect(await page.locator('[data-offline-line]').count()).toBe(0);
      await expect
        .poll(() => page.locator('[data-server-repo]').first().getAttribute('title'), { timeout: 30_000 })
        .toBe(repoB);
      await expect
        .poll(
          async () => {
            const names = await cacheNames(page);
            return names.length > 0 && names.every((name) => name.endsWith(` ${repoB}`));
          },
          { timeout: 30_000, message: "only board B's cache remains" },
        )
        .toBe(true);
    } finally {
      await context.close();
    }
  }, 120_000);
});
