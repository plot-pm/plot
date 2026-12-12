import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, scenario, type Catalogue, type Scenario } from '../catalogue/index.ts';
import { type FleetSprint } from '../../src/contract/schema.ts';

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

/** The reader who owns the tiered sprint, so the Delivery tab's sprint filter can select it. */
const TIER_READER = 'gardener';
const TIER_SPRINT = 'the-phone-sprint-has-tiers';

/**
 * The phone scenario with one Active sprint the reader owns: the Work items plan
 * `the-board-fits-a-phone-screen` is Must, the You plan `phone-review-plan` is Should.
 */
const tieredPhone = (): Partial<Scenario> => {
  const built = scenario('the-board-at-phone-width');
  const members = [
    { slug: 'the-board-fits-a-phone-screen', text: '', tier: 'must', checked: false, known: true },
    { slug: 'phone-review-plan', text: '', tier: 'should', checked: false, known: true },
  ];
  const sprint = {
    slug: TIER_SPRINT, title: 'The phone sprint has tiers', release: '', timebox: 'none', timeboxLabel: '', ownerHandle: TIER_READER,
    counts: { total: members.length, open: 0, wip: members.length, done: 0, withdrawn: 0 }, members,
  } as unknown as FleetSprint;
  return {
    board: { ...built.board, server: { ...built.board.server, hostUser: TIER_READER, people: { [TIER_READER]: TIER_READER } } },
    fleet: { ...built.fleet, sprints: [sprint] },
  };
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
    const page = await cat.open('the-board-at-phone-width', { tab: 'planning', viewport: NARROW });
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

  it('Delivery: at 375 and 320 px, no page scroll, no content past its card, and every work-grid status pill shows whole inside its cell, and a branch name stays on one line', async () => {
    for (const viewport of [PHONE, NARROW]) {
      const page = await cat.open('the-board-at-phone-width', { tab: 'delivery', viewport });
      try {
        await page.locator('.delivery-card').first().waitFor({ timeout: 10_000 });
        // The shapes the scenario adds for this case, so the edge walk has something to catch.
        await page.locator('[data-agent-sprint]').first().waitFor({ timeout: 10_000 });
        await page.locator('[data-item-links] a[href$="bug/main-repair-0a4fed7b6afc"]').first().waitFor({ timeout: 10_000 });
        const workPills = page.locator('[data-row-cell="status"] [data-status-pill]');
        const pillsPerCell = await page.locator('[data-row-cell="status"]').evaluateAll((cells) =>
          cells.map((cell) => cell.querySelectorAll('[data-status-pill]').length));
        expect(Math.max(...pillsPerCell)).toBeGreaterThanOrEqual(2);

        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${viewport.width} px`)
          .toBeLessThanOrEqual(0);
        // A card's `overflow-hidden` hides an element from the page scroll; the per-card walk does not.
        expect(await overflowingChildren(page, '.delivery-card'), `${viewport.width} px`).toEqual([]);

        // A fix that clips the pill instead of wrapping it fails here: every pill shows its whole words inside its cell.
        const pills = await workPills.evaluateAll((els) => els.map((el) => {
          const r = el.getBoundingClientRect();
          const cell = el.closest('[data-row-cell="status"]')!.getBoundingClientRect();
          return {
            word: el.getAttribute('data-status-pill') ?? '',
            text: (el.textContent ?? '').trim(),
            shown: r.width > 0 && el.scrollWidth <= el.clientWidth,
            inside: r.right <= cell.right + 0.5,
          };
        }));
        for (const p of pills) expect({ ...p, width: viewport.width }).toEqual({ word: p.word, text: p.word, shown: true, inside: true, width: viewport.width });

        // A Release plan row takes two lines: the name on the first, and phase, strip, owner and menu on the second.
        // `[data-plan-row]` also marks plan heads outside the Release table, so the walk reads the table only.
        const planRows = await page.locator('[data-plan-table] [data-plan-row]').evaluateAll((els) => els.map((el) => {
          const box = (sel: string) => {
            const found = el.querySelector(sel);
            if (found === null) return null;
            const r = found.getBoundingClientRect();
            return { top: r.top, width: r.width };
          };
          return {
            plan: el.getAttribute('data-plan-row') ?? '',
            name: box('.delivery-release-plan'),
            phase: box('[data-plan-phase-chip]'),
            strip: box('[data-plan-strip]'),
            owner: box('[data-plan-owner]'),
            menu: box('[data-row-cell="do"] button'),
            scroll: el.scrollWidth - el.clientWidth,
          };
        }));
        // An empty walk passes every check below, so the scenario's plan row must be there, with every part shown.
        // A fix that hides a part passes the shared-line check and fails here.
        const long = planRows.find((r) => r.plan === 'a-release-plan-row-takes-two-phone-lines');
        expect(long, `${viewport.width} px`).toBeDefined();
        for (const part of [long!.name, long!.phase, long!.strip, long!.owner, long!.menu]) expect(part?.width ?? 0, `${viewport.width} px`).toBeGreaterThan(0);
        // A plan with no phase or no owner renders no chip or no owner, so each row is checked over the parts it has.
        for (const r of planRows) {
          const at = `${r.plan} at ${viewport.width} px`;
          expect(r.scroll, at).toBeLessThanOrEqual(0);
          const line = [r.phase, r.strip, r.owner, r.menu].filter((part) => part !== null && part.width > 0);
          // A fix that puts everything on one overflowing line passes the shared-line check and fails here.
          for (const part of line) expect(r.name!.top, at).toBeLessThan(part!.top);
          for (const part of line) expect(Math.abs(part!.top - line[0]!.top), at).toBeLessThanOrEqual(4);
        }

        // A branch name truncates on one line, and its link's title keeps the whole name.
        // The union also selects a branch link in Work items or Fleet that lacks `data-tuple-link`, by its title.
        const branchLinks = await page.locator('a[data-tuple-link="branch"], a[title^="branch: "]').evaluateAll((els) => els.map((el) => {
          const head = el.querySelector('[aria-hidden] > .truncate');
          return {
            branch: el.getAttribute('data-branch') ?? '',
            tupleLink: el.getAttribute('data-tuple-link'),
            title: el.getAttribute('title'),
            text: (el.textContent ?? '').trim(),
            height: el.getBoundingClientRect().height,
            headCut: head !== null && head.scrollWidth > head.clientWidth,
            headEllipsis: head === null ? null : getComputedStyle(head).textOverflow,
          };
        }));
        // An empty walk passes every per-link check, so the scenario's five branch rows must each render a link.
        expect(branchLinks.length, `${viewport.width} px`).toBeGreaterThanOrEqual(5);
        for (const l of branchLinks) {
          const at = `${l.branch} at ${viewport.width} px`;
          expect(l.tupleLink, at).toBe('branch');
          // One line is about 24 px; a wrapped name measured 47 px.
          expect(l.height, at).toBeLessThanOrEqual(28);
          // Absent is not false: a branch link with no title fails here.
          expect(l.title, at).toBe(`branch: ${l.branch}`);
        }
        // A fix that hides the tail passes the height check and fails here: the visible text still ends in the 12-character tail.
        // `bug/main-repair-0a4fed7b6afc` renders as an elided segment; `bug/a-release-plan-row-takes-two-lines` has no segment, so it renders through `FoldedLabel` and measured 47 px before the fix.
        for (const name of ['bug/main-repair-0a4fed7b6afc', 'bug/a-release-plan-row-takes-two-lines']) {
          const link = branchLinks.find((l) => l.branch === name);
          expect(link, `${name} at ${viewport.width} px`).toBeDefined();
          expect(link!.text.endsWith(name.slice(-12)), `${link!.text} at ${viewport.width} px`).toBe(true);
        }
        // A fix that clips the whole label with no ellipsis passes both checks above and fails here.
        const folded = branchLinks.find((l) => l.branch === 'bug/a-release-plan-row-takes-two-lines')!;
        expect({ cut: folded.headCut, ellipsis: folded.headEllipsis, width: viewport.width })
          .toEqual({ cut: true, ellipsis: 'ellipsis', width: viewport.width });
        for (const l of branchLinks.filter((x) => x.headCut)) expect(l.headEllipsis, `${l.branch} at ${viewport.width} px`).toBe('ellipsis');
      } finally {
        await page.close();
      }
    }
  });

  it('Delivery with one sprint selected: a Work items row shows its tier label at 1280 px, and at 375 px the Must heading shows and no row content passes its card', async () => {
    for (const viewport of [{ width: 1280, height: 900 }, PHONE]) {
      const page = await cat.open('the-board-at-phone-width', { tab: 'delivery', viewport, over: tieredPhone() });
      try {
        await page.goto(`${cat.mock.baseURL}?tab=delivery&deliverySprint=${TIER_SPRINT}`);
        const heading = page.locator('h3[data-delivery-group="must"]');
        await heading.waitFor({ timeout: 10_000 });
        const at = `${viewport.width} px`;
        expect((await heading.textContent())?.trim(), at).toMatch(/^Must · \d+ of \d+ merged/);
        expect(await heading.isVisible(), at).toBe(true);
        const label = page.locator('[data-group="must"] [data-tier-label="Must"]').first();
        expect(await label.count(), at).toBe(1);
        if (viewport.width === 1280) {
          expect(await label.isVisible(), at).toBe(true);
        } else {
          expect(await overflowingChildren(page, '.delivery-card'), at).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), at).toBeLessThanOrEqual(0);
        }
      } finally {
        await page.close();
      }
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
