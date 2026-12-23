// Contract test: every bundle `plot-reconcile-scan.sh` asks is one the
// repository ships, and every fixed first argument it passes is one that
// bundle answers.
//
// The scan reads a missing or refusing bundle as "not evaluated" and goes on,
// so a section whose question has no answerer prints a note on every run and
// fails nothing. Issue #4307: section 21 asked `plot-reconcile.mjs
// --desk-rows`, which the bundle refused with "is not answered" since 3.1.0.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const scanText = fs.readFileSync(path.join(scripts, 'plot-reconcile-scan.sh'), 'utf8');

/** One `node <bundle> <first argument>` call the scan makes. */
interface BundleCall {
  readonly line: number;
  readonly bundle: string;
  /** The first argument where it is a literal word, or `null` where it is computed. */
  readonly verb: string | null;
}

/** `name="$script_dir/board/<bundle>.mjs"` assignments, so `node "$name"` resolves. */
const bundleVariables = (text: string): ReadonlyMap<string, string> =>
  new Map(
    [...text.matchAll(/^\s*(\w+)="\$script_dir\/board\/([\w.-]+\.mjs)"/gm)].map((m) => [m[1], m[2]] as const),
  );

/** Every `node "$script_dir/board/<bundle>.mjs" …` or `node "$var" …` call whose variable names a bundle. */
const bundleCalls = (text: string): readonly BundleCall[] => {
  const variables = bundleVariables(text);
  return text.split('\n').flatMap((source, i) =>
    [...source.matchAll(/node "(?:\$script_dir\/board\/([\w.-]+\.mjs)|\$(\w+))"(?:[ \t]+(\S+))?/g)].flatMap((m) => {
      const bundle = m[1] ?? variables.get(m[2] ?? '');
      if (bundle === undefined) return [];
      const first = m[3] ?? '';
      const verb = /^[A-Za-z-][\w-]*$/.test(first) ? first : null;
      return [{ line: i + 1, bundle, verb }];
    }),
  );
};

const calls = bundleCalls(scanText);

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-scan-bundles-'));
after(() => fs.rmSync(cwd, { recursive: true, force: true }));

test('the scan asks at least the bundles this test knows it asks', () => {
  const asked = new Set(calls.map((c) => c.bundle));
  for (const name of ['plot-ask.mjs', 'plot-issue-source.mjs', 'plot-release-chain.mjs']) {
    assert.ok(asked.has(name), `the call reader found no call to ${name}; it no longer reads the scan`);
  }
});

test('every bundle the scan asks is shipped under skills/plot/scripts/board/', () => {
  const missing = calls.filter((c) => !fs.existsSync(path.join(scripts, 'board', c.bundle)));
  assert.deepEqual(
    missing.map((c) => `plot-reconcile-scan.sh:${c.line} asks board/${c.bundle}`),
    [],
  );
});

test('every fixed first argument the scan passes is one its bundle answers', () => {
  const asked = new Map(
    calls.filter((c) => c.verb !== null).map((c) => [`${c.bundle} ${c.verb}`, c] as const),
  );
  assert.ok(asked.size > 0, 'the call reader found no fixed first argument');
  const refused = [...asked.values()].flatMap((c) => {
    const r = spawnSync('node', [path.join(scripts, 'board', c.bundle), c.verb ?? ''], {
      cwd,
      input: '',
      encoding: 'utf8',
      timeout: 30_000,
    });
    return /not answered/i.test(r.stderr ?? '')
      ? [`plot-reconcile-scan.sh:${c.line} asks board/${c.bundle} ${c.verb}: ${(r.stderr ?? '').trim()}`]
      : [];
  });
  assert.deepEqual(refused, []);
});

// A worktree under `Worktree root` was section 21's subject. The scan of a
// fixture holding one prints no section 21 and no "could not be asked" line,
// and its footer holds no `desks=` field: a count that can only read 0 reads
// as "no desks have drifted".
let report = '';

const git = (dir: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd: dir });

before(() => {
  const origin = path.join(cwd, 'origin.git');
  const repo = path.join(cwd, 'repo');
  git(cwd, 'init', '--bare', '-q', '-b', 'main', origin);
  git(cwd, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** plans/\n- **Active index:** plans/active/\n'
    + '- **Delivered index:** plans/delivered/\n- **Worktree root:** .worktrees\n');
  fs.mkdirSync(path.join(repo, 'plans', 'active'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'plans', 'delivered'), { recursive: true });
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'config');
  git(repo, 'push', '-q', 'origin', 'main');
  const desk = path.join(repo, '.worktrees', 'feature-recognised');
  git(repo, 'worktree', 'add', '-q', '-b', 'feature/recognised', desk);
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), '999999\n');
  git(desk, 'commit', '-q', '--allow-empty', '-m', 'work in progress');
  report = execFileSync('bash', [path.join(scripts, 'plot-reconcile-scan.sh'), '--offline'], {
    encoding: 'utf8',
    cwd: repo,
  });
});

test('a scan of a repository holding a desk prints no section 21 and no unaskable rule', () => {
  assert.doesNotMatch(report, /^== 21\./m);
  assert.doesNotMatch(report, /could not be asked/);
});

test('the summary footer holds no desks= field', () => {
  const footer = report.trim().split('\n').at(-1) ?? '';
  assert.match(footer, /^summary: /);
  assert.doesNotMatch(footer, /\bdesks=/);
});
