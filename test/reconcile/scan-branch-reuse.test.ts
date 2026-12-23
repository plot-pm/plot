// Contract test for `plot-reconcile-scan.sh` section 14a: a slice of a live
// plan whose merged branch name a slice of another plan also names.
//
// The section prints `plot-ask.mjs branch-reuse --report`, which asks the host
// whether a reused name merged. Offline the section asks nothing. Every case
// sets `PLOT_PR_INDEX_HOME` to a temp dir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scan = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-reconcile-scan.sh');

const ctx: string[] = [];
const tmp = (tag: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `plot-${tag}-`));
  ctx.push(d);
  return d;
};
after(() => { for (const d of ctx) fs.rmSync(d, { recursive: true, force: true }); });

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/**
 * A `gh` that answers the head listing of `feature/reused` with one merged PR,
 * every other list call with an empty page, and records every invocation.
 */
const stubGh = () => {
  const dir = tmp('scanreuse-gh');
  const log = path.join(dir, 'calls.log');
  const merged = JSON.stringify([{ number: 41, state: 'closed', merged_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z', head: { ref: 'feature/reused' } }]);
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
case "$*" in
  *head=*:feature/reused*) printf '%s' '${merged}' ;;
  *) printf '%s' '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return dir;
};

/** A store directory whose github file holds one MERGED row for `head`. */
const storeWith = (number: number, head: string) => {
  const dir = tmp('scanreuse-store');
  fs.writeFileSync(path.join(dir, 'github.json'), JSON.stringify({
    v: 10, connector: 'github', watermark: '2026-12-01T12:00:00Z', complete: true,
    at: new Date().toISOString(),
    rows: [{
      number, head, state: 'MERGED', draft: false,
      checks: 'green', review: 'approved', url: `https://example.test/pr/${number}`,
    }],
  }));
  return dir;
};

const plan = (title: string, phase: string, branch: string) => [`# ${title}`, '', '## Status', '',
  `- **Phase:** ${phase}`, '- **Type:** feature', '', '## Branches', '',
  `### ${title} (Branch: ${branch})`, '', `- \`${branch}\` — one PR`, ''].join('\n');

/** A repository whose plans are `plans`, file name to content. */
const repoWith = (plans: Record<string, string>) => {
  const t = tmp('scanreuse');
  const origin = path.join(t, 'origin.git');
  const repo = path.join(t, 'repo');
  git(t, 'init', '--bare', '-q', '-b', 'main', origin);
  git(t, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  const w = (rel: string, content: string) => {
    const p = path.join(repo, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  w('CLAUDE.md', ['# Fixture', '', '## Plot Config', '',
    '- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/',
    '- **Plan directory:** plans/', '- **Active index:** plans/active/',
    '- **Delivered index:** plans/delivered/', ''].join('\n'));
  for (const [name, content] of Object.entries(plans)) w(`plans/${name}`, content);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plans');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'remote', 'set-url', 'origin', 'https://github.com/plot-pm/fixture.git');
  return repo;
};

let scanTmpdir: string;
let gh: string;
before(() => {
  scanTmpdir = tmp('scanreuse-tmpdir');
  gh = stubGh();
});

const runScan = (repo: string, storeHome: string, args: string[] = []) => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TMPDIR: scanTmpdir,
    PLOT_BUDGET_HOME: scanTmpdir,
    PATH: `${gh}:${process.env.PATH}`,
    PLOT_PR_INDEX_HOME: storeHome,
  };
  return execFileSync('bash', [scan, '--no-fetch', ...args], { encoding: 'utf8', cwd: repo, env });
};

/** The lines of section 14a, header excluded, blank line excluded. */
const section14a = (out: string) => {
  const lines = out.split('\n');
  const start = lines.findIndex((l) => l.startsWith('== 14a.'));
  assert.ok(start >= 0, `section 14a is missing:\n${out}`);
  const rest = lines.slice(start + 1);
  return rest.slice(0, rest.findIndex((l) => l === '' || l.startsWith('== ')));
};

test('a live slice reusing a merged branch name is listed with the plan to rename', () => {
  const repo = repoWith({
    '2026-11-01-old.md': plan('Old', 'Released', 'feature/reused'),
    '2026-12-01-new.md': plan('New', 'Approved', 'feature/reused'),
  });
  const lines = section14a(runScan(repo, storeWith(41, 'feature/reused')));
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /feature\/reused — plans\/2026-12-01-new\.md holds as branch-name-reused; plans\/2026-11-01-old\.md also names it, merged PR -$/);
  assert.match(lines[1], /fix: rename the branch in the slice of plans\/2026-12-01-new\.md/);
});

test('a branch name one plan names is not listed', () => {
  const repo = repoWith({
    '2026-11-01-old.md': plan('Old', 'Released', 'feature/landed'),
    '2026-12-01-new.md': plan('New', 'Approved', 'feature/fresh'),
  });
  const lines = section14a(runScan(repo, storeWith(41, 'feature/landed')));
  assert.deepEqual(lines, ['  (none — no live slice reuses a merged branch name)']);
});

test('offline the section asks nothing', () => {
  const repo = repoWith({
    '2026-11-01-old.md': plan('Old', 'Released', 'feature/reused'),
    '2026-12-01-new.md': plan('New', 'Approved', 'feature/reused'),
  });
  const lines = section14a(runScan(repo, storeWith(41, 'feature/reused'), ['--offline']));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /not evaluated — pr_source=off/);
});
