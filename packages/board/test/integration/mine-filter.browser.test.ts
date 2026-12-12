import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { MINE_STRICT_MINE_OFF } from '@plot-pm/domain';
import { openCatalogue, board as buildBoard, card, column, expandAgentFolds, story, type Catalogue } from '../catalogue/index.ts';
import { type AgentRow, type Fleet, type FleetSprint, type Slice } from '../../src/contract/schema.ts';

/**
 * THE BOARD FILTERS TO MY WORK — the checkbox, measured in a browser.
 *
 * Both arms, because **a filter that hides nothing looks identical to one that
 * works** on a single-contributor estate — #967's own finding, and the reason
 * the fixture below has MIXED ownership rather than a plausible one. An
 * implementation that ticked the box and did nothing would pass every assertion
 * about the control existing, so each is asserted from both sides: what the
 * filter removed, and that unticking brings back every row it removed.
 *
 * The identity is stated on the BOARD payload, where the server carries it. A
 * fixture that left it empty would be testing the unconfigured case while
 * looking like it tested the filter.
 */
const ME = 'gardener';
const THEM = 'neighbour';

const row = (over: Partial<AgentRow> = {}): AgentRow => ({
  repo: 'garden', branch: 'feature/x', plan: 'a-plan', planFile: '2026-08-16-a-plan.md',
  wave: 'w', state: 'wip', phase: 'Development', planState: 'approved', group: 'waiting-on-you', ageMinutes: 10,
  waitingOn: 'you', note: 'PR green', pr: null, branchUrl: '', waitingDays: null,
  localDirty: false, localLocked: false, stuck: null, deferredReason: '',
  ...over,
} as unknown as AgentRow);

/** A row with a PR somebody authored — the only reading that names an owner. */
const authored = (branch: string, author: string, number: number): AgentRow =>
  row({
    branch,
    pr: { number, url: `https://github.com/tiny/garden/pull/${number}`, draft: false, state: 'green', author },
  } as Partial<AgentRow>);

/**
 * FOUR ROWS, THREE KINDS OF OWNERSHIP. The mix is the fixture's whole point:
 *
 *   `feature/mine`        my PR — kept by both arms
 *   `feature/theirs`      somebody else's PR — the ONLY row the filter hides
 *   `feature/nobodys`     no PR at all, so no owner — kept, and the row a
 *                         filter written as "keep what matches me" would drop
 *   `feature/unsigned`    a PR whose author the host never answered (`''`) —
 *                         kept, because a missing reading is not a claim
 */
const MINE = 'feature/mine';
const THEIRS = 'feature/theirs';
const NOBODYS = 'feature/nobodys';
const UNSIGNED = 'feature/unsigned';

function fleet(): Fleet {
  const rows: AgentRow[] = [
    authored(MINE, ME, 11),
    authored(THEIRS, THEM, 12),
    row({ branch: NOBODYS, pr: null }),
    authored(UNSIGNED, '', 14),
  ];
  return {
    generatedAt: new Date().toISOString(),
    ageSeconds: 1, ready: true, error: null, rows,
    issues: [], issueAnswer: 'answered', issueError: null,
    summary: { plans: 1, waves: 1, branches: rows.length, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    stuck: { stuck: 0, artifact: 0, conflict: 0, unpushed: 0, ci: 0 },
    prAgeSeconds: 1, prNextInSeconds: 59, scanNextInSeconds: 4, prError: null,
  } as unknown as Fleet;
}

describe('the board filters to my work', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  /**
   * @param hostUser - who the board says is reading. Empty is the honest
   *   "not configured" answer and is a case of its own below.
   */
  async function open(hostUser = ME): Promise<Page> {
    const page = await cat.open('an-empty-estate', {
      tab: 'agents',
      over: {
        fleet: fleet(),
        // THE IDENTITY IS PART OF THE STATE, the rule the catalogue states for
        // capabilities. A board that names nobody cannot filter, so a fixture
        // that omitted this would measure the unconfigured case by accident.
        board: buildBoard({
          server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser },
        }),
      },
    });
    await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 15_000 });
    await reveal(page);
    return page;
  }

  /**
   * Open every folded section and group, and every fold inside them.
   *
   * The FOLD is not this test's subject, and the fixture's four rows form one
   * slice, which sits in a group that starts open — but `COLLAPSED_BY_DEFAULT`
   * is a preference that has moved before, and a filter test that silently
   * measured a folded group would report the filter hiding rows the fold had
   * taken. Every toggle is opened, not one by key, because the placement rule
   * and not this fixture decides which group holds the slice.
   */
  const reveal = async (page: Page): Promise<void> => {
    const toggles = page.locator('[data-group-toggle]');
    for (let i = 0; i < (await toggles.count()); i += 1) {
      const toggle = toggles.nth(i);
      if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    }
    await expandAgentFolds(page);
  };

  /** Which branches are on screen, by the attribute every row carries. */
  const branches = async (page: Page): Promise<string[]> =>
    page.locator('[data-branch]').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-branch') ?? '').filter(Boolean));

  // THE CHIP IS A BUTTON, not a checkbox — `data-chip="Mine"` (the identity is
  // empty) or `data-chip="Mine (<identity>)"` once known, with `data-chip-on`
  // for its state. `.click()` replaces `.check()`/`.uncheck()`, which toggle a
  // control that no longer exists.
  const chip = (page: Page) => page.locator('[data-chip^="Mine"]');
  const chipOn = async (page: Page): Promise<boolean> => (await chip(page).getAttribute('data-chip-on')) === '1';

  it('starts OFF, showing every row', async () => {
    const page = await open();
    try {
      // A FIRST VISIT SHOWS EVERYTHING. Hiding rows from a reader who never
      // asked is a board that lies by omission — and the asymmetry with the
      // section fold, which DOES default to hiding, is deliberate.
      await expect.poll(() => chipOn(page)).toBe(false);
      const shown = await branches(page);
      for (const b of [MINE, THEIRS, NOBODYS, UNSIGNED]) expect(shown).toContain(b);
    } finally {
      await page.close();
    }
  });

  it('hides the rows ownership answered theirs for, and only those', async () => {
    const page = await open();
    try {
      const before = await branches(page);
      expect(before).toContain(THEIRS);

      await chip(page).click();
      await expect.poll(async () => (await branches(page)).includes(THEIRS)).toBe(false);

      const after = await branches(page);
      // THE ONE ROW SOMEBODY ELSE OWNS IS GONE.
      expect(after).not.toContain(THEIRS);
      // AND THE OTHER THREE ARE NOT. A row with no owner and a row whose author
      // the host never answered both stay: the lenient `ownership(...) !==
      // 'theirs'` test answers false only for a row that is somebody else's,
      // never for one it cannot place. An implementation keeping "only what
      // matches me" passes the assertion above and fails here.
      expect(after).toContain(MINE);
      expect(after).toContain(NOBODYS);
      expect(after).toContain(UNSIGNED);
    } finally {
      await page.close();
    }
  });

  // THE HIDE/SHOW-UNKNOWN CONTROL — `mine-hides-rows-with-no-known`, the plan's
  // "one browser test proves the chip row renders them". The fixture holds one
  // row somebody else owns and two with no known owner (NOBODYS, UNSIGNED), so
  // a control gated or labelled on the `theirs` count (#2853) reads 1, not 2.
  const strictToggle = (page: Page) => page.locator('[data-mine-strict-toggle]');
  const text = async (page: Page): Promise<string> => ((await strictToggle(page).textContent()) ?? '').trim();

  it('renders the hide/show-unknown control from the unknown count, and it hides and restores those rows', async () => {
    const page = await open();
    try {
      // OFF, A DISABLED CONTROL: the mode is `all`, and the control says why.
      await expect.poll(() => chipOn(page)).toBe(false);
      await expect.poll(() => text(page)).toBe('hide 2 unknown');
      expect(await strictToggle(page).isDisabled()).toBe(true);
      expect(await strictToggle(page).getAttribute('title')).toBe(MINE_STRICT_MINE_OFF);

      // A PRESS ON THE DISABLED CONTROL WRITES NOTHING: had it toggled the
      // stored choice, turning «Mine» on below would read `show 2 unknown`.
      await strictToggle(page).dispatchEvent('click');
      expect(await strictToggle(page).getAttribute('data-mine-strict-on')).toBe('0');

      await chip(page).click();
      await expect.poll(() => text(page)).toBe('hide 2 unknown');
      expect(await strictToggle(page).isDisabled()).toBe(false);
      expect(await strictToggle(page).getAttribute('title')).toBeNull();
      await expect.poll(async () => ((await chip(page).textContent()) ?? '').includes('1 hidden')).toBe(true);

      await strictToggle(page).click();
      await expect.poll(async () => (await branches(page)).includes(NOBODYS)).toBe(false);
      const strict = await branches(page);
      expect(strict).toContain(MINE);
      expect(strict).not.toContain(THEIRS);
      expect(strict).not.toContain(UNSIGNED);
      await expect.poll(() => text(page)).toBe('show 2 unknown');
      // `N hidden` names every row the filter hides: one theirs plus two unknown.
      await expect.poll(async () => ((await chip(page).textContent()) ?? '').includes('3 hidden')).toBe(true);

      await strictToggle(page).click();
      await expect.poll(() => text(page)).toBe('hide 2 unknown');
      const lenient = await branches(page);
      expect(lenient).toContain(NOBODYS);
      expect(lenient).toContain(UNSIGNED);
    } finally {
      await page.close();
    }
  });

  it('restores EVERY row when unticked — including the rows that were nobody\'s', async () => {
    const page = await open();
    try {
      const before = (await branches(page)).sort();
      await chip(page).click();
      await expect.poll(async () => (await branches(page)).includes(THEIRS)).toBe(false);

      await chip(page).click();
      await expect.poll(async () => (await branches(page)).includes(THEIRS)).toBe(true);
      // THE FULL SET, compared against what was on screen before the filter ran
      // rather than against a list written here: a test naming its own expected
      // rows would pass while the filter quietly dropped a row the fixture gained.
      expect((await branches(page)).sort()).toEqual(before);
    } finally {
      await page.close();
    }
  });

  it('remembers the choice across a reload, and keeps it out of the URL', async () => {
    const page = await open();
    try {
      const url = page.url();
      await chip(page).click();
      await expect.poll(async () => (await branches(page)).includes(THEIRS)).toBe(false);

      // NOT IN THE QUERY STRING. A link that silently hid rows belonging to
      // whoever opened it is worse than a link that remembers nothing.
      expect(page.url()).toBe(url);

      await page.reload();
      await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 15_000 });
      await reveal(page);
      await expect.poll(() => chipOn(page)).toBe(true);
      // AND IT IS STILL FILTERING after the reload — a checkbox that came back
      // ticked over an unfiltered list would be the state restored and the
      // filter not applied.
      expect(await branches(page)).not.toContain(THEIRS);
    } finally {
      await page.close();
    }
  });

  it('renders the default view when localStorage cannot be read', async () => {
    const page = await cat.open('an-empty-estate', {
      tab: 'agents',
      over: {
        fleet: fleet(),
        board: buildBoard({
          server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME },
        }),
      },
    });
    try {
      // `localStorage` THROWS ON ACCESS in a blocked-cookie context, which is
      // not the same as returning null. A board that rendered nothing because it
      // could not remember a checkbox is the worse answer, so the failure path
      // yields the default — off, showing everything.
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() { throw new Error('access denied'); },
        });
      });
      await page.reload();
      await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 15_000 });
      await reveal(page);

      await expect.poll(() => chipOn(page)).toBe(false);
      const shown = await branches(page);
      for (const b of [MINE, THEIRS, NOBODYS, UNSIGNED]) expect(shown).toContain(b);
    } finally {
      await page.close();
    }
  });

  it('does not claim "not configured" while the board has not answered yet', async () => {
    // `/api/fleet` answers immediately (it is what mounts `AgentList` on the
    // Delivery tab); `/api/board` is held open so this reaches the render with
    // `server` still `undefined` — the gap `mineBoardAnswered` exists to name.
    // The board's own identity IS real (`ME`), so if the hint shows at all here
    // it is lying about having checked.
    let releaseBoard: (() => void) | null = null;
    const held = new Promise<void>((resolve) => { releaseBoard = resolve; });

    const page = await cat.open('an-empty-estate', {
      tab: 'delivery',
      over: { fleet: fleet() },
      route: {
        '**/api/board': async (route) => {
          await held;
          await route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify(buildBoard({
              server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME },
            })),
          });
        },
      },
    });
    try {
      await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 15_000 });
      await reveal(page);

      // THE CHIP EXISTS, before the board has answered — `AgentList` is
      // gated on `fleet` alone, never on `board`. The identity is unknown
      // (disabled), but the `title` attribute must be absent until the board
      // has actually said so — `mineBoardAnswered` gates ONLY the tooltip.
      await chip(page).waitFor({ timeout: 15_000 });
      expect(await chip(page).getAttribute('disabled')).not.toBeNull();
      expect(await chip(page).getAttribute('title')).toBeNull();

      releaseBoard?.();
      // ONCE THE BOARD ANSWERS with a real identity, the chip reflects it and
      // is no longer disabled.
      await expect.poll(() => chip(page).getAttribute('disabled')).toBeNull();
    } finally {
      await page.close();
    }
  });

  it('hides nothing when the board names no reader', async () => {
    const page = await open('');
    try {
      // THE WHOLE-BOARD FAILURE, asserted. `''` is the honest "not configured"
      // value — an unreadable `hosts.yml`, every Bitbucket repository — and a
      // filter treating it as matching nothing would empty the view for those
      // readers entirely. The chip is disabled, so a click is a no-op rather
      // than a toggle.
      const shown = await branches(page);
      for (const b of [MINE, THEIRS, NOBODYS, UNSIGNED]) expect(shown).toContain(b);
      // AND IT SAYS WHY it can do nothing, rather than silently doing
      // nothing — which reads as a broken filter.
      expect(await chip(page).getAttribute('disabled')).not.toBeNull();
      expect(await chip(page).getAttribute('title')).toBe('No identity configured — set hostUser.');
    } finally {
      await page.close();
    }
  });
});

/**
 * DISCOVERY'S LANES SAY WHY THEY ARE EMPTY — "Only my work" against the
 * topic filter's own empty-lane message, which `discovery-lanes-by-topic`
 * already covers for `hiddenByTopic`. This covers the sibling reason,
 * `hiddenByOwner`, which had no browser coverage at all.
 */
describe('discovery says Only my work hides a lane it emptied', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const text = (page: Page) => page.locator('body').innerText();

  it('says Only my work hides every ticket and story in a lane it emptied', async () => {
    const page = await cat.open('an-empty-estate', {
      tab: 'discovery',
      over: {
        fleet: fleet(),
        board: buildBoard({
          server: {
            restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME,
            people: { [ME]: ME, [THEM]: THEM },
          },
          storyLanes: [
            { lane: 'Draft', stories: [story({ slug: 'theirs', title: 'Their story', author: THEM })] },
            { lane: 'Active', stories: [] },
            { lane: 'Done', stories: [] },
            { lane: 'Archived', stories: [] },
          ],
          tickets: {
            open: [{
              id: '1', title: 'Their ticket', url: '', createdAt: null, body: null,
              status: 'Open', statusCategory: 'To Do', closedAt: null, type: null, owner: THEM,
              assignees: [THEM], source: { service: 'github', match: 'host-login' },
            }],
            'in-progress': [],
            done: [],
            moreCount: 0,
          },
        }),
      },
    });
    try {
      await page.getByText('Their story').waitFor({ timeout: 15_000 });
      expect(await text(page)).not.toContain('Only my work hides');

      await page.locator('[data-mine-toggle]').check();
      await expect.poll(() => page.getByText('Their story').count()).toBe(0);
      const shown = await text(page);
      expect(shown).toContain('Only my work hides every ticket in this lane.');
      expect(shown).toContain('Only my work hides every story in this lane.');
      // STILL THE ORDINARY MESSAGE for a lane that was empty before the filter ran.
      expect(shown).toContain('No tickets in this lane.');
    } finally {
      await page.close();
    }
  });
});

/**
 * THE PLANS TAB FILTERS BY ASSIGNEE — `a-row-is-owned-by-more-than-its-pr`.
 *
 * The directory is stated on the board payload, as the server sends it from the
 * `People` key. Three cards carry the reader's two spellings and a declared
 * colleague; two more carry nobody and an undeclared spelling, and both stay.
 */
describe('the plans tab filters to my work', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const SLUGS = ['by-login', 'by-name', 'by-colleague', 'by-nobody', 'by-stranger'];

  const kanban = () => buildBoard({
    server: {
      restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME,
      people: { [ME]: ME, 'gardener g.': ME, [THEM]: THEM },
    },
    columns: [
      column({
        phase: 'Development',
        cards: [
          card({ slug: 'by-login', title: 'By login', assignee: ME }),
          card({ slug: 'by-name', title: 'By name', assignee: 'Gardener G.' }),
          card({ slug: 'by-colleague', title: 'By colleague', assignee: THEM }),
          card({ slug: 'by-nobody', title: 'By nobody', assignee: '' }),
          card({ slug: 'by-stranger', title: 'By stranger', assignee: 'Someone New' }),
        ],
      }),
    ],
  });

  const shownCards = async (page: Page): Promise<string[]> =>
    page.locator('[id^="plan-"]').evaluateAll((els) => els.map((e) => e.id.replace(/^plan-/, '')));

  it('hides only the card declared for somebody else, and restores it when unticked', async () => {
    const page = await cat.open('an-empty-estate', { tab: 'board', over: { fleet: fleet(), board: kanban() } });
    try {
      await expect.poll(async () => (await shownCards(page)).length).toBe(SLUGS.length);
      const toggle = page.locator('[data-mine-toggle]');
      await expect.poll(() => toggle.isChecked()).toBe(false);

      await toggle.check();
      await expect.poll(async () => (await shownCards(page)).includes('by-colleague')).toBe(false);
      // THE READER'S SECOND SPELLING STAYS, and so do the two cards the rule
      // cannot place. An exact-match rule would drop `by-name` here.
      expect((await shownCards(page)).sort()).toEqual(SLUGS.filter((s) => s !== 'by-colleague').sort());

      await toggle.uncheck();
      await expect.poll(async () => (await shownCards(page)).sort()).toEqual([...SLUGS].sort());
    } finally {
      await page.close();
    }
  });

  it('renders the hide/show-unknown control beside Only my work, named by the unknown count', async () => {
    const page = await cat.open('an-empty-estate', { tab: 'board', over: { fleet: fleet(), board: kanban() } });
    try {
      await expect.poll(async () => (await shownCards(page)).length).toBe(SLUGS.length);
      const strictToggle = page.locator('[data-mine-strict-toggle]');
      // «Mine» is off: the control shows, disabled, with its reason as the title.
      await expect.poll(() => strictToggle.isDisabled()).toBe(true);
      expect(await strictToggle.getAttribute('title')).toBe(MINE_STRICT_MINE_OFF);
      // The disabled control names the real count, the same one it reads once «Mine» is on.
      expect(((await strictToggle.textContent()) ?? '').trim()).toBe('hide 2 unknown');

      await page.locator('[data-mine-toggle]').check();
      // `by-nobody` and `by-stranger` have no known owner; `by-colleague` is somebody else's.
      await expect.poll(async () => ((await strictToggle.textContent()) ?? '').trim()).toBe('hide 2 unknown');

      await strictToggle.click();
      await expect.poll(async () => (await shownCards(page)).sort()).toEqual(['by-login', 'by-name']);
      await expect.poll(async () => ((await strictToggle.textContent()) ?? '').trim()).toBe('show 2 unknown');

      await strictToggle.click();
      await expect.poll(async () => (await shownCards(page)).length).toBe(SLUGS.length - 1);
    } finally {
      await page.close();
    }
  });

  // #2853's HIGH: with no card somebody else's, a control gated on the `theirs`
  // count never appeared, however many cards had no known owner.
  it('renders the control where no card is somebody else\'s', async () => {
    const unknownOnly = buildBoard({
      server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME },
      columns: [
        column({
          phase: 'Development',
          cards: [
            card({ slug: 'by-login', title: 'By login', assignee: ME }),
            card({ slug: 'by-nobody', title: 'By nobody', assignee: '' }),
          ],
        }),
      ],
    });
    const page = await cat.open('an-empty-estate', { tab: 'board', over: { fleet: fleet(), board: unknownOnly } });
    try {
      await expect.poll(async () => (await shownCards(page)).length).toBe(2);
      await page.locator('[data-mine-toggle]').check();
      const strictToggle = page.locator('[data-mine-strict-toggle]');
      await expect.poll(async () => ((await strictToggle.textContent()) ?? '').trim()).toBe('hide 1 unknown');
      await strictToggle.click();
      await expect.poll(async () => shownCards(page)).toEqual(['by-login']);
    } finally {
      await page.close();
    }
  });

  it('shares one preference with the agents tab', async () => {
    const page = await cat.open('an-empty-estate', { tab: 'board', over: { fleet: fleet(), board: kanban() } });
    try {
      await page.locator('[data-mine-toggle]').check();
      await page.getByRole('button', { name: 'Delivery' }).click();
      await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 15_000 });
      // THE AGENTS TAB READS THE SAME PREFERENCE through its own control — the
      // `Mine` chip, not a checkbox — so this crosses from `App.tsx`'s toggle to
      // `DeliveryFilters`'s button without asserting either one's markup is the
      // other's.
      const chip = page.locator('[data-chip^="Mine"]');
      await expect.poll(async () => (await chip.getAttribute('data-chip-on')) === '1').toBe(true);

      await chip.click();
      await page.getByRole('button', { name: 'Planning' }).click();
      await expect.poll(() => page.locator('[data-mine-toggle]').isChecked()).toBe(false);
      await expect.poll(async () => (await shownCards(page)).length).toBe(SLUGS.length);
    } finally {
      await page.close();
    }
  });
});

/**
 * THE TICKET BLOCK SAYS WHAT IT HIDES — `the-delivery-tab-filters-by-sprint-and-owner`.
 *
 * The tickets render in the Tickets section, outside the placement rule. The server decides which tickets the block shows (`waiting`), and the page
 * renders the domain's sentences for it. The fixture is the plan's own: 127
 * unplanned tickets, none assigned to the reader but one that is older than
 * the 50 newest, so `issues` holds 50 unassigned rows and `waiting.tickets`
 * holds the one that is mine.
 */
describe('the ticket block says what it hides', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const ticket = (number: number, title: string, assignees: string[] = []) => ({
    kind: 'ticket' as const, number: String(number), title, url: '', ageMinutes: number,
    status: 'open', statusCategory: 'To Do', assignees,
  });

  const OLD_MINE = ticket(127, 'Old ticket assigned to me', [ME]);
  const newest = Array.from({ length: 50 }, (_, i) => ticket(i + 1, `Unassigned ticket ${i + 1}`));
  const source = { service: 'github', match: 'host-login' as const };
  // A ticket row draws its number as a tuple segment and its title beside it, so the row is found by its number.
  const firstNewest = (page: Page) => page.locator('section#tickets [data-issue-row="1"]');

  const withWaiting = (waiting: Record<string, unknown>, issues: unknown[]): Fleet =>
    ({ ...fleet(), issues, waiting } as unknown as Fleet);

  const open = async (over: Fleet): Promise<Page> => {
    const page = await cat.open('an-empty-estate', {
      tab: 'delivery',
      over: {
        fleet: over,
        board: buildBoard({
          server: {
            restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME,
            people: { [ME]: ME, [THEM]: THEM },
          },
        }),
      },
    });
    await page.locator('section#tickets').waitFor({ timeout: 15_000 });
    return page;
  };

  const everyTicketControl = (page: Page) => page.locator('button[data-tickets-show-all]');

  it('says how many tickets it hides and lists only the reader\'s own', async () => {
    const page = await open(withWaiting(
      { tickets: [OLD_MINE], shown: 1, hidden: 126, complete: true, notice: null, source },
      newest,
    ));
    try {
      await expect.poll(() => page.locator('[data-waiting-hidden-text]').textContent())
        .toBe('126 open tickets are not assigned to you');
      await expect.poll(() => page.getByText('Old ticket assigned to me').count()).toBe(1);
      expect(await firstNewest(page).count()).toBe(0);
    } finally {
      await page.close();
    }
  });

  it('writes at least into the sentence when the read is not complete', async () => {
    const page = await open(withWaiting(
      { tickets: [OLD_MINE], shown: 1, hidden: 126, complete: false, notice: null, source },
      newest,
    ));
    try {
      await expect.poll(() => page.locator('[data-waiting-hidden-text]').textContent())
        .toBe('at least 126 open tickets are not assigned to you');
    } finally {
      await page.close();
    }
  });

  it('show all lists the 50 newest unassigned tickets after the reader\'s own, and a second press hides them', async () => {
    const page = await open(withWaiting(
      { tickets: [OLD_MINE], shown: 1, hidden: 126, complete: true, notice: null, source },
      newest,
    ));
    try {
      await everyTicketControl(page).click();
      await expect.poll(() => everyTicketControl(page).getAttribute('aria-expanded')).toBe('true');
      expect(await page.getByText('Old ticket assigned to me').count()).toBe(1);
      expect(await firstNewest(page).count()).toBe(1);

      await everyTicketControl(page).click();
      await expect.poll(() => everyTicketControl(page).getAttribute('aria-expanded')).toBe('false');
      await expect.poll(() => firstNewest(page).count()).toBe(0);
    } finally {
      await page.close();
    }
  });

  it('shows the notice of an unmatched reader', async () => {
    const notice = 'The board knows no host login for you — showing 50 of 127 open tickets.';
    const page = await open(withWaiting(
      { tickets: newest, shown: 127, hidden: 0, complete: true, notice, source },
      newest,
    ));
    try {
      await expect.poll(() => page.locator('[data-waiting-notice]').textContent()).toBe(notice);
    } finally {
      await page.close();
    }
  });

  it('with show all and Only my work on, drops another person\'s ticket and keeps an unassigned one', async () => {
    const theirs = ticket(2, 'Ticket for the neighbour', [THEM]);
    const unassigned = ticket(3, 'Ticket for nobody');
    const page = await open(withWaiting(
      { tickets: [OLD_MINE], shown: 1, hidden: 2, complete: true, notice: null, source },
      [theirs, unassigned],
    ));
    try {
      await everyTicketControl(page).click();
      await expect.poll(() => page.getByText('Ticket for the neighbour').count()).toBe(1);

      await page.locator('[data-chip^="Mine"]').click();
      await expect.poll(() => page.getByText('Ticket for the neighbour').count()).toBe(0);
      expect(await page.getByText('Ticket for nobody').count()).toBe(1);
      expect(await page.getByText('Old ticket assigned to me').count()).toBe(1);
    } finally {
      await page.close();
    }
  });
});

/**
 * THE RELEASE DELIVERY SECTION'S PLAN ROWS. `releasePlanShown` decides which plan rows «Mine» keeps; this test proves
 * the page shows that decision. Each plan's Owner is its sprint's owner.
 */
describe('the Mine chip over the Release delivery plan rows', () => {
  let cat: Catalogue;
  beforeAll(async () => { cat = await openCatalogue(); }, 60_000);
  afterAll(async () => { await cat?.close(); });

  const sprint = (slug: string, owner: string, members: string[]): FleetSprint => ({
    slug, title: slug, release: '', timebox: 'none', timeboxLabel: '', ownerHandle: owner,
    counts: { total: members.length, open: 0, wip: 0, done: members.length, withdrawn: 0 },
    members: members.map((m) => ({ slug: m, text: '', tier: 'must', checked: false, known: true })),
  } as unknown as FleetSprint);

  const mergedSlice = (plan: string): Slice => ({
    plan, name: 'a', branches: [], verdict: 'complete', section: 'done', complete: true, planSliceCount: 1, merge: 'merged',
  }) as unknown as Slice;

  const releaseFleet = (): Fleet => ({
    generatedAt: new Date().toISOString(),
    ageSeconds: 1, ready: true, error: null, rows: [],
    slices: [mergedSlice('plan-mine'), mergedSlice('plan-theirs')],
    sprints: [sprint('mine', ME, ['plan-mine']), sprint('theirs', THEM, ['plan-theirs'])],
    issues: [], issueAnswer: 'answered', issueError: null,
    summary: { plans: 2, waves: 2, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    stuck: { stuck: 0, artifact: 0, conflict: 0, unpushed: 0, ci: 0 },
    prAgeSeconds: 1, prNextInSeconds: 59, scanNextInSeconds: 4, prError: null,
  }) as unknown as Fleet;

  const planRows = async (page: Page): Promise<string[]> =>
    page.locator('[data-plan-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-plan-row') ?? '').sort());

  it('hides the plan row another person owns and keeps the reader\'s own', async () => {
    const page = await cat.open('an-empty-estate', {
      tab: 'agents',
      over: {
        fleet: releaseFleet(),
        board: buildBoard({ server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME, people: { [ME]: ME, [THEM]: THEM } } }),
      },
    });
    try {
      await page.locator('[data-delivery-section="release-delivery"]').waitFor({ timeout: 15_000 });
      expect(await planRows(page)).toEqual(['plan-mine', 'plan-theirs']);

      await page.locator('[data-chip^="Mine"]').click();
      await expect.poll(() => planRows(page), { timeout: 10_000 }).toEqual(['plan-mine']);

      await page.locator('[data-chip^="Mine"]').click();
      await expect.poll(() => planRows(page), { timeout: 10_000 }).toEqual(['plan-mine', 'plan-theirs']);
    } finally {
      await page.close();
    }
  }, 60_000);
});
