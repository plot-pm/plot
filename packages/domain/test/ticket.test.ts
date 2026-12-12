import { describe, expect, it } from 'vitest';
import { decodeTicketRecord, encodeTicketRecord, type TicketRecord } from '../src/entities/ticket-record.ts';
import { acceptedReading, reviewStatus, ticketFindingsBody, ticketReading, type AcceptedReading, type TicketReading } from '../src/rules/ticket.ts';
import type { RouteDecisionFileReading } from '../src/entities/route-decision.ts';

const HEAD = 'a'.repeat(40);
const opened: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] };
const counts = { high: 2, medium: 1, low: 0 };
const SPENT: AcceptedReading = { budgetSpent: true, personAccepted: false, rerouted: false };
const NOT: AcceptedReading = { budgetSpent: false, personAccepted: false, rerouted: false };

describe('decodeTicketRecord', () => {
  it('keeps empty, unreadable and wrong-version text apart', () => {
    expect(decodeTicketRecord('')).toBe('none');
    expect(decodeTicketRecord('{')).toBe('unreadable');
    expect(decodeTicketRecord(JSON.stringify({ ...opened, v: 2 }))).toBe('unreadable');
  });

  it('round-trips pending and opened records', () => {
    const pending: TicketRecord = { v: 1, pr: 7, ticket: 'pending', at: '2026-10-31T00:00:00.000Z' };
    expect(decodeTicketRecord(encodeTicketRecord(pending))).toEqual(pending);
    expect(decodeTicketRecord(encodeTicketRecord(opened))).toEqual(opened);
  });
});

describe('ticketReading', () => {
  it('tells none, pending, opened and unreadable apart', () => {
    expect(ticketReading('none', HEAD)).toEqual({ read: 'record', ticket: 'none' });
    expect(ticketReading({ v: 1, pr: 7, ticket: 'pending', at: 'x' }, HEAD)).toEqual({ read: 'record', ticket: 'pending' });
    expect(ticketReading(opened, HEAD)).toEqual({ read: 'record', ticket: 'opened', id: '#12', coversHead: true });
    expect(ticketReading(opened, 'b'.repeat(40))).toMatchObject({ coversHead: false });
    expect(ticketReading('unreadable', HEAD)).toEqual({ read: 'unread' });
  });
});

describe('reviewStatus', () => {
  const confirmed: TicketReading = { read: 'record', ticket: 'opened', id: '#12', coversHead: true };

  it('accepts a HIGH only when the ticket is confirmed AND the attempts are spent', () => {
    expect(reviewStatus(counts, confirmed, SPENT)).toEqual({ state: 'success', description: '2 HIGH findings; ticketed #12' });
    expect(reviewStatus(counts, confirmed, NOT).state).toBe('failure');
    expect(reviewStatus(counts, { read: 'record', ticket: 'pending' }, SPENT).state).toBe('failure');
    expect(reviewStatus(counts, { read: 'record', ticket: 'none' }, SPENT).state).toBe('failure');
    expect(reviewStatus(counts, { ...confirmed, coversHead: false }, SPENT).state).toBe('failure');
    expect(reviewStatus(counts, { read: 'unread' }, SPENT).state).toBe('failure');
  });

  it('does not accept a HIGH whose own attempts are unspent', () => {
    const ci = (i: number) => ({ headSha: `${i}`.repeat(40), finding: { kind: 'ci' as const, runId: `${i}` } });
    const spent = { v: 1 as const, pr: 7, attempts: [ci(1), ci(2)] };
    expect(reviewStatus(counts, confirmed, acceptedReading(spent, HEAD, { kind: 'absent' })).state).toBe('failure');
  });

  it('accepts a HIGH a person accepted on this head with budget left', () => {
    const decided = (head: string): RouteDecisionFileReading => ({
      kind: 'record',
      record: { v: 1, pr: 7, head, decision: 'accept', at: '2026-12-09T00:00:00.000Z', by: 'jwloka', attempts: 0 },
    });
    expect(reviewStatus(counts, confirmed, acceptedReading('none', HEAD, decided(HEAD))).state).toBe('success');
    expect(reviewStatus(counts, confirmed, acceptedReading('none', HEAD, decided('b'.repeat(40)))).state).toBe('failure');
    const high = (i: number) => ({ headSha: HEAD, finding: { kind: 'high' as const, hash: `${i}` } });
    const spent = { v: 1 as const, pr: 7, attempts: [high(1), high(2)] };
    expect(reviewStatus(counts, { read: 'record', ticket: 'none' }, acceptedReading(spent, HEAD, { kind: 'absent' })).state).toBe('failure');
  });

  it('accepts a HIGH a fixer rerouted to ticket on this head, and no other', () => {
    const rerouted = (head: string, route: 'ticket' | 'next-sprint') => ({
      v: 1 as const,
      pr: 7,
      attempts: [{ headSha: head, finding: { kind: 'high' as const, hash: 'h' }, rerouted: { route, reason: 'changes the merge arm' } }],
    });
    expect(reviewStatus(counts, confirmed, acceptedReading(rerouted(HEAD, 'ticket'), HEAD, { kind: 'absent' })).state).toBe('success');
    expect(reviewStatus(counts, confirmed, acceptedReading(rerouted('b'.repeat(40), 'ticket'), HEAD, { kind: 'absent' })).state).toBe('failure');
    expect(acceptedReading(rerouted(HEAD, 'next-sprint'), HEAD, { kind: 'absent' }).rerouted).toBe(false);
    expect(acceptedReading('unreadable', HEAD, { kind: 'absent' }).rerouted).toBe(false);
  });

  it('does not accept a reviewer route ticket with no reroute, no decision and budget left', () => {
    const one = { v: 1 as const, pr: 7, attempts: [{ headSha: HEAD, finding: { kind: 'high' as const, hash: 'h' } }] };
    expect(reviewStatus(counts, confirmed, acceptedReading(one, HEAD, { kind: 'absent' })).state).toBe('failure');
  });

  it('reads a fixer decision, an unreadable record and a failed read as not accepted', () => {
    const fixer: RouteDecisionFileReading = {
      kind: 'record',
      record: { v: 1, pr: 7, head: HEAD, decision: 'fixer', at: '2026-12-09T00:00:00.000Z', by: 'jwloka' },
    };
    expect(acceptedReading('none', HEAD, fixer).personAccepted).toBe(false);
    expect(acceptedReading('none', HEAD, { kind: 'unreadable' }).personAccepted).toBe(false);
    expect(acceptedReading('none', HEAD, 'unaskable').personAccepted).toBe(false);
  });

  it('words a single HIGH in the singular', () => {
    expect(reviewStatus({ high: 1, medium: 0, low: 0 }, confirmed, SPENT).description).toBe('1 HIGH finding; ticketed #12');
    expect(reviewStatus({ high: 1, medium: 0, low: 0 }, confirmed, NOT).description).toBe('1 HIGH finding');
  });

  it('passes a review with no HIGH and keeps the description within 140 characters', () => {
    expect(reviewStatus({ high: 0, medium: 3, low: 1 }, { read: 'unread' }, NOT).state).toBe('success');
    const long = reviewStatus({ high: 99, medium: 0, low: 0 }, { ...confirmed, id: 'X'.repeat(400) }, SPENT);
    expect(long.description.length).toBeLessThanOrEqual(140);
  });
});

describe('ticketFindingsBody', () => {
  it('names the count, the PR and the head, then the verdict text', () => {
    const body = ticketFindingsBody(HEAD, 'https://host/pr/7', counts, '- [HIGH] leaks a token\n');
    expect(body).toContain('HIGH 2, MEDIUM 1, LOW 0 on https://host/pr/7 at ' + HEAD);
    expect(body).toContain('- [HIGH] leaks a token');
  });

  it('writes no Route line where no route is given', () => {
    expect(ticketFindingsBody(HEAD, 'https://host/pr/7', counts, '- [HIGH] leaks a token\n')).not.toContain('Route:');
  });

  it('writes each head\'s own route on its own line, and the bodies differ only in that line', () => {
    const text = '- [HIGH] leaks a token\n';
    const next = ticketFindingsBody(HEAD, 'https://host/pr/7', counts, text, { route: 'next-sprint', reason: 'two behaviours conflict' });
    const same = ticketFindingsBody(HEAD, 'https://host/pr/7', counts, text, { route: 'same-sprint', reason: 'two behaviours conflict' });
    expect(next.split('\n')).toContain('Route: next-sprint — two behaviours conflict');
    expect(same.split('\n')).toContain('Route: same-sprint — two behaviours conflict');
    const a = next.split('\n');
    const b = same.split('\n');
    expect(a).toHaveLength(b.length);
    expect(a.filter((line, i) => line !== b[i])).toEqual(['Route: next-sprint — two behaviours conflict']);
    expect(ticketFindingsBody(HEAD, 'https://host/pr/7', counts, text).split('\n')).toEqual(a.filter((line) => !line.startsWith('Route:')));
  });
});
