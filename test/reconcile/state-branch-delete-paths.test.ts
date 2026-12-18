// A declared `State branch` gets no deletion command from the reconcile scan.
//
// The state branch is merged into the default branch by the sync and is often a
// squash-merged or contained ref, which is the shape a sweep deletes. The test
// declares the key, makes the state branch look finished, and asserts the scan
// proposes no deletion for it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restPullsAsPrList } from './rest-pulls-shim.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const reconcileScan = path.join(scripts, 'plot-reconcile-scan.sh');

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

const made: string[] = [];
after(() => { for (const t of made) fs.rmSync(t, { recursive: true, force: true }); });

const STATE = 'plot/state';

/** A repo with an origin, a plan naming the state branch, and the state branch on both sides. */
const makeRepo = (planBody: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-state-delete-'));
  made.push(tmp);
  const origin = path.join(tmp, 'origin.git');
  const repo = path.join(tmp, 'repo');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(repo, 'docs', 'plans', 'active'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'),
    `# Repo\n\n## Plot Config\n\n- **Active index:** docs/plans/active/\n- **State branch:** ${STATE}\n`);
  fs.writeFileSync(path.join(repo, 'docs', 'plans', '2026-11-08-a-plan.md'), planBody);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'init');
  git(repo, 'push', '-q', 'origin', 'main');
  // The state branch carries a commit of its own that main took by squash.
  git(repo, 'checkout', '-q', '-b', STATE);
  fs.writeFileSync(path.join(repo, 'record.txt'), 'a record\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'a record');
  git(repo, 'push', '-q', 'origin', STATE);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'fetch', '-q', 'origin');
  return { tmp, repo, origin };
};

/** A `gh` that reports a merged PR for every head and an empty open list. */
const stubGh = (tmp: string) => {
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const gh = path.join(bin, 'gh');
  fs.writeFileSync(gh, `#!/usr/bin/env node
const argv = process.argv.slice(2);
${restPullsAsPrList}
if (argv[0] !== 'pr' || argv[1] !== 'list') process.exit(1);
const si = argv.indexOf('--state');
const state = si === -1 ? 'open' : argv[si + 1];
const hi = argv.indexOf('--head');
const head = hi === -1 ? '${STATE}' : argv[hi + 1];
const row = { number: 7, state: 'closed', mergedAt: '2026-11-08T08:00:00Z', headRefName: head, open: false };
process.stdout.write(JSON.stringify(state === 'open' ? [] : [row]));
`);
  fs.chmodSync(gh, 0o755);
  return bin;
};

const envWith = (bin: string) => {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  delete env.PLOT_REPO_ROOT;
  delete env.PLOT_UNATTENDED;
  return env;
};

test('plot-reconcile-scan lists no deletion candidate for the state branch', () => {
  const { tmp, repo } = makeRepo('# A plan\n');
  git(repo, 'merge', '-q', '--no-edit', STATE);
  git(repo, 'push', '-q', 'origin', 'main');
  const out = execFileSync('bash', [reconcileScan], { encoding: 'utf8', cwd: repo, env: envWith(stubGh(tmp)) });
  assert.doesNotMatch(out, /git push origin --delete plot\/state/, `the scan proposes deleting the state branch:\n${out}`);
  assert.doesNotMatch(out, /git branch -D plot\/state/, `the scan proposes deleting the local state branch:\n${out}`);
});

