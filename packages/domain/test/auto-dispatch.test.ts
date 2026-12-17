import { describe, it, expect } from 'vitest';
import { firstBrieflessBranch, skippedClaimedBranches, planAutoDispatch, startableBranches, liveAgentCount, liveAgentBranches, freeAgentCount, pruneInFlight, freeAgentLabels, mergedBranches, planSlug, dispatchCandidates, machineDefers, machineIsClear, skippedPlans, sharedInFlightBlocks, type AutoDispatchPlan, type AutoDispatchAgent, type AutoDispatchControls } from '../src/package-entry.ts';
import { measureMachine, ceilingFor, HEADROOM_THRESHOLDS, type Machine as MachineEntity } from '../src/package-entry.ts';
import { FleetReadingSchema, type FleetReading } from '../src/entities/fleet.ts';
import { dispatchReading, dispatchReadingFor } from '../src/rules/auto-dispatch.ts';
import { dispatchReadingForPulses } from '../src/rules/pulse-branch.ts';
import { sliceHold } from '../src/rules/verdict.ts';
type AgentEntry = AutoDispatchAgent & { checkout?: string; [k: string]: unknown };

// Wave 3 of approval-hands-the-work-to-agents. The planner is the DECISION half
// of auto-dispatch: given the controls, the pulse, and how many workers are
// already live, it names which plans to fan out and with what per-plan --max.
// It spawns nothing — that is `maybeAutoDispatch`, tested through the route/scan
// path — so every assertion here is a pure function of its inputs.
//
// The load-bearing property is the CROSS-PULSE cap: the sum of every plan's
// `max` never exceeds `parallelAgents − live`, so repeated pulses cannot reach
// 2N the way `--max N` per pulse would.

/**
 * One wave, in the FleetReading branch shape.
 *
 * Each branch is [name, state, ref_held?]. When `ref_held` is not given, it
 * defaults to false — but a `wip` state implies a ref (the scan derives `wip`
 * by walking one), so the fallback in `refBlocksClaim` still catches it.
 */
const slice = (
  name: string,
  verdict: 'complete' | 'eligible' | 'blocked',
  branches: Array<[string, 'open' | 'wip' | 'merged' | 'claimed' | 'deferred', boolean?]>,
) => ({
  name,
  verdict,
  branches: branches.map(([branch, state, ref_held]) => ({
    branch,
    state,
    deferred: state === 'deferred',
    claimed: state === 'claimed' ? 'someone' : '',
    ref_held: ref_held ?? false,
  })),
});

/** A parsed pulse of the given plans; each plan is [file, phase, waves]. */
const pulse = (
  plans: Array<[string, string, ReturnType<typeof slice>[]]>,
): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc1234',
    plans: plans.map(([file, phase, slices]) => ({ file, phase, slices })),
    summary: {
      plans: plans.length, waves: 0, branches: 0, claimed: 0,
      eligible: 0, blocked: 0, deferred: 0,
    },
  });

const controls = (
  autoDispatch: boolean,
  parallelAgents: number,
  machineOverride = false,
): AutoDispatchControls => ({
  autoDispatch,
  parallelAgents,
  machineOverride,
});

/** A registry entry in a given state — only `state`/`branch` matter here. */
const agent = (branch: string, state: AgentEntry['state']): AgentEntry => ({
  session: `s-${branch}`,
  identity: 'manifest',
  branch,
  worktree: `/wt/${branch}`,
  command: '',
  startedAt: '2026-08-23T00:00:00Z',
  pid: '123',
  previousPid: '',
  relaunches: 0,
  state,
});

/**
 * A desk no manifest names, the shape `synthesizeEntry` produces: `branch`
 * is `''` and `checkout` carries the desk's own branch — a fact about the
 * desk, not an assignment from the registry. See `registry.ts:synthesizeEntry`.
 */
const undeclaredAgent = (checkout: string, state: AgentEntry['state']): AgentEntry => ({
  session: '',
  identity: 'synthesized',
  branch: '',
  checkout,
  worktree: `/wt/${checkout}`,
  command: '',
  startedAt: '',
  pid: '',
  previousPid: '',
  relaunches: 0,
  state,
});

const total = (plans: AutoDispatchPlan[]) => plans.reduce((n, p) => n + p.max, 0);

describe('planSlug — the plan file basename, date-stripped', () => {
  it('strips the date prefix and .md, matching the dispatch route', () => {
    expect(planSlug('2026-08-22-approval-hands-the-work-to-agents.md')).toBe(
      'approval-hands-the-work-to-agents',
    );
  });
});

describe('liveAgentCount — a slot is occupied by running OR waiting', () => {
  it('counts running and waiting, never finished/stalled/unknown', () => {
    const agents = [
      agent('feature/a', 'running'),
      agent('feature/b', 'waiting'),
      agent('feature/c', 'finished'),
      agent('feature/d', 'stalled'),
      agent('feature/e', 'unknown'),
    ];
    // running + waiting = 2. A waiting worker paused on a question still holds
    // its slot; a finished/stalled/unknown one does not.
    expect(liveAgentCount(agents)).toBe(2);
  });

  it('counts a live agent even when its branch has already merged', () => {
    // THE FIX. On 2026-08-25 eleven workers whose branches had merged sat at
    // zero CPU for up to ten hours (bug/a-landed-branch-still-holds-a-slot).
    // None counted against the cap, letting the fleet grow to 13 against a cap
    // of 3. A live agent holds a machine (CPU, memory, worktree) regardless of
    // whether its branch has merged — the slot is occupied until the agent
    // exits, not until its work lands.
    //
    // The earlier "liveness takes two facts" rule got it backwards: it hid
    // landed agents from the cap while they held their machines.
    const agents = [agent('feature/a', 'running'), agent('feature/done', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/done', 'merged']]),
    ]]]);
    // Both count, even though feature/done has merged — it still holds a slot.
    expect(liveAgentCount(agents, p)).toBe(2);
  });

  it('counts a live agent the pulse does not mention', () => {
    // The pulse no longer affects the count at all — every live agent counts,
    // regardless of what the pulse says about its branch (or says nothing).
    // This test remains to verify the pulse argument is harmless.
    const agents = [agent('feature/unseen', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/other', 'open']])]]]);
    expect(liveAgentCount(agents, p)).toBe(1);
  });

  it('is unchanged without a pulse', () => {
    // The pulse is optional, so every existing caller keeps its answer.
    const agents = [agent('feature/a', 'running'), agent('feature/b', 'waiting')];
    expect(liveAgentCount(agents)).toBe(2);
  });
});

describe('liveAgentBranches — names exactly what liveAgentCount counted', () => {
  it('lists branches for all live agents including those with merged branches', () => {
    // Plan requirement #10: liveAgentBranches names exactly the agents
    // liveAgentCount counted. The two must not diverge — the refusal message
    // explains the number.
    const agents = [
      agent('feature/a', 'running'),
      agent('feature/done', 'running'),  // branch merged but still live
      agent('feature/c', 'waiting'),
      agent('feature/d', 'finished'),    // not live — not counted
    ];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/done', 'merged']]),
    ]]]);
    // Count should be 3 (running + running + waiting)
    expect(liveAgentCount(agents, p)).toBe(3);
    // Branches should list all three, including the merged one
    const branches = liveAgentBranches(agents, p);
    expect(branches).toHaveLength(3);
    expect(branches).toContain('feature/a');
    expect(branches).toContain('feature/done');
    expect(branches).toContain('feature/c');
    expect(branches).not.toContain('feature/d');
  });

  it('stays consistent with liveAgentCount regardless of pulse content', () => {
    // The consistency requirement is load-bearing: a refusal that says
    // "3 slots held by [feature/a]" is the bug a-count-answers-to-its-section
    // already fixed elsewhere.
    const agents = [
      agent('feature/a', 'running'),
      agent('feature/b', 'running'),
    ];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'complete', [['feature/a', 'merged'], ['feature/b', 'merged']]),
    ]]]);
    // Both merged, but both live — both count
    expect(liveAgentCount(agents, p)).toBe(2);
    expect(liveAgentBranches(agents, p)).toEqual(['feature/a', 'feature/b']);
  });
});

describe('planAutoDispatch — the switch gate', () => {
  it('dispatches nothing while the switch is off, however eligible the wave', () => {
    const p = planAutoDispatch({
      controls: controls(false, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('dispatches an eligible wave of an approved plan while the switch is on', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // max is capped at the plan's ONE startable branch, not the raw budget of 5:
    // there is no sense asking the script to start more than the plan offers.
    expect(p).toEqual([{ slug: 'p', max: 1 }]);
  });
});

describe('planAutoDispatch — only approved plans, only eligible waves', () => {
  it('skips a DRAFT plan whose wave would otherwise be eligible', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-d.md', 'draft', [slice('W', 'eligible', [['feature/a', 'open']])]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('skips a BLOCKED wave of an approved plan', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-b.md', 'approved', [slice('W', 'blocked', [['feature/a', 'open']])]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('skips a COMPLETE wave — its work is merged, nothing to start', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-c.md', 'approved', [slice('W', 'complete', [['feature/a', 'merged']])]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('skips an eligible wave whose only branches are already claimed or merged', () => {
    // The claim ref is what makes a claimed branch safe; there is nothing left
    // to ask the script to start, so it is not named at all.
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-e.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'claimed'], ['feature/b', 'merged']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });
});

describe('planAutoDispatch — the cross-pulse cap', () => {
  it('caps the TOTAL dispatched at parallelAgents − live, not per plan', () => {
    // Two approved plans, each with two eligible open branches: four startable
    // branches. Cap 3, none live yet → total budget 3, split across the plans.
    const p = planAutoDispatch({
      controls: controls(true, 3),
      pulse: pulse([
        ['2026-08-22-one.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']])]],
        ['2026-08-22-two.md', 'approved', [slice('W', 'eligible', [['feature/c', 'open'], ['feature/d', 'open']])]],
      ]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(p)).toBe(3);
  });

  it('subtracts LIVE workers from the budget — the property --max alone cannot promise', () => {
    // Cap 3, two already live → only one more may start THIS pulse, even though
    // three branches are eligible. This is the assertion that fails for an
    // implementation passing `--max 3` every pulse (which reaches 2N, 3N…).
    const p = planAutoDispatch({
      controls: controls(true, 3),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open'], ['feature/c', 'open']]),
      ]]]),
      liveCount: 2,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(p)).toBe(1);
  });

  it('subtracts IN-FLIGHT dispatches too — the detached-manifest race', () => {
    // A branch dispatched last pulse may show no manifest and no claim ref yet,
    // because plot-dispatch.sh is detached. Counting only the registry would
    // dispatch it again. inFlight holds it until the pulse confirms it.
    const p = planAutoDispatch({
      controls: controls(true, 3),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open'], ['feature/c', 'open']]),
      ]]]),
      liveCount: 1,
      inFlight: new Set(['feature/z', 'feature/y']),
      missingBriefs: new Set(),
    });
    // 3 − (1 live + 2 in-flight) = 0.
    expect(total(p)).toBe(0);
  });

  it('withholds all dispatch when the budget is zero or negative', () => {
    const p = planAutoDispatch({
      controls: controls(true, 2),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open']]),
      ]]]),
      liveCount: 5, // over cap — lowering the number mid-flight
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('does not double-count an in-flight branch that is also the eligible one', () => {
    // feature/a is eligible AND in-flight (dispatched last pulse, claim not yet
    // visible). It must not be dispatched again, and must not be offered as a
    // startable branch this pulse.
    const p = planAutoDispatch({
      controls: controls(true, 3),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(['feature/a']),
      missingBriefs: new Set(),
    });
    // Budget = 3 − 1 in-flight = 2, but only feature/b is startable → max 1.
    expect(p).toEqual([{ slug: 'p', max: 1 }]);
  });
});

describe('planAutoDispatch — a wip branch whose ref exists buys nothing', () => {
  // THE MEASURED DEFECT, 2026-08-25. A `wip` branch carries real unlanded
  // commits, which the scan can only derive by walking `origin/<branch>` — so a
  // pulse `wip` ALWAYS has a ref, and `plot-dispatch.sh`'s claim push is
  // refused (non-fast-forward) against a ref that exists. Budget spent naming
  // that plan buys a dispatch the script discards, every pulse, forever.
  it('spends a budget of 1 on the OPEN branch, skipping the earlier wip one', () => {
    // The measured shape: the `wip` branch belongs to the EARLIER plan in file
    // order (July sorts before August), so a fix that merely reordered plans by
    // recency would pass — this one asserts document order is preserved and the
    // wip plan contributes zero regardless.
    const p = planAutoDispatch({
      controls: controls(true, 1),
      pulse: pulse([
        ['2026-07-25-stale.md', 'approved', [slice('W', 'eligible', [['feature/stale', 'wip']])]],
        ['2026-08-25-fresh.md', 'approved', [slice('W', 'eligible', [['feature/fresh', 'open']])]],
      ]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([{ slug: 'fresh', max: 1 }]);
  });

  it('names no plan whose only startable branch is a wip with a ref', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-07-25-stale.md', 'approved', [
        slice('W', 'eligible', [['feature/stale', 'wip']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });

  it('still dispatches the open branch of a wave that also holds a stale wip', () => {
    // A mixed wave: the open branch is real work a dispatch can claim; the wip
    // one is refused. The budget lands on the open one and the wip is not
    // double-charged against it.
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-25-mixed.md', 'approved', [
        slice('W', 'eligible', [['feature/stale', 'wip'], ['feature/fresh', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([{ slug: 'mixed', max: 1 }]);
  });
});

describe('startableBranches — a wip ref is not offered to start', () => {
  it('offers the open branch and withholds the wip one', () => {
    const p = pulse([['2026-08-25-mixed.md', 'approved', [
      slice('W', 'eligible', [['feature/stale', 'wip'], ['feature/fresh', 'open']]),
    ]]]);
    expect(startableBranches(p, 'mixed', new Set())).toEqual(['feature/fresh']);
  });
});

describe('planAutoDispatch — re-eligibility on a later pulse', () => {
  it('picks up a wave that becomes eligible once its predecessor merges', () => {
    // Pulse 1: wave two is BLOCKED behind wave one's open branch → only wave one.
    const before = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('One', 'eligible', [['feature/a', 'open']]),
        slice('Two', 'blocked', [['feature/b', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // One startable branch (feature/a) → max 1, capped below the budget of 5.
    expect(before).toEqual([{ slug: 'p', max: 1 }]);

    // Pulse 2: wave one merged, wave two now eligible → it dispatches. The
    // feature is worthless if it only fires once.
    const after = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('One', 'complete', [['feature/a', 'merged']]),
        slice('Two', 'eligible', [['feature/b', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(after).toEqual([{ slug: 'p', max: 1 }]);
  });
});

// Wave: a-worker-starts-with-its-brief.md. A branch with no brief is not
// started by auto-dispatch. The worker would spend its first hour re-deriving
// what the brief already says — measured 2026-08-24: eight minutes on one
// wave and unknown on another.

describe('dispatchCandidates — branches auto-dispatch would consider', () => {
  it('returns every dispatchable branch across approved plans', () => {
    const p = pulse([
      ['2026-08-22-one.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']])]],
      ['2026-08-22-two.md', 'approved', [slice('W', 'eligible', [['feature/c', 'open']])]],
    ]);
    expect(dispatchCandidates(p, new Set())).toEqual(['feature/a', 'feature/b', 'feature/c']);
  });

  it('excludes branches already in flight', () => {
    const p = pulse([['2026-08-22-one.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    expect(dispatchCandidates(p, new Set(['feature/a']))).toEqual(['feature/b']);
  });

  it('excludes wip branches whose ref blocks a claim', () => {
    const p = pulse([['2026-08-22-one.md', 'approved', [
      slice('W', 'eligible', [['feature/wip', 'wip'], ['feature/open', 'open']]),
    ]]]);
    expect(dispatchCandidates(p, new Set())).toEqual(['feature/open']);
  });

  it('excludes branches of draft plans', () => {
    const p = pulse([['2026-08-22-draft.md', 'draft', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    expect(dispatchCandidates(p, new Set())).toEqual([]);
  });

  it('excludes branches of blocked waves', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'blocked', [['feature/a', 'open']]),
    ]]]);
    expect(dispatchCandidates(p, new Set())).toEqual([]);
  });
});

describe('planAutoDispatch — missingBriefs excludes branches', () => {
  it('does not dispatch a branch whose brief is missing', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(['feature/a']),
    });
    // Only feature/b is dispatchable; feature/a has no brief.
    expect(p).toEqual([{ slug: 'p', max: 1 }]);
  });

  it('returns nothing when all branches lack briefs', () => {
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(['feature/a', 'feature/b']),
    });
    expect(p).toEqual([]);
  });

  it('does not spend budget on a branch with no brief', () => {
    // Budget 1, two branches, one lacks a brief. The one WITH a brief gets
    // the slot, not the one without.
    const p = planAutoDispatch({
      controls: controls(true, 1),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/nobr', 'open'], ['feature/yesbr', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(['feature/nobr']),
    });
    expect(p).toEqual([{ slug: 'p', max: 1 }]);
    // And the branch chosen is the one with a brief:
    expect(startableBranches(
      pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/nobr', 'open'], ['feature/yesbr', 'open']]),
      ]]]),
      'p',
      new Set(),
      new Set(['feature/nobr']),
    )).toEqual(['feature/yesbr']);
  });
});

describe('startableBranches — missingBriefs filter', () => {
  it('excludes branches with missing briefs from the startable list', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    expect(startableBranches(p, 'p', new Set(), new Set(['feature/a']))).toEqual(['feature/b']);
  });

  it('still works with an empty missingBriefs set', () => {
    // The default behavior — no briefs are missing.
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    expect(startableBranches(p, 'p', new Set())).toEqual(['feature/a', 'feature/b']);
  });
});

// Wave: a-claimed-branch-is-not-startable.md (Spent wave). A branch whose ref
// already exists — `ref_held: true` in the pulse — cannot be claimed by
// `plot-dispatch.sh`, so auto-dispatch skips it entirely.
//
// THE DANGER CASE (plan item 6): where a worktree survives, `plot-dispatch.sh`
// ADOPTS it rather than refusing. This starts a worker on merged work —
// measured twice on 2026-08-27 — so a claimed branch with a live worktree is
// the population the fix MUST reach. That branch reports `open` (no work
// commits) but `ref_held: true` (a claim ref exists).

describe('planAutoDispatch — ref_held skips the claimed branch', () => {
  it('dispatches the UNCLAIMED branch when one claimed and one open share a budget of 1', () => {
    // Plan Done When item 1. The claimed branch belongs to the EARLIER plan in
    // file order (July sorts before August), so a fix that merely reorders
    // plans by recency would pass. This asserts the unclaimed one is chosen.
    const p = planAutoDispatch({
      controls: controls(true, 1),
      pulse: pulse([
        // Earlier plan has a claimed branch: ref_held=true, state=open (no work
        // commits, but a claim ref exists — the measured shape).
        ['2026-07-25-stale.md', 'approved', [
          slice('W', 'eligible', [['feature/stale', 'open', true]]),
        ]],
        // Later plan has an unclaimed branch: ref_held=false (or absent).
        ['2026-08-25-fresh.md', 'approved', [
          slice('W', 'eligible', [['feature/fresh', 'open']]),
        ]],
      ]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // The budget lands on the unclaimed branch, not the claimed one.
    expect(p).toEqual([{ slug: 'fresh', max: 1 }]);
  });

  it('a branch with no ref (ref_held=false, state=open) is still startable', () => {
    // Plan Done When item 2. The ordinary case must not regress: a fix that
    // treats every branch as claimed stops the fleet entirely.
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([{ slug: 'p', max: 1 }]);
  });

  it('a claimed branch WITH state=open is not startable (the danger case)', () => {
    // Plan Done When item 6. This is the exact shape that caused revert risk:
    // state=open means `isStartable` returns true, but ref_held=true means a
    // claim ref exists. Where a worktree survives, `plot-dispatch.sh` ADOPTS
    // rather than refusing, starting a worker on merged work.
    //
    // Measured 2026-08-27: six workers on six already-merged waves, two of
    // which opened PRs ~120 commits behind main.
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-claimed.md', 'approved', [
        // state=open, but ref_held=true: claimed, no work commits.
        slice('W', 'eligible', [['feature/claimed', 'open', true]]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // The claimed branch is NOT dispatched.
    expect(p).toEqual([]);
  });

  it('skips the ref_held branch and still starts the unclaimed one in the same wave', () => {
    // A mixed wave: one branch is claimed (ref_held=true), one is not.
    const p = planAutoDispatch({
      controls: controls(true, 5),
      pulse: pulse([['2026-08-22-mixed.md', 'approved', [
        slice('W', 'eligible', [
          ['feature/claimed', 'open', true],   // claimed
          ['feature/fresh', 'open'],           // not claimed
        ]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p).toEqual([{ slug: 'mixed', max: 1 }]);
  });
});

describe('startableBranches — ref_held filter', () => {
  it('excludes ref_held branches from the startable list', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/claimed', 'open', true],
        ['feature/fresh', 'open'],
      ]),
    ]]]);
    expect(startableBranches(p, 'p', new Set())).toEqual(['feature/fresh']);
  });
});

describe('dispatchCandidates — ref_held filter', () => {
  it('excludes ref_held branches from candidates', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/claimed', 'open', true],
        ['feature/fresh', 'open'],
      ]),
    ]]]);
    expect(dispatchCandidates(p, new Set())).toEqual(['feature/fresh']);
  });
});

// --- A dispatch asks for a free agent ---------------------------------------
//
// The Asking slice of the-registry-owns-what-it-started. `isFree` existed,
// was tested, and had zero production callers; these assertions are what make
// it a reader. The load-bearing property is that it joins `liveAgentCount`
// rather than replacing it: the two answer different questions, and collapsing
// them re-inverts a defect measured on 2026-08-25.

describe('mergedBranches — sliceHasMerged, sourced from the pulse', () => {
  it('collects the branches the pulse reports as merged', () => {
    // The pulse already carries this; asking the host again per agent is what
    // the slice's scope guard forbids.
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/done', 'merged']]),
      slice('X', 'complete', [['feature/older', 'merged']]),
    ]]]);
    expect(mergedBranches(p)).toEqual(new Set(['feature/done', 'feature/older']));
  });

  it('omits a branch the pulse never mentions, so silence is not "landed"', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    expect(mergedBranches(p).has('feature/unseen')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE BETWEEN-SLICES AGENT, THROUGH THE BUDGET — `the-row-reads-the-process`.
//
// The row's `state` feeds BOTH halves of auto-dispatch's budget
// (`auto-dispatch.ts:479`, `:1017`, `:1106`):
//
//     let budget = controls.parallelAgents - (liveCount + inFlight.size);
//     if (budget <= 0) { budget = freeAgentCount(agents, pulse); ... }
//
// So flipping a row from `finished` to `running` is a change to what the board
// STARTS, not only to what it shows. Three live agents raise `liveCount` by
// three and NARROW the fall-through budget — on the measured machine from
// *start up to 5* to *start up to 2*. That arithmetic is correct: three live
// agents genuinely occupy machine slots, and `fleet.ts:7642`'s own comment
// already requires its count to equal what WORKING renders.
//
// These three tests exist so that change cannot arrive as a silent side effect
// of a change to the display.
// ---------------------------------------------------------------------------
describe('the between-slices agent, counted — what the board starts, not only shows', () => {
  it('liveAgentCount counts it: a live agent holding no branch occupies a slot', () => {
    // Before `the-row-reads-the-process` this agent read `finished` and counted
    // zero, so the cap believed its machine was free while three workers sat on
    // it. The branch is empty because the agent is between slices.
    const agents = [agent('', 'running'), agent('', 'running'), agent('', 'running')];
    expect(liveAgentCount(agents)).toBe(3);
  });

  it('the budget narrows by exactly the agents that became visible', () => {
    // THE ARITHMETIC, STATED. `parallelAgents − (liveCount + inFlight)` with
    // three between-slices agents newly visible: 5 − 3 = 2, where the same
    // machine offered 5 while they read `finished`.
    const between = [agent('', 'running'), agent('', 'running'), agent('', 'running')];
    expect(5 - (liveAgentCount(between) + 0)).toBe(2);
    // And the counterfactual: had they stayed `finished`, the board would still
    // offer all five slots on a machine already running three agents.
    const asFinished = [agent('', 'finished'), agent('', 'finished'), agent('', 'finished')];
    expect(5 - (liveAgentCount(asFinished) + 0)).toBe(5);
  });

  it('freeAgentCount counts it as able to take a slice', () => {
    // The SECOND question, and both answers are true of this agent: it occupies
    // a machine AND it can take the next slice. That is the fall-through
    // budget's whole purpose — a spent cap that still has a free agent.
    const agents = [agent('', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    expect(freeAgentCount(agents, p)).toBe(1);
  });

  it('a running synthesized entry is not free, not named free, and still counts live', () => {
    // #1101's dispatch hazard: `branch: ''` on a synthesized entry reads
    // exactly like a between-slices agent to `isFree`, so without excluding
    // undeclared entries a desk no manifest names would turn FREE and a
    // dispatch would proceed against an agent the registry cannot name.
    // `liveAgentCount` is untouched — the desk still holds a machine slot.
    const agents = [undeclaredAgent('bug/x', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    expect(freeAgentCount(agents, p)).toBe(0);
    expect(freeAgentLabels(agents, p)).toEqual([]);
    expect(liveAgentCount(agents)).toBe(1);
  });

  it('pruneInFlight retires a mark once the agent that took it reads live', () => {
    // `pruneInFlight` reads `LIVE_STATES` to decide which in-flight marks
    // retire. An agent that has picked up `feature/a` and is working on it
    // confirms the dispatch landed, so the mark drops.
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    const pruned = pruneInFlight(new Set(['feature/a']), p, [agent('feature/a', 'running')]);
    expect(pruned.has('feature/a')).toBe(false);
  });

  it('pruneInFlight holds a mark whose agent reads `finished` with the branch still startable', () => {
    // THE OTHER SIDE, and the reason the reading matters here too. A mark is
    // held while the dispatch has not visibly landed. A between-slices agent
    // holds NO branch, so it can never confirm another branch's mark — which is
    // why this refinement cannot retire a mark early.
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    const pruned = pruneInFlight(new Set(['feature/a']), p, [agent('', 'running')]);
    expect(pruned.has('feature/a')).toBe(true);
  });
});

describe('freeAgentCount — can any agent take a slice?', () => {
  it('counts a running agent whose branch has landed', () => {
    // Occupied AND free at once: it still holds a machine, and it can still
    // take the next slice.
    const agents = [agent('feature/done', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged']]),
    ]]]);
    expect(freeAgentCount(agents, p)).toBe(1);
  });

  it('counts a running agent between slices, holding no branch', () => {
    // NO LONGER FIXTURE-ONLY. This comment read *"no live estate produces this
    // state yet … `isFree`'s first condition is unreachable in production
    // today"* until 2026-09-22, when `the-row-reads-the-process` made it
    // reachable: a between-slices agent has a finished desk and a live pid, and
    // now reads `running` rather than being filtered out before `isFree` runs.
    // Amended rather than quietly broken.
    const agents = [agent('', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]]]);
    expect(freeAgentCount(agents, p)).toBe(1);
  });

  it('refuses a running agent still holding an unlanded branch', () => {
    const agents = [agent('feature/a', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    expect(freeAgentCount(agents, p)).toBe(0);
  });

  it('refuses a WAITING agent, which is live but blocked on a person', () => {
    // It holds a slot and can take nothing. `waiting` is not free even when its
    // branch has merged — the block is the person, not the branch.
    const agents = [agent('feature/done', 'waiting')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged']]),
    ]]]);
    expect(freeAgentCount(agents, p)).toBe(0);
  });

  it('names the branches behind the number, and says why a slot is reusable', () => {
    const agents = [agent('feature/done', 'running'), agent('', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged']]),
    ]]]);
    // The count and the names must not diverge — the count is the decision and
    // the names are the explanation.
    expect(freeAgentCount(agents, p)).toBe(2);
    expect(freeAgentLabels(agents, p)).toEqual(['feature/done', '(between slices)']);
  });
});

describe('planAutoDispatch — at the cap, but an agent is free', () => {
  it('DISPATCHES when every slot is taken and all agents are between units', () => {
    // The whole user-visible win. An agent asking for its next slice is
    // `running` with no branch and is available NOW; the fleet used to wait for
    // a slot instead of using the one it already held.
    const agents = [agent('', 'running'), agent('', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 2),
      pulse: p,
      liveCount: 2, // at the cap
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(plans)).toBe(2);
  });

  it('DISPATCHES when every slot is taken and the agents hold landed branches', () => {
    const agents = [agent('feature/done', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged'], ['feature/next', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 1),
      pulse: p,
      liveCount: 1, // at the cap
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(plans)).toBe(1);
  });

  it('STILL REFUSES when every slot is taken and every branch is unlanded', () => {
    // The other half of the pair. Working agents are neither free nor about to
    // be, so the cap is a real refusal and waiting is the right answer.
    const agents = [agent('feature/a', 'running'), agent('feature/b', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/a', 'open'], ['feature/b', 'open'], ['feature/c', 'open'],
      ]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 2),
      pulse: p,
      liveCount: 2,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(plans).toEqual([]);
  });

  it('STILL REFUSES when the agents holding the slots are merely WAITING', () => {
    const agents = [agent('feature/done', 'waiting'), agent('feature/b', 'waiting')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged'], ['feature/c', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 2),
      pulse: p,
      liveCount: 2,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(plans).toEqual([]);
  });

  it('bounds the fall-through by the number of FREE agents, not by adding them', () => {
    // THE CAP IS NEVER RAISED. A free agent is an EXISTING slot, so the budget
    // BECOMES the free count rather than growing by it. One free agent among
    // three at a cap of three dispatches exactly one — `3 - 3 + 1` would also
    // be one here, so the discriminating case is the assertion below it.
    const agents = [
      agent('feature/done', 'running'), // free: landed
      agent('feature/a', 'running'),    // busy
      agent('feature/b', 'running'),    // busy
    ];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/done', 'merged'],
        ['feature/c', 'open'], ['feature/d', 'open'], ['feature/e', 'open'],
      ]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 3),
      pulse: p,
      liveCount: 3,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(plans)).toBe(1);
  });

  it('does not let free agents lift the fleet OVER the cap', () => {
    // The discriminating case. Two free agents while the cap is exceeded (a
    // lowered cap, or in-flight overshoot) must dispatch at most the two free
    // slots — never `parallelAgents − liveCount + free`, which is negative-
    // clamped arithmetic that would let the fleet grow.
    const agents = [
      agent('feature/d1', 'running'), agent('feature/d2', 'running'), // both landed
      agent('feature/a', 'running'), agent('feature/b', 'running'),
    ];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/d1', 'merged'], ['feature/d2', 'merged'],
        ['feature/x', 'open'], ['feature/y', 'open'], ['feature/z', 'open'],
      ]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 2), // cap LOWERED below the live count
      pulse: p,
      liveCount: 4,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // Exactly the two free agents' slots — not 3, and not unbounded.
    expect(total(plans)).toBe(2);
  });

  it('refuses with no agents passed at all, exactly as it did before the field', () => {
    // `agents` is optional and absent means NO FREE AGENT rather than an error,
    // so a caller predating the field keeps the cap-only behaviour.
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 1),
      pulse: p,
      liveCount: 1,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(plans).toEqual([]);
  });

  it('leaves the switch-off answer alone — a free agent is not a reason to start', () => {
    const agents = [agent('', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(false, 2),
      pulse: p,
      liveCount: 2,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(plans).toEqual([]);
  });
});

describe('the two counts stay distinct — the 2026-08-25 regression lock', () => {
  it('an agent whose branch merged STILL COUNTS toward the cap', () => {
    // THE DEFECT THIS SLICE COULD PLAUSIBLY REINTRODUCE.
    // bug/a-landed-branch-still-holds-a-slot, measured 2026-08-25: eleven
    // workers whose branches had merged sat at zero CPU for up to ten hours,
    // none counted against the cap, and the fleet grew to 13 against a cap of 3.
    //
    // The tempting simplification of this slice is to make `liveAgentCount`
    // skip landed agents because `isFree` says they are available. That inverts
    // the defect again. A landed-branch agent is OCCUPIED (it holds CPU, memory
    // and a worktree) and FREE (it can take the next slice) AT ONCE — this test
    // fails if the two questions are ever collapsed into one.
    const agents = [agent('feature/done', 'running'), agent('feature/a', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged'], ['feature/a', 'open']]),
    ]]]);

    // Occupied: both hold a machine, so both count against the cap.
    expect(liveAgentCount(agents, p)).toBe(2);
    expect(liveAgentBranches(agents, p)).toEqual(['feature/done', 'feature/a']);

    // Free: only the landed one can take a slice.
    expect(freeAgentCount(agents, p)).toBe(1);
    expect(freeAgentLabels(agents, p)).toEqual(['feature/done']);

    // And the two numbers are NOT the same number.
    expect(freeAgentCount(agents, p)).not.toBe(liveAgentCount(agents, p));
  });

  it('keeps the cap the ceiling: a landed agent adds no slot of its own', () => {
    // The count that protects the cap is unchanged by this slice, so a fleet
    // whose agents have all landed is still at its cap — it may REUSE those
    // slots, never exceed them.
    const agents = [agent('feature/d1', 'running'), agent('feature/d2', 'running')];
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/d1', 'merged'], ['feature/d2', 'merged'],
        ['feature/x', 'open'], ['feature/y', 'open'], ['feature/z', 'open'],
      ]),
    ]]]);
    expect(liveAgentCount(agents, p)).toBe(2);
    const plans = planAutoDispatch({
      controls: controls(true, 2),
      pulse: p,
      liveCount: 2,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    // Two free agents, two slots reused — never a third.
    expect(total(plans)).toBe(2);
  });
});

/**
 * THE MACHINE QUESTION — the second thing a dispatch asks.
 *
 * `isFree` answers *can any agent take a slice?*; this answers *has the machine
 * room?*. Both sit beside the budget, and a refusal must name which one it is.
 *
 * The reading arrives as a VALUE, not a port: `planAutoDispatch` is pure, so
 * measuring happens on the scan's clock and the answer travels as data. That is
 * what lets every case here be asserted without forking a process.
 */

/** A reading at a given spawn cost, dated now so it is never `unmeasured`. */
const reading = (spawnCostMs: number | null): MachineEntity =>
  measureMachine({
    spawnCostMs,
    measuredAt: 1_000,
    sampleMs: 24,
    loadAverage: [13, 13, 13],
    cores: 16,
  });

/** A pulse with one approved, eligible plan holding three startable branches. */
const workToDo = () =>
  pulse([['2026-08-30-m.md', 'approved', [
    slice('W', 'eligible', [
      ['feature/x', 'open'], ['feature/y', 'open'], ['feature/z', 'open'],
    ]),
  ]]]);

describe('planAutoDispatch — a starved machine defers', () => {
  it('dispatches nothing while the machine reads starved', () => {
    // 287 ms/fork, measured 2026-08-30. The budget is wide open and the work is
    // there; the machine is the only reason nothing starts.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(287),
    });
    expect(plans).toEqual([]);
  });

  it('dispatches on a clear reading', () => {
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(4.8),
    });
    expect(total(plans)).toBe(3);
  });

  it('dispatches on a TIGHT reading — only starved defers', () => {
    // THE ASYMMETRY THAT MATTERS. `hasRoomToDispatch` is false at 25 ms, but
    // `tight` is fit to work on. Gating on `!hasRoomToDispatch` would stop the
    // fleet on every tight reading — which is most of a working day.
    //
    // It dispatches, AND it is bounded: `tight` is not a deferral and not a free
    // hand either. The band ceiling is what makes the second half true.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(25),
    });
    expect(total(plans)).toBeGreaterThan(0);
    expect(total(plans)).toBe(ceilingFor('tight'));
  });

  it('dispatches on an unmeasured reading — silence is never a refusal', () => {
    // A reading nobody could take is not evidence of harm. Refusing on it would
    // let a broken probe stop the fleet with no way to tell that from a busy
    // machine.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(null),
    });
    expect(total(plans)).toBe(3);
  });

  it('dispatches when no reading was taken at all', () => {
    // The same fact by another route: a caller that asks nothing gets exactly
    // the behaviour that predates this slice.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(total(plans)).toBe(3);
  });

  it('is OVERRIDABLE — the operator says now anyway', () => {
    // `DESIGN-machine.md` §10: the three forbidden actions each take something
    // from the operator permanently, and "not yet" takes nothing away. Without
    // this the gate would be the veto §7 forbids.
    //
    // ONE, NOT THREE, and the override is still honoured. It stands down the
    // DEFERRAL — the fleet starts where it would have started nothing — and the
    // band ceiling then bounds the pass at the rate a starved machine bears.
    // This is the only route by which `STARVED_CEILING` is reachable from the
    // board: a plain starved reading returns before the budget is computed.
    const plans = planAutoDispatch({
      controls: controls(true, 5, true),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(287),
    });
    expect(total(plans)).toBe(ceilingFor('starved'));
    // Still a dispatch, which is what "now anyway" bought.
    expect(total(plans)).toBeGreaterThan(0);
  });

  it('defers before the free-agent fall-through, not after it', () => {
    // At the cap AND starved: the machine outranks the slot arithmetic, so a
    // free agent does not talk the fleet past a starving machine.
    const agents = [agent('feature/done', 'running')];
    const p = pulse([['2026-08-30-m.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged'], ['feature/x', 'open']]),
    ]]]);
    expect(freeAgentCount(agents, p)).toBe(1);
    const plans = planAutoDispatch({
      controls: controls(true, 1),
      pulse: p,
      liveCount: 1,
      agents,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(287),
    });
    expect(plans).toEqual([]);
  });
});

// bug/the-board-loop-reads-the-same-ceiling. Two callers dispatch agents on this
// estate against ONE machine reading, and only one acted on it: `plot-fleetd`
// decides once a minute and applies `ceilingFor(headroom)`; this loop decided
// twelve times a minute and applied no band-aware bound at all.
//
// The load-bearing property is that the bound ONLY EVER LOWERS, and that it
// lowers on both budget paths. `clear` and `unmeasured` answer `Infinity`, so a
// healthy or unsampled machine must come out byte-identical to before — that is
// the gate proving no healthy machine is slowed.
describe('planAutoDispatch — the machine bounds the pass', () => {
  it('bounds a tight pass to the tight ceiling, read from the rule', () => {
    // Five slots free and three branches startable: nothing but the machine
    // reading can explain an answer below three. The number is READ from
    // `ceilingFor`, never written, so changing `TIGHT_CEILING` cannot leave this
    // asserting a stale 2.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(25),
    });
    expect(total(plans)).toBe(ceilingFor('tight'));
  });

  it('leaves a CLEAR reading byte-identical to no reading at all', () => {
    // THE GATE THAT PROVES NO HEALTHY MACHINE IS SLOWED. `ceilingFor('clear')`
    // is `Infinity`, so `min` must be a no-op — an implementation that coerced
    // it to any finite cap would pass every band test above and fail here.
    const args = {
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set<string>(),
      missingBriefs: new Set<string>(),
    };
    const clear = planAutoDispatch({ ...args, machine: reading(4.8) });
    const unasked = planAutoDispatch(args);
    expect(clear).toEqual(unasked);
    expect(total(clear)).toBe(3);
  });

  it('leaves an UNMEASURED reading byte-identical to no reading at all', () => {
    // Absent is not starved, and an unmeasured machine is not a vetoing one.
    const args = {
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set<string>(),
      missingBriefs: new Set<string>(),
    };
    const unmeasured = planAutoDispatch({ ...args, machine: reading(null) });
    expect(unmeasured).toEqual(planAutoDispatch(args));
    expect(total(unmeasured)).toBe(3);
  });

  it('answers Infinity for clear and unmeasured alike, at the rule', () => {
    // The property the two tests above depend on, asserted where it lives.
    expect(ceilingFor('clear')).toBe(Number.POSITIVE_INFINITY);
    expect(ceilingFor('unmeasured')).toBe(Number.POSITIVE_INFINITY);
  });

  it('bounds the FREE-AGENT FALL-THROUGH too, not just the first budget', () => {
    // THERE ARE TWO BUDGET ASSIGNMENTS. When the slot budget is spent, `:493`
    // REPLACES it with the free-agent count — the deliberate fall-through that
    // lets the fleet reuse a slot it already holds. A bound applied only to the
    // first leaves this path unbounded, and it is reached exactly when the fleet
    // is at its cap, which is when a tight machine most needs bounding.
    //
    // Three RUNNING agents whose branches have all merged — "occupied and free
    // at once", the shape `freeAgentCount` exists for: each holds a slot the cap
    // counts, and each can take the next slice right now. The fall-through
    // offers 3 and the tight reading must cut it to the ceiling.
    const agents = [
      agent('feature/x', 'running'),
      agent('feature/y', 'running'),
      agent('feature/z', 'running'),
    ];
    const p = pulse([['2026-08-30-m.md', 'approved', [
      slice('W', 'eligible', [
        ['feature/x', 'merged'], ['feature/y', 'merged'], ['feature/z', 'merged'],
        ['feature/a', 'open'], ['feature/b', 'open'], ['feature/c', 'open'],
      ]),
    ]]]);
    const args = {
      controls: controls(true, 3),
      pulse: p,
      // At the cap: the first budget is 3 - 3 = 0, so the fall-through runs.
      liveCount: 3,
      agents,
      inFlight: new Set<string>(),
      missingBriefs: new Set<string>(),
    };
    // Unbounded, the fall-through offers every free agent.
    expect(freeAgentCount(agents, p)).toBe(3);
    expect(total(planAutoDispatch(args))).toBe(3);
    // A tight machine cuts the same path to the ceiling.
    const tight = planAutoDispatch({ ...args, machine: reading(25) });
    expect(total(tight)).toBe(ceilingFor('tight'));
  });

  it('never RAISES a budget, whatever the reading says', () => {
    // `min` can only lower. Adding the ceiling instead of taking the minimum
    // would re-invert bug/a-landed-branch-still-holds-a-slot (2026-08-25), which
    // the board's own comment at `:492` forbids. One slot free, a tight ceiling
    // of 2 above it: the answer is the budget, not the ceiling.
    const p = pulse([['2026-08-30-m.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    const plans = planAutoDispatch({
      controls: controls(true, 3),
      pulse: p,
      liveCount: 2,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(25),
    });
    expect(total(plans)).toBe(1);
    expect(total(plans)).toBeLessThan(ceilingFor('tight'));
  });

  it('still dispatches ZERO on a plain starved reading', () => {
    // The deferral outranks the ceiling and runs first, so `STARVED_CEILING = 1`
    // is not reached here. Pinned because a ceiling of one could otherwise be
    // mistaken for the board having started to dispatch on starved readings.
    const plans = planAutoDispatch({
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
      machine: reading(287),
    });
    expect(plans).toEqual([]);
  });

  it('permits ONE on starved at the rule, never zero', () => {
    // `fleet-size.ts:78-89`: a starved machine that starts nothing is a fleet
    // that can never recover on its own. Asserted at the rule, where it IS
    // reachable, so an implementation treating starved as a veto is caught.
    expect(ceilingFor('starved')).toBe(1);
    expect(ceilingFor('starved')).toBeGreaterThan(0);
  });

  it('holds NO CROSS-PASS STATE — two identical passes answer identically', () => {
    // The rejected sibling `the-tight-band-remembers-what-it-started` proposed a
    // ratchet: a tight reading forbidding the next dispatch until `clear`. It was
    // rejected because `clear` was observed zero times in 102 readings, so the
    // reset never fired and the board would have stopped permanently. Two
    // identical passes with no dispatch between them must answer identically.
    const args = {
      controls: controls(true, 5),
      pulse: workToDo(),
      liveCount: 0,
      inFlight: new Set<string>(),
      missingBriefs: new Set<string>(),
      machine: reading(25),
    };
    const first = planAutoDispatch(args);
    const second = planAutoDispatch(args);
    const third = planAutoDispatch(args);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(total(third)).toBe(ceilingFor('tight'));
  });

  it('leaves HEADROOM_THRESHOLDS where it found them', () => {
    // A drive-by tune moves two things at once: re-measuring these is a separate
    // plan, and they are marked provisional precisely so nobody adjusts them to
    // make a band test pass.
    expect(HEADROOM_THRESHOLDS).toEqual({ clearBelowMs: 10, starvedAboveMs: 50 });
  });
});

describe('machineDefers — the sentence carries the number', () => {
  it('names the measurement, never the load average', () => {
    // "not yet: spawn cost 287 ms against a clear reading of 4.8 ms" is
    // answerable; "too much load" is not, and load average is never the verdict.
    const message = machineDefers(reading(287), controls(true, 5));
    expect(message).not.toBeNull();
    expect(message).toContain('287.0 ms');
    expect(message?.toLowerCase()).not.toContain('load');
  });

  it('says nothing on clear, tight, unmeasured, or absent', () => {
    const on = controls(true, 5);
    expect(machineDefers(reading(4.8), on)).toBeNull();
    expect(machineDefers(reading(25), on)).toBeNull();
    expect(machineDefers(reading(null), on)).toBeNull();
    expect(machineDefers(undefined, on)).toBeNull();
  });

  it('says nothing while the override is set', () => {
    expect(machineDefers(reading(287), controls(true, 5, true))).toBeNull();
  });
});

describe('machineIsClear — the other machine question, and not the gate', () => {
  it('is true only on clear, and false on tight without deferring it', () => {
    // The pair `liveAgentCount`/`isFree` one entity over: two questions, both
    // true of the same reading, neither redundant.
    expect(machineIsClear(reading(4.8))).toBe(true);
    expect(machineIsClear(reading(25))).toBe(false);
    expect(machineDefers(reading(25), controls(true, 5))).toBeNull();
    expect(machineIsClear(reading(287))).toBe(false);
    expect(machineIsClear(reading(null))).toBe(false);
    expect(machineIsClear(undefined)).toBe(false);
  });
});

// The reporting wave of `a-refused-dispatch-asks-for-a-brief`. `skippedPlans`
// records the PLAN-level decision `planAutoDispatch` makes at
// `if (startable === 0) continue;` — until now made in silence.
//
// The load-bearing property is DISTINGUISHABILITY: a plan skipped for briefs
// must not read the same as one skipped for anything else, or the reason is not
// a reason. The second property is AGREEMENT: every plan `skippedPlans` names
// is one `planAutoDispatch` declines, so the board never explains a plan it
// dispatched.
describe('skippedPlans — the plan-level skip says why', () => {
  const p = (slices: ReturnType<typeof slice>[], phase = 'approved') =>
    pulse([['2026-09-01-p.md', phase, slices]]);

  it('says nothing about a plan that has something startable', () => {
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open']])]),
      new Set(),
      new Set(),
    )).toEqual([]);
  });

  it('names the plan and `no-brief` when every branch lacks one', () => {
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']])]),
      new Set(),
      new Set(['feature/a', 'feature/b']),
    )).toEqual([{ slug: 'p', reason: 'no-brief' }]);
  });

  it('names `ref-held` when every branch is already claimed by its own ref', () => {
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open', true], ['feature/b', 'wip']])]),
      new Set(),
      new Set(),
    )).toEqual([{ slug: 'p', reason: 'ref-held' }]);
  });

  it('names `in-flight` when this board already dispatched them', () => {
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open']])]),
      new Set(['feature/a']),
      new Set(),
    )).toEqual([{ slug: 'p', reason: 'in-flight' }]);
  });

  it('names `refused` when the only eligible branch is refused and in flight', () => {
    // The planner's own fleetd hand-over keeps the refused line and renews the
    // in-flight mark every pulse, so `in-flight` alone would name no move.
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open']])]),
      new Set(['feature/a']),
      new Set(),
      new Set(['feature/a']),
    )).toEqual([{ slug: 'p', reason: 'refused' }]);
  });

  it('names `no-eligible-wave` when no wave is eligible at all', () => {
    expect(skippedPlans(
      p([slice('W', 'blocked', [['feature/a', 'open']])]),
      new Set(),
      new Set(),
    )).toEqual([{ slug: 'p', reason: 'no-eligible-wave' }]);
  });

  it('names `no-eligible-wave` when the eligible wave holds only merged work', () => {
    // A wave with branches but none startable answers the same as no wave at
    // all, from a dispatch's point of view — there is nothing to claim and
    // nothing to ask a person for.
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'merged'], ['feature/b', 'deferred']])]),
      new Set(),
      new Set(),
    )).toEqual([{ slug: 'p', reason: 'no-eligible-wave' }]);
  });

  it('says nothing about a plan that is not approved', () => {
    expect(skippedPlans(
      p([slice('W', 'eligible', [['feature/a', 'open']])], 'draft'),
      new Set(),
      new Set(['feature/a']),
    )).toEqual([]);
  });

  it('a brief skip and a ref skip are two different sentences', () => {
    // THE PROPERTY THE WAVE EXISTS FOR. Two plans dropped on the same pulse for
    // two different reasons must not read alike.
    const two = pulse([
      ['2026-09-01-briefless.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open']]),
      ]],
      ['2026-09-01-held.md', 'approved', [
        slice('W', 'eligible', [['feature/b', 'open', true]]),
      ]],
    ]);
    expect(skippedPlans(two, new Set(), new Set(['feature/a']))).toEqual([
      { slug: 'briefless', reason: 'no-brief' },
      { slug: 'held', reason: 'ref-held' },
    ]);
  });

  it('reports the reason accounting for the most branches, ties to the actionable one', () => {
    // One branch of each kind. `no-brief` wins the tie because it is the one a
    // person can act on; `in-flight` asks for nothing at all.
    expect(skippedPlans(
      p([slice('W', 'eligible', [
        ['feature/nobrief', 'open'],
        ['feature/held', 'open', true],
        ['feature/flying', 'open'],
      ])]),
      new Set(['feature/flying']),
      new Set(['feature/nobrief']),
    )).toEqual([{ slug: 'p', reason: 'no-brief' }]);
  });

  it('names exactly the plans planAutoDispatch declines', () => {
    // AGREEMENT. The two read the same filters, so a plan named here must be
    // absent from the planner's output and vice versa.
    const two = pulse([
      ['2026-09-01-goes.md', 'approved', [
        slice('W', 'eligible', [['feature/ok', 'open']]),
      ]],
      ['2026-09-01-stays.md', 'approved', [
        slice('W', 'eligible', [['feature/nobrief', 'open']]),
      ]],
    ]);
    const missing = new Set(['feature/nobrief']);
    const planned = planAutoDispatch({
      controls: controls(true, 5),
      pulse: two,
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: missing,
    });
    expect(planned.map((x) => x.slug)).toEqual(['goes']);
    expect(skippedPlans(two, new Set(), missing).map((x) => x.slug)).toEqual(['stays']);
  });

  it('is silent about a plan the budget never reached', () => {
    // The budget is not a property of the plan, and the cap refusal is already
    // its own sentence. A plan with startable branches is never named here, no
    // matter how spent the budget is — this function is not given one.
    const two = pulse([
      ['2026-09-01-first.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open']]),
      ]],
      ['2026-09-01-second.md', 'approved', [
        slice('W', 'eligible', [['feature/b', 'open']]),
      ]],
    ]);
    expect(skippedPlans(two, new Set(), new Set())).toEqual([]);
  });
});

// ONE CAP HOLDS ACROSS BOARDS — bug/one-cap-holds-across-boards.
//
// The registry half of the budget was already shared: both boards read the same
// agent registry, so `parallelAgents − live` is the same number whoever asks.
// The in-flight half was not. `plot-dispatch.sh` is detached and pushes no claim
// ref, so a branch one board dispatched is invisible to the other until a
describe('sharedInFlightBlocks — an unreadable shared record starts nothing', () => {
  it('refuses when the record could not be read', () => {
    expect(sharedInFlightBlocks(false)).toBe(true);
  });

  it('permits when the record was read', () => {
    expect(sharedInFlightBlocks(true)).toBe(false);
  });

  it('permits when the question was not asked — absent is not false', () => {
    // The convention `machine` and `agents` already keep. A caller predating the
    // shared record gets its old single-board behaviour, not a refusal it has no
    // way to clear.
    expect(sharedInFlightBlocks(undefined)).toBe(false);
  });

  it('starts NOTHING through the planner when the record is unreadable', () => {
    // The tempting fallback is *count what I can see*, which reproduces the bug
    // exactly. Three branches, an empty cap-3 fleet: without the gate this
    // pulse dispatches all three.
    const p = planAutoDispatch({
      controls: controls(true, 3),
      pulse: pulse([['2026-09-11-p.md', 'approved', [
        slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open'], ['feature/c', 'open']]),
      ]]]),
      liveCount: 0,
      inFlight: new Set(),
      sharedInFlight: false,
      missingBriefs: new Set(),
    });
    expect(p).toEqual([]);
  });
});


describe('startableBranches — which plan and slice it reads', () => {
  const p = pulse([
    ['2026-08-22-draft.md', 'draft', [slice('W', 'eligible', [['feature/d', 'open']])]],
    ['2026-08-22-other.md', 'approved', [slice('W', 'eligible', [['feature/o', 'open']])]],
    ['2026-08-22-mine.md', 'approved', [
      slice('Blocked', 'blocked', [['feature/b', 'open']]),
      slice('Ready', 'eligible', [['feature/m', 'open']]),
    ]],
  ]);

  it('skips a non-approved plan, another plan and a non-eligible slice', () => {
    expect(startableBranches(p, 'mine', new Set())).toEqual(['feature/m']);
  });
});

describe('skippedClaimedBranches — the refusal, named once per pulse', () => {
  const p = pulse([
    ['2026-08-22-draft.md', 'draft', [slice('W', 'eligible', [['feature/d', 'open', true]])]],
    ['2026-08-22-mine.md', 'approved', [
      slice('Blocked', 'blocked', [['feature/b', 'open', true]]),
      slice('Ready', 'eligible', [
        ['feature/held', 'open', true],
        ['feature/mine', 'open', true],
        ['feature/free', 'open', false],
      ]),
    ]],
  ]);

  it('names an eligible approved branch whose ref is held, and not one in flight', () => {
    expect(skippedClaimedBranches(p, new Set(['feature/mine']))).toEqual(['feature/held']);
  });

  it('leaves out a claimed branch whose PR is open and keeps one with no PR', () => {
    expect(skippedClaimedBranches(p, new Set(), new Set(['feature/mine']))).toEqual(['feature/held']);
    expect(skippedClaimedBranches(p, new Set(), new Set(['feature/held', 'feature/mine']))).toEqual([]);
  });
});

describe('firstBrieflessBranch — the branch the prompt names', () => {
  const p = pulse([
    ['2026-08-22-draft.md', 'draft', [slice('W', 'eligible', [['feature/d', 'open']])]],
    ['2026-08-22-other.md', 'approved', [slice('W', 'eligible', [['feature/o', 'open']])]],
    ['2026-08-22-mine.md', 'approved', [
      slice('Blocked', 'blocked', [['feature/b', 'open']]),
      slice('Ready', 'eligible', [['feature/a', 'open'], ['feature/c', 'open']]),
    ]],
  ]);

  it('returns the first briefless branch of the named plan, in pulse order', () => {
    expect(firstBrieflessBranch(p, 'mine', new Set(['feature/c', 'feature/a', 'feature/b', 'feature/o', 'feature/d'])))
      .toBe('feature/a');
  });

  it('returns undefined when no eligible branch of the plan is briefless', () => {
    expect(firstBrieflessBranch(p, 'mine', new Set(['feature/b']))).toBeUndefined();
  });
});

describe('planSlug — a bare name', () => {
  it('returns a name with no directory and no date unchanged', () => {
    expect(planSlug('plain')).toBe('plain');
  });
});

describe('pruneInFlight — an empty record', () => {
  it('returns the same empty set', () => {
    const empty = new Set<string>();
    expect(pruneInFlight(empty, pulse([]), [])).toBe(empty);
  });
});

describe('planAutoDispatch — the budget runs out between plans', () => {
  it('names the first plan and stops before the second', () => {
    const p = planAutoDispatch({
      controls: controls(true, 1),
      pulse: pulse([
        ['2026-08-22-a.md', 'approved', [slice('W', 'eligible', [['feature/a', 'open']])]],
        ['2026-08-22-b.md', 'approved', [slice('W', 'eligible', [['feature/b', 'open']])]],
      ]),
      liveCount: 0,
      inFlight: new Set(),
      missingBriefs: new Set(),
    });
    expect(p.map((x) => x.slug)).toEqual(['a']);
  });
});

describe('pruneInFlight — a mark the pulse no longer shows as startable', () => {
  it('drops a merged branch and keeps the pending one', () => {
    const p = pulse([['2026-08-22-p.md', 'approved', [
      slice('W', 'eligible', [['feature/done', 'merged'], ['feature/pending', 'open']]),
    ]]]);
    const kept = pruneInFlight(new Set(['feature/done', 'feature/pending']), p, []);
    expect([...kept]).toEqual(['feature/pending']);
  });
});

describe('a Design plan with an approved spike dispatches the spike alone', () => {
  // `sliceVerdict` marks only the spike slice eligible; the pulse here carries
  // that verdict, and the admission filters must let the Design plan through.
  const design = (briefless = false) => ({
    p: pulse([['2026-10-12-d.md', 'design', [
      slice('Spike', 'eligible', [['feature/d-spike', 'open']]),
      slice('Rest', 'blocked', [['feature/d-rest', 'open']]),
    ]]]),
    missing: new Set(briefless ? ['feature/d-spike'] : []),
  });

  it('planAutoDispatch gives the briefed spike max 1', () => {
    const { p, missing } = design();
    const plans = planAutoDispatch({
      controls: controls(true, 5), pulse: p, liveCount: 0, inFlight: new Set(), missingBriefs: missing,
    });
    expect(plans.map((x) => x.max)).toEqual([1]);
  });

  it('startableBranches names the spike and not the unapproved slice', () => {
    const { p, missing } = design();
    expect(startableBranches(p, 'd', new Set(), missing)).toEqual(['feature/d-spike']);
  });

  it('dispatchCandidates names the briefless spike only', () => {
    const { p } = design(true);
    expect(dispatchCandidates(p, new Set())).toEqual(['feature/d-spike']);
  });

  it('firstBrieflessBranch returns the briefless spike', () => {
    const { p, missing } = design(true);
    expect(firstBrieflessBranch(p, 'd', missing)).toBe('feature/d-spike');
  });

  it('skippedPlans reports the briefless spike as no-brief and nothing starts', () => {
    const { p, missing } = design(true);
    expect(skippedPlans(p, new Set(), missing)).toEqual([{ slug: 'd', reason: 'no-brief' }]);
    expect(planAutoDispatch({
      controls: controls(true, 5), pulse: p, liveCount: 0, inFlight: new Set(), missingBriefs: missing,
    })).toEqual([]);
  });

  it('skippedClaimedBranches names a ref-held spike', () => {
    const p = pulse([['2026-10-12-d.md', 'design', [slice('Spike', 'eligible', [['feature/d-spike', 'open', true]])]]]);
    expect(skippedClaimedBranches(p, new Set())).toEqual(['feature/d-spike']);
  });

  it('a Design plan with no approved spike is in no answer', () => {
    const p = pulse([['2026-10-12-d.md', 'design', [slice('Spike', 'blocked', [['feature/d-spike', 'open']])]]]);
    expect(skippedPlans(p, new Set(), new Set())).toEqual([]);
    expect(dispatchCandidates(p, new Set())).toEqual([]);
    expect(planAutoDispatch({
      controls: controls(true, 5), pulse: p, liveCount: 0, inFlight: new Set(), missingBriefs: new Set(),
    })).toEqual([]);
  });
});

describe('dispatchReading — what a pulse says about starting a plan', () => {
  type S = 'open' | 'wip' | 'merged' | 'claimed' | 'deferred' | 'waiting' | 'blocked';
  const held = (name: string, branches: Array<[string, S, string[]?, boolean?]>, verdict = 'eligible') => ({
    name,
    verdict,
    branches: branches.map(([branch, state, waits_on, desk]) => ({
      branch, state, waits_on: waits_on ?? [], held: desk ?? false, deferred: state === 'deferred', claimed: '', ref_held: false,
    })),
  });
  const read = (phase: string, slices: Array<ReturnType<typeof held>>, slug = 'p') =>
    FleetReadingSchema.parse({
      main: 'main', head: 'abc1234',
      plans: [{ file: `2026-11-02-${slug}.md`, phase, slices }],
      summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });

  it('answers no-reading for no pulse, an absent plan and a phase dispatch rejects', () => {
    expect(dispatchReading(null, 'p')).toEqual({ kind: 'no-reading' });
    expect(dispatchReading(read('approved', []), 'other')).toEqual({ kind: 'no-reading' });
    expect(dispatchReading(read('delivered', [held('w', [['a', 'waiting', ['x']]])]), 'p')).toEqual({ kind: 'no-reading' });
  });

  it('answers held, with each branch and its prerequisites, when the only unsettled branch waits', () => {
    const r = dispatchReading(read('approved', [held('w', [['m', 'merged'], ['a', 'waiting', ['x']], ['b', 'blocked', ['y', 'z']]])]), 'p');
    expect(r).toEqual({ kind: 'held', held: [
      { branch: 'a', state: 'waiting', waits_on: ['x'] },
      { branch: 'b', state: 'blocked', waits_on: ['y', 'z'] },
    ] });
  });

  it('answers branch for an open branch beside a waiting one', () => {
    expect(dispatchReading(read('approved', [held('w', [['o', 'open'], ['a', 'waiting', ['x']]])]), 'p')).toEqual({ kind: 'branch', branch: 'o' });
  });

  it('reads the branch state and never the desk-lock flag', () => {
    expect(dispatchReading(read('approved', [held('w', [['o', 'open', [], true]])]), 'p')).toEqual({ kind: 'branch', branch: 'o' });
  });

  it('answers no-branch where a claimed branch sits beside a waiting one, or nothing is unsettled, or no slice is eligible', () => {
    expect(dispatchReading(read('approved', [held('w', [['c', 'claimed'], ['a', 'waiting', ['x']]])]), 'p')).toEqual({ kind: 'no-branch' });
    expect(dispatchReading(read('approved', [held('w', [['m', 'merged']])]), 'p')).toEqual({ kind: 'no-branch' });
    expect(dispatchReading(read('approved', [held('w', [['a', 'waiting', ['x']]], 'blocked')]), 'p')).toEqual({ kind: 'no-branch' });
  });

  it('names the first brief-less branch where the caller passes the missing briefs', () => {
    const pulse = read('approved', [held('w', [['a', 'open'], ['b', 'open']])]);
    expect(dispatchReading(pulse, 'p', new Set(['b']))).toEqual({ kind: 'branch', branch: 'b' });
    expect(dispatchReadingFor(pulse, 'p', undefined, new Set(['b']))).toEqual({ kind: 'branch', branch: 'b' });
  });

  it('answers briefed where every startable branch has its brief', () => {
    const pulse = read('approved', [held('w', [['a', 'open'], ['b', 'open']])]);
    expect(dispatchReading(pulse, 'p', new Set())).toEqual({ kind: 'briefed', branches: ['a', 'b'] });
  });

  it('keeps held and no-branch where nothing is startable, whatever the missing briefs', () => {
    expect(dispatchReading(read('approved', [held('w', [['a', 'waiting', ['x']]])]), 'p', new Set(['a'])).kind).toBe('held');
    expect(dispatchReading(read('approved', [held('w', [['m', 'merged']])]), 'p', new Set())).toEqual({ kind: 'no-branch' });
  });

  it('agrees with sliceHold on one fixture', () => {
    const slices = [held('w', [['m', 'merged'], ['a', 'waiting', ['x']]])];
    const reading = dispatchReading(read('approved', slices), 'p');
    const hold = sliceHold('eligible', slices[0]!.branches.map((b) => ({ branch: b.branch, state: b.state as never, startability: null })));
    expect(reading.kind === 'held').toBe(hold !== null);
  });
});

describe('dispatchReadingFor — a dispatch that names its branch', () => {
  type S = 'open' | 'wip' | 'merged' | 'claimed' | 'deferred' | 'waiting' | 'blocked' | 'unknown';
  const slice = (name: string, branches: Array<[string, S, string[]?, boolean?]>, verdict = 'eligible') => ({
    name,
    verdict,
    branches: branches.map(([branch, state, waits_on, refHeld]) => ({
      branch, state, waits_on: waits_on ?? [], held: false, deferred: state === 'deferred', claimed: '', ref_held: refHeld ?? false,
    })),
  });
  const read = (phase: string, slices: Array<ReturnType<typeof slice>>, slug = 'p') =>
    FleetReadingSchema.parse({
      main: 'main', head: 'abc1234',
      plans: [{ file: `2026-11-02-${slug}.md`, phase, slices }],
      summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });
  const wave4 = read('approved', [
    slice('wave 3', [['feature/bitbucket-read', 'merged']], 'complete'),
    slice('wave 4', [['feature/bitbucket-cutover', 'open'], ['feature/jira-cutover', 'open']]),
    slice('wave 5', [['feature/cleanup', 'open']], 'blocked'),
  ]);
  const refusal = (reason: string, branch: string, detail: string) => ({ kind: 'branch-refused', reason, branch, detail });

  it('answers the named branch where its slice is eligible and nothing holds it', () => {
    expect(dispatchReadingFor(wave4, 'p', 'feature/jira-cutover')).toEqual({ kind: 'branch', branch: 'feature/jira-cutover' });
    expect(dispatchReadingFor(wave4, 'p', 'feature/bitbucket-cutover')).toEqual({ kind: 'branch', branch: 'feature/bitbucket-cutover' });
  });

  it('answers exactly dispatchReading where no branch is named', () => {
    expect(dispatchReadingFor(wave4, 'p')).toEqual(dispatchReading(wave4, 'p'));
    expect(dispatchReadingFor(wave4, 'p')).toEqual({ kind: 'branch', branch: 'feature/bitbucket-cutover' });
    expect(dispatchReadingFor(null, 'p')).toEqual({ kind: 'no-reading' });
  });

  it('refuses a branch that no slice of the plan names', () => {
    expect(dispatchReadingFor(wave4, 'p', 'feature/elsewhere')).toEqual(
      refusal('branch-not-in-plan', 'feature/elsewhere', 'feature/elsewhere is not a branch of plan p'),
    );
  });

  it('refuses a named branch where the pulse holds no reading of the plan', () => {
    const detail = 'the pulse holds no dispatchable reading of plan p';
    expect(dispatchReadingFor(null, 'p', 'feature/jira-cutover')).toEqual(refusal('no-pulse-reading', 'feature/jira-cutover', detail));
    expect(dispatchReadingFor(read('delivered', []), 'p', 'feature/jira-cutover')).toEqual(refusal('no-pulse-reading', 'feature/jira-cutover', detail));
  });

  it('refuses a branch whose slice is not eligible, naming the verdict', () => {
    expect(dispatchReadingFor(wave4, 'p', 'feature/cleanup')).toEqual(
      refusal('branch-not-startable', 'feature/cleanup', 'feature/cleanup is not startable: its slice "wave 5" is blocked'),
    );
  });

  it('refuses a held, claimed, merged, deferred or ref-held branch, naming the reason', () => {
    const r = read('approved', [slice('w', [
      ['a', 'waiting', ['x']],
      ['b', 'blocked', ['y', 'z']],
      ['c', 'claimed'],
      ['m', 'merged'],
      ['d', 'deferred'],
      ['o', 'open', [], true],
      ['k', 'wip'],
      ['u', 'unknown'],
    ])]);
    const detail = (b: string) => (dispatchReadingFor(r, 'p', b) as { detail: string }).detail;
    expect(detail('a')).toBe('a is not startable: it is held on x');
    expect(detail('b')).toBe('b is not startable: it is held on y and z');
    expect(detail('c')).toBe('c is not startable: it is claimed');
    expect(detail('m')).toBe('m is not startable: it is merged');
    expect(detail('d')).toBe('d is not startable: it is deferred');
    expect(detail('o')).toBe('o is not startable: its claim ref already exists');
    expect(detail('k')).toBe('k is not startable: its claim ref already exists');
    expect(detail('u')).toBe('u is not startable: the host could not say whether it merged');
    for (const b of ['a', 'b', 'c', 'm', 'd', 'o', 'k', 'u']) {
      expect(dispatchReadingFor(r, 'p', b)).toMatchObject({ kind: 'branch-refused', reason: 'branch-not-startable', branch: b });
    }
  });

  it('names an unnamed prerequisite where a held branch lists none', () => {
    const r = read('approved', [slice('w', [['a', 'waiting', []], ['b', 'blocked', ['y']]])]);
    expect(dispatchReadingFor(r, 'p', 'a')).toEqual(
      refusal('branch-not-startable', 'a', 'a is not startable: it is held on an unnamed prerequisite'),
    );
    expect(dispatchReadingFor(r, 'p', 'b')).toEqual(refusal('branch-not-startable', 'b', 'b is not startable: it is held on y'));
  });

  it('names a branch only where startableBranches would offer it', () => {
    for (const b of ['feature/bitbucket-cutover', 'feature/jira-cutover', 'feature/cleanup', 'feature/bitbucket-read']) {
      const named = dispatchReadingFor(wave4, 'p', b).kind === 'branch';
      expect(named).toBe(startableBranches(wave4, 'p', new Set()).includes(b));
    }
  });

  it('refuses a foreign branch as branch-foreign and names its repository', () => {
    const r = FleetReadingSchema.parse({
      main: 'main', head: 'abc1234',
      plans: [{ file: '2026-11-02-p.md', phase: 'approved', slices: [{ name: 'w', verdict: 'eligible', branches: [
        { branch: 'feature/skill', state: 'foreign', foreign_repo: 'quatico-solutions/agent-skills', waits_on: [], held: false, deferred: false, claimed: '', ref_held: true },
        { branch: 'feature/here', state: 'open', waits_on: [], held: false, deferred: false, claimed: '', ref_held: false },
      ] }] }],
      summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });
    expect(dispatchReadingFor(r, 'p', 'feature/skill')).toEqual(
      refusal('branch-foreign', 'feature/skill', 'feature/skill is not startable here: it lives in quatico-solutions/agent-skills'),
    );
    expect(startableBranches(r, 'p', new Set())).toEqual(['feature/here']);
    expect(dispatchReadingFor(r, 'p')).toEqual({ kind: 'branch', branch: 'feature/here' });
  });

  it('refuses a foreign branch as branch-foreign in every state its own host can give it, and never offers it (#3762)', () => {
    for (const state of ['merged', 'unknown', 'open'] as const) {
      const r = FleetReadingSchema.parse({
        main: 'main', head: 'abc1234',
        plans: [{ file: '2026-11-02-p.md', phase: 'approved', slices: [{ name: 'w', verdict: 'eligible', branches: [
          { branch: 'feature/skill', state, foreign_repo: 'other/repo', waits_on: [], held: false, deferred: false, claimed: '', ref_held: false },
        ] }] }],
        summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
      });
      expect(dispatchReadingFor(r, 'p', 'feature/skill')).toEqual(
        refusal('branch-foreign', 'feature/skill', 'feature/skill is not startable here: it lives in other/repo'),
      );
      expect(startableBranches(r, 'p', new Set())).toEqual([]);
    }
  });

  it('names another repository where the foreign row carries none, and a foreign prerequisite by its repository', () => {
    const r = FleetReadingSchema.parse({
      main: 'main', head: 'abc1234',
      plans: [{ file: '2026-11-02-p.md', phase: 'approved', slices: [{ name: 'w', verdict: 'eligible', branches: [
        { branch: 'feature/skill', state: 'foreign', waits_on: [], held: false, deferred: false, claimed: '', ref_held: false },
        { branch: 'feature/next', state: 'waiting', waits_on: ['feature/skill', 'feature/here'], waits_foreign: { 'feature/skill': 'other/repo' }, held: false, deferred: false, claimed: '', ref_held: false },
      ] }] }],
      summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });
    expect(dispatchReadingFor(r, 'p', 'feature/skill')).toEqual(
      refusal('branch-foreign', 'feature/skill', 'feature/skill is not startable here: it lives in another repository'),
    );
    expect(dispatchReadingFor(r, 'p', 'feature/next')).toEqual(
      refusal('branch-not-startable', 'feature/next', 'feature/next is not startable: it is held on feature/skill in other/repo and feature/here'),
    );
  });
});

describe('dispatchReadingForPulses — the start reading over a partial pulse', () => {
  const read = (slugs: string[]) =>
    FleetReadingSchema.parse({
      main: 'main', head: 'abc1234',
      plans: slugs.map((slug) => ({
        file: `2026-11-21-${slug}.md`,
        phase: 'approved',
        slices: [{ name: 'w', verdict: 'eligible', branches: [{ branch: `feature/${slug}`, state: 'open', waits_on: [], held: false, deferred: false, claimed: '', ref_held: false }] }],
      })),
      summary: { plans: slugs.length, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });
  const detail = 'the fleet scan has not reached plan p yet; ask again after the scan finishes';

  it('refuses pulse-partial where neither the partial pulse nor the last finished one lists the plan', () => {
    expect(dispatchReadingForPulses(read(['other']), false, null, 'p')).toEqual({ kind: 'pulse-partial', detail });
    expect(dispatchReadingForPulses(read(['other']), false, read(['another']), 'p', 'feature/p')).toEqual({
      kind: 'branch-refused', reason: 'pulse-partial', branch: 'feature/p', detail,
    });
  });

  it('reads the last finished pulse where it lists the plan', () => {
    expect(dispatchReadingForPulses(read(['other']), false, read(['p']), 'p')).toEqual({ kind: 'branch', branch: 'feature/p' });
    expect(dispatchReadingForPulses(read(['other']), false, read(['p']), 'p', 'feature/p')).toEqual({ kind: 'branch', branch: 'feature/p' });
  });

  it('answers as today for a complete pulse without the plan, and for no pulse', () => {
    expect(dispatchReadingForPulses(read(['other']), true, read(['p']), 'p')).toEqual({ kind: 'no-reading' });
    expect(dispatchReadingForPulses(read(['other']), true, read(['p']), 'p', 'feature/p')).toEqual({
      kind: 'branch-refused', reason: 'no-pulse-reading', branch: 'feature/p', detail: 'the pulse holds no dispatchable reading of plan p',
    });
    expect(dispatchReadingForPulses(null, false, read(['p']), 'p')).toEqual({ kind: 'no-reading' });
  });

  it('answers as dispatchReadingFor over the live pulse where it lists the plan', () => {
    const live = read(['p']);
    expect(dispatchReadingForPulses(live, false, null, 'p')).toEqual(dispatchReadingFor(live, 'p'));
  });
});
