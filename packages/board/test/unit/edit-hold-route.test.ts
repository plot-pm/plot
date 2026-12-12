// `POST /api/edit-hold` and `/api/edit-hold-lift` validate the request, read
// the caller from the environment, and answer the hold or its refusal.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { rmTree } from '../helpers.mjs';
import { removeTree } from '../rm-tree.mjs';
import { editHoldAt as editHoldFiles } from '@plot-pm/domain/adapters/edit-hold/edit-hold-file';
import type { EditHoldPorts } from '@plot-pm/domain/workflows/edit-hold';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import { handleEditHold, handleEditHoldLift } from '../../src/server/edit-hold-route.ts';

const AT = Date.parse('2026-12-08T10:00:00Z');
const branch = 'feature/in-review';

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

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmTree(d);
});

const filePorts = (): EditHoldPorts => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-edit-hold-route-'));
  dirs.push(dir);
  return { caller: 'person', who: 'jwloka', store: editHoldFiles(dir), now: () => AT };
};

const post = async (
  handle: typeof handleEditHold,
  payload: unknown,
  ports: EditHoldPorts,
  env: NodeJS.ProcessEnv = {},
  runLog?: RunLog,
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const req = Readable.from([JSON.stringify(payload)]) as unknown as http.IncomingMessage;
  req.headers = {};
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

describe('POST /api/edit-hold and /api/edit-hold-lift', () => {
  it('holds, refuses a second hold 409, and lifts', async () => {
    const ports = filePorts();
    expect(await post(handleEditHold, { branch, reason: 'hand edit' }, ports)).toEqual({
      status: 200,
      body: { ok: true, act: 'hold', branch, at: '2026-12-08T10:00:00.000Z', by: 'jwloka', reason: 'hand edit' },
    });
    expect(await post(handleEditHold, { branch }, ports)).toMatchObject({ status: 409, body: { ok: false, reason: 'already-held' } });
    expect(await post(handleEditHoldLift, { branch }, ports)).toMatchObject({ status: 200, body: { ok: true, act: 'lift' } });
    expect(await post(handleEditHoldLift, { branch }, ports)).toMatchObject({ status: 409, body: { ok: false, reason: 'not-held' } });
  });

  it('a landed lift appends one edit-hold-lift person line, and a not-held refusal none', async () => {
    const ports = filePorts();
    const { runLog, lines } = tempRunLog();
    expect(await post(handleEditHoldLift, { branch }, ports, {}, runLog)).toMatchObject({ status: 409, body: { reason: 'not-held' } });
    await post(handleEditHold, { branch }, ports, {}, runLog);
    expect((await lines()).map((line) => line.outcome)).toEqual([`edit-hold: ${branch}`]);
    expect((await post(handleEditHoldLift, { branch }, ports, {}, runLog)).status).toBe(200);
    const written = (await lines()).slice(1);
    expect(written).toEqual([
      { plan: '', branch, pr: '', head: '', step: 'person', outcome: `edit-hold-lift: ${branch}`, at: expect.any(String) },
    ]);
    expect(personOutcome(written[0]!.outcome)).toEqual({ kind: 'person', act: 'edit-hold-lift', detail: branch });
  });

  it('a landed hold appends one edit-hold person line, and an already-held refusal none', async () => {
    const ports = filePorts();
    const { runLog, lines } = tempRunLog();
    expect((await post(handleEditHold, { branch, reason: 'hand edit' }, ports, {}, runLog)).status).toBe(200);
    expect(await post(handleEditHold, { branch }, ports, {}, runLog)).toMatchObject({ status: 409, body: { reason: 'already-held' } });
    const written = await lines();
    expect(written).toEqual([
      { plan: '', branch, pr: '', head: '', step: 'person', outcome: `edit-hold: ${branch}`, at: expect.any(String) },
    ]);
    expect(personOutcome(written[0]!.outcome)).toEqual({ kind: 'person', act: 'edit-hold', detail: branch });
  });

  it.each([handleEditHold, handleEditHoldLift])('refuses an unattended board with 403', async (handle) => {
    expect(await post(handle, { branch }, filePorts(), { PLOT_UNATTENDED: '1' })).toMatchObject({ status: 403, body: { ok: false, reason: 'unattended' } });
  });

  it('answers 500 unaskable where the file cannot be read', async () => {
    const ports = filePorts();
    const broken: EditHoldPorts = { ...ports, store: { ...ports.store, readPerson: async () => ({ ok: false, error: 'EIO' }) as never } };
    expect(await post(handleEditHold, { branch }, broken)).toMatchObject({ status: 500, body: { ok: false, reason: 'unaskable' } });
  });

  it.each([
    ['a missing branch', {}],
    ['a non-string branch', { branch: 3 }],
    ['a non-string reason', { branch, reason: 3 }],
  ])('refuses %s with 400', async (_label, payload) => {
    expect((await post(handleEditHold, payload, filePorts())).status).toBe(400);
  });
});
