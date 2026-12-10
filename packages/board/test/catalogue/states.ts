import { agent, board, card, column, fleet, row, sprint, story, slice } from './build.js';
import {
  BOARD_PHASES, ELIGIBLE_NOTE, RowKindSchema,
  type Board, type Fleet, type RowKind,
} from '../../src/contract/schema.js';
import { planFactsOf } from '../../src/server/plan-facts.js';
import { stateFor } from '../fixtures/card-controls.js';
import { withTicketFacts } from './ticket-lanes.js';

/**
 * THE CATALOGUE — every state a test can ask for, by name.
 *
 * A scenario is a `{ board, fleet }` pair and a name. The name is the point: it
 * carries the intent that today lives in forty lines of inline assembly at the
 * top of each browser test, where the only way to learn what a fixture is FOR is
 * to read it.
 *
 * ## What belongs here
 *
 * A state worth naming is one more than one test could want, or one whose shape
 * takes explanation. A state only one test cares about is better expressed as an
 * override on a named one — `open('a-done-wave', { … })` — so the test still
 * says which family it is in.
 *
 * ## What does NOT belong here
 *
 * Assertions, selectors, and anything read from the estate. A scenario is data.
 *
 * ## The fidelity problem, stated where it is felt
 *
 * A catalogue is a CLAIM about what the server emits, and a claim can drift.
 * Nothing here proves the real board would ever produce these payloads — that is
 * what the six remaining end-to-end browser tests are for, and it is why the
 * plan keeps them. If a scenario here stops resembling a real pulse, this file
 * is not what will notice.
 */
export interface Scenario {
  /** What `/api/board` answers. */
  board: Board;
  /** What `/api/fleet` answers. */
  fleet: Fleet;
}

const GH = 'https://github.com/tiny/garden/tree/';

/**
 * The plan FILES the scenarios below refer to, named once.
 *
 * A row carries `planFile` and a card carries `path`, and the board joins a row
 * to its card by the two agreeing. Written twice they drift, and the symptom is
 * a row that renders its plain `/plan/` link instead of opening the card — which
 * is a REAL state (`feature/ghost` below is exactly it), so the bug and the
 * intended state are indistinguishable on the page.
 */
const BEANS_FILE = '2026-03-01-beans.md';
const TOMS_FILE = '2026-03-01-plant-tomatoes.md';
const GHOST_FILE = '2099-01-01-ghost-plan.md';
const SIX_SLICES_FILE = '2026-08-24-six-waves.md';
const KINDS_FILE = '2026-08-24-every-kind.md';

/**
 * Every row kind the scan can emit, read FROM the schema rather than listed.
 *
 * A kind added to `RowKindSchema` joins `one-row-per-kind` without anyone
 * remembering to add it here — which is the whole claim that scenario makes.
 */
const KINDS: readonly RowKind[] = RowKindSchema.options;

/**
 * A DONE wave of two merged branches.
 *
 * The wave's own verdict is `complete`, and both its branches are `merged`. That
 * pairing is the whole point of the state: the row's status must speak the
 * WAVE's verdict (`complete`) rather than a word chosen by the section it landed
 * in (`delivered`), and only a wave whose branches carry the other word can tell
 * the two apart.
 */
const aDoneSlice = (): Scenario => {
  const rows = [
    row({
      plan: 'six-waves', planFile: '2026-08-24-six-waves.md',
      branch: 'feature/done-one', wave: 'Complete', verdict: 'complete',
      branchUrl: `${GH}feature/done-one`,
      state: 'merged', group: 'done', ageMinutes: 10,
    }),
    row({
      plan: 'six-waves', planFile: '2026-08-24-six-waves.md',
      branch: 'feature/done-two', wave: 'Complete', verdict: 'complete',
      branchUrl: `${GH}feature/done-two`,
      state: 'merged', group: 'done', ageMinutes: 10,
    }),
  ];
  return {
    board: board({
      columns: [column({ phase: 'Development', cards: [card({ slug: 'six-waves', title: 'Six waves', path: 'docs/plans/2026-08-24-six-waves.md' })] })],
    }),
    fleet: fleet({
      rows,
      slices: [slice({
        plan: 'six-waves', name: 'Complete', section: 'done',
        branches: ['feature/done-one', 'feature/done-two'],
        verdict: 'complete', complete: true,
      })],
    }),
  };
};

/**
 * One eligible wave nobody has started.
 *
 * `state: 'open'` is load-bearing rather than incidental: NOT STARTED groups
 * only `isUnbegun` rows (`group === 'not-started' && state === 'open'`), so a
 * wave left at the builder's `wip` default renders no wave row at all and every
 * assertion against it times out. That failure is indistinguishable from a
 * selector typo, and it has been paid for once already in this suite.
 */
const anEligibleSlice = (): Scenario => {
  const rows = [
    row({
      plan: 'a-wave-is-a-thing-not-a-label',
      planFile: '2026-08-24-a-wave-is-a-thing-not-a-label.md',
      branch: 'feature/anchor-the-wave', branchUrl: `${GH}feature/anchor-the-wave`,
      kind: 'wave', wave: 'Anchored', state: 'open', group: 'not-started',
      verdict: 'eligible', waitingDays: 2, ageMinutes: null,
      note: 'approved — nobody has taken it',
    }),
  ];
  return {
    board: board({
      columns: [column({
        phase: 'Development',
        cards: [card({
          slug: 'a-wave-is-a-thing-not-a-label', title: 'A wave is a thing, not a label',
          path: 'docs/plans/2026-08-24-a-wave-is-a-thing-not-a-label.md',
        })],
      })],
    }),
    fleet: fleet({
      rows,
      slices: [slice({
        plan: 'a-wave-is-a-thing-not-a-label', name: 'Anchored',
        branches: ['feature/anchor-the-wave'],
        verdict: 'eligible', section: 'not-started', complete: false,
      })],
    }),
  };
};

/**
 * THE TEN-ROW ESTATE — one scenario, not ten.
 *
 * Every waiting-group at once, each row carrying a distinguishable case. It is
 * the state `agents-tab.browser.test.ts` builds inline today (its `fleet()`,
 * lines 24–170), lifted onto the shared builders so the two stop drifting.
 *
 * ## Why one rich estate rather than ten thin ones
 *
 * The plan's first Open Question asks how many scenarios are right, and the
 * Survey answers it from the file that needs the most: *"these ten rows are one
 * scenario, not ten. The right shape is a small number of rich named estates
 * plus per-test overrides."* A test about a merged branch's missing link does
 * not want an estate containing only a merged branch — it wants the estate, and
 * one row in it.
 *
 * Ten thin scenarios would also make the ratio gate unmeasurable: a test whose
 * scenario holds exactly its own row overrides nothing and proves nothing, which
 * is the fixture sprawl the plan exists to remove wearing a catalogue's name.
 *
 * ## What each row is for
 *
 * | row | group | carries |
 * |---|---|---|
 * | `feature/beans-a`, `-b` | working | two plans in one group → sub-headings; ages 200 / 10 fix the order |
 * | `feature/toms-a` | working | the second plan |
 * | `feature/reviewed` | waiting-on-you | a PR as FIELDS (`number`, `url`, `draft`, `state`), never prose |
 * | `feature/untaken` | not-started | the only startable row |
 * | `feature/blocked` | not-started | `blockedBy` as a FIELD; not startable |
 * | `feature/shelved` | not-started | `deferred` with recent commits — phase fell back, badge says why |
 * | `feature/undated` | not-started | `waitingDays: null` — a plan predating `Approved:` |
 * | `feature/landed` | done | `merged` with `branchUrl: ''` — no branch link |
 * | `feature/ghost` | quiet | a plan with NO board card |
 * | `feature/ghost-ready` | not-started | startable AND cardless → no button rather than a broken one |
 *
 * The board carries cards for `beans` and `plant-tomatoes` and deliberately NOT
 * for `ghost-plan`: the last two rows are about what a row renders when its plan
 * has no card, and a card would erase the state.
 */
const aFullEstate = (): Scenario => {
  const rows = [
    row({ branch: 'feature/beans-a', plan: 'beans', planFile: BEANS_FILE, ageMinutes: 200, startability: 'someone-is-on-it' }),
    row({ branch: 'feature/beans-b', plan: 'beans', planFile: BEANS_FILE, ageMinutes: 10, startability: 'someone-is-on-it' }),
    row({ branch: 'feature/toms-a', plan: 'plant-tomatoes', planFile: TOMS_FILE, ageMinutes: 50, startability: 'someone-is-on-it' }),
    // A branch WITH a PR. The two links must differ, each landing where its own
    // text points, and the row's cell is built from these FIELDS — never from
    // the sentence in `note`.
    row({
      branch: 'feature/reviewed', plan: 'beans', planFile: BEANS_FILE,
      group: 'waiting-on-you', ageMinutes: 20, note: 'PR #130 green',
      pr: { number: 130, url: 'https://github.com/tiny/garden/pull/130', draft: false, state: 'green' },
      branchUrl: `${GH}feature/reviewed`, startability: 'someone-is-on-it',
    }),
    // The ONE row a person can pick up, so the one that carries Start work.
    row({
      branch: 'feature/untaken', plan: 'plant-tomatoes', planFile: TOMS_FILE,
      group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
      waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
      branchUrl: `${GH}feature/untaken`, waitingDays: 22, startability: 'start-work',
    }),
    // The other half of not-started, and the one that must NOT get a button:
    // `plot-dispatch.sh` refuses it, so a button would invite a refused action.
    // THE FIELD, not the sentence — a grouped row drops its note by design.
    row({
      branch: 'feature/blocked', plan: 'plant-tomatoes', planFile: TOMS_FILE,
      group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
      waitingOn: 'time', blockedBy: 'Truth', verdict: 'blocked',
      branchUrl: `${GH}feature/blocked`, waitingDays: 22, startability: null,
    }),
    // Handed back: real commits inside the quiet window, under an APPROVED plan.
    // Both halves must show — the phase has fallen back AND the badge says why.
    row({
      branch: 'feature/shelved', plan: 'beans', planFile: BEANS_FILE,
      group: 'not-started', state: 'deferred', phase: 'Design', planState: 'design', ageMinutes: 2,
      note: 'last commit 2 min ago', branchUrl: `${GH}feature/shelved`, startability: null,
    }),
    // A plan recording no approval date — every plan predating `Approved:`.
    // It must show no waiting age at all.
    row({
      branch: 'feature/undated', plan: 'beans', planFile: BEANS_FILE,
      group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
      waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
      branchUrl: `${GH}feature/undated`, waitingDays: null, startability: 'start-work',
    }),
    // Merged: its remote page is gone, so no branch link.
    row({
      branch: 'feature/landed', plan: 'plant-tomatoes', planFile: TOMS_FILE,
      group: 'done', state: 'merged', ageMinutes: 300, note: 'merged',
      branchUrl: '', startability: null,
    }),
    // A plan with NO board card — the row must keep its plain /plan/ link
    // rather than open an empty modal.
    row({
      branch: 'feature/ghost', plan: 'ghost-plan', planFile: GHOST_FILE,
      group: 'quiet', ageMinutes: 999, note: 'no commit for 16 hours',
      branchUrl: `${GH}feature/ghost`, startability: null,
    }),
    // The same missing card on an otherwise perfectly startable row.
    // `StartWorkButton` takes a Card and a row is not one, so: NO button.
    row({
      branch: 'feature/ghost-ready', plan: 'ghost-plan', planFile: GHOST_FILE,
      group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
      waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
      branchUrl: `${GH}feature/ghost-ready`, startability: 'start-work',
    }),
  ];
  return {
    board: board({
      columns: [column({
        phase: 'Development',
        cards: [
          card({ slug: 'beans', title: 'Beans', path: `docs/plans/${BEANS_FILE}` }),
          card({ slug: 'plant-tomatoes', title: 'Plant tomatoes', path: `docs/plans/${TOMS_FILE}` }),
        ],
      })],
      // The estate can dispatch, so a startable row's button is enabled rather
      // than disabled for a reason the test did not ask for.
      dispatch: { available: true, reason: '' },
    }),
    fleet: fleet({ rows }),
  };
};

/**
 * The same estate, on a board that can do NOTHING.
 *
 * Every act left at the schema's `available: false`, which the board's own
 * default already is — so this scenario states it rather than inheriting it,
 * because the claim *"no action before the board has said whether it can
 * dispatch"* is about a board that answered NO, not about one that has not
 * answered yet. Those render the same and mean different things.
 *
 * A test asserting an ABSENT board — one that aborts `/api/board` — layers
 * `page.route` over this, the way `unreachable-overlay` does. The catalogue
 * cannot serve a board that will not answer; that is the one thing it cannot do
 * and the plan says so.
 */
const anEstateThatCannotAct = (): Scenario => {
  const built = aFullEstate();
  return { board: board({ columns: built.board.columns }), fleet: built.fleet };
};

/**
 * A plan whose branches divide into waves, one wave per section.
 *
 * `a-done-wave` and `an-eligible-wave` each hold ONE wave, so neither can state
 * what a plan with several looks like — which wave heads which group, and
 * whether a wave's own verdict survives the section it lands in. This holds
 * three at once: complete, eligible, blocked.
 *
 * `planSliceCount` is 3 on every wave here rather than the builder's default of
 * 2, because a wave row renders *"wave 1 of N"* from it, and a scenario whose
 * waves disagree with their own count is a fixture bug rather than a state.
 */
const aPlanInSlices = (): Scenario => {
  const rows = [
    row({
      plan: 'six-waves', planFile: SIX_SLICES_FILE, branch: 'feature/first-wave',
      kind: 'wave', wave: 'Foundations', verdict: 'complete', state: 'merged',
      group: 'done', ageMinutes: 400, branchUrl: '',
    }),
    row({
      plan: 'six-waves', planFile: SIX_SLICES_FILE, branch: 'feature/second-wave',
      kind: 'wave', wave: 'Building', verdict: 'eligible', state: 'open',
      group: 'not-started', ageMinutes: null, waitingOn: 'click',
      note: ELIGIBLE_NOTE, waitingDays: 3, startability: 'start-work',
      branchUrl: `${GH}feature/second-wave`,
    }),
    row({
      plan: 'six-waves', planFile: SIX_SLICES_FILE, branch: 'feature/third-wave',
      kind: 'wave', wave: 'Finishing', verdict: 'blocked', state: 'open',
      group: 'not-started', ageMinutes: null, waitingOn: 'time',
      blockedBy: 'Building', waitingDays: 3, startability: null,
      branchUrl: `${GH}feature/third-wave`,
    }),
  ];
  return {
    board: board({
      columns: [column({
        phase: 'Development',
        cards: [card({ slug: 'six-waves', title: 'Six waves', path: `docs/plans/${SIX_SLICES_FILE}` })],
      })],
      dispatch: { available: true, reason: '' },
    }),
    fleet: fleet({
      rows,
      slices: [
        slice({ plan: 'six-waves', name: 'Foundations', branches: ['feature/first-wave'], verdict: 'complete', section: 'done', complete: true, planSliceCount: 3 }),
        slice({ plan: 'six-waves', name: 'Building', branches: ['feature/second-wave'], verdict: 'eligible', section: 'not-started', complete: false, planSliceCount: 3 }),
        slice({ plan: 'six-waves', name: 'Finishing', branches: ['feature/third-wave'], verdict: 'blocked', section: 'not-started', complete: false, planSliceCount: 3 }),
      ],
    }),
  };
};

/**
 * One row of every KIND the scan can emit.
 *
 * `RowKindSchema` has eight members and the tab renders each differently. The
 * state exists because `wave-leaves-the-kind-alone.browser.test.ts` reads the
 * real mock pulse for exactly this — the one file in the Survey's lift-and-shift
 * group that routes no `/api/fleet` and so needs a NAMED state rather than a
 * swapped opener.
 *
 * Every KIND row sits in `working`, so the kinds are compared under one section
 * rather than scattered across six: the claim is that the WAVE kind leaves the
 * others alone, and a difference between two sections cannot show that.
 *
 * PLUS ONE `not-started` ROW, and it is not a kind — it is what makes a PLAN
 * row exist. The client synthesises a plan head for a not-started plan; the
 * fleet never emits `kind: 'plan'` itself. Measured 2026-09-01: without this
 * row the consuming test's *"no wave on a plan row"* assertion found zero plan
 * rows and failed on an empty population, which is the assertion passing for
 * the wrong reason. A state named `one-row-per-kind` has to be able to show a
 * plan row, or the kind it cannot show is the one nobody checks.
 */
const oneRowPerKind = (): Scenario => ({
  board: board({
    columns: [column({
      phase: 'Development',
      cards: [card({ slug: 'every-kind', title: 'Every kind', path: `docs/plans/${KINDS_FILE}` })],
    })],
  }),
  fleet: fleet({
    rows: [
      // ONE WAVE PER ROW, not one wave over all eight. The consuming test
      // asserts a named wave renders as EXACTLY ONE `data-slice-row`; eight rows
      // sharing a name render eight heads, which fails a property that is about
      // the wave's home rather than about its population.
      ...KINDS.map((kind) => row({
        kind,
        plan: 'every-kind', planFile: KINDS_FILE,
        branch: `feature/${kind}-row`, branchUrl: `${GH}feature/${kind}-row`,
        wave: `Kind-${kind}`, ageMinutes: 30,
      })),
      // The not-started branch whose plan head the client renders as a PLAN row.
      row({
        kind: 'branch', group: 'not-started', verdict: 'eligible',
        plan: 'not-yet', planFile: '2026-08-24-not-yet.md',
        branch: 'feature/not-yet-row', branchUrl: `${GH}feature/not-yet-row`,
        wave: 'Waiting', ageMinutes: 30,
      }),
    ],
    slices: [
      ...KINDS.map((kind) => slice({
        plan: 'every-kind', name: `Kind-${kind}`, section: 'working',
        branches: [`feature/${kind}-row`], verdict: 'eligible', complete: false,
      })),
      slice({
        plan: 'not-yet', name: 'Waiting', section: 'not-started',
        branches: ['feature/not-yet-row'], verdict: 'eligible', complete: false,
      }),
    ],
  }),
});

/**
 * A board of cards across every phase, and nothing on the fleet.
 *
 * The BOARD-side counterpart to `a-full-estate`: five columns, a card in each,
 * a sprint and a story — enough that a layout assertion has something to lay
 * out and a filter has something to filter. The fleet is empty on purpose, so a
 * test about the Plans tab is not also asserting an estate it never mentions.
 *
 * This is the state the four `/api/board` readers in the Survey's third table
 * need: `tiny-garden` (layout at phone width, the sprint filter),
 * `story-overlay` (a card carrying a story), `plan-source` and `branch-served`
 * (which override one field each, and are the ratio gate's easiest cases).
 */
const aBoardOfPlans = (): Scenario => ({
  board: board({
    columns: BOARD_PHASES.map((phase, i) => column({
      phase,
      cards: [card({
        slug: `plan-${i}`, title: `Plan ${i} in ${phase}`,
        path: `docs/plans/2026-08-24-plan-${i}.md`,
        phase, phaseDate: '2026-08-24',
        sprint: i % 2 === 0 ? 'a-sprint' : undefined,
        story: i === 0 ? 'a-story' : undefined,
      })],
    })),
  }),
  fleet: fleet(),
});

/** An empty estate — no plans, no rows. What the board shows a fresh repo. */
/**
 * TEN ROWS, ONE PER DISTINGUISHABLE CASE — the estate `agents-tab` was built on.
 *
 * This is `agents-tab.browser.test.ts`'s own default `fleet()`, lifted whole.
 * Every row earns its place by being the only one of its kind, and the plan's
 * survey tabulates them for exactly that reason: the file has 117 tests and this
 * one payload is what nearly all of them read.
 *
 * | row | group | carries |
 * |---|---|---|
 * | `beans-a`, `beans-b` | working | two plans in one group → sub-headings; ages 200 / 10 fix the order |
 * | `toms-a` | working | the second plan |
 * | `reviewed` | waiting-on-you | a PR as FIELDS, never as prose in `note` |
 * | `untaken` | not-started | the only startable row |
 * | `blocked` | not-started | `blockedBy` as a FIELD — a grouped row drops its note |
 * | `shelved` | not-started | `deferred` with recent commits: phase fell back, badge says why |
 * | `undated` | not-started | `waitingDays: null` — a plan predating `Approved:` |
 * | `landed` | done | `merged`, `branchUrl: ''` → no branch link |
 * | `ghost` | quiet | a plan with no board card → plain `/plan/` link |
 * | `ghost-ready` | not-started | startable AND cardless → no button rather than a broken one |
 *
 * The board half carries the `plant-tomatoes` card and `dispatch: available`,
 * which is what the menu tests need: a plan row's action is built from a board
 * CARD matching the row's plan, so a fleet-only state renders every row and no
 * menu. `agents-tab` used to get that card from the real fixture, by clicking to
 * the Plans tab and back to wait for `/api/board`. It is stated here instead.
 *
 * `ghost-plan` is deliberately absent from the columns — two tests are about a
 * row whose plan has no card, and the absence is the state.
 */
const tenRowsOneKindEach = (): Scenario => ({
  board: board({
    dispatch: { available: true, reason: '' },
    columns: [
      column({
        phase: 'Development',
        cards: [
          // `sliceSummary.eligible` IS THE MENU'S RENDER GATE.
          //
          // `PlanActions` renders on `isDraftPlan || canDeliver || hasEligible
          // || soleSlice`, and `hasEligible` reads `card.sliceSummary.eligible`.
          // These plans are in Development, so the first two are false and the
          // summary is the only door — a card without one renders every row and
          // no `⋯`. `agents-tab` used to get this from the real fixture's git
          // scan, by clicking to the Plans tab and waiting for it.
          //
          // `claimed` and `eligible` are OPTIONAL in `SliceSummarySchema`
          // precisely so a card built before a pulse can omit them: `claimed: 0`
          // and *no pulse has landed yet* must not render identically. Stated
          // here, because this board HAS a pulse.
          card({
            slug: 'plant-tomatoes', title: 'Plant heirloom tomatoes', type: 'feature',
            phase: 'Development', path: `docs/plans/${TOMS_FILE}`,
            sliceSummary: { waves: 1, branches: 4, claimed: 1, eligible: 1, deferred: 0 },
            // `Show in board` filters to the plan's STORY, so the card sits
            // among its neighbours rather than alone — and the story name is
            // what the resulting URL carries. The fixture plan records
            // `**Story:** raised-beds`; stated here because a card's story is a
            // field, not something the board derives.
            story: 'raised-beds',
          }),
          card({
            slug: 'beans', title: 'Train the runner beans', type: 'feature',
            phase: 'Development', path: 'docs/plans/2026-04-02-beans.md',
            sliceSummary: { waves: 1, branches: 4, claimed: 2, eligible: 1, deferred: 1 },
          }),
        ],
      }),
    ],
  }),
  fleet: fleet({
    // EVERY ROW'S WAVE IS SCOPED TO ITS PLAN *AND* ITS GROUP.
    //
    // `rowsBySection` places a WAVE as a unit — the `Inverted` rule: a wave
    // whose scan verdict says it is unfinished goes where its unfinished work
    // is, whatever its merged branches say. That rule is right, and it makes a
    // wave spanning two sections a fixture bug. Measured while migrating
    // `agents-tab`: with the builder's single default wave name, one eligible
    // row dragged `untaken`, `blocked` AND `landed` into `working`, and the DONE
    // group vanished for having nothing left in it.
    //
    // Dropping the verdicts also fixed the grouping and cost a different test:
    // a plan head reads `1 wave, first eligible`, and that sentence is the
    // WAVE's verdict. So the verdicts stay and the waves are separated instead —
    // one wave per plan per section, which is what a real estate looks like
    // anyway: a wave is a cohort of branches at the same stage.
        rows: [
      // Two plans in `working`, so the group earns sub-headings. `beans` holds
      // the older row, so it must be the first plan shown.
      row({ branch: 'feature/beans-a', wave: 'beans-working', plan: 'beans', planFile: 'p-beans.md', ageMinutes: 200, branchUrl: `${GH}feature/beans-a` }),
      row({ branch: 'feature/beans-b', wave: 'beans-working', plan: 'beans', planFile: 'p-beans.md', ageMinutes: 10, branchUrl: `${GH}feature/beans-b` }),
      row({ branch: 'feature/toms-a', wave: 'toms-working', plan: 'plant-tomatoes', planFile: TOMS_FILE, ageMinutes: 50, branchUrl: `${GH}feature/toms-a` }),
      // A branch WITH a PR: the two links must differ, each landing where its
      // own text points. The PR carries its condition as FIELDS — the row's
      // cell is built from these, never from the sentence in `note`.
      row({
        branch: 'feature/reviewed', wave: 'beans-review', plan: 'beans', planFile: 'p-beans.md',
        group: 'waiting-on-you', ageMinutes: 20, note: 'PR #130 green',
        pr: { number: 130, url: 'https://github.com/tiny/garden/pull/130', draft: false, state: 'green' },
        branchUrl: `${GH}feature/reviewed`,
      }),
      // No PR at all, `state: 'open'` and the eligible note: the one row a
      // person can actually pick up, so also the one carrying Start work.
      row({
        branch: 'feature/untaken', wave: 'toms-open', plan: 'plant-tomatoes', planFile: TOMS_FILE,
        group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
        waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
        branchUrl: `${GH}feature/untaken`, waitingDays: 22, startability: 'start-work',
      }),
      // The one that must NOT get a button: an earlier wave still blocks it, and
      // `plot-dispatch.sh` would refuse. `blockedBy` is a FIELD, because a
      // grouped row drops its note and the sentence was the sole carrier.
      row({
        branch: 'feature/blocked', wave: 'toms-open', plan: 'plant-tomatoes', planFile: TOMS_FILE,
        group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
        waitingOn: 'time', blockedBy: 'Truth', verdict: 'blocked',
        branchUrl: `${GH}feature/blocked`, waitingDays: 22, startability: null,
      }),
      // Handed back: real commits inside the quiet window under an approved
      // plan. Both halves must show — the phase fell back to Design AND the
      // badge says someone gave it up rather than never having begun.
      row({
        branch: 'feature/shelved', wave: 'beans-open', plan: 'beans', planFile: 'p-beans.md',
        group: 'not-started', state: 'deferred', phase: 'Design', planState: 'design', ageMinutes: 2,
        note: 'last commit 2 min ago', branchUrl: `${GH}feature/shelved`,
        startability: null,
      }),
      // A plan recording no approval date — every plan predating `Approved:`.
      // It must show no waiting age at all.
      row({
        branch: 'feature/undated', wave: 'beans-open', plan: 'beans', planFile: 'p-beans.md',
        group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
        waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
        branchUrl: `${GH}feature/undated`, waitingDays: null, startability: 'start-work',
      }),
      // Merged: its remote page is gone, so no branch link.
      row({
        branch: 'feature/landed', wave: 'toms-done', plan: 'plant-tomatoes', planFile: TOMS_FILE,
        group: 'done', state: 'merged', ageMinutes: 300, note: 'merged',
        branchUrl: '', startability: null,
      }),
      // A plan with NO board card, so the row keeps its plain `/plan/` link
      // rather than opening an empty modal.
      row({
        branch: 'feature/ghost', wave: 'ghost-quiet', plan: 'ghost-plan', planFile: GHOST_FILE,
        group: 'quiet', ageMinutes: 999, note: 'no commit for 16 hours',
        branchUrl: `${GH}feature/ghost`,
      }),
      // The same missing card on an otherwise perfectly startable row.
      // `StartWorkButton` takes a Card and a row is not one, so: NO button.
      row({
        branch: 'feature/ghost-ready', wave: 'ghost-open', plan: 'ghost-plan', planFile: GHOST_FILE,
        group: 'not-started', state: 'open', phase: 'Design', planState: 'design', ageMinutes: null,
        waitingOn: 'click', note: ELIGIBLE_NOTE, verdict: 'eligible',
        branchUrl: `${GH}feature/ghost-ready`, startability: 'start-work',
      }),
    ],
    prAgeSeconds: 74,
    prNextInSeconds: 46,
    scanNextInSeconds: 3,
  }),
});

/**
 * THREE PLANS, THREE ANSWERS ABOUT A STORY — what `story-overlay` is about.
 *
 * | plan | story | the rule it proves |
 * |---|---|---|
 * | `strawberry-netting` | `raised-beds`, with a file | `Open story` is a real BUTTON, not only a badge |
 * | `drip-irrigation` | `orphan-bed`, `path: ''` | no button, and the badge NAMES it without linking |
 * | `pumpkin-patch` | none | no story control at all |
 *
 * `path` is the whole mechanism: `storyHref` reads it as the yes/no of *is
 * there a file*, and `''` renders as no link rather than a link that 404s. A
 * story nobody has written is therefore a STATE this scenario declares, not a
 * fixture that has to be missing one.
 *
 * `compost-guide` is the second plan in `raised-beds`, so the overlay's *Plans
 * in this story* list has two entries to derive and two phases to show. Their
 * phases are Development and Testing deliberately: the list must show the CARD's
 * live phase, and Design must be absent — the board manufactured that column
 * once by forking approved on started, and asserting Design here would pin the
 * defect its removal fixed.
 */
const aStoryWithAndWithoutAFile = (): Scenario => ({
  board: board({
    stories: [
      story({
        slug: 'berry-patch', title: 'Pick the berry patch', status: 'active',
        path: 'docs/stories/berry-patch/STORY-berry-patch.md',
      }),
      // NAMED AND UNWRITTEN. The card keeps its title and status, which are true
      // regardless; only the link goes away.
      story({ slug: 'orphan-bed', title: 'orphan-bed', status: 'draft', path: '' }),
    ],
    columns: [
      column({
        phase: 'Development',
        cards: [
          card({
            slug: 'strawberry-netting', title: 'Net the strawberry bed', type: 'feature',
            phase: 'Development', path: 'docs/plans/2026-04-01-strawberry-netting.md',
            story: 'berry-patch',
          }),
          card({
            slug: 'drip-irrigation', title: 'Install drip-irrigation timers', type: 'feature',
            phase: 'Development', path: 'docs/plans/2026-05-01-drip-irrigation.md',
            story: 'orphan-bed',
          }),
        ],
      }),
      column({
        phase: 'Testing',
        cards: [
          card({
            slug: 'compost-guide', title: 'Write a compost-turning guide', type: 'docs',
            phase: 'Testing', path: 'docs/plans/2026-04-15-compost-guide.md',
            story: 'berry-patch',
          }),
        ],
      }),
      column({
        phase: 'Discovery',
        cards: [
          card({
            slug: 'pumpkin-patch', title: 'Start a pumpkin patch', type: 'feature',
            phase: 'Discovery', path: 'docs/plans/2026-06-10-pumpkin-patch.md',
          }),
        ],
      }),
    ],
  }),
  fleet: fleet(),
});

/**
 * A WHOLE SMALL ESTATE — eight cards, four sprints, every phase represented.
 *
 * `tiny-garden.browser.test.ts` is the file whose subject IS an estate: mobile
 * layout against real badge content, the sprint filter's per-option counts, and
 * which card earns a Start work button. Those counts are facts about the
 * population, so the population is stated rather than counted from a directory.
 *
 * | card | sprint | why it is here |
 * |---|---|---|
 * | `plant-tomatoes` | spring-planting | **Draft** — carries NO Start work button |
 * | `fix-leaky-hose` | spring-planting | **approved, unstarted** — the one that DOES |
 * | `drip-irrigation` | summer-harvest | the long slug's card |
 * | `strawberry-netting` | — | no sprint |
 * | `compost-guide` | — | no sprint |
 * | `pumpkin-patch` | — | no sprint |
 * | `harvest-apples` | autumn-tidy | released |
 * | `lettuce-bolted` | autumn-tidy | rejected |
 *
 * So `Spring planting` counts **2** and `No sprint` counts **3**, which is what
 * the dropdown asserts, and selecting the sprint leaves **2** of the **8**.
 *
 * The long slug is a badge-width case, not a name: at 390 px it must WRAP rather
 * than push the document wider than the viewport, and the bug it was added for
 * was horizontal page scroll on a phone.
 */
const LONG_SPRINT = 'the-great-heirloom-tomato-and-zucchini-overplanting-recovery-initiative';

const aWholeSmallEstate = (): Scenario => ({
  board: board({
    dispatch: { available: true, reason: '' },
    // THE FILTER'S OPTIONS COME FROM HERE. A sprint with no entry is not
    // offered however many cards name it, which is the union the board dropped:
    // a plan's `Sprint:` field is history and does not clear when its sprint
    // closes.
    sprints: [
      // `members` IS WHAT THE COUNTS JOIN ON, not `card.sprint`. The board
      // measured that once: 19 plans in a sprint, only 5 carrying the
      // back-reference, so joining on the card's field showed 5 of 19. A sprint
      // with a file is authoritative about who is in it.
      sprint({
        slug: 'spring-planting', title: 'Spring planting', phase: 'active',
        members: [
          { slug: 'plant-tomatoes', tier: 'must', checked: false },
          { slug: 'fix-leaky-hose', tier: 'must', checked: false },
        ],
      }),
      sprint({
        slug: LONG_SPRINT, title: LONG_SPRINT, phase: 'active',
        members: [{ slug: 'drip-irrigation', tier: 'should', checked: false }],
      }),
      sprint({ slug: 'summer-harvest', title: 'Summer harvest', phase: 'active' }),
      sprint({
        slug: 'autumn-tidy', title: 'Autumn tidy', phase: 'closed',
        members: [
          { slug: 'harvest-apples', tier: 'must', checked: true },
          { slug: 'lettuce-bolted', tier: 'must', checked: true },
        ],
      }),
    ],
    columns: [
      column({
        phase: 'Discovery',
        cards: [
          // DRAFT: `plot-dispatch.sh` refuses every phase but approved, so a
          // Start work button here could only fail.
          card({
            slug: 'plant-tomatoes', title: 'Plant heirloom tomatoes', type: 'feature',
            phase: 'Discovery', path: `docs/plans/${TOMS_FILE}`,
            sprint: 'spring-planting', story: 'berry-patch',
          }),
          card({
            slug: 'pumpkin-patch', title: 'Start a pumpkin patch', type: 'feature',
            phase: 'Discovery', path: 'docs/plans/2026-06-10-pumpkin-patch.md',
          }),
        ],
      }),
      column({
        phase: 'Development',
        cards: [
          // APPROVED AND UNSTARTED, which is what the Start button keys on —
          // never the column. `sliceSummary.eligible` opens the action menu.
          card({
            slug: 'fix-leaky-hose', title: 'Fix the leaky soaker hose', type: 'bug',
            phase: 'Development', path: 'docs/plans/2026-03-05-fix-leaky-hose.md',
            sprint: 'spring-planting', started: false,
            sliceSummary: { waves: 1, branches: 1, claimed: 0, eligible: 1, deferred: 0 },
          }),
          // The long badge's card, at the width the mobile bug was about.
          card({
            slug: 'drip-irrigation', title: 'Install drip-irrigation timers', type: 'infra',
            phase: 'Development', path: 'docs/plans/2026-05-01-drip-irrigation.md',
            sprint: LONG_SPRINT, story: 'orphan-bed',
          }),
          card({
            slug: 'strawberry-netting', title: 'Net the strawberry bed', type: 'feature',
            phase: 'Development', path: 'docs/plans/2026-04-01-strawberry-netting.md',
            story: 'berry-patch',
          }),
        ],
      }),
      column({
        phase: 'Testing',
        cards: [
          card({
            slug: 'compost-guide', title: 'Write a compost-turning guide', type: 'docs',
            phase: 'Testing', path: 'docs/plans/2026-04-15-compost-guide.md',
            story: 'berry-patch',
          }),
        ],
      }),
      column({
        phase: 'Released',
        cards: [
          card({
            slug: 'harvest-apples', title: 'Harvest the apples', type: 'feature',
            phase: 'Released', path: 'docs/plans/2026-06-01-harvest-apples.md',
            sprint: 'autumn-tidy', story: 'orchard',
          }),
          card({
            slug: 'lettuce-bolted', title: 'The lettuce bolted', type: 'feature',
            phase: 'Released', path: 'docs/plans/2026-02-20-lettuce-bolted.md',
            sprint: 'autumn-tidy',
          }),
        ],
      }),
    ],
    stories: [
      story({ slug: 'berry-patch', title: 'Pick the berry patch', status: 'active',
        path: 'docs/stories/berry-patch/STORY-berry-patch.md' }),
      story({ slug: 'orphan-bed', title: 'orphan-bed', status: 'draft', path: '' }),
      story({ slug: 'orchard', title: 'Mind the orchard', status: 'done',
        path: 'docs/stories/orchard/STORY-orchard.md' }),
    ],
  }),
  fleet: fleet(),
});

const anEmptyEstate = (): Scenario => ({ board: board(), fleet: fleet() });

/**
 * A board whose controls can act: cards to click, and the capabilities that
 * gate the clicking.
 *
 * The acting tests — `spinner`, `double-click`, `button-claims`,
 * `start-work-refusal` — copied the garden to a temp directory and started a
 * real board over it for two reasons, and only one was the payload. The other
 * was the CAPABILITY: `dispatch` and `approve` gate every control they assert
 * on, and `BoardSchema` defaults both to `{available: false}`, so a served
 * board that does not say otherwise renders the cards and no buttons.
 *
 * Stating a capability is not pretending the script exists. It says WHICH board
 * this is — the same thing the fleet payload does for a row — and the write
 * routes stay intercepted by the tests, which is where a click's effect belongs.
 *
 * The three cards are the fixture's own, titles included, so an assertion that
 * reads a title still reads the garden's words:
 *
 *   fix-leaky-hose        Approved, startable  — the Start work subject
 *   plant-tomatoes        Draft                — the Approve subject
 *   raised-beds           Approved, waved      — the multi-wave subject
 */
const aBoardThatCanAct = (): Scenario => ({
  board: board({
    dispatch: { available: true, reason: '' },
    approve: { available: true, reason: '' },
    columns: [
      column({
        phase: 'Discovery',
        cards: [card({
          slug: 'plant-tomatoes', title: 'Plant heirloom tomatoes', type: 'feature',
          phase: 'Discovery', path: `docs/plans/${TOMS_FILE}`,
          // PR #146 is the fixture plan's own, and the armed Approve button
          // names it — `merges PR #146` is what a test waits for, so the card
          // has to carry the number rather than merely be approvable.
          prs: [{ number: 146, url: 'https://github.com/tiny/garden/pull/146' }],
        })],
      }),
      column({
        phase: 'Development',
        cards: [
          card({
            slug: 'fix-leaky-hose', title: 'Fix the leaky soaker hose', type: 'bug',
            phase: 'Development', path: 'docs/plans/2026-03-05-fix-leaky-hose.md',
          }),
          card({
            slug: 'raised-beds', title: 'Rebuild the raised beds', type: 'feature',
            phase: 'Development', path: 'docs/plans/2026-08-17-raised-beds.md',
          }),
        ],
      }),
    ],
  }),
  fleet: fleet({
    rows: [
      row({
        plan: 'fix-leaky-hose', planFile: '2026-03-05-fix-leaky-hose.md',
        branch: 'bug/leaky-hose', branchUrl: `${GH}bug/leaky-hose`,
        group: 'not-started', verdict: 'eligible', wave: 'Sealing',
      }),
      row({
        plan: 'raised-beds', planFile: '2026-08-17-raised-beds.md',
        branch: 'feature/raised-beds', branchUrl: `${GH}feature/raised-beds`,
        group: 'not-started', verdict: 'eligible', wave: 'Framing',
      }),
    ],
    slices: [
      slice({
        plan: 'fix-leaky-hose', name: 'Sealing', section: 'not-started',
        branches: ['bug/leaky-hose'], verdict: 'eligible', complete: false,
      }),
      slice({
        plan: 'raised-beds', name: 'Framing', section: 'not-started',
        branches: ['feature/raised-beds'], verdict: 'eligible', complete: false,
      }),
    ],
  }),
});

/**
 * EVERY DELIVERY SECTION, EACH WITH CONTENT — the state the Delivery tab's
 * screenshot test opens, so one page shows every section and header group.
 *
 * | what | fills | from |
 * |---|---|---|
 * | `changeset-release/main` | the Release group's slot and the *Approve release* to-do | a `release` row |
 * | `bed-a`, `bed-b` | Release delivery | merged one-slice plans in the reader's Active sprint |
 * | `feature/ready-for-review` | You › Blocks delivery | green CI, review pending, `autoReview: false` |
 * | `feature/which-mulch` | You › Blocks delivery, Fleet › Blocked | a `PLOT-BLOCKED` question and a `waiting` agent |
 * | `feature/herb-spiral` | You › Input to the fleet | a Design-phase row |
 * | `scratch/old-trellis` | You › Unblock | a loose branch: no plan, no desk, no agent |
 * | `feature/rain-barrel` | Work items › At a gate, Fleet › Blocked | an open PR with CI pending |
 * | `feature/seed-trays` | Work items › Being built, Fleet › Working | a claimed branch with a running agent |
 * | `feature/cold-frame` | Work items › Queued | an open, unclaimed slice |
 * | `s-free` | Fleet › Free | a running agent with no branch |
 * | `machine` | the Machine line, amber | `tight` headroom and a host bucket at 8% |
 * | tickets 41, 42 | Tickets | `issueAnswer: 'answered'`, both assigned to the reader |
 *
 * The header's Release group reads the release scope and not the my-sprint scope:
 * the my-sprint scope needs the *My sprint* chip, which is a click and not a payload. The bucket keeps 400
 * requests rather than 0, because an exhausted window blocks every running loop
 * agent on the rate limit and empties Fleet › Working.
 */
const everyDeliverySection = (): Scenario => {
  const ME = 'gardener';
  const PR = 'https://github.com/tiny/garden/pull/';
  type Pr = NonNullable<NonNullable<Parameters<typeof row>[0]>['pr']>;
  const openPr = (number: number, over: Partial<Pr> = {}): Pr => ({
    number, url: `${PR}${number}`, draft: false, state: 'green', open: true, ...over,
  });
  const deliveredSprint = {
    slug: 'spring-planting', title: 'Spring planting', release: '', timebox: 'none' as const, timeboxLabel: '',
    ownerHandle: ME,
    counts: { total: 2, open: 0, wip: 0, done: 2, withdrawn: 0 },
    members: ['bed-a', 'bed-b'].map((slug) => ({ slug, text: '', tier: 'must' as const, checked: false, known: true })),
  };
  // A MERGED ONE-SLICE PLAN is what Release delivery lists; it needs no row.
  const merged = (plan: string) =>
    slice({ plan, name: 'Beds', branches: [], verdict: 'complete', section: 'done', complete: true, planSliceCount: 1, merge: 'merged' });
  const tickets = [
    { number: 41, title: 'Slugs eat the lettuce seedlings', url: 'https://github.com/tiny/garden/issues/41', assignees: [ME], status: 'open', ageMinutes: 90 },
    { number: 42, title: 'Compost bin lid will not close', url: 'https://github.com/tiny/garden/issues/42', assignees: [ME], status: 'open', ageMinutes: 600 },
  ];
  const rows = [
    row({
      kind: 'release', version: '2.7.0', plan: '', planFile: '', wave: '', state: 'open', group: 'waiting-on-you',
      branch: 'changeset-release/main', branchUrl: `${GH}changeset-release/main`, ageMinutes: 12,
      pr: openPr(300, {
        headSha: 'abc1230', checksSha: 'abc1230', ciChecks: 'green',
        plotReview: 'success', plotReviewSha: 'abc1230', plotReviewJudged: 'success', plotReviewCheckedSha: 'abc1230',
      }),
    }),
    row({
      branch: 'feature/ready-for-review', plan: 'review-plan', planFile: '2026-11-01-review-plan.md', wave: 'Review', state: 'wip', group: 'waiting-on-you',
      branchUrl: `${GH}feature/ready-for-review`, ageMinutes: 5,
      pr: openPr(131, { ciChecks: 'green', plotReview: 'pending' }),
    }),
    // THE QUESTION is what places it; the agent that asked it waits, so Fleet shows it blocked.
    row({
      branch: 'feature/which-mulch', plan: 'mulch-plan', planFile: '2026-11-01-mulch-plan.md', wave: 'Mulch', state: 'wip', group: 'waiting-on-you',
      branchUrl: `${GH}feature/which-mulch`, ageMinutes: 40,
      question: { firstLine: 'Bark or straw mulch for the paths?', askedAt: new Date(Date.now() - 40 * 60_000).toISOString() },
    }),
    row({
      branch: 'feature/herb-spiral', plan: 'herb-spiral', planFile: '2026-11-01-herb-spiral.md', wave: 'Spiral', phase: 'Design', planState: 'design', state: 'open', group: 'not-started',
      branchUrl: `${GH}feature/herb-spiral`, ageMinutes: 300,
    }),
    // LOOSE: no plan names it, and `desk: false` says no worktree holds it.
    row({
      kind: 'branch', branch: 'scratch/old-trellis', plan: '', planFile: '', wave: '', state: 'open', group: 'not-started',
      branchUrl: `${GH}scratch/old-trellis`, ageMinutes: 4000, desk: false, worker: 'none',
    }),
    row({
      branch: 'feature/rain-barrel', plan: 'rain-barrel', planFile: '2026-11-01-rain-barrel.md', wave: 'Barrel', state: 'wip', group: 'working',
      branchUrl: `${GH}feature/rain-barrel`, ageMinutes: 20, worker: 'running',
      pr: openPr(140, { state: 'pending', ciChecks: 'pending' }),
    }),
    row({
      branch: 'feature/seed-trays', plan: 'seed-trays', planFile: '2026-11-01-seed-trays.md', wave: 'Trays', state: 'wip', group: 'working',
      branchUrl: `${GH}feature/seed-trays`, ageMinutes: 15, worker: 'running',
    }),
    row({
      branch: 'feature/cold-frame', plan: 'cold-frame', planFile: '2026-11-01-cold-frame.md', wave: 'Frame', state: 'open', group: 'not-started',
      branchUrl: `${GH}feature/cold-frame`, ageMinutes: 60,
    }),
  ];
  return {
    board: board({
      server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME, people: { [ME]: ME } },
      dispatch: { available: true, reason: '' },
      columns: [
        column({
          phase: 'Development',
          cards: ['review-plan', 'mulch-plan', 'rain-barrel', 'seed-trays', 'cold-frame'].map((slug) =>
            card({ slug, title: slug, phase: 'Development', path: `docs/plans/2026-11-01-${slug}.md` })),
        }),
      ],
    }),
    fleet: fleet({
      rows,
      slices: [merged('bed-a'), merged('bed-b')],
      // THE REGISTRY IS STATED, because two of its agents have no working row to derive from.
      agents: [
        agent({ session: 's-rain-barrel', branch: 'feature/rain-barrel', worktree: '/wt/plot-wt-rain-barrel', state: 'running' }),
        agent({ session: 's-seed-trays', branch: 'feature/seed-trays', worktree: '/wt/plot-wt-seed-trays', state: 'running' }),
        agent({ session: 's-which-mulch', branch: 'feature/which-mulch', worktree: '/wt/plot-wt-which-mulch', state: 'waiting' }),
        agent({ session: 's-free', branch: '', worktree: '', state: 'running' }),
      ],
      autoReview: false,
      sprints: [deliveredSprint],
      machine: {
        headroom: 'tight', load1: 7.8, cores: 8,
        host: { connector: 'github', buckets: [{ bucket: 'core', limit: 5000, remaining: 400, resetAt: Date.now() + 30 * 60_000 }] },
      },
      issueAnswer: 'answered',
      issues: tickets,
      // `host-login` lets the reader's own login match an assignee, so both tickets read as theirs.
      waiting: { tickets, shown: tickets.length, hidden: 0, unassigned: 0, assignedToOthers: 0, complete: true, notice: null, source: { service: 'github', match: 'host-login' } },
    }),
  };
};

/**
 * A PLAN WITH TWENTY SLICES: `every-delivery-section` with a third sprint plan, `bed-long`, whose 20 slices are 6 merged and
 * 14 not started. Above 12 counted slices its Slices cell draws one proportional fill per state, inside its column.
 */
const aPlanWithTwentySlices = (): Scenario => {
  const base = everyDeliverySection();
  const LONG = 'bed-long';
  const sprints = base.fleet.sprints!.map((sp) => ({
    ...sp,
    counts: { ...sp.counts, total: sp.counts.total + 1 },
    members: [...sp.members, { slug: LONG, text: '', tier: 'must' as const, checked: false, known: true }],
  }));
  const long = Array.from({ length: 20 }, (_, i) => (i < 6
    ? slice({ plan: LONG, name: `Row ${i + 1}`, branches: [], verdict: 'complete', section: 'done', complete: true, planSliceCount: 20, merge: 'merged' })
    : slice({ plan: LONG, name: `Row ${i + 1}`, branches: [`feature/long-row-${i + 1}`], verdict: 'eligible', section: 'not-started', complete: false, planSliceCount: 20 })));
  // A not-started slice is read from its row; without one it reads `unread` and falls outside the count.
  const rows = Array.from({ length: 14 }, (_, i) => row({
    branch: `feature/long-row-${i + 7}`, plan: LONG, planFile: `2026-11-01-${LONG}.md`, wave: `Row ${i + 7}`, state: 'open', group: 'not-started',
    branchUrl: `${GH}feature/long-row-${i + 7}`, ageMinutes: 60,
  }));
  return { ...base, fleet: { ...base.fleet, sprints, rows: [...base.fleet.rows, ...rows], slices: [...base.fleet.slices, ...long] } };
};

/**
 * A SPRINT THAT DELIVERS AND FINDS: one Active sprint whose plan `bed-c` names ticket #51, opened PR #160 and holds a
 * refuted claim on #53. The tracker holds #51, the review finding #52 on PR #160 and #53, so the Tickets section's
 * Delivered by the sprint group shows #51 and Found during the sprint shows #52 and #53. No ticket waits for a plan.
 */
const aSprintThatDeliversAndFinds = (): Scenario => {
  const ME = 'gardener';
  const ISSUES = 'https://github.com/tiny/garden/issues/';
  const ticketRow = (number: number, title: string) => ({
    kind: 'ticket' as const, number: String(number), title, url: `${ISSUES}${number}`, ageMinutes: 30,
    status: 'open', statusCategory: 'To Do', assignees: [ME], state: 'open' as const, complete: true,
  });
  const summerSprint = {
    slug: 'summer-beds', title: 'Summer beds', release: '', timebox: 'none' as const, timeboxLabel: '', ownerHandle: ME,
    counts: { total: 1, open: 1, wip: 0, done: 0, withdrawn: 0 },
    members: [{ slug: 'bed-c', text: '', tier: 'must' as const, checked: false, known: true }],
  };
  return {
    board: board({
      server: { restartCommand: 'pnpm board', port: 4711, branch: 'main', repo: 'garden', hostUser: ME, people: { [ME]: ME } },
      columns: [
        column({
          phase: 'Development',
          cards: [card({
            slug: 'bed-c', title: 'Bed C', phase: 'Development', path: 'docs/plans/2026-11-01-bed-c.md',
            issues: ['51'], prs: [{ number: 160, url: 'https://github.com/tiny/garden/pull/160' }], refutedIssues: ['53'],
          })],
        }),
      ],
    }),
    fleet: fleet({
      rows: [],
      sprints: [summerSprint],
      issueAnswer: 'answered',
      issues: [],
      planTicketRows: [
        ticketRow(51, 'Water the new bed'),
        ticketRow(52, 'plot-review: findings on PR #160'),
        ticketRow(53, 'The bed drains too fast'),
      ],
      ticketPlans: { 51: [{ slug: 'bed-c', title: 'Bed C', story: '', state: 'approved', total: 1, merged: 0 }] },
      waiting: { tickets: [], shown: 0, hidden: 0, unassigned: 0, assignedToOthers: 0, complete: true, notice: null, source: { service: 'github', match: 'host-login' } },
    }),
  };
};

/**
 * THE BOARD AT PHONE WIDTH — the shapes the live board had on 2026-12-06 and
 * the older scenarios lack.
 *
 * `the-board-fits-a-phone.browser.test.ts` measures edges at 320 and 375 px
 * against this state. Each slice of `the-board-fits-a-phone-screen` adds the
 * shapes its own case needs, so the scenario grows with the test file.
 *
 * | card | phase | why it is here |
 * |---|---|---|
 * | `phone-design-plan` | Design | a 60-character title, six slices, a release line |
 * | `phone-delivered-plan` | Testing | the same shapes on a Delivered plan |
 *
 * The release line comes from the sprint's `Release:`. `card()` computes facts
 * with no sprints, so `withSprintFacts` recomputes them against this sprint.
 * `every-delivery-section` and `a-whole-small-estate` stay as they are: tests
 * count their rows.
 */
const PHONE_SPRINT = sprint({
  slug: 'plot-runs-axsy-unattended', title: 'Plot runs axsy unattended', phase: 'active', release: '2.42.0',
  members: [
    { slug: 'phone-design-plan', tier: 'must', checked: false },
    { slug: 'phone-delivered-plan', tier: 'must', checked: true },
  ],
});

const SIX_SLICES = { slices: 6, branches: 6, claimed: 0, eligible: 0, deferred: 0 };

const withSprintFacts = (over: Parameters<typeof card>[0]): ReturnType<typeof card> => {
  const built = card(over);
  return { ...built, facts: planFactsOf(built, { state: stateFor(over ?? {}), sprints: [PHONE_SPRINT] }) };
};

const PHONE_GH = 'https://github.com/tiny/garden/tree/';
const PHONE_PR = 'https://github.com/tiny/garden/pull/';

/** The Release delivery plan of the scenario: a 40-character slug, so its name fills the row's first line. */
const PHONE_RELEASE_PLAN = 'a-release-plan-row-takes-two-phone-lines';

/**
 * The Delivery shapes, each long enough to pass a 375 px card on `main` before the fix:
 *
 * | branch | section | shape |
 * |---|---|---|
 * | `feature/the-review-arm-reads-the-index` | You | an open PR whose review waits |
 * | `bug/delivery-content-stays-in-its-card` | Work items, Fleet | two status pills, and an agent whose plan line carries the sprint pill |
 * | `bug/main-repair-0a4fed7b6afc` | Work items | an open PR on an unsegmented branch link |
 * | `bug/a-release-plan-row-takes-two-lines` | Work items | a claim held elsewhere: two long status pills |
 * | `bug/the-release-row-keeps-two-lines` | Release delivery | a plan with a 40-character slug, an owner and a non-empty strip |
 */
const PHONE_DELIVERY_ROWS = () => [
  row({
    branch: 'feature/the-review-arm-reads-the-index', plan: 'phone-review-plan', planFile: '2026-12-06-phone-review-plan.md',
    wave: 'Review arm', state: 'wip', group: 'waiting-on-you', branchUrl: `${PHONE_GH}feature/the-review-arm-reads-the-index`, ageMinutes: 5,
    pr: { number: 3961, url: `${PHONE_PR}3961`, draft: false, state: 'green', open: true, ciChecks: 'green', plotReview: 'pending' },
  }),
  row({
    branch: 'bug/delivery-content-stays-in-its-card', plan: 'the-board-fits-a-phone-screen', planFile: '2026-12-06-the-board-fits-a-phone-screen.md',
    wave: 'Card edges', state: 'wip', group: 'working', worker: 'running', sprint: PHONE_SPRINT.slug, localAhead: 3,
    branchUrl: `${PHONE_GH}bug/delivery-content-stays-in-its-card`, ageMinutes: 15,
  }),
  row({
    kind: 'pr', branch: 'bug/main-repair-0a4fed7b6afc', plan: '', planFile: '', wave: '', state: 'open', group: 'waiting-on-you',
    branchUrl: `${PHONE_GH}bug/main-repair-0a4fed7b6afc`, ageMinutes: 40,
    pr: { number: 3962, url: `${PHONE_PR}3962`, draft: false, state: 'pending', open: true, ciChecks: 'pending', plotReview: 'pending' },
  }),
  row({
    branch: 'bug/a-release-plan-row-takes-two-lines', plan: 'the-board-fits-a-phone-screen', planFile: '2026-12-06-the-board-fits-a-phone-screen.md',
    wave: 'Release rows', state: 'wip', group: 'not-started', worker: 'elsewhere', quietKind: 'orphaned-claim',
    branchUrl: `${PHONE_GH}bug/a-release-plan-row-takes-two-lines`, ageMinutes: 2900,
  }),
  row({
    branch: 'bug/the-release-row-keeps-two-lines', plan: PHONE_RELEASE_PLAN, planFile: `2026-12-06-${PHONE_RELEASE_PLAN}.md`,
    wave: 'Second line', state: 'wip', group: 'working', worker: 'running', assignee: 'jwloka',
    branchUrl: `${PHONE_GH}bug/the-release-row-keeps-two-lines`, ageMinutes: 20,
  }),
];

/** The slices of `PHONE_RELEASE_PLAN`: one merged and one open, so the plan's strip is not empty. */
const PHONE_RELEASE_SLICES = () => [
  slice({ plan: PHONE_RELEASE_PLAN, name: 'First line', branches: ['bug/the-release-row-takes-its-name'], verdict: 'complete', section: 'done', complete: true, merge: 'merged' }),
  slice({ plan: PHONE_RELEASE_PLAN, name: 'Second line', branches: ['bug/the-release-row-keeps-two-lines'], verdict: 'eligible', section: 'working', complete: false, merge: 'open' }),
];

// The Discovery shapes: one story per lane, the Draft one with a `status-behind` alert and work 60/62.
const PHONE_STORIES = () => {
  const behind = story({
    slug: 'the-board-fits-a-phone-screen', title: 'The board fits a phone screen at any text size and any theme', status: 'draft',
    path: 'docs/stories/the-board-fits-a-phone-screen/STORY-the-board-fits-a-phone-screen.md',
    plans: Array.from({ length: 62 }, (_, i) => ({ slug: `phone-${i}`, title: `Phone plan ${i}`, phase: i < 60 ? 'delivered' : 'approved' })),
  });
  const active = story({ slug: 'the-fleet-runs-unattended', title: 'The fleet runs unattended through a whole sprint', status: 'active' });
  const done = story({ slug: 'plot-runs-on-node-26', title: 'Plot runs as TypeScript on Node 26', status: 'done' });
  return {
    stories: [behind, active, done],
    storyLanes: [{ lane: 'Draft' as const, stories: [behind] }, { lane: 'Active' as const, stories: [active] }, { lane: 'Done' as const, stories: [done] }],
  };
};

// A ticket whose title is 60 characters long.
const PHONE_TICKETS = () => withTicketFacts({
  open: [{
    id: '4012', title: 'The story lanes squeeze into three narrow columns on a phone', url: 'https://github.com/tiny/garden/issues/4012',
    createdAt: new Date(Date.now() - 90 * 60_000).toISOString(), body: null, status: 'Open', statusCategory: 'To Do', closedAt: null, type: null, owner: null, assignees: [], source: null,
  }],
  'in-progress': [],
  done: [],
  moreCount: 0,
});

const theBoardAtPhoneWidth = (): Scenario => ({
  board: board({
    ...PHONE_STORIES(),
    tickets: PHONE_TICKETS(),
    issueUrlBase: 'https://github.com/tiny/garden/issues/',
    issueAnswer: 'answered',
    sprints: [PHONE_SPRINT],
    columns: [
      column({
        phase: 'Design',
        cards: [
          withSprintFacts({
            slug: 'phone-design-plan', title: 'The board fits a phone screen at any text size and any theme',
            type: 'bug', phase: 'Design', path: 'docs/plans/2026-12-06-phone-design-plan.md',
            sprint: PHONE_SPRINT.slug, sliceSummary: SIX_SLICES,
          }),
        ],
      }),
      column({
        phase: 'Testing',
        cards: [
          withSprintFacts({
            slug: 'phone-delivered-plan', title: 'Plot runs as TypeScript on Node 26 with every helper bundled',
            type: 'infra', phase: 'Testing', path: 'docs/plans/2026-12-06-phone-delivered-plan.md',
            sprint: PHONE_SPRINT.slug, sliceSummary: SIX_SLICES,
          }),
        ],
      }),
    ],
  }),
  fleet: fleet({ rows: PHONE_DELIVERY_ROWS(), slices: PHONE_RELEASE_SLICES() }),
});

/**
 * The catalogue itself.
 *
 * Each entry is a FUNCTION, so every `open()` gets a fresh payload and one
 * test's override cannot reach another's. A shared frozen object would be
 * cheaper and would couple every test in the suite to whichever ran first.
 *
 * ## Reading the list
 *
 * Two families, and a name says which it is in. The FLEET states — `a-done-wave`
 * through `one-row-per-kind` — describe an estate; the BOARD state describes
 * what the Plans tab shows. `an-empty-estate` is both, and is what a fresh repo
 * looks like.
 *
 * ## The ratio gate reads this list against the tests that use it
 *
 * The plan makes the count a gate: after the second migrating slice, if the
 * average test overrides more than half the payload, these names mean nothing
 * and the catalogue is re-cut before the third slice starts. That measurement
 * needs the overrides VISIBLE PER TEST — `open('a-full-estate', { over: … })`
 * at the call site, never folded into a local helper that hides how much of the
 * state a test replaced.
 */
export const SCENARIOS = {
  'a-done-wave': aDoneSlice,
  'an-eligible-wave': anEligibleSlice,
  'a-full-estate': aFullEstate,
  'an-estate-that-cannot-act': anEstateThatCannotAct,
  'a-plan-in-waves': aPlanInSlices,
  'one-row-per-kind': oneRowPerKind,
  'a-board-that-can-act': aBoardThatCanAct,
  'a-board-of-plans': aBoardOfPlans,
  'ten-rows-one-kind-each': tenRowsOneKindEach,
  'a-story-with-and-without-a-file': aStoryWithAndWithoutAFile,
  'a-whole-small-estate': aWholeSmallEstate,
  'an-empty-estate': anEmptyEstate,
  'every-delivery-section': everyDeliverySection,
  'a-plan-with-twenty-slices': aPlanWithTwentySlices,
  'a-sprint-that-delivers-and-finds': aSprintThatDeliversAndFinds,
  'the-board-at-phone-width': theBoardAtPhoneWidth,
} satisfies Record<string, () => Scenario>;

/** Every name the catalogue serves. */
export type ScenarioName = keyof typeof SCENARIOS;

/**
 * Build a named scenario, with optional overrides applied to the top-level
 * payloads.
 *
 * The override is deliberately SHALLOW and deliberately typed as the parsed
 * payloads: a test that wants a different row list supplies one built from the
 * same `row()` builder, rather than patching a field into a payload nobody
 * re-validates. Deep-merging would let a test write a shape the schema has never
 * seen, which is the drift this catalogue exists to stop.
 */
export const scenario = (
  name: ScenarioName,
  over: Partial<Scenario> = {},
): Scenario => {
  const built = SCENARIOS[name]();
  return { board: over.board ?? built.board, fleet: over.fleet ?? built.fleet };
};
