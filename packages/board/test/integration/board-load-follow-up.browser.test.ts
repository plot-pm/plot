import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Page, Route } from 'playwright';
import { openCatalogue, board as buildBoard, fleet as buildFleet, story as buildStory, type Catalogue } from '../catalogue/index.ts';

/**
 * A BOARD LOAD DURING A REQUEST RUNS AFTER IT — the browser half. The gate's
 * answers are asserted in `packages/domain/test/board-load-gate.test.ts`; this
 * proves the shipped page runs a demand that arrives during a held board
 * request once after it, keeps one board request in flight, and makes one board
 * request when a hidden tab shows again.
 */
const ARCHIVED_TITLE = 'Archived story';

const boardFor = (archived: boolean) =>
  buildBoard({
    storyLanes: [
      { lane: 'Active' as const, stories: [buildStory({ slug: 'berry', title: 'Berry story' })] },
      ...(archived
        ? [{ lane: 'Archived' as const, stories: [buildStory({ slug: 'old', title: ARCHIVED_TITLE, archived: true })] }]
        : []),
    ],
    story: { available: true, reason: '' },
  });

interface BoardRequest {
  archived: boolean;
  startedAt: number;
}

/** The board route's record: every request it saw, the live count and its peak, and an optional hold. */
interface BoardWire {
  requests: BoardRequest[];
  inFlight: number;
  peak: number;
  closedAt?: number;
  /** Set to hold the next request that lacks `archived=1`; the held request calls `release` once set free. */
  holdNext: boolean;
  held?: BoardRequest;
  release?: () => void;
}

const wireRoutes = (wire: BoardWire): Record<string, (route: Route) => unknown> => ({
  '**/api/board*': async (route) => {
    const archived = new URL(route.request().url()).searchParams.get('archived') === '1';
    const request = { archived, startedAt: Date.now() };
    wire.requests.push(request);
    wire.inFlight += 1;
    wire.peak = Math.max(wire.peak, wire.inFlight);
    if (wire.holdNext && !archived) {
      wire.holdNext = false;
      wire.held = request;
      await new Promise<void>((resolve) => {
        wire.release = resolve;
      });
    }
    // Counted down before the answer is sent: no request can follow this one
    // before the page receives it, so a second request still overlaps only a
    // first that has not answered.
    wire.inFlight -= 1;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(boardFor(archived)) });
  },
  '**/api/events': (route) => route.abort(),
  '**/api/issues/closed': async (route) => {
    await route.fulfill({ contentType: 'application/json', body: '{"absence":null}' });
    wire.closedAt = Date.now();
  },
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a board load during a request runs after it', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  const open = async (wire: BoardWire, extra = ''): Promise<Page> => {
    const page = await cat.open('an-empty-estate', {
      over: { board: boardFor(false), fleet: buildFleet() },
      tab: 'discovery',
      route: wireRoutes(wire),
      viewport: { width: 1400, height: 1400 },
    });
    if (extra) await page.goto(`${page.url().split('?')[0]}?tab=discovery&${extra}`);
    return page;
  };
  const newWire = (): BoardWire => ({ requests: [], inFlight: 0, peak: 0, holdNext: false });
  const settle = async (wire: BoardWire) => {
    await expect.poll(() => wire.inFlight, { timeout: 10_000 }).toBe(0);
    await sleep(500);
    await expect.poll(() => wire.inFlight, { timeout: 10_000 }).toBe(0);
  };

  it('runs the Archived toggle once after a held request, with one request in flight', async () => {
    const wire = newWire();
    const page = await open(wire, 'archived=1');
    try {
      const card = page.getByText(ARCHIVED_TITLE);
      await card.waitFor({ timeout: 10_000 });
      await settle(wire);
      const archived = page.getByLabel('Show archived');

      // Request A: the toggle turned off, held by the route.
      wire.holdNext = true;
      await archived.uncheck();
      await expect.poll(() => wire.held !== undefined, { timeout: 5_000 }).toBe(true);
      const held = wire.held as BoardRequest;

      // The toggle turned on while A is held: its load arrives after the closed read.
      wire.closedAt = undefined;
      const toggledAt = Date.now();
      await archived.check();
      await expect.poll(() => wire.closedAt !== undefined, { timeout: 2_500 }).toBe(true);
      await sleep(200);
      expect(Date.now() - toggledAt).toBeLessThan(3_000);
      wire.release?.();

      const followUps = () => wire.requests.filter((r) => r.archived && r.startedAt >= toggledAt && r.startedAt >= held.startedAt);
      await expect.poll(() => followUps().length, { timeout: 5_000 }).toBeGreaterThanOrEqual(1);
      await settle(wire);
      expect(followUps()).toHaveLength(1);
      await card.waitFor({ timeout: 5_000 });
      expect(wire.peak).toBe(1);
    } finally {
      await page.close();
    }
  });

  it('makes one board request when a hidden tab shows again', async () => {
    const wire = newWire();
    const page = await open(wire);
    try {
      await page.getByText('Berry story').waitFor({ timeout: 10_000 });
      await settle(wire);
      const show = (state: 'hidden' | 'visible') =>
        page.evaluate((next) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next });
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => next === 'hidden' });
          document.dispatchEvent(new Event('visibilitychange'));
        }, state);
      await show('hidden');
      const shownAt = Date.now();
      await show('visible');

      const after = () => wire.requests.filter((r) => r.startedAt >= shownAt);
      await expect.poll(() => after().length, { timeout: 5_000 }).toBeGreaterThanOrEqual(1);
      await settle(wire);
      expect(after()).toHaveLength(1);
    } finally {
      await page.close();
    }
  });
});
