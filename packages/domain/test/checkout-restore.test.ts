import { describe, expect, it } from 'vitest';
import { checkoutRestore, type CheckoutRestoreInput } from '../src/rules/checkout-restore.js';

const base: CheckoutRestoreInput = {
  startedOn: 'main',
  overlappedAtStart: false,
  endedOn: 'bug/a',
  defaultBranch: 'main',
  siblingLive: false,
};

describe('checkoutRestore', () => {
  it('restores to the branch the run started on', () => {
    expect(checkoutRestore(base)).toEqual({ kind: 'restore', to: 'main' });
  });

  it('keeps the checkout while a sibling run is live', () => {
    expect(checkoutRestore({ ...base, siblingLive: true })).toEqual({ kind: 'keep', reason: 'another-run' });
  });

  it('targets the default branch for a run that started beside a sibling', () => {
    expect(checkoutRestore({ ...base, startedOn: 'bug/a', endedOn: 'bug/a', overlappedAtStart: true })).toEqual({
      kind: 'restore',
      to: 'main',
    });
  });

  it('keeps a detached start', () => {
    expect(checkoutRestore({ ...base, startedOn: '' })).toEqual({ kind: 'keep', reason: 'detached' });
  });

  it('keeps an overlapped run whose default branch is unread', () => {
    expect(checkoutRestore({ ...base, overlappedAtStart: true, defaultBranch: '' })).toEqual({ kind: 'keep', reason: 'detached' });
  });

  it('keeps a checkout already on the target', () => {
    expect(checkoutRestore({ ...base, endedOn: 'main' })).toEqual({ kind: 'keep', reason: 'unchanged' });
  });

  it('keeps for a live sibling before it reads the overlap', () => {
    expect(checkoutRestore({ ...base, siblingLive: true, overlappedAtStart: true })).toEqual({ kind: 'keep', reason: 'another-run' });
  });
});
