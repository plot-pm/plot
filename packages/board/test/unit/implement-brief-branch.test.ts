import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { FleetReading } from '@plot-pm/domain';
import type { DispatchReadingFor } from '@plot-pm/domain/rules/auto-dispatch';
import { rmTree } from '../helpers.ts';
import { NO_DELIVERY_READINGS, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';

// The route's DEFAULT brief-branch resolver: the fleet's `startReadingFromPulses`
// over the board's pulses. The module boundaries are replaced so the test sees
// the arguments the route passes, which a passing typecheck does not prove.

const pulse = { main: 'main', plans: [] } as unknown as FleetReading;
const last = { main: 'main', plans: [] } as unknown as FleetReading;

// The fleet's Delivery readings, answered by the two fixture pulses above.
registerDeliveryReadings({
  ...NO_DELIVERY_READINGS,
  pulse: () => pulse,
  pulseComplete: () => true,
  lastCompletePulse: () => last,
});
const startReadingFromPulses = vi.fn(
  (
    _live: FleetReading | null, _complete: boolean, _last: FleetReading | null, _slug: string, _branch?: string,
    _missing?: ReadonlySet<string>,
  ): DispatchReadingFor => ({
    kind: 'branch',
    branch: 'feature/the-chosen-slice',
  }),
);

vi.mock('@plot-pm/fleet/shared/dispatch-command', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@plot-pm/fleet/shared/dispatch-command')>()),
  startReadingFromPulses: (
    l: FleetReading | null, c: boolean, lc: FleetReading | null, s: string, b?: string, m?: ReadonlySet<string>,
  ) => startReadingFromPulses(l, c, lc, s, b, m),
}));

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

describe('a branchless request briefs the first branch with no brief', () => {
  const twoOpen = {
    main: 'main', head: 'abc1234',
    plans: [{ file: `2026-12-11-${SLUG}.md`, phase: 'approved', slices: [{
      name: 'w', verdict: 'eligible', branches: ['feature/a', 'feature/b'].map((branch) => ({
        branch, state: 'open', waits_on: [], held: false, deferred: false, claimed: '', ref_held: false,
      })),
    }] }],
    summary: { plans: 1, waves: 1, branches: 2, claimed: 0, eligible: 2, blocked: 0, deferred: 0 },
  } as unknown as FleetReading;

  it('briefs B, whose brief is absent, and starts no run for A, whose brief is on origin', async () => {
    const { IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const { dispatchReadingFor } = await vi.importActual<typeof import('@plot-pm/domain/rules/auto-dispatch')>('@plot-pm/domain/rules/auto-dispatch');
    const repoRoot = fresh();
    const out = await post(repoRoot, { slug: SLUG }, {
      config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback),
      briefs: () => ({ absent: new Set(['feature/b']), unread: new Set() }),
      startReading: (_o, s, b, m) => dispatchReadingFor(twoOpen, s, b, m),
    });
    expect(out.status).toBe(202);
    expect(fs.readFileSync(implementBranchRecordPath(repoRoot, SLUG), 'utf8')).toBe('feature/b');
  });

  it('refuses nothing-startable where every startable branch has its brief, and names an unread one apart', async () => {
    const { IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const { dispatchReadingFor } = await vi.importActual<typeof import('@plot-pm/domain/rules/auto-dispatch')>('@plot-pm/domain/rules/auto-dispatch');
    const repoRoot = fresh();
    const out = await post(repoRoot, { slug: SLUG }, {
      config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback),
      briefs: () => ({ absent: new Set(), unread: new Set(['feature/b']) }),
      startReading: (_o, s, b, m) => dispatchReadingFor(twoOpen, s, b, m),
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
  it('briefs the branch the fleet\'s startReadingFromPulses names for the board\'s pulses and the slug', async () => {
    const { handleImplement, IMPLEMENT_COMMAND_KEY, implementBranchRecordPath } = await import('../../src/server/implement.ts');
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-implement-brief-'));
    made.push(parent);
    const repoRoot = path.join(parent, 'repo');
    fs.mkdirSync(repoRoot, { recursive: true });
    const req = Readable.from([JSON.stringify({ slug: SLUG })]) as unknown as http.IncomingMessage;
    req.headers = {};
    req.method = 'POST';
    let status = 0;
    const res = {
      headersSent: false,
      writeHead(s: number) { status = s; return this; },
      end() { return this; },
    } as unknown as http.ServerResponse;
    await handleImplement(req, res, { repoRoot, scriptsDir: SCRIPTS, host: 'localhost', port: 7777 }, {
      config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? 'true' : fallback),
    });
    expect(status).toBe(202);
    expect(startReadingFromPulses).toHaveBeenCalledWith(pulse, true, last, SLUG, undefined, undefined);
    expect(fs.readFileSync(implementBranchRecordPath(repoRoot, SLUG), 'utf8')).toBe('feature/the-chosen-slice');
  });
});
