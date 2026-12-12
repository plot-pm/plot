import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { openCatalogue, scenario, row, fleet as buildFleet, type Catalogue } from '../catalogue/index.ts';

/**
 * The person hold of a release is SEEN. `releaseHoldView` and `releaseHoldRowLine` decide
 * the hold line and `releaseApproveButton` decides the one button; the domain tests hold
 * them. This test proves the release cell shows the hold line and "Approve release", and
 * neither a separate Hold nor a Lift button. It clicks nothing.
 */
const HEAD = 'a'.repeat(40);
const SINCE = Date.parse('2026-11-27T20:31:00.000Z');

describe('the Release group shows a person hold', () => {
  let cat: Catalogue;
  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  it('shows the hold line and Approve release, and no Hold or Lift button', async () => {
    const base = scenario('ten-rows-one-kind-each');
    const { agents: _a, summary: _s, rows, ...envelope } = base.fleet;
    const release = row({
      kind: 'release', version: '2.7.0', plan: '', planFile: '', wave: '', group: 'waiting-on-you',
      branch: 'changeset-release/main', branchUrl: 'https://host/tree/changeset-release/main', ageMinutes: 12,
      pr: { number: 300, url: 'https://host/pull/300', draft: false, state: 'green', open: true, headSha: HEAD },
    });
    const page = await cat.open('ten-rows-one-kind-each', {
      tab: 'agents',
      over: {
        fleet: buildFleet({ ...envelope, rows: [...rows, release] }),
        board: {
          ...base.board,
          releaseHold: {
            hold: { holds: true, pr: 300, head: HEAD, since: SINCE, end: SINCE + 3_600_000 },
            holdable: 'holdable',
            pr: 300,
            head: HEAD,
            held: [],
          },
        },
      },
      route: {
        '**/api/passkey?origin=*': (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ registered: true, credentialId: 'cred', port: Number(new URL(route.request().url()).port) }) }),
      },
    });
    try {
      const line = page.locator('[data-release-group] [data-release-hold-line]');
      await expect.poll(() => line.count(), { timeout: 10_000 }).toBe(1);
      expect(await line.textContent()).toBe('holds merges since 20:31 UTC · ends 21:31 UTC');
      const approve = page.locator('[data-release-group]').getByRole('button', { name: 'Approve release' });
      await expect.poll(() => approve.count(), { timeout: 10_000 }).toBe(1);
      expect(await page.getByRole('button', { name: 'Hold merges, I am approving now' }).count()).toBe(0);
      expect(await page.getByRole('button', { name: 'Lift the hold' }).count()).toBe(0);
      expect(await page.getByTestId('release-hold-button').count()).toBe(0);
      expect(await page.getByTestId('release-hold-lift').count()).toBe(0);
    } finally {
      await page.close();
    }
  });
});
