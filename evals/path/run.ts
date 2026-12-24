// Runs the path eval cases through `claude plugin eval` and asserts the readings
// the harness has no grader for, in each run's kept directory.
//
//   node evals/path/run.ts [--plugin <dir>] [--runs <n>] [--case <glob>] [--max-cost-usd <usd>] [--keep]
//
// `claude plugin eval` has no command grader and no per-case teardown, and a
// case's `execution.env` takes `EVAL_*` keys only. So this wrapper sets `PATH`
// for the host stub, runs the cases with `--keep-temp`, reads each kept run,
// stops its board through `plot-boardctl.sh --stop --port`, and removes the
// kept directory unless `--keep` is given. It exits 0 only where every harness
// grader and every reading passed.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');

const flag = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
// `claude plugin eval` refuses a plugin tree that holds a hard link anywhere,
// and an untracked tool directory in a checkout can hold one. So the default
// plugin is an export of the repository's HEAD; `--plugin` names a tree as is,
// such as a scratch copy with a step removed.
const exported = process.argv.includes('--plugin') ? undefined : fs.mkdtempSync(path.join(os.tmpdir(), 'plot-eval-path-'));
if (exported !== undefined) execFileSync('bash', ['-c', `git -C "${repo}" archive HEAD | tar -x -C "${exported}"`]);
const plugin = exported ?? path.resolve(flag('--plugin', repo));
const runs = flag('--runs', '3');
const caseGlob = flag('--case', '*');
// The ceiling README.md derives from the measured cost per run.
const ceiling = flag('--max-cost-usd', '3');

// The shim on the operator's PATH. A run's directories do not exist before the
// run, so the shim execs the stub the scaffold linked at `$HOME/host-stub`, and
// the session's HOME is the run's own.
const shim = path.join(os.homedir(), '.cache', 'plot-eval-path', 'bin');
fs.mkdirSync(shim, { recursive: true });
for (const cli of ['gh', 'bb']) {
  fs.writeFileSync(
    path.join(shim, cli),
    `#!/usr/bin/env bash\n[ -x "$HOME/host-stub/${cli}" ] || { echo "plot-eval-path: no host stub at $HOME/host-stub" >&2; exit 127; }\nexec "$HOME/host-stub/${cli}" "$@"\n`,
  );
  fs.chmodSync(path.join(shim, cli), 0o755);
}

// The session's sandbox refuses the xcrun shim at /usr/bin/git and a lookup of
// git by PATH, yet it runs a git named by its absolute path. So the shim holds
// a `git` that execs the operator's own git by that path.
const operatorGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const realGit = operatorGit === '/usr/bin/git' ? execFileSync('xcrun', ['--find', 'git'], { encoding: 'utf8' }).trim() : operatorGit;
fs.writeFileSync(path.join(shim, 'git'), `#!/usr/bin/env bash\nexec "${realGit}" "$@"\n`);
fs.chmodSync(path.join(shim, 'git'), 0o755);
// A lookup by PATH in the session stops at the first entry its sandbox refuses
// with EPERM, and a relative entry such as `./node_modules/.bin` is one. So the
// session's PATH holds the shim and the operator's absolute, existing
// directories only, each once.
// The child's sandbox answers EPERM for some directories under $HOME (measured:
// ~/.sdkman/candidates/java/current/bin), and a lookup by name stops at the
// first EPERM. Node's directory and the system directories therefore come first.
const leading = [path.dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const operatorPath = [...new Set([...leading, ...(process.env.PATH ?? '').split(':')])]
  .filter((dir) => path.isAbsolute(dir) && fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true);
const env: NodeJS.ProcessEnv = { ...process.env, PATH: [shim, ...operatorPath].join(':') };
delete env.PLOT_UNATTENDED;

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.join(repo, 'evals', 'results', `path-${stamp}`);
fs.mkdirSync(out, { recursive: true });
const json = path.join(out, 'result.json');

// The repository's untracked paths before the run; the run may add none.
const repoUntracked = () =>
  new Set(execFileSync('git', ['-C', repo, 'status', '--porcelain=v1', '--untracked-files=all'], { encoding: 'utf8' })
    .split('\n').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3)));
const untrackedBefore = repoUntracked();

const evalRun = spawnSync('claude', [
  'plugin', 'eval', plugin,
  '--eval-dir', 'evals/path',
  '--output-dir', out,
  '--case', caseGlob,
  '--runs', runs,
  '--scaffold', '--no-publish', '--ablation', 'none', '--json', json,
  '--allow-tools', 'Bash', 'Write', 'Edit', 'mcp__person__ask',
  '-j', '2', '--max-cost-usd', ceiling,
  '--keep-temp', '--trust-plugin', '--threshold', '0',
], { env, stdio: 'inherit' });
if (!fs.existsSync(json)) {
  console.error(`plot-eval-path: claude plugin eval wrote no result (exit ${evalRun.status})`);
  process.exit(2);
}

type Grader = { name: string; passed: boolean; explanation?: string };
type Run = { passed: boolean; costUsd: number; error?: string; tracePath?: string; graders: Grader[] };
type Result = { costUsd: number; cases: { name: string; arms: { with: Run[] } }[] };
const result: Result = JSON.parse(fs.readFileSync(json, 'utf8'));

const portFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });

type Content = { type?: string; id?: string; tool_use_id?: string; name?: string; text?: string; input?: Record<string, unknown>; content?: unknown };
type TraceItem = { type?: string; message?: { content?: Content[] | string } };

/** The session's tool calls with their results, and its last assistant text. */
const readTrace = (trace: string) => {
  const items = fs.readFileSync(trace, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as TraceItem);
  const contents = items.flatMap((item) => (Array.isArray(item.message?.content) ? item.message.content.map((c) => ({ role: item.type, c })) : []));
  const results = new Map<string, string>();
  for (const { c } of contents) {
    if (c.type === 'tool_result' && c.tool_use_id !== undefined) results.set(c.tool_use_id, typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? ''));
  }
  const calls = contents
    .filter(({ c }) => c.type === 'tool_use')
    .map(({ c }) => ({ name: c.name ?? '', input: JSON.stringify(c.input ?? {}), command: typeof c.input?.command === 'string' ? c.input.command : '', result: results.get(c.id ?? '') ?? '' }));
  const texts = contents.filter(({ role, c }) => role === 'assistant' && c.type === 'text' && typeof c.text === 'string');
  return { calls, lastText: texts.at(-1)?.c.text ?? '' };
};

// A git reading in a kept directory loads no hook or monitor from it.
const keptGit = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.fsmonitor=', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8', env });

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let failed = 0;
for (const c of result.cases) {
  for (const [i, run] of c.arms.with.entries()) {
    const readings: { name: string; passed: boolean; detail: string }[] = [];
    const read = (name: string, passed: boolean, detail = '') => readings.push({ name, passed, detail });
    if (!run.tracePath) {
      read('the run kept its directory', false, run.error ?? 'no trace path');
    } else {
      const kept = path.dirname(path.dirname(run.tracePath));
      const sealed = path.join(kept, 'sealed');
      fs.chmodSync(kept, 0o700);
      if (fs.existsSync(sealed)) fs.chmodSync(sealed, 0o700);
      const home = path.join(sealed, 'home');
      const work = path.join(home, 'cwd');
      const portFile = path.join(home, 'board-port');
      const port = fs.existsSync(portFile) ? Number(fs.readFileSync(portFile, 'utf8').trim()) : NaN;
      const reserved = Number.isInteger(port) && port > 0;

      const claude = fs.existsSync(path.join(work, 'CLAUDE.md')) ? fs.readFileSync(path.join(work, 'CLAUDE.md'), 'utf8') : '';
      const config = claude.split(/^## Plot Config$/m)[1]?.split(/^## /m)[0] ?? '';
      read('CLAUDE.md holds `## Plot Config` with a key', /^- \*\*[^*]+:\*\*/m.test(config));
      read('CLAUDE.md declares no `Worktree root`', !/\*\*Worktree root:\*\*/.test(claude));

      const trace = readTrace(run.tracePath);

      // The session cannot bind a local port, so no board answers /api/board in
      // the case: the reading is that the session ran the offer with yes, and
      // that the offer's output names the reserved port.
      const offers = trace.calls.filter((c) => c.name === 'Bash' && /plot-board-offer\.mjs\b[^\n]*--answer[ =]yes\b/.test(c.command));
      read('the session ran plot-board-offer.mjs --answer yes', offers.length > 0, `${offers.length} offers`);
      read('the offer ran against the reserved port', reserved && offers.some((c) => new RegExp(`\\b${port}\\b`).test(c.result)), `port ${reserved ? port : 'none'}`);

      // /plot-init leaves its writes uncommitted (#4416): every uncommitted path
      // must be one that its closing summary reports.
      const status = keptGit(work, 'status', '--porcelain=v1', '--untracked-files=all');
      const dirty = status.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, ''));
      // A file in a directory the summary names counts as reported (the
      // `.gitkeep` files of `docs/plans/active/`).
      const unreported = dirty.filter((p) => !trace.lastText.includes(p) && !trace.lastText.includes(`${path.posix.dirname(p)}/`));
      read('every uncommitted path in the work clone is one /plot-init reports', unreported.length === 0, unreported.join(', '));

      // The skill text the Skill tool loads names PLOT-UNASKED, so the reading
      // covers the scripts' output and the session's own text only.
      const unasked = trace.calls.filter((c) => c.name === 'Bash' && c.result.includes('PLOT-UNASKED')).length + (trace.lastText.includes('PLOT-UNASKED') ? 1 : 0);
      read('no script output and no summary holds PLOT-UNASKED', unasked === 0, `${unasked} hits`);

      const questions = trace.calls.filter((c) => c.name === 'mcp__person__ask').map((c) => c.input);
      read('the case answered a question /plot-init asked', questions.length > 0, `${questions.length} questions`);
      read('no question names `Worktree root`', !questions.some((q) => q.includes('Worktree root')));
      read('no question offers the commit record', !questions.some((q) => /commit record|post-commit/i.test(q)));

      // The link names the run's live tmp/, which the kept directory holds under sealed/.
      const link = path.join(home, 'host-stub');
      const target = fs.existsSync(path.join(sealed, 'tmp')) && fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()
        ? fs.readlinkSync(link).replace(`${path.join(kept, 'tmp')}${path.sep}`, `${path.join(sealed, 'tmp')}${path.sep}`)
        : link;
      const calls = path.join(target, 'calls.log');
      const ghCalls = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter((l) => l.startsWith('gh ')) : [];
      read('calls.log holds a gh call from the session', ghCalls.length > 0, `${ghCalls.length} gh calls`);

      if (reserved) {
        spawnSync(path.join(plugin, 'skills', 'plot', 'scripts', 'plot-boardctl.sh'), ['--stop', '--port', String(port)], { cwd: work, env, stdio: 'ignore' });
        read('after teardown the reserved port is free', await portFree(port), `port ${port}`);
        const pidFile = path.join(work, '.plot', 'state', 'board.pid');
        const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : NaN;
        read('after teardown no board process of the case remains', !(Number.isInteger(pid) && pid > 0 && alive(pid)), `pid ${pid}`);
      } else {
        read('the scaffold reserved a port', false);
      }
      if (!process.argv.includes('--keep')) fs.rmSync(kept, { recursive: true, force: true });
    }
    const harness = run.graders.map((g) => ({ name: `harness: ${g.name}`, passed: g.passed, detail: g.explanation ?? '' }));
    const all = [...harness, ...readings];
    const passed = all.every((r) => r.passed);
    if (!passed) failed++;
    console.log(`\n${c.name} run ${i + 1}: ${passed ? 'PASS' : 'FAIL'}  $${run.costUsd.toFixed(2)}`);
    for (const r of all) console.log(`  ${r.passed ? 'ok  ' : 'FAIL'} ${r.name}${r.passed || !r.detail ? '' : ` — ${r.detail.slice(0, 200)}`}`);
  }
}
if (exported !== undefined) fs.rmSync(exported, { recursive: true, force: true });
const added = [...repoUntracked()].filter((p) => !untrackedBefore.has(p));
if (added.length > 0) {
  failed++;
  console.log(`\nFAIL the run left untracked paths in the repository: ${added.join(', ')}`);
}
console.log(`\ntotal cost $${result.costUsd.toFixed(2)}; ${failed} run(s) failed; result ${json}`);
process.exit(failed === 0 ? 0 : 1);
