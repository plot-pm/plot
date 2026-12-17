import { describe, it, expect } from 'vitest';
import {
  assign,
  isHandOverReady,
  holdCounts,
  matchQueue,
  planQueue,
  settled,
  QUEUE_HOLDS,
  behindUnknownLanding,
  whyNotReady,
  handOverCheck,
  HAND_OVER_MAX_AGE_MS,
  type PlanOrderedSlice,
  type QueueHold,
  type FleetCap,
  type QueueAgent,
  type QueuedSlice,
  type PlanRecord,
  type HeldSlice,
  type HandOverReading,
} from '../src/package-entry.ts';
import { refsFixture } from '../src/adapters/refs/refs-fixture.ts';
import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.ts';
import { readSliceBase } from '../src/workflows/slice-base-reader.ts';

/**
 * The registry's queue and its assignment lock.
 *
 * **THIS IS WHERE *never the same slice twice* IS ASSERTED.** Until this rule
 * existed the property was unassertable: every agent shopped for its own branch
 * through `plot-fleet-scan.sh --offline --next`, and the only thing that stopped
 * two of them taking one branch was git rejecting the second claim push — a
 * refusal that fires AFTER the estate is already broken, and one no unit test
 * can reach without two processes and a remote.
 *
 * Matching is a pure function of its readings, so the invariant is now a plain
 * assertion over a record.
 */

const slice = (over: Partial<QueuedSlice> = {}): QueuedSlice => ({
  branch: 'feature/x',
  slug: 'a-plan',
  base: '',
  briefPresent: true,
  claimable: true,
  // A NAMED SLICE IS THE DEFAULT, because every case but the new hold's is
  // about a plan that named its branch, and a fixture defaulting the other way
  // would silently move them all into `slice-unnamed`.
  unnamed: false,
  landed: 'not-landed',
  priorUnknown: false,
  baseUnreadable: false,
  // UNASSIGNED IS THE DEFAULT, for the same reason `refused: false` is: every
  // case but the new hold's is about a slice no live manifest names, and a
  // fixture defaulting the other way would silently move them all into
  // `assigned`.
  assignedTo: '',
  // AN UNREFUSED SLICE IS THE DEFAULT, for the same reason `unnamed: false` is:
  // every case but the new hold's is about a slice nobody refused, and a
  // fixture defaulting the other way would silently move them all into
  // `refused`.
  refused: false,
  waitsOn: [],
  waitHeld: '',
  ...over,
});

const agent = (session: string, over: Partial<QueueAgent['reading']> = {}): QueueAgent => ({
  session,
  worktree: `/desks/${session}`,
  reading: { state: 'running', branch: '', sliceHasMerged: false, ...over },
});

describe('isHandOverReady — the brief gate, at the hand-over', () => {
  it('hands over a claimable slice with a brief', () => {
    expect(isHandOverReady(slice())).toBe(true);
    expect(whyNotReady(slice())).toBeNull();
  });

  it('holds a claimable slice with no brief, the gate rule unchanged', () => {
    expect(isHandOverReady(slice({ briefPresent: false }))).toBe(false);
    expect(whyNotReady(slice({ briefPresent: false }))).toBe('no-brief');
  });

  it('holds an unclaimable slice, and says so rather than blaming the brief', () => {
    // A slice held by its plan's phase, its ordering or a `waits:` prerequisite
    // is not a slice missing a brief, and a reader sent to write one would be
    // sent to fix the wrong thing.
    expect(whyNotReady(slice({ claimable: false, briefPresent: false }))).toBe('not-claimable');
  });
});

describe('whyNotReady — a `waits:` prerequisite holds a slice ahead of the brief', () => {
  it('holds a slice whose prerequisite has not merged, before the brief is asked', () => {
    // waits IS TESTED BEFORE no-brief, so a slice with no brief that is also
    // waiting reports the wait — the reason nothing can start regardless of
    // whether a brief ever lands.
    const held = slice({ waitsOn: ['feature/prereq'], waitHeld: 'unmerged', briefPresent: false });
    expect(whyNotReady(held)).toBe('waits');
  });

  it('offers a slice whose wait has cleared', () => {
    expect(whyNotReady(slice({ waitsOn: ['feature/prereq'], waitHeld: '' }))).toBeNull();
  });
});

describe('planQueue — the order and the `waits:` hold, moved into the domain', () => {
  const plan = (slices: string[][], over: Partial<PlanRecord> = {}): PlanRecord =>
    ({
      file: 'docs/plans/2026-10-01-a-plan.md',
      phase: 'approved',
      slices: slices.map((branches) => ({
        branches: branches.map((branch) => ({ branch, deferred: false, waitsOn: [] })),
      })),
      ...over,
    }) as unknown as PlanRecord;

  describe('settled — merged-only, the scan’s own rule', () => {
    it('is false for a branch that is only claimed', () => {
      expect(settled('feature/one', new Set<string>())).toBe(false);
    });

    it('is true only where the merged set names the branch', () => {
      expect(settled('feature/one', new Set(['feature/one']))).toBe(true);
    });
  });

  it('does not offer the second slice while the first is claimed and unmerged', () => {
    // THE CASE A NAIVE FIX PASSES BY DROPPING `claimed` FROM `taken`. A claimed
    // first branch must keep the second slice out of the hand-over, even though
    // a ref alone says nothing about whether the work is finished.
    const queued = planQueue(
      plan([['feature/one'], ['feature/two']]),
      new Set(['feature/one']),
      new Set<string>(),
      true,
    );
    expect(queued.find((q) => q.branch === 'feature/two')?.claimable).toBe(false);
  });

  it('offers the second slice once the first branch is merged', () => {
    const queued = planQueue(
      plan([['feature/one'], ['feature/two']]),
      new Set<string>(),
      new Set(['feature/one']),
      true,
    );
    expect(queued.find((q) => q.branch === 'feature/two')?.claimable).toBe(true);
  });

  it('leaves a deferred branch out of the queue', () => {
    const queued = planQueue(
      ({
        file: 'docs/plans/2026-10-01-a-plan.md',
        phase: 'approved',
        slices: [
          {
            branches: [
              { branch: 'feature/given-up', deferred: true, waitsOn: [] },
              { branch: 'feature/kept', deferred: false, waitsOn: [] },
            ],
          },
        ],
      }) as unknown as PlanRecord,
      new Set<string>(),
      new Set<string>(),
      true,
    );
    expect(queued.map((q) => q.branch)).toEqual(['feature/kept']);
    expect(queued[0].slug).toBe('a-plan');
  });

  it('carries the prerequisite onto the held record through matchQueue', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/waiter', waitsOn: ['feature/prereq'], waitHeld: 'unreachable' })],
      agents: [],
    });
    expect(match.held).toEqual([
      { branch: 'feature/waiter', hold: 'waits', waitsOn: ['feature/prereq'], waitHeld: 'unreachable', assignedTo: '' },
    ]);
  });

  it('does not re-offer a claimed branch, even though it is not yet settled', () => {
    const queued = planQueue(plan([['feature/one']]), new Set(['feature/one']), new Set<string>(), true);
    expect(queued.map((q) => q.branch)).not.toContain('feature/one');
  });

  describe('the `waits:` answer table', () => {
    it('clears the hold once the merged set names the prerequisite', () => {
      const queued = planQueue(
        plan([['feature/one']], {
          slices: [{ branches: [{ branch: 'feature/one', deferred: false, waitsOn: ['feature/prereq'] }] }],
        } as unknown as Partial<PlanRecord>),
        new Set<string>(),
        new Set(['feature/prereq']),
        true,
      );
      expect(queued[0]?.waitHeld).toBe('');
    });

    it('holds as `unreachable` on a partial listing that does not name the prerequisite', () => {
      // THE PARTIAL-LISTING ROW. A listing with rows and `whole: false` that
      // does not name the prerequisite must not read as `unmerged` — that is
      // the same hold for the wrong reason.
      const queued = planQueue(
        plan([['feature/one']], {
          slices: [{ branches: [{ branch: 'feature/one', deferred: false, waitsOn: ['feature/prereq'] }] }],
        } as unknown as Partial<PlanRecord>),
        new Set<string>(),
        new Set(['some/other/branch']),
        false,
      );
      expect(queued[0]?.waitHeld).toBe('unreachable');
    });

    it('holds as `unmerged` on a whole listing that does not name the prerequisite', () => {
      const queued = planQueue(
        plan([['feature/one']], {
          slices: [{ branches: [{ branch: 'feature/one', deferred: false, waitsOn: ['feature/prereq'] }] }],
        } as unknown as Partial<PlanRecord>),
        new Set<string>(),
        new Set<string>(),
        true,
      );
      expect(queued[0]?.waitHeld).toBe('unmerged');
    });

    it('clears only when every prerequisite is in the merged set', () => {
      // ONE MERGED AND ONE UNMERGED PREREQUISITE HOLDS AS `waits`, and the held
      // entry's `waitsOn` names only the one still unmerged — not the one that
      // already cleared.
      const queued = planQueue(
        plan([['feature/one']], {
          slices: [
            {
              branches: [
                {
                  branch: 'feature/one',
                  deferred: false,
                  waitsOn: ['feature/prereq-a', 'feature/prereq-b'],
                },
              ],
            },
          ],
        } as unknown as Partial<PlanRecord>),
        new Set<string>(),
        new Set(['feature/prereq-a']),
        true,
      );
      expect(queued[0]?.waitHeld).toBe('unmerged');
      expect(queued[0]?.waitsOn).toEqual(['feature/prereq-b']);
    });

    it('clears a branch once every one of its prerequisites merges', () => {
      const queued = planQueue(
        plan([['feature/one']], {
          slices: [
            {
              branches: [
                {
                  branch: 'feature/one',
                  deferred: false,
                  waitsOn: ['feature/prereq-a', 'feature/prereq-b'],
                },
              ],
            },
          ],
        } as unknown as Partial<PlanRecord>),
        new Set<string>(),
        new Set(['feature/prereq-a', 'feature/prereq-b']),
        true,
      );
      expect(queued[0]?.waitHeld).toBe('');
      expect(queued[0]?.waitsOn).toEqual([]);
    });
  });
});

describe('whyNotReady — a finished slice leaves the queue', () => {
  /**
   * **THE DEFECT THIS ASSERTS COST NOTHING ONLY BECAUSE `--once` WRITES
   * NOTHING.** Measured 2026-09-05, on the first supervisor tick that ever
   * matched agents to slices: three hand-overs were decided and two were
   * branches whose PRs had merged an hour earlier. The queue read *claimed*
   * off the remote ref, and merging deletes the ref — so the one event that
   * finishes a slice returned it to the queue looking untouched. A performing
   * tick would have put two agents on work already on `main`, each opening a
   * duplicate PR.
   */

  it('holds a slice the host says merged, and names the merge rather than the queue', () => {
    expect(whyNotReady(slice({ landed: 'landed' }))).toBe('already-merged');
  });

  it('offers a slice with no PR — the reading that stays is the ref', () => {
    // The correct offer of the three measured: a branch nobody had started,
    // with no PR at all. Adding the landing question must not cost it.
    expect(whyNotReady(slice({ landed: 'not-landed' }))).toBeNull();
    expect(isHandOverReady(slice({ landed: 'not-landed' }))).toBe(true);
  });

  it('holds a slice whose host could not be asked, and says which reading failed', () => {
    // SILENCE WITHHOLDS WORK HERE, WHICH INVERTS THE REAPER'S DIRECTION. There
    // an unreachable host answers *not merged* and keeps a checkout that was
    // about to be deleted; here the same word means *hand this over*, so a
    // quiet host would return every finished branch to the queue at once.
    expect(whyNotReady(slice({ landed: 'unknown' }))).toBe('merge-unknown');
  });

  it('blames the merge before the brief, so nobody is sent to write one for finished work', () => {
    // A merged branch keeps its brief and its plan, so it answers `claimable`
    // and `briefPresent` exactly as unstarted work does. Asked in either other
    // order the hold would read `no-brief` and send a reader to do nothing.
    expect(whyNotReady(slice({ landed: 'landed', briefPresent: false }))).toBe('already-merged');
    expect(whyNotReady(slice({ landed: 'landed', claimable: false }))).toBe('already-merged');
  });

  it('leaves `isHandOverReady` alone — the gate rule was told the wrong thing, not wrong', () => {
    // `rules/queue.ts` reads `claimable && briefPresent` and still does. The
    // landing is asked by `whyNotReady`, which is what `matchQueue` consults.
    expect(isHandOverReady(slice({ landed: 'landed' }))).toBe(true);
    expect(isHandOverReady(slice({ landed: 'unknown' }))).toBe(true);
  });

  it('keeps a merged slice out of the hand-over, and leaves the agent idle', () => {
    // THE PROPERTY THE DEFECT BROKE, asserted where it is decided. A free agent
    // and a finished slice must produce no assignment at all.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/merged', landed: 'landed' })],
      agents: [agent('a')],
    });
    expect(match.assignments).toEqual([]);
    expect(match.held).toEqual([{ branch: 'feature/merged', hold: 'already-merged', waitsOn: [], waitHeld: '', assignedTo: '' }]);
    expect(match.idle).toEqual(['a']);
  });

  it('does not ask for an agent to take a merged slice', () => {
    // `scaleUp` COUNTS `no-free-agent` AND NOTHING ELSE, and this is what says
    // the new holds join the right side of that line: a finished branch is not
    // work waiting for capacity, so it must not pull a worker into existence.
    const decision = assign(
      {
        slices: [
          slice({ branch: 'feature/merged', landed: 'landed' }),
          slice({ branch: 'feature/quiet-host', landed: 'unknown' }),
        ],
        agents: [],
      },
      {
        fleet: {
          size: 3,
          headroom: 'clear',
          spawnCostMs: 1,
          desks: ['/desks/new-1', '/desks/new-2', '/desks/new-3'],
        },
      },
    );
    expect(decision.detail.scaling?.start).toBe(0);
    expect(decision.writes.some((write) => write.kind === 'worker-start')).toBe(false);
  });

  it('hands over the unmerged branch of a slice whose sibling merged', () => {
    // `claimable` IS A PROPERTY OF THE SLICE, applied to every branch in it. A
    // slice with one merged branch and one open branch is eligible, so the
    // merged branch used to inherit `claimable: true` — which is why the
    // reading has to be per branch rather than per slice.
    const match = matchQueue({
      slices: [
        slice({ branch: 'feature/merged', landed: 'landed' }),
        slice({ branch: 'feature/open', landed: 'not-landed' }),
      ],
      agents: [agent('a')],
    });
    expect(match.assignments.map((a) => a.branch)).toEqual(['feature/open']);
    expect(match.held).toEqual([{ branch: 'feature/merged', hold: 'already-merged', waitsOn: [], waitHeld: '', assignedTo: '' }]);
  });
});

describe('matchQueue — one slice to one agent', () => {
  it('hands each queued slice to a different free agent', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
      agents: [agent('s1'), agent('s2')],
    });

    expect(match.assignments.map((a) => [a.branch, a.session])).toEqual([
      ['feature/a', 's1'],
      ['feature/b', 's2'],
    ]);
  });

  it('never hands one agent two slices', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
      agents: [agent('s1')],
    });

    const sessions = match.assignments.map((a) => a.session);
    expect(new Set(sessions).size).toBe(sessions.length);
    expect(match.assignments).toHaveLength(1);
    expect(match.held).toEqual([{ branch: 'feature/b', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' }]);
  });

  it('never hands one slice to two agents', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' })],
      agents: [agent('s1'), agent('s2')],
    });

    const branches = match.assignments.map((a) => a.branch);
    expect(new Set(branches).size).toBe(branches.length);
    expect(match.assignments).toHaveLength(1);
    expect(match.idle).toEqual(['s2']);
  });

  it('holds every slice and refuses nothing when no agent is free', () => {
    // `0 free` is a COUNT and a report. Refusing the run here is the capacity
    // coupling `DESIGN-machine.md` §10 rejected twice; the queue absorbs it.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' })],
      agents: [agent('s1', { branch: 'feature/busy' })],
    });

    expect(match.assignments).toEqual([]);
    expect(match.held).toEqual([{ branch: 'feature/a', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' }]);
    expect(match.idle).toEqual([]);
  });

  it('skips a slice with no brief and gives its agent to the next one', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a', briefPresent: false }), slice({ branch: 'feature/b' })],
      agents: [agent('s1')],
    });

    expect(match.assignments).toEqual([
      { session: 's1', worktree: '/desks/s1', branch: 'feature/b', slug: 'a-plan', base: '' },
    ]);
    expect(match.held).toEqual([{ branch: 'feature/a', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' }]);
  });

  it('carries the ref a no-brief hold read the brief at', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a', briefPresent: false, briefAt: 'origin/main:.plot/briefs/a.md' })],
      agents: [agent('s1')],
    });

    expect(match.held).toEqual([
      { branch: 'feature/a', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '', briefAt: 'origin/main:.plot/briefs/a.md' },
    ]);
  });

  it('takes agents in registry order and slices in plan order', () => {
    // The pass is a function of its readings and ranks nothing: two daemons
    // reading one estate reach one answer, and which work matters is the
    // plan author's judgement rather than this rule's.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
      agents: [agent('s2'), agent('s1')],
    });

    expect(match.assignments.map((a) => a.session)).toEqual(['s2', 's1']);
  });

  it('counts an agent whose slice has landed as free', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' })],
      agents: [agent('s1', { branch: 'feature/done', sliceHasMerged: true })],
    });

    expect(match.assignments.map((a) => a.session)).toEqual(['s1']);
  });

  it('passes over an agent blocked on a person', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/a' })],
      agents: [agent('s1', { state: 'waiting' }), agent('s2')],
    });

    expect(match.assignments.map((a) => a.session)).toEqual(['s2']);
  });

  it('decides nothing over an empty queue', () => {
    expect(matchQueue({ slices: [], agents: [agent('s1')] })).toEqual({
      assignments: [],
      held: [],
      idle: ['s1'],
    });
  });
});

describe('assign — the hand-over workflow', () => {
  it('names one manifest write per assignment and refuses nothing', () => {
    const decision = assign({
      slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
      agents: [agent('s1'), agent('s2')],
    });

    expect(decision.outcome).toBe('decided');
    expect(decision.workflow).toBe('assign');
    expect(decision.writes).toEqual([
      { kind: 'agent-assign', session: 's1', worktree: '/desks/s1', branch: 'feature/a', slug: 'a-plan', base: '' },
      { kind: 'agent-assign', session: 's2', worktree: '/desks/s2', branch: 'feature/b', slug: 'a-plan', base: '' },
    ]);
  });

  it('decides with no writes when nothing is free, rather than refusing', () => {
    const decision = assign({
      slices: [slice()],
      agents: [agent('s1', { branch: 'feature/busy' })],
    });

    expect(decision.outcome).toBe('decided');
    expect(decision.writes).toEqual([]);
    expect(decision.detail.held).toEqual([{ branch: 'feature/x', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' }]);
  });

  it('bounds a pass, and reports what the bound held rather than dropping it', () => {
    const decision = assign(
      {
        slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
        agents: [agent('s1'), agent('s2')],
      },
      { max: 1 },
    );

    expect(decision.writes).toHaveLength(1);
    expect(decision.detail.assignments.map((a) => a.branch)).toEqual(['feature/a']);
    expect(decision.detail.held).toEqual([{ branch: 'feature/b', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' }]);
    expect(decision.detail.idle).toEqual(['s2']);
  });

  it('performs nothing — the decision holds every write and makes none', () => {
    const decision = assign({ slices: [slice()], agents: [agent('s1')] });
    expect(decision.writes.every((write) => write.kind === 'agent-assign')).toBe(true);
  });

  it('scales nothing and reports `null` when no fleet cap was given', () => {
    // INERT FOR EVERY EXISTING CALLER. `null` is *nobody asked*, which is what
    // separates a daemon with no cap from one over a quiet estate.
    const decision = assign({ slices: [slice()], agents: [agent('s1')] });
    expect(decision.detail.scaling).toBeNull();
    expect(decision.writes.some((write) => write.kind === 'worker-start')).toBe(false);
  });
});

describe('assign — the tick starts agents when queued > running', () => {
  const cap = (over: Partial<FleetCap> = {}): FleetCap => ({
    size: 3,
    headroom: 'clear',
    spawnCostMs: 1,
    desks: ['/desks/new-1', '/desks/new-2', '/desks/new-3'],
    ...over,
  });

  it('starts agents for slices nothing could take, up to the cap', () => {
    const decision = assign(
      {
        slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })],
        agents: [],
      },
      { fleet: cap() },
    );

    expect(decision.detail.held).toEqual([
      { branch: 'feature/a', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' },
      { branch: 'feature/b', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
    expect(decision.writes).toEqual([
      { kind: 'worker-start', branch: '', worktree: '/desks/new-1' },
      { kind: 'worker-start', branch: '', worktree: '/desks/new-2' },
      { kind: 'worker-start', branch: '', worktree: '/desks/new-3' },
    ]);
  });

  it('starts agents with NO branch — the hand-over is what fills it', () => {
    const decision = assign({ slices: [slice()], agents: [] }, { fleet: cap() });
    const starts = decision.writes.filter((write) => write.kind === 'worker-start');
    expect(starts.length).toBeGreaterThan(0);
    expect(starts.every((write) => write.kind === 'worker-start' && write.branch === '')).toBe(true);
  });

  it('starts nothing over an empty queue — an idle fleet costs with nothing on the other side', () => {
    const decision = assign({ slices: [], agents: [] }, { fleet: cap() });
    expect(decision.detail.scaling?.start).toBe(0);
    expect(decision.writes).toEqual([]);
  });

  it('starts nothing for a slice held by its brief or its plan, not by a shortage', () => {
    // A worker put in front of a gate is not a worker put in front of work.
    const decision = assign(
      { slices: [slice({ briefPresent: false }), slice({ claimable: false })], agents: [] },
      { fleet: cap() },
    );
    expect(decision.detail.scaling?.start).toBe(0);
  });

  it('starts no agent for a refused slice — the hold already took it out of the queue', () => {
    // THE PLAN'S SECOND OPEN QUESTION, PROVEN RATHER THAN ASSUMED: the slice
    // must leave the queue on its own, with no second change to the start rule.
    // `scaleUp` counts `no-free-agent` and nothing else, so a slice held
    // `refused` must not be read as work waiting for capacity.
    const decision = assign({ slices: [slice({ refused: true })], agents: [] }, { fleet: cap() });
    expect(decision.detail.scaling?.start).toBe(0);
    expect(decision.detail.held).toEqual([{ branch: 'feature/x', hold: 'refused', waitsOn: [], waitHeld: '', assignedTo: '' }]);
  });

  it('asks for the CAP and never for the queue — 456 slices do not start 456 agents', () => {
    const many = Array.from({ length: 20 }, (_, i) => slice({ branch: `feature/${i}` }));
    const decision = assign({ slices: many, agents: [] }, { fleet: cap({ size: 3 }) });
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(3);
  });

  it('counts a FREE agent as running — it holds a slot and is about to be handed work', () => {
    // Counting only the busy ones would start a second agent beside every idle
    // one, every tick.
    const decision = assign(
      { slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })], agents: [agent('s1')] },
      { fleet: cap({ size: 3 }) },
    );
    // One free agent takes `feature/a`; `feature/b` waits, and the fleet grows
    // by two rather than by three.
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(2);
  });

  it('does not count a dead agent as running — its worker is gone, not carrying a slot', () => {
    // #1743: a desk that ended its free wait leaves a stale manifest entry.
    // `isAgentFree` already reads `state: 'none'` as not free; `scaleUp` must
    // make the same exclusion, or a dead entry still occupies a "running" slot
    // and suppresses the start `no-free-agent` should trigger.
    const decision = assign(
      { slices: [slice({ branch: 'feature/a' })], agents: [agent('s1', { state: 'none' })] },
      { fleet: cap({ size: 3 }) },
    );
    expect(decision.detail.held).toEqual([
      { branch: 'feature/a', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
    // The dead agent does not even cost a slot: zero alive, so the pass grows
    // towards the full cap of 3 rather than stopping short at 2.
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(3);
  });

  it('starts nothing for a slice held by its brief, its plan, or a wait — only a shortage starts', () => {
    const decision = assign(
      {
        slices: [
          slice({ branch: 'feature/a', briefPresent: false }),
          slice({ branch: 'feature/b', claimable: false }),
          slice({ branch: 'feature/c', waitsOn: ['feature/z'], waitHeld: 'unmerged' }),
        ],
        agents: [],
      },
      { fleet: cap() },
    );
    expect(decision.detail.scaling?.start).toBe(0);
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(0);
  });

  it('grows towards the cap and never past it', () => {
    const decision = assign(
      { slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })], agents: [] },
      { fleet: cap({ size: 1 }) },
    );
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(1);
  });

  it('lets a starved machine give fewer, and says which reading did it', () => {
    const decision = assign(
      { slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })], agents: [] },
      { fleet: cap({ headroom: 'starved', spawnCostMs: 300 }) },
    );
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(1);
    expect(decision.detail.scaling?.shortfall).toContain('starved');
  });

  it('bounds itself by the desks offered, and says so rather than blaming the machine', () => {
    const decision = assign(
      { slices: [slice({ branch: 'feature/a' }), slice({ branch: 'feature/b' })], agents: [] },
      { fleet: cap({ size: 3, desks: ['/desks/only-one'] }) },
    );
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(1);
    expect(decision.detail.scaling?.shortfall).toContain('only 1 desk was offered');
  });

  it('counts more than one desk in the plural, because an operator reads it', () => {
    const decision = assign(
      {
        slices: [
          slice({ branch: 'feature/a' }),
          slice({ branch: 'feature/b' }),
          slice({ branch: 'feature/c' }),
        ],
        agents: [],
      },
      { fleet: cap({ size: 3, desks: ['/desks/one', '/desks/two'] }) },
    );
    expect(decision.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(2);
    expect(decision.detail.scaling?.shortfall).toContain('only 2 desks were offered');
  });

  it('is a function of its readings — the same pass twice reaches the same decision', () => {
    // THE STATELESSNESS THE TICK RESTS ON: a daemon SIGKILLed between deciding
    // and starting repeats the reading rather than resuming a target.
    const readings = { slices: [slice()], agents: [] };
    const input = { fleet: cap() };
    expect(assign(readings, input)).toEqual(assign(readings, input));
  });
});

describe('a refusal is counted so a zero can be read', () => {
  /**
   * THE POINT OF COUNTING EVERY HOLD IS THE ZERO. A tick reporting `handed=0`
   * cannot say whether nothing was ready or something is wrong, and that
   * ambiguity cost an afternoon on 2026-09-06: five holds were eliminated by
   * hand, the cause was never found, and every slice that day was assigned
   * manually. A key per hold makes `no-brief=0` a measurement.
   */
  it('gives every hold a key, including the ones that did not fire', () => {
    const counts = holdCounts([{ branch: 'feature/a', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' }]);
    expect(Object.keys(counts).sort()).toEqual([...QUEUE_HOLDS].sort());
    expect(counts['no-brief']).toBe(1);
    expect(counts['not-claimable']).toBe(0);
  });

  it('counts an empty pass as zeros rather than as an empty object', () => {
    const counts = holdCounts([]);
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
    expect(Object.keys(counts)).toHaveLength(QUEUE_HOLDS.length);
  });

  it('sums the holds it was given, and the total is the slices held', () => {
    const held: HeldSlice[] = [
      { branch: 'feature/a', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' },
      { branch: 'feature/b', hold: 'no-brief', waitsOn: [], waitHeld: '', assignedTo: '' },
      { branch: 'feature/c', hold: 'already-merged', waitsOn: [], waitHeld: '', assignedTo: '' },
    ];
    const counts = holdCounts(held);
    expect(counts['no-brief']).toBe(2);
    expect(counts['already-merged']).toBe(1);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(held.length);
  });

  it('holds a reused name as branch-name-reused before merge-unknown, and a landed one stays already-merged', () => {
    expect(whyNotReady(slice({ landed: 'unknown', nameReused: true }))).toBe('branch-name-reused');
    expect(whyNotReady(slice({ nameReused: true }), true)).toBe('branch-name-reused');
    expect(whyNotReady(slice({ landed: 'landed', nameReused: true }))).toBe('already-merged');
  });

  it('names every hold `whyNotReady` can answer, so no reason goes uncounted', () => {
    // THE LIST AND THE RULE MUST NOT DRIFT. A hold `whyNotReady` returns and
    // `QUEUE_HOLDS` omits would be counted nowhere and reported as nothing —
    // exactly the silence this plan exists to remove.
    const answered = [
      whyNotReady(slice({ landed: 'landed' })),
      whyNotReady(slice({ landed: 'unknown' })),
      whyNotReady(slice({ landed: 'unknown', nameReused: true })),
      whyNotReady(slice(), true),
      whyNotReady(slice({ assignedTo: 'agent-a' })),
      whyNotReady(slice({ waitsOn: ['feature/prereq'], waitHeld: 'unmerged' })),
      whyNotReady(slice({ baseUnreadable: true })),
      whyNotReady(slice({ briefPresent: false })),
      whyNotReady(slice({ unnamed: true })),
      whyNotReady(slice({ refused: true })),
      whyNotReady(slice({ claimable: false })),
      whyNotReady(slice({ claimable: false, priorUnknown: true })),
    ].filter((hold): hold is QueueHold => hold !== null);

    for (const hold of answered) expect(QUEUE_HOLDS).toContain(hold);
    // `no-free-agent` is `matchQueue`'s and not `whyNotReady`'s, so it is
    // asserted separately rather than folded into the loop above.
    expect(QUEUE_HOLDS).toContain('no-free-agent');
    // AND THE LIST HOLDS NOTHING THE RULE CANNOT REACH, which the loop above
    // cannot say: a hold added to `QUEUE_HOLDS` and never returned would print
    // a key that is always zero, reporting a refusal that cannot happen.
    expect([...answered, 'no-free-agent'].sort()).toEqual([...QUEUE_HOLDS].sort());
  });
});

/**
 * A SLICE HELD BEHIND A LANDING NOBODY COULD ASK ABOUT.
 *
 * Measured 2026-09-30 on a Bitbucket estate under HTTP 429: the supervisor held
 * 36 slices `not-claimable`, among them slices whose earlier waves had merged
 * days before (#1094). `not-claimable` is the word for *the plan's ordering
 * blocks this*, so a reader went to the plan and found nothing wrong with it.
 *
 * The hold does not change — silence must not promote work — only the word.
 */
describe('behindUnknownLanding — which slices wait on an unanswered landing', () => {
  const ordered = (over: Partial<PlanOrderedSlice> = {}): PlanOrderedSlice => ({
    branch: 'feature/x',
    slice: 0,
    claimable: false,
    landed: 'not-landed',
    ...over,
  });

  it('marks a later slice held behind an unanswered one', () => {
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/one', slice: 0, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/two', slice: 1 }),
    ]);
    expect(marked).toEqual(['feature/two']);
  });

  it('marks nothing when the earlier slice simply has not landed', () => {
    // THE ASSERTION A RELABELLING WOULD PASS WITHOUT. A change that renamed
    // every `not-claimable` would satisfy the test above and fail this one:
    // slice 1 answered, it answered *not merged*, and slice 2 is waiting its
    // turn rather than waiting on the host.
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/one', slice: 0, claimable: true, landed: 'not-landed' }),
      ordered({ branch: 'feature/two', slice: 1 }),
    ]);
    expect(marked).toEqual([]);
  });

  it('never marks a claimable slice — it keeps its own landing question', () => {
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/one', slice: 0, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/two', slice: 1, claimable: true }),
    ]);
    expect(marked).toEqual([]);
  });

  it('marks every later slice, not only the next one', () => {
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/one', slice: 0, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/two', slice: 1 }),
      ordered({ branch: 'feature/three', slice: 2 }),
    ]);
    expect(marked).toEqual(['feature/two', 'feature/three']);
  });

  it('leaves a sibling branch of the unanswered slice alone', () => {
    // A SLICE NAMING TWO BRANCHES IS TWO ENTRIES AND ONE POSITION IN THE PLAN.
    // The sibling is beside the unanswered branch rather than behind it, which
    // is why the plan's slice index travels instead of the entry's position.
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/a', slice: 0, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/b', slice: 0, claimable: true, landed: 'not-landed' }),
      ordered({ branch: 'feature/two', slice: 1 }),
    ]);
    expect(marked).toEqual(['feature/two']);
  });

  it('marks nothing before the unanswered slice', () => {
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/one', slice: 0 }),
      ordered({ branch: 'feature/two', slice: 1, claimable: true, landed: 'unknown' }),
    ]);
    expect(marked).toEqual([]);
  });

  it('measures from the EARLIEST unanswered slice when several did not answer', () => {
    const marked = behindUnknownLanding([
      ordered({ branch: 'feature/two', slice: 2, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/one', slice: 1, claimable: true, landed: 'unknown' }),
      ordered({ branch: 'feature/three', slice: 3 }),
    ]);
    expect(marked).toEqual(['feature/three']);
  });

  it('marks nothing in an empty queue', () => {
    expect(behindUnknownLanding([])).toEqual([]);
  });
});

describe('whyNotReady — the host is named where the plan was blamed', () => {
  it('names the unanswered predecessor rather than the ordering', () => {
    expect(whyNotReady(slice({ claimable: false, priorUnknown: true }))).toBe('prior-unknown');
  });

  it('still names the ordering when no predecessor went unanswered', () => {
    expect(whyNotReady(slice({ claimable: false, priorUnknown: false }))).toBe('not-claimable');
  });

  it("keeps a slice's own answer ahead of its predecessor's", () => {
    // A CLAIMABLE SLICE IS NEVER `prior-unknown`. Its own landing question was
    // asked, and whatever it answered is the fact that decides.
    expect(whyNotReady(slice({ landed: 'unknown', priorUnknown: true }))).toBe('merge-unknown');
    expect(whyNotReady(slice({ landed: 'landed', priorUnknown: true }))).toBe('already-merged');
    expect(whyNotReady(slice({ briefPresent: false, priorUnknown: true }))).toBe('no-brief');
    expect(whyNotReady(slice({ priorUnknown: true }))).toBeNull();
  });
});

/**
 * A SLICE ITS PLAN NAMES UNDER NO HEADING.
 *
 * Slice 1 stops a plan reaching `Approved` holding one. A plan approved before
 * that refusal existed can still hold one, and the supervisor would hand it to
 * an agent — which meets the same refusal at `openSlicePr`, writes the heading
 * on its own branch, and leaves the board reading `(unnamed)` until that PR
 * merges (#1057).
 *
 * The hold keeps the repair on the default branch, where every reader of the
 * plan can see it. Its word is the approval's.
 */
describe('whyNotReady — a slice with no name is held rather than handed over', () => {
  it('holds a claimable, briefed slice whose plan gave it no heading', () => {
    expect(whyNotReady(slice({ unnamed: true }))).toBe('slice-unnamed');
  });

  it('leaves a named slice exactly as it was', () => {
    expect(whyNotReady(slice({ unnamed: false }))).toBeNull();
  });

  it('names the merge first, so nobody is sent to name a finished slice', () => {
    // A MERGED UNNAMED BRANCH IS FINISHED. The heading is owed on a slice
    // somebody will work, and this one is done — a hold tested before the
    // landing would hide that behind a naming problem.
    expect(whyNotReady(slice({ unnamed: true, landed: 'landed' }))).toBe('already-merged');
  });

  it('names the unanswered host first, because silence is not a naming fault', () => {
    expect(whyNotReady(slice({ unnamed: true, landed: 'unknown' }))).toBe('merge-unknown');
  });

  it('leaves the estate-wide backlog under its own word', () => {
    // THE GATE THAT BOUNDS THE HOLD. `not-claimable` is 165 branches on this
    // estate; naming them `slice-unnamed` would move the whole backlog into a
    // new word and print it on every tick. The hold means *this slice would be
    // handed over if it had a name*.
    expect(whyNotReady(slice({ unnamed: true, claimable: false }))).toBe('not-claimable');
    expect(whyNotReady(slice({ unnamed: true, claimable: false, priorUnknown: true }))).toBe(
      'prior-unknown',
    );
  });

  it('names the missing heading ahead of the missing brief', () => {
    // THE REPAIR FOR `no-brief` IS TO WRITE A BRIEF, and the writer would
    // produce one for a slice that then stays held. The heading is owed first.
    expect(whyNotReady(slice({ unnamed: true, briefPresent: false }))).toBe('slice-unnamed');
  });

  it('hands the slice to nobody, and leaves the free agent idle', () => {
    // THE DONE-WHEN, THROUGH `matchQueue` RATHER THAN THE PREDICATE: the slice
    // stays in the queue and no assignment names it.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/nameless', unnamed: true })],
      agents: [agent('s1')],
    });

    expect(match.assignments).toEqual([]);
    expect(match.held).toEqual([
      { branch: 'feature/nameless', hold: 'slice-unnamed', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
    expect(match.idle).toEqual(['s1']);
  });
});

/**
 * A HAND-OVER IS CHECKED BEFORE IT IS MADE.
 *
 * #1149: a Bitbucket tick of 78 minutes handed a branch to an agent after its
 * PR had merged and its remote ref was gone. `handOverCheck` asks the age and
 * two fresh readings at the moment of the hand-over, so a reading the tick
 * took 78 minutes ago cannot authorise one.
 */
describe('handOverCheck — a hand-over is checked before it is made', () => {
  const reading = (over: Partial<HandOverReading> = {}): HandOverReading => ({
    ageMs: 0,
    refNow: 'absent',
    landedNow: 'not-landed',
    ...over,
  });

  it('answers hand-over for a fresh reading of an absent, unlanded branch', () => {
    expect(handOverCheck(reading())).toBe('hand-over');
  });

  it('answers hand-over exactly at the age bound', () => {
    // CATCHES `>=` FOR `>`: the bound is 300 000 ms, and exactly that age must
    // still hand over.
    expect(handOverCheck(reading({ ageMs: HAND_OVER_MAX_AGE_MS }))).toBe('hand-over');
  });

  it('answers stale one millisecond past the age bound', () => {
    expect(handOverCheck(reading({ ageMs: HAND_OVER_MAX_AGE_MS + 1 }))).toBe('stale');
  });

  it('answers stale even where the fresh readings would otherwise hand over', () => {
    // THE AGE TEST IS FIRST. No fresh answer about one branch makes a
    // 78-minute reading of the other branches current.
    expect(
      handOverCheck(reading({ ageMs: 300_001, landedNow: 'landed', refNow: 'present' })),
    ).toBe('stale');
  });

  it('answers landed ahead of claimed, for a fresh reading', () => {
    // `landedNow: 'landed'` WITH `refNow: 'present'` ANSWERS `landed`, NOT
    // `claimed`: merging deletes the ref, but a reused branch name can still
    // carry a ref after its PR merged, and the landing is what matters.
    expect(handOverCheck(reading({ landedNow: 'landed', refNow: 'present' }))).toBe('landed');
  });

  it('answers unknown ahead of claimed, for an unreadable landing', () => {
    expect(handOverCheck(reading({ landedNow: 'unknown', refNow: 'present' }))).toBe('unknown');
  });

  it('answers unknown for an unreadable ref', () => {
    expect(handOverCheck(reading({ refNow: 'unknown' }))).toBe('unknown');
  });

  it('answers claimed for a present ref with no landing', () => {
    expect(handOverCheck(reading({ refNow: 'present' }))).toBe('claimed');
  });
});

describe('matchQueue — a refused hold carries the refusal beside the branch', () => {
  const refusal = { session: 'sess-1', reason: 'reset refused', at: '2026-10-18T10:00:00.000Z' };

  it('copies the slice\'s refusal onto the held slice', () => {
    const match = matchQueue({ slices: [slice({ refused: true, refusal })], agents: [] });
    expect(match.held).toEqual([
      { branch: 'feature/x', hold: 'refused', waitsOn: [], waitHeld: '', assignedTo: '', refusal },
    ]);
  });

  it('carries no refusal onto another hold, even where the slice has one', () => {
    const match = matchQueue({ slices: [slice({ claimable: false, refusal })], agents: [] });
    expect(match.held).toHaveLength(1);
    expect(match.held[0].refusal).toBeUndefined();
  });
});

/**
 * A SLICE AN AGENT WAS HANDED AND REFUSED.
 *
 * Measured 2026-10-03: an agent handed `bug/the-queue-reads-the-scans-order`
 * wrote `PLOT-BLOCKED.md` and stopped. `rules/queue.ts` had no hold for that, so
 * the next pass read the slice as queued and handed it to another free agent,
 * which met the same refusal — 250 desks from one slice, at 17 to 19 an hour.
 *
 * The hold never ends on a timer: it is a reading the caller takes fresh each
 * pass, and it clears the moment that reading does.
 */
describe('whyNotReady — a refused slice is held rather than handed to another agent', () => {
  it('holds a claimable, briefed slice an agent refused, with agents free', () => {
    // CATCHES A HOLD THAT IS COUNTED AND NOT ENFORCED: the assertion is on
    // `matchQueue`, not only on the predicate, so a hold `whyNotReady` names but
    // `matchQueue` still hands over would be caught here.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/refused', refused: true })],
      agents: [agent('s1')],
    });
    expect(match.assignments).toEqual([]);
    expect(match.held).toEqual([{ branch: 'feature/refused', hold: 'refused', waitsOn: [], waitHeld: '', assignedTo: '' }]);
    expect(match.idle).toEqual(['s1']);
  });

  it('hands the same slice over once the refusal reads false', () => {
    // CATCHES A HOLD THAT FIRES ON EVERY SLICE, refusal or not.
    const match = matchQueue({
      slices: [slice({ branch: 'feature/clear', refused: false })],
      agents: [agent('s1')],
    });
    expect(match.assignments.map((a) => a.branch)).toEqual(['feature/clear']);
    expect(match.held).toEqual([]);
  });

  it('reads not-claimable when the refused slice is also not claimable', () => {
    // CATCHES THE HOLD SWALLOWING THE ESTATE'S BACKLOG. A slice no plan makes
    // startable yet is `not-claimable` as before; naming it `refused` here would
    // move the backlog into a word meant for a slice an agent actually touched.
    expect(whyNotReady(slice({ claimable: false, refused: true }))).toBe('not-claimable');
  });

  it('reads already-merged when the refused slice has landed', () => {
    // A MERGED SLICE IS FINISHED, and a refusal on it is history: somebody
    // landed the work after the refusal, or the branch merged some other way.
    expect(whyNotReady(slice({ landed: 'landed', refused: true }))).toBe('already-merged');
  });

  it('reads waits when the refused slice also waits on an unmerged prerequisite', () => {
    // `waits` IS TESTED BEFORE `refused`: clearing the marker would not release
    // a slice whose prerequisite has not merged, so the hold names the
    // prerequisite.
    expect(whyNotReady(slice({ waitsOn: ['feature/prereq'], waitHeld: 'unmerged', refused: true }))).toBe('waits');
  });

  it('reads refused rather than no-brief when the refused slice has no brief', () => {
    expect(whyNotReady(slice({ briefPresent: false, refused: true }))).toBe('refused');
  });

  it('gives `refused` a key in holdCounts, zero where none fired', () => {
    const counts = holdCounts([]);
    expect(counts['refused']).toBe(0);
    expect(Object.keys(counts)).toContain('refused');
  });
});

/**
 * A LIVE MANIFEST ALREADY NAMES THIS BRANCH.
 *
 * Measured 2026-10-01: the supervisor handed agent `8111e3ec` a second slice
 * while its manifest still named the first — the queue read claim refs and
 * never manifests, so nothing closed the gap between a hand-over being decided
 * and the agent's own claim push landing.
 */
describe('whyNotReady — a slice a live manifest already names is held, not re-handed', () => {
  it('holds a claimable, briefed slice a live manifest names, with agents free', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/assigned', assignedTo: 'agent-a' })],
      agents: [agent('s1')],
    });
    expect(match.assignments).toEqual([]);
    expect(match.held).toEqual([
      { branch: 'feature/assigned', hold: 'assigned', waitsOn: [], waitHeld: '', assignedTo: 'agent-a' },
    ]);
    expect(match.idle).toEqual(['s1']);
  });

  it('hands the same slice over once no manifest names it', () => {
    const match = matchQueue({
      slices: [slice({ branch: 'feature/clear', assignedTo: '' })],
      agents: [agent('s1')],
    });
    expect(match.assignments.map((a) => a.branch)).toEqual(['feature/clear']);
    expect(match.held).toEqual([]);
  });

  it('names the merge first, so a finished slice is not reported as somebody else’s', () => {
    expect(whyNotReady(slice({ landed: 'landed', assignedTo: 'agent-a' }))).toBe('already-merged');
  });

  it('names the unanswered host first, because silence is not an assignment', () => {
    expect(whyNotReady(slice({ landed: 'unknown', assignedTo: 'agent-a' }))).toBe('merge-unknown');
  });

  it('outranks `waits`: an assigned slice is held on its assignment even while it also waits', () => {
    expect(
      whyNotReady(slice({ assignedTo: 'agent-a', waitsOn: ['feature/prereq'], waitHeld: 'unmerged' })),
    ).toBe('assigned');
  });

  it('gives `assigned` a key in holdCounts, zero where none fired', () => {
    const counts = holdCounts([]);
    expect(counts['assigned']).toBe(0);
    expect(Object.keys(counts)).toContain('assigned');
  });
});

/**
 * A DEAD AGENT'S MANIFEST IS NOT AN ASSIGNMENT.
 *
 * #1039's negative control: a dead agent pushes nothing, so a filter counting
 * ANY manifest naming a branch would hold its slice forever. This is asserted
 * at the `readQueue` boundary (`packages/board/test/`), because `assignedTo`
 * itself is a plain string here — the `running`/`waiting` filter is the
 * caller's, built in `readQueue` before this field is ever set.
 */

describe('default-branch-red — the pass-level hold', () => {
  it('holds a ready slice when the default branch is red', () => {
    expect(whyNotReady(slice(), true)).toBe('default-branch-red');
    expect(whyNotReady(slice(), false)).toBeNull();
  });

  it('is beaten by a landed slice and beats an assigned one', () => {
    expect(whyNotReady(slice({ landed: 'landed' }), true)).toBe('already-merged');
    expect(whyNotReady(slice({ landed: 'unknown' }), true)).toBe('merge-unknown');
    expect(whyNotReady(slice({ assignedTo: 'abc' }), true)).toBe('default-branch-red');
  });

  it('sits after merge-unknown and before assigned in the list', () => {
    const at = (hold: QueueHold) => QUEUE_HOLDS.indexOf(hold);
    expect(at('merge-unknown')).toBeLessThan(at('default-branch-red'));
    expect(at('default-branch-red')).toBeLessThan(at('assigned'));
  });

  it('matchQueue hands nothing over while red, and everything once it lifts', () => {
    const readings = { slices: [slice()], agents: [agent('a')] };
    const red = matchQueue({ ...readings, defaultBranchRed: true });
    expect(red.assignments).toEqual([]);
    expect(red.held.map((h) => h.hold)).toEqual(['default-branch-red']);
    expect(matchQueue({ ...readings, defaultBranchRed: false }).assignments).toHaveLength(1);
    expect(matchQueue(readings).assignments).toHaveLength(1);
  });

  it('holdCounts reports the key at zero', () => {
    expect(holdCounts([])['default-branch-red']).toBe(0);
  });
});

describe('the base-unreadable hold', () => {
  const plan = 'docs/plans/2026-12-14-p.md';
  const body = ['# P', '', '## Status', '', '- **State:** Approved', '- **Base:** integration/x', ''].join('\n');
  const reading = (remoteBranches: readonly string[]) =>
    readSliceBase(refsFixture({ remoteBranches, files: { [`origin/main:${plan}`]: body } }), {
      record: planRecord({ file: plan }),
      onDefault: true,
      carriers: [],
      defaultBranch: 'main',
    });

  it('holds a slice whose declared base is absent, and lifts on the pass that reads it present', async () => {
    const absent = await reading(['main']);
    const first = slice({ baseUnreadable: absent.kind === 'held' });
    expect(whyNotReady(first)).toBe('base-unreadable');
    const held = matchQueue({ slices: [first], agents: [agent('a')] });
    expect(held.assignments).toEqual([]);
    expect(held.held.map((h) => h.hold)).toEqual(['base-unreadable']);

    // NO RECORD: the next pass derives the slice again, and nothing kept the hold.
    const present = await reading(['main', 'integration/x']);
    const next = slice({ baseUnreadable: present.kind === 'held' });
    expect(whyNotReady(next)).toBeNull();
    expect(matchQueue({ slices: [next], agents: [agent('a')] }).assignments).toHaveLength(1);
  });

  it('is asked only of a claimable slice', () => {
    expect(whyNotReady(slice({ baseUnreadable: true, claimable: false }))).toBe('not-claimable');
  });

  it('is tested after waits and before slice-unnamed', () => {
    expect(whyNotReady(slice({ baseUnreadable: true, waitsOn: ['feature/p'], waitHeld: 'unmerged' }))).toBe('waits');
    expect(whyNotReady(slice({ baseUnreadable: true, unnamed: true }))).toBe('base-unreadable');
    expect(whyNotReady(slice({ baseUnreadable: true, briefPresent: false }))).toBe('base-unreadable');
  });

  it('sits after waits and before slice-unnamed in QUEUE_HOLDS', () => {
    const at = (hold: QueueHold) => QUEUE_HOLDS.indexOf(hold);
    expect(at('waits') + 1).toBe(at('base-unreadable'));
    expect(at('base-unreadable') + 1).toBe(at('slice-unnamed'));
  });

  it('planQueue builds every slice unheld, so no existing caller changes', () => {
    const record = {
      file: 'docs/plans/2026-10-01-a-plan.md',
      phase: 'approved',
      slices: [{ branches: [{ branch: 'feature/one', deferred: false, waitsOn: [] }] }],
    } as unknown as PlanRecord;
    const queued = planQueue(record, new Set<string>(), new Set<string>(), true);
    expect(queued.map((q) => q.baseUnreadable)).toEqual([false]);
  });
});

describe('a slice carries its base from the plan to the hand-over', () => {
  const plan = {
    file: 'docs/plans/2026-11-10-a-sprint-plan.md',
    phase: 'approved',
    slices: [{ name: 'Wave 1', branches: [{ branch: 'feature/a-sprint-plan-one', deferred: false, waitsOn: [] }] }],
  } as unknown as PlanRecord;

  it('queues a default-branch plan with an empty base, as before', () => {
    const queued = planQueue(plan, new Set<string>(), new Set<string>(), true);
    expect(queued.map((q) => q.base)).toEqual(['']);
  });

  it('queues a sprint-only plan with its sprint branch as the base, and keeps it claimable', () => {
    const queued = planQueue(plan, new Set<string>(), new Set<string>(), true, 'sprint/s');
    expect(queued.map((q) => [q.base, q.claimable])).toEqual([['sprint/s', true]]);
  });

  it('hands the base to the agent-assign write', () => {
    const decision = assign({ slices: [slice({ base: 'sprint/s' }), slice({ branch: 'feature/y' })], agents: [agent('a'), agent('b')] });
    const writes = decision.writes.filter((write) => write.kind === 'agent-assign');
    expect(writes.map((write) => (write.kind === 'agent-assign' ? [write.branch, write.base] : []))).toEqual([
      ['feature/x', 'sprint/s'],
      ['feature/y', ''],
    ]);
  });
});

describe('planQueue never queues a slice of another repository (#3805)', () => {
  const claim = (branch: string, line: string) => ({ branch, deferred: false, waitsOn: [], line: `- \`${branch}\` — ${line}` });
  const plan = {
    file: 'docs/plans/2026-11-25-a-plan.md',
    phase: 'approved',
    slices: [
      { name: 'Portal', branches: [claim('feature/portal', 'portal: the adapter → ws/portal#55')] },
      { name: 'Layer', branches: [claim('feature/layer', 'the layer, after ws/portal#55 merged → #12')] },
    ],
  } as unknown as PlanRecord;

  it('leaves an unmerged foreign slice out and holds the wave behind it', () => {
    const queued = planQueue(plan, new Set(), new Set(), true, '', 'ws/layer');
    expect(queued.map((q) => q.branch)).toEqual(['feature/layer']);
    expect(queued[0]?.claimable).toBe(false);
  });

  it('releases the next wave once the merged set names the foreign branch', () => {
    const queued = planQueue(plan, new Set(), new Set(['feature/portal']), true, '', 'ws/layer');
    expect(queued.map((q) => q.branch)).toEqual(['feature/layer']);
    expect(queued[0]?.claimable).toBe(true);
  });

  it('reads no line as foreign where no repository is given', () => {
    const queued = planQueue(plan, new Set(), new Set(), true);
    expect(queued.map((q) => q.branch)).toEqual(['feature/portal', 'feature/layer']);
  });
});
