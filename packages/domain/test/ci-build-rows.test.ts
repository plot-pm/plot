import { describe, expect, it } from 'vitest';

import { ciBuildFields, type CiBuildReading } from '../src/rules/ci-build-rows.ts';

const green = { color: 'blue', checks: 'green' as const, job: 'j/b' };
const reading = (over: Partial<CiBuildReading> = {}): CiBuildReading => ({ status: 'ok', map: { b: green }, bound: null, named: [], ...over });
const row = { head: 'b', headSha: 'abc', open: true };

describe('ciBuildFields', () => {
  it('binds a named row to the answer of its commit', () => {
    const bound = { b: { checks: 'failing', job: 'j/b', checksSha: 'abc' } };
    expect(ciBuildFields(row, reading({ bound, named: ['b'] }), 'broken-lookup')).toEqual({ checks: 'failing', checksSha: 'abc', failing_checks: ['j/b'] });
  });

  it('reads a named open row with no answer as unknown and broken on the Bitbucket arm', () => {
    expect(ciBuildFields(row, reading({ named: ['b'] }), 'broken-lookup')).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [], checksLookup: 'broken' });
  });

  it('lets the colour stand for a named row with no answer on the GitHub arm', () => {
    expect(ciBuildFields(row, reading({ named: ['b'] }), 'colour-stands')).toEqual({ checks: 'green', checksSha: '', failing_checks: [] });
  });

  it('reads an ambiguous row past the cap as unknown and skipped', () => {
    expect(ciBuildFields(row, reading(), 'broken-lookup')).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [], checksLookup: 'skipped' });
  });

  it('reads a closed row by its colour on the Bitbucket arm', () => {
    expect(ciBuildFields({ ...row, open: false }, reading(), 'broken-lookup').checks).toBe('green');
  });

  it('reads an unmatched row as none, never as unknown', () => {
    expect(ciBuildFields({ head: 'other', headSha: 'abc', open: true }, reading(), 'colour-stands').checks).toBe('none');
  });

  it('reads every row unknown where the map did not answer', () => {
    expect(ciBuildFields(row, reading({ status: 'failed', map: {} }), 'colour-stands')).toEqual({ checks: 'unknown', checksSha: '', failing_checks: [] });
  });
});
