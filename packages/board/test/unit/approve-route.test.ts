// `POST /api/approve` with an `Approve command` on the SDK runner: a refused
// outcome reads failed with its summary and leaves the plan as it was, and a
// done outcome reads done. The plan's state is never written by the route.
import { afterEach, describe, it, vi } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { homeAt } from '@plot-pm/domain/adapters/state-home/state-home-git';
import { approveStatus, handleApprove } from '../../src/server/approve.ts';
import { boardRunsSettled } from '../../src/server/board-run.ts';
import { rmTree } from '../helpers.ts';
import { lastModel, settled, useFakeClaude } from './fake-claude.ts';

const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
const SLUG = 'a-draft-to-approve';
const PLAN = `2026-10-06-${SLUG}.md`;

const made: string[] = [];
afterEach(async () => {
  await boardRunsSettled();
  vi.unstubAllEnvs();
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

/** A repo one level down, so the agent log and state land inside the tree `afterEach` removes. */
const repo = (): string => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-route-'));
  made.push(parent);
  const dir = path.join(parent, 'repo');
  fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'CLAUDE.md'),
    ['## Plot Config', '', '- **Approve command:** claude -p --model haiku', '- **Agent runner:** sdk', ''].join('\n'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'docs/plans', PLAN),
    ['# A draft to approve', '', '## Status', '', '- **State:** Draft', '- **Review:** pr', '', '## Changelog', '', '- a draft', ''].join('\n'),
    'utf8',
  );
  return dir;
};

const post = async (dir: string): Promise<number> => {
  const req = Readable.from([JSON.stringify({ slug: SLUG })]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  let status = 0;
  const res = {
    headersSent: false,
    writeHead(s: number) {
      status = s;
      return this;
    },
    end() {
      return this;
    },
  } as unknown as http.ServerResponse;
  await handleApprove(req, res, { repoRoot: dir, scriptsDir: SCRIPTS, host: 'localhost', port: 7777 });
  return status;
};

describe('approve on the SDK runner', () => {
  it('reads a refused outcome as failed with the summary, and leaves the plan unchanged', async () => {
    const dir = repo();
    const before = fs.readFileSync(path.join(dir, 'docs/plans', PLAN), 'utf8');
    useFakeClaude(path.dirname(dir), { outcome: 'refused', summary: 'the plan PR has no approving review' });
    assert.equal(await post(dir), 202);
    const status = await settled(() => approveStatus({ repoRoot: dir, scriptsDir: SCRIPTS }, SLUG));
    assert.equal(status.state, 'failed');
    assert.match(status.message, /the approve run refused: the plan PR has no approving review/);
    assert.equal(fs.readFileSync(path.join(dir, 'docs/plans', PLAN), 'utf8'), before);
  });

  it('reads a done outcome as done, on the model the fragment names', async () => {
    const dir = repo();
    const argvLog = useFakeClaude(path.dirname(dir), { outcome: 'done', summary: 'approved' });
    assert.equal(await post(dir), 202);
    const status = await settled(() => approveStatus({ repoRoot: dir, scriptsDir: SCRIPTS }, SLUG));
    assert.equal(status.state, 'done', status.message);
    assert.equal(lastModel(argvLog), 'haiku');
  });
});

/** `POST /api/approve` for `SLUG`, answering the status and the parsed JSON body. */
const postBody = async (dir: string, withHome = false): Promise<{ status: number; body: Record<string, unknown> }> => {
  const req = Readable.from([JSON.stringify({ slug: SLUG })]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  let status = 0;
  let text = '';
  const res = {
    headersSent: false,
    setHeader: () => res,
    writeHead: (s: number) => {
      status = s;
      return res;
    },
    end: (chunk?: string) => {
      text += chunk ?? '';
      return res;
    },
  } as unknown as http.ServerResponse;
  await handleApprove(req, res, {
    repoRoot: dir, scriptsDir: SCRIPTS, host: 'localhost', port: 7777, ...(withHome ? { stateHome: homeAt(dir) } : {}),
  });
  return { status, body: text === '' ? {} : JSON.parse(text) };
};

describe('approve on the agent arm — the shape reading', () => {
  /** `repo()` with `Shape gates` set to `gates`, the plan reading `Shape: V` and a round-1 juror file reading `Shape: O`. */
  const disputedRepo = (gates: string): string => {
    const dir = repo();
    fs.appendFileSync(path.join(dir, 'CLAUDE.md'), `- **Shape gates:** ${gates}\n`, 'utf8');
    const planPath = path.join(dir, 'docs/plans', PLAN);
    fs.writeFileSync(planPath, fs.readFileSync(planPath, 'utf8').replace('- **Review:** pr\n', '- **Review:** pr\n- **Shape:** V\n'), 'utf8');
    const panel = path.join(dir, '.plot/panels', PLAN.replace(/\.md$/, ''));
    fs.mkdirSync(panel, { recursive: true });
    fs.writeFileSync(path.join(panel, 'shape-r1-shape-and-slices.md'), 'Shape: O\n', 'utf8');
    return dir;
  };

  it('answers 409 with both letters for a disputed plan under disagree', async () => {
    const dir = disputedRepo('disagree');
    const before = fs.readFileSync(path.join(dir, 'docs/plans', PLAN), 'utf8');
    const { status, body } = await postBody(dir);
    assert.equal(status, 409);
    assert.match(String(body.error), /reads author V, juror O in the checkout — a person approves it/);
    assert.equal(fs.readFileSync(path.join(dir, 'docs/plans', PLAN), 'utf8'), before);
  });

  it('answers 409 with both letters for an agreed O plan under all', async () => {
    const dir = disputedRepo('all');
    const planPath = path.join(dir, 'docs/plans', PLAN);
    fs.writeFileSync(planPath, fs.readFileSync(planPath, 'utf8').replace('- **Shape:** V\n', '- **Shape:** O\n'), 'utf8');
    const before = fs.readFileSync(planPath, 'utf8');
    const { status, body } = await postBody(dir);
    assert.equal(status, 409);
    assert.match(String(body.error), /reads author O, juror O in the checkout — a person approves it/);
    assert.equal(fs.readFileSync(planPath, 'utf8'), before);
  });

  it('starts the run for the same plan under on, where a disagreement is reported and not held', async () => {
    const dir = disputedRepo('on');
    useFakeClaude(path.dirname(dir), { outcome: 'done', summary: 'approved' });
    assert.equal((await postBody(dir)).status, 202);
    await settled(() => approveStatus({ repoRoot: dir, scriptsDir: SCRIPTS }, SLUG));
  });
});

describe('approve on the agent arm — a plan naming a ticket with no juror letter', () => {
  /** `repo()` with `Shape gates` set to `gates`, the plan reading `Shape: V` and `Issue: #12`, and no juror file. */
  const ticketRepo = (gates: string, record: boolean): string => {
    const dir = repo();
    fs.appendFileSync(path.join(dir, 'CLAUDE.md'), `- **Shape gates:** ${gates}\n`, 'utf8');
    const planPath = path.join(dir, 'docs/plans', PLAN);
    fs.writeFileSync(planPath, fs.readFileSync(planPath, 'utf8').replace('- **Review:** pr\n', '- **Review:** pr\n- **Shape:** V\n- **Issue:** #12\n'), 'utf8');
    if (record) {
      const records = path.join(dir, '.plot/state/ticket-plans');
      fs.mkdirSync(records, { recursive: true });
      fs.writeFileSync(
        path.join(records, '12.json'),
        `${JSON.stringify({ v: 1, ticket: '#12', pr: 7, head: 'a'.repeat(40), at: '2026-12-09T10:00:00Z' })}\n`,
        'utf8',
      );
    }
    return dir;
  };

  it('starts the run under disagree where a ticket-plan start record names its ticket, because approve reads no start record', async () => {
    const dir = ticketRepo('disagree', true);
    useFakeClaude(path.dirname(dir), { outcome: 'done', summary: 'approved' });
    const { status, body } = await postBody(dir, true);
    assert.equal(status, 202, JSON.stringify(body));
    await settled(() => approveStatus({ repoRoot: dir, scriptsDir: SCRIPTS }, SLUG));
  });

  it('starts the run for the same plan where no start record names its ticket', async () => {
    const dir = ticketRepo('disagree', false);
    useFakeClaude(path.dirname(dir), { outcome: 'done', summary: 'approved' });
    assert.equal((await postBody(dir, true)).status, 202);
    await settled(() => approveStatus({ repoRoot: dir, scriptsDir: SCRIPTS }, SLUG));
  });
});

