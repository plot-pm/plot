// Contract test for /plot-init's `.gitignore` write: the runtime-state lines.
//
// The subject is a real run. A sandbox repository is adopted with
// `plot-write-config.sh`, the board is started with `plot-boardctl.sh --start`,
// and a plan is approved in session with `plot-approve.sh --who`. Every path
// those three wrote must then be ignored, read with `git check-ignore -q` on the
// paths found on disk, never on a list this file or the rule declares.
//
// `core.excludesFile=/dev/null` on every git call that reads ignores: a
// person's global ignore file (`*.pid`, `*.log`) hides the defect otherwise.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { signalRecorded } from './own-process.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], { encoding: 'utf8', cwd });

/** Exit code of `git check-ignore -q <rel>`: 0 ignored, 1 not ignored. */
const checkIgnore = (root: string, rel: string): number | null =>
  spawnSync('git', ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '-q', rel], { cwd: root }).status;

const env = (): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = {
    ...process.env,
    PLOT_BUDGET_ACCOUNT: 'ada',
    PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root',
    PLOT_NPM_BIN: '/nonexistent-npm-bin',
  };
  delete base.PLOT_UNATTENDED;
  delete base.PLOT_SCRIPTS_DIR;
  return base;
};

/** A clone of a bare origin with one commit: a hub doc with no config, and the given `.gitignore`. */
const sandbox = (label: string, gitignore: string | null): string => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-rt-${label}-`)));
  made.push(parent);
  const origin = path.join(parent, 'origin.git');
  const root = path.join(parent, 'repo');
  git(parent, 'init', '--bare', '-q', '-b', 'main', origin);
  git(parent, 'clone', '-q', origin, root);
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  git(root, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  if (gitignore !== null) fs.writeFileSync(path.join(root, '.gitignore'), gitignore);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  git(root, 'push', '-q', 'origin', 'main');
  git(root, 'remote', 'set-head', 'origin', 'main');
  return root;
};

/** Runs `plot-write-config.sh` for a single person: no worktree root. */
const adopt = (root: string, ...extra: string[]): string => {
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], worktreeRoot: '' }));
  return execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root, ...extra], {
    encoding: 'utf8',
    env: env(),
  });
};

/** An OS-assigned free port, released before it is handed back. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      if (address === null || typeof address === 'string') return reject(new Error('no TCP port'));
      s.close(() => resolve(address.port));
    });
  });

/** Every file under `rel`, relative to the root. */
const filesUnder = (root: string, rel: string): string[] =>
  fs.existsSync(path.join(root, rel))
    ? fs.readdirSync(path.join(root, rel), { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => path.relative(root, path.join(d.parentPath, d.name)))
    : [];

const PLAN = `# Runtime state

## Status

- **Phase:** Draft
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:**
- **Started:**
- **Delivered:**

## Branches

### Wave one
- \`feature/alpha\` — the first
`;

test('init: the board and an in-session approval leave git status clean in a repository with no worktree root', async () => {
  const root = sandbox('path', 'node_modules/');
  adopt(root);
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.ok(ignore.startsWith('node_modules/\n'), 'the line the person wrote stays first, and gains its newline');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /Worktree root/);

  fs.mkdirSync(path.join(root, 'docs', 'plans', 'active'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'plans', '2026-12-21-runtime.md'), PLAN);
  fs.symlinkSync('../2026-12-21-runtime.md', path.join(root, 'docs', 'plans', 'active', 'runtime.md'));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'adopt');
  git(root, 'push', '-q', 'origin', 'main');

  let written: string[] = [];
  let status = '';
  const port = await freePort();
  const ctl = path.join(scripts, 'plot-boardctl.sh');
  try {
    const started = spawnSync('bash', [ctl, '--start', '--port', String(port)], { cwd: root, encoding: 'utf8', env: env(), timeout: 60000 });
    assert.equal(started.status, 0, `${started.stdout}${started.stderr}`);
    const approved = spawnSync('bash', [path.join(scripts, 'plot-approve.sh'), '--who', 'ada', 'runtime'], { cwd: root, encoding: 'utf8', env: env(), timeout: 60000 });
    assert.equal(approved.status, 0, `${approved.stdout}${approved.stderr}`);
    // READ WHILE THE BOARD RUNS: `--stop` removes its pid and port files.
    written = [...filesUnder(root, '.plot/state'), ...filesUnder(root, '.plot/logs')];
    status = git(root, 'status', '--porcelain', '--untracked-files=all');
  } finally {
    spawnSync('bash', [ctl, '--stop', '--port', String(port)], { cwd: root, encoding: 'utf8', env: env(), timeout: 60000 });
    signalRecorded(path.join(root, '.plot', 'state', 'board.pid'), 'SIGKILL');
  }

  for (const expected of ['.plot/state/board.pid', '.plot/state/board.port', '.plot/logs/board.log', '.plot/state/in-session-approvals.tsv']) {
    assert.ok(written.includes(expected), `the run wrote no ${expected}; written: ${written.join(', ')}`);
  }
  for (const rel of written) assert.equal(checkIgnore(root, rel), 0, `${rel} is not ignored`);
  assert.equal(status, '', 'git status must be clean while the board runs');
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=all'), '', 'git status must be clean after the board stops');
  assert.equal(checkIgnore(root, '.plot/agents/feature-alpha.json'), 0, 'the agent registry must be ignored');

  for (const content of ['.plot/briefs/runtime.md', '.plot/agent-settings.json', '.plot/templates/plan.md', '.plot/hold']) {
    assert.equal(checkIgnore(root, content), 1, `${content} is project content and must stay unignored`);
  }
});

test('init: a .gitignore that holds every line is left byte-identical', () => {
  const first = sandbox('first', null);
  adopt(first);
  const written = fs.readFileSync(path.join(first, '.gitignore'));
  assert.ok(!written.toString().startsWith('\n'), 'a created file starts with its first comment');

  const second = sandbox('second', written.toString());
  adopt(second);
  assert.deepEqual(fs.readFileSync(path.join(second, '.gitignore')), written, 'a second adoption appends nothing');
});

test('init: a .gitignore the person wrote keeps every line in order', () => {
  const mine = '# ours\nnode_modules/\n.plot/logs/\n!keep.log\n';
  const root = sandbox('mine', mine);
  adopt(root);
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.ok(ignore.startsWith(mine), 'the existing text is a prefix of the result');
  assert.equal(ignore.split('\n').filter((l) => l === '.plot/logs/').length, 1, 'a line already there is not written twice');
  assert.match(ignore, /^\.plot\/state\/$/m);
  assert.match(ignore, /^\.plot\/agents\/$/m);
});

test('init: --dry-run prints the runtime-state lines and writes nothing', () => {
  const root = sandbox('dry', 'node_modules/\n');
  const before = fs.readFileSync(path.join(root, '.gitignore'));
  const hub = fs.readFileSync(path.join(root, 'CLAUDE.md'));
  const out = adopt(root, '--dry-run');
  assert.match(out, /^--- would append to \.gitignore:$/m);
  for (const line of ['.plot/state/', '.plot/logs/', '.plot/agents/']) {
    assert.ok(out.split('\n').includes(line), `the dry run must print ${line}`);
  }
  assert.deepEqual(fs.readFileSync(path.join(root, '.gitignore')), before, '.gitignore must be unchanged');
  assert.deepEqual(fs.readFileSync(path.join(root, 'CLAUDE.md')), hub, 'the hub doc must be unchanged');
});
