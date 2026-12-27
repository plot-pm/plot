import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Pr } from '@plot-pm/domain';
import { answered } from '@plot-pm/domain';
import {
  handMergeAt as realHandMergeAt,
  hostProtectionLine,
  type HandMergePorts,
  type HandMergeResult,
} from '@plot-pm/domain/workflows/hand-merge';

import { removeTree } from '../rm-tree.ts';

/**
 * `plot-ask merge` composes the reading "the repository declares no CI".
 *
 * The entry's `handMergeAt` is replaced so the test captures the ports
 * `handMergePortsFor` composes; the domain's real `handMergeAt` then runs over
 * them. Only the PR reads and `plot-host.sh`'s answers are stubbed: the `CI`
 * key reads from the fixture's `CLAUDE.md` through the captured script port,
 * and the workflow files read through the captured host from a stub GitHub API,
 * or from git where `PLOT_HOST_TRANSPORT=shell` keeps the shell host.
 * Ports that never composed the reading would refuse the no-CI case.
 */

const captured: HandMergePorts[] = [];
const outcome: { next: HandMergeResult | null } = { next: null };
vi.mock('../../src/server/entry/merge.ts', () => ({
  hostProtectionLine,
  handMergeAt: vi.fn(async (ports: HandMergePorts) => {
    captured.push(ports);
    return outcome.next ?? { merged: false, reason: 'host-refused', detail: 'stubbed' };
  }),
}));

const { run } = await import('../../src/server/entry/main.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const HEAD = 'a'.repeat(40);
const MAIN = 'c'.repeat(40);

const ENV_NAMES = ['PLOT_REPO_ROOT', 'PLOT_SCRIPTS_DIR', 'GITHUB_API_URL', 'GH_TOKEN', 'PLOT_HOST_TRANSPORT', 'PLOT_HOST'] as const;
const savedEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
const made: string[] = [];
let server: http.Server | null = null;

afterEach(async () => {
  captured.splice(0);
  outcome.next = null;
  for (const name of ENV_NAMES) {
    const value = savedEnv[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of made.splice(0)) removeTree(dir);
  if (server !== null) await new Promise<void>((done) => server?.close(() => done()));
  server = null;
});

beforeEach(() => {
  delete process.env.PLOT_HOST_TRANSPORT;
  delete process.env.PLOT_HOST;
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

/** A clone on GitHub with `CI` set to `ci`, whose `origin` holds `main` at one commit. */
const repoWith = (ci: string): string => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-merge-no-ci-'));
  made.push(base);
  const origin = path.join(base, 'origin.git');
  const repoRoot = path.join(base, 'repo');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'init', '-q', '-b', 'main', repoRoot);
  git(repoRoot, 'remote', 'add', 'origin', origin);
  const keys = ['- **Git host:** github', ...(ci === '' ? [] : [`- **CI:** ${ci}`])];
  fs.writeFileSync(path.join(repoRoot, 'CLAUDE.md'), `# Fixture\n\n## Plot Config\n\n${keys.join('\n')}\n`);
  git(repoRoot, 'add', 'CLAUDE.md');
  git(repoRoot, 'commit', '-q', '-m', 'one');
  git(repoRoot, 'push', '-q', 'origin', 'main');
  return repoRoot;
};

/** A stub GitHub API whose `contents/.github/workflows` answers `workflows`, or 404 where null, or 502 where `failing`. */
const stubApi = async (workflows: string[] | null | 'failing'): Promise<string[]> => {
  const asked: string[] = [];
  server = http.createServer((req, res) => {
    asked.push(req.url ?? '');
    res.setHeader('content-type', 'application/json');
    if (!/\/contents\/\.github\/workflows\?ref=main$/.test(req.url ?? '')) {
      res.statusCode = 404;
      res.end(JSON.stringify({ message: 'unexpected' }));
    } else if (workflows === 'failing') {
      res.statusCode = 502;
      res.end(JSON.stringify({ message: 'Bad Gateway' }));
    } else if (workflows === null) {
      res.statusCode = 404;
      res.end(JSON.stringify({ message: 'Not Found' }));
    } else {
      res.end(JSON.stringify(workflows.map((name) => ({ type: 'file', path: `.github/workflows/${name}` }))));
    }
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', () => done()));
  process.env.GITHUB_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.GH_TOKEN = 'test-token';
  return asked;
};

const pr = (checks: Pr['checks']): Pr => ({
  number: 4, repo: '', head: 'feature/adopt', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks, ciChecks: checks, failingChecks: [],
  url: '', author: '', headSha: HEAD, checksSha: HEAD,
});

/** Composes the ports through `plot-ask merge` in `repoRoot`. */
const composedIn = async (repoRoot: string): Promise<HandMergePorts> => {
  process.env.PLOT_REPO_ROOT = repoRoot;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  expect(await run(['merge', '4', HEAD], HERE, vi.fn())).toBe(1);
  return captured[0]!;
};

/**
 * Runs the domain's `handMergeAt` over the composed ports as a person. The
 * PR reads and `plot-host.sh` are stubbed; `ciWorkflows` and `config` are the
 * composed ones.
 */
const mergeOver = async (ports: HandMergePorts, prChecks: Pr['checks'], mainChecks: string) => {
  const calls: string[][] = [];
  const out = await realHandMergeAt(
    {
      ...ports,
      caller: 'person',
      host: {
        backend: async () => answered('github'),
        prState: async () => answered(pr(prChecks)),
        prReview: async () => answered({ sha: HEAD, state: 'success', description: '', time: '', bypass: false }),
        reviewWriter: async () => answered(''),
        ciWorkflows: (branch: string) => ports.host.ciWorkflows(branch),
      } as unknown as HandMergePorts['host'],
      scripts: {
        config: (key: string, fallback: string) => ports.scripts.config(key, fallback),
        hostSaid: async (args: string[]) => {
          if (args[0] === 'default-branch') return { answer: 'answered', stdout: 'main\n', stderr: '', said: '' };
          if (args[0] === 'branch-checks') return { answer: 'answered', stdout: JSON.stringify({ sha: MAIN, checks: mainChecks }), stderr: '', said: '' };
          calls.push(args);
          return { answer: 'answered', stdout: '', stderr: '', said: '' };
        },
      } as unknown as HandMergePorts['scripts'],
    },
    4,
    HEAD,
  );
  return { out, merges: calls.filter((call) => call[0] === 'pr-merge') };
};

describe('plot-ask merge in a repository with no CI', () => {
  it('merges the adoption PR with no checks over a default branch with no checks, resting on the host protection', async () => {
    const asked = await stubApi(null);
    const ports = await composedIn(repoWith(''));
    const { out, merges } = await mergeOver(ports, 'none', 'none');
    expect(out).toMatchObject({ merged: true, pr: 4, gate: 'host-protection' });
    expect(merges).toEqual([['pr-merge', '4', '--match-head', HEAD]]);
    expect(asked.some((url) => url.endsWith('/contents/.github/workflows?ref=main'))).toBe(true);
  });

  it('merges the PR that adds the first workflow: green on the PR, no checks on the default branch', async () => {
    await stubApi(null);
    const { out } = await mergeOver(await composedIn(repoWith('')), 'green', 'none');
    expect(out).toMatchObject({ merged: true, gate: 'host-protection' });
  });

  it('still refuses failing checks on the PR', async () => {
    await stubApi(null);
    const { out, merges } = await mergeOver(await composedIn(repoWith('')), 'failing', 'none');
    expect(out).toMatchObject({ merged: false, reason: 'checks-failing' });
    expect(merges).toEqual([]);
  });

  it('prints the host protection line beside the JSON result', async () => {
    await stubApi(null);
    const repoRoot = repoWith('');
    process.env.PLOT_REPO_ROOT = repoRoot;
    process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
    outcome.next = { merged: true, pr: 4, sha: HEAD, branch: 'feature/adopt', gate: 'host-protection' };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const write = vi.fn();
    try {
      expect(await run(['merge', '4', HEAD], HERE, write)).toBe(0);
      expect(JSON.parse(String(write.mock.calls[0]?.[0]))).toMatchObject({ merged: true, gate: 'host-protection' });
      expect(stderr.mock.calls.map((call) => String(call[0]))).toContain(`${hostProtectionLine(4)}\n`);
    } finally {
      stderr.mockRestore();
    }
  });
});

describe('plot-ask merge in a repository that declares CI or cannot tell', () => {
  it('refuses no checks on the PR as unaskable where the CI key is set', async () => {
    await stubApi(null);
    const { out, merges } = await mergeOver(await composedIn(repoWith('github-actions')), 'none', 'none');
    expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(out.merged === false && out.detail).toContain('no checks for PR #4');
    expect(merges).toEqual([]);
  });

  it('refuses no checks on the default branch head where a workflow is on the default branch', async () => {
    await stubApi(['ci.yml']);
    const { out } = await mergeOver(await composedIn(repoWith('')), 'green', 'none');
    expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(out.merged === false && out.detail).toContain('no checks on the default branch head');
  });

  it('refuses where the workflow read fails', async () => {
    await stubApi('failing');
    const { out } = await mergeOver(await composedIn(repoWith('')), 'none', 'none');
    expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
  });

  it('refuses where the host reads through the shell and git finds a workflow on the default branch', async () => {
    const asked = await stubApi(null);
    process.env.PLOT_HOST_TRANSPORT = 'shell';
    const repoRoot = repoWith('');
    fs.mkdirSync(path.join(repoRoot, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'on: push\n');
    git(repoRoot, 'add', '-A');
    git(repoRoot, 'commit', '-q', '-m', 'ci');
    git(repoRoot, 'push', '-q', 'origin', 'main');
    const { out, merges } = await mergeOver(await composedIn(repoRoot), 'none', 'none');
    expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(merges).toEqual([]);
    expect(asked.some((url) => url.includes('/contents/.github/workflows'))).toBe(false);
  });
});

describe('plot-ask merge where the host reads through the shell', () => {
  it('reads the workflow files from git and merges in a repository with no CI', async () => {
    const asked = await stubApi(null);
    process.env.PLOT_HOST_TRANSPORT = 'shell';
    const { out, merges } = await mergeOver(await composedIn(repoWith('')), 'none', 'none');
    expect(out).toMatchObject({ merged: true, pr: 4, gate: 'host-protection' });
    expect(merges).toEqual([['pr-merge', '4', '--match-head', HEAD]]);
    expect(asked.some((url) => url.includes('/contents/.github/workflows'))).toBe(false);
  });
});
