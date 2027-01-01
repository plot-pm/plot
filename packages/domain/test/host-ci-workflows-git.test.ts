import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { BitbucketApi } from '../src/adapters/host/bitbucket-api.ts';
import type { GithubApi } from '../src/adapters/host/github-api.ts';
import { gitCiWorkflows, type GitCiWorkflowsReads } from '../src/adapters/host/host-ci-workflows.ts';
import { hostFixture } from '../src/adapters/host/host-fixture.ts';
import { hostReadsFor } from '../src/adapters/host/host-reads.ts';
import type { Pr } from '../src/entities/pr.ts';
import type { Host } from '../src/ports/host.ts';
import type { HostAnswer } from '../src/ports/scripts.ts';
import { answered, failed, unaskable } from '../src/port-result.ts';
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
    expect(await host.ciWorkflows('no-such-branch')).toEqual({ ok: false, why: 'failed', reason: 'git fetch origin no-such-branch did not complete' });
  });

  it('reads failed where the fetch fails, even with a stale ref that holds no workflow', async () => {
    const { clone } = sandbox({});
    git(clone, 'remote', 'set-url', 'origin', path.join(clone, 'gone.git'));
    const host = await shellHostIn(clone, 'github');
    expect(await host.ciWorkflows('main')).toEqual({ ok: false, why: 'failed', reason: 'git fetch origin main did not complete' });
    expect(host.lastRefusal()).toEqual({ kind: 'failed', said: 'git fetch origin main did not complete' });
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
    expect(await host.ciWorkflows(branch)).toMatchObject({ ok: false, why: 'failed' });
  });
});

/** A git reader over injected reads that records every call. */
const injected = (backend: string, overrides: Partial<{ fetch: GitCiWorkflowsReads['fetch']; listBlobs: GitCiWorkflowsReads['refs']['listBlobs']; entriesAt: GitCiWorkflowsReads['refs']['entriesAt'] }> = {}) => {
  const ran: string[] = [];
  const reader = gitCiWorkflows(contextOf('/nonexistent'), backend, {
    fetch: async (...args) => {
      ran.push('fetch');
      return overrides.fetch ? overrides.fetch(...args) : answered(undefined);
    },
    refs: {
      listBlobs: async (...args) => {
        ran.push('listBlobs');
        return overrides.listBlobs ? overrides.listBlobs(...args) : answered([]);
      },
      entriesAt: async (...args) => {
        ran.push('entriesAt');
        return overrides.entriesAt ? overrides.entriesAt(...args) : answered({});
      },
    },
  });
  return { reader, ran };
};

describe('every failed git read names its cause', () => {
  it('names the tree read and the ref where entriesAt fails on bitbucket', async () => {
    const { reader } = injected('bitbucket', { entriesAt: async () => failed('ls-tree exited 128') });
    const out = await reader.ciWorkflows('main');
    expect(out).toMatchObject({ ok: false, why: 'failed' });
    const refusal = reader.lastRefusal();
    expect(refusal).toMatchObject({ kind: 'failed' });
    expect(refusal?.said).toContain('refs/remotes/origin/main');
    expect(refusal?.said).toContain('bitbucket-pipelines.yml');
    expect(refusal?.said).toContain('ls-tree exited 128');
    expect(out).toEqual({ ok: false, why: 'failed', reason: refusal?.said });
  });

  it('names the tree read and the ref where listBlobs fails on github', async () => {
    const { reader } = injected('github', { listBlobs: async () => failed() });
    const out = await reader.ciWorkflows('main');
    expect(reader.lastRefusal()).toEqual({ kind: 'failed', said: 'the tree read of .github/workflows at refs/remotes/origin/main failed' });
    expect(out).toEqual({ ok: false, why: 'failed', reason: 'the tree read of .github/workflows at refs/remotes/origin/main failed' });
  });

  it.each([[''], ['-x'], ['a:b'], ['ma*n'], ['a..b'], ['a b'], ['x.lock']])('refuses the branch name %j before any fetch, quoting it', async (branch) => {
    const { reader, ran } = injected('github');
    const out = await reader.ciWorkflows(branch);
    const said = `the branch name '${branch}' is not a ref name`;
    expect(out).toEqual({ ok: false, why: 'failed', reason: said });
    expect(reader.lastRefusal()).toEqual({ kind: 'failed', said });
    expect(ran).toEqual([]);
  });

  it('clears the refusal on the next read that answers', async () => {
    const { reader } = injected('github');
    await reader.ciWorkflows('ma*n');
    expect(reader.lastRefusal()).not.toBeNull();
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: [] });
    expect(reader.lastRefusal()).toBeNull();
  });

  it('names the missing top level in a bare clone, where the fetch succeeds', async () => {
    const { clone } = sandbox({});
    const bare = path.join(path.dirname(clone), 'bare.git');
    git(path.dirname(clone), 'clone', '-q', '--bare', path.join(path.dirname(clone), 'origin.git'), bare);
    const reader = gitCiWorkflows(contextOf(bare), 'github');
    expect(await reader.ciWorkflows('main')).toEqual({
      ok: false,
      why: 'failed',
      reason: 'the tree read of .github/workflows at refs/remotes/origin/main failed: the checkout has no top level',
    });
    expect(reader.lastRefusal()?.said).toContain('the checkout has no top level');
    expect(git(bare, 'rev-parse', 'refs/remotes/origin/main')).toMatch(/^[0-9a-f]{40}$/);
  });

  it("leaves the remote-tracking refs where they were for the name 'ma*'", async () => {
    const { clone, writer } = sandbox({});
    git(writer, 'push', '-q', 'origin', 'main:maint');
    git(clone, 'fetch', '-q', 'origin');
    const before = { main: git(clone, 'rev-parse', 'refs/remotes/origin/main'), maint: git(clone, 'rev-parse', 'refs/remotes/origin/maint') };
    pushFiles(writer, { 'next.md': 'next\n' });
    git(writer, 'push', '-q', 'origin', 'main:maint');
    expect(git(writer, 'rev-parse', 'HEAD')).not.toBe(before.main);
    const reader = gitCiWorkflows(contextOf(clone), 'github');
    expect(await reader.ciWorkflows('ma*')).toMatchObject({ ok: false, why: 'failed' });
    expect(git(clone, 'rev-parse', 'refs/remotes/origin/main')).toBe(before.main);
    expect(git(clone, 'rev-parse', 'refs/remotes/origin/maint')).toBe(before.maint);
  });
});

describe('handMergeAt carries the failed workflow read into the refusal', () => {
  it("passes the reason of failed('x') as ciUnread", async () => {
    const host: Host = { ...hostFixture({}), ciWorkflows: async () => failed('x') };
    const { out, merges } = await mergeOver(host);
    expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(out.merged ? '' : out.detail).toContain('The CI workflow read failed: x.');
    expect(merges).toEqual([]);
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
