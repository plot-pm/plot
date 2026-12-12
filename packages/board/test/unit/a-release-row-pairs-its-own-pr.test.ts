import { describe, expect, it } from 'vitest';
import { rowsFromPulse } from '../../src/server/fleet.ts';
import type { FleetReading } from '../../src/contract/schema.ts';
import type { PrWithTip } from '../../src/server/fleet.ts';

const RELEASE = 'changeset-release/main';
const TIP = '0123456789abcdef0123456789abcdef01234567';
const OLD = 'fedcba9876543210fedcba9876543210fedcba98';

const pulse: FleetReading = {
  main: 'main',
  head: 'abc1234',
  plans: [],
  summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
};

const merged = (headSha: string): PrWithTip => ({
  number: 110, head: RELEASE, state: 'MERGED', draft: false, checks: 'green',
  mergeable: 'unknown', review: '', url: 'https://host/pr/110', headSha, tip: TIP,
}) as never;

const rowFor = (pr: PrWithTip) => rowsFromPulse(
  pulse, new Map([[RELEASE, 30]]), 'plot', 30, new Map(), '', null, Date.now(), null,
  new Map([[RELEASE, '3.18.3']]), null, null, new Map([[RELEASE, pr]]), '', null,
  new Set([RELEASE]),
).find((r) => r.branch === RELEASE);

describe('a release row pairs its own PR', () => {
  it('keeps a release branch at a new tip out of DONE beside a merged PR from an older head', () => {
    const row = rowFor(merged(OLD));
    expect(row).toBeDefined();
    expect(row!.group).not.toBe('done');
    expect(row!.pr).toBeNull();
    expect(row!.version).toBe('3.18.3');
  });

  it('places a release branch under DONE where the merged PR head is the tip', () => {
    const row = rowFor(merged(TIP.slice(0, 12)));
    expect(row!.group).toBe('done');
    expect(row!.pr?.number).toBe(110);
  });
});
