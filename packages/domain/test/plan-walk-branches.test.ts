import { afterEach, describe, expect, it, vi } from 'vitest';

import { hostFixture } from '../src/adapters/host/host-fixture.ts';
import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.ts';
import { refsFixture } from '../src/adapters/refs/refs-fixture.ts';
import { answered, failed, isAnswered } from '../src/port-result.ts';
import type { Host } from '../src/ports/host.ts';
import type { Refs } from '../src/ports/refs.ts';
import type { PlanRecordBranch } from '../src/ports/plan-store.ts';
import { branchState } from '../src/rules/branch-state.ts';
import { allSlicesConfirmed, deliveryLanding } from '../src/rules/deliverable.ts';
import { BRANCH_NAME_REUSED } from '../src/rules/branch-reuse.ts';
import type { CarriedPrStates, ReportedListingRow } from '../src/rules/carried-states.ts';
import type { PrIndexRow } from '../src/entities/pr-row.ts';
import { foreignPrMemo } from '../src/workflows/plan-walk-cache.ts';
import { foreignPrKey } from '../src/rules/cross-repo-reference.ts';
import { mergeWalkLimit, readBranchConflicts, readBranchReadings, stageMergeDetect, type BranchStageInput, type BranchStageReadings } from '../src/workflows/plan-walk-branches.ts';
import { assemblePlanWalk, assembledPulse } from '../src/workflows/plan-walk-assembly.ts';
import type { Estate } from '../src/workflows/plan-walk-estate.ts';
import { planReport } from '../src/workflows/plan-walk-report.ts';

/** A rendered listing read back, as the scan hands it to the stage. */
const readCarriedPrStates = (listing: string): CarriedPrStates | null => {
  const states = new Map<string, string>();
  const rows = new Map<string, ReportedListingRow>();
  let arrived = false;
  let complete = false;
  for (const line of listing.split('\n')) {
    const [key = '', state = '', checks = '-', draft = '-'] = line.split('\t');
    if (key === '') continue;
    if (key === '.list-arrived') arrived = true;
    else if (key === '.list-complete') complete = true;
    else if (!key.startsWith('.') && state !== '') {
      states.set(key, state);
      rows.set(key, { key, state, checks: checks || '-', draft: draft || '-' });
    }
  }
  return arrived ? { states, complete, rows: [...rows.values()] } : null;
};

/** The head commits of each merged, non-draft row whose branch has no OPEN row. */
const indexSettledMergedTips = (rows: readonly PrIndexRow[]): ReadonlyMap<string, readonly string[]> => {
  const open = new Set(rows.filter((row) => row.state === 'OPEN').map((row) => row.head));
  const tips = new Map<string, string[]>();
  for (const row of rows) {
    if (row.state !== 'MERGED' || row.draft || open.has(row.head)) continue;
    const held = tips.get(row.head) ?? [];
    if (row.headSha !== undefined && row.headSha !== '') held.push(row.headSha);
    tips.set(row.head, held);
  }
  return tips;
};

const INPUT: BranchStageInput = { mainBranch: 'main', planDir: 'docs/plans/' };

const indexRow = (head: string, state: string, over: Partial<PrIndexRow> = {}): PrIndexRow =>
  ({ number: 7, head, state, draft: false, checks: 'none', review: 'none', url: '', ...over });
/** The index settles every named head, each with no head commit recorded. */
const settled = (...heads: string[]) => indexSettledMergedTips(heads.map((head) => indexRow(head, 'MERGED')));
const PLAN = 'docs/plans/2026-10-01-a-plan.md';

const line = (branch: string, over: Partial<PlanRecordBranch> = {}): PlanRecordBranch => ({
  branch,
  deferred: false,
  deferredReason: '',
  claimed: '',
  waitsOn: [],
  ...over,
});

const estateOf = (...lines: PlanRecordBranch[]): Estate => ({
  mainSha: 'm1',
  plans: [
    {
      blob: { source: 'main', path: PLAN, sha: 'p1' } as Estate['plans'][number]['blob'],
      record: planRecord({ file: PLAN, phase: 'approved', slices: [{ name: 'only', branches: lines }] }),
    },
  ],
  indexes: [],
  dangling: [],
});

const GITHUB_MERGE = { sha: 'mg1', subject: 'Merge pull request #7 from acme/feature/gone' };
const BITBUCKET_MERGE = { sha: 'mg1', subject: 'Merged in feature/gone (pull request #7)' };

const world = (over: Partial<Parameters<typeof refsFixture>[0]> = {}): Refs =>
  refsFixture({
    shas: { 'origin/main': 'm1' },
    tips: { 'feature/here': 't1' },
    remotes: { origin: 'git@github.com:acme/repo.git' },
    additions: { [PLAN]: 'add1' },
    merges: [GITHUB_MERGE],
    ancestry: { 'mg1 add1': 'no' },
    ...over,
  });

const read = async (refs: Refs, host: Host, ...lines: PlanRecordBranch[]) => {
  const answer = await readBranchReadings(refs, host, estateOf(...lines), INPUT);
  if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
  return answer.value;
};

describe('readBranchReadings — what each branch line reads', () => {
  it('reads a branch with a ref: ahead counts, changed paths, and no merge subject', async () => {
    const refs = refsFixture({
      shas: { 'origin/main': 'm1' },
      tips: { 'feature/here': 't1' },
      commitSubjects: {
        'm1..t1': [
          { at: 1, subject: 'plot: claim feature/here', tree: 'a', parentTree: 'a' },
          { at: 2, subject: 'real work', tree: 'b', parentTree: 'a' },
        ],
      },
      changedFiles: { 'origin/feature/here': ['a.ts', 'b.ts'] },
      additions: { [PLAN]: 'add1' },
    });
    const out = await read(refs, hostFixture({ backend: 'github' }), line('feature/here'));
    const [only] = out.branches;
    expect(only!.readings).toMatchObject({
      refTip: 't1',
      mainTip: 'm1',
      mergeSubjectFound: false,
      commitsAhead: 2,
      realCommitsAhead: 1,
      hostReach: 'ok',
    });
    expect(only!.changedPaths).toEqual(['a.ts', 'b.ts']);
  });

  it('finds a GitHub merge subject for a branch with no ref', async () => {
    const out = await read(world(), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(out.branches[0]!.readings).toMatchObject({ refTip: null, mergeSubjectFound: true, commitsAhead: 0 });
  });

  it('finds a Bitbucket merge subject for a branch with no ref', async () => {
    const refs = world({ merges: [BITBUCKET_MERGE], remotes: { origin: 'git@bitbucket.org:acme/repo.git' } });
    const out = await read(refs, hostFixture({ backend: 'bitbucket' }), line('feature/gone'));
    expect(out.branches[0]!.readings.mergeSubjectFound).toBe(true);
  });

  it('does not read a GitHub subject on a Bitbucket backend', async () => {
    const out = await read(world(), hostFixture({ backend: 'bitbucket' }), line('feature/gone'));
    expect(out.branches[0]!.readings.mergeSubjectFound).toBe(false);
  });

  it('keeps the ref check in front: a branch with a ref never reads a merge subject', async () => {
    const refs = world({ tips: { 'feature/gone': 't9' } });
    const out = await read(refs, hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(out.branches[0]!.readings).toMatchObject({ refTip: 't9', mergeSubjectFound: false });
  });

  it('refuses a merge that predates the plan, and an ancestry that cannot be read', async () => {
    const old = await read(world({ ancestry: { 'mg1 add1': 'yes' } }), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(old.branches[0]!.readings.mergeSubjectFound).toBe(false);
    const unknown = await read(world({ ancestry: {} }), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(unknown.branches[0]!.readings.mergeSubjectFound).toBe(false);
  });

  it('counts a named commit contained in main as landed, and one that is not as unlanded', async () => {
    const refs = world({ merges: [], ancestry: { 'c1 m1': 'yes', 'c2 m1': 'no' } });
    const both = await read(refs, hostFixture({ backend: 'github' }), line('feature/gone', { commits: ['c1', 'c2'] }));
    expect(both.branches[0]!.readings.mergeSubjectFound).toBe(false);
    const one = await read(refs, hostFixture({ backend: 'github' }), line('feature/gone', { commits: ['c1'] }));
    expect(one.branches[0]!.readings.mergeSubjectFound).toBe(true);
    expect(one.branches[0]!.landed).toEqual([{ commit: 'c1', contained: 'yes' }]);
  });

  it('reads a batch refusal as unknown for every entry, so nothing counts as found', async () => {
    const refs = world({ ancestry: {} });
    const out = await read(refs, hostFixture({ backend: 'github' }), line('feature/gone', { commits: ['c1'] }));
    expect(out.branches[0]!.readings.mergeSubjectFound).toBe(false);
    expect(out.branches[0]!.landed).toEqual([{ commit: 'c1', contained: 'unknown' }]);
  });

  it('reads the plan deferral and the waits with their named-slice flag', async () => {
    const refs = world();
    const out = await read(
      refs,
      hostFixture({ backend: 'github' }),
      line('feature/a', { deferred: true }),
      line('feature/b', { waitsOn: ['feature/a', 'feature/typo'] }),
    );
    expect(out.branches[0]!.readings.deferredByPlan).toBe(true);
    expect(out.branches[1]!.readings.waits).toEqual([
      { branch: 'feature/a', pr: 'unreadable', namedSlice: false },
      { branch: 'feature/typo', pr: 'unreadable', namedSlice: false },
    ]);
  });

  it('prefers an open PR over a merged one for the same head', async () => {
    const pr = (state: string, mergedAt: string | null, number: number) =>
      ({ number, repo: '', head: 'feature/here', base: 'main', state, mergedAt, mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' }) as never;
    const host = hostFixture({ backend: 'github', prs: [pr('MERGED', '2026-10-01T00:00:00Z', 1), pr('OPEN', null, 2)] });
    const out = await read(world(), host, line('feature/here'));
    expect(out.branches[0]!.readings.pr).toBe('OPEN');
  });

  it('hands the readings to branchState unchanged: a refless branch with a subject is merged', async () => {
    const out = await read(world(), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(branchState(out.branches[0]!.readings)).toBe('merged');
  });
});

describe('readBranchReadings — an unreadable snapshot fails the beat', () => {
  const host = hostFixture({ backend: 'github' });
  const cases: Array<[string, Refs]> = [
    ['branch tips', { ...world(), branchTips: async () => failed() }],
    ['the merge walk', world({ failing: ['mergeSubjects'] })],
    ['the plan additions', world({ failing: ['planAdditions'] })],
    ['the ancestry batch', world({ failing: ['containsMany'] })],
    ['a commit range', world({ failing: ['commitSubjects'] })],
  ];
  for (const [name, refs] of cases) {
    it(`fails when ${name} cannot be read`, async () => {
      const lines = name === 'a commit range' ? [line('feature/here')] : [line('feature/gone')];
      expect((await readBranchReadings(refs, host, estateOf(...lines), INPUT)).ok).toBe(false);
    });
  }

  it('reads no changed paths, and does not fail, where git cannot diff a branch with commits ahead', async () => {
    // `git diff main...branch` fails for a branch with no merge base; the shell's
    // `changed_paths_of` read that as no paths and kept the beat.
    const base = refsFixture({
      shas: { 'origin/main': 'm1' },
      tips: { 'feature/here': 't1' },
      commitSubjects: { 'm1..t1': [{ at: 1, subject: 'work', tree: 'b', parentTree: 'a' }] },
      additions: { [PLAN]: 'add1' },
    });
    const refs: Refs = { ...base, changedFiles: async () => failed() };
    const answer = await readBranchReadings(refs, host, estateOf(line('feature/here')), INPUT);
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(answer.value.branches[0]).toMatchObject({ changedPaths: [], readings: { commitsAhead: 1 } });
  });

  it('does not fail when the host list cannot be read: the silence is spelled in hostReach and pr', async () => {
    const silent: Host = { ...host, prList: async () => failed() };
    const out = await read(world(), silent, line('feature/here'));
    expect(out.branches[0]!.readings).toMatchObject({ hostReach: 'failed', pr: 'unreadable', prListComplete: false });
  });
});

describe('readBranchReadings — how a host list is read', () => {
  const pr = (head: string, state: string, mergedAt: string | null, number = 1) =>
    ({ number, repo: '', head, base: 'main', state, mergedAt, mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' }) as never;
  const base = hostFixture({ backend: 'github' });
  const refusing = (kind: 'throttled' | 'secondary' | 'auth' | 'failed' | null, said: string): Host => ({
    ...base,
    prList: async () => failed(),
    lastRefusal: () => (kind === null && said === '' ? null : ({ kind, said } as never)),
  });
  const reach = async (host: Host) => (await read(world(), host, line('feature/here'))).branches[0]!.readings.hostReach;

  it('passes a throttle and a secondary limit through, and reads a missing identity as unasked', async () => {
    expect(await reach(refusing('throttled', 'rate'))).toBe('throttled');
    expect(await reach(refusing('secondary', 'abuse'))).toBe('secondary');
    expect(await reach(refusing('failed', 'gh: not logged in'))).toBe('unasked');
    expect(await reach(refusing('failed', 'boom'))).toBe('failed');
    expect(await reach(refusing('failed', 'GraphQL: API rate limit already exceeded for user ID 870334.'))).toBe('throttled');
    expect(await reach(refusing('failed', 'You have exceeded a secondary rate limit'))).toBe('secondary');
    expect(await reach(refusing('auth', 'HTTP 401: Bad credentials'))).toBe('unasked');
    expect(await reach(refusing(null, ''))).toBe('failed');
  });

  it('reads a closed PR, a PR of another state, and a complete list with no PR', async () => {
    const host = hostFixture({
      backend: 'github',
      prs: [pr('feature/c', 'CLOSED', null, 1), pr('feature/m', 'MERGED', null, 2), pr('feature/x', 'WEIRD', null, 3), pr('feature/y', 'WEIRD', null, 4)],
    });
    const out = await read(world(), host, line('feature/c'), line('feature/m'), line('feature/x'), line('feature/none'));
    expect(out.branches.map((b) => b.readings.pr)).toEqual(['CLOSED', 'MERGED', 'CLOSED', 'none']);
    expect(out.branches[0]!.readings.prListComplete).toBe(true);
  });

  it('ranks a closed PR below a merged one for the same head', async () => {
    const host = hostFixture({ backend: 'github', prs: [pr('feature/h', 'CLOSED', null, 1), pr('feature/h', 'MERGED', '2026-10-01T00:00:00Z', 2)] });
    expect((await read(world(), host, line('feature/h'))).branches[0]!.readings.pr).toBe('MERGED');
  });

  it('keeps the first PR of a head when a later one does not outrank it', async () => {
    const host = hostFixture({ backend: 'github', prs: [pr('feature/h', 'MERGED', '2026-10-01T00:00:00Z', 1), pr('feature/h', 'CLOSED', null, 2)] });
    expect((await read(world(), host, line('feature/h'))).branches[0]!.readings.pr).toBe('MERGED');
  });

  it('proves nothing by subject for a plan with no recorded addition', async () => {
    const out = await read(world({ additions: {} }), base, line('feature/gone'));
    expect(out.branches[0]!.readings.mergeSubjectFound).toBe(false);
    expect(out.added.size).toBe(0);
  });

  it('falls back to empty backend and origin when the host and remote cannot be read', async () => {
    const host: Host = { ...base, backend: async () => failed() };
    const refs: Refs = { ...world(), remoteUrl: async () => failed() };
    const out = await read(refs, host, line('feature/here'));
    expect(out.backend).toBe('');
    expect(out.origin).toBe('');
  });

  it('reads no changed paths for a branch with a ref and no commit ahead', async () => {
    const refs = world({ commitSubjects: { 'm1..t1': [] } });
    const out = await read(refs, base, line('feature/here'));
    expect(out.branches[0]).toMatchObject({ changedPaths: [] });
    expect(out.branches[0]!.readings.commitsAhead).toBe(0);
  });

  it('skips the branches of a released plan', async () => {
    const released = estateOf(line('feature/here'));
    released.plans[0]!.record = { ...released.plans[0]!.record, phase: 'released' };
    const answer = await readBranchReadings(world(), base, released, INPUT);
    expect(isAnswered(answer) && answer.value.branches).toEqual([]);
  });

  it('reads a list row whose state word is MERGED as merged, with or without mergedAt', async () => {
    // `pr-list` rows carry the state word and no `mergedAt`; the word is the list's own answer.
    const host = hostFixture({ backend: 'github', prs: [pr('feature/z', 'MERGED', null)] });
    expect((await read(world(), host, line('feature/z'))).branches[0]!.readings.pr).toBe('MERGED');
  });

  it('neither joins nor counts a row that names no head branch', async () => {
    const host = hostFixture({ backend: 'github', prs: [pr('', 'OPEN', null)] });
    const out = await read(world(), host, line('feature/here'));
    expect(out.branches[0]!.readings).toMatchObject({ pr: 'unreadable', prListComplete: false });
    expect(out.listing).toEqual({ rows: [], complete: false, tracked: 1 });
  });

  it('asks each list call for the limit it is given, and a page at that limit is not whole', async () => {
    const limits: Array<number | undefined> = [];
    const host: Host = {
      ...hostFixture({ backend: 'github', prs: [pr('feature/a', 'OPEN', null, 1), pr('feature/b', 'OPEN', null, 2)] }),
      prList: async (_state, limit) => {
        limits.push(limit);
        return hostFixture({ backend: 'github', prs: [pr('feature/a', 'OPEN', null, 1)] }).prList('open', limit);
      },
    };
    const answer = await readBranchReadings(world(), host, estateOf(line('feature/here')), { ...INPUT, listLimit: 1 });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(limits).toEqual([1, 1]);
    expect(answer.value.branches[0]!.readings.prListComplete).toBe(false);
  });
});

describe('readBranchReadings — a listing the caller holds replaces the host list', () => {
  const counting = () => {
    const calls = { prList: 0 };
    const host: Host = {
      ...hostFixture({ backend: 'github' }),
      prList: async () => {
        calls.prList += 1;
        return failed();
      },
    };
    return { host, calls };
  };
  const LISTING = [
    'feature_open\tOPEN\tpassing\tfalse',
    'feature_gone\tMERGED\t-\t-',
    'feature_shut\tCLOSED\t-\t-',
    'feature_odd\tWEIRD\t-\t-',
    'feature_snake__case\tMERGED\t-\t-',
    '.branches\t5\t-\t-',
  ].join('\n');
  const lines = ['feature/open', 'feature/gone', 'feature/shut', 'feature/odd', 'feature/snake_case', 'feature/absent'].map((b) => line(b));

  const readWith = async (host: Host, prs: BranchStageInput['prs']) => {
    const answer = await readBranchReadings(world(), host, estateOf(...lines), { ...INPUT, prs });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value.branches.map((b) => b.readings);
  };

  it('answers every branch from a complete listing and never asks the host', async () => {
    const { host, calls } = counting();
    const listing = readCarriedPrStates(`${LISTING}\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n`)!;
    const readings = await readWith(host, { kind: 'listed', listing });
    expect(calls.prList).toBe(0);
    expect(readings.map((r) => r.pr)).toEqual(['OPEN', 'MERGED', 'CLOSED', 'unreadable', 'MERGED', 'none']);
    expect(readings.every((r) => r.hostReach === 'ok' && r.prListComplete)).toBe(true);
  });

  it('reads a branch with an empty name as none, since no listing key can name it', async () => {
    const { host } = counting();
    const listing = readCarriedPrStates(`${LISTING}\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n`)!;
    const answer = await readBranchReadings(world(), host, estateOf(line('')), { ...INPUT, prs: { kind: 'listed', listing } });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(answer.value.branches.map((b) => b.readings.pr)).toEqual(['none']);
  });

  it('reads a repository with no git host as unasked, without asking the host', async () => {
    const { host, calls } = counting();
    const none: Host = { ...host, ...hostFixture({ backend: 'none' }), prList: host.prList };
    const answer = await readBranchReadings(world(), none, estateOf(line('feature/x')), INPUT);
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(calls.prList).toBe(0);
    expect(answer.value.hostReach).toBe('unasked');
    expect(answer.value.branches[0]?.readings.hostReach).toBe('unasked');
  });

  it('reads an unread listing as unasked where the host said it has no identity, failed otherwise', async () => {
    const { host } = counting();
    const reach = async (said: string) => {
      const answer = await readBranchReadings(world(), host, estateOf(line('feature/x')), { ...INPUT, prs: { kind: 'unread', said } });
      if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
      return answer.value.hostReach;
    };
    expect(await reach('gh: To use GitHub CLI, run: gh auth login')).toBe('unasked');
    expect(await reach('HTTP 503')).toBe('failed');
    expect(await reach('')).toBe('failed');
  });

  it('reads a branch absent from an incomplete listing as unreadable, not none', async () => {
    const { host, calls } = counting();
    const listing = readCarriedPrStates(`${LISTING}\n.list-arrived\t1\t-\t-\n`)!;
    const readings = await readWith(host, { kind: 'listed', listing });
    expect(calls.prList).toBe(0);
    expect(readings.at(-1)).toMatchObject({ pr: 'unreadable', prListComplete: false, hostReach: 'ok' });
  });

  it('reads every PR as unreadable with a failed reach where no listing is held, and never asks the host', async () => {
    const { host, calls } = counting();
    const readings = await readWith(host, { kind: 'unread' });
    expect(calls.prList).toBe(0);
    expect(readings.every((r) => r.pr === 'unreadable' && r.hostReach === 'failed')).toBe(true);
  });

  it('asks the host where no listing is handed in', async () => {
    const { host, calls } = counting();
    await readWith(host, undefined);
    expect(calls.prList).toBe(1);
  });
});

describe('readBranchReadings — a name the list does not answer is asked once', () => {
  const merged = { number: 42, repo: '', head: 'feature/gone', base: 'main', state: 'MERGED', mergedAt: null, mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' } as never;
  const counting = (over: Partial<Host> = {}) => {
    const calls = { prList: 0, prState: [] as string[], backend: 0 };
    const inner = hostFixture({ backend: 'github', prs: [merged] });
    const host: Host = {
      ...inner,
      backend: async () => {
        calls.backend += 1;
        return inner.backend();
      },
      prList: async () => {
        calls.prList += 1;
        return failed();
      },
      prState: async (ref) => {
        calls.prState.push(String(ref));
        return inner.prState(ref);
      },
      ...over,
    };
    return { host, calls };
  };
  // No merge commit, so only the host can say that `feature/gone` merged.
  const quiet = (over: Partial<Parameters<typeof refsFixture>[0]> = {}) => world({ merges: [], ...over });
  const stage = async (refs: Refs, host: Host, input: Partial<BranchStageInput>, ...lines: PlanRecordBranch[]) => {
    const answer = await readBranchReadings(refs, host, estateOf(...lines), { ...INPUT, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value;
  };

  it('asks a refless branch and each prerequisite once, and never a branch with a ref', async () => {
    const { host, calls } = counting();
    const out = await stage(
      quiet(),
      host,
      { askAbsent: true },
      line('feature/gone'),
      line('feature/here', { waitsOn: ['feature/gone', 'feature/other'] }),
      line('feature/next', { waitsOn: ['feature/other'] }),
    );
    // `feature/next` has no ref either; `feature/other` is asked once for both waits.
    expect(calls.prState).toEqual(['feature/gone', 'feature/other', 'feature/next']);
    expect(out.branches[0]!.readings.pr).toBe('MERGED');
    expect(out.branches[1]!.readings.waits.map((w) => w.pr)).toEqual(['MERGED', 'none']);
    expect(out.branches[1]!.readings.pr).toBe('unreadable');
  });

  it('reads an ask the host refuses as unreadable', async () => {
    const { host } = counting({ prState: async () => failed() });
    const out = await stage(quiet(), host, { askAbsent: true }, line('feature/gone'));
    expect(out.branches[0]!.readings.pr).toBe('unreadable');
  });

  it('asks nothing for a refless branch a merge subject already proves', async () => {
    const { host, calls } = counting();
    await stage(world(), host, { askAbsent: true }, line('feature/gone'));
    expect(calls.prState).toEqual([]);
  });

  it('lets a complete list answer none, unless every name is to be asked', async () => {
    const listing = readCarriedPrStates('feature_here\tOPEN\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const whole = counting();
    const out = await stage(quiet(), whole.host, { askAbsent: true, prs: { kind: 'listed', listing } }, line('feature/gone'));
    expect(whole.calls.prState).toEqual([]);
    expect(out.branches[0]!.readings.pr).toBe('none');
    const always = counting();
    const asked = await stage(quiet(), always.host, { askAbsent: true, askAlways: true, prs: { kind: 'listed', listing } }, line('feature/gone'));
    expect(always.calls.prState).toEqual(['feature/gone']);
    expect(asked.branches[0]!.readings.pr).toBe('MERGED');
  });

  it('asks nothing where the stage is not told to, or the repository has no git host', async () => {
    const plain = counting();
    await stage(quiet(), plain.host, {}, line('feature/gone'));
    expect(plain.calls.prState).toEqual([]);
    const none = counting({ backend: async () => hostFixture({ backend: 'none' }).backend() });
    await stage(quiet(), none.host, { askAbsent: true }, line('feature/gone'));
    expect(none.calls.prState).toEqual([]);
  });

  it('asks the host nothing offline, and its backend only for a merge subject', async () => {
    const bare = counting();
    const out = await stage(quiet(), bare.host, { askAbsent: true, offline: true }, line('feature/gone'));
    expect(bare.calls).toEqual({ prList: 0, prState: [], backend: 0 });
    expect(out.hostReach).toBe('unasked');
    expect(out.backend).toBe('');
    const subject = counting();
    const proven = await stage(world(), subject.host, { askAbsent: true, offline: true }, line('feature/gone'));
    expect(subject.calls).toEqual({ prList: 0, prState: [], backend: 1 });
    expect(proven.branches[0]!.readings.mergeSubjectFound).toBe(true);
  });
});

describe('readBranchReadings — a subject refused for age, and a delivery candidate', () => {
  const merged = { number: 7, repo: '', head: 'feature/gone', base: 'main', state: 'MERGED', mergedAt: null, mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' } as never;
  const listing = (complete: boolean) =>
    readCarriedPrStates(`feature_here\tOPEN\t-\t-\n${complete ? '.list-complete\t1\t-\t-\n' : ''}.list-arrived\t1\t-\t-\n`)!;
  const asking = () => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github', prs: [merged] });
    const host: Host = { ...inner, prState: async (ref) => (asked.push(String(ref)), inner.prState(ref)) };
    return { host, asked };
  };
  const stage = async (host: Host, phase: string, input: Partial<BranchStageInput>, ...lines: PlanRecordBranch[]) => {
    const estate = estateOf(...lines);
    estate.plans[0]!.record = { ...estate.plans[0]!.record, phase };
    const answer = await readBranchReadings(world(), host, estate, { ...INPUT, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value;
  };

  it('marks a refless branch whose every subject predates the plan, and no other', async () => {
    const old = await read(world({ ancestry: { 'mg1 add1': 'yes' } }), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(old.branches[0]!.subjectPredatesPlan).toBe(true);
    const fresh = await read(world(), hostFixture({ backend: 'github' }), line('feature/gone'));
    expect(fresh.branches[0]!.subjectPredatesPlan).toBe(false);
  });

  it('asks the host about a subject-proven branch of an approved plan whose every branch merged', async () => {
    const { host, asked } = asking();
    const out = await stage(host, 'approved', { askAbsent: true, prs: { kind: 'listed', listing: listing(false) } }, line('feature/gone'), line('feature/off', { deferred: true }));
    // `feature/off` has no ref and is asked as it is read; `feature/gone` once the plan reads as a candidate.
    expect(asked).toEqual(['feature/off', 'feature/gone']);
    expect(out.branches[0]!.readings.pr).toBe('MERGED');
  });

  it('asks nothing for a plan with an unmerged branch, an unapproved plan, or no arrived list', async () => {
    const open = asking();
    await stage(open.host, 'approved', { askAbsent: true, prs: { kind: 'listed', listing: listing(true) } }, line('feature/gone'), line('feature/here'));
    expect(open.asked).toEqual([]);
    const draft = asking();
    await stage(draft.host, 'draft', { askAbsent: true, prs: { kind: 'listed', listing: listing(true) } }, line('feature/gone'));
    expect(draft.asked).toEqual([]);
    const unread = asking();
    await stage(unread.host, 'approved', { askAbsent: true, prs: { kind: 'unread', said: 'x', reach: 'throttled' } }, line('feature/gone'));
    expect(unread.asked).toEqual([]);
  });

  it('asks nothing again for a branch the list already names merged', async () => {
    const { host, asked } = asking();
    const named = readCarriedPrStates('feature_gone\tMERGED\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    await stage(host, 'approved', { askAbsent: true, prs: { kind: 'listed', listing: named } }, line('feature/gone'));
    expect(asked).toEqual([]);
  });

  it('carries a refusal reach the caller names, and reads the listing rows for --loose', async () => {
    const { host } = asking();
    const unread = await stage(host, 'approved', { prs: { kind: 'unread', said: 'x', reach: 'secondary' } }, line('feature/here'));
    expect(unread.hostReach).toBe('secondary');
    const rows = readCarriedPrStates('feature_here\tOPEN\tgreen\ttrue\nfeature_x\tWEIRD\t-\t-\nfeature_m\tMERGED\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const loose = await stage(host, 'approved', { loose: true, prs: { kind: 'listed', listing: rows } }, line('feature/here'), line('feature/x'), line('feature/m'), line('feature/none'), line(''));
    expect(loose.branches.map((b) => b.prDetail)).toEqual([
      { state: 'OPEN', checks: 'green', draft: true },
      { state: 'CLOSED', checks: 'unknown', draft: false },
      { state: 'MERGED', checks: 'unknown', draft: false },
      'no-cache',
      'no-cache',
    ]);
  });
});

describe('readBranchReadings — a subject-proven branch reads the host merge (#3055)', () => {
  const merged = { number: 7, repo: '', head: 'feature/gone', base: 'main', state: 'MERGED', mergedAt: '2026-11-03T11:17:27Z', mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' } as never;
  // A complete listing that lacks the merged branch's row, as a reused listing does.
  const lacking = () => readCarriedPrStates('feature_other\tMERGED\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
  const asking = (prs: never[] = []) => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github', prs });
    const host: Host = { ...inner, prState: async (ref) => (asked.push(String(ref)), inner.prState(ref)) };
    return { host, asked };
  };
  const stage = async (host: Host, input: Partial<BranchStageInput>) => {
    const estate = estateOf(line('feature/gone'));
    const answer = await readBranchReadings(world(), host, estate, { ...INPUT, prs: { kind: 'listed', listing: lacking() }, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return { estate, stage: answer.value };
  };
  const pulseOf = (estate: Estate, stage: BranchStageReadings) => {
    const assembled = assemblePlanWalk(
      { estate: answered(estate), branches: answered(stage), desks: answered({ mainSha: 'm1', desks: [] }) },
      { slug: '', offer: false },
    );
    if (!assembled.ok) throw new Error('assemblePlanWalk should answer');
    const header = { main: 'main', readRef: 'm1', localHead: 'm1', fetchFailed: false, fetchError: '', planDir: 'docs/plans/', host: 'ok', mergeDetect: 'unaskable', nowSeconds: 1000 };
    return assembledPulse(assembled.value, header as never);
  };

  it('reads MERGED from the PR index where the listing lacks the row, and the plan reads deliverable', async () => {
    const { host, asked } = asking();
    const { estate, stage: out } = await stage(host, { indexSettled: settled('feature/gone') });
    expect(asked).toEqual([]);
    expect(out.branches[0]!.readings).toMatchObject({ mergeSubjectFound: true, pr: 'MERGED' });
    const pulse = pulseOf(estate, out);
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.evidence).toBeUndefined();
    expect(allSlicesConfirmed({ file: PLAN }, pulse, true)).toBe('merged');
  });

  it('asks the host for a candidate\'s subject-proven branch even where the listing is complete', async () => {
    const { host, asked } = asking([merged]);
    const { estate, stage: out } = await stage(host, { askAbsent: true });
    expect(asked).toEqual(['feature/gone']);
    expect(out.branches[0]!.readings.pr).toBe('MERGED');
    expect(allSlicesConfirmed({ file: PLAN }, pulseOf(estate, out), true)).toBe('merged');
  });

  it('keeps the subject evidence where neither the index nor the host confirms the merge', async () => {
    const { host, asked } = asking();
    const { estate, stage: out } = await stage(host, { indexSettled: settled('feature/other') });
    expect(asked).toEqual([]);
    expect(out.branches[0]!.readings.pr).toBe('none');
    const pulse = pulseOf(estate, out);
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.evidence).toBe('subject');
    expect(allSlicesConfirmed({ file: PLAN }, pulse, true)).toBe('unknown');
    const silent = asking();
    const unasked = await stage(silent.host, { askAbsent: true });
    expect(silent.asked).toEqual(['feature/gone']);
    expect(unasked.stage.branches[0]!.readings.pr).toBe('none');
    expect(pulseOf(unasked.estate, unasked.stage).plans[0]!.slices[0]!.branches[0]!.evidence).toBe('subject');
  });

  it('settles a refless slice from the host mergedAt with no index rows and no listing', async () => {
    const { host } = asking([merged]);
    const estate = estateOf(line('feature/gone'));
    const answer = await readBranchReadings(world({ merges: [] }), host, estate, INPUT);
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const reading = answer.value.branches[0]!.readings;
    expect(reading).toMatchObject({ refTip: null, mergeSubjectFound: false, pr: 'MERGED' });
    expect(branchState(reading)).toBe('merged');
    expect(allSlicesConfirmed({ file: PLAN }, pulseOf(estate, answer.value), true)).toBe('merged');
  });

  it('settles a refless slice from a merge subject with no index rows, and reads it unknown for delivery', async () => {
    const estate = estateOf(line('feature/gone'));
    const answer = await readBranchReadings(world(), hostFixture({ backend: 'github' }), estate, INPUT);
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const reading = answer.value.branches[0]!.readings;
    expect(reading).toMatchObject({ refTip: null, mergeSubjectFound: true });
    expect(reading.pr).not.toBe('MERGED');
    expect(branchState(reading)).toBe('merged');
    const pulse = pulseOf(estate, answer.value);
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.evidence).toBe('subject');
    expect(allSlicesConfirmed({ file: PLAN }, pulse, true)).toBe('unknown');
  });

  // THE STORE IS READ FIRST FOR EVERY BRANCH (#3769). After a board restart
  // under a throttled Bitbucket, merged slices with a ref read `unknown`
  // because the walk read the index only for a refless, proven branch.
  const TIP = 'abcdef1234567890abcdef1234567890abcdef12';
  const withRef = async (index: ReadonlyMap<string, readonly string[]>, branch = 'feature/here') => {
    const { host, asked } = asking();
    const refs = world({
      tips: { [branch]: TIP },
      commitSubjects: { [`m1..${TIP}`]: [{ at: 1, subject: 'real work', tree: 'b', parentTree: 'a' }] },
      merges: [],
    });
    const answer = await readBranchReadings(refs, host, estateOf(line(branch)), { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: index, askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return { asked, reading: answer.value.branches[0]!.readings };
  };

  it('reads MERGED with no host call for a branch with a ref whose tip is a settled merged row\'s head', async () => {
    const full = await withRef(indexSettledMergedTips([indexRow('feature/here', 'MERGED', { headSha: TIP })]));
    expect(full.asked).toEqual([]);
    expect(full.reading.pr).toBe('MERGED');
    expect(branchState(full.reading)).toBe('merged');
    // Bitbucket records a 12-character head commit.
    const short = await withRef(indexSettledMergedTips([indexRow('feature/here', 'MERGED', { headSha: TIP.slice(0, 12) })]));
    expect(short.asked).toEqual([]);
    expect(short.reading.pr).toBe('MERGED');
  });

  it('asks rather than settles a branch with a ref beside an OPEN row, another head commit, or no head commit', async () => {
    const open = await withRef(indexSettledMergedTips([indexRow('feature/here', 'MERGED', { headSha: TIP }), indexRow('feature/here', 'OPEN', { number: 8 })]));
    expect(open.reading.pr).not.toBe('MERGED');
    const moved = await withRef(indexSettledMergedTips([indexRow('feature/here', 'MERGED', { headSha: '1234567890ab' })]));
    expect(moved.reading.pr).not.toBe('MERGED');
    const unrecorded = await withRef(settled('feature/here'));
    expect(unrecorded.reading.pr).not.toBe('MERGED');
  });

  it('reads MERGED with no host call for a refless branch no subject proves, and keeps the listing\'s word beside an index OPEN row', async () => {
    const { host, asked } = asking();
    const quiet = await readBranchReadings(world({ merges: [] }), host, estateOf(line('feature/quiet')), { ...INPUT, prs: { kind: 'listed', listing: lacking() }, indexSettled: settled('feature/quiet'), askAbsent: true });
    if (!isAnswered(quiet)) throw new Error('readBranchReadings should answer');
    expect(quiet.value.branches[0]!.readings.pr).toBe('MERGED');
    expect(asked).toEqual([]);
    const open = readCarriedPrStates('feature_gone\tOPEN\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const beside = indexSettledMergedTips([indexRow('feature/gone', 'MERGED'), indexRow('feature/gone', 'OPEN', { number: 8 })]);
    const reopened = await stage(host, { indexSettled: beside, prs: { kind: 'listed', listing: open } });
    expect(reopened.stage.branches[0]!.readings.pr).toBe('OPEN');
  });

  // A REUSED LISTING CAN STILL CARRY THE OPEN ROW of a PR that merged since it
  // was read. Measured 2026-11-06: PR #3105 merged and its index row read
  // MERGED, while fleetd's carried listing kept the OPEN row, so its plan read
  // `evidence: subject` and auto-deliver never picked it up.
  it('reads MERGED from the index over a stale OPEN listing row where the index holds no OPEN row', async () => {
    const { host, asked } = asking();
    const open = readCarriedPrStates('feature_gone\tOPEN\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const { estate, stage: out } = await stage(host, { indexSettled: settled('feature/gone'), prs: { kind: 'listed', listing: open } });
    expect(asked).toEqual([]);
    expect(out.branches[0]!.readings.pr).toBe('MERGED');
    const pulse = pulseOf(estate, out);
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.evidence).toBeUndefined();
    expect(deliveryLanding({ file: PLAN }, pulse, true)).toBe('merged');
  });

  it('keeps the subject evidence where the index holds an OPEN row for the head beside its merged row', async () => {
    const { host } = asking();
    const { estate, stage: out } = await stage(host, { indexSettled: indexSettledMergedTips([indexRow('feature/gone', 'MERGED'), indexRow('feature/gone', 'OPEN', { number: 8 })]) });
    expect(out.branches[0]!.readings.pr).toBe('none');
    const pulse = pulseOf(estate, out);
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.evidence).toBe('subject');
    expect(deliveryLanding({ file: PLAN }, pulse, true)).toBe('merge-unconfirmed');
  });

  it('refuses as merge-unconfirmed where neither the index nor the host confirms the merge', async () => {
    const { host } = asking();
    const { estate, stage: out } = await stage(host, { indexSettled: new Map() });
    const pulse = pulseOf(estate, out);
    expect(deliveryLanding({ file: PLAN }, pulse, true)).toBe('merge-unconfirmed');
    expect(deliveryLanding({ file: PLAN }, null, true)).toBe('scan-incomplete');
  });
});

// A PREREQUISITE IN ANOTHER PLAN READS THE INDEX. Measured 2026-11-17:
// feature/delivery-tickets-section (#3492) merged and its ref was deleted, the
// pulse read it `merged`, and feature/delivery-you-groups in another plan still
// read `waiting` on it, because fleetd's reused listing held no MERGED row.
describe('readBranchReadings — a waits: prerequisite reads the PR index', () => {
  const OTHER = 'docs/plans/2026-10-02-another-plan.md';
  const twoPlans = (): Estate => {
    const one = estateOf(line('feature/gone'));
    return {
      ...one,
      plans: [
        ...one.plans,
        {
          blob: { source: 'main', path: OTHER, sha: 'p2' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: OTHER, phase: 'approved', slices: [{ name: 'next', branches: [line('feature/after', { waitsOn: ['feature/gone'] })] }] }),
        },
      ],
    };
  };
  const listing = (rows: string) => readCarriedPrStates(`${rows}.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n`)!;
  const waiter = async (input: Partial<BranchStageInput>, refs: Refs = world({ additions: { [PLAN]: 'add1', [OTHER]: 'add2' }, ancestry: { 'mg1 add1': 'no', 'mg1 add2': 'no' } })) => {
    const answer = await readBranchReadings(refs, hostFixture({ backend: 'github' }), twoPlans(), { ...INPUT, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const after = answer.value.branches.find((b) => b.branch === 'feature/after')!;
    return { pr: after.readings.waits[0]!.pr, state: branchState(after.readings) };
  };

  it('reads MERGED for a merged, refless prerequisite of another plan that the listing lacks', async () => {
    expect(await waiter({ prs: { kind: 'listed', listing: listing('feature_other\tMERGED\t-\t-\n') }, indexSettled: settled('feature/gone') }))
      .toEqual({ pr: 'MERGED', state: 'open' });
  });

  it('reads MERGED over a stale OPEN listing row where the index holds no OPEN row', async () => {
    expect(await waiter({ prs: { kind: 'listed', listing: listing('feature_gone\tOPEN\t-\t-\n') }, indexSettled: settled('feature/gone') }))
      .toEqual({ pr: 'MERGED', state: 'open' });
  });

  it('keeps the wait while the prerequisite is open, unmerged, or still has a ref', async () => {
    const open = { kind: 'listed' as const, listing: listing('feature_gone\tOPEN\t-\t-\n') };
    const beside = indexSettledMergedTips([indexRow('feature/gone', 'MERGED'), indexRow('feature/gone', 'OPEN', { number: 8 })]);
    expect(await waiter({ prs: open, indexSettled: beside })).toEqual({ pr: 'OPEN', state: 'waiting' });
    expect(await waiter({ prs: open, indexSettled: new Map() })).toEqual({ pr: 'OPEN', state: 'waiting' });
    expect(await waiter({ prs: open })).toEqual({ pr: 'OPEN', state: 'waiting' });
    const withRef = world({ tips: { 'feature/here': 't1', 'feature/gone': 'g1' }, additions: { [PLAN]: 'add1', [OTHER]: 'add2' } });
    expect(await waiter({ prs: open, indexSettled: settled('feature/gone') }, withRef)).toEqual({ pr: 'OPEN', state: 'waiting' });
  });
});

describe('mergeWalkLimit', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads a positive PLOT_MERGE_SCAN_LIMIT, and the default for anything else', () => {
    vi.stubEnv('PLOT_MERGE_SCAN_LIMIT', '7');
    expect(mergeWalkLimit()).toBe(7);
    vi.stubEnv('PLOT_MERGE_SCAN_LIMIT', '0');
    expect(mergeWalkLimit()).toBe(20000);
    vi.stubEnv('PLOT_MERGE_SCAN_LIMIT', 'many');
    expect(mergeWalkLimit()).toBe(20000);
  });
});

describe('readBranchReadings — the local branch ahead of its remote', () => {
  const host = hostFixture({ backend: 'github' });
  const withLocal = (local: Record<string, string> | null, over: Partial<Parameters<typeof refsFixture>[0]> = {}): Refs => {
    const base = world(over);
    return {
      ...base,
      branchTips: async (patterns) =>
        patterns.includes('refs/heads/')
          ? local === null ? failed() : ({ ok: true, value: Object.entries(local).map(([branch, sha]) => ({ branch, sha })) } as never)
          : base.branchTips(patterns),
    };
  };
  const ahead = async (refs: Refs) => (await read(refs, host, line('feature/here'))).branches[0]!.localAhead;

  it('counts the local commits the remote ref does not hold, by oid', async () => {
    const refs = withLocal({ 'feature/here': 'l1' }, { commitSubjects: { 't1..l1': [{ at: 1, subject: 'unpushed', tree: 'b', parentTree: 'a' }] } });
    expect(await ahead(refs)).toBe(1);
  });

  it('reads 0 where the local head is the remote tip, absent, unreadable, or not countable', async () => {
    expect(await ahead(withLocal({ 'feature/here': 't1' }))).toBe(0);
    expect(await ahead(withLocal({}))).toBe(0);
    expect(await ahead(withLocal(null))).toBe(0);
    const refs = withLocal({ 'feature/here': 'l1' });
    expect(await ahead({ ...refs, commitSubjects: async (range) => (range === 't1..l1' ? failed() : refs.commitSubjects(range)) })).toBe(0);
  });
});

describe('readBranchReadings — the stage carries its host reach', () => {
  it('names ok for a listing, failed for no listing, and the refusal for a refused host', async () => {
    const stage = async (host: Host, prs: BranchStageInput['prs']) => {
      const answer = await readBranchReadings(world(), host, estateOf(line('feature/here')), { ...INPUT, prs });
      if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
      return answer.value.hostReach;
    };
    const base = hostFixture({ backend: 'github' });
    expect(await stage(base, { kind: 'listed', listing: { states: new Map(), complete: true, rows: [] } })).toBe('ok');
    expect(await stage(base, { kind: 'unread' })).toBe('failed');
    expect(await stage({ ...base, prList: async () => failed(), lastRefusal: () => ({ kind: 'throttled', said: '' }) as never }, undefined)).toBe('throttled');
  });

  it("names the cause of a throttle from the refusal's words, and no cause where the host was not throttled", async () => {
    const cause = async (said: string | null, prs?: BranchStageInput['prs']) => {
      const base = hostFixture({ backend: 'bitbucket' });
      const host: Host = said === null ? base : { ...base, prList: async () => failed(), lastRefusal: () => ({ kind: 'throttled', said }) as never };
      const answer = await readBranchReadings(world(), host, estateOf(line('feature/here')), { ...INPUT, prs });
      if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
      return answer.value.hostCause;
    };
    expect(await cause('rate limited — 800 requests in the last hour from this machine; next request at 11:41:53Z (in 3590 s)')).toBe('ceiling');
    expect(await cause('rate limited — bb paused until 11:41:53Z after Bitbucket refused a request (in 300 s)')).toBe('paused');
    expect(await cause('HTTP 429: Too Many Requests')).toBe('host');
    expect(await cause(null, { kind: 'listed', listing: { states: new Map(), complete: true, rows: [] } })).toBeUndefined();
  });
});

describe("readBranchReadings — the stage carries the host's words", () => {
  const stage = async (prs: BranchStageInput['prs'], refusal: { kind: string; said: string } | null = null, over: Partial<BranchStageInput> = {}) => {
    const base = hostFixture({ backend: 'github' });
    const host: Host = refusal === null && prs === undefined ? { ...base, prList: async () => failed(), lastRefusal: () => null } : refusal === null ? base : { ...base, prList: async () => failed(), lastRefusal: () => refusal as never };
    const answer = await readBranchReadings(world(), host, estateOf(line('feature/here')), { ...INPUT, prs, ...over });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value;
  };

  it('carries the words for a failed and an unasked refusal of the PR list, and none for a throttled one', async () => {
    const failedList = await stage(undefined, { kind: 'failed', said: 'HTTP 502: Bad Gateway (pr list)' });
    expect([failedList.hostReach, failedList.hostSaid]).toEqual(['failed', 'HTTP 502: Bad Gateway (pr list)']);
    const auth = await stage(undefined, { kind: 'auth', said: 'GitHub refused the token from gh auth token (HTTP 401: Bad credentials)' });
    expect([auth.hostReach, auth.hostSaid]).toEqual(['unasked', 'GitHub refused the token from gh auth token (HTTP 401: Bad credentials)']);
    const throttled = await stage(undefined, { kind: 'throttled', said: 'HTTP 429: Too Many Requests' });
    expect(throttled.hostReach).toBe('throttled');
    expect('hostSaid' in throttled).toBe(false);
  });

  it('carries the words of a handed-in unread listing for failed and unasked, and none for throttled', async () => {
    const failedList = await stage({ kind: 'unread', said: 'connection reset', reach: 'failed' });
    expect(failedList.hostSaid).toBe('connection reset');
    const auth = await stage({ kind: 'unread', said: 'gh: not logged in', reach: 'unasked' });
    expect(auth.hostSaid).toBe('gh: not logged in');
    const throttled = await stage({ kind: 'unread', said: 'API rate limit exceeded', reach: 'throttled' });
    expect('hostSaid' in throttled).toBe(false);
  });

  it('carries no words where the host said none, was not asked, or answered', async () => {
    expect('hostSaid' in (await stage({ kind: 'unread' }))).toBe(false);
    expect('hostSaid' in (await stage({ kind: 'unread', said: '  \n' }))).toBe(false);
    expect('hostSaid' in (await stage(undefined))).toBe(false);
    expect('hostSaid' in (await stage(undefined, { kind: 'failed', said: '' }))).toBe(false);
    const offline = await stage({ kind: 'unread', said: 'never read' }, null, { offline: true });
    expect(offline.hostReach).toBe('unasked');
    expect('hostSaid' in offline).toBe(false);
    expect('hostSaid' in (await stage({ kind: 'listed', listing: { states: new Map(), complete: true, rows: [] } }))).toBe(false);
  });

  it('carries only the first line, masks it, and then cuts it to 200 characters', async () => {
    const lines = await stage({ kind: 'unread', said: 'first line\nsecond line ghp_abc', reach: 'failed' });
    expect(lines.hostSaid).toBe('first line');
    const secret = 'SuperSecretValue0123456789';
    const said = `${'x'.repeat(190)} https://user:${secret}@example.com/repo.git`;
    const crossing = await stage({ kind: 'unread', said, reach: 'failed' });
    expect(crossing.hostSaid).toHaveLength(200);
    for (let n = 1; n <= secret.length; n += 1) expect(crossing.hostSaid).not.toContain(secret.slice(0, n));
  });
});

describe('readBranchConflicts — which branches are asked', () => {
  const candidate = (branch: string, state: string, refHeld = true, changedPaths: string[] = ['src/x.ts']) =>
    ({ branch, state, refHeld, changedPaths });

  it('asks each wip or claimed branch with a ref and changed paths once, and leaves an unanswered one unknown', async () => {
    const asked: string[] = [];
    const refs: Refs = {
      ...world(),
      conflictPaths: async (base: string, branch: string) => {
        asked.push(`${base} ${branch}`);
        if (branch === 'origin/feature/broken') return failed();
        return { ok: true as const, value: branch === 'origin/feature/clash' ? ['src/x.ts'] : [] };
      },
    };
    const known = await readBranchConflicts(refs, 'main', [
      candidate('feature/clash', 'wip'),
      candidate('feature/clash', 'wip'),
      candidate('feature/clean', 'claimed'),
      candidate('feature/broken', 'wip'),
      candidate('feature/open', 'open'),
      candidate('feature/merged', 'merged'),
      candidate('feature/gone', 'wip', false),
      candidate('feature/claim', 'claimed', true, []),
    ]);
    expect(asked).toEqual(['origin/main origin/feature/clash', 'origin/main origin/feature/clean', 'origin/main origin/feature/broken']);
    expect([...known]).toEqual([['feature/clash', ['src/x.ts']], ['feature/clean', []]]);
  });
});

describe('readBranchReadings — a worktree estate has no default-branch ref', () => {
  it('asks no merge walk, additions, ancestry or commit range, and reads mainTip null', async () => {
    const asked: string[] = [];
    const tracked = (name: string) => async () => {
      asked.push(name);
      return failed<never>();
    };
    const refs: Refs = {
      ...world(),
      mergeSubjects: tracked('mergeSubjects'),
      planAdditions: tracked('planAdditions'),
      commitSubjects: tracked('commitSubjects'),
      changedFiles: tracked('changedFiles'),
    };
    const estate: Estate = { ...estateOf(line('feature/here'), line('feature/gone', { commits: ['abc1234'] }), line('feature/bare')), mainSha: '', source: 'worktree' };
    const answer = await readBranchReadings(refs, hostFixture({ backend: 'none' }), estate, INPUT);
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(asked).toEqual([]);
    const [here, gone, bare] = answer.value.branches;
    expect(bare!.landed).toEqual([]);
    expect(here!.readings).toMatchObject({ refTip: 't1', mainTip: null, commitsAhead: 0, mergeSubjectFound: false });
    expect(gone!.landed).toEqual([{ commit: 'abc1234', contained: 'unknown' }]);
    expect(branchState(here!.readings)).toBe('unknown');
    expect(branchState(gone!.readings)).toBe('open');
  });
});

describe('stageMergeDetect', () => {
  const stageOf = (refTip: string | null, merges: BranchStageReadings['merges']): BranchStageReadings =>
    ({ backend: 'github', merges, branches: [{ plan: PLAN, branch: 'feature/x', readings: { refTip } }] }) as unknown as BranchStageReadings;

  it('asks about a reported plan\'s refless branch and reads the walk', () => {
    expect(stageMergeDetect(stageOf(null, [GITHUB_MERGE]), new Set([PLAN]))).toBe('pr-merge');
    expect(stageMergeDetect(stageOf(null, Array.from({ length: 20000 }, () => GITHUB_MERGE)), new Set([PLAN]))).toBe('truncated');
  });

  it('answers unaskable where the refless branch belongs to no reported plan, or every branch has a ref', () => {
    expect(stageMergeDetect(stageOf(null, [GITHUB_MERGE]), new Set())).toBe('unaskable');
    expect(stageMergeDetect(stageOf('t1', [GITHUB_MERGE]), new Set([PLAN]))).toBe('unaskable');
  });
});

describe('readBranchReadings — --loose reads each branch\'s PR detail', () => {
  const pr = (head: string) =>
    ({ number: 1, repo: '', head, base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '', draft: true, mergeable: 'unknown', review: 'none', checks: 'green', failingChecks: [], url: '', author: '' }) as never;
  const detail = async (host: Host, prs?: BranchStageInput['prs']) => {
    const answer = await readBranchReadings(world(), host, estateOf(line('feature/here'), line('feature/none')), { ...INPUT, loose: true, ...(prs === undefined ? {} : { prs }) });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value.branches.map((b) => b.prDetail);
  };

  it('reads a listed PR\'s state, checks and draft flag, and none for a branch with no PR', async () => {
    expect(await detail(hostFixture({ backend: 'github', prs: [pr('feature/here')] }))).toEqual([{ state: 'OPEN', checks: 'green', draft: true }, 'none']);
  });

  it('reads no-host where the list failed, and no-cache where the caller carried the listing', async () => {
    expect(await detail({ ...hostFixture({ backend: 'github' }), prList: async () => failed() })).toEqual(['no-host', 'no-host']);
    expect(await detail(hostFixture({ backend: 'github' }), { kind: 'listed', listing: { states: new Map(), complete: true, rows: [] } })).toEqual(['no-cache', 'no-cache']);
    expect(await detail(hostFixture({ backend: 'github' }), { kind: 'unread' })).toEqual(['no-host', 'no-host']);
  });

  it('reads no-cache for a branch absent from a list cut at its limit', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => pr(`feature/other-${i}`));
    expect((await detail(hostFixture({ backend: 'github', prs: full })))[1]).toBe('no-cache');
  });
});

describe('readBranchReadings — onPlan', () => {
  it('hands each plan its own branches once they are read', async () => {
    const seen: string[] = [];
    const answer = await readBranchReadings(world(), hostFixture({ backend: 'github' }), estateOf(line('feature/here'), line('feature/gone')), {
      ...INPUT,
      onPlan: (plan, branches) => {
        seen.push(`${plan} ${branches.map((b) => b.branch).join(',')}`);
      },
    });
    expect(isAnswered(answer)).toBe(true);
    expect(seen).toEqual([`${PLAN} feature/here,feature/gone`]);
  });
});

describe('readBranchReadings — the stage reports its PR listing', () => {
  const pr = (head: string, checks: string, draft: boolean) =>
    ({ number: 1, repo: '', head, base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '', draft, mergeable: 'unknown', review: 'none', checks, failingChecks: [], url: '', author: '' }) as never;
  const listingOf = async (host: Host, prs?: BranchStageInput['prs']) => {
    const answer = await readBranchReadings(world(), host, estateOf(line('feature/here')), { ...INPUT, ...(prs === undefined ? {} : { prs }) });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value.listing;
  };

  it('reports the host list with encoded keys, and a dash where the row carried no rollup', async () => {
    const listing = await listingOf(hostFixture({ backend: 'github', prs: [pr('feature/a_b', 'green', false), pr('bug/c', 'unknown', false)] }));
    expect(listing?.rows).toEqual([
      { key: 'feature_a__b', state: 'OPEN', checks: 'green', draft: 'false' },
      { key: 'bug_c', state: 'OPEN', checks: '-', draft: '-' },
    ]);
    expect(listing?.complete).toBe(true);
  });

  it('reports a carried listing as it arrived', async () => {
    const carried = readCarriedPrStates('feature_one\tOPEN\tgreen\tfalse\n.list-arrived\t1\t-\t-\n')!;
    const listing = await listingOf(hostFixture({ backend: 'github' }), { kind: 'listed', listing: carried });
    expect(listing).toMatchObject({ complete: false, rows: [{ key: 'feature_one', state: 'OPEN', checks: 'green', draft: 'false' }] });
  });

  it('reports nothing where no listing arrived', async () => {
    expect(await listingOf({ ...hostFixture({ backend: 'github' }), prList: async () => failed() })).toBeUndefined();
    expect(await listingOf(hostFixture({ backend: 'github' }), { kind: 'unread' })).toBeUndefined();
  });
});

describe('readBranchReadings — a line read from a planning clone', () => {
  it('reads a branch with no line as the planning repository where a home is given, and as native where none is', async () => {
    const homed = await readBranchReadings(world(), hostFixture({ backend: 'github' }), estateOf(line('feature/here')), { ...INPUT, homeRepo: 'acme/plans' });
    if (!isAnswered(homed)) throw new Error('readBranchReadings should answer');
    expect(homed.value.branches[0]!.readings.foreignRepo).toBe('acme/plans');
    const own = await read(world(), hostFixture({ backend: 'github' }), line('feature/here'));
    expect(own.branches[0]!.readings.foreignRepo).toBeNull();
  });
});

describe('readBranchReadings — a slice placed in another repository reads foreign (#3735)', () => {
  const FOREIGN = 'feature/foreign';
  const prefixed = `- \`${FOREIGN}\` — quatico-solutions/agent-skills: ship the skill`;
  const arrowed = `- \`${FOREIGN}\` — ship the skill → other/repo#12`;
  const twoSlices = (first: PlanRecordBranch, second: PlanRecordBranch): Estate => ({
    mainSha: 'm1',
    plans: [
      {
        blob: { source: 'main', path: PLAN, sha: 'p1' } as Estate['plans'][number]['blob'],
        record: planRecord({
          file: PLAN,
          phase: 'approved',
          slices: [
            { name: 'wave 1', branches: [first] },
            { name: 'wave 2', branches: [second] },
          ],
        }),
      },
    ],
    indexes: [],
    dangling: [],
  });
  const foreignPr = (number: number, state: 'OPEN' | 'MERGED' | 'CLOSED') =>
    ({
      number, repo: 'other/repo', head: 'some/other-name', base: 'main', state, mergedAt: state === 'MERGED' ? '2026-11-27T10:00:00Z' : null,
      mergeCommit: '', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '',
    }) as never;
  // The foreign host answers by the NUMBER the arrow names, in the repository it names;
  // `merged` lists the arrowed numbers whose PR merged, `open` the ones still open, and
  // `failing` makes every foreign question fail. Any other number has no PR.
  const asking = (merged: number[] = [], over: { open?: number[]; failing?: boolean } = {}) => {
    const asked: Array<{ ref: string | number; repo: string | undefined }> = [];
    const inner = hostFixture({ backend: 'github' });
    const host: Host = {
      ...inner,
      prState: async (ref, opts) => {
        if (opts?.repo === undefined) return inner.prState(ref, opts);
        asked.push({ ref, repo: opts.repo });
        if (over.failing === true) return failed();
        if (merged.includes(Number(ref))) return answered(foreignPr(Number(ref), 'MERGED'));
        if ((over.open ?? []).includes(Number(ref))) return answered(foreignPr(Number(ref), 'OPEN'));
        return answered(null);
      },
      prMerged: async (branch, opts) => {
        if (opts?.repo !== undefined) throw new Error(`a foreign branch is asked by the PR its arrow names, not by ${branch}`);
        return inner.prMerged(branch, opts);
      },
    };
    return { host, asked };
  };
  const walk = async (refs: Refs, host: Host, estate: Estate) => {
    const answer = await readBranchReadings(refs, host, estate, { ...INPUT, askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const assembled = assemblePlanWalk(
      { estate: answered(estate), branches: answered(answer.value), desks: answered({ mainSha: 'm1', desks: [] }) },
      { slug: '', offer: false },
    );
    if (!assembled.ok) throw new Error('assemblePlanWalk should answer');
    const header = { main: 'main', readRef: 'm1', localHead: 'm1', fetchFailed: false, fetchError: '', planDir: 'docs/plans/', host: 'ok', mergeDetect: 'unaskable', nowSeconds: 1000 };
    return { stage: answer.value, assembled: assembled.value, pulse: assembledPulse(assembled.value, header as never) };
  };

  it('reads a prefixed line foreign over a claim commit on its ref', async () => {
    const refs = world({
      tips: { [FOREIGN]: 't1' },
      commitSubjects: { 'm1..t1': [{ at: 1, subject: `plot: claim ${FOREIGN}`, tree: 'a', parentTree: 'a' }] },
    });
    const { stage, pulse } = await walk(refs, asking().host, twoSlices(line(FOREIGN, { line: prefixed }), line('feature/next')));
    expect(stage.branches[0]!.readings.foreignRepo).toBe('quatico-solutions/agent-skills');
    expect(branchState(stage.branches[0]!.readings)).toBe('foreign');
    expect(pulse.plans[0]!.slices[0]!.branches[0]).toMatchObject({ state: 'foreign', foreign_repo: 'quatico-solutions/agent-skills' });
  });

  it('reads an arrowed line foreign over an open ref, and never asks this host for its PR', async () => {
    const { host, asked } = asking();
    const refs = world({
      tips: { [FOREIGN]: 't1' },
      commitSubjects: { 'm1..t1': [{ at: 1, subject: 'real work', tree: 'b', parentTree: 'a' }] },
    });
    const { stage } = await walk(refs, host, twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next')));
    expect(stage.branches[0]!.readings.foreignRepo).toBe('other/repo');
    expect(branchState(stage.branches[0]!.readings)).toBe('foreign');
    expect(asked).toEqual([{ ref: 12, repo: 'other/repo' }]);
  });

  it('reads a line that names this repository as its own state', async () => {
    const own = `- \`${FOREIGN}\` — acme/repo: ship the skill → acme/repo#12`;
    const { stage } = await walk(world(), asking().host, twoSlices(line(FOREIGN, { line: own }), line('feature/next')));
    expect(stage.branches[0]!.readings.foreignRepo).toBeNull();
    expect(branchState(stage.branches[0]!.readings)).not.toBe('foreign');
  });

  it('opens the next wave where the foreign PR merged, and holds it where it did not', async () => {
    const estate = () => twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next', { waitsOn: [FOREIGN] }));
    const done = await walk(world({ merges: [] }), asking([12]).host, estate());
    expect(done.pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['complete', 'eligible']);
    expect(done.pulse.plans[0]!.slices[1]!.branches[0]!.state).toBe('open');
    const open = await walk(world({ merges: [] }), asking().host, estate());
    expect(open.pulse.plans[0]!.slices[1]!.verdict).not.toBe('eligible');
    expect(open.pulse.plans[0]!.slices[1]!.branches[0]!.state).toBe('waiting');
  });

  it('keeps a waiter on a foreign branch with no arrow waiting, and names the repository', async () => {
    const { host, asked } = asking([12]);
    const { stage, assembled, pulse } = await walk(
      world({ merges: [] }),
      host,
      twoSlices(line(FOREIGN, { line: prefixed }), line('feature/next', { waitsOn: [FOREIGN] })),
    );
    expect(asked).toEqual([]);
    expect(stage.branches[1]!.readings.waits).toEqual([
      { branch: FOREIGN, pr: 'unreadable', namedSlice: true, foreignRepo: 'quatico-solutions/agent-skills' },
    ]);
    const waiter = pulse.plans[0]!.slices[1]!.branches[0]!;
    expect(waiter).toMatchObject({ state: 'waiting', waits_foreign: { [FOREIGN]: 'quatico-solutions/agent-skills' } });
    const header = { planDir: 'docs/plans/', host: 'ok' } as never;
    expect(planReport(assembled.plans[0]!, header, false)).toContain(
      `feature/next — waiting on ${FOREIGN} (in quatico-solutions/agent-skills)`,
    );
  });

  it('reads a foreign branch merged where its own host merged the PR the arrow names, and completes its wave (#3762)', async () => {
    const { host, asked } = asking([12]);
    const estate = twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next'));
    const { stage, assembled, pulse } = await walk(world({ merges: [] }), host, estate);
    expect(stage.branches[0]!.readings.foreignPr).toBe('MERGED');
    expect(pulse.plans[0]!.slices[0]!.branches[0]).toMatchObject({ state: 'merged', foreign_repo: 'other/repo' });
    expect(pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['complete', 'eligible']);
    expect(assembled.claimable).toEqual(['feature/next']);
    expect(asked).toEqual([{ ref: 12, repo: 'other/repo' }]);
    const header = { planDir: 'docs/plans/', host: 'ok' } as never;
    expect(planReport(assembled.plans[0]!, header, false)).toContain(`${FOREIGN} — merged\n`);
  });

  it('keeps a foreign branch whose PR is open foreign and unclaimable, and its wave eligible (#3762)', async () => {
    const estate = twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next'));
    const { stage, assembled, pulse } = await walk(world({ merges: [] }), asking([], { open: [12] }).host, estate);
    expect(stage.branches[0]!.readings.foreignPr).toBe('OPEN');
    expect(pulse.plans[0]!.slices[0]!.branches[0]).toMatchObject({ state: 'foreign', foreign_repo: 'other/repo' });
    expect(assembled.plans[0]!.slices[0]!.branches[0]!.claimable).toBe(false);
    expect(pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['eligible', 'blocked']);
    expect(assembled.claimable).toEqual([]);
  });

  it('reads a foreign branch unknown where its own host cannot answer, never merged and never claimable (#3762)', async () => {
    const estate = twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next'));
    const { stage, assembled, pulse } = await walk(world({ merges: [] }), asking([], { failing: true }).host, estate);
    expect(stage.branches[0]!.readings.foreignPr).toBe('unreadable');
    expect(pulse.plans[0]!.slices[0]!.branches[0]).toMatchObject({ state: 'unknown', foreign_repo: 'other/repo' });
    expect(assembled.plans[0]!.slices[0]!.branches[0]!.claimable).toBe(false);
    expect(pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['eligible', 'blocked']);
    expect(assembled.claimable).toEqual([]);
    const header = { planDir: 'docs/plans/', host: 'ok' } as never;
    expect(planReport(assembled.plans[0]!, header, false)).toContain(`${FOREIGN} — unknown — its PR in other/repo could not be read`);
  });

  it('asks no foreign host for a line with no arrow, and keeps it foreign (#3762)', async () => {
    const { host, asked } = asking([12]);
    const { stage, pulse } = await walk(world({ merges: [] }), host, twoSlices(line(FOREIGN, { line: prefixed }), line('feature/next')));
    expect(asked).toEqual([]);
    expect(stage.branches[0]!.readings.foreignPr).toBeUndefined();
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.state).toBe('foreign');
  });

  it('asks a foreign host through a held memo without askAbsent, and never offline or with no host (#3762)', async () => {
    const estate = twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next'));
    const stageOf = async (host: Host, over: Partial<BranchStageInput>) => {
      const answer = await readBranchReadings(world({ merges: [] }), host, estate, { ...INPUT, ...over });
      if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
      return answer.value.branches[0]!.readings;
    };
    const held = asking([12]);
    const memo = foreignPrMemo();
    expect((await stageOf(held.host, { foreignPrs: memo, nowMs: 1 })).foreignPr).toBe('MERGED');
    expect((await stageOf(held.host, { foreignPrs: memo, nowMs: 2 })).foreignPr).toBe('MERGED');
    expect(held.asked).toEqual([{ ref: 12, repo: 'other/repo' }]);
    const offline = asking([12]);
    expect((await stageOf(offline.host, { foreignPrs: foreignPrMemo(), offline: true })).foreignPr).toBeUndefined();
    const none = asking([12]);
    expect((await stageOf({ ...none.host, backend: async () => answered('none' as never) }, { foreignPrs: foreignPrMemo() })).foreignPr).toBeUndefined();
    expect([...offline.asked, ...none.asked]).toEqual([]);
    const unlicensed = asking([12]);
    expect((await stageOf(unlicensed.host, {})).foreignPr).toBeUndefined();
    expect(unlicensed.asked).toEqual([]);
  });

  // A FOREIGN MERGE SURVIVES A RESTART IN THE STORE (#3769). The memo dies
  // with the process; under a throttled host every foreign slice read unknown.
  it('reads a foreign slice merged from the store after a restart, with a throttled host and no host call', async () => {
    const portal = `- \`${FOREIGN}\` — ship the portal → ws/portal#31`;
    const estate = twoSlices(line(FOREIGN, { line: portal }), line('feature/next', { waitsOn: [FOREIGN] }));
    const throttled = asking([], { failing: true });
    const answer = await readBranchReadings(world({ merges: [] }), throttled.host, estate, {
      ...INPUT, askAbsent: true, foreignPrs: foreignPrMemo(), foreignMerged: new Set([foreignPrKey({ repo: 'WS/Portal', number: 31 })]),
    });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(throttled.asked).toEqual([]);
    expect(answer.value.branches[0]!.readings.foreignPr).toBe('MERGED');
    expect(answer.value.branches[1]!.readings.waits[0]!.pr).toBe('MERGED');
    const offline = await readBranchReadings(world({ merges: [] }), throttled.host, estate, {
      ...INPUT, offline: true, foreignMerged: new Set(['ws/portal#31']),
    });
    if (!isAnswered(offline)) throw new Error('readBranchReadings should answer');
    expect(offline.value.branches[0]!.readings.foreignPr).toBe('MERGED');
    expect(throttled.asked).toEqual([]);
  });

  it('asks the foreign host where the store holds another PR of the repository', async () => {
    const portal = `- \`${FOREIGN}\` — ship the portal → ws/portal#31`;
    const { host, asked } = asking([31]);
    const answer = await readBranchReadings(world({ merges: [] }), host, twoSlices(line(FOREIGN, { line: portal }), line('feature/next')), {
      ...INPUT, askAbsent: true, foreignMerged: new Set(['ws/portal#30', 'ws/other#31']),
    });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(asked).toEqual([{ ref: 31, repo: 'ws/portal' }]);
    expect(answer.value.branches[0]!.readings.foreignPr).toBe('MERGED');
  });

  it('asks the foreign host once per scan for a branch and the waiter that names it (#3762)', async () => {
    const { host, asked } = asking([12]);
    const estate = twoSlices(line(FOREIGN, { line: arrowed }), line('feature/next', { waitsOn: [FOREIGN] }));
    const { pulse } = await walk(world({ merges: [] }), host, estate);
    expect(asked).toEqual([{ ref: 12, repo: 'other/repo' }]);
    expect(pulse.plans[0]!.slices[1]!.branches[0]!.state).toBe('open');
  });
});

// A STALE READING NAMES ITS AGE (#3769). A branch whose MERGED reading came
// from a store while the host refused to refresh it carries the store's read
// time; a throttled `unknown` never reopens the slice that stored merge settled.
describe('readBranchReadings — a stored answer the host could not refresh carries its read time', () => {
  const READ_AT = '2026-11-28T10:05:00.000Z';
  const FOREIGN_AT = '2026-11-27T08:30:00.000Z';
  const TIP = 'abcdef1234567890abcdef1234567890abcdef12';
  const PORTAL = `- \`feature/portal\` — ship the portal → ws/portal#31`;
  const twoSlices = (first: PlanRecordBranch, second: PlanRecordBranch): Estate => ({
    mainSha: 'm1',
    plans: [
      {
        blob: { source: 'main', path: PLAN, sha: 'p1' } as Estate['plans'][number]['blob'],
        record: planRecord({ file: PLAN, phase: 'approved', slices: [{ name: 'first', branches: [first] }, { name: 'second', branches: [second] }] }),
      },
    ],
    indexes: [],
    dangling: [],
  });
  const silent = () => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github' });
    const host: Host = { ...inner, prState: async (ref, opts) => (asked.push(String(ref)), inner.prState(ref, opts)) };
    return { host, asked };
  };
  const stageOf = async (estate: Estate, input: Partial<BranchStageInput>, refs: Refs = world({ merges: [] })) => {
    const answer = await readBranchReadings(refs, silent().host, estate, { ...INPUT, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value;
  };
  const pulseOf = (estate: Estate, stage: BranchStageReadings) => {
    const assembled = assemblePlanWalk(
      { estate: answered(estate), branches: answered(stage), desks: answered({ mainSha: 'm1', desks: [] }) },
      { slug: '', offer: false },
    );
    if (!assembled.ok) throw new Error('assemblePlanWalk should answer');
    const header = { main: 'main', readRef: 'm1', localHead: 'm1', fetchFailed: false, fetchError: '', planDir: 'docs/plans/', host: stage.hostReach, mergeDetect: 'unaskable', nowSeconds: 1000 };
    return assembledPulse(assembled.value, header as never);
  };
  const refused = (reach: 'throttled' | 'secondary' | 'failed') => ({ kind: 'unread' as const, said: reach, reach });
  const withRef = world({
    tips: { 'feature/done': TIP },
    commitSubjects: { [`m1..${TIP}`]: [{ at: 1, subject: 'real work', tree: 'b', parentTree: 'a' }] },
    merges: [],
  });
  const settledAt = indexSettledMergedTips([indexRow('feature/done', 'MERGED', { headSha: TIP })]);
  const foreignMerged = new Set([foreignPrKey({ repo: 'ws/portal', number: 31 })]);
  const storeReadAt = { index: READ_AT, foreign: new Map([[foreignPrKey({ repo: 'ws/portal', number: 31 }), FOREIGN_AT]]) };

  it('carries the index read time on a branch with no ref and on one with a ref, and the foreign row\'s time on a foreign slice', async () => {
    const refless = await stageOf(estateOf(line('feature/done')), { prs: refused('throttled'), indexSettled: settled('feature/done'), storeReadAt });
    expect(refless.branches[0]!.readings.pr).toBe('MERGED');
    expect(refless.branches[0]!.readingAge).toBe(READ_AT);
    const held = await stageOf(estateOf(line('feature/done')), { prs: refused('failed'), indexSettled: settledAt, storeReadAt }, withRef);
    expect(held.branches[0]!.readingAge).toBe(READ_AT);
    const foreign = await stageOf(estateOf(line('feature/portal', { line: PORTAL })), { prs: refused('secondary'), foreignMerged, storeReadAt });
    expect(foreign.branches[0]!.readings.foreignPr).toBe('MERGED');
    expect(foreign.branches[0]!.readingAge).toBe(FOREIGN_AT);
    const estate = estateOf(line('feature/done'));
    expect(pulseOf(estate, refless).plans[0]!.slices[0]!.branches[0]!.reading_age).toBe(READ_AT);
  });

  it('carries none on a fresh answer, on an answer no store gave, and where the read time is missing or does not parse', async () => {
    const listed = readCarriedPrStates('feature_done\tMERGED\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const fresh = await stageOf(estateOf(line('feature/done')), { prs: { kind: 'listed', listing: listed }, indexSettled: settled('feature/done'), storeReadAt });
    expect(fresh.hostReach).toBe('ok');
    expect(fresh.branches[0]!.readings.pr).toBe('MERGED');
    expect(fresh.branches[0]).not.toHaveProperty('readingAge');
    const foreignFresh = await stageOf(estateOf(line('feature/portal', { line: PORTAL })), { foreignMerged, storeReadAt });
    expect(foreignFresh.hostReach).toBe('ok');
    expect(foreignFresh.branches[0]).not.toHaveProperty('readingAge');
    const unasked = await stageOf(estateOf(line('feature/done')), { offline: true, indexSettled: settled('feature/done'), storeReadAt });
    expect(unasked.branches[0]).not.toHaveProperty('readingAge');
    const notStored = await stageOf(estateOf(line('feature/done')), { prs: refused('throttled'), storeReadAt });
    expect(notStored.branches[0]!.readings.pr).not.toBe('MERGED');
    expect(notStored.branches[0]).not.toHaveProperty('readingAge');
    for (const index of [undefined, 'not a time']) {
      const timeless = await stageOf(estateOf(line('feature/done')), { prs: refused('throttled'), indexSettled: settled('feature/done'), storeReadAt: index === undefined ? {} : { index } });
      expect(timeless.branches[0]).not.toHaveProperty('readingAge');
    }
    const estate = estateOf(line('feature/done'));
    expect(pulseOf(estate, fresh).plans[0]!.slices[0]!.branches[0]).not.toHaveProperty('reading_age');
  });

  for (const reach of ['throttled', 'secondary', 'failed'] as const) {
    it(`leaves the next slice eligible where a stored merge settles the first and the host read ${reach}`, async () => {
      const cases: Array<{ estate: Estate; input: Partial<BranchStageInput>; refs: Refs }> = [
        { estate: twoSlices(line('feature/done'), line('feature/next')), input: { indexSettled: settled('feature/done') }, refs: world({ merges: [] }) },
        { estate: twoSlices(line('feature/done'), line('feature/next')), input: { indexSettled: settledAt }, refs: withRef },
        { estate: twoSlices(line('feature/portal', { line: PORTAL }), line('feature/next')), input: { foreignMerged }, refs: world({ merges: [] }) },
      ];
      for (const { estate, input, refs } of cases) {
        const stage = await stageOf(estate, { prs: refused(reach), storeReadAt, ...input }, refs);
        expect(stage.hostReach).toBe(reach);
        const pulse = pulseOf(estate, stage);
        expect(pulse.plans[0]!.slices[0]!.branches[0]!.state).toBe('merged');
        expect(pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['complete', 'eligible']);
      }
      // Without the store the same host reading reopens nothing it did not settle: the first slice stays outstanding.
      const bare = await stageOf(twoSlices(line('feature/done'), line('feature/next')), { prs: refused(reach) });
      const reopened = pulseOf(twoSlices(line('feature/done'), line('feature/next')), bare);
      expect(reopened.plans[0]!.slices[0]!.branches[0]!.state).toBe('unknown');
      expect(reopened.plans[0]!.slices[1]!.verdict).not.toBe('eligible');
    });
  }
});

describe('readBranchReadings — a refless slice asks the PR its line names', () => {
  const pr7 = (over: Record<string, unknown> = {}) =>
    ({ number: 7, repo: '', head: 'feature/gone', base: 'main', state: 'MERGED', mergedAt: '2026-12-01T10:00:00Z', mergeCommit: 'sq1', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '', ...over }) as never;
  const NAMED = line('feature/gone', { line: '- `feature/gone` — ship it → #7' });
  const complete = (rows = '') => readCarriedPrStates(`feature_here\tOPEN\t-\t-\n${rows}.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n`)!;
  const counting = (answer: () => ReturnType<Host['prState']>) => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github' });
    const host: Host = { ...inner, prState: async (ref) => (asked.push(String(ref)), answer()) };
    return { host, asked };
  };
  const merged = () => counting(async () => answered(pr7()));
  const stage = async (host: Host, input: Partial<BranchStageInput>, branch: PlanRecordBranch = NAMED, refs: Refs = world({ merges: [] })) => {
    const answer = await readBranchReadings(refs, host, estateOf(branch), { ...INPUT, askAbsent: true, prs: { kind: 'listed', listing: complete() }, ...input });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    return answer.value.branches[0]!.readings;
  };

  it('reads a merged named PR where a complete listing omits the branch, and asks the host once', async () => {
    const { host, asked } = merged();
    const readings = await stage(host, {});
    expect(readings.pr).toBe('MERGED');
    expect(branchState(readings)).toBe('merged');
    expect(asked).toEqual(['7']);
  });

  it('asks a number two slices name once, and settles only the slice whose branch is its head', async () => {
    const { host, asked } = merged();
    const answer = await readBranchReadings(
      world({ merges: [] }),
      host,
      estateOf(NAMED, line('feature/again', { line: '- `feature/again` — again → #7' })),
      { ...INPUT, askAbsent: true, prs: { kind: 'listed', listing: complete() } },
    );
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(asked).toEqual(['7']);
    expect(answer.value.branches.map((b) => b.readings.pr)).toEqual(['MERGED', 'none']);
  });

  it('reads merged over a stale OPEN listing row', async () => {
    const { host, asked } = merged();
    const readings = await stage(host, { prs: { kind: 'listed', listing: complete('feature_gone\tOPEN\t-\t-\n') } });
    expect(readings.pr).toBe('MERGED');
    expect(asked).toEqual(['7']);
  });

  it('leaves the reading as before on an OPEN, CLOSED or absent PR and on a refusal', async () => {
    const answers: Array<() => ReturnType<Host['prState']>> = [
      async () => answered(pr7({ state: 'OPEN', mergedAt: null })),
      async () => answered(pr7({ state: 'CLOSED', mergedAt: null })),
      async () => answered(null),
      async () => failed(),
    ];
    for (const answer of answers) {
      const { host, asked } = counting(answer);
      const readings = await stage(host, {});
      expect(asked).toEqual(['7']);
      expect(readings.pr).toBe('none');
      expect(branchState(readings)).toBe('open');
    }
  });

  it('asks each number a line names in order and stops at the first merged one', async () => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github' });
    const states: Record<string, ReturnType<Host['prState']>> = {
      '12': Promise.resolve(answered(pr7({ number: 12, state: 'CLOSED', mergedAt: null }))),
      '13': Promise.resolve(answered(pr7({ number: 13 }))),
    };
    const host: Host = { ...inner, prState: async (ref) => (asked.push(String(ref)), states[String(ref)] ?? answered(null)) };
    const readings = await stage(host, {}, line('feature/gone', { line: '- `feature/gone` — ship it → #12 → #13 → #14' }));
    expect(readings.pr).toBe('MERGED');
    expect(asked).toEqual(['12', '13']);
  });

  it('ignores a merged answer whose head names another branch', async () => {
    const { host } = counting(async () => answered(pr7({ head: 'feature/other' })));
    const readings = await stage(host, {});
    expect(readings.pr).toBe('none');
  });

  it('asks nothing for a branch with a ref, a line with no number, a branch the index settles, or an offline stage', async () => {
    const withRef = merged();
    const held = await stage(withRef.host, {}, NAMED, world({ merges: [], tips: { 'feature/gone': 't9' } }));
    expect(withRef.asked).toEqual([]);
    expect(held.pr).toBe('none');
    const bare = merged();
    await stage(bare.host, {}, line('feature/gone', { line: '- `feature/gone` — ship it' }));
    expect(bare.asked).toEqual([]);
    const stored = merged();
    const settledRead = await stage(stored.host, { indexSettled: settled('feature/gone') });
    expect(stored.asked).toEqual([]);
    expect(settledRead.pr).toBe('MERGED');
    const offline = merged();
    await stage(offline.host, { offline: true });
    expect(offline.asked).toEqual([]);
  });
});

describe('readBranchReadings — a reused branch name holds its slice', () => {
  const OLD = 'docs/plans/2026-01-01-the-old-plan.md';
  const TIP = 'abcdef1234567890abcdef1234567890abcdef12';
  const asking = () => {
    const asked: string[] = [];
    const inner = hostFixture({ backend: 'github', prs: [] });
    const host: Host = { ...inner, prState: async (ref) => (asked.push(String(ref)), inner.prState(ref)) };
    return { host, asked };
  };
  const estateWith = (oldPhase: string, oldBranch: string): Estate => {
    const base = estateOf(line('bug/x'));
    return {
      ...base,
      plans: [
        {
          blob: { source: 'main', path: OLD, sha: 'p0' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: OLD, phase: oldPhase, slices: [{ name: 'old', branches: [line(oldBranch)] }] }),
        },
        ...base.plans,
      ],
    };
  };
  const pulseOf = (estate: Estate, stage: BranchStageReadings) => {
    const assembled = assemblePlanWalk(
      { estate: answered(estate), branches: answered(stage), desks: answered({ mainSha: 'm1', desks: [] }) },
      { slug: '', offer: false },
    );
    if (!assembled.ok) throw new Error('assemblePlanWalk should answer');
    const header = { main: 'main', readRef: 'm1', localHead: 'm1', fetchFailed: false, fetchError: '', planDir: 'docs/plans/', host: 'ok', mergeDetect: 'unaskable', nowSeconds: 1000 };
    return assembledPulse(assembled.value, header as never);
  };
  const walk = async (estate: Estate, withRef: boolean) => {
    const { host, asked } = asking();
    const refs = withRef
      ? world({ tips: { 'bug/x': TIP }, commitSubjects: { [`m1..${TIP}`]: [{ at: 1, subject: 'real work', tree: 'b', parentTree: 'a' }] }, merges: [] })
      : world({ merges: [] });
    const index = indexSettledMergedTips([indexRow('bug/x', 'MERGED', { headSha: TIP })]);
    const answer = await readBranchReadings(refs, host, estate, { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: index, askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const ours = answer.value.branches.find((b) => b.plan === PLAN)!;
    return { asked, ours, stage: answer.value };
  };

  it.each([
    ['at the old merged row\'s head', true],
    ['with no remote ref', false],
  ])('reads a branch %s unknown with branch-name-reused, and the plan is not deliverable', async (_name, withRef) => {
    const estate = estateWith('released', 'bug/x');
    const { asked, ours, stage } = await walk(estate, withRef);
    expect(asked).toEqual([]);
    expect(ours.hold).toBe(BRANCH_NAME_REUSED);
    expect(ours.readings.nameReused).toBe(true);
    expect(branchState(ours.readings)).toBe('unknown');
    expect(allSlicesConfirmed({ file: PLAN }, pulseOf(estate, stage), true)).not.toBe('merged');
  });

  it.each([
    ['with a remote ref', true],
    ['with no remote ref', false],
  ])('settles a branch only one plan names %s as before', async (_name, withRef) => {
    const estate = estateWith('released', 'bug/other');
    const { asked, ours, stage } = await walk(estate, withRef);
    expect(asked).toEqual([]);
    expect(ours.hold).toBeUndefined();
    expect(ours.readings.nameReused).toBeUndefined();
    expect(branchState(ours.readings)).toBe('merged');
    expect(allSlicesConfirmed({ file: PLAN }, pulseOf(estate, stage), true)).toBe('merged');
  });

  it('reads the older plan\'s slice merged once the live plan renames its slice', async () => {
    const { host } = asking();
    const old: Estate = {
      mainSha: 'm1',
      plans: [
        {
          blob: { source: 'main', path: OLD, sha: 'p0' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: OLD, phase: 'approved', slices: [{ name: 'old', branches: [line('bug/x')] }] }),
        },
        {
          blob: { source: 'main', path: PLAN, sha: 'p1' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: PLAN, phase: 'approved', slices: [{ name: 'only', branches: [line('bug/x-again')] }] }),
        },
      ],
      indexes: [],
      dangling: [],
    };
    const index = indexSettledMergedTips([indexRow('bug/x', 'MERGED')]);
    const answer = await readBranchReadings(world({ merges: [] }), host, old, { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: index, askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const theirs = answer.value.branches.find((b) => b.plan === OLD)!;
    expect(theirs.hold).toBeUndefined();
    expect(branchState(theirs.readings)).toBe('merged');
  });

  it('holds no name where no merged answer exists for it', async () => {
    const { host } = asking();
    const estate = estateWith('released', 'bug/x');
    const answer = await readBranchReadings(world({ merges: [] }), host, estate, { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: new Map(), askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    expect(answer.value.branches.find((b) => b.plan === PLAN)!.hold).toBeUndefined();
  });

  it('holds a refless branch that a merge subject alone proves', async () => {
    const { host } = asking();
    const base = estateOf(line('feature/gone'));
    const estate: Estate = {
      ...base,
      plans: [
        {
          blob: { source: 'main', path: OLD, sha: 'p0' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: OLD, phase: 'released', slices: [{ name: 'old', branches: [line('feature/gone')] }] }),
        },
        ...base.plans,
      ],
    };
    const answer = await readBranchReadings(world(), host, estate, { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: new Map(), askAbsent: false });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const ours = answer.value.branches.find((b) => b.plan === PLAN)!;
    expect(ours.readings.mergeSubjectFound).toBe(true);
    expect(ours.readings.pr).not.toBe('MERGED');
    expect(ours.hold).toBe(BRANCH_NAME_REUSED);
    expect(branchState(ours.readings)).toBe('unknown');
  });

  it('holds nothing on a line that names commits, which its commits decide', async () => {
    const { host } = asking();
    const base = estateOf(line('bug/x', { commits: ['c1'] }));
    const estate: Estate = {
      ...base,
      plans: [
        {
          blob: { source: 'main', path: OLD, sha: 'p0' } as Estate['plans'][number]['blob'],
          record: planRecord({ file: OLD, phase: 'released', slices: [{ name: 'old', branches: [line('bug/x')] }] }),
        },
        ...base.plans,
      ],
    };
    const index = indexSettledMergedTips([indexRow('bug/x', 'MERGED')]);
    const answer = await readBranchReadings(world({ merges: [], ancestry: { 'c1 m1': 'yes' } }), host, estate, { ...INPUT, prs: { kind: 'unread', said: 'throttled' }, indexSettled: index, askAbsent: true });
    if (!isAnswered(answer)) throw new Error('readBranchReadings should answer');
    const ours = answer.value.branches.find((b) => b.plan === PLAN)!;
    expect(ours.hold).toBeUndefined();
    expect(ours.readings.nameReused).toBeUndefined();
  });
});
