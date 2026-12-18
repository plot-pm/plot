import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page, Route } from 'playwright';

import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

/**
 * The board draws Discovery and Planning, then one tab per extension
 * `/api/extensions` lists. With an extension `delivery` and its client listed it shows three
 * tabs; with none, as this repository ships, it shows two, and `?tab=delivery` and
 * `?tab=agents` open Planning and rewrite the URL to `?tab=planning`. A list
 * that does not answer is unknown, not empty: the tab stays in the URL until a
 * later read answers, and a read that never settles is given up and retried.
 * A client module whose mount throws is named in its tab.
 * `board-tabs-follow-extensions.test.ts` holds what the server lists.
 */

const NO_EXTENSIONS = { '**/api/extensions': (route: Route) => route.fulfill({ json: { extensions: [] } }) };
// The board ships no Delivery renderer, so a listed `delivery` tab shows only with its own client.
const DELIVERY_LISTING = { extensions: [{ id: 'delivery', label: 'Delivery', client: true }] };
const DELIVERY_CLIENT = {
  '**/api/ext/delivery/client.js': (route: Route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export const mount = (el) => { el.textContent = "outside delivery"; };\n' }),
};
const A_DELIVERY_EXTENSION = {
  '**/api/extensions': (route: Route) => route.fulfill({ json: DELIVERY_LISTING }),
  ...DELIVERY_CLIENT,
};

const tabLabels = async (page: Page): Promise<string[]> => {
  const nav = page.getByRole('navigation', { name: 'Views' });
  await nav.getByRole('button', { name: 'Planning' }).waitFor({ timeout: 10_000 });
  return nav.getByRole('button').allTextContents();
};

describe('the board tabs follow the listed extensions (real browser, served state)', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  });

  afterAll(async () => {
    await cat?.close();
  });

  it('shows Discovery, Planning and Delivery with an extension delivery listed with its client', async () => {
    const page = await cat.open('an-empty-estate', { route: A_DELIVERY_EXTENSION });
    try {
      await page.getByRole('button', { name: 'Delivery' }).waitFor({ timeout: 10_000 });
      expect(await tabLabels(page)).toEqual(['Discovery', 'Planning', 'Delivery']);
    } finally {
      await page.close();
    }
  });

  it('shows Discovery and Planning only with no extension registered, and Planning holds the Release section', async () => {
    let answered = 0;
    const page = await cat.open('an-empty-estate', {
      route: {
        '**/api/extensions': async (route: Route) => {
          await route.fulfill({ json: { extensions: [] } });
          answered += 1;
        },
      },
    });
    try {
      await expect.poll(() => answered, { timeout: 10_000 }).toBe(1);
      // The list arrived; a render that would add a tab follows within a frame.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await tabLabels(page)).toEqual(['Discovery', 'Planning']);
      await page.locator('[data-testid="release-section"]').waitFor({ timeout: 10_000 });
    } finally {
      await page.close();
    }
  });

  for (const tab of ['delivery', 'agents']) {
    it(`opens Planning for ?tab=${tab} with no extension registered, and rewrites the URL`, async () => {
      const page = await cat.open('an-empty-estate', { tab, route: NO_EXTENSIONS });
      try {
        await page.waitForURL((url) => url.searchParams.get('tab') === 'planning', { timeout: 10_000 });
        const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
        await expect.poll(() => current.textContent(), { timeout: 10_000 }).toBe('Planning');
      } finally {
        await page.close();
      }
    });
  }

  it('keeps ?tab=delivery while the extension list is unread, and opens Delivery once a later read answers', async () => {
    let refuse = true;
    const page = await cat.open('an-empty-estate', {
      tab: 'delivery',
      route: {
        '**/api/extensions': (route: Route) =>
          refuse ? route.abort('internetdisconnected') : route.fulfill({ json: DELIVERY_LISTING }),
        ...DELIVERY_CLIENT,
      },
    });
    try {
      await page.getByText('Loading…').first().waitFor({ timeout: 10_000 });
      expect(new URL(page.url()).searchParams.get('tab')).toBe('delivery');
      refuse = false;
      const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
      await expect.poll(() => current.textContent(), { timeout: 30_000 }).toBe('Delivery');
      expect(new URL(page.url()).searchParams.get('tab')).toBe('delivery');
    } finally {
      await page.close();
    }
  }, 60_000);

  it('gives up a read of the extension list that never settles, and opens Delivery once a later read answers', async () => {
    let asked = 0;
    const page = await cat.open('an-empty-estate', {
      tab: 'delivery',
      route: {
        '**/api/extensions': (route: Route) => {
          asked += 1;
          // The first read hangs, as after a dropped connection; every later read answers.
          if (asked === 1) return new Promise<void>(() => undefined);
          return route.fulfill({ json: DELIVERY_LISTING });
        },
        ...DELIVERY_CLIENT,
      },
    });
    try {
      const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
      await expect.poll(() => current.textContent(), { timeout: 50_000 }).toBe('Delivery');
      expect(asked).toBeGreaterThanOrEqual(2);
      expect(new URL(page.url()).searchParams.get('tab')).toBe('delivery');
    } finally {
      await page.close();
    }
  }, 90_000);

  it('names a client module whose mount throws in its tab', async () => {
    const page = await cat.open('an-empty-estate', {
      tab: 'throws',
      route: {
        '**/api/extensions': (route: Route) =>
          route.fulfill({ json: { extensions: [{ id: 'throws', label: 'Throws', client: true }] } }),
        '**/api/ext/throws/client.js': (route: Route) =>
          route.fulfill({ contentType: 'text/javascript', body: 'export const mount = () => { throw new Error("mount exploded"); };\n' }),
      },
    });
    try {
      const alert = page.getByRole('alert').filter({ hasText: 'mount exploded' });
      await alert.waitFor({ timeout: 10_000 });
      expect((await alert.textContent())?.trim()).toBe('The extension Throws did not open: its mount function failed: mount exploded');
    } finally {
      await page.close();
    }
  });

  it('opens Delivery for ?tab=agents with an extension delivery listed', async () => {
    const page = await cat.open('an-empty-estate', { tab: 'agents', route: A_DELIVERY_EXTENSION });
    try {
      await page.waitForURL((url) => url.searchParams.get('tab') === 'delivery', { timeout: 10_000 });
      const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
      await expect.poll(() => current.textContent(), { timeout: 10_000 }).toBe('Delivery');
    } finally {
      await page.close();
    }
  });
});
