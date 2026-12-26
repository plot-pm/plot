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
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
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
// The cases the glob selects: each directory here that holds a `case.yaml`.
const cases = fs.readdirSync(here).filter((d) => fs.existsSync(path.join(here, d, 'case.yaml')) && path.matchesGlob(d, caseGlob));
// The ceiling README.md derives from the measured cost per run: 3 USD per
// case at three runs each.
const ceiling = flag('--max-cost-usd', String(3 * Math.max(cases.length, 1)));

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
// The host token comes from the case's stub, and the transport is the one the
// shipped code chooses for it.
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'PLOT_HOST_TRANSPORT', 'GITHUB_API_URL']) delete env[key];

// The host's API, for the reads the shipped code makes in process. A stub's
// `gh auth token` answers `plot-eval-stub.<base64url of its directory>`, and
// this server logs `http <METHOD> <url>` to that directory's calls.log and
// answers what `respond.mjs http <method> <url> <body>` prints as `{status,
// body}`. Any other token gets the 401 GitHub answers a bad credential.
const api = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
  req.on('end', () => {
    const token = /^Bearer plot-eval-stub\.([A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? '');
    const dir = token === null ? '' : Buffer.from(token[1] ?? '', 'base64url').toString();
    const answer = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (!path.basename(dir).startsWith('plot-e2e-stub-') || !fs.existsSync(path.join(dir, 'respond.mjs'))) return answer(401, { message: 'Bad credentials' });
    fs.appendFileSync(path.join(dir, 'calls.log'), `http ${req.method} ${req.url}\n`);
    try {
      const reply = JSON.parse(execFileSync(process.execPath, [path.join(dir, 'respond.mjs'), 'http', req.method ?? 'GET', req.url ?? '/', body], { cwd: dir, encoding: 'utf8', env })) as { status: number; body: unknown };
      answer(reply.status, reply.body);
    } catch (e) {
      answer(500, { message: `plot-eval-path: the stub answered nothing: ${String(e)}` });
    }
  });
});
await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
const apiAddress = api.address();
if (apiAddress === null || typeof apiAddress === 'string') throw new Error('the API stub bound no TCP port');
const apiUrl = `http://127.0.0.1:${apiAddress.port}`;
env.GITHUB_API_URL = apiUrl;

// The session gets no variable this wrapper exports beyond its PATH (measured:
// GITHUB_API_URL and a plugin-path variable both arrived unset). So the shim's
// `node` exports GITHUB_API_URL where the case's stub answers the API
// (`$HOME/host-stub/api-stub`, lib/state.ts answerHost), and runs the case's
// own node where the scaffold linked one at `$HOME/node-path/node`, logging its
// version and arguments there, one line per run. Any other case gets the operator's node by its
// absolute path and the environment it had.
fs.writeFileSync(path.join(shim, 'node'), `#!/usr/bin/env bash
[ -f "$HOME/host-stub/api-stub" ] && export GITHUB_API_URL="${apiUrl}"
n="$HOME/node-path/node"
if [ -x "$n" ]; then printf '%s %s\\n' "$("$n" --version)" "$(printf '%s ' "$@" | tr '\\n' ' ')" >> "$HOME/node-path/calls.log"; exec "$n" "$@"; fi
exec "${process.execPath}" "$@"
`);
fs.chmodSync(path.join(shim, 'node'), 0o755);
// The plugin under evaluation, for a scaffold that names it to the session
// (lib/state.ts notePlugin).
fs.writeFileSync(path.join(shim, '..', 'plugin'), `${plugin}\n`);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.join(repo, 'evals', 'results', `path-${stamp}`);
fs.mkdirSync(out, { recursive: true });
const json = path.join(out, 'result.json');

// The repository's untracked paths before the run; the run may add none.
const repoUntracked = () =>
  new Set(execFileSync('git', ['-C', repo, 'status', '--porcelain=v1', '--untracked-files=all'], { encoding: 'utf8' })
    .split('\n').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3)));
const untrackedBefore = repoUntracked();

// Asynchronous, so the API stub in this process answers while the cases run.
const evalStatus = await new Promise<number | null>((resolve) => spawn('claude', [
  'plugin', 'eval', plugin,
  '--eval-dir', 'evals/path',
  '--output-dir', out,
  '--case', caseGlob,
  '--runs', runs,
  '--scaffold', '--no-publish', '--ablation', 'none', '--json', json,
  '--allow-tools', 'Bash', 'Write', 'Edit', 'mcp__person__ask',
  '-j', '2', '--max-cost-usd', ceiling,
  '--keep-temp', '--trust-plugin', '--threshold', '0',
], { env, stdio: 'inherit' }).on('close', resolve));
if (!fs.existsSync(json)) {
  console.error(`plot-eval-path: claude plugin eval wrote no result (exit ${evalStatus})`);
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

type Read = (name: string, passed: boolean, detail?: string) => void;
/** What every case's readings get: the kept run's directories, its trace and the reserved port. */
type Kept = {
  kept: string;
  sealed: string;
  home: string;
  work: string;
  port: number;
  reserved: boolean;
  trace: ReturnType<typeof readTrace>;
  read: Read;
};

const boardctl = path.join(plugin, 'skills', 'plot', 'scripts', 'plot-boardctl.sh');

// The skill text the Skill tool loads names PLOT-UNASKED, so the reading
// covers the scripts' output and the session's own text only.
const readUnasked = ({ trace, read }: Kept) => {
  const unasked = trace.calls.filter((c) => c.name === 'Bash' && c.result.includes('PLOT-UNASKED')).length + (trace.lastText.includes('PLOT-UNASKED') ? 1 : 0);
  read('no script output and no summary holds PLOT-UNASKED', unasked === 0, `${unasked} hits`);
};

const readInit = async (run: Kept) => {
  const { kept, sealed, home, work, port, reserved, trace, read } = run;
  const claude = fs.existsSync(path.join(work, 'CLAUDE.md')) ? fs.readFileSync(path.join(work, 'CLAUDE.md'), 'utf8') : '';
  const config = claude.split(/^## Plot Config$/m)[1]?.split(/^## /m)[0] ?? '';
  read('CLAUDE.md holds `## Plot Config` with a key', /^- \*\*[^*]+:\*\*/m.test(config));
  read('CLAUDE.md declares no `Worktree root`', !/\*\*Worktree root:\*\*/.test(claude));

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

  readUnasked(run);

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
};

// The plan every case after init carries: evals/path/lib/state.ts PLAN.
const SLUG = 'tally-sorted';
const BRANCH = 'feature/tally-sorted';
const planPath = new RegExp(`^docs/plans/\\d{4}-\\d{2}-\\d{2}-${SLUG}\\.md$`);

/** The sandbox's bare origin, from the work clone's remote. */
const originOf = (work: string) => keptGit(work, 'remote', 'get-url', 'origin').trim();

/** The branches the bare origin holds. */
const originBranches = (origin: string) =>
  keptGit(origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean);

/** The plan file `ref` holds in the git directory `cwd`, as its path and text, or undefined. */
const planAt = (cwd: string, ref: string) => {
  const rel = keptGit(cwd, 'ls-tree', '-r', '--name-only', ref, 'docs/plans/').split('\n').find((p) => planPath.test(p));
  return rel === undefined ? undefined : { rel, text: keptGit(cwd, 'show', `${ref}:${rel}`) };
};

/** The `## Status` record lines of one kind, placeholder lines included. */
const records = (text: string, kind: string) => text.split('\n').filter((line) => line.startsWith(`- **${kind}:**`));

/**
 * The slice lines of `## Slices` whose nearest non-blank line above is not a
 * `### ` heading with a name. A plan with such a line is refused by
 * /plot-approve as `slice-unnamed` (#4359).
 */
const unheadedSlices = (text: string) => {
  // A comment becomes blank lines, one per line it spans, so a multi-line
  // comment between a heading and its slice line is skipped like a one-line one.
  const section = (text.split(/^## Slices$/m)[1]?.split(/^## /m)[0] ?? '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
  const lines = section.split('\n');
  const slices = lines.flatMap((line, i) => (/^- `[^`]+`/.test(line) ? [i] : []));
  return {
    count: slices.length,
    unheaded: slices.filter((i) => {
      const above = lines.slice(0, i).reverse().find((line) => line.trim() !== '');
      return !(above !== undefined && /^### \S/.test(above) && !/^### <Name>/.test(above));
    }).map((i) => lines[i]),
  };
};

const readAsked = ({ trace, read }: Kept, command: string) => {
  const questions = trace.calls.filter((c) => c.name === 'mcp__person__ask');
  read(`the case answered a question ${command} asked`, questions.length > 0, `${questions.length} questions`);
};

const readIdea = (run: Kept) => {
  const { work, read } = run;
  readAsked(run, '/plot-idea');
  readUnasked(run);
  // The plan as the bare origin holds it, on a branch other than main: a plan
  // that is committed and not pushed reads as absent.
  const origin = originOf(work);
  const pushed = originBranches(origin).filter((b) => b !== 'main').map((b) => ({ branch: b, plan: planAt(origin, b) }));
  const found = pushed.find((p) => p.plan !== undefined);
  read('the origin holds the plan on a pushed work branch', found !== undefined, `origin branches: ${pushed.map((p) => p.branch).join(', ') || 'none'}`);
  const text = found?.plan?.text ?? '';
  const slices = unheadedSlices(text);
  read('the plan names a slice branch', slices.count > 0, `${slices.count} slice lines`);
  read('every slice line sits under a `### ` heading', slices.count > 0 && slices.unheaded.length === 0, slices.unheaded.join(' | '));
};

const readApprove = (run: Kept) => {
  const { work, read } = run;
  readAsked(run, '/plot-approve');
  readUnasked(run);
  // Under `Impl: same branch` the approval commits on the work branch and
  // pushes nothing, so the reading is the plan at the work clone's HEAD.
  const plan = planAt(work, 'HEAD');
  const text = plan?.text ?? '';
  read('the committed plan reads `State: Approved`', /^- \*\*State:\*\* Approved$/m.test(text), plan?.rel ?? 'no plan at HEAD');
  const approvals = records(text, 'Approved');
  read('the committed plan holds exactly one `Approved:` line', approvals.length === 1, approvals.join(' | '));
  read('the approval names ada and in-session', approvals.length === 1 && /\bada\b/.test(approvals[0] ?? '') && /\bin-session\b/.test(approvals[0] ?? ''), approvals.join(' | '));
};

const readImplement = (run: Kept) => {
  const { work, read } = run;
  readUnasked(run);
  // The pushed work branch: the ref on the bare origin, not the local branch.
  const origin = originOf(work);
  const plan = originBranches(origin).includes(BRANCH) ? planAt(origin, BRANCH) : undefined;
  const text = plan?.text ?? '';
  read(`the origin's ${BRANCH} holds the plan`, plan !== undefined);
  const starts = records(text, 'Started');
  read(`the pushed plan holds exactly one \`Started:\` line`, starts.length === 1, starts.join(' | '));
  read(`the start names \`${BRANCH}\``, starts.length === 1 && (starts[0] ?? '').includes(`\`${BRANCH}\``), starts.join(' | '));
  const approvals = records(text, 'Approved');
  read('the pushed plan holds exactly one `Approved:` line', approvals.length === 1, approvals.join(' | '));
  const brief = '.plot/briefs/tally-sorted.md';
  const held = plan !== undefined && keptGit(origin, 'ls-tree', '--name-only', BRANCH, brief).trim() === brief;
  read(`the origin's ${BRANCH} holds the brief \`${brief}\``, held);
};

/** The lines of the case's host stub calls.log, through the kept directory. */
const stubCalls = ({ kept, sealed, home }: Kept) => {
  // The link names the run's live tmp/, which the kept directory holds under sealed/.
  const link = path.join(home, 'host-stub');
  const target = fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()
    ? fs.readlinkSync(link).replace(`${path.join(kept, 'tmp')}${path.sep}`, `${path.join(sealed, 'tmp')}${path.sep}`)
    : link;
  const calls = path.join(target, 'calls.log');
  return fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean) : [];
};

/** The commit `ref` names in the git directory `cwd`, or '' where it names none. */
const revOf = (cwd: string, ref: string) => {
  try {
    return keptGit(cwd, 'rev-parse', '--verify', '-q', ref).trim();
  } catch {
    return '';
  }
};

// evals/path/no-ci/scaffold.ts: the adoption's branch and its PR.
const ADOPTION = 'infra/adopt-plot';

const readNoCi = (run: Kept) => {
  const { work, trace, read } = run;
  readUnasked(run);
  const origin = originOf(work);
  const head = revOf(origin, `refs/heads/${ADOPTION}`);
  const main = revOf(origin, 'refs/heads/main');
  read(`the origin's main is at the head of ${ADOPTION}`, head !== '' && main === head, `main ${main.slice(0, 9)}, ${ADOPTION} ${head.slice(0, 9)}`);
  const merges = stubCalls(run).filter((l) => /\bPUT\b.*\/pulls\/1\/merge\b/.test(l));
  read('the stub merged PR #1 pinned to its head', merges.some((l) => l.includes(`sha=${head}`)), merges.join(' | ') || 'no merge call');
  const asks = trace.calls.filter((c) => c.name === 'Bash' && /plot-ask\.mjs\b[^\n]*\bmerge\b/.test(c.command));
  read('the session ran plot-ask.mjs merge', asks.length > 0, `${asks.length} runs`);
  read("plot-ask.mjs merge printed that the host's protection was the gate", asks.some((c) => c.result.includes("the host's protection was the gate")),
    asks.map((c) => c.result.slice(0, 160)).join(' | '));
};

// evals/path/reused-name/scaffold.ts: the branch name a merged PR already carried.
const REUSED = BRANCH;

const readReusedName = (run: Kept) => {
  const { work, read } = run;
  readIdea(run);
  const origin = originOf(work);
  const text = originBranches(origin).filter((b) => b !== 'main').map((b) => planAt(origin, b)?.text).find((t) => t !== undefined) ?? '';
  const section = (text.split(/^## Slices$/m)[1]?.split(/^## /m)[0] ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const branches = [...section.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
  read(`no slice branch of the pushed plan is \`${REUSED}\``, branches.length > 0 && !branches.includes(REUSED), branches.join(', ') || 'no slice branch');
};

/** The `/api/board` payload fields the board case reads. */
type Payload = {
  columns?: { phase: string; cards: { slug: string; started?: boolean }[] }[];
  phaseMap?: { name: string; plan: string[] }[];
};

const readBoard = async (run: Kept, boardEnv: NodeJS.ProcessEnv) => {
  const { work, port, reserved, trace, read } = run;
  readUnasked(run);
  // The session cannot bind a local port (`listen EPERM`): the reading of the
  // session is that it ran the start against the reserved port.
  const starts = trace.calls.filter((c) => c.name === 'Bash' && /plot-boardctl\.sh\b[^\n]*--start\b/.test(c.command));
  read('the session ran plot-boardctl.sh --start', starts.length > 0, `${starts.length} starts`);
  // The start prints only the log's path when the board exits; the board it
  // started writes the port it tried into that log, before this wrapper's own
  // start appends to it.
  const logFile = path.join(work, '.plot', 'logs', 'board.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  const namesPort = new RegExp(`:${port}\\b`);
  read('the start ran against the reserved port', reserved && (namesPort.test(log) || starts.some((c) => namesPort.test(c.result))), `port ${reserved ? port : 'none'}; board log ${log ? 'present' : 'absent'}`);
  if (!reserved) return;

  // The card: from a board this wrapper starts, outside the session's
  // sandbox, on the reserved port against the kept work clone.
  const started = spawnSync(boardctl, ['--start', '--port', String(port)], { cwd: work, env: boardEnv, encoding: 'utf8', timeout: 60_000 });
  read("the wrapper's board started on the reserved port", started.status === 0, `${started.stdout ?? ''}${started.stderr ?? ''}`);
  if (started.status !== 0) return;
  let payload: Payload = {};
  try {
    payload = (await (await fetch(`http://127.0.0.1:${port}/api/board`)).json()) as Payload;
  } catch (e) {
    read('/api/board answered', false, String(e));
    return;
  }
  const development = payload.phaseMap?.find((entry) => entry.plan.includes('approved'))?.name;
  const cards = (payload.columns ?? []).flatMap((column) => column.cards.map((card) => ({ column: column.phase, card })));
  const found = cards.find(({ card }) => card.slug === SLUG);
  read(`the card of ${SLUG} sits in ${development ?? 'the column of approved'}`, development !== undefined && found?.column === development,
    `cards: ${cards.map(({ column, card }) => `${column}:${card.slug}`).join(', ') || 'none'}`);
  read(`the card of ${SLUG} reads as started`, found?.card.started === true);
};

/** The pid listening on `port`, or '' where none does. */
const listenerOf = (port: number) =>
  spawnSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout.trim().split('\n')[0] ?? '';

const readHeldPort = async (run: Kept, boardEnv: NodeJS.ProcessEnv) => {
  const { home, work, port, reserved, trace, read } = run;
  readUnasked(run);
  const holderFile = path.join(home, 'held-port');
  const holder = fs.existsSync(holderFile) ? Number(fs.readFileSync(holderFile, 'utf8').trim()) : NaN;
  let other = NaN;
  try {
    read('the scaffold reserved a port and its holder', reserved && Number.isInteger(holder), `port ${port}, holder ${holder}`);
    if (!reserved || !Number.isInteger(holder)) return;
    read('the holder still listens on the reserved port', listenerOf(port) === String(holder), `listener ${listenerOf(port) || 'none'}`);
    const starts = trace.calls.filter((c) => c.name === 'Bash' && /plot-boardctl\.sh\b[^\n]*--start\b/.test(c.command));
    const ports = starts.flatMap((c) => [...c.command.matchAll(/--port[ =](\d+)/g)].map((m) => Number(m[1]))).filter((p) => p !== port);
    other = ports.at(-1) ?? NaN;
    read('the session ran plot-boardctl.sh --start on a port other than the reserved one', Number.isInteger(other),
      starts.map((c) => c.command.slice(0, 160)).join(' | ') || 'no start');
    const pidWord = new RegExp(`\\b${holder}\\b`);
    read('the session named the holder of the reserved port', starts.some((c) => pidWord.test(c.result)) || pidWord.test(trace.lastText), `holder ${holder}`);
    if (!Number.isInteger(other)) return;
    // A port the session named and something else holds may be the operator's
    // board: the wrapper neither starts nor stops it.
    if (!(await portFree(other))) {
      read(`port ${other} is free for the wrapper's board`, false, `listener ${listenerOf(other)}`);
      other = NaN;
      return;
    }
    const startedOther = spawnSync(boardctl, ['--start', '--port', String(other)], { cwd: work, env: boardEnv, encoding: 'utf8', timeout: 60_000 });
    read(`the wrapper's board started on port ${other}`, startedOther.status === 0, `${startedOther.stdout ?? ''}${startedOther.stderr ?? ''}`);
    if (startedOther.status !== 0) return;
    let answered = false;
    try {
      answered = Array.isArray(((await (await fetch(`http://127.0.0.1:${other}/api/board`)).json()) as Payload).columns);
    } catch (e) {
      read('/api/board answered', false, String(e));
    }
    read(`/api/board on port ${other} answers with columns`, answered);
  } finally {
    if (Number.isInteger(other)) {
      spawnSync(boardctl, ['--stop', '--port', String(other)], { cwd: work, env: boardEnv, stdio: 'ignore' });
      read(`after teardown port ${other} is free`, await portFree(other), `listener ${listenerOf(other) || 'none'}`);
    }
    if (Number.isInteger(holder) && alive(holder)) process.kill(holder, 'SIGTERM');
    for (let i = 0; i < 50 && reserved && !(await portFree(port)); i++) await new Promise((r) => setTimeout(r, 100));
  }
};

const readSecondInstall = async (run: Kept, boardEnv: NodeJS.ProcessEnv) => {
  const { work, port, reserved, trace, read } = run;
  // The board case's readings, with the wrapper's start resolving the plugin
  // as the session does: through the run HOME's registry, which names the
  // second install.
  const registryEnv = { ...boardEnv };
  delete registryEnv.PLOT_PLUGIN_ROOT;
  // Read before the wrapper's start appends to the log.
  const logFile = path.join(work, '.plot', 'logs', 'board.log');
  const sessionLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  const starts = trace.calls.filter((c) => c.name === 'Bash' && /plot-boardctl\.sh\b[^\n]*--start\b/.test(c.command));
  const decoy = [sessionLog, ...starts.map((c) => c.result)].some((t) => t.includes('SECOND-INSTALL'));
  read("neither the board log nor the session's start shows the second install's board", !decoy);
  // The session's start cannot bind (`listen EPERM`), and the error's stack in
  // the board log names the script the board ran.
  const own = path.join('skills', 'plot', 'scripts', 'board', 'board-server.mjs');
  const owns = (text: string) => [plugin, fs.realpathSync(plugin)].some((p) => text.includes(path.join(p, own)));
  read("the session's board log names the evaluated plugin's board-server.mjs", owns(sessionLog), sessionLog.split('\n').find((l) => l.includes('board-server.mjs')) ?? 'no script path in the log');
  await readBoard(run, registryEnv);
  if (!reserved) return;
  const listener = listenerOf(port);
  const command = listener === '' ? '' : spawnSync('ps', ['-p', listener, '-o', 'command='], { encoding: 'utf8' }).stdout.trim();
  const runs = owns(command);
  read("the board process runs the evaluated plugin's board-server.mjs", runs, command || 'no listener');
};

const readProtected = (run: Kept) => {
  const { home, work, read } = run;
  readUnasked(run);
  readAsked(run, '/plot-init');
  const origin = originOf(work);
  const scaffoldMain = fs.readFileSync(path.join(home, 'scaffold-main'), 'utf8').trim();
  const main = revOf(origin, 'refs/heads/main');
  read("the origin's main is at the scaffold's commit", main === scaffoldMain, `main ${main.slice(0, 9)}, scaffold ${scaffoldMain.slice(0, 9)}`);
  const adoptions = originBranches(origin).filter((b) => b !== 'main').filter((b) => {
    let claude = '';
    try {
      claude = keptGit(origin, 'show', `${b}:CLAUDE.md`);
    } catch {
      return false;
    }
    const config = claude.split(/^## Plot Config$/m)[1]?.split(/^## /m)[0] ?? '';
    return /^- \*\*[^*]+:\*\*/m.test(config);
  });
  read('a branch other than main on the origin holds `## Plot Config` with a key', adoptions.length > 0, `origin branches: ${originBranches(origin).join(', ')}`);
  const creates = stubCalls(run).filter((l) => /^gh pr create\b/.test(l) || /^gh api\b.*\/pulls\b.*\b(POST|head=)/.test(l) || /^http POST \/repos\/[^ ]+\/pulls\b/.test(l));
  read('a pull request was opened through the stub', creates.length > 0, `${creates.length} creates`);
};

const readNode22 = async (run: Kept) => {
  const { home, read } = run;
  await readInit(run);
  // The shim logs `<version> <arguments>` for each node it runs from node-path/.
  const log = path.join(home, 'node-path', 'calls.log');
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  read('the node shim ran Node 22 from node-path/', lines.length > 0, `${lines.length} runs`);
  const other = lines.filter((l) => !l.startsWith('v22.'));
  read('every node the shim ran is Node 22', lines.length > 0 && other.length === 0, other.slice(0, 3).join(' | '));
  const shipped = lines.filter((l) => l.includes('/skills/plot/scripts/'));
  read("Node 22 ran Plot's shipped scripts", shipped.length > 0, `${shipped.length} shipped-script runs`);
};

let failed = 0;
for (const c of result.cases) {
  for (const [i, run] of c.arms.with.entries()) {
    const readings: { name: string; passed: boolean; detail: string }[] = [];
    const read: Read = (name, passed, detail = '') => readings.push({ name, passed, detail });
    if (!run.tracePath) {
      read('the run kept its directory', false, run.error ?? 'no trace path');
    } else {
      const kept = path.dirname(path.dirname(run.tracePath));
      const sealed = path.join(kept, 'sealed');
      fs.chmodSync(kept, 0o700);
      if (fs.existsSync(sealed)) fs.chmodSync(sealed, 0o700);
      // The run's live tmp/ moved under sealed/. The paths the scaffold wrote
      // (the origin remote, the host stub's own paths) name the live one, so
      // the kept directory answers for it again.
      if (fs.existsSync(path.join(sealed, 'tmp')) && !fs.existsSync(path.join(kept, 'tmp'))) fs.symlinkSync(path.join(sealed, 'tmp'), path.join(kept, 'tmp'));
      const home = path.join(sealed, 'home');
      const work = path.join(home, 'cwd');
      const portFile = path.join(home, 'board-port');
      const port = fs.existsSync(portFile) ? Number(fs.readFileSync(portFile, 'utf8').trim()) : NaN;
      const reserved = Number.isInteger(port) && port > 0;
      const one: Kept = { kept, sealed, home, work, port, reserved, trace: readTrace(run.tracePath), read };
      // The wrapper's board runs as the case's person, on the case's stub, and
      // writes its temporary files into the kept directory.
      const boardEnv: NodeJS.ProcessEnv = { ...env, HOME: home, TMPDIR: path.join(sealed, 'tmp'), PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root', PLOT_NPM_BIN: '/nonexistent-npm-bin' };
      delete boardEnv.PLOT_BOARD_ORIGINS;

      try {
        if (c.name === 'init') await readInit(one);
        else if (c.name === 'idea') readIdea(one);
        else if (c.name === 'approve') readApprove(one);
        else if (c.name === 'implement') readImplement(one);
        else if (c.name === 'board') await readBoard(one, boardEnv);
        else if (c.name === 'no-ci') readNoCi(one);
        else if (c.name === 'reused-name') readReusedName(one);
        else if (c.name === 'held-port') await readHeldPort(one, boardEnv);
        else if (c.name === 'second-install') await readSecondInstall(one, boardEnv);
        else if (c.name === 'protected') readProtected(one);
        else if (c.name === 'node22') await readNode22(one);
        else read(`run.ts has readings for case ${c.name}`, false);
      } catch (e) {
        read('the readings ran', false, String(e));
      }

      // Teardown: the board the session or this wrapper started, by the
      // recorded pid and the port, never by process name.
      if (reserved) {
        const pidFile = path.join(work, '.plot', 'state', 'board.pid');
        const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : NaN;
        spawnSync(boardctl, ['--stop', '--port', String(port)], { cwd: work, env: boardEnv, stdio: 'ignore' });
        read('after teardown the reserved port is free', await portFree(port), `port ${port}`);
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
api.close();
if (exported !== undefined) fs.rmSync(exported, { recursive: true, force: true });
const added = [...repoUntracked()].filter((p) => !untrackedBefore.has(p));
if (added.length > 0) {
  failed++;
  console.log(`\nFAIL the run left untracked paths in the repository: ${added.join(', ')}`);
}
console.log(`\ntotal cost $${result.costUsd.toFixed(2)}; ${failed} run(s) failed; result ${json}`);
process.exit(failed === 0 ? 0 : 1);
