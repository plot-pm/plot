import { describe, expect, it } from 'vitest';
import { activeSprintMembers, admitByCycle, planNamingBranch, ticketSliceOf, type AdmitReadings } from '../src/rules/admit-by-cycle.js';
import type { TicketRecord } from '../src/entities/ticket-record.js';

const plan = (state: string, issue = '#901', doneWhen = true): string =>
  [
    '# Fix the finding',
    '',
    '## Status',
    '',
    `- **State:** ${state}`,
    `- **Issue:** ${issue}`,
    '',
    '## Design',
    '',
    'Text.',
    '',
    ...(doneWhen ? ['## Done when', '', '- the finding is gone', ''] : []),
    '## Slices',
    '',
  ].join('\n');

const sprint = (state: string, extra: { must?: string[]; should?: string[]; deferred?: string[] } = {}): string =>
  [
    '# Sprint W50',
    '',
    `- **State:** ${state}`,
    '',
    '### Must Have',
    '',
    '- [ ] [item-plan] The item',
    ...(extra.must ?? []),
    '',
    '### Should Have',
    '',
    ...(extra.should ?? []),
    '',
    '### Could Have',
    '',
    '### Deferred',
    '',
    ...(extra.deferred ?? []),
    '',
    '## Notes',
    '',
    '### Scope Changes',
    '',
  ].join('\n');

const record = (routes: Record<string, 'same-sprint' | 'next-sprint'> = { aaa: 'same-sprint', bbb: 'same-sprint' }): TicketRecord => ({
  v: 1,
  pr: 12,
  ticket: 'opened',
  id: '#901',
  heads: ['aaa', 'bbb'],
  routes,
});

const readings = (over: Partial<AdmitReadings> = {}): AdmitReadings => ({
  slug: 'fix-finding',
  planText: plan('Approved'),
  pr: 12,
  ticketRecord: record(),
  item: { slug: 'item-plan', planText: plan('Approved', '#5') },
  sprints: [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active') }],
  ...over,
});

const reasonOf = (r: AdmitReadings): string => {
  const verdict = admitByCycle(r);
  return verdict.outcome === 'refused' ? verdict.reason : 'admit';
};

describe('admitByCycle', () => {
  it('admits an Approved plan naming PR 12s ticket, every head same-sprint, the item on a live Must line', () => {
    expect(admitByCycle(readings())).toEqual({
      outcome: 'admit',
      sprintFile: 'docs/sprints/2026-W50-s.md',
      item: 'item-plan',
      ticket: '#901',
      reason: 'admitted by the cycle: finding on #12 of [item-plan]',
    });
  });

  it('a person-approved ticket plan with author V, juror O and a shape route line beside its finding line is admitted', () => {
    // The readings carry no shape and no run-log line: admitByCycle reads
    // neither, so a shape route line on the plan PR cannot hold the plan.
    const approved = plan('Approved')
      .replace('- **Issue:** #901', '- **Issue:** #901\n- **Shape:** V\n- **Review:** pr\n- **Approved:** 2026-12-09 by jwloka (shape-disagreement, juror O)');
    expect(admitByCycle(readings({ planText: approved }))).toMatchObject({ outcome: 'admit', ticket: '#901' });
  });

  it('a Draft plan refuses plan-not-approved', () => {
    expect(reasonOf(readings({ planText: plan('Draft') }))).toBe('plan-not-approved');
  });

  it('a Delivered item refuses item-not-in-sprint', () => {
    expect(reasonOf(readings({ item: { slug: 'item-plan', planText: plan('Delivered', '#5') } }))).toBe('item-not-in-sprint');
  });

  it('a Released item refuses item-not-in-sprint', () => {
    expect(reasonOf(readings({ item: { slug: 'item-plan', planText: plan('Released', '#5') } }))).toBe('item-not-in-sprint');
  });

  it('an item on no active sprint refuses item-not-in-sprint', () => {
    expect(reasonOf(readings({ sprints: [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Committed') }] }))).toBe('item-not-in-sprint');
  });

  it('an item on two active sprints refuses sprint-ambiguous', () => {
    const sprints = [
      { file: 'docs/sprints/2026-W50-a.md', content: sprint('Active') },
      { file: 'docs/sprints/2026-W50-b.md', content: sprint('Active') },
    ];
    expect(reasonOf(readings({ sprints }))).toBe('sprint-ambiguous');
  });

  it('a plan already on a live line refuses already-member', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { should: ['- [ ] [fix-finding] Fix'] }) }];
    expect(reasonOf(readings({ sprints }))).toBe('already-member');
  });

  it('a plan on a struck line refuses removed-by-person', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { must: ['- [ ] ~~[fix-finding]~~ Fix'] }) }];
    expect(reasonOf(readings({ sprints }))).toBe('removed-by-person');
  });

  it('a plan on a deferred line refuses removed-by-person', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { deferred: ['- [ ] [fix-finding] Fix'] }) }];
    expect(reasonOf(readings({ sprints }))).toBe('removed-by-person');
  });

  it('a plan with no Done when refuses done-when-missing', () => {
    expect(reasonOf(readings({ planText: plan('Approved', '#901', false) }))).toBe('done-when-missing');
  });

  it('a **Done when** paragraph counts as a Done when', () => {
    const text = plan('Approved', '#901', false).replace('## Slices', '**Done when** the finding is gone.\n\n## Slices');
    expect(reasonOf(readings({ planText: text }))).toBe('admit');
  });

  it('a missing ticket record refuses not-a-finding-ticket', () => {
    expect(reasonOf(readings({ ticketRecord: 'none' }))).toBe('not-a-finding-ticket');
  });

  it('a pending ticket record refuses not-a-finding-ticket', () => {
    expect(reasonOf(readings({ ticketRecord: { v: 1, pr: 12, ticket: 'pending', at: '2026-12-09T00:00:00Z' } }))).toBe('not-a-finding-ticket');
  });

  it('an unreadable ticket record refuses unaskable, never not-a-finding-ticket', () => {
    expect(reasonOf(readings({ ticketRecord: 'unreadable' }))).toBe('unaskable');
  });

  it('a plan whose Issue names another ticket refuses not-a-finding-ticket', () => {
    expect(reasonOf(readings({ planText: plan('Approved', '#902') }))).toBe('not-a-finding-ticket');
  });

  it('a Jira key matches the record verbatim', () => {
    expect(reasonOf(readings({ planText: plan('Approved', 'PROJ-7'), ticketRecord: { v: 1, pr: 12, ticket: 'opened', id: 'PROJ-7', heads: ['aaa'], routes: { aaa: 'same-sprint' } } }))).toBe('admit');
  });

  it('no plan known behind the PR refuses not-a-finding-ticket', () => {
    expect(reasonOf(readings({ item: null }))).toBe('not-a-finding-ticket');
  });

  it('one head routed next-sprint refuses not-same-sprint', () => {
    expect(reasonOf(readings({ ticketRecord: record({ aaa: 'same-sprint', bbb: 'next-sprint' }) }))).toBe('not-same-sprint');
  });

  it('a head with no route refuses not-same-sprint', () => {
    expect(reasonOf(readings({ ticketRecord: record({ aaa: 'same-sprint' }) }))).toBe('not-same-sprint');
  });

  it('a record with no routes refuses not-same-sprint', () => {
    const unrouted: TicketRecord = { v: 1, pr: 12, ticket: 'opened', id: '#901', heads: ['aaa'] };
    expect(reasonOf(readings({ ticketRecord: unrouted }))).toBe('not-same-sprint');
  });

  it('a plan in no phase refuses plan-not-approved and says so', () => {
    const verdict = admitByCycle(readings({ planText: '# Fix finding\n\nIssue: #901\n' }));
    expect(verdict).toMatchObject({ outcome: 'refused', reason: 'plan-not-approved' });
    expect(verdict.outcome === 'refused' && verdict.detail).toContain('in no phase');
  });
});

const OPENED = '### Opened tickets\n\n- 2026-12-08: Opened ticket #901 from slice feature/item-slice\n';

describe('ticketSliceOf', () => {
  it('reads the slice an Active sprint records for the ticket', () => {
    expect(ticketSliceOf('#901', [{ file: 'a.md', content: sprint('Active') + OPENED }])).toBe('feature/item-slice');
  });

  it('a bare number matches the #-spelt record', () => {
    expect(ticketSliceOf('901', [{ file: 'a.md', content: sprint('Active') + OPENED }])).toBe('feature/item-slice');
  });

  it('a Committed sprint records nothing for the cycle', () => {
    expect(ticketSliceOf('#901', [{ file: 'a.md', content: sprint('Committed') + OPENED }])).toBeNull();
  });

  it('another ticket reads null', () => {
    expect(ticketSliceOf('#90', [{ file: 'a.md', content: sprint('Active') + OPENED }])).toBeNull();
  });
});

describe('activeSprintMembers', () => {
  it('lists the live members of Active sprints only, once each', () => {
    const sprints = [
      { file: 'a.md', content: sprint('Active', { should: ['- [ ] [other] O', '- [ ] ~~[gone]~~ G'] }) },
      { file: 'b.md', content: sprint('Active') },
      { file: 'c.md', content: sprint('Committed', { should: ['- [ ] [later] L'] }) },
    ];
    expect([...activeSprintMembers(sprints)].sort()).toEqual(['item-plan', 'other']);
  });
});

describe('planNamingBranch', () => {
  const withSlice = (branch: string): string => `${plan('Approved', '#5')}\n### Only\n\n- \`${branch}\` — the slice.\n`;

  it('answers the plan whose slices name the branch', () => {
    const plans = [
      { slug: 'a', planText: withSlice('feature/a-slice') },
      { slug: 'b', planText: withSlice('feature/item-slice') },
    ];
    expect(planNamingBranch('feature/item-slice', plans)?.slug).toBe('b');
  });

  it('answers null where no plan names it', () => {
    expect(planNamingBranch('feature/none', [{ slug: 'a', planText: withSlice('feature/a-slice') }])).toBeNull();
  });

  it('reads a configured prefix', () => {
    expect(planNamingBranch('work/item', [{ slug: 'a', planText: withSlice('work/item') }], ['work'])?.slug).toBe('a');
  });
});
