// The Delivery tab header's release cards: binding by version, the bar, the people count, and the Approve button.
import { describe, it, expect } from 'vitest';
import {
  countSliceStatesOver,
  headerCounts,
  parsePersonDirectory,
  planRowFacts,
  placeDelivery,
  releaseCardApprovable,
  releaseBlocks,
  releaseCards,
  releaseTodoEntries,
  sliceStateIn,
  todoList,
  NO_RELEASE_TARGETED,
  RELEASE_READING_MISSING,
  TODO_MARKER_WORDS,
  type CountedSlice,
  type DeliveryInput,
  type DeliveryReadings,
  type ReleaseCardSprint,
  type ReleaseRowReading,
  type ReleaseTagsReading,
  type ReleaseUnbookedAnswer,
  type WorkItemReading,
} from '../src/index.ts';
import { countedSlicesByPlan } from '../src/rules/counted-slices.ts';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST, type ReleasePrReading } from '../src/rules/release-approvable.ts';
import { passkeyOriginReason } from '../src/rules/passkey-settings.ts';

const input: DeliveryInput = { mine: 'off', autoReview: true, correctionBudget: 2 };
const directory = parsePersonDirectory('jwloka = Jan Wloka; eins78 = Max Albrecht');
const none: DeliveryReadings = { items: [], agents: [] };
const noPlans = new Map<string, CountedSlice[]>();
const member = (slug: string, tier: 'must' | 'should' | 'could' | 'deferred' = 'must') => ({ slug, tier, checked: false, known: true });
const sprint = (over: Partial<ReleaseCardSprint> = {}): ReleaseCardSprint => ({
  slug: 's1', release: '2.35.0', ownerHandle: 'jwloka', members: [], ...over,
});
const releaseRow = (over: Partial<ReleaseRowReading> = {}): ReleaseRowReading => ({ id: 'row:release', version: '2.35.0', pr: 300, ...over });
const HEAD = 'a'.repeat(40);
const ready: ReleasePrReading = {
  open: true, headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  plotReview: 'success', plotReviewSha: HEAD, plotReviewJudged: 'success', plotReviewCheckedSha: HEAD,
};
const cards = (sprints: ReleaseCardSprint[], rows: ReleaseRowReading[], plans: ReadonlyMap<string, readonly CountedSlice[] | undefined> = noPlans, readings = none) =>
  releaseCards(sprints, rows, directory, plans, readings, input);

describe('releaseCards binding', () => {
  it('binds a targeted card to the release row of the same version', () => {
    const [card, ...rest] = cards([sprint()], [releaseRow()]);
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ kind: 'targeted', title: 'Release 2.35.0', rowId: 'row:release', unboundReason: '', stateText: 'release PR #300 open' });
  });

  it('gives a release row and no Active sprint one card with an enabled Approve button', () => {
    const all = cards([], [releaseRow()]);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: 'untargeted', title: 'Release 2.35.0 · no sprint targets it', rowId: 'row:release' });
    expect(releaseCardApprovable(all[0]!, ready, { registered: true })).toEqual({ state: 'enabled', reason: '' });
  });

  it('gives two Release values two cards: one bound, one disabled with its reason', () => {
    const all = cards([sprint({ slug: 'a', release: '2.35.0' }), sprint({ slug: 'b', release: '2.36.0' })], [releaseRow()]);
    expect(all.map((c) => [c.title, c.rowId])).toEqual([['Release 2.35.0', 'row:release'], ['Release 2.36.0', null]]);
    expect(all[1]!.unboundReason).toBe('no release PR carries 2.36.0');
    expect(releaseCardApprovable(all[1]!, ready, { registered: true })).toEqual({ state: 'disabled', reason: 'no release PR carries 2.36.0' });
    expect(all[1]!.stateText).toBe('planned · no release PR yet');
  });

  it('binds the row of the second value where the first value has none', () => {
    const all = cards([sprint({ slug: 'a', release: '2.34.0' }), sprint({ slug: 'b', release: '2.35.0' })], [releaseRow()]);
    expect(all.map((c) => c.rowId)).toEqual([null, 'row:release']);
  });

  it('binds a v-prefixed Release: value to a bare version', () => {
    const all = cards([sprint({ release: 'v2.35.0' })], [releaseRow({ version: '2.35.0' })]);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ version: '2.35.0', rowId: 'row:release' });
  });

  it('groups sprints naming one release in two spellings into one card', () => {
    expect(cards([sprint({ slug: 'a', release: '2.35.0' }), sprint({ slug: 'b', release: ' v2.35.0 ' })], [])).toHaveLength(1);
  });

  it('shows the unbound row card and no "No release targeted" where no sprint names a release', () => {
    const all = cards([sprint({ release: '' })], [releaseRow()]);
    expect(all.map((c) => c.kind)).toEqual(['untargeted']);
    expect(all.some((c) => c.title === NO_RELEASE_TARGETED)).toBe(false);
  });

  it('reads "No release targeted" where no sprint names a release and no release row exists', () => {
    const all = cards([sprint({ release: '' })], []);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: 'none', title: NO_RELEASE_TARGETED, rowId: null, bar: null });
    expect(releaseCardApprovable(all[0]!, null, null).state).toBe('disabled');
    expect(cards([], [])[0]!.title).toBe(NO_RELEASE_TARGETED);
  });

  it('binds no row whose version was not read, and gives it a card of its own', () => {
    const all = cards([sprint()], [releaseRow({ version: '' })]);
    expect(all.map((c) => [c.kind, c.rowId])).toEqual([['targeted', null], ['untargeted', 'row:release']]);
    expect(all[1]!.title).toBe('Release (version not read) · no sprint targets it');
  });

  it('binds one row to at most one card, and keys every card apart', () => {
    const all = cards([sprint()], [releaseRow({ id: 'r1' }), releaseRow({ id: 'r2' })]);
    expect(all.map((c) => c.rowId)).toEqual(['r1', 'r2']);
    expect(new Set(all.map((c) => c.key)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.anchor)).size).toBe(all.length);
  });

  it('defers to releaseApprovable for a bound card, so an unread passkey disables it', () => {
    const [card] = cards([sprint()], [releaseRow()]);
    expect(releaseCardApprovable(card!, ready, null).state).toBe('disabled');
    expect(releaseCardApprovable(card!, null, { registered: true }).state).toBe('disabled');
  });
});

describe('releaseCards bar', () => {
  const plans = new Map<string, CountedSlice[]>([
    ['a', [{ id: 'slice:a', merge: 'merged' }]],
    ['b', [{ id: 'slice:b1', merge: 'open' }, { id: 'slice:b2', merge: 'open' }]],
  ]);
  const item = (id: string, extra: Partial<WorkItemReading> = {}): WorkItemReading => ({ id, kind: 'slice', ownership: 'mine', stage: 'queued', ...extra });
  const readings: DeliveryReadings = { items: [item('slice:b1'), item('slice:b2', { blockedMarker: true, ownership: 'theirs' })], agents: [] };

  it('draws five segments that sum to the total and equal countSliceStatesOver of the union of plans', () => {
    const sprints = [sprint({ slug: 'x', members: [member('a'), member('b')] }), sprint({ slug: 'y', members: [member('b')] })];
    const [card] = cards(sprints, [], plans, readings);
    const want = countSliceStatesOver(plans, ['a', 'b'], readings, input)!;
    expect(card!.bar!.map((s) => s.state)).toEqual(['delivered', 'blocked', 'at-a-gate', 'being-built', 'not-started']);
    expect(card!.bar!.reduce((n, s) => n + s.count, 0)).toBe(card!.total);
    expect(card!.total).toBe(want.total);
    for (const s of card!.bar!) expect(s.count).toBe(want[s.state]);
    expect(card!.bar!.find((s) => s.state === 'blocked')!.count).toBe(1);
  });

  it('leaves a deferred member and an unknown member out of the bar', () => {
    const sprints = [sprint({ members: [member('a'), member('b', 'deferred'), { ...member('gone'), known: false }] })];
    expect(cards(sprints, [], plans, readings)[0]!.total).toBe(1);
  });

  it('says the reading is missing where a named plan has no merge answer, never a bar of zeros', () => {
    const [card] = cards([sprint({ members: [member('a'), member('unread')] })], [], plans, readings);
    expect(card).toMatchObject({ bar: null, readingMissing: true, missingText: 'The merge reading for this release is missing.' });
  });

  it('gives two readers the same counts from one payload: the rule reads no reader', () => {
    const sprints = [sprint({ members: [member('a'), member('b')] })];
    const mine = releaseCards(sprints, [], parsePersonDirectory('jwloka = Jan Wloka'), plans, readings, input);
    const theirs = releaseCards(sprints, [], parsePersonDirectory('eins78 = Max Albrecht'), plans, readings, { ...input, mine: 'strict' });
    expect(theirs[0]!.bar).toEqual(mine[0]!.bar);
  });
});

describe('releaseCards people', () => {
  it('counts one person for two sprints whose Owners resolve to one person, and no empty Owner', () => {
    const sprints = [
      sprint({ slug: 'a', ownerHandle: 'jwloka' }),
      sprint({ slug: 'b', ownerHandle: 'Jan Wloka' }),
      sprint({ slug: 'c', ownerHandle: '' }),
    ];
    const [card] = releaseCards(sprints, [], directory, noPlans, none, input);
    expect(card).toMatchObject({ people: 1, peopleText: '1 person' });
  });

  it('counts two different Owners as two people', () => {
    const [card] = cards([sprint({ slug: 'a', ownerHandle: 'jwloka' }), sprint({ slug: 'b', ownerHandle: 'eins78' })], []);
    expect(card).toMatchObject({ people: 2, peopleText: '2 people' });
  });
});

describe('the release to-do line', () => {
  it('places no release item under You or Work items and keeps exactly one "Approve release" line in the header sum', () => {
    const readings: DeliveryReadings = {
      items: [
        { id: 'row:release', kind: 'release', ownership: 'unknown', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, approvalOwed: 'release' },
        { id: 'p', kind: 'plan', ownership: 'mine', phase: 'approved', approvalOwed: 'plan' },
      ],
      agents: [],
    };
    const placement = placeDelivery(readings, input);
    expect(placement.items.map((i) => i.id)).toEqual(['p']);
    const all = cards([sprint()], [releaseRow()]);
    const todo = todoList({
      items: placement.items.map((p) => ({ placement: p, label: p.id, anchor: `delivery-item-${p.id}` })),
      releases: releaseTodoEntries(all, { 'row:release': ready }, { registered: true }),
      ticketAnswer: 'answered',
      tickets: [],
    });
    const release = todo.lines.filter((l) => l.text.startsWith('Approve release'));
    expect(release).toEqual([{ id: 'release:2.35.0', text: 'Approve release 2.35.0',
      verb: 'Approve release',
      label: '2.35.0', reason: '', marker: 'blocks-delivery', markerWords: 'blocks delivery', anchor: all[0]!.anchor, icon: 'release' }]);
    expect(todo.lines[0]).toBe(release[0]);
    expect(todo.counts['blocks-delivery'] + todo.counts.input + todo.counts['clean-up']).toBe(todo.lines.length);
    expect(todo.header).toBe('You block 2 deliveries');
  });

  it('labels the line of a row whose version was not read, and names a row with no PR as not read', () => {
    const all = cards([], [releaseRow({ version: '', pr: null })]);
    expect(all[0]!.stateText).toBe('release PR not read');
    expect(releaseTodoEntries(all, {}, { registered: true })).toEqual([{
      id: 'release-row:row:release', label: '(version not read)', anchor: 'release-card-row-row-release',
      blocks: false, reason: 'The board has not read the release PR yet',
    }]);
  });

  it('owes no line for a card no row binds', () => {
    expect(releaseTodoEntries(cards([sprint({ release: '2.36.0' })], []), {}, { registered: true })).toEqual([]);
    expect(releaseTodoEntries(cards([], []), {}, { registered: true })).toEqual([]);
  });
});

describe('the release to-do line blocks delivery only where the approval can run', () => {
  const short = HEAD.slice(0, 9);
  const all = () => cards([sprint()], [releaseRow()]);
  const lineOf = (pr: ReleasePrReading | null, held: { registered: boolean } | null) => {
    const todo = todoList({ items: [], ticketAnswer: 'answered', tickets: [], releases: releaseTodoEntries(all(), pr === null ? {} : { 'row:release': pr }, held) });
    return { todo, line: todo.lines[0]! };
  };

  it('marks an approvable release blocks delivery and counts it', () => {
    expect(releaseTodoEntries(all(), { 'row:release': ready }, { registered: true })).toEqual([{
      id: 'release:2.35.0', label: '2.35.0', anchor: all()[0]!.anchor, blocks: true, reason: '',
    }]);
    const { todo, line } = lineOf(ready, { registered: true });
    expect(line).toMatchObject({ text: 'Approve release 2.35.0', marker: 'blocks-delivery', reason: '' });
    expect(todo.counts['blocks-delivery']).toBe(1);
    expect(todo.header).toBe('You block 1 delivery');
  });

  it.each([
    ['CI has not reported', { ...ready, ciChecks: undefined, checksSha: undefined }, { registered: true }, `CI has not reported on ${short}`],
    ['CI still runs', { ...ready, ciChecks: 'pending' as const }, { registered: true }, `CI is still running on ${short}`],
    ['no review', { ...ready, plotReview: undefined, plotReviewSha: undefined, plotReviewJudged: undefined, plotReviewCheckedSha: undefined }, { registered: true }, `No review on ${short} yet`],
    ['no passkey registered', ready, { registered: false }, APPROVE_REGISTER_FIRST],
    ['the passkey unread', ready, null, APPROVE_PENDING],
    ['the PR unread', null, { registered: true }, 'The board has not read the release PR yet'],
  ])('keeps a release whose approval cannot run as a waiting line, not counted, where %s', (_name, pr, held, reason) => {
    const { todo, line } = lineOf(pr as ReleasePrReading | null, held);
    expect(line).toMatchObject({
      id: 'release:2.35.0', verb: 'Approve release', label: '2.35.0', reason,
      text: `Approve release 2.35.0 · ${reason}`, marker: 'waits', markerWords: TODO_MARKER_WORDS.waits,
    });
    expect(todo.counts['blocks-delivery']).toBe(0);
    expect(todo.counts.waits).toBe(1);
    expect(todo.header).toBe('You block nothing');
  });

  it('reads blocks false with the origin reason off localhost, and keeps today\'s answer on localhost', () => {
    const held = { registered: true, port: 4173 };
    const TAILNET = 'https://zio.taile33394.ts.net';
    expect(releaseTodoEntries(all(), { 'row:release': ready }, held, TAILNET)).toEqual([{
      id: 'release:2.35.0', label: '2.35.0', anchor: all()[0]!.anchor, blocks: false, reason: passkeyOriginReason(TAILNET, 4173),
    }]);
    expect(releaseTodoEntries(all(), { 'row:release': ready }, held, 'http://localhost:4173')).toEqual([{
      id: 'release:2.35.0', label: '2.35.0', anchor: all()[0]!.anchor, blocks: true, reason: '',
    }]);
  });

  it('reads an unread passkey answer off localhost as pending, never as enabled', () => {
    const away = releaseTodoEntries(all(), { 'row:release': ready }, null, 'https://zio.taile33394.ts.net');
    expect(away).toEqual(releaseTodoEntries(all(), { 'row:release': ready }, null));
    expect(away[0]!.blocks).toBe(false);
  });

  it('lists a waiting release after every marker that counts', () => {
    const todo = todoList({
      items: [{ placement: placeDelivery({ items: [{ id: 'p', kind: 'plan', ownership: 'mine', phase: 'draft' }], agents: [] }, input).items[0]!, label: 'p', anchor: 'a-p' }],
      ticketAnswer: 'answered', tickets: [], releases: releaseTodoEntries(all(), { 'row:release': ready }, null),
    });
    expect(todo.lines.at(-1)!.marker).toBe('waits');
  });
});

describe('releaseCards after the sprint closes', () => {
  // The sprint that named 2.35.0 closed, so no Active sprint names a release; the release PR waits.
  const carried = new Map<string, CountedSlice[]>([
    ['a', [{ id: 'slice:a1', merge: 'merged' }, { id: 'slice:a2', merge: 'merged' }]],
    ['b', [{ id: 'slice:b1', merge: 'merged' }]],
    ['c', [{ id: 'slice:c1', merge: 'open' }]],
  ]);
  const approved = ['a', 'b', 'c'];
  const readings: DeliveryReadings = { items: [{ id: 'slice:c1', kind: 'slice', ownership: 'mine', stage: 'queued' }], agents: [] };
  const section = (sprints: ReleaseCardSprint[]) => {
    const block = releaseBlocks(sprints.map((s) => ({ release: s.release, members: s.members.map((m) => m.slug) })), approved)
      .find((b) => b.release === '')!;
    const rows = block.plans.map((plan) => planRowFacts(plan, '', carried.get(plan)!.map((s) => ({
      name: s.id, state: sliceStateIn(s, readings, input), linked: false, startable: false, waitsFor: '', begun: true,
    }))));
    return headerCounts(rows);
  };
  const after = (sprints: ReleaseCardSprint[], rows: ReleaseRowReading[]) =>
    releaseCards(sprints, rows, directory, noPlans, readings, input, { approved, slicesByPlan: carried });

  it('counts the plans the Release delivery section counts, from the same slices', () => {
    const [card, ...rest] = after([], [releaseRow()]);
    expect(rest).toEqual([]);
    const want = section([]);
    expect(card!.total).toBe(want.total);
    expect(card!.bar!.find((s) => s.state === 'delivered')!.count).toBe(want.delivered);
    expect(card!.total).toBe(4);
    expect(card!.bar!.find((s) => s.state === 'not-started')!.count).toBe(1);
    expect(card!.readingMissing).toBe(false);
  });

  it('titles the card by its version alone where it carries plans', () => {
    const [card] = after([], [releaseRow()]);
    expect(card).toMatchObject({ kind: 'untargeted', title: 'Release 2.35.0', stateText: 'release PR #300 open' });
  });

  it('keeps the counts where the release PR was not read, and says so in the state line', () => {
    const [card] = after([], [releaseRow({ pr: null })]);
    expect(card!.total).toBe(4);
    expect(card).toMatchObject({ title: 'Release 2.35.0', stateText: 'release PR not read' });
  });

  it('leaves out the plans a sprint naming another release holds', () => {
    const [, card] = after([sprint({ release: '2.36.0', members: [member('a')] })], [releaseRow()]);
    expect(card).toMatchObject({ kind: 'untargeted', title: 'Release 2.35.0' });
    expect(card!.total).toBe(2);
  });

  it('says the reading is missing where a carried plan has no merge answer', () => {
    const [card] = releaseCards([], [releaseRow()], directory, noPlans, readings, input, { approved: [...approved, 'unread'], slicesByPlan: carried });
    expect(card).toMatchObject({ bar: null, readingMissing: true, missingText: RELEASE_READING_MISSING });
  });

  it('names a release row that carries no plan as one no sprint targets', () => {
    const [card] = releaseCards([], [releaseRow()], directory, noPlans, readings, input, { approved: [], slicesByPlan: carried });
    expect(card).toMatchObject({ title: 'Release 2.35.0 · no sprint targets it', total: 0 });
  });
});

describe('releaseCards with a delivered docs member', () => {
  it('draws the targeted card\'s bar and no missing reading', () => {
    const seeded = countedSlicesByPlan({
      seen: [],
      slices: [],
      plans: [{ plan: 'docs-plan', phase: 'delivered', type: 'docs', sliceIds: ['slice:docs-plan\0Docs'], planId: 'slice:docs-plan\0' }],
    });
    const [card] = cards([sprint({ members: [member('docs-plan')] })], [releaseRow()], seeded);
    expect(card).toMatchObject({ kind: 'targeted', readingMissing: false });
    expect(card!.missingText).not.toBe(RELEASE_READING_MISSING);
    expect(card!.bar).not.toBeNull();
    expect(card!.bar!.find((s) => s.state === 'delivered')!.count).toBe(1);
  });
});

describe('releaseCards for a version a tag already released', () => {
  const tagged = (tags: ReleaseTagsReading, unbooked: ReleaseUnbookedAnswer = 'none', rows: ReleaseRowReading[] = []) =>
    releaseCards([sprint({ release: '1.2.0' })], rows, directory, noPlans, none, input, undefined, { tags, unbooked });
  const tag120 = { tag: 'v1.2.0', date: '2026-12-03' };

  it('reads released with the tag date and no approve action where tag v1.2.0 exists and no row binds', () => {
    const [card] = tagged([tag120]);
    expect(card).toMatchObject({ rowId: null, unboundReason: '', stateText: 'released v1.2.0 · 2026-12-03' });
    expect(card!.released).toEqual({ tag: 'v1.2.0', date: '2026-12-03', book: null });
  });

  it('offers Book as Released where releaseUnbooked names Delivered plans for that tag', () => {
    const owed = { version: 'v1.2.0', plans: ['a-plan'], sprintOpen: 's1', sprintHeld: null };
    expect(tagged([tag120], owed)[0]!.released).toEqual({ tag: 'v1.2.0', date: '2026-12-03', book: owed });
  });

  it('offers no booking where releaseUnbooked names no plan, or names another version', () => {
    expect(tagged([tag120], { version: 'v1.2.0', plans: [], sprintOpen: 's1', sprintHeld: null })[0]!.released?.book).toBeNull();
    expect(tagged([tag120], { version: 'v1.3.0', plans: ['a-plan'], sprintOpen: null, sprintHeld: null })[0]!.released?.book).toBeNull();
    expect(tagged([tag120], 'unaskable')[0]!.released?.book).toBeNull();
  });

  it('keeps the disabled approve and its reason where no tag and no row exist', () => {
    const [card] = tagged([]);
    expect(card).toMatchObject({ released: null, unboundReason: 'no release PR carries 1.2.0', stateText: 'planned · no release PR yet' });
    expect(releaseCardApprovable(card!, ready, { registered: true })).toEqual({ state: 'disabled', reason: 'no release PR carries 1.2.0' });
  });

  it('keeps the disabled approve where the tag read is unaskable, never reading it as released', () => {
    const [card] = tagged('unaskable');
    expect(card).toMatchObject({ released: null, unboundReason: 'no release PR carries 1.2.0' });
  });

  it('lets a tag win over a bound release PR, and Approve is disabled with no reason', () => {
    const [card] = tagged([tag120], 'none', [releaseRow({ version: '1.2.0' })]);
    expect(card).toMatchObject({ released: { tag: 'v1.2.0', date: '2026-12-03' }, rowId: 'row:release', stateText: 'released v1.2.0 · 2026-12-03' });
    expect(releaseCardApprovable(card!, ready, { registered: true })).toEqual({ state: 'disabled', reason: '' });
  });

  it('keeps releaseApprovable for a bound card whose version has no tag', () => {
    const [card] = tagged([{ tag: 'v1.1.0', date: '2026-11-03' }], 'none', [releaseRow({ version: '1.2.0' })]);
    expect(card).toMatchObject({ released: null, rowId: 'row:release', stateText: 'release PR #300 open' });
    expect(releaseCardApprovable(card!, ready, { registered: true })).toEqual({ state: 'enabled', reason: '' });
  });

  it('keeps releaseApprovable for a bound card where the tag read is unaskable', () => {
    const [card] = tagged('unaskable', 'none', [releaseRow({ version: '1.2.0' })]);
    expect(card).toMatchObject({ released: null, rowId: 'row:release' });
    expect(releaseCardApprovable(card!, ready, { registered: true })).toEqual({ state: 'enabled', reason: '' });
  });

  it('lets a tag win over a row no Active sprint names', () => {
    const all = releaseCards([], [releaseRow({ version: '1.2.0' })], directory, noPlans, none, input, undefined, { tags: [tag120], unbooked: 'none' });
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: 'untargeted', rowId: 'row:release', released: { tag: 'v1.2.0', date: '2026-12-03', book: null } });
    expect(releaseCardApprovable(all[0]!, ready, { registered: true })).toEqual({ state: 'disabled', reason: '' });
  });

  it('reads an older card released where its tag is not the newest', () => {
    const [card] = tagged([tag120, { tag: 'v1.3.0', date: '2026-12-04' }]);
    expect(card!.released).toMatchObject({ tag: 'v1.2.0', date: '2026-12-03' });
  });

  it('compares the tag and the card version through normalizeVersion', () => {
    const all = releaseCards([sprint({ release: 'v1.2.0' })], [], directory, noPlans, none, input, undefined, { tags: [{ tag: 'v1.2.0', date: '2026-12-03' }], unbooked: 'none' });
    expect(all[0]).toMatchObject({ version: '1.2.0', released: { tag: 'v1.2.0' } });
  });

  it('owes the to-do list no approval entry for a released card', () => {
    expect(releaseTodoEntries(tagged([tag120]), {}, { registered: true })).toEqual([]);
  });

  it('owes the to-do list no approval entry for a released card a row binds, with an open, CI-green reading', () => {
    const bound = tagged([tag120], 'none', [releaseRow({ version: '1.2.0' })]);
    expect(bound[0]!.rowId).toBe('row:release');
    expect(releaseTodoEntries(bound, { 'row:release': ready }, { registered: true })).toEqual([]);
  });

  it('keeps the to-do entry for a bound card whose version has no tag', () => {
    const bound = tagged([], 'none', [releaseRow({ version: '1.2.0' })]);
    expect(releaseTodoEntries(bound, { 'row:release': ready }, { registered: true })).toEqual([
      { id: 'release:1.2.0', label: '1.2.0', anchor: 'release-card-1.2.0', blocks: true, reason: '' },
    ]);
  });
});
