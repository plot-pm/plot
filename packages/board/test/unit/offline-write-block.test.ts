// While the page shows the service worker's copy, every write control that reads no `*Info` object is disabled with
// the offline reason through the `WriteBlock` context.
import { describe, expect, it } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import { AgentRowSchema, type AgentRow } from '../../src/contract/schema.ts';
import { OFFLINE_REASON, WriteBlock, blockedControl } from '../../src/app/lib/offline-copy.ts';
import { AmendControls, type AmendReadings } from '../../src/app/components/AmendControls.tsx';
import { AutoDispatchSwitch, AutoSwitch, ParallelAgentsStepper } from '../../src/app/components/FleetControls.tsx';
import { LooseDeleteButton } from '../../src/app/components/LooseDeleteButton.tsx';
import { PrHoldControl } from '../../src/app/components/PrHoldControl.tsx';
import { ReleaseClaimButton } from '../../src/app/components/ReleaseClaimButton.tsx';

const BRANCH = 'feature/a-slice';

const row = (): AgentRow => AgentRowSchema.parse({
  repo: 'plot', kind: 'branch', branch: BRANCH, plan: 'a-plan',
  planFile: '2026-12-07-a-plan.md', wave: 'Slice', state: 'open', phase: 'Development', planState: 'approved',
  group: null, ageMinutes: 0, note: '',
  pr: { number: 3971, url: '', draft: false, state: 'green', headSha: 'a'.repeat(40) }, branchUrl: '',
  worker: 'finished',
});

const readings: AmendReadings = { rows: [row()], roleRuns: [], editHolds: [], unattended: false };

const held: PrPersonHold = {
  holds: true, word: 'person-hold', pr: 3940, since: '2026-12-05T21:53:00.000Z', by: 'jwloka', reason: 'waits for the vendor',
};

const offline = (element: ReactElement) => renderToStaticMarkup(createElement(WriteBlock.Provider, { value: OFFLINE_REASON }, element));
const live = (element: ReactElement) => renderToStaticMarkup(element);
const escaped = OFFLINE_REASON.replace(/'/g, '&#x27;');

describe('blockedControl', () => {
  it('returns the control as it is where no block applies', () => {
    const control = { enabled: true, reason: null, label: 'Hold' };
    expect(blockedControl(control, null)).toBe(control);
  });

  it('disables the control with the block as its reason, and keeps its other fields', () => {
    expect(blockedControl({ enabled: true, reason: null, label: 'Hold' }, OFFLINE_REASON)).toEqual({ enabled: false, reason: OFFLINE_REASON, label: 'Hold' });
  });
});

describe('the write controls under WriteBlock', () => {
  it('disables Hold on a PR row with the offline reason', () => {
    const element = createElement(PrHoldControl, { pr: 3940, facts: { state: 'open', draft: false }, hold: held });
    expect(live(element)).not.toMatch(/data-pr-hold-button[^>]* disabled=""/);
    const html = offline(element);
    expect(html).toMatch(/<button[^>]*data-pr-hold-button[^>]* disabled=""/);
    expect(html).toContain(`<span data-pr-hold-disabled="true" class="text-slate-400">${escaped}</span>`);
  });

  it('disables Amend and Hold for edit with the offline reason', () => {
    const element = createElement(AmendControls, { branch: BRANCH, worker: 'finished', readings });
    expect(live(element)).not.toMatch(/data-amend-button[^>]*disabled=""/);
    const html = offline(element);
    expect(html).toMatch(/<button[^>]*data-amend-button[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*data-edit-hold-button="hold"[^>]*disabled=""/);
    expect(html).toContain(`<span data-amend-disabled="true" class="min-w-0 break-words text-slate-400">${escaped}</span>`);
  });

  it('marks Delete branch and Release claim aria-disabled, each described by the offline reason', () => {
    for (const element of [createElement(LooseDeleteButton, { branch: BRANCH }), createElement(ReleaseClaimButton, { branch: BRANCH })]) {
      expect(live(element)).not.toContain('aria-disabled');
      const html = offline(element);
      expect(html).toMatch(/<button[^>]*aria-describedby="[^"]+"[^>]*aria-disabled="true"/);
      expect(html).toMatch(new RegExp(`<span[^>]*role="tooltip"[^>]*data-action-reason=""[^>]*>${escaped}</span>`));
    }
  });

  it('disables the fleet switches and the parallel-agent stepper, each titled with the offline reason', () => {
    const switches = offline(createElement('div', null,
      createElement(AutoDispatchSwitch, { value: true }),
      createElement(AutoSwitch, { name: 'autoReview', value: false })));
    expect(switches.match(/<input type="checkbox"[^>]* disabled=""/g)).toHaveLength(2);
    expect(switches.match(new RegExp(`<label[^>]*title="${escaped}"`, 'g'))).toHaveLength(2);
    const stepper = offline(createElement(ParallelAgentsStepper, { value: 3 }));
    expect(stepper).toMatch(/role="spinbutton"[^>]*aria-disabled="true"/);
    expect(stepper.match(/<button[^>]* disabled=""/g)).toHaveLength(2);
  });
});
