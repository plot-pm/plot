import { describe, expect, it } from 'vitest';
import { admitOutcome, admitRefusalKey, admitRefusalsOf, encodeAdmitOutcome } from '../src/rules/admit-outcome.ts';
import type { RunLogLine } from '../src/ports/run-log.ts';

describe('admit outcome', () => {
  it('round-trips a refusal through the encoder and the decoder', () => {
    const text = encodeAdmitOutcome('push-locked', 'the lock is held: by fleetd');
    expect(text).toBe('refused push-locked: the lock is held: by fleetd');
    expect(admitOutcome(text!)).toEqual({ kind: 'refused', reason: 'push-locked', detail: 'the lock is held: by fleetd' });
  });

  it('folds line breaks in the detail into one line', () => {
    const text = encodeAdmitOutcome('push-refused', 'did not land.\n  step: one\n  step: two');
    expect(text).toBe('refused push-refused: did not land. step: one step: two');
    expect(admitOutcome(text!)).toMatchObject({ reason: 'push-refused' });
  });

  it('round-trips an empty detail', () => {
    expect(admitOutcome(encodeAdmitOutcome('failed', '')!)).toEqual({ kind: 'refused', reason: 'failed', detail: '' });
  });

  it('refuses to encode a reason that is not lower case, digits and dashes', () => {
    expect(encodeAdmitOutcome('Push Locked', 'x')).toBeNull();
  });

  it('decodes another text as unparseable', () => {
    expect(admitOutcome('moved')).toEqual({ kind: 'unparseable' });
  });

  it('indexes the admit refusals of a run log by plan and reason', () => {
    const line = (step: RunLogLine['step'], outcome: string): RunLogLine => ({ plan: 'p', branch: '', pr: '12', head: 'h', step, outcome, at: '2026-12-09T00:00:00Z' });
    const keys = admitRefusalsOf([line('admit', 'refused done-when-missing: x'), line('route', 'refused other: x'), line('admit', 'garbage')]);
    expect([...keys]).toEqual([admitRefusalKey('p', 'done-when-missing')]);
  });
});
