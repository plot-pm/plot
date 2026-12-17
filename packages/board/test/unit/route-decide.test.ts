// `POST /api/route-decide` and `plot-ask.mjs route-decide` validate the
// request, read the caller from the environment, and answer the decision or
// its refusal; a landed decision appends one `person` line.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { answered, failed } from '@plot-pm/domain';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { FixerAttemptsRecord } from '@plot-pm/domain/entities/fixer-attempts';
import type { PrIndex, PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { RouteDecisionFileReading, RouteDecisionRecord } from '@plot-pm/domain/entities/route-decision';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import type { RouteDecidePorts } from '@plot-pm/domain/workflows/route-decide';
import { AgentRowSchema } from '../../src/contract/schema.ts';
// Registers the fleet subcommands the plot-ask bundle composes into `run`.
import '../../src/server/fleet-ask-commands.ts';
import { run } from '../../src/server/entry/main.ts';
import { handleRouteDecide, routeDecideStatus } from '../../src/server/route-decide-route.ts';
import { withRouteDecide } from '../../src/server/route-decide-facts.ts';
import { removeTree } from '../rm-tree.ts';

const HEAD = 'a'.repeat(40);
const AT = Date.parse('2026-12-09T08:00:00Z');

const homes: string[] = [];
const savedUnattended = process.env.PLOT_UNATTENDED;
afterEach(() => {
  vi.restoreAllMocks();
  if (savedUnattended === undefined) delete process.env.PLOT_UNATTENDED;
  else process.env.PLOT_UNATTENDED = savedUnattended;
  for (const dir of homes.splice(0)) removeTree(dir);
});

const tempRunLog = (): { runLog: RunLog; lines: () => Promise<readonly RunLogLine[]> } => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-route-decide-'));
  homes.push(home);
  const runLog = runLogFile({ home });
  return {
    runLog,
    lines: async () => {
      const read = await runLog.read();
      if (!read.ok) throw new Error('run log unread');
      return read.value;
    },
  };
};

const heldRow: PrIndexRow = {
  number: 7, head: 'feature/x', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u',
  headSha: HEAD, checksSha: HEAD, plotReview: 'failure', plotReviewSha: HEAD, plotReviewJudged: 'failure', plotReviewCheckedSha: HEAD,
};
const VERDICT = [
  'F1 HIGH leaks a token. Route: next-sprint — the fix crosses the sprint',
  'Findings: HIGH 1, MEDIUM 0, LOW 0',
  'Routes: HIGH fixer 0 ticket 0 next-sprint 1; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0',
].join('\n');
const covering: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [HEAD] };

const memoryPorts = (ticket: TicketRecord | 'none' = covering) => {
  const writes: RouteDecisionRecord[] = [];
  let file: RouteDecisionFileReading = { kind: 'absent' };
  const ports: RouteDecidePorts = {
    caller: 'person',
    who: 'jwloka',
    store: {
      read: async () => answered(file),
      write: async (record) => { file = { kind: 'record', record }; writes.push(record); return answered(undefined); },
    },
    host: {
      prState: async () => answered({ state: 'OPEN', headSha: HEAD }),
      backend: async () => answered('github'),
    } as unknown as RouteDecidePorts['host'],
    prIndex: { read: async () => answered({ rows: [heldRow] } as unknown as PrIndex) },
    verdicts: { read: async () => answered(VERDICT) },
    attempts: { read: async () => answered<FixerAttemptsRecord | 'none' | 'unreadable'>('none') },
    tickets: { read: async () => answered<TicketRecord | 'none' | 'unreadable'>(ticket) },
    now: () => AT,
  };
  return { ports, writes };
};

const post = async (
  payload: unknown,
  ports: RouteDecidePorts,
  env: NodeJS.ProcessEnv = {},
  headers: http.IncomingHttpHeaders = {},
  runLog?: RunLog,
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
  await handleRouteDecide(req, res, { repoRoot: '/nowhere', port: 7777, ports, env, runLog: runLog ?? tempRunLog().runLog });
  return { status, body: JSON.parse(text) as Record<string, unknown> };
};

describe('POST /api/route-decide', () => {
  it('writes an accept, answers 200 and appends the person line', async () => {
    const { ports, writes } = memoryPorts();
    const log = tempRunLog();
    const answer = await post({ pr: 7, sha: HEAD, decision: 'accept' }, ports, {}, {}, log.runLog);
    expect(answer).toEqual({
      status: 200,
      body: { ok: true, pr: 7, head: HEAD, decision: 'accept', at: '2026-12-09T08:00:00.000Z', by: 'jwloka' },
    });
    expect(writes).toHaveLength(1);
    expect((await log.lines()).map((l) => [l.step, l.pr, l.head, personOutcome(l.outcome)])).toEqual([
      ['person', '7', HEAD, { kind: 'person', act: 'route-decide', detail: '#7 accept' }],
    ]);
  });

  it('refuses ticket-not-covering with 409 and appends no line', async () => {
    const { ports, writes } = memoryPorts('none');
    const log = tempRunLog();
    const answer = await post({ pr: 7, sha: HEAD, decision: 'accept' }, ports, {}, {}, log.runLog);
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({ ok: false, reason: 'ticket-not-covering' });
    expect(writes).toEqual([]);
    expect(await log.lines()).toEqual([]);
  });

  it('refuses an unattended board with 403 whatever the ports say', async () => {
    const { ports, writes } = memoryPorts();
    const answer = await post({ pr: 7, sha: HEAD, decision: 'fixer' }, ports, { PLOT_UNATTENDED: '1' });
    expect(answer.status).toBe(403);
    expect(answer.body).toMatchObject({ ok: false, reason: 'unattended' });
    expect(writes).toEqual([]);
  });

  it.each([
    ['a missing pr', { sha: HEAD, decision: 'accept' }],
    ['pr 0', { pr: 0, sha: HEAD, decision: 'accept' }],
    ['an empty sha', { pr: 7, sha: ' ', decision: 'accept' }],
    ['an unknown decision', { pr: 7, sha: HEAD, decision: 'drop' }],
  ])('answers 400 for %s', async (_name, payload) => {
    const { ports, writes } = memoryPorts();
    expect((await post(payload, ports)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it('answers 403 for a cross-origin request', async () => {
    const { ports } = memoryPorts();
    expect((await post({ pr: 7, sha: HEAD, decision: 'accept' }, ports, {}, { origin: 'https://evil.example' })).status).toBe(403);
  });

  it('maps unattended to 403, unaskable to 500 and every other refusal to 409', () => {
    expect([routeDecideStatus('unattended'), routeDecideStatus('unaskable'), routeDecideStatus('already-decided')]).toEqual([403, 500, 409]);
  });
});

const USAGE = 'usage: plot-ask.mjs route-decide <pr> <sha> accept|fixer [--who <name>]\n';

describe('plot-ask route-decide', () => {
  it.each([
    ['no PR', ['route-decide']],
    ['a non-numeric PR', ['route-decide', 'abc', HEAD, 'accept']],
    ['no sha', ['route-decide', '7']],
    ['no decision', ['route-decide', '7', HEAD]],
    ['an unknown decision', ['route-decide', '7', HEAD, 'drop']],
    ['an unknown flag', ['route-decide', '7', HEAD, 'accept', '--reason', 'x']],
  ])('exits 2 with the usage line for %s', async (_name, argv) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.fn();
    expect(await run(argv, '/nonexistent', out)).toBe(2);
    expect(err).toHaveBeenCalledWith(USAGE);
    expect(out).not.toHaveBeenCalled();
  });

  it('refuses PLOT_UNATTENDED=1 with one JSON line and exits 1', async () => {
    process.env.PLOT_UNATTENDED = '1';
    const out = vi.fn();
    expect(await run(['route-decide', '7', HEAD, 'fixer'], '/nonexistent', out)).toBe(1);
    expect(out).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'unattended' });
  });
});

describe('withRouteDecide', () => {
  const held = AgentRowSchema.parse({
    repo: 'garden', kind: 'branch', branch: 'feature/routed', plan: 'p', planFile: '2026-12-08-p.md', wave: 'W',
    state: 'wip', phase: 'Development', planState: 'approved', group: 'working', ageMinutes: 30, note: '',
    branchUrl: 'https://github.com/tiny/garden/tree/feature/routed',
    pr: { number: 7, url: 'u', draft: false, state: 'green', ciChecks: 'green', headSha: HEAD, updatedAt: '2026-12-08T10:00:00.000Z' },
    nobody: { cause: 'route-next-sprint', head: HEAD, at: '2026-12-08T10:30:00.000Z' },
  });
  const other = { ...held, branch: 'feature/other', nobody: { cause: 'ci-red-attempts-spent', head: HEAD, at: '2026-12-08T10:30:00.000Z' } };
  const ticket: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#1', heads: [HEAD] };

  it('sets the ticket and budget facts on a route-next-sprint row only', async () => {
    const reads: number[] = [];
    const stores = {
      tickets: { read: async (pr: number) => { reads.push(pr); return answered<TicketRecord | 'none' | 'unreadable'>(ticket); } },
      attempts: { read: async () => answered<FixerAttemptsRecord | 'none' | 'unreadable'>('none') },
    };
    const [a, b] = await withRouteDecide([held, other], '/nonexistent', stores);
    expect(a?.routeDecide).toEqual({ ticketCovers: true, budgetSpent: false });
    expect(b?.routeDecide).toBeUndefined();
    expect(reads).toEqual([7]);
  });

  it('leaves out a fact whose read failed', async () => {
    const stores = {
      tickets: { read: async () => failed<TicketRecord | 'none' | 'unreadable'>() },
      attempts: { read: async () => answered<FixerAttemptsRecord | 'none' | 'unreadable'>('none') },
    };
    const [a] = await withRouteDecide([held], '/nonexistent', stores);
    expect(a?.routeDecide).toEqual({ budgetSpent: false });
  });
});
