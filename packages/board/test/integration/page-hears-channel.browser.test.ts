import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';

/**
 * The page polls `/api/board` at a fixed cadence. Since 2026-12-18 it opens no
 * event stream: the channel client left with the domain group of
 * `public-plot-narrows-to-planning`.
 */
const POLL_MS = 30_000;
/** How far ahead of the page's own time `pauseAt` stops the clock. */
const PAUSE_STEP_MS = 10;

describe('the page polls the board', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  });
  afterAll(async () => {
    await cat?.close();
  });

  const openBoard = async (): Promise<{ page: Page; boardRequests: () => number }> => {
    const page = await cat.open('a-done-wave');
    await page.clock.install();
    let count = 0;
    page.on('request', (req) => {
      if (new URL(req.url()).pathname === '/api/board') count += 1;
    });
    // Reload so the fake clock is in place before the page's own scripts run.
    await page.reload();
    await page.waitForLoadState('networkidle');
    // Pause so only `runFor` moves page time: a running clock drifts the throttle window under load.
    // The clock belongs to the context, so a second page of the same context is paused as well.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + PAUSE_STEP_MS);
    return { page, boardRequests: () => count };
  };

  it('polls at the 30 s cadence when no event arrives', async () => {
    const { page, boardRequests } = await openBoard();
    try {
      const before = boardRequests();
      await page.clock.runFor(POLL_MS - 1_000);
      await expect.poll(boardRequests, { message: 'no poll before 30 s' }).toBe(before);
      await page.clock.runFor(1_500);
      await expect.poll(boardRequests, { message: 'poll at 30 s' }).toBe(before + 1);
    } finally {
      await page.close();
    }
  });
});
