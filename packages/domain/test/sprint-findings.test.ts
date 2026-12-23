import { describe, expect, it } from 'vitest';

import type { Issue } from '../src/entities/issue.ts';
import type { FixerAttemptsFacts as FixerAttemptsRecord, RouteDecisionFacts as RouteDecisionRecord, TicketRecordFacts as TicketRecord } from '../src/entities/finding-facts.ts';
import type { RunLogLine } from '../src/entities/run-log-line.ts';
import { answered, failed, unaskable } from '../src/port-result.ts';
import { sprintFindings, type SprintFindingsInput, type SprintVerdictReading } from '../src/rules/sprint-findings.ts';

const PLAN = '2026-12-01-the-plan';
const SLUG = 'the-plan';
const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const AT = '2026-12-03T10:00:00.000Z';
const LATER = '2026-12-04T10:00:00.000Z';

const line = (over: Partial<RunLogLine>): RunLogLine => ({
  plan: PLAN,
  branch: 'feature/x',
  pr: '7',
  head: H1,
  step: 'route',
  outcome: '',
  at: AT,
  ...over,
});

const route = (outcome: string, over: Partial<RunLogLine> = {}): RunLogLine => line({ step: 'route', outcome, ...over });

const ROUTES_ZERO = 'Routes: HIGH fixer 0 ticket 0 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0';

const verdictText = (findings: readonly string[], counts: { high: number; medium: number; low: number }, routesLine: string | null): string =>
  [...findings, `Findings: HIGH ${counts.high}, MEDIUM ${counts.medium}, LOW ${counts.low}`, ...(routesLine === null ? [] : [routesLine]), ''].join('\n');

const verdict = (text: string, over: Partial<SprintVerdictReading> = {}): SprintVerdictReading => ({
  pr: 7,
  head: H1,
  plan: PLAN,
  at: AT,
  text,
  ...over,
});

const issue = (id: string, closedAt: string | null): Issue => ({
  id,
  title: '',
  url: '',
  createdAt: null,
  body: null,
  status: 'Done',
  statusCategory: 'Done',
  closedAt,
  assignees: [],
});

const input = (over: Partial<SprintFindingsInput>): SprintFindingsInput => ({
  start: '2026-12-01',
  end: '2026-12-07',
  plans: [SLUG],
  machine: 'zio',
  runLog: [],
  verdicts: [],
  attempts: [],
  tickets: [],
  decisions: [],
  closed: answered({ issues: [], complete: true, pages: 1 }),
  ...over,
});

const pushedAttempt = (head: string): FixerAttemptsRecord => ({
  pr: 7,
  attempts: [{ headSha: head, finding: { kind: 'high' }, pushedSha: H2 }],
});

const spentAttempts: FixerAttemptsRecord = {
  pr: 7,
  attempts: [
    { headSha: H1, finding: { kind: 'high' } },
    { headSha: H1, finding: { kind: 'high' } },
  ],
};

const ticket = (routes: Record<string, 'same-sprint' | 'next-sprint'>, id = 'PLOT-1'): TicketRecord => ({
  pr: 7,
  ticket: 'opened',
  id,
  heads: Object.keys(routes),
  routes,
});

const fixerStart = line({ step: 'fixer-start', outcome: 'moved' });
const fixerEnd = line({ step: 'fixer-end', outcome: 'moved', at: LATER });

describe('sprintFindings', () => {
  it('F1 HIGH routed fixer with a pushing fixer-end and no later head raising F1 gives fixed', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside the slice'), fixerStart, fixerEnd, route('fixer LOW F2: style', { head: H2, at: LATER })],
      attempts: [pushedAttempt(H1)],
    }));
    expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H1, severity: 'HIGH', route: 'fixer', reason: 'inside the slice', result: 'fixed' }]);
  });

  it('F1 HIGH routed ticket that the fixer fixed and pushed gives fixed', () => {
    const out = sprintFindings(input({
      runLog: [route('same-sprint HIGH F1: outside the slice'), fixerStart, fixerEnd],
      attempts: [pushedAttempt(H1)],
      tickets: [ticket({ [H1]: 'same-sprint' })],
    }));
    expect(out.keys[0]?.result).toBe('fixed');
  });

  it('F1 HIGH routed fixer that the fixer did not push reads by the other rules', () => {
    const out = sprintFindings(input({ runLog: [route('fixer HIGH F1: inside'), fixerStart, fixerEnd], attempts: [spentAttempts] }));
    expect(out.keys[0]?.result).toBe('open');
  });

  it('F1 HIGH routed fixer whose budget was spent and whose same-sprint ticket closed in the sprint gives ticketed', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside'), fixerStart],
      attempts: [spentAttempts],
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: answered({ issues: [issue('PLOT-1', '2026-12-05T09:00:00Z')], complete: true, pages: 1 }),
    }));
    expect(out.keys[0]).toMatchObject({ route: 'fixer', result: 'ticketed' });
  });

  it('the same ticket still open at the close gives open', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside'), fixerStart],
      attempts: [spentAttempts],
      tickets: [ticket({ [H1]: 'same-sprint' })],
    }));
    expect(out.keys[0]?.result).toBe('open');
  });

  it('a ticket closed after the sprint End gives open', () => {
    const out = sprintFindings(input({
      runLog: [route('same-sprint HIGH F1: outside')],
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: answered({ issues: [issue('PLOT-1', '2026-12-08T09:00:00Z')], complete: true, pages: 1 }),
    }));
    expect(out.keys[0]?.result).toBe('open');
  });

  it('F1 HIGH routed fixer with a by fixer line same-sprint on the same head shows route same-sprint and one row', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside'), fixerStart, route('same-sprint HIGH F1 by fixer: leaves the slice', { at: LATER })],
      attempts: [{ pr: 7, attempts: [{ headSha: H1, finding: { kind: 'high' }, rerouted: { route: 'ticket', reason: 'leaves the slice' } }] }],
    }));
    expect(out.keys).toHaveLength(1);
    expect(out.keys[0]).toMatchObject({ key: 'F1', route: 'same-sprint', reason: 'leaves the slice', result: 'open' });
  });

  it('F1 HIGH held route-next-sprint with an accept decision gives deferred and one person touch', () => {
    const decision: RouteDecisionRecord = { pr: 7, head: H1, decision: 'accept' };
    const out = sprintFindings(input({
      runLog: [route('next-sprint HIGH F1: a person decides'), line({ step: 'person', outcome: `route-decide: #7 accept`, at: LATER })],
      decisions: [decision],
    }));
    expect(out.keys[0]).toMatchObject({ route: 'next-sprint', reason: 'a person decides', result: 'deferred' });
    expect(out.touches).toEqual([{ at: LATER, act: 'route-decide', detail: '#7 accept', pr: '7' }]);
  });

  it('F1 HIGH covered by a next-sprint ticket gives deferred', () => {
    const out = sprintFindings(input({ runLog: [route('next-sprint HIGH F1: later')], tickets: [ticket({ [H1]: 'next-sprint' })] }));
    expect(out.keys[0]?.result).toBe('deferred');
  });

  it('F2 MEDIUM routed ticket beside a covering HIGH ticket gives recorded, not ticketed', () => {
    const out = sprintFindings(input({
      runLog: [route('same-sprint HIGH F1: outside'), route('same-sprint MEDIUM F2: outside')],
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: answered({ issues: [issue('PLOT-1', '2026-12-05T09:00:00Z')], complete: true, pages: 1 }),
    }));
    expect(out.keys.map((r) => [r.key, r.result])).toEqual([['F1', 'ticketed'], ['F2', 'recorded']]);
  });

  it('F3 MEDIUM routed next-sprint beside a next-sprint HIGH ticket gives recorded', () => {
    const out = sprintFindings(input({
      runLog: [route('next-sprint HIGH F1: later'), route('next-sprint MEDIUM F3: later')],
      tickets: [ticket({ [H1]: 'next-sprint' })],
    }));
    expect(out.keys.find((r) => r.key === 'F3')?.result).toBe('recorded');
  });

  it('F4 MEDIUM routed drop with a reason gives dropped', () => {
    const out = sprintFindings(input({ runLog: [route('drop MEDIUM F4: the comment is accurate')] }));
    expect(out.keys[0]).toMatchObject({ key: 'F4', route: 'drop', reason: 'the comment is accurate', result: 'dropped' });
  });

  it('F1 raised on two heads gives one row', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer MEDIUM F1: first'), route('fixer MEDIUM F1: second', { head: H2, at: LATER })],
    }));
    expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H2, severity: 'MEDIUM', route: 'fixer', reason: 'second', result: 'recorded' }]);
  });

  it('a PR with 30 LOW findings gives one LOW row with its counts', () => {
    const lows = Array.from({ length: 30 }, (_, i) => route(i < 20 ? `drop LOW F${i + 1}: noise` : `fixer LOW F${i + 1}: style`));
    const out = sprintFindings(input({ runLog: lows }));
    expect(out.keys).toEqual([]);
    expect(out.low).toEqual([{ pr: 7, count: 30, byRoute: { drop: 20, fixer: 10 }, byResult: { dropped: 20, recorded: 10 } }]);
    expect(out.markdown.split('\n').filter((l) => l.startsWith('| #7'))).toHaveLength(1);
  });

  it('a verdict with no Routes: line gives one unrouted row and the "before cut-over: 1 of 1" label', () => {
    const out = sprintFindings(input({ verdicts: [verdict(verdictText(['- HIGH a bug'], { high: 1, medium: 2, low: 0 }, null))] }));
    expect(out.keys).toEqual([]);
    expect(out.unrouted).toEqual([{ pr: 7, head: H1, high: 1, medium: 2, low: 0, reason: 'no-routes-line' }]);
    expect(out.cutOver).toEqual({ without: 1, of: 1 });
    expect(out.markdown).toContain('before cut-over: 1 of 1 verdicts carry no Routes: line');
    expect(out.shares.find((s) => s.severity === 'HIGH')).toEqual({ severity: 'HIGH', findings: 1, routed: 0, withoutRoute: 1, recorded: 0 });
  });

  it('a sprint whose verdicts all carry Routes: lines has no label', () => {
    const routed = verdictText(
      ['- F1 MEDIUM a nit. Route: drop — accurate'],
      { high: 0, medium: 1, low: 0 },
      'Routes: HIGH fixer 0 ticket 0 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 1; LOW fixer 0 ticket 0 next-sprint 0 drop 0',
    );
    const out = sprintFindings(input({ verdicts: [verdict(routed), verdict(verdictText([], { high: 0, medium: 0, low: 0 }, ROUTES_ZERO), { head: H2, at: LATER })] }));
    expect(out.cutOver).toBeNull();
    expect(out.markdown).not.toContain('before cut-over');
  });

  it('fixed, ticketed, deferred and dropped count as routed, per severity', () => {
    const out = sprintFindings(input({
      runLog: [
        route('fixer HIGH F1: inside'),
        fixerStart,
        route('same-sprint HIGH F2: outside', { pr: '8' }),
        route('next-sprint HIGH F3: later', { pr: '9' }),
        route('drop MEDIUM F4: accurate', { pr: '9' }),
        route('same-sprint HIGH F5: outside', { pr: '10' }),
        route('next-sprint MEDIUM F6: later', { pr: '10' }),
        route('drop LOW F7: noise', { pr: '10' }),
      ],
      attempts: [pushedAttempt(H1)],
      tickets: [{ ...ticket({ [H1]: 'same-sprint' }, 'PLOT-8'), pr: 8 }, { ...ticket({ [H1]: 'next-sprint' }, 'PLOT-9'), pr: 9 }],
      closed: answered({ issues: [issue('PLOT-8', '2026-12-05T09:00:00Z')], complete: true, pages: 1 }),
    }));
    expect(out.shares).toEqual([
      { severity: 'HIGH', findings: 4, routed: 3, withoutRoute: 1, recorded: 0 },
      { severity: 'MEDIUM', findings: 2, routed: 1, withoutRoute: 0, recorded: 1 },
      { severity: 'LOW', findings: 1, routed: 1, withoutRoute: 0, recorded: 0 },
    ]);
  });

  it('an unaskable closed listing gives every HIGH ticket open and names the answer', () => {
    const out = sprintFindings(input({
      runLog: [route('same-sprint HIGH F1: outside')],
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: unaskable('no closing date'),
    }));
    expect(out.keys[0]?.result).toBe('open');
    expect(out.closedAnswer).toBe('unaskable: no closing date');
    expect(out.markdown).toContain('Closed tickets: unaskable: no closing date.');
  });

  it('a failed closed listing is named apart from an empty one', () => {
    expect(sprintFindings(input({ closed: failed() })).closedAnswer).toBe('failed');
    expect(sprintFindings(input({})).closedAnswer).toBe('answered, 0 closed');
  });

  it('a key with no reviewer line in the run log reads its route from the verdict file', () => {
    const text = verdictText(
      ['- F1 HIGH a bug. Route: ticket — outside the slice', '- F2 LOW a nit. Route: drop — noise'],
      { high: 1, medium: 0, low: 1 },
      'Routes: HIGH fixer 0 ticket 1 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 1',
    );
    const out = sprintFindings(input({ runLog: [], verdicts: [verdict(text)] }));
    expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H1, severity: 'HIGH', route: 'same-sprint', reason: 'outside the slice', result: 'open' }]);
    expect(out.low).toEqual([{ pr: 7, count: 1, byRoute: { drop: 1 }, byResult: { dropped: 1 } }]);
  });

  it('a reviewer line wins over the verdict file for the same head and key', () => {
    const text = verdictText(
      ['- F1 MEDIUM a nit. Route: fixer — inside'],
      { high: 0, medium: 1, low: 0 },
      'Routes: HIGH fixer 0 ticket 0 next-sprint 0; MEDIUM fixer 1 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0',
    );
    const out = sprintFindings(input({ runLog: [route('drop MEDIUM F1: line reason')], verdicts: [verdict(text)] }));
    expect(out.keys).toHaveLength(1);
    expect(out.keys[0]).toMatchObject({ route: 'drop', reason: 'line reason' });
  });

  it('a PR of a plan the sprint does not name gives none', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside', { plan: '2026-12-01-another-plan' })],
      verdicts: [verdict(verdictText([], { high: 1, medium: 0, low: 0 }, null), { plan: 'another-plan' })],
    }));
    expect(out.keys).toEqual([]);
    expect(out.unrouted).toEqual([]);
    expect(out.cutOver).toBeNull();
  });

  it('a line outside the dates gives none', () => {
    const out = sprintFindings(input({
      runLog: [route('fixer HIGH F1: inside', { at: '2026-11-30T23:59:59Z' }), route('fixer HIGH F2: inside', { at: '2026-12-08T00:00:00Z' }), line({ step: 'person', outcome: 'approve: x', at: '2026-12-08T00:00:01Z' })],
    }));
    expect(out.keys).toEqual([]);
    expect(out.touches).toEqual([]);
    expect(out.lines).toEqual({ read: 3, inside: 0 });
  });

  it('no run log gives the "no run log on this machine" line', () => {
    const out = sprintFindings(input({ runLog: null }));
    expect(out.lines).toBeNull();
    expect(out.touches).toEqual([]);
    const touches = out.markdown.slice(out.markdown.indexOf('### Person touches'));
    expect(touches).toContain('no run log on this machine');
    expect(touches).not.toContain('| When |');
  });

  it('writes one Person touches row per person line, headed "acts a controller sees", naming the machine and the line count', () => {
    const out = sprintFindings(input({ runLog: [line({ step: 'person', outcome: 'pr-hold: #7 reason | with a pipe' }), route('fixer HIGH F1: inside')] }));
    expect(out.markdown).toMatch(/### Person touches\n\nacts a controller sees, read on zio from 2 run-log lines/);
    expect(out.markdown).toContain('| pr-hold | #7 reason \\| with a pipe | #7 |');
    expect(out.markdown).toContain('Read on zio: 2 run-log lines, 2 from 2026-12-01 to 2026-12-07.');
  });

  it('a key-free unrouted line with no verdict counts one finding at its severity, the first line per head', () => {
    const H3 = 'c'.repeat(40);
    const out = sprintFindings(input({
      runLog: [
        route('unrouted HIGH: no verdict'),
        route('unrouted MEDIUM: a second line on the head', { at: LATER }),
        route('unrouted MEDIUM: no verdict', { head: H2, at: LATER }),
        route('unrouted LOW: no verdict', { head: H3, at: '2026-12-05T10:00:00.000Z' }),
      ],
    }));
    expect(out.unrouted).toEqual([
      { pr: 7, head: H1, high: 1, medium: 0, low: 0, reason: 'no verdict' },
      { pr: 7, head: H2, high: 0, medium: 1, low: 0, reason: 'no verdict' },
      { pr: 7, head: H3, high: 0, medium: 0, low: 1, reason: 'no verdict' },
    ]);
    expect(out.shares.map((s) => s.withoutRoute)).toEqual([1, 1, 1]);
  });

  it('a verdict that counts no findings clears the unrouted row of its head', () => {
    const out = sprintFindings(input({
      runLog: [route('unrouted HIGH: no verdict')],
      verdicts: [verdict(verdictText([], { high: 0, medium: 0, low: 0 }, null))],
    }));
    expect(out.unrouted).toEqual([]);
    expect(out.cutOver).toEqual({ without: 1, of: 1 });
  });

  it('a verdict with a refused Routes: line gives an unrouted row with the reason routes-refused', () => {
    const out = sprintFindings(input({ verdicts: [verdict(verdictText([], { high: 1, medium: 0, low: 0 }, 'Routes: not a routes line'))] }));
    expect(out.unrouted).toEqual([{ pr: 7, head: H1, high: 1, medium: 0, low: 0, reason: 'routes-refused' }]);
    expect(out.cutOver).toBeNull();
  });

  it('a verdict with no Findings: line gives no unrouted row', () => {
    const out = sprintFindings(input({ verdicts: [verdict('no counts here\n')] }));
    expect(out.unrouted).toEqual([]);
    expect(out.cutOver).toEqual({ without: 1, of: 1 });
  });

  it('an incomplete closed listing is named, and an issue with no closing date closes no ticket', () => {
    const out = sprintFindings(input({
      runLog: [route('same-sprint HIGH F1: outside')],
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: answered({ issues: [issue('PLOT-1', null)], complete: false, pages: 1 }),
    }));
    expect(out.closedAnswer).toBe('answered, 1 closed, incomplete');
    expect(out.keys[0]?.result).toBe('open');
  });

  it('skips a refused person line, a fixer-start that did not move, a refused route line and a key-free routed line', () => {
    const out = sprintFindings(input({
      runLog: [
        line({ step: 'person', outcome: 'not a person act' }),
        route('fixer HIGH F1: inside'),
        line({ step: 'fixer-start', outcome: 'stayed' }),
        route('drop HIGH F2: a HIGH drop is refused'),
        route('fixer HIGH: no key'),
      ],
      attempts: [pushedAttempt(H1)],
    }));
    expect(out.touches).toEqual([]);
    expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H1, severity: 'HIGH', route: 'fixer', reason: 'inside', result: 'open' }]);
  });

  it('keeps the first reviewer line for a head and key', () => {
    const out = sprintFindings(input({ runLog: [route('fixer MEDIUM F1: first'), route('drop MEDIUM F1: second', { at: LATER })] }));
    expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H1, severity: 'MEDIUM', route: 'fixer', reason: 'first', result: 'recorded' }]);
  });

  describe('a ticket plan waiting for a person', () => {
    const TICKET_PLAN = '2026-12-02-fix-the-finding';
    const P1 = 'c'.repeat(40);
    const P2 = 'd'.repeat(40);
    const shapeLine = (outcome: string, over: Partial<RunLogLine> = {}): RunLogLine =>
      route(outcome, { plan: TICKET_PLAN, branch: '', pr: '41', head: P1, ...over });
    const covered = {
      tickets: [ticket({ [H1]: 'same-sprint' })],
      closed: answered({ issues: [issue('PLOT-1', '2026-12-05T09:00:00Z')], complete: true, pages: 1 }),
    };

    it('a finding with a covering ticket beside a shape-disagreement line on the ticket plan PR gives the finding one result, ticketed, and one waiting row', () => {
      const out = sprintFindings(input({
        runLog: [route('same-sprint HIGH F1: outside the slice'), shapeLine('next-sprint HIGH: shape-disagreement — a person approves the plan')],
        ...covered,
      }));
      expect(out.keys).toEqual([{ pr: 7, key: 'F1', head: H1, severity: 'HIGH', route: 'same-sprint', reason: 'outside the slice', result: 'ticketed' }]);
      expect(out.waiting).toEqual([{ plan: TICKET_PLAN, pr: 41, head: P1, causes: ['shape-disagreement'], approvedByPerson: false }]);
      expect(out.markdown).toContain('**Ticket plans waiting for a person**');
      expect(out.markdown).toContain(`| ${TICKET_PLAN} | #41 | ${P1.slice(0, 12)} | shape-disagreement |  |`);
    });

    it('the shape line adds to no share', () => {
      const without = sprintFindings(input({ runLog: [route('same-sprint HIGH F1: outside the slice')], ...covered }));
      const beside = sprintFindings(input({
        runLog: [route('same-sprint HIGH F1: outside the slice'), shapeLine('next-sprint HIGH: shape-disagreement — a person approves the plan')],
        ...covered,
      }));
      expect(beside.shares).toEqual(without.shares);
      expect(beside.unrouted).toEqual([]);
      expect(beside.low).toEqual([]);
    });

    it('a shape line on a plan the sprint names still gives no finding', () => {
      const out = sprintFindings(input({ runLog: [shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { plan: PLAN })] }));
      expect(out.keys).toEqual([]);
      expect(out.waiting).toHaveLength(1);
      expect(out.shares.every((share) => share.findings === 0)).toBe(true);
    });

    it('two heads and two causes give one row with the newest head and both causes', () => {
      const out = sprintFindings(input({
        runLog: [
          shapeLine('next-sprint HIGH: shape-juror-absent — the shape round ended with no juror letter'),
          shapeLine('next-sprint HIGH: shape-disagreement — a person approves the plan', { head: P2, at: LATER }),
        ],
      }));
      expect(out.waiting).toEqual([{ plan: TICKET_PLAN, pr: 41, head: P2, causes: ['shape-juror-absent', 'shape-disagreement'], approvedByPerson: false }]);
    });

    it('an older line read after a newer one keeps the newer head, and a repeated cause counts once', () => {
      const out = sprintFindings(input({
        runLog: [
          shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { head: P2, at: LATER }),
          shapeLine('next-sprint HIGH: shape-o — a person approves the plan'),
        ],
      }));
      expect(out.waiting).toEqual([{ plan: TICKET_PLAN, pr: 41, head: P2, causes: ['shape-o'], approvedByPerson: false }]);
    });

    it('a shape line with no PR or no head gives no row and no finding', () => {
      const out = sprintFindings(input({
        runLog: [
          shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { pr: '' }),
          shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { pr: '0' }),
          shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { head: '' }),
        ],
      }));
      expect(out.waiting).toEqual([]);
      expect(out.keys).toEqual([]);
    });

    it('a plan approved inside the dates is marked approved by a person, and one approved after the End is not', () => {
      const runLog = [shapeLine('next-sprint MEDIUM: shape-h — split into separate plans')];
      const inside = sprintFindings(input({ runLog, approvedAt: { [TICKET_PLAN]: '2026-12-06' } }));
      expect(inside.waiting[0]?.approvedByPerson).toBe(true);
      expect(inside.markdown).toContain('| shape-h | approved by a person |');
      const after = sprintFindings(input({ runLog, approvedAt: { 'fix-the-finding': '2026-12-09' } }));
      expect(after.waiting[0]?.approvedByPerson).toBe(false);
    });

    it('a shape line outside the dates gives no row, and no line gives the none group', () => {
      const out = sprintFindings(input({ runLog: [shapeLine('next-sprint HIGH: shape-o — a person approves the plan', { at: '2026-12-09T10:00:00.000Z' })] }));
      expect(out.waiting).toEqual([]);
      expect(out.markdown).toContain('**Ticket plans waiting for a person**\n\nnone');
    });
  });

  it('writes an empty PR cell for a person line that names no PR', () => {
    const out = sprintFindings(input({ runLog: [line({ step: 'person', outcome: 'pr-hold: all', pr: '' })] }));
    expect(out.markdown).toContain(`| ${AT} | pr-hold | all |  |`);
  });
});
