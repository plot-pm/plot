import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page, type Route } from 'playwright';
import type { ReleaseViewReading } from '@plot-pm/domain/rules/release-view';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

/**
 * The Planning tab's Release section is SEEN with fleetd absent: `/api/fleet` aborts, no Review app is
 * configured and the release PR carries no `plot/review`. `releaseViewOf` decides every state and is
 * unit-tested in the domain; this test proves the page shows the section, approves with a stubbed passkey
 * assertion through `POST /api/release-approve {pr, sha, assertion}` with no `hold` field and no
 * release-hold call, books through `POST /api/release-finish {version}`, and fits a 375 px viewport.
 * It runs once per backend reading: GitHub reports a CI rollup on the head, Bitbucket reports none.
 */
const HEAD = 'c'.repeat(40);

const BACKENDS: ReadonlyArray<readonly [string, ReleaseViewReading]> = [
  ['github', {
    pr: { number: 300, head: 'changeset-release/main', url: 'https://host/pull/300', headSha: HEAD, ciChecks: 'green', checksSha: HEAD },
    unbooked: { version: 'v2.7.0', plans: ['a-plan'], sprintOpen: null, sprintHeld: null },
    reviewApp: false,
    ciAsked: true,
  }],
  ['bitbucket', {
    pr: { number: 300, head: 'changeset-release/main', url: 'https://host/pull-requests/300', headSha: HEAD },
    unbooked: { version: 'v2.7.0', plans: ['a-plan'], sprintOpen: null, sprintHeld: null },
    reviewApp: false,
    ciAsked: false,
  }],
];

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

describe('the Planning tab\'s Release section', () => {
  let cat: Catalogue;
  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  /** What the page posted, by path. */
  interface Posted {
    approve: Record<string, unknown>[];
    finish: Record<string, unknown>[];
    hold: string[];
    fleet: number;
  }

  const open = async (reading: ReleaseViewReading, viewport?: { width: number; height: number }): Promise<{ page: Page; posted: Posted }> => {
    const posted: Posted = { approve: [], finish: [], hold: [], fleet: 0 };
    const page = await cat.open('an-empty-estate', {
      tab: 'planning',
      ...(viewport ? { viewport } : {}),
      route: {
        '**/api/fleet*': (route) => {
          posted.fleet += 1;
          return route.abort();
        },
        '**/api/release-view': (route) => json(route, reading),
        '**/api/passkey?origin=*': (route) =>
          json(route, { registered: true, credentialId: 'Y3JlZA', port: Number(new URL(route.request().url()).port) }),
        '**/api/passkey/challenge': (route) => json(route, { challenge: 'AAAA', rpId: 'localhost', credentialId: 'Y3JlZA' }),
        '**/api/release-hold*': (route) => {
          posted.hold.push(route.request().url());
          return json(route, { ok: false, reason: 'not-expected' }, 409);
        },
        '**/api/release-approve': (route) => {
          posted.approve.push(route.request().postDataJSON() as Record<string, unknown>);
          return json(route, { approved: true, pr: 300, credentialId: 'Y3JlZA' });
        },
        '**/api/release-finish': (route) => {
          posted.finish.push(route.request().postDataJSON() as Record<string, unknown>);
          return json(route, { version: 'v2.7.0', outcome: 'booked', booked: ['a-plan'], notes: [] });
        },
      },
    });
    await page.locator('[data-testid="release-section-pr"]', { hasText: '#300' }).waitFor({ timeout: 10_000 });
    // The authenticator, stubbed: the ceremony resolves with fixed bytes.
    await page.evaluate(() => {
      const bytes = (text: string) => new TextEncoder().encode(text).buffer;
      Object.defineProperty(navigator.credentials, 'get', {
        configurable: true,
        value: async () => ({
          rawId: bytes('cred'),
          response: { authenticatorData: bytes('auth'), clientDataJSON: bytes('{}'), signature: bytes('sig') },
        }),
      });
    });
    return { page, posted };
  };

  for (const [backend, reading] of BACKENDS) {
    it(`approves with the passkey and books as released with fleetd absent on ${backend}`, async () => {
      const { page, posted } = await open(reading);
      try {
        const section = page.locator('[data-testid="release-section"]');
        expect(await section.locator('[data-testid="release-section-pr"]').textContent()).toContain(
          backend === 'github' ? 'CI green' : 'CI not reported by this host',
        );
        expect(await section.locator('[data-testid="release-section-pr"]').textContent()).toContain('no Review app configured');
        expect(await section.locator('[data-testid="release-section-merge-command"]').textContent()).toBe(`plot-ask.mjs merge 300 ${HEAD}`);

        const approve = section.getByRole('button', { name: 'Approve release' });
        await expect.poll(() => approve.getAttribute('aria-disabled'), { timeout: 10_000 }).toBe(null);
        await approve.click();
        await expect.poll(() => posted.approve.length, { timeout: 10_000 }).toBe(1);
        expect(posted.approve[0]).toEqual({
          pr: 300,
          sha: HEAD,
          assertion: { credentialId: 'Y3JlZA', authenticatorData: 'YXV0aA', clientDataJSON: 'e30', signature: 'c2ln' },
        });
        expect(posted.approve[0]).not.toHaveProperty('hold');
        await expect.poll(() => section.locator('[data-testid="release-section-message"]').textContent(), { timeout: 10_000 })
          .toBe('Release PR #300 approved with passkey Y3JlZA.');

        const finish = section.getByRole('button', { name: 'Book as Released' });
        await expect.poll(() => finish.getAttribute('aria-disabled'), { timeout: 10_000 }).toBe(null);
        await finish.click();
        await expect.poll(() => posted.finish.length, { timeout: 10_000 }).toBe(1);
        expect(posted.finish[0]).toEqual({ version: 'v2.7.0' });
        await expect.poll(() => section.locator('[data-testid="release-section-message"]').textContent(), { timeout: 10_000 })
          .toBe('v2.7.0 booked: a-plan.');

        expect(posted.hold).toEqual([]);
      } finally {
        await page.close();
      }
    });
  }

  it('keeps every control inside the section at 375 px', async () => {
    const { page } = await open(BACKENDS[0]![1], { width: 375, height: 800 });
    try {
      const section = page.locator('[data-testid="release-section"]');
      const box = (await section.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      const inner = section.locator('button, code, a, p, span');
      for (let i = 0; i < (await inner.count()); i += 1) {
        const b = await inner.nth(i).boundingBox();
        if (b === null) continue;
        expect(b.x).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
      }
    } finally {
      await page.close();
    }
  });
});
