// @needs-real-board: the board under a path it does not know — its event stream, which the catalogue's mock does not serve, and the plan page with its `plan-back` link, which the server assembles and which is read in a popup here
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Browser, type Page } from 'playwright';
import { startServer } from '../helpers.mjs';
import { launchBrowser, startMockBoard, type MockBoard } from '../catalogue/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');
const PREFIX = '/boards/garden';
const PLAN_PATH = '/plan/2026-03-01-plant-tomatoes.md';

interface StrippingProxy {
  /** `http://127.0.0.1:<port>`, the origin a browser opens. */
  origin: string;
  /** Serve the board at `port` under `prefix`. */
  mount: (prefix: string, port: number) => void;
  /** Every path asked for that no mount holds. */
  outside: () => string[];
  close: () => Promise<void>;
}

/**
 * A reverse proxy that serves each mounted board under its prefix and strips the
 * prefix before it forwards, as `tailscale serve --set-path` does: `/p/api/x`
 * reaches the board as `/api/x`, `/p` as `/`, and no header names the prefix.
 */
const startStrippingProxy = async (): Promise<StrippingProxy> => {
  const mounts = new Map<string, number>();
  const outside: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    const pathname = url.split('?')[0];
    const prefix = [...mounts.keys()].find((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (prefix === undefined) {
      outside.push(pathname);
      res.writeHead(404).end();
      return;
    }
    const rest = url.slice(prefix.length);
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: mounts.get(prefix),
        method: req.method,
        path: rest.startsWith('/') ? rest : `/${rest}`,
        headers: req.headers,
      },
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
    outside: () => [...outside],
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};

/** The resolved `href` of every link on `page` that points into `origin`. */
const ownLinks = async (page: Page, origin: string): Promise<string[]> =>
  (await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))).filter(
    (href) => new URL(href).origin === origin,
  );

/**
 * A browser asks the origin's root for `/favicon.ico` on a page that names no
 * icon, and the board's plan page names none; that request is the browser's,
 * not the board's.
 */
const fromTheBoard = (paths: string[]): string[] => paths.filter((p) => p !== '/favicon.ico');

describe('a board under a path a proxy strips', () => {
  let proxy: StrippingProxy;
  let server: { port: number; kill: () => void };
  let browser: Browser;
  let base: string;

  beforeAll(async () => {
    proxy = await startStrippingProxy();
    // The proxy's origin is declared, with no path, as for `tailscale serve`.
    server = await startServer(FIXTURE, { PLOT_BOARD_ORIGINS: proxy.origin });
    proxy.mount(PREFIX, server.port);
    base = `${proxy.origin}${PREFIX}/`;
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.kill();
    await proxy?.close();
  });

  const openBoard = async (address: string): Promise<{ page: Page; asked: string[] }> => {
    const page = await browser.newPage();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    await page.goto(address);
    await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
    return { page, asked };
  };

  it('opens at the path without its slash, shows it with one, and asks the board only under the path', async () => {
    const page = await browser.newPage();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    try {
      const stream = page.waitForResponse((r) => new URL(r.url()).pathname === `${PREFIX}/api/events`, { timeout: 60_000 });
      await page.goto(`${proxy.origin}${PREFIX}`);
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      expect(page.url()).toBe(base);
      const events = await stream;
      expect(events.status()).toBe(200);
      expect(events.headers()['content-type']).toContain('text/event-stream');
      expect(asked).toContain(`${PREFIX}/api/board`);
      expect(asked).toContain(`${PREFIX}/api/passkey`);
      expect(asked.filter((p) => p !== PREFIX && !p.startsWith(`${PREFIX}/`))).toEqual([]);
      const links = await ownLinks(page, proxy.origin);
      expect(links.length).toBeGreaterThan(0);
      expect(links.filter((href) => !href.startsWith(base))).toEqual([]);
      expect(fromTheBoard(proxy.outside())).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('opens a plan in the modal and in a new tab, and every link there stays under the path', async () => {
    const { page } = await openBoard(base);
    try {
      await page.locator('article', { hasText: 'Plant heirloom tomatoes' }).locator('[data-card-title]').click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5_000 });
      await dialog.locator('iframe').waitFor({ state: 'attached', timeout: 15_000 });
      // The embedded copy is a `srcdoc`, which resolves against the board page.
      const embeddedStory = dialog.frameLocator('iframe').locator('a[href*="story/raised-beds"]');
      expect(await embeddedStory.evaluate((a) => (a as HTMLAnchorElement).href)).toBe(`${base}story/raised-beds`);

      const openInNewTab = dialog.getByRole('link', { name: 'Open in new tab' });
      expect(await openInNewTab.evaluate((a) => (a as HTMLAnchorElement).href)).toBe(`${proxy.origin}${PREFIX}${PLAN_PATH}`);
      const [popup] = await Promise.all([
        page.context().waitForEvent('page', { timeout: 60_000 }),
        openInNewTab.click(),
      ]);
      await popup.waitForLoadState('domcontentloaded', { timeout: 15_000 });
      expect(popup.url()).toBe(`${proxy.origin}${PREFIX}${PLAN_PATH}`);
      expect(await popup.locator('h1').textContent()).toBe('Plant heirloom tomatoes');
      const back = popup.locator('a.plan-back');
      expect(await back.evaluate((a) => (a as HTMLAnchorElement).href)).toBe(base);
      expect(await popup.locator('a[href*="story/raised-beds"]').evaluate((a) => (a as HTMLAnchorElement).href)).toBe(
        `${base}story/raised-beds`,
      );
      await back.click();
      await popup.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      expect(popup.url()).toBe(base);
      await popup.close();
      expect(fromTheBoard(proxy.outside())).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('lets a write from the page reach the board under the path, past the same-origin check', async () => {
    const { page } = await openBoard(base);
    try {
      // A body that is not an object: the handler refuses it with 400 after the
      // same-origin check passed (a refused origin answers 403), and writes nothing.
      const answer = await page.evaluate(async (url) => {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '"not an object"' });
        return { status: res.status, body: (await res.json()) as unknown };
      }, `${PREFIX}/api/fleet-controls`);
      expect(answer).toEqual({ status: 400, body: { error: 'body must be a JSON object' } });
    } finally {
      await page.close();
    }
  }, 90_000);

  it('loads the manifest and its icons through the path, and scopes the app to it', async () => {
    const { page } = await openBoard(base);
    try {
      const resolved = async (rel: string): Promise<string> =>
        page.locator(`head link[rel="${rel}"]`).evaluate((link) => (link as HTMLLinkElement).href);
      const manifestUrl = await resolved('manifest');
      expect(manifestUrl).toBe(`${base}manifest.webmanifest`);
      const touchIconUrl = await resolved('apple-touch-icon');
      expect(touchIconUrl.startsWith(base)).toBe(true);
      const answer = await page.evaluate(
        async ({ manifestUrl, touchIconUrl }) => {
          const manifestRes = await fetch(manifestUrl);
          const manifest = (await manifestRes.json()) as { start_url: string; scope: string; icons: { src: string; type: string }[] };
          const icons = await Promise.all(
            [touchIconUrl, ...manifest.icons.map((icon) => new URL(icon.src, manifestUrl).href)].map(async (url) => {
              const res = await fetch(url);
              return { url, status: res.status, type: res.headers.get('content-type') };
            }),
          );
          return {
            status: manifestRes.status,
            type: manifestRes.headers.get('content-type'),
            startUrl: new URL(manifest.start_url, manifestUrl).href,
            scope: new URL(manifest.scope, manifestUrl).href,
            icons,
          };
        },
        { manifestUrl, touchIconUrl },
      );
      expect(answer.status).toBe(200);
      expect(answer.type).toBe('application/manifest+json');
      expect(answer.startUrl).toBe(base);
      expect(answer.scope).toBe(base);
      for (const icon of answer.icons) {
        expect(icon.url.startsWith(base), icon.url).toBe(true);
        expect(icon.status, icon.url).toBe(200);
        expect(['image/png', 'image/svg+xml']).toContain(icon.type);
      }
      expect(fromTheBoard(proxy.outside())).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('asks and links the addresses of today when the same board is opened at /', async () => {
    const root = `http://localhost:${server.port}/`;
    const page = await browser.newPage();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    try {
      const stream = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/events', { timeout: 60_000 });
      await page.goto(root);
      await page.getByText('Deal with the zucchini glut').waitFor({ timeout: 60_000 });
      expect(page.url()).toBe(root);
      expect((await stream).status()).toBe(200);
      expect(asked).toContain('/api/board');
      expect(asked).toContain('/api/passkey');
      expect(await page.locator(`a[href="${PLAN_PATH}"]`).count()).toBeGreaterThan(0);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('keeps every request on its own origin when opened at a path that names another host', async () => {
    // The server answers `//evil.example/` with the page; a base read as
    // `//evil.example/` would send the page's reads and writes to that host.
    const own = `localhost:${server.port}`;
    const page = await browser.newPage();
    const hosts: string[] = [];
    page.on('request', (request) => hosts.push(new URL(request.url()).host));
    try {
      const read = page.waitForRequest((r) => new URL(r.url()).pathname === '/evil.example/api/board', { timeout: 30_000 });
      await page.goto(`http://${own}//evil.example/`);
      await read;
      expect(new URL(page.url()).pathname).toBe('/evil.example/');
      expect(hosts.filter((host) => host !== own)).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);
});

/** Replaces `EventSource` with one that records the address it was opened at. */
const RECORDING_EVENT_SOURCE = `
  window.__sources = [];
  window.EventSource = class {
    constructor(url) { this.url = url; this.onmessage = null; this.onerror = null; window.__sources.push(this); }
    close() {}
  };
`;

describe('two boards behind one origin', () => {
  let proxy: StrippingProxy;
  let first: MockBoard;
  let second: MockBoard;
  let browser: Browser;

  beforeAll(async () => {
    proxy = await startStrippingProxy();
    first = await startMockBoard('a-done-wave');
    second = await startMockBoard('a-done-wave');
    proxy.mount('/boards/a', first.port);
    proxy.mount('/boards/b', second.port);
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    first?.kill();
    second?.kill();
    await proxy?.close();
  });

  it('opens one stream for each board, each under its own path', async () => {
    // One context: the two pages share the origin's Web Locks and channels.
    const context = await browser.newContext();
    try {
      await context.addInitScript(RECORDING_EVENT_SOURCE);
      const opened = async (page: Page): Promise<string[]> =>
        page.evaluate(() => (window as unknown as { __sources: { url: string }[] }).__sources.map((s) => s.url));
      const a = await context.newPage();
      await a.goto(`${proxy.origin}/boards/a/`);
      await a.locator('article').first().waitFor({ timeout: 15_000 });
      const b = await context.newPage();
      await b.goto(`${proxy.origin}/boards/b/`);
      await b.locator('article').first().waitFor({ timeout: 15_000 });
      await expect.poll(() => opened(a), { message: 'board a opens its own stream' }).toEqual(['/boards/a/api/events']);
      await expect.poll(() => opened(b), { message: 'board b opens its own stream' }).toEqual(['/boards/b/api/events']);
    } finally {
      await context.close();
    }
  });
});
