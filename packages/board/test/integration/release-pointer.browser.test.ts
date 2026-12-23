import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Route } from 'playwright';

import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

/**
 * The Planning tab shows one pointer line in place of its Release section where
 * a listed extension replaces `release`. `releaseSectionShown` decides it and is
 * unit-tested in the domain; this test proves the page shows the pointer, shows
 * no Release section, and opens the extension's tab from the pointer's link.
 */
describe('a listed extension that replaces release (real browser, served state)', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  it('shows the pointer in place of the Release section, and its link opens the extension tab', async () => {
    const page = await cat.open('an-empty-estate', {
      tab: 'planning',
      route: {
        '**/api/extensions': (route: Route) =>
          route.fulfill({ json: { extensions: [{ id: 'shipping', label: 'Shipping', client: true, replaces: ['release'] }] } }),
        '**/api/ext/shipping/client.js': (route: Route) =>
          route.fulfill({ contentType: 'text/javascript', body: 'export const mount = (element) => { element.textContent = "shipping tab"; };\n' }),
      },
    });
    try {
      const pointer = page.getByTestId('release-pointer');
      await pointer.waitFor({ timeout: 10_000 });
      expect((await pointer.textContent())?.replace(/\s+/g, ' ').trim()).toBe('Release: on the Shipping tab');
      expect(await page.getByTestId('release-section').count()).toBe(0);
      await pointer.getByRole('button', { name: 'Shipping' }).click();
      const current = page.getByRole('navigation', { name: 'Views' }).locator('[aria-current="page"]');
      await expect.poll(() => current.textContent(), { timeout: 10_000 }).toBe('Shipping');
      await page.getByText('shipping tab').waitFor({ timeout: 10_000 });
    } finally {
      await page.close();
    }
  });
});
