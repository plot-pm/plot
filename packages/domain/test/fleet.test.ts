import { describe, it, expect } from 'vitest';
import {
  BranchStateSchema,
  SliceVerdictSchema,
  BranchSchema,
  PlanSliceSchema,
  PlanSchema,
} from '../src/index.ts';

/**
 * The entity graph, specified where it now lives.
 *
 * These entities arrived by a MOVE, already exercised by the board's 53
 * importers, so the board's own suite — passing unedited — is the proof that
 * behaviour was preserved. What that suite cannot do is state the contract
 * from the domain's side: it reaches these shapes through the board's
 * re-exports, so it would still pass if the package resolved to something
 * subtly different.
 *
 * These tests read the package DIRECTLY, and they pin the properties the moved
 * prose argues for — chiefly the defaults, which exist so that a pulse from an
 * OLDER scan still validates. That is a compatibility promise, and a promise
 * with no test is a comment.
 */

/** The smallest branch the schema accepts — every defaulted field omitted. */
const bareBranch = { branch: 'feature/x', state: 'open', deferred: false, claimed: '' };

describe('the scan vocabularies are closed sets', () => {
  it('names the nine branch states and refuses a tenth', () => {
    expect(BranchStateSchema.options).toEqual([
      'open',
      'wip',
      'merged',
      'claimed',
      'deferred',
      'unknown',
      // The two read from a `waits:` annotation rather than from git. Both
      // replace `open` or `unknown` only, so a branch carrying work keeps the
      // state its work earned.
      'waiting',
      'blocked',
      // Read from the slice line: the branch lives in another repository.
      'foreign',
    ]);
    expect(BranchStateSchema.safeParse('abandoned').success).toBe(false);
  });

  it('keeps `unknown` apart from `open`, because one is a reading and one is not', () => {
    // The scan says `unknown` when the git host could not be asked. Reporting
    // such a branch as `open` counted merged work among the unfinished on
    // 2026-08-30 — a guess presented as an answer.
    expect(BranchStateSchema.safeParse('unknown').success).toBe(true);
    expect(BranchStateSchema.options).not.toEqual(
      expect.arrayContaining(['unasked', 'throttled']),
    );
  });

  it('names the five slice verdicts, `unapproved` and `empty` among them', () => {
    expect(SliceVerdictSchema.options).toEqual([
      'complete', 'eligible', 'blocked', 'unapproved', 'empty',
    ]);
    // `unapproved` is kept apart from `blocked` deliberately: blocked resolves
    // by merging work, this resolves by a person approving the plan.
    expect(SliceVerdictSchema.safeParse('unapproved').success).toBe(true);
    // `empty` is kept apart from BOTH, and by the same test: it resolves by
    // editing the plan — giving the heading a branch, or deleting it — which is
    // neither merging nor approving. It was `complete` until 2026-09-06, which
    // asserted finished work over a heading nobody had worked.
    expect(SliceVerdictSchema.safeParse('empty').success).toBe(true);
    expect(SliceVerdictSchema.safeParse('startable').success).toBe(false);
  });
});

describe('a branch from an older scan still validates', () => {
  it('accepts a branch carrying only its four required fields', () => {
    expect(BranchSchema.safeParse(bareBranch).success).toBe(true);
  });

  it('defaults every field a pre-field scan could not have reported', () => {
    const b = BranchSchema.parse(bareBranch);
    // Absent is the same answer these fields gave before they existed.
    expect(b.deferred_reason).toBe('');
    expect(b.local_dirty).toBe(false);
    expect(b.local_locked).toBe(false);
    expect(b.local_worktree).toBe('');
    expect(b.held).toBe(false);
    expect(b.ref_held).toBe(false);
    expect(b.local_ahead).toBe(0);
    expect(b.conflicts).toEqual([]);
    expect(b.conflicts_known).toBe(false);
    expect(b.changed_paths).toEqual([]);
  });

  it('defaults the two timing fields to null rather than to zero', () => {
    // `null` means the scan did not say. `0` would mean "just now", and a
    // freshly-changed branch is precisely what the board acts on.
    const b = BranchSchema.parse(bareBranch);
    expect(b.changed_ago_seconds).toBeNull();
    expect(b.changed_at).toBeNull();
  });

  it('carries the timing fields through when the scan does report them', () => {
    const b = BranchSchema.parse({ ...bareBranch, changed_ago_seconds: 42, changed_at: 1700000000 });
    expect(b.changed_ago_seconds).toBe(42);
    expect(b.changed_at).toBe(1700000000);
  });

  it('refuses a branch whose state is not one of the five', () => {
    expect(BranchSchema.safeParse({ ...bareBranch, state: 'nearly' }).success).toBe(false);
  });

  it('defaults waits_on to an empty list for a branch declaring none', () => {
    expect(BranchSchema.parse(bareBranch).waits_on).toEqual([]);
  });

  it('reads the old bare-string waits_on, both the empty and the named form', () => {
    // `.plot/state/last-pulse.json` persists the old shape until a fresh scan
    // overwrites it — a schema with no preprocess refuses the pulse of every
    // running board.
    expect(BranchSchema.parse({ ...bareBranch, waits_on: '' }).waits_on).toEqual([]);
    expect(BranchSchema.parse({ ...bareBranch, waits_on: 'bug/a' }).waits_on).toEqual(['bug/a']);
  });

  it('reads the array shape unchanged', () => {
    expect(BranchSchema.parse({ ...bareBranch, waits_on: ['bug/a', 'bug/b'] }).waits_on).toEqual([
      'bug/a',
      'bug/b',
    ]);
  });

  it('requires the fields that have no honest default', () => {
    // `branch` names the thing; there is no value that could stand in for it.
    expect(BranchSchema.safeParse({ state: 'open', deferred: false, claimed: '' }).success).toBe(false);
  });
});

describe('a slice is a verdict over branches', () => {
  it('requires a verdict — a slice with no verdict is not a slice', () => {
    expect(PlanSliceSchema.safeParse({ name: 'Moving', branches: [] }).success).toBe(false);
  });

  it('nests its branches through the branch schema', () => {
    const s = PlanSliceSchema.parse({ name: 'Moving', verdict: 'eligible', branches: [bareBranch] });
    // The defaults apply at any depth, which is what makes the graph — rather
    // than the top-level object — the compatibility promise.
    expect(s.branches[0].deferred_reason).toBe('');
  });

  it('rejects a branch that is invalid inside an otherwise valid slice', () => {
    expect(PlanSliceSchema.safeParse({
      name: 'Moving', verdict: 'eligible', branches: [{ ...bareBranch, state: 'bogus' }],
    }).success).toBe(false);
  });
});

describe('a plan is slices plus its own phase', () => {
  it('defaults the phase to empty, which renders as nothing rather than a guess', () => {
    const p = PlanSchema.parse({ file: 'docs/plans/x.md', slices: [] });
    expect(p.phase).toBe('');
  });

  it('carries the phase the helper normalized when there is one', () => {
    expect(PlanSchema.parse({ file: 'x.md', phase: 'approved', slices: [] }).phase).toBe('approved');
  });
});

/**
 * THE COMPATIBILITY PROMISE OF THE RENAME, asserted on BOTH inputs.
 *
 * `plot-fleet-scan.sh` is a separate process that ships separately and still
 * emits `waves`, so a board built from this package must read either spelling.
 * A test that feeds one and asserts about the other is the failure these cover:
 * each case parses its own input and the two results are compared directly.
 */
describe('a plan parses under either spelling', () => {
  const slice = { name: 'Reading', verdict: 'eligible', branches: [bareBranch] };

  it('reads the new `slices` and the old `waves` to the identical object', () => {
    const fromNew = PlanSchema.parse({ file: 'x.md', slices: [slice] });
    const fromOld = PlanSchema.parse({ file: 'x.md', waves: [slice] });
    expect(fromOld).toEqual(fromNew);
    // Not vacuous: both really did resolve the slice, rather than both being empty.
    expect(fromNew.slices).toHaveLength(1);
    expect(fromOld.slices[0].name).toBe('Reading');
  });

  it('carries NO `waves` out, under either input', () => {
    // The parsed plan speaks one vocabulary. `waves` was carried out as an
    // alias while the board's call sites moved across; they have moved, and
    // two names for one array is the defect this rename removes. The inbound
    // spelling is still accepted — that is the assertion above, and a
    // different mechanism.
    for (const input of [{ file: 'x.md', slices: [slice] }, { file: 'x.md', waves: [slice] }]) {
      const parsed = PlanSchema.parse(input);
      expect(parsed).not.toHaveProperty('waves');
      expect(parsed.slices).toHaveLength(1);
    }
  });

  it('prefers `slices` when a pulse somehow carries both', () => {
    const parsed = PlanSchema.parse({
      file: 'x.md', slices: [slice], waves: [{ ...slice, name: 'Stale' }],
    });
    expect(parsed.slices).toHaveLength(1);
    expect(parsed.slices[0].name).toBe('Reading');
  });

  it('still refuses a malformed slice under the legacy key', () => {
    // The fallback renames a key; it does not soften validation behind it.
    expect(PlanSchema.safeParse({ file: 'x.md', waves: 'not an array' }).success).toBe(false);
    expect(PlanSchema.safeParse({ file: 'x.md' }).success).toBe(false);
  });

  it('leaves a non-object alone for the schema to reject', () => {
    // The preprocessor must never be the thing that reports a type error.
    for (const notAPlan of [null, 'plan', 42, [] as unknown]) {
      expect(PlanSchema.safeParse(notAPlan).success).toBe(false);
    }
  });

  it('parses a whole plan in the legacy spelling, nested', () => {
    const plan = PlanSchema.parse({ file: 'docs/plans/x.md', waves: [slice] });
    expect(plan.slices[0].branches[0].local_ahead).toBe(0);
  });
});

describe('a plan composes the whole graph', () => {
  it('composes the whole graph in one parse', () => {
    const p = PlanSchema.parse({
      file: 'docs/plans/x.md', waves: [{ name: 'Moving', verdict: 'complete', branches: [bareBranch] }],
    });
    expect(p.phase).toBe('');
    expect(p.slices[0].branches[0].branch).toBe('feature/x');
    expect(p.slices[0].branches[0].deferred_reason).toBe('');
  });

  it('refuses a plan list that is not an array', () => {
    expect(PlanSchema.array().safeParse('not an array').success).toBe(false);
  });
});
