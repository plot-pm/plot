// Contract test for /plot-init's last step: `board/plot-board-offer.mjs`
// starting the board, and `plot-write-config.sh` writing no runtime.
//
// THE RUNNING BOARD IS THE EVIDENCE, NEVER THE EXIT CODE. The yes case fetches
// `/api/board` itself and asserts a non-empty `columns` array; it names no
// column, because which columns a board shows is the phase map's to say.
//
// NO TEST GOES NEAR PORT 7777, the port an operator's own board holds. Every
// sandbox declares a free port in its `Board port` key, and `after` stops every
// board a test started.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { signalRecorded } from './own-process.ts';
import { execFailure } from './exec-failure.ts';
import { ANOTHER_CHECKOUT_REFUSAL, heldByAnotherCheckout } from '../../packages/domain/src/rules/board-offer.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');
const offer = path.join(scripts, 'board', 'plot-board-offer.mjs');
const boardctl = path.join(scripts, 'plot-boardctl.sh');
const artifact = path.join(scripts, 'board', 'board-server.mjs');
const UNASKED =
  "PLOT-UNASKED: Set up the board and start it now? — refused — a running process is a change to the operator's machine; nothing started, run /plot-board-setup then /plot-board --start";

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned; every board a test started, stopped first.
const made: string[] = [];
const started: string[] = [];
const children: ChildProcess[] = [];
// Boards started on a port the key does not name, stopped by that port.
const moved: { root: string; port: number }[] = [];
after(() => {
  for (const { root, port } of moved) {
    try {
      execFileSync(boardctl, ['--stop', '--port', String(port)], { cwd: root, stdio: 'ignore', env: env() });
    } catch {
      /* already stopped */
    }
  }
  for (const root of started) {
    try {
      execFileSync(path.join(scripts, 'plot-boardctl.sh'), ['--stop'], { cwd: root, stdio: 'ignore', env: env() });
    } catch {
      /* already stopped */
    }
    signalRecorded(path.join(root, '.plot', 'state', 'board.pid'), 'SIGKILL');
  }
  for (const child of children) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** The environment every run gets: attended, and no plugin or npm artifact to find instead of the declared one. */
const env = (over: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = { ...process.env, PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root', PLOT_NPM_BIN: '/nonexistent-npm-bin' };
  delete base.PLOT_UNATTENDED;
  return { ...base, ...over };
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/** An OS-assigned free port, released before it is handed back. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      if (address === null || typeof address === 'string') return reject(new Error('the server bound no TCP port'));
      s.close(() => resolve(address.port));
    });
  });

/** A repository that declares the checkout's board artifact and a free port, with no `## Plot Config` beyond that. */
const sandbox = (label: string, port: number) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-offer-${label}-`)));
  made.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  git(root, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(root, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'CLAUDE.md'),
    `# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Board artifact:** ${artifact}\n- **Board port:** ${port}\n`,
  );
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  return root;
};

/** Runs the entry in `root` and answers its exit code and both streams. */
const runOffer = (root: string, args: string[], over: Record<string, string> = {}) => {
  try {
    const out = execFileSync(process.execPath, [offer, ...args], { cwd: root, encoding: 'utf8', env: env(over), timeout: 280_000 });
    return { status: 0, out };
  } catch (err) {
    const failure = execFailure(err);
    return { status: failure.status ?? -1, out: `${failure.stdout ?? ''}${failure.stderr ?? ''}` };
  }
};

/** Whether anything accepts a connection on `port`. */
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.on('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });

test('init offer: yes starts a board that answers /api/board with columns', async () => {
  const port = await freePort();
  const root = sandbox('yes', port);
  started.push(root);
  const r = runOffer(root, ['--answer', 'yes']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`^Board: http://localhost:${port} \\(run [12] of 2\\)$`, 'm'));
  const board = (await (await fetch(`http://127.0.0.1:${port}/api/board`)).json()) as { columns?: unknown };
  assert.ok(Array.isArray(board.columns) && board.columns.length > 0, `columns: ${JSON.stringify(board.columns)}`);
});

test('init offer: a port held by a foreign process prints the reason, the status and the retry line', async () => {
  const port = await freePort();
  const root = sandbox('foreign', port);
  started.push(root);
  // Holds the port and answers nothing, so whose it is cannot be told.
  const holder = spawn(
    process.execPath,
    ['-e', `require("net").createServer((s) => s.destroy()).listen(${port}, "127.0.0.1"); setTimeout(() => process.exit(0), 120000);`],
    { stdio: 'ignore' },
  );
  children.push(holder);
  for (let i = 0; i < 100 && !(await listening(port)); i++) await new Promise((r) => setTimeout(r, 50));

  const r = runOffer(root, ['--answer', 'yes']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /The board did not answer \/api\/board \(run 2 of 2\):/);
  assert.match(r.out, new RegExp(`holds port ${port}`));
  assert.match(r.out, /\/plot-board --status says:/);
  assert.match(r.out, /^Retry: \/plot-board --start$/m);
  assert.equal(holder.exitCode, null, 'the entry stopped the process that held the port');
});

/** Which checkout the board on `port` serves, read from `/api/board`. */
const servedOn = async (port: number) =>
  ((await (await fetch(`http://127.0.0.1:${port}/api/board`)).json()) as { server?: { repo?: string } }).server?.repo;

test("init offer: a port held by another checkout's board starts this board on a free port and leaves the holder", async () => {
  const port = await freePort();
  const a = sandbox('holder', port);
  started.push(a);
  execFileSync(boardctl, ['--start'], { cwd: a, encoding: 'utf8', env: env(), timeout: 120_000 });
  const aPid = Number(fs.readFileSync(path.join(a, '.plot', 'state', 'board.pid'), 'utf8').trim());
  assert.equal(await servedOn(port), a);

  const b = sandbox('mover', port);
  started.push(b);
  const r = runOffer(b, ['--answer', 'yes']);
  const url = /^Board: http:\/\/localhost:(\d+) \(run [12] of 2\)$/m.exec(r.out);
  if (url) moved.push({ root: b, port: Number(url[1]) });
  assert.equal(r.status, 0, r.out);
  assert.ok(url, r.out);
  const chosen = Number(url[1]);
  assert.notEqual(chosen, port, 'the Board: line names the held port');
  assert.match(r.out, new RegExp(`^Pass --port ${chosen} to /plot-board --status and --stop\\.$`, 'm'));
  assert.equal(await servedOn(chosen), b, 'the board on the chosen port does not serve this checkout');

  assert.doesNotThrow(() => process.kill(aPid, 0), "the entry stopped the other checkout's board");
  assert.equal(await servedOn(port), a, "the held port no longer serves the other checkout");

  const bPid = fs.readFileSync(path.join(b, '.plot', 'state', 'board.pid'), 'utf8').trim();
  const again = runOffer(b, ['--answer', 'yes']);
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, new RegExp(`^Board: http://localhost:${chosen} \\(run 1 of 2\\)$`, 'm'));
  assert.equal(fs.readFileSync(path.join(b, '.plot', 'state', 'board.pid'), 'utf8').trim(), bPid, 'a second yes started a second board');
});

test("init offer: the rule reads the sentence plot-boardctl.sh prints for another checkout's board", () => {
  // The line the script prints just before it refuses to stop a board it did not start.
  const lines = fs.readFileSync(boardctl, 'utf8').split('\n');
  const refusal = lines.findIndex((line) => line.includes('Never stop a board you did not start'));
  const printed = /echo "([^"]*)"/.exec(lines[refusal - 1] ?? '')?.[1] ?? '';
  assert.ok(
    printed.includes(ANOTHER_CHECKOUT_REFUSAL) && heldByAnotherCheckout(printed),
    `rule="${ANOTHER_CHECKOUT_REFUSAL}" script="${printed}"`,
  );
});

test('init offer: unattended starts nothing, writes no pidfile, and prints the PLOT-UNASKED line', async () => {
  const port = await freePort();
  const root = sandbox('unattended', port);
  const r = runOffer(root, ['--answer', 'yes'], { PLOT_UNATTENDED: '1' });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out.trim(), UNASKED);
  assert.equal(await listening(port), false, 'something listens on the declared port');
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'board.pid')), false);
});

test('init offer: no prints the two commands and starts nothing', async () => {
  const port = await freePort();
  const root = sandbox('no', port);
  const r = runOffer(root, ['--answer', 'no']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^ {2}\/plot-board --start {3}— the local board; /m);
  assert.match(r.out, /^\/plot-board-setup adopts the board properly/m);
  assert.equal(await listening(port), false);
});

test('init config: the written config carries People and no Worker command, and no runtime file', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-init-offer-config-')));
  made.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  const answers = path.join(root, '.answers.json');
  fs.writeFileSync(answers, JSON.stringify({ definitionOfDone: ['test'] }));

  const out = execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', answers, '--repo', root], {
    encoding: 'utf8',
    env: env({ PLOT_BUDGET_ACCOUNT: 'ada' }),
  });
  const config = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.match(config, /^- \*\*People:\*\* ada = Ada Lovelace$/m, out);
  assert.doesNotMatch(config, /Worker command/);
  assert.equal(fs.existsSync(path.join(root, '.plot', 'worker-prompt.sh')), false);
  assert.equal(fs.existsSync(path.join(root, '.claude', 'agents')), false);
});
