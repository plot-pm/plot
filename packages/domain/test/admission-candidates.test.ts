import { describe, expect, it } from 'vitest';
import { admissionCandidates, type AdmissionReadings, type AdmissionTicket } from '../src/rules/admission-candidates.js';

const plan = (state: string, issue: string, slices = ''): string =>
  ['# A plan', '', '## Status', '', `- **State:** ${state}`, `- **Issue:** ${issue}`, '', '## Done when', '', '- done', '', '## Slices', '', slices].join('\n');

const ITEM = plan('Approved', '#5', '### Only\n\n- `feature/item-slice` — the slice.\n');

const sprint = (state: string, lines: { should?: string[]; deferred?: string[] } = {}): string =>
  [
    '# Sprint W50',
    '',
    `- **State:** ${state}`,
    '',
    '### Must Have',
    '',
    '- [ ] [item-plan] The item',
    '',
    '### Should Have',
    '',
    ...(lines.should ?? []),
    '',
    '### Could Have',
    '',
    '### Deferred',
    '',
    ...(lines.deferred ?? []),
    '',
    '## Notes',
    '',
    '### Opened tickets',
    '',
    '- 2026-12-08: Opened ticket #12 from slice feature/item-slice',
    '',
  ].join('\n');

const ticket = (over: Partial<{ id: string; routes: Record<string, 'same-sprint' | 'next-sprint'> }> = {}): AdmissionTicket => ({
  pr: 12,
  record: { v: 1, pr: 12, ticket: 'opened', id: over.id ?? '#12', heads: ['aaa', 'bbb'], routes: over.routes ?? { aaa: 'same-sprint', bbb: 'same-sprint' } },
});

const readings = (over: Partial<AdmissionReadings> = {}): AdmissionReadings => ({
  plans: [
    { file: 'docs/plans/2026-12-01-item-plan.md', text: ITEM },
    { file: 'docs/plans/2026-12-09-fix-finding.md', text: plan('Approved', '#12') },
  ],
  tickets: [ticket()],
  sprints: [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active') }],
  ...over,
});

describe('admissionCandidates', () => {
  it('an Approved plan naming PR 12s ticket, every head same-sprint, is a candidate for the Active sprint', () => {
    expect(admissionCandidates(readings())).toEqual({
      candidates: [{ slug: 'fix-finding', plan: '2026-12-09-fix-finding', pr: 12, head: 'bbb', sprint: 's' }],
      holds: [],
    });
  });

  it('a bare-number ticket id matches the #-spelt Issue field', () => {
    const r = readings({ tickets: [ticket({ id: '12' })] });
    expect(admissionCandidates(r).candidates.map((c) => c.slug)).toEqual(['fix-finding']);
  });

  it('a Jira key matches as itself', () => {
    const r = readings({
      plans: [readings().plans[0]!, { file: 'docs/plans/2026-12-09-fix-finding.md', text: plan('Approved', 'PROJ-123') }],
      tickets: [ticket({ id: 'PROJ-123' })],
      sprints: [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active').replace('Opened ticket #12', 'Opened ticket PROJ-123') }],
    });
    expect(admissionCandidates(r).candidates.map((c) => c.slug)).toEqual(['fix-finding']);
  });

  it('no ticket record gives neither a candidate nor a hold', () => {
    expect(admissionCandidates(readings({ tickets: [] }))).toEqual({ candidates: [], holds: [] });
  });

  it('a Draft plan is no candidate', () => {
    const r = readings({ plans: [readings().plans[0]!, { file: 'docs/plans/2026-12-09-fix-finding.md', text: plan('Draft', '#12') }] });
    expect(admissionCandidates(r)).toEqual({ candidates: [], holds: [] });
  });

  it('a head routed next-sprint gives no candidate', () => {
    expect(admissionCandidates(readings({ tickets: [ticket({ routes: { aaa: 'same-sprint', bbb: 'next-sprint' } })] }))).toEqual({ candidates: [], holds: [] });
  });

  it('a head with no route gives no candidate', () => {
    expect(admissionCandidates(readings({ tickets: [ticket({ routes: { aaa: 'same-sprint' } })] }))).toEqual({ candidates: [], holds: [] });
  });

  it('a plan on a struck sprint line gives no candidate and no hold', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { should: ['- [ ] ~~[fix-finding]~~ Fix'] }) }];
    expect(admissionCandidates(readings({ sprints }))).toEqual({ candidates: [], holds: [] });
  });

  it('a plan on a deferred line gives no candidate and no hold', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { deferred: ['- [ ] [fix-finding] Fix'] }) }];
    expect(admissionCandidates(readings({ sprints }))).toEqual({ candidates: [], holds: [] });
  });

  it('a plan on a live line gives no candidate', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { should: ['- [ ] [fix-finding] Fix'] }) }];
    expect(admissionCandidates(readings({ sprints }))).toEqual({ candidates: [], holds: [] });
  });

  it('an unreadable record holds as record-unreadable and is not read as no ticket', () => {
    expect(admissionCandidates(readings({ tickets: [{ pr: 12, record: 'unreadable' }] })).holds.map((h) => h.reason)).toEqual(['record-unreadable']);
  });

  it('no Active sprint holds no-sprint', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Committed') }];
    expect(admissionCandidates(readings({ sprints }))).toMatchObject({ candidates: [], holds: [{ reason: 'no-sprint', slug: 'fix-finding', pr: 12 }] });
  });

  it('two Active sprints holding the item hold sprint-ambiguous', () => {
    const sprints = [
      { file: 'docs/sprints/2026-W50-s.md', content: sprint('Active') },
      { file: 'docs/sprints/2026-W51-t.md', content: sprint('Active') },
    ];
    expect(admissionCandidates(readings({ sprints }))).toMatchObject({ candidates: [], holds: [{ reason: 'sprint-ambiguous', slug: 'fix-finding' }] });
  });

  it('a plan matched by two records is a candidate once, for the lower PR', () => {
    const second: AdmissionTicket = { pr: 30, record: { ...(ticket().record as object), pr: 30 } as AdmissionTicket['record'] };
    expect(admissionCandidates(readings({ tickets: [second, ticket()] })).candidates.map((c) => c.pr)).toEqual([12]);
  });

  it('a record with no routes gives no candidate', () => {
    const record = { v: 1, pr: 12, ticket: 'opened', id: '#12', heads: ['aaa'] } as AdmissionTicket['record'];
    expect(admissionCandidates(readings({ tickets: [{ pr: 12, record }] }))).toEqual({ candidates: [], holds: [] });
  });

  it('a sprint line naming a plan with no file does not hide the plan behind the PR', () => {
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active', { should: ['- [ ] [gone-plan] A plan with no file'] }) }];
    expect(admissionCandidates(readings({ sprints })).candidates.map((c) => c.slug)).toEqual(['fix-finding']);
  });

  it('a declared branch prefix finds the slice behind the PR', () => {
    const plans = [
      { file: 'docs/plans/2026-12-01-item-plan.md', text: plan('Approved', '#5', '### Only\n\n- `work/item-slice` — the slice.\n') },
      readings().plans[1]!,
    ];
    const sprints = [{ file: 'docs/sprints/2026-W50-s.md', content: sprint('Active').replace('feature/item-slice', 'work/item-slice') }];
    expect(admissionCandidates(readings({ plans, sprints, prefixes: ['work'] })).candidates.map((c) => c.slug)).toEqual(['fix-finding']);
    expect(admissionCandidates(readings({ plans, sprints })).holds.map((h) => h.reason)).toEqual(['no-sprint']);
  });
});
