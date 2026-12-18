import { describe, it, expect } from 'vitest';
import {
  FleetReadingSchema, PlanSliceSchema, SliceVerdictSchema,
} from '../../src/contract/schema.ts';
import { tupleFromSlice, statusTone } from '../../src/app/lib/tuple-row.ts';

// The board's half of `an-eligible-wave-can-be-started`. The scan withholds
// `eligible` from a wave whose plan is not approved and says `unapproved`
// instead; these are the assertions that the payload survives the new word and
// that the row renders it without promoting it to an action.

describe('the fleet payload accepts the unapproved verdict', () => {
  // THE ONE THAT MATTERS MOST. `readBridge` runs `FleetReadingSchema.parse`
  // inside a try/catch that returns null on any failure — so a single
  // unrecognised verdict does not drop one wave, it discards the WHOLE pulse
  // and the board falls back to "waiting for its first scan". Shipping the
  // scan's new word without widening this enum would have blanked the board.
  it('parses a wave the scan reports as unapproved', () => {
    const parsed = PlanSliceSchema.safeParse({
      name: 'Worded', verdict: 'unapproved', branches: [],
    });
    expect(parsed.success).toBe(true);
  });

  it('keeps a whole pulse rather than discarding it for the new word', () => {
    const parsed = FleetReadingSchema.safeParse({
      main: 'main',
      head: 'abc1234',
      plans: [{
        file: '2026-08-27-a-draft.md',
        phase: 'draft',
        slices: [{ name: 'Worded', verdict: 'unapproved', branches: [] }],
      }],
      summary: {
        plans: 1, waves: 1, branches: 0, claimed: 0,
        eligible: 0, blocked: 0, deferred: 0,
      },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.plans[0].slices[0].verdict)
      .toBe('unapproved');
  });

  // Done-when 5, on the CONTRACT: the new state has its own word and did not
  // reuse `blocked`, which already means *an earlier wave has not landed*.
  //
  // FIVE SINCE 2026-09-06, and the count is still asserted rather than dropped:
  // it is what would notice a word being added by folding it into an existing
  // one. `empty` is the fifth, and it arrived for the same reason `unapproved`
  // did — a slice naming no branch read `complete`, which asserted finished
  // work over a heading nobody had worked.
  it('is a fourth word, not a reuse of blocked', () => {
    expect(SliceVerdictSchema.options).toContain('unapproved');
    expect(SliceVerdictSchema.options).toContain('blocked');
    expect(SliceVerdictSchema.options).toHaveLength(5);
  });
});

describe('an unapproved wave renders as unstartable', () => {
  const sliceFacts = (verdict: 'eligible' | 'unapproved') => ({
    name: 'Worded',
    plan: '2026-08-27-a-draft.md',
    verdict,
    branches: [{ branch: 'bug/from-a-draft', branchUrl: '' }],
    blockedBy: null,
    groupedCount: null,
    groupedWord: '',
    soleStatus: '',
    solePlan: null,
    outstanding: null,
    ageMinutes: null,
    waitingDays: null,
  });

  // The verdict reaches slot 5 verbatim, so the word IS what the reader sees.
  it('prints the verdict in the status slot', () => {
    expect(tupleFromSlice(sliceFacts('unapproved') as never).status)
      .toBe('unapproved');
  });

  // `statusTone` colours *what a reader acts on* — green for `eligible`. An
  // unapproved wave is precisely what a reader cannot act on, so it must not
  // join that group. It falls through to the neutral tone by construction
  // rather than by a rule that could drift.
  it('does not wear the actionable green tone', () => {
    expect(statusTone('eligible')).not.toBe('');
    expect(statusTone('unapproved')).toBe('');
  });
});
