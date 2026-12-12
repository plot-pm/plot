import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, scenario, type Catalogue } from '../catalogue/index.ts';
import type { Fleet } from '../../src/contract/schema.ts';

/**
 * THE RELEASE SECTION'S COLOURS AND TABLE, READ FROM THE SHIPPED ARTIFACT.
 *
 * `every-delivery-section` opens at 1280, 639 and 320 px. A Done line's status pill
 * takes a `--hue-green-dot` dot and a blocked count takes `--hue-red`, each resolved on the
 * page; the plan table's header row shows from 640 px up and is hidden below, where
 * a row's cells stack; and the page has no horizontal scroll at 320 px. With the release split over two sprints, a plan
 * row shows `<sprint slug> · <Tier>` beside its plan name at 1280 px, and at 375 px nothing crosses the row's right edge.
 */

const RELEASE = '[data-section="release-delivery"]';

/** `every-delivery-section` with its release split over two sprints: `bed-a` a Must of the first, `bed-b` a Should of the second. */
const twoSprintRelease = (): Fleet => {
  const base = scenario('every-delivery-section').fleet;
  const [first] = base.sprints!;
  const member = (slug: string, tier: 'must' | 'should') => ({ slug, text: '', tier, checked: false, known: true });
  return {
    ...base,
    sprints: [
      { ...first!, release: '2.46.0', counts: { ...first!.counts, total: 1, done: 1 }, members: [member('bed-a', 'must')] },
      { ...first!, slug: 'autumn-beds', title: 'Autumn beds', release: '2.46.0', counts: { ...first!.counts, total: 1, done: 1 }, members: [member('bed-b', 'should')] },
    ],
  };
};

describe('the Release section matches its mockups (real browser renders the shipped artifact)', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  });

  afterAll(async () => {
    await cat?.close();
  });

  const openAt = async (width: number): Promise<Page> => {
    const page = await cat.open('every-delivery-section', { tab: 'agents', viewport: { width, height: 900 }, colorScheme: 'light' });
    await page.locator(`${RELEASE} [data-plan-row]`).first().waitFor({ timeout: 10_000 });
    return page;
  };

  /** The computed colour a token resolves to, read through a probe element. */
  const tokenColour = (page: Page, token: string) => page.evaluate((t) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${t})`;
    document.querySelector('[data-section="release-delivery"]')!.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

  it('colours a Done line green and a blocked count red', async () => {
    const page = await openAt(1280);
    try {
      await page.locator(`${RELEASE} [data-plan-toggle="bed-a"]`).click();
      const word = page.locator(`${RELEASE} [data-plan-row="bed-a"] [data-plan-line="done"] [data-plan-line-state] [data-status-pill]`).first();
      await word.waitFor({ timeout: 5_000 });
      expect(await word.textContent()).toBe('merged');
      expect(await word.getAttribute('data-pill-tone')).toBe('green');
      const dot = word.locator('[data-pill-dot]');
      expect(await dot.evaluate((n) => getComputedStyle(n).backgroundColor)).toBe(await tokenColour(page, '--hue-green-dot'));
      const blocked = page.locator(`${RELEASE} [data-release-header-count="blocked"] b`).first();
      expect(await blocked.evaluate((n) => getComputedStyle(n).color)).toBe(await tokenColour(page, '--hue-red'));
    } finally {
      await page.close();
    }
  });

  it('shows the table header at 1280 px', async () => {
    const page = await openAt(1280);
    try {
      expect(await page.locator(`${RELEASE} [data-plan-thead]`).first().isVisible()).toBe(true);
      expect(await page.locator(`${RELEASE} [data-plan-thead] [role="columnheader"]`).allTextContents()).toEqual(['Plan', 'Phase', 'Slices', 'Owner']);
    } finally {
      await page.close();
    }
  });

  it('hides the table header at 639 px and stacks the plan cell above the slices', async () => {
    const page = await openAt(639);
    try {
      expect(await page.locator(`${RELEASE} [data-plan-thead]`).first().isVisible()).toBe(false);
      const row = page.locator(`${RELEASE} [data-plan-row]`).first();
      const toggle = (await row.locator('[data-plan-toggle]').boundingBox())!;
      const strip = (await row.locator('[data-plan-strip]').boundingBox())!;
      expect(strip.y).toBeGreaterThanOrEqual(toggle.y + toggle.height);
    } finally {
      await page.close();
    }
  });

  it('has no horizontal scroll at 320 px', async () => {
    const page = await openAt(320);
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    } finally {
      await page.close();
    }
  });

  describe('a release of two sprints labels each plan row with its tier', () => {
    const openTwo = async (width: number): Promise<Page> => {
      const page = await cat.open('every-delivery-section', { tab: 'agents', over: { fleet: twoSprintRelease() }, viewport: { width, height: 900 }, colorScheme: 'light' });
      await page.locator(`${RELEASE} [data-plan-row="bed-a"]`).first().waitFor({ timeout: 10_000 });
      return page;
    };

    it('shows `<slug> · Must` beside the plan name at 1280 px', async () => {
      const page = await openTwo(1280);
      try {
        const label = page.locator(`${RELEASE} [data-plan-row="bed-a"] [data-tier-label]`).first();
        expect(await label.isVisible()).toBe(true);
        expect(await label.textContent()).toBe('spring-planting · Must');
        expect(await page.locator(`${RELEASE} [data-plan-row="bed-b"] [data-tier-label]`).first().textContent()).toBe('autumn-beds · Should');
      } finally {
        await page.close();
      }
    });

    it('keeps every plan row inside its right edge at 375 px, with the plan name visible and the label hidden', async () => {
      const page = await openTwo(375);
      try {
        const rows = await page.locator(`${RELEASE} [data-plan-row]`).evaluateAll((lis) => lis.map((li) => {
          const right = li.getBoundingClientRect().right;
          const past = [...li.querySelectorAll('*')]
            .filter((n) => !n.classList.contains('sr-only') && n.getBoundingClientRect().width > 0)
            .filter((n) => n.getBoundingClientRect().right - right > 0.5)
            .map((n) => n.outerHTML.slice(0, 80));
          const name = li.querySelector('.delivery-release-plan [data-link-tuple]')!.getBoundingClientRect();
          return { plan: li.getAttribute('data-plan-row'), past, nameWidth: name.width, nameInside: name.right <= right + 0.5 };
        }));
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(row.past, row.plan ?? '').toEqual([]);
          expect(row.nameWidth, row.plan ?? '').toBeGreaterThan(0);
          expect(row.nameInside, row.plan ?? '').toBe(true);
        }
        expect(await page.locator(`${RELEASE} [data-plan-row="bed-a"] [data-tier-label]`).first().isVisible()).toBe(false);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      } finally {
        await page.close();
      }
    });
  });

  describe('a plan with twenty slices keeps its bar in its Slices cell', () => {
    for (const width of [1280, 375]) {
      it(`at ${width} px`, async () => {
        const page = await cat.open('a-plan-with-twenty-slices', { tab: 'agents', viewport: { width, height: 900 }, colorScheme: 'light' });
        try {
          const cell = page.locator(`${RELEASE} [data-plan-row="bed-long"] [data-plan-strip]`).first();
          await cell.waitFor({ timeout: 10_000 });
          expect(await cell.locator('[data-strip-text]').textContent()).toBe('6 / 20 delivered');
          const box = await cell.evaluate((strip) => {
            const right = strip.getBoundingClientRect().right;
            const past = [...strip.querySelectorAll('*')]
              .filter((n) => !n.classList.contains('sr-only') && n.getBoundingClientRect().width > 0)
              .map((n) => n.getBoundingClientRect().right - right)
              .filter((over) => over > 0.5);
            const bar = strip.querySelector('.delivery-strip')!.getBoundingClientRect();
            const caption = strip.querySelector('[data-strip-text]')!.getBoundingClientRect();
            return { past, barLeft: bar.left, captionLeft: caption.left, rowRight: strip.closest('[data-plan-row]')!.getBoundingClientRect().right, right };
          });
          expect(box.past).toEqual([]);
          expect(box.right).toBeLessThanOrEqual(box.rowRight + 0.5);
          expect(box.captionLeft).toBeCloseTo(box.barLeft, 0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        } finally {
          await page.close();
        }
      });
    }
  });
});
