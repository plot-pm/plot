import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { MINE_STRICT_MINE_OFF } from '@plot-pm/domain';
import { openCatalogue, board as buildBoard, card, column, story, type Catalogue } from '../catalogue/index.ts';
import { type AgentRow, type Fleet } from '../../src/contract/schema.ts';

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

});
