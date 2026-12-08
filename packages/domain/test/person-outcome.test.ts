import { describe, expect, it } from 'vitest';

import { encodePersonOutcome, personOutcome, PersonActSchema } from '../src/rules/person-outcome.js';

describe('personOutcome', () => {
  it('decodes an act and its detail', () => {
    expect(personOutcome('merge: #4050')).toEqual({ kind: 'person', act: 'merge', detail: '#4050' });
    expect(personOutcome('route-decide: #4050 accept')).toEqual({ kind: 'person', act: 'route-decide', detail: '#4050 accept' });
  });

  it('splits on the first `: ` only, so a detail may hold `: `', () => {
    expect(personOutcome('approve: plan: x')).toEqual({ kind: 'person', act: 'approve', detail: 'plan: x' });
  });

  it('refuses an unknown act, an empty detail and a text with no `: `', () => {
    expect(personOutcome('wave: x')).toEqual({ kind: 'refused', why: 'unknown-act' });
    expect(personOutcome('merge: ')).toEqual({ kind: 'refused', why: 'no-detail' });
    expect(personOutcome('moved')).toEqual({ kind: 'refused', why: 'unparseable' });
  });
});

describe('encodePersonOutcome', () => {
  it.each(PersonActSchema.options)('round-trips %s', (act) => {
    const encoded = encodePersonOutcome({ act, detail: 'feature/x: #12' });
    expect(encoded.kind).toBe('text');
    if (encoded.kind !== 'text') throw new Error('unreachable: asserted above');
    expect(personOutcome(encoded.text)).toEqual({ kind: 'person', act, detail: 'feature/x: #12' });
  });

  it('refuses an empty detail and a detail with a line break', () => {
    expect(encodePersonOutcome({ act: 'merge', detail: ' ' })).toEqual({ kind: 'refused', why: 'no-detail' });
    expect(encodePersonOutcome({ act: 'merge', detail: 'a\nb' })).toEqual({ kind: 'refused', why: 'unparseable' });
  });
});
