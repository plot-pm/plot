import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { ReleaseChangeset } from '../src/rules/release-prepare.ts';
import { releaseScopeSprintOf, type ReleaseTagPlanReading, type ReleaseTagSlices } from '../src/rules/release-scope.ts';
import { releaseFinish, type FinishSprint, type ReleaseFinishReadings, type ScopePlan } from '../src/workflows/release-finish.ts';

const plan = (slug: string, over: Partial<ScopePlan> = {}): ScopePlan => ({
  slug,
  file: `docs/plans/2026-10-01-${slug}.md`,
  type: 'feature',
  phase: 'delivered',
  releasedRecord: '',
  ...over,
});

const sprint = (over: Partial<FinishSprint> = {}): FinishSprint => ({
  slug: 'w44',
  file: 'docs/sprints/2026-w44.md',
  link: 'docs/sprints/active/2026-w44.md',
  state: 'Active',
  start: '2026-10-20',
  release: '',
  slugs: undefined as unknown as readonly string[],
  tiers: undefined as unknown as FinishSprint['tiers'],
  openItems: [],
  ...over,
});

/** The finish's readings; `scope` is the sprint's plans and `outside` every other plan file. */
type Over = Partial<ReleaseFinishReadings> & { scope?: ScopePlan[]; outside?: ScopePlan[] };

const readings = (over: Over = {}): ReleaseFinishReadings => {
  const { scope = [plan('a'), plan('b', { type: 'docs' }), plan('c', { type: 'infra' })], outside = [], ...rest } = over;
  const sprints = (rest.sprints ?? [sprint()])
    .map((s) => (s.slugs === undefined ? { ...s, slugs: scope.map((p) => p.slug) } : s))
    .map((s) => (s.tiers === undefined ? { ...s, tiers: Object.fromEntries(s.slugs.map((slug) => [slug, 'must' as const])) } : s));
  return {
    caller: 'person',
    version: 'v2.30.0',
    tagExists: true,
    tagDate: '',
    shipped: [],
    tagSlices: new Map(),
    ...rest,
    plans: rest.plans ?? [...scope, ...outside],
    sprints,
  };
};

const input = { on: '2026-10-30' };

const reasonOf = (r: ReleaseFinishReadings) => {
  const out = releaseFinish(r, input);
  return out.outcome === 'refused' ? out.reason : out.outcome;
};

describe('releaseFinish — books a release in one commit', () => {
  it('refuses an unattended caller and a fleetd caller', () => {
    expect(reasonOf(readings({ caller: 'unattended' }))).toBe('unattended');
    expect(reasonOf(readings({ caller: 'fleetd' }))).toBe('unattended');
  });

  it('refuses tag-absent and writes nothing', () => {
    const out = releaseFinish(readings({ tagExists: false }), input);
    expect(out.outcome).toBe('refused');
    expect(out).toMatchObject({ reason: 'tag-absent' });
  });

  it('books docs and infra plans as Released with the others', () => {
    const out = releaseFinish(readings(), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    const phases = out.writes.filter((w) => w.kind === 'plan-phase').map((w) => w.file);
    expect(phases).toHaveLength(3);
  });

  it('writes one commit and one push, with the sprint close in that commit', () => {
    const out = releaseFinish(readings(), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    const commits = out.writes.filter((w) => w.kind === 'commit');
    expect(commits).toHaveLength(1);
    expect(out.writes.filter((w) => w.kind === 'push')).toHaveLength(1);
    expect(out.detail.closeSprint).toEqual({
      slug: 'w44',
      file: 'docs/sprints/2026-w44.md',
      link: 'docs/sprints/active/2026-w44.md',
      actualEnd: '2026-10-30',
    });
    expect(commits[0]).toMatchObject({
      paths: expect.arrayContaining(['docs/sprints/2026-w44.md', 'docs/sprints/active/2026-w44.md']),
    });
  });

  it('records each plan with the date and the version', () => {
    const out = releaseFinish(readings({ scope: [plan('a')] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.writes).toContainEqual({
      kind: 'plan-record',
      file: 'docs/plans/2026-10-01-a.md',
      field: 'Released',
      value: '2026-10-30, v2.30.0',
    });
  });

  it('answers already-released and writes nothing on a second run', () => {
    const done = readings({
      scope: [plan('a', { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' })],
      sprints: [sprint({ state: 'Closed' })],
    });
    expect(reasonOf(done)).toBe('already-released');
  });

  it('books only the plans not yet released and still closes an open sprint', () => {
    const half = readings({
      scope: [plan('a', { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' }), plan('b')],
    });
    const out = releaseFinish(half, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['b']);
    expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
  });

  it('books the Delivered plans and names an unfinished sprint plan with its tier and phase', () => {
    const out = releaseFinish(
      readings({ scope: [plan('a'), plan('d', { phase: 'approved' })], sprints: [sprint({ tiers: { a: 'must', d: 'should' } })] }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a']);
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: d (should, phase approved)');
  });

  it('names a scope plan whose file is missing and books the rest', () => {
    const out = releaseFinish(
      readings({ scope: [plan('a'), plan('e', { file: '' })], sprints: [sprint({ tiers: { a: 'must', e: 'could' } })] }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a']);
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: e (could, no plan file)');
  });

  it('names a sprint slug that no plan file carries as having no plan file', () => {
    const out = releaseFinish(
      readings({ scope: [plan('a')], sprints: [sprint({ slugs: ['a', 'zz'], tiers: { a: 'must', zz: 'should' } })] }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a']);
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: zz (should, no plan file)');
  });

  it('names an unfinished sprint plan with no tier reading as having no tier, and does not hold on it', () => {
    const out = releaseFinish(readings({ scope: [plan('a'), plan('u', { phase: 'approved' })], sprints: [sprint({ tiers: { a: 'must' } })] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: u (no tier, phase approved)');
    expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
  });

  it('closes the sprint where only a Should and a Could are unfinished and every Must is Delivered', () => {
    const out = releaseFinish(
      readings({
        scope: [plan('a'), plan('s', { phase: 'approved' }), plan('c', { phase: 'draft' })],
        sprints: [sprint({ tiers: { a: 'must', s: 'should', c: 'could' } })],
      }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: s (should, phase approved), c (could, phase draft)');
  });

  it('holds the sprint open on an unfinished Must and still books the Delivered plans', () => {
    const out = releaseFinish(
      readings({ scope: [plan('a'), plan('b'), plan('m', { phase: 'approved' })], sprints: [sprint({ state: 'Planned' })] }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b']);
    expect(out.detail.closeSprint).toBeNull();
    expect(out.detail.notes).toContain('sprint w44 left open: 1 Must item(s) unfinished: m; close it with /plot-sprint close');
    const commit = out.writes.find((w) => w.kind === 'commit');
    expect(commit).toMatchObject({ paths: ['docs/plans/2026-10-01-a.md', 'docs/plans/2026-10-01-b.md'] });
  });

  describe('an item with no plan', () => {
    const goal = 'A second person runs the Bitbucket run sheet';

    it('holds the sprint open on an unticked Must item while every Must plan is Delivered, and still books', () => {
      const out = releaseFinish(readings({ scope: [plan('a'), plan('b')], sprints: [sprint({ openItems: [{ tier: 'must', text: goal }] })] }), input);
      if (out.outcome === 'refused') throw new Error(out.detail);
      expect(out.detail.booked).toEqual(['a', 'b']);
      expect(out.detail.closeSprint).toBeNull();
      expect(out.detail.notes).toContain(`sprint w44 left open: 1 Must item(s) unfinished: [${goal}]; close it with /plot-sprint close`);
      expect(out.writes.find((w) => w.kind === 'commit')).toMatchObject({ paths: ['docs/plans/2026-10-01-a.md', 'docs/plans/2026-10-01-b.md'] });
    });

    it('counts plans and items in the left-open note', () => {
      const out = releaseFinish(
        readings({ scope: [plan('a'), plan('m', { phase: 'approved' })], sprints: [sprint({ openItems: [{ tier: 'must', text: goal }] })] }),
        input,
      );
      if (out.outcome === 'refused') throw new Error(out.detail);
      expect(out.detail.notes).toContain(`sprint w44 left open: 2 Must item(s) unfinished: m, [${goal}]; close it with /plot-sprint close`);
    });

    it('closes the sprint where the same item is ticked', () => {
      const file = ['# Sprint: w44', '', '## Status', '- **State:** Active', '', '### Must Have', '- [x] [a] the plan', `- [x] ${goal}`].join('\n');
      const read = releaseScopeSprintOf('docs/sprints/2026-w44.md', file);
      const out = releaseFinish(readings({ scope: [plan('a')], sprints: [sprint({ ...read, slug: 'w44', start: '2026-10-20' })] }), input);
      if (out.outcome === 'refused') throw new Error(out.detail);
      expect(read.openItems).toEqual([]);
      expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
    });

    it('closes the sprint on an unticked Should item and names it with its tier in the unfinished note', () => {
      const out = releaseFinish(readings({ scope: [plan('a')], sprints: [sprint({ openItems: [{ tier: 'should', text: 'tidy the docs' }] })] }), input);
      if (out.outcome === 'refused') throw new Error(out.detail);
      expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
      expect(out.detail.notes).toContain('not booked, unfinished in sprint w44: [tidy the docs] (should, no plan, unticked)');
    });

    it('answers already-released naming the item where nothing is owed and only the item holds', () => {
      const out = releaseFinish(
        readings({
          scope: [plan('a', { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' })],
          sprints: [sprint({ openItems: [{ tier: 'must', text: goal }] })],
        }),
        input,
      );
      expect(out).toMatchObject({ outcome: 'refused', reason: 'already-released' });
      if (out.outcome === 'refused') {
        expect(out.detail).toContain(`sprint w44 stays open: 1 Must item(s) unfinished: [${goal}] (no plan, unticked)`);
        expect(out.detail).not.toContain('the sprint is closed');
      }
    });
  });

  it('closes the sprint where a Must is superseded or rejected', () => {
    for (const phase of ['superseded', 'rejected']) {
      const out = releaseFinish(readings({ scope: [plan('a'), plan('w', { phase })] }), input);
      if (out.outcome === 'refused') throw new Error(out.detail);
      expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
      expect(out.detail.booked).toEqual(['a']);
    }
  });

  it('does not hold the open sprint on an unfinished Must of a closed sibling naming the same version', () => {
    const out = releaseFinish(
      readings({
        scope: [plan('a'), plan('d', { phase: 'approved' })],
        sprints: [
          sprint({ slug: 'w43', file: 'docs/sprints/2026-w43.md', link: '', state: 'Closed', release: '2.30.0', slugs: ['d'] }),
          sprint({ release: '2.30.0', slugs: ['a'] }),
        ],
      }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a']);
    expect(out.detail.closeSprint).toMatchObject({ slug: 'w44' });
    expect(out.detail.notes).toContain('not booked, unfinished in sprint w43: d (must, phase approved)');
  });

  it('answers already-released naming the Must where nothing is owed and the sprint is held', () => {
    const out = releaseFinish(
      readings({
        scope: [plan('a', { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' }), plan('m', { phase: 'approved' }), plan('n', { file: '' })],
      }),
      input,
    );
    expect(out).toMatchObject({ outcome: 'refused', reason: 'already-released' });
    if (out.outcome === 'refused') {
      expect(out.detail).toContain('nothing remains to book for v2.30.0; sprint w44 stays open: 2 Must item(s) unfinished: m (phase approved), n (no plan file)');
      expect(out.detail).not.toContain('the sprint is closed');
    }
  });

  it('leaves a held sprint untouched at the next version\'s finish', () => {
    const shipped = [{ file: 'x.md', plan: 'docs/plans/2026-10-01-x.md' }];
    const out = releaseFinish(
      readings({
        version: 'v2.31.0',
        scope: [plan('a', { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' }), plan('m', { phase: 'approved' })],
        outside: [plan('x')],
        sprints: [sprint({ release: '2.30.0' })],
        shipped,
      }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['x']);
    expect(out.detail.closeSprint).toBeNull();
    expect(out.writes.find((w) => w.kind === 'commit')).toMatchObject({ paths: ['docs/plans/2026-10-01-x.md'] });
  });

  it('names the sprint file where the active index names none', () => {
    const unlinked = (slug: string) => sprint({ slug, file: `docs/sprints/2026-${slug}.md`, link: '' });
    const ambiguous = releaseFinish(readings({ sprints: [unlinked('w44'), unlinked('w46')] }), input);
    expect(ambiguous).toMatchObject({ outcome: 'refused', reason: 'sprint-ambiguous' });
    if (ambiguous.outcome === 'refused') expect(ambiguous.detail).toContain('docs/sprints/2026-w44.md, docs/sprints/2026-w46.md');
  });

  it('books with no sprint to close, from the shipped changesets alone', () => {
    const shipped = ['a', 'b', 'c'].map((slug) => ({ file: `${slug}.md`, plan: `docs/plans/2026-10-01-${slug}.md` }));
    const out = releaseFinish(readings({ sprints: [], shipped }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.closeSprint).toBeNull();
    expect(out.writes.find((w) => w.kind === 'commit')).toMatchObject({
      paths: ['docs/plans/2026-10-01-a.md', 'docs/plans/2026-10-01-b.md', 'docs/plans/2026-10-01-c.md'],
    });
  });

  it('refuses sprint-ambiguous when two open sprints are in scope, naming both', () => {
    const two = readings({ sprints: [sprint(), sprint({ slug: 'w46', link: 'docs/sprints/active/2026-w46.md' })] });
    const out = releaseFinish(two, input);
    expect(out).toMatchObject({ outcome: 'refused', reason: 'sprint-ambiguous' });
    if (out.outcome === 'refused') {
      expect(out.detail).toContain('docs/sprints/active/2026-w44.md');
      expect(out.detail).toContain('docs/sprints/active/2026-w46.md');
    }
  });

  it('books the shipped changesets and notes an active sprint naming another version, leaving it open', () => {
    const shipped = [{ file: 'x.md', plan: 'docs/plans/2026-10-01-x.md' }];
    const out = releaseFinish(readings({ sprints: [sprint({ release: '2.31.0' })], outside: [plan('x')], shipped }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['x']);
    expect(out.detail.closeSprint).toBeNull();
    expect(out.detail.notes).toContain('open sprint w44 names 2.31.0; left open');
  });

  it('ignores an open sprint naming another version where another open sprint is in scope', () => {
    const two = readings({
      sprints: [sprint({ release: '2.31.0' }), sprint({ slug: 'w46', file: 'docs/sprints/2026-w46.md', link: 'docs/sprints/active/2026-w46.md' })],
    });
    const out = releaseFinish(two, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.closeSprint).toMatchObject({ slug: 'w46' });
  });

  it('refuses sprint-ambiguous where two open sprints name the version', () => {
    const two = readings({
      sprints: [sprint({ release: '2.30.0' }), sprint({ slug: 'w46', link: 'docs/sprints/active/2026-w46.md', release: '2.30.0' })],
    });
    expect(reasonOf(two)).toBe('sprint-ambiguous');
  });

  it('books nothing for an Approved plan of a sprint naming another version', () => {
    const other = readings({
      scope: [plan('a'), plan('d', { phase: 'approved' })],
      sprints: [sprint({ release: '2.31.0' })],
    });
    expect(reasonOf(other)).toBe('already-released');
  });

  it('matches 2.30.0 against v2.30.0, ignoring the leading v on both sides', () => {
    const out = releaseFinish(readings({ version: 'v2.30.0', sprints: [sprint({ release: '2.30.0' })] }), input);
    expect(out.outcome).toBe('decided');
  });

  it('does not refuse a sprint with no Release field', () => {
    const out = releaseFinish(readings({ sprints: [sprint({ release: '' })] }), input);
    expect(out.outcome).toBe('decided');
  });

  it('closes a Committed sprint through the sprint transition, its state word trimmed', () => {
    const out = releaseFinish(readings({ sprints: [sprint({ state: ' Committed ' })] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.closeSprint).toMatchObject({ actualEnd: '2026-10-30' });
  });

  it('refuses sprint-unclosable with the transition rule that fired', () => {
    const planned = releaseFinish(readings({ sprints: [sprint({ state: 'Planned' })] }), input);
    expect(planned).toMatchObject({ outcome: 'refused', reason: 'sprint-unclosable' });
    if (planned.outcome === 'refused') expect(planned.detail).toContain('state-unrecognised');
    const early = releaseFinish(readings({ sprints: [sprint({ start: '2026-11-01' })] }), input);
    expect(early).toMatchObject({ outcome: 'refused', reason: 'sprint-unclosable' });
    if (early.outcome === 'refused') expect(early.detail).toContain('close-date-before-start');
  });
});

describe('releaseFinish — the three sources', () => {
  const inTag = (n: number): ReleaseTagPlanReading => ({
    references: [{ reference: { repo: '', number: n }, deferred: false }],
    merges: [{ number: n, mergeCommit: `m${n}`, mergedAt: '2026-10-29T10:00:00Z', containingTags: ['v2.30.0'] }],
    foreignCommit: false,
  });

  it('books a sprint-named release\'s sprint, changeset and tag plans once each, under the first source', () => {
    const tagSlices = new Map([['a', inTag(1)], ['x', inTag(2)], ['t', inTag(3)]]);
    const r = readings({
      sprints: [sprint({ release: '2.30.0' })],
      outside: [plan('x'), plan('t')],
      shipped: [{ file: 'a.md', plan: 'docs/plans/2026-10-01-a.md' }, { file: 'x.md', plan: 'docs/plans/2026-10-01-x.md' }],
      tagSlices,
    });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c', 'x', 't']);
    expect(out.detail.notes[0]).toBe('booked: a (sprint), b (sprint), c (sprint), x (changeset), t (tag).');
    expect(out.detail.closeSprint?.slug).toBe('w44');
  });

  it('closes no sprint on the tag arm alone', () => {
    const out = releaseFinish(readings({ scope: [], sprints: [], outside: [plan('t')], tagSlices: new Map([['t', inTag(3)]]) }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['t']);
    expect(out.detail.closeSprint).toBeNull();
  });
});

describe('releaseFinish — plans outside the sprint', () => {
  const named = (slug: string) => ({ file: `${slug}.md`, plan: `docs/plans/2026-10-01-${slug}.md` });
  const notesOf = (r: ReleaseFinishReadings): readonly string[] => {
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    return out.detail.notes;
  };

  it('books a Delivered plan outside the sprint that a shipped changeset names', () => {
    const out = releaseFinish(readings({ outside: [plan('x')], shipped: [named('x')] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c', 'x']);
    expect(out.detail.notes).toEqual(['booked: a (sprint), b (sprint), c (sprint), x (changeset).']);
    expect(out.writes.filter((w) => w.kind === 'plan-phase').map((w) => w.file)).toContain('docs/plans/2026-10-01-x.md');
  });

  it('names a Delivered plan no changeset names and does not book it', () => {
    const r = readings({ outside: [plan('y')] });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    expect(notesOf(r).join('\n')).toContain('not booked: y');
  });

  it('skips and names a named Approved plan and a named missing path, and still books the scope', () => {
    const r = readings({
      outside: [plan('p', { phase: 'approved' })],
      shipped: [named('p'), named('ghost')],
    });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    const text = notesOf(r).join('\n');
    expect(text).toContain('p (phase approved)');
    expect(text).toContain('ghost (no plan file)');
  });

  it('names nothing for a named Delivered plan that already holds its Released record', () => {
    const r = readings({ outside: [plan('r', { releasedRecord: '2026-09-01, v2.29.0' })], shipped: [named('r')] });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    expect(out.detail.notes).toEqual(['booked: a (sprint), b (sprint), c (sprint).']);
  });

  it('books the scope and names shipped-unread where the changesets are unaskable', () => {
    const r = readings({ outside: [plan('x')], shipped: 'unaskable' });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    expect(notesOf(r).join('\n')).toContain('shipped-unread');
    expect(notesOf(r).join('\n')).toContain('not booked: x');
  });

  it('matches a plan: path to the scope through its slug', () => {
    const out = releaseFinish(readings({ shipped: [named('a')] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
  });
});

describe('releaseFinish — a closed sprint names the version', () => {
  const closed = (over: Partial<FinishSprint> = {}) =>
    sprint({ slug: 'w47', file: 'docs/sprints/2026-w47.md', link: '', state: 'Closed', release: '2.30.0', ...over });

  it('books a closed sprint\'s scope and leaves the sprint closed', () => {
    const out = releaseFinish(readings({ sprints: [closed()] }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    expect(out.detail.closeSprint).toBeNull();
  });

  it('answers already-released on a second run', () => {
    const done = readings({
      scope: ['a', 'b', 'c'].map((slug) => plan(slug, { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' })),
      sprints: [closed()],
    });
    expect(reasonOf(done)).toBe('already-released');
  });

  const shippedIn = (n: number, tags: readonly string[]): ReleaseTagPlanReading => ({
    references: [{ reference: { repo: '', number: n }, deferred: false }],
    merges: [{ number: n, mergeCommit: `m${n}`, mergedAt: '2026-11-10T10:00:00Z', containingTags: tags }],
    foreignCommit: false,
  });

  it('books nothing on a re-run for a sprint plan delivered after the tag, and names it with its reason', () => {
    const released = ['a', 'b'].map((slug) => plan(slug, { phase: 'released', releasedRecord: '2026-10-30, v2.30.0' }));
    const r = readings({
      scope: [...released, plan('late')],
      sprints: [closed()],
      tagSlices: new Map([['late', shippedIn(9, ['v2.31.0'])]]),
    });
    const out = releaseFinish(r, input);
    expect(out).toMatchObject({ outcome: 'refused', reason: 'already-released' });
    if (out.outcome !== 'refused') return;
    expect(out.detail).toBe('nothing remains to book for v2.30.0; in the sprint and not in the tag: late (outside). Nothing is written.');
  });

  it('books the in-tag sprint plans, marks the unproven one and names the held-back one', () => {
    const r = readings({
      scope: [plan('a'), plan('squashed'), plan('split')],
      sprints: [closed()],
      tagSlices: new Map([
        ['a', shippedIn(1, ['v2.30.0'])],
        ['squashed', { references: [{ reference: { repo: '', number: 2 }, deferred: false }], merges: [{ number: 2, mergeCommit: '', mergedAt: '', containingTags: [] }], foreignCommit: false }],
        ['split', { references: [3, 4].map((number) => ({ reference: { repo: '', number }, deferred: false })), merges: [shippedIn(3, ['v2.30.0', 'v2.31.0']).merges[0], shippedIn(4, ['v2.31.0']).merges[0]], foreignCommit: false }],
      ]),
    });
    const out = releaseFinish(r, input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'squashed']);
    expect(out.detail.notes[0]).toBe('booked: a (sprint), squashed (sprint, unproven by the tag).');
    expect(out.detail.notes).toContain('in the sprint and not in the tag: split (slice-after-tag).');
    const files = out.writes.filter((w) => w.kind === 'plan-phase').map((w) => w.file);
    expect(files).toEqual(['docs/plans/2026-10-01-a.md', 'docs/plans/2026-10-01-squashed.md']);
  });

  it('books a closed sprint while an active sprint names the next version', () => {
    const out = releaseFinish(
      readings({ sprints: [closed(), sprint({ slug: 'w48', release: '2.31.0', slugs: ['z'] })], outside: [plan('z', { phase: 'approved' })] }),
      input,
    );
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(['a', 'b', 'c']);
    expect(out.detail.closeSprint).toBeNull();
  });

  it('does not refuse for a closed sprint that names another version', () => {
    const out = releaseFinish(readings({ sprints: [closed({ release: '2.29.0', slugs: ['old'] }), closed()] }), input);
    expect(out.outcome).toBe('decided');
  });

  it('notes an active sprint naming another version and does not note a closed one', () => {
    const shipped = [{ file: 'x.md', plan: 'docs/plans/2026-10-01-x.md' }];
    const notesFor = (s: FinishSprint) => {
      const out = releaseFinish(readings({ sprints: [s], scope: [], outside: [plan('x')], shipped }), input);
      if (out.outcome === 'refused') throw new Error(out.detail);
      return out.detail.notes;
    };
    expect(notesFor(closed({ release: '2.31.0' })).filter((n) => !n.startsWith('booked:'))).toEqual([]);
    expect(notesFor(sprint({ release: '2.31.0' })).filter((n) => !n.startsWith('booked:'))).toEqual(['open sprint w44 names 2.31.0; left open']);
  });
});

// The repository as `v2.37.0` (a55df0f41) left it: the active sprint
// `plot-describes-itself` naming `Release: 2.38.0`, the 15 changesets the
// release merge removed, and the 10 plans their `plan:` lines name, read at the tag.
describe('releaseFinish — no sprint names the version (the 2.37.0 fixture)', () => {
  const FIXTURE = join(import.meta.dirname, 'fixtures', 'release-2-37-0');
  const SPRINT = '2026-W47-plot-describes-itself.md';
  const shipped = (): ReleaseChangeset[] => JSON.parse(readFileSync(join(FIXTURE, 'changesets.json'), 'utf8'));
  const plans = (): ScopePlan[] => JSON.parse(readFileSync(join(FIXTURE, 'plans.json'), 'utf8'));
  const sprints = (): FinishSprint[] => [
    {
      ...releaseScopeSprintOf(`docs/sprints/${SPRINT}`, readFileSync(join(FIXTURE, SPRINT), 'utf8')),
      file: `docs/sprints/${SPRINT}`,
      link: 'docs/sprints/active/plot-describes-itself.md',
    },
  ];
  const at237 = (over: Partial<ReleaseFinishReadings> = {}): ReleaseFinishReadings => ({
    caller: 'person',
    version: '2.37.0',
    tagExists: true,
    tagDate: '2026-11-27',
    plans: plans(),
    shipped: shipped(),
    sprints: sprints(),
    tagSlices: new Map(),
    ...over,
  });
  const NAMED = [
    'a-refused-bb-call-writes-no-budget-row',
    'delivery-is-measured-from-the-plan-files',
    'shell-scripts-refuse-a-second-mode-and-name-the-fetch',
    'plot-init-checks-for-the-bb-cli',
    'the-bb-pause-rule-follows-bb-1-15-2',
    'the-board-refuses-unauthenticated-remote-writes',
    'the-checklist-badge-reads-the-newest-release',
    'the-default-runner-has-a-spend-cap',
    'github-refuses-a-merge-into-a-red-main',
    'fleetctl-runs-in-a-submodule-checkout',
  ];

  it('reads 15 changesets, 12 naming 10 distinct plans, against an active sprint naming 2.38.0', () => {
    const cs = shipped();
    expect(cs).toHaveLength(15);
    expect(cs.filter((c) => c.plan !== '')).toHaveLength(12);
    expect(sprints()[0]).toMatchObject({ slug: 'plot-describes-itself', state: 'Active', release: '2.38.0' });
  });

  it('books the 10 changeset-named plans in changeset order, closes no sprint and notes plot-describes-itself', () => {
    const out = releaseFinish(at237(), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(NAMED);
    expect(out.detail.closeSprint).toBeNull();
    expect(out.detail.notes).toContain('open sprint plot-describes-itself names 2.38.0; left open');
    const commit = out.writes.find((w) => w.kind === 'commit');
    expect(commit).toMatchObject({ message: 'plot: record v2.37.0' });
    const paths = commit !== undefined && 'paths' in commit ? commit.paths : [];
    expect(paths).toHaveLength(10);
    expect(paths.filter((p) => p.startsWith('docs/sprints/'))).toEqual([]);
  });

  it('answers already-released on a re-run with every plan holding its Released record', () => {
    const booked = plans().map((p) => ({ ...p, phase: 'released', releasedRecord: '2026-11-27, v2.37.0' }));
    expect(reasonOf(at237({ plans: booked }))).toBe('already-released');
  });

  it('answers already-released for a sprint-free release whose changesets name no plan', () => {
    const planless = shipped().map((c) => ({ ...c, plan: '' }));
    expect(reasonOf(at237({ shipped: planless }))).toBe('already-released');
    expect(reasonOf(at237({ shipped: planless, sprints: [] }))).toBe('already-released');
  });

  // #3709 shipped in v2.37.0 with no changeset; the tag arm books its plan.
  const HELD = 'a-held-board-shows-the-indexed-tickets';
  const held = (): ScopePlan => ({ slug: HELD, file: `docs/plans/2026-11-25-${HELD}.md`, type: 'feature', phase: 'delivered', releasedRecord: '' });
  const inTag = (n: number): ReleaseTagPlanReading => ({
    references: [{ reference: { repo: '', number: n }, deferred: false }],
    merges: [{ number: n, mergeCommit: `m${n}`, mergedAt: '2026-11-26T10:00:00Z', containingTags: ['v2.37.0'] }],
    foreignCommit: false,
  });
  const allInTag = (): ReleaseTagSlices => new Map([...NAMED.map((slug, i) => [slug, inTag(3700 + i)] as const), [HELD, inTag(3709)]]);

  it('books the 11 Delivered plans, the 10 named first and the #3709 plan from the tag, each with its source', () => {
    const out = releaseFinish(at237({ plans: [...plans(), held()], tagSlices: allInTag() }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual([...NAMED, HELD]);
    expect(out.detail.notes[0]).toBe(`booked: ${NAMED.map((s) => `${s} (changeset)`).join(', ')}, ${HELD} (tag).`);
    expect(out.detail.notes.join('\n')).not.toContain('not in the tag, not booked');
  });

  it('notes range-unread and books the changeset scope where the tag reading failed', () => {
    const out = releaseFinish(at237({ plans: [...plans(), held()], tagSlices: 'unaskable' }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(NAMED);
    expect(out.detail.notes).toContain('range-unread: the tag\'s slice merges could not be read, so only the sprint and changeset scope is booked');
    expect(out.detail.notes.join('\n')).toContain(`not in the tag, not booked: ${HELD}.`);
  });

  it('names a tag candidate with a slice after the tag and does not book it', () => {
    const after: ReleaseTagPlanReading = {
      ...inTag(3709),
      references: [{ reference: { repo: '', number: 3709 }, deferred: false }, { reference: { repo: '', number: 3760 }, deferred: false }],
      merges: [...inTag(3709).merges, { number: 3760, mergeCommit: 'm3760', mergedAt: '2026-11-28T10:00:00Z', containingTags: [] }],
    };
    const out = releaseFinish(at237({ plans: [...plans(), held()], tagSlices: new Map([[HELD, after]]) }), input);
    if (out.outcome === 'refused') throw new Error(out.detail);
    expect(out.detail.booked).toEqual(NAMED);
    expect(out.detail.notes).toContain(`in the tag and not booked: ${HELD} (slice-after-tag).`);
  });

  it('refuses shipped-unread where the changesets are unaskable and no sprint is in scope', () => {
    const out = releaseFinish(at237({ shipped: 'unaskable' }), input);
    expect(out).toMatchObject({ outcome: 'refused', reason: 'shipped-unread' });
    if (out.outcome === 'refused') expect(out.detail).toContain('v2.37.0');
  });
});
