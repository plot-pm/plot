import { describe, expect, it } from 'vitest';

import {
  PR_DRAFT_LINE,
  prHoldAction,
  prHoldRowLine,
  prHoldViewOf,
  type PrPersonHold,
} from '../src/rules/pr-hold-person.js';

const held: PrPersonHold = {
  holds: true, word: 'person-hold', pr: 3940, since: '2026-12-05T21:53:00.000Z', by: 'jwloka', reason: 'waits for the vendor',
};
const unreadable: PrPersonHold = {
  holds: true, word: 'pr-hold-unreadable', pr: 3940, since: null, by: null, reason: 'pr-hold-unreadable',
};

describe('prHoldAction', () => {
  it('offers Hold, enabled, on an open row that nothing holds', () => {
    expect(prHoldAction({ state: 'open' }, null)).toEqual({ control: 'hold', label: 'Hold', enabled: true, reason: null });
  });

  it('offers Lift, enabled, on a held row', () => {
    expect(prHoldAction({ state: 'open' }, held)).toEqual({ control: 'lift', label: 'Lift', enabled: true, reason: null });
  });

  it('offers Lift on a row whose hold file does not read', () => {
    expect(prHoldAction({ state: 'open' }, unreadable)).toMatchObject({ control: 'lift', enabled: true });
  });

  it.each(['merged', 'closed'] as const)('disables Hold on a %s row and names the state', (state) => {
    expect(prHoldAction({ state }, null)).toEqual({ control: 'hold', label: 'Hold', enabled: false, reason: state });
  });

  it('disables the control while a request is in flight and keeps it shown', () => {
    expect(prHoldAction({ state: 'open' }, null, true)).toEqual({ control: 'hold', label: 'Hold', enabled: false, reason: 'sending' });
    expect(prHoldAction({ state: 'open' }, held, true)).toEqual({ control: 'lift', label: 'Lift', enabled: false, reason: 'sending' });
  });
});

describe('prHoldRowLine', () => {
  it('names the person, the time and the reason of a person hold', () => {
    expect(prHoldRowLine({ state: 'open', draft: false }, held)).toBe('held by jwloka since 21:53 UTC · waits for the vendor');
  });

  it('leaves out the reason where none was given', () => {
    expect(prHoldRowLine({ state: 'open' }, { ...held, reason: '' })).toBe('held by jwloka since 21:53 UTC');
  });

  it('prints a hold whose time does not parse without a time, and does not throw', () => {
    expect(prHoldRowLine({ state: 'open' }, { ...held, since: 'yesterday' })).toBe('held by jwloka · waits for the vendor');
  });

  it('says the hold file does not read for pr-hold-unreadable', () => {
    expect(prHoldRowLine({ state: 'open' }, unreadable)).toBe('held: the hold file of PR #3940 does not read · Lift ends the hold');
  });

  it('says a draft does not hold the PR on an unheld draft only', () => {
    expect(prHoldRowLine({ state: 'open', draft: true }, null)).toBe(PR_DRAFT_LINE);
    expect(PR_DRAFT_LINE).toBe('a draft does not hold this PR');
    expect(prHoldRowLine({ state: 'open', draft: false }, null)).toBeNull();
    expect(prHoldRowLine({ state: 'open', draft: true }, held)).toBe('held by jwloka since 21:53 UTC · waits for the vendor');
    expect(prHoldRowLine({ state: 'merged', draft: true }, null)).toBeNull();
  });
});

describe('prHoldViewOf', () => {
  it('finds the hold of one PR among the payload holds', () => {
    expect(prHoldViewOf([unreadable, { ...held, pr: 7 }], 7)).toEqual({ ...held, pr: 7 });
    expect(prHoldViewOf([held], 7)).toBeNull();
    expect(prHoldViewOf(undefined, 7)).toBeNull();
  });
});
