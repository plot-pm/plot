// Amend and Hold for edit on the agent panel: always shown, disabled with the domain's reason.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EditHold } from '@plot-pm/domain/rules/edit-hold';
import { AgentRowSchema, type AgentRow } from '../../src/contract/schema.ts';
import { AmendControls, amendFactsOf, amendPrOf, type AmendReadings } from '../../src/app/components/AmendControls.tsx';

// FIXTURES FROM THE SCHEMAS, not from `../catalogue/`: importing the catalogue
// marks a file as a browser test, and this one drives no page.
const BRANCH = 'bug/the-board-amends-a-slice-in-review';
const HEAD = 'a'.repeat(40);

const row = (over: Partial<AgentRow> = {}): AgentRow => AgentRowSchema.parse({
  repo: 'plot', kind: 'branch', branch: BRANCH, plan: 'a-plan',
  planFile: '2026-12-07-a-plan.md', wave: 'Slice', state: 'open', phase: 'Development', planState: 'approved',
  group: null, ageMinutes: 0, note: '',
  pr: { number: 3971, url: '', draft: false, state: 'green', headSha: HEAD }, branchUrl: '',
  worker: 'finished', ...over,
});

const readings = (over: Partial<AmendReadings> = {}): AmendReadings => ({ rows: [row()], roleRuns: [], editHolds: [], unattended: false, ...over });

const render = (worker: string, read: AmendReadings) =>
  renderToStaticMarkup(createElement(AmendControls, { branch: BRANCH, worker, readings: read }));

describe('AmendControls', () => {
  it('shows Amend disabled with "worker running" for a running worker, and Hold for edit enabled', () => {
    const html = render('running', readings());
    expect(html).toMatch(/<button[^>]*data-amend-button[^>]*disabled=""[^>]*>Amend<\/button>/);
    expect(html).toContain('<span data-amend-disabled="true" class="min-w-0 break-words text-slate-400">worker running</span>');
    expect(html).toMatch(/<button[^>]*data-edit-hold-button="hold"[^>]*>Hold for edit<\/button>/);
    expect(html).not.toMatch(/data-edit-hold-button="hold"[^>]*disabled=""/);
  });

  it('shows Amend enabled for a finished worker with an open PR', () => {
    const html = render('finished', readings());
    expect(html).not.toMatch(/data-amend-button[^>]*disabled=""/);
    expect(html).not.toContain('data-amend-disabled');
  });

  it('shows Lift edit hold and the hold line on a held branch', () => {
    const hold: EditHold = { holds: true, word: 'person-hold', branch: BRANCH, since: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: 'hand edit' };
    const html = render('finished', readings({ editHolds: [hold] }));
    expect(html).toMatch(/<button[^>]*data-edit-hold-button="lift"[^>]*>Lift edit hold<\/button>/);
    expect(html).toContain('held by jwloka since 15:30 UTC · hand edit');
  });

  it('disables both controls on an unattended board, and never hides them', () => {
    const html = render('finished', readings({ unattended: true }));
    expect(html).toMatch(/data-amend-button[^>]*disabled=""/);
    expect(html).toMatch(/data-edit-hold-button="hold"[^>]*disabled=""/);
    expect(html.match(/text-slate-400">board runs unattended</g)).toHaveLength(2);
  });

  it('shows "PR not read" where the fleet lists no row for the branch', () => {
    expect(render('finished', readings({ rows: [] }))).toContain('PR not read');
  });
});

describe('amendPrOf and amendFactsOf', () => {
  it('reads the PR of a row', () => {
    expect(amendPrOf(undefined)).toEqual({ kind: 'unanswerable' });
    expect(amendPrOf(row({ pr: null }))).toEqual({ kind: 'none' });
    expect(amendPrOf(row({ state: 'merged' }))).toEqual({ kind: 'merged', number: 3971 });
    expect(amendPrOf(row({ pr: { ...row().pr!, state: 'closed' } }))).toEqual({ kind: 'closed', number: 3971 });
    expect(amendPrOf(row())).toEqual({ kind: 'open', number: 3971, head: HEAD });
  });

  it('reads a fixer in flight from the row or from an unstopped fixer run on the PR', () => {
    expect(amendFactsOf(readings(), BRANCH, 'finished', false).fixerInFlight).toBe(false);
    expect(amendFactsOf(readings({ rows: [row({ fixerInFlight: true })] }), BRANCH, 'finished', false).fixerInFlight).toBe(true);
    const run = { id: 'f', role: 'fixer' as const, pr: 3971, startedAt: null };
    expect(amendFactsOf(readings({ roleRuns: [run] }), BRANCH, 'finished', false).fixerInFlight).toBe(true);
    expect(amendFactsOf(readings({ roleRuns: [{ ...run, stopped: { reason: 'x', restart: '', log: '' } }] }), BRANCH, 'finished', false).fixerInFlight).toBe(false);
  });
});
