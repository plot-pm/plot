import { describe, it, expect } from 'vitest';
import { planHeadAdds, planHeadLines } from '../src/rules/plan-head-lines.ts';

const REVIEW = 'plan not approved yet — still in review';
const SIX = '6 slices wait';

describe('planHeadLines', () => {
  it('moves the two lines every slice shares to the head and keeps a row its own lines', () => {
    const rows = [
      { note: REVIEW, consequence: SIX },
      { note: REVIEW, consequence: SIX },
      { note: 'the plan needs approving first', consequence: SIX }, // `Type, by group` row
      { note: REVIEW, consequence: SIX },
      { note: REVIEW, consequence: SIX },
      { note: REVIEW, consequence: SIX },
    ];
    const answer = planHeadLines(rows);
    expect(answer.head).toEqual([REVIEW, SIX]);
    expect(answer.head.filter((line) => line === REVIEW)).toHaveLength(1);
    expect(answer.rows).toEqual([
      { note: null, consequence: null },
      { note: null, consequence: null },
      { note: 'the plan needs approving first', consequence: null },
      { note: null, consequence: null },
      { note: null, consequence: null },
      { note: null, consequence: null },
    ]);
  });

  it('moves nothing from a block with one slice row', () => {
    const answer = planHeadLines([{ note: REVIEW, consequence: '1 slice waits' }]);
    expect(answer).toEqual({ head: [], rows: [{ note: REVIEW, consequence: '1 slice waits' }] });
  });

  it('moves nothing where no line repeats, and keeps an absent line absent', () => {
    const rows = [
      { note: 'approved — nobody has taken it', consequence: '6 slices wait' },
      { note: 'an earlier slice has to land first', consequence: '5 slices wait' },
      { note: null, consequence: null },
      { note: null, consequence: null },
    ];
    expect(planHeadLines(rows)).toEqual({ head: [], rows });
  });

  it('moves neither of two different notes that each repeat, and still moves a repeated consequence', () => {
    const rows = [
      { note: 'an earlier slice has to land first', consequence: SIX },
      { note: 'an earlier slice has to land first', consequence: SIX },
      { note: REVIEW, consequence: SIX },
      { note: REVIEW, consequence: SIX },
      { note: 'slice not cut', consequence: SIX },
    ];
    const answer = planHeadLines(rows);
    expect(answer.head).toEqual([SIX]);
    expect(answer.rows.map((r) => r.note)).toEqual(rows.map((r) => r.note));
    expect(answer.rows.every((r) => r.consequence === null)).toBe(true);
  });
});

describe('planHeadAdds', () => {
  it('adds a head line once where the plan head already shows it', () => {
    expect(planHeadAdds([REVIEW, SIX], SIX)).toEqual([REVIEW]);
    expect(planHeadAdds([REVIEW, SIX], null)).toEqual([REVIEW, SIX]);
  });
});
