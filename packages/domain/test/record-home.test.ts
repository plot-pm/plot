import { describe, expect, it } from 'vitest';

import { recordHome, recordReference } from '../src/rules/record-home.ts';

const source = { kind: 'source', root: '/plans', repo: 'acme/plans', mainBranch: 'main', planDir: 'docs/plans/' } as const;

describe('recordHome', () => {
  it('keeps this repository as the home where no Plan source is declared', () => {
    expect(recordHome({ kind: 'own' })).toEqual({ kind: 'own' });
  });

  it('names the planning clone as the home of a source plan', () => {
    expect(recordHome(source)).toEqual(source);
  });

  it('refuses with the verdict’s sentence where the planning clone does not read', () => {
    expect(recordHome({ kind: 'unknown', sentence: 'Plan source /plans could not be fetched' })).toEqual({
      kind: 'refused',
      sentence: 'Plan source /plans could not be fetched',
    });
  });
});

describe('recordReference', () => {
  it('records the short reference in this repository', () => {
    expect(recordReference({ kind: 'own' }, 'acme/code')).toEqual({ kind: 'reference', repo: '' });
    expect(recordReference({ kind: 'own' }, null)).toEqual({ kind: 'reference', repo: '' });
  });

  it('records the code repository’s owner/repo in a planning repository', () => {
    expect(recordReference(source, 'acme/code')).toEqual({ kind: 'reference', repo: 'acme/code' });
  });

  it('refuses where the code repository’s origin names no owner/repo', () => {
    for (const codeRepo of [null, '']) {
      const answer = recordReference(source, codeRepo);
      expect(answer.kind).toBe('refused');
      expect(answer.kind === 'refused' ? answer.sentence : '').toContain('acme/plans');
    }
  });
});
