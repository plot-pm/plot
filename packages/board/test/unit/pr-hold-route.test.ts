// `POST /api/pr-hold` and `/api/pr-hold-lift` validate the request, read the
// caller from the environment, and answer the hold or its refusal.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { removeTree } from '../rm-tree.mjs';
import { Readable } from 'node:stream';
import { answered } from '@plot-pm/domain';
import type { PrHoldPersonRecord, PrHoldReading } from '@plot-pm/domain/entities/pr-hold-person';
import type { PrHoldPorts } from '@plot-pm/domain/workflows/pr-hold';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import { handlePrHold, handlePrHoldLift, prHoldStatus } from '../../src/server/pr-hold-route.ts';

const AT = Date.parse('2026-12-05T21:53:00Z');

const logHomes: string[] = [];
afterEach(() => {
  for (const dir of logHomes.splice(0)) removeTree(dir);
});
/** A run log in a fresh directory, and a reader of what it holds. */
const tempRunLog = (): { runLog: RunLog; lines: () => Promise<readonly RunLogLine[]> } => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-person-line-'));
  logHomes.push(home);
  const runLog = runLogFile({ home });
  const lines = async (): Promise<readonly RunLogLine[]> => {
    const read = await runLog.read();
    if (!read.ok) throw new Error('run log unread');
    return read.value;
  };
  return { runLog, lines };
};

const memoryPorts = () => {
  const writes: PrHoldPersonRecord[] = [];
  let held: PrHoldPersonRecord | null = null;
  const ports: PrHoldPorts = {
    caller: 'person',
    who: 'jwloka',
    store: {
      read: async () => answered<PrHoldReading>(held === null ? { kind: 'absent' } : { kind: 'record', record: held }),
      write: async (record) => { held = record; writes.push(record); return answered(undefined); },
    },
    host: { prState: async () => answered({ state: 'OPEN' }) } as unknown as PrHoldPorts['host'],
    now: () => AT,
  };
  return { ports, writes };
};

const post = async (
  handle: typeof handlePrHold,
  payload: unknown,
  ports: PrHoldPorts,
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
  await handle(req, res, { repoRoot: '/nowhere', port: 7777, ports, env, runLog });
  return { status, body: JSON.parse(text) as Record<string, unknown> };
};

describe('POST /api/pr-hold', () => {
  it('writes the hold and answers 200 with the record fields', async () => {
    const { ports, writes } = memoryPorts();
    const answer = await post(handlePrHold, { pr: 3940, reason: 'waits for the vendor' }, ports);
    expect(answer).toEqual({
      status: 200,
      body: { ok: true, act: 'hold', pr: 3940, at: '2026-12-05T21:53:00.000Z', by: 'jwloka', reason: 'waits for the vendor' },
    });
    expect(writes).toHaveLength(1);
  });

  it('a landed hold appends one pr-hold person line, and an already-held refusal none', async () => {
    const { ports } = memoryPorts();
    const { runLog, lines } = tempRunLog();
    expect((await post(handlePrHold, { pr: 3940, reason: 'waits for the vendor' }, ports, {}, {}, runLog)).status).toBe(200);
    expect((await post(handlePrHold, { pr: 3940 }, ports, {}, {}, runLog)).body).toMatchObject({ ok: false, reason: 'already-held' });
    const written = await lines();
    expect(written).toEqual([
      { plan: '', branch: '', pr: '3940', head: '', step: 'person', outcome: 'pr-hold: #3940', at: expect.any(String) },
    ]);
    expect(personOutcome(written[0]!.outcome)).toEqual({ kind: 'person', act: 'pr-hold', detail: '#3940' });
  });

  it('refuses a second hold 409 already-held', async () => {
    const { ports, writes } = memoryPorts();
    await post(handlePrHold, { pr: 3940 }, ports);
    const again = await post(handlePrHold, { pr: 3940 }, ports);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ ok: false, reason: 'already-held' });
    expect(writes).toHaveLength(1);
  });

  it('refuses an unattended board with 403 and writes nothing', async () => {
    const { ports, writes } = memoryPorts();
    const answer = await post(handlePrHold, { pr: 3940 }, ports, { PLOT_UNATTENDED: '1' });
    expect(answer.status).toBe(403);
    expect(answer.body).toMatchObject({ ok: false, reason: 'unattended' });
    expect(writes).toEqual([]);
  });

  it.each([
    ['a string', '3940'],
    ['zero', 0],
    ['a negative number', -1],
    ['a fraction', 1.5],
    ['nothing', undefined],
  ])('answers 400 for a pr that is %s', async (_label, pr) => {
    const { ports, writes } = memoryPorts();
    expect((await post(handlePrHold, { pr }, ports)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it('answers 400 for a reason that is not a string', async () => {
    const { ports } = memoryPorts();
    expect((await post(handlePrHold, { pr: 3940, reason: 7 }, ports)).status).toBe(400);
  });

  it('answers 403 for a cross-origin request', async () => {
    const { ports, writes } = memoryPorts();
    expect((await post(handlePrHold, { pr: 3940 }, ports, {}, { origin: 'http://evil.example' })).status).toBe(403);
    expect(writes).toEqual([]);
  });
});

describe('POST /api/pr-hold-lift', () => {
  it('a landed lift appends one pr-hold-lift person line, and a refused lift none', async () => {
    const { ports } = memoryPorts();
    const { runLog, lines } = tempRunLog();
    expect((await post(handlePrHoldLift, { pr: 3940 }, ports, {}, {}, runLog)).body).toMatchObject({ ok: false, reason: 'not-held' });
    expect(await lines()).toEqual([]);
    await post(handlePrHold, { pr: 3940 }, ports, {}, {}, runLog);
    expect((await lines()).map((line) => line.outcome)).toEqual(['pr-hold: #3940']);
    expect((await post(handlePrHoldLift, { pr: 3940 }, ports, {}, {}, runLog)).status).toBe(200);
    const written = (await lines()).slice(1);
    expect(written).toEqual([
      { plan: '', branch: '', pr: '3940', head: '', step: 'person', outcome: 'pr-hold-lift: #3940', at: expect.any(String) },
    ]);
    expect(personOutcome(written[0]!.outcome)).toEqual({ kind: 'person', act: 'pr-hold-lift', detail: '#3940' });
  });

  it('refuses 409 not-held where nothing holds, and lifts a hold', async () => {
    const { ports, writes } = memoryPorts();
    const none = await post(handlePrHoldLift, { pr: 3940 }, ports);
    expect(none.status).toBe(409);
    expect(none.body).toMatchObject({ ok: false, reason: 'not-held' });
    await post(handlePrHold, { pr: 3940 }, ports);
    const lifted = await post(handlePrHoldLift, { pr: 3940 }, ports);
    expect(lifted).toEqual({
      status: 200,
      body: { ok: true, act: 'lift', pr: 3940, at: '2026-12-05T21:53:00.000Z', by: 'jwloka', reason: '' },
    });
    expect(writes.map((w) => w.act)).toEqual(['hold', 'lift']);
  });

  it('refuses an unattended board with 403', async () => {
    const { ports } = memoryPorts();
    expect((await post(handlePrHoldLift, { pr: 3940 }, ports, { PLOT_UNATTENDED: '1' })).status).toBe(403);
  });

  it('answers 400 for a bad pr', async () => {
    const { ports } = memoryPorts();
    expect((await post(handlePrHoldLift, { pr: 'x' }, ports)).status).toBe(400);
  });
});

describe('prHoldStatus', () => {
  it.each([
    ['unattended', 403],
    ['unaskable', 500],
    ['already-held', 409],
    ['not-held', 409],
    ['pr-not-open', 409],
  ])('answers %s with %i', (reason, status) => expect(prHoldStatus(reason)).toBe(status));
});
