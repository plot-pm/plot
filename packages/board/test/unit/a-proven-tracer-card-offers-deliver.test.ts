import { afterEach, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rmTree } from '../helpers.ts';
import { buildBoard } from '../../src/server/board.ts';
import { FleetReadingSchema } from '../../src/contract/schema.ts';
import { NO_DELIVERY_READINGS, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';

// A tracer plan whose every slice merged reads `proven` and stays in Design, and
// its card still offers Deliver. A non-tracer plan with the same pulse reads
// `deliverable` and moves to Testing. Here `proven` is the PlanStatus value,
// not the branch reading `plot-merge-subject.mjs proven` reports.

const REAL_SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');

const temps: string[] = [];
afterEach(() => {
  registerDeliveryReadings(null);
  for (const d of temps.splice(0)) rmTree(d);
});

const planFile = (title: string, tracer: boolean) => [
  `# ${title}`, '', '## Status', '',
  '- **State:** Approved',
  '- **Type:** feature',
  ...(tracer ? ['- **Tracer:** yes'] : []),
  '', '## Slices', '',
  '### One', '',
  '- `feature/one` — a branch',
  '', '## Changelog', '', '- a plan', '',
].join('\n');

const planOf = (file: string) => ({
  file,
  phase: 'approved',
  slices: [{
    name: 'One',
    verdict: 'complete',
    branches: [{
      branch: 'feature/one', state: 'merged', deferred: false, claimed: '',
      local_dirty: false, local_worktree: '',
    }],
  }],
});

const fixture = () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-proven-'));
  temps.push(parent);
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  const files = { tracer: '2026-10-01-a-tracer-plan.md', plain: '2026-10-01-a-plain-plan.md' };
  fs.writeFileSync(path.join(repoRoot, 'docs/plans', files.tracer), planFile('A tracer plan', true), 'utf8');
  fs.writeFileSync(path.join(repoRoot, 'docs/plans', files.plain), planFile('A plain plan', false), 'utf8');
  const pulse = FleetReadingSchema.parse({
    main: 'main', head: 'abc1234', read_ref: 'abc1234', local_head: 'abc1234',
    plans: [planOf(files.tracer), planOf(files.plain)],
    summary: { plans: 2, waves: 2, branches: 2, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
  });
  // The board reads its pulse from the registered Delivery readings; this
  // provider answers the pulse above as a finished scan's.
  registerDeliveryReadings({
    ...NO_DELIVERY_READINGS,
    pulse: () => pulse,
    pulseComplete: () => true,
    lastCompletePulse: () => pulse,
  });
  execFileSync('git', ['init', '--quiet'], { cwd: repoRoot });
  return { repoRoot, scriptsDir: REAL_SCRIPTS };
};

describe('a proven tracer plan', () => {
  it('stays in Design, offers Deliver, and leaves a plain plan in Testing', async () => {
    const opts = fixture();
    const cards = (await buildBoard(opts)).columns.flatMap((col) => col.cards);
    const tracer = cards.find((c) => c.slug === 'a-tracer-plan');
    const plain = cards.find((c) => c.slug === 'a-plain-plan');
    expect(tracer?.status).toBe('proven');
    expect(tracer?.deliverable).toBe(true);
    expect(tracer?.phase).toBe('Design');
    expect(plain?.status).toBe('deliverable');
    expect(plain?.deliverable).toBe(true);
    expect(plain?.phase).toBe('Testing');
  }, 60_000);
});
