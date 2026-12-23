import { describe, it, expect } from 'vitest';
import { configuredPrefixes, placedReadings, readingsFrom, requestFrom, run } from '../../src/server/entry/slice-pr.ts';

/**
 * THE ENTRY IS AN ADAPTER AND THESE TEST THE ADAPTATION.
 *
 * `openSlicePr`'s own answers are asserted in the domain, once. What can only
 * fail here is the translation: what an absent field means, and what a row the
 * entry cannot read becomes.
 */
describe('readingsFrom — the PR rows', () => {
  it('reads an absent `prs` as no rows found', () => {
    // A MISSING ANSWER IS NOT A NEGATIVE ONE, and here the two agree: the
    // outage path is `pr-list` failing, which gives the shell no rows at all.
    // It never means *closed*.
    expect(readingsFrom({}).prs).toEqual([]);
  });

  it('reads a `prs` that is not an array as no rows found', () => {
    expect(readingsFrom({ prs: 1089 }).prs).toEqual([]);
    expect(readingsFrom({ prs: { number: 1089, state: 'OPEN' } }).prs).toEqual([]);
    expect(readingsFrom({ prs: null }).prs).toEqual([]);
  });

  it('reads the three states the host reports', () => {
    expect(
      readingsFrom({
        prs: [
          { number: 1102, state: 'OPEN' },
          { number: 1049, state: 'MERGED' },
          { number: 1089, state: 'CLOSED' },
        ],
      }).prs,
    ).toEqual([
      { number: 1102, state: 'OPEN' },
      { number: 1049, state: 'MERGED' },
      { number: 1089, state: 'CLOSED' },
    ]);
  });

  it('reads an unknown state as OPEN, so a parse defect refuses', () => {
    // AN UNKNOWN STATE COUNTS AS CARRYING. The opposite direction opens a
    // duplicate PR on a parse defect, and Bitbucket does not always refuse a
    // duplicate, so the host is no safety net there.
    expect(readingsFrom({ prs: [{ number: 7, state: 'DECLINED' }] }).prs).toEqual([
      { number: 7, state: 'OPEN' },
    ]);
    expect(readingsFrom({ prs: [{ number: 7, state: 'open' }] }).prs).toEqual([
      { number: 7, state: 'OPEN' },
    ]);
  });

  it('reads a missing or unreadable state as OPEN too', () => {
    expect(readingsFrom({ prs: [{ number: 7 }] }).prs).toEqual([{ number: 7, state: 'OPEN' }]);
    expect(readingsFrom({ prs: [{ number: 7, state: 42 }] }).prs).toEqual([
      { number: 7, state: 'OPEN' },
    ]);
    expect(readingsFrom({ prs: [{ number: 7, state: null }] }).prs).toEqual([
      { number: 7, state: 'OPEN' },
    ]);
  });

  it('drops a row with no usable number', () => {
    // A row naming no PR cannot be refused on and cannot be named in a body.
    expect(
      readingsFrom({
        prs: [
          { state: 'OPEN' },
          { number: 0, state: 'OPEN' },
          { number: 'eleven', state: 'OPEN' },
          { number: -3, state: 'CLOSED' },
          { number: 1089, state: 'CLOSED' },
        ],
      }).prs,
    ).toEqual([{ number: 1089, state: 'CLOSED' }]);
  });

  it('drops a row that is not an object', () => {
    expect(readingsFrom({ prs: [1089, null, 'OPEN', { number: 1102, state: 'OPEN' }] }).prs).toEqual(
      [{ number: 1102, state: 'OPEN' }],
    );
  });

  it('truncates a fractional number the way every other count is read', () => {
    expect(readingsFrom({ prs: [{ number: 1089.7, state: 'CLOSED' }] }).prs).toEqual([
      { number: 1089, state: 'CLOSED' },
    ]);
  });
});

describe('requestFrom — the whole request', () => {
  it('carries the rows through from stdin', () => {
    const request = requestFrom(
      JSON.stringify({
        draft: true,
        readings: {
          branch: 'bug/a-closed-pr-carries-no-branch',
          base: 'main',
          prs: [{ number: 1089, state: 'CLOSED' }],
          commits: 2,
          carriedWork: true,
        },
      }),
    );

    expect(request.draft).toBe(true);
    expect(request.readings.prs).toEqual([{ number: 1089, state: 'CLOSED' }]);
    expect(request.readings.commits).toBe(2);
  });

  it('reads a request carrying no rows as no rows found', () => {
    const request = requestFrom(JSON.stringify({ readings: { branch: 'feature/x' } }));

    expect(request.readings.prs).toEqual([]);
  });
});

describe('placedReadings — a plan in a planning clone', () => {
  const base = readingsFrom({
    branch: 'feature/a-slice',
    planSlug: 'a-plan',
    planFile: '/clones/plans/docs/plans/2026-12-01-a-plan.md',
    briefFile: '',
  });
  const place = (held: boolean) => ({ root: '/clones/plans', repo: 'acme/plans', held: () => held });

  it('names the planning repository, makes the plan path relative, and finds the brief in the clone', () => {
    const placed = placedReadings(base, place(true));
    expect(placed.planRepo).toBe('acme/plans');
    expect(placed.planFile).toBe('docs/plans/2026-12-01-a-plan.md');
    expect(placed.briefFile).toBe('.plot/briefs/a-slice.md');
  });

  it('names no brief where the clone holds none', () => {
    expect(placedReadings(base, place(false)).briefFile).toBe('');
  });

  it('leaves a plan of this repository as it was', () => {
    const own = readingsFrom({ branch: 'feature/a-slice', planFile: 'docs/plans/x.md', briefFile: '.plot/briefs/a-slice.md' });
    expect(placedReadings(own, place(true))).toEqual(own);
    expect(placedReadings(own, undefined)).toEqual(own);
  });
});

describe('a plan-less infra/ branch — the reason and the configured prefixes', () => {
  const request = (reason?: string) =>
    JSON.stringify({
      ...(reason === undefined ? {} : { reason }),
      readings: { branch: 'infra/raise-the-ci-timeout', base: 'main', commits: 1, carriedWork: true },
    });
  const answer = (text: string, prefixes: readonly string[]) => {
    let out = '';
    const code = run(text, (s) => { out += s; }, [], undefined, prefixes);
    return { code, result: JSON.parse(out) as { outcome: string; reason?: string; body?: string } };
  };

  it('reads the reason from the request', () => {
    expect(requestFrom(request('Raise the timeout')).reason).toBe('Raise the timeout');
    expect(requestFrom(request()).reason).toBe('');
  });

  it('opens with the reason where the configured prefixes hold infra', () => {
    const { code, result } = answer(request('Raise the timeout'), ['feature', 'infra']);
    expect(code).toBe(0);
    expect(result.body).toContain('Raise the timeout');
  });

  it('refuses plan-unknown where the configured prefixes hold no infra', () => {
    const { code, result } = answer(request('Raise the timeout'), ['feature', 'bug']);
    expect(code).toBe(1);
    expect(result.reason).toBe('plan-unknown');
  });

  it('reads an unset key as the default list and a failed read as no prefix', () => {
    expect(configuredPrefixes({ ok: true, value: '' })).toContain('infra');
    expect(configuredPrefixes({ ok: true, value: 'feature/, bug/' })).toEqual(['feature', 'bug']);
    expect(configuredPrefixes({ ok: false })).toEqual([]);
  });
});
