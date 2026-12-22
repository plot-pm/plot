// Contract test for skills/plot/scripts/plot-boardctl.sh — board control's
// mechanics, and the four disagreements that stand between a person and a kill.
//
// THE DISAGREEMENTS ARE THE SUBJECT. `--stop` finds the board by two facts that
// must agree — the pid `--start` recorded, and whoever holds the port — and
// every case where they do not is a refusal that names which fact disagrees. A
// `pkill -f 'board-server.mjs'` on 2026-09-04 killed an operator's board along
// with the stale jobs it was aimed at; a pattern over process names is exactly
// the guess these refusals exist to prevent, so each of them is asserted.
//
// NO TEST LEAVES A SERVER RUNNING, and none goes near port 7777 — the port an
// operator's own board holds. Every case here needs only a pid and a socket, so
// a `node -e` listener and a sleeping process stand in for a board wherever the
// question is about the two facts rather than about the board itself. The one
// test that walks a real tree builds it out of `sleep`, on no port at all.
//
// THE ANCESTRY RULE IS WHY THERE IS A TREE TEST. `node --watch` supervises the
// child that binds the port, measured on the live board as 9518 → 27674, so the
// port answers with a DESCENDANT of the recorded pid. An equality check would
// refuse every healthy board of that shape.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { signalRecorded } from './own-process.ts';
import { execFailure } from './exec-failure.ts';
import { envFileValue, sortOrigins } from '../../skills/plot/scripts/plot-board-origins.ts';

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned — never by a glob over the shared temp directory.
const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/**
 * A repository shaped like an adopting project, holding a copy of the script
 * under test.
 *
 * REAL COPIES rather than a symlink, because the script composes paths from
 * `git rev-parse --show-toplevel` and writes its pidfile under that root. A
 * sandbox is what keeps `.plot/state/board.pid` out of the real checkout.
 */
function sandbox(label: string) {
  const box = fs.realpathSync(scratch(`plot-boardctl-${label}-`));
  const root = path.join(box, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Plot Test');
  git(root, 'config', 'commit.gpgsign', 'false');

  const dst = path.join(root, 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of ['plot-boardctl.sh', 'plot-board-origins.ts', 'plot-board-probe.sh', 'plot-tmp.sh', 'plot-config.sh', 'plot-desk-root.sh', 'board/plot-desk-root.mjs']) {
    fs.copyFileSync(path.join(scripts, f), path.join(dst, f));
  }
  fs.chmodSync(path.join(dst, 'plot-boardctl.sh'), 0o755);
  fs.chmodSync(path.join(dst, 'plot-board-probe.sh'), 0o755);

  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  return { root, box, ctl: path.join(dst, 'plot-boardctl.sh') };
}

function run(ctl: string, args: string[], cwd: string, env = {}) {
  try {
    return {
      status: 0,
      out: execFileSync('bash', [ctl, ...args], {
        encoding: 'utf8', cwd, timeout: 60000, env: { ...process.env, ...env },
      }),
    };
  } catch (e) {
    const f = execFailure(e);
    return { status: f.status ?? 1, out: (f.stdout ?? '') + (f.stderr ?? '') };
  }
}

const writePid = (root: string, pid: number|undefined) => {
  fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.plot', 'state', 'board.pid'), `${pid}\n`);
};

/** An OS-assigned free port, released before it is handed back. */
const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const address = s.address();
    if (address === null || typeof address === 'string') {
      reject(new Error(`the server bound no TCP port: ${address}`));
      return;
    }
    const { port } = address;
    s.close(() => resolve(port));
  });
});

/**
 * A process that holds a port and nothing else — a stand-in for a board
 * wherever the question is *who holds this port*, which is all `--stop` asks of
 * the second fact. It serves no `/api/board`, deliberately: `--stop` never
 * fetches, and a test that started a real board would be a test that can leave
 * one running.
 */
async function listener(port: number) {
  const child = spawn(process.execPath, [
    '-e',
    `require("net").createServer().listen(${port}, "127.0.0.1", () => {}); setTimeout(() => process.exit(0), 60000);`,
  ], { stdio: 'ignore' });
  // Wait for the bind, rather than for the process: the pid exists immediately
  // and the socket does not, and the socket is the fact under test.
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 50));
    const probe = await new Promise((resolve) => {
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => { s.destroy(); resolve(true); });
      s.on('error', () => resolve(false));
    });
    if (probe) return child;
  }
  throw new Error(`listener never bound port ${port}`);
}

/** The pid of a spawned child, which exists once `spawn` returned without an error. */
const pidOf = (child: ChildProcess): number => {
  if (child.pid === undefined) throw new Error('the child has no pid');
  return child.pid;
};

const stop = (child: ChildProcess) => { try { child.kill('SIGKILL'); } catch { /* already gone */ } };

// ── The verbs refuse to be guessed ────────────────────────────────────────────

test('boardctl: no verb is a refusal, not a default', () => {
  const { root, ctl } = sandbox('noverb');
  const r = run(ctl, [], root);
  assert.equal(r.status, 1);
  assert.match(r.out, /one of --status, --start, --stop/);
});

test('boardctl: an unknown argument is named rather than ignored', () => {
  const { root, ctl } = sandbox('unknown');
  const r = run(ctl, ['--restart'], root);
  assert.equal(r.status, 1);
  assert.match(r.out, /unknown argument '--restart'/);
});

test('boardctl: --port and --wait take numbers', () => {
  const { root, ctl } = sandbox('args');
  assert.match(run(ctl, ['--status', '--port', 'soon'], root).out, /--port needs a number/);
  assert.match(run(ctl, ['--stop', '--wait', 'later'], root).out, /--wait needs a number/);
});

test('boardctl: --start --stop refuses, naming both, and leaves running the board a bare --stop signals', async () => {
  const { root, ctl } = sandbox('mode-startstop');
  const port = await freePort();
  // The recorded pid holds the port, so the two facts agree and a bare --stop
  // signals this child. The refusal must come before that.
  const child = await listener(port);
  try {
    writePid(root, child.pid);
    const r = run(ctl, ['--start', '--stop', '--port', String(port)], root);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /--start and --stop are different modes; give one; nothing was done/);
    assert.doesNotThrow(() => process.kill(pidOf(child), 0));
    assert.equal(fs.readFileSync(path.join(root, '.plot', 'state', 'board.pid'), 'utf8'), `${child.pid}\n`);
  } finally {
    stop(child);
  }
});

test('boardctl: --stop --status refuses, naming both', () => {
  const { root, ctl } = sandbox('mode-stopstatus');
  const r = run(ctl, ['--stop', '--status'], root);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /--stop and --status are different modes/);
});

test('boardctl: the same mode twice, and a mode beside --port, are one mode', async () => {
  const { root, ctl } = sandbox('mode-same');
  const port = await freePort();
  for (const args of [['--status', '--status', '--port', String(port)], ['--status', '--port', String(port)]]) {
    const r = run(ctl, args, root);
    assert.doesNotMatch(r.out, /different modes/);
    assert.match(r.out, /nothing listening/);
  }
});

// ── --status starts nothing, and says whose board it found ───────────────────

test('status: nothing recorded and nothing listening is reported, not repaired', async () => {
  const { root, ctl } = sandbox('status-empty');
  const port = await freePort();
  const r = run(ctl, ['--status', '--port', String(port)], root);
  // Exit 1 means nothing is listening — a caller gates on this without parsing.
  assert.equal(r.status, 1);
  assert.match(r.out, /pidfile: none/);
  assert.match(r.out, /nothing listening/);
  assert.match(r.out, /answers: no/);
});

test('status: a pidfile whose process is gone reads STALE, and is left in place', async () => {
  const { root, ctl } = sandbox('status-stale');
  const port = await freePort();
  // A pid that cannot be running: `kill -0` on it fails, which is the whole
  // question. A PIDFILE OUTLIVES ITS PROCESS — that is why the file alone is
  // never enough, and why this state has a name rather than being cleaned up.
  writePid(root, 2 ** 22);
  const r = run(ctl, ['--status', '--port', String(port)], root);
  assert.match(r.out, /STALE — no such process/);
  // Reported, never repaired: the file is the evidence `--stop` reads.
  assert.ok(fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')));
});

test('status: a held port is reported even with no pidfile, and starts nothing', async () => {
  const { root, ctl } = sandbox('status-port');
  const port = await freePort();
  const child = await listener(port);
  try {
    const r = run(ctl, ['--status', '--port', String(port)], root);
    assert.equal(r.status, 0);
    assert.match(r.out, new RegExp(`port ${port}: pid ${child.pid} listening`));
    // It holds the port but serves no /api/board, so ownership is UNKNOWN and
    // is reported as such rather than assumed.
    assert.match(r.out, /answers: no — something holds the port/);
  } finally {
    stop(child);
  }
});

// ── The four disagreements ───────────────────────────────────────────────────

test('stop: no pidfile and nothing listening is not an error — there is no board', async () => {
  const { root, ctl } = sandbox('stop-none');
  const port = await freePort();
  const r = run(ctl, ['--stop', '--port', String(port)], root);
  assert.equal(r.status, 0);
  assert.match(r.out, /no board to stop/);
});

test('stop: a held port with no record of it refuses — it may be another checkout', async () => {
  const { root, ctl } = sandbox('stop-unrecorded');
  const port = await freePort();
  const child = await listener(port);
  try {
    const r = run(ctl, ['--stop', '--port', String(port)], root);
    assert.equal(r.status, 1);
    assert.match(r.out, /this repository recorded no board/);
    assert.match(r.out, /another checkout's board, or one started by hand/);
    // AND IT IS STILL RUNNING. The refusal is the feature: a stop that killed
    // whoever answered is the 2026-09-04 failure with extra steps.
    assert.equal(child.killed, false);
    assert.doesNotThrow(() => process.kill(pidOf(child), 0));
  } finally {
    stop(child);
  }
});

test('stop: a stale pidfile refuses rather than signalling a recycled pid', async () => {
  const { root, ctl } = sandbox('stop-stale');
  const port = await freePort();
  writePid(root, 2 ** 22);
  const r = run(ctl, ['--stop', '--port', String(port)], root);
  assert.equal(r.status, 1);
  assert.match(r.out, /which is not running/);
  assert.match(r.out, /already gone/);
});

test('stop: a live pid serving no port refuses — its identity is unproven', async () => {
  const { root, ctl } = sandbox('stop-noport');
  const port = await freePort();
  const child = spawn('sleep', ['60'], { stdio: 'ignore' });
  try {
    writePid(root, child.pid);
    const r = run(ctl, ['--stop', '--port', String(port)], root);
    assert.equal(r.status, 1);
    assert.match(r.out, /nothing is listening/);
    assert.match(r.out, /identity is unproven/);
    assert.doesNotThrow(() => process.kill(pidOf(child), 0));
  } finally {
    stop(child);
  }
});

test('stop: a live pid and an unrelated port-holder refuses, naming both', async () => {
  const { root, ctl } = sandbox('stop-different');
  const port = await freePort();
  const recorded = spawn('sleep', ['60'], { stdio: 'ignore' });
  const holder = await listener(port);
  try {
    writePid(root, recorded.pid);
    const r = run(ctl, ['--stop', '--port', String(port)], root);
    assert.equal(r.status, 1);
    assert.match(r.out, /name different trees/);
    assert.match(r.out, new RegExp(`does not descend from ${recorded.pid}`));
    // NEITHER IS SIGNALLED. Two boards are involved or a pid was recycled, and
    // stopping either on this evidence would be a guess.
    assert.doesNotThrow(() => process.kill(pidOf(recorded), 0));
    assert.doesNotThrow(() => process.kill(pidOf(holder), 0));
  } finally {
    stop(recorded);
    stop(holder);
  }
});

// ── The agreement is an ancestry, not an equality ────────────────────────────

test('stop: the port-holder may be a DESCENDANT of the recorded pid', async () => {
  const { root, ctl } = sandbox('stop-tree');
  const port = await freePort();
  // THE SHAPE `node --watch` PRODUCES, built by hand: a parent whose child
  // holds the port. Measured on the live board as 9518 → 27674. An equality
  // check between the pidfile and `lsof` would refuse this, which is every
  // healthy board started by `pnpm board`.
  const parent = spawn('bash', [
    '-c',
    `node -e 'require("net").createServer().listen(${port}, "127.0.0.1", () => {}); setTimeout(() => process.exit(0), 60000);' & child=$!; sleep 60`,
  ], { stdio: 'ignore', detached: false });
  try {
    // Wait for the grandchild to bind.
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 50));
      const bound = await new Promise((resolve) => {
        const s = net.connect(port, '127.0.0.1');
        s.on('connect', () => { s.destroy(); resolve(true); });
        s.on('error', () => resolve(false));
      });
      if (bound) break;
    }
    writePid(root, parent.pid);
    const r = run(ctl, ['--stop', '--port', String(port)], root);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /stopping the board/);
    // THE TREE STOPPED, not just the pid: the port is free afterwards, which is
    // the fact `--stop` re-asks rather than trusting the signal it sent.
    assert.match(r.out, /Nothing is listening/);
    // And the pidfile is gone, because the board it recorded is.
    assert.ok(!fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')));
  } finally {
    stop(parent);
  }
});

// ── --start refuses when there is nothing to start ───────────────────────────

test('start: no artifact anywhere is a refusal that points at setup', async () => {
  const { root, ctl } = sandbox('start-noartifact');
  const port = await freePort();
  // The probe resolves plugin → npm → checkout. The sandbox holds no
  // `board-server.mjs`, so the two overrides remove the other two routes and
  // `artifact_source` is `none` — the one case this checkout cannot otherwise
  // reproduce, since it always holds an artifact of its own.
  const r = run(ctl, ['--start', '--port', String(port)], root, {
    PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root',
    PLOT_NPM_BIN: '/nonexistent-npm-bin',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /nothing to start/);
  assert.match(r.out, /plot-board-setup/);
});

test('start: --dry-run reports the plan and writes no pidfile', async () => {
  const { root, ctl } = sandbox('start-dry');
  const port = await freePort();
  // A stand-in artifact, so the probe's checkout route resolves. --dry-run must
  // not run it.
  fs.mkdirSync(path.join(root, 'skills', 'plot', 'scripts', 'board'), { recursive: true });
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'), 'process.exit(0);\n');
  const r = run(ctl, ['--start', '--dry-run', '--port', String(port)], root, {
    PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root',
    PLOT_NPM_BIN: '/nonexistent-npm-bin',
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /would start the board/);
  assert.match(r.out, new RegExp(`port:\\s+${port}`));
  assert.ok(!fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')));
});

// ── The port is configured: `--port N` > `Board port` key > 7777 (#1056) ──────
//
// THE BOUND PORT IS THE EVIDENCE, NEVER THE EXIT CODE. The server treats a held
// port as a report and exits 0, so a start that attached to somebody else's
// board passes an exit-code assertion. These cases start a stand-in board that
// binds `$PORT` and names that port in `/api/board`, and read it back from the
// socket that answered.

/** Writes a `## Plot Config` carrying the key into the named file. */
const declarePort = (root: string, value: unknown, file = 'CLAUDE.md') => {
  if (file !== 'CLAUDE.md') fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  fs.writeFileSync(path.join(root, file),
    `# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Board port:** ${value}\n`);
};

/**
 * A stand-in board: binds `$PORT` and answers `/api/board` with the repository
 * it runs in and the port it bound. It exits by itself after a minute, so a
 * failed test cannot leave it running for long.
 */
const standInBoard = (root: string) => {
  const dir = path.join(root, 'skills', 'plot', 'scripts', 'board');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'board-server.mjs'), [
    "import http from 'node:http';",
    'const port = Number(process.env.PORT);',
    'http.createServer((req, res) => {',
    "  res.setHeader('content-type', 'application/json');",
    '  res.end(JSON.stringify({ server: { repo: process.cwd(), port } }));',
    "}).listen(port, '127.0.0.1');",
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n'));
};

const NO_OTHER_ARTIFACT = { PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root', PLOT_NPM_BIN: '/nonexistent-npm-bin' };

/** The port a board on `port` reports it bound, or null when nothing answers. */
const boundPort = async (port: unknown) => {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/board`);
    return (await res.json())?.server?.port ?? null;
  } catch {
    return null;
  }
};

/**
 * Kills the process the sandbox's pidfile names, so no stand-in outlives a
 * test — only while that pid still names the process running when the file
 * was written.
 */
const reap = (root: string) => {
  signalRecorded(path.join(root, '.plot', 'state', 'board.pid'), 'SIGKILL');
};

test('port: the Board port key is the port --start binds, and --status and --stop act on it without --port', async () => {
  const { root, ctl } = sandbox('port-key');
  const port = await freePort();
  declarePort(root, port);
  standInBoard(root);
  try {
    const started = run(ctl, ['--start'], root, NO_OTHER_ARTIFACT);
    assert.equal(started.status, 0, started.out);
    assert.equal(await boundPort(port), port, 'the board did not bind the declared port');

    const status = run(ctl, ['--status'], root);
    assert.equal(status.status, 0, status.out);
    assert.match(status.out, new RegExp(`^port ${port}: pid \\d+ listening`, 'm'));

    const stopped = run(ctl, ['--stop'], root);
    assert.equal(stopped.status, 0, stopped.out);
    assert.equal(await boundPort(port), null, '--stop without --port left the declared port held');
  } finally {
    reap(root);
  }
});

test('port: --port N wins over the Board port key', async () => {
  // A READ PLACED AFTER THE FLAG LOOP inverts this and still passes the case
  // above, which never passes the flag.
  const { root, ctl } = sandbox('port-flag');
  const declared = await freePort();
  const flagged = await freePort();
  declarePort(root, declared);
  standInBoard(root);
  try {
    const r = run(ctl, ['--start', '--port', String(flagged)], root, NO_OTHER_ARTIFACT);
    assert.equal(r.status, 0, r.out);
    assert.equal(await boundPort(flagged), flagged);
    assert.equal(await boundPort(declared), null, 'the key bound a port although --port was given');
  } finally {
    reap(root);
  }
});

test('port: no key keeps 7777', () => {
  // `--dry-run`, because this suite never goes near 7777: an operator's own
  // board holds it.
  const { root, ctl } = sandbox('port-none');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, NO_OTHER_ARTIFACT);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /port:\s+7777\b/);
});

test('port: a key with no value keeps 7777', () => {
  const { root, ctl } = sandbox('port-empty');
  declarePort(root, '');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, NO_OTHER_ARTIFACT);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /port:\s+7777\b/);
});

test('port: the key is read from AGENTS.md when CLAUDE.md holds no Plot Config', () => {
  const { root, ctl } = sandbox('port-agents');
  declarePort(root, 7801, 'AGENTS.md');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, NO_OTHER_ARTIFACT);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /port:\s+7801\b/);
});

test('port: a key that is not a number is refused, and --port still runs', () => {
  const { root, ctl } = sandbox('port-bad');
  declarePort(root, 'seventy');
  standInBoard(root);
  const refused = run(ctl, ['--status'], root);
  assert.equal(refused.status, 1);
  assert.match(refused.out, /'Board port' key .* needs a number, got 'seventy'/);
  const flagged = run(ctl, ['--start', '--dry-run', '--port', '7802'], root, NO_OTHER_ARTIFACT);
  assert.equal(flagged.status, 0, flagged.out);
  assert.match(flagged.out, /port:\s+7802\b/);
});

// ── The origins are configured: env > `.env` > `Board origins` key ───────────
//
// THE ORIGINS THE BOARD RECEIVED ARE THE EVIDENCE for `--start`, never the
// line it prints: the stand-in below answers `/api/board` with the
// `PLOT_BOARD_ORIGINS` its own process holds. The other cases read the
// `--dry-run` and `--status` lines, which name the source as well as the value.
//
// EVERY CASE SETS `PLOT_BOARD_ORIGINS`, empty where it is not the layer under
// test: `run` passes the caller's environment on, and an operator who exported
// the variable would otherwise decide every case from their own shell.

/** Writes a `## Plot Config` carrying the `Board origins` key. */
const declareOrigins = (root: string, value: string) => {
  fs.writeFileSync(path.join(root, 'CLAUDE.md'),
    `# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Board origins:** ${value}\n`);
};

const NO_ENV_ORIGINS = { ...NO_OTHER_ARTIFACT, PLOT_BOARD_ORIGINS: '' };

const originsLine = (out: string) => out.match(/^\s*origins:\s+(.*)$/m)?.[1] ?? '';

test('origins: the Board origins key reaches --start --dry-run, named as the key', () => {
  const { root, ctl } = sandbox('origins-key');
  declareOrigins(root, 'https://team.example, https://machine.tailnet.ts.net');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, NO_ENV_ORIGINS);
  assert.equal(r.status, 0, r.out);
  assert.equal(originsLine(r.out), 'https://team.example,https://machine.tailnet.ts.net (from the Board origins key of ## Plot Config)');
});

test('origins: none declared reads as loopback only', () => {
  const { root, ctl } = sandbox('origins-none');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, NO_ENV_ORIGINS);
  assert.equal(r.status, 0, r.out);
  assert.equal(originsLine(r.out), 'none beyond loopback (from no declaration)');
});

test('origins: .env wins over the key, and an exported variable wins over .env', () => {
  const { root, ctl } = sandbox('origins-layers');
  declareOrigins(root, 'https://team.example');
  fs.writeFileSync(path.join(root, '.env'), 'OTHER=1\nexport PLOT_BOARD_ORIGINS="https://machine.tailnet.ts.net"  \n');
  standInBoard(root);
  const local = run(ctl, ['--start', '--dry-run'], root, NO_ENV_ORIGINS);
  assert.equal(local.status, 0, local.out);
  assert.equal(originsLine(local.out), `https://machine.tailnet.ts.net (from PLOT_BOARD_ORIGINS in ${path.join(root, '.env')})`);

  const exported = run(ctl, ['--start', '--dry-run'], root, { ...NO_OTHER_ARTIFACT, PLOT_BOARD_ORIGINS: 'https://one-run.example' });
  assert.equal(exported.status, 0, exported.out);
  assert.equal(originsLine(exported.out), 'https://one-run.example (from PLOT_BOARD_ORIGINS in the environment)');
});

test('origins: a blank exported variable and a blank .env line fall through to the key', () => {
  const { root, ctl } = sandbox('origins-blank');
  declareOrigins(root, 'https://team.example');
  fs.writeFileSync(path.join(root, '.env'), 'PLOT_BOARD_ORIGINS=\n');
  standInBoard(root);
  const r = run(ctl, ['--start', '--dry-run'], root, { ...NO_OTHER_ARTIFACT, PLOT_BOARD_ORIGINS: '  ' });
  assert.equal(r.status, 0, r.out);
  assert.equal(originsLine(r.out), 'https://team.example (from the Board origins key of ## Plot Config)');
});

test("origins: a linked worktree reads the main checkout's .env", () => {
  const { root, box } = sandbox('origins-desk');
  fs.writeFileSync(path.join(root, '.env'), 'PLOT_BOARD_ORIGINS=https://machine.tailnet.ts.net\n');
  const desk = path.join(box, 'desk');
  git(root, 'worktree', 'add', '-q', desk);
  standInBoard(desk);
  const r = run(path.join(desk, 'skills', 'plot', 'scripts', 'plot-boardctl.sh'), ['--start', '--dry-run'], desk, NO_ENV_ORIGINS);
  assert.equal(r.status, 0, r.out);
  assert.equal(originsLine(r.out), `https://machine.tailnet.ts.net (from PLOT_BOARD_ORIGINS in ${path.join(root, '.env')})`);
});

test('origins: an entry that is not an exact origin is dropped by name, with the form that would count', () => {
  // THE SERVER'S RULE, NOT A REWRITE: `declaredOrigins` keeps an entry only
  // where it equals `new URL(entry).origin`, so the key must not admit an
  // entry the same text in the variable would not.
  const { root, ctl } = sandbox('origins-shape');
  declareOrigins(root, 'HTTPS://Machine.Tailnet.ts.net/, https://ok.example:443, https://ok.example/path, not a url, https://kept.example:8443');
  standInBoard(root);
  // stderr as well as stdout: `run` keeps stderr only for a failed command.
  const r = spawnSync('bash', [ctl, '--start', '--dry-run'], { cwd: root, encoding: 'utf8', timeout: 60000, env: { ...process.env, ...NO_ENV_ORIGINS } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(originsLine(r.stdout), 'https://kept.example:8443 (from the Board origins key of ## Plot Config)');
  assert.match(r.stderr, /'HTTPS:\/\/Machine\.Tailnet\.ts\.net\/' .* ignores it — write 'https:\/\/machine\.tailnet\.ts\.net'/);
  assert.match(r.stderr, /'https:\/\/ok\.example:443' .* ignores it — write 'https:\/\/ok\.example'/);
  assert.match(r.stderr, /'https:\/\/ok\.example\/path' .* ignores it — write 'https:\/\/ok\.example'/);
  assert.match(r.stderr, /'not a url' .* ignores it$/m);
});

test('origins: --start hands the resolved origins to the board, and --status names them', async () => {
  const { root, ctl } = sandbox('origins-start');
  const port = await freePort();
  declareOrigins(root, 'https://team.example');
  const dir = path.join(root, 'skills', 'plot', 'scripts', 'board');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'board-server.mjs'), [
    "import http from 'node:http';",
    'const port = Number(process.env.PORT);',
    'http.createServer((req, res) => {',
    "  res.setHeader('content-type', 'application/json');",
    '  res.end(JSON.stringify({ server: { repo: process.cwd(), port }, origins: process.env.PLOT_BOARD_ORIGINS ?? null }));',
    "}).listen(port, '127.0.0.1');",
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n'));
  try {
    const started = run(ctl, ['--start', '--port', String(port)], root, NO_ENV_ORIGINS);
    assert.equal(started.status, 0, started.out);
    const body = await (await fetch(`http://127.0.0.1:${port}/api/board`)).json();
    assert.equal(body.origins, 'https://team.example', 'the board did not receive the key\'s origins');

    const status = run(ctl, ['--status', '--port', String(port)], root, NO_ENV_ORIGINS);
    assert.equal(status.status, 0, status.out);
    assert.equal(originsLine(status.out), 'https://team.example (from the Board origins key of ## Plot Config)');
  } finally {
    reap(root);
  }
});

test('origins: a .env value is read as plot-host.sh reads one', () => {
  assert.equal(envFileValue('export PLOT_BOARD_ORIGINS=\'https://a.example\'\n', 'PLOT_BOARD_ORIGINS'), 'https://a.example');
  assert.equal(envFileValue('PLOT_BOARD_ORIGINS="https://a.example"   \nPLOT_BOARD_ORIGINS=https://b.example\n', 'PLOT_BOARD_ORIGINS'), 'https://a.example');
  assert.equal(envFileValue('# PLOT_BOARD_ORIGINS=https://a.example\nXPLOT_BOARD_ORIGINS=https://b.example\n', 'PLOT_BOARD_ORIGINS'), '');
  assert.deepEqual(sortOrigins(' , https://a.example ,').kept, ['https://a.example']);
});

// ── The recorded port: `--stop` and `--status` ask the port `--start` bound ───
//
// MEASURED 2026-12-21 (#4356): `--start --port 7778` bound a board beside
// another checkout's on 7777, and `--stop` then asked 7777, found the other
// board there, and refused forever. Board A stands on a free port that BOTH
// sandboxes declare as their key, so before the fix B's `--stop` asks A's port.

const portRecord = (root: string) => path.join(root, '.plot', 'state', 'board.port');

/** Board A on the declared key port, and board B in a second sandbox on another port. */
const twoBoards = async (label: string) => {
  const a = sandbox(`${label}-a`);
  const b = sandbox(`${label}-b`);
  const declared = await freePort();
  const other = await freePort();
  for (const s of [a, b]) { declarePort(s.root, declared); standInBoard(s.root); }
  const startedA = run(a.ctl, ['--start'], a.root, NO_OTHER_ARTIFACT);
  assert.equal(startedA.status, 0, startedA.out);
  const startedB = run(b.ctl, ['--start', '--port', String(other)], b.root, NO_OTHER_ARTIFACT);
  assert.equal(startedB.status, 0, startedB.out);
  return { a, b, declared, other };
};

test('record: --stop in B stops B on its recorded port and leaves A answering', async () => {
  const { a, b, declared, other } = await twoBoards('rec-stop');
  try {
    assert.equal(fs.readFileSync(portRecord(b.root), 'utf8').trim(), String(other));
    const stopped = run(b.ctl, ['--stop'], b.root);
    assert.equal(stopped.status, 0, stopped.out);
    assert.equal(await boundPort(other), null, "B's port is still held after --stop");
    assert.equal(await boundPort(declared), declared, "B's --stop took A down");
    assert.equal(fs.existsSync(portRecord(b.root)), false, 'a successful --stop left the port record');
    assert.equal(fs.existsSync(path.join(b.root, '.plot', 'state', 'board.pid')), false);
  } finally {
    reap(b.root);
    reap(a.root);
  }
});

test('record: --status in B names B\'s port, where it came from, and THIS repository', async () => {
  const { a, b, other } = await twoBoards('rec-status');
  try {
    const status = run(b.ctl, ['--status'], b.root);
    assert.equal(status.status, 0, status.out);
    assert.match(status.out, new RegExp(`^port: ${other} \\(from the record at .*board\\.port\\)`, 'm'));
    assert.match(status.out, new RegExp(`^port ${other}: pid \\d+ listening`, 'm'));
    assert.match(status.out, /serving THIS repository/);
  } finally {
    reap(b.root);
    reap(a.root);
  }
});

test('record: --port N wins over the recorded port', async () => {
  const { a, b, declared } = await twoBoards('rec-flag');
  try {
    const status = run(b.ctl, ['--status', '--port', String(declared)], b.root);
    assert.match(status.out, new RegExp(`^port: ${declared} \\(from --port\\)`, 'm'));
    assert.match(status.out, /serving ANOTHER checkout/);
  } finally {
    reap(b.root);
    reap(a.root);
  }
});

test('record: a deleted or non-numeric port record falls back to the key', async () => {
  const { root, ctl } = sandbox('rec-fallback');
  const declared = await freePort();
  declarePort(root, declared);
  fs.mkdirSync(path.dirname(portRecord(root)), { recursive: true });
  for (const content of [null, 'seventy\n', '']) {
    if (content === null) fs.rmSync(portRecord(root), { force: true });
    else fs.writeFileSync(portRecord(root), content);
    const status = run(ctl, ['--status'], root);
    assert.match(status.out, new RegExp(`^port: ${declared} \\(from the Board port key\\)`, 'm'), `record ${JSON.stringify(content)}`);
  }
});

test('record: a --stop refusal keeps the pid and the port record', async () => {
  const { root, ctl } = sandbox('rec-refuse');
  const port = await freePort();
  const holder = await listener(port);
  const idle = spawn('sleep', ['60'], { stdio: 'ignore' });
  try {
    writePid(root, pidOf(idle));
    fs.writeFileSync(portRecord(root), `${port}\n`);
    const r = run(ctl, ['--stop'], root);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, new RegExp(`port ${port}: pid \\d+, which does not descend`));
    assert.equal(fs.existsSync(portRecord(root)), true, 'a refusal removed the port record');
    assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')), true);
  } finally {
    stop(holder);
    stop(idle);
  }
});

test('record: a start that does not come up leaves no port record', async () => {
  const { root, ctl } = sandbox('rec-failstart');
  const port = await freePort();
  const dir = path.join(root, 'skills', 'plot', 'scripts', 'board');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'board-server.mjs'), 'process.exit(1);\n');
  const r = run(ctl, ['--start', '--port', String(port)], root, NO_OTHER_ARTIFACT);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /exited during start/);
  assert.equal(fs.existsSync(portRecord(root)), false, 'a failed start left the port record');
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')), false);
});
