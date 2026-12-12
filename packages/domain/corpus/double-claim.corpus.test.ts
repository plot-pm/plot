import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FleetReadingSchema, type FleetReading } from '../src/entities/fleet.js';
import { doubleClaimedBranches } from '../src/rules/pulse.js';
import { readPlanMeta, type Estate } from './production.js';

/**
 * `doubleClaimedBranches` against section 14 of `plot-reconcile-scan.sh`: do
 * they name the same double-claimed branches over one estate of plans?
 *
 * The shell side runs the scan `--offline` in a temporary repository and reads
 * the branch of each finding line of section 14. The rule side reads a
 * `FleetReading` built from `plot-plan-meta.sh`'s records of the same plans:
 * each plan's `phase` (`NONE` read as `''`) and each listing's `deferred` flag.
 * The subject is the branch name.
 *
 * ON A DISAGREEMENT THE BRANCH STOPS. Adjusting either side to make this pass is
 * the one move forbidden (`docs/shell-and-domain.md`).
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const SCAN = `${ROOT}/skills/plot/scripts/plot-reconcile-scan.sh`;

/** One plan of the fixture estate: its file stem, its `State:` line (absent for none), and its listings. */
interface FixturePlan {
  stem: string;
  state: string | null;
  listings: readonly string[];
}

const PLANS: readonly FixturePlan[] = [
  { stem: '2026-03-01-released-one', state: 'Released', listings: ['- `feature/terminal-pair` — shipped'] },
  { stem: '2026-03-02-released-two', state: 'Released', listings: ['- `feature/terminal-pair` — shipped again'] },
  { stem: '2026-03-03-live-one', state: 'Approved', listings: ['- `feature/live-collision` — one claimant'] },
  { stem: '2026-03-04-live-two', state: 'Approved', listings: ['- `feature/live-collision` — the other claimant'] },
  { stem: '2026-03-05-rejected', state: 'Rejected', listings: ['- `feature/rejected-delivered` — rejected'] },
  { stem: '2026-03-06-delivered', state: 'Delivered', listings: ['- `feature/rejected-delivered` — delivered'] },
  { stem: '2026-03-07-still-live', state: 'Approved', listings: ['- `feature/live-released` — live', '- `feature/bare-deferred` — live', '- `feature/moved` — took it on'] },
  { stem: '2026-03-08-done-already', state: 'Released', listings: ['- `feature/live-released` — released'] },
  { stem: '2026-03-09-bare-defer', state: 'Approved', listings: ['- `feature/bare-deferred` <!-- deferred --> — flagged'] },
  { stem: '2026-03-10-phaseless', state: null, listings: ['- `feature/phaseless-plan-branch` — a notes file'] },
  { stem: '2026-03-11-phase-holder', state: 'Approved', listings: ['- `feature/phaseless-plan-branch` — the live claimant'] },
  {
    stem: '2026-03-12-gave-it-away',
    state: 'Approved',
    listings: ['- `feature/moved` <!-- deferred: moved to 2026-03-07-still-live on 2026-03-12 --> — moved'],
  },
];

/**
 * `feature/bare-deferred`: section 14 counts a bare `<!-- deferred -->` listing
 * as a claim and `doubleClaimedBranches` does not. Declared with both answers
 * until `[question-deferred-claim]` is answered, so a change to either side
 * fails this file.
 */
const KNOWN_DIVERGENCES: ReadonlyMap<string, { rule: string; shell: string }> = new Map([
  ['feature/bare-deferred', { rule: 'unclaimed', shell: 'claimed' }],
]);

const textOf = ({ stem, state, listings }: FixturePlan): string =>
  [
    `# ${stem}`,
    '',
    ...(state === null ? ['Notes, no status.'] : ['## Status', '', `- **State:** ${state}`, '- **Type:** feature']),
    '',
    '## Slices',
    '',
    '### One',
    '',
    ...listings,
    '',
  ].join('\n');

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** The branches of section 14's finding lines. */
const sectionBranches = (report: string): string[] => {
  const start = report.indexOf('== 14. ');
  expect(start, 'the report holds section 14').toBeGreaterThanOrEqual(0);
  const body = report.slice(start).split('\n').slice(1);
  const end = body.findIndex((line) => line.startsWith('== '));
  return (end === -1 ? body : body.slice(0, end))
    .map((line) => /^ {2}(\S+) — claimed by \d+ plans:/.exec(line)?.[1])
    .filter((branch): branch is string => branch !== undefined)
    .sort();
};

/** The reading the rule reads, built from `plot-plan-meta.sh`'s records. */
const readingOf = (records: readonly Record<string, unknown>[]): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc1234',
    summary: { plans: records.length, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    plans: records.map((record) => ({
      file: String(record.file),
      phase: record.phase === 'NONE' ? '' : String(record.phase),
      slices: ((record.waves ?? []) as { name?: string; branches?: { branch: string; deferred?: boolean }[] }[]).map((wave) => ({
        name: wave.name ?? '',
        verdict: 'eligible',
        branches: (wave.branches ?? []).map((b) => ({ branch: b.branch, state: 'open', deferred: b.deferred === true, claimed: '' })),
      })),
    })),
  });

const answer = (claimed: boolean): string => (claimed ? 'claimed' : 'unclaimed');

describe('doubleClaimedBranches against section 14 of plot-reconcile-scan.sh', () => {
  let tmp = '';
  let shell: string[] = [];
  let rule: string[] = [];
  let branches: string[] = [];

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'plot-double-claim-'));
    const origin = join(tmp, 'origin.git');
    const repo = join(tmp, 'repo');
    git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
    git(tmp, 'clone', '-q', origin, repo);
    git(repo, 'config', 'user.email', 'test@example.invalid');
    git(repo, 'config', 'user.name', 'Plot Test');
    git(repo, 'config', 'commit.gpgsign', 'false');
    writeFileSync(
      join(repo, 'CLAUDE.md'),
      '# Fixture\n\n## Plot Config\n\n- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/\n- **Plan directory:** plans/\n',
    );
    mkdirSync(join(repo, 'plans'));
    const files = PLANS.map((plan) => {
      writeFileSync(join(repo, 'plans', `${plan.stem}.md`), textOf(plan));
      return `plans/${plan.stem}.md`;
    });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'plans');
    git(repo, 'push', '-q', 'origin', 'main');

    const run = spawnSync('bash', [SCAN, '--offline'], { cwd: repo, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    expect(run.status, run.stderr).toBe(0);
    shell = sectionBranches(run.stdout);

    const records = readPlanMeta(
      { root: ROOT } satisfies Estate,
      files.map((file) => join(repo, file)),
    ).map((record) => ({ ...record, file: String(record.file).replace(`${repo}/`, '') }));
    expect(records.length).toBe(files.length);
    rule = [...doubleClaimedBranches(readingOf(records)).keys()].sort();
    branches = [...new Set(PLANS.flatMap((plan) => plan.listings.map((l) => /`([^`]+)`/.exec(l)![1]!)))].sort();
  }, 120_000);

  afterAll(() => {
    if (tmp !== '') rmSync(tmp, { recursive: true, force: true });
  });

  it('names the same double-claimed branches', () => {
    const found: string[] = [];
    for (const branch of branches) {
      const both = { rule: answer(rule.includes(branch)), shell: answer(shell.includes(branch)) };
      const known = KNOWN_DIVERGENCES.get(branch);
      if (known !== undefined) {
        expect(both, `${branch} diverges as declared`).toEqual(known);
        continue;
      }
      if (both.rule !== both.shell) found.push(`double-claim :: ${branch} :: rule="${both.rule}" shell="${both.shell}"`);
    }
    expect(found).toEqual([]);
  });

  it('reads the collisions both sides report', () => {
    expect(shell).toEqual(['feature/bare-deferred', 'feature/live-collision', 'feature/live-released']);
    expect(rule).toEqual(['feature/live-collision', 'feature/live-released']);
  });
});
