import { describe, it, expect } from 'vitest';
import { approvalArm } from '../src/rules/approval-arm.ts';
import {
  approve,
  decided,
  refused,
  type ApproveInput,
  type ApproveReadings,
  type Write,
} from '../src/workflows/index.ts';
import { planShape } from '../src/rules/plan-shape.ts';
import { planDomain } from '../src/rules/plan-domain.ts';
import type { ShapeReading } from '../src/rules/shape-reading.ts';
import {
  approve as transitionApprove,
  isRefusal as isTransitionRefusal,
} from '../src/transitions/plan.ts';

/**
 * A plan that approves cleanly, which each test spoils in exactly one way.
 *
 * Built as a whole rather than assembled per test: a refusal proven against a
 * bespoke reading proves the refusal fires for that reading, not that it fires
 * for a plan which would otherwise have been approved.
 */
const ready = (over: Partial<ApproveReadings> = {}): ApproveReadings => ({
  slug: 'a-plan',
  file: 'docs/plans/2026-08-30-a-plan.md',
  parsed: true,
  phase: 'draft',
  review: 'pr',
  impl: 'own-branches',
  branches: ['feature/one', 'feature/two'],
  sprint: '',
  sprintFile: '',
  approvedRecord: '',
  pr: { number: 42, state: 'OPEN', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
  shape: { gates: 'off' },
  ...over,
});

/**
 * The approver's side, which each test varies in one way.
 *
 * `people` declares the default `who`, so a test saying nothing about the
 * reviewer tests the gate it means to rather than the reviewer gate.
 */
const on = (over: Partial<ApproveInput> = {}): ApproveInput => ({
  on: '2026-08-30',
  who: 'jwloka',
  channel: 'in-session',
  people: ['jwloka', 'eins78'],
  ...over,
});
const kinds = (writes: readonly Write[]) => writes.map((w) => w.kind);

describe('approve — an unnamed slice', () => {
  const named = [{ name: 'A slice', branches: [{ branch: 'feature/one' }] }];
  const unnamed = [{ name: '', branches: [{ branch: 'feature/nameless' }] }];

  it('refuses a plan naming a branch under no heading, and names the branch', () => {
    const out = approve(ready({ slices: unnamed }), on());
    expect(refused(out) && out.reason).toBe('slice-unnamed');
    expect(refused(out) && out.detail).toContain("'feature/nameless'");
    expect(refused(out) && out.detail).toContain(
      "add '### <name> (Branch: feature/nameless)' above it under '## Slices'",
    );
  });

  it('WRITES NOTHING when it refuses — the plan is left exactly as it was found', () => {
    const out = approve(ready({ slices: unnamed }), on());
    expect(decided(out)).toBe(false);
    expect(out).not.toHaveProperty('writes');
  });

  it('refuses a DEFERRED branch under no heading, which can return to the queue', () => {
    const deferred = [{ name: '', branches: [{ branch: 'feature/given-up', deferred: true }] }];
    const out = approve(ready({ slices: deferred }), on());
    expect(refused(out) && out.reason).toBe('slice-unnamed');
    expect(refused(out) && out.detail).toContain("'feature/given-up'");
  });

  it('refuses before the review channel, so every channel reports the real defect', () => {
    const out = approve(ready({ slices: unnamed, review: 'in-session' }), on());
    expect(refused(out) && out.reason).toBe('slice-unnamed');
  });

  it('refuses an already-approved plan that holds one, rather than repairing it', () => {
    const out = approve(ready({ slices: unnamed, phase: 'approved' }), on());
    expect(refused(out) && out.reason).toBe('slice-unnamed');
  });

  it('approves a plan whose every branch sits under a heading', () => {
    const out = approve(ready({ slices: named }), on());
    expect(decided(out)).toBe(true);
  });

  it('approves when no slices were read at all — absent is not false', () => {
    const out = approve(ready(), on());
    expect(decided(out)).toBe(true);
  });

  it('approves a plan that names no branch at all', () => {
    const out = approve(ready({ slices: [], branches: [] }), on());
    expect(decided(out)).toBe(true);
  });
});

describe('approve — the refusals, each without a repository', () => {
  it('refuses a slug no plan file matched', () => {
    const out = approve(ready({ file: '' }), on());
    expect(refused(out) && out.reason).toBe('plan-not-found');
  });

  it('refuses a file the parser could not read, rather than guessing', () => {
    const out = approve(ready({ parsed: false }), on());
    expect(refused(out) && out.reason).toBe('plan-unparseable');
  });

  it.each(['delivered', 'released'])('refuses a plan already %s', (phase) => {
    const out = approve(ready({ phase }), on());
    expect(refused(out) && out.reason).toBe('state-terminal');
  });

  it.each(['NONE', ''])('refuses a phase it cannot read (%s)', (phase) => {
    const out = approve(ready({ phase }), on());
    expect(refused(out) && out.reason).toBe('state-unreadable');
  });

  it('refuses a phase it does not recognise', () => {
    const out = approve(ready({ phase: 'rejected' }), on());
    expect(refused(out) && out.reason).toBe('state-wrong');
  });

  it('refuses a ballot review — the tally is the approval, not a named reviewer', () => {
    const out = approve(ready({ review: 'ballot' }), on());
    expect(refused(out) && out.reason).toBe('review-human');
  });

  it('refuses an in-session review that names no reviewer', () => {
    const out = approve(ready({ review: 'in-session' }), on({ who: '' }));
    expect(refused(out) && out.reason).toBe('review-human');
    expect(refused(out) && out.detail).toContain('--who');
  });

  it('refuses an in-session review whose reviewer is whitespace', () => {
    const out = approve(ready({ review: 'in-session' }), on({ who: '   ' }));
    expect(refused(out) && out.reason).toBe('review-human');
  });

  it('refuses an in-session reviewer the People key never declared', () => {
    const out = approve(ready({ review: 'in-session' }), on({ who: 'someone-else' }));
    expect(refused(out) && out.reason).toBe('reviewer-undeclared');
    expect(refused(out) && out.detail).toContain('People');
  });

  // Catches a membership test written `people.length === 0 || includes(who)`.
  it('refuses a named in-session reviewer when the project declares nobody', () => {
    const out = approve(ready({ review: 'in-session' }), on({ who: 'jwloka', people: [] }));
    expect(refused(out) && out.reason).toBe('reviewer-undeclared');
  });

  it('refuses an unrecognised review channel rather than treating it as pr', () => {
    const out = approve(ready({ review: 'two-thumbs' }), on());
    expect(refused(out) && out.reason).toBe('review-unrecognised');
    // The detail is the argument: defaulting would approve a plan nobody
    // discussed, with a commit indistinguishable from a legitimate one.
    expect(refused(out) && out.detail).toContain("treating it as 'pr'");
  });

  it('refuses a closed plan PR', () => {
    const out = approve(ready({ pr: { number: 42, state: 'CLOSED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on());
    expect(refused(out) && out.reason).toBe('pr-closed');
  });

  it('refuses when the host holds no PR for the branch', () => {
    const out = approve(ready({ pr: { number: 0, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on());
    expect(refused(out) && out.reason).toBe('pr-absent');
  });

  it('refuses pr-merge-unnamed ahead of pr-absent where a merge added the plan and the host named no PR', () => {
    const out = approve(ready({
      pr: { number: 0, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan', unnamedMerge: { sha: '1d814d0a1', via: 'commit' } },
    }), on());
    expect(refused(out) && out.reason).toBe('pr-merge-unnamed');
    expect(refused(out) && out.detail).toContain('1d814d0a1');
  });
});

describe('approve — a decision names every write', () => {
  it('names the merge, the phase, the record, a hold per branch, the commit and the push', () => {
    const out = approve(ready(), on());
    expect(decided(out) && kinds(out.writes)).toEqual([
      'pr-merge',
      'plan-phase',
      'plan-record',
      'hold-clear',
      'hold-clear',
      'commit',
      'push',
    ]);
  });

  it('takes a draft PR out of draft BEFORE merging — the reverse cannot exist', () => {
    const out = approve(ready({ pr: { number: 42, state: 'OPEN', draft: true, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on());
    expect(decided(out) && kinds(out.writes).slice(0, 2)).toEqual(['pr-ready', 'pr-merge']);
  });

  it('clears the hold for every branch the plan names, and no other', () => {
    const out = approve(ready({ branches: ['feature/one', 'feature/two'] }), on());
    const holds = decided(out) ? out.writes.filter((w) => w.kind === 'hold-clear') : [];
    expect(holds).toEqual([
      { kind: 'hold-clear', branch: 'feature/one' },
      { kind: 'hold-clear', branch: 'feature/two' },
    ]);
  });

  // `who` goes in verbatim. A PR review never tests it against `people` — only
  // the in-session arm does — so a display name is still recordable here.
  it('records the date, the approver and the PR the approval rode on', () => {
    const out = approve(ready(), on({ who: 'Jan Wloka' }));
    const record = decided(out) && out.writes.find((w) => w.kind === 'plan-record');
    expect(record).toEqual({
      kind: 'plan-record',
      file: 'docs/plans/2026-08-30-a-plan.md',
      field: 'Approved',
      value: '2026-08-30, Jan Wloka, plan-PR #42 merged',
    });
  });

  it('stages only the plan, the hold and the sprint file — never everything', () => {
    const out = approve(ready({ sprint: 'a-sprint', sprintFile: 'docs/sprints/W35-a-sprint.md' }), on());
    const commit = decided(out) && out.writes.find((w) => w.kind === 'commit');
    expect(commit && commit.kind === 'commit' && commit.paths).toEqual([
      'docs/plans/2026-08-30-a-plan.md',
      '.plot/hold',
      'docs/sprints/W35-a-sprint.md',
    ]);
  });

  it('stages no hold file for a plan naming no branches', () => {
    const out = approve(ready({ branches: [] }), on());
    const commit = decided(out) && out.writes.find((w) => w.kind === 'commit');
    expect(commit && commit.kind === 'commit' && commit.paths).toEqual([
      'docs/plans/2026-08-30-a-plan.md',
    ]);
  });

  it('annotates the sprint item where a sprint file names the plan', () => {
    const out = approve(ready({ sprint: 'a-sprint', sprintFile: 'docs/sprints/W35-a-sprint.md' }), on());
    expect(decided(out) && out.writes).toContainEqual({
      kind: 'sprint-annotation',
      file: 'docs/sprints/W35-a-sprint.md',
      plan: 'a-plan',
      tick: false,
      pr: 42,
      branch: 'feature/one',
    });
  });

  it('annotates nothing where the plan is in a sprint no file names', () => {
    const out = approve(ready({ sprint: 'a-sprint', sprintFile: '' }), on());
    expect(decided(out) && kinds(out.writes)).not.toContain('sprint-annotation');
  });

  it('records an empty branch on the annotation for a plan naming none', () => {
    const out = approve(ready({ branches: [], sprint: 's', sprintFile: 'docs/sprints/s.md' }), on());
    const ann = decided(out) && out.writes.find((w) => w.kind === 'sprint-annotation');
    expect(ann && ann.kind === 'sprint-annotation' && ann.branch).toBe('');
  });
});

describe('approve — same branch, and the idempotent case', () => {
  it('merges nothing under `same branch` — that PR carries the implementation', () => {
    const out = approve(ready({ impl: 'same-branch' }), on());
    expect(decided(out) && kinds(out.writes)).not.toContain('pr-merge');
    expect(decided(out) && out.detail.sameBranch).toBe(true);
  });

  it('records `reviewed` rather than `merged` under `same branch`', () => {
    const out = approve(ready({ impl: 'same-branch' }), on());
    const record = decided(out) && out.writes.find((w) => w.kind === 'plan-record');
    expect(record && record.kind === 'plan-record' && record.value).toContain('reviewed');
  });

  it('pushes in place under `same branch`, not through a booking branch', () => {
    const out = approve(ready({ impl: 'same-branch' }), on());
    const push = decided(out) && out.writes.find((w) => w.kind === 'push');
    expect(push).toEqual({ kind: 'push', branch: '', onto: '' });
  });

  it('does not re-merge a PR the host already merged', () => {
    const out = approve(ready({ pr: { number: 42, state: 'MERGED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on());
    expect(decided(out) && kinds(out.writes)).not.toContain('pr-merge');
  });

  it('leaves an already-approved plan with nothing to write, and says so', () => {
    const out = approve(
      ready({
        phase: 'approved',
        branches: [],
        approvedRecord: '2026-08-29, Jan Wloka, plan-PR #42 merged',
        pr: { number: 42, state: 'MERGED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
      }),
      on(),
    );
    expect(decided(out) && out.writes).toEqual([]);
    expect(decided(out) && out.detail.alreadyRecorded).toBe(true);
  });

  it('still repairs the holds when the phase was already flipped', () => {
    const out = approve(
      ready({
        phase: 'approved',
        approvedRecord: '2026-08-29, Jan Wloka, plan-PR #42 merged',
        pr: { number: 42, state: 'MERGED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
      }),
      on(),
    );
    // The half-state this script exists to repair: phase flipped, holds left set.
    expect(decided(out) && kinds(out.writes)).toEqual(['hold-clear', 'hold-clear', 'commit', 'push']);
  });

  it('approves a Design plan — approving is its forward exit', () => {
    const out = approve(ready({ phase: 'design' }), on());
    expect(decided(out)).toBe(true);
  });

  it.each(['NONE', ''])('reads review %s as pr — a pre-Plot-2 plan on an idea branch', (review) => {
    const out = approve(ready({ review }), on());
    expect(decided(out)).toBe(true);
  });

  // An in-session plan carries no plan PR, so a workflow that still ran the PR
  // switch would refuse `pr-absent` for the plan's intended shape.
  it('approves in-session with no PR reading', () => {
    const out = approve(
      ready({
        review: 'in-session',
        pr: { number: 0, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'bug/a-plan' },
      }),
      on({ who: 'jwloka', channel: 'in-session' }),
    );
    expect(decided(out)).toBe(true);
    const written = decided(out) ? kinds(out.writes) : [];
    expect(written).not.toContain('pr-ready');
    expect(written).not.toContain('pr-merge');
    const record = decided(out) && out.writes.find((w) => w.kind === 'plan-record');
    expect(record && record.kind === 'plan-record' && record.value).toBe(
      '2026-08-30, jwloka, in-session',
    );
  });

  // A draft PR on the branch is still not read: the channel decides, not the host.
  it('skips the PR writes for an in-session plan whose branch happens to carry a draft PR', () => {
    const out = approve(
      ready({
        review: 'in-session',
        pr: { number: 7, state: 'OPEN', draft: true, hold: { kind: 'absent' as const }, branch: 'bug/a-plan' },
      }),
      on({ who: 'jwloka', channel: 'in-session' }),
    );
    const written = decided(out) ? kinds(out.writes) : [];
    expect(written).not.toContain('pr-ready');
    expect(written).not.toContain('pr-merge');
  });

  it('does not refuse an in-session plan for a closed PR on its branch', () => {
    const out = approve(
      ready({
        review: 'in-session',
        pr: { number: 7, state: 'CLOSED', draft: false, hold: { kind: 'absent' as const }, branch: 'bug/a-plan' },
      }),
      on({ who: 'jwloka', channel: 'in-session' }),
    );
    expect(decided(out)).toBe(true);
  });
});

/**
 * The two `approve` rules answer the same question in two places.
 *
 * `transitions/plan.ts` decides a state write; `workflows/approve.ts` decides
 * every write a script performs. Neither calls the other and nothing in the
 * board calls the workflow one yet, so this comparison is the only thing
 * holding the pair together: a change made in one file passes that file's own
 * tests and fails here.
 *
 * Declared duplication, in the tradition `docs/shell-and-domain.md` sets for
 * the shell corpus — the pair may differ, and a test says when it does.
 */
describe('the two approve rules agree about a reviewer', () => {
  const people = ['jwloka', 'eins78'];

  const bothAnswer = (review: string, who: string) => {
    const transition = transitionApprove(
      {
        slug: 'a-plan',
        phase: 'draft',
        review,
        approvedRecord: '',
        deliveredRecord: '',
        releasedRecord: '',
      },
      { on: '2026-08-30', who, channel: 'in-session', people, shape: { gates: 'off' }, arm: approvalArm({ phase: 'draft', review }, { gates: 'off' }) },
    );
    const workflow = approve(
      ready({
        review,
        pr: { number: 0, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'bug/a-plan' },
      }),
      { on: '2026-08-30', who, channel: 'in-session', people },
    );
    return {
      transition: isTransitionRefusal(transition) ? transition.reason : 'approved',
      workflow: refused(workflow) ? workflow.reason : 'approved',
    };
  };

  it.each([
    ['in-session', 'jwloka', 'approved'],
    ['in-session', 'nobody', 'reviewer-undeclared'],
    ['in-session', '', 'review-human'],
    ['in-session', '   ', 'review-human'],
    ['ballot', 'jwloka', 'review-human'],
  ])('%s with who=%o answers %s in both files', (review, who, expected) => {
    const { transition, workflow } = bothAnswer(review, who);
    expect(transition).toBe(expected);
    expect(workflow).toBe(expected);
  });
});

describe('approve — a batch PR carrying several plans', () => {
  const batch = {
    number: 1608,
    state: 'OPEN' as const,
    draft: true,
    hold: { kind: 'absent' as const },
    branch: 'idea/batch-plot-works-in-five-phases',
    carried: ['docs/plans/2026-10-12-the-board-has-three-tabs.md'],
  };

  it('merges the PR once and approves only the named plan, naming the plans the merge carries', () => {
    const out = approve(ready({ pr: batch }), on());
    expect(decided(out) && kinds(out.writes).filter((k) => k === 'pr-merge')).toEqual(['pr-merge']);
    const phases = decided(out) ? out.writes.filter((w) => w.kind === 'plan-phase') : [];
    expect(phases).toEqual([{ kind: 'plan-phase', file: 'docs/plans/2026-08-30-a-plan.md', phase: 'Approved' }]);
    expect(decided(out) && out.detail.carried).toEqual(batch.carried);
  });

  it('approves the second plan of a merged batch without merging again, and names no carried plan', () => {
    const out = approve(ready({ pr: { ...batch, state: 'MERGED', draft: false } }), on());
    expect(decided(out) && kinds(out.writes)).not.toContain('pr-merge');
    expect(decided(out) && kinds(out.writes)).toContain('plan-phase');
    expect(decided(out) && out.detail.carried).toEqual([]);
  });

  it('carries nothing for a PR that reported no other plan', () => {
    const out = approve(ready(), on());
    expect(decided(out) && out.detail.carried).toEqual([]);
  });

  it('refuses a plan two open PRs both change, before any write', () => {
    const rival = { number: 1609, file: 'docs/plans/2026-10-12-the-board-has-three-tabs.md', blob: 'riv' };
    const out = approve(ready({ pr: { ...batch, rivals: [rival] } }), on());
    expect(refused(out) && out.reason).toBe('pr-ambiguous');
    expect(refused(out) && out.detail).toContain('#1608, #1609');
  });

  it('keeps the review refusals ahead of the ambiguity', () => {
    const rival = { number: 1609, file: 'docs/plans/2026-10-12-the-board-has-three-tabs.md', blob: 'riv' };
    const out = approve(ready({ review: 'ballot', pr: { ...batch, rivals: [rival] } }), on());
    expect(refused(out) && out.reason).toBe('review-human');
  });

  it('proceeds silently on the named route when a rival carries an identical blob', () => {
    const rival = { number: 1609, file: 'docs/plans/2026-08-30-a-plan.md', blob: 'same' };
    const out = approve(ready({ pr: { ...batch, route: 'named' as const, blob: 'same', rivals: [rival] } }), on());
    expect(decided(out)).toBe(true);
  });

  it('refuses pr-copies-differ on the named route when a rival carries a different blob', () => {
    const rival = { number: 1609, file: 'docs/plans/2026-08-30-a-plan.md', blob: 'other' };
    const out = approve(ready({ pr: { ...batch, route: 'named' as const, blob: 'same', rivals: [rival] } }), on());
    expect(refused(out) && out.reason).toBe('pr-copies-differ');
    expect(refused(out) && out.detail).toContain('#1608');
    expect(refused(out) && out.detail).toContain('#1609');
  });
});

describe('approve — the plan-pr rule\'s own refusal passes through', () => {
  it('refuses pr-head-unheld ahead of plan-not-found', () => {
    const out = approve(ready({ file: '', pr: { number: 6, state: 'OPEN', draft: true, hold: { kind: 'absent' as const }, branch: 'idea/a-plan', refused: 'pr-head-unheld' } }), on());
    expect(refused(out) && out.reason).toBe('pr-head-unheld');
  });

  it('refuses pr-carries-no-plan ahead of plan-not-found', () => {
    const out = approve(ready({ file: '', pr: { number: 6, state: 'OPEN', draft: true, hold: { kind: 'absent' as const }, branch: 'idea/a-plan', refused: 'pr-carries-no-plan' } }), on());
    expect(refused(out) && out.reason).toBe('pr-carries-no-plan');
  });

  it('refuses pr-closed ahead of plan-not-found when a CLOSED named PR carries no file', () => {
    const out = approve(ready({ file: '', pr: { number: 6, state: 'CLOSED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on());
    expect(refused(out) && out.reason).toBe('pr-closed');
  });
});

describe('approve — a checkout copy that differs from the PR head', () => {
  it('refuses checkout-copy-differs rather than approving either copy', () => {
    const out = approve(
      ready({ pr: { number: 42, state: 'OPEN', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan', copies: { checkout: 'local text', head: 'pr text' } } }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('checkout-copy-differs');
    expect(refused(out) && out.detail).toContain('#42');
  });

  it('decides where the checkout copy and the PR head agree', () => {
    const out = approve(
      ready({ pr: { number: 42, state: 'OPEN', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan', copies: { checkout: 'same text', head: 'same text' } } }),
      on(),
    );
    expect(decided(out)).toBe(true);
  });
});

describe('approve — the person arm of a Design plan', () => {
  const design = (over: Partial<ApproveReadings> = {}) => ready({ phase: 'design', review: 'pr', ...over });

  it.each(['pr', 'NONE', ''])('refuses review-human with no reviewer on Review: %j', (review) => {
    const out = approve(design({ review }), on({ who: '' }));
    expect(refused(out) && out.reason).toBe('review-human');
    expect(refused(out) && out.detail).toContain('Design phase');
  });

  it('refuses a handle the People key never declared', () => {
    const out = approve(design(), on({ who: 'stranger' }));
    expect(refused(out) && out.reason).toBe('reviewer-undeclared');
  });

  it('still refuses with no reviewer after the plan PR merged', () => {
    const out = approve(design({ pr: { number: 42, state: 'MERGED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }), on({ who: '' }));
    expect(refused(out) && out.reason).toBe('review-human');
  });

  // The pin to the PR head is the bundle's (`entry/approve.ts`), proven in
  // test/reconcile/approve.test.ts; the domain write names the PR alone.
  it('merges an open plan PR and records the channel in-session', () => {
    const out = approve(design(), on());
    expect(decided(out)).toBe(true);
    const writes = decided(out) ? out.writes : [];
    expect(writes).toContainEqual({ kind: 'pr-merge', pr: 42, deleteBranch: true });
    expect(writes).toContainEqual({
      kind: 'plan-record',
      file: 'docs/plans/2026-08-30-a-plan.md',
      field: 'Approved',
      value: '2026-08-30, jwloka, in-session',
    });
  });

  it('keeps a Draft plan on Review: pr on the plain pr arm', () => {
    const out = approve(ready({ phase: 'draft', review: 'pr' }), on({ who: '' }));
    expect(decided(out)).toBe(true);
  });

  it('refuses an unrecognised review on a Design plan rather than treating it as pr', () => {
    const out = approve(design({ review: 'vote' }), on());
    expect(refused(out) && out.reason).toBe('review-unrecognised');
  });

  it('keeps a ballot Design plan refused review-human', () => {
    const out = approve(design({ review: 'ballot' }), on());
    expect(refused(out) && out.reason).toBe('review-human');
    expect(refused(out) && out.detail).toContain('ballot');
  });

  it('does not depend on the Approved record: a plan with and without one refuses alike', () => {
    for (const approvedRecord of ['', '2026-10-01, jwloka, in-session']) {
      const out = approve(design({ approvedRecord }), on({ who: '' }));
      expect(refused(out) && out.reason).toBe('review-human');
    }
  });
});

describe('approve — a slice on the plan PR\'s own branch', () => {
  const merged = { number: 42, state: 'MERGED' as const, draft: false, hold: { kind: 'absent' as const }, branch: 'feature/one' };
  const detail = "slice feature/one is the plan PR's head branch (#42); its merge reads as this slice landing.";

  it('refuses a slice on the merged plan PR\'s branch, with no writes', () => {
    const out = approve(ready({ pr: merged }), on());
    expect(refused(out) && out.reason).toBe('slice-on-plan-branch');
    expect(refused(out) && out.detail).toBe(detail);
    expect(out).not.toHaveProperty('writes');
  });

  it('passes the same plan under `same branch`, where the plan PR is the implementation PR', () => {
    const out = approve(ready({ impl: 'same-branch', pr: merged }), on());
    expect(decided(out)).toBe(true);
  });

  it('passes a plan whose slices name another branch than the plan PR\'s', () => {
    const out = approve(ready({ pr: { ...merged, hold: { kind: 'absent' as const }, branch: 'docs/a-plan' } }), on());
    expect(decided(out)).toBe(true);
  });

  it('refuses an open plan PR whose head is a slice branch before the pr-merge write', () => {
    const out = approve(ready({ pr: { ...merged, state: 'OPEN', draft: true } }), on());
    expect(refused(out) && out.reason).toBe('slice-on-plan-branch');
    expect(out).not.toHaveProperty('writes');
  });

  it('outranks a checkout copy that differs from the PR head', () => {
    const out = approve(
      ready({ pr: { ...merged, state: 'OPEN', copies: { checkout: 'local', head: 'pushed' } } }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('slice-on-plan-branch');
  });

  it('refuses an in-session plan whose adding merge\'s PR names a slice branch', () => {
    const out = approve(ready({ review: 'in-session', pr: merged }), on());
    expect(refused(out) && out.reason).toBe('slice-on-plan-branch');
    expect(out).not.toHaveProperty('writes');
  });

  it('approves an in-session plan whose commit answer was unaskable, which leaves the branch unnamed', () => {
    const out = approve(
      ready({ review: 'in-session', pr: { number: 0, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: '' } }),
      on(),
    );
    expect(decided(out)).toBe(true);
  });
});

describe('approve — the shape reading', () => {
  const JUROR = 'shape-r2-shape-and-slices.md';
  const letters = (author: string, juror: string) => ({
    author: author as 'V',
    juror: { juror: 'letter' as const, letter: juror as 'V', round: 2, file: JUROR },
    slices: [],
  });
  const disputed = (gates: 'on' | 'disagree' | 'all' = 'disagree') =>
    ({ gates, reading: letters('V', 'O'), head: '1a2b3c4d5e6f' }) as const;

  it('refuses a disputed draft pr plan under disagree with an empty who, naming both letters', () => {
    const out = approve(ready({ shape: disputed() }), on({ who: '' }));
    expect(refused(out) && out.reason).toBe('review-human');
    expect(refused(out) && out.detail).toContain('author V, juror O');
    expect(refused(out) && out.detail).toBe(
      "plan 'a-plan' reads author V, juror O on 1a2b3c4 — a person approves it. Name the reviewer with --who.",
    );
  });

  it('approves the same disputed plan with a declared who, and records the person', () => {
    const out = approve(ready({ shape: disputed() }), on({ who: 'eins78', channel: 'in-session' }));
    expect(decided(out)).toBe(true);
    const record = decided(out) ? out.writes.find((w) => w.kind === 'plan-record') : undefined;
    expect(record).toMatchObject({ value: '2026-08-30, eins78, in-session' });
  });

  it('refuses an undeclared handle on the disputed plan', () => {
    const out = approve(ready({ shape: disputed() }), on({ who: 'stranger' }));
    expect(refused(out) && out.reason).toBe('reviewer-undeclared');
  });

  it('approves the same plan under on with no who', () => {
    expect(decided(approve(ready({ shape: disputed('on') }), on({ who: '' })))).toBe(true);
  });

  it('refuses shape-gates-unrecognised naming the word and the six accepted', () => {
    const out = approve(ready({ shape: { gates: 'unrecognised', word: 'yes' } }), on());
    expect(refused(out) && out.reason).toBe('shape-gates-unrecognised');
    expect(refused(out) && out.detail).toContain("'yes'");
    expect(refused(out) && out.detail).toContain('on, true, disagree, all, off, false');
  });

  it('refuses an ambiguous newest round before any PR reading, naming round 3 for a newest round 2', () => {
    const files = ['shape-r2-a.md', 'shape-r2-b.md'];
    const out = approve(
      ready({
        shape: { gates: 'disagree', reading: { author: 'V', juror: { juror: 'ambiguous', round: 2, files }, slices: [] } },
        pr: { number: 42, state: 'CLOSED', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
      }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('shape-juror-ambiguous');
    expect(refused(out) && out.detail).toContain('shape-r2-a.md, shape-r2-b.md');
    expect(refused(out) && out.detail).toContain('from round 2');
    expect(refused(out) && out.detail).toContain('writes round 3');
  });

  it('refuses an unreadable juror letter, naming the file', () => {
    const out = approve(
      ready({
        shape: {
          gates: 'on',
          reading: { author: 'V', juror: { juror: 'unreadable', round: 2, file: JUROR, why: 'names no position' }, slices: [] },
        },
      }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('shape-juror-unreadable');
    expect(refused(out) && out.detail).toContain(JUROR);
    expect(refused(out) && out.detail).toContain('round 3');
  });

  it('refuses a shape before any PR refusal, so a closed PR is never the answer', () => {
    const out = approve(
      ready({
        shape: { gates: 'unrecognised', word: 'yes' },
        pr: { number: 42, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
      }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('shape-gates-unrecognised');
  });

  it('asks the slice name before the shape', () => {
    const out = approve(
      ready({ slices: [{ name: '', branches: [{ branch: 'feature/one' }] }], shape: { gates: 'unrecognised', word: 'yes' } }),
      on(),
    );
    expect(refused(out) && out.reason).toBe('slice-unnamed');
  });

  it('asks no juror refusal under off', () => {
    const files = ['shape-r2-a.md', 'shape-r2-b.md'];
    expect(decided(approve(ready({ shape: { gates: 'off' } }), on()))).toBe(true);
    // An off level carries no reading at all; the ambiguous reading is for the other levels.
    expect(refused(approve(ready({ shape: { gates: 'on', reading: { author: 'V', juror: { juror: 'ambiguous', round: 2, files }, slices: [] } } }), on()))).toBe(true);
  });

  describe('an H plan is refused', () => {
    const only = (author: string, gates: 'on' | 'disagree' | 'all' = 'on') =>
      ({ gates, reading: { author: author as 'H', juror: { juror: 'absent' as const }, slices: [] } }) as const;
    const pair = (author: string, juror: string, gates: 'on' | 'disagree' | 'all' = 'on') =>
      ({ gates, reading: letters(author, juror) }) as const;

    it('refuses a draft plan with Shape H under on, naming separate plans', () => {
      const out = approve(ready({ shape: pair('H', 'H') }), on());
      expect(refused(out) && out.reason).toBe('shape-h');
      expect(refused(out) && out.detail).toContain('author H, juror H');
      expect(refused(out) && out.detail).toContain('separate plans');
      expect(refused(out) && out.detail).toContain('/plot-idea');
      expect(refused(out) && out.detail).not.toContain('/plot-reslice');
    });

    it('refuses author V with juror H, naming the juror H and the round to re-run', () => {
      const out = approve(ready({ shape: pair('V', 'H', 'disagree') }), on({ who: '' }));
      expect(refused(out) && out.reason).toBe('shape-h');
      expect(refused(out) && out.detail).toContain('juror H');
      expect(refused(out) && out.detail).not.toContain('author H');
      expect(refused(out) && out.detail).toContain('writes round 3');
    });

    it.each(['NONE', 'UNKNOWN'])('refuses author %s with juror H', (author) => {
      const out = approve(ready({ shape: pair(author, 'H') }), on());
      expect(refused(out) && out.reason).toBe('shape-h');
      expect(refused(out) && out.detail).toContain('juror H');
    });

    it('refuses author H with no juror, naming the author H', () => {
      const out = approve(ready({ shape: only('H') }), on());
      expect(refused(out) && out.reason).toBe('shape-h');
      expect(refused(out) && out.detail).toContain('author H');
      expect(refused(out) && out.detail).not.toContain('juror H');
    });

    it.each(['disagree', 'all'] as const)('refuses author H under %s', (gates) => {
      const out = approve(ready({ shape: only('H', gates) }), on());
      expect(refused(out) && out.reason).toBe('shape-h');
    });

    it('refuses author H with a declared who, so the person arm does not lift it', () => {
      const out = approve(ready({ shape: only('H', 'disagree') }), on({ who: 'eins78' }));
      expect(refused(out) && out.reason).toBe('shape-h');
    });

    it('approves shape V with juror V', () => {
      expect(decided(approve(ready({ shape: pair('V', 'V') }), on()))).toBe(true);
    });

    it('approves shape H with Shape gates off', () => {
      expect(decided(approve(ready({ shape: { gates: 'off' } }), on()))).toBe(true);
    });

    it('refuses shape H with an unnamed branch as slice-unnamed', () => {
      const out = approve(
        ready({ slices: [{ name: '', branches: [{ branch: 'feature/one' }] }], shape: pair('H', 'H') }),
        on(),
      );
      expect(refused(out) && out.reason).toBe('slice-unnamed');
    });

    it('refuses author H with an ambiguous round as shape-juror-ambiguous', () => {
      const files = ['shape-r2-a.md', 'shape-r2-b.md'];
      const out = approve(
        ready({ shape: { gates: 'on', reading: { author: 'H', juror: { juror: 'ambiguous', round: 2, files }, slices: [] } } }),
        on(),
      );
      expect(refused(out) && out.reason).toBe('shape-juror-ambiguous');
    });

    it('refuses author H with an unreadable juror file as shape-juror-unreadable', () => {
      const out = approve(
        ready({
          shape: {
            gates: 'on',
            reading: { author: 'H', juror: { juror: 'unreadable', round: 2, file: JUROR, why: 'names no position' }, slices: [] },
          },
        }),
        on(),
      );
      expect(refused(out) && out.reason).toBe('shape-juror-unreadable');
    });

    it('does not refuse an approved plan whose juror reads H', () => {
      const out = approve(
        ready({ phase: 'approved', approvedRecord: '2026-08-29, jwloka, plan-PR #42 merged', shape: pair('V', 'H') }),
        on(),
      );
      expect(decided(out)).toBe(true);
    });

    it('refuses shape-h before any PR reading and writes nothing', () => {
      const out = approve(
        ready({ shape: pair('H', 'V'), pr: { number: 42, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } }),
        on(),
      );
      expect(refused(out) && out.reason).toBe('shape-h');
      expect(out).not.toHaveProperty('writes');
    });
  });

  describe('a slice letter follows the plan shape', () => {
    /** Branch lines `feature/s1`… under `## Slices`, each with the given annotation; `undefined` for none. */
    const sliceLines = (...notes: (string | undefined)[]) =>
      planShape(
        ['## Slices', '', ...notes.map((n, i) => `- \`feature/s${i + 1}\`${n === undefined ? '' : ` <!-- shape: ${n} -->`}`)].join('\n'),
      ).slices;
    const lettered = (gates: 'on' | 'disagree' | 'all', letter: string, notes: (string | undefined)[]) =>
      ({ gates, reading: { ...letters(letter, letter), slices: sliceLines(...notes) } }) as const;
    /** The readings of a plan whose parser names exactly the branches of `shape`'s slices. */
    const shaped = (shape: { gates: 'on' | 'disagree' | 'all'; reading: ShapeReading }, over: Partial<ApproveReadings> = {}) =>
      ready({ branches: shape.reading.slices.map((s) => s.branch), shape, ...over });
    const cases = [
      ['shape-i-slices', 'I', [undefined, undefined, undefined]],
      ['shape-slice-letter-on-i', 'I', ['A', undefined]],
      ['shape-slice-letter-invalid', 'V', ['V', undefined]],
      ['shape-slice-exception-not-first', 'V', [undefined, 'A']],
    ] as const;

    it('refuses an I plan with three slices under on, naming the merge to two', () => {
      const out = approve(shaped(lettered('on', 'I', [undefined, undefined, undefined])), on());
      expect(refused(out) && out.reason).toBe('shape-i-slices');
      expect(refused(out) && out.detail).toContain("plan 'a-plan'");
      expect(refused(out) && out.detail).toContain('merge the slices to two');
    });

    it.each(['on', 'disagree', 'all'] as const)('refuses each of the four under %s', (gates) => {
      for (const [reason, letter, notes] of cases) {
        const out = approve(shaped(lettered(gates, letter, [...notes])), on());
        expect(refused(out) && out.reason).toBe(reason);
      }
    });

    it('approves under off, which carries no shape reading', () => {
      expect(decided(approve(ready({ branches: ['feature/s1', 'feature/s2', 'feature/s3'], shape: { gates: 'off' } }), on()))).toBe(true);
    });

    it('refuses an I plan with three heading-format slices and no branch bullets as shape-i-slices', () => {
      const text = [
        '## Slices',
        '',
        '### One (Branch: feature/s1)',
        '',
        'Prose.',
        '',
        '### Two (Branch: feature/s2)',
        '',
        '### Three (Branch: feature/s3)',
      ].join('\n');
      const shape = { gates: 'on', reading: { ...letters('I', 'I'), slices: planShape(text).slices } } as const;
      expect(shape.reading.slices).toEqual([]);
      const out = approve(ready({ branches: ['feature/s1', 'feature/s2', 'feature/s3'], shape }), on());
      expect(refused(out) && out.reason).toBe('shape-i-slices');
      expect(refused(out) && out.detail).toContain('feature/s1, feature/s2, feature/s3');
    });

    it('approves a V plan with an A letter on its first slice', () => {
      expect(decided(approve(shaped(lettered('on', 'V', ['A', undefined])), on()))).toBe(true);
    });

    it('reads the juror letter where the author reads NONE', () => {
      const shape = { gates: 'on', reading: { ...letters('NONE', 'I'), slices: sliceLines(undefined, undefined, undefined) } } as const;
      const out = approve(shaped(shape), on());
      expect(refused(out) && out.reason).toBe('shape-i-slices');
    });

    it('does not refuse an approved I plan with three slices', () => {
      const out = approve(
        shaped(lettered('on', 'I', [undefined, undefined, undefined]), {
          phase: 'approved',
          approvedRecord: '2026-08-29, jwloka, plan-PR #42 merged',
        }),
        on(),
      );
      expect(decided(out)).toBe(true);
    });

    it('refuses an H plan with a bad slice letter as shape-h', () => {
      const out = approve(shaped(lettered('on', 'H', [undefined, 'V'])), on());
      expect(refused(out) && out.reason).toBe('shape-h');
    });

    it('refuses an unreadable juror file with a bad slice letter as shape-juror-unreadable', () => {
      const out = approve(
        ready({
          shape: {
            gates: 'on',
            reading: {
              author: 'I',
              juror: { juror: 'unreadable', round: 2, file: JUROR, why: 'names no position' },
              slices: sliceLines(undefined, undefined, undefined),
            },
          },
        }),
        on(),
      );
      expect(refused(out) && out.reason).toBe('shape-juror-unreadable');
    });

    it('refuses a slice letter before any PR reading, writes nothing, and a declared who does not lift it', () => {
      const out = approve(
        shaped(lettered('disagree', 'V', [undefined, 'A']), {
          pr: { number: 42, state: 'NONE', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' },
        }),
        on({ who: 'eins78' }),
      );
      expect(refused(out) && out.reason).toBe('shape-slice-exception-not-first');
      expect(out).not.toHaveProperty('writes');
    });

    it('counts only the branches the plan parser names, not file-path bullets under a slice', () => {
      const text = [
        '## Slices',
        '',
        '### One (Branch: feature/s1)',
        '',
        '- `feature/s1`',
        '  - `packages/domain/src/a.ts`',
        '  - `packages/domain/src/b.ts`',
        '  - `packages/board/src/c.ts` <!-- shape: A -->',
      ].join('\n');
      const shape = { gates: 'on', reading: { ...letters('I', 'I'), slices: planShape(text).slices } } as const;
      expect(shape.reading.slices.length).toBeGreaterThan(2);
      const out = approve(ready({ branches: ['feature/s1'], shape }), on());
      expect(decided(out)).toBe(true);
    });

    it('moves the first slice past file-path bullets to the first named branch', () => {
      const text = ['## Slices', '', '- `docs/plans/x.md`', '- `feature/s1` <!-- shape: A -->', '- `feature/s2`'].join('\n');
      const shape = { gates: 'on', reading: { ...letters('V', 'V'), slices: planShape(text).slices } } as const;
      const out = approve(ready({ branches: ['feature/s1', 'feature/s2'], shape }), on());
      expect(decided(out)).toBe(true);
    });
  });

  it('re-runs an approved plan with a disagreeing round as today', () => {
    const out = approve(
      ready({ phase: 'approved', approvedRecord: '2026-08-29, jwloka, plan-PR #42 merged', shape: disputed() }),
      on({ who: '' }),
    );
    expect(decided(out)).toBe(true);
  });
});

describe('approve — an O plan names its domain expert and examples', () => {
  const JUROR = 'shape-r2-shape-and-slices.md';
  const EXPERT = { expert: 'eins78', examples: true };
  /** A reading with the given letters, slice lines and domain record. */
  const reading = (
    author: string,
    juror: string,
    domain: { expert: string; examples: boolean } | undefined,
    slices: ShapeReading['slices'] = [],
  ): ShapeReading => ({
    author: author as 'V',
    juror: { juror: 'letter', letter: juror as 'V', round: 2, file: JUROR },
    slices,
    ...(domain === undefined ? {} : { domain }),
  });
  const shaped = (gates: 'on' | 'disagree' | 'all', r: ShapeReading, over: Partial<ApproveReadings> = {}) =>
    ready({ branches: r.slices.length > 0 ? r.slices.map((s) => s.branch) : ['feature/one', 'feature/two'], shape: { gates, reading: r, head: '1a2b3c4d5e' }, ...over });
  /** A PR reading that refuses on read, so a refusal before the PR proves no PR was read. */
  const unread = { pr: { number: 42, state: 'NONE' as const, draft: false, hold: { kind: 'absent' as const }, branch: 'idea/a-plan' } };

  it('refuses shape-o-expert-unnamed for an O plan under all with a declared who and no expert', () => {
    const out = approve(shaped('all', reading('O', 'O', { expert: '', examples: true })), on());
    expect(refused(out) && out.reason).toBe('shape-o-expert-unnamed');
    expect(refused(out) && out.detail).toContain('author O, juror O on 1a2b3c4');
    expect(refused(out) && out.detail).toContain('Domain expert:');
  });

  it('refuses shape-o-expert-unnamed for a reading with no domain record', () => {
    const out = approve(shaped('all', reading('O', 'O', undefined)), on());
    expect(refused(out) && out.reason).toBe('shape-o-expert-unnamed');
  });

  it('refuses shape-o-examples-absent for an O plan with an expert and no examples', () => {
    const out = approve(shaped('all', reading('O', 'O', { expert: 'eins78', examples: false })), on());
    expect(refused(out) && out.reason).toBe('shape-o-examples-absent');
    expect(refused(out) && out.detail).toContain('### Domain examples');
  });

  it('approves an O plan whose section holds one Scenario: line', () => {
    const text = '## Design\n\n### Domain examples\n\nScenario: a refund past 30 days\n';
    const domain = { expert: 'eins78', examples: planDomain(text).examples };
    expect(decided(approve(shaped('all', reading('O', 'O', domain)), on()))).toBe(true);
  });

  it('approves an O plan whose section holds one table row', () => {
    const text = '## Design\n\n### Domain examples\n\n| order | refund |\n';
    const domain = { expert: 'eins78', examples: planDomain(text).examples };
    expect(decided(approve(shaped('all', reading('O', 'O', domain)), on()))).toBe(true);
  });

  it('refuses review-human with the shape-o sentence for an empty who', () => {
    const out = approve(shaped('all', reading('O', 'O', EXPERT)), on({ who: '' }));
    expect(refused(out) && out.reason).toBe('review-human');
    expect(refused(out) && out.detail).toContain('author O, juror O on 1a2b3c4');
  });

  it.each(['on', 'disagree'] as const)('approves an agreed O plan with no expert under %s on the pr arm', (gates) => {
    const out = approve(shaped(gates, reading('O', 'O', undefined)), on({ who: '' }));
    expect(decided(out)).toBe(true);
  });

  it('takes the shape-disagree arm without the examples check under disagree', () => {
    const out = approve(shaped('disagree', reading('V', 'O', undefined)), on());
    expect(decided(out)).toBe(true);
  });

  it('refuses a V plan with an O slice letter under all and no expert', () => {
    const slices = [{ branch: 'feature/s1', shape: 'O' as const }, { branch: 'feature/s2' }];
    const out = approve(shaped('all', reading('V', 'V', undefined, slices)), on());
    expect(refused(out) && out.reason).toBe('shape-o-expert-unnamed');
    expect(refused(out) && out.detail).toContain('slice feature/s1 O');
  });

  it('refuses an H plan with an O slice letter as shape-h', () => {
    const slices = [{ branch: 'feature/s1', shape: 'O' as const }, { branch: 'feature/s2' }];
    const out = approve(shaped('all', reading('H', 'H', undefined, slices)), on());
    expect(refused(out) && out.reason).toBe('shape-h');
  });

  it('refuses a refused O plan before any PR reading and writes nothing', () => {
    const out = approve(shaped('all', reading('O', 'O', { expert: '', examples: false }), unread), on());
    expect(refused(out) && out.reason).toBe('shape-o-expert-unnamed');
    expect(out).not.toHaveProperty('writes');
    const out2 = approve(shaped('all', reading('O', 'O', { expert: 'eins78', examples: false }), unread), on());
    expect(refused(out2) && out2.reason).toBe('shape-o-examples-absent');
    expect(out2).not.toHaveProperty('writes');
  });

  it('does not refuse an approved O plan, which keeps its shape', () => {
    const out = approve(
      shaped('all', reading('O', 'O', undefined), { phase: 'approved', approvedRecord: '2026-08-29, jwloka, plan-PR #42 merged' }),
      on(),
    );
    expect(decided(out)).toBe(true);
  });

  it('answers the shape-o sentence from the transition for an empty who', () => {
    const out = transitionApprove(
      { slug: 'a-plan', phase: 'draft', review: 'pr', approvedRecord: '', deliveredRecord: '', releasedRecord: '' },
      { on: '2026-08-30', who: '', channel: '', people: ['jwloka'], shape: { gates: 'all', reading: reading('O', 'O', EXPERT), head: '1a2b3c4d' }, arm: 'person' },
    );
    expect(isTransitionRefusal(out) && out.reason).toBe('review-human');
    expect(isTransitionRefusal(out) && out.detail).toContain('author O, juror O on 1a2b3c4');
  });
});


describe('approve — a person holds the plan PR', () => {
  const held = (reason = 'waiting on the review') => ({
    kind: 'record' as const,
    record: { v: 1 as const, pr: 42, act: 'hold' as const, at: '2026-12-29T09:00:00Z', by: 'jwloka', reason },
  });
  const openPr = (hold: ApproveReadings['pr']['hold'], draft = false): ApproveReadings['pr'] => ({
    number: 42,
    state: 'OPEN',
    draft,
    hold,
    branch: 'idea/a-plan',
  });

  it('refuses person-hold for a held draft PR before any write, pr-ready included', () => {
    const out = approve(ready({ pr: openPr(held(), true) }), on());
    expect(refused(out) && out.reason).toBe('person-hold');
    expect(refused(out) && out.detail).toBe(
      "the plan PR for 'a-plan' (#42) is held by jwloka since 2026-12-29T09:00:00Z: waiting on the review",
    );
    expect(decided(out)).toBe(false);
  });

  it('ends the detail at the time where the hold names no reason', () => {
    const out = approve(ready({ pr: openPr(held('')) }), on());
    expect(refused(out) && out.detail).toBe("the plan PR for 'a-plan' (#42) is held by jwloka since 2026-12-29T09:00:00Z");
  });

  it('refuses pr-hold-unreadable for a record that does not read', () => {
    const out = approve(ready({ pr: openPr({ kind: 'unreadable' }) }), on());
    expect(refused(out) && out.reason).toBe('pr-hold-unreadable');
    expect(refused(out) && out.detail).toContain('does not read');
  });

  it('refuses pr-hold-unreadable where the store did not read: no answer is not "no hold"', () => {
    const out = approve(ready({ pr: openPr('unaskable') }), on());
    expect(refused(out) && out.reason).toBe('pr-hold-unreadable');
    expect(refused(out) && out.detail).toContain('could not be read');
  });

  it('merges a PR whose last act is a lift', () => {
    const lifted = { kind: 'record' as const, record: { ...held().record, act: 'lift' as const, reason: '' } };
    const out = approve(ready({ pr: openPr(lifted) }), on());
    expect(decided(out) && kinds(out.writes)).toContain('pr-merge');
  });

  it('approves an already merged plan PR whatever its hold record says', () => {
    const out = approve(ready({ pr: { ...openPr(held()), state: 'MERGED' } }), on());
    expect(decided(out) && kinds(out.writes)).toContain('plan-phase');
    expect(decided(out) && kinds(out.writes)).not.toContain('pr-merge');
  });

  it('approves an in-session plan and a same-branch plan whatever the record says', () => {
    for (const hold of [held(), 'unaskable' as const]) {
      const inSession = approve(ready({ review: 'in-session', pr: { ...openPr(hold), state: 'MERGED' } }), on());
      expect(decided(inSession)).toBe(true);
      const sameBranch = approve(ready({ impl: 'same-branch', pr: openPr(hold) }), on());
      expect(decided(sameBranch)).toBe(true);
    }
  });
});
