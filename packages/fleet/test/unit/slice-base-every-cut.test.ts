import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refsGit, treesGit } from '@plot-pm/domain/adapters';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import { readCut } from '../../src/server/entry/worker-loop.ts';
import { assignEmptyManifestBranch } from '../../src/shared/manifest-stamp.ts';
import { deskFromOrigin, originPlanFor, originPlanHome } from '../../src/shared/origin-desk.ts';
import { removeTree as rmTree } from '../rm-tree.ts';

// Every cut of a slice whose plan declares `Base: integration/x`, in real
// repositories: a bare origin holding `main` and `integration/x`, a clone, and
// no host.

const scriptDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
const branch = 'feature/slice';
const declared = 'integration/x';
const planFile = 'docs/plans/2026-12-14-based.md';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, '-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], { encoding: 'utf8' }).trim();

const planText = (base: string): string =>
  [
    '# Based',
    '',
    '## Status',
    '',
    '- **State:** Approved',
    '- **Type:** feature',
    ...(base === '' ? [] : [`- **Base:** ${base}`]),
    '',
    '## Slices',
    '',
    '### Wave 1',
    '',
    `- \`${branch}\` — the slice`,
    '',
  ].join('\n');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmTree(d);
});

/**
 * A bare origin with `main` (holding the plan) and `integration/x` one commit
 * ahead of it, and a clone whose `origin/HEAD` names `main`.
 */
const fixture = (base: string = declared) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-slice-base-')));
  dirs.push(root);
  const bare = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  const repo = path.join(root, 'repo');
  const manifests = path.join(root, 'manifests');
  const desks = path.join(root, 'desks');
  fs.mkdirSync(manifests);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['init', '-q', '-b', 'main', seed]);
  git(seed, 'remote', 'add', 'origin', bare);
  fs.mkdirSync(path.join(seed, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(seed, planFile), planText(base));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'trunk');
  git(seed, 'push', '-q', 'origin', 'main');
  git(seed, 'checkout', '-qb', declared);
  fs.writeFileSync(path.join(seed, 'integration.txt'), 'x\n');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'integration work');
  git(seed, 'push', '-q', 'origin', declared);
  execFileSync('git', ['clone', '-q', bare, repo], { stdio: 'ignore' });
  git(repo, 'remote', 'set-head', 'origin', 'main');
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 'T');
  fs.writeFileSync(
    path.join(repo, 'CLAUDE.md'),
    `## Plot Config\n\n- **Worker command:** true\n- **Agent registry:** ${manifests}\n- **Worktree root:** ${desks}\n- **Plan directory:** docs/plans/\n`,
  );
  return { root, seed, repo, manifests, desks };
};

const contextOf = (repo: string) => ({ repoRoot: repo, scriptDir });

/** A local branch at `from` carrying one claim commit per trailer value; `null` writes a claim with no trailer. */
const claimLocally = (repo: string, from: string, trailers: readonly (string | null)[]): void => {
  git(repo, 'branch', '-q', '--no-track', branch, from);
  const side = path.join(path.dirname(repo), 'side');
  git(repo, 'worktree', 'add', '-q', side, branch);
  for (const trailer of trailers) {
    git(side, 'commit', '-q', '--allow-empty', '-m', `plot: claim ${branch}`, ...(trailer === null ? [] : ['--trailer', `Plot-Base: ${trailer}`]));
  }
  git(repo, 'worktree', 'remove', side);
};

const cutPorts = (repo: string) => ({ refs: refsGit(contextOf(repo)), trees: treesGit(contextOf(repo)) });

describe('the cut onto the declared base', () => {
  it('cuts from origin/<base>, writes the Plot-Base trailer and records the same value as cutFrom', async () => {
    const { repo, manifests } = fixture();
    const baseSha = git(repo, 'rev-parse', `origin/${declared}`);
    fs.writeFileSync(path.join(manifests, 'sess01.json'), `${JSON.stringify({ session: 'sess01', branch, worktree: repo, base: declared })}\n`);
    const ports = cutPorts(repo);
    const cut = await readCut(ports, repo, branch, `origin/${declared}`, declared);
    expect(cut).toMatchObject({ verdict: 'ok', plotBase: `${declared}@${baseSha}` });

    expect((await ports.trees.resetOnto(repo, branch, `origin/${declared}`)).ok).toBe(true);
    expect((await ports.trees.commit(repo, `plot: claim ${branch}`, [`Plot-Base: ${cut.plotBase}`])).ok).toBe(true);
    const agents = agentsFs(contextOf(repo), { manifestDir: manifests });
    expect((await agents.recordCut('sess01', cut.plotBase)).ok).toBe(true);

    expect(git(repo, 'rev-parse', 'HEAD^')).toBe(baseSha);
    expect(git(repo, 'log', '-1', '--format=%(trailers:key=Plot-Base,valueonly)')).toBe(`${declared}@${baseSha}`);
    const manifest = JSON.parse(fs.readFileSync(path.join(manifests, 'sess01.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest.cutFrom).toBe(`${declared}@${baseSha}`);
    expect(await ports.trees.claimBaseTrailer(repo, branch)).toEqual({ ok: true, value: `${declared}@${baseSha}` });

    expect((await agents.clearAssignment('sess01')).ok).toBe(true);
    const cleared = JSON.parse(fs.readFileSync(path.join(manifests, 'sess01.json'), 'utf8')) as Record<string, unknown>;
    expect(cleared).not.toHaveProperty('cutFrom');
    expect(cleared).not.toHaveProperty('base');
  });

  it('stamps the declared base into a manifest that names the branch', () => {
    const { manifests } = fixture();
    const file = path.join(manifests, 'sess02.json');
    fs.writeFileSync(file, `${JSON.stringify({ session: 'sess02', branch: '' })}\n`);
    expect(assignEmptyManifestBranch(file, branch, declared)).toBe(true);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ branch, base: declared });
  });

  it('reuses a branch cut from the declared base after that base advanced, and attaches it', async () => {
    const { repo, seed } = fixture();
    claimLocally(repo, `origin/${declared}`, [`${declared}@${git(repo, 'rev-parse', `origin/${declared}`)}`]);
    git(seed, 'commit', '-q', '--allow-empty', '-m', 'integration advances');
    git(seed, 'push', '-q', 'origin', declared);
    git(repo, 'fetch', '-q', 'origin');
    const ports = cutPorts(repo);
    const cut = await readCut(ports, repo, branch, `origin/${declared}`, declared);
    expect(cut).toMatchObject({ verdict: 'ok', recorded: declared });
    expect((await ports.trees.resetOnto(repo, branch, `origin/${declared}`)).ok).toBe(true);
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(branch);
  });

  it('refuses base-mismatch where the claim records main and the plan declares integration/x', async () => {
    const { repo } = fixture();
    claimLocally(repo, 'origin/main', [`main@${git(repo, 'rev-parse', 'origin/main')}`]);
    const cut = await readCut(cutPorts(repo), repo, branch, `origin/${declared}`, declared);
    expect(cut).toMatchObject({ verdict: 'base-mismatch', recorded: 'main', declared });
  });

  it('reuses a branch whose claim carries no trailer', async () => {
    const { repo } = fixture();
    claimLocally(repo, 'origin/main', [null]);
    const cut = await readCut(cutPorts(repo), repo, branch, `origin/${declared}`, declared);
    expect(cut.verdict).toBe('ok');
  });

  it('reads the oldest claim: main first, then integration/x, is a mismatch', async () => {
    const { repo } = fixture();
    claimLocally(repo, 'origin/main', ['main@aaaaaaa', `${declared}@bbbbbbb`]);
    const cut = await readCut(cutPorts(repo), repo, branch, `origin/${declared}`, declared);
    expect(cut).toMatchObject({ verdict: 'base-mismatch', recorded: 'main' });
  });

  it('skips a commit with a claim subject that changes a file, and reads the empty claim after it', async () => {
    const { repo } = fixture();
    git(repo, 'branch', '-q', '--no-track', branch, `origin/${declared}`);
    const side = path.join(path.dirname(repo), 'side');
    git(repo, 'worktree', 'add', '-q', side, branch);
    fs.writeFileSync(path.join(side, 'work.txt'), 'work\n');
    git(side, 'add', '-A');
    git(side, 'commit', '-q', '-m', `plot: claim ${branch}`, '--trailer', 'Plot-Base: main@aaaaaaa');
    git(side, 'commit', '-q', '--allow-empty', '-m', `plot: claim ${branch}`, '--trailer', `Plot-Base: ${declared}@bbbbbbb`);
    git(repo, 'worktree', 'remove', side);
    const cut = await readCut(cutPorts(repo), repo, branch, `origin/${declared}`, declared);
    expect(cut).toMatchObject({ verdict: 'ok', recorded: declared });
  });

  it('reads no trailer and reuses the branch where the plan declares no base', async () => {
    const { repo } = fixture('');
    claimLocally(repo, 'origin/main', [`${declared}@bbbbbbb`]);
    const ports = cutPorts(repo);
    let trailerReads = 0;
    const trees: Trees = {
      ...ports.trees,
      claimBaseTrailer: async (...args) => {
        trailerReads += 1;
        return ports.trees.claimBaseTrailer(...args);
      },
    };
    const cut = await readCut({ refs: ports.refs, trees }, repo, branch, 'origin/main', '');
    expect(cut.verdict).toBe('ok');
    expect(trailerReads).toBe(0);
  });

  it('reads base-unreadable where the local branch cannot be read, and an unread record where its claim cannot', async () => {
    const { repo } = fixture();
    claimLocally(repo, `origin/${declared}`, [`${declared}@${git(repo, 'rev-parse', `origin/${declared}`)}`]);
    const ports = cutPorts(repo);
    const noBranch: Trees = { ...ports.trees, hasRef: async () => ({ ok: false }) as never };
    expect((await readCut({ refs: ports.refs, trees: noBranch }, repo, branch, `origin/${declared}`, declared)).verdict).toBe('base-unreadable');
    const noClaim: Trees = { ...ports.trees, claimBaseTrailer: async () => ({ ok: false }) as never };
    const cut = await readCut({ refs: ports.refs, trees: noClaim }, repo, branch, `origin/${declared}`, declared);
    expect(cut.verdict).toBe('base-unreadable');
    expect(cut.recorded).toBe('');
  });
});

describe('the cut from origin reads the declared base', () => {
  const noPr = { prState: async () => ({ ok: true, value: null }), prMerged: async () => ({ ok: true, value: 'not-merged' }) } as never;

  it('names the declared base and the home of a plan on the default branch', async () => {
    const { repo } = fixture();
    const context = contextOf(repo);
    const refs = refsGit(context);
    expect(await originPlanFor(refs, context, branch)).toMatchObject({ kind: 'named', base: declared });
    expect(await originPlanHome(refs, context, 'based', branch)).toBe('');
  });

  it('counts no work for a branch on integration/x that holds only its claim', async () => {
    const { repo, seed } = fixture();
    git(seed, 'checkout', '-qb', branch, `origin/${declared}`);
    git(seed, 'commit', '-q', '--allow-empty', '-m', `plot: claim ${branch}`);
    git(seed, 'push', '-q', 'origin', branch);
    const out = await deskFromOrigin({ opts: { repoRoot: repo, scriptsDir: scriptDir }, branch, host: noPr } as never);
    expect(out).toMatchObject({ kind: 'refused', reason: 'no-work' });
  });

  it('cuts the desk at the branch tip and records the declared base for a branch with work on integration/x', async () => {
    const { repo, seed } = fixture();
    git(seed, 'checkout', '-qb', branch, `origin/${declared}`);
    git(seed, 'commit', '-q', '--allow-empty', '-m', `plot: claim ${branch}`);
    git(seed, 'commit', '-q', '--allow-empty', '-m', 'plot: the work');
    git(seed, 'push', '-q', 'origin', branch);
    const out = await deskFromOrigin({ opts: { repoRoot: repo, scriptsDir: scriptDir }, branch, host: noPr } as never);
    expect(out).toMatchObject({ kind: 'cut', base: declared });
  });
});
