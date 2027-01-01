import { describe, expect, it } from 'vitest';

import { bitbucketCiWorkflows, githubCiWorkflows, hostWithCiWorkflows } from '../src/adapters/host/host-ci-workflows.ts';
import { hostFixture } from '../src/adapters/host/host-fixture.ts';
import { hostShell } from '../src/adapters/host/host-shell.ts';

const refusal = { kind: 'failed', said: 'HTTP 502' } as const;

const reply = (status: number, body: unknown) => ({ status, headers: {}, body });

const github = (answer: unknown, slug: string | null = 'o/r') => {
  const paths: string[] = [];
  const reader = githubCiWorkflows({
    origin: { host: 'github.com', slug },
    request: async (request: { path: string }) => {
      paths.push(request.path);
      return answer;
    },
  } as never);
  return { reader, paths };
};

const bitbucket = (answer: unknown) => {
  const paths: string[] = [];
  const reader = bitbucketCiWorkflows({
    request: async (request: { path: string }) => {
      paths.push(request.path);
      return answer;
    },
  } as never);
  return { reader, paths };
};

describe('githubCiWorkflows', () => {
  it('lists the yml and yaml files of .github/workflows on the branch', async () => {
    const body = [
      { type: 'file', path: '.github/workflows/z.yaml' },
      { type: 'file', path: '.github/workflows/ci.yml' },
      { type: 'file', path: '.github/workflows/README.md' },
      { type: 'dir', path: '.github/workflows/shared.yml' },
    ];
    const { reader, paths } = github({ ok: true, reply: reply(200, body) });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: ['.github/workflows/ci.yml', '.github/workflows/z.yaml'] });
    expect(paths).toEqual(['/repos/o/r/contents/.github/workflows?ref=main']);
  });

  it('reads a 404 Not Found as no workflow directory', async () => {
    const { reader } = github({ ok: false, refusal, reply: reply(404, { message: 'Not Found' }) });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: [] });
    expect(reader.lastRefusal()).toBeNull();
  });

  it('reads an unknown ref, a refusal, a body that is not a list and a missing slug as failed, never as empty', async () => {
    const unknownRef = github({ ok: false, refusal, reply: reply(404, { message: 'No commit found for the ref main' }) }).reader;
    expect((await unknownRef.ciWorkflows('main')).ok).toBe(false);
    expect(unknownRef.lastRefusal()).toEqual(refusal);
    expect((await github({ ok: false, refusal, reply: null }).reader.ciWorkflows('main')).ok).toBe(false);
    expect((await github({ ok: true, reply: reply(200, { type: 'file' }) }).reader.ciWorkflows('main')).ok).toBe(false);
    expect((await github({ ok: true, reply: reply(200, []) }, null).reader.ciWorkflows('main')).ok).toBe(false);
  });
});

describe('githubCiWorkflows names every failure', () => {
  it('reads failed with a reason and a refusal for an origin with no slug', async () => {
    const { reader, paths } = github({ ok: true, reply: reply(200, []) }, null);
    expect(await reader.ciWorkflows('main')).toEqual({ ok: false, why: 'failed', reason: 'the origin has no repository slug' });
    expect(reader.lastRefusal()).toEqual({ kind: 'failed', said: 'the origin has no repository slug' });
    expect(paths).toEqual([]);
  });

  it('reads failed with a reason and a refusal for a contents reply that is an object', async () => {
    const { reader } = github({ ok: true, reply: reply(200, { type: 'file' }) });
    const said = 'the contents reply for .github/workflows at main was not a list';
    expect(await reader.ciWorkflows('main')).toEqual({ ok: false, why: 'failed', reason: said });
    expect(reader.lastRefusal()).toEqual({ kind: 'failed', said });
  });

  it("reads a refused request as failed with the host's said", async () => {
    const { reader } = github({ ok: false, refusal, reply: null });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: false, why: 'failed', reason: 'HTTP 502' });
    expect(reader.lastRefusal()).toEqual(refusal);
  });

  it('clears the refusal on the next read that answers', async () => {
    let answer: unknown = { ok: true, reply: reply(200, {}) };
    const reader = githubCiWorkflows({ origin: { host: 'github.com', slug: 'o/r' }, request: async () => answer } as never);
    await reader.ciWorkflows('main');
    expect(reader.lastRefusal()).not.toBeNull();
    answer = { ok: true, reply: reply(200, []) };
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: [] });
    expect(reader.lastRefusal()).toBeNull();
  });
});

describe('bitbucketCiWorkflows', () => {
  it("reads a refused request as failed with the host's said as its reason", async () => {
    const { reader } = bitbucket({ ok: false, refusal, reply: null });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: false, why: 'failed', reason: 'HTTP 502' });
    expect(reader.lastRefusal()).toEqual(refusal);
  });

  it('reads bitbucket-pipelines.yml on the branch', async () => {
    const { reader, paths } = bitbucket({ ok: true, reply: reply(200, { path: 'bitbucket-pipelines.yml' }) });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: ['bitbucket-pipelines.yml'] });
    expect(paths).toEqual(['/repositories/{ws}/{repo}/src/main/bitbucket-pipelines.yml?format=meta']);
  });

  it('reads a 404 naming no such file as no pipeline', async () => {
    const { reader } = bitbucket({ ok: false, refusal, reply: reply(404, { type: 'error', error: { message: 'No such file or directory: bitbucket-pipelines.yml' } }) });
    expect(await reader.ciWorkflows('main')).toEqual({ ok: true, value: [] });
  });

  it('reads another 404 and a refusal as failed, never as empty', async () => {
    const unknownBranch = bitbucket({ ok: false, refusal, reply: reply(404, { type: 'error', error: { message: 'Commit not found' } }) }).reader;
    expect((await unknownBranch.ciWorkflows('main')).ok).toBe(false);
    expect(unknownBranch.lastRefusal()).toEqual(refusal);
    expect((await bitbucket({ ok: false, refusal, reply: null }).reader.ciWorkflows('main')).ok).toBe(false);
  });
});

describe('hostWithCiWorkflows', () => {
  it('answers ciWorkflows from the reader and reports its refusal only after that read', async () => {
    const { reader } = github({ ok: false, refusal, reply: null });
    const host = hostWithCiWorkflows(hostFixture({}), reader);
    expect((await host.ciWorkflows('main')).ok).toBe(false);
    expect(host.lastRefusal()).toEqual(refusal);
    await host.backend();
    expect(host.lastRefusal()).toBeNull();
  });
});

describe('the shell host and the fixture', () => {
  it('the shell cannot be asked for workflow files', async () => {
    const read = await hostShell({ repoRoot: '/nowhere', scriptDir: '/nowhere' }).ciWorkflows('main');
    expect(read).toMatchObject({ ok: false, why: 'unaskable' });
  });

  it('the fixture answers its workflow files, and a failed read where it names none', async () => {
    expect(await hostFixture({ ciWorkflows: [] }).ciWorkflows('main')).toEqual({ ok: true, value: [] });
    expect((await hostFixture({}).ciWorkflows('main')).ok).toBe(false);
  });
});
