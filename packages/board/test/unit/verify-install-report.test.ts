import { describe, expect, it } from 'vitest';
import { installReport } from '../../src/server/entry/verify.ts';

/**
 * `plot-verify`'s `installed` report names the install that applies, and says
 * so where the running bundle is another copy: `installRootOf` is the running
 * bundle's root and never stands in for the install.
 */

const INSTALL = '/plugins/cache/plot-marketplace/plot/2.46.0';

describe('installReport', () => {
  it('adds the mismatch line for a running scripts directory that is not the applicable install', () => {
    const running = '/plugins/marketplaces/plot-marketplace';
    expect(installReport(running, { registry: 'installed', scope: 'user', installPath: INSTALL, version: '2.46.0' })).toEqual([
      `applicable-install: 2.46.0 at ${INSTALL} (user scope)`,
      `running bundle is not the applicable install: ${running} vs ${INSTALL}`,
    ]);
  });

  it('adds no mismatch line where the running bundle is the applicable install', () => {
    expect(installReport(`${INSTALL}/`, { registry: 'installed', scope: 'project', installPath: INSTALL, version: '2.46.0' })).toEqual([
      `applicable-install: 2.46.0 at ${INSTALL} (project scope)`,
    ]);
  });

  it('names the registry word where no install applies', () => {
    expect(installReport('/work/repo', { registry: 'unread', scope: '', installPath: '', version: '' })).toEqual([
      'applicable-install: none (registry unread)',
    ]);
  });
});
