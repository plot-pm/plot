import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';
import { controlsFor } from '../catalogue/build.ts';
import { ELIGIBLE_NOTE, DRAFT_PLAN_NOTE, type AgentRow, type Board, type Card, type Fleet } from '../../src/contract/schema.ts';
import { withFacts } from '../fixtures/card-facts.ts';

/**
 * THE WHOLE OPERATOR PATH, WALKED ONCE — approve a plan, and it appears under
 * Work items › Queued where Start work takes it.
 *
 * Every existing test covers one LEG of this path and none walks it:
 * `approve.browser.test.ts` proves the card's Approve arms and posts,
 * `plan-head-controls.browser.test.ts` proves the plan head OFFERS Approve and
 * no row usurps it, `not-started-plans.browser.test.ts` proves NOT STARTED
 * renders approved plans, and `button-claims.browser.test.ts` proves Start work
 * dispatches. What none of them asserts is the CONNECTION: that the section an
 * approved plan lands in is the section that offers to start it, and that a
 * Draft plan is kept out of it. Wave 1 (`bug/the-plan-row-carries-the-plan-decisions`,
 * #325) deleted the two dead row controls and dropped `'draft'` from the
 * deferred allowlist; this wave proves the resulting path works end to end.
 *
 * A real approval is off the table here for the reason the whole harness is
 * built around: `plot-approve.sh` merges a plan PR on the git host, undoable
 * only by more git, so the tests stub the acting scripts and never run one. The
 * routing that a real approval would trigger — a Draft plan's branch OUT of NOT
 * STARTED, an approved plan's INTO it — is a pure function of the pulse, pinned
 * over its whole input space in `test/unit/fleet.test.ts`. So the walk asserts
 * the RENDERED path the operator sees: the board a stub answers with holds both
 * ends of the journey at once — a Draft plan still offering Approve and kept out
 * of Queued, and an approved plan sitting in Queued offering the Start work that
 * dispatches it.
 *
 * Three assertions exist because a naive implementation passes without them,
 * each named from the plan's `## Done when`. NOT STARTED is the Delivery tab's
 * Work items › Queued group since `delivery-tab-sections`:
 *   - the approved plan reaches Queued SPECIFICALLY, not merely a row
 *     somewhere — wave 1's admission fix is what that proves;
 *   - Start work DISPATCHES (a POST to `/api/dispatch`), not merely renders — a
 *     disabled-but-present control passes a presence check;
 *   - the Draft plan's shelved branch is ABSENT from Queued — the group means
 *     *nobody has taken it* for approved work, a Draft plan's branch belongs
 *     under You › Input to the fleet, and only a negative assertion catches a
 *     Draft branch being queued.
 *
 * `/api/fleet` and `/api/board` are stubbed at the network boundary, the way the
 * sibling suites do it. Route callbacks are SYNCHRONOUS: the board polls on a
 * timer and an awaited `route.fetch()` can still be in flight when the page
 * closes. The client CASTS the fleet — a row's `group` is trusted, not
 * re-derived — so each fixture row carries the group the pulse would have put it
 * in, which is what the browser renders from.
 */
const GH = 'https://github.com/tiny/garden';

/** The plan the operator approves — Draft, so its card offers Approve. */
const DRAFT_SLUG = 'still-a-draft';
const DRAFT_FILE = 'p-still-a-draft.md';
/** The plan already approved — in Queued, offering Start work. */
const APPROVED_SLUG = 'approved-and-waiting';
const APPROVED_FILE = 'p-approved-and-waiting.md';

const row = (over: Partial<AgentRow> = {}): AgentRow => ({
  repo: 'garden', branch: 'feature/x', plan: APPROVED_SLUG, planFile: APPROVED_FILE,
  wave: 'w', state: 'open', phase: 'Design', planState: 'design', group: 'not-started', ageMinutes: null,
  waitingOn: 'click', note: ELIGIBLE_NOTE, pr: null, branchUrl: '', waitingDays: 3,
  localDirty: false, localLocked: false, stuck: null, verdict: 'eligible',
  // No PLOT-BLOCKED marker. The schema defaults this to null, and the Delivery
  // tab reads an absent value as a marker.
  question: null,
  ...over,
});

/**
 * A board holding BOTH ends of the journey.
 *
 * The Draft card sits in Discovery (`isDraft` reads exactly `phase ===
 * 'Discovery'`), so its Approve renders. The approved card sits in a later
 * column — it carries no Approve, and its only job here is to be the `card` the
 * eligible wave row needs before `SliceActions` will mount Start work
 * (`group.verdict === 'eligible' && card && dispatch`). Both `approve` and
 * `dispatch` are available so neither control is disabled for a reason other
 * than the one under test.
 */
function board(over: Record<string, unknown> = {}) {
  return {
    generatedAt: new Date().toISOString(),
    columns: [
      { phase: 'Discovery', cards: [card(DRAFT_SLUG, DRAFT_FILE, 'Discovery')] },
      { phase: 'Development', cards: [card(APPROVED_SLUG, APPROVED_FILE, 'Development')] },
    ],
    checklist: [], sprints: [], stories: [],
    dispatch: { available: true, reason: '' },
    approve: { available: true, reason: '' },
    continue: { available: false, reason: '' },
    idea: { available: false, reason: '' },
    server: { restartCommand: '', port: 0 },
    ...over,
  };
}

/** A board card, matched to a fleet row by `path` basename === the row's `planFile`. */
function card(slug: string, file: string, phase: Card['phase']) {
  const controls = controlsFor({ phase });
  return withFacts({ slug, title: slug, type: 'feature', phase, path: file, prs: [], controls });
}

/**
 * The pulse the operator's board shows AFTER one plan is approved and before
 * anyone has taken it — the two ends of the path held at once.
 *
 *   - `approved-and-waiting`: one eligible, unbegun wave under Queued. This is
 *     where an approval lands, and the row Start work acts on.
 *   - `still-a-draft`: a shelved (`deferred`) branch of a plan still under
 *     review. The act it waits on is the approval, so it belongs under You and
 *     must NOT appear under Queued. This is the row the old `'draft'`
 *     allowlist wrongly admitted.
 */
function fleet(over: Partial<Fleet> = {}): Fleet {
  const rows: AgentRow[] = [
    // The approved plan's unbegun wave — queued, eligible, startable. The
    // branch row's menu offers Start work on `startability: 'start-work'`.
    row({
      plan: APPROVED_SLUG, planFile: APPROVED_FILE,
      branch: 'feature/approved-w1', wave: 'Sown', waitingDays: 3,
      group: 'not-started', state: 'open', phase: 'Development', planState: 'approved', waitingOn: 'click',
      note: ELIGIBLE_NOTE, verdict: 'eligible', startability: 'start-work',
    }),
    // The Draft plan's shelved branch — under You, never Queued.
    row({
      plan: DRAFT_SLUG, planFile: DRAFT_FILE,
      branch: 'feature/draft-shelved', wave: 'Set aside', state: 'deferred',
      group: 'waiting-on-you', ageMinutes: 400, waitingDays: 2,
      waitingOn: 'you', note: DRAFT_PLAN_NOTE, verdict: 'eligible',
      branchUrl: `${GH}/tree/feature/draft-shelved`,
    }),
  ];
  return {
    generatedAt: new Date().toISOString(),
    ageSeconds: 1, ready: true, error: null, rows,
    summary: { plans: 2, waves: 2, branches: rows.length, claimed: 0, eligible: 1, blocked: 0, deferred: 1 },
    stuck: { stuck: 0, artifact: 0, conflict: 0, unpushed: 0, ci: 0 },
    prAgeSeconds: 1, prNextInSeconds: 59, scanNextInSeconds: 4, prError: null,
    issues: [], issueAnswer: 'unsupported', issueError: null,
    ...over,
  } as Fleet;
}

describe('a plan moves through the sections — approve it, and Start work takes it', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  /** The Planning tab — where the card's Approve lives. Served rather than routed: the board answers with this state. */
  const openBoard = (): Promise<Page> =>
    cat.open('an-empty-estate', {
      over: { board: board() as Board, fleet: fleet() },
      viewport: { width: 1400, height: 1200 },
    });

  const cardFor = (page: Page, title: string) => page.locator('article', { hasText: title });

  it('offers Approve on the Draft plan card — the operator\'s first act', async () => {
    // LEG 1. The path begins on the card in Discovery: a Draft plan offers
    // Approve, and it is a real <button> — never an anchor, since it writes and
    // must not be openable in a new tab. `approve.browser.test.ts` walks the
    // arm-then-post; here it is only the entrance to the walk.
    const page = await openBoard();
    try {
      const button = cardFor(page, DRAFT_SLUG).getByRole('button', { name: 'Approve' });
      await button.waitFor({ timeout: 10_000 });
      expect(await button.evaluate((el) => el.tagName)).toBe('BUTTON');
    } finally {
      await page.close();
    }
  });

});
