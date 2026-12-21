// The five-step path, walked in sequence in one sandbox repository: adopt,
// idea, approve, implement, board. Each step has its own unit test; this file
// holds the seams between them, so a step that silently stops working breaks
// the walk even where every unit test stays green.
//
// The route is the measured one (docs/internal/path-measurements/2026-12-21.md):
// review `in-session`, implementation on the same branch, no plan PR, and a
// person's approval through `plot-approve-command.mjs --who`.
//
// THE TEST DRIVES SCRIPTS AND BUNDLES, NEVER A SESSION. Each step runs the
// commands its skill names; the prose around them is not mechanized here.
//
// THE RUNNING BOARD IS THE EVIDENCE. Step 5 reads the plan's card from
// `/api/board`, in the column the phase map gives `approved`, with its starter.
//
// NO BOARD GOES NEAR PORT 7777. The sandbox declares a free port, a second
// sandbox's board holds that port first, and `after` stops every board this
// file started and removes every directory it created by its exact name.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { makeSandbox, stubHost, TEMPLATE, SCRIPTS, isExecFailure } from './helpers.ts';
import { signalRecorded } from '../reconcile/own-process.ts';

const BOARD = path.join(SCRIPTS, 'board');
const boardctl = path.join(SCRIPTS, 'plot-boardctl.sh');
const artifact = path.join(BOARD, 'board-server.mjs');

const SLUG = 'tally-median';
const BRANCH = `feature/${SLUG}`;
const SLICE = 'Median of a tally';
const HANDLE = 'ada';
const NAME = 'Ada Lovelace';
const PLAN = `docs/plans/2026-12-21-${SLUG}.md`;
const BRIEF = `.plot/briefs/${SLUG}.md`;

// Every directory this file creates and every board it starts, released in `after`.
const made: string[] = [];
const boards: { root: string; port: number }[] = [];
after(() => {
  for (const { root, port } of boards) {
    try {
      execFileSync(boardctl, ['--stop', '--port', String(port)], { cwd: root, stdio: 'ignore', env: env() });
    } catch {
      /* already stopped */
    }
    signalRecorded(path.join(root, '.plot', 'state', 'board.pid'), 'SIGKILL');
  }
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

// The host as `gh` answers for a repository with no PR and no issue: a list is
// empty, and `pr view` exits 1 the way `gh` does. Every other call reads `{}`.
const stub = stubHost(`
  if (argv[0] === 'pr' && argv[1] === 'view') {
    process.stderr.write('no pull requests found for branch "' + (argv[2] ?? '') + '"\\n');
    process.exit(1);
  }
  const listing = (argv[0] === 'pr' || argv[0] === 'issue') && argv[1] === 'list';
  process.stdout.write(listing || (argv[0] === 'api' && /\\/pulls\\?/.test(argv[1] ?? '')) ? '[]' : '{}');
`);
made.push(stub.dir);
const sb = makeSandbox({ name: 'path' });
made.push(sb.root);
const root = fs.realpathSync(sb.root);
const work = fs.realpathSync(sb.work);

/**
 * The environment every step runs in: a person present, the stubbed host first
 * on `PATH`, no installed plugin or npm artifact, and the budget and PR-index
 * homes inside the sandbox.
 */
const env = (over: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${stub.dir}:${process.env.PATH ?? ''}`,
    PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root',
    PLOT_NPM_BIN: '/nonexistent-npm-bin',
    PLOT_BUDGET_HOME: path.join(root, 'budget'),
    PLOT_PR_INDEX_HOME: path.join(root, 'pr-index'),
    PLOT_ISSUE_INDEX_HOME: path.join(root, 'issue-index'),
  };
  delete base.PLOT_UNATTENDED;
  return { ...base, ...over };
};

/** Runs `file` with `args` in `cwd` and answers its exit code and both streams. */
const run = (file: string, args: string[], cwd: string, over: Record<string, string> = {}) => {
  try {
    const out = execFileSync(file, args, { cwd, encoding: 'utf8', env: env(over), timeout: 280_000, stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: 0, out };
  } catch (err) {
    if (!isExecFailure(err)) throw err;
    return { status: err.status ?? -1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: env() });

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

/** The `/api/board` payload fields this file reads. */
type Card = {
  slug: string;
  phase: string;
  started?: boolean;
  facts?: { ownership?: { assignees?: { value?: string[] }; assignedFrom?: { source?: string } | null } };
};
type Payload = {
  columns?: { phase: string; cards: Card[] }[];
  phaseMap?: { name: string; plan: string[] }[];
  server?: { repo?: string };
};

const boardAt = async (port: number): Promise<Payload> =>
  (await (await fetch(`http://127.0.0.1:${port}/api/board`)).json()) as Payload;

// What each step hands to the next.
const walk: { declared: number | null; port: number | null } = { declared: null, port: null };

test('path 1: adopt — the config and the skeleton, committed on the default branch', async () => {
  // A small project with no Plot config: makeSandbox's hub doc carries an empty
  // `## Plot Config`, which adoption would refuse as `already-adopted`.
  git(work, 'config', 'user.name', NAME);
  fs.writeFileSync(path.join(work, 'CLAUDE.md'), '# Tally\n\nSummarises CSV columns.\n');
  fs.writeFileSync(path.join(work, 'README.md'), '# tally\n\nPrints the sum and mean of a CSV column.\n');
  fs.writeFileSync(path.join(work, 'package.json'), `${JSON.stringify({ name: 'tally', private: true, scripts: { test: 'node --test' } }, null, 2)}\n`);
  fs.mkdirSync(path.join(work, 'src'));
  fs.writeFileSync(path.join(work, 'src', 'tally.ts'), 'export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'tally: the first version');
  git(work, 'push', '-q', 'origin', 'main');

  // The config, through the command /plot-init step 3 names. The answers file
  // lives outside the work clone, so it cannot show in `git status`.
  const answers = path.join(root, 'answers.json');
  fs.writeFileSync(answers, JSON.stringify({
    hub: '', definitionOfDone: ['test'], tracker: '', trackerUrl: '', sprintOwner: '', ticketPrefixes: [],
    ci: '', worktreeRoot: '', mainBranch: '', boardSession: false,
  }));
  const wrote = run(path.join(SCRIPTS, 'plot-write-config.sh'), ['--answers', answers, '--repo', work], work, { PLOT_BUDGET_ACCOUNT: HANDLE });

  // The keys /plot-init leaves to a second edit: the board this checkout runs,
  // and the port it is told to use, which another checkout's board holds in
  // the next test.
  walk.declared = await freePort();
  fs.appendFileSync(path.join(work, 'CLAUDE.md'), `- **Board artifact:** ${artifact}\n- **Board port:** ${walk.declared}\n`);

  // The skeleton, as /plot-init step 3 writes it, and the commit that adopts.
  for (const dir of ['active', 'delivered']) {
    fs.mkdirSync(path.join(work, 'docs', 'plans', dir), { recursive: true });
    fs.writeFileSync(path.join(work, 'docs', 'plans', dir, '.gitkeep'), '');
  }
  fs.mkdirSync(path.join(work, '.plot', 'templates'), { recursive: true });
  fs.copyFileSync(TEMPLATE, path.join(work, '.plot', 'templates', 'plan.md'));
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'Adopt Plot');
  git(work, 'push', '-q', 'origin', 'main');

  assert.equal(wrote.status, 0, wrote.out);
  const hub = fs.readFileSync(path.join(work, 'CLAUDE.md'), 'utf8');
  assert.match(hub, /^## Plot Config$/m, wrote.out);
  assert.match(hub, new RegExp(`^- \\*\\*People:\\*\\* ${HANDLE} = ${NAME}$`, 'm'), `adoption wrote no People entry, so the approval names no reviewer:\n${hub}`);
});

test('path 1: adopt — the board starts on a free port while another checkout\'s board holds the declared one', async () => {
  const port = walk.declared;
  assert.ok(port !== null, 'adoption declared no board port');

  // Another checkout's board holds the port this sandbox declares (#4351).
  const decoy = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-e2e-path-decoy-')));
  made.push(decoy);
  git(decoy, 'init', '-q', '-b', 'main');
  git(decoy, 'config', 'user.email', 't@t');
  git(decoy, 'config', 'user.name', 't');
  git(decoy, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(decoy, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(decoy, 'CLAUDE.md'),
    `# decoy\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Board artifact:** ${artifact}\n- **Board port:** ${port}\n`);
  git(decoy, 'add', '-A');
  git(decoy, 'commit', '-qm', 'init');
  boards.push({ root: decoy, port });
  const held = run(boardctl, ['--start'], decoy);
  assert.equal(held.status, 0, `the decoy board did not start: ${held.out}`);
  assert.equal((await boardAt(port)).server?.repo, decoy, 'the decoy board does not serve the decoy checkout');

  // The board, through the entry /plot-init step 6 names.
  const offer = path.join(BOARD, 'plot-board-offer.mjs');
  assert.ok(fs.existsSync(offer), `adoption has no board step: ${offer} does not exist, so the board did not start at /plot-init (stop 1)`);
  const offered = run(process.execPath, [offer, '--answer', 'yes'], work);
  const url = /^Board: http:\/\/localhost:(\d+) \(run [12] of 2\)$/m.exec(offered.out);
  if (url) boards.push({ root: work, port: Number(url[1]) });
  assert.equal(offered.status, 0, `the board did not start at adoption (#4351):\n${offered.out}`);
  assert.ok(url, `the offer printed no Board: line:\n${offered.out}`);
  const chosen = Number(url[1]);
  assert.notEqual(chosen, port, 'the offer named the port the other checkout holds');
  assert.equal((await boardAt(chosen)).server?.repo, work, `the board on ${chosen} does not serve the work clone`);
  assert.equal((await boardAt(port)).server?.repo, decoy, "the offer took the other checkout's port");
  walk.port = chosen;
});

test('path 2: idea — the plan from the shipped template, its one slice under a heading, pushed on the work branch', () => {
  // The ceremony /plot-idea recommends for a one-slice plan: review in-session,
  // implementation on the same branch. Placeholders filled, nothing added.
  const template = fs.readFileSync(path.join(work, '.plot', 'templates', 'plan.md'), 'utf8');
  const text = template
    .replace(/<title>/g, 'Tally also prints the median')
    .replace(/<slug>/g, SLUG)
    .replace('<one-line summary>', 'tally prints the median of a column beside its sum and mean.')
    .replace(/- \*\*Type:\*\* [^\n]*/, '- **Type:** feature')
    .replace(/- \*\*Review:\*\* [^\n]*/, '- **Review:** in-session')
    .replace(/- \*\*Impl:\*\* [^\n]*/, '- **Impl:** same branch')
    .replace('<user-facing change description>', 'tally prints the median of a column.')
    .replace(/^### <Name>$/m, `### ${SLICE}`)
    .replace(/- `feature\/[^`]*` — <description>/, `- \`${BRANCH}\` — the median beside the sum and mean`);
  git(work, 'checkout', '-qb', BRANCH);
  fs.writeFileSync(path.join(work, PLAN), text);
  fs.symlinkSync(`../${path.basename(PLAN)}`, path.join(work, 'docs', 'plans', 'active', `${SLUG}.md`));
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', `plot: ${SLUG}`);
  git(work, 'push', '-qu', 'origin', BRANCH);

  assert.match(text, new RegExp(`^### ${SLICE}\\n\\n- \`${BRANCH}\``, 'm'),
    'the shipped template gives the slice no `### ` heading, so /plot-approve refuses the plan /plot-idea writes (#4359)');
});

test('path 3: approve — a person approves in session, and the plan holds one Approved record and no placeholder', () => {
  const approved = run(process.execPath, [path.join(BOARD, 'plot-approve-command.mjs'), '--who', HANDLE, SLUG], work);
  assert.equal(approved.status, 0, `the approval refused the plan /plot-idea wrote:\n${approved.out}`);
  const text = fs.readFileSync(path.join(work, PLAN), 'utf8');
  assert.match(text, /^- \*\*State:\*\* Approved$/m, approved.out);
  const records = text.split('\n').filter((line) => /\*\*Approved:\*\*/.test(line));
  assert.equal(records.length, 1, `Approved lines (#4353):\n${records.join('\n')}`);
  assert.match(records[0] ?? '', new RegExp(`^- \\*\\*Approved:\\*\\* \\d{4}-\\d{2}-\\d{2}, ${HANDLE}, in-session`));
  assert.doesNotMatch(text, /<date>/, 'the template placeholder survived beside the record (#4353)');
});

test('path 4: implement — the brief and the Started record, committed and pushed on the work branch', () => {
  // /plot-implement without --brief-only on a same-branch plan: step 3 checks
  // out the branch the plan rides, step 4 writes the brief, step 5 adds the
  // Started record, and both are committed where the plan lives.
  assert.equal(git(work, 'branch', '--show-current').trim(), BRANCH);
  git(work, 'fetch', '-q', 'origin', 'main');
  const today = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(path.join(work, '.plot', 'briefs'), { recursive: true });
  fs.writeFileSync(path.join(work, BRIEF),
    `## Implementation brief — ${SLUG}\n\n- **Plan (canonical):** \`${PLAN}\`\n- **Branch:** \`${BRANCH}\`\n- **Ends as:** one PR to \`main\`\n`);
  const file = path.join(work, PLAN);
  const text = fs.readFileSync(file, 'utf8');
  const withStart = text.replace(/^- \*\*Approved:\*\* [^\n]*$/m, (line) => `${line}\n- **Started:** ${today}, ${HANDLE}, \`${BRANCH}\``);
  assert.notEqual(withStart, text, 'the plan holds no Approved record to put the start beside');
  fs.writeFileSync(file, withStart);
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', `plot: book the brief and plan start for ${SLUG}`);
  git(work, 'push', '-q', 'origin', BRANCH);
});

test('path 5: board — the card sits in the column the phase map gives approved, with its starter named', async () => {
  assert.ok(walk.port !== null, 'no board started at adoption, so there is no board to read (step 1)');
  const payload = await boardAt(walk.port);
  const development = payload.phaseMap?.find((entry) => entry.plan.includes('approved'))?.name;
  assert.ok(development, `the phase map names no column for approved: ${JSON.stringify(payload.phaseMap)}`);
  const cards = (payload.columns ?? []).flatMap((column) => column.cards.map((card) => ({ column: column.phase, card })));
  const found = cards.find(({ card }) => card.slug === SLUG);
  assert.ok(found, `the board shows no card for ${SLUG}; cards: ${JSON.stringify(cards.map(({ column, card }) => `${column}:${card.slug}`))}`);
  assert.equal(found.column, development, `${SLUG} sits in ${found.column}, not ${development}`);
  assert.equal(found.card.started, true, `${SLUG} reads as not started`);
  assert.deepEqual(found.card.facts?.ownership?.assignees?.value, [HANDLE], JSON.stringify(found.card.facts?.ownership));
  assert.equal(found.card.facts?.ownership?.assignedFrom?.source, 'started');
});

test('path: the work clone holds no file the path left uncommitted', () => {
  assert.equal(git(work, 'status', '--porcelain', '--untracked-files=all'), '', 'runtime files the init ignore list misses (#4360)');
});

/**
 * The host calls the measured route makes, each a read, with the step that makes it.
 * The boards poll, so how often each appears is not fixed; which ones appear is.
 */
const ROUTE_READS: { call: RegExp; by: string }[] = [
  { call: /^(gh|bb) auth status$/, by: 'plot-board-probe.sh, the git host sign-in the offer and every board start report' },
  { call: /^gh issue list --state (open|closed) --limit 1000 (--search closed:>=\S+ )?--json [a-zA-Z,]+$/, by: "the board's issue inbox" },
  { call: /^gh auth token --hostname github\.com$/, by: "the approve command's host connector, a local token read" },
  {
    call: new RegExp(`^gh api repos/\\{owner\\}/\\{repo\\}/pulls\\?state=all&per_page=100&page=1&head=\\{owner\\}:${BRANCH}$`),
    by: "the board's read of the work branch's PR",
  },
];

test('path: the stubbed host was asked only the reads the route makes', () => {
  // The route has no plan PR and pushes to a local bare origin: no step opens,
  // readies or merges a PR, and no call writes to the host.
  const calls = stub.calls();
  const unexpected = calls.filter((call) => !ROUTE_READS.some(({ call: read }) => read.test(call)));
  assert.deepEqual(unexpected, [], `host calls the route does not make:\n${calls.join('\n')}`);
  assert.ok(calls.includes('gh auth status'), `the board probe read no host sign-in:\n${calls.join('\n')}`);
});
