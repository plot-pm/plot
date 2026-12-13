// Contract test for skills/plot/scripts/plot-desk-dirt.sh — the one sourced
// filter that excuses the generated board bundles, path by path, read from
// `packages/board/build.ts`'s own `shipped*` declarations.
//
// `main` rebuilds and pushes every generated bundle
// (`bug/main-builds-its-bundles`, #1249), so a desk that locally rebuilt one
// to test holds nothing an agent put there. This pins the three functions
// `plot-desk-dirt.sh` now defines — `bundle_paths`, `exclude_bundle_paths`,
// `desk_dirt` — against a real git worktree, never a stubbed status string.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const made: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-desk-dirt-'));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-desk-dirt.sh');

const BUILD = [
  "import path from 'node:path';",
  "const shippedArtifact = path.join(here, '../../skills/plot/scripts/board/board-server.mjs');",
  '',
].join('\n');

/** A real git repo with a committed build declaring one bundle. */
function repo() {
  const dir = scratch();
  const g = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  g('config', 'commit.gpgsign', 'false');
  mkdirSync(path.join(dir, 'packages', 'board'), { recursive: true });
  mkdirSync(path.join(dir, 'skills', 'plot', 'scripts', 'board'), { recursive: true });
  writeFileSync(path.join(dir, 'packages', 'board', 'build.ts'), BUILD);
  writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'), 'original bundle\n');
  g('add', '-A');
  g('commit', '-qm', 'init');
  return dir;
}

/** Runs a sourced function against a worktree, through a tiny bash wrapper. */
function call(fn: string, dir: string, extraArgs = []) {
  return spawnSync('bash', ['-c', `. "$1"; ${fn} "$2" ${extraArgs.join(' ')}`, 'bash', lib, dir], {
    encoding: 'utf8',
  });
}

test('bundle_paths: derives the set from build.ts, one path per line', () => {
  const dir = repo();
  const r = call('bundle_paths', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'skills/plot/scripts/board/board-server.mjs');
});

// `shippedRestartStoppedCommand` in `packages/board/build.ts` wraps its
// `path.join(` arguments over four lines; a one-line grep missed it.
test('bundle_paths: reads a declaration whose path.join wraps over several lines', () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'packages', 'board', 'build.ts'), BUILD + [
    'const shippedRestartStoppedCommand = path.join(',
    '  here,',
    "  '../../skills/plot/scripts/board/plot-restart-stopped-command.mjs',",
    ');',
    '',
  ].join('\n'));
  const r = call('bundle_paths', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'skills/plot/scripts/board/board-server.mjs',
    'skills/plot/scripts/board/plot-restart-stopped-command.mjs',
  ]);
});

test('bundle_paths: prints nothing when build.ts is missing', () => {
  const dir = scratch();
  const r = call('bundle_paths', dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '');
});

test('desk_dirt: a desk holding only a rebuilt bundle reads clean', () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'), 'rebuilt locally\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', `a rebuilt bundle alone is not unlanded work:\n${r.stdout}`);
});

test('desk_dirt: a source change beside the rebuilt bundle still reads dirty', () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'), 'rebuilt locally\n');
  writeFileSync(path.join(dir, 'my-source.ts'), 'real work\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /my-source\.ts/, `the source change must still be named:\n${r.stdout}`);
  assert.doesNotMatch(r.stdout, /board-server\.mjs/, `the bundle must not be:\n${r.stdout}`);
});

test('desk_dirt: a desk with nothing dirty reads clean', () => {
  const dir = repo();
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '');
});

test('desk_dirt: the PLOT-CORRECTION.md and tiny-garden exclusions still apply beside the bundle one', () => {
  const dir = repo();
  writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'), 'rebuilt locally\n');
  writeFileSync(path.join(dir, 'PLOT-CORRECTION.md'), 'a correction\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '', `neither exclusion should fire together:\n${r.stdout}`);
});

test('desk_dirt: a desk holding only .plot-worker.continue.md reads clean', () => {
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.continue.md'), 'a continuation\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', `the continuation file alone is not unlanded work:\n${r.stdout}`);
});

test('desk_dirt: a real file beside .plot-worker.continue.md still reads dirty', () => {
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.continue.md'), 'a continuation\n');
  writeFileSync(path.join(dir, 'my-source.ts'), 'real work\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /my-source\.ts/, `the source change must still be named:\n${r.stdout}`);
  assert.doesNotMatch(r.stdout, /plot-worker\.continue\.md/, `the continuation file must not be:\n${r.stdout}`);
});

test('desk_dirt: a desk holding only .plot-worker.pid.startedAt reads clean, with no ignore rule for it', () => {
  // The fixture repo ignores nothing, as an adopting repository does not:
  // the sidecar the dispatch wrapper writes must not read as unlanded work.
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.pid.startedAt'), 'Tue Oct 27 17:43:23 2026');
  assert.match(execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }),
    /\?\? \.plot-worker\.pid\.startedAt/, 'precondition: git reports the sidecar as untracked');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', `the start-time sidecar alone is not unlanded work:\n${r.stdout}`);
});

test('desk_dirt: a real file beside .plot-worker.pid.startedAt still reads dirty', () => {
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.pid.startedAt'), 'Tue Oct 27 17:43:23 2026');
  writeFileSync(path.join(dir, 'my-source.ts'), 'real work\n');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /my-source\.ts/, `the source change must still be named:\n${r.stdout}`);
  assert.doesNotMatch(r.stdout, /plot-worker\.pid\.startedAt/, `the sidecar must not be:\n${r.stdout}`);
});

test('exclude_bundle_paths: an empty bundle set excludes nothing', () => {
  const dir = scratch(); // no build.ts at all
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main']);
  const r = spawnSync('bash', ['-c', `. "$1"; printf '?? x.ts\\n' | exclude_bundle_paths "$2"`, 'bash', lib, dir], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /x\.ts/);
});

const WORKER_FILES = [
  '.plot-worker.pid',
  '.plot-worker.wrapper.pid',
  '.plot-worker.exit',
  '.plot-worker.log',
  '.plot-worker.freewait',
  '.plot-worker.ending.json',
  '.plot-worker.envelope.json',
  '.plot-worker.monitor.worker.jsonl',
  '.plot-worker.monitor.agent.jsonl',
  '.plot-worker.monitor.build.jsonl',
  '.plot-worker.pass',
  '.plot-worker.limited',
  '.plot-worker.log.1',
  '.plot-worker.continue.lock',
];

for (const name of WORKER_FILES) {
  test(`desk_dirt: a desk holding only ${name} reads clean`, () => {
    const dir = repo();
    // A global ignore file (`*.log`) must not hide the file from the precondition.
    execFileSync('git', ['-C', dir, 'config', 'core.excludesFile', '/dev/null']);
    writeFileSync(path.join(dir, name), 'worker bookkeeping\n');
    assert.match(execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }),
      new RegExp(`\\?\\? ${name.replaceAll('.', '\\.')}`), 'precondition: git reports the file as untracked');
    const r = call('desk_dirt', dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '', `${name} alone is not unlanded work:\n${r.stdout}`);
  });
}

test('desk_dirt: a liveness token FIFO is no git status line, so it needs no exclusion', () => {
  const dir = repo();
  execFileSync('mkfifo', [path.join(dir, '.plot-worker.token.fifo'), path.join(dir, '.plot-worker.token.fifo.4242.tmp')]);
  assert.equal(execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }), '');
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '');
});

test('desk_dirt: the full file set of a dead worker reads clean', () => {
  const dir = repo();
  // A global ignore file must not hide the files and pass this test with nothing checked.
  execFileSync('git', ['-C', dir, 'config', 'core.excludesFile', '/dev/null']);
  const names = ['.plot-worker.ending.json', '.plot-worker.envelope.json', '.plot-worker.exit',
    '.plot-worker.monitor.worker.jsonl', '.plot-worker.monitor.agent.jsonl', '.plot-worker.continue.md',
    '.plot-worker.pid', '.plot-worker.pass', '.plot-worker.limited', '.plot-worker.log.1',
    '.plot-worker.continue.lock'];
  for (const name of names) writeFileSync(path.join(dir, name), 'x\n');
  const porcelain = execFileSync('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
  assert.deepEqual(porcelain.trim().split('\n').sort(), names.map((name) => `?? ${name}`).sort(),
    `precondition: git reports every file as untracked:\n${porcelain}`);
  const r = call('desk_dirt', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', `a dead worker's own files are not unlanded work:\n${r.stdout}`);
});

test('desk_dirt: a nested docs/.plot-worker.limited still reads dirty', () => {
  const dir = repo();
  execFileSync('git', ['-C', dir, 'config', 'core.excludesFile', '/dev/null']);
  mkdirSync(path.join(dir, 'docs'));
  writeFileSync(path.join(dir, 'docs', 'a.md'), 'a\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'docs']);
  writeFileSync(path.join(dir, 'docs', '.plot-worker.limited'), 'x\n');
  const r = call('desk_dirt', dir);
  assert.match(r.stdout, /docs\/\.plot-worker\.limited/, `a nested copy must still be named:\n${r.stdout}`);
});

for (const name of ['.plot-worker.continue.lock.guard', '.plot-worker.continue.lock.4242.tmp',
  '.plot-worker.continue.lock.guard.4242.stale']) {
  test(`desk_dirt: the continue lock's leftover ${name} still reads dirty`, () => {
    const dir = repo();
    execFileSync('git', ['-C', dir, 'config', 'core.excludesFile', '/dev/null']);
    writeFileSync(path.join(dir, '.plot-worker.continue.lock'), 'x\n');
    writeFileSync(path.join(dir, name), 'x\n');
    const r = call('desk_dirt', dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `?? ${name}`, `a crashed take is a case for a person:\n${r.stdout}`);
  });
}

test('desk_dirt: a nested docs/.plot-worker.exit still reads dirty', () => {
  const dir = repo();
  // A tracked sibling keeps git from collapsing the untracked file into `?? docs/`.
  mkdirSync(path.join(dir, 'docs'));
  writeFileSync(path.join(dir, 'docs', 'a.md'), 'a\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'docs']);
  writeFileSync(path.join(dir, 'docs', '.plot-worker.exit'), 'x\n');
  const r = call('desk_dirt', dir);
  assert.match(r.stdout, /docs\/\.plot-worker\.exit/, `a nested copy must still be named:\n${r.stdout}`);
});

test('desk_dirt: a tracked, modified .plot-worker.exit still reads dirty', () => {
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.exit'), 'one\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'track it']);
  writeFileSync(path.join(dir, '.plot-worker.exit'), 'two\n');
  const r = call('desk_dirt', dir);
  assert.match(r.stdout, /\.plot-worker\.exit/, `a tracked change must still be named:\n${r.stdout}`);
});

test('desk_dirt: a staged .plot-worker.ending.json still reads dirty', () => {
  const dir = repo();
  writeFileSync(path.join(dir, '.plot-worker.ending.json'), '{}\n');
  execFileSync('git', ['-C', dir, 'add', '.plot-worker.ending.json']);
  const r = call('desk_dirt', dir);
  assert.match(r.stdout, /\.plot-worker\.ending\.json/, `a staged copy must still be named:\n${r.stdout}`);
});
