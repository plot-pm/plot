import { describe, expect, it } from 'vitest';
import {
  cardControls, planCardFacts, storyCardFacts, ticketCardFacts, withActionAvailability,
  type PlanCardFactsReadings, type StoryCardFactsReadings, type StoryPlanCardReading,
} from '@plot-pm/domain';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import { refutedClaims, verificationOf } from '@plot-pm/domain/rules/verification-record';
import {
  createPlanRefusal, presentCard, presentDetails, reasonWords, relativeAge, workBar, type CardSections, type Part, type Piece,
} from '../../src/app/lib/card-presentation.js';

const NOW = Date.parse('2026-11-06T12:00:00');

const reading = (over: Partial<PlanCardFactsReadings> = {}): PlanCardFactsReadings => ({
  slug: 'x',
  title: 'X',
  path: 'docs/plans/2026-11-01-x.md',
  type: 'feature',
  assignee: 'jwloka',
  state: 'approved',
  issues: [],
  records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw: '' },
  status: 'approved',
  controls: cardControls({ state: 'approved', status: 'approved', started: false }),
  deliverable: false,
  rounds: null,
  slices: { total: 2, complete: 1, eligible: 1, waitsOn: [] },
  spike: null,
  prs: { value: [] },
  verification: null,
  cost: null,
  story: null,
  sprint: null,
  notPushed: false,
  ...over,
});

const sections = (over: Partial<PlanCardFactsReadings> = {}): CardSections =>
  presentCard(planCardFacts(reading(over)), 'plans', { now: NOW });

const pieceWords = (p: Piece) => p.text;
/** Every word a list of parts shows: pieces, summaries, dots and list items. */
const words = (parts: Part[]): string[] =>
  parts.flatMap((p) => (p.kind === 'list'
    ? [p.summary.text, ...p.dots.map((d) => `${d.count} ${d.word}`), ...p.items.map(pieceWords)]
    : [p.piece.text]));
const allWords = (s: CardSections): string[] => [
  s.header.title, ...words(s.header.meta),
  s.status.state.text, ...(s.status.work ? [s.status.work.piece.text] : []), ...words(s.status.signals),
  s.footer.assignees.label, s.footer.age?.text ?? '',
  ...[s.footer.primary, ...s.footer.secondary].flatMap((a) => (a ? [a.label, a.reason ?? ''] : [])),
];
/** The related items of the meta line, the parts that name another item. */
const related = (s: CardSections): Part[] =>
  s.header.meta.filter((p) => (p.kind === 'list' ? true : p.kind === 'piece' && 'lineage' in p.piece.data));

describe('presentCard: three sections', () => {
  it('the header is the kind icon and the title, led by the ticket number; the meta line holds the tag and the related items', () => {
    const s = sections({ issues: ['1089'], sprint: { value: { slug: 'sp', title: 'card-alignment', state: 'Active', release: '2.32.0' } } });
    expect(s.header.kind).toEqual({ kind: 'plan', label: 'Plan', hue: 'blue' });
    expect(s.header.number).toBe('#1089');
    expect(s.header.numberRef).toEqual({ kind: 'ticket', key: '1089', title: '1089', lane: null });
    expect(s.header.title).toBe('X');
    expect(s.header.label).toBe('1089: X');
    expect(words(s.header.meta)).toEqual(['feature', '2.32.0 · card-alignment']);
    expect(sections().header.number).toBeNull();
    expect(sections().header.numberRef).toBeNull();
  });

  it('the status panel opens with the state pill and the work; the footer holds the assignee and the age', () => {
    const s = sections();
    expect(s.status.state).toMatchObject({ text: 'Approved', dot: 'green' });
    expect(s.accent).toBe('green');
    expect(s.status.work).toMatchObject({ kind: 'work', done: 1, total: 2, piece: { text: '1/2 slices' } });
    expect(s.footer.assignees).toEqual({ kind: 'named', initials: 'JW', more: 0, label: '@jwloka', detail: 'Assigned: @jwloka', word: null });
    expect(s.footer.age).toMatchObject({ text: '5 days ago', detail: 'opened 2026-11-01' });
  });

  it('an unread state reads state unknown, never an early state', () => {
    expect(sections({ state: '' }).status.state).toMatchObject({ text: 'state unknown', tone: 'unknown' });
  });

  it('progress reads unknown only when no scan covers the plan', () => {
    const cold = sections({ slices: { total: 2, complete: null, eligible: null, waitsOn: [] } });
    expect(cold.status.work).toMatchObject({ kind: 'work', done: null, piece: { text: '2 slices · progress unknown', tone: 'unknown' } });
  });

  it('two assignees show the first plus a count, every name in the label; none is the empty circle and the word unassigned', () => {
    expect(sections({ assignee: 'jwloka, eins78' }).footer.assignees).toEqual({
      kind: 'named', initials: 'JW', more: 1, label: '@jwloka, @eins78', detail: 'Assigned: @jwloka, @eins78', word: null,
    });
    expect(sections({ assignee: '' }).footer.assignees).toEqual({
      kind: 'unassigned', initials: null, more: 0, label: 'Unassigned', detail: 'Unassigned', word: 'unassigned',
    });
  });

  it('a plan with no Assignee: shows who started it, and the tooltip says so', () => {
    const records = { ...reading().records, startedRaw: '2026-11-06, Jan Wloka, feature/app-keys' };
    const s = presentCard(planCardFacts(reading({ assignee: '', records }), { 'jan wloka': 'jwloka' }), 'plans');
    expect(s.footer.assignees).toEqual({
      kind: 'named', initials: 'JW', more: 0, label: '@jwloka', detail: 'Started by @jwloka on 2026-11-06', word: null,
    });
  });

  it('a plan whose assignee is its declared git author says author, and the label and tooltip say Authored by', () => {
    const facts = planCardFacts(reading({ assignee: '', state: 'draft', gitAuthor: { value: 'Jan Wloka' } }), { 'jan wloka': 'jwloka' });
    const s = presentCard(facts, 'plans');
    expect(s.footer.assignees).toEqual({
      kind: 'named', initials: 'JW', more: 0, label: 'Authored by @jwloka', detail: 'Authored by @jwloka', word: 'author',
    });
  });

  it('an unread assignee list is the same circle, named Assignee unknown', () => {
    const facts = planCardFacts(reading());
    const s = presentCard({ ...facts, ownership: { ...facts.ownership, assignees: { unknown: 'throttled' } } }, 'plans');
    expect(s.footer.assignees).toEqual({ kind: 'unknown', initials: null, more: 0, label: 'Assignee unknown', detail: 'Assignee unknown', word: null });
  });

  it('shows no age without a clock', () => {
    expect(presentCard(planCardFacts(reading()), 'plans').footer.age).toBeNull();
  });
});

describe('presentCard: the spike line names why no branch is licensed', () => {
  const spikeSlices = [{ branches: [{ branch: 'feature/s', spike: true }] }, { branches: [{ branch: 'feature/b', spike: false }] }];
  const spikeWords = (spikeApproved: string): string[] => {
    const s = sections({
      status: 'draft', state: 'design',
      controls: cardControls({ state: 'design', status: 'draft', slices: spikeSlices, spikeApproved }),
    });
    return allWords(s).filter((w) => w.startsWith('spike'));
  };

  it.each([
    ['', 'spike not approved yet'],
    ['2026-11-03, jwloka, in-session', 'spike record names no branch — use Approve spike'],
    ['2026-11-03, jwloka, in-session, feature/s extra', 'spike record does not parse — use Approve spike'],
    ['2026-11-03, jwloka, in-session, feature/b', 'spike approved for a branch the spike marker no longer marks — use Approve spike'],
    ['2026-11-03, jwloka, in-session, feature/gone', 'spike approved for a branch no slice names — use Approve spike'],
  ])('the record %j reads %j', (record, line) => {
    expect(spikeWords(record)).toEqual([line]);
  });
});

describe('presentCard: every fact the plan card shows still shows', () => {
  it('type, rounds, spike, verification, not-pushed and the PR list', () => {
    const spikeSlices = [{ branches: [{ branch: 'feature/s', spike: true }] }, { branches: [{ branch: 'feature/b', spike: false }] }];
    const design = sections({
      status: 'draft',
      state: 'design',
      controls: cardControls({ state: 'design', status: 'draft', slices: spikeSlices }),
      rounds: 3,
      notPushed: true,
      prs: { value: [{ number: 12, branch: 'feature/s', checks: 'green', mergeable: 'mergeable', checksLookup: null }] },
    });
    const w = allWords(design);
    expect(w).toContain('feature');
    expect(w).toContain('3 rounds');
    expect(w).toContain('spike not approved yet');
    expect(w).toContain('not pushed');
    expect(w).toContain('#12 checks green');
    expect(w).toContain('Design');

    const delivered = sections({
      status: 'delivered', state: 'delivered',
      controls: cardControls({ state: 'delivered', status: 'delivered', started: true }),
      verification: { state: 'refuted', refuted: 2 },
    });
    expect(allWords(delivered)).toContain('2 refuted');
  });

  it('a Delivered card whose only refuted claim line has no countable text shows the refuted badge', () => {
    const text = [
      '# P', '', '## Status', '', '- **Delivered:** 2026-10-19',
      '- **Verified:** 2026-10-20, delivery 2026-10-19 at 1a2b3c4, judged at 1a2b3c4 with tools at 9f8e7d6, 0 supported, 1 refuted',
      '', '## Verification', '', '- Claim-1 refuted — no separator after the claim', '',
    ].join('\n');
    const state = verificationOf({ text, tracer: false, deliveredRaw: '2026-10-19', verifiedRaw: '2026-10-20, delivery 2026-10-19 at 1a2b3c4, judged at 1a2b3c4 with tools at 9f8e7d6, 0 supported, 1 refuted' }, null);
    const refuted = refutedClaims(text).length;
    expect([state, refuted]).toEqual(['refuted', 0]);

    const delivered = sections({
      status: 'delivered', state: 'delivered',
      controls: cardControls({ state: 'delivered', status: 'delivered', started: true }),
      verification: { state, refuted },
    });
    expect(allWords(delivered)).toContain('refuted');
  });

  it('a measured cost shows on the card; an unmeasured or unread one goes to the detail view', () => {
    const measuredCost = { tokens: { inputTokens: 1, outputTokens: 2, cacheCreationTokens: 3, cacheReadTokens: 4 }, measured: 2, absent: 0, unreadable: 0, fromRuns: 0, slices: 2 };
    expect(allWords(sections({ cost: { value: measuredCost } }))).toContain('measured on 2 of 2 slices');
    const unmeasured = { tokens: null, measured: 0, absent: 2, unreadable: 0, fromRuns: 0, slices: 2 };
    expect(allWords(sections({ cost: { value: unmeasured } })).join(' ')).not.toContain('measured');
    expect(presentDetails(planCardFacts(reading({ cost: { value: unmeasured } }))).cost?.text).toBe('cost not measured here');
    expect(presentDetails(planCardFacts(reading({ cost: { unknown: 'failed' } }))).cost?.text).toBe('cost unknown — spend record unreadable');
  });

  it('the path leaves the card for the detail view', () => {
    expect(allWords(sections()).join(' ')).not.toContain('docs/plans');
    expect(presentDetails(planCardFacts(reading())).source.text).toBe('docs/plans/2026-11-01-x.md');
  });
});

describe('presentCard: related items on the meta line', () => {
  it('a sprint reads as its release then its title, a story as its title, each with its kind icon and its state in the tooltip', () => {
    const over = {
      story: { value: { slug: 's', title: 'The story', status: 'active' as const, archived: false } },
      sprint: { value: { slug: 'sp', title: 'card-alignment', state: 'Active' as const, release: '2.32.0' } },
    };
    const items = related(sections(over));
    expect(words(items)).toEqual(['The story', '2.32.0 · card-alignment']);
    const pieces = items.flatMap((p) => (p.kind === 'piece' ? [p.piece] : []));
    expect(pieces.map((p) => p.icon)).toEqual([
      { kind: 'story', label: 'Story', hue: 'violet' },
      { kind: 'sprint', label: 'Sprint', hue: 'teal' },
    ]);
    expect(pieces.map((p) => p.detail)).toEqual(['The story · active', 'card-alignment · release 2.32.0 · Active']);
    const filtered = presentCard(planCardFacts(reading(over)), 'plans', { hide: ['stories'] });
    expect(words(related(filtered))).toEqual(['2.32.0 · card-alignment']);
  });

  it('a related plan reads as its ticket number and title, or its title alone, with its title and phase in the tooltip', () => {
    const base = planCardFacts(reading());
    const plans = [
      { kind: 'plan', slug: 'a', key: '3092', title: 'The release head reports', status: 'approved' },
      { kind: 'plan', slug: 'b', key: null, title: 'No ticket', status: 'draft' },
    ] as const;
    const s = presentCard({ ...base, lineage: { ...base.lineage, plans: { value: [plans[0]] } } }, 'plans', { now: NOW });
    const items = related(s).flatMap((p) => (p.kind === 'piece' ? [p.piece] : []));
    expect(items.map((p) => [p.text, p.icon?.kind, p.detail])).toEqual([['#3092 The release head reports', 'plan', 'The release head reports · approved']]);
    const both = presentCard({ ...base, lineage: { ...base.lineage, plans: { value: [...plans] } } }, 'plans', { now: NOW });
    expect(words(related(both))).toEqual(['2 plans', '#3092 The release head reports', 'No ticket']);
  });

  it('a sprint naming no release reads as its title alone', () => {
    const over = { sprint: { value: { slug: 'sp', title: 'card-alignment', state: 'Active' as const, release: null } } };
    expect(words(related(sections(over)))).toEqual(['card-alignment']);
  });

  it('a plan with no story says nothing about a story', () => {
    expect(related(sections())).toEqual([]);
  });

  it('a story that could not be read reads as unknown, never as none', () => {
    expect(related(sections({ story: { unknown: 'failed' } }))[0]).toMatchObject({ kind: 'piece', piece: { text: 'stories unknown', tone: 'unknown' } });
  });

  it('every issue key shows: the first before the title, the rest as related tickets', () => {
    const s = sections({ issues: ['3101', 'PROJ-12'] });
    expect(s.header.number).toBe('#3101');
    expect(words(s.header.meta)).toEqual(['feature', 'PROJ-12']);
    expect(words(related(sections({ issues: ['3101'] })))).toEqual([]);
  });

  it('two or more sprints fold to a count', () => {
    const facts: CardFacts = planCardFacts(reading());
    const sprints = Array.from({ length: 2 }, (_, i) => ({ kind: 'sprint' as const, slug: `s${i}`, title: `S${i}`, state: 'Closed' as const, release: null }));
    const s = presentCard({ ...facts, lineage: { ...facts.lineage, sprints: { value: sprints } } }, 'plans');
    expect(related(s)[0]).toMatchObject({ kind: 'list', summary: { text: '2 sprints' } });
  });
});

describe('presentCard: the PR list', () => {
  const pr = (number: number, checks: 'green' | 'pending' | 'failing' | 'none' | 'unknown', over: Record<string, unknown> = {}) =>
    ({ number, branch: `b${number}`, checks, mergeable: checks === 'unknown' ? 'unknown' as const : 'mergeable' as const, checksLookup: null, ...over });

  it('a throttled host reads *checks unknown*, never zero', () => {
    const w = allWords(sections({ prs: { value: [pr(7, 'unknown')] } }));
    expect(w).toContain('#7 checks unknown');
    expect(w.some((x) => /\b0\b/.test(x) && x.includes('check'))).toBe(false);
  });

  it('two or more collapse to a count with one dot and count per check state', () => {
    const prs = [...[1, 2, 3, 4, 5].map((n) => pr(n, 'green')), pr(6, 'unknown')];
    const part = sections({ prs: { value: prs } }).status.signals.find((p) => p.kind === 'list');
    expect(part).toMatchObject({ kind: 'list', id: 'prs', summary: { text: '6 PRs', detail: '5 green · 1 checks unknown' } });
    expect(part?.kind === 'list' && part.dots).toEqual([
      { hue: 'green', count: 5, word: 'green' },
      { hue: 'slate', count: 1, word: 'checks unknown' },
    ]);
    expect(part?.kind === 'list' && part.items.map(pieceWords)).toContain('#6 checks unknown');
  });

  it('counts a conflicting PR apart and warns, as checksProminence does', () => {
    const part = sections({ prs: { value: [pr(1, 'green'), pr(2, 'none', { mergeable: 'conflicting' })] } }).status.signals.find((p) => p.kind === 'list');
    // The count stays neutral; the conflict's dot carries the warning hue.
    expect(part).toMatchObject({ summary: { tone: 'neutral' } });
    expect(part?.kind === 'list' && part.dots.find((d) => d.word === 'conflicting')?.hue).toBe('red');
    expect(part?.kind === 'list' && part.dots.map((d) => d.word)).toEqual(['green', 'conflicting']);
    expect(part?.kind === 'list' && part.items.map(pieceWords)).toContain('#2 no checks — conflicts');
  });

  it('tells a PR not looked up yet from one whose checks could not be asked', () => {
    const part = sections({ prs: { value: [pr(1, 'unknown', { checksLookup: 'skipped' }), pr(2, 'unknown')] } }).status.signals.find((p) => p.kind === 'list');
    expect(part?.kind === 'list' && part.dots.map((d) => d.word)).toEqual(['checks unknown', 'not looked up yet']);
    expect(part?.kind === 'list' && part.items.map(pieceWords)).toEqual(['#1 checks not looked up yet', '#2 checks unknown']);
  });

  it('a PR with no checks because it conflicts warns, where a plain no-checks PR is quiet', () => {
    const conflicting = sections({ prs: { value: [pr(60, 'none', { mergeable: 'conflicting' })] } }).status.signals.find((p) => p.kind === 'piece');
    expect(conflicting).toMatchObject({ piece: { text: '#60 no checks — conflicts', tone: 'warn' } });
    const quiet = sections({ prs: { value: [pr(58, 'none')] } }).status.signals.find((p) => p.kind === 'piece');
    expect(quiet).toMatchObject({ piece: { text: '#58 no checks', tone: 'neutral' } });
  });
});

describe('presentCard: an unrecorded slice PR', () => {
  it('renders *not recorded in the plan* from the facts\' recorded false', () => {
    const slicePrs = [{ branch: 'bug/a', number: 41, url: 'https://host/pr/41', recorded: false }];
    const part = sections({ slicePrs }).status.signals.find((p) => p.kind === 'piece' && 'pr-unrecorded' in p.piece.data);
    expect(part).toMatchObject({
      piece: { text: '#41 not recorded in the plan', ref: { kind: 'slice', plan: 'x', branch: 'bug/a', pr: 41 } },
    });
  });

  it('a recorded slice PR adds no unrecorded words', () => {
    const slicePrs = [{ branch: 'bug/a', number: 12, url: '', recorded: true }];
    expect(allWords(sections({ slicePrs })).some((w) => w.includes('not recorded'))).toBe(false);
  });

  it('facts with no slice PRs read add no unrecorded words', () => {
    expect(allWords(sections()).some((w) => w.includes('not recorded'))).toBe(false);
  });
});

describe('presentCard: the footer\'s actions', () => {
  it('shows two secondaries and puts the rest, in order, behind More actions', () => {
    const base = planCardFacts(reading());
    const on = (action: 'interrogate' | 'deliver' | 'confirm-slices') => ({ action, enabled: true, reason: null });
    const s = presentCard({
      ...base,
      next: {
        primary: on('confirm-slices'),
        secondary: [on('interrogate'), on('deliver'), { action: 'start-work', enabled: false, reason: { kind: 'awaiting-fleet-scan' } }, on('confirm-slices')],
      },
    }, 'plans');
    expect(s.footer.secondary.map((a) => a.action)).toEqual(['interrogate', 'deliver']);
    expect(s.footer.more.map((a) => [a.action, a.reason])).toEqual([['start-work', 'no fleet scan yet'], ['confirm-slices', null]]);
    expect(sections().footer.more).toEqual([]);
  });

  it('a disabled Start work carries its reason in words', () => {
    const cold = sections({ slices: { total: 2, complete: null, eligible: null, waitsOn: [] } });
    expect(cold.footer.primary).toEqual({
      action: 'start-work', label: 'Start work', enabled: false, reason: 'no fleet scan yet',
    });
    const blocked = sections({ slices: { total: 2, complete: 0, eligible: 0, waitsOn: [{ branch: 'feature/x', pr: 3105 }] } });
    // The reason is one plain sentence: a tooltip holds no links.
    expect(blocked.footer.primary).toEqual({
      action: 'start-work', label: 'Start work', enabled: false, reason: 'waits on feature/x #3105',
    });
  });

  it('every reason kind has words', () => {
    const slice = { kind: 'slice' as const, plan: 'p', branch: 'feature/s', pr: null };
    const story = { kind: 'story' as const, slug: 's', title: 'S', status: 'active' as const, archived: false };
    expect(reasonWords({ kind: 'action-unavailable', action: 'start-work' })).toBe('unavailable on this board');
    expect(reasonWords({ kind: 'nothing-eligible', waitsOn: [] })).toBe('no branch is eligible to start');
    expect(reasonWords({ kind: 'awaits-spike', spike: slice })).toBe('waits on its spike feature/s');
    expect(reasonWords({ kind: 'linked-from-many-stories', stories: [story, story] })).toBe('linked from 2 stories');
    expect(reasonWords({ kind: 'lineage-unknown', relation: 'plans', reach: 'throttled' })).toBe('plans unread — host throttled');
    expect(reasonWords({ kind: 'shape-refused', refusal: 'shape-gates-unrecognised', slug: 'x', value: 'yes' }))
      .toBe("the 'Shape gates' config key reads 'yes', which is none of on, true, disagree, all, off, false — set it to one of the six");
    expect(reasonWords({ kind: 'shape-refused', refusal: 'shape-h', slug: 'x', value: null }))
      .toBe("plan 'x' reads H — replace it with separate plans, one shape each: run /plot-idea once per part");
    expect(reasonWords({ kind: 'shape-person', cause: 'shape-disagree', author: 'V', juror: 'O', slug: 'x' }))
      .toBe('the plan reads author V, juror O, which disagree — a person approves it: run /plot-approve x --who <handle>');
    expect(reasonWords({ kind: 'shape-person', cause: 'shape-o', author: null, juror: 'O', slug: 'x' }))
      .toBe('the plan reads no author letter, juror O, an O plan — a person approves it: run /plot-approve x --who <handle>');
  });

  it('an action the board will not run reads the board\'s own sentence where its entry gives one', () => {
    const facts = planCardFacts(reading());
    const off = { ...facts, next: { primary: { action: 'start-work' as const, enabled: false, reason: { kind: 'action-unavailable' as const, action: 'start-work' as const } }, secondary: [] } };
    expect(presentCard(off, 'plans').footer.primary?.reason).toBe('unavailable on this board');
    expect(presentCard(off, 'plans', { unavailable: { 'start-work': 'only on localhost' } }).footer.primary?.reason).toBe('only on localhost');
  });

  it('a draft offers Approve first, then Interrogate and Supersede', () => {
    const s = sections({ status: 'draft', state: 'draft', controls: cardControls({ state: 'draft', status: 'draft' }) });
    expect(s.footer.primary?.label).toBe('Approve');
    expect(s.footer.secondary.map((a) => a.label)).toEqual(['Interrogate', 'Supersede']);
  });

  it('a Delivered plan shows Supersede disabled, naming its state', () => {
    const s = sections({ status: 'delivered', state: 'delivered', controls: cardControls({ state: 'delivered', status: 'delivered' }) });
    const supersede = [...(s.footer.primary ? [s.footer.primary] : []), ...s.footer.secondary, ...s.footer.more].find((a) => a.action === 'supersede');
    expect(supersede).toMatchObject({ label: 'Supersede', enabled: false, reason: 'a Delivered plan cannot be superseded' });
  });
});

describe('presentCard: emphasis is per board, never position', () => {
  it('the footer on planning columns and swimlanes; the status panel on Testing and story lanes; the header on ticket lanes', () => {
    const facts = planCardFacts(reading());
    expect(presentCard(facts, 'plans').emphasis).toBe('footer');
    expect(presentCard(facts, 'swimlanes').emphasis).toBe('footer');
    expect(presentCard(facts, 'testing').emphasis).toBe('status');
    expect(presentCard(facts, 'stories').emphasis).toBe('status');
    expect(presentCard(facts, 'tickets').emphasis).toBe('header');
    expect(presentCard(facts, 'tickets').status).toEqual(presentCard(facts, 'plans').status);
  });
});

describe('presentCard: an unpushed plan', () => {
  it('reads not pushed in the neutral tone — a normal moment while writing a plan', () => {
    const tag = sections({ notPushed: true }).header.meta.find((p) => p.kind === 'piece' && p.piece.data.alert === 'not-pushed');
    expect(tag?.kind === 'piece' && tag.piece.tone).toBe('neutral');
  });
});

describe('relativeAge', () => {
  it('reads today, yesterday, days, months and years', () => {
    expect(relativeAge('2026-11-06', NOW)).toBe('today');
    expect(relativeAge('2026-11-05', NOW)).toBe('yesterday');
    expect(relativeAge('2026-11-04', NOW)).toBe('2 days ago');
    expect(relativeAge('2026-09-01', NOW)).toBe('2 months ago');
    expect(relativeAge('2024-11-01', NOW)).toBe('2 years ago');
    expect(relativeAge('not a date', NOW)).toBe('not a date');
  });
});

describe('presentCard: what each item links to', () => {
  it('every related item and every PR names the ref its link resolves', () => {
    const s = sections({
      issues: ['3101', '3102'],
      story: { value: { slug: 's', title: 'The story', status: 'active' as const, archived: false } },
      sprint: { value: { slug: 'sp', title: 'card-alignment', state: 'Active' as const, release: '2.32.0' } },
      prs: { value: [{ number: 3209, branch: 'feature/a', checks: 'pending', mergeable: 'mergeable', checksLookup: null }] },
    });
    const refs = related(s).flatMap((p) => (p.kind === 'piece' ? [p.piece.ref?.kind] : []));
    expect(refs).toEqual(['ticket', 'story', 'sprint']);
    const pr = s.status.signals.find((p) => p.kind === 'piece')!;
    expect(pr.kind === 'piece' && pr.piece.pr).toEqual({
      number: 3209, branch: 'feature/a', checks: 'checks running',
      prRef: { kind: 'slice', plan: 'x', branch: 'feature/a', pr: 3209 },
      branchRef: { kind: 'slice', plan: 'x', branch: 'feature/a', pr: null },
    });
  });
});

describe('workBar: the progress bar for any count', () => {
  it('draws one segment per unit up to 24, filled for each done', () => {
    expect(workBar(3, 6)).toEqual({ kind: 'segments', count: 6, filled: 3 });
    expect(workBar(24, 24)).toEqual({ kind: 'segments', count: 24, filled: 24 });
  });

  it('draws one continuous track past 24 units, filled to the share done', () => {
    expect(workBar(12, 30)).toEqual({ kind: 'fill', percent: 40 });
    expect(workBar(30, 30)).toEqual({ kind: 'fill', percent: 100 });
    expect(workBar(0, 62)).toEqual({ kind: 'fill', percent: 0 });
  });

  it('fills nothing for an unknown count and never past the total', () => {
    expect(workBar(null, 30)).toEqual({ kind: 'fill', percent: 0 });
    expect(workBar(null, 4)).toEqual({ kind: 'segments', count: 4, filled: 0 });
    expect(workBar(9, 4)).toEqual({ kind: 'segments', count: 4, filled: 4 });
  });

  it('carries the bar on a plan card with 30 slices', () => {
    const s = sections({ slices: { total: 30, complete: 12, eligible: 0, waitsOn: [] } });
    expect(s.status.work).toMatchObject({ piece: { text: '12/30 slices' }, bar: { kind: 'fill', percent: 40 } });
  });
});

const story = (over: Partial<StoryCardFactsReadings> = {}): StoryCardFactsReadings => ({
  slug: 'nothing-runs',
  title: 'Nothing changed, nothing runs',
  path: 'docs/stories/nothing-runs/STORY-nothing-runs.md',
  status: 'draft',
  archived: false,
  committed: true,
  author: 'jwloka',
  created: '2026-11-01',
  updated: '2026-11-05',
  objective: '',
  issue: { kind: 'none' },
  plans: { value: [] },
  sprints: { value: [] },
  ...over,
});
const storySections = (over: Partial<StoryCardFactsReadings> = {}): CardSections =>
  presentCard(storyCardFacts(story(over)), 'stories', { now: NOW });
const storyPlan = (i: number, over: Partial<StoryPlanCardReading> = {}): StoryPlanCardReading => ({
  slug: `p${i}`, key: null, title: `Plan ${i}`, status: 'approved', state: 'approved', sprint: '', ...over,
});

describe('presentCard: a story card', () => {
  it('leads with the story icon and its ticket number, which links the ticket', () => {
    const s = storySections({ issue: { kind: 'key', key: '3170' } });
    expect(s.header.kind).toEqual({ kind: 'story', label: 'Story', hue: 'violet' });
    expect(s.header.number).toBe('#3170');
    expect(s.header.numberRef).toEqual({ kind: 'ticket', key: '3170', title: '3170', lane: null });
    // The number in the title is the ticket; the meta line does not repeat it.
    expect(related(s)).toEqual([]);
  });

  it('opens its status with the written status and emphasises the status panel', () => {
    const s = storySections({ status: 'active' });
    expect(s.status.state).toMatchObject({ text: 'Active', data: { state: 'active' } });
    expect(s.emphasis).toBe('status');
  });

  it('labels a status behind its plans, never a bare sign', () => {
    const s = storySections({ plans: { value: [storyPlan(1, { state: 'delivered' })] } });
    const alert = s.header.meta.find((p) => p.kind === 'piece' && p.piece.data.alert === 'status-behind');
    expect(alert?.kind === 'piece' && alert.piece.text).toBe('status behind: plans delivered; story still open');
    expect(alert?.kind === 'piece' && alert.piece.tone).toBe('warn');
  });

  it('labels an unreadable issue link and keeps the value in its detail', () => {
    const s = storySections({ issue: { kind: 'unreadable', value: 'https://github.com/x/y/issues/1' } });
    const alert = s.header.meta.find((p) => p.kind === 'piece' && p.piece.data.alert === 'issue-link-unreadable');
    expect(alert?.kind === 'piece' && alert.piece.text).toBe('issue link unreadable');
    expect(alert?.kind === 'piece' && alert.piece.detail).toContain('https://github.com/x/y/issues/1');
  });

  it('collapses 62 plans and 9 sprints to one count each, so the card keeps its height', () => {
    const plans = Array.from({ length: 62 }, (_, i) => storyPlan(i, { sprint: `s${i % 9}`, state: i < 60 ? 'delivered' : 'approved' }));
    const s = storySections({ plans: { value: plans } });
    const lists = s.header.meta.filter((p) => p.kind === 'list');
    expect(lists.map((p) => p.kind === 'list' && [p.id, p.summary.text, p.items.length])).toEqual([
      ['lineage-plans', '62 plans', 62],
      ['lineage-sprints', '9 sprints', 9],
    ]);
    expect(s.header.meta.filter((p) => p.kind === 'piece' && 'lineage' in p.piece.data)).toEqual([]);
    expect(s.status.work).toMatchObject({ piece: { text: '60/62 plans' }, bar: { kind: 'fill' } });
  });

  it('shows plans unknown, and no count, where the plans were not read', () => {
    const s = storySections({ plans: { unknown: 'failed' } });
    expect(words(s.header.meta)).toContain('plans unknown');
    expect(s.status.work).toBeNull();
  });

  it('offers Add plan as the primary on a live story with no plans, with its board reason when refused', () => {
    expect(storySections().footer.primary).toEqual({ action: 'add-plan', label: 'Add plan', enabled: true, reason: null });
    const refused = presentCard(
      withActionAvailability(storyCardFacts(story()), { 'add-plan': false }),
      'stories',
      { unavailable: { 'add-plan': 'creating a plan needs the board on localhost' } },
    );
    expect(refused.footer.primary).toMatchObject({ enabled: false, reason: 'creating a plan needs the board on localhost' });
  });

  it('assigns the author and dates the card by its update', () => {
    const s = storySections();
    expect(s.footer.assignees).toMatchObject({ kind: 'named', initials: 'JW', label: '@jwloka', detail: 'Assigned: @jwloka' });
    expect(s.footer.age).toMatchObject({ text: 'yesterday', detail: 'updated 2026-11-05' });
  });
});

describe('createPlanRefusal: the menu follows the ticket\'s facts', () => {
  const row: Parameters<typeof ticketCardFacts>[0]['row'] = {
    id: '3102', title: 'Ticket', url: 'https://example.test/issues/3102', createdAt: '2026-11-01T00:00:00Z', body: null,
    status: 'Open', statusCategory: 'To Do', closedAt: null, type: null, owner: null, assignees: [], source: null,
  };
  const ticket = (over: Partial<Parameters<typeof ticketCardFacts>[0]> = {}): CardFacts =>
    ticketCardFacts({ row, lane: 'open', plans: { value: [] }, stories: { value: [] }, ...over });
  const planned = { value: [{ slug: 'fix-it', title: 'Fix it', story: '', state: 'approved', total: 2, merged: 0 }] };

  it('allows Create plan where the facts offer it', () => {
    expect(createPlanRefusal(ticket())).toBe('');
  });

  it('allows it where the row carries no facts', () => {
    expect(createPlanRefusal(undefined)).toBe('');
  });

  it('refuses it where a plan already answers the ticket', () => {
    expect(createPlanRefusal(ticket({ plans: planned }))).toBe('a plan already answers this ticket');
  });

  it.each(['done', 'hidden'] as const)('refuses it in the %s lane, with or without a plan', (lane) => {
    expect(createPlanRefusal(ticket({ lane }))).toBe('the ticket is done');
    expect(createPlanRefusal(ticket({ lane, plans: planned }))).toBe('the ticket is done');
  });

  it('words the facts\' own refusal', () => {
    expect(createPlanRefusal(ticket({ stories: { unknown: 'failed' } }))).toBe('stories unread — unreadable');
  });
});

describe('presentCard: the successor', () => {
  const superseded = (supersededRaw: string): CardSections => sections({
    state: 'superseded',
    status: 'withdrawn',
    records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw },
  });

  it('shows a foreign successor by name with the word unverified', () => {
    expect(allWords(superseded('2026-11-27, by `owner/repo:new` (unverified)'))).toContain('superseded by owner/repo:new · unverified');
  });

  it('shows a local successor by name, without unverified', () => {
    const shown = allWords(superseded('2026-11-27, by `new`'));
    expect(shown).toContain('superseded by new');
    expect(shown.join(' ')).not.toContain('unverified');
  });

  it('shows nothing for a plan with no Superseded: record', () => {
    expect(allWords(sections()).join(' ')).not.toContain('superseded by');
  });
});
