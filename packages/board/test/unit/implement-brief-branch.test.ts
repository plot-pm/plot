import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { rmTree } from '../helpers.ts';

// The route's brief-branch resolver is injected, and its default reads no
// pulse: a branchless request starts a run with no brief branch, and a named
// branch is refused as `no-pulse-reading`.

const SLUG = 'a-plan-with-a-brief-branch';
const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');

const made: string[] = [];
afterEach(() => {
  while (made.length) rmTree(made.pop() as string);
});

/** A POST of `body` to the route; answers the status and the JSON body. */
const post = async (
  repoRoot: string,
  body: unknown,
  deps: import('../../src/server/implement.ts').ImplementDeps,
): Promise<{ status: number; body: string }> => {
  const { handleImplement } = await import('../../src/server/implement.ts');
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  const out = { status: 0, body: '' };
  const res = {
    headersSent: false,
    writeHead(s: number) { out.status = s; return this; },
    end(b?: string) { out.body = b ?? ''; return this; },
  } as unknown as http.ServerResponse;
  await handleImplement(req, res, { repoRoot, scriptsDir: SCRIPTS, host: 'localhost', port: 7777 }, deps);
  return out;
};

const fresh = (): string => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-implement-brief-'));
  made.push(parent);
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(repoRoot, { recursive: true });
  return repoRoot;
};

describe('a branchless request briefs the branch its reading names', () => {
  it('briefs B, whose brief is absent, and starts no run for A, whose brief is on origin', async () => {
    const { IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const repoRoot = fresh();
    let absentSeen: ReadonlySet<string> | undefined;
    const out = await post(repoRoot, { slug: SLUG }, {
      config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback),
      briefs: () => ({ absent: new Set(['feature/b']), unread: new Set() }),
      startReading: (_o, _s, _b, missing) => {
        absentSeen = missing;
        return { kind: 'branch', branch: 'feature/b' };
      },
    });
    expect(out.status).toBe(202);
    expect([...(absentSeen ?? [])]).toEqual(['feature/b']);
    expect(fs.readFileSync(implementBranchRecordPath(repoRoot, SLUG), 'utf8')).toBe('feature/b');
  });

  it('refuses nothing-startable where every startable branch has its brief, and names an unread one apart', async () => {
    const { IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const repoRoot = fresh();
    const out = await post(repoRoot, { slug: SLUG }, {
      config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback),
      briefs: () => ({ absent: new Set(), unread: new Set(['feature/b']) }),
      startReading: () => ({ kind: 'briefed', branches: ['feature/a', 'feature/b'] }),
    });
    expect(out.status).toBe(409);
    const body = JSON.parse(out.body) as { reason: string; detail: string };
    expect(body.reason).toBe('nothing-startable');
    expect(body.detail).toContain('every startable branch has its brief (feature/a)');
    expect(body.detail).toContain('the brief of feature/b could not be read');
    expect(fs.existsSync(implementBranchRecordPath(repoRoot, SLUG))).toBe(false);
  });
});

describe('handleImplement without an injected resolver', () => {
  it('starts a branchless run with no brief branch, and refuses a named branch as no-pulse-reading', async () => {
    const { IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const config = (_o: unknown, key: string, fallback: string): string => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback);
    const repoRoot = fresh();
    const started = await post(repoRoot, { slug: SLUG }, { config });
    expect(started.status).toBe(202);
    expect(fs.existsSync(implementBranchRecordPath(repoRoot, SLUG))).toBe(false);

    const named = await post(fresh(), { slug: SLUG, branch: 'feature/a' }, { config });
    expect(named.status).toBe(409);
    expect((JSON.parse(named.body) as { reason: string }).reason).toBe('no-pulse-reading');
  });
});
