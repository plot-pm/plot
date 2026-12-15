import { describe, it, expect } from 'vitest';
import { unitNameFor } from '../src/rules/unit-name.ts';

/** `unitNameFor` — which systemd unit file a fleet label installs. */
describe('unitNameFor', () => {
  it('maps the new default and the older defaults to the unit each one kept', () => {
    expect(unitNameFor('pm.plot.fleetd')).toBe('plot-fleetd');
    expect(unitNameFor('com.plot-pm.fleetd')).toBe('plot-fleetd');
    expect(unitNameFor('com.plot-pm.registryd')).toBe('plot-registryd');
  });

  it('strips a known prefix and files the rest under that prefix', () => {
    expect(unitNameFor('pm.plot.fleetd.ewz-kus-portal')).toBe('plot-fleetd-ewz-kus-portal');
    expect(unitNameFor('com.plot-pm.fleetd.ewz-kus-portal')).toBe('plot-fleetd-ewz-kus-portal');
    expect(unitNameFor('com.plot-pm.registryd.ewz-kus-portal')).toBe('plot-registryd-ewz-kus-portal');
  });

  it('files a label under neither prefix whole, so two labels sharing a last segment stay two units', () => {
    expect(unitNameFor('com.a.portal')).toBe('plot-fleetd-com.a.portal');
    expect(unitNameFor('com.b.portal')).toBe('plot-fleetd-com.b.portal');
    expect(unitNameFor('com.quatico.ewz.fleetd')).toBe('plot-fleetd-com.quatico.ewz.fleetd');
  });

  it('replaces each byte systemd refuses in a unit name with a dash', () => {
    expect(unitNameFor('com.plot-pm.registryd.my label/x$y')).toBe('plot-registryd-my-label-x-y');
    expect(unitNameFor('pm.plot.fleetd.é')).toBe('plot-fleetd---');
  });
});
