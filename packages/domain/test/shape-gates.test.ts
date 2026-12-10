import { describe, expect, it } from 'vitest';
import { shapeGatesOf } from '../src/rules/shape-gates.js';

describe('shapeGatesOf', () => {
  it.each(['on', 'true'])('reads %s as on', (word) => {
    expect(shapeGatesOf(word)).toEqual({ gates: 'on' });
  });

  it('reads disagree as disagree', () => {
    expect(shapeGatesOf('disagree')).toEqual({ gates: 'disagree' });
  });

  it('reads all as all', () => {
    expect(shapeGatesOf('all')).toEqual({ gates: 'all' });
  });

  it.each([
    ['an absent key', undefined],
    ['an empty value', ''],
    ['off', 'off'],
    ['false', 'false'],
    ['an unread config', null],
  ])('reads %s as off', (_name, value) => {
    expect(shapeGatesOf(value)).toEqual({ gates: 'off' });
  });

  it('answers yes as unrecognised with the word', () => {
    expect(shapeGatesOf('yes')).toEqual({ gates: 'unrecognised', word: 'yes' });
  });

  it('answers Yes as unrecognised with the word as written', () => {
    expect(shapeGatesOf('Yes')).toEqual({ gates: 'unrecognised', word: 'Yes' });
  });

  it('reads ON as on', () => {
    expect(shapeGatesOf('ON')).toEqual({ gates: 'on' });
  });

  it('reads all with spaces around it as all', () => {
    expect(shapeGatesOf(' all ')).toEqual({ gates: 'all' });
  });
});
