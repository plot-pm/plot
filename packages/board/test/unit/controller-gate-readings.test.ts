import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { prHoldPersonFile } from '@plot-pm/domain/adapters';
import type { PortResult } from '@plot-pm/domain';
import type { PrHoldReading } from '@plot-pm/domain/entities/pr-hold-person';
import { EXIT, controllerGateOf, prHoldReadingAt, runGates, type ControllerReadings, type Where } from '../../src/server/entry/gate.ts';
import { workControllerGateOf } from '../../src/server/entry/work-gate.ts';
import { run as approve } from '../../src/server/entry/approve.ts';
import { run as deliver } from '../../src/server/entry/deliver.ts';

/**
 * The two controller gates, public and work, against injected readings: which git readings it takes,
 * what a failed reading answers, and that Bitbucket now requires the pin like
 * every other `plot-host.sh pr-merge` backend.
 */

const GATED = ['bash skills/plot/scripts/plot-', 'deliver.sh s'].join('');

/** Readings that count the git reads and answer `where`, or throw it. */
const readings = (
  where: Where | Error,
  { desk = false, backend = 'github', prHold = async () => ({ ok: true, value: { kind: 'absent' } }) as PortResult<PrHoldReading> }: { desk?: boolean; backend?: string; prHold?: ControllerReadings['prHold'] } = {},
) => {
  const reads = { where: 0, backend: 0 };
  const r: ControllerReadings = {
    desk: () => desk,
    where: async () => {
      reads.where += 1;
      if (where instanceof Error) throw where;
      return where;
    },
    backend: async () => {
      reads.backend += 1;
      return backend;
    },
    prHold,
  };
  return { r, reads };
};

/**
 * Runs the call through `entry`: by default both, as the two hooks run on
 * every call — the public entry's controller gate and the work entry's
 * work-controller gate.
 */
const ask = async (r: ControllerReadings, command: string, entry: 'both' | 'public' | 'work' = 'both') => {
  const warned: string[] = [];
  const gates = [
    ...(entry === 'work' ? [] : [controllerGateOf(r)]),
    ...(entry === 'public' ? [] : [workControllerGateOf(r)]),
  ];
  const code = await runGates(gates, 'all', command, (l) => warned.push(l));
  return { code, warned: warned.join('\n') };
};

const MAIN: Where = { root: { ok: true, value: '/nowhere/repo' }, linked: false };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the controller gate reads no git before its text tests (LOW 9)', () => {
  it('allows an unattended call that names nothing outside a desk, with no git reading', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const { r, reads } = readings(new Error('git is broken'));
    expect(await ask(r, 'ls -la')).toEqual({ code: EXIT.allow, warned: '' });
    expect(reads.where).toBe(0);
  });

  it('allows an unattended call at a desk when the git reading throws', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const { r, reads } = readings(new Error('git is broken'), { desk: true });
    expect((await ask(r, 'ls -la')).code).toBe(EXIT.allow);
    expect(reads.where).toBe(1);
  });

  it('allows a call that names a merge word but runs no gated action when the git reading throws', async () => {
    const { r } = readings(new Error('git is broken'));
    expect((await ask(r, 'git merge origin/main')).code).toBe(EXIT.allow);
  });

  it('refuses a gated action when the git reading throws', async () => {
    const { r } = readings(new Error('git is broken'));
    const answer = await ask(r, GATED);
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('git is broken');
  });

  it('refuses an unpinned merge when the git reading throws', async () => {
    const { r } = readings(new Error('git is broken'));
    expect((await ask(r, 'gh pr merge 12')).code).toBe(EXIT.refuse);
  });
});

describe('the review status has one writer', () => {
  const FORMS = [
    'plot-host.sh commit-status abc123 success plot/review',
    'gh api repos/o/r/statuses/abc123 -f context=plot/review -f state=success',
  ];
  const ALLOWED = ['plot-review.mjs 42', 'plot-host.sh commit-status abc123 success ci/build', 'gh api repos/o/r/statuses/abc123'];
  const wheres: [string, Where | Error][] = [
    ['a desk (linked: true)', { root: { ok: true, value: '/nowhere/repo' }, linked: true }],
    ['the main checkout (linked: false)', MAIN],
    ['a git reading that throws', new Error('git is broken')],
  ];

  describe.each([['unattended', '1'], ['attended', '']])('%s', (_label, unattended) => {
    it.each(FORMS.flatMap((form) => wheres.map(([label, where]) => [form, label, where] as const)))('refuses %s with %s', async (form, _l, where) => {
      vi.stubEnv('PLOT_UNATTENDED', unattended);
      const { r } = readings(where);
      const answer = await ask(r, form);
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toContain('plot-review.mjs');
    });

    it.each(ALLOWED)('allows %s', async (command) => {
      vi.stubEnv('PLOT_UNATTENDED', unattended);
      const { r } = readings({ root: { ok: true, value: '/nowhere/repo' }, linked: true });
      expect((await ask(r, command)).code).toBe(EXIT.allow);
    });
  });

  it('reads no git before it refuses', async () => {
    const { r, reads } = readings(MAIN);
    await ask(r, FORMS[1]!);
    expect(reads.where).toBe(0);
  });

  it('allows a commit message that quotes the write', async () => {
    const { r } = readings({ root: { ok: true, value: '/nowhere/repo' }, linked: true });
    expect((await ask(r, 'git commit -m "gh api repos/o/r/statuses/x -f context=plot/review"')).code).toBe(EXIT.allow);
  });
});

describe('an unpinned plot-host.sh pr-merge on Bitbucket (M6)', () => {
  it('refuses on bitbucket too, naming --match-head', async () => {
    const { r } = readings(MAIN, { backend: 'bitbucket' });
    const answer = await ask(r, 'bash skills/plot/scripts/plot-host.sh pr-merge 12');
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('add --match-head <sha>');
  });

  it('allows a pinned merge on bitbucket', async () => {
    const { r } = readings(MAIN, { backend: 'bitbucket' });
    const answer = await ask(r, 'bash skills/plot/scripts/plot-host.sh pr-merge 12 --match-head abc');
    expect(answer.code).toBe(EXIT.allow);
  });

  it('refuses on github, naming --match-head', async () => {
    const { r } = readings(MAIN);
    const answer = await ask(r, 'bash skills/plot/scripts/plot-host.sh pr-merge 12');
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('add --match-head <sha>');
  });

  it('still refuses gh pr merge on bitbucket, naming --match-head-commit', async () => {
    const { r } = readings(MAIN, { backend: 'bitbucket' });
    const answer = await ask(r, 'gh pr merge 12');
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('add --match-head-commit <sha>');
  });

  it('asks no backend for a pinned merge', async () => {
    const { r, reads } = readings(MAIN);
    expect((await ask(r, 'bash plot-host.sh pr-merge 12 --match-head abc')).code).toBe(EXIT.allow);
    expect(reads.backend).toBe(0);
  });

  it('#2706: a grep naming pr-merge on plot-host.sh is a read, not an unpinned merge', async () => {
    const { r } = readings(MAIN);
    const answer = await ask(r, 'grep -n pr-merge skills/plot/scripts/plot-host.sh');
    expect(answer.code).toBe(EXIT.allow);
  });
});

describe('a desk and no git', () => {
  it('allows a gated action in a linked worktree', async () => {
    const { r } = readings({ root: { ok: true, value: '/nowhere/desk' }, linked: true });
    expect((await ask(r, GATED)).code).toBe(EXIT.allow);
  });

  it('allows a gated action with no git, and says it went UNVERIFIED', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const { r } = readings({ root: { ok: false }, linked: false });
      expect((await ask(r, GATED)).code).toBe(EXIT.allow);
      expect(write.mock.calls.join('')).toContain('UNVERIFIED');
    } finally {
      write.mockRestore();
    }
  });

  it('reaches the worker-own-call arm at a marked desk whose CI-suite check does not refuse', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const root = mkdtempSync(join(tmpdir(), 'plot-desk-'));
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      writeFileSync(join(root, '.plot-worker.pid'), '1\n');
      const { r, reads } = readings({ root: { ok: true, value: root }, linked: true }, { desk: true });
      expect(await ask(r, GATED, 'work')).toEqual({ code: EXIT.allow, warned: '' });
      expect(reads.where).toBe(1);
      expect(write.mock.calls.join('')).not.toContain('UNVERIFIED');
    } finally {
      write.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('release-approve and the HTTP routes refuse with no receipt escape', () => {
  /** A repo root carrying a fresh receipt for `action`, so the ordinary receipt-clearing path would answer `null` if it ran. */
  const withReceipt = (action: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-receipt-'));
    const receiptDir = join(dir, '.plot', 'state', 'action-receipts');
    mkdirSync(receiptDir, { recursive: true });
    writeFileSync(join(receiptDir, action), 'spent\n');
    return dir;
  };

  const CASES = [
    ['release-approve', 'node board/plot-ask.mjs release-approve 1 abc1234'],
    ['release', 'curl -X POST http://localhost:4000/api/release'],
    ['release-approve route', 'curl -X POST http://localhost:4000/api/release-approve'],
    ['restart', 'curl -X POST http://localhost:4000/api/restart'],
    ['loose-delete', 'curl -X POST http://localhost:4000/api/loose-delete'],
    ['needs-design', 'curl -X POST http://localhost:4000/api/needs-design'],
    ['supersede', 'curl -X POST http://localhost:4000/api/supersede'],
    ['story-status', 'curl -X POST http://localhost:4000/api/story-status'],
    ['release-finish', 'curl -X POST http://localhost:4000/api/release-finish'],
    ['release-hold', 'curl -X POST http://localhost:4000/api/release-hold -d \'{"sha":"e150fd7c1"}\''],
    ['release-hold-lift', 'curl -X POST http://localhost:4000/api/release-hold-lift -d \'{"sha":"e150fd7c1"}\''],
    ['pr-hold', 'curl -X POST http://localhost:4000/api/pr-hold -d \'{"pr":3940,"reason":"x"}\''],
    ['pr-hold-lift', 'curl -X POST http://localhost:4000/api/pr-hold-lift -d \'{"pr":3940}\''],
    ['amend', 'curl -X POST http://localhost:4000/api/amend -d \'{"branch":"bug/x","instruction":"fix"}\''],
    ['edit-hold', 'curl -X POST http://localhost:4000/api/edit-hold -d \'{"branch":"bug/x","reason":"x"}\''],
    ['edit-hold-lift', 'curl -X POST http://localhost:4000/api/edit-hold-lift -d \'{"branch":"bug/x"}\''],
    // The same POST written the other ways an agent writes it. Each of these
    // passed the gate while only the bare `-X POST` form was read.
    ['a quoted URL', 'curl -X POST "http://localhost:4000/api/release"'],
    ['a quoted URL and method', "curl -X 'POST' 'http://localhost:4000/api/release-approve'"],
    ['a grouped short option', 'curl -sXPOST http://localhost:4000/api/release'],
    ['a short option group ending at X', 'curl -sX POST http://localhost:4000/api/restart'],
    ['--request=POST', 'curl --request=POST http://localhost:4000/api/release'],
    ['a body-implied POST', 'curl -d \'{"slug":"x","version":"1.2.3"}\' http://localhost:4000/api/release'],
    ['--data-raw', 'curl --data-raw slug=x http://localhost:4000/api/release-approve'],
    ['--json', 'curl --json \'{"slug":"x"}\' http://localhost:4000/api/release'],
    ['a form upload', 'curl -F slug=x http://localhost:4000/api/restart'],
    ['wget --post-data', 'wget --post-data=slug=x http://localhost:4000/api/release'],
    ['wget --method=POST', 'wget --method=POST http://localhost:4000/api/restart'],
    ['wget --method POST', 'wget --method POST http://localhost:4000/api/release-approve'],
    ['httpie with a method', 'http POST :4000/api/release'],
    ['the https binary', 'https POST localhost:4000/api/release-approve'],
    ['httpie body items', 'http :4000/api/release slug=x version=1.2.3'],
  ] as const;

  it.each(CASES)('refuses %s from the main checkout with a fresh receipt present, naming the board button', async (_label, command) => {
    const dir = withReceipt('release-approve');
    try {
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, command);
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toMatch(/board/i);
      expect(answer.warned).toContain('No receipt bypasses');
      if (/\/api\/release(?!-)/.test(command)) {
        // The release route's one shell route is the bundle behind a receipt; naming it closes the loop with the bundle's own refusal.
        expect(answer.warned).toContain('--unowned-action release <slug>');
        expect(answer.warned).toContain('plot-deliver.mjs --release <version> <slug>');
      } else {
        expect(answer.warned).not.toContain('plot-state-receipt.sh');
        expect(answer.warned).not.toContain('unowned-action');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(CASES)('refuses %s from a linked worktree (a desk)', async (_label, command) => {
    const dir = withReceipt('release-approve');
    try {
      const { r } = readings({ root: { ok: true, value: dir }, linked: true });
      const answer = await ask(r, command);
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toMatch(/board/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(CASES)('refuses %s even when the git reading throws', async (_label, command) => {
    const { r } = readings(new Error('git is broken'));
    const answer = await ask(r, command);
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toMatch(/board/i);
  });

  it('still allows the master agent route for release under the existing receipt', async () => {
    const dir = withReceipt('release');
    try {
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, 'node board/plot-deliver.mjs --release my-plan 1.2.3');
      expect(answer.code).toBe(EXIT.allow);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('still allows the master agent route for restart under the existing receipt', async () => {
    const dir = withReceipt('restart');
    try {
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, 'node board/plot-restart-command.mjs feature/some-branch');
      expect(answer.code).toBe(EXIT.allow);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names the release-finish command, not the release receipt route, on a release-finish POST', async () => {
    const dir = withReceipt('release');
    try {
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, 'curl -X POST http://localhost:4000/api/release-finish -d \'{"version":"2.36.0"}\'');
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toContain('plot-ask.mjs release-finish <version>');
      expect(answer.warned).not.toContain('--unowned-action release');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['a grep for release-finish', 'grep release-finish docs'],
    ['a heredoc body naming the route', "cat <<'EOF'\nPOST /api/release-finish books a merged release\nEOF"],
    ['the release-finish command', 'node board/plot-ask.mjs release-finish 2.36.0'],
  ])('allows %s', async (_label, command) => {
    const { r } = readings(MAIN);
    expect((await ask(r, command)).code).toBe(EXIT.allow);
  });

  it.each([
    ['a grep for the subcommand', 'grep release-approve docs/plans/2026-11-03-who-may-approve-a-release-and.md'],
    ['a cat of a file naming it', 'cat notes/release-approve.md'],
    ['a comment naming plot-ask.mjs release-approve', '# plot-ask.mjs release-approve runs the merge'],
  ])('still allows %s as a read', async (_label, command) => {
    const { r } = readings(MAIN);
    expect((await ask(r, command)).code).toBe(EXIT.allow);
  });

  it.each([
    ['GET on the release route', 'curl http://localhost:4000/api/release'],
    ['explicit GET on restart', 'curl -X GET http://localhost:4000/api/restart'],
    ['explicit GET on loose-delete', 'curl -X GET http://localhost:4000/api/loose-delete'],
    ['POST to a different route', 'curl -X POST http://localhost:4000/api/dispatch'],
    // A quoted GET, and the per-plan poll `skills/plot-release/SKILL.md:487`
    // tells the agent to run while a release finishes.
    ['a quoted GET', 'curl "http://localhost:4000/api/release"'],
    ['the release poll', 'curl -s http://localhost:4000/api/release/my-slug'],
    ['a quoted release poll', 'curl "http://localhost:4000/api/release/my-slug"'],
    ['httpie polling the release', 'http GET :4000/api/release/my-slug'],
    // An explicit method wins over one a body flag implies, as it does in curl.
    ['a body flag an explicit GET overrides', 'curl -d slug=x -X GET http://localhost:4000/api/release'],
    ['wget with an explicit GET', 'wget --method=GET http://localhost:4000/api/release'],
    // httpie items that send no body: a header and a query parameter.
    ['httpie sending only a header', 'http :4000/api/release X-Token:abc'],
    ['httpie sending only a query parameter', 'http :4000/api/release q==1'],
    ['a route the name only prefixes', 'curl -X POST http://localhost:4000/api/release2'],
  ])("keeps today's allow answer for %s", async (_label, command) => {
    const { r } = readings(MAIN);
    expect((await ask(r, command)).code).toBe(EXIT.allow);
  });
});

describe('--who takes a name (H2, #1449)', () => {
  it.each([
    ['approve', approve, 'plot-approve'],
    ['deliver', deliver, 'plot-deliver'],
  ])('%s refuses a --who value that starts with -', async (_name, entry, prefix) => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-who-'));
    try {
      const warned: string[] = [];
      const code = await entry(['--who', '--dry-run', 'slug'], dir, dir, () => undefined, (s) => warned.push(s));
      expect(code).toBe(1);
      expect(warned.join('')).toBe(`${prefix}: --who takes a name, not the flag '--dry-run'\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a merge of a held PR refuses from any checkout', () => {
  const SHA = 'deadbeefcafe';
  const RECORD = { v: 1, pr: 3940, act: 'hold', at: '2026-12-06T10:00:00Z', by: 'jwloka', reason: 'client review' } as const;
  const HELD: PrHoldReading = { kind: 'record', record: RECORD };
  /** A hold reader that answers `HELD` for 3940 and no file for every other PR, and counts its reads. */
  const holding = (reading: PrHoldReading = HELD) => {
    const asked: number[] = [];
    const prHold: ControllerReadings['prHold'] = async (_cwd, pr) => {
      asked.push(pr);
      return { ok: true, value: pr === 3940 ? reading : { kind: 'absent' } };
    };
    return { prHold, asked };
  };
  const LINKED: Where = { root: { ok: true, value: '/nowhere/desk' }, linked: true };

  it.each([`gh pr merge 3940 --match-head-commit ${SHA}`, `bash skills/plot/scripts/plot-host.sh pr-merge 3940 --match-head ${SHA}`])(
    'refuses %s with person-hold, naming by, since, the reason and the lift',
    async (command) => {
      const { r } = readings(MAIN, { prHold: holding().prHold });
      const answer = await ask(r, command);
      expect(answer.code).toBe(EXIT.refuse);
      for (const fact of ['person-hold', '#3940', 'jwloka', '2026-12-06T10:00:00Z', 'client review', 'pr-hold-lift 3940']) expect(answer.warned).toContain(fact);
    },
  );

  it('passes the same pinned merge for an unheld PR', async () => {
    const { r } = readings(MAIN);
    expect((await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`)).code).toBe(EXIT.allow);
  });

  it('refuses in a linked worktree, before the worker-own-call return', async () => {
    const { r } = readings(LINKED, { prHold: holding().prHold });
    expect((await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`)).code).toBe(EXIT.refuse);
  });

  it('refuses when git cannot be read, and reads no git first', async () => {
    const { r, reads } = readings(new Error('git is broken'), { prHold: holding().prHold });
    expect((await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`, 'public')).code).toBe(EXIT.refuse);
    expect(reads.where).toBe(0);
  });

  it('passes a merge of PR 12 while 3940 is held', async () => {
    const { r } = readings(MAIN, { prHold: holding().prHold });
    expect((await ask(r, `gh pr merge 12 --match-head-commit ${SHA}`)).code).toBe(EXIT.allow);
  });

  it('refuses a chain whose first merge is held and whose second is not', async () => {
    const { prHold, asked } = holding();
    const { r } = readings(LINKED, { prHold });
    const answer = await ask(r, `gh pr merge 3940 --match-head-commit ${SHA} && gh pr merge 12 --match-head-commit ${SHA}`);
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('#3940');
    expect(asked).toEqual([3940, 12]);
  });

  it('refuses a chain whose last merge is held', async () => {
    const { r } = readings(MAIN, { prHold: holding().prHold });
    expect((await ask(r, `gh pr merge 12 --match-head-commit ${SHA} && gh pr merge 3940 --match-head-commit ${SHA}`)).code).toBe(EXIT.refuse);
  });

  it('refuses an unreadable hold file as pr-hold-unreadable', async () => {
    const { r } = readings(LINKED, { prHold: holding({ kind: 'unreadable' }).prHold });
    const answer = await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`);
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('pr-hold-unreadable');
  });

  it('passes a lifted record', async () => {
    const lifted: PrHoldReading = { kind: 'record', record: { ...RECORD, act: 'lift', reason: '' } };
    const { r } = readings(MAIN, { prHold: holding(lifted).prHold });
    expect((await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`)).code).toBe(EXIT.allow);
  });

  it('refuses where the hold read fails, and says the hold could not be read', async () => {
    const { r } = readings(LINKED, { prHold: async () => ({ ok: false, why: 'failed' }) });
    const answer = await ask(r, `gh pr merge 3940 --match-head-commit ${SHA}`);
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('could not be read');
  });

  it.each(['gh pr view 3940', 'git commit -m "gh pr merge 3940"'])('passes %s and reads no hold', async (command) => {
    const { prHold, asked } = holding();
    const { r } = readings(MAIN, { prHold });
    expect((await ask(r, command)).code).toBe(EXIT.allow);
    expect(asked).toEqual([]);
  });

  it('reads no hold for a merge that names no number', async () => {
    const { prHold, asked } = holding();
    const { r } = readings(MAIN, { prHold });
    expect((await ask(r, 'gh pr merge some-branch --match-head-commit abc')).code).toBe(EXIT.allow);
    expect(asked).toEqual([]);
  });
});

describe('prHoldReadingAt reads the record from the common git dir', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('finds a hold recorded in the main checkout from inside a linked worktree', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'plot-gate-hold-')));
    made.push(root);
    const main = join(root, 'main');
    mkdirSync(main);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: main, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
    git('worktree', 'add', '-q', join(root, 'desk'), '-b', 'desk');
    expect((await prHoldPersonFile(main).write({ v: 1, pr: 3940, act: 'hold', at: '2026-12-06T10:00:00Z', by: 'jwloka', reason: 'r' })).ok).toBe(true);

    const fromDesk = await prHoldReadingAt(join(root, 'desk'), 3940);
    expect(fromDesk.ok && fromDesk.value.kind).toBe('record');
    const other = await prHoldReadingAt(join(root, 'desk'), 12);
    expect(other.ok && other.value.kind).toBe('absent');
  });
});

describe('#2773: a quoted substitution and an unreadable glob word', () => {
  const QUOTED = 'grep x "$(plot-dispatch.sh s)"';
  const UNREADABLE = ['grep x "a[$(plot-dispatch.sh s)"', "'a[$(plot-dispatch.sh'"] as const;

  it('refuses the quoted substitution as dispatch, naming the bundle', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-state-'));
    try {
      mkdirSync(join(dir, '.plot', 'state'), { recursive: true });
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, QUOTED);
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toContain('plot-dispatch-command.mjs');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(UNREADABLE)('refuses %s as unreadable-word naming the word, not as could-not-answer', async (command) => {
    const { r, reads } = readings(MAIN);
    const answer = await ask(r, command, 'public');
    expect(answer.code).toBe(EXIT.refuse);
    expect(answer.warned).toContain('unreadable-word');
    expect(answer.warned).toContain('a[$(plot-dispatch.sh');
    expect(answer.warned).not.toContain('could not answer');
    expect(reads.where).toBe(0);
  });

  it.each(UNREADABLE)('regression: %s is refused in a desk, with git broken and unattended, as before the change', async (command) => {
    for (const where of [MAIN, { ...MAIN, linked: true }, new Error('git is broken')] as const) {
      expect((await ask(readings(where).r, command)).code).toBe(EXIT.refuse);
    }
    vi.stubEnv('PLOT_UNATTENDED', '1');
    expect((await ask(readings({ ...MAIN, linked: true }, { desk: true }).r, command)).code).toBe(EXIT.refuse);
  });

  it('a dispatch receipt does not clear an unreadable word', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-receipt-'));
    try {
      const receiptDir = join(dir, '.plot', 'state', 'action-receipts');
      mkdirSync(receiptDir, { recursive: true });
      writeFileSync(join(receiptDir, 'dispatch'), 'spent\n');
      const { r } = readings({ root: { ok: true, value: dir }, linked: false });
      const answer = await ask(r, UNREADABLE[0]);
      expect(answer.code).toBe(EXIT.refuse);
      expect(answer.warned).toContain('No receipt bypasses');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('each controller refusal comes from exactly one entry', () => {
  const SHA = 'deadbeefcafe';
  const HELD: PrHoldReading = { kind: 'record', record: { v: 1, pr: 3940, act: 'hold', at: '2026-12-06T10:00:00Z', by: 'jwloka', reason: 'client review' } };
  let dir = '';
  const inMain = (prHold?: ControllerReadings['prHold']) => readings({ root: { ok: true, value: dir }, linked: false }, prHold ? { prHold } : {}).r;

  const withState = async (body: () => Promise<void>) => {
    dir = mkdtempSync(join(tmpdir(), 'plot-entries-'));
    try {
      mkdirSync(join(dir, '.plot', 'state'), { recursive: true });
      await body();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('refuses a public action with no receipt from the public entry alone', async () => {
    await withState(async () => {
      expect((await ask(inMain(), 'bash skills/plot/scripts/plot-approve.sh a-slug', 'public')).code).toBe(EXIT.refuse);
      expect(await ask(inMain(), 'bash skills/plot/scripts/plot-approve.sh a-slug', 'work')).toEqual({ code: EXIT.allow, warned: '' });
    });
  });

  it('refuses a work action with no receipt from the work entry alone', async () => {
    await withState(async () => {
      expect((await ask(inMain(), 'bash skills/plot/scripts/plot-dispatch.sh a-slug', 'work')).code).toBe(EXIT.refuse);
      expect(await ask(inMain(), 'bash skills/plot/scripts/plot-dispatch.sh a-slug', 'public')).toEqual({ code: EXIT.allow, warned: '' });
    });
  });

  it('refuses a merge of a held PR from the public entry alone', async () => {
    const prHold: ControllerReadings['prHold'] = async (_cwd, pr) => ({ ok: true, value: pr === 3940 ? HELD : { kind: 'absent' } });
    await withState(async () => {
      const command = `gh pr merge 3940 --match-head-commit ${SHA}`;
      expect((await ask(inMain(prHold), command, 'public')).warned).toContain('person-hold');
      expect(await ask(inMain(prHold), command, 'work')).toEqual({ code: EXIT.allow, warned: '' });
    });
  });

  it('refuses an unpinned merge from the work entry alone', async () => {
    await withState(async () => {
      expect((await ask(inMain(), 'gh pr merge 12', 'work')).warned).toContain('--match-head-commit');
      expect(await ask(inMain(), 'gh pr merge 12', 'public')).toEqual({ code: EXIT.allow, warned: '' });
    });
  });

  it('keeps the public entry free of the work entry, so it answers with the work bundle absent', () => {
    const source = readFileSync(new URL('../../src/server/entry/gate.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from '\.\/work-gate(\.ts)?'/);
  });
});
