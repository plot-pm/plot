import { describe, expect, it } from 'vitest';
import { cycleJurorFiles, cyclePlanApproval } from '../src/rules/cycle-plan-approval.js';
import type { ShapeReading } from '../src/rules/shape-reading.js';

const verdict = (position: string): string => `# Verdict\n\nPosition: ${position}\n\nReason.\n`;
const reading = (author: string, juror: ShapeReading['juror']): ShapeReading =>
  ({ author, juror, slices: [], domain: undefined }) as unknown as ShapeReading;
const agreed = reading('V', { juror: 'letter', letter: 'V', round: 1, file: 'shape-r1-shape-and-slices.md' });

const decide = (over: Partial<Parameters<typeof cyclePlanApproval>[0]> = {}) =>
  cyclePlanApproval({
    slug: 'p',
    jurors: [
      { name: 'premise.md', text: verdict('proceed') },
      { name: 'safety.md', text: verdict('proceed') },
      { name: 'consumer.md', text: verdict('proceed') },
    ],
    moderation: verdict('proceed'),
    ended: true,
    plan: { phase: 'draft', review: 'pr' },
    shape: { gates: 'on', reading: agreed },
    branches: [],
    ...over,
  });

describe('cyclePlanApproval', () => {
  it('approves where the moderation and every juror file name proceed', () => {
    expect(decide()).toEqual({ decision: 'approve' });
  });

  it('answers unapproved where one juror names amend or reject', () => {
    for (const position of ['amend', 'reject']) {
      const answer = decide({
        jurors: [
          { name: 'premise.md', text: verdict('proceed') },
          { name: 'safety.md', text: verdict(position) },
        ],
      });
      expect(answer.decision).toBe('unapproved');
    }
  });

  it('answers unapproved, not wait, where a juror file names no position', () => {
    const answer = decide({
      jurors: [
        { name: 'premise.md', text: verdict('proceed') },
        { name: 'safety.md', text: '# Verdict\n\nI have doubts.\n' },
      ],
    });
    expect(answer).toMatchObject({ decision: 'unapproved' });
    expect((answer as { why: string }).why).toContain('safety');
  });

  it('answers unapproved where the moderation and three jurors name proceed and a fourth names amend', () => {
    const answer = decide({
      jurors: [
        { name: 'a.md', text: verdict('proceed') },
        { name: 'b.md', text: verdict('proceed') },
        { name: 'c.md', text: verdict('proceed') },
        { name: 'd.md', text: verdict('amend') },
      ],
    });
    expect(answer.decision).toBe('unapproved');
  });

  it('answers wait where no moderation exists and the run has not ended', () => {
    expect(decide({ moderation: null, ended: false })).toEqual({ decision: 'wait' });
  });

  it('answers unapproved where no moderation exists and the run has ended', () => {
    expect(decide({ moderation: null, ended: true }).decision).toBe('unapproved');
  });

  it('answers unapproved where the moderation names no position or another one', () => {
    expect(decide({ moderation: '# Panel\n\nOutcome: unanimous proceed\n' }).decision).toBe('unapproved');
    expect(decide({ moderation: verdict('amend') }).decision).toBe('unapproved');
  });

  it('answers unapproved where the panel holds no juror file', () => {
    expect(decide({ jurors: [] }).decision).toBe('unapproved');
  });

  it('answers unapproved where the approval arm answers person', () => {
    const disputed = reading('V', { juror: 'letter', letter: 'A', round: 1, file: 'shape-r1-shape-and-slices.md' });
    const answer = decide({ shape: { gates: 'disagree', reading: disputed } });
    expect(answer).toMatchObject({ decision: 'unapproved' });
    expect((answer as { why: string }).why).toContain('person');
  });

  it('answers unapproved where the approval arm answers ballot', () => {
    expect(decide({ plan: { phase: 'draft', review: 'ballot' } }).decision).toBe('unapproved');
  });

  it('answers unapproved where a shape refusal holds', () => {
    expect(decide({ shape: { gates: 'unrecognised', word: 'maybe' } }).decision).toBe('unapproved');
    const h = reading('H', { juror: 'absent' });
    expect(decide({ shape: { gates: 'on', reading: h } }).decision).toBe('unapproved');
  });
});

describe('cycleJurorFiles', () => {
  it('keeps the approval panel juror files and drops moderations, shape and verify rounds', () => {
    const names = [
      'premise.md',
      'safety.md',
      'panel.md',
      'panel-r2.md',
      'r2-panel.md',
      'shape-r1-shape-and-slices.md',
      'shape-r1-panel.md',
      'verify-premise.md',
      'notes.txt',
    ];
    expect(cycleJurorFiles(names.map((name) => ({ name, text: 'x' }))).map((f) => f.name)).toEqual([
      'premise.md',
      'safety.md',
    ]);
  });
});
