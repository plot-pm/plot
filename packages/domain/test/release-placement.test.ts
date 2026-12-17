import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseCardHolds, releaseItemIds, releaseOwesBooking, type ReleaseItemReading } from '../src/rules/release-placement.ts';

const owed = { version: 'v2.36.0', plans: ['alpha'], sprintOpen: null, sprintHeld: null };

const items: ReleaseItemReading[] = [
  { id: 'release:#4100', kind: 'release' },
  { id: 'plan:alpha', kind: 'plan', approvalOwed: 'release' },
  { id: 'plan:beta', kind: 'plan', approvalOwed: 'plan' },
  { id: 'pr:#4101', kind: 'pr' },
  { id: 'release-unbooked:v2.36.0', kind: 'release', unbooked: owed },
];

describe('the release placement', () => {
  it('holds a release item and an item owing a release approval on the release cards', () => {
    expect(releaseItemIds(items)).toEqual(['release:#4100', 'plan:alpha']);
  });

  it('leaves an unbooked release off the release cards and reads it as owing a booking', () => {
    const unbooked = items[4]!;
    expect(releaseCardHolds(unbooked)).toBe(false);
    expect(releaseOwesBooking(unbooked)).toBe(true);
    expect(releaseOwesBooking(items[0]!)).toBe(false);
  });

  it('reads a plan owing a release approval as owing no booking, even with an unbooked reading', () => {
    expect(releaseOwesBooking({ id: 'plan:gamma', kind: 'plan', approvalOwed: 'release', unbooked: owed })).toBe(false);
    expect(releaseCardHolds({ id: 'plan:gamma', kind: 'plan', approvalOwed: 'release', unbooked: owed })).toBe(false);
  });

  it('does not import the delivery placement', () => {
    const source = readFileSync(new URL('../src/rules/release-placement.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/delivery-placement/);
  });
});
