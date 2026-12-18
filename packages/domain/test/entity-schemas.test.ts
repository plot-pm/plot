import { describe, expect, it } from 'vitest';

import { BuildStateSchema, buildConclusion, buildFailed, buildIsRunning, type Build, type BuildState } from '../src/entities/build.ts';
import { DeskEntrySchema, DeskFilesValueSchema, DeskProcessReadingSchema, RegistryEntrySchema } from '../src/entities/desk-readings.ts';
import { EndingActorSchema, EndingReasonSchema, IdleInputsSchema } from '../src/entities/ending-reason.ts';
import { ReleaseHoldNoneSchema, ReleaseHoldViewSchema, ReleaseHoldableWordSchema } from '../src/entities/held-release.ts';
import { readingSchema } from '../src/entities/plan-readings.ts';
import { RunLogOutcomeSchema, RunLogStepSchema } from '../src/entities/run-log-line.ts';
import { decodeSliceSpend, encodeSliceSpend, isRunLine, type SliceSpend } from '../src/entities/slice-spend.ts';
import { BranchDatesValueSchema, BranchTextValueSchema, QuestionsValueSchema, UnmergedValueSchema, WalkValueSchema } from '../src/entities/view-readings.ts';

const build = (state: BuildState): Build => ({ url: 'u', pipeline: 'p', head: 'h', state, startedAt: '2026-01-01T00:00:00Z', durationMs: null });

describe('build', () => {
  it('reads queued and in_progress as running, with no conclusion', () => {
    for (const state of ['queued', 'in_progress'] as const) {
      expect(buildIsRunning(build(state))).toBe(true);
      expect(buildConclusion(build(state))).toBeNull();
      expect(buildFailed(build(state))).toBe(false);
    }
  });

  it('reads success as passed and every other end as failed', () => {
    expect(buildConclusion(build('success'))).toBe(true);
    expect(buildFailed(build('success'))).toBe(false);
    for (const state of ['failure', 'cancelled', 'timed_out'] as const) expect(buildFailed(build(state))).toBe(true);
  });

  it("refuses a word the CI system's list does not hold", () => {
    expect(BuildStateSchema.safeParse('skipped').success).toBe(false);
  });
});

describe('slice spend lines', () => {
  const tokens = { inputTokens: 1, outputTokens: 2, cacheCreationTokens: 3, cacheReadTokens: 4 };
  const seal: SliceSpend = { branch: 'feature/x', at: '2026-01-01T00:00:00Z', tokens, turns: 3, models: ['opus'] };
  const run: SliceSpend = {
    kind: 'run',
    branch: 'feature/x',
    at: '2026-01-01T00:00:00Z',
    sessionId: 's1',
    role: 'implement',
    models: { opus: { ...tokens, costUsd: 0.5 } },
    costUsd: 0.5,
    turns: 2,
  };

  it('decodes what it encodes, and tells a run line from a seal', () => {
    expect(decodeSliceSpend(encodeSliceSpend(seal))).toEqual(seal);
    expect(decodeSliceSpend(encodeSliceSpend(run))).toEqual(run);
    expect(isRunLine(run)).toBe(true);
    expect(isRunLine(seal)).toBe(false);
  });

  it('answers null for a blank line, a line that is not JSON, and a record of neither shape', () => {
    expect(decodeSliceSpend('  ')).toBeNull();
    expect(decodeSliceSpend('{not json')).toBeNull();
    expect(decodeSliceSpend(JSON.stringify({ ...seal, extra: 1 }))).toBeNull();
  });
});

describe('readingSchema', () => {
  const schema = readingSchema(BranchTextValueSchema);

  it('reads the three reading states and refuses a failed one with no reason', () => {
    expect(schema.safeParse({ state: 'read', readAt: 1, value: { a: 'b' } }).success).toBe(true);
    expect(schema.safeParse({ state: 'unread' }).success).toBe(true);
    expect(schema.safeParse({ state: 'failed', readAt: 1, reason: 'gone' }).success).toBe(true);
    expect(schema.safeParse({ state: 'failed', readAt: 1, reason: '' }).success).toBe(false);
  });
});

describe('the reading schemas', () => {
  it('accept a well-formed value and refuse a malformed one', () => {
    expect(DeskEntrySchema.safeParse({ path: '/d', branch: 'b', detached: false, isMain: false, clean: true, agentSession: null, prunable: false }).success).toBe(true);
    expect(DeskFilesValueSchema.safeParse({ '/d': { question: '', markers: [], pid: '1', exit: null } }).success).toBe(true);
    expect(DeskProcessReadingSchema.safeParse({ pid: '1' }).success).toBe(false);
    expect(RegistryEntrySchema.safeParse({}).success).toBe(false);
    expect(EndingReasonSchema.safeParse('quiet').success).toBe(true);
    expect(EndingActorSchema.safeParse('person').success).toBe(false);
    expect(IdleInputsSchema.safeParse({}).success).toBe(false);
    expect(ReleaseHoldNoneSchema.safeParse('lifted').success).toBe(true);
    expect(ReleaseHoldableWordSchema.safeParse('holdable').success).toBe(true);
    expect(ReleaseHoldViewSchema.safeParse({}).success).toBe(false);
    expect(RunLogStepSchema.safeParse('merge').success).toBe(true);
    expect(RunLogOutcomeSchema.safeParse('moved').success).toBe(true);
    expect(BranchDatesValueSchema.safeParse([{ branch: 'b', committedAt: 1 }]).success).toBe(true);
    expect(UnmergedValueSchema.safeParse({ branches: [], claimOnly: [] }).success).toBe(true);
    expect(QuestionsValueSchema.safeParse({}).success).toBe(true);
    expect(WalkValueSchema.safeParse({}).success).toBe(false);
  });
});
