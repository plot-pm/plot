// The release finish against a real repository: a bare `origin`, a clone, the
// real `treesGit`, `planStoreShell`, `refsGit` and `plot-push-main.sh`. Only
// the host is stubbed. Run with `env -u PLOT_UNATTENDED`: the caller is passed
// in, so the env does not decide it, but the push script reads the env.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { answered, failed } from '@plot-pm/domain';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import type { Host } from '@plot-pm/domain';
import { finishExitCode, finishRelease, finishReleaseVersion, type FinishContext } from '../../src/server/entry/release-finish.ts';

const SCRIPT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../skills/plot/scripts');
const noWait = async (): Promise<void> => {};

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });

const plan = (type: string, state: string, released = '', issue = ''): string =>
  `# P\n\n## Status\n\n- **State:** ${state}\n- **Type:** ${type}\n${issue === '' ? '' : `- **Issue:** ${issue}\n`}${released === '' ? '' : `- **Released:** ${released}\n`}\n## Notes\n\n- one\n`;

/**
 * Stands in for the two tracker-write scripts the finish's tracker step
 * calls, so these tests need no configured `Tracker` or git host — the same
 * stand-in `shared-issue-reads-the-post-push-tree.test.ts` uses for `runRelease`.
 */
const trackerStub = (script: string) =>
  script === 'plot-plan-state.sh'
    ? { stdout: '999\twritten\treleased\nsummary: tracker=written\n', stderr: '', code: 0 }
    : { stdout: 'summary: tracker=none\n', stderr: '', code: 0 };

const sprint = (state: string, field = 'State', items = ['alpha', 'beta', 'gamma'], release = ''): string =>
  [
    '# Sprint: S', '', '> goal', '', '## Status', '', `- **${field}:** ${state}`, '- **Start:** 2026-10-20', '- **End:** 2026-10-30',
    ...(release === '' ? [] : [`- **Release:** ${release}`]), '',
    '## Sprint Goal', '', 'g', '', '### Must Have', '', ...items.map((slug) => `- [x] [${slug}] item`), '- [ ] ~~[delta]~~ left', '',
    '### Should Have', '', '## Notes', '',
  ].join('\n');

describe('finishRelease against a real remote', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const estate = (opts: { tagged: boolean; sprintField?: string }) => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plot-release-finish-')));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    const hooks = path.join(root, 'hooks');
    mkdirSync(hooks);
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.email', 't@t');
    git(repo, 'config', 'core.hooksPath', hooks);
    mkdirSync(path.join(repo, 'docs/plans/active'), { recursive: true });
    mkdirSync(path.join(repo, 'docs/plans/delivered'), { recursive: true });
    mkdirSync(path.join(repo, 'docs/sprints/active'), { recursive: true });
    writeFileSync(path.join(repo, 'package.json'), '{"name":"x","version":"1.2.3"}\n');
    for (const [slug, type] of [['alpha', 'feature'], ['beta', 'docs'], ['gamma', 'infra']] as const) {
      writeFileSync(path.join(repo, `docs/plans/2026-10-01-${slug}.md`), plan(type, 'Delivered'));
      symlinkSync(`../2026-10-01-${slug}.md`, path.join(repo, `docs/plans/delivered/${slug}.md`));
    }
    writeFileSync(path.join(repo, 'docs/sprints/2026-W44-s.md'), sprint('Active', opts.sprintField));
    symlinkSync('../2026-W44-s.md', path.join(repo, 'docs/sprints/active/2026-W44-s.md'));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    if (opts.tagged) {
      git(repo, 'tag', 'v1.2.3');
      git(repo, 'push', '-q', 'origin', 'v1.2.3');
    }
    const context = { repoRoot: repo, scriptDir: SCRIPT_DIR };
    const host = {
      prState: async () => answered({ number: 9, head: 'changeset-release/main', base: 'main', state: 'MERGED' }),
    } as unknown as Host;
    const realScripts = scriptsShell(context);
    const trackerCalls: { script: string; args: readonly string[]; fileText: string }[] = [];
    const scripts = {
      ...realScripts,
      awaited: async (script: string, args: readonly string[], options?: unknown) => {
        if (script === 'plot-issue-status.sh' || script === 'plot-plan-state.sh') {
          trackerCalls.push({ script, args, fileText: readFileSync(args[0], 'utf8') });
          return trackerStub(script);
        }
        return realScripts.awaited(script, args, options as never);
      },
    };
    const ctx: FinishContext = {
      repoRoot: repo,
      refs: refsGit(context),
      host,
      planStore: planStoreShell(context),
      scripts: scripts as FinishContext['scripts'],
      trees: treesGit(context),
      scriptDir: SCRIPT_DIR,
      caller: 'person',
      tagWaitMs: 0,
      pollMs: 1,
      sleep: noWait,
      retryWait: noWait,
    };
    return { repo, origin, ctx, trackerCalls };
  };

  /** The context with a host whose release PR names the tagged commit as its merge, so the shipped changesets read as `[]`. */
  const mergedAtTag = (ctx: FinishContext, repo: string): FinishContext => {
    const mergeCommit = git(repo, 'rev-parse', 'v1.2.3^{commit}').trim();
    const host = {
      prState: async () => answered({ number: 9, head: 'changeset-release/main', base: 'main', state: 'MERGED', mergeCommit }),
    } as unknown as Host;
    return { ...ctx, host };
  };

  const run = async (ctx: FinishContext) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await finishRelease(ctx, 9, (s) => out.push(s), (s) => err.push(s));
    return { code, out: out.join(''), err: err.join('') };
  };

  const onMain = (repo: string, file: string): string => git(repo, 'show', `origin/main:${file}`);
  const mainSha = (repo: string): string => git(repo, 'rev-parse', 'origin/main').trim();
  const activeOnMain = (repo: string): string[] =>
    git(repo, 'ls-tree', '--name-only', 'origin/main', 'docs/sprints/active/').split('\n').filter((l) => l !== '');
  const originMain = (origin: string): string => git(path.dirname(origin), '--git-dir', origin, 'rev-parse', 'main').trim();

  /**
   * Lands a release the way the host does, from a second clone: the release
   * branch bumps the version, merges into main, the version is tagged, and the
   * branch is deleted on the remote. The first clone keeps its stale `origin/main`.
   */
  const landRelease = (root: string, origin: string, version: string): void => {
    const other = path.join(root, `other-${version}`);
    git(root, 'clone', '-q', origin, other);
    git(other, 'checkout', '-q', '-b', 'changeset-release/main');
    writeFileSync(path.join(other, 'package.json'), `{"name":"x","version":"${version}"}\n`);
    git(other, 'commit', '-q', '-am', `release ${version}`);
    git(other, 'push', '-q', 'origin', 'changeset-release/main');
    git(other, 'checkout', '-q', 'main');
    git(other, 'merge', '-q', '--ff-only', 'changeset-release/main');
    git(other, 'push', '-q', 'origin', 'main');
    git(other, 'tag', `v${version}`);
    git(other, 'push', '-q', 'origin', `v${version}`);
    git(other, 'push', '-q', 'origin', '--delete', 'changeset-release/main');
  };

  /** Starts a new active sprint naming `slug`, a delivered plan, from a second clone. */
  const startSprint = (root: string, origin: string, week: string, slug: string, release = '1.3.0'): void => {
    const other = path.join(root, `sprint-${week}`);
    git(root, 'clone', '-q', origin, other);
    writeFileSync(path.join(other, `docs/plans/2026-10-20-${slug}.md`), plan('feature', 'Delivered'));
    writeFileSync(path.join(other, `docs/sprints/${week}-t.md`), sprint('Active', 'State', [slug], release));
    mkdirSync(path.join(other, 'docs/sprints/active'), { recursive: true });
    symlinkSync(`../${week}-t.md`, path.join(other, `docs/sprints/active/${week}-t.md`));
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', `start ${week}`);
    git(other, 'push', '-q', 'origin', 'main');
  };

  it('books every scope plan, docs and infra included, and closes the sprint in one commit and one push', async () => {
    const { repo, ctx } = estate({ tagged: true });
    const before = mainSha(repo);

    const { code, out } = await run(ctx);

    expect(code).toBe(0);
    expect(out).toContain('finished: v1.2.3');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(git(repo, 'rev-list', '--count', `${before}..origin/main`).trim()).toBe('1');
    for (const slug of ['alpha', 'beta', 'gamma']) {
      const text = onMain(repo, `docs/plans/2026-10-01-${slug}.md`);
      expect(text).toContain('- **State:** Released');
      expect(text).toMatch(/- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.2\.3/);
    }
    const closed = onMain(repo, 'docs/sprints/2026-W44-s.md');
    expect(closed).toContain('- **State:** Closed');
    expect(closed).toMatch(/- \*\*Actual End:\*\* \d{4}-\d{2}-\d{2}/);
    expect(activeOnMain(repo)).toEqual([]);
    expect(git(repo, 'show', '--name-status', '--format=', 'origin/main')).toContain('D\tdocs/sprints/active/2026-W44-s.md');
    expect(git(repo, 'log', '-1', '--format=%s', 'origin/main').trim()).toBe('plot: record v1.2.3');
  });

  it('closes a sprint that carries the legacy Phase field and writes State', async () => {
    const { repo, ctx } = estate({ tagged: true, sprintField: 'Phase' });

    expect((await run(ctx)).code).toBe(0);

    git(repo, 'fetch', '-q', 'origin', 'main');
    const closed = onMain(repo, 'docs/sprints/2026-W44-s.md');
    expect(closed).toContain('- **State:** Closed');
    expect(closed).not.toContain('**Phase:**');
    expect(activeOnMain(repo)).toEqual([]);
  });

  it('reads the version from the freshly fetched default branch after the host deleted the release branch', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const root = path.dirname(repo);
    landRelease(root, origin, '1.3.0');
    // The clone's own `origin/main` still carries 1.2.3, whose tag exists.
    expect(JSON.parse(git(repo, 'show', 'origin/main:package.json')).version).toBe('1.2.3');

    const { code, out, err } = await run(ctx);

    expect(err).toBe('');
    expect(code).toBe(0);
    expect(out).toContain('finished: v1.3.0');
    git(repo, 'fetch', '-q', 'origin', 'main');
    const text = onMain(repo, 'docs/plans/2026-10-01-alpha.md');
    expect(text).toMatch(/- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.3\.0/);
    expect(text).not.toContain('v1.2.3');
  });

  it('refuses default-branch-unfetched and writes nothing when the default branch cannot be fetched', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const before = originMain(origin);
    git(repo, 'remote', 'set-url', 'origin', path.join(path.dirname(repo), 'no-such-origin.git'));

    const { code, out, err } = await run(ctx);

    expect(code).toBe(1);
    expect(err).toContain('default-branch-unfetched');
    expect(out).toBe('');
    expect(originMain(origin)).toBe(before);
    expect(git(repo, 'branch', '--list', 'plot/release-*').trim()).toBe('');
    expect(readFileSync(path.join(repo, 'docs/plans/2026-10-01-alpha.md'), 'utf8')).toContain('- **State:** Delivered');
  });

  it('refuses sprint-ambiguous and writes nothing when two active sprints are in the release', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    startSprint(path.dirname(repo), origin, '2026-W46', 'epsilon', '');
    const before = originMain(origin);

    const { code, err } = await run(ctx);

    expect(code).toBe(1);
    expect(err).toContain('sprint-ambiguous');
    expect(err).toContain('docs/sprints/active/2026-W44-s.md');
    expect(err).toContain('docs/sprints/active/2026-W46-t.md');
    expect(originMain(origin)).toBe(before);
  });

  it('books the in-scope sprint and leaves an active sprint naming another version alone', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    startSprint(path.dirname(repo), origin, '2026-W46', 'epsilon', '1.3.0');

    const { code, out } = await run(ctx);

    expect(code).toBe(0);
    expect(out).toContain('finished: v1.2.3');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(onMain(repo, 'docs/sprints/2026-W46-t.md')).toContain('- **State:** Active');
    expect(onMain(repo, 'docs/sprints/2026-W44-s.md')).toContain('- **State:** Closed');
  });

  it('answers already-released and writes nothing once a later sprint is active for a different release', async () => {
    const { repo, origin, ctx: unread } = estate({ tagged: true });
    const ctx = mergedAtTag(unread, repo);
    const root = path.dirname(repo);
    expect((await run(ctx)).code).toBe(0);
    startSprint(root, origin, '2026-W46', 'epsilon', '2.30.1');
    git(repo, 'fetch', '-q', 'origin', 'main');
    const before = originMain(origin);

    const { code, out, err } = await run(ctx);

    expect(code).toBe(0);
    expect(err).not.toContain('release-scope-mismatch');
    expect(out).toContain('already-released');
    expect(originMain(origin)).toBe(before);
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(onMain(repo, 'docs/plans/2026-10-20-epsilon.md')).not.toContain('Released:');
    expect(onMain(repo, 'docs/sprints/2026-W46-t.md')).toContain('- **State:** Active');
  });

  it('books the next release against the next sprint once the first close removed its active entry', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const root = path.dirname(repo);
    expect((await run(ctx)).code).toBe(0);
    startSprint(root, origin, '2026-W46', 'epsilon');
    landRelease(root, origin, '1.3.0');

    const { code, out } = await run(ctx);

    expect(code).toBe(0);
    expect(out).toContain('finished: v1.3.0 booked epsilon');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(onMain(repo, 'docs/plans/2026-10-20-epsilon.md')).toMatch(/- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.3\.0/);
    expect(onMain(repo, 'docs/sprints/2026-W46-t.md')).toContain('- **State:** Closed');
    expect(activeOnMain(repo)).toEqual([]);
  });

  it('books the plans of a sprint closed before the finish ran, from outside the active index', async () => {
    const { repo, ctx } = estate({ tagged: true });
    writeFileSync(path.join(repo, 'docs/sprints/2026-W44-s.md'), sprint('Closed', 'State', ['alpha', 'beta', 'gamma'], '1.2.3'));
    git(repo, 'rm', '-q', 'docs/sprints/active/2026-W44-s.md');
    git(repo, 'commit', '-q', '-am', 'close the sprint');
    git(repo, 'push', '-q', 'origin', 'main');

    const first = await run(ctx);

    expect(first.err).toBe('');
    expect(first.code).toBe(0);
    git(repo, 'fetch', '-q', 'origin', 'main');
    for (const slug of ['alpha', 'beta', 'gamma']) {
      expect(onMain(repo, `docs/plans/2026-10-01-${slug}.md`)).toMatch(/- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.2\.3/);
    }
    expect(onMain(repo, 'docs/sprints/2026-W44-s.md')).toContain('- **State:** Closed');
    expect((await run(ctx)).out).toContain('already-released');
  });

  it('reports already-released and writes nothing on a second run, and tells the tracker once per plan again', async () => {
    const { repo, ctx: unread, trackerCalls } = estate({ tagged: true });
    const ctx = mergedAtTag(unread, repo);
    expect((await run(ctx)).code).toBe(0);
    git(repo, 'fetch', '-q', 'origin', 'main');
    const after = mainSha(repo);

    expect(activeOnMain(repo)).toEqual([]);
    trackerCalls.length = 0;
    const realAwaited = ctx.scripts.awaited.bind(ctx.scripts);
    ctx.scripts = {
      ...ctx.scripts,
      awaited: async (script, args, options) => {
        if (script !== 'plot-plan-state.sh') return realAwaited(script, args, options as never);
        trackerCalls.push({ script, args, fileText: readFileSync(args[0], 'utf8') });
        return { stdout: '999\talready\treleased\nsummary: tracker=already\n', stderr: '', code: 0 };
      },
    };

    const second = await run(ctx);

    expect(second.code).toBe(0);
    expect(second.out).toContain('already-released');
    expect(second.out).toContain('plan-state: 999\talready\treleased');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(mainSha(repo)).toBe(after);
    expect(trackerCalls.filter((c) => c.script === 'plot-plan-state.sh').map((c) => c.args[c.args.indexOf('--plan-link') + 1])).toEqual([
      'docs/plans/2026-10-01-alpha.md',
      'docs/plans/2026-10-01-beta.md',
      'docs/plans/2026-10-01-gamma.md',
    ]);
  });

  it('reports tag-absent and writes nothing when the tag never appears', async () => {
    const { repo, ctx } = estate({ tagged: false });
    const before = mainSha(repo);

    const { code, err } = await run(ctx);

    expect(code).toBe(1);
    expect(err).toContain('tag-absent');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(mainSha(repo)).toBe(before);
    expect(readFileSync(path.join(repo, 'docs/plans/2026-10-01-alpha.md'), 'utf8')).toContain('- **State:** Delivered');
  });

  it('writes one plot-plan-state.sh call per booked plan, naming its own file, phase, link and version', async () => {
    const { repo, ctx, trackerCalls } = estate({ tagged: true });

    expect((await run(ctx)).code).toBe(0);

    const stateCalls = trackerCalls.filter((c) => c.script === 'plot-plan-state.sh');
    expect(stateCalls).toHaveLength(3);
    for (const [index, slug] of ['alpha', 'beta', 'gamma'].entries()) {
      const call = stateCalls[index];
      expect(call.fileText).toContain('- **State:** Released');
      expect(call.args).toEqual(
        expect.arrayContaining(['--phase', 'released', '--plan-link', `docs/plans/2026-10-01-${slug}.md`, '--version', 'v1.2.3']),
      );
    }
  });

  it('makes no tracker call on a rejected push, and the next accepted push makes one call per plan, not two', async () => {
    const { repo, ctx, trackerCalls } = estate({ tagged: true });
    const realAwaited = ctx.scripts.awaited.bind(ctx.scripts);
    let rejectPush = true;
    ctx.scripts = {
      ...ctx.scripts,
      awaited: async (script, args, options) => {
        if (script === 'plot-push-main.sh' && rejectPush) return { stdout: '', stderr: 'rejected\n', code: 1 };
        return realAwaited(script, args, options as never);
      },
    };
    ctx.retryWait = noWait;

    const rejected = await run(ctx);

    expect(rejected.code).toBe(1);
    expect(rejected.err).toContain('did not reach main');
    expect(trackerCalls).toEqual([]);

    rejectPush = false;
    const accepted = await run(ctx);

    expect(accepted.code).toBe(0);
    expect(trackerCalls.filter((c) => c.script === 'plot-plan-state.sh')).toHaveLength(3);
  });

  // The outside plan's changeset, if any, carries no `plan:` line, so the finish books none of it.
  it('keeps a shared issue open while an outside-the-release sibling still owes it', async () => {
    const { repo, ctx, trackerCalls } = estate({ tagged: true });
    for (const slug of ['alpha', 'beta', 'gamma']) {
      writeFileSync(path.join(repo, `docs/plans/2026-10-01-${slug}.md`), plan('feature', 'Delivered', '', '#999'));
    }
    writeFileSync(path.join(repo, 'docs/plans/2026-09-15-outside.md'), plan('bug', 'Delivered', '', '#999'));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'add shared-issue plans');
    git(repo, 'push', '-q', 'origin', 'main');

    expect((await run(ctx)).code).toBe(0);

    const statusCalls = trackerCalls.filter((c) => c.script === 'plot-issue-status.sh');
    expect(statusCalls).toHaveLength(3);
    for (const call of statusCalls) expect(call.args).toEqual(expect.arrayContaining(['--skip-issue', '999']));
  });

  it('keeps a shared issue open with no outside sibling, now that the release itself books every plan naming it', async () => {
    const { repo, ctx, trackerCalls } = estate({ tagged: true });
    for (const slug of ['alpha', 'beta', 'gamma']) {
      writeFileSync(path.join(repo, `docs/plans/2026-10-01-${slug}.md`), plan('feature', 'Delivered', '', '#999'));
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'share an issue across the booked plans');
    git(repo, 'push', '-q', 'origin', 'main');

    expect((await run(ctx)).code).toBe(0);

    const statusCalls = trackerCalls.filter((c) => c.script === 'plot-issue-status.sh');
    expect(statusCalls).toHaveLength(3);
    for (const call of statusCalls) expect(call.args).not.toEqual(expect.arrayContaining(['--skip-issue', '999']));
  });

  it('books a shared-issue plan outside the sprint that a shipped changeset names, so it no longer holds the issue open', async () => {
    const { repo, origin, ctx, trackerCalls } = estate({ tagged: true });
    for (const slug of ['alpha', 'beta', 'gamma']) {
      writeFileSync(path.join(repo, `docs/plans/2026-10-01-${slug}.md`), plan('feature', 'Delivered', '', '#999'));
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'share an issue across the booked plans');
    git(repo, 'push', '-q', 'origin', 'main');
    const host = landMerge(path.dirname(repo), origin, [['delta', 'Delivered', '#999']], [['one', '2026-10-02-delta']]);

    const { code, out } = await run({ ...ctx, host });

    expect(code).toBe(0);
    expect(out).toMatch(/booked alpha, beta, gamma, delta/);
    const statusCalls = trackerCalls.filter((c) => c.script === 'plot-issue-status.sh');
    expect(statusCalls).toHaveLength(4);
    for (const call of statusCalls) expect(call.args).not.toEqual(expect.arrayContaining(['--skip-issue', '999']));
  });

  it('continues past one plan\'s tracker failure, prints it, and still writes the next plan', async () => {
    const { repo, ctx, trackerCalls } = estate({ tagged: true });
    writeFileSync(path.join(repo, 'docs/plans/2026-10-01-alpha.md'), plan('feature', 'Delivered', '', '#999'));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'give alpha an issue');
    git(repo, 'push', '-q', 'origin', 'main');
    const realAwaited = ctx.scripts.awaited.bind(ctx.scripts);
    let failedOnce = false;
    ctx.scripts = {
      ...ctx.scripts,
      awaited: async (script, args, options) => {
        if (script === 'plot-plan-state.sh' && !failedOnce) {
          failedOnce = true;
          trackerCalls.push({ script, args, fileText: readFileSync(args[0], 'utf8') });
          return { stdout: '', stderr: 'boom\n', code: 1 };
        }
        return realAwaited(script, args, options as never);
      },
    };

    const { code, out } = await run(ctx);

    expect(code).toBe(0);
    expect(out).toContain('plan-state: boom');
    expect(out).toContain('left-open=1 (failed=1)');
    expect(trackerCalls.filter((c) => c.script === 'plot-plan-state.sh')).toHaveLength(3);
  });

  /**
   * Lands a release as a real merge commit that deletes `changesets` — each `[file, plan name]` —
   * and leaves `.changeset/` holding only its README on main. Returns a host naming that merge.
   */
  const landMerge = (
    root: string,
    origin: string,
    plans: readonly (readonly [string, string, string])[],
    changesets: readonly (readonly [string, string])[],
    version = '1.3.0',
  ): Host => {
    const other = path.join(root, 'other-merge');
    git(root, 'clone', '-q', origin, other);
    for (const [slug, state, issue] of plans) {
      writeFileSync(path.join(other, `docs/plans/2026-10-02-${slug}.md`), plan('feature', state, '', issue));
    }
    mkdirSync(path.join(other, '.changeset'), { recursive: true });
    for (const [file, planName] of changesets) {
      writeFileSync(
        path.join(other, `.changeset/${file}.md`),
        `---\n'plot': patch\n---\n\nA description long enough to publish.\n\n<!--\nplan: docs/plans/${planName}.md\nbumps:\n  skills:\n    plot: patch\n-->\n`,
      );
    }
    writeFileSync(path.join(other, '.changeset/README.md'), '# changesets\n');
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'work');
    git(other, 'push', '-q', 'origin', 'main');
    git(other, 'checkout', '-q', '-b', 'changeset-release/main');
    for (const [file] of changesets) git(other, 'rm', '-q', `.changeset/${file}.md`);
    writeFileSync(path.join(other, 'package.json'), `{"name":"x","version":"${version}"}\n`);
    git(other, 'commit', '-q', '-am', `release ${version}`);
    git(other, 'checkout', '-q', 'main');
    git(other, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #9', 'changeset-release/main');
    git(other, 'push', '-q', 'origin', 'main');
    const merge = git(other, 'rev-parse', 'HEAD').trim();
    git(other, 'tag', `v${version}`);
    git(other, 'push', '-q', 'origin', `v${version}`);
    expect(git(other, 'ls-tree', '--name-only', 'HEAD', '.changeset/')).toBe('.changeset/README.md\n');
    return {
      prState: async () => answered({ number: 9, head: 'changeset-release/main', base: 'main', state: 'MERGED', mergeCommit: merge }),
    } as unknown as Host;
  };

  it('books a plan outside the sprint that a changeset removed by the release merge names, and names the rest', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const root = path.dirname(repo);
    const host = landMerge(
      root,
      origin,
      [['omega', 'Delivered', ''], ['zeta', 'Delivered', ''], ['appr', 'Approved', '']],
      [['one', '2026-10-02-omega'], ['two', '2026-10-02-appr'], ['three', '2026-10-02-ghost']],
    );

    const { code, out } = await run({ ...ctx, host });

    expect(code).toBe(0);
    expect(out).toMatch(/finished: v1\.3\.0 booked alpha, beta, gamma, omega/);
    expect(out).toContain('not booked: zeta');
    expect(out).toContain('appr (phase approved)');
    expect(out).toContain('ghost (no plan file)');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(onMain(repo, 'docs/plans/2026-10-02-omega.md')).toContain('- **State:** Released');
    expect(onMain(repo, 'docs/plans/2026-10-02-zeta.md')).toContain('- **State:** Delivered');
    expect(onMain(repo, 'docs/plans/2026-10-02-appr.md')).toContain('- **State:** Approved');
  });

  it('refuses shipped-unread and writes nothing on a second run whose changesets cannot be read', async () => {
    const { origin, ctx } = estate({ tagged: true });
    expect((await run(ctx)).code).toBe(0);
    const before = originMain(origin);

    const { code, err } = await run(ctx);

    expect(code).toBe(1);
    expect(err).toContain('shipped-unread');
    expect(originMain(origin)).toBe(before);
  });

  it('books the scope and names shipped-unread where the merge commit cannot be read', async () => {
    const { repo, ctx } = estate({ tagged: true });

    const { code, out } = await run(ctx);

    expect(code).toBe(0);
    expect(out).toContain('shipped-unread');
    git(repo, 'fetch', '-q', 'origin', 'main');
    expect(onMain(repo, 'docs/plans/2026-10-01-alpha.md')).toContain('- **State:** Released');
  });
  const runVersion = async (ctx: FinishContext, version: string) => {
    const out: string[] = [];
    const err: string[] = [];
    const outcome = await finishReleaseVersion(ctx, version, (s) => out.push(s), (s) => err.push(s));
    return { outcome, code: finishExitCode(outcome), out: out.join(''), err: err.join('') };
  };

  describe('a rerun after a finish that died past its push', () => {
    /**
     * Builds what a finish leaves when it dies after its push and before its
     * tracker step: the booking on `origin/main`, a leftover booking worktree
     * whose pid is gone, and no finish record. `older` is released in v1.2.2.
     */
    const crashed = (opts: { mustHeldBy?: string } = {}) => {
      const built = estate({ tagged: true });
      const { repo } = built;
      for (const [slug, type] of [['alpha', 'feature'], ['beta', 'docs'], ['gamma', 'infra']] as const) {
        writeFileSync(path.join(repo, `docs/plans/2026-10-01-${slug}.md`), plan(type, 'Released', '2026-10-31, v1.2.3'));
      }
      writeFileSync(path.join(repo, 'docs/plans/2026-09-01-older.md'), plan('feature', 'Released', '2026-09-30, v1.2.2'));
      if (opts.mustHeldBy === undefined) {
        writeFileSync(path.join(repo, 'docs/sprints/2026-W44-s.md'), sprint('Closed', 'State', ['alpha', 'beta', 'gamma'], '1.2.3'));
        git(repo, 'rm', '-q', 'docs/sprints/active/2026-W44-s.md');
      } else {
        writeFileSync(path.join(repo, `docs/plans/2026-10-01-${opts.mustHeldBy}.md`), plan('feature', 'Approved'));
        writeFileSync(path.join(repo, 'docs/sprints/2026-W44-s.md'), sprint('Active', 'State', ['alpha', 'beta', 'gamma', opts.mustHeldBy]));
      }
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'plot: record v1.2.3');
      git(repo, 'push', '-q', 'origin', 'main');
      const dead = spawnSync('true').pid;
      const leftover = path.join(repo, '.worktrees', `.plot-release-finish-v1.2.3.${dead}`);
      git(repo, 'worktree', 'add', '-q', '-B', 'plot/release-v1.2.3', leftover, 'origin/main');
      return { ...built, leftover };
    };

    const stateCallsOf = (calls: readonly { script: string; args: readonly string[] }[]) =>
      calls.filter((c) => c.script === 'plot-plan-state.sh');

    it('tells the tracker once per plan the version released, naming each one\'s file, phase and version', async () => {
      const { repo, origin, ctx, trackerCalls, leftover } = crashed();
      const before = originMain(origin);

      const { outcome, code, out } = await runVersion(ctx, '1.2.3');

      expect(code).toBe(0);
      expect(outcome.outcome).toBe('already-released');
      expect(existsSync(leftover)).toBe(false);
      const calls = stateCallsOf(trackerCalls);
      expect(calls).toHaveLength(3);
      for (const [index, slug] of ['alpha', 'beta', 'gamma'].entries()) {
        expect(calls[index].args).toEqual(
          expect.arrayContaining(['--phase', 'released', '--plan-link', `docs/plans/2026-10-01-${slug}.md`, '--version', 'v1.2.3']),
        );
      }
      expect(out).toMatch(/summary: issues closed=\d+ left-open=\d+/);
      expect(originMain(origin)).toBe(before);
      expect(git(repo, 'branch', '--list', 'plot/release-v1.2.3').trim()).toBe('');
    });

    it('tells the tracker where a Must plan holds the sprint open', async () => {
      const { ctx, trackerCalls } = crashed({ mustHeldBy: 'omega' });

      const { outcome, code } = await runVersion(ctx, '1.2.3');

      expect(code).toBe(0);
      expect(outcome).toMatchObject({ outcome: 'already-released' });
      expect(outcome.outcome === 'already-released' ? outcome.detail : '').toContain('sprint s stays open');
      expect(stateCallsOf(trackerCalls).map((c) => c.args[c.args.indexOf('--plan-link') + 1])).toEqual([
        'docs/plans/2026-10-01-alpha.md',
        'docs/plans/2026-10-01-beta.md',
        'docs/plans/2026-10-01-gamma.md',
      ]);
    });

    it('makes no call for a plan an earlier version released', async () => {
      const { ctx, trackerCalls } = crashed();

      await runVersion(ctx, '1.2.3');

      expect(stateCallsOf(trackerCalls)).toHaveLength(3);
      expect(trackerCalls.some((c) => c.args.includes('docs/plans/2026-09-01-older.md'))).toBe(false);
      expect(trackerCalls.some((c) => c.fileText.includes('v1.2.2'))).toBe(false);
    });

    it('keeps exit 0 and already-released when the tracker fails, and prints the failure', async () => {
      const { ctx } = crashed();
      const realAwaited = ctx.scripts.awaited.bind(ctx.scripts);
      ctx.scripts = {
        ...ctx.scripts,
        awaited: async (script, args, options) => {
          if (script === 'plot-plan-state.sh') throw new Error('boom');
          return realAwaited(script, args, options as never);
        },
      };

      const { outcome, code, out } = await runVersion(ctx, '1.2.3');

      expect(code).toBe(0);
      expect(outcome.outcome).toBe('already-released');
      expect(out).toContain('tracker: failed — boom');
    });
  });

  /** The plan and sprint files on `origin/main`, with the booking date masked. */
  const bookedTree = (repo: string): string[] => {
    git(repo, 'fetch', '-q', 'origin', 'main');
    return git(repo, 'ls-tree', '-r', '--name-only', 'origin/main', 'docs/')
      .split('\n')
      .filter((f) => f.endsWith('.md'))
      .map((f) => `${f}\n${onMain(repo, f).replace(/\d{4}-\d{2}-\d{2}/g, 'DATE')}`);
  };

  it('books through the version entry exactly what the PR entry books for the same release merge', async () => {
    const changesets = [['one', '2026-10-02-omega']] as const;
    const byPr = estate({ tagged: true });
    const prHost = landMerge(path.dirname(byPr.repo), byPr.origin, [['omega', 'Delivered', '']], changesets);
    const byVersion = estate({ tagged: true });
    landMerge(path.dirname(byVersion.repo), byVersion.origin, [['omega', 'Delivered', '']], changesets);

    const pr = await run({ ...byPr.ctx, host: prHost });
    const version = await runVersion(byVersion.ctx, '1.3.0');

    expect(pr.code).toBe(0);
    expect(version.code).toBe(0);
    expect(version.outcome).toMatchObject({ outcome: 'booked', version: 'v1.3.0', booked: ['alpha', 'beta', 'gamma', 'omega'] });
    expect(version.out).toBe(pr.out);
    expect(bookedTree(byVersion.repo)).toEqual(bookedTree(byPr.repo));
  });

  it('books both sprints naming the release, the closed one included, and a docs plan only a changeset names (2.36.0)', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const root = path.dirname(repo);
    writeFileSync(path.join(repo, 'docs/sprints/2026-W44-s.md'), sprint('Closed', 'State', ['alpha', 'beta'], '2.36.0'));
    git(repo, 'rm', '-q', 'docs/sprints/active/2026-W44-s.md');
    writeFileSync(path.join(repo, 'docs/plans/2026-10-02-manual.md'), plan('docs', 'Delivered'));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'close the first sprint and add a docs plan');
    git(repo, 'push', '-q', 'origin', 'main');
    startSprint(root, origin, '2026-W46', 'epsilon', '2.36.0');
    landMerge(root, origin, [], [['one', '2026-10-02-manual']], '2.36.0');

    const { outcome, code, err } = await runVersion(ctx, 'v2.36.0');

    expect(err).toBe('');
    expect(code).toBe(0);
    expect(outcome).toMatchObject({ outcome: 'booked', version: 'v2.36.0', booked: ['alpha', 'beta', 'epsilon', 'manual'] });
    git(repo, 'fetch', '-q', 'origin', 'main');
    for (const file of ['2026-10-01-alpha', '2026-10-01-beta', '2026-10-20-epsilon', '2026-10-02-manual']) {
      expect(onMain(repo, `docs/plans/${file}.md`)).toMatch(/- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v2\.36\.0/);
    }
    expect(onMain(repo, 'docs/sprints/2026-W46-t.md')).toContain('- **State:** Closed');
    expect(activeOnMain(repo)).toEqual([]);
  });

  it('answers already-released, exit 0, and writes nothing on a second version-entry call', async () => {
    const { repo, origin, ctx } = estate({ tagged: true });
    landMerge(path.dirname(repo), origin, [], []);
    expect((await runVersion(ctx, '1.3.0')).code).toBe(0);
    const after = originMain(origin);

    const second = await runVersion(ctx, '1.3.0');

    expect(second.outcome.outcome).toBe('already-released');
    expect(second.code).toBe(0);
    expect(originMain(origin)).toBe(after);
  });

  it('refuses tag-absent with no wait and writes nothing when the version has no tag', async () => {
    const { origin, ctx } = estate({ tagged: true });
    const before = originMain(origin);

    const { outcome, code, err } = await runVersion(ctx, '9.9.9');

    expect(outcome).toMatchObject({ outcome: 'refused', reason: 'tag-absent' });
    expect(code).toBe(1);
    expect(err).toContain('tag-absent');
    expect(originMain(origin)).toBe(before);
  });

  it('refuses version-invalid and reads nothing for a malformed version', async () => {
    const { ctx } = estate({ tagged: true });
    const { outcome, code } = await runVersion(ctx, '2.36');
    expect(outcome).toMatchObject({ outcome: 'refused', reason: 'version-invalid' });
    expect(code).toBe(1);
  });

  it.each(['unattended', 'fleetd'] as const)('books nothing for a %s caller through either entry', async (caller) => {
    const { repo, origin, ctx } = estate({ tagged: true });
    const host = landMerge(path.dirname(repo), origin, [], []);
    const before = originMain(origin);

    const pr = await run({ ...ctx, host, caller });
    const version = await runVersion({ ...ctx, caller }, '1.3.0');

    expect(pr.code).toBe(1);
    expect(pr.err).toContain('unattended');
    expect(version.outcome).toMatchObject({ outcome: 'refused', reason: 'unattended' });
    expect(originMain(origin)).toBe(before);
  });

  describe('the finish record', () => {
    /** The record the finish left under the repository's real state home, or `null` where none exists. */
    const recordOf = (repo: string, version: string): Record<string, unknown> | null => {
      const answer = stateHomeAtSync(repo);
      if (!('home' in answer)) throw new Error('the test repository has no state home');
      try {
        return JSON.parse(readFileSync(path.join(answer.home, '.plot/state/release-finish', `${version}.json`), 'utf8')) as Record<string, unknown>;
      } catch {
        return null;
      }
    };

    it('writes refused and tag-absent for a finish refused with tag-absent', async () => {
      const { repo, ctx } = estate({ tagged: true });

      expect((await runVersion(ctx, '9.9.9')).code).toBe(1);

      expect(recordOf(repo, 'v9.9.9')).toMatchObject({
        v: 1, version: 'v9.9.9', caller: 'person', outcome: 'refused', reason: 'tag-absent', booked: [], sprintClosed: null,
      });
    });

    it('writes booked with the slugs and the closed sprint, and a second finish replaces it with already-released', async () => {
      const { repo, ctx } = estate({ tagged: true });

      expect((await run(ctx)).code).toBe(0);
      const first = recordOf(repo, 'v1.2.3');
      expect(first).toMatchObject({ v: 1, version: 'v1.2.3', caller: 'person', outcome: 'booked', reason: '', sprintClosed: 's' });
      expect([...(first?.booked as string[])].sort()).toEqual(['alpha', 'beta', 'gamma']);
      expect(Number.isNaN(Date.parse(String(first?.at)))).toBe(false);
      expect(recordOf(repo, 'pr-9')).toBeNull();

      expect((await runVersion(ctx, '1.2.3')).outcome.outcome).toBe('already-released');
      expect(recordOf(repo, 'v1.2.3')).toMatchObject({ outcome: 'already-released', reason: '', booked: [], sprintClosed: null });
    });

    it('writes the refusal of default-branch-unfetched, which comes before the booking', async () => {
      const { repo, ctx } = estate({ tagged: true });
      git(repo, 'remote', 'set-url', 'origin', path.join(path.dirname(repo), 'no-such-origin.git'));

      expect((await runVersion(ctx, '1.2.3')).code).toBe(1);

      expect(recordOf(repo, 'v1.2.3')).toMatchObject({ outcome: 'refused', reason: 'default-branch-unfetched' });
    });

    it('answers and records booking-unprepared, naming the leftover, when a live booking worktree holds the booking branch', async () => {
      const { repo, origin, ctx } = estate({ tagged: true });
      const before = originMain(origin);
      const live = spawn('sleep', ['60'], { stdio: 'ignore' });
      try {
        const leftover = path.join(repo, '.worktrees', `.plot-release-finish-v1.2.3.${live.pid}`);
        git(repo, 'worktree', 'add', '-q', '-B', 'plot/release-v1.2.3', leftover, 'origin/main');

        const { outcome, code, err } = await runVersion(ctx, '1.2.3');

        expect(code).toBe(1);
        expect(outcome).toMatchObject({ outcome: 'refused', reason: 'booking-unprepared' });
        expect(outcome.outcome === 'refused' ? outcome.detail : '').toContain(`a leftover booking worktree ${leftover} holds plot/release-v1.2.3 (pid ${live.pid}, alive)`);
        expect(err).toContain('booking-unprepared');
        expect(recordOf(repo, 'v1.2.3')).toMatchObject({ outcome: 'refused', reason: 'booking-unprepared' });
        expect(existsSync(leftover)).toBe(true);
        expect(originMain(origin)).toBe(before);
      } finally {
        live.kill();
      }
    });

    describe('a PR finish that refuses before it reads a version', () => {
      const unaskable = (ctx: FinishContext): FinishContext => ({
        ...ctx,
        host: { prState: async () => failed() } as unknown as Host,
      });
      const unfetched = (ctx: FinishContext, repo: string): FinishContext => {
        git(repo, 'remote', 'set-url', 'origin', path.join(path.dirname(repo), 'no-such-origin.git'));
        return ctx;
      };
      const unread = (ctx: FinishContext): FinishContext => ({
        ...ctx,
        refs: { ...ctx.refs, showFile: async () => answered('{"name":"x"}\n') },
      });

      it.each([
        ['unaskable', (ctx: FinishContext) => unaskable(ctx)],
        ['default-branch-unfetched', (ctx: FinishContext, repo: string) => unfetched(ctx, repo)],
        ['version-unread', (ctx: FinishContext) => unread(ctx)],
      ] as const)('writes refused and %s under the PR key, and no version record', async (reason, arrange) => {
        const { repo, ctx } = estate({ tagged: true });

        expect((await run(arrange(ctx, repo))).code).toBe(1);

        expect(recordOf(repo, 'pr-9')).toMatchObject({
          v: 1, version: 'pr-9', caller: 'person', outcome: 'refused', reason, booked: [], notes: [], sprintClosed: null,
        });
        expect(recordOf(repo, 'v1.2.3')).toBeNull();
      });

      it('keeps the refusal of a PR record whose write fails, and names the failure', async () => {
        const { repo, ctx } = estate({ tagged: true });
        const broken = { read: async () => failed(), write: async () => failed<void>() };

        const { code, err } = await run({ ...unaskable(ctx), records: broken });

        expect(code).toBe(1);
        expect(err).toContain('unaskable');
        expect(err).toContain('record-unwritten: the outcome of pr-9');
        expect(recordOf(repo, 'pr-9')).toBeNull();
      });
    });

    it('writes nothing for version-invalid', async () => {
      const { repo, ctx } = estate({ tagged: true });
      await runVersion(ctx, '2.36');
      expect(recordOf(repo, 'v2.36')).toBeNull();
    });

    it('keeps the outcome and exit code of a finish whose record write fails, and names the failure', async () => {
      const { repo, ctx } = estate({ tagged: true });
      const broken = { read: async () => failed(), write: async () => failed<void>() };

      const { code, out, err } = await run({ ...ctx, records: broken });

      expect(code).toBe(0);
      expect(out).toContain('finished: v1.2.3');
      expect(err).toContain('record-unwritten');
      git(repo, 'fetch', '-q', 'origin', 'main');
      expect(onMain(repo, 'docs/plans/2026-10-01-alpha.md')).toContain('- **State:** Released');

      const refused = await runVersion({ ...ctx, records: broken }, '9.9.9');
      expect(refused.outcome).toMatchObject({ outcome: 'refused', reason: 'tag-absent' });
      expect(refused.code).toBe(1);
    });
  });
});
