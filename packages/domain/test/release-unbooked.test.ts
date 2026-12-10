import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { Finding } from '../src/entities/finding.js';
import type { ReleaseChangeset } from '../src/rules/release-prepare.js';
import {
  releaseOwes,
  releaseScope,
  releaseScopeSprintOf,
  sprintStatusField,
  type ReleaseScopePlan,
  type ReleaseScopeSprint,
} from '../src/rules/release-scope.js';
import {
  RELEASE_UNBOOKED_BRANCH,
  releaseUnbooked,
  releaseUnbookedDiff,
  releaseUnbookedEvidence,
  releaseUnbookedOfEvidence,
  releaseUnbookedShown,
  type ReleaseUnbooked,
  type ReleaseUnbookedReadings,
} from '../src/rules/release-unbooked.js';
import { releaseFinish, type ScopePlan } from '../src/workflows/release-finish.js';

// The repository as `v2.36.0` (d9d5e9229) left it: both sprints naming
// `Release: 2.36.0`, the 74 changesets the release merge removed, and the
// phase of every plan they name, all read at the tag.
const FIXTURE = join(import.meta.dirname, 'fixtures', 'release-2-36-0');
const SPRINT_FILES = ['2026-W47-triggers-and-connectors.md', '2026-W47-delivery-ui-polish.md'];
const fixtureSprints = (): ReleaseScopeSprint[] =>
  SPRINT_FILES.map((name) => releaseScopeSprintOf(`docs/sprints/${name}`, readFileSync(join(FIXTURE, name), 'utf8')));
const fixtureShipped = (): ReleaseChangeset[] => JSON.parse(readFileSync(join(FIXTURE, 'changesets.json'), 'utf8'));
const fixturePlans = (): ScopePlan[] => JSON.parse(readFileSync(join(FIXTURE, 'plans.json'), 'utf8'));

const SPRINT_DELIVERED = [
  'delivery-link-tuples-everywhere',
  'every-delivery-section-folds',
  'folded-sections-summarise-visually',
  'delivery-tab-has-one-header',
  'delivery-rows-act-from-one-place',
  'tickets-show-what-the-sprint-delivers-and-found',
  'delivery-activity-has-three-signals',
  'delivery-sections-count-alike',
  'templates-show-named-identifiers',
];

const fixture = (over: Partial<ReleaseUnbookedReadings> = {}): ReleaseUnbookedReadings => ({
  tag: { tag: 'v2.36.0', date: '2026-11-23' },
  sprints: fixtureSprints(),
  plans: fixturePlans(),
  shipped: fixtureShipped(),
  tagSlices: new Map(),
  ...over,
});

const plan = (slug: string, over: Partial<ReleaseScopePlan> = {}): ReleaseScopePlan => ({
  slug,
  file: `docs/plans/2026-11-01-${slug}.md`,
  phase: 'delivered',
  releasedRecord: '',
  ...over,
});

const sprint = (over: Partial<ReleaseScopeSprint> = {}): ReleaseScopeSprint => ({
  slug: 'w47',
  state: 'Closed',
  start: '2026-11-11',
  release: '2.36.0',
  slugs: ['a'],
  tiers: {},
  openItems: [],
  ...over,
});

describe('releaseUnbooked — the 2.36.0 release', () => {
  it('reads both sprints that name the version and names the plans each owes', () => {
    const sprints = fixtureSprints();
    expect(sprints.map((s) => [s.slug, s.state, s.release])).toEqual([
      ['triggers-and-connectors', 'Closed', '2.36.0'],
      ['delivery-ui-polish', 'Active', '2.36.0'],
    ]);
    const out = releaseUnbooked(fixture());
    if (out === 'none' || out === 'unaskable') throw new Error(out);
    expect(out.version).toBe('v2.36.0');
    expect(out.sprintOpen).toBe('delivery-ui-polish');
    // The closed sprint's two plans were Released in v2.34.0 and owe nothing.
    expect(out.plans).not.toContain('bitbucket-and-jira-read-in-process');
    expect(out.plans.slice(0, SPRINT_DELIVERED.length)).toEqual(SPRINT_DELIVERED);
    // A plan a changeset names outside both sprints, Delivered at the tag.
    expect(out.plans).toContain('the-controller-gate-reads-every-command-segment');
    // A named plan that read Approved at the tag is not counted.
    expect(out.plans).not.toContain('fleet-state-is-read-whole-and-from-one-home');
    expect(out.plans).toHaveLength(21);
  });

  it('counts a closed sprint of the version as scope', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [sprint({ slugs: ['a'] }), sprint({ slug: 'w48', state: 'Active', release: '2.36.1', slugs: ['b'] })],
      plans: [plan('a'), plan('b')],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: ['a'], sprintOpen: null, sprintHeld: null });
  });

  it('counts a docs-type plan that only a removed changeset names', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [sprint({ slugs: [] })],
      plans: [{ ...plan('docs-only'), type: 'docs' } as ReleaseScopePlan],
      shipped: [{ file: 'docs-only.md', plan: 'docs/plans/2026-11-01-docs-only.md' }],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: ['docs-only'], sprintOpen: null, sprintHeld: null });
  });

  it('answers none for a fully booked release', () => {
    const plans = fixturePlans().map((p) =>
      p.phase === 'delivered' ? { ...p, phase: 'released', releasedRecord: '2026-11-23, v2.36.0' } : p,
    );
    const sprints = fixtureSprints().map((s) => ({ ...s, state: 'Closed' }));
    expect(releaseUnbooked(fixture({ plans, sprints }))).toBe('none');
  });

  it('answers none where the repository holds no release tag', () => {
    expect(releaseUnbooked(fixture({ tag: 'none' }))).toBe('none');
  });

  it('answers an open sprint with no plan owed', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [sprint({ state: 'Active', slugs: [] })],
      plans: [],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null });
  });

  it('names the open sprint and its unfinished Must plans as sprintHeld, with nothing owed', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [
        sprint({ state: 'Active', slugs: ['m1', 'done', 'm2', 's1'], tiers: { m1: 'must', done: 'must', m2: 'must', s1: 'should' } }),
      ],
      plans: [
        plan('m1', { phase: 'approved' }),
        plan('done', { phase: 'released', releasedRecord: '2026-11-20, v2.35.0' }),
        plan('s1', { phase: 'approved' }),
      ],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: { slug: 'w47', musts: ['m1', 'm2'] } });
  });

  it('names an unticked Must item with no plan as [<text>] in sprintHeld, where it alone holds the sprint', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [
        sprint({
          state: 'Active',
          slugs: ['done'],
          tiers: { done: 'must' },
          openItems: [{ tier: 'must', text: 'A second person runs the run sheet' }],
        }),
      ],
      plans: [plan('done', { phase: 'released', releasedRecord: '2026-11-23, v2.36.0' })],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({
      version: 'v2.36.0',
      plans: [],
      sprintOpen: 'w47',
      sprintHeld: { slug: 'w47', musts: ['[A second person runs the run sheet]'] },
    });
  });

  it('holds nothing where only an unticked Should item with no plan is open', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [sprint({ state: 'Active', slugs: [], tiers: {}, openItems: [{ tier: 'should', text: 'tidy the docs' }] })],
      plans: [],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null });
  });

  it('holds nothing where only a Should or Could plan of the open sprint is unfinished', () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [sprint({ state: 'Active', slugs: ['s1', 'c1'], tiers: { s1: 'should', c1: 'could' } })],
      plans: [plan('s1', { phase: 'approved' }), plan('c1', { phase: 'draft' })],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null });
  });

  it("reads the open sprint's own Must plans, never a closed sibling's", () => {
    const out = releaseUnbooked({
      tag: { tag: 'v2.36.0', date: '2026-11-23' },
      sprints: [
        sprint({ slug: 'sibling', state: 'Closed', slugs: ['left'], tiers: { left: 'must' } }),
        sprint({ slug: 'w47', state: 'Active', slugs: ['ok'], tiers: { ok: 'must' } }),
      ],
      plans: [plan('left', { phase: 'approved' }), plan('ok', { phase: 'released', releasedRecord: '2026-11-23, v2.36.0' })],
      shipped: [],
      tagSlices: new Map(),
    });
    expect(out).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null });
  });

  it.each(['tag', 'sprints', 'plans', 'shipped'] as const)('answers unaskable where the %s read failed', (read) => {
    expect(releaseUnbooked(fixture({ [read]: 'unaskable' }))).toBe('unaskable');
  });
});

// The repository as `v2.37.0` (a55df0f41) left it: no sprint names 2.37.0 and
// the active sprint names 2.38.0.
describe('releaseUnbooked — the 2.37.0 release', () => {
  const AT = join(import.meta.dirname, 'fixtures', 'release-2-37-0');
  const SPRINT = '2026-W47-plot-describes-itself.md';

  it('names the 10 changeset-named plans and no open sprint', () => {
    const answer = releaseUnbooked({
      tag: { tag: 'v2.37.0', date: '2026-11-27' },
      sprints: [releaseScopeSprintOf(`docs/sprints/${SPRINT}`, readFileSync(join(AT, SPRINT), 'utf8'))],
      plans: JSON.parse(readFileSync(join(AT, 'plans.json'), 'utf8')),
      shipped: JSON.parse(readFileSync(join(AT, 'changesets.json'), 'utf8')),
      tagSlices: new Map(),
    });
    if (typeof answer === 'string') throw new Error(answer);
    expect(answer.plans).toHaveLength(10);
    expect(answer.sprintOpen).toBeNull();
  });
});

describe('releaseUnbooked — the tag arm', () => {
  const HELD = 'a-held-board-shows-the-indexed-tickets';
  const AT = join(import.meta.dirname, 'fixtures', 'release-2-37-0');
  const held: ReleaseScopePlan = { slug: HELD, file: `docs/plans/2026-11-25-${HELD}.md`, phase: 'delivered', releasedRecord: '' };
  const inTag = {
    references: [{ reference: { repo: '', number: 3709 }, deferred: false }],
    merges: [{ number: 3709, mergeCommit: 'm3709', mergedAt: '2026-11-26T10:00:00Z', containingTags: ['v2.37.0'] }],
    foreignCommit: false,
  };
  const at = (tagSlices: ReleaseUnbookedReadings['tagSlices']): ReleaseUnbookedReadings => ({
    tag: { tag: 'v2.37.0', date: '2026-11-27' },
    sprints: [],
    plans: [...JSON.parse(readFileSync(join(AT, 'plans.json'), 'utf8')), held],
    shipped: JSON.parse(readFileSync(join(AT, 'changesets.json'), 'utf8')),
    tagSlices,
  });

  it('names the #3709 plan that no changeset names, last', () => {
    const answer = releaseUnbooked(at(new Map([[HELD, inTag]])));
    if (typeof answer === 'string') throw new Error(answer);
    expect(answer.plans).toHaveLength(11);
    expect(answer.plans.at(-1)).toBe(HELD);
  });

  it('answers the changeset scope, not unaskable, where the tag reading failed', () => {
    const answer = releaseUnbooked(at('unaskable'));
    if (typeof answer === 'string') throw new Error(answer);
    expect(answer.plans).toHaveLength(10);
  });
});

describe('releaseUnbooked and releaseFinish — one scope', () => {
  it('name the same plans for the same readings', () => {
    const r = fixture();
    const out = releaseUnbooked(r);
    if (out === 'none' || out === 'unaskable') throw new Error(out);
    const sprints = fixtureSprints().map((s) => ({
      ...s,
      file: `docs/sprints/2026-W47-${s.slug}.md`,
      link: s.state === 'Closed' ? '' : `docs/sprints/active/${s.slug}.md`,
    }));
    const finish = releaseFinish(
      { caller: 'person', version: '2.36.0', tagExists: true, tagDate: '2026-11-23', plans: fixturePlans(), shipped: fixtureShipped(), sprints, tagSlices: new Map() },
      { on: '2026-11-24' },
    );
    if (finish.outcome === 'refused') throw new Error(finish.detail);
    expect(finish.detail.booked).toEqual(out.plans);
    expect(finish.detail.closeSprint?.slug).toBe(out.sprintOpen);
  });

  it('name the same narrowed sprint plans where the tag holds one back', () => {
    const row = (number: number, tags: readonly string[], mergeCommit = `m${number}`) => ({
      references: [{ reference: { repo: '', number }, deferred: false }],
      merges: [{ number, mergeCommit, mergedAt: mergeCommit === '' ? '' : '2026-11-20T00:00:00Z', containingTags: tags }],
      foreignCommit: false,
    });
    const tagSlices = new Map([['a', row(1, ['v2.36.0'])], ['late', row(2, ['v2.37.0'])], ['sq', row(3, [], '')]]);
    const plans = [plan('a'), plan('late'), plan('sq')];
    const w47 = sprint({ slugs: ['a', 'late', 'sq'] });
    const out = releaseUnbooked({ tag: { tag: 'v2.36.0', date: '2026-11-23' }, sprints: [w47], plans, shipped: [], tagSlices });
    expect(out).toEqual({ version: 'v2.36.0', plans: ['a', 'sq'], sprintOpen: null, sprintHeld: null });
    const finish = releaseFinish(
      {
        caller: 'person',
        version: '2.36.0',
        tagExists: true,
        tagDate: '2026-11-23',
        plans: plans.map((p) => ({ ...p, type: 'bug' })),
        shipped: [],
        sprints: [{ ...w47, file: 'docs/sprints/2026-W47-w47.md', link: '' }],
        tagSlices,
      },
      { on: '2026-11-24' },
    );
    if (finish.outcome === 'refused') throw new Error(finish.detail);
    expect(finish.detail.booked).toEqual(['a', 'sq']);
    expect(finish.detail.notes).toEqual([
      'booked: a (sprint), sq (sprint, unproven by the tag).',
      'in the sprint and not in the tag: late (outside).',
    ]);
  });
});

describe('releaseUnbookedDiff — the channel slot', () => {
  const NOW = '2026-11-24T10:00:00.000Z';
  const owed = { version: 'v2.36.0', plans: ['a', 'b'], sprintOpen: null, sprintHeld: null };

  it('publishes an owed release once and not again with the same evidence', () => {
    const first = releaseUnbookedDiff([], owed, NOW);
    expect(first.publish).toEqual([
      {
        monitor: 'ReleaseMonitor',
        branch: RELEASE_UNBOOKED_BRANCH,
        worktree: '',
        finding: 'release unbooked',
        since: NOW,
        evidence: 'v2.36.0: 2 plan(s) unbooked (a, b)',
        measuredAt: NOW,
      },
    ]);
    expect(releaseUnbookedDiff(first.publish, owed, NOW)).toEqual({ publish: [], clear: [] });
  });

  it('retracts a held finding on none, and touches nothing on unaskable', () => {
    const held: Finding[] = [...releaseUnbookedDiff([], owed, NOW).publish];
    expect(releaseUnbookedDiff(held, 'unaskable', NOW)).toEqual({ publish: [], clear: [] });
    const { clear } = releaseUnbookedDiff(held, 'none', NOW);
    expect(clear).toMatchObject([{ monitor: 'ReleaseMonitor', finding: 'clear' }]);
    expect(releaseUnbookedDiff([], 'none', NOW)).toEqual({ publish: [], clear: [] });
  });
});

describe('releaseScope — the sprints and plans of a release', () => {
  it('admits an open unnamed sprint that starts on or before the tag date, or has no start', () => {
    const sprints = [
      sprint({ slug: 'no-start', state: 'Active', release: '', start: '' }),
      sprint({ slug: 'before', state: 'Active', release: '', start: '2026-11-20' }),
      sprint({ slug: 'on', state: 'Active', release: '', start: '2026-11-23' }),
      sprint({ slug: 'after', state: 'Active', release: '', start: '2026-11-30' }),
      sprint({ slug: 'closed', state: 'Closed', release: '', start: '2026-11-01' }),
    ];
    const scope = releaseScope('v2.36.0', '2026-11-23T09:00:00Z', sprints, [], new Map(), []);
    expect(scope.sprints.map((s) => s.slug)).toEqual(['no-start', 'before', 'on']);
  });

  it('owes a Released sprint plan its record, and never a Released plan only a changeset names', () => {
    const released = plan('a', { phase: 'released' });
    expect(releaseOwes(released, true)).toBe(true);
    expect(releaseOwes(released, false)).toBe(false);
  });

  it('reads a sprint file with no Status section as empty fields, its slug from a bare file name', () => {
    expect(releaseScopeSprintOf('2026-W47-w47.md', '# W47\n')).toEqual({ slug: 'w47', state: '', start: '', release: '', slugs: [], tiers: {}, openItems: [] });
  });

  it('answers the first field name the Status section holds, and empty where it holds none', () => {
    const content = '## Status\n- **Phase:** Active\n';
    expect(sprintStatusField(content, ['State', 'Phase'])).toBe('Active');
    expect(sprintStatusField(content, ['Release'])).toBe('');
  });
});

describe('releaseUnbookedEvidence — the finding line', () => {
  it('names an open sprint and omits the plan list where no plan is owed', () => {
    expect(releaseUnbookedEvidence({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null })).toBe('v2.36.0: 0 plan(s) unbooked; sprint w47 open');
  });

  it('names the Must plans that hold the open sprint', () => {
    expect(
      releaseUnbookedEvidence({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: { slug: 'w47', musts: ['m1', 'm2'] } }),
    ).toBe('v2.36.0: 0 plan(s) unbooked; sprint w47 held open by unfinished Must: m1, m2');
  });
});

describe('the evidence read back', () => {
  const cases: ReleaseUnbooked[] = [
    { version: 'v2.36.0', plans: ['alpha', 'beta', 'manual'], sprintOpen: '2026-w46', sprintHeld: null },
    { version: 'v2.36.0', plans: ['alpha'], sprintOpen: null, sprintHeld: null },
    { version: 'v2.36.0', plans: [], sprintOpen: '2026-w46', sprintHeld: null },
    { version: 'v2.36.0', plans: [], sprintOpen: '2026-w46', sprintHeld: { slug: '2026-w46', musts: ['m1', 'm2'] } },
    { version: 'v2.36.0', plans: ['alpha'], sprintOpen: '2026-w46', sprintHeld: { slug: '2026-w46', musts: ['m1'] } },
    { version: 'v2.36.0', plans: [], sprintOpen: '2026-w46', sprintHeld: { slug: '2026-w46', musts: ['[A second person runs it, then ticks]'] } },
    { version: 'v2.36.0', plans: [], sprintOpen: '2026-w46', sprintHeld: { slug: '2026-w46', musts: ['m1', '[run it]', 'm2'] } },
  ];

  it.each(cases)('reads back what releaseUnbookedEvidence wrote: %o', (answer) => {
    expect(releaseUnbookedOfEvidence(releaseUnbookedEvidence(answer))).toEqual(answer);
  });

  it('answers null for a line of another form, or a count that does not match its slugs', () => {
    expect(releaseUnbookedOfEvidence('release unbooked no longer holds')).toBeNull();
    expect(releaseUnbookedOfEvidence('v2.36.0: 3 plan(s) unbooked (alpha, beta)')).toBeNull();
  });

  it('answers null for a held list that does not split into slugs and bracketed items', () => {
    const held = (list: string) => `v2.36.0: 0 plan(s) unbooked; sprint 2026-w46 held open by unfinished Must: ${list}`;
    expect(releaseUnbookedOfEvidence(held('m1, [run it'))).toBeNull();
    expect(releaseUnbookedOfEvidence(held('m1 m2'))).toBeNull();
    expect(releaseUnbookedOfEvidence(held('m1, '))).toBeNull();
  });
});

describe('the answer the board shows', () => {
  const finding = (over: Partial<Finding> = {}): Finding => ({
    monitor: 'ReleaseMonitor',
    branch: RELEASE_UNBOOKED_BRANCH,
    worktree: '',
    finding: 'release unbooked',
    since: '2026-11-24T10:00:00Z',
    evidence: 'v2.36.0: 1 plan(s) unbooked (alpha); sprint 2026-w46 open',
    measuredAt: '2026-11-24T10:00:00Z',
    ...over,
  });
  const never = (): never => { throw new Error('the board read its own answer'); };

  it('takes fleetd\'s finding while fleetd is live, and reads nothing itself', () => {
    expect(releaseUnbookedShown([finding()], never)).toEqual({
      answer: { version: 'v2.36.0', plans: ['alpha'], sprintOpen: '2026-w46', sprintHeld: null },
      source: 'fleetd',
    });
  });

  it('answers none from a live fleetd that holds no release unbooked finding', () => {
    expect(releaseUnbookedShown([finding({ monitor: 'BuildMonitor' })], never)).toEqual({ answer: 'none', source: 'fleetd' });
  });

  it('answers unaskable where the evidence does not read, never none', () => {
    expect(releaseUnbookedShown([finding({ evidence: 'garbled' })], never)).toEqual({ answer: 'unaskable', source: 'fleetd' });
  });

  it('asks the rule itself where no fleetd heartbeat is live', () => {
    expect(releaseUnbookedShown(null, () => 'unaskable')).toEqual({ answer: 'unaskable', source: 'board' });
  });
});
