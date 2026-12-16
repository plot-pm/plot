// `POST /api/ticket-plan-retry` and `plot-ask.mjs ticket-plan-retry` validate
// the key, read the caller from the environment, and answer the mark or its
// refusal; `withTicketPlanRetry` gives a `ticket-plan-missing` row its facts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { Readable } from 'node:stream';
import { answered, failed } from '@plot-pm/domain';
import type { TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { TicketPlanRetryPorts } from '@plot-pm/domain/workflows/ticket-plan-retry';
import { AgentRowSchema } from '../../src/contract/schema.ts';
// Registers the fleet subcommands the plot-ask bundle composes into `run`.
import '../../src/server/fleet-ask-commands.ts';
import { run } from '../../src/server/entry/main.ts';
import { handleTicketPlanRetry, ticketPlanRetryStatus } from '../../src/server/ticket-plan-retry-route.ts';
import { withTicketPlanRetry, type TicketPlanRetryReaders } from '../../src/server/ticket-plan-retry-facts.ts';

const HEAD = 'a'.repeat(40);
const NOW = Date.parse('2026-12-09T12:00:00Z');
const settled: TicketPlanRecord = { v: 1, ticket: 'PROJ-12', pr: 7, head: HEAD, at: '2026-12-09T10:00:00.000Z', pid: 99, ended: 'no-plan' };

const savedUnattended = process.env.PLOT_UNATTENDED;
afterEach(() => {
  vi.restoreAllMocks();
  if (savedUnattended === undefined) delete process.env.PLOT_UNATTENDED;
  else process.env.PLOT_UNATTENDED = savedUnattended;
});

const memoryPorts = (record: TicketPlanRecord | 'none' = settled) => {
  const writes: TicketPlanRecord[] = [];
  const read = vi.fn(async () => answered<TicketPlanRecord | 'none' | 'unreadable'>(record));
  const ports: TicketPlanRetryPorts = {
    caller: 'person',
    who: 'jwloka',
    records: { read, write: async (r) => { writes.push(r); return answered(undefined); } },
    liveness: () => 'dead',
    planExists: async () => false,
    now: () => NOW,
  };
  return { ports, writes, read };
};

const post = async (
  payload: unknown,
  ports: TicketPlanRetryPorts,
  env: NodeJS.ProcessEnv = {},
  headers: http.IncomingHttpHeaders = {},
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const req = Readable.from([JSON.stringify(payload)]) as unknown as http.IncomingMessage;
  req.headers = headers;
  req.method = 'POST';
  let status = 0;
  let text = '';
  const res = {
    writeHead(s: number) { status = s; return this; },
    end(chunk?: string) { text = chunk ?? ''; return this; },
  } as unknown as http.ServerResponse;
  await handleTicketPlanRetry(req, res, { repoRoot: '/nowhere', port: 7777, ports, env });
  return { status, body: JSON.parse(text) as Record<string, unknown> };
};

describe('POST /api/ticket-plan-retry', () => {
  it('marks the record with retry, keeps ended, and answers 200', async () => {
    const { ports, writes } = memoryPorts();
    const answer = await post({ key: 'PROJ-12' }, ports);
    expect(answer).toEqual({ status: 200, body: { ok: true, key: 'PROJ-12', by: 'jwloka', at: '2026-12-09T12:00:00.000Z' } });
    expect(writes).toEqual([{ ...settled, retry: { by: 'jwloka', at: '2026-12-09T12:00:00.000Z' } }]);
  });

  it('refuses an unattended board with 403 before it reads the record', async () => {
    const { ports, writes, read } = memoryPorts();
    const answer = await post({ key: 'PROJ-12' }, ports, { PLOT_UNATTENDED: '1' });
    expect(answer.status).toBe(403);
    expect(answer.body).toMatchObject({ ok: false, reason: 'unattended' });
    expect(read).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('refuses no-record with 409 and writes nothing', async () => {
    const { ports, writes } = memoryPorts('none');
    const answer = await post({ key: 'PROJ-12' }, ports);
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({ ok: false, reason: 'no-record' });
    expect(writes).toEqual([]);
  });

  it.each([
    ['a missing key', {}],
    ['a numeric key', { key: 12 }],
    ['a key with a slash', { key: '../x' }],
  ])('answers 400 for %s', async (_name, payload) => {
    const { ports, writes } = memoryPorts();
    expect((await post(payload, ports)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it('answers 403 for a cross-origin request', async () => {
    const { ports } = memoryPorts();
    expect((await post({ key: 'PROJ-12' }, ports, {}, { origin: 'https://evil.example' })).status).toBe(403);
  });

  it('maps unattended to 403, unaskable to 500 and every other refusal to 409', () => {
    expect([ticketPlanRetryStatus('unattended'), ticketPlanRetryStatus('unaskable'), ticketPlanRetryStatus('plan-exists')]).toEqual([403, 500, 409]);
  });
});

const USAGE = 'usage: plot-ask.mjs ticket-plan-retry <key> [--who <name>]\n';

describe('plot-ask ticket-plan-retry', () => {
  it.each([
    ['no key', ['ticket-plan-retry']],
    ['a key with a slash', ['ticket-plan-retry', 'a/b']],
    ['an unknown flag', ['ticket-plan-retry', 'PROJ-12', '--reason', 'x']],
  ])('exits 2 with the usage line for %s', async (_name, argv) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.fn();
    expect(await run(argv, '/nonexistent', out)).toBe(2);
    expect(err).toHaveBeenCalledWith(USAGE);
    expect(out).not.toHaveBeenCalled();
  });

  it('refuses PLOT_UNATTENDED=1 with one JSON line and exits 1, with no repository to read', async () => {
    process.env.PLOT_UNATTENDED = '1';
    const out = vi.fn();
    expect(await run(['ticket-plan-retry', 'PROJ-12'], '/nonexistent', out)).toBe(1);
    expect(out).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'unattended' });
  });
});

describe('withTicketPlanRetry', () => {
  const held = AgentRowSchema.parse({
    repo: 'garden', kind: 'branch', branch: 'feature/ticketed', plan: 'p', planFile: '2026-12-08-p.md', wave: 'W',
    state: 'wip', phase: 'Development', planState: 'approved', group: 'working', ageMinutes: 30, note: '',
    branchUrl: 'https://github.com/tiny/garden/tree/feature/ticketed',
    pr: { number: 7, url: 'u', draft: false, state: 'green', ciChecks: 'green', headSha: HEAD, updatedAt: '2026-12-08T10:00:00.000Z' },
    nobody: { cause: 'ticket-plan-missing', head: HEAD, at: '2026-12-08T10:30:00.000Z' },
  });
  const other = { ...held, branch: 'feature/other', nobody: { cause: 'ci-red-attempts-spent', head: HEAD, at: '2026-12-08T10:30:00.000Z' } };
  const opened: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: 'PROJ-12', heads: [HEAD] };

  const readers = (o: Partial<TicketPlanRetryReaders> = {}): TicketPlanRetryReaders & { searches: () => number } => {
    let n = 0;
    return {
      tickets: { read: async () => answered<TicketRecord | 'none' | 'unreadable'>(opened) },
      records: { read: async () => answered<TicketPlanRecord | 'none' | 'unreadable'>(settled) },
      liveness: () => 'dead',
      planned: async () => { n += 1; return () => false; },
      now: () => NOW,
      ...o,
      searches: () => n,
    };
  };

  it('sets the key and the retry answer on a ticket-plan-missing row only', async () => {
    const r = readers();
    const [a, b] = await withTicketPlanRetry([held, other], r);
    expect(a?.ticketPlanRetry).toEqual({ key: 'PROJ-12', answer: 'retry' });
    expect(b?.ticketPlanRetry).toBeUndefined();
    expect(r.searches()).toBe(1);
  });

  it('answers run-in-flight while the run lives, plan-exists for a found plan, and unaskable for an unread search', async () => {
    const live = { ...settled, ended: undefined };
    expect((await withTicketPlanRetry([held], readers({ records: { read: async () => answered<TicketPlanRecord | 'none' | 'unreadable'>(live) }, liveness: () => 'alive' })))[0]?.ticketPlanRetry)
      .toEqual({ key: 'PROJ-12', answer: 'run-in-flight' });
    expect((await withTicketPlanRetry([held], readers({ planned: async () => () => true })))[0]?.ticketPlanRetry).toEqual({ key: 'PROJ-12', answer: 'plan-exists' });
    expect((await withTicketPlanRetry([held], readers({ planned: async () => null })))[0]?.ticketPlanRetry).toEqual({ key: 'PROJ-12', answer: 'unaskable' });
  });

  it('leaves both facts out where the ticket key does not read', async () => {
    const [a] = await withTicketPlanRetry([held], readers({ tickets: { read: async () => failed<TicketRecord | 'none' | 'unreadable'>() } }));
    expect(a?.ticketPlanRetry).toEqual({});
  });

  it('runs no plan search where no row is held as ticket-plan-missing', async () => {
    const r = readers();
    expect(await withTicketPlanRetry([other], r)).toEqual([other]);
    expect(r.searches()).toBe(0);
  });
});
