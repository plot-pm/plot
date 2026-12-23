// The Delivery tab header's Release group: the combined bar, the scope line, the status line and the last release.
import { describe, it, expect } from 'vitest';
import {
  lastRelease,
  noReleaseClause,
  parsePersonDirectory,
  releaseCards,
  releaseGroup,
  releaseStatusLine,
  sprintBarOf,
  NO_RELEASE_TARGETED,
  RELEASE_READING_MISSING,
  type CountedSlice,
  type DeliveryInput,
  type DeliveryReadings,
  type ReleaseGroupSprint,
  type ReleaseRowReading,
  type WorkItemReading,
} from '../src/index.ts';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST, type ReleasePrReading } from '../src/rules/release-approvable.ts';
import { compareSemver } from '../src/entities/version.ts';
import { passkeyOriginReason } from '../src/rules/passkey-settings.ts';
import type { ReleaseHoldView } from '../src/entities/held-release.ts';

const HOLDABLE: ReleaseHoldView = { hold: { holds: false, reason: 'no-record' }, holdable: 'holdable', pr: 300, head: null, held: [] };
const NO_ROW: ReleaseHoldView = { hold: { holds: false, reason: 'no-record' }, holdable: 'no-row', pr: null, head: null, held: [] };

const input: DeliveryInput = { mine: 'off', autoReview: true, correctionBudget: 2 };
const directory = parsePersonDirectory('jwloka = Jan Wloka; eins78 = Max Albrecht');
const member = (slug: string) => ({ slug, tier: 'must' as const, checked: false, known: true });
const sprint = (over: Partial<ReleaseGroupSprint> = {}): ReleaseGroupSprint => ({
  slug: 's1', title: 'Sprint one', release: '2.35.0', ownerHandle: 'jwloka', members: [], ...over,
});
const item = (id: string, extra: Partial<WorkItemReading> = {}): WorkItemReading => ({ id, kind: 'slice', ownership: 'mine', stage: 'queued', ...extra });
const HEAD = 'a'.repeat(40);
const ready: ReleasePrReading = {
  open: true, headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  plotReview: 'success', plotReviewSha: HEAD, plotReviewJudged: 'success', plotReviewCheckedSha: HEAD,
};
const failing: ReleasePrReading = { ...ready, ciChecks: 'failing' };

// Plan a: one merged slice. Plan b: one blocked, one being built. Plan c: one not started.
const plans = new Map<string, CountedSlice[] | undefined>([
  ['a', [{ id: 'slice:a', merge: 'merged' }]],
  ['b', [{ id: 'slice:b1', merge: 'open' }, { id: 'slice:b2', merge: 'open' }]],
  ['c', [{ id: 'slice:c', merge: 'open' }]],
  ['unread', undefined],
]);
const readings: DeliveryReadings = {
  items: [item('slice:b1', { blockedMarker: true, ownership: 'theirs' }), item('slice:b2', { stage: 'building' }), item('slice:c')],
  agents: [],
};

const groupOf = (
  sprints: ReleaseGroupSprint[],
  rows: ReleaseRowReading[] = [],
  scope: 'release' | 'my-sprint' = 'release',
  last: { tag: string; date: string } | null = null,
) => releaseGroup({
  scope, sprints, rows, directory, slicesByPlan: plans, readings, input, unknownOwners: [], lastRelease: last,
  cards: releaseCards(sprints, rows, directory, plans, readings, input),
});

describe('releaseGroup bar', () => {
  const sprints = [
    sprint({ slug: 'x', release: '2.36.0', members: [member('a'), member('b')] }),
    sprint({ slug: 'y', release: '2.37.0', ownerHandle: 'eins78', members: [member('c')] }),
  ];

  it('sums the per-sprint bars in five segments, being built included', () => {
    const group = groupOf(sprints);
    const per = sprints.map((s) => sprintBarOf(s, plans, readings, input).bar!);
    expect(group.bar!.map((s) => s.state)).toEqual(['delivered', 'blocked', 'at-a-gate', 'being-built', 'not-started']);
    for (const seg of group.bar!) {
      expect(seg.count).toBe(per.reduce((n, bar) => n + bar.find((s) => s.state === seg.state)!.count, 0));
    }
    expect(group.bar!.find((s) => s.state === 'being-built')!.count).toBe(1);
    expect(group.total).toBe(4);
  });

  it('lists the versions of several sprints in the title over one bar', () => {
    expect(groupOf(sprints).title).toBe('2.36.0 · 2.37.0');
  });

  it('draws a grey bar where one sprint is readable and one is not, never a partial count', () => {
    const group = groupOf([sprints[0]!, sprint({ slug: 'z', release: '2.37.0', members: [member('unread')] })]);
    expect(group.readingMissing).toBe(true);
    expect(group.bar).toBeNull();
    expect(group.total).toBe(0);
    const line = releaseStatusLine(group, {}, { registered: true }, HOLDABLE);
    expect(line.text).toBe(RELEASE_READING_MISSING);
    expect(line.caption).toBe(line.button.state === 'disabled' ? line.button.reason : null);
  });
});

describe('releaseGroup scope', () => {
  const mine = sprint({ slug: 'mine', title: 'Mine', release: '2.36.0', members: [member('a')] });
  const theirs = sprint({ slug: 'theirs', title: 'Theirs', release: '2.37.0', ownerHandle: 'eins78', members: [member('c')] });
  const rows = [{ id: 'row:37', version: '2.37.0', pr: 37 }];

  it('reads all sprints and their people under release, and the reader sprints under my-sprint', () => {
    const all = groupOf([mine, theirs], rows, 'release');
    const one = groupOf([mine], rows, 'my-sprint');
    expect(all.scopeLine).toBe('all sprints · 2 people');
    expect(all.sprints).toEqual([]);
    expect(one.scopeLine).toBe('my sprint · Mine');
    expect(one.sprints).toEqual([{ slug: 'mine', title: 'Mine' }]);
    expect(one.title).toBe('2.36.0');
    expect(one.total).toBe(1);
    expect(all.total).toBe(2);
    expect(groupOf([mine, theirs], rows, 'my-sprint').scopeLine).toBe('my sprints · Mine, Theirs');
  });

  it('holds under my-sprint only the release its sprints bind, with unboundReason where none binds', () => {
    const one = groupOf([mine], rows, 'my-sprint');
    expect(one.candidates.map((c) => c.version)).toEqual(['2.36.0']);
    const line = releaseStatusLine(one, { 'row:37': ready }, { registered: true }, HOLDABLE);
    expect(line.button).toEqual({ state: 'disabled', reason: 'no release PR carries 2.36.0' });
    expect(line.text).toBeNull();
    expect(line.caption).toBe('no release PR carries 2.36.0');
  });

  it('disables Approve release off localhost with the passkey reason at the payload port, and keeps the ready line', () => {
    const one = groupOf([], rows, 'release');
    const held = { registered: true, port: 4173 };
    const local = releaseStatusLine(one, { 'row:37': ready }, held, HOLDABLE, 'http://localhost:4173');
    const away = releaseStatusLine(one, { 'row:37': ready }, held, HOLDABLE, 'https://zio.taile33394.ts.net');
    const reason = passkeyOriginReason('https://zio.taile33394.ts.net', 4173)!;
    expect(reason).toContain('http://localhost:4173');
    expect(reason).toContain('ssh -L 4173:localhost:4173');
    expect(reason).not.toContain('<port>');
    expect(local.button).toEqual(releaseStatusLine(one, { 'row:37': ready }, held, HOLDABLE).button);
    expect(local.button.state).toBe('enabled');
    expect(away.button).toEqual({ state: 'disabled', reason });
    expect(away.text).toBe(`Release PR #${away.slot.pr} ready`);
    expect(away.caption).toBe(reason);
  });

  it('keeps the pending reason off localhost while the passkey answer is unread', () => {
    const one = groupOf([], rows, 'release');
    const away = releaseStatusLine(one, { 'row:37': ready }, null, HOLDABLE, 'https://zio.taile33394.ts.net');
    expect(away.button).toEqual({ state: 'disabled', reason: APPROVE_PENDING });
  });

  it('keeps a release row no sprint names under release scope', () => {
    expect(groupOf([], rows, 'release').candidates.map((c) => c.rowId)).toEqual(['row:37']);
  });

  it('reads no sprint and no release row as no bar and one disabled candidate', () => {
    const group = groupOf([], [], 'release');
    expect(group.readingMissing).toBe(false);
    expect(group.bar).toBeNull();
    expect(group.candidates).toEqual([{ key: 'release:none', anchor: 'release-card-none', version: '', rowId: null, pr: null, unboundReason: 'no release PR exists', released: null }]);
    const bare = releaseGroup({
      scope: 'release', sprints: [], rows: [], directory, slicesByPlan: plans, readings, input, unknownOwners: [], lastRelease: null, cards: [],
    });
    expect(bare.candidates.map((c) => c.key)).toEqual(['release:none']);
  });

  it('titles a release row whose version was not read', () => {
    expect(groupOf([], [{ id: 'row:x', version: '', pr: 40 }], 'release').title).toBe('Release (version not read)');
  });

  it('names a sprint by its slug where its title is blank', () => {
    expect(groupOf([sprint({ slug: 'blank', title: '  ' })], [], 'my-sprint').scopeLine).toBe('my sprint · blank');
  });
});

describe('releaseStatusLine', () => {
  const two = [sprint({ slug: 'x', release: '2.10.0' }), sprint({ slug: 'y', release: '2.9.0' })];
  const rows = [{ id: 'row:10', version: '2.10.0', pr: 310 }, { id: 'row:9', version: '2.9.0', pr: 309 }];

  it('reads "Release PR #N ready" and enables the button, from one result', () => {
    const line = releaseStatusLine(groupOf([sprint()], [{ id: 'r', version: '2.35.0', pr: 300 }]), { r: ready }, { registered: true }, HOLDABLE);
    expect(line.text).toBe('Release PR #300 ready');
    expect(line.button).toEqual({ state: 'enabled', reason: '' });
    expect(line.caption).toBeNull();
    expect(line.more).toBeNull();
  });

  it('puts the lowest version by semver in the slot and names the other ready PR', () => {
    const line = releaseStatusLine(groupOf(two, rows), { 'row:10': ready, 'row:9': ready }, { registered: true }, HOLDABLE);
    expect(line.slot.version).toBe('2.9.0');
    expect(line.text).toBe('Release PR #309 ready');
    expect(line.others).toEqual([{ key: 'release:2.10.0', version: '2.10.0', rowId: 'row:10', pr: 310 }]);
    expect(line.more).toBe('+1 more ready');
  });

  it('puts the ready PR in the slot where the lower version is not ready', () => {
    const line = releaseStatusLine(groupOf(two, rows), { 'row:10': ready, 'row:9': failing }, { registered: true }, HOLDABLE);
    expect(line.slot.version).toBe('2.10.0');
    expect(line.others).toEqual([]);
    expect(line.button.state).toBe('enabled');
  });

  it('moves the slot to the next version after the first merges', () => {
    const after = groupOf([two[0]!], [rows[0]!]);
    const line = releaseStatusLine(after, { 'row:10': ready }, { registered: true }, HOLDABLE);
    expect(line.slot.version).toBe('2.10.0');
    expect(line.text).toBe('Release PR #310 ready');
  });

  it('shows each releaseApprovable reason as the caption and on the disabled button, never in the line', () => {
    const group = groupOf([sprint()], [{ id: 'r', version: '2.35.0', pr: 300 }]);
    const cases: [ReleasePrReading | null, string][] = [
      [null, 'The board has not read the release PR yet'],
      [{ ...ready, open: false }, 'The release PR is not open'],
      [{ ...ready, headSha: undefined }, "The board has not read the release PR's head yet"],
      [failing, `CI is failing on ${HEAD.slice(0, 9)}`],
      [{ ...ready, plotReview: 'pending', plotReviewJudged: undefined }, `The review is still running on ${HEAD.slice(0, 9)}`],
    ];
    for (const [pr, reason] of cases) {
      const line = releaseStatusLine(group, { r: pr }, { registered: true }, HOLDABLE);
      expect(line.button).toEqual({ state: 'disabled', reason });
      expect(line.caption).toBe(reason);
      expect(line.text).toBeNull();
    }
  });

  it('reads a null passkey as unread, not as unregistered', () => {
    const group = groupOf([sprint()], [{ id: 'r', version: '2.35.0', pr: 300 }]);
    const unread = releaseStatusLine(group, { r: ready }, null, HOLDABLE);
    expect(unread.button).toEqual({ state: 'disabled', reason: APPROVE_PENDING });
    expect(unread.text).toBe('Release PR #300 ready');
    expect(unread.text).not.toContain(unread.button.reason);
    expect(unread.caption).toBe(APPROVE_PENDING);
    expect(releaseStatusLine(group, { r: ready }, { registered: false }, HOLDABLE).button.reason).toBe(APPROVE_REGISTER_FIRST);
  });

  it('keeps the slot with a disabled button where no release is targeted', () => {
    const group = groupOf([sprint({ release: '' })], [], 'release', { tag: 'v2.34.0', date: '2026-11-01' });
    expect(group.kind).toBe('none');
    expect(group.title).toBe(`${NO_RELEASE_TARGETED} · last v2.34.0 2026-11-01`);
    const line = releaseStatusLine(group, {}, { registered: true }, HOLDABLE);
    expect(line.button).toEqual({ state: 'disabled', reason: 'no release PR exists' });
    expect(line.text).toBeNull();
    expect(line.caption).toBe('no release PR exists');
  });
});

describe('releaseStatusLine for a released version', () => {
  const owed = { version: 'v1.2.0', plans: ['a-plan'], sprintOpen: 's1', sprintHeld: null };
  const released = (unbooked: typeof owed | 'none', rows: ReleaseRowReading[] = []) => {
    const sprints = [sprint({ release: '1.2.0' })];
    return releaseGroup({
      scope: 'release', sprints, rows, directory, slicesByPlan: new Map(), readings, input, unknownOwners: [], lastRelease: null,
      cards: releaseCards(sprints, rows, directory, new Map(), readings, input, undefined, { tags: [{ tag: 'v1.2.0', date: '2026-12-03' }], unbooked }),
    });
  };

  it('reads released with the tag date and offers no Approve in the slot', () => {
    const line = releaseStatusLine(released('none'), {}, { registered: true }, HOLDABLE);
    expect(line.text).toBe('Released v1.2.0 on 2026-12-03');
    expect(line.released).toEqual({ tag: 'v1.2.0', date: '2026-12-03', book: null });
    expect(line.caption).toBeNull();
  });

  it('carries the booking Book as Released finishes where plans are owed', () => {
    expect(releaseStatusLine(released(owed), {}, { registered: true }, HOLDABLE).released?.book).toEqual(owed);
  });

  it('reads released where a merged release PR still binds the version and the hold view finds no open PR', () => {
    const line = releaseStatusLine(released('none', [{ id: 'r', version: '1.2.0', pr: 300 }]), { r: ready }, { registered: true }, NO_ROW);
    expect(line.text).toBe('Released v1.2.0 on 2026-12-03');
    expect(line.released).toEqual({ tag: 'v1.2.0', date: '2026-12-03', book: null });
    expect(line.caption).toBeNull();
    expect(line.button.reason).toBe('');
    expect(line.button.state).toBe('disabled');
  });

  it('reads released where no Active sprint names the version and its merged release PR still binds', () => {
    const rows: ReleaseRowReading[] = [{ id: 'r', version: '1.2.0', pr: 300 }];
    const group = releaseGroup({
      scope: 'release', sprints: [], rows, directory, slicesByPlan: new Map(), readings, input, unknownOwners: [], lastRelease: null,
      cards: releaseCards([], rows, directory, new Map(), readings, input, undefined, { tags: [{ tag: 'v1.2.0', date: '2026-12-03' }], unbooked: 'none' }),
    });
    expect(group.kind).toBe('untargeted');
    expect(group.candidates[0]!.released).toEqual({ tag: 'v1.2.0', date: '2026-12-03', book: null });
    const line = releaseStatusLine(group, { r: ready }, { registered: true }, NO_ROW);
    expect(line.text).toBe('Released v1.2.0 on 2026-12-03');
    expect(line.caption).toBeNull();
    expect(line.button).toEqual({ state: 'disabled', reason: '' });
  });

  it('gives the slot to a ready unreleased candidate over a released one a row still binds', () => {
    const sprints = [sprint({ slug: 'a', release: '1.2.0' }), sprint({ slug: 'b', release: '1.3.0' })];
    const rows: ReleaseRowReading[] = [{ id: 'r12', version: '1.2.0', pr: 300 }, { id: 'r13', version: '1.3.0', pr: 301 }];
    const group = releaseGroup({
      scope: 'release', sprints, rows, directory, slicesByPlan: new Map(), readings, input, unknownOwners: [], lastRelease: null,
      cards: releaseCards(sprints, rows, directory, new Map(), readings, input, undefined, { tags: [{ tag: 'v1.2.0', date: '2026-12-03' }], unbooked: 'none' }),
    });
    const line = releaseStatusLine(group, { r12: ready, r13: ready }, { registered: true }, HOLDABLE);
    expect(line.slot.version).toBe('1.3.0');
    expect(line.button).toEqual({ state: 'enabled', reason: '' });
    expect(line.others).toEqual([]);
    expect(line.text).toBe('Release PR #301 ready');
  });
});

describe('lastRelease', () => {
  it('answers null where no plan is released, and the clause reads "No release targeted" alone', () => {
    expect(lastRelease([])).toBeNull();
    expect(lastRelease(['', ''])).toBeNull();
    expect(noReleaseClause(null)).toBe(NO_RELEASE_TARGETED);
  });

  it('reads the v form and the bare form, and picks the highest by semver', () => {
    expect(lastRelease(['2026-10-01, v2.9.0', '2026-11-01, 2.10.0'])).toEqual({ tag: 'v2.10.0', date: '2026-11-01' });
  });

  it('reads two releases on one day', () => {
    expect(lastRelease(['2026-11-01, v2.35.0', '2026-11-01, v2.35.1'])).toEqual({ tag: 'v2.35.1', date: '2026-11-01' });
  });

  it('reads the version up to the first space and ignores trailing prose', () => {
    expect(lastRelease(['2026-04-05, v1.0.0-beta.3 — resolved by ancestry rather than by a PR'])).toEqual({ tag: 'v1.0.0-beta.3', date: '2026-04-05' });
  });

  it('puts a pre-release below its release', () => {
    expect(lastRelease(['2026-04-06, v1.0.0', '2026-04-07, v1.0.0-beta.3'])).toEqual({ tag: 'v1.0.0', date: '2026-04-06' });
    expect(compareSemver('v1.0.0-beta.3', 'v1.0.0-beta.10')).toBeLessThan(0);
  });

  it('keeps the earlier date of two records for one version', () => {
    expect(lastRelease(['2026-11-02, v2.35.0', '2026-11-01, 2.35.0'])).toEqual({ tag: 'v2.35.0', date: '2026-11-01' });
    expect(lastRelease(['2026-11-01, v2.35.0', '2026-11-02, 2.35.0'])).toEqual({ tag: 'v2.35.0', date: '2026-11-01' });
  });

  it('skips an unparseable record', () => {
    expect(lastRelease(['soon, v3.0.0', '2026-11-01, next', '2026-10-01, v2.0.0'])).toEqual({ tag: 'v2.0.0', date: '2026-10-01' });
  });
});

describe('compareSemver', () => {
  it('orders pre-release identifiers by semver precedence', () => {
    expect(compareSemver('v1.0.0-beta.10', 'v1.0.0-beta.3')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0-1', 'v1.0.0-alpha')).toBeLessThan(0);
    expect(compareSemver('v1.0.0-alpha', 'v1.0.0-1')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0-alpha', 'v1.0.0-beta')).toBeLessThan(0);
    expect(compareSemver('v1.0.0-beta', 'v1.0.0-alpha')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0-beta', 'v1.0.0-beta.1')).toBeLessThan(0);
    expect(compareSemver('1.0.0-rc.1', 'v1.0.0-rc.1')).toBe(0);
  });

  it('sorts a version that does not parse below every one that does', () => {
    expect(compareSemver('next', 'v0.0.1')).toBeLessThan(0);
    expect(compareSemver('v0.0.1', 'next')).toBeGreaterThan(0);
    expect(compareSemver('next', 'soon')).toBe(0);
  });
});
