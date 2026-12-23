// Contract test for skills/plot/scripts/plot-open-pr.sh — the mechanical half
// of opening a slice's pull request.
//
// THE ACTION THAT HAD NO CONTROLLER. Measured 2026-09-08: three PRs were opened
// with `gh pr create` because no endpoint offered it, and the sprint before,
// fifteen branches carried finished work nobody could see because no PR was
// raised at all. So the properties asserted here are the ones a hand-run
// `pr create` cannot have — that the title comes from the plan, that a branch a
// PR already carries is refused by number, and that a branch carrying nothing
// but a marker is NAMED rather than opened silently.
//
// The host CLI is PATH-stubbed: `gh` records its argv, so a test can assert
// what was sent to `pr create` without opening anything.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const openPr = path.join(SCRIPTS, 'plot-open-pr.sh');

let tmp: string, origin: string, repo: string, stubDir: string, statePath: string;

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', cwd });
}

function run(args: string[], { cwd = repo, expectFail = false } = {}) {
  // Stderr is redirected to a file rather than captured, because a SUCCESSFUL
  // run's stderr is a property under test here: the marker notice goes to the
  // operator's terminal on a run that opens the PR and exits 0.
  const errFile = path.join(stubDir, 'stderr.txt');
  const errFd = fs.openSync(errFile, 'w');
  try {
    const out = execFileSync('bash', [openPr, ...args], {
      encoding: 'utf8',
      cwd,
      env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' },
      stdio: ['pipe', 'pipe', errFd],
    });
    fs.closeSync(errFd);
    const err = fs.readFileSync(errFile, 'utf8');
    if (expectFail) assert.fail(`expected a refusal, got:\n${out}\n${err}`);
    return { code: 0, out, err };
  } catch (caught) {
    const e = execFailure(caught);
    try { fs.closeSync(errFd); } catch { /* already closed by the success path */ }
    const err = fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8') : '';
    if (!expectFail) assert.fail(`unexpected failure:\n${e.stdout}\n${err}`);
    return { code: e.status, out: e.stdout || '', err };
  }
}

/** The stubbed host's view of the world — which PRs exist, and on which heads. */
type HostPr = { number: number; title: string; state: string; head: string };

function setHostState(s: { prs: HostPr[] }) {
  fs.writeFileSync(statePath, JSON.stringify(s));
}

/** What the stub was asked to do, one `gh …` line per call. */
function calls() {
  const log = path.join(stubDir, 'calls.log');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
}

/** The fields of the REST create call, as `--key value` flags the stub recorded. */
function created() {
  const file = path.join(stubDir, 'created.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

const PLAN = `# A plan with waves

## Status

- **State:** Approved
- **Type:** feature
- **Review:** pr
- **Impl:** own branches

## Branches

### The slice that opens its own PR
- \`feature/alpha\` — the first

### A second slice, named differently
- \`feature/beta\` — the second
`;

before(() => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-openpr-stub-'));
  statePath = path.join(stubDir, 'state.json');
  fs.writeFileSync(path.join(stubDir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "gh $*" >> "${stubDir}/calls.log"
exec node "${stubDir}/gh.mjs" "$@"
`);
  fs.chmodSync(path.join(stubDir, 'gh'), 0o755);
  fs.writeFileSync(path.join(stubDir, 'gh.mjs'), `
import fs from 'node:fs';
const argv = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(${JSON.stringify(statePath)}, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'list') {
  // The host CLI's own shape: a JSON ARRAY whose head field is headRefName.
  // plot-host.sh reshapes it to the {number,title,state,head} lines its callers
  // read, so a stub emitting the reshaped form would test a wire nobody uses.
  process.stdout.write(JSON.stringify(state.prs.map((p) => ({
    number: p.number, title: p.title, state: p.state, headRefName: p.head,
    isDraft: false, statusCheckRollup: [], mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN', reviewDecision: null, url: 'https://example.invalid/pr/' + p.number,
  }))));
} else if (argv[0] === 'api' && argv[1] === '-X' && argv[2] === 'POST' && argv[3].endsWith('/pulls')) {
  // The REST create: \`-f key=value\` fields. They are recorded as the
  // \`--key value\` flags a slice PR asks for, and \`draft=true\` as \`--draft\`,
  // because what a slice PR SAYS is the property under test.
  const said = [];
  for (let i = 4; i < argv.length; i++) {
    if (argv[i] !== '-f' && argv[i] !== '-F') continue;
    const [key, ...rest] = argv[++i].split('=');
    const value = rest.join('=');
    if (key === 'draft') { if (value === 'true') said.push('--draft'); } else said.push('--' + key, value);
  }
  fs.writeFileSync(${JSON.stringify(path.join(stubDir, 'created.json'))}, JSON.stringify(said));
  process.stdout.write(JSON.stringify({ html_url: 'https://example.invalid/pr/900' }));
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else {
  process.stdout.write('{}');
}
`);
});

after(() => {
  fs.rmSync(stubDir, { recursive: true, force: true });
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/**
 * A fresh sandbox: a bare origin, a plan naming two branches, and a branch
 * carrying whatever the caller asked for.
 */
function makeRepo({ files = { 'src/alpha.ts': 'export const a = 1;\n' }, branch = 'feature/alpha' }: { files?: Record<string, string>; branch?: string } = {}) {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-openpr-'));
  origin = path.join(tmp, 'origin.git');
  repo = path.join(tmp, 'repo');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');

  fs.writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n');
  fs.mkdirSync(path.join(repo, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs', 'plans', '2026-09-09-a-plan-with-waves.md'), PLAN);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plan');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'remote', 'set-head', 'origin', 'main');

  if (branch) {
    git(repo, 'checkout', '-q', '-b', branch);
    for (const [rel, body] of Object.entries(files)) {
      fs.mkdirSync(path.join(repo, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(repo, rel), body);
    }
    if (Object.keys(files).length > 0) {
      git(repo, 'add', '-A');
      git(repo, 'commit', '-qm', 'plot: build the board artifact');
    }
  }
  setHostState({ prs: [] });
  return repo;
}

beforeEach(() => {
  const log = path.join(stubDir, 'calls.log');
  if (fs.existsSync(log)) fs.rmSync(log);
  const made = path.join(stubDir, 'created.json');
  if (fs.existsSync(made)) fs.rmSync(made);
});

// --- the title and body -----------------------------------------------------

test('open-pr: the title is the plan title and the wave heading, never the last commit subject', () => {
  makeRepo();
  run([]);

  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  const title = argv[argv.indexOf('--title') + 1];
  assert.equal(title, 'A plan with waves: The slice that opens its own PR');
  // The branch's only commit says `plot: build the board artifact`, which is
  // what a title taken from git would have read.
  assert.doesNotMatch(title, /board artifact/);
});

test('open-pr: the body names the plan and the brief', () => {
  makeRepo();
  fs.mkdirSync(path.join(repo, '.plot', 'briefs'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.plot', 'briefs', 'alpha.md'), '# brief\n');
  run([]);

  const argv = created();
  const body = argv[argv.indexOf('--body') + 1];
  assert.match(body, /a-plan-with-waves/, `the plan must be named:\n${body}`);
  assert.match(body, /docs\/plans\/2026-09-09-a-plan-with-waves\.md/);
  assert.match(body, /\.plot\/briefs\/alpha\.md/, `the brief must be named:\n${body}`);
});

test('open-pr: a slice with no brief still opens, naming only its plan', () => {
  makeRepo();
  run([]);

  const argv = created();
  const body = argv[argv.indexOf('--body') + 1];
  assert.doesNotMatch(body, /Brief:/);
  assert.match(body, /a-plan-with-waves/);
});

test('open-pr: each branch gets its own wave heading', () => {
  makeRepo({ branch: 'feature/beta', files: { 'src/beta.ts': 'export const b = 2;\n' } });
  run([]);

  const argv = created();
  assert.equal(argv[argv.indexOf('--title') + 1], 'A plan with waves: A second slice, named differently');
});

test('open-pr: --draft opens a draft, and the default does not', () => {
  makeRepo();
  run([]);
  assert.ok(!created().includes('--draft'), 'the default must not be a draft');

  makeRepo();
  run(['--draft']);
  assert.ok(created().includes('--draft'));
});

test('open-pr: --dry-run opens nothing and prints the decision', () => {
  makeRepo();
  const { out } = run(['--dry-run']);

  assert.equal(created(), null, `--dry-run must open nothing:\n${calls()}`);
  const decided = JSON.parse(out);
  assert.equal(decided.outcome, 'decided');
  assert.equal(decided.title, 'A plan with waves: The slice that opens its own PR');
});

// --- what the branch carries ------------------------------------------------

test('open-pr: a branch carrying nothing but a marker is named, and opens anyway', () => {
  makeRepo({ files: { 'PLOT-BLOCKED.md': 'PLOT-BLOCKED: which adapter?\n' } });
  const { err } = run([]);

  assert.match(err, /carries no implementation/, `the operator must be told:\n${err}`);
  const argv = created();
  assert.ok(argv, 'it reports and never refuses — the PR is still opened');
  const body = argv[argv.indexOf('--body') + 1];
  assert.match(body, /carries no implementation/, `and the PR says so:\n${body}`);
  assert.match(body, /deferred:/, 'naming the annotation that settles it');
});

test('open-pr: a documentation-only branch carried work', () => {
  makeRepo({ files: { 'docs/note.md': '# a note\n' } });
  const { err } = run([]);

  assert.doesNotMatch(err, /carries no implementation/);
  const body = created()[created().indexOf('--body') + 1];
  assert.doesNotMatch(body, /carries no implementation/);
});

// --- the four refusals ------------------------------------------------------

test('open-pr: refuses a branch no plan names', () => {
  makeRepo({ branch: 'feature/unnamed' });
  const { err } = run([], { expectFail: true });

  assert.match(err, /no plan names 'feature\/unnamed'/);
  assert.equal(created(), null, 'a refusal opens nothing');
});

// --- a plan-less infra/ branch (G023, #4249) ----------------------------------

const prefixesWithoutInfra = () => {
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Branch prefixes:** idea/, feature/, bug/, docs/\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n');
  git(repo, 'commit', '-qam', 'no infra prefix');
};

test('open-pr: a plan-less infra/ branch with --reason opens, and the body carries the reason', () => {
  makeRepo({ branch: 'infra/x' });
  run(['--reason', 'Raise the CI timeout to 30 minutes']);
  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--title') + 1], 'Raise the CI timeout to 30 minutes');
  assert.match(argv[argv.indexOf('--body') + 1], /Reason: Raise the CI timeout to 30 minutes/);
});

test('open-pr: a plan-less infra/ branch with no reason refuses: no plan names it', () => {
  makeRepo({ branch: 'infra/x' });
  const { err } = run([], { expectFail: true });
  assert.match(err, /no plan names 'infra\/x'/);
  assert.match(err, /--reason/);
  assert.equal(created(), null, 'a refusal opens nothing');
});

test('open-pr: a plan-less feature/ branch with --reason still refuses: no plan names it', () => {
  makeRepo({ branch: 'feature/x' });
  const { err } = run(['--reason', 'no plan needed'], { expectFail: true });
  assert.match(err, /no plan names 'feature\/x'/);
  assert.doesNotMatch(err, /--reason/);
  assert.equal(created(), null);
});

test('open-pr: an infra/ branch with --reason refuses where Branch prefixes lists no infra/', () => {
  makeRepo({ branch: 'infra/x' });
  prefixesWithoutInfra();
  const { err } = run(['--reason', 'Raise the CI timeout'], { expectFail: true });
  assert.match(err, /no plan names 'infra\/x'/);
  assert.equal(created(), null);
});

test('open-pr: refuses a branch a PR already carries, naming the number', () => {
  makeRepo();
  setHostState({ prs: [{ number: 846, title: 'whatever', state: 'OPEN', head: 'feature/alpha' }] });
  const { err } = run([], { expectFail: true });

  assert.match(err, /#846 already carries/);
  assert.equal(created(), null);
});

test('open-pr: a merged PR counts as carrying the branch too', () => {
  makeRepo();
  setHostState({ prs: [{ number: 12, title: 'done', state: 'MERGED', head: 'feature/alpha' }] });
  const { err } = run([], { expectFail: true });

  assert.match(err, /#12 already carries/);
});

// --- which PR row carries the branch (#1093) --------------------------------

test('open-pr: a closed, unmerged PR carries nothing — the PR opens, naming it', () => {
  // MEASURED 2026-09-30 on `bug/a-state-sweep-is-one-request`: #1089 was opened,
  // closed 38 s later, and the branch force-pushed, so GitHub refuses to reopen
  // it. Every later run refused `pr-exists` while the branch held two finished
  // commits.
  makeRepo();
  setHostState({ prs: [{ number: 1089, title: 'closed early', state: 'CLOSED', head: 'feature/alpha' }] });
  const { err } = run([]);

  const argv = created();
  assert.ok(argv, `a closed PR carries no branch — the PR must open:\n${err}`);
  assert.match(err, /#1089/, `and the operator must be told which PR was closed:\n${err}`);
  assert.match(err, /closed unmerged/, err);
  const body = argv[argv.indexOf('--body') + 1];
  assert.match(body, /#1089/, `the body names the closed PR:\n${body}`);
  assert.match(body, /closed unmerged/, body);
});

test('open-pr: a CLOSED row before an OPEN one still refuses, naming the open PR', () => {
  // THE SCRIPT PASSES EVERY ROW, NOT THE FIRST MATCH. A domain-only fix passes
  // every domain test and still fails here: the shell kept one number, so the
  // rule never saw the open PR behind the closed one.
  makeRepo();
  setHostState({ prs: [
    { number: 1089, title: 'closed early', state: 'CLOSED', head: 'feature/alpha' },
    { number: 1102, title: 'the live one', state: 'OPEN', head: 'feature/alpha' },
  ] });
  const { err } = run([], { expectFail: true });

  assert.match(err, /#1102 already carries/, `the OPEN row decides, wherever it sits:\n${err}`);
  assert.equal(created(), null, 'a refusal opens nothing');
});

test('open-pr: a MERGED row behind a CLOSED one refuses too', () => {
  makeRepo();
  setHostState({ prs: [
    { number: 1089, title: 'closed early', state: 'CLOSED', head: 'feature/alpha' },
    { number: 1049, title: 'landed', state: 'MERGED', head: 'feature/alpha' },
  ] });
  const { err } = run([], { expectFail: true });

  assert.match(err, /#1049 already carries/, err);
  assert.equal(created(), null);
});

test('open-pr: a closed PR on another branch is not this branch\'s row', () => {
  // The rows are filtered by head, as they always were.
  makeRepo();
  setHostState({ prs: [{ number: 1089, title: 'elsewhere', state: 'CLOSED', head: 'feature/beta' }] });
  const { err } = run([]);

  const argv = created();
  assert.ok(argv, err);
  const body = argv[argv.indexOf('--body') + 1];
  assert.doesNotMatch(body, /#1089/, `another branch's closed PR says nothing here:\n${body}`);
  assert.doesNotMatch(err, /closed unmerged/, err);
});

// --- the base -----------------------------------------------------------------

test('open-pr: a slice on the default branch targets the default branch', () => {
  makeRepo();
  run([]);
  const argv = created();
  assert.equal(argv[argv.indexOf('--base') + 1], 'main');
});

test('open-pr: a slice whose plan only a sprint branch holds targets that sprint branch', () => {
  // The plan moves off `main` onto `sprint/s`, and the slice is cut from
  // `origin/sprint/s`, as fleetd cuts it.
  makeRepo({ branch: '' });
  git(repo, 'checkout', '-q', '-b', 'sprint/s');
  const planPath = path.join(repo, 'docs', 'plans', '2026-09-09-a-plan-with-waves.md');
  fs.writeFileSync(planPath, PLAN.replace('- **Type:** feature', '- **Type:** feature\n- **Sprint:** s'));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'sprint plan');
  git(repo, 'push', '-q', 'origin', 'sprint/s');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'rm', '-q', planPath);
  git(repo, 'commit', '-qm', 'the plan lives on the sprint branch');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'feature/alpha', 'origin/sprint/s');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'alpha.ts'), 'export const a = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'alpha');
  run([]);

  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--base') + 1], 'sprint/s');
  assert.equal(argv[argv.indexOf('--title') + 1], 'A plan with waves: The slice that opens its own PR');
});

/**
 * `main` holds no plan; `feature/alpha` holds an `Impl: same branch` plan whose
 * slices name `branches`, with one commit of work, pushed with its upstream.
 */
function makeSameBranchRepo(branches: readonly string[]) {
  makeRepo({ branch: '' });
  const planPath = path.join(repo, 'docs', 'plans', '2026-09-09-a-plan-with-waves.md');
  git(repo, 'rm', '-q', planPath);
  git(repo, 'commit', '-qm', 'no plan on main');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'feature/alpha', 'origin/main');
  const slices = branches.map((b, i) => `### ${i === 0 ? 'The slice that opens its own PR' : `Slice ${i + 1}`}\n- \`${b}\` — work\n`).join('\n');
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  fs.writeFileSync(planPath, PLAN.replace('own branches', 'same branch').replace(/## Branches[\s\S]*$/, `## Branches\n\n${slices}`));
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'alpha.ts'), 'export const a = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plan and work');
  git(repo, 'push', '-q', '-u', 'origin', 'feature/alpha');
}

test('open-pr: a one-slice same-branch plan only its work branch holds opens against the default branch', () => {
  makeSameBranchRepo(['feature/alpha']);
  const dry = run(['--dry-run']);
  assert.equal(dry.code, 0, dry.err);
  assert.equal(JSON.parse(dry.out).title, 'A plan with waves: The slice that opens its own PR');

  run([]);
  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--base') + 1], 'main', 'the PR never targets its own head branch');
  assert.equal(argv[argv.indexOf('--title') + 1], 'A plan with waves: The slice that opens its own PR');
  git(repo, 'fetch', '-q', 'origin');
  assert.match(git(repo, 'show', 'origin/feature/alpha:docs/plans/2026-09-09-a-plan-with-waves.md'), /`feature\/alpha` — work → #900/);
  assert.equal(git(repo, 'rev-parse', 'origin/feature/alpha').trim(), git(repo, 'rev-parse', 'HEAD').trim());
});

test('open-pr: a same-branch plan with two slice branches still refuses as unread', () => {
  makeSameBranchRepo(['feature/alpha', 'feature/beta']);
  const { code, err } = run(['--dry-run'], { expectFail: true });
  assert.equal(code, 1, err);
  assert.match(err, /does not read on origin\/main/, err);
  assert.equal(created(), null);
});

// --- the declared base (#4216) -------------------------------------------------

const LOOKUP = path.join(SCRIPTS, 'board', 'plot-plan-for-branch.mjs');
const PLAN_PATH_REL = path.join('docs', 'plans', '2026-09-09-a-plan-with-waves.md');
const withBase = (base: string) => PLAN.replace('- **State:** Approved\n', `- **State:** Approved\n- **Base:** ${base}\n`);

/** Runs the plan lookup bundle in `cwd`, returning its exit code and output. */
function lookup(branch: string, cwd = repo) {
  try {
    const out = execFileSync('node', [LOOKUP, branch], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out, err: '' };
  } catch (caught) {
    const e = execFailure(caught);
    return { code: e.status, out: e.stdout || '', err: String(e.stderr || '') };
  }
}

/**
 * The plan on `main` declares `Base: <declared>`; where `present`, origin
 * holds `integration/x` cut from `main`, and `feature/alpha` is cut from it
 * with one commit of work.
 */
function makeBasedRepo(declared: string, present: boolean) {
  makeRepo({ branch: '' });
  fs.writeFileSync(path.join(repo, PLAN_PATH_REL), withBase(declared));
  git(repo, 'commit', '-qam', 'declare the base');
  git(repo, 'push', '-q', 'origin', 'main');
  if (present) git(repo, 'push', '-q', 'origin', 'main:refs/heads/integration/x');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'checkout', '-q', '-b', 'feature/alpha', present ? 'origin/integration/x' : 'origin/main');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'alpha.ts'), 'export const a = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'alpha');
}

test('open-pr: a main-held plan with Base: integration/x opens its PR against integration/x', () => {
  makeBasedRepo('integration/x', true);
  run([]);

  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--base') + 1], 'integration/x');
});

test('open-pr: a declared base origin lacks refuses as base-unreadable and opens nothing', () => {
  makeBasedRepo('integration/x', false);
  for (const args of [[], ['--dry-run']]) {
    const { code, out, err } = run(args, { expectFail: true });
    assert.equal(code, 1, err);
    assert.match(err, /base-unreadable/, err);
    assert.equal(out, '');
    assert.equal(created(), null);
  }
  const direct = lookup('feature/alpha');
  assert.equal(direct.code, 2, direct.err);
  assert.equal(direct.out, '', 'an absent declared base never prints a base, empty or not');
});

test('open-pr: an explicit --base other than Base: refuses as base-mismatch and opens nothing', () => {
  makeBasedRepo('integration/x', true);
  for (const args of [['--base', 'main'], ['--base', 'main', '--dry-run']]) {
    const { code, out, err } = run(args, { expectFail: true });
    assert.equal(code, 1, err);
    assert.match(err, /base-mismatch/, err);
    assert.equal(out, '');
    assert.equal(created(), null);
  }
});

test('open-pr: an explicit --base equal to Base: opens against it', () => {
  makeBasedRepo('integration/x', true);
  run(['--base', 'integration/x']);

  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--base') + 1], 'integration/x');
});

test('open-pr: an explicit --base on a plan with no Base: wins, as before', () => {
  makeRepo();
  git(repo, 'push', '-q', 'origin', 'main:refs/heads/integration/y');
  git(repo, 'fetch', '-q', 'origin');
  run(['--base', 'integration/y']);

  const argv = created();
  assert.ok(argv, `nothing was opened:\n${calls()}`);
  assert.equal(argv[argv.indexOf('--base') + 1], 'integration/y');
});

test('plot-plan-for-branch: a desk whose copy lacks Base: prints the base the plan on origin declares', () => {
  // The desk is cut before a person adds `Base:` on main, so its tree holds a
  // copy without the field.
  makeRepo();
  git(repo, 'checkout', '-q', 'main');
  fs.writeFileSync(path.join(repo, PLAN_PATH_REL), withBase('integration/x'));
  git(repo, 'commit', '-qam', 'declare the base');
  git(repo, 'push', '-q', 'origin', 'main', 'main:refs/heads/integration/x');
  git(repo, 'checkout', '-q', 'feature/alpha');
  assert.doesNotMatch(fs.readFileSync(path.join(repo, PLAN_PATH_REL), 'utf8'), /Base:/);

  const { code, out, err } = lookup('feature/alpha');
  assert.equal(code, 0, err);
  assert.equal(out.split('\t')[2], 'integration/x');
});

test('plot-plan-for-branch: a plan file that does not read on origin exits 2, and open-pr opens nothing', () => {
  // The plan exists only in this tree: origin's default branch never received it.
  makeRepo();
  git(repo, 'checkout', '-q', 'main');
  fs.writeFileSync(path.join(repo, 'docs', 'plans', '2026-09-10-local-only.md'), PLAN.replace(/feature\/alpha/g, 'feature/gamma').replace(/feature\/beta/g, 'feature/delta'));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'a plan nobody pushed');
  git(repo, 'checkout', '-q', '-b', 'feature/gamma');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'gamma.ts'), 'export const g = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'gamma');

  const direct = lookup('feature/gamma');
  assert.equal(direct.code, 2, direct.err);
  assert.equal(direct.out, '');
  assert.match(direct.err, /^plot-plan-for-branch: [^\n]+\n$/);

  const { code, err } = run(['--dry-run'], { expectFail: true });
  assert.equal(code, 1, err);
  assert.match(err, /plan lookup exited 2/);
  assert.equal(created(), null);
});

test('plot-plan-for-branch: a Plan source plan prints an empty base, whatever its Base: says', () => {
  makeRepo({ branch: '' });
  const plans = path.join(tmp, 'plans');
  const plansBare = path.join(tmp, 'plans.git');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', plansBare);
  git(tmp, 'clone', '-q', plansBare, plans);
  git(plans, 'config', 'user.email', 'test@example.invalid');
  git(plans, 'config', 'user.name', 'Plot Test');
  git(plans, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(plans, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(plans, 'CLAUDE.md'), '## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  fs.writeFileSync(path.join(plans, 'docs', 'plans', '2026-09-09-sourced.md'), withBase('integration/x').replace(/feature\/alpha/g, 'feature/sourced'));
  git(plans, 'add', '-A');
  git(plans, 'commit', '-qm', 'plan');
  git(plans, 'push', '-q', 'origin', 'main');
  git(plans, 'remote', 'set-head', 'origin', 'main');
  // The clone is read offline, and its origin must name an `owner/repo`.
  git(plans, 'remote', 'set-url', 'origin', 'plans.invalid:acme/plans.git');

  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Plan source:** ${plans}\n`);
  git(repo, 'rm', '-q', PLAN_PATH_REL);
  git(repo, 'commit', '-qam', 'plans live elsewhere');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'feature/sourced');

  const { code, out, err } = lookup('feature/sourced');
  assert.equal(code, 0, err);
  const fields = out.split('\t');
  assert.equal(fields[1], 'The slice that opens its own PR');
  assert.equal(fields[2], '');
});

test('open-pr: refuses a branch holding no commit its base does not', () => {
  makeRepo({ files: {} });
  const { err } = run([], { expectFail: true });

  assert.match(err, /holds no commit/);
  assert.equal(created(), null);
});

test('open-pr: refuses a branch whose plan names it under no wave heading', () => {
  makeRepo();
  // A plan that lists the branch in prose rather than under a `###` heading has
  // no title to give, and the branch name is not one.
  fs.writeFileSync(path.join(repo, 'docs', 'plans', '2026-09-09-a-plan-with-waves.md'),
    PLAN.replace('### The slice that opens its own PR\n', ''));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plan: drop the heading');
  const { err } = run([], { expectFail: true });

  assert.match(err, /under no wave heading|no plan names/);
  assert.equal(created(), null);
});

// --- the host boundary ------------------------------------------------------

test('open-pr: reaches the host only through the adapter', () => {
  makeRepo();
  run([]);

  // `plot-host.sh` is the ONE place that talks to the host CLI. Every `gh` line
  // the stub logged came from it, and this script names neither `gh` nor `bb`.
  const source = fs.readFileSync(openPr, 'utf8');
  const code = source.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
  assert.doesNotMatch(code, /\bgh\s+pr\b/, 'the script must not call gh directly');
  assert.match(calls(), /gh api -X POST repos\/\S+\/pulls/, 'and the adapter must have made the call, over REST');
  assert.doesNotMatch(calls(), /gh pr create/, '`gh pr create` spends GraphQL and must never run');
});

// --- the opener records the PR in its plan (#3836) ----------------------------

const PLAN_FILE = 'docs/plans/2026-09-09-a-plan-with-waves.md';

/** The plan as origin's default branch holds it, read from the bare repository. */
const originPlan = () => git(origin, 'show', `main:${PLAN_FILE}`);

test('open-pr: the opener records the PR on origin/main and leaves the slice branch alone', () => {
  makeRepo();
  const tip = git(repo, 'rev-parse', 'feature/alpha').trim();
  run([]);

  assert.ok(created(), `nothing was opened:\n${calls()}`);
  // A hand edit on the working branch would put `→ #900` in the plan file here
  // too; the record must reach the default branch on origin instead.
  assert.match(originPlan(), /`feature\/alpha` — the first → #900\n/, originPlan());
  assert.equal(git(repo, 'rev-parse', 'feature/alpha').trim(), tip, 'the slice branch must not move');
  assert.doesNotMatch(fs.readFileSync(path.join(repo, PLAN_FILE), 'utf8'), /#900/,
    'the working tree must not carry the record');
});

test('open-pr: a refused record prints its reason and the opener still exits 0', () => {
  makeRepo({ branch: '' });
  fs.writeFileSync(path.join(repo, PLAN_FILE), PLAN.replace('— the first', '— the first → #12'));
  git(repo, 'commit', '-qam', 'plan: already recorded');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'feature/alpha');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'alpha.ts'), 'export const a = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'alpha');
  const before = originPlan();

  const { code, err } = run([]);

  assert.equal(code, 0);
  assert.equal((calls().match(/gh api -X POST repos\/\S+\/pulls/g) || []).length, 1, 'pr-create runs once');
  assert.match(err, /plot-record-pr: .+/, `the record's reason must reach stderr:\n${err}`);
  assert.match(err, /PR #900 is open and its plan does not record it/, err);
  assert.equal(originPlan(), before, 'a refused record writes nothing');
});

test('open-pr: --dry-run records nothing and leaves no worktree behind', () => {
  makeRepo();
  const before = git(origin, 'rev-parse', 'main').trim();
  const worktrees = git(repo, 'worktree', 'list', '--porcelain');
  run(['--dry-run']);

  assert.equal(git(origin, 'rev-parse', 'main').trim(), before, 'origin/main must not move');
  assert.equal(git(repo, 'worktree', 'list', '--porcelain'), worktrees, 'no worktree is left behind');
});

test('open-pr: the shipped worker prompt names no plan edit', () => {
  // The text after the front matter is what the agent reads; the header's
  // comment about the SDK adapter appending its protocol is not prompt text.
  const file = fs.readFileSync(path.join(here, '..', '..', 'skills', 'plot', 'templates', 'worker-prompt.md'), 'utf8');
  const prompt = file.replace(/^---\n[\s\S]*?\n---\n/, '');
  assert.match(prompt, /plot-open-pr\.sh/, 'the front matter must be stripped, not the prompt');
  assert.doesNotMatch(prompt, /plot-record-pr/, 'the opener records the PR; the prompt must not ask for a second step');
  assert.doesNotMatch(prompt, /\bappend/i, 'the prompt must not ask a worker to append the PR number by hand');
});
