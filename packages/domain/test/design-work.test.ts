import { describe, it, expect } from 'vitest';
import {
  designWork,
  specDeclined,
  specIsEmpty,
  specRestartArm,
  type DesignWorkReadings,
  type SpecRestartReadings,
} from '../src/rules/design-work.ts';

const SPEC_PLACEHOLDER = '_To be filled in during Design._';

describe('specIsEmpty', () => {
  it('is true for an absent section, an empty one and the placeholder', () => {
    expect(specIsEmpty('# Plan\n\nno spec section here')).toBe(true);
    expect(specIsEmpty('## Spec\n\n## Next')).toBe(true);
    expect(specIsEmpty(`## Spec\n\n${SPEC_PLACEHOLDER}\n\n## Next`)).toBe(true);
  });

  it('is false for a link-only section and for written text', () => {
    expect(specIsEmpty('## Spec\n\n[DESIGN-foo.md](DESIGN-foo.md)\n\n## Next')).toBe(false);
    expect(specIsEmpty('## Spec\n\nThe approach is...\n\n## Next')).toBe(false);
  });
});

describe('designWork', () => {
  const readings = (over: Partial<DesignWorkReadings> = {}): DesignWorkReadings => ({
    state: 'design',
    text: '# Plan\n\nno spec',
    specRef: 'absent',
    prRetry: false,
    ...over,
  });

  it('answers write-spec for a design plan with an empty spec and no claim', () => {
    expect(designWork(readings())).toBe('write-spec');
  });

  it('answers open-pr for a work claim with prRetry', () => {
    expect(designWork(readings({ specRef: 'work', prRetry: true }))).toBe('open-pr');
  });

  it('answers none for claim-only, work without prRetry, unknown, a written spec and any other state', () => {
    expect(designWork(readings({ specRef: 'claim-only' }))).toBe('none');
    expect(designWork(readings({ specRef: 'work', prRetry: false }))).toBe('none');
    expect(designWork(readings({ specRef: 'unknown' }))).toBe('none');
    expect(designWork(readings({ text: '## Spec\n\nwritten\n\n## Next' }))).toBe('none');
    expect(designWork(readings({ state: 'approved' }))).toBe('none');
  });
});

describe('specDeclined', () => {
  it('answers host-unknown when the host could not answer', () => {
    expect(specDeclined('unknown', 0)).toBe('host-unknown');
  });

  it('answers start when the host holds no PR', () => {
    expect(specDeclined(null, 0)).toBe('start');
  });

  it('answers pr-open for an open PR', () => {
    expect(specDeclined({ number: 5, state: 'OPEN' } as never, 0)).toBe('pr-open');
  });

  it('answers declined for a closed PR above answeredPr, start at or below it', () => {
    expect(specDeclined({ number: 5, state: 'CLOSED' } as never, 3)).toBe('declined');
    expect(specDeclined({ number: 5, state: 'CLOSED' } as never, 5)).toBe('start');
    expect(specDeclined({ number: 5, state: 'MERGED' } as never, 5)).toBe('start');
  });
});

describe('specRestartArm', () => {
  const WRITTEN = '# P\n\n## Spec\n\nSome decided text.\n\n## Status\n';
  const EMPTY = '# P\n\n## Spec\n\n## Status\n';
  const pr = (state: 'OPEN' | 'CLOSED' | 'MERGED', number = 7) => ({ number, state, repo: 'o/r' }) as never;
  const readings = (over: Partial<SpecRestartReadings> = {}): SpecRestartReadings => ({
    specRef: 'work',
    runningHere: false,
    pr: null,
    plan: { kind: 'read', text: EMPTY },
    merged: 'not-merged',
    ...over,
  });

  it('refuses unknown where the spec ref cannot be read', () => {
    expect(specRestartArm(readings({ specRef: 'unknown' }))).toEqual({ arm: 'refused', reason: 'unknown' });
  });

  it('refuses running for every readable ref while a run is going here', () => {
    for (const specRef of ['absent', 'claim-only', 'work'] as const) {
      expect(specRestartArm(readings({ specRef, runningHere: true }))).toEqual({ arm: 'refused', reason: 'running' });
    }
  });

  it('starts an absent ref and deletes a claim-only ref first', () => {
    expect(specRestartArm(readings({ specRef: 'absent' }))).toEqual({ arm: 'start' });
    expect(specRestartArm(readings({ specRef: 'claim-only' }))).toEqual({ arm: 'delete-then-start' });
  });

  it('refuses unknown, open-pr and merged on the PR answer of a work ref', () => {
    expect(specRestartArm(readings({ pr: 'unknown' }))).toEqual({ arm: 'refused', reason: 'unknown' });
    expect(specRestartArm(readings({ pr: pr('OPEN') }))).toEqual({ arm: 'refused', reason: 'open-pr' });
    expect(specRestartArm(readings({ pr: pr('MERGED') }))).toEqual({ arm: 'refused', reason: 'merged' });
  });

  it('opens a PR for a written spec with no PR', () => {
    expect(specRestartArm(readings({ plan: { kind: 'read', text: WRITTEN } }))).toEqual({ arm: 'pr-opened' });
  });

  it('refuses plan-unreadable where the plan read failed, with or without a closed PR', () => {
    expect(specRestartArm(readings({ plan: { kind: 'unreadable' } }))).toEqual({ arm: 'refused', reason: 'plan-unreadable' });
    expect(specRestartArm(readings({ plan: { kind: 'unreadable' }, pr: pr('CLOSED') }))).toEqual({
      arm: 'refused',
      reason: 'plan-unreadable',
    });
  });

  it('deletes a missing plan as an empty spec, unlike an unreadable one', () => {
    expect(specRestartArm(readings({ plan: { kind: 'missing' } }))).toEqual({ arm: 'delete-then-start' });
    expect(specRestartArm(readings({ plan: { kind: 'unreadable' } }))).not.toEqual({ arm: 'delete-then-start' });
  });

  it('deletes an empty spec and a closed PR only where the host answers not-merged', () => {
    expect(specRestartArm(readings())).toEqual({ arm: 'delete-then-start' });
    expect(specRestartArm(readings({ pr: pr('CLOSED'), plan: { kind: 'read', text: WRITTEN } }))).toEqual({
      arm: 'delete-then-start',
    });
    expect(specRestartArm(readings({ merged: 'unknown' }))).toEqual({ arm: 'refused', reason: 'merged' });
    expect(specRestartArm(readings({ merged: 'merged' }))).toEqual({ arm: 'refused', reason: 'merged' });
  });
});
