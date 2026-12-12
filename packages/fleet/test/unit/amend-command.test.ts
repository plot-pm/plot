import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { ENDING_FILENAME } from '@plot-pm/domain/entities/ending';
import { editHoldAt } from '@plot-pm/domain/adapters/edit-hold/edit-hold-file';
import { editHoldStem } from '@plot-pm/domain/entities/edit-hold';
import type { AmendPr } from '@plot-pm/domain';
import type { FleetReading } from '@plot-pm/domain';
import { run } from '../../src/server/entry/amend-command.ts';
import { adapterAmendReaders, amendSlice, type AmendReaders } from '../../src/shared/amend-command.ts';
import { removeTree as rmTree } from '../rm-tree.mjs';
import { runLogFile } from '@plot-pm/domain/adapters/run-log/run-log-file';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import { failed } from '@plot-pm/domain';

/** The `person` lines of a repository's run log, read back through the run-log decoder. */
const personLines = async (repo: string): Promise<readonly RunLogLine[]> => {
  const read = await runLogFile({ cwd: repo }).read();
  if (!read.ok) throw new Error('run log unread');
  return read.value.filter((line) => line.step === 'person');
};

// The amend controller: one run on a slice whose PR is open, with a person's
// instruction in a continuation file the worker loop reads as an amendment.

const scriptDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
const monitors = { stop: () => ({ ok: true }) } as never;
const branch = 'feature/in-review';
const STARTED_AT = 'Tue Dec  8 00:00:00 2026';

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

/** A repository, a desk on `branch` with a hand-edited file and a `finished` ending, no manifest. */
const fixture = (config: string[] = []) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-amend-desk-')));
  dirs.push(root);
  const repo = path.join(root, 'repo');
  const desk = path.join(root, 'desk');
  const manifests = path.join(root, 'manifests');
  const holds = path.join(root, 'edit-hold');
  for (const d of [repo, desk, manifests]) fs.mkdirSync(d, { recursive: true });
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  git(repo, 'init', '-q', '-b', 'main');
  git(desk, 'init', '-q', '-b', 'main');
  git(desk, 'config', 'user.email', 't@example.com');
  git(desk, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(desk, '.plot/briefs'), { recursive: true });
  fs.writeFileSync(path.join(desk, '.plot/briefs/in-review.md'), '# Brief\n');
  fs.writeFileSync(path.join(desk, 'tracked.ts'), 'export const a = 1;\n');
  git(desk, 'add', '-A');
  git(desk, 'commit', '-qm', 'trunk');
  git(desk, 'checkout', '-qb', branch);
  fs.writeFileSync(path.join(desk, 'tracked.ts'), 'export const a = 2; // a person edited this\n');
  fs.writeFileSync(
    path.join(desk, ENDING_FILENAME),
    JSON.stringify({ reason: 'finished', actor: 'agent', branch, detail: '', refusedAssignment: '', resumeId: '' }),
  );
  fs.writeFileSync(
    path.join(repo, 'CLAUDE.md'),
    ['## Plot Config', '', '- **Worker command:** true', `- **Agent registry:** ${manifests}`, ...config, ''].join('\n'),
  );
  return { repo, desk, manifests, holds, store: editHoldAt(holds) };
};

type Fixture = ReturnType<typeof fixture>;

const openPr: AmendPr = { kind: 'open', number: 3971, head: 'feedc0de' };

/** The real tree reader, with the host, the fixer and the store replaced. */
const readersFor = (f: Fixture, over: Partial<AmendReaders> = {}): AmendReaders => ({
  ...adapterAmendReaders({ repoRoot: f.repo, scriptsDir: scriptDir }),
  pr: async () => openPr,
  fixer: async () => false,
  store: f.store,
  pidStartedAt: () => STARTED_AT,
  ...over,
});

const amend = (f: Fixture, over: Partial<Parameters<typeof amendSlice>[0]> = {}) =>
  amendSlice({
    opts: { repoRoot: f.repo, scriptsDir: scriptDir },
    pulse: pulseOf(f.desk),
    branch,
    instruction: 'Rename the flag to --dry-run.',
    caller: 'person',
    who: 'jw',
    monitors,
    readers: readersFor(f),
    now: () => new Date('2026-12-08T10:00:00.000Z'),
    ...over,
  });

/** Every path under the desk except `.git`, sorted. */
const listing = (desk: string): string[] =>
  (fs.readdirSync(desk, { recursive: true }) as string[]).filter((p) => p !== '.git' && !p.startsWith(`.git${path.sep}`)).sort();

const amendPath = (f: Fixture) => path.join(f.holds, `${editHoldStem(branch)}.amend.json`);
const personPath = (f: Fixture) => path.join(f.holds, `${editHoldStem(branch)}.json`);

describe('the amend entry', () => {
  it('refuses an unattended caller before it reads anything', async () => {
    const asked: string[] = [];
    const warned: string[] = [];
    const code = await run(
      [branch, 'Do it.'],
      '/nonexistent',
      '/nonexistent',
      {
        caller: 'unattended',
        pulse: () => {
          asked.push('pulse');
          return null;
        },
        stdin: () => {
          asked.push('stdin');
          return '';
        },
        readers: {
          pr: async () => {
            asked.push('pr');
            return openPr;
          },
          fixer: async () => {
            asked.push('fixer');
            return false;
          },
          heldFiles: async () => {
            asked.push('heldFiles');
            return [];
          },
          store: null,
          pidStartedAt: () => {
            asked.push('pidStartedAt');
            return '';
          },
        },
      },
      () => {},
      (s) => warned.push(s),
    );
    expect(code).toBe(1);
    expect(asked).toEqual([]);
    expect(warned.join('')).toContain('plot-amend-command: unattended:');
  });

  it('exits 2 for a missing instruction and an extra argument', async () => {
    const warn = () => {};
    expect(await run([branch], '/nonexistent', '/nonexistent', { caller: 'person' }, () => {}, warn)).toBe(2);
    expect(await run([branch, 'a', 'b'], '/nonexistent', '/nonexistent', { caller: 'person' }, () => {}, warn)).toBe(2);
  });

  it('reads the instruction from stdin for -, starts a run, and says a person hold stays', async () => {
    const f = fixture();
    const out: string[] = [];
    const warned: string[] = [];
    const code = await run(
      [branch, '-'],
      f.repo,
      scriptDir,
      { caller: 'person', pulse: () => pulseOf(f.desk), monitors, readers: readersFor(f), stdin: () => 'Use the stdin text.\n' },
      (s) => out.push(s),
      (s) => warned.push(s),
    );
    expect(warned.join('')).toBe('');
    expect(code).toBe(0);
    expect(out.join('')).toContain(`amended ${branch}: pid `);
    expect(out.join('')).toContain("a person's hold on this branch, if one holds, stays");
    expect(fs.readFileSync(path.join(f.desk, '.plot-worker.continue.md'), 'utf8')).toContain('Use the stdin text.');
  });
});

describe('amendSlice on a desk', () => {
  it('writes a manifest and starts one agent on a desk with an open PR, no manifest and a finished ending', async () => {
    const f = fixture();
    const started = await amend(f);
    expect(started.kind).toBe('started');
    const manifests = fs.readdirSync(f.manifests).filter((n) => n.endsWith('.json'));
    expect(manifests).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(path.join(f.manifests, manifests[0]), 'utf8'))).toMatchObject({ worktree: f.desk, branch });
    expect(fs.existsSync(path.join(f.desk, ENDING_FILENAME))).toBe(false);
  });

  it('writes a continuation file that opens with the amendment marker, lists the hand edits and carries the instruction', async () => {
    const f = fixture();
    const started = await amend(f);
    expect(started.kind).toBe('started');
    const text = fs.readFileSync(path.join(f.desk, '.plot-worker.continue.md'), 'utf8');
    expect(text.startsWith('<!-- plot:amendment -->\n')).toBe(true);
    expect(text).toContain('- `tracked.ts`');
    expect(text).toContain('Rename the flag to --dry-run.');
    expect(text).toContain('Pull request #3971');
    expect(text).not.toContain('stopped to ask a question');
    expect(text).not.toContain('without a question');
  });

  it('records the PR head before the start and the pid and its start time after it', async () => {
    const f = fixture();
    const heads: unknown[] = [];
    const store = {
      ...f.store,
      writeAmend: async (record: Parameters<typeof f.store.writeAmend>[0]) => {
        heads.push(record);
        return f.store.writeAmend(record);
      },
    };
    const started = await amend(f, { readers: readersFor(f, { store }) });
    expect(started.kind).toBe('started');
    if (started.kind !== 'started') return;
    expect(heads[0]).toEqual({ v: 1, branch, pr: 3971, head: 'feedc0de', at: '2026-12-08T10:00:00.000Z', by: 'jw' });
    const record = JSON.parse(fs.readFileSync(amendPath(f), 'utf8'));
    expect(record).toEqual({
      v: 1,
      branch,
      pr: 3971,
      head: 'feedc0de',
      at: '2026-12-08T10:00:00.000Z',
      by: 'jw',
      pid: Number(started.pid),
      pidStartedAt: STARTED_AT,
    });
  });

  it('a started amendment appends exactly one person line, amend: <branch>, that the reader decodes', async () => {
    const f = fixture();
    expect((await amend(f)).kind).toBe('started');
    const lines = await personLines(f.repo);
    expect(lines).toEqual([{ plan: '', branch, pr: '', head: '', step: 'person', outcome: `amend: ${branch}`, at: expect.any(String) }]);
    expect(personOutcome(lines[0]!.outcome)).toEqual({ kind: 'person', act: 'amend', detail: branch });
  });

  it('a started amendment whose record stamp warns still appends one person line', async () => {
    const f = fixture();
    let writes = 0;
    const store = {
      ...f.store,
      writeAmend: async (record: Parameters<typeof f.store.writeAmend>[0]) => {
        writes += 1;
        return writes === 1 ? f.store.writeAmend(record) : failed<void>('disk full');
      },
    };
    const started = await amend(f, { readers: readersFor(f, { store }) });
    expect(started).toMatchObject({ kind: 'started', warning: expect.stringContaining('could not be written') });
    expect((await personLines(f.repo)).map((line) => line.outcome)).toEqual([`amend: ${branch}`]);
  });

  it('a run log that cannot be written leaves the started answer and its pid unchanged', async () => {
    const f = fixture();
    const broken: RunLog = {
      read: async () => { throw new Error('unreadable'); },
      append: async () => { throw new Error('unwritable'); },
    };
    const started = await amend(f, { runLog: broken });
    expect(started.kind).toBe('started');
    if (started.kind !== 'started') return;
    expect(started.warning).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(amendPath(f), 'utf8')).pid).toBe(Number(started.pid));
    expect(await personLines(f.repo)).toEqual([]);
  });

  it("leaves a person's hold record byte-identical", async () => {
    const f = fixture();
    fs.mkdirSync(f.holds, { recursive: true });
    const person = '{"v":1,"branch":"feature/in-review","act":"hold","at":"2026-12-08T09:00:00.000Z","by":"jw"}\n';
    fs.writeFileSync(personPath(f), person);
    const started = await amend(f);
    expect(started.kind).toBe('started');
    expect(fs.readFileSync(personPath(f), 'utf8')).toBe(person);
  });

  it('starts a second amendment after a first whose run died unpushed', async () => {
    const f = fixture();
    await f.store.writeAmend({ v: 1, branch, pr: 3971, head: 'feedc0de', at: '2026-12-08T09:00:00.000Z', by: 'jw', pid: 999_999, pidStartedAt: STARTED_AT });
    const started = await amend(f);
    expect(started.kind).toBe('started');
    expect(JSON.parse(fs.readFileSync(amendPath(f), 'utf8'))).toMatchObject({ at: '2026-12-08T10:00:00.000Z' });
  });

  it('leaves no record and no continuation file where the start is refused run-limit after the record write', async () => {
    const f = fixture(['- **Slice max runs:** 2']);
    fs.writeFileSync(path.join(f.manifests, 'a.json'), JSON.stringify({ worktree: f.desk, branch, sliceRuns: { branch, runs: 5 } }));
    let wrote = false;
    const store = {
      ...f.store,
      writeAmend: async (record: Parameters<typeof f.store.writeAmend>[0]) => {
        wrote = true;
        return f.store.writeAmend(record);
      },
    };
    const out = await amend(f, { readers: readersFor(f, { store }) });
    expect(out).toMatchObject({ kind: 'refused', reason: 'run-limit' });
    expect(wrote).toBe(true);
    expect(fs.existsSync(amendPath(f))).toBe(false);
    expect(fs.existsSync(path.join(f.desk, '.plot-worker.continue.md'))).toBe(false);
  });

  it('leaves no record and no continuation file where the start fails', async () => {
    const f = fixture();
    const failing = path.join(path.dirname(f.repo), 'fail-start.mjs');
    fs.writeFileSync(failing, 'process.stderr.write("no start"); process.exit(3);\n');
    const out = await amendSlice({
      opts: { repoRoot: f.repo, scriptsDir: scriptDir, workerStart: failing },
      pulse: pulseOf(f.desk),
      branch,
      instruction: 'Do it.',
      caller: 'person',
      monitors,
      readers: readersFor(f),
    });
    expect(out.kind).toBe('failed');
    expect(fs.existsSync(amendPath(f))).toBe(false);
    expect(fs.existsSync(path.join(f.desk, '.plot-worker.continue.md'))).toBe(false);
  });

  describe('a refusal changes nothing on the desk', () => {
    const cases: Array<[string, (f: Fixture) => Partial<AmendReaders>, string]> = [
      ['merged', () => ({ pr: async () => ({ kind: 'merged', number: 3971 }) }), 'pr-merged'],
      ['closed', () => ({ pr: async () => ({ kind: 'closed', number: 3971 }) }), 'pr-closed'],
      ['unanswerable', () => ({ pr: async () => ({ kind: 'unanswerable' }) }), 'pr-unanswerable'],
      ['no PR', () => ({ pr: async () => ({ kind: 'none' }) }), 'no-pr'],
      ['a fixer in flight', () => ({ fixer: async () => true }), 'fixer-in-flight'],
    ];
    for (const [name, over, reason] of cases) {
      it(`refuses ${reason} for ${name}`, async () => {
        const f = fixture();
        const before = listing(f.desk);
        const out = await amend(f, { readers: readersFor(f, over(f)) });
        expect(out).toMatchObject({ kind: 'refused', reason });
        expect(listing(f.desk)).toEqual(before);
        expect(fs.existsSync(amendPath(f))).toBe(false);
        expect(fs.readdirSync(f.manifests)).toEqual([]);
      });
    }

    it('refuses blocked-marker for a PLOT-BLOCKED marker', async () => {
      const f = fixture();
      fs.writeFileSync(path.join(f.desk, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which flag?\n');
      const before = listing(f.desk);
      const out = await amend(f);
      expect(out).toMatchObject({ kind: 'refused', reason: 'blocked-marker' });
      expect(await personLines(f.repo)).toEqual([]);
      expect(listing(f.desk)).toEqual(before);
      expect(fs.existsSync(amendPath(f))).toBe(false);
    });

    it('refuses loop-alive for a live loop working a turn', async () => {
      const f = fixture();
      fs.writeFileSync(path.join(f.desk, '.plot-worker.pid'), String(process.pid));
      const before = listing(f.desk);
      const out = await amend(f);
      expect(out).toMatchObject({ kind: 'refused', reason: 'loop-alive' });
      expect(listing(f.desk)).toEqual(before);
      expect(fs.existsSync(amendPath(f))).toBe(false);
    });
  });
});
