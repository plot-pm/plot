import { describe, expect, it } from 'vitest';
import {
  namedOutsideScope,
  releaseOwed,
  releasedRecordNames,
  releaseScope,
  releaseScopeSprintOf,
  scopeItems,
  scopeSlugs,
  sprintCloseHold,
  sprintHoldNames,
  type ReleaseScopePlan,
  type ReleaseTagPlanReading,
  type ReleaseTagSlices,
} from '../src/rules/release-scope.ts';
import type { ReleaseTagPrRow } from '../src/rules/release-tag.ts';

describe('scopeSlugs', () => {
  it('reads unstruck items under Must, Should and Could once each, and nothing under other headings', () => {
    const sprint = [
      '## Sprint Goal', '- [ ] [goal-item] not scope', '',
      '### Must Have', '- [x] [alpha] a', '- [ ] ~~[struck]~~ left', '- [ ] [alpha] again',
      '### Should Have', '- [ ] [beta] b',
      '## Could Have', '- [ ] [gamma] c',
      '## Notes', '- [ ] [note-item] n',
    ].join('\n');
    expect(scopeSlugs(sprint)).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('gives each slug its tier and keeps the stronger tier for a slug under two headings', () => {
    const sprint = [
      '## Could Have', '- [ ] [alpha] a', '- [ ] [gamma] c',
      '### Should Have', '- [ ] [beta] b', '- [ ] [alpha] a again',
      '### Must Have', '- [ ] [gamma] c again',
      '### Should Have', '- [ ] [gamma] c third',
    ].join('\n');
    expect(scopeItems(sprint)).toEqual({
      slugs: ['alpha', 'gamma', 'beta'],
      tiers: { alpha: 'should', gamma: 'must', beta: 'should' },
    });
  });

  it('answers an empty list for a file with no tier', () => {
    expect(scopeSlugs('# S\n\ntext\n')).toEqual([]);
  });
});

describe('sprintCloseHold', () => {
  const p = (slug: string, phase: string, file = `docs/plans/${slug}.md`): ReleaseScopePlan => ({ slug, file, phase, releasedRecord: '' });

  it('names the unfinished Must plans of the sprint only, a missing plan file included', () => {
    const open = { slugs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], tiers: { a: 'must', b: 'must', c: 'should', d: 'must', e: 'must', f: 'must', g: 'must' } as const, openItems: [] };
    const plans = [p('a', 'approved'), p('b', 'delivered'), p('c', 'draft'), p('d', 'superseded'), p('e', 'rejected'), p('f', 'delivered', '')];
    expect(sprintCloseHold(open, plans)).toEqual({ plans: ['a', 'f', 'g'], items: [] });
  });

  it('names an unticked Must item with no plan, and holds nothing on an unticked Should or Could item', () => {
    const open = {
      slugs: [],
      tiers: {},
      openItems: [
        { tier: 'should', text: 'tidy the docs' },
        { tier: 'must', text: 'A second person runs the run sheet' },
        { tier: 'could', text: 'polish' },
      ] as const,
    };
    expect(sprintCloseHold(open, [])).toEqual({ plans: [], items: ['A second person runs the run sheet'] });
    expect(sprintCloseHold({ ...open, openItems: open.openItems.filter((i) => i.tier !== 'must') }, [])).toEqual({ plans: [], items: [] });
  });

  it('labels plans by slug and items as [<text>]', () => {
    expect(sprintHoldNames({ plans: ['a'], items: ['run it'] })).toEqual(['a', '[run it]']);
  });
});

describe('releaseScopeSprintOf — openItems', () => {
  const text = 'A second person runs the Bitbucket run sheet in another repository';
  const file = [
    '# Sprint: s', '', '## Status', '- **State:** Active', '',
    '### Must Have', '- [ ] [a-plan] the plan', `- [ ] ${text} <!-- pr: owner/repo#12 -->`, '- [x] ticked with no plan',
    '### Should Have', '- [ ] a should item',
    '### Deferred', '- [ ] deferred item',
  ].join('\n');

  it('reads the unticked items with no plan under Must, Should and Could, without their comment tail', () => {
    expect(releaseScopeSprintOf('docs/sprints/2026-W50-s.md', file).openItems).toEqual([
      { tier: 'must', text },
      { tier: 'should', text: 'a should item' },
    ]);
  });

  it('answers an empty list for a sprint with no item that names no plan', () => {
    expect(releaseScopeSprintOf('docs/sprints/s.md', '### Must Have\n- [ ] [a-plan] x\n').openItems).toEqual([]);
  });
});

describe('namedOutsideScope', () => {
  it('names each plan outside the scope once, through its slug, and skips in-scope and plan-less changesets', () => {
    const shipped = [
      { file: 'a.md', plan: 'docs/plans/2026-10-01-alpha.md' },
      { file: 'b.md', plan: 'docs/plans/2026-10-02-omega.md' },
      { file: 'c.md', plan: 'docs/plans/2026-10-02-omega.md' },
      { file: 'd.md', plan: '' },
    ];
    expect(namedOutsideScope(shipped, ['alpha'])).toEqual(['omega']);
  });
});

describe('releaseScope — the tag arm', () => {
  const plan = (slug: string, over: Partial<ReleaseScopePlan> = {}): ReleaseScopePlan => ({
    slug,
    file: `docs/plans/2026-11-01-${slug}.md`,
    phase: 'delivered',
    releasedRecord: '',
    ...over,
  });
  const pr = (number: number, at: string, tags: readonly string[]): ReleaseTagPrRow => ({
    number,
    mergeCommit: `m${number}`,
    mergedAt: at,
    containingTags: tags,
  });
  const reading = (merges: readonly ReleaseTagPrRow[], over: Partial<ReleaseTagPlanReading> = {}): ReleaseTagPlanReading => ({
    references: merges.map((m) => ({ reference: { repo: '', number: m.number }, deferred: false })),
    merges,
    foreignCommit: false,
    ...over,
  });
  const scopeOf = (plans: readonly ReleaseScopePlan[], slices: ReleaseTagSlices, version = 'v2.37.0') =>
    releaseScope(version, '2026-11-27', [], [], slices, plans);

  it('books a Delivered plan whose every slice first shipped in the tag', () => {
    const slices = new Map([['a', reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0']), pr(2, '2026-11-26T00:00:00Z', ['v2.37.0', 'v2.38.0'])])]]);
    expect(scopeOf([plan('a')], slices)).toMatchObject({ tagged: ['a'], tagSkipped: [] });
  });

  it('leaves a plan with one slice before the tag and one after, and the next release books it', () => {
    const slices = new Map([['a', reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0', 'v2.38.0']), pr(2, '2026-11-28T00:00:00Z', ['v2.38.0'])])]]);
    expect(scopeOf([plan('a')], slices)).toMatchObject({ tagged: [], tagSkipped: [{ slug: 'a', reason: 'slice-after-tag' }] });
    expect(scopeOf([plan('a')], slices, 'v2.38.0')).toMatchObject({ tagged: ['a'], tagSkipped: [] });
  });

  it('leaves out a plan whose slices all lie before the previous tag, and names nothing', () => {
    const slices = new Map([['a', reading([pr(1, '2026-10-01T00:00:00Z', ['v2.35.0', 'v2.36.0', 'v2.37.0'])])]]);
    expect(scopeOf([plan('a')], slices)).toMatchObject({ tagged: [], tagSkipped: [] });
  });

  it('names a plan with a slice merged with no merge subject, and a branch naming no PR', () => {
    const unmerged = reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0']), { number: 2, mergeCommit: '', mergedAt: '', containingTags: [] }]);
    const bare = reading([pr(3, '2026-11-25T00:00:00Z', ['v2.37.0'])], {
      references: [{ reference: { repo: '', number: 3 }, deferred: false }, { reference: null, deferred: false }],
    });
    const slices = new Map([['a', unmerged], ['b', bare]]);
    expect(scopeOf([plan('a'), plan('b')], slices).tagSkipped).toEqual([
      { slug: 'a', reason: 'no-merge-subject' },
      { slug: 'b', reason: 'no-merge-subject' },
    ]);
  });

  it('names a plan whose slice lives in another repository', () => {
    const foreign = reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0'])], { foreignCommit: true });
    expect(scopeOf([plan('a')], new Map([['a', foreign]])).tagSkipped).toEqual([{ slug: 'a', reason: 'slice-foreign' }]);
  });

  it('ignores a deferred branch with no PR', () => {
    const r = reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0'])], {
      references: [{ reference: { repo: '', number: 1 }, deferred: false }, { reference: null, deferred: true }],
    });
    expect(scopeOf([plan('a')], new Map([['a', r]])).tagged).toEqual(['a']);
  });

  it('names an Approved plan and a Released plan with a slice in the tag, and books neither', () => {
    const r = reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0'])]);
    const slices = new Map([['a', r], ['b', r], ['c', r]]);
    const plans = [plan('a', { phase: 'approved' }), plan('b', { phase: 'released' }), plan('c', { releasedRecord: '2026-11-27, v2.37.0' })];
    expect(scopeOf(plans, slices)).toMatchObject({
      tagged: [],
      tagSkipped: [
        { slug: 'a', reason: 'not-delivered' },
        { slug: 'b', reason: 'already-released' },
        { slug: 'c', reason: 'already-released' },
      ],
    });
  });

  it('books a plan the commits it names ship in the tag', () => {
    const r = reading([{ number: 0, mergeCommit: 'abc1234', mergedAt: '2026-11-25T00:00:00Z', containingTags: ['v2.37.0'] }], { references: [] });
    expect(scopeOf([plan('a')], new Map([['a', r]])).tagged).toEqual(['a']);
  });

  it('books nothing from the tag where the tag reading is unaskable', () => {
    expect(scopeOf([plan('a')], 'unaskable')).toMatchObject({ tagged: [], tagSkipped: [] });
  });

  it('leaves the tag arm a plan the sprint or a changeset already holds', () => {
    const r = reading([pr(1, '2026-11-25T00:00:00Z', ['v2.37.0'])]);
    const sprints = [{ slug: 's', state: 'Active', start: '', release: '2.37.0', slugs: ['a'], tiers: {}, openItems: [] }];
    const shipped = [{ file: 'x.md', plan: 'docs/plans/2026-11-01-b.md' }];
    const scope = releaseScope('v2.37.0', '2026-11-27', sprints, shipped, new Map([['a', r], ['b', r], ['c', r]]), [plan('a'), plan('b'), plan('c')]);
    expect(scope).toMatchObject({ sprintSlugs: ['a'], named: ['b'], tagged: ['c'] });
    expect(releaseOwed(scope, [plan('a'), plan('b'), plan('c')])).toEqual(['a', 'b', 'c']);
  });
});

describe('releaseScope — the sprint arm reads the tag', () => {
  const plan = (slug: string, over: Partial<ReleaseScopePlan> = {}): ReleaseScopePlan => ({
    slug,
    file: `docs/plans/2026-11-01-${slug}.md`,
    phase: 'delivered',
    releasedRecord: '',
    ...over,
  });
  const pr = (number: number, tags: readonly string[], mergeCommit = `m${number}`): ReleaseTagPrRow => ({
    number,
    mergeCommit,
    mergedAt: mergeCommit === '' ? '' : '2026-11-25T00:00:00Z',
    containingTags: tags,
  });
  const reading = (merges: readonly ReleaseTagPrRow[], over: Partial<ReleaseTagPlanReading> = {}): ReleaseTagPlanReading => ({
    references: merges.map((m) => ({ reference: { repo: '', number: m.number }, deferred: false })),
    merges,
    foreignCommit: false,
    ...over,
  });
  const sprintOf = (slugs: readonly string[]) => [{ slug: 's', state: 'Closed', start: '', release: '2.37.0', slugs, tiers: {}, openItems: [] }];
  const scopeOf = (plans: readonly ReleaseScopePlan[], slices: ReleaseTagSlices) =>
    releaseScope('v2.37.0', '2026-11-27', sprintOf(plans.map((p) => p.slug)), [], slices, plans);

  const inTag = reading([pr(1, ['v2.37.0'])]);
  const afterTag = reading([pr(2, ['v2.38.0'])]);
  const split = reading([pr(3, ['v2.37.0', 'v2.38.0']), pr(4, ['v2.38.0'])]);
  const before = reading([pr(5, ['v2.36.0', 'v2.37.0'])]);

  it('holds back a slice-after-tag plan and an outside plan with their reasons, and does not owe them', () => {
    const plans = [plan('split'), plan('before'), plan('later')];
    const scope = scopeOf(plans, new Map([['split', split], ['before', before], ['later', afterTag]]));
    expect(scope.sprintHeldBack).toEqual([
      { slug: 'split', reason: 'slice-after-tag' },
      { slug: 'before', reason: 'outside' },
      { slug: 'later', reason: 'outside' },
    ]);
    expect(scope.sprintUnproven).toEqual([]);
    expect(releaseOwed(scope, plans)).toEqual([]);
  });

  it('owes an in-tag sprint plan and names it in neither list', () => {
    const scope = scopeOf([plan('a')], new Map([['a', inTag]]));
    expect(scope).toMatchObject({ sprintHeldBack: [], sprintUnproven: [] });
    expect(releaseOwed(scope, [plan('a')])).toEqual(['a']);
  });

  it('owes a no-merge-subject and a slice-foreign sprint plan and names both unproven', () => {
    const squashed = reading([pr(1, [], '')]);
    const foreign = reading([pr(2, ['v2.38.0'])], { foreignCommit: true });
    const plans = [plan('squashed'), plan('foreign')];
    const scope = scopeOf(plans, new Map([['squashed', squashed], ['foreign', foreign]]));
    expect(scope).toMatchObject({ sprintHeldBack: [], sprintUnproven: ['squashed', 'foreign'] });
    expect(releaseOwed(scope, plans)).toEqual(['squashed', 'foreign']);
  });

  it('owes a sprint plan whose only slice is deferred, and one with Impl: none, and names both unproven', () => {
    const deferred = reading([], { references: [{ reference: null, deferred: true }] });
    const none = reading([], { references: [] });
    const plans = [plan('deferred'), plan('none')];
    const scope = scopeOf(plans, new Map([['deferred', deferred], ['none', none]]));
    expect(scope).toMatchObject({ sprintHeldBack: [], sprintUnproven: ['deferred', 'none'] });
    expect(releaseOwed(scope, plans)).toEqual(['deferred', 'none']);
  });

  it('owes a sprint plan with no reading, and every sprint plan where the reading is unaskable', () => {
    const plans = [plan('a'), plan('b')];
    const missing = scopeOf(plans, new Map([['b', afterTag]]));
    expect(missing.sprintHeldBack).toEqual([{ slug: 'b', reason: 'outside' }]);
    expect(releaseOwed(missing, plans)).toEqual(['a']);
    const unaskable = scopeOf(plans, 'unaskable');
    expect(unaskable).toMatchObject({ sprintHeldBack: [], sprintUnproven: [] });
    expect(releaseOwed(unaskable, plans)).toEqual(['a', 'b']);
  });

  it('leaves a sprint plan with a Released record or in phase released to the record test', () => {
    const plans = [plan('recorded', { releasedRecord: '2026-11-20, v2.36.0' }), plan('released', { phase: 'released' })];
    const scope = scopeOf(plans, new Map([['recorded', afterTag], ['released', afterTag]]));
    expect(scope).toMatchObject({ sprintHeldBack: [], sprintUnproven: [] });
    expect(releaseOwed(scope, plans)).toEqual(['released']);
  });
});

describe('releasedRecordNames', () => {
  it.each([
    ['2026-12-23, v1.2.3', 'v1.2.3', true],
    ['2026-12-23, 1.2.3', 'v1.2.3', true],
    ['2026-12-23, v1.2.3', '1.2.3', true],
    ['2026-04-05, v1.0.0-beta.3 — resolved by ancestry', 'v1.0.0-beta.3', true],
    ['2026-12-23, v1.2.2', 'v1.2.3', false],
    ['2026-12-23, v1.2.30', 'v1.2.3', false],
    ['2026-12-23', 'v1.2.3', false],
    ['', 'v1.2.3', false],
    ['2026-12-23, v1.2.3', '', false],
  ] as const)('reads %j against %j as %s', (record, version, expected) => {
    expect(releasedRecordNames(record, version)).toBe(expected);
  });
});
