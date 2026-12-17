import { describe, it, expect } from 'vitest';
import { writeTarget, type StateWriteTarget } from '../src/rules/write-target.ts';
import { answered, failed, type PortResult } from '../src/port-result.ts';
import { fleetLiveAt } from '../src/workflows/supervise.ts';
import {
  commitsAhead,
  commitsBetween,
  deliveredPending,
  forwardSyncAt,
  openSyncPr,
  standingConflictAt,
  SYNC_PR_LIMIT,
  syncPrAt,
  type StateSyncPorts,
  type StateSyncSource,
} from '../src/workflows/state-sync.ts';

const stateTarget = (key: string): StateWriteTarget => {
  const t = writeTarget(key, 'main');
  if (t.kind !== 'state') throw new Error('expected state');
  return t;
};

const plan = (state: string): string => `# P\n\n## Status\n\nState: ${state}\n`;
const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ sha: `c${i}`, subject: `s${i}` }));

interface World {
  /** The open PR rows the host lists; a row with no `base` is one the host listed without it. */
  prs?: readonly { number: unknown; head: string; base?: string; state: string }[] | 'fail';
  /** How the listing answered where it did not fail; `answered` by default. */
  listing?: 'partial' | 'unaskable';
  /** False for a host that ignores `branches` and lists every open PR. */
  narrows?: boolean;
  /** The base `prState` names per PR number; `'fail'` for a failed lookup, null for no PR. */
  bases?: Readonly<Record<number, string | null | 'fail'>>;
  /** The listing queries the host received. */
  asked?: unknown[];
  changed?: readonly string[] | 'fail';
  files?: Readonly<Record<string, string>>;
  ahead?: number | 'fail';
  line?: readonly { tree: string; forward: boolean }[] | 'fail';
  /** The default branch's first-parent trees since the state line forked. */
  landed?: readonly string[] | 'fail';
  behind?: number | 'fail';
  created?: string[];
  comments?: { pr: number; marker?: string; body?: string }[];
  refreshed?: { pr: number; ahead: number } | null;
  fail?: readonly ('comment' | 'create' | 'exists' | 'resolve' | 'base')[];
}

const portsOf = (world: World): StateSyncPorts => {
  const target = stateTarget('plot/state');
  const files = world.files ?? {};
  return {
    host: {
      prListing: async (query) => {
        world.asked?.push(query);
        if (world.prs === 'fail') return { answer: 'failed', rows: [], complete: { open: 'possibly-truncated' }, refusal: { kind: 'failed', said: 'x' } };
        const rows = (world.prs ?? []).filter((row) => world.narrows === false || (query.branches ?? []).includes(row.head)).slice(0, query.limit);
        return { answer: world.listing ?? 'answered', rows, complete: { open: 'possibly-truncated' }, refusal: null };
      },
      prState: async (ref) => {
        const base = world.bases?.[ref as number];
        if (base === 'fail') return failed();
        return answered(base === null || base === undefined ? null : ({ number: ref, base } as never));
      },
      prCreate: async (req) => {
        world.created?.push(req.head);
        if (world.fail?.includes('create')) return failed();
        return answered('https://host/pr/9');
      },
      prComment: async (pr, body, marker) => {
        world.comments?.push({ pr, marker, body });
        if (world.fail?.includes('comment')) return failed();
        return answered(undefined as never);
      },
    },
    record: {
      refreshed: async () => answered(world.refreshed ?? null),
      noteRefresh: async (refresh) => {
        world.refreshed = refresh;
        return answered(undefined);
      },
    },
    refs: {
      commitSubjects: async () => {
        const n = world.behind;
        return n === 'fail' ? failed() : answered(lines(n ?? 0) as never);
      },
      firstParentCommits: async (range: string) => {
        if (range.includes('^..')) {
          const landed = world.landed ?? [];
          return landed === 'fail' ? failed() : answered(landed.map((tree, i) => ({ sha: `m${i}`, tree, subject: '', forward: false })));
        }
        if (world.line !== undefined) return world.line === 'fail' ? failed() : answered(world.line.map((c, i) => ({ sha: `l${i}`, subject: '', ...c })));
        const n = world.ahead;
        return n === 'fail' ? failed() : answered(Array.from({ length: n ?? 0 }, (_, i) => ({ sha: `l${i}`, tree: `t${i}`, subject: '', forward: false })));
      },
      changedFiles: async () => (world.changed === 'fail' ? failed() : answered([...(world.changed ?? [])])),
      showFile: async (ref: string, path: string) => {
        const text = files[`${ref}:${path}`];
        if (world.fail?.includes('base') && ref === target.defaultRef) return failed();
        return text === undefined ? failed() : answered(text);
      },
      fileExistsSync: (ref: string, path: string) => (world.fail?.includes('exists') ? failed() : answered(files[`${ref}:${path}`] !== undefined)),
      resolve: async (ref: string) => (world.fail?.includes('resolve') ? failed() : answered(ref.endsWith('^{tree}') ? 'D' : ref === target.defaultRef ? 'd1' : 's1')),
    },
  };
};

const source = (key = 'plot/state'): StateSyncSource => ({ target: stateTarget(key), defaultBranch: 'main', planDir: 'docs/plans/' });
const P = 'docs/plans/2026-11-07-x.md';
const delivered = (): World => ({
  changed: [P],
  ahead: 3,
  files: { [`refs/remotes/origin/plot/state:${P}`]: plan('Delivered'), [`refs/remotes/origin/main:${P}`]: plan('Approved') },
});

describe('syncPrAt', () => {
  it('opens one sync PR when a plan reached Delivered on the state ref', async () => {
    const world = { ...delivered(), created: [] as string[] };
    const done = await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown');
    expect(done).toEqual({ done: 'opened', url: 'https://host/pr/9' });
    expect(world.created).toEqual(['plot/state']);
  });

  it('refreshes the open sync PR and opens none', async () => {
    const world: World = { ...delivered(), created: [], comments: [], prs: [{ number: 7, head: 'plot/state', base: 'main', state: 'OPEN' }] };
    const done = await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown');
    expect(done).toEqual({ done: 'refreshed', pr: 7 });
    expect(world.created).toEqual([]);
    expect(world.comments).toMatchObject([{ pr: 7, marker: 'plot-state-sync' }]);
    expect(world.comments?.[0]?.body).toContain('plot-state-sync');
    expect(world.refreshed).toEqual({ pr: 7, ahead: 3 });
  });

  it('posts nothing on a later tick until the count ahead changes', async () => {
    const world: World = { ...delivered(), comments: [], prs: [{ number: 7, head: 'plot/state', base: 'main', state: 'OPEN' }] };
    await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown');
    expect(await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown')).toEqual({ done: 'none', reason: 'unchanged' });
    expect(world.comments).toHaveLength(1);
    world.ahead = 4;
    expect(await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown')).toEqual({ done: 'refreshed', pr: 7 });
    expect(world.comments).toHaveLength(2);
  });

  it('reads a failed PR list as unknown and opens nothing', async () => {
    const world = { ...delivered(), created: [] as string[], prs: 'fail' as const };
    expect(await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown')).toEqual({ done: 'unknown', reason: 'open-unread' });
    expect(world.created).toEqual([]);
  });

  it('yields to a live fleet for the command caller and acts with none', async () => {
    const live = { ...delivered(), created: [] as string[] };
    expect(await syncPrAt(portsOf(live), source(), 'command', true)).toEqual({ done: 'none', reason: 'fleet-owns-it', pr: null });
    expect(live.created).toEqual([]);
    const idle = { ...delivered(), created: [] as string[] };
    expect((await syncPrAt(portsOf(idle), source(), 'command', false)).done).toBe('opened');
    expect(idle.created).toEqual(['plot/state']);
  });

  it('names the open sync PR it leaves to a live fleet', async () => {
    const world: World = { ...delivered(), created: [], comments: [], prs: [{ number: 7, head: 'plot/state', base: 'main', state: 'OPEN' }] };
    expect(await syncPrAt(portsOf(world), source(), 'command', true)).toEqual({ done: 'none', reason: 'fleet-owns-it', pr: 7 });
    expect(world.created).toEqual([]);
    expect(world.comments).toEqual([]);
  });

  it('omits the PR it leaves to a live fleet where the host did not answer', async () => {
    const world = { ...delivered(), created: [] as string[], prs: 'fail' as const };
    const done = await syncPrAt(portsOf(world), source(), 'command', true);
    expect(done).toEqual({ done: 'none', reason: 'fleet-owns-it' });
    expect('pr' in done).toBe(false);
  });

  it('opens nothing for a non-branch state ref', async () => {
    const world = { ...delivered(), created: [] as string[] };
    expect(await syncPrAt(portsOf(world), source('refs/plot/state'), 'fleetd', 'unknown')).toEqual({ done: 'none', reason: 'no-branch' });
    expect(world.created).toEqual([]);
  });

  it('opens nothing when no plan reached Delivered', async () => {
    const world = { ...delivered(), created: [] as string[], files: { [`refs/remotes/origin/plot/state:${P}`]: plan('Approved'), [`refs/remotes/origin/main:${P}`]: plan('Approved') } };
    expect(await syncPrAt(portsOf(world), source(), 'fleetd', 'unknown')).toEqual({ done: 'none', reason: 'not-delivered' });
  });
});

describe('a host that refuses', () => {
  it('reports a refused refresh comment and a refused create as failed', async () => {
    const open = { ...delivered(), fail: ['comment' as const], prs: [{ number: 7, head: 'plot/state', base: 'main', state: 'OPEN' }] };
    expect(await syncPrAt(portsOf(open), source(), 'fleetd', 'unknown')).toEqual({ done: 'failed', why: 'the host did not take the refresh comment on PR #7' });
    const none = { ...delivered(), fail: ['create' as const] };
    expect(await syncPrAt(portsOf(none), source(), 'fleetd', 'unknown')).toEqual({ done: 'failed', why: 'the host did not open the sync pull request' });
  });
});

describe('the readings', () => {
  it('reads a failed existence check or base file as unknown', async () => {
    expect(await deliveredPending(portsOf({ ...delivered(), fail: ['exists'] }).refs, source())).toBe('unknown');
    const files = { [`refs/remotes/origin/plot/state:${P}`]: plan('Delivered'), [`refs/remotes/origin/main:${P}`]: plan('Approved') };
    expect(await deliveredPending(portsOf({ changed: [P], files, fail: ['base'] }).refs, source())).toBe('unknown');
  });

  it('treats a plan Delivered on both refs as settled and a Released base as booked', async () => {
    const files = { [`refs/remotes/origin/plot/state:${P}`]: plan('Delivered'), [`refs/remotes/origin/main:${P}`]: plan('Released') };
    expect(await deliveredPending(portsOf({ changed: [P], files }).refs, source())).toBe(false);
  });

  it('reads a plan with a Phase line before State and a fenced example as it reads today', async () => {
    const decorated = (state: string): string =>
      `# P\n\n## Status\n\n- Phase: ${state}\n- State: ${state}\n\n\`\`\`\n- State: Draft\n\`\`\`\n`;
    const pending = { [`refs/remotes/origin/plot/state:${P}`]: decorated('Delivered'), [`refs/remotes/origin/main:${P}`]: decorated('Approved') };
    expect(await deliveredPending(portsOf({ changed: [P], files: pending }).refs, source())).toBe(true);
    const booked = { [`refs/remotes/origin/plot/state:${P}`]: decorated('Delivered'), [`refs/remotes/origin/main:${P}`]: decorated('Released') };
    expect(await deliveredPending(portsOf({ changed: [P], files: booked }).refs, source())).toBe(false);
  });

  it('counts a new plan file absent from the default branch as pending', async () => {
    const files = { [`refs/remotes/origin/plot/state:${P}`]: plan('Delivered') };
    expect(await deliveredPending(portsOf({ changed: [P], files }).refs, source())).toBe(true);
  });

  it('reads a failed diff or file as unknown', async () => {
    expect(await deliveredPending(portsOf({ changed: 'fail' }).refs, source())).toBe('unknown');
    expect(await deliveredPending(portsOf({ changed: [P], files: {} }).refs, source())).toBe('unknown');
  });

  it('ignores files below the plan directory and non-markdown files', async () => {
    expect(await deliveredPending(portsOf({ changed: ['docs/plans/active/x.md', 'docs/plans/a.txt'] }).refs, source())).toBe(false);
  });

  it('counts commits and reads a failure as null', async () => {
    expect(await commitsBetween(portsOf({ behind: 4 }).refs, 'a', 'b')).toBe(4);
    expect(await commitsBetween(portsOf({ behind: 'fail' }).refs, 'a', 'b')).toBeNull();
  });

  it('counts commits ahead since the last tree-equal commit and reads a failure as null', async () => {
    const refs = (world: World) => portsOf(world).refs;
    const squashed = [{ tree: 'n2', forward: false }, { tree: 'n1', forward: false }, { tree: 'D', forward: false }, { tree: 'o', forward: false }];
    expect(await commitsAhead(refs({ line: squashed }), 'd', 's')).toBe(2);
    expect(await commitsAhead(refs({ line: [{ tree: 'D', forward: false }, { tree: 'o', forward: false }] }), 'd', 's')).toBe(0);
    expect(await commitsAhead(refs({ ahead: 3 }), 'd', 's')).toBe(3);
    expect(await commitsAhead(refs({ ahead: 0 }), 'd', 's')).toBe(0);
    expect(await commitsAhead(refs({ line: 'fail' }), 'd', 's')).toBeNull();
    expect(await commitsAhead(refs({ ahead: 2, fail: ['resolve'] }), 'd', 's')).toBeNull();
  });

  it('stops at the squash tree after the default branch moves past the squash', async () => {
    const record = (tree: string) => ({ tree, forward: false });
    const line = [{ tree: 'X+r', forward: true }, record('n2'), record('n1'), { tree: 'S', forward: true }, record('o')];
    expect(await commitsAhead(portsOf({ line, landed: ['X', 'S'] }).refs, 'd', 's')).toBe(2);
    expect(await commitsAhead(portsOf({ line, landed: 'fail' }).refs, 'd', 's')).toBeNull();
  });

  it('does not count a forward merge', async () => {
    const forward = { tree: 'F', forward: true };
    const record = (tree: string) => ({ tree, forward: false });
    expect(await commitsAhead(portsOf({ line: [record('r3'), forward, record('r2'), record('r1')] }).refs, 'd', 's')).toBe(3);
    expect(await commitsAhead(portsOf({ line: [{ tree: 'D', forward: true }, record('r1')] }).refs, 'd', 's')).toBe(0);
  });

  it('feeds the sync pull request the count since the last tree-equal commit', async () => {
    const comments: { pr: number; marker?: string; body?: string }[] = [];
    const line = [{ tree: 'n2', forward: false }, { tree: 'n1', forward: false }, { tree: 'D', forward: false }, { tree: 'o', forward: false }];
    const world: World = { ...delivered(), line, prs: [{ number: 5, head: 'plot/state', base: 'main', state: 'OPEN' }], refreshed: { pr: 5, ahead: 4 }, comments };
    const result = await syncPrAt(portsOf(world), source(), 'fleetd', false);
    expect(result).toEqual({ done: 'refreshed', pr: 5 });
    expect(world.refreshed).toEqual({ pr: 5, ahead: 2 });
  });

  it('names an open sync PR by its ends and not its title', async () => {
    const prs = [
      { number: 1, head: 'other', base: 'main', state: 'OPEN' },
      { number: 2, head: 'plot/state', base: 'develop', state: 'OPEN' },
      { number: 3, head: 'plot/state', base: 'main', state: 'OPEN' },
    ];
    expect(await openSyncPr(portsOf({ prs }).host, source())).toBe(3);
    expect(await openSyncPr(portsOf({ prs: [] }).host, source())).toBeNull();
    expect(await openSyncPr(portsOf({ prs: 'fail' }).host, source())).toBe('unknown');
  });

  it('asks the host for the open PRs whose head is the state branch', async () => {
    const asked: unknown[] = [];
    await openSyncPr(portsOf({ prs: [], asked }).host, source());
    expect(asked).toEqual([{ state: 'open', branches: ['plot/state'], limit: SYNC_PR_LIMIT }]);
  });

  it('finds the sync PR among more open PRs than one page holds', async () => {
    const others = Array.from({ length: 150 }, (_, i) => ({ number: i + 10, head: `feature/f${i}`, base: 'main', state: 'OPEN' }));
    const prs = [...others, { number: 3, head: 'plot/state', base: 'main', state: 'OPEN' }];
    expect(await openSyncPr(portsOf({ prs }).host, source())).toBe(3);
  });

  it('reads the base from the PR itself where the listing names none', async () => {
    const prs = [{ number: 4, head: 'plot/state', state: 'OPEN' }, { number: 3, head: 'plot/state', state: 'OPEN' }];
    expect(await openSyncPr(portsOf({ prs, bases: { 4: 'develop', 3: 'main' } }).host, source())).toBe(3);
    expect(await openSyncPr(portsOf({ prs, bases: { 4: null, 3: 'fail' } }).host, source())).toBe('unknown');
    expect(await openSyncPr(portsOf({ prs, bases: {} }).host, source())).toBeNull();
  });

  it('skips a row with no PR number, and a row the host lists as not open', async () => {
    expect(await openSyncPr(portsOf({ prs: [{ number: 'x', head: 'plot/state', base: 'main', state: 'OPEN' }] }).host, source())).toBeNull();
    expect(await openSyncPr(portsOf({ prs: [{ number: 5, head: 'plot/state', base: 'main', state: 'CLOSED' }] }).host, source())).toBeNull();
  });

  it('reads a partial or unaskable listing as unknown, never as no PR', async () => {
    expect(await openSyncPr(portsOf({ prs: [], listing: 'partial' }).host, source())).toBe('unknown');
    expect(await openSyncPr(portsOf({ prs: [], listing: 'unaskable' }).host, source())).toBe('unknown');
  });

  it('reads a full page with no sync PR as unknown, where the host did not narrow by head', async () => {
    const prs = Array.from({ length: SYNC_PR_LIMIT + 5 }, (_, i) => ({ number: i + 10, head: `feature/f${i}`, base: 'main', state: 'OPEN' }));
    expect(await openSyncPr(portsOf({ prs, narrows: false }).host, source())).toBe('unknown');
    expect(await openSyncPr(portsOf({ prs: prs.slice(0, 5), narrows: false }).host, source())).toBeNull();
  });

  it('answers no PR for a state ref that is not a branch, and asks nothing', async () => {
    const asked: unknown[] = [];
    expect(await openSyncPr(portsOf({ prs: [], asked }).host, source('refs/plot/state'))).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe('standingConflictAt', () => {
  const t = stateTarget('plot/state');
  it('names the recorded files while both tips are the ones the record met', async () => {
    const known = { defaultTip: 'd1', stateTip: 's1', files: ['docs/plans/a.md'] };
    expect(await standingConflictAt(portsOf({}).refs, t, known)).toEqual(['docs/plans/a.md']);
    expect(await standingConflictAt(portsOf({}).refs, t, { ...known, defaultTip: 'd0' })).toEqual([]);
  });
  it('names none where nothing is recorded or a tip could not be read', async () => {
    expect(await standingConflictAt(portsOf({}).refs, t, null)).toEqual([]);
    expect(await standingConflictAt(portsOf({ fail: ['resolve'] }).refs, t, { defaultTip: 'd1', stateTip: 's1', files: ['x'] })).toEqual([]);
  });
});

describe('forwardSyncAt', () => {
  const t = stateTarget('plot/state');
  it('merges a state ref behind the default branch when no writer holds the lock', async () => {
    const r = await forwardSyncAt(portsOf({ behind: 2 }).refs, t, { lockHeld: false, refused: null });
    expect(r.decision).toEqual({ kind: 'merge' });
    expect([r.defaultTip, r.stateTip]).toEqual(['d1', 's1']);
  });

  it('waits where the lock is held', async () => {
    expect((await forwardSyncAt(portsOf({ behind: 2 }).refs, t, { lockHeld: true, refused: null })).decision.kind).toBe('wait');
  });

  it('stands on a known conflict while both tips are unchanged', async () => {
    const refused = { defaultTip: 'd1', stateTip: 's1', files: ['docs/plans/x.md'] };
    expect((await forwardSyncAt(portsOf({ behind: 2 }).refs, t, { lockHeld: false, refused })).decision).toEqual({ kind: 'refused', files: ['docs/plans/x.md'] });
  });

  it('is idle where a tip could not be resolved', async () => {
    const r = await forwardSyncAt(portsOf({ behind: 2, fail: ['resolve'] }).refs, t, { lockHeld: false, refused: null });
    expect(r).toEqual({ decision: { kind: 'idle', reason: 'unread' }, defaultTip: 'unknown', stateTip: 'unknown' });
  });

  it('is idle where nothing is behind or the count is unread', async () => {
    expect((await forwardSyncAt(portsOf({ behind: 0 }).refs, t, { lockHeld: false, refused: null })).decision.kind).toBe('idle');
    expect((await forwardSyncAt(portsOf({ behind: 'fail' }).refs, t, { lockHeld: false, refused: null })).decision.kind).toBe('idle');
  });
});

describe('fleetLiveAt', () => {
  const lockOf = (beats: readonly { name: string; at: number }[] | 'fail') => ({
    heartbeats: async (): Promise<PortResult<readonly { name: string; at: number }[]>> =>
      beats === 'fail' ? failed<readonly { name: string; at: number }[]>() : answered(beats),
  });
  it('is live for a fresh fleetd heartbeat only', async () => {
    const now = 1_000_000;
    expect(await fleetLiveAt(lockOf([{ name: 'fleetd', at: now - 1000 }]), 'github', now)).toBe(true);
    expect(await fleetLiveAt(lockOf([{ name: 'fleetd', at: 0 }]), 'github', now)).toBe(false);
    expect(await fleetLiveAt(lockOf([{ name: 'reader.12', at: now }]), 'github', now)).toBe(false);
    expect(await fleetLiveAt(lockOf([]), 'github', now)).toBe(false);
  });
  it('reads a failed ask as unknown', async () => {
    expect(await fleetLiveAt(lockOf('fail'), 'github', 1)).toBe('unknown');
  });
});
