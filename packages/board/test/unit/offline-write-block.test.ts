// While the page shows the service worker's copy, a write control is disabled with the offline reason through
// `blockedControl`.
import { describe, expect, it } from 'vitest';
import { OFFLINE_REASON, blockedControl } from '../../src/app/lib/offline-copy.ts';

describe('blockedControl', () => {
  it('returns the control as it is where no block applies', () => {
    const control = { enabled: true, reason: null, label: 'Hold' };
    expect(blockedControl(control, null)).toBe(control);
  });

  it('disables the control with the block as its reason, and keeps its other fields', () => {
    expect(blockedControl({ enabled: true, reason: null, label: 'Hold' }, OFFLINE_REASON)).toEqual({ enabled: false, reason: OFFLINE_REASON, label: 'Hold' });
  });
});
