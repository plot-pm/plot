// `docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md`,
// slice `feature/a-slice-record-lands-in-the-planning-repository`.
//
// A code repository whose `Plan source` names a planning clone books a slice's
// PR reference in the planning repository, and in no file of the code
// repository. Both origins carry scp-style URLs
// (`plans.invalid:acme/plans.git`) so that `repoOfRemote` reads `owner/repo`
// from them; `GIT_SSH_COMMAND` points at a script that serves those paths from
// local bare repositories, so fetch and push are real.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const recordPr = path.join(scripts, 'plot-record-pr.sh');

const temps: string[] = [];
after(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true, maxRetries: 3 });
});

const PLAN_NAME = '2099-01-01-sourced.md';
const BRANCH = 'feature/sourced-slice';

const planBody = (state: string) =>
  `# Sourced\n\n## Status\n\n- **State:** ${state}\n- **Started:**\n\n## Slices\n\n### Fix\n\n- \`${BRANCH}\` — acme/code: do the thing\n`;

/** Runs git with the estate's fake ssh transport. */
const gitIn = (env: NodeJS.ProcessEnv) => (cwd: string, ...args: readonly string[]) => execFileSync('git', args, { encoding: 'utf8', cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Two bare repositories served over a fake ssh transport: `acme/plans`, holding
 * one Approved plan that names the branch, and `acme/code`, holding a FINISHED
 * plan that names the same branch. The planning clone sits at `plans`, the
 * code repository at `code`, and the desk is a worktree of `code` on the branch.
 */
const makeEstate = (label: string, { stateBranch = '', source }: { stateBranch?: string; source?: string } = {}) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-planclone-${label}-`)));
  temps.push(tmp);
  const srv = path.join(tmp, 'srv');
  fs.mkdirSync(path.join(srv, 'acme'), { recursive: true });
  const ssh = path.join(tmp, 'ssh.sh');
  fs.writeFileSync(ssh, `#!/bin/sh\nfor a; do last=$a; done\ncd "${srv}" && exec sh -c "$last"\n`);
  fs.chmodSync(ssh, 0o755);
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_SSH_COMMAND: ssh };
  delete env.PLOT_REPO_ROOT;
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_MAIN_CHECKOUT_WRITER;
  const git = gitIn(env);

  const plansBare = path.join(srv, 'acme', 'plans.git');
  const codeBare = path.join(srv, 'acme', 'code.git');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', plansBare);
  git(tmp, 'init', '--bare', '-q', '-b', 'main', codeBare);

  const seed = (dir: string, url: string, files: Record<string, string>) => {
    git(tmp, 'clone', '-q', url, dir);
    git(dir, 'config', 'user.email', 'test@example.invalid');
    git(dir, 'config', 'user.name', 'Plot Test');
    git(dir, 'config', 'commit.gpgsign', 'false');
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'init');
    git(dir, 'push', '-q', 'origin', 'HEAD:main');
    git(dir, 'remote', 'set-head', 'origin', 'main');
  };

  const plans = path.join(tmp, 'plans');
  seed(plans, 'plans.invalid:acme/plans.git', {
    'CLAUDE.md': `# Plans\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n${stateBranch ? `- **State branch:** ${stateBranch}\n` : ''}`,
    [`docs/plans/${PLAN_NAME}`]: planBody('Approved'),
  });

  const code = path.join(tmp, 'code');
  seed(code, 'code.invalid:acme/code.git', {
    'CLAUDE.md': `# Code\n\n## Plot Config\n\n- **Plan source:** ${source ?? plans}\n`,
    [`docs/plans/${PLAN_NAME}`]: planBody('Released'),
  });

  const desk = path.join(tmp, 'desks', BRANCH.replace(/\//g, '-'));
  git(code, 'worktree', 'add', '-q', '-b', BRANCH, desk, 'origin/main');

  /** The file at `ref:file` in a fresh read of a bare repository, or null. */
  const show = (bare: string, ref: string, file: string) => {
    try {
      return git(tmp, '--git-dir', bare, 'show', `${ref}:${file}`);
    } catch {
      return null;
    }
  };
  return { tmp, env, git, plans, plansBare, code, codeBare, desk, show };
};

test('plot-record-pr.sh: a source plan records the long reference in the planning repository', () => {
  const e = makeEstate('record');
  const codeBefore = e.git(e.tmp, '--git-dir', e.codeBare, 'rev-parse', 'main').trim();
  const out = execFileSync('bash', [recordPr, BRANCH, '4242'], { cwd: e.desk, encoding: 'utf8', env: e.env, stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /push: clean/);

  const plan = e.show(e.plansBare, 'main', `docs/plans/${PLAN_NAME}`);
  assert.ok(plan !== null, 'the plan reads on the planning repository’s main');
  assert.match(plan, /do the thing → acme\/code#4242/);
  assert.doesNotMatch(plan, /→ #4242/);
  assert.match(e.git(e.tmp, '--git-dir', e.plansBare, 'log', '-1', '--format=%s', 'main'), /record PR acme\/code#4242/);
  assert.equal(e.git(e.tmp, '--git-dir', e.codeBare, 'rev-parse', 'main').trim(), codeBefore, 'the code repository must take no push');

  assert.throws(
    () => execFileSync('bash', [recordPr, BRANCH, '4243'], { cwd: e.desk, encoding: 'utf8', env: e.env, stdio: ['ignore', 'pipe', 'pipe'] }),
    (err) => /already/.test(String(execFailure(err).stderr) + String(execFailure(err).stdout)),
  );
});
