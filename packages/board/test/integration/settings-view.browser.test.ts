import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

/**
 * The gear is SEEN: with no passkey registered it carries its marker and opens
 * Settings. The rule that decides the wording is unit-tested in
 * `passkey-settings.test.ts`; this test proves the page shows it. WebAuthn is
 * not called: the test asserts what is shown and registers nothing.
 */
describe('the settings view', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const open = (tab: 'discovery' | 'planning'): Promise<Page> =>
    cat.open('an-empty-estate', {
      tab,
      route: {
        '**/api/passkey?origin=*': (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ registered: false, port: Number(new URL(route.request().url()).port) }) }),
      },
    });

  it('marks the gear while no passkey is registered and opens Settings with a Register button', async () => {
    const page = await open('planning');
    try {
      const gear = page.getByRole('button', { name: 'Settings' });
      await expect.poll(() => gear.getAttribute('data-passkey-unregistered'), { timeout: 10_000 }).toBe('');
      await gear.click();
      expect(page.url()).toContain('settings=1');
      await expect.poll(() => page.getByText('No passkey registered').count(), { timeout: 10_000 }).toBeGreaterThan(0);
      expect(await page.getByRole('button', { name: 'Register', exact: true }).count()).toBe(1);
    } finally {
      await page.close();
    }
  });

  it('keeps the tab in the URL when Settings closes', async () => {
    const page = await open('discovery');
    try {
      await page.getByRole('button', { name: 'Settings' }).click();
      expect(page.url()).toContain('tab=discovery');
      await page.getByRole('button', { name: 'Close' }).click();
      expect(page.url()).toContain('tab=discovery');
      expect(page.url()).not.toContain('settings=1');
    } finally {
      await page.close();
    }
  });

  it('shows one Remove button per declared origin that holds a passkey, and the click removes it', async () => {
    const TAILNET = 'https://zio.taile33394.ts.net';
    let stored = [TAILNET];
    const asked: unknown[] = [];
    const page = await cat.open('an-empty-estate', {
      tab: 'planning',
      route: {
        '**/api/passkey?origin=*': (route) => route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ registered: true, credentialId: 'cred-1', registeredAt: 'then', rpId: 'localhost', port: Number(new URL(route.request().url()).port), origins: [TAILNET], registeredOrigins: stored }),
        }),
        '**/api/passkey/remove': (route) => {
          asked.push(route.request().postDataJSON());
          stored = [];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, origin: TAILNET, removed: true }) });
        },
      },
    });
    try {
      await page.getByRole('button', { name: 'Settings' }).click();
      const remove = page.getByTestId('passkey-remove');
      await expect.poll(() => remove.count(), { timeout: 10_000 }).toBe(1);
      expect(await remove.textContent()).toContain(TAILNET);
      expect(await remove.isEnabled()).toBe(true);
      await remove.click();
      await expect.poll(() => page.getByTestId('passkey-message').textContent(), { timeout: 10_000 }).toContain('removed');
      expect(asked).toEqual([{ origin: TAILNET }]);
      await expect.poll(() => remove.count(), { timeout: 10_000 }).toBe(0);
    } finally {
      await page.close();
    }
  });
});
