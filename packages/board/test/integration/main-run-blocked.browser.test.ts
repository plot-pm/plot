import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { expandAgentFolds } from '../helpers.mjs';
import { openCatalogue, scenario, type Catalogue } from '../catalogue/index.js';

/**
 * THE RUN MAIN WAITS BEHIND — what is seen.
 *
 * `mainRunBlocked` names the run and `youCaseOfItem` places it, asserted in the
 * domain's `main-run-blocked.test.ts` and `delivery-placement.test.ts`. This
 * file proves the row reaches the page at 375 px under You › Unblock with the
 * run's id, its age and a link to the run, and that no element of a delivery
 * card passes the card's right edge.
 */
const PHONE = { width: 375, height: 900 };
const RUN_URL = 'https://github.com/tiny/garden/actions/runs/48626337709';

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

describe('the run main waits behind', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  it('shows the run, its age and Open run under Unblock, inside the card at 375 px', async () => {
    const base = scenario('a-full-estate');
    const page = await cat.open('a-full-estate', {
      tab: 'agents',
      viewport: PHONE,
      over: {
        board: {
          ...base.board,
          mainRunBlocked: {
            run: { id: '48626337709', sha: 'aaaa1111bbbb2222', workflow: 'CI', status: 'queued', startedAt: '2026-12-10T08:00:00Z', url: RUN_URL },
            ageMs: 83 * 60_000,
            headSha: 'cccc3333dddd4444',
            blocking: true,
            count: 2,
          },
        },
      },
    });
    try {
      await page.locator('[data-delivery-section]').first().waitFor({ timeout: 15_000 });
      await expandAgentFolds(page);
      const runRow = page.locator('[data-section="you"] [data-group="unblock"] [data-main-run-blocked="48626337709"]');
      await runRow.waitFor({ timeout: 15_000 });
      const text = await runRow.innerText();
      expect(text).toContain('run 48626337709');
      expect(await runRow.locator('[data-testid="main-run-blocked-age"]').innerText()).toBe('1h');
      const open = runRow.locator('[data-testid="main-run-blocked-open"]');
      expect(await open.innerText()).toBe('Open run');
      expect(await open.getAttribute('href')).toBe(RUN_URL);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(await overflowingChildren(page, '.delivery-card')).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);
});
