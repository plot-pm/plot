// Contract test: a push to `main` that changes only Plot's own records starts
// no `CI` run, and the paths it ignores are `syncPathSet`'s.
//
// `ci.yml`'s `on.push.paths-ignore` is a hand-written list. `syncPathSet`
// (`packages/domain/src/rules/state-sync.ts`) is the rule that names the paths
// Plot writes, over the `## Plot Config` keys. This test builds the expected
// list from that rule over the config `plot-config.sh` reads, and compares it
// with the workflow's list as a set of directories and files: `dir/` in the
// rule is `dir/**` in the workflow, and a file is its name. A directory inside
// another listed directory is covered by it and needs no entry of its own.
//
// Part of docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const CI = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
const CONFIG = path.join(ROOT, 'skills', 'plot', 'scripts', 'plot-config.sh');

// The domain's sources import their siblings as `./x.js`. Node strips the types
// of a `.ts` file but does not map that specifier to `./x.ts`, so a `.js`
// import from a `.ts` file that does not resolve is retried as `.ts`.
registerHooks({
  resolve: (specifier, context, next) => {
    try {
      return next(specifier, context);
    } catch (err) {
      if (!specifier.endsWith('.js') || !context.parentURL?.endsWith('.ts')) throw err;
      return next(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});
const { syncPathSet, DEFAULT_RELEASE_DIR } = await import(
  pathToFileURL(path.join(ROOT, 'packages', 'domain', 'src', 'rules', 'state-sync.ts')).href
);

const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A repository whose `## Plot Config` says exactly what a test declares. */
const repoWith = (keys) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ci-paths-ignore-'));
  made.push(repo);
  const lines = Object.entries(keys).map(([k, v]) => `- **${k}:** ${v}`).join('\n');
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n${lines}\n`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  return repo;
};

/** One config value, read through `plot-config.sh` in `repo`. */
const configGet = (repo, key, fallback = '') =>
  execFileSync('bash', [CONFIG, 'get', key, fallback], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, PLOT_REPO_ROOT: repo },
  }).trim();

/** The paths `syncPathSet` gives for the config `repo` declares. */
const expectedFor = (repo) =>
  syncPathSet({
    planDir: configGet(repo, 'Plan directory'),
    activeIndex: configGet(repo, 'Active index'),
    deliveredIndex: configGet(repo, 'Delivered index'),
    sprintDir: configGet(repo, 'Sprint directory'),
    releaseDir: configGet(repo, 'Release directory', DEFAULT_RELEASE_DIR),
  });

/** The lines of one top-level key's block, from `<name>:` to the next top-level key. */
const topBlock = (name) => {
  const lines = CI.split('\n');
  const start = lines.findIndex((l) => l === `${name}:`);
  assert.notEqual(start, -1, `ci.yml has no top-level \`${name}:\``);
  const rest = lines.slice(start + 1).findIndex((l) => /^[A-Za-z_][A-Za-z0-9_-]*:/.test(l));
  return lines.slice(start + 1, rest === -1 ? lines.length : start + 1 + rest);
};

/** The lines of one trigger under `on:`, from `  <event>:` to the next trigger. */
const trigger = (event) => {
  const lines = topBlock('on');
  const start = lines.findIndex((l) => l === `  ${event}:`);
  assert.notEqual(start, -1, `ci.yml's \`on:\` has no \`${event}:\` trigger`);
  const rest = lines.slice(start + 1).findIndex((l) => /^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(l));
  return lines.slice(start + 1, rest === -1 ? lines.length : start + 1 + rest);
};

/** The `paths-ignore` entries of one trigger, or null where the key is absent. */
const pathsIgnore = (event) => {
  const lines = trigger(event);
  const at = lines.findIndex((l) => /^ {4}paths-ignore:\s*$/.test(l));
  if (at === -1) return null;
  const entries = [];
  for (const line of lines.slice(at + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const item = /^ {6}- ['"]?([^'"]+?)['"]?\s*$/.exec(line);
    if (!item) break;
    entries.push(item[1]);
  }
  return entries;
};

/** `syncPathSet` entries as the workflow writes them, without a directory another entry covers. */
const asGlobs = (set) => {
  const dirs = set.filter((e) => e.endsWith('/'));
  const covered = (e) => dirs.some((d) => d !== e && e.startsWith(d));
  return set.filter((e) => !covered(e)).map((e) => (e.endsWith('/') ? `${e}**` : e));
};

const sorted = (list) => [...new Set(list)].sort();

test('the push trigger carries a paths-ignore list', () => {
  // The pre-fix state: a missing key fails here rather than being skipped.
  assert.notEqual(pathsIgnore('push'), null, 'on.push has no paths-ignore: every bookkeeping push starts a run');
});

test("the push trigger ignores exactly syncPathSet's paths for this repository's config", () => {
  const actual = pathsIgnore('push');
  assert.notEqual(actual, null, 'on.push has no paths-ignore');
  assert.deepEqual(sorted(actual), sorted(asGlobs(expectedFor(ROOT))));
});

test('a config that moves Plan directory disagrees with the workflow', () => {
  // A test that only reads the live config would pass whatever constant both
  // sides share. This one builds the expected list from a fixture, so a moved
  // directory is what fails, not a start of runs again.
  const live = (key, fallback) => configGet(ROOT, key, fallback);
  const repo = repoWith({
    'Plan directory': 'planning/',
    'Active index': live('Active index'),
    'Delivered index': live('Delivered index'),
    'Sprint directory': live('Sprint directory'),
  });
  const expected = asGlobs(expectedFor(repo));
  assert.ok(expected.includes('planning/**'), `the fixture's set names the moved directory: ${expected.join(', ')}`);
  assert.notDeepEqual(sorted(pathsIgnore('push') ?? []), sorted(expected));
});

test('no bundle path and no panel path is ignored', () => {
  // A broad glob such as `docs/**` or `skills/**` would pass the equality only
  // if the set grew; this names the two neighbours that must keep their runs.
  const actual = pathsIgnore('push') ?? [];
  const reaches = (glob, file) => {
    if (glob === file) return true;
    if (!glob.endsWith('/**')) return false;
    return file.startsWith(glob.slice(0, -2));
  };
  for (const file of ['skills/plot/scripts/board/board-server.mjs', '.plot/panels/x/verdict.md']) {
    const hit = actual.filter((g) => reaches(g, file) || /^(\*\*|docs\/\*\*|skills\/\*\*|\.plot\/\*\*)$/.test(g));
    assert.deepEqual(hit, [], `${file} must still start a run`);
  }
});

test('the pull_request trigger carries no paths-ignore', () => {
  // A plan-file pull request still runs every gate.
  assert.equal(pathsIgnore('pull_request'), null, 'on.pull_request must not ignore any path');
});
