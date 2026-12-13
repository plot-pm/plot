// A plan repository whose `Git host` is Bitbucket, declaring `Impl: other
// repo`, with a slice line `→ owner/repo#N` naming a merged PR in a GitHub
// repository. `plot-impl-status.sh` must list that PR, and `plot-deliver.sh`
// must accept the slice.
//
// The `gh` stub answers *merged* for the reference, and the `bb` stub answers
// *no such PR* and logs every call. A fixture where both arms agree would pass
// with the bug in place. Only `plot-host.sh` is left unstubbed, because it
// selects the backend under test.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const implStatus = path.join(root, 'skills', 'plot', 'scripts', 'plot-impl-status.sh');
const deliver = path.join(root, 'skills', 'plot', 'scripts', 'plot-deliver.sh');

const ctx: string[] = [];
after(() => { for (const t of ctx) fs.rmSync(t, { recursive: true, force: true }); });

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

const REMOTE_REPO = 'quatico/the-github-side';
const PR_NUMBER = 4711;
const REF = `${REMOTE_REPO}#${PR_NUMBER}`;

// The `gh` arm: the reference names a real, merged PR on GitHub. Answers both
// `pr view <N>` (the number form `pr-state` uses) and `--version`, which the
// capability probe some code paths run before the real call.
function stubGh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-gh-'));
  ctx.push(dir);
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "gh version 2.0.0"; exit 0; fi
if [[ "$*" == *"pr view"* ]]; then
  printf '{"number":${PR_NUMBER},"state":"MERGED","isDraft":false,"url":"https://github.test/pr/${PR_NUMBER}","mergeCommit":{"oid":"abc1234"}}'
  exit 0
fi
if [[ "$*" == *"pr list"* ]]; then printf '[]'; exit 0; fi
printf '{}'
`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return dir;
}

// The `bb` arm: the SAME reference, asked of Bitbucket — which genuinely holds
// no such PR, because under `Impl: other repo` the branch never lived here.
// `pr view <N>` fails exactly as the real CLI does on a miss: non-zero, with
// the stderr wording `is_lookup_miss` (plot-host.sh:2012) recognises as "no
// such PR" rather than "transport failure". `pr list`/`api` answer empty for
// the same reason — this repo has no PR by this number or by any branch head.
function stubBb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-bb-'));
  ctx.push(dir);
  const log = path.join(dir, 'bb.log');
  fs.writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${log}"
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"pr list --help"* ]]; then echo '--json'; exit 0; fi
if [ "$1" = "api" ]; then printf '{"values":[]}'; exit 0; fi
if [[ "$*" == *"pr view"* ]]; then echo "no pull requests found for ${PR_NUMBER}" >&2; exit 1; fi
if [[ "$*" == *"pr list"* ]]; then printf '[]'; exit 0; fi
printf '{}'
`);
  fs.chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}

// Runs fn with PLOT_HOST=github and PLOT_HOST_FORCE_REST=1 in this process's
// environment, which runScript inherits, and restores both afterwards.
const withGithubInherited = <T>(fn: () => T): T => {
  const saved = { PLOT_HOST: process.env.PLOT_HOST, PLOT_HOST_FORCE_REST: process.env.PLOT_HOST_FORCE_REST };
  process.env.PLOT_HOST = 'github';
  process.env.PLOT_HOST_FORCE_REST = '1';
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

/**
 * A Bitbucket plan repository, `Impl: other repo`, whose one slice names a
 * merged GitHub PR by `→ owner/repo#N`. Real origin, because
 * `plot-impl-status.sh` reads the plan from `origin/<default>` on purpose.
 */
function makeRepo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-repo-'));
  ctx.push(tmp);
  const origin = path.join(tmp, 'origin.git');
  const repo = path.join(tmp, 'repo');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');

  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), [
    '# Fixture', '', '## Plot Config', '',
    '- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/',
    '- **Plan directory:** docs/plans/',
    '- **Active index:** docs/plans/active/',
    '- **Delivered index:** docs/plans/delivered/',
    '- **Git host:** bitbucket', '',
  ].join('\n'));
  fs.mkdirSync(path.join(repo, 'docs', 'plans', 'active'), { recursive: true });
  const rel = path.join('docs', 'plans', '2026-10-24-a-split-home-plan.md');
  fs.writeFileSync(path.join(repo, rel), [
    '# A split-home plan', '',
    '## Status', '',
    '- **Phase:** Approved',
    '- **Type:** bug',
    '- **Impl:** other repo',
    '- **Approved:** 2026-10-24, Jan Wloka, plan-PR #1 merged', '',
    '## Branches', '',
    `- \`feature/lives-on-github\` — the implementation → ${REF}`, '',
  ].join('\n'));
  fs.symlinkSync(
    path.join('..', path.basename(rel)),
    path.join(repo, 'docs', 'plans', 'active', 'a-split-home-plan.md'),
  );
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plan');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'remote', 'set-head', 'origin', 'main');
  return repo;
}

function runScript(script: string, args: string[], { cwd, path: binPath }: { cwd: string; path: string; }) {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${binPath}:${process.env.PATH}` };
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  delete env.PLOT_HOST;
  delete env.PLOT_HOST_FORCE_REST;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-tmp-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-home-'));
  const prIndexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-xhost-prindex-'));
  env.TMPDIR = tmp;
  env.HOME = home;
  env.PLOT_PR_INDEX_HOME = prIndexHome;
  // Skips `bb pr list --help --json` capability probing against the stub —
  // the probe is about a REAL bb's flag support, not this test's reference
  // resolution, and host.test.ts's own bitbucket fixtures skip it the same way.
  ctx.push(tmp, home, prIndexHome);
  return execFileSync('bash', [script, ...args], { encoding: 'utf8', cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
}

test(
  'plot-impl-status.sh lists a GitHub PR a cross-repo reference names, on a Bitbucket checkout',
  () => {
    const repo = makeRepo();
    const gh = stubGh();
    const bb = stubBb();
    const binPath = `${gh}:${bb.dir}`;

    const out = withGithubInherited(() => runScript(implStatus, ['a-split-home-plan'], { cwd: repo, path: binPath }));
    const json = JSON.parse(out);

    assert.equal(
      json.prs?.length,
      1,
      `expected the GitHub PR ${REF} to be listed, got ${out} — the reference was sent to Bitbucket instead of GitHub`,
    );
    assert.equal(json.prs?.[0]?.number, PR_NUMBER);
    assert.equal(json.prs?.[0]?.state, 'MERGED');
    assert.ok(bb.calls().length > 0, 'the Git host key, not an inherited PLOT_HOST, selects the backend: bb must be asked');
  },
);

test(
  'plot-deliver.sh accepts a slice whose cross-repo reference names a merged GitHub PR, on a Bitbucket checkout',
  () => {
    const repo = makeRepo();
    const gh = stubGh();
    const bb = stubBb();
    const binPath = `${gh}:${bb.dir}`;

    let failed = false;
    let output = '';
    try {
      output = withGithubInherited(() => runScript(deliver, ['--dry-run', 'a-split-home-plan'], { cwd: repo, path: binPath }));
    } catch (e) {
      failed = true;
      const failure = execFailure(e);
      output = `${failure.stdout || ''}${failure.stderr || ''}`;
    }

    assert.equal(
      failed,
      false,
      `expected delivery to accept the merged slice, got a refusal naming the branch as unmerged: ${output}`,
    );
    assert.ok(bb.calls().length > 0, 'the Git host key, not an inherited PLOT_HOST, selects the backend: bb must be asked');
  },
);
