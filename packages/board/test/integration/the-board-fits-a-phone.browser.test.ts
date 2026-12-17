import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page, type Route } from 'playwright';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

// The board at phone width, one `it` per surface, all against the scenario
// `the-board-at-phone-width`. The plan `the-board-fits-a-phone-screen` names the
// cases; later slices add theirs to this file and their shapes to the scenario.
const PHONE = { width: 375, height: 900 };
const NARROW = { width: 320, height: 900 };

/** Elements inside each `container` whose right edge passes the container's, as `selector › tag.class` lines. */
const overflowingChildren = (page: Page, container: string): Promise<string[]> =>
  page.evaluate((sel) => {
    const out: string[] = [];
    for (const box of Array.from(document.querySelectorAll(sel))) {
      const right = box.getBoundingClientRect().right;
      for (const el of Array.from(box.querySelectorAll('*'))) {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) continue;
        if (r.right > right + 0.5) out.push(`${sel} › ${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} right=${r.right} > ${right}`);
      }
    }
    return out;
  }, container);

/** One listed extension, so the header holds the most tabs it can show: Discovery, Planning and the extension's tab. */
const ONE_EXTENSION = {
  '**/api/extensions': (route: Route) =>
    route.fulfill({ json: { extensions: [{ id: 'delivery', label: 'Delivery', client: true }] } }),
  // The board ships no Delivery renderer, so the listed tab shows only with its own client.
  '**/api/ext/delivery/client.js': (route: Route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export const mount = (el) => { el.textContent = "outside delivery"; };\n' }),
};

describe('the board fits a phone screen (real browser renders the shipped artifact)', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  it('Header: every view tab stays inside the viewport at 320 px with a 20 px root font, and a click selects it', async () => {
    const page = await cat.open('the-board-at-phone-width', { tab: 'planning', viewport: NARROW, route: ONE_EXTENSION });
    try {
      const tabs = page.locator('nav[aria-label="Views"] button');
      await tabs.first().waitFor({ timeout: 10_000 });
      await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; });

      const count = await tabs.count();
      expect(count).toBe(3);
      const rights = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
      // The measured failure is the LAST tab past the edge, so every tab is read.
      for (const right of rights) expect(right).toBeLessThanOrEqual(NARROW.width);
      expect(rights[count - 1]).toBeLessThanOrEqual(NARROW.width);

      // A clipped nav passes the edge check and fails here: a tab out of reach takes no click.
      for (let i = 0; i < count; i++) {
        await tabs.nth(i).click({ timeout: 5_000 });
        await expect.poll(() => tabs.nth(i).getAttribute('aria-current')).toBe('page');
      }
    } finally {
      await page.close();
    }
  });

  it('Planning: with Story lanes off, no page scroll, no card content past its card, and a clamped title carries its full text', async () => {
    const page = await cat.open('the-board-at-phone-width', { tab: 'planning', viewport: PHONE });
    try {
      await page.locator('article[data-card]').first().waitFor({ timeout: 10_000 });
      expect(new URL(page.url()).searchParams.get('lanes')).not.toBe('1');
      expect(await page.locator('article[data-card]').count()).toBe(2);

      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
        .toBeLessThanOrEqual(0);
      expect(await overflowingChildren(page, 'article[data-card]')).toEqual([]);

      const titles = await page.locator('article[data-card] [data-card-title]').evaluateAll((els) =>
        els.map((el) => {
          const clamp = el.closest('.line-clamp-2');
          return {
            text: (el.textContent ?? '').trim(),
            title: el.getAttribute('title') ?? '',
            cut: clamp !== null && clamp.scrollHeight > clamp.clientHeight + 1,
          };
        }));
      expect(titles.length).toBe(2);
      for (const t of titles.filter((x) => x.cut)) expect(t.title).toBe(t.text);
    } finally {
      await page.close();
    }
  });

  it('Discovery: the story lanes stack at 375 px, with no page scroll, no card content past its card, and a clamped title carrying its full text', async () => {
    const page = await cat.open('the-board-at-phone-width', { tab: 'discovery', viewport: PHONE });
    try {
      // An empty walk passes every check below, so the scenario's shapes must be there first.
      await expect.poll(() => page.locator('[data-story-lane]').count(), { timeout: 10_000 }).toBe(3);
      await page.locator('#story-the-board-fits-a-phone-screen [data-alert="status-behind"]').waitFor({ timeout: 10_000 });
      await page.locator('[data-discovery-group="tickets"]').waitFor({ timeout: 10_000 });

      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
        .toBeLessThanOrEqual(0);
      // A card's `overflow-hidden` hides the pill, count and bar from the page scroll; the per-card walk does not.
      expect(await overflowingChildren(page, 'article[data-card]')).toEqual([]);

      // A fix that shrinks the content into three 104 px columns passes the checks above and fails here.
      const lanes = await page.locator('[data-story-lane]').evaluateAll((els) =>
        els.map((el) => ({ lane: el.getAttribute('data-story-lane'), width: el.getBoundingClientRect().width })));
      for (const l of lanes) expect(l.width, l.lane ?? '').toBeGreaterThanOrEqual(300);

      const titles = await page.locator('article[data-card] [data-card-title]').evaluateAll((els) =>
        els.map((el) => {
          const clamp = el.closest('.line-clamp-2');
          return {
            text: (el.textContent ?? '').trim(),
            title: el.getAttribute('title') ?? '',
            cut: clamp !== null && clamp.scrollHeight > clamp.clientHeight + 1,
          };
        }));
      expect(titles.length).toBeGreaterThanOrEqual(4);
      // A ticket's `title` leads with its number (`4012: …`), so the full text is its tail.
      for (const t of titles.filter((x) => x.cut)) expect(t.title.endsWith(t.text), `${t.title} carries ${t.text}`).toBe(true);
    } finally {
      await page.close();
    }
  });
});
