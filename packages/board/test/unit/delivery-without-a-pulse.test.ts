// `POST /api/deliver` with no pulse registered asks the host for each slice's
// merge (review finding F6 on #4279). The board group that registered the pulse
// is removed, so the route refused every plan as `scan-incomplete`. An
// extension may still register a pulse through `registerPlanningReadings`, and
// the route then reads that pulse first.
//
// The plan file is parsed by the real `plot-plan-meta.sh`; the host is a
// fixture that counts its calls, so no test spawns `plot-host.sh`.
import { afterEach, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { hostFixture, planRecord, planStoreFixture } from '@plot-pm/domain/adapters';
import type { FleetReading, Host, MergedAnswer } from '@plot-pm/domain';
import type { DeliverabilityPorts } from '../../src/server/controllers/deliverability.ts';
import { deliverability, handleDeliver } from '../../src/server/deliver.ts';
import { registerPlanningReadings } from '../../src/server/planning-readings.ts';
import { rmTree } from '../helpers.ts';

const REAL_SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
const SLUG = 'a-plan-with-no-pulse';
const FILE = `2026-12-18-${SLUG}.md`;
const BRANCH = 'bug/a-plan-with-no-pulse';

const temps: string[] = [];
afterEach(() => {
  for (const d of temps.splice(0)) rmTree(d);
  registerPlanningReadings();
});

const landedPulse = (): FleetReading => ({
  main: 'main', head: 'abc1234', read_ref: 'abc1234', local_head: 'abc1234',
  plans: [{
    file: FILE, phase: 'approved',
    slices: [{ name: 'One', verdict: 'complete', branches: [{
      branch: BRANCH, state: 'merged', deferred: false, claimed: '', local_dirty: false, local_worktree: '',
    }] }],
  }],
  summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
}) as unknown as FleetReading;

const world = () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-no-pulse-'));
  temps.push(parent);
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  const file = path.join(repoRoot, 'docs/plans', FILE);
  fs.writeFileSync(file, [
    '# A plan with no pulse', '', '## Status', '', '- **State:** Approved', '- **Type:** bug', '',
    '## Slices', '', '### One', '', `- \`${BRANCH}\` — a branch`, '', '## Changelog', '', '- a plan', '',
  ].join('\n'), 'utf8');
  execFileSync('git', ['init', '--quiet'], { cwd: repoRoot });
  return { repoRoot, scriptsDir: REAL_SCRIPTS, file };
};

const countingHost = (answer: MergedAnswer, asked: string[]): Host => ({
  ...hostFixture({ merged: answer === 'merged' ? [BRANCH] : [] }),
  prMerged: async (branch: string) => {
    asked.push(branch);
    return { ok: true, value: answer };
  },
}) as Host;

const portsOf = (file: string, host: Host): DeliverabilityPorts => ({
  planStore: planStoreFixture({
    plans: [planRecord({
      file,
      slices: [{ name: 'One', branches: [{ branch: BRANCH, deferred: false, deferredReason: '', claimed: '', waitsOn: [] }] }],
    })],
  }),
  host,
  refs: { commitFiles: async () => ({ ok: true, value: [] }) } as never,
});

const post = async (w: ReturnType<typeof world>, ports: DeliverabilityPorts) => {
  const got = { status: 0, body: {} as Record<string, unknown> };
  const res = {
    headersSent: false,
    writeHead(status: number) { got.status = status; return this; },
    end(payload?: string) { got.body = payload ? JSON.parse(payload) : {}; return this; },
  } as unknown as http.ServerResponse;
  const req = Object.assign(Readable.from([JSON.stringify({ slug: SLUG })]), {
    headers: { host: 'localhost:7777', 'content-type': 'application/json' }, method: 'POST',
  }) as unknown as http.IncomingMessage;
  await handleDeliver(
    req, res,
    { repoRoot: w.repoRoot, scriptsDir: w.scriptsDir, host: 'localhost', port: 7777 },
    { config: (_o, key, fallback) => (key === 'Idea command' ? 'true' : fallback), ports },
  );
  return got;
};

describe('a delivery with no pulse registered', () => {
  it('delivers a plan whose slices the host reports merged', async () => {
    registerPlanningReadings();
    const w = world();
    const asked: string[] = [];
    const got = await post(w, portsOf(w.file, countingHost('merged', asked)));
    expect(got.status).toBe(202);
    expect(asked).toEqual([BRANCH]);
  });

  it('refuses a plan with an unmerged slice and names the branch', async () => {
    registerPlanningReadings();
    const w = world();
    const got = await post(w, portsOf(w.file, countingHost('not-merged', [])));
    expect(got.status).toBe(409);
    expect(got.body.reason).toBe('not-deliverable');
    expect(String(got.body.detail)).toContain(`the host reads open: \`${BRANCH}\``);
  });

  it('refuses merge-unconfirmed where the host cannot answer', async () => {
    registerPlanningReadings();
    const w = world();
    const got = await post(w, portsOf(w.file, countingHost('unknown', [])));
    expect(got.status).toBe(409);
    expect(got.body.reason).toBe('merge-unconfirmed');
  });

  it('reads a registered pulse instead of the host', async () => {
    registerPlanningReadings({ pulse: landedPulse, pulseComplete: () => true, lastCompletePulse: landedPulse });
    const w = world();
    const asked: string[] = [];
    const answer = await deliverability(w, SLUG, undefined, portsOf(w.file, countingHost('not-merged', asked)));
    expect(answer.verdict).toBe('deliverable');
    expect(asked).toEqual([]);
  });
});
