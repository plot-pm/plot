import { describe, expect, it } from 'vitest';

import type { FixerAttemptsRecord } from '../src/entities/fixer-attempts.ts';
import type { Pr, PrState } from '../src/entities/pr.ts';
import type { PrIndex, PrIndexRow } from '../src/entities/pr-index.ts';
import { decodeRouteDecision, encodeRouteDecision, type RouteDecisionFileReading, type RouteDecisionRecord } from '../src/entities/route-decision.ts';
import type { TicketRecord } from '../src/entities/ticket-record.ts';
import { answered, failed } from '../src/port-result.ts';
import type { RouteDecisionStore } from '../src/ports/route-decision.ts';
import { highAttemptsOnHead, routeDecisionReading } from '../src/rules/route-decision.ts';
import { routeDecide, type RouteDecidePorts } from '../src/workflows/route-decide.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const T0 = Date.parse('2026-12-09T08:00:00.000Z');

const pr = (state: PrState, headSha = HEAD): Pr => ({
  number: 7, repo: '', head: 'feature/x', base: 'main', state, mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '',
  headSha, checksSha: headSha,
});

const heldRow: PrIndexRow = {
  number: 7, head: 'feature/x', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u',
  headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  plotReview: 'failure', plotReviewSha: HEAD, plotReviewJudged: 'failure', plotReviewCheckedSha: HEAD,
};

const indexOf = (...rows: PrIndexRow[]): PrIndex => ({ v: 10, connector: 'github', watermark: null, complete: true, at: '', rows } as unknown as PrIndex);

const VERDICT = (route: 'next-sprint' | 'fixer') => [
  `F1 HIGH leaks a token. Route: ${route} — the fix crosses the sprint`,
  'Findings: HIGH 1, MEDIUM 0, LOW 0',
  `Routes: HIGH fixer ${route === 'fixer' ? 1 : 0} ticket 0 next-sprint ${route === 'next-sprint' ? 1 : 0}; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0`,
].join('\n');

const attempt = (start?: 'failed') => ({ headSha: HEAD, finding: { kind: 'high', hash: 'h' }, ...(start === undefined ? {} : { start }) });
const attemptsOf = (...items: ReturnType<typeof attempt>[]): FixerAttemptsRecord => ({ v: 1, pr: 7, attempts: items }) as unknown as FixerAttemptsRecord;
const covering: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] };

const memory = (initial: RouteDecisionFileReading = { kind: 'absent' }, opts: { readFails?: boolean; writeFails?: boolean } = {}) => {
  let file = initial;
  const written: RouteDecisionRecord[] = [];
  const store: RouteDecisionStore = {
    read: async () => (opts.readFails === true ? failed<RouteDecisionFileReading>() : answered(file)),
    write: async (record) => {
      if (opts.writeFails === true) return failed<void>();
      written.push(record);
      file = { kind: 'record', record };
      return answered(undefined);
    },
  };
  return { store, written };
};

interface World {
  lookup?: Pr | null;
  rows?: PrIndexRow[];
  verdict?: string | null;
  attempts?: FixerAttemptsRecord | 'none' | 'unreadable';
  ticket?: TicketRecord | 'none' | 'unreadable';
}

const portsOf = (store: RouteDecisionStore, w: World = {}, over: Partial<RouteDecidePorts> = {}) => {
  const reads: string[] = [];
  const ports: RouteDecidePorts = {
    caller: 'person',
    who: 'jwloka',
    store,
    host: {
      prState: async () => { reads.push('host'); return answered(w.lookup === undefined ? pr('OPEN') : w.lookup); },
      backend: async () => answered('github'),
    },
    prIndex: { read: async () => { reads.push('index'); return answered(indexOf(...(w.rows ?? [heldRow]))); } },
    verdicts: { read: async () => { reads.push('verdict'); return answered(w.verdict === undefined ? VERDICT('next-sprint') : w.verdict); } },
    attempts: { read: async () => { reads.push('attempts'); return answered(w.attempts ?? attemptsOf()); } },
    tickets: { read: async () => { reads.push('tickets'); return answered(w.ticket ?? covering); } },
    now: () => T0,
    ...over,
  };
  return { ports, reads };
};

const record = (decision: 'accept' | 'fixer', over: Partial<RouteDecisionRecord> = {}): RouteDecisionFileReading => ({
  kind: 'record',
  record: { v: 1, pr: 7, head: HEAD, decision, at: new Date(T0).toISOString(), by: 'eins78', ...over },
});

describe('routeDecide', () => {
  it('records an accept where a ticket covers the head', async () => {
    const m = memory();
    const { ports } = portsOf(m.store);
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toEqual({
      ok: true, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka',
    });
    expect(m.written).toEqual([{ v: 1, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka', attempts: 0 }]);
  });

  it('records a fixer decision with budget left and reads no ticket', async () => {
    const m = memory();
    const { ports, reads } = portsOf(m.store, { attempts: attemptsOf(attempt()), ticket: 'unreadable' });
    const out = await routeDecide(ports, 7, HEAD, 'fixer');
    expect(out.ok).toBe(true);
    expect(m.written[0]).toMatchObject({ decision: 'fixer', attempts: 1 });
    expect(reads).not.toContain('tickets');
  });

  it('refuses unattended before any read', async () => {
    const m = memory();
    const { ports, reads } = portsOf(m.store, {}, { caller: 'unattended' });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'unattended' });
    expect(reads).toEqual([]);
    expect(m.written).toEqual([]);
  });

  it.each(['MERGED', 'CLOSED'] as const)('refuses pr-not-open for a %s PR', async (state) => {
    const m = memory();
    const { ports } = portsOf(m.store, { lookup: pr(state) });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'pr-not-open' });
  });

  it('refuses pr-not-open for a PR the host does not know', async () => {
    const { ports } = portsOf(memory().store, { lookup: null });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'pr-not-open' });
  });

  it('refuses head-moved where the host head is another commit', async () => {
    const { ports } = portsOf(memory().store, { lookup: pr('OPEN', OLD) });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'head-moved' });
  });

  it('refuses not-held where the head route is not next-sprint', async () => {
    const { ports } = portsOf(memory().store, { verdict: VERDICT('fixer') });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'not-held' });
  });

  it('refuses not-held where no verdict file exists for the head', async () => {
    const { ports } = portsOf(memory().store, { verdict: null });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'not-held' });
  });

  it('refuses not-held where the index row carries no HIGH on the head', async () => {
    const { ports } = portsOf(memory().store, { rows: [{ ...heldRow, plotReviewSha: OLD }] });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'not-held' });
  });

  it('refuses already-decided where an open decision names the head', async () => {
    const m = memory(record('accept'));
    const { ports } = portsOf(m.store);
    expect(await routeDecide(ports, 7, HEAD, 'fixer')).toMatchObject({ ok: false, reason: 'already-decided' });
    expect(m.written).toEqual([]);
  });

  it('admits a new decision once a fixer decision closed on a started attempt', async () => {
    const m = memory(record('fixer', { attempts: 0 }));
    const { ports } = portsOf(m.store, { attempts: attemptsOf(attempt()) });
    expect((await routeDecide(ports, 7, HEAD, 'accept')).ok).toBe(true);
    expect(m.written[0]).toMatchObject({ decision: 'accept', attempts: 1 });
  });

  it('admits a decision where the record names another head', async () => {
    const m = memory(record('accept', { head: OLD }));
    const { ports } = portsOf(m.store);
    expect((await routeDecide(ports, 7, HEAD, 'accept')).ok).toBe(true);
  });

  it('refuses budget-spent for a fixer decision on a spent HIGH budget', async () => {
    const { ports } = portsOf(memory().store, { attempts: attemptsOf(attempt(), attempt()) });
    expect(await routeDecide(ports, 7, HEAD, 'fixer')).toMatchObject({ ok: false, reason: 'budget-spent' });
  });

  it.each([
    ['no ticket record', 'none'],
    ['a pending ticket', { v: 1, pr: 7, ticket: 'pending' }],
    ['a ticket for another head', { ...covering, heads: [OLD] }],
  ] as const)('refuses ticket-not-covering for an accept with %s', async (_label, ticket) => {
    const { ports } = portsOf(memory().store, { ticket: ticket as TicketRecord | 'none' });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'ticket-not-covering' });
  });

  it('refuses unaskable where a read or the write fails, and writes nothing', async () => {
    expect(await routeDecide(portsOf(memory(undefined, { readFails: true }).store).ports, 7, HEAD, 'accept')).toMatchObject({ reason: 'unaskable' });
    expect(await routeDecide(portsOf(memory().store, { attempts: 'unreadable' }).ports, 7, HEAD, 'accept')).toMatchObject({ reason: 'unaskable' });
    expect(await routeDecide(portsOf(memory().store, { ticket: 'unreadable' }).ports, 7, HEAD, 'accept')).toMatchObject({ reason: 'unaskable' });
    expect(await routeDecide(portsOf(memory(undefined, { writeFails: true }).store).ports, 7, HEAD, 'accept')).toMatchObject({ reason: 'unaskable' });
  });

  it.each([
    ['the host lookup', { host: { prState: async () => failed<Pr | null>(), backend: async () => answered('github') } }],
    ['the backend', { host: { prState: async () => answered<Pr | null>(pr('OPEN')), backend: async () => failed<string>() } }],
    ['the PR index', { prIndex: { read: async () => failed<PrIndex | null>() } }],
    ['the verdict', { verdicts: { read: async () => failed<string | null>() } }],
    ['the ticket record', { tickets: { read: async () => failed<TicketRecord | 'none' | 'unreadable'>() } }],
  ] as const)('refuses unaskable where %s read fails', async (_label, over) => {
    const m = memory();
    const { ports } = portsOf(m.store, {}, over as Partial<RouteDecidePorts>);
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.written).toEqual([]);
  });

  it('refuses unaskable where the host names no head', async () => {
    const { ports } = portsOf(memory().store, { lookup: pr('OPEN', '') });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('refuses not-held where the PR index holds no store', async () => {
    const { ports } = portsOf(memory().store, {}, { prIndex: { read: async () => answered<PrIndex | null>(null) } });
    expect(await routeDecide(ports, 7, HEAD, 'accept')).toMatchObject({ ok: false, reason: 'not-held' });
  });

  it('replaces an unreadable decision file', async () => {
    const m = memory({ kind: 'unreadable' });
    const { ports } = portsOf(m.store);
    expect((await routeDecide(ports, 7, HEAD, 'accept')).ok).toBe(true);
  });
});

describe('decodeRouteDecision', () => {
  it('decodes a record with no attempts field', () => {
    const text = JSON.stringify({ v: 1, pr: 7, head: HEAD, decision: 'fixer', at: '2026-12-09T08:00:00.000Z', by: 'jwloka' });
    expect(decodeRouteDecision(text)).toEqual({ v: 1, pr: 7, head: HEAD, decision: 'fixer', at: '2026-12-09T08:00:00.000Z', by: 'jwloka' });
  });

  it('reads empty text, unparseable JSON and another shape as null', () => {
    expect(decodeRouteDecision('')).toBeNull();
    expect(decodeRouteDecision('{')).toBeNull();
    expect(decodeRouteDecision(JSON.stringify({ v: 2 }))).toBeNull();
  });

  it('round-trips an encoded record', () => {
    const r: RouteDecisionRecord = { v: 1, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka', attempts: 0 };
    expect(encodeRouteDecision(r).endsWith('\n')).toBe(true);
    expect(decodeRouteDecision(encodeRouteDecision(r))).toEqual(r);
  });
});

describe('routeDecisionReading', () => {
  it('counts no attempts on an unreadable attempts record', () => {
    expect(highAttemptsOnHead('unreadable', HEAD)).toBe(0);
  });

  it('reads a fixer decision with no attempts field as 0, so one started attempt closes it', () => {
    const file = record('fixer');
    expect(routeDecisionReading(file, HEAD, attemptsOf())).toEqual({ read: 'open', head: HEAD, decision: 'fixer' });
    expect(routeDecisionReading(file, HEAD, attemptsOf(attempt()))).toEqual({ read: 'none' });
  });
});
