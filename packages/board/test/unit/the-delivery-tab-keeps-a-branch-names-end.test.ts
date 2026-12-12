import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { agentRowCells, elideMiddle, ACTING_ON_CHARS, WORK_BRANCH_CHARS, type AgentPlacement } from '@plot-pm/domain';
import { FleetAgentRow, FLEET_AGENT_TRACKS } from '../../src/app/components/FleetAgentRow.tsx';
import { TupleRowView, WorkGridContext, WORK_GRID_TRACKS } from '../../src/app/components/TupleRow.tsx';
import type { LinkHandlers } from '../../src/app/components/DeliveryRows.tsx';
import type { TupleRow } from '../../src/app/lib/tuple-row.ts';

/**
 * Issue #3839: the Delivery tab cut the END of a branch name, the part that tells two agents apart. The Fleet row's
 * branch and plan lines and the Work items chip now show the name through `elideMiddle` and keep the whole name as
 * the tooltip and the link target.
 */
const handlers: LinkHandlers = {
  context: {
    plan: '',
    branchUrlBase: 'https://github.com/tiny/garden/tree/',
    prUrl: (pr) => `https://github.com/tiny/garden/pull/${pr}`,
    checksUrl: (pr) => `https://github.com/tiny/garden/pull/${pr}/checks`,
    planFileOf: () => '',
    branchOfAgent: () => '',
  },
  onPlan: () => undefined,
  onReveal: () => undefined,
  onAct: () => undefined,
  onJump: () => undefined,
};

const BRANCH = 'infra/base-without-probe-and-a-much-longer-tail';
const PLAN = 'the-delivery-tab-names-the-branch-an-agent-works-on';

const fleetRow = (): string => {
  const placement: AgentPlacement = { id: 'agent-9', role: 'loop', section: 'fleet', group: 'working', actsOn: 'slice:a', linked: true, blockedOn: null };
  const cells = agentRowCells(placement, { branch: BRANCH, plan: PLAN, slice: 'Names' });
  return renderToStaticMarkup(createElement(FleetAgentRow, {
    id: 'agent-9',
    cells,
    handlers,
    role: 'loop',
    facts: { anchorId: null, availability: '', undeclared: false, note: '' },
  }));
};

const text = (html: string): string => html.replace(/<[^>]+>/g, '');

describe('the Fleet row names the branch an agent works on', () => {
  it('shows the branch elided in the middle, keeping infra/ and the end', () => {
    const shown = elideMiddle(BRANCH, ACTING_ON_CHARS);
    expect(shown.startsWith('infra/…')).toBe(true);
    expect(text(fleetRow())).toContain(shown);
  });

  it('sets the FULL branch as title, as its hook and as the link target, not the elided text', () => {
    const html = fleetRow();
    expect(html).toContain(`title="${BRANCH}"`);
    expect(html).toContain(`data-agent-branch="${BRANCH}"`);
    expect(html).toContain(`href="https://github.com/tiny/garden/tree/${encodeURIComponent(BRANCH)}"`);
    expect(html).not.toContain(`title="${elideMiddle(BRANCH, ACTING_ON_CHARS)}"`);
  });

  it('shows the plan elided with the full plan name as title', () => {
    const html = fleetRow();
    expect(text(html)).toContain(elideMiddle(PLAN, ACTING_ON_CHARS));
    expect(html).toContain(`title="${PLAN}"`);
    expect(html).toContain(`data-agent-plan="${PLAN}"`);
  });

  it('gives Agent a fixed 9rem and Acting on minmax(0,2fr)', () => {
    expect(FLEET_AGENT_TRACKS).toMatch(/^grid-cols-\[9rem_5rem_minmax\(0,2fr\)_/);
    expect(fleetRow()).toContain(FLEET_AGENT_TRACKS);
  });
});

const prRow: TupleRow = {
  kind: 'pr',
  kindLabel: 'PR',
  name: { what: 'pr', label: '#358', href: 'https://github.com/tiny/garden/pull/358' },
  links: [
    { what: 'pr', label: '#358', href: 'https://github.com/tiny/garden/pull/358' },
    { what: 'branch', label: 'feature/standardize-port-handling-everywhere', href: 'https://github.com/tiny/garden/tree/feature/standardize-port-handling-everywhere' },
  ],
  status: '',
  age: { text: '2d', label: '' },
};

const workRow = (row: TupleRow): string => renderToStaticMarkup(
  createElement(WorkGridContext.Provider, { value: true }, createElement(TupleRowView, { tuple: row })),
);

describe('the Work items chip names its branch', () => {
  it('renders the elided name with the full name as title', () => {
    const full = 'feature/standardize-port-handling-everywhere';
    const shown = elideMiddle(full, WORK_BRANCH_CHARS);
    const html = workRow(prRow);
    expect(shown).toHaveLength(WORK_BRANCH_CHARS);
    expect(shown.endsWith('everywhere')).toBe(true);
    expect(html).toMatch(new RegExp(`<span data-elided-label="true" title="${full}"[^>]*>${shown}</span>`));
    expect(html).toContain(`data-branch="${full}"`);
  });

  it('leaves a branch that fits whole and adds no ellipsis', () => {
    const html = workRow({ ...prRow, links: [prRow.links[0]!, { what: 'branch', label: 'bug/x', href: '' }] });
    expect(html).not.toContain('data-elided-label');
    expect(text(html)).not.toContain('…');
  });

  it('keeps the chip from shrinking from sm up, lets it shrink below sm, and a floor under the plan name', () => {
    expect(workRow(prRow)).toMatch(/data-item-links="true" class="flex min-w-0 max-w-full sm:shrink-0 /);
    expect(WORK_GRID_TRACKS).toContain('minmax(6rem,12rem)');
  });
});
