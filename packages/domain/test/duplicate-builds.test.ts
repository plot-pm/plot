import { describe, expect, it } from 'vitest';
import { buildsName, duplicateBuilds } from '../src/rules/duplicate-builds.js';

describe('duplicateBuilds', () => {
  it('compares the text before the first comma', () => {
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: 'youCaseOfItem, the held check' },
        { branch: 'feature/b', builds: 'youCaseOfItem, the TSDoc' },
      ]),
    ).toEqual([{ name: 'youCaseOfItem', branches: ['feature/a', 'feature/b'] }]);
  });

  it('compares case-sensitively', () => {
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: 'RegistrationForm' },
        { branch: 'feature/b', builds: 'registrationForm' },
      ]),
    ).toEqual([]);
  });

  it('reads a value with no comma as its whole name', () => {
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: 'the board' },
        { branch: 'feature/b', builds: ' the board ' },
      ]),
    ).toEqual([{ name: 'the board', branches: ['feature/a', 'feature/b'] }]);
  });

  it('gives no part to a slice with no builds value', () => {
    expect(duplicateBuilds([{ branch: 'feature/a' }, { branch: 'feature/b' }])).toEqual([]);
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: '' },
        { branch: 'feature/b', builds: '' },
        { branch: 'feature/c', builds: ', a comma first' },
        { branch: 'feature/d', builds: ', a comma first' },
      ]),
    ).toEqual([]);
  });

  it('reports a name three slices share once, with three slices', () => {
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: 'planShape, one' },
        { branch: 'feature/b', builds: 'other' },
        { branch: 'feature/c', builds: 'planShape' },
        { branch: 'feature/d', builds: 'planShape, three' },
      ]),
    ).toEqual([{ name: 'planShape', branches: ['feature/a', 'feature/c', 'feature/d'] }]);
  });

  it('gives an empty list where no name is shared', () => {
    expect(
      duplicateBuilds([
        { branch: 'feature/a', builds: 'one' },
        { branch: 'feature/b', builds: 'two' },
      ]),
    ).toEqual([]);
    expect(duplicateBuilds([])).toEqual([]);
  });
});

describe('buildsName', () => {
  it('trims the text before the first comma', () => {
    expect(buildsName(' youCaseOfItem , the held check, more')).toBe('youCaseOfItem');
    expect(buildsName('the board')).toBe('the board');
    expect(buildsName('')).toBe('');
  });
});
