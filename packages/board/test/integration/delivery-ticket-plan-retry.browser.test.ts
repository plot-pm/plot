import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { expandAgentFolds } from '../helpers.mjs';
import { openCatalogue, scenario, fleet, row, type Catalogue } from '../catalogue/index.ts';

/**
 * A TICKET PLAN RUN THAT WROTE NO PLAN — what is seen.
 *
 * `ticketPlanRetryAction` decides whether Retry acts and the reason it names,
 * asserted in `ticket-plan-retry.test.ts`, and `noActorDo` words the row. This
 * file proves the result reaches the page at 375 px: the row reads Retry with
 * its consequence, the Retry button shows disabled with `run-in-flight`, and no
 * element of a delivery card passes the card's right edge.
 */
const PHONE = { width: 375, height: 900 };
const HEAD = 'cccc3333';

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

describe('a ticket-plan-missing row', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const open = async (answer: 'run-in-flight' | 'retry') => {
    const base = scenario('a-full-estate');
    const held = row({
      branch: 'feature/a-ticket-whose-plan-run-wrote-no-plan-on-a-long-branch', plan: 'nobody-plan', wave: 'Ticketed',
      group: 'waiting-on-you', ageMinutes: 5, worker: 'none',
      pr: {
        number: 153, url: 'https://github.com/tiny/garden/pull/153', draft: false, state: 'green' as const,
        ciChecks: 'green' as const, headSha: HEAD, updatedAt: '2026-12-08T10:00:00.000Z',
      },
      nobody: { cause: 'ticket-plan-missing', head: HEAD, at: '2026-12-08T10:30:00.000Z' },
      ticketPlanRetry: { key: 'PROJ-12345', answer },
    });
    const page = await cat.open('a-full-estate', {
      tab: 'agents',
      viewport: PHONE,
      over: { fleet: fleet({ ...base.fleet, rows: [...base.fleet.rows, held] }) },
    });
    await page.locator('[data-delivery-section]').first().waitFor({ timeout: 15_000 });
    await expandAgentFolds(page);
    return { page, held };
  };

  it('reads Retry with its consequence and shows Retry disabled with run-in-flight, inside the card at 375 px', async () => {
    const { page, held } = await open('run-in-flight');
    try {
      const inBlocks = page.locator('[data-section="you"] [data-group="blocks-delivery"]');
      await inBlocks.first().waitFor({ timeout: 15_000 });
      const heldRow = inBlocks.locator('li').filter({ has: page.locator(`[data-branch="${held.branch}"]`) }).last();
      expect(await heldRow.innerText()).toContain('no plan was written for the ticket');
      const control = page.locator('[data-delivery-ticket-plan-retry="153"] [data-ticket-plan-retry]');
      await control.waitFor({ timeout: 15_000 });
      const button = control.locator('[data-ticket-plan-retry-button]');
      expect(await button.innerText()).toBe('Retry');
      expect(await button.isDisabled()).toBe(true);
      expect(await control.locator('[data-ticket-plan-retry-disabled]').innerText()).toBe('run-in-flight');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(await overflowingChildren(page, '.delivery-card')).toEqual([]);
    } finally {
      await page.close();
    }
  }, 60_000);

  it('enables Retry where the controller would mark the retry', async () => {
    const { page } = await open('retry');
    try {
      const control = page.locator('[data-delivery-ticket-plan-retry="153"] [data-ticket-plan-retry]');
      await control.waitFor({ timeout: 15_000 });
      expect(await control.locator('[data-ticket-plan-retry-button]').isDisabled()).toBe(false);
      expect(await control.locator('[data-ticket-plan-retry-disabled]').count()).toBe(0);
    } finally {
      await page.close();
    }
  }, 60_000);
});
