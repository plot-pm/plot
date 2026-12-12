import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, scenario, row, fleet as buildFleet, type Catalogue } from '../catalogue/index.ts';

/**
 * The Release group's "Approve release" button is SEEN. `releaseStatusLine` in the
 * domain decides it and the status line together and is unit-tested in
 * `release-group.test.ts`; this test proves the page shows the button in the release
 * slot above Work items, enabled for a ready release and disabled with the status
 * reason as a visible caption under the button and as its title for one whose review names another commit, that the header's You
 * group counts only the ready release as blocking, and that the slot sits in the
 * header's Release group, and that off `http://localhost:<port>` the button is disabled
 * with `passkeyOriginReason`'s reason as its title. It signs nothing.
 */
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

const releasePr = (reviewSha: string) => ({
  number: 300,
  url: 'https://host/pull/300',
  draft: false,
  state: 'green' as const,
  open: true,
  headSha: HEAD,
  checksSha: HEAD,
  ciChecks: 'green' as const,
  plotReview: 'success' as const,
  plotReviewSha: reviewSha,
  plotReviewJudged: 'success' as const,
  plotReviewCheckedSha: HEAD,
});

describe('the Release group approves the release', () => {
  let cat: Catalogue;
  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  const open = async (reviewSha: string, viewport?: { width: number; height: number }): Promise<Page> => {
    const seed = scenario('ten-rows-one-kind-each');
    const { agents: _a, summary: _s, rows, ...envelope } = seed.fleet;
    const release = row({
      kind: 'release', version: '2.7.0', plan: '', planFile: '', wave: '', group: 'waiting-on-you',
      branch: 'changeset-release/main', branchUrl: 'https://host/tree/changeset-release/main',
      ageMinutes: 12, pr: releasePr(reviewSha),
    });
    const page = await cat.open('ten-rows-one-kind-each', {
      tab: 'agents',
      ...(viewport ? { viewport } : {}),
      over: {
        fleet: buildFleet({ ...envelope, rows: [...rows, release] }),
        board: { ...seed.board, releaseHold: { hold: { holds: false, reason: 'no-record' }, holdable: 'holdable', pr: 300, head: HEAD, held: [] } },
      },
      route: {
        '**/api/passkey?origin=*': (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ registered: true, credentialId: 'cred', port: Number(new URL(route.request().url()).port) }) }),
      },
    });
    await page.locator('[data-release-slot-version="2.7.0"]').waitFor({ timeout: 10_000 });
    return page;
  };

  const slot = (page: Page) => page.locator('[data-release-slot-version="2.7.0"]');
  const status = (page: Page) => page.locator('[data-release-group] [data-release-status]');
  const caption = (page: Page) => page.locator('[data-release-group] [data-release-caption]');
  const title = (page: Page) => page.locator('[data-release-group] [data-release-group-title]');

  it('enables the slot\'s button on a ready release PR and disables it, with the reason as its caption and not in the status line, where the review names another head', async () => {
    let readyBlocks = 0;
    const ready = await open(HEAD);
    try {
      const button = slot(ready).getByRole('button', { name: 'Approve release' });
      await expect.poll(() => button.count(), { timeout: 10_000 }).toBe(1);
      await expect.poll(() => button.isEnabled(), { timeout: 10_000 }).toBe(true);
      expect(await status(ready).textContent()).toMatch(/^Release PR #\d+ ready$/);
      expect(await ready.locator('[data-testid="passkey-panel"]').count()).toBe(0);
      expect(await ready.locator('[data-header-release-wait]').count()).toBe(0);
      readyBlocks = Number(await ready.locator('[data-header-number="blocks-delivery"]').getAttribute('data-count'));
    } finally {
      await ready.close();
    }
    const stale = await open(OTHER);
    try {
      const button = slot(stale).getByRole('button', { name: 'Approve release' });
      await expect.poll(() => button.count(), { timeout: 10_000 }).toBe(1);
      expect(await button.isEnabled()).toBe(false);
      expect(await status(stale).count()).toBe(0);
      expect(await caption(stale).textContent()).toMatch(/older head/);
      expect(await button.getAttribute('title')).toBe(await caption(stale).textContent());
      const waiting = stale.locator('[data-header-release-wait]', { hasText: 'Approve release 2.7.0' });
      await expect.poll(() => waiting.count(), { timeout: 10_000 }).toBe(1);
      expect(await waiting.textContent()).toMatch(/older head/);
      const staleBlocks = Number(await stale.locator('[data-header-number="blocks-delivery"]').getAttribute('data-count'));
      expect(staleBlocks).toBe(readyBlocks - 1);
    } finally {
      await stale.close();
    }
  });

  it('disables Approve release off http://localhost:<port> with the origin reason as its title', async () => {
    const page = await open(HEAD);
    try {
      const port = new URL(page.url()).port;
      await page.goto(page.url().replace('//localhost:', '//127.0.0.1:'));
      const button = slot(page).getByRole('button', { name: 'Approve release' });
      await expect.poll(() => button.count(), { timeout: 10_000 }).toBe(1);
      await expect.poll(() => button.getAttribute('title'), { timeout: 10_000 }).toContain(`ssh -L ${port}:localhost:${port}`);
      expect(await button.isEnabled()).toBe(false);
      expect(await button.getAttribute('title')).toContain(`http://localhost:${port}`);
    } finally {
      await page.close();
    }
  });

  it('places the release slot in the header\'s Release group above Work items and shows no release row', async () => {
    const page = await open(HEAD);
    try {
      const top = (await slot(page).boundingBox())!.y;
      const work = (await page.locator('[data-delivery-section="work-items"]').boundingBox())!.y;
      expect(top).toBeLessThan(work);
      expect(await page.locator('[data-agent-row][data-branch="changeset-release/main"], [data-agent-row] [data-branch="changeset-release/main"]').count()).toBe(0);
      expect(await page.locator('[data-tab-header] [data-header-group="release"] [data-release-group] [data-release-slot-version="2.7.0"]').count()).toBe(1);
    } finally {
      await page.close();
    }
  });

  it('draws the disabled button with a dashed border, and the enabled one with a solid border', async () => {
    const style = async (reviewSha: string) => {
      const page = await open(reviewSha);
      try {
        const button = slot(page).getByRole('button', { name: 'Approve release' });
        await expect.poll(() => button.count(), { timeout: 10_000 }).toBe(1);
        await expect.poll(() => button.isEnabled(), { timeout: 10_000 }).toBe(reviewSha === HEAD);
        return await button.evaluate((el) => getComputedStyle(el).borderTopStyle);
      } finally {
        await page.close();
      }
    };
    expect(await style(HEAD)).toBe('solid');
    expect(await style(OTHER)).toBe('dashed');
  });

  it('keeps the slot under the title whatever the length of the reason', async () => {
    const box = async (reviewSha: string) => {
      const page = await open(reviewSha);
      try {
        const button = slot(page).getByRole('button', { name: 'Approve release' });
        await expect.poll(() => button.isEnabled(), { timeout: 10_000 }).toBe(reviewSha === HEAD);
        const head = (await title(page).boundingBox())!;
        const at = (await slot(page).boundingBox())!;
        const reason = (await caption(page).count()) === 0 ? '' : (await caption(page).textContent())!;
        return { reason, left: at.x - head.x, below: at.y - (head.y + head.height) };
      } finally {
        await page.close();
      }
    };
    const short = await box(HEAD);
    const long = await box(OTHER);
    expect(long.reason.length).toBeGreaterThan(short.reason.length);
    expect(short.below).toBeGreaterThanOrEqual(0);
    expect(long.left).toBeCloseTo(short.left, 0);
    expect(long.below).toBeCloseTo(short.below, 0);
  });

  it('shows the version whole and the reason in at most two lines at 1280 px', async () => {
    const page = await open(OTHER, { width: 1280, height: 900 });
    try {
      const reason = page.locator('[data-release-group]').getByText(/older head/);
      await expect.poll(() => reason.count(), { timeout: 10_000 }).toBe(1);
      const clipped = await title(page).evaluate((el) => [el, ...el.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth).length);
      expect(clipped).toBe(0);
      const { height, lineHeight } = await reason.evaluate((el) => ({ height: el.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(el).lineHeight) }));
      expect(height).toBeLessThan(lineHeight * 2.5);
    } finally {
      await page.close();
    }
  });

  it('scrolls the page no wider than 320 px', async () => {
    const page = await open(OTHER, { width: 320, height: 900 });
    try {
      await slot(page).getByRole('button', { name: 'Approve release' }).waitFor({ timeout: 10_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    } finally {
      await page.close();
    }
  });
});
