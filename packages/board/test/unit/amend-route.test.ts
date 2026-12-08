// `POST /api/amend`: the request edge, the unattended refusal, a refusal's
// reason, and the started pid. The start itself is
// `packages/fleet/test/unit/amend-command.test.ts`'s assertion.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { rmTree } from '../helpers.mjs';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { ENDING_FILENAME } from '@plot-pm/domain/entities/ending';
import { editHoldAt } from '@plot-pm/domain/adapters/edit-hold/edit-hold-file';
import type { AmendPr, FleetReading } from '@plot-pm/domain';
import { adapterAmendReaders, type AmendReaders } from '@plot-pm/fleet/shared/amend-command';
import { handleAmend } from '../../src/server/amend.js';

const scriptDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
const branch = 'feature/in-review';
const monitors = { stop: () => ({ ok: true }) } as never;

const request = (body: unknown, headers: Record<string, string> = {}): http.IncomingMessage => {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = headers;
  req.method = 'POST';
  return req;
};

const response = () => {
  const out: { status: number; body: Record<string, unknown> | null } = { status: 0, body: null };
  const res = {
    writeHead(status: number) {
      out.status = status;
      return res;
    },
    end(text?: string) {
      out.body = text ? JSON.parse(text) : null;
    },
    headersSent: false,
  } as unknown as http.ServerResponse;
  return { res, out };
};

const pulseOf = (worktree: string): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc',
    fetch_failed: false,
    summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
    plans: [{ file: 'docs/plans/p.md', phase: 'Approved', slices: [{ name: 'S', verdict: 'eligible', branches: [{ branch, local_worktree: worktree, worker: 'finished', worker_pid: '', state: 'wip', deferred: false, claimed: '' }] }] }],
  });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmTree(d);
});

/** A repository and a desk on `branch` with a `finished` ending, whose `Worker command` is `true`. */
const fixture = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-amend-route-')));
  dirs.push(root);
  const repo = path.join(root, 'repo');
  const desk = path.join(root, 'desk');
  const manifests = path.join(root, 'manifests');
  for (const d of [repo, desk, manifests]) fs.mkdirSync(d, { recursive: true });
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  git(repo, 'init', '-q', '-b', 'main');
  git(desk, 'init', '-q', '-b', 'main');
  git(desk, 'config', 'user.email', 't@example.com');
  git(desk, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(desk, '.plot/briefs'), { recursive: true });
  fs.writeFileSync(path.join(desk, '.plot/briefs/in-review.md'), '# Brief\n');
  git(desk, 'add', '-A');
  git(desk, 'commit', '-qm', 'trunk');
  git(desk, 'checkout', '-qb', branch);
  fs.writeFileSync(
    path.join(desk, ENDING_FILENAME),
    JSON.stringify({ reason: 'finished', actor: 'agent', branch, detail: '', refusedAssignment: '', resumeId: '' }),
  );
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), ['## Plot Config', '', '- **Worker command:** true', `- **Agent registry:** ${manifests}`, ''].join('\n'));
  const opts = { host: '127.0.0.1', port: 4399, repoRoot: repo, scriptsDir: scriptDir } as never;
  const readers = (pr: AmendPr): AmendReaders => ({
    ...adapterAmendReaders({ repoRoot: repo, scriptsDir: scriptDir }),
    pr: async () => pr,
    fixer: async () => false,
    store: editHoldAt(path.join(root, 'edit-hold')),
    pidStartedAt: () => 'Tue Dec  8 00:00:00 2026',
  });
  return { desk, opts, readers };
};

const OPEN: AmendPr = { kind: 'open', number: 3971, head: 'feedc0de' };
const body = { branch, instruction: 'Rename the flag to --dry-run.' };

describe('handleAmend', () => {
  it('answers 200 with the started pid', async () => {
    const f = fixture();
    const { res, out } = response();
    await handleAmend(request(body), res, f.opts, { pulse: () => pulseOf(f.desk), readers: f.readers(OPEN), monitors, env: {} });
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ ok: true, branch });
    expect(out.body?.pid).toMatch(/^\d+$/);
  });

  it('refuses an unattended board with 403 unattended and reads nothing', async () => {
    const { res, out } = response();
    const asked: string[] = [];
    await handleAmend(request(body), res, { host: '127.0.0.1', port: 4399, repoRoot: '/nonexistent' } as never, {
      pulse: () => {
        asked.push('pulse');
        return null;
      },
      env: { PLOT_UNATTENDED: '1' },
    });
    expect(out).toMatchObject({ status: 403, body: { ok: false, reason: 'unattended' } });
    expect(asked).toEqual([]);
  });

  it('answers 409 with the refusal reason and detail', async () => {
    const f = fixture();
    const { res, out } = response();
    await handleAmend(request(body), res, f.opts, { pulse: () => pulseOf(f.desk), readers: f.readers({ kind: 'merged', number: 3971 }), monitors, env: {} });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ ok: false, branch, reason: 'pr-merged' });
    expect(typeof out.body?.detail).toBe('string');
  });

  it('answers 409 for a branch the pulse does not list', async () => {
    const f = fixture();
    const { res, out } = response();
    await handleAmend(request({ ...body, branch: 'feature/nope' }), res, f.opts, { pulse: () => pulseOf(f.desk), env: {} });
    expect(out).toMatchObject({ status: 409, body: { ok: false, reason: 'unknown-branch' } });
  });

  it('refuses a cross-origin request with 403', async () => {
    const { res, out } = response();
    await handleAmend(request(body, { origin: 'http://evil.example' }), res, { host: '127.0.0.1', port: 4399, repoRoot: '/nonexistent' } as never, { env: {} });
    expect(out.status).toBe(403);
  });

  it.each([
    ['a missing branch', { instruction: 'x' }],
    ['a non-string branch', { branch: 3, instruction: 'x' }],
    ['a missing instruction', { branch }],
    ['a non-string instruction', { branch, instruction: 3 }],
    ['an empty instruction', { branch, instruction: '  ' }],
    ['an instruction over ANSWER_MAX', { branch, instruction: 'x'.repeat(8 * 1024 + 1) }],
  ])('refuses %s with 400', async (_label, payload) => {
    const { res, out } = response();
    await handleAmend(request(payload), res, { host: '127.0.0.1', port: 4399, repoRoot: '/nonexistent' } as never, { env: {} });
    expect(out.status).toBe(400);
  });
});
