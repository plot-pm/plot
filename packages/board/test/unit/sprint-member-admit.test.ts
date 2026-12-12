// `plot-sprint-member.mjs admit` against a real repository and a bare origin:
// the cycle's admission is decided by `admitByCycle`, booked in a disposable
// worktree, pushed to the default branch, and leaves the checkout untouched.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { admitAt, run, type AdmitContext } from '../../src/server/entry/sprint-member.ts';
import { gitBlobOid, type PushLock } from '../../src/server/entry/ladder.ts';

const SCRIPT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../skills/plot/scripts');
const SPRINT = 'docs/sprints/2026-W50-cycle.md';
const FIX = 'docs/plans/2026-12-08-fix-finding.md';
const ITEM = 'docs/plans/2026-12-01-item-plan.md';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });

const sprintText = (should: readonly string[] = [], must: readonly string[] = []): string =>
  [
    '# Sprint: Cycle',
    '',
    '## Status',
    '',
    '- **State:** Active',
    '- **Start:** 2026-12-07',
    '- **End:** 2026-12-14',
    '',
    '## Sprint Goal',
    '',
    'A goal.',
    '',
    '### Must Have',
    '',
    '- [ ] [item-plan] The item',
    ...must,
    '',
    '### Should Have',
    '',
    ...should,
    '',
    '### Could Have',
    '',
    '### Deferred',
    '',
    '## Notes',
    '',
    '### Scope Changes',
    '',
    '### Opened tickets',
    '',
    '- 2026-12-08: Opened ticket #901 from slice feature/item-slice',
    '',
  ].join('\n');

const FIX_PLAN = [
  '# Fix the finding',
  '',
  '## Status',
  '',
  '- **State:** Approved',
  '- **Type:** bug',
  '- **Issue:** #901',
  '- **Sprint:** <!-- optional -->',
  '',
  '## Done when',
  '',
  '- the finding is gone',
  '',
  '## Changelog',
  '',
  '- Fixed it.',
  '',
].join('\n');

const ITEM_PLAN = [
  '# The item',
  '',
  '## Status',
  '',
  '- **State:** Approved',
  '- **Type:** feature',
  '- **Sprint:** cycle',
  '',
  '## Slices',
  '',
  '### Only',
  '',
  '- `feature/item-slice` — the slice.',
  '',
].join('\n');

const RECORD = JSON.stringify({ v: 1, pr: 12, ticket: 'opened', id: '#901', heads: ['aaa'], routes: { aaa: 'same-sprint' } });

describe('plot-sprint-member admit', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A repository whose `main` holds the two plans and the sprint, pushed to a bare origin. */
  const setup = (opts: { config?: 'true' | 'false'; controls?: boolean; sprint?: string } = {}): { repo: string; origin: string } => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plot-sprint-admit-')));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.name', 't');
    git(repo, 'config', 'user.email', 't@t');
    git(repo, 'config', 'commit.gpgsign', 'false');
    mkdirSync(path.join(repo, 'docs/plans'), { recursive: true });
    mkdirSync(path.join(repo, 'docs/sprints'), { recursive: true });
    writeFileSync(path.join(repo, 'CLAUDE.md'), `# Repo\n\n## Plot Config\n\n- **Auto-admit:** ${opts.config ?? 'true'}\n`);
    writeFileSync(path.join(repo, FIX), FIX_PLAN);
    writeFileSync(path.join(repo, ITEM), ITEM_PLAN);
    writeFileSync(path.join(repo, SPRINT), opts.sprint ?? sprintText());
    writeFileSync(path.join(repo, '.gitignore'), '.plot/state/\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    mkdirSync(path.join(repo, '.plot/state/tickets'), { recursive: true });
    writeFileSync(path.join(repo, '.plot/state/tickets/12.json'), RECORD);
    if (opts.controls !== undefined) writeFileSync(path.join(repo, '.plot/state/fleet-controls.json'), JSON.stringify({ autoAdmit: opts.controls }));
    return { repo, origin };
  };

  const admit = async (repo: string, argv: string[], unattended: boolean): Promise<{ code: number; out: string; err: string }> => {
    const saved = process.env.PLOT_UNATTENDED;
    if (unattended) process.env.PLOT_UNATTENDED = '1';
    else delete process.env.PLOT_UNATTENDED;
    const out: string[] = [];
    const err: string[] = [];
    try {
      const code = await run(argv, repo, SCRIPT_DIR, (s) => out.push(s), (s) => err.push(s));
      return { code, out: out.join(''), err: err.join('') };
    } finally {
      if (saved === undefined) delete process.env.PLOT_UNATTENDED;
      else process.env.PLOT_UNATTENDED = saved;
    }
  };

  const contextOf = (repo: string, lock: PushLock): AdmitContext => {
    const c = { repoRoot: repo, scriptDir: SCRIPT_DIR };
    return { ...c, planStore: planStoreShell(c), refs: refsGit(c), scripts: scriptsShell(c), trees: treesGit(c), lock, retryWait: async () => {} };
  };

  const tipOf = (origin: string): string => git(origin, 'rev-parse', 'main').trim();
  const checkoutOf = (repo: string): string =>
    [git(repo, 'status', '--porcelain'), git(repo, 'rev-parse', 'HEAD'), git(repo, 'branch', '--show-current')].join('|');

  it('unattended with the switch on writes the Should line and the reason and pushes one commit', async () => {
    const { repo, origin } = setup();
    const before = tipOf(origin);
    const checkout = checkoutOf(repo);

    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], true);
    expect(r.code, `${r.out}\n${r.err}`).toBe(0);
    expect(r.out).toMatch(/summary: outcome=admit tier=should push=/);
    expect(git(origin, 'rev-list', '--count', `${before}..main`).trim()).toBe('1');
    const sprint = git(origin, 'show', `main:${SPRINT}`);
    expect(sprint).toMatch(/### Should Have\n+- \[ \] \[fix-finding\]/);
    expect(sprint).toMatch(/: Added \[fix-finding\] to Should — admitted by the cycle: finding on #12 of \[item-plan\]/);
    expect(git(origin, 'show', `main:${FIX}`)).toContain('- **Sprint:** cycle');
    expect(git(origin, 'log', '-1', '--format=%s', 'main').trim()).toBe('plot: admit fix-finding to cycle');
    expect(checkoutOf(repo)).toBe(checkout);
    expect(git(repo, 'branch', '--list', 'plot/admit-fix-finding').trim()).toBe('');
  }, 60_000);

  it('unattended with the switch off refuses auto-admit-off before it reads a plan', async () => {
    const { repo, origin } = setup({ config: 'false' });
    rmSync(path.join(repo, FIX));
    const before = tipOf(origin);

    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], true);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^auto-admit-off\t/);
    expect(tipOf(origin)).toBe(before);
  }, 60_000);

  it('the controls file switch on wins over a config off', async () => {
    const { repo } = setup({ config: 'false', controls: true });
    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], true);
    expect(r.code, `${r.out}\n${r.err}`).toBe(0);
  }, 60_000);

  it('the controls file switch off wins over a config on', async () => {
    const { repo } = setup({ config: 'true', controls: false });
    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], true);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^auto-admit-off\t/);
  }, 60_000);

  it('a person admits with the switch off', async () => {
    const { repo } = setup({ config: 'false' });
    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], false);
    expect(r.code, `${r.out}\n${r.err}`).toBe(0);
  }, 60_000);

  it('add still refuses unattended', async () => {
    const { repo } = setup();
    const r = await admit(repo, ['add', 'cycle', 'fix-finding', '--tier', 'should'], true);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^unattended\t/);
  }, 60_000);

  it('a struck line is not revived, and the checkout stays as it was', async () => {
    const { repo, origin } = setup({ sprint: sprintText([], ['- [ ] ~~[fix-finding]~~ Fix']) });
    const before = tipOf(origin);
    const checkout = checkoutOf(repo);

    const r = await admit(repo, ['admit', 'cycle', 'fix-finding', '--pr', '12'], true);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^removed-by-person\t/);
    expect(tipOf(origin)).toBe(before);
    expect(checkoutOf(repo)).toBe(checkout);
  }, 60_000);

  const receiptFile = (repo: string): string =>
    path.join(repo, '.plot/state/state-receipts', gitBlobOid(`${SPRINT}#admitted fix-finding`));
  const receiptsLeft = (repo: string): string[] => {
    const dir = path.join(repo, '.plot/state/state-receipts');
    return existsSync(dir) ? readdirSync(dir) : [];
  };

  it('a landed admit holds its receipt during the commit and leaves none behind', async () => {
    const { repo } = setup();
    let during = '';
    const lock: PushLock = {
      take: async () => {
        during = existsSync(receiptFile(repo)) ? readFileSync(receiptFile(repo), 'utf8') : '';
        return 'held';
      },
      release: async () => {},
    };
    const answer = await admitAt(contextOf(repo, lock), { verb: 'admit', sprint: 'cycle', slug: 'fix-finding', pr: 12 }, () => {}, { PLOT_UNATTENDED: '1' });
    expect(answer.outcome).toBe('admitted');
    expect(during).toBe(`${SPRINT}#admitted fix-finding\tadmitted fix-finding\n`);
    expect(receiptsLeft(repo)).toEqual([]);
  }, 60_000);

  it('an admit refused after it wrote its receipt leaves none behind', async () => {
    const { repo } = setup();
    let during = false;
    const lock: PushLock = {
      take: async () => {
        during = existsSync(receiptFile(repo));
        return 'locked';
      },
      release: async () => {},
    };
    const answer = await admitAt(contextOf(repo, lock), { verb: 'admit', sprint: 'cycle', slug: 'fix-finding', pr: 12 }, () => {}, { PLOT_UNATTENDED: '1' });
    expect(answer).toMatchObject({ outcome: 'refused', reason: 'push-locked' });
    expect(during).toBe(true);
    expect(receiptsLeft(repo)).toEqual([]);
  }, 60_000);

  it('a competing Should line pushed during the first push refuses already-member and leaves one line', async () => {
    const { repo, origin } = setup();
    let first = true;
    const lock: PushLock = {
      take: async () => {
        if (first) {
          first = false;
          const other = path.join(path.dirname(repo), 'other');
          git(path.dirname(repo), 'clone', '-q', origin, other);
          writeFileSync(path.join(other, SPRINT), sprintText(['- [ ] [fix-finding] Fix the finding']));
          git(other, 'commit', '-q', '-am', 'competing admission');
          git(other, 'push', '-q', 'origin', 'main');
        }
        return 'held';
      },
      release: async () => {},
    };

    const answer = await admitAt(contextOf(repo, lock), { verb: 'admit', sprint: 'cycle', slug: 'fix-finding', pr: 12 }, () => {}, { PLOT_UNATTENDED: '1' });
    expect(answer).toMatchObject({ outcome: 'refused', reason: 'already-member' });
    const sprint = git(origin, 'show', `main:${SPRINT}`);
    expect(sprint.match(/\[fix-finding\]/g)).toHaveLength(1);
    expect(sprint).toMatch(/### Should Have\n\n- \[ \] \[fix-finding\] Fix the finding\n/);
    expect(receiptsLeft(repo)).toEqual([]);
  }, 60_000);

  it('a lock that stays locked refuses push-locked, pushes nothing, and holds nothing', async () => {
    const { repo, origin } = setup();
    const before = tipOf(origin);
    const held = new Set<string>();
    const lock: PushLock = {
      take: async () => 'locked',
      release: async (holder) => { held.delete(holder); },
    };

    const answer = await admitAt(contextOf(repo, lock), { verb: 'admit', sprint: 'cycle', slug: 'fix-finding', pr: 12 }, () => {}, { PLOT_UNATTENDED: '1' });
    expect(answer).toMatchObject({ outcome: 'refused', reason: 'push-locked' });
    expect(tipOf(origin)).toBe(before);
    expect(held.size).toBe(0);
    expect(git(repo, 'branch', '--list', 'plot/admit-fix-finding').trim()).toBe('');
  }, 60_000);

  it('refuses a missing --pr', async () => {
    const { repo } = setup();
    const r = await admit(repo, ['admit', 'cycle', 'fix-finding'], false);
    expect(r.code).toBe(1);
    expect(r.err).toContain('--pr');
  }, 60_000);
});
