import { describe, it, expect } from 'vitest';
import {
  BOARD_OFFER_QUESTION,
  BOARD_OFFER_UNASKED,
  boardOfferAction,
  boardStartVerdict,
} from '../src/rules/board-offer.ts';

describe('boardOfferAction', () => {
  it('starts the board on yes and on no answer, because yes is the default', () => {
    expect(boardOfferAction(false, 'yes')).toBe('start');
    expect(boardOfferAction(false, '')).toBe('start');
  });

  it('starts nothing on no', () => {
    expect(boardOfferAction(false, 'no')).toBe('declined');
    expect(boardOfferAction(false, ' NO ')).toBe('declined');
  });

  it('asks nothing unattended, whatever the answer says', () => {
    expect(boardOfferAction(true, 'yes')).toBe('unasked');
    expect(boardOfferAction(true, '')).toBe('unasked');
    expect(boardOfferAction(true, 'no')).toBe('unasked');
  });

  it('names the question and the refusal in the PLOT-UNASKED line', () => {
    expect(BOARD_OFFER_UNASKED.startsWith(`PLOT-UNASKED: ${BOARD_OFFER_QUESTION} — refused — `)).toBe(true);
    expect(BOARD_OFFER_UNASKED).toContain('/plot-board-setup then /plot-board --start');
  });
});

describe('boardStartVerdict', () => {
  it('asks for the first run before any attempt', () => {
    expect(boardStartVerdict([])).toEqual({ verdict: 'retry', run: 1 });
  });

  it('answers on the run that proved the board', () => {
    expect(boardStartVerdict([true])).toEqual({ verdict: 'answers', run: 1 });
    expect(boardStartVerdict([false, true])).toEqual({ verdict: 'answers', run: 2 });
  });

  it('retries once after one failure', () => {
    expect(boardStartVerdict([false])).toEqual({ verdict: 'retry', run: 2 });
  });

  it('reports broken after the second failure, naming the second run', () => {
    expect(boardStartVerdict([false, false])).toEqual({ verdict: 'broken', run: 2 });
  });
});
