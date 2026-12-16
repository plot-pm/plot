import { describe, expect, it } from 'vitest';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { FixerAttemptsRecord } from '@plot-pm/domain/entities/fixer-attempts';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { RouteDecisionFileReading } from '@plot-pm/domain/entities/route-decision';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLogFile } from '@plot-pm/domain/adapters';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { removeTree } from '../rm-tree.ts';
import { whoseTurn } from '@plot-pm/domain/rules/whose-turn';
import { ticketTick, type TicketTickReadings, type TicketTickWorld } from '../../src/shared/auto-ticket.ts';

const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const NOW = 5_000_000_000;
const FINDINGS = '- [HIGH] leaks a token\nFindings: HIGH 2, MEDIUM 1, LOW 0\n';

const NEXT_SPRINT =
  'F1 HIGH leaks a token Route: next-sprint — outside the slice\n' +
  'Findings: HIGH 1, MEDIUM 0, LOW 0\n' +
  'Routes: HIGH fixer 0 ticket 0 next-sprint 1; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0\n';

const attempt = (n: number) => ({ headSha: HEAD, finding: { kind: 'high' as const, hash: `h${n}` } });
const spent: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [attempt(1), attempt(2)] };

const rowAt = (head: string): PrIndexRow => ({
  number: 7,
  head: 'feature/x',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'https://host/pr/7',
  headSha: head,
  plotReview: 'failure',
  plotReviewSha: head,
  plotReviewJudged: 'failure',
  plotReviewCheckedSha: head,
});

const readings: TicketTickReadings = {
  newestMerged: null,
  scope: { read: 'scope', sprint: {} as never, slugs: ['x'], branches: ['feature/x'] },
  reviewRun: null,
  reviewStarts: null,
  verdict: { read: 'absent' },
  defaultBranch: null,
  config: { autoReview: false, reviewBoundMs: 0, startBudget: 0, checksWaitMs: 0 },
  now: NOW,
};

interface Opts {
  attempts?: FixerAttemptsRecord | 'none' | 'unreadable';
  record?: TicketRecord | 'none' | 'unreadable';
  verdict?: string | null;
  open?: 'opened' | 'unaskable' | 'failed' | 'may-exist';
  status?: 'ok' | 'unaskable';
  decision?: RouteDecisionFileReading;
}

const rig = (opts: Opts = {}) => {
  let record: TicketRecord | 'none' | 'unreadable' = opts.record ?? 'none';
  const calls = { open: [] as { title: string; body: string; labels: readonly string[] }[], comment: [] as { id: string; body: string }[], status: [] as { sha: string; state: string; description: string; context: string }[], notes: [] as string[], writes: [] as string[] };
  let refusal: string | null = null;
  const world: TicketTickWorld = {
    attempts: () => ({ read: async () => ({ ok: true, value: opts.attempts ?? spent }) }),
    tickets: () => ({
      read: async () => ({ ok: true, value: record }),
      write: async (_pr, next) => {
        calls.writes.push(next.ticket);
        record = next;
        return { ok: true, value: undefined };
      },
      clear: async () => {
        calls.writes.push('clear');
        record = 'none';
        return { ok: true, value: undefined };
      },
    }),
    tracker: async () => ({
      issueOpen: async (write) => {
        calls.open.push(write);
        if (opts.open === 'unaskable') return { ok: false, why: 'unaskable' };
        if (opts.open === 'failed') { refusal = 'refused'; return { ok: false, why: 'failed' }; }
        if (opts.open === 'may-exist') { refusal = 'the issue may exist: timed out'; return { ok: false, why: 'failed' }; }
        return { ok: true, value: { outcome: 'opened', id: '#12' } };
      },
      issueComment: async (id, body) => {
        calls.comment.push({ id, body });
        return { ok: true, value: { outcome: 'commented' } };
      },
      lastRefusal: () => refusal,
    }),
    host: () => ({
      commitStatus: async (write) => {
        calls.status.push(write);
        return opts.status === 'unaskable' ? { ok: false, why: 'unaskable' } : { ok: true, value: true };
      },
    }),
    readVerdictFile: () => (opts.verdict === undefined ? FINDINGS : opts.verdict),
    notify: (m) => calls.notes.push(m),
    ...(opts.decision === undefined ? {} : { routeDecisions: () => ({ read: async () => ({ ok: true as const, value: opts.decision! }) }) }),
  };
  return { world, calls, record: () => record };
};

const optsFor = () => ({ repoRoot: '/nonexistent', scriptsDir: '/nonexistent', runLog: runLogFixture().port });

describe('ticketTick', () => {
  it('opens one ticket, records its id, and next tick writes the accepted success', async () => {
    const r = rig();
    const [first] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(first!.acted).toEqual({ done: true });
    expect(r.calls.writes).toEqual(['pending', 'opened']);
    expect(r.calls.open).toHaveLength(1);
    expect(r.calls.open[0]).toMatchObject({ title: 'plot-review: findings on PR #7', labels: ['ai-generated'] });
    expect(r.calls.open[0]!.body).toContain('HIGH 2, MEDIUM 1, LOW 0 on https://host/pr/7');

    const [second] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(second!.step).toMatchObject({ step: 'write-status', why: 'ticket-accepted' });
    expect(r.calls.status).toEqual([
      { sha: HEAD, state: 'success', context: 'plot/review', description: '2 HIGH findings; ticketed #12', targetUrl: 'https://host/pr/7' },
    ]);
  });

  it('names the plan that names the branch on ticket-open and ticket-status, read back through the file adapter', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ticket-log-'));
    try {
      const runLog = runLogFile({ home });
      const planOf = async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : '');
      const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent', runLog, planOf };
      const r = rig();
      await ticketTick([rowAt(HEAD)], readings, opts, r.world, new Set());
      await ticketTick([rowAt(HEAD)], readings, opts, r.world, new Set());
      const read = await runLog.read();
      expect(read.ok && read.value.map((l) => [l.plan, l.branch, l.step, l.outcome])).toEqual([
        ['2026-12-05-plan-a', 'feature/x', 'ticket-open', 'moved'],
        ['2026-12-05-plan-a', 'feature/x', 'ticket-status', 'moved'],
      ]);
    } finally {
      removeTree(home);
    }
  });

  it('writes an empty plan on ticket-open where no plan names the branch, and the line reads back', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ticket-log-'));
    try {
      const runLog = runLogFile({ home });
      const r = rig();
      await ticketTick([rowAt(HEAD)], readings, { repoRoot: '/nonexistent', scriptsDir: '/nonexistent', runLog, planOf: async () => '' }, r.world, new Set());
      const read = await runLog.read();
      expect(read.ok && read.value.map((l) => [l.plan, l.branch, l.step])).toEqual([['', 'feature/x', 'ticket-open']]);
    } finally {
      removeTree(home);
    }
  });

  it('holds on a pending record: no second open, no success', async () => {
    const r = rig({ record: { v: 1, pr: 7, ticket: 'pending', at: 'x' } });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step).toEqual({ step: 'hold', reason: 'ticket-pending' });
    expect(r.calls.open).toHaveLength(0);
    expect(r.calls.status).toHaveLength(0);
  });

  it('opens one ticket across two heads; the second head lands as a comment', async () => {
    const r = rig();
    await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    await ticketTick([rowAt(HEAD2)], readings, optsFor(), r.world);
    expect(r.calls.open).toHaveLength(1);
    expect(r.calls.comment).toHaveLength(1);
    expect(r.calls.comment[0]!.id).toBe('#12');
    expect(r.calls.comment[0]!.body).toContain(`at ${HEAD2}`);
    expect(r.calls.comment[0]!.body).toContain('HIGH 2');
    expect(r.record()).toMatchObject({ ticket: 'opened', heads: [HEAD, HEAD2] });
  });

  it('records the first head\'s route and writes its Route line into the first issue', async () => {
    const r = rig();
    await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(r.record()).toEqual({ v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD], routes: { [HEAD]: 'same-sprint' } });
    expect(r.calls.open[0]!.body).toContain('\nRoute: same-sprint — the fixer budget is spent\n');
  });

  it('appends a second head and its route without changing the first head\'s route', async () => {
    const r = rig({ record: { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD], routes: { [HEAD]: 'next-sprint' } } });
    await ticketTick([rowAt(HEAD2)], readings, optsFor(), r.world);
    expect(r.record()).toEqual({
      v: 1,
      pr: 7,
      ticket: 'opened',
      id: '#12',
      heads: [HEAD, HEAD2],
      routes: { [HEAD]: 'next-sprint', [HEAD2]: 'same-sprint' },
    });
    expect(r.calls.comment[0]!.body).toContain('Route: same-sprint — the fixer budget is spent');
  });

  it('adds a later head\'s route to a record written before routes existed', async () => {
    const r = rig({ record: { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] } });
    await ticketTick([rowAt(HEAD2)], readings, optsFor(), r.world);
    expect(r.record()).toEqual({ v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD, HEAD2], routes: { [HEAD2]: 'same-sprint' } });
  });

  it('writes no ticket while the attempts are not spent', async () => {
    const r = rig({ attempts: 'none' });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step.step).toBe('fixer');
    expect(r.calls.open).toHaveLength(0);
  });

  it('does not accept on a record holding only failed starts', async () => {
    const failedOnly: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ ...attempt(1), start: 'failed' }, { ...attempt(2), start: 'failed' }] };
    const r = rig({ attempts: failedOnly });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step.step).toBe('fixer');
    expect(r.calls.open).toHaveLength(0);
    expect(r.calls.status).toHaveLength(0);
  });

  it('writes the accepted success on a person\'s accept with budget left and a covering ticket', async () => {
    const covering: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] };
    const accept: RouteDecisionFileReading = { kind: 'record', record: { v: 1, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka' } };
    const r = rig({ attempts: 'none', record: covering, decision: accept });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step).toMatchObject({ step: 'write-status', why: 'ticket-accepted' });
    expect(result!.acted).toEqual({ done: true });
    expect(r.calls.status).toEqual([
      { sha: HEAD, state: 'success', context: 'plot/review', description: '2 HIGH findings; ticketed #12', targetUrl: 'https://host/pr/7' },
    ]);
  });

  it('starts the fixer on a person\'s fixer decision whatever the ticket says', async () => {
    const fixer: RouteDecisionFileReading = { kind: 'record', record: { v: 1, pr: 7, head: HEAD, decision: 'fixer', at: '2026-12-09T08:00:00.000Z', by: 'jwloka', attempts: 0 } };
    const r = rig({ attempts: 'none', decision: fixer });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step).toEqual({ step: 'fixer', head: HEAD, evidence: 'high' });
    expect(r.calls.status).toHaveLength(0);
  });

  it('holds on an unaskable tracker, clears the mark and writes no success', async () => {
    const r = rig({ open: 'unaskable' });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.acted).toEqual({ done: false, why: 'tracker-unaskable' });
    expect(r.record()).toBe('none');
    expect(r.calls.status).toHaveLength(0);
  });

  it('keeps the pending mark where the issue may exist, and tells a person', async () => {
    const r = rig({ open: 'may-exist' });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.acted).toEqual({ done: false, why: 'ticket-pending' });
    expect(r.record()).toMatchObject({ ticket: 'pending' });
    expect(r.calls.notes[0]).toContain('.plot/state/tickets/7.json');
  });

  it('holds and tells a person where the host cannot write a commit status', async () => {
    const r = rig({ record: { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] }, status: 'unaskable' });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.acted).toEqual({ done: false, why: 'host-unaskable' });
    expect(r.calls.notes).toHaveLength(1);
  });

  it('opens nothing where the findings file cannot be read', async () => {
    const r = rig({ verdict: null });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.acted).toEqual({ done: false, why: 'findings-unread' });
    expect(r.calls.writes).toEqual([]);
  });
  it('opens a next-sprint ticket for a head held route-next-sprint, and writes no accepted status', async () => {
    const r = rig({ attempts: 'none', verdict: NEXT_SPRINT });
    const [first] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(first!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    expect(first!.acted).toEqual({ done: true });
    expect(r.calls.open).toHaveLength(1);
    expect(r.calls.open[0]!.body).toContain('\nRoute: next-sprint — outside the slice\n');
    expect(r.record()).toMatchObject({ ticket: 'opened', heads: [HEAD], routes: { [HEAD]: 'next-sprint' } });

    const [second] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(second!.acted).toBeUndefined();
    expect(r.calls.open).toHaveLength(1);
    expect(r.calls.status).toHaveLength(0);
  });

  it('opens a head a fixer rerouted to ticket with same-sprint and the reroute\'s reason, over a next-sprint reviewer route, and next tick writes success', async () => {
    const rerouted: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ ...attempt(1), rerouted: { route: 'ticket', reason: 'changes the merge arm' } }] };
    const r = rig({ attempts: rerouted, verdict: NEXT_SPRINT });
    const [first] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(first!.step).toMatchObject({ step: 'ticket', head: HEAD });
    expect(first!.acted).toEqual({ done: true });
    expect(r.calls.open[0]!.body).toContain('\nRoute: same-sprint — changes the merge arm\n');
    expect(r.record()).toMatchObject({ ticket: 'opened', heads: [HEAD], routes: { [HEAD]: 'same-sprint' } });

    const [second] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(second!.step).toMatchObject({ step: 'write-status', why: 'ticket-accepted' });
    expect(r.calls.status.map((s) => [s.sha, s.state])).toEqual([[HEAD, 'success']]);
  });

  it('opens a head a fixer rerouted to next-sprint with next-sprint and the reroute\'s reason, and writes no accepted status', async () => {
    const rerouted: FixerAttemptsRecord = { v: 1, pr: 7, attempts: [{ ...attempt(1), rerouted: { route: 'next-sprint', reason: 'needs a new port' } }] };
    const r = rig({ attempts: rerouted });
    const [first] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(first!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    expect(r.calls.open[0]!.body).toContain('\nRoute: next-sprint — needs a new port\n');
    await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(r.calls.status).toHaveLength(0);
  });

  it('keeps the hold where the open fails, logs one failed ticket-open line, and leaves nobody to move it', async () => {
    const runLog = runLogFixture();
    const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent', runLog };
    const logged = new Set<string>();
    const r = rig({ attempts: 'none', verdict: NEXT_SPRINT, open: 'failed' });
    await ticketTick([rowAt(HEAD)], readings, opts, r.world, logged);
    const [second] = await ticketTick([rowAt(HEAD)], readings, opts, r.world, logged);
    expect(second!.step).toEqual({ step: 'hold', reason: 'route-next-sprint' });
    expect(second!.acted).toMatchObject({ done: false });
    expect(whoseTurn({ step: second!.step })).toEqual({ turn: 'nobody', cause: 'route-next-sprint' });
    const read = await runLog.read();
    expect(read.ok && read.value.map((l) => [l.step, l.outcome.startsWith('failed: ')])).toEqual([['ticket-open', true]]);
    expect(r.calls.status).toHaveLength(0);
  });

  it('opens the ticket with next-sprint on a person\'s accept of a held head with no ticket', async () => {
    const accept: RouteDecisionFileReading = { kind: 'record', record: { v: 1, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka' } };
    const r = rig({ attempts: 'none', verdict: NEXT_SPRINT, decision: accept });
    const [result] = await ticketTick([rowAt(HEAD)], readings, optsFor(), r.world);
    expect(result!.step.step).toBe('ticket');
    expect(r.calls.open).toHaveLength(1);
    expect(r.calls.open[0]!.body).toContain('Route: next-sprint — outside the slice');
    expect(r.record()).toMatchObject({ routes: { [HEAD]: 'next-sprint' } });
  });
});
