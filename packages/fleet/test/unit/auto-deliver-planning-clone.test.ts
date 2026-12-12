// An automatic delivery of a plan that lives in a planning clone.
//
// The delivery runs in the clone and leaves its receipt there; the reap and the
// ref release run in this repository and read the plan from the clone's
// `origin/<default>`. With no `Plan source`, every root stays this repository.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeTree as rmTree } from '../rm-tree.mjs';
import { FleetReadingSchema, type FleetReading } from '@plot-pm/domain/entities/fleet';
import { planStoreFixture, planRecord, refsGit, scriptsShell } from '@plot-pm/domain/adapters';
import { retryDelayMs } from '@plot-pm/domain';
import type { Host, Refs } from '@plot-pm/domain';
import type { Scripts, StartOptions } from '@plot-pm/domain/ports/scripts';
import type { PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { runAutoDeliverPass } from '../../src/shared/auto-deliver.ts';
import { actionReceiptPath } from '../../src/shared/action-receipt.ts';
import { deliverLogPath } from '../../src/shared/action-log.ts';
import { inFlightPath } from '../../src/shared/in-flight-store.ts';
import { planningCloneFor, pulsePlanStore } from '../../src/server/entry/registryd-main.ts';

const made: string[] = [];
afterEach(() => {
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

const FILE = '2026-08-27-ship-it.md';
const PLAN_TEXT = '# Ship it\n\n## Status\n\n- **State:** Approved\n';

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

/** A repository nested one level down, a planning clone root, and a stub scripts dir. */
const roots = () => {
  const parent = tmp('plot-pcdel-repo-');
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(repoRoot);
  const cloneRoot = tmp('plot-pcdel-clone-');
  const scriptsDir = tmp('plot-pcdel-scripts-');
  // `readConfig` answers every key with its fallback, so no `Deliver command`.
  fs.writeFileSync(path.join(scriptsDir, 'plot-config.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' "\${3:-}"\n`, { mode: 0o755 });
  return { repoRoot, cloneRoot, scriptsDir };
};

interface Start {
  script: string;
  args: readonly string[];
  cwd: string | undefined;
  env: Readonly<Record<string, string>> | undefined;
}

/** Scripts that record each start and exit `deliverExit` for the delivery, 0 for the rest. */
const recordingScripts = (deliverExit = 0) => {
  const starts: Start[] = [];
  const scripts = {
    start: (script: string, args: readonly string[], options: StartOptions = {}) => {
      starts.push({ script, args, cwd: options.cwd, env: options.env });
      setTimeout(() => options.onExit?.(script === 'plot-deliver.sh' ? deliverExit : 0, null), 0);
      return { pid: 4_194_000, started: true };
    },
  } as unknown as Scripts;
  return { scripts, starts };
};

/** A host whose restriction reads are counted, and refs that list a work file. */
const ports = () => {
  const asked = { restrictions: 0 };
  const host = {
    prMergeCommit: async () => ({ ok: true, value: 'abc1234' }),
    branchRestrictions: async () => {
      asked.restrictions += 1;
      return { ok: true, value: [] };
    },
  } as unknown as Host;
  const refs = { commitFiles: async () => ({ ok: true, value: ['src/a.ts'] }) } as unknown as Refs;
  return { host, refs, asked };
};

/** A planning-clone reader that answers a source at `cloneRoot`; `text: null` makes the plan read fail. */
const sourceReader = (cloneRoot: string, text: string | null) => {
  const shown: Array<[string, string]> = [];
  const refs = {
    showFile: async (ref: string, file: string) => {
      shown.push([ref, file]);
      return text === null ? { ok: false, why: 'absent' } : { ok: true, value: text };
    },
  };
  const reader = {
    read: async () => ({
      kind: 'source',
      root: cloneRoot,
      repo: 'acme/plans',
      mainBranch: 'trunk',
      planDir: 'docs/plans',
      refs,
    }),
  } as unknown as Pick<PlanningCloneReader, 'read'>;
  return { reader, shown };
};

const pulse = (state: 'merged' | 'open' = 'merged'): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc1234',
    plans: [
      {
        file: FILE,
        phase: 'approved',
        slices: [
          {
            name: 'W',
            verdict: state === 'merged' ? 'complete' : 'eligible',
            branches: [{ branch: 'feature/a', state, deferred: false, claimed: '', ref_held: false }],
          },
        ],
      },
    ],
    summary: { plans: 1, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
  });

const until = async (done: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
};

const captured = async <T>(run: () => Promise<T>): Promise<{ value: T; logs: string[] }> => {
  const logs: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => void logs.push(args.join(' '));
  try {
    return { value: await run(), logs };
  } finally {
    console.log = log;
  }
};

const pass = async (
  reader: Pick<PlanningCloneReader, 'read'> | undefined,
  deliverExit = 0,
  reading: FleetReading = pulse(),
) => {
  const { repoRoot, cloneRoot, scriptsDir } = roots();
  const rec = recordingScripts(deliverExit);
  const p = ports();
  const opts = {
    repoRoot,
    scriptsDir,
    scripts: rec.scripts,
    hostAdapter: p.host,
    refs: p.refs,
    planStore: planStoreFixture({ plans: [planRecord({ file: FILE, phase: 'approved' })] }),
    ...(reader === undefined ? {} : { planningClone: reader }),
  };
  // The exit and the chain log after the pass returns, so the capture waits for them.
  const { logs } = await captured(async () => {
    await runAutoDeliverPass(opts, reading);
    await new Promise((r) => setTimeout(r, 300));
  });
  return { repoRoot, cloneRoot, rec, asked: p.asked, logs };
};

describe('runAutoDeliverPass — a plan in a planning clone', () => {
  it('delivers in the clone, leaves the receipt there, and reaps here from the clone’s plan text', async () => {
    const { repoRoot, cloneRoot, scriptsDir } = roots();
    const source = sourceReader(cloneRoot, PLAN_TEXT);
    const rec = recordingScripts();
    const p = ports();
    await runAutoDeliverPass(
      {
        repoRoot,
        scriptsDir,
        scripts: rec.scripts,
        hostAdapter: p.host,
        refs: p.refs,
        planStore: planStoreFixture({ plans: [planRecord({ file: FILE, phase: 'approved' })] }),
        planningClone: source.reader,
      },
      pulse(),
    );
    await until(() => rec.starts.length === 3);

    expect(rec.starts.map((s) => s.script)).toEqual(['plot-deliver.sh', 'plot-reap.sh', 'plot-release-refs.sh']);
    const [deliver, reap, release] = rec.starts;
    expect(deliver.cwd).toBe(cloneRoot);
    expect(deliver.args).toEqual(['ship-it']);
    expect(fs.existsSync(actionReceiptPath(cloneRoot, 'deliver'))).toBe(true);
    expect(fs.existsSync(actionReceiptPath(repoRoot, 'deliver'))).toBe(false);

    // The chain runs in this repository and reads the clone's plan text.
    expect(reap.cwd).toBeUndefined();
    expect(release.cwd).toBeUndefined();
    expect(reap.args).toEqual(['--yes', '--plan-slug', 'ship-it']);
    expect(release.args).toEqual(['--yes', 'ship-it']);
    expect(source.shown).toEqual([['origin/trunk', `docs/plans/${FILE}`]]);
    const copy = reap.env?.PLOT_PLAN_FILE ?? '';
    expect(copy).toBe(path.join(path.dirname(deliverLogPath(repoRoot, 'ship-it')), 'plot-deliver-ship-it.plan.md'));
    expect(fs.readFileSync(copy, 'utf8')).toBe(PLAN_TEXT);
    expect(release.env?.PLOT_PLAN_FILE).toBe(copy);

    // This repository's host answers for this repository's branch, not the clone's.
    expect(p.asked.restrictions).toBe(0);
  });

  it('names the clone’s repository when the delivery fails, and reaps nothing', async () => {
    const { cloneRoot } = roots();
    const { rec, logs } = await pass(sourceReader(cloneRoot, PLAN_TEXT).reader, 1);
    await until(() => logs.some((l) => l.includes('exited')));
    expect(logs.some((l) => l.includes('ship-it exited 1 in acme/plans'))).toBe(true);
    expect(rec.starts.map((s) => s.script)).toEqual(['plot-deliver.sh']);
  });

  it('starts no reap when the clone’s plan text cannot be read, and says so', async () => {
    const { cloneRoot } = roots();
    const { repoRoot, rec, logs } = await pass(sourceReader(cloneRoot, null).reader);
    await until(() => logs.some((l) => l.includes('not reaping ship-it')));
    expect(rec.starts.map((s) => s.script)).toEqual(['plot-deliver.sh']);
    const line = logs.find((l) => l.includes('not reaping ship-it')) ?? '';
    expect(line).toContain(`cannot read docs/plans/${FILE} at origin/trunk in acme/plans (absent)`);
    expect(fs.readFileSync(deliverLogPath(repoRoot, 'ship-it'), 'utf8')).toContain(line);
  });

  it('delivers nothing while a slice in a third repository is still open', async () => {
    const { cloneRoot } = roots();
    const { rec } = await pass(sourceReader(cloneRoot, PLAN_TEXT).reader, 0, pulse('open'));
    await new Promise((r) => setTimeout(r, 50));
    expect(rec.starts).toEqual([]);
  });

  it('starts nothing for a clone that does not read, and prints the reader’s sentence', async () => {
    const unknown = {
      read: async () => ({ kind: 'unknown', reason: 'not-fetched', sentence: 'Plan source acme/plans has not been fetched' }),
    } as unknown as Pick<PlanningCloneReader, 'read'>;
    const { repoRoot, rec, logs } = await pass(unknown);
    await new Promise((r) => setTimeout(r, 50));
    expect(rec.starts).toEqual([]);
    expect(logs).toContain('auto-deliver: Plan source acme/plans has not been fetched; starting nothing this pass');
    expect(fs.existsSync(actionReceiptPath(repoRoot, 'deliver'))).toBe(false);
  });

  it('starts nothing for a reader that throws', async () => {
    const throwing = { read: async () => { throw new Error('boom'); } } as unknown as Pick<PlanningCloneReader, 'read'>;
    const { rec, logs } = await pass(throwing);
    await new Promise((r) => setTimeout(r, 50));
    expect(rec.starts).toEqual([]);
    expect(logs.some((l) => l.includes('the Plan source could not be read: boom'))).toBe(true);
  });
});

describe('runAutoDeliverPass — no Plan source declared', () => {
  const own = async (reader: Pick<PlanningCloneReader, 'read'> | undefined) => {
    const { repoRoot, rec, asked } = await pass(reader);
    await until(() => rec.starts.length === 3);
    return { repoRoot, rec, asked };
  };

  for (const [name, reader] of [
    ['with no reader', undefined],
    ['with a reader that answers own', { read: async () => ({ kind: 'own' }) } as unknown as Pick<PlanningCloneReader, 'read'>],
  ] as const) {
    it(`runs every step in this repository ${name}, as before the key existed`, async () => {
      const { repoRoot, rec, asked } = await own(reader);
      expect(rec.starts).toEqual([
        { script: 'plot-deliver.sh', args: ['ship-it'], cwd: repoRoot, env: undefined },
        { script: 'plot-reap.sh', args: ['--yes', '--plan-slug', 'ship-it'], cwd: undefined, env: {} },
        { script: 'plot-release-refs.sh', args: ['--yes', 'ship-it'], cwd: undefined, env: {} },
      ]);
      expect(fs.existsSync(actionReceiptPath(repoRoot, 'deliver'))).toBe(true);
      expect(asked.restrictions).toBe(1);
    });
  }
});

// THE REAL DELIVERY. `plot-deliver.sh` runs for real in a planning clone whose
// origin is a local bare repository. The clone's origin URL names
// `acme/plans`, so the reader reads a source, and an ssh wrapper maps that URL
// to the bare repository, so fetch and push stay real. Only `gh` is stubbed:
// it answers every PR as merged. The reap and the ref release are recorded and
// not run, because they would act on this machine's worktrees.
describe('runAutoDeliverPass — a real delivery in a planning clone', () => {
  const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
  const SLUG = 'ship-it';
  const PLAN_FILE = `2026-12-01-${SLUG}.md`;
  const PLAN = `docs/plans/${PLAN_FILE}`;
  const planText = (extra = ''): string =>
    `# Ship it\n\n## Status\n\n- **State:** Approved\n- **Type:** feature\n` +
    `- **Approved:** 2026-12-01, Jan Wloka, plan-PR #1 merged\n${extra}\n` +
    '## Branches\n\n- `feature/x` — the implementation → acme/code#12\n';

  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  const identity = (repo: string): void => {
    git(repo, 'config', 'user.email', 't@example.invalid');
    git(repo, 'config', 'user.name', 'Plot Test');
    git(repo, 'config', 'commit.gpgsign', 'false');
  };
  const config = (lines: string[]): string => ['# Fixture', '', '## Plot Config', '', ...lines, ''].join('\n');

  const saved: Record<string, string | undefined> = {};
  const ENV_KEYS = ['PATH', 'HOME', 'PLOT_PR_INDEX_HOME', 'PLOT_BUDGET_HOME', 'PLOT_REPO_ROOT', 'PLOT_GIT_COMMON_DIR', 'PLOT_UNATTENDED'];
  beforeEach(() => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
  });
  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  /**
   * The bare plans origin, the planning clone, and a code repository that
   * declares the clone as its `Plan source`.
   */
  const estate = (opts: { cloneConfig?: string[]; extra?: string; codeDuplicate?: boolean } = {}) => {
    const t = fs.realpathSync(tmp('plot-pcdel-estate-'));
    const bare = path.join(t, 'plans.git');
    git(t, 'init', '-q', '--bare', '-b', 'main', bare);
    const wrap = path.join(t, 'ssh-wrap');
    fs.writeFileSync(
      wrap,
      '#!/bin/sh\nshift\n' +
        `cmd=$(printf '%s' "$*" | sed "s#'/acme/plans.git'#'${bare}'#")\n` +
        'exec sh -c "$cmd"\n',
      { mode: 0o755 },
    );
    const clone = path.join(t, 'clone');
    git(t, 'clone', '-q', bare, clone);
    identity(clone);
    git(clone, 'remote', 'set-url', 'origin', 'ssh://plans.invalid/acme/plans.git');
    git(clone, 'config', 'ssh.variant', 'simple');
    git(clone, 'config', 'core.sshCommand', wrap);
    fs.writeFileSync(
      path.join(clone, 'CLAUDE.md'),
      config([
        '- **Plan directory:** docs/plans/',
        '- **Active index:** docs/plans/active/',
        '- **Delivered index:** docs/plans/delivered/',
        '- **Git host:** github',
        ...(opts.cloneConfig ?? []),
      ]),
    );
    fs.writeFileSync(path.join(clone, '.gitignore'), '.plot/state/\n');
    fs.mkdirSync(path.join(clone, 'docs/plans/active'), { recursive: true });
    fs.writeFileSync(path.join(clone, PLAN), planText(opts.extra));
    fs.symlinkSync(`../${PLAN_FILE}`, path.join(clone, `docs/plans/active/${SLUG}.md`));
    git(clone, 'add', '-A');
    git(clone, 'commit', '-qm', 'plan');
    git(clone, 'push', '-q', 'origin', 'main');
    git(clone, 'remote', 'set-head', 'origin', 'main');

    // The code repository: its own origin names `acme/code`, and it holds no
    // unfinished plan at origin/main.
    const codeBare = path.join(t, 'code.git');
    git(t, 'init', '-q', '--bare', '-b', 'main', codeBare);
    const code = path.join(t, 'work', 'code');
    fs.mkdirSync(path.dirname(code));
    git(t, 'clone', '-q', codeBare, code);
    identity(code);
    fs.writeFileSync(path.join(code, 'CLAUDE.md'), config([`- **Plan source:** ${clone}`, '- **Plan directory:** docs/plans/']));
    fs.writeFileSync(path.join(code, '.gitignore'), '.plot/state/\n');
    git(code, 'add', '-A');
    git(code, 'commit', '-qm', 'code');
    git(code, 'push', '-q', 'origin', 'main');
    git(code, 'remote', 'set-head', 'origin', 'main');
    git(code, 'remote', 'set-url', 'origin', 'https://code.invalid/acme/code.git');
    if (opts.codeDuplicate === true) {
      // A plan of the same name in the code repository, committed and not pushed.
      fs.mkdirSync(path.join(code, 'docs/plans'), { recursive: true });
      fs.writeFileSync(path.join(code, PLAN), planText());
      git(code, 'add', '-A');
      git(code, 'commit', '-qm', 'a duplicate plan');
    }

    const bin = path.join(t, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, 'gh'),
      '#!/usr/bin/env bash\n' +
        'if [[ "$*" == *"--version"* ]]; then echo "gh version 2.0.0"; exit 0; fi\n' +
        'if [[ "$*" == *"pr view"* ]]; then printf \'{"number":12,"state":"MERGED","isDraft":false,"url":"https://github.test/pr/12","mergeCommit":{"oid":"abc1234"},"mergedAt":"2026-12-01T00:00:00Z"}\'; exit 0; fi\n' +
        'if [[ "$*" == *"pr list"* ]]; then printf \'[]\'; exit 0; fi\n' +
        "printf '{}'\n",
      { mode: 0o755 },
    );
    for (const dir of ['home', 'pr-index', 'budget']) fs.mkdirSync(path.join(t, dir));
    process.env.PATH = `${bin}:${saved.PATH ?? ''}`;
    process.env.HOME = path.join(t, 'home');
    process.env.PLOT_PR_INDEX_HOME = path.join(t, 'pr-index');
    process.env.PLOT_BUDGET_HOME = path.join(t, 'budget');
    delete process.env.PLOT_REPO_ROOT;
    delete process.env.PLOT_GIT_COMMON_DIR;
    delete process.env.PLOT_UNATTENDED;
    return { t, bare, clone, code };
  };

  /** Starts `plot-deliver.sh` for real; records the reap and the ref release and exits them 0. */
  const chainRecorder = (code: string) => {
    const real = scriptsShell({ repoRoot: code, scriptDir: SCRIPTS });
    const chain: Start[] = [];
    let exits = 0;
    const scripts: Scripts = {
      ...real,
      start: (script, args, options = {}) => {
        if (script === 'plot-deliver.sh') {
          return real.start(script, args, {
            ...options,
            onExit: (c, s) => {
              exits += 1;
              options.onExit?.(c, s);
            },
          });
        }
        chain.push({ script, args, cwd: options.cwd, env: options.env });
        setTimeout(() => options.onExit?.(0, null), 0);
        return { pid: 4_194_001, started: true };
      },
    };
    return { scripts, chain, exits: () => exits };
  };

  const runPass = async (
    e: { code: string },
    recorder: ReturnType<typeof chainRecorder>,
    reader: PlanningCloneReader,
    now = Date.now(),
  ) => {
    const ctx = { repoRoot: e.code, scriptDir: SCRIPTS };
    const p = ports();
    return captured(async () => {
      await runAutoDeliverPass(
        {
          repoRoot: e.code,
          scriptsDir: SCRIPTS,
          scripts: recorder.scripts,
          hostAdapter: p.host,
          refs: p.refs,
          planStore: pulsePlanStore(ctx, refsGit(ctx)),
          planningClone: reader,
        },
        finishedPulse(),
        now,
      );
    });
  };

  const finishedPulse = (): FleetReading =>
    FleetReadingSchema.parse({ ...pulse(), plans: [{ ...pulse().plans[0], file: PLAN_FILE }] });

  const fetchedReader = async (code: string): Promise<PlanningCloneReader> => {
    const reader = planningCloneFor({ repoRoot: code, scriptDir: SCRIPTS });
    await reader.refresh();
    return reader;
  };

  const failures = (code: string): Record<string, { count: number; lastAt: number }> | undefined => {
    const file = inFlightPath(code, 'deliver');
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { failures?: Record<string, { count: number; lastAt: number }> }).failures : undefined;
  };

  const snapshot = (repo: string) => ({
    status: git(repo, 'status', '--porcelain'),
    log: git(repo, 'log', '--all', '--format=%H %s'),
  });

  it('delivers in the clone with its state receipt, and the clone’s state gate passes', async () => {
    const e = estate();
    const before = snapshot(e.code);
    const reader = await fetchedReader(e.code);
    expect((await reader.read()).kind).toBe('source');
    const recorder = chainRecorder(e.code);
    await runPass(e, recorder, reader);
    await until(() => recorder.chain.length === 2, 60_000);

    git(e.clone, 'fetch', '-q', 'origin');
    const delivered = git(e.clone, 'show', `origin/main:${PLAN}`);
    expect(delivered).toContain('- **State:** Delivered');
    // The delivery spends its action receipt on success; the state receipt stays.
    expect(fs.readdirSync(path.join(e.clone, '.plot/state/state-receipts')).length).toBeGreaterThan(0);

    // The clone's own gate accepts the Delivered line the delivery wrote.
    git(e.clone, 'checkout', 'origin/main', '--', 'docs/plans');
    const gate = spawnSync('bash', [path.join(SCRIPTS, 'plot-state-gate.sh')], {
      cwd: e.clone,
      input: JSON.stringify({ tool_input: { command: 'git commit -m x' } }),
      encoding: 'utf8',
    });
    expect(gate.status, `${gate.stdout}${gate.stderr}`).toBe(0);
    // Without the receipt the same staged change is refused, so the pass above is the receipt's.
    const receipts = path.join(e.clone, '.plot/state/state-receipts');
    fs.renameSync(receipts, `${receipts}.moved`);
    const refused = spawnSync('bash', [path.join(SCRIPTS, 'plot-state-gate.sh')], {
      cwd: e.clone,
      input: JSON.stringify({ tool_input: { command: 'git commit -m x' } }),
      encoding: 'utf8',
    });
    expect(refused.status).not.toBe(0);

    // The chain runs in the code repository and reads the delivered text from the clone.
    expect(recorder.chain.map((s) => [s.script, s.cwd])).toEqual([
      ['plot-reap.sh', undefined],
      ['plot-release-refs.sh', undefined],
    ]);
    expect(fs.readFileSync(recorder.chain[0].env?.PLOT_PLAN_FILE ?? '', 'utf8')).toContain('- **State:** Delivered');

    // The code repository is untouched.
    expect(snapshot(e.code)).toEqual(before);
    expect(fs.existsSync(actionReceiptPath(e.code, 'deliver'))).toBe(false);
  }, 90_000);

  it('delivers a plan the code repository also names to the clone only', async () => {
    const e = estate({ codeDuplicate: true });
    const before = snapshot(e.code);
    const recorder = chainRecorder(e.code);
    await runPass(e, recorder, await fetchedReader(e.code));
    await until(() => recorder.chain.length === 2, 60_000);

    git(e.clone, 'fetch', '-q', 'origin');
    expect(git(e.clone, 'show', `origin/main:${PLAN}`)).toContain('- **State:** Delivered');
    expect(fs.readFileSync(path.join(e.code, PLAN), 'utf8')).toBe(planText());
    expect(snapshot(e.code)).toEqual(before);
  }, 90_000);

  it('writes to the clone’s State branch and not to its default branch', async () => {
    const e = estate({ cloneConfig: ['- **State branch:** plot-state'] });
    const mainBefore = git(e.bare, 'rev-parse', 'refs/heads/main');
    const recorder = chainRecorder(e.code);
    await runPass(e, recorder, await fetchedReader(e.code));
    await until(() => recorder.exits() === 1, 60_000);

    expect(git(e.bare, 'rev-parse', 'refs/heads/main')).toBe(mainBefore);
    expect(git(e.bare, 'show', `refs/heads/plot-state:${PLAN}`)).toContain('- **State:** Delivered');
  }, 90_000);

  it('fails on a rejected push, leaves the clone alone, and retries after the delay', async () => {
    const e = estate();
    // Origin moves, and refuses the delivery's push.
    const other = path.join(e.t, 'other');
    git(e.t, 'clone', '-q', e.bare, other);
    identity(other);
    fs.writeFileSync(path.join(other, 'NEWS.md'), 'moved\n');
    git(other, 'add', '-A');
    git(other, 'commit', '-qm', 'origin moves');
    git(other, 'push', '-q', 'origin', 'main');
    fs.writeFileSync(path.join(e.bare, 'hooks/pre-receive'), '#!/bin/sh\necho "refused by the fixture" >&2\nexit 1\n', { mode: 0o755 });
    // A dirty tree in the clone.
    fs.writeFileSync(path.join(e.clone, 'NOTES.md'), 'a person is writing\n');
    const head = git(e.clone, 'rev-parse', 'HEAD');
    const reflog = git(e.clone, 'reflog', '--format=%H %gs');
    const status = git(e.clone, 'status', '--porcelain');

    const reader = await fetchedReader(e.code);
    const recorder = chainRecorder(e.code);
    const t0 = Date.now();
    await runPass(e, recorder, reader, t0);
    await until(() => recorder.exits() === 1, 60_000);
    await until(() => (failures(e.code)?.[SLUG]?.count ?? 0) === 1, 5_000);

    expect(recorder.chain).toEqual([]);
    expect(failures(e.code)?.[SLUG]?.count).toBe(1);
    // A refused delivery keeps the receipt this pass wrote in the clone.
    expect(fs.existsSync(actionReceiptPath(e.clone, 'deliver'))).toBe(true);
    expect(fs.existsSync(actionReceiptPath(e.code, 'deliver'))).toBe(false);
    expect(git(e.clone, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(e.clone, 'reflog', '--format=%H %gs')).toBe(reflog);
    expect(git(e.clone, 'status', '--porcelain')).toBe(status);
    expect(fs.readFileSync(path.join(e.clone, 'NOTES.md'), 'utf8')).toBe('a person is writing\n');

    // Not before the delay, and again after it.
    const lastAt = failures(e.code)?.[SLUG]?.lastAt ?? t0;
    await runPass(e, recorder, reader, lastAt + retryDelayMs(1) - 1);
    await new Promise((r) => setTimeout(r, 200));
    expect(recorder.exits()).toBe(1);
    await runPass(e, recorder, reader, lastAt + retryDelayMs(1));
    await until(() => recorder.exits() === 2, 60_000);
    expect(recorder.exits()).toBe(2);
    expect(git(e.clone, 'rev-parse', 'HEAD')).toBe(head);
  }, 150_000);

  it('holds a plan whose Rejected: record the clone holds', async () => {
    const e = estate({ extra: '- **Delivered:** 2026-12-01\n- **Rejected:** 2026-12-02, jwloka, re-opened\n' });
    const recorder = chainRecorder(e.code);
    const { logs } = await runPass(e, recorder, await fetchedReader(e.code));
    await new Promise((r) => setTimeout(r, 300));
    expect(recorder.exits()).toBe(0);
    expect(fs.existsSync(actionReceiptPath(e.clone, 'deliver'))).toBe(false);
    expect(logs.some((l) => l.includes(`holding ${SLUG} (rejected) in acme/plans`))).toBe(true);
  }, 60_000);

  it('names no source plan and starts no script for a clone that was never fetched', async () => {
    const e = estate();
    const reader = planningCloneFor({ repoRoot: e.code, scriptDir: SCRIPTS });
    const recorder = chainRecorder(e.code);
    const { logs } = await runPass(e, recorder, reader);
    await new Promise((r) => setTimeout(r, 300));
    expect(recorder.exits()).toBe(0);
    expect(recorder.chain).toEqual([]);
    expect(logs.some((l) => l.includes('has not been fetched yet; starting nothing this pass'))).toBe(true);
  }, 60_000);
});
