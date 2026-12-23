// Contract test for the approve launcher and the entry behind it
// (`board/plot-approve.mjs`): the launcher's two exits, the order of the
// refusals against the host, the two receipts the gates read, and a run from
// the npm layout, where no `packages/` directory exists beside the scripts.
//
// The receipts are read back through the shell files the gates source
// (`receipt_clears`, `action_receipt_clears`), not through a fixture: a test
// that wrote the expected file by hand would pin the entry against itself.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restPullsAsPrList } from './rest-pulls-shim.ts';
import { makeApproveSandbox, pushPlanHead } from './approve-sandbox.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const PLAN_REL = 'docs/plans/2026-08-17-approve-me.md';

const made: string[] = [];
const track = (dir: string) => {
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

let stubDir: string;
let statePath: string;
let callsPath: string;

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

const PLAN = ({ phase = 'Draft', review = 'pr', named = true } = {}) => `# Approve me

## Status

- **Phase:** ${phase}
- **Type:** feature
- **Story:**
- **Sprint:**
- **Review:** ${review}
- **Impl:** own branches
- **Approved:**
- **Started:**
- **Delivered:**

## Branches

${named ? '### Wave one\n' : ''}- \`feature/alpha\` — the first
`;

before(() => {
  stubDir = track(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-entry-stub-')));
  statePath = path.join(stubDir, 'state.json');
  callsPath = path.join(stubDir, 'calls.log');
  fs.writeFileSync(path.join(stubDir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "gh $*" >> "${callsPath}"
exec node "${stubDir}/gh.mjs" "$@"
`);
  fs.chmodSync(path.join(stubDir, 'gh'), 0o755);
  fs.writeFileSync(path.join(stubDir, 'gh.mjs'), `
import fs from 'node:fs';
const argv = process.argv.slice(2);
${restPullsAsPrList}
const file = ${JSON.stringify(statePath)};
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'view') {
  process.stdout.write(JSON.stringify({
    number: state.number, state: state.state, isDraft: state.draft,
    url: 'https://example.invalid/pr/' + state.number, mergeCommit: null,
    ...(state.headRefOid ? { headRefOid: state.headRefOid } : {}),
  }));
} else if (argv[0] === 'pr' && argv[1] === 'ready') {
  state.draft = false;
  fs.writeFileSync(file, JSON.stringify(state));
} else if (argv[0] === 'api' && argv.some((a) => /pulls\/\d+\/merge$/.test(a))) {
  state.state = 'MERGED';
  fs.writeFileSync(file, JSON.stringify(state));
  process.stdout.write('merged');
} else if (argv[0] === 'pr' && argv[1] === 'list' && argv.includes('--head')) {
  // The spike's merge reading (plot-host.sh pr-merged): 'merged', 'open' or 'fail'.
  if (state.spike === 'fail') {
    process.stderr.write('HTTP 502: Bad Gateway');
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(state.spike === 'merged' ? [{ mergedAt: '2026-10-12T10:00:00Z' }] : state.spike === 'open' ? [{ mergedAt: null }] : []));
} else if (argv[0] === 'pr' && argv[1] === 'create') {
  process.stdout.write('https://example.invalid/pr/999');
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else {
  process.stdout.write('{}');
}
`);
});

beforeEach(() => {
  fs.rmSync(callsPath, { force: true });
});

type HostState = { number: number; state: string; draft: boolean; spike?: string };

const setHost = (s: HostState & { headRefOid: string }) => fs.writeFileSync(statePath, JSON.stringify(s));
const hostCalls = () => (fs.existsSync(callsPath) ? fs.readFileSync(callsPath, 'utf8') : '');

/**
 * A sandbox with a real bare origin, the plan on main, and the host stub at an open PR.
 *
 * An OPEN PR gets a real head on origin that carries the plan, because the
 * approval reads the plan at that head; `headBranch` names the branch it is
 * pushed to.
 */
const makeRepo = (planBody: string, host: HostState = { number: 42, state: 'OPEN', draft: false }, { headBranch = 'idea/approve-me' } = {}) => {
  const { tmp, repo, origin } = makeApproveSandbox({
    prefix: 'plot-approve-entry-',
    claudeMd: '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Sprint directory:** docs/sprints/\n- **People:** jwloka = Jan Wloka\n',
    planRel: PLAN_REL,
    planBody,
    activeLinkName: 'approve-me.md',
  });
  track(path.dirname(origin));
  // A PR on GitHub always names its head; pr-merge pins the merge to it.
  const headRefOid = host.state === 'OPEN'
    ? pushPlanHead({ tmp, repo, planRel: PLAN_REL, branch: headBranch })
    : '0123456789abcdef0123456789abcdef01234567';
  setHost({ headRefOid, ...host });
  return { repo, origin };
};

const childEnv = () => {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' };
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  return env;
};

const approve = (repo: string, args = ['approve-me'], scripts = SCRIPTS) =>
  spawnSync('bash', [path.join(scripts, 'plot-approve.sh'), ...args], { cwd: repo, encoding: 'utf8', env: childEnv() });

const planOnMain = (repo: string) => {
  git(repo, 'fetch', '-q', 'origin', 'main');
  return git(repo, 'show', `origin/main:${PLAN_REL}`);
};

const mutatingCalls = () => hostCalls().split('\n').filter((l) => /^gh (pr ready\b|api -X PUT .*pulls\/\d+\/merge)/.test(l));

/** Runs a shell snippet that sources one of the receipt files the gates source. */
const shellRead = (repo: string, file: string, snippet: string) =>
  spawnSync('bash', ['-c', `. "${path.join(SCRIPTS, file)}" && ${snippet}`], { cwd: repo, encoding: 'utf8' }).status;

const seedActionReceipt = (repo: string) => {
  const dir = path.join(repo, '.plot', 'state', 'action-receipts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'approve'), 'seeded\n');
};

// --- the launcher ------------------------------------------------------------

test('approve launcher: a missing bundle exits 2, naming the file and both remedies', () => {
  const dir = track(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-launcher-')));
  fs.copyFileSync(path.join(SCRIPTS, 'plot-approve.sh'), path.join(dir, 'plot-approve.sh'));
  const r = spawnSync('bash', [path.join(dir, 'plot-approve.sh'), 'x'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /board\/plot-approve\.mjs/);
  assert.match(r.stderr, /update the plot plugin/i);
  assert.match(r.stderr, /pnpm build:board/);
  assert.equal(r.stdout, '');
});

test('approve launcher: a present bundle receives the arguments and its exit code passes through', () => {
  const dir = track(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-launcher-')));
  fs.copyFileSync(path.join(SCRIPTS, 'plot-approve.sh'), path.join(dir, 'plot-approve.sh'));
  fs.mkdirSync(path.join(dir, 'board'));
  fs.writeFileSync(path.join(dir, 'board', 'plot-approve.mjs'),
    'process.stdout.write(JSON.stringify(process.argv.slice(2)));\nprocess.exit(7);\n');
  const r = spawnSync('bash', [path.join(dir, 'plot-approve.sh'), '--dry-run', 'slug'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 7);
  assert.deepEqual(JSON.parse(r.stdout), ['--dry-run', 'slug']);
});

test('approve entry: an unknown flag exits 1 and a missing slug names the usage', () => {
  const { repo } = makeRepo(PLAN());
  const flag = approve(repo, ['--frobnicate', 'approve-me']);
  assert.equal(flag.status, 1);
  assert.match(flag.stderr, /plot-approve: unknown flag '--frobnicate'/);
  const none = approve(repo, []);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /plot-approve: need a plan slug \(usage: plot-approve\.sh \[--dry-run\] \[--spike\] \[--who <name>\] \[--branch <name>\] <slug>\)/);
});

// --- refusals leave the host untouched ---------------------------------------

const REFUSALS: Array<[string, () => ReturnType<typeof makeRepo>]> = [
  ['a plan already delivered', () => makeRepo(PLAN({ phase: 'Delivered' }), { number: 42, state: 'OPEN', draft: true })],
  ['a review channel that is not a PR', () => makeRepo(PLAN({ review: 'none' }), { number: 42, state: 'OPEN', draft: true })],
  ['a PR that was closed unmerged', () => makeRepo(PLAN(), { number: 42, state: 'CLOSED', draft: false })],
  ['a branch under no slice heading', () => makeRepo(PLAN({ named: false }), { number: 42, state: 'OPEN', draft: true })],
];

for (const [name, build] of REFUSALS) {
  test(`approve entry: ${name} refuses before the merge and writes nothing`, () => {
    const { repo } = build();
    const before = planOnMain(repo);
    const r = approve(repo);
    assert.notEqual(r.status, 0, `must refuse:\n${r.stdout}\n${r.stderr}`);
    assert.deepEqual(mutatingCalls(), [], `no pr-ready or pr-merge call may precede a refusal:\n${hostCalls()}`);
    assert.equal(planOnMain(repo), before, 'the plan on main is byte-identical');
    assert.equal(fs.existsSync(path.join(repo, '.plot', 'state', 'state-receipts')), false,
      'no state receipt exists for a write that did not happen');
  });
}

// --- a Design plan with a spike (design-work-proves-the-path, Confirming the slices)

const SPIKE_PLAN = ({ record = '2026-10-12, jwloka, in-session' } = {}) => `# Approve me

## Status

- **Phase:** Design
- **Type:** feature
- **Story:**
- **Sprint:**
- **Review:** in-session
- **Impl:** own branches
- **Spike approved:** ${record}
- **Approved:**
- **Started:**
- **Delivered:**

## Branches

### The spike
- \`feature/spike\` <!-- spike --> — the spike

### The rest
- \`feature/rest\` — the rest
`;

const approveWho = (repo: string) => approve(repo, ['--who', 'jwloka', 'approve-me']);

/** Asserts a refusal that merged nothing, wrote nothing and left no receipt. */
const refusedCleanly = (repo: string, r: SpawnSyncReturns<string>, before: string) => {
  assert.notEqual(r.status, 0, `must refuse:\n${r.stdout}\n${r.stderr}`);
  assert.deepEqual(mutatingCalls(), [], hostCalls());
  assert.equal(planOnMain(repo), before, 'the plan on main is byte-identical');
  assert.equal(fs.existsSync(path.join(repo, '.plot', 'state', 'state-receipts')), false,
    'no state receipt exists for a write that did not happen');
};

test('approve entry: a Design plan whose spike has not merged refuses spike-unmerged and writes nothing', () => {
  const { repo } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'open' });
  const before = planOnMain(repo);
  const r = approveWho(repo);
  refusedCleanly(repo, r, before);
  assert.match(r.stderr, /the spike 'feature\/spike' of 'approve-me' has not merged \(the host holds no merged PR for it\)/, r.stderr);
  assert.match(r.stderr, /remove the '<!-- spike -->' annotation/, r.stderr);
  assert.match(hostCalls(), /^gh api repos\/\S+\/pulls\?\S*head=[^:&]*:feature\/spike\b/m, 'the merge is the host\'s answer for the spike branch');
});

test('approve entry: a Design plan whose annotated spike was never approved refuses spike-unmerged', () => {
  const { repo } = makeRepo(SPIKE_PLAN({ record: '' }), { number: 0, state: 'NONE', draft: false, spike: 'open' });
  const before = planOnMain(repo);
  const r = approveWho(repo);
  refusedCleanly(repo, r, before);
  assert.match(r.stderr, /the spike 'feature\/spike' of 'approve-me' has not merged/, r.stderr);
});

test('approve entry: a host that cannot answer the spike merge refuses and writes nothing', () => {
  const { repo } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'fail' });
  const before = planOnMain(repo);
  const r = approveWho(repo);
  refusedCleanly(repo, r, before);
  assert.match(r.stderr, /has not merged \(the host could not say\)/, r.stderr);
});

test('approve entry: a merged spike with uncommitted slice edits refuses slices-unpushed and names the commit', () => {
  const { repo } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'merged' });
  const before = planOnMain(repo);
  fs.appendFileSync(path.join(repo, PLAN_REL), '- `feature/more` — a rewritten slice\n');
  const r = approveWho(repo);
  refusedCleanly(repo, r, before);
  assert.match(r.stderr, new RegExp(`${PLAN_REL} has edits in this checkout that are not committed\\. Commit them and push them`), r.stderr);
});

test('approve entry: a merged spike with a checkout that is only behind is told to pull, not to push', () => {
  const { repo, origin } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'merged' });
  const other = path.join(path.dirname(origin), 'other');
  git(path.dirname(origin), 'clone', '-q', origin, other);
  git(other, 'config', 'user.email', 'test@example.invalid');
  git(other, 'config', 'user.name', 'Plot Test');
  git(other, 'config', 'commit.gpgsign', 'false');
  fs.appendFileSync(path.join(other, PLAN_REL), '- `feature/more` — a rewritten slice\n');
  git(other, 'commit', '-qam', 'plot: rewrite the slices');
  git(other, 'push', '-q', 'origin', 'main');
  const before = planOnMain(repo);
  const r = approveWho(repo);
  refusedCleanly(repo, r, before);
  assert.match(r.stderr, new RegExp(`${PLAN_REL} in this checkout is behind origin/main\\. Pull the default branch`), r.stderr);
  assert.doesNotMatch(r.stderr, /[Pp]ush/, r.stderr);
});

test('approve entry: a merged spike with pushed slices approves', () => {
  const { repo } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'merged' });
  const r = approveWho(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const plan = planOnMain(repo);
  assert.match(plan, /\*\*Phase:\*\* Approved/, plan);
  assert.match(plan, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session/, plan);
  assert.match(plan, /- \*\*Spike approved:\*\* 2026-10-12, jwloka, in-session/, 'the spike record stays');
});

test('approve entry: a Design plan whose spike annotation was removed approves on the person arm', () => {
  const body = SPIKE_PLAN().replace(' <!-- spike -->', '');
  const { repo } = makeRepo(body, { number: 0, state: 'NONE', draft: false, spike: 'open' });
  const r = approveWho(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
  assert.doesNotMatch(hostCalls(), /^gh api repos\/\S+\/pulls\?\S*head=[^:&]*:feature\/spike\b/m, 'a plan with no spike reads no spike merge');
});

test('approve entry: --spike over a three-field record rewrites the one line to four fields and files the receipt', () => {
  const { repo } = makeRepo(SPIKE_PLAN(), { number: 0, state: 'NONE', draft: false, spike: 'merged' });
  const r = approve(repo, ['--spike', '--who', 'jwloka', 'approve-me']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const plan = planOnMain(repo);
  assert.equal(plan.match(/Spike approved:/g)!.length, 1, plan);
  assert.match(plan, /^- \*\*Spike approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session, feature\/spike$/m, plan);
  assert.match(plan, /\*\*Phase:\*\* Design/, plan);
  const dir = path.join(repo, '.plot', 'state', 'state-receipts');
  const receipts = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).filter((t) => t.startsWith(`${PLAN_REL}#Spike approved\t`));
  assert.equal(receipts.length, 1, 'one receipt under the plan path and the field');
  assert.match(receipts[0], /\t\d{4}-\d{2}-\d{2}, jwloka, in-session, feature\/spike\n$/, receipts[0]);
});

// --- the receipts ------------------------------------------------------------

test('approve entry: a completed approval leaves the state receipt the gate reads and spends the action receipt', () => {
  const { repo } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: true });
  seedActionReceipt(repo);
  assert.equal(shellRead(repo, 'plot-state-receipt.sh', 'action_receipt_clears approve'), 0, 'the seeded receipt clears the gate');

  const r = approve(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
  assert.match(hostCalls(), /^gh pr ready\b/m, 'a draft is made ready first');
  assert.match(hostCalls(), /^gh api -X PUT .*pulls\/\d+\/merge/m);

  assert.equal(shellRead(repo, 'plot-state-receipt.sh', 'action_receipt_clears approve'), 1,
    'the action receipt is spent once the action completes');
  assert.equal(shellRead(repo, 'plot-state-receipt.sh', `receipt_clears ${PLAN_REL} Approved`), 0,
    'the state receipt names the plan path and the value the gate compares');
  assert.equal(shellRead(repo, 'plot-state-receipt.sh', `receipt_clears ${PLAN_REL} Approved`), 1,
    'a receipt clears one commit');
});

test('approve entry: an unattended approval of a draft plan PR readies the draft and merges it', () => {
  const { repo } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: true });
  const r = spawnSync('bash', [path.join(SCRIPTS, 'plot-approve.sh'), 'approve-me'],
    { cwd: repo, encoding: 'utf8', env: { ...childEnv(), PLOT_UNATTENDED: '1' } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
  const calls = mutatingCalls();
  assert.match(calls[0] ?? '', /^gh pr ready\b/, hostCalls());
  assert.match(calls[1] ?? '', /^gh api -X PUT .*pulls\/42\/merge/, hostCalls());
});

test('approve entry: the merge is pinned to the head the approval read', () => {
  const { repo } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: false });
  const head = JSON.parse(fs.readFileSync(statePath, 'utf8')).headRefOid;
  const r = approve(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const merge = mutatingCalls().filter((l) => /^gh api -X PUT .*pulls\/\d+\/merge/.test(l));
  assert.equal(merge.length, 1, hostCalls());
  assert.match(merge[0], new RegExp(`sha=${head}\\b`), `the merge must carry the head it read:\n${merge[0]}`);
});

test('approve entry: a rejected push leaves the action receipt, so the re-run needs no second controller call', () => {
  const { repo, origin } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: false });
  fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\necho "rejected by the test" >&2\nexit 1\n');
  fs.chmodSync(path.join(origin, 'hooks', 'pre-receive'), 0o755);
  seedActionReceipt(repo);

  const r = approve(repo);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(hostCalls(), /^gh api -X PUT .*pulls\/\d+\/merge/m, 'the irreversible merge ran before the push');
  assert.equal(shellRead(repo, 'plot-state-receipt.sh', 'action_receipt_clears approve'), 0,
    'the action receipt survives a failed push');

  fs.rmSync(path.join(origin, 'hooks', 'pre-receive'));
  const again = approve(repo);
  assert.equal(again.status, 0, `the re-run repairs the interrupted approval:\n${again.stdout}\n${again.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
  assert.equal(shellRead(repo, 'plot-state-receipt.sh', 'action_receipt_clears approve'), 1);
});

// --- what the approval writes beside the plan --------------------------------

test('approve entry: an approval through a booking worktree excludes the desk root in .git/info/exclude', () => {
  const { repo } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: false });
  const exclude = path.join(repo, '.git', 'info', 'exclude');
  const lines = () => (fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8').split('\n') : []);
  assert.equal(lines().includes('/.worktrees/'), false, 'the sandbox starts without the line');

  const r = approve(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
  assert.deepEqual(lines().filter((l) => l === '/.worktrees/'), ['/.worktrees/']);
});

test('approve entry: a same-branch approval commits the sprint file it annotated and nothing else in the sprint directory', () => {
  const body = PLAN().replace('**Sprint:**', '**Sprint:** s1').replace('**Impl:** own branches', '**Impl:** same branch');
  const { repo } = makeRepo(body, { number: 42, state: 'OPEN', draft: false }, { headBranch: 'approve-me' });
  fs.mkdirSync(path.join(repo, 'docs', 'sprints'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs', 'sprints', 's1.md'), '# s1\n\n### Must Have\n\n- [ ] [approve-me] the plan\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'sprint');
  fs.writeFileSync(path.join(repo, 'docs', 'sprints', 's1.md.4242.tmp'), 'left by a killed write\n');

  const r = approve(repo);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /sprint=updated/, r.stdout);
  const committed = git(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean).sort();
  assert.deepEqual(committed, ['docs/plans/2026-08-17-approve-me.md', 'docs/sprints/s1.md']);
  assert.match(git(repo, 'status', '--porcelain', '--', 'docs/sprints'), /^\?\? docs\/sprints\/s1\.md\.4242\.tmp$/m);
});

// --- the npm layout ----------------------------------------------------------

test('approve entry: the bundle runs from the npm layout, with no packages/ beside the scripts', () => {
  const root = track(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-npm-')));
  const scripts = path.join(root, 'scripts');
  fs.cpSync(SCRIPTS, scripts, { recursive: true });
  assert.equal(fs.existsSync(path.join(root, 'packages')), false);
  const { repo } = makeRepo(PLAN(), { number: 42, state: 'OPEN', draft: false });
  const r = approve(repo, ['approve-me'], scripts);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
});
