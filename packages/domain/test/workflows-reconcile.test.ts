import { describe, it, expect } from 'vitest';
import { type PlanDrift, type SprintDrift } from '../src/workflows/index.ts';
import { reconcile, type ReconcilePlanReadings } from '../src/workflows/reconcile.ts';
import { decided, refused } from '../src/workflows/decision.ts';

/**
 * A plan with nothing wrong with it.
 *
 * Every drift is opted INTO, so a test naming one condition is a test about
 * that condition — the same reason `workflows-reap.test.ts` defaults `hasLog`
 * to false.
 */
const plan = (over: Partial<PlanDrift> = {}): PlanDrift => ({
  slug: 'a-plan',
  phaseSymlinkDrift: false,
  mergedNotDelivered: false,
  concurrentDelivery: false,
  attention: '',
  deliveredNotReleased: false,
  ...over,
});

const sprint = (over: Partial<SprintDrift> = {}): SprintDrift => ({
  slug: 'a-sprint',
  members: ['a-plan'],
  staleTally: [],
  shippedRelease: '',
  ...over,
});

const estate = (over: Partial<ReconcilePlanReadings> = {}): ReconcilePlanReadings => ({
  plans: [plan()],
  sprints: [sprint()],
  ...over,
});

describe('reconcile — a scope naming nothing is refused', () => {
  it('refuses a plan scope no reading holds, rather than answering empty', () => {
    const out = reconcile(estate(), { kind: 'plan', slug: 'no-such' });
    expect(refused(out)).toBe(true);
    if (!refused(out)) return;
    expect(out.reason).toBe('no-such-plan');
    expect(out.workflow).toBe('reconcile');
  });

  it('refuses a sprint scope no reading holds', () => {
    const out = reconcile(estate(), { kind: 'sprint', slug: 'no-such' });
    expect(refused(out)).toBe(true);
    if (!refused(out)) return;
    expect(out.reason).toBe('no-such-sprint');
  });

  it('says WHY an empty answer would have been wrong, for the person reading it', () => {
    const out = reconcile(estate(), { kind: 'plan', slug: 'no-such' });
    if (!refused(out)) throw new Error('expected a refusal');
    expect(out.detail).toContain('no-such');
    expect(out.detail).toContain('nothing has drifted');
  });

  // The workspace scope names nothing, so it can never be refused — and an
  // estate with no plans at all is a legitimately empty answer rather than a
  // scope that failed to resolve.
  it('never refuses the workspace scope, which names nothing to miss', () => {
    const out = reconcile(estate({ plans: [], sprints: [] }), { kind: 'workspace' });
    expect(decided(out)).toBe(true);
  });
});

describe('reconcile — the three scopes answer differently for one estate', () => {
  const wide = estate({
    plans: [plan({ mergedNotDelivered: true }), plan({ slug: 'other-plan', attention: 'no phase' })],
    sprints: [sprint({ members: ['a-plan'], shippedRelease: 'v2.13.0' })],
  });

  it('reports one plan’s drift at a plan scope and not the estate’s', () => {
    const out = reconcile(wide, { kind: 'plan', slug: 'a-plan' });
    if (!decided(out)) throw new Error('expected a decision');
    expect(out.detail.findings.map((f) => f.subject)).toEqual(['a-plan']);
  });

  it('reports the sprint’s own facts plus its members’, and no others', () => {
    const out = reconcile(wide, { kind: 'sprint', slug: 'a-sprint' });
    if (!decided(out)) throw new Error('expected a decision');
    const kinds = out.detail.findings.map((f) => f.kind);
    expect(kinds).toContain('merged-not-delivered'); // its member plan's
    expect(kinds).toContain('sprint-outlived-release'); // the sprint's own
    expect(kinds).not.toContain('needs-attention'); // the non-member plan's
  });

  // The property the plan states: a scope is not a filter over one output. If
  // it were, the three answers would be subsets of one list and this would hold
  // by construction — the sprint's own findings are what break that.
  it('gives the sprint scope a finding no plan scope can reach', () => {
    const perPlan = reconcile(wide, { kind: 'plan', slug: 'a-plan' });
    const perSprint = reconcile(wide, { kind: 'sprint', slug: 'a-sprint' });
    if (!decided(perPlan) || !decided(perSprint)) throw new Error('expected decisions');
    expect(perPlan.detail.findings.map((f) => f.kind)).not.toContain('sprint-outlived-release');
    expect(perSprint.detail.findings.map((f) => f.kind)).toContain('sprint-outlived-release');
  });
});

describe('reconcile — each plan drift names its own repair', () => {
  const only = (over: Partial<PlanDrift>) => {
    const out = reconcile(estate({ plans: [plan(over)] }), { kind: 'plan', slug: 'a-plan' });
    if (!decided(out)) throw new Error('expected a decision');
    return out.detail.findings;
  };

  it('reports a plan whose phase and index symlink disagree', () => {
    const [f] = only({ phaseSymlinkDrift: true });
    expect(f?.kind).toBe('phase-symlink-drift');
    expect(f?.repair).toBe('/plot-reconcile --plan a-plan');
    expect(f?.blocking).toBe(true);
  });

  // Two plans mid-delivery is a collision a person resolves — naming a command
  // would be naming one of the two, which is the judgement this does not make.
  it('reports a concurrent delivery and offers no command', () => {
    const [f] = only({ concurrentDelivery: true });
    expect(f?.kind).toBe('concurrent-delivery');
    expect(f?.repair).toBe('');
    expect(f?.blocking).toBe(true);
  });

  it('reports a delivered plan whose release is tagged, and names the release', () => {
    const [f] = only({ deliveredNotReleased: true });
    expect(f?.kind).toBe('delivered-not-released');
    expect(f?.repair).toBe('/plot-release a-plan');
  });

  // What the scan could not parse is carried through as the evidence, never
  // summarised: the sentence is the half a person acts on.
  it('carries the scan’s own words for a plan needing attention', () => {
    const [f] = only({ attention: 'no State: field' });
    expect(f?.kind).toBe('needs-attention');
    expect(f?.evidence).toBe('no State: field');
  });
});

describe('reconcile — what blocks a delivery', () => {
  it('counts the blocking findings so a gate asks one field', () => {
    const out = reconcile(
      estate({ plans: [plan({ mergedNotDelivered: true, attention: 'no phase' })] }),
      { kind: 'plan', slug: 'a-plan' },
    );
    if (!decided(out)) throw new Error('expected a decision');
    expect(out.detail.blocking).toBe(2);
  });

  it('orders blocking findings first, whatever order they were read in', () => {
    const out = reconcile(
      estate({
        plans: [plan({ mergedNotDelivered: true })],
        sprints: [sprint({ shippedRelease: 'v2.13.0' })],
      }),
      { kind: 'sprint', slug: 'a-sprint' },
    );
    if (!decided(out)) throw new Error('expected a decision');
    const flags = out.detail.findings.map((f) => f.blocking);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
  });

  // A sprint's own drift is a report, never a gate: a shipped release says the
  // sprint's window passed, not that its work is done, so a person closes it.
  it('never blocks on a sprint’s own drift', () => {
    const out = reconcile(
      estate({ sprints: [sprint({ shippedRelease: 'v2.13.0', staleTally: ['an item'] })] }),
      { kind: 'sprint', slug: 'a-sprint' },
    );
    if (!decided(out)) throw new Error('expected a decision');
    expect(out.detail.blocking).toBe(0);
    expect(out.detail.findings.length).toBe(2);
  });

  it('clears with no findings where nothing has drifted', () => {
    const out = reconcile(estate(), { kind: 'plan', slug: 'a-plan' });
    if (!decided(out)) throw new Error('expected a decision');
    expect(out.detail.findings).toEqual([]);
    expect(out.detail.blocking).toBe(0);
  });

  it('clears a sprint scope whose sprint has no stale tally and no shipped release', () => {
    const out = reconcile(estate(), { kind: 'sprint', slug: 'a-sprint' });
    if (!decided(out)) throw new Error('expected a decision');
    expect(out.detail.findings).toEqual([]);
  });
});


describe('reconcile — it performs nothing', () => {
  it('carries no write at any scope', () => {
    const drifted = estate({ plans: [plan({ mergedNotDelivered: true })], sprints: [sprint({ shippedRelease: 'v2.13.0' })] });
    for (const scope of [
      { kind: 'workspace' } as const,
      { kind: 'plan', slug: 'a-plan' } as const,
      { kind: 'sprint', slug: 'a-sprint' } as const,
    ]) {
      const out = reconcile(drifted, scope);
      if (!decided(out)) throw new Error('expected a decision');
      expect(out.writes).toEqual([]);
    }
  });
});
