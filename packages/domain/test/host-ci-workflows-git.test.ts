import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { BitbucketApi } from '../src/adapters/host/bitbucket-api.ts';
import type { GithubApi } from '../src/adapters/host/github-api.ts';
import { gitCiWorkflows } from '../src/adapters/host/host-ci-workflows.ts';
import { hostFixture } from '../src/adapters/host/host-fixture.ts';
import { hostReadsFor } from '../src/adapters/host/host-reads.ts';
import type { Pr } from '../src/entities/pr.ts';
import type { Host } from '../src/ports/host.ts';
import type { HostAnswer } from '../src/ports/scripts.ts';
import { unaskable } from '../src/port-result.ts';
import { handMergeAt, type HandMergePorts } from '../src/workflows/hand-merge.ts';
import { tempDirs } from './fixtures/temp-dirs.ts';

const tempDir = tempDirs();

const HEAD = 'a'.repeat(40);
const MAIN = 'c'.repeat(40);

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();

/** Commits `files` in `repo` and pushes `main` to origin. */
const pushFiles = (repo: string, files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'files');
  git(repo, 'push', '-q', 'origin', 'main');
};

/**
 * A local bare origin whose `main` holds `files`, a clone of it, and a second
 * clone that pushes to the same origin.
 */
const sandbox = (files: Record<string, string>): { clone: string; writer: string } => {
  const base = tempDir('plot-ci-workflows-git-');
  const origin = path.join(base, 'origin.git');
  const writer = path.join(base, 'writer');
  const clone = path.join(base, 'clone');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'init', '-q', '-b', 'main', writer);
  git(writer, 'remote', 'add', 'origin', origin);
  pushFiles(writer, { 'README.md': '# fixture\n', ...files });
  git(base, 'clone', '-q', origin, clone);
  return { clone, writer };
};

/** A shell `Host` whose workflow read answers `unaskable`, as `hostShell`'s does. */
const shellOf = (): Host => ({ ...hostFixture({}), ciWorkflows: async () => unaskable() });

const contextOf = (repoRoot: string) => ({ repoRoot, scriptDir: path.join(repoRoot, 'scripts') });

/** The `Host` `hostReadsFor` composes where `PLOT_HOST_TRANSPORT=shell` keeps the shell. */
const shellHostIn = async (repoRoot: string, backend: string | null): Promise<Host> => {
  const reads = await hostReadsFor(contextOf(repoRoot), { backend, ci: '' }, {
    env: { PLOT_HOST_TRANSPORT: 'shell' },
    shell: shellOf(),
  });
  expect(reads.choice.transport).toBe('shell');
  return reads.host;
};

const pr = (checks: Pr['checks']): Pr => ({
  number: 7, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks, ciChecks: checks, failingChecks: [],
  url: '', author: '', headSha: HEAD, checksSha: HEAD,
});

const said = (stdout: string): HostAnswer => ({ answer: 'answered', stdout, stderr: '' });

/**
 * Runs `handMergeAt` as a person over a PR and a default branch whose checks
 * read `none`, an empty `CI` key, and the composed host's `ciWorkflows`.
 */
const mergeOver = async (host: Host) => {
  const calls: string[][] = [];
  const ports = {
    host: {
      backend: async () => ({ ok: true, value: 'github' }),
      prState: async () => ({ ok: true, value: pr('none') }),
      prReview: async () => ({ ok: false, why: 'unaskable' }),
      reviewWriter: async () => ({ ok: true, value: '' }),
      ciWorkflows: (branch: string) => host.ciWorkflows(branch),
    },
    scripts: {
      config: async () => ({ ok: true, value: '' }),
      hostSaid: async (args: readonly string[]) => {
        calls.push([...args]);
        if (args[0] === 'default-branch') return said('main\n');
        if (args[0] === 'branch-checks') return said(JSON.stringify({ sha: MAIN, checks: 'none' }));
        return said('');
      },
    },
    prHold: { read: async () => ({ ok: true, value: { kind: 'absent' } }) },
    caller: 'person',
  } as unknown as HandMergePorts;
  const out = await handMergeAt(ports, 7, HEAD);
  return { out, merges: calls.filter((call) => call[0] === 'pr-merge') };
};

describe('the shell host reads the workflows from git on github', () => {
  it('answers [] for a default branch with no workflow file, and the merge rests on the host protection', async () => {
    const { clone } = sandbox({});
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: [] });
    const { out, merges } = await mergeOver(host);
    expect(out).toMatchObject({ merged: true, pr: 7, gate: 'host-protection' });
    expect(merges).toEqual([['pr-merge', '7', '--match-head', HEAD]]);
  });

  it('answers the workflow file on the default branch, and the merge refuses a PR with no checks', async () => {
    const { clone } = sandbox({ '.github/workflows/ci.yml': 'on: push\n' });
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/ci.yml'] });
    const { out, merges } = await mergeOver(host);
    expect(out).toMatchObject({ merged: false });
    expect(merges).toEqual([]);
  });

  it('answers the .yml and .yaml files directly under .github/workflows, sorted', async () => {
    const { clone } = sandbox({
      '.github/workflows/z.yaml': 'on: push\n',
      '.github/workflows/a.yml': 'on: push\n',
      '.github/workflows/notes.md': '# notes\n',
      '.github/workflows/nested/deep.yml': 'on: push\n',
      'bitbucket-pipelines.yml': 'pipelines: {}\n',
    });
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/a.yml', '.github/workflows/z.yaml'] });
  });

  it('answers the root workflow file where the repository root is a subdirectory, and the merge refuses a PR with no checks', async () => {
    const { clone } = sandbox({ '.github/workflows/ci.yml': 'on: push\n', 'packages/app/index.ts': 'export {};\n' });
    const host = await shellHostIn(path.join(clone, 'packages', 'app'), 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/ci.yml'] });
    const { out, merges } = await mergeOver(host);
    expect(out).toMatchObject({ merged: false });
    expect(merges).toEqual([]);
  });

  it('finds a workflow committed on origin after the clone last fetched', async () => {
    const { clone, writer } = sandbox({});
    pushFiles(writer, { '.github/workflows/ci.yml': 'on: push\n' });
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/ci.yml'] });
  });
});

describe('the shell host reads the workflows from git on bitbucket', () => {
  it('answers the pipelines file at the root', async () => {
    const { clone } = sandbox({ 'bitbucket-pipelines.yml': 'pipelines: {}\n' });
    const host = await shellHostIn(clone, 'bitbucket');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['bitbucket-pipelines.yml'] });
  });

  it('answers the root pipelines file where the repository root is a subdirectory', async () => {
    const { clone } = sandbox({ 'bitbucket-pipelines.yml': 'pipelines: {}\n', 'packages/app/index.ts': 'export {};\n' });
    const host = await shellHostIn(path.join(clone, 'packages', 'app'), 'bitbucket');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: ['bitbucket-pipelines.yml'] });
  });

  it('answers [] without it, and a GitHub workflow file does not count', async () => {
    const { clone } = sandbox({ '.github/workflows/ci.yml': 'on: push\n', 'ci/bitbucket-pipelines.yml': 'pipelines: {}\n' });
    const host = await shellHostIn(clone, 'bitbucket');
    expect(await host.ciWorkflows('main')).toEqual({ ok: true, value: [] });
  });
});

describe('the git read keeps the refusal where it cannot answer', () => {
  it('reads failed for a branch origin does not hold', async () => {
    const { clone } = sandbox({});
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('no-such-branch')).toEqual({ ok: false, why: 'failed' });
  });

  it('reads failed where the fetch fails, even with a stale ref that holds no workflow', async () => {
    const { clone } = sandbox({});
    git(clone, 'remote', 'set-url', 'origin', path.join(clone, 'gone.git'));
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: false, why: 'failed' });
    expect(host.lastRefusal()).toMatchObject({ kind: 'failed' });
    const { out, merges } = await mergeOver(host);
    expect(out).toMatchObject({ merged: false });
    expect(merges).toEqual([]);
  });

  it.each([['gitlab'], [null]])('reads unaskable for the backend word %s and runs no git command', async (backend) => {
    const ran: string[] = [];
    const reader = gitCiWorkflows(contextOf('/nonexistent'), backend, {
      fetch: async () => {
        ran.push('fetch');
        return { ok: true, value: undefined };
      },
      refs: {
        listBlobs: async () => {
          ran.push('listBlobs');
          return { ok: true, value: [] };
        },
        entriesAt: async () => {
          ran.push('entriesAt');
          return { ok: true, value: {} };
        },
      },
    });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: false, why: 'unaskable' });
    expect(ran).toEqual([]);
  });

  it.each([[''], ['-main'], ['main:other']])('reads failed for the branch name %j', async (branch) => {
    const { clone } = sandbox({});
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows(branch)).toEqual({ ok: false, why: 'failed' });
  });
});

describe('hostReadsFor composes the git read at every shell return', () => {
  it('where no GitHub token resolves', async () => {
    const { clone } = sandbox({ '.github/workflows/ci.yml': 'on: push\n' });
    const client = (): GithubApi => ({ tokenSource: async () => null }) as unknown as GithubApi;
    const reads = await hostReadsFor(contextOf(clone), { backend: 'github', ci: '' }, {
      env: {},
      shell: shellOf(),
      origin: async () => null,
      client,
    });
    expect(reads.choice.transport).toBe('shell');
    expect(await reads.host.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/ci.yml'] });
  });

  it('where no Bitbucket credential resolves', async () => {
    const { clone } = sandbox({ 'bitbucket-pipelines.yml': 'pipelines: {}\n' });
    const bitbucketClient = (): BitbucketApi => ({ credentialSource: async () => null }) as unknown as BitbucketApi;
    const reads = await hostReadsFor(contextOf(clone), { backend: 'bitbucket', ci: '' }, {
      env: {},
      shell: shellOf(),
      origin: async () => null,
      bitbucketClient,
    });
    expect(reads.choice.transport).toBe('shell');
    expect(await reads.host.ciWorkflows('main')).toEqual({ ok: true, value: ['bitbucket-pipelines.yml'] });
  });
});
