import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { expandAgentFolds } from '../helpers.mjs';
import { openCatalogue, scenario, fleet, row, type Catalogue } from '../catalogue/index.js';

/**
 * A PR NO FLEET ACTOR MOVES — what is seen.
 *
 * `nobodyHolds` and `youCase` decide the placement, asserted in
 * `nobody-holds.test.ts` and `delivery-placement.test.ts`. This file proves the
 * result reaches the page at 375 px: the row sits under Blocks delivery with the
 * cause's verb and consequence, and no element of a delivery card passes the
 * card's right edge. A `route-next-sprint` row also shows the route decision
 * buttons that `routeDecideAction` decides, asserted in `route-decide-action.test.ts`.
 */
const PHONE = { width: 375, height: 900 };
const HEAD = 'bbbb2222';

/** Elements inside each `container` whose right edge passes the container's, as `tag.class` lines. */
const overflowingChildren = (page: Page, container: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const out: string[] = [];
    for (const box of Array.from(document.querySelectorAll(sel))) {
      const right = box.getBoundingClientRect().right;
      for (const el of Array.from(box.querySelectorAll('*'))) {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) continue;
        if (r.right > right + 0.5) out.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} right=${r.right} > ${right}`);
      }
    }
    return out;
  }, container);

describe('a no-actor row', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  it('shows Fix CI and its consequence under Blocks delivery, inside the card at 375 px', async () => {
    const base = scenario('a-full-estate');
    const stuck = row({
      branch: 'feature/the-fixer-spent-its-ci-attempts-on-a-long-branch-name', plan: 'nobody-plan', wave: 'Nobody',
      group: 'waiting-on-you', ageMinutes: 5, worker: 'none',
      pr: {
        number: 151, url: 'https://github.com/tiny/garden/pull/151', draft: false, state: 'failing' as const,
        ciChecks: 'failing' as const, headSha: HEAD, updatedAt: '2026-12-08T10:00:00.000Z',
      },
      nobody: { cause: 'ci-red-attempts-spent', head: HEAD, at: '2026-12-08T10:30:00.000Z' },
    });
    const page = await cat.open('a-full-estate', {
      tab: 'agents',
      viewport: PHONE,
      over: { fleet: fleet({ ...base.fleet, rows: [...base.fleet.rows, stuck] }) },
    });
    try {
      await page.locator('[data-delivery-section]').first().waitFor({ timeout: 15_000 });
      await expandAgentFolds(page);
      const inBlocks = page.locator('[data-section="you"] [data-group="blocks-delivery"]');
      await inBlocks.first().waitFor({ timeout: 15_000 });
      const stuckRow = inBlocks.locator('li').filter({ has: page.locator(`[data-branch="${stuck.branch}"]`) }).last();
      expect(await stuckRow.count()).toBe(1);
      const text = await stuckRow.innerText();
      expect(text).toContain('Fix CI');
      expect(text).toContain('the fixer spent its CI attempts');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(await overflowingChildren(page, '.delivery-card')).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it('shows Accept and Send to fixer on a route-next-sprint row, with the disabled reason', async () => {
    const base = scenario('a-full-estate');
    const held = row({
      branch: 'feature/a-high-routed-to-the-next-sprint', plan: 'nobody-plan', wave: 'Routed',
      group: 'waiting-on-you', ageMinutes: 5, worker: 'none',
      pr: {
        number: 152, url: 'https://github.com/tiny/garden/pull/152', draft: false, state: 'green' as const,
        ciChecks: 'green' as const, headSha: HEAD, updatedAt: '2026-12-08T10:00:00.000Z',
      },
      nobody: { cause: 'route-next-sprint', head: HEAD, at: '2026-12-08T10:30:00.000Z' },
      routeDecide: { ticketCovers: false, budgetSpent: false },
    });
    const page = await cat.open('a-full-estate', {
      tab: 'agents',
      viewport: PHONE,
      over: { fleet: fleet({ ...base.fleet, rows: [...base.fleet.rows, held] }) },
    });
    try {
      await page.locator('[data-delivery-section]').first().waitFor({ timeout: 15_000 });
      await expandAgentFolds(page);
      const control = page.locator('[data-delivery-route-decide="152"] [data-route-decide]');
      await control.waitFor({ timeout: 15_000 });
      const accept = control.locator('[data-route-decide-button="accept"]');
      const fixer = control.locator('[data-route-decide-button="fixer"]');
      expect(await accept.innerText()).toBe('Accept');
      expect(await fixer.innerText()).toBe('Send to fixer');
      expect(await accept.isDisabled()).toBe(true);
      expect(await fixer.isDisabled()).toBe(false);
      expect(await control.locator('[data-route-decide-disabled="accept"]').innerText()).toBe('ticket-not-covering');
      expect(await overflowingChildren(page, '.delivery-card')).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);
});
