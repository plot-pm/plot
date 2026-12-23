// Contract test for skills/plot/scripts/plot-approve.sh — the mechanical half
// of approving a plan.
//
// The script's hardest property is IDEMPOTENCE, and the reason is asymmetric:
// step 2 merges the plan PR, which writes irreversibly to the git host, while
// every step after it is local. A run interrupted in that window leaves the PR
// merged and the plan on the default branch still reading `Phase: Draft` — the
// state the skill names as the thing never to allow. So `run it again` has to
// be the repair, and the tests below assert that directly rather than only
// re-running a successful approval (which passes without the property).
//
// The host CLI is PATH-stubbed: `gh` records its argv and answers pr-state from
// a mutable state file, so a test can merge a PR and have the next call see it.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, makeApproveSandbox } from './approve-sandbox.ts';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const approve = path.join(SCRIPTS, 'plot-approve.sh');

let tmp: string, repo: string, stubDir: string, statePath: string;

// A real PR always names a head, and `readHeadOf` now resolves it through
// git AND reads what the head changes against its MERGE BASE with the
// default branch (`OpenPr.changed`'s own contract). `makeApproveSandbox`
// commits the plan file straight onto `main`, so a PR head identical to
// `main`'s tip would diff empty against it and refuse `pr-carries-no-plan`.
// `approve.ts` separately reads the checkout's OWN copy of the plan file
// straight off disk (never through git) and refuses `checkout-copy-differs`
// unless it matches the PR head's text byte for byte — so the PR head cannot
// simply be a commit onto `main`'s tip either, or the checkout (still at the
// un-marked commit) would disagree with it.
//
// `pushPlanHead` satisfies both at once: it advances `main` itself to a new
// commit that appends a marker comment to the plan file (so the checkout,
// freshly reset to that tip, carries the marker too), then creates
// `idea/approve-me` as a SIBLING commit — same parent, same marker, same
// resulting tree, different sha — off `main`'s PRE-marker parent. The
// three-dot diff from their shared merge base (that parent) to
// `idea/approve-me` still names the plan path, and the checkout's marked text
// matches the PR head's marked text exactly.
let DEFAULT_HEAD: string;

function pushPlanHead(planRel: string, label: string) {
  const parent = git(repo, 'rev-parse', 'main').trim();
  const marked = `${fs.readFileSync(path.join(repo, planRel), 'utf8')}<!-- ${label} -->\n`;

  fs.writeFileSync(path.join(repo, planRel), marked);
  git(repo, 'commit', '-qam', `plan on main (${label})`);
  git(repo, 'push', '-q', 'origin', 'main');

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-head-'));
  try {
    git(repo, 'worktree', 'add', '-q', '--detach', scratch, parent);
    fs.writeFileSync(path.join(scratch, planRel), marked);
    git(scratch, 'commit', '-qam', `plan head (${label})`);
    const sha = git(scratch, 'rev-parse', 'HEAD').trim();
    git(scratch, 'push', '-qf', 'origin', `${sha}:refs/heads/idea/approve-me`);
    return sha;
  } finally {
    git(repo, 'worktree', 'remove', '-f', scratch);
  }
}

/** Where the script runs, whether a refusal is expected, and variables added to its environment. */
type RunOpts = { cwd?: string; expectFail?: boolean; env?: NodeJS.ProcessEnv };

function run(args: string[], { cwd = repo, expectFail = false, env = {} }: RunOpts = {}) {
  try {
    // A fleet worker's own loop sets PLOT_UNATTENDED; only a test that means to
    // assert the unattended refusal passes it back in.
    const childEnv: NodeJS.ProcessEnv = { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github', ...env };
    if (!('PLOT_UNATTENDED' in env)) delete childEnv.PLOT_UNATTENDED;
    const out = execFileSync('bash', [approve, ...args], {
      encoding: 'utf8',
      cwd,
      env: childEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (expectFail) assert.fail(`expected a refusal, got:\n${out}`);
    return { code: 0, out, err: '' };
  } catch (e) {
    const f = execFailure(e);
    if (!expectFail) assert.fail(`unexpected failure:\n${f.stdout}\n${f.stderr}`);
    return { code: f.status, out: f.stdout || '', err: f.stderr || '' };
  }
}

/** The stubbed host's view of the world — mutable, so a merge is visible next call. */
/** The PR the `gh` stub answers for, and how its merge behaves. */
type HostState = { number: number; state: string; draft: boolean; headSha?: string; mergeFails?: boolean; refuse?: string };

function setHostState(s: HostState) {
  fs.writeFileSync(statePath, JSON.stringify(s));
}
function hostState(): HostState {
  return JSON.parse(fs.readFileSync(statePath, 'utf8'));
}

/** The `## Status` fields a test sets on the plan; every one is optional. */
type PlanFields = { phase?: string; story?: string; sprint?: string; review?: string; impl?: string; approved?: string };

const PLAN = (extra: PlanFields = {}) => `# Approve me

## Status

- **Phase:** ${extra.phase ?? 'Draft'}
- **Type:** feature
- **Story:** ${extra.story ?? ''}
- **Sprint:** ${extra.sprint ?? ''}
- **Review:** ${extra.review ?? 'pr'}
- **Impl:** ${extra.impl ?? 'own branches'}
- **Approved:**${extra.approved ? ` ${extra.approved}` : ''}
- **Started:**
- **Delivered:**

## Branches

### Wave one
- \`feature/alpha\` — the first
- \`feature/beta\` — the second
`;

before(() => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-stub-'));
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
if (state.refuse) {
  // A HOST THAT REFUSES EVERY CALL, on both transports — the measured incident
  // was a rate limit, and a refusal on one path must not be answered by another.
  process.stderr.write(state.refuse);
  process.exit(1);
}
if (argv[0] === 'pr' && argv[1] === 'view') {
  process.stdout.write(JSON.stringify({
    number: state.number, state: state.state, isDraft: state.draft,
    url: 'https://example.invalid/pr/' + state.number, mergeCommit: null,
    headRefOid: state.headSha ?? null,
  }));
} else if (argv[0] === 'pr' && argv[1] === 'ready') {
  // TAKING A PR OUT OF DRAFT, modelled as the host really behaves: the flag
  // clears and the PR stays OPEN. Without this the call fell to the catch-all
  // below, which exits 0 and changes nothing — so a merge-after-ready would
  // have looked fine while the PR was still a draft.
  if (state.readyFails) { process.stderr.write('ready refused'); process.exit(1); }
  state.draft = false;
  fs.writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state));
  process.stdout.write('ready');
} else if (argv[0] === 'api' && argv.some((a) => /pulls\/\d+\/merge$/.test(a))) {
  if (state.mergeFails) { process.stderr.write('merge refused'); process.exit(1); }
  if (state.draft) { process.stderr.write('cannot merge a draft'); process.exit(1); }
  state.state = 'MERGED';
  fs.writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state));
  process.stdout.write('merged');
} else if (argv[0] === 'pr' && argv[1] === 'create') {
  process.stdout.write('https://example.invalid/pr/999');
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

/** A fresh sandbox with a real bare origin — the script pushes for real. */
function makeRepo(planBody = PLAN(), files: Record<string, string> = {}) {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  ({ tmp, repo } = makeApproveSandbox({
    prefix: 'plot-approve-',
    claudeMd: '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Sprint directory:** docs/sprints/\n- **People:** jwloka = Jan Wloka; eins78 = Max Albrecht\n',
    planRel: 'docs/plans/2026-08-17-approve-me.md',
    planBody,
    activeLinkName: 'approve-me.md',
    extraFiles: files,
  }));
  // The named PR's head is read through git (`readHeadOf` fetches
  // `idea/<slug>`) and through what it changes against `main`'s merge base
  // (`readings.open`/`namedHead.changed`), so the branch must exist on origin
  // and its tip must diff as carrying the plan — one commit ahead of `main`,
  // since `main` already holds the plan file verbatim.
  DEFAULT_HEAD = pushPlanHead('docs/plans/2026-08-17-approve-me.md', 'default');
  setHostState({ number: 42, state: 'OPEN', draft: false, headSha: DEFAULT_HEAD });
  return repo;
}

/** The plan file as it exists ON THE DEFAULT BRANCH — the only copy that counts. */
function planOnMain(rel = 'docs/plans/2026-08-17-approve-me.md') {
  return git(repo, 'show', `origin/main:${rel}`);
}
function refreshMain() {
  git(repo, 'fetch', '-q', 'origin', 'main');
}

beforeEach(() => {
  if (fs.existsSync(path.join(stubDir, 'calls.log'))) fs.rmSync(path.join(stubDir, 'calls.log'));
});

// --- refusal 4: a branch under no slice heading ------------------------------
//
// THE REACH TEST. The refusal lives in the domain and is asked through
// board/plot-transition.mjs. `workflows/approve.ts` carries the same rule and
// NO shell path calls it, so a refusal proven only by the domain test passes
// while the script approves — the shape `setSprintState` measured with nine
// refusals and zero callers. These tests drive the script.

/** A plan naming its branches under NO `###` heading — the historical shape. */
const UNNAMED_PLAN = (extra: { phase?: string; review?: string; approved?: string; deferred?: boolean } = {}) => `# Approve me

## Status

- **Phase:** ${extra.phase ?? 'Draft'}
- **Type:** feature
- **Story:**
- **Sprint:**
- **Review:** ${extra.review ?? 'pr'}
- **Impl:** own branches
- **Approved:**${extra.approved ? ` ${extra.approved}` : ''}
- **Started:**
- **Delivered:**

## Branches

- \`feature/alpha\`${extra.deferred ? ' — deferred: superseded' : ' — the first'}
`;

test('approve: refuses a branch under no slice heading, and names it', () => {
  makeRepo(UNNAMED_PLAN());
  const { err } = run(['approve-me'], { expectFail: true });

  assert.match(err, /slice-unnamed|under no slice heading/,
    `the refusal must name the rule:\n${err}`);
  assert.match(err, /feature\/alpha/, `the refusal must name the branch:\n${err}`);
  assert.match(err, /### <name> \(Branch: feature\/alpha\)/,
    `the refusal must name the heading to add:\n${err}`);
});

test('approve: the unnamed-slice refusal fires BEFORE the merge and writes nothing', () => {
  // THE ORDER TEST. `decide_transition` runs after step 2 has merged the plan
  // PR. A refusal fired there leaves the PR merged, the plan still Draft, and a
  // refusal the operator can clear only by editing a merged plan. So the gate
  // sits with refusals 1 to 3 and these three assertions are the proof.
  makeRepo(UNNAMED_PLAN());
  run(['approve-me'], { expectFail: true });

  assert.equal(hostState().state, 'OPEN', 'the plan PR must NOT have been merged');

  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Phase:\*\* Draft/, `the phase must be untouched:\n${plan}`);
  assert.match(plan, /- \*\*Approved:\*\*\s*$/m, `no record may be written:\n${plan}`);

  const status = git(repo, 'status', '--porcelain');
  assert.equal(status.trim(), '', `the tree must be clean:\n${status}`);
});

test('approve: refuses a DEFERRED branch under no heading — it can return to the queue', () => {
  // A filter on `!deferred`, copied from `queueOfPlan`, would let this through.
  makeRepo(UNNAMED_PLAN({ deferred: true }));
  const { err } = run(['approve-me'], { expectFail: true });
  assert.match(err, /feature\/alpha/, `a deferred unnamed branch must refuse:\n${err}`);
  assert.equal(hostState().state, 'OPEN', 'nothing may be merged');
});

test('approve: refuses an unnamed slice under --dry-run too, merging nothing', () => {
  makeRepo(UNNAMED_PLAN());
  const { err } = run(['--dry-run', 'approve-me'], { expectFail: true });
  assert.match(err, /feature\/alpha/, `--dry-run must report the refusal:\n${err}`);
  assert.equal(hostState().state, 'OPEN', 'nothing may be merged');
});

test('approve: a fully named plan approves exactly as before', () => {
  // The control. Every branch of PLAN() sits under `### Wave one`, so the gate
  // must pass it through untouched.
  makeRepo();
  const { out } = run(['approve-me']);
  assert.equal(hostState().state, 'MERGED');
  refreshMain();
  assert.match(planOnMain(), /- \*\*Phase:\*\* Approved/);
  assert.match(out, /summary: .*push=clean/);
});

// --- the happy path ---------------------------------------------------------

test('approve: merges the PR, flips the phase, fills the record, pushes to main', () => {
  makeRepo();
  const { out } = run(['approve-me']);

  assert.match(out, /merged PR #42/);
  assert.equal(hostState().state, 'MERGED', 'the PR must actually be merged');

  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Phase:\*\* Approved/, `phase must be flipped on main:\n${plan}`);
  assert.match(plan, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, .*plan-PR #42 merged/,
    `the record must be filled:\n${plan}`);
  assert.match(out, /summary: .*push=clean/);
});

test('approve: Approved: fills the placeholder rather than appending after the list', () => {
  // append_started_line() had exactly this bug on 2026-08-17 — it appended
  // below `- **Delivered:**` instead of filling the empty placeholder, so the
  // Status block listed a start after a delivery. A second implementation of
  // the same awk would repeat it, which is why the ORDER is asserted and not
  // merely the presence of the line.
  makeRepo();
  run(['approve-me']);
  refreshMain();
  const lines = planOnMain().split('\n');
  const approvedAt = lines.findIndex((l) => l.startsWith('- **Approved:**'));
  const startedAt = lines.findIndex((l) => l.startsWith('- **Started:**'));
  const deliveredAt = lines.findIndex((l) => l.startsWith('- **Delivered:**'));
  assert.ok(approvedAt > 0, 'the Approved: line must exist');
  assert.ok(approvedAt < startedAt, `Approved: must precede Started:\n${lines.join('\n')}`);
  assert.ok(approvedAt < deliveredAt, 'Approved: must precede Delivered:');
  // Exactly one — the placeholder was replaced, not duplicated.
  assert.equal(lines.filter((l) => l.startsWith('- **Approved:**')).length, 1);
});

test('approve: a plan in Design is approvable by a named person — flips to Approved and records in-session', () => {
  // Design plans are approved by a person (`[decision-fleet-writes-design-specs]`) whatever `Review:` declares: the
  // plan PR is still merged, and the record names the person and the channel.
  makeRepo(PLAN({ phase: 'Design' }));
  const { code, out } = run(['approve-me', '--who', 'jwloka']);
  assert.equal(code, 0, `approving from Design must succeed:\n${out}`);
  assert.match(out, /merged PR #42/);
  assert.equal(hostState().state, 'MERGED');

  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Phase:\*\* Approved/,
    `Design must be flipped to Approved on main:\n${plan}`);
  assert.doesNotMatch(plan, /- \*\*Phase:\*\* Design/, 'no Design phase may remain');
  assert.match(plan, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session/,
    `the record must name the person and the channel:\n${plan}`);
});

test('approve: a Design plan on Review: pr refuses with no --who and merges nothing', () => {
  makeRepo(PLAN({ phase: 'Design' }));
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /--who/, err);
  assert.notEqual(hostState().state, 'MERGED', 'a refusal must merge nothing');
});

test('approve: a Design plan refuses under PLOT_UNATTENDED=1 with the Design wording', () => {
  makeRepo(PLAN({ phase: 'Design' }));
  const { code, err } = run(['approve-me', '--who', 'jwloka'], { expectFail: true, env: { PLOT_UNATTENDED: '1' } });
  assert.equal(code, 1);
  assert.match(err, /Design phase/, err);
  assert.match(err, /\[decision-fleet-writes-design-specs\]/, err);
  assert.notEqual(hostState().state, 'MERGED');
});

// --- the spike's channels (design-work-proves-the-path, Acceptance) ---------
//
// A Design plan on `Review: pr` whose plan PR already merged still owes a
// person. Three routes reach the bundle: the bundle itself, the board-free
// route (an unowned-action receipt, then the bundle), and the board's script
// arm, which runs the bundle with the slug alone and PLOT_APPROVE_ENTRY=board
// (packages/board/src/server/approve.ts). Each refuses with and without the
// spike markers, which the arm never reads.

const SPIKE_MARKED = PLAN({ phase: 'Design' })
  .replace('- **Started:**', '- **Spike approved:** 2026-10-01, jwloka, in-session\n- **Started:**')
  .replace('`feature/alpha` — the first', '`feature/alpha` <!-- spike --> — the first');

const receiptScript = path.join(SCRIPTS, 'plot-state-receipt.sh');

test('approve: a Design plan with a merged plan PR refuses with no --who on every route, with and without the spike markers', () => {
  for (const [label, body] of [['marked', SPIKE_MARKED], ['unmarked', PLAN({ phase: 'Design' })]]) {
    const routes = {
      bundle: () => run(['approve-me'], { expectFail: true }),
      'board-free': () => {
        execFileSync('bash', [receiptScript, '--unowned-action', 'approve', 'approve-me', 'test: no board'], {
          cwd: repo,
          stdio: 'pipe',
        });
        return run(['approve-me'], { expectFail: true });
      },
      'script arm': () => run(['approve-me'], { expectFail: true, env: { PLOT_APPROVE_ENTRY: 'board' } }),
    };
    for (const [route, attempt] of Object.entries(routes)) {
      makeRepo(body);
      assert.equal(/Spike approved:/.test(body) && /<!-- spike -->/.test(body), label === 'marked');
      setHostState({ number: 42, state: 'MERGED', draft: false });
      const { code, err } = attempt();
      assert.equal(code, 1, `${label} / ${route}`);
      assert.match(err, /Design phase/, `${label} / ${route}: ${err}`);
      assert.match(err, /--who/, `${label} / ${route}: ${err}`);
      refreshMain();
      assert.match(planOnMain(), /- \*\*Phase:\*\* Design/, `${label} / ${route}: nothing may be written`);
    }
  }
});

test('approve: a Design plan with a merged plan PR approves with a declared --who and records in-session', () => {
  makeRepo(PLAN({ phase: 'Design' }));
  setHostState({ number: 42, state: 'MERGED', draft: false });
  const { code, out } = run(['approve-me', '--who', 'jwloka']);
  assert.equal(code, 0, out);
  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Phase:\*\* Approved/, plan);
  assert.match(plan, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session/, plan);
  const calls = fs.readFileSync(path.join(stubDir, 'calls.log'), 'utf8');
  assert.doesNotMatch(calls, /pulls\/\d+\/merge/, 'an already-merged PR is not merged again');
});

test('approve: a Design plan with an open plan PR and --who merges it pinned to the PR head', () => {
  makeRepo(PLAN({ phase: 'Design' }));
  const head = pushPlanHead('docs/plans/2026-08-17-approve-me.md', 'design-plan-head');
  setHostState({ number: 42, state: 'OPEN', draft: false, headSha: head });
  const { code, out } = run(['approve-me', '--who', 'jwloka']);
  assert.equal(code, 0, out);
  assert.equal(hostState().state, 'MERGED');
  const calls = fs.readFileSync(path.join(stubDir, 'calls.log'), 'utf8');
  assert.match(calls, new RegExp(`^gh api -X PUT .*pulls/42/merge .*sha=${head}`, 'm'), calls);
});

test('approve: a Draft plan on Review: pr still needs no --who', () => {
  makeRepo(PLAN({ phase: 'Draft' }));
  const { code } = run(['approve-me']);
  assert.equal(code, 0);
  assert.equal(hostState().state, 'MERGED');
});

test('approve: a Design plan on Review: ballot keeps the ballot refusal', () => {
  makeRepo(PLAN({ phase: 'Design', review: 'ballot' }));
  const { code, err } = run(['approve-me', '--who', 'jwloka'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /ballot/i, err);
  assert.notEqual(hostState().state, 'MERGED');
});

// --- the three refusals -----------------------------------------------------

test('approve: refuses a plan that is not Draft, and says why', () => {
  makeRepo(PLAN({ phase: 'Delivered' }));
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /already delivered/i, `the reason must reach the caller:\n${err}`);
  assert.notEqual(hostState().state, 'MERGED', 'a refusal must merge nothing');
});

test('approve: refuses Review: in-session without a named reviewer', () => {
  // Superseded contract (an-in-session-approval-has-a-controller): the script
  // no longer refuses in-session outright, it performs the write for a
  // reviewer named by --who and declared in `People`. What stays refused is a
  // script naming the reviewer itself: with no --who it refuses and names the
  // flag, with no default from PLOT_APPROVE_WHO or git user.name.
  // approve-in-session.test.ts holds the accepting side.
  makeRepo(PLAN({ review: 'in-session' }));
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /in-session/);
  assert.match(err, /--who/);
  assert.notEqual(hostState().state, 'MERGED');
  refreshMain();
  assert.doesNotMatch(planOnMain(), /- \*\*Phase:\*\* Approved/, 'a refusal must approve nothing');
});

test('approve: refuses Review: ballot', () => {
  makeRepo(PLAN({ review: 'ballot' }));
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /ballot/);
  assert.notEqual(hostState().state, 'MERGED');
});

test('approve: refuses an unrecognised Review: rather than treating it as pr', () => {
  // The load-bearing default. Treating an unfamiliar value as `pr` would
  // approve a plan nobody discussed, with a commit indistinguishable from a
  // legitimate one.
  makeRepo(PLAN({ review: 'two-reviewers-in-a-trenchcoat' }));
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /unrecognised/i);
  assert.notEqual(hostState().state, 'MERGED');
});

test('approve: takes a DRAFT out of draft and then merges it', () => {
  // THE GATE IS PASSED, NOT REMOVED. This refused a draft PR until 2026-08-22
  // — *"still a draft. Mark it ready for review first"* — on the argument the
  // skill states: the approval IS the PR's non-draft state.
  //
  // That argument holds between two people and costs the author a detour: they
  // opened the plan, read it, and the one control that should conclude that
  // was refusing. Taking the PR out of draft is the first half of approving
  // it, so the click that approves does both.
  //
  // The ORDER is what this pins, and the stub enforces it the way the host
  // does: `pr merge` on a draft exits non-zero. A ready step that ran after
  // the merge, or not at all, fails here rather than passing quietly.
  makeRepo();
  setHostState({ number: 42, state: 'OPEN', draft: true, headSha: DEFAULT_HEAD });
  const out = run(['approve-me']);
  assert.match(out.out, /marked PR #42 ready for review/i);
  assert.match(out.out, /merged PR #42/i);
  assert.match(out.out, /merged=yes/);

  // AND A PR THAT IS ALREADY READY IS NOT TOUCHED — no ready call, one merge.
  makeRepo();
  setHostState({ number: 42, state: 'OPEN', draft: false, headSha: DEFAULT_HEAD });
  const plain = run(['approve-me']);
  assert.doesNotMatch(plain.out, /ready for review/i);
  assert.match(plain.out, /merged PR #42/i);
});

test('approve: refuses a closed PR and a missing PR', () => {
  makeRepo();
  setHostState({ number: 42, state: 'CLOSED', draft: false });
  assert.match(run(['approve-me'], { expectFail: true }).err, /closed/i);

  setHostState({ number: 0, state: 'NONE', draft: false });
  assert.match(run(['approve-me'], { expectFail: true }).err, /no PR found/i);
});

// --- the holds --------------------------------------------------------------

test('approve: clears the hold for EACH branch the plan names, and no others', () => {
  // Keyed by BRANCH, not by slug: plot-phase-gate.sh:121 matches $1 == b
  // against the branch name. Approving one piece of work must not release
  // someone else's gate.
  makeRepo(PLAN(), {
    '.plot/hold': [
      'feature/alpha review pending',
      'feature/beta review pending',
      'feature/unrelated someone else is reviewing this',
      '',
    ].join('\n'),
  });
  const { out } = run(['approve-me']);
  assert.match(out, /summary: .*holds=2/, `two entries must go:\n${out}`);

  refreshMain();
  const hold = git(repo, 'show', 'origin/main:.plot/hold');
  assert.doesNotMatch(hold, /feature\/alpha/);
  assert.doesNotMatch(hold, /feature\/beta/);
  assert.match(hold, /feature\/unrelated/, `an unrelated gate must survive:\n${hold}`);
});

test('approve: a missing .plot/hold is not a failure', () => {
  // The common path: this repo has no .plot/hold at all.
  makeRepo();
  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /summary: .*holds=0/);
});

// --- the sprint annotation --------------------------------------------------

test('approve: updates the sprint annotation the sprint view reads', () => {
  makeRepo(PLAN({ sprint: 'w33-ship-it' }), {
    'docs/sprints/2026-W33-ship-it.md':
      '# Sprint\n\n### Must Have\n\n- [ ] [approve-me] the plan <!-- pr: none, status: draft, branch: none -->\n',
  });
  const { out } = run(['approve-me']);
  assert.match(out, /summary: .*sprint=updated/);

  refreshMain();
  const sprint = git(repo, 'show', 'origin/main:docs/sprints/2026-W33-ship-it.md');
  assert.match(sprint, /pr: #42/, `the annotation must be updated:\n${sprint}`);
  assert.match(sprint, /branch: feature\/alpha/);
  // `status:` IS NO LONGER WRITTEN, since 2026-09-08 —
  // `a-withdrawn-item-is-not-open` measured it dead in both directions: 67
  // lines carried one and no reader acted on the value. The plan file's
  // `State:` and dated `Approved:` record are the answer.
  //
  // AN EXISTING ONE IS LEFT ALONE, which is `rendering.ts:167`'s rule and the
  // reason this asserts nothing about the old key: rewriting somebody's file to
  // delete a field this no longer writes is a change nobody asked for, and the
  // sweep that cleared the estate's copies was a one-off a person ran.
  assert.doesNotMatch(sprint, /status: approved/, `an approval must not write status:\n${sprint}`);
  // THE COMMENT SURVIVES THE REWRITE. The substitution that replaces `branch:`
  // has to stop before ` -->`; the first attempt ate the `--` and left a bare
  // `>`, which no reader of these annotations would parse.
  assert.match(sprint, /branch: feature\/alpha -->/, `the closing marker must survive:\n${sprint}`);
});

test('approve: a plan in no sprint is a no-op, not a failure', () => {
  makeRepo();
  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /summary: .*sprint=none/);
});

// --- idempotence ------------------------------------------------------------

test('approve: a second run after a completed one changes nothing and fails nothing', () => {
  makeRepo();
  run(['approve-me']);
  refreshMain();
  const before = planOnMain();
  const mainSha = git(repo, 'rev-parse', 'origin/main').trim();

  const { code, out } = run(['approve-me']);
  assert.equal(code, 0, 'a repeat run must succeed');
  assert.match(out, /already merged/i);
  assert.match(out, /nothing to commit/i);

  refreshMain();
  assert.equal(planOnMain(), before, 'the plan must be byte-identical');
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), mainSha,
    'no new commit may land on the default branch');
});

test('approve: a run interrupted between the merge and the push is repaired by re-running', () => {
  // THE CASE THE WHOLE PROPERTY EXISTS FOR. A test that only re-runs a
  // SUCCESSFUL approval passes without idempotence; this one starts from the
  // exact half-state — PR merged, plan on main still Draft — and asserts the
  // second run reaches Approved.
  makeRepo();
  setHostState({ number: 42, state: 'MERGED', draft: false });
  refreshMain();
  assert.match(planOnMain(), /- \*\*Phase:\*\* Draft/, 'precondition: the plan is stranded at Draft');

  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /already merged/i, 'the merge must be skipped, not retried');

  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Phase:\*\* Approved/, `the repair must complete the approval:\n${plan}`);
  assert.match(plan, /- \*\*Approved:\*\* .*#42 merged/);
});

test('approve: the already-done tests read the real sources, not a progress file', () => {
  // A progress file would disagree with the repository exactly when someone
  // intervened by hand between two runs — the case it would exist for. Here
  // the phase is flipped BY HAND on main and the record left empty; the script
  // must notice both independently.
  makeRepo();
  run(['approve-me']);

  // Undo half of it by hand, directly on main.
  const wt = path.join(tmp, 'hand');
  git(repo, 'worktree', 'add', '-q', wt, 'origin/main');
  git(wt, 'checkout', '-q', '-b', 'byhand');
  const f = path.join(wt, 'docs', 'plans', '2026-08-17-approve-me.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8')
    .replace(/- \*\*Approved:\*\* .*/, '- **Approved:**'));
  git(wt, 'add', '-A');
  git(wt, 'commit', '-qm', 'by hand: drop the record');
  git(wt, 'push', '-q', 'origin', 'byhand:main');

  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /summary: .*phase=already/, 'the phase must be seen as done');
  assert.match(out, /summary: .*record=written/, 'the missing record must be rewritten');

  refreshMain();
  assert.match(planOnMain(), /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}/);
  // And no progress file was ever created.
  assert.equal(fs.existsSync(path.join(repo, '.plot', 'approve-state')), false);
});

// --- reporting --------------------------------------------------------------

test('approve: --dry-run merges nothing, writes nothing, pushes nothing', () => {
  makeRepo();
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { out } = run(['--dry-run', 'approve-me']);
  assert.match(out, /would merge PR #42/);
  assert.equal(hostState().state, 'OPEN', 'a dry run must not merge');
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore);
  assert.equal(git(repo, 'status', '--porcelain').trim(), '');
});

// --- the dry run reports what the real run would write ----------------------
//
// Measured 2026-12-21: on a plan already approved in-session, `--dry-run` read
// `phase=approved` and still announced the phase flip, the `Approved:` fill and
// the in-session TSV row, while the real run reported `already`.

/** The `summary:` line's `key=value` words, keyed by name. */
const summaryOf = (out: string): Record<string, string> => {
  const line = out.split('\n').find((l) => l.startsWith('summary: '));
  assert.ok(line, `no summary line:\n${out}`);
  return Object.fromEntries(line.slice('summary: '.length).split(' ').map((w) => w.split('=') as [string, string]));
};

/**
 * What a real run's summary word says it wrote, in the dry run's words: a
 * write the real run made reads `would`, anything else keeps its own word.
 */
const asDryWord = (key: string, word: string): string => {
  if (key === 'phase') return word === 'flipped' ? 'would' : word;
  if (key === 'record') return word === 'written' ? 'would' : word;
  if (key === 'holds') return /^[1-9]\d*$/.test(word) ? 'would' : word;
  if (key === 'sprint') return word === 'updated' ? 'would' : word;
  if (key === 'push') return word === 'nothing-to-commit' ? word : 'would';
  return word;
};

/** Asserts a dry run left the checkout clean and `origin/main` where it was. */
const assertDryRunWroteNothing = (shaBefore: string) => {
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore, 'a dry run must push nothing');
  assert.equal(git(repo, 'status', '--porcelain').trim(), '', 'a dry run must write nothing');
};

const WRITE_WORDS = ['phase', 'record', 'holds', 'sprint', 'push'];
const ANNOUNCED_WRITES = [/would flip Phase/, /would fill/, /in-session-approvals\.tsv/];

test('approve: --dry-run on an in-session plan already approved says already, like the real run', () => {
  makeRepo(PLAN({ review: 'in-session' }));
  run(['--who', 'jwloka', 'approve-me']);
  refreshMain();
  assert.match(planOnMain(), /- \*\*Phase:\*\* Approved/);

  const real = run(['--who', 'jwloka', 'approve-me']);
  // The real runs' in-session log is untracked; removing it lets the dry run's
  // own writes show in `git status`.
  fs.rmSync(path.join(repo, '.plot', 'state'), { recursive: true, force: true });
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const dry = run(['--dry-run', '--who', 'jwloka', 'approve-me']);
  assertDryRunWroteNothing(shaBefore);

  const realWords = summaryOf(real.out);
  const dryWords = summaryOf(dry.out);
  assert.equal(realWords.phase, 'already', real.out);
  assert.equal(realWords.record, 'already', real.out);
  assert.equal(dryWords.phase, realWords.phase, `the dry run must read the phase the real run reads:\n${dry.out}`);
  assert.equal(dryWords.record, realWords.record, `the dry run must read the record the real run reads:\n${dry.out}`);
  for (const announced of ANNOUNCED_WRITES) {
    assert.doesNotMatch(dry.out, announced, `the dry run announced a write the real run does not make:\n${dry.out}`);
  }
});

test('approve: --dry-run on an Approved plan with an empty Approved: record says it would fill the record', () => {
  // `alreadyRecorded` is false here and the real run writes the record, so a
  // dry run that tests the phase alone misreports this plan.
  makeRepo(PLAN({ phase: 'Approved', review: 'in-session' }));
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const dry = run(['--dry-run', '--who', 'jwloka', 'approve-me']);
  assertDryRunWroteNothing(shaBefore);
  assert.match(dry.out, /would fill Approved: \d{4}-\d{2}-\d{2}, jwloka, in-session/, dry.out);
  assert.doesNotMatch(dry.out, /would flip Phase/, dry.out);
  const dryWords = summaryOf(dry.out);

  const real = run(['--who', 'jwloka', 'approve-me']);
  const realWords = summaryOf(real.out);
  assert.equal(realWords.record, 'written', real.out);
  for (const key of WRITE_WORDS) {
    assert.equal(dryWords[key], asDryWord(key, realWords[key]), `${key}: dry\n${dry.out}\nreal\n${real.out}`);
  }
});

test('approve: --dry-run on a Draft plan announces the writes the real run makes, in-session and by plan PR', () => {
  const sprint = { 'docs/sprints/2026-W33-ship-it.md': '# Sprint\n\n### Must Have\n\n- [ ] [approve-me] the plan <!-- pr: none, status: draft, branch: none -->\n' };
  for (const { review, args, files } of [
    { review: 'in-session', args: ['--who', 'jwloka'], files: { '.plot/hold': 'feature/alpha review pending\n' } },
    { review: 'in-session', args: ['--who', 'jwloka'], files: {} },
    { review: 'pr', args: [], files: { ...sprint, '.plot/hold': 'feature/unrelated someone else\n' } },
    { review: 'pr', args: [], files: { ...sprint, '.plot/hold': 'feature/beta review pending\n' } },
  ]) {
    makeRepo(PLAN({ review, sprint: 'w33-ship-it' }), files);
    const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
    const dry = run(['--dry-run', ...args, 'approve-me']);
    assertDryRunWroteNothing(shaBefore);
    const real = run([...args, 'approve-me']);
    const dryWords = summaryOf(dry.out);
    const realWords = summaryOf(real.out);
    for (const key of WRITE_WORDS) {
      assert.equal(dryWords[key], asDryWord(key, realWords[key]), `${review} ${key}: dry\n${dry.out}\nreal\n${real.out}`);
    }
    assert.match(dry.out, /would flip Phase → Approved and fill Approved:/, dry.out);
    assert.equal(/would clear \.plot\/hold/.test(dry.out), dryWords.holds === 'would', `the hold line follows the holds word:\n${dry.out}`);
    assert.equal(/would update the sprint annotation/.test(dry.out), dryWords.sprint === 'would', `the sprint line follows the sprint word:\n${dry.out}`);
    assert.equal(/in-session-approvals\.tsv/.test(dry.out), review === 'in-session', `only a person's approval appends the row:\n${dry.out}`);
  }
});

test('approve: the push verdict reaches the caller verbatim', () => {
  // plot-push-main.sh exists precisely because a protected-but-unenforced repo
  // exits 0 with only a stderr notice; swallowing that turns a missing CI run
  // into a mystery. The word must survive to stdout and to the summary.
  makeRepo();
  const { out } = run(['approve-me']);
  assert.match(out, /push: (clean|bypassed|unknown)/, `the helper's own line:\n${out}`);
  assert.match(out, /summary: .*push=(clean|bypassed|unknown)/);
});

test('approve: does not touch the caller working tree or its branch', () => {
  // The booking goes through a disposable worktree: the caller's checkout may
  // carry uncommitted work, and switching it out to save a note is exactly the
  // write this script otherwise refuses.
  makeRepo();
  git(repo, 'checkout', '-q', '-b', 'feature/alpha');
  fs.writeFileSync(path.join(repo, 'scratch.txt'), 'uncommitted work\n');
  run(['approve-me']);
  assert.equal(git(repo, 'branch', '--show-current').trim(), 'feature/alpha');
  assert.equal(fs.readFileSync(path.join(repo, 'scratch.txt'), 'utf8'), 'uncommitted work\n');
  // And no leftover booking worktree or branch. (`.plot-approve-<slug>` is the
  // booking worktree's name; the sandbox's own temp dir shares the prefix
  // without the dot, so the dot is load-bearing in this pattern.)
  assert.doesNotMatch(git(repo, 'worktree', 'list'), /\.plot-approve-/);
  assert.doesNotMatch(git(repo, 'branch', '--list'), /plot\/approve-/);
});

test('approve: Impl: same branch records on the work branch and never merges the PR', () => {
  // Plan and code ride one branch; the PR merges once, at the end. Merging it
  // here would land an unfinished implementation on the default branch.
  makeRepo(PLAN({ impl: 'same branch' }));
  git(repo, 'checkout', '-q', '-b', 'feature/approve-me');
  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.equal(hostState().state, 'OPEN', 'the PR must stay open');
  assert.match(out, /summary: .*merged=skipped-same-branch/);
  const plan = fs.readFileSync(path.join(repo, 'docs', 'plans', '2026-08-17-approve-me.md'), 'utf8');
  assert.match(plan, /- \*\*Phase:\*\* Approved/);
  assert.equal(git(repo, 'branch', '--show-current').trim(), 'feature/approve-me');
});

test('approve: the phase gate lets its commit through while the plan is still Draft', () => {
  // THE STATE IT ALWAYS RUNS IN. plot-phase-gate.sh is a PreToolUse hook that
  // blocks implementation commits while the governing plan is Draft — and this
  // script commits exactly then, because rewriting the phase IS the transition.
  // A script strangled by its own repo's hook would fail in its only case, so
  // the gate is run against the commit the script actually issues.
  makeRepo();
  const gate = path.join(SCRIPTS, 'plot-phase-gate.sh');
  const runGate = (cwd: string) => {
    try {
      execFileSync('bash', [gate], {
        cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
        input: JSON.stringify({ tool_input: { command: 'git commit -q -m "plot: approve approve-me"' } }),
      });
      return 0;
    } catch (e) {
      return execFailure(e).status;
    }
  };

  // `feature/<slug>` and not `feature/alpha`: the gate keys the plan off the
  // BRANCH's slug (plot-phase-gate.sh:131), so only a branch named for the plan
  // brings it into scope at all.
  const wt = path.join(tmp, 'gatewt');
  git(repo, 'worktree', 'add', '-q', '-b', 'feature/approve-me', wt, 'origin/main');

  // Control: the gate MUST fire here, or the pass below proves nothing. Same
  // Draft plan, same implementation branch — the only difference is what is
  // staged.
  fs.writeFileSync(path.join(wt, 'src.txt'), 'code\n');
  git(wt, 'add', 'src.txt');
  assert.equal(runGate(wt), 2, 'control: the gate must block a code commit on a Draft plan');

  // The real case: exactly what plot-approve.sh stages — the plan file alone,
  // with the phase rewritten in the working tree but the gate still reading
  // the Draft it is transitioning away from.
  git(wt, 'reset', '-q');
  fs.rmSync(path.join(wt, 'src.txt'));
  const f = path.join(wt, 'docs', 'plans', '2026-08-17-approve-me.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('**Phase:** Draft', '**Phase:** Approved'));
  git(wt, 'add', '--', 'docs/plans/2026-08-17-approve-me.md');
  assert.equal(runGate(wt), 0,
    'the gate must let the approval commit through — rewriting the phase IS the transition');

  // And end to end: the script itself completes with the gate present.
  git(repo, 'worktree', 'remove', '--force', wt);
  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /summary: .*phase=flipped/);
});

test('approve: nothing is written when the merge fails', () => {
  // The merge is the irreversible step; if it does not happen, neither does
  // anything else, and the plan is left exactly as it was.
  makeRepo();
  setHostState({ number: 42, state: 'OPEN', draft: false, mergeFails: true, headSha: DEFAULT_HEAD });
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /could not merge/i);
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore);
  assert.match(planOnMain(), /- \*\*Phase:\*\* Draft/);
});

// --- a host that could not be asked -----------------------------------------
//
// `pr-state` exits 0 with `state: NONE` when the host answered that the branch
// has no PR, and non-zero when it could not be asked. The approval read both as
// NONE until 2026-09-26 and prescribed pushing a branch the operator had
// already pushed — measured on Bitbucket, a PR that was OPEN while `bb pr list`
// answered HTTP 429.

/** A copy of the scripts whose `plot-host.sh` answers `pr-state` with a fixed exit. */
function scriptsWithHostExit(code: number, stderr: string) {
  const dir = fs.mkdtempSync(path.join(tmp, 'scripts-'));
  fs.cpSync(SCRIPTS, dir, { recursive: true });
  fs.renameSync(path.join(dir, 'plot-host.sh'), path.join(dir, 'plot-host-real.sh'));
  fs.writeFileSync(path.join(dir, 'plot-host.sh'), `#!/usr/bin/env bash
if [ "$1" = pr-state ]; then printf '%s\\n' ${JSON.stringify(stderr)} >&2; exit ${code}; fi
exec bash "$(dirname "$0")/plot-host-real.sh" "$@"
`);
  return path.join(dir, 'plot-approve.sh');
}

function runScript(script: string, args: string[]) {
  try {
    const out = execFileSync('bash', [script, ...args], {
      encoding: 'utf8', cwd: repo,
      env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { code: 0, out, err: '' };
  } catch (e) {
    const f = execFailure(e);
    return { code: f.status, out: f.stdout || '', err: f.stderr || '' };
  }
}

/** Nothing reached the host's merge and nothing reached main: the phase is untouched. */
function assertNothingWritten(shaBefore: string) {
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore, 'nothing may be pushed to main');
  assert.match(planOnMain(), /- \*\*Phase:\*\* Draft/, 'the phase must not be flipped');
  assert.doesNotMatch(planOnMain(), /- \*\*Approved:\*\* \d/, 'no approval may be recorded');
  assert.equal(hostState().state, 'OPEN', 'the PR must not be merged');
}

test('approve: a rate-limited host stops the approval with its own reason, and prescribes no push', () => {
  // End to end through the real adapter: the code the incident produced is
  // whatever `pr-state` exits on a refusal, and it is asserted rather than assumed.
  makeRepo();
  setHostState({ number: 42, state: 'OPEN', draft: false,
    refuse: 'HTTP 429: API rate limit exceeded for user (https://api.github.com/graphql)' });
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { code, err } = run(['approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /could not be asked/);
  assert.doesNotMatch(err, /exited \d/, `the port carries no exit code, so the refusal names none:\n${err}`);
  assert.match(err, /HTTP 429: API rate limit exceeded/, 'the host\'s own words must reach the operator');
  assert.doesNotMatch(err, /no PR found/i);
  assert.doesNotMatch(err, /push/i, `a throttled read must prescribe no push:\n${err}`);
  setHostState({ number: 42, state: 'OPEN', draft: false });
  assertNothingWritten(shaBefore);
});

const throttledExits: [number, string][] = [
  [3, 'plot-host: HTTP 429 — rate limit for this resource has been exceeded'],
  [5, 'plot-host: host throttled — the window\'s quota is spent'],
];
for (const [code, reason] of throttledExits) {
  test(`approve: pr-state exit ${code} stops the approval as unasked, not as absent`, () => {
    makeRepo();
    const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
    const { code: rc, err } = runScript(scriptsWithHostExit(code, reason), ['approve-me']);
    assert.equal(rc, 1);
    assert.match(err, /could not be asked/);
    assert.ok(err.includes(reason), `the host's reason must be printed verbatim:\n${err}`);
    assert.doesNotMatch(err, /exited \d/, `the port carries no exit code, so the refusal names none:\n${err}`);
    assert.doesNotMatch(err, /no PR found/i);
    assert.doesNotMatch(err, /push/i);
    assertNothingWritten(shaBefore);
  });
}

test('approve: pr-state exit 4 stops with its own sentence, not the absence one', () => {
  makeRepo();
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const reason = 'plot-host.sh: pr-state: this backend has no PR state';
  const { code, err } = runScript(scriptsWithHostExit(4, reason), ['approve-me']);
  assert.equal(code, 1);
  assert.match(err, /has no answer for the PR state/);
  assert.doesNotMatch(err, /could not be asked/, 'exit 4 is not a refused call');
  assert.ok(err.includes(reason));
  assert.doesNotMatch(err, /no PR found/i);
  assert.doesNotMatch(err, /push/i);
  assertNothingWritten(shaBefore);
});

test('approve: a genuine absence keeps the push prescription exactly', () => {
  makeRepo();
  setHostState({ number: 0, state: 'NONE', draft: false });
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { err } = run(['approve-me'], { expectFail: true });
  assert.equal(err, `plot-approve: no PR found for branch 'idea/approve-me'.
  Push the branch: git push -u origin idea/approve-me
  Then open its PR — or run /plot-idea, which does both.
`);
  setHostState({ number: 42, state: 'OPEN', draft: false });
  assertNothingWritten(shaBefore);
});

test('approve: exit 0 with a PR proceeds through the same capture', () => {
  // The control for the arms above: the stubbed adapter passes every other op
  // through, so an OPEN PR still approves when pr-state answers 0.
  makeRepo();
  const { code, out } = run(['approve-me']);
  assert.equal(code, 0);
  assert.match(out, /pr=#42\(OPEN\)/);
  assert.equal(hostState().state, 'MERGED');
});

// --- --spike (the-spike-is-approved-alone) ----------------------------------

const SPIKE_FIRST = PLAN({ phase: 'Design' })
  .replace('`feature/alpha` — the first', '`feature/alpha` <!-- spike --> — the first')
  .replace('- `feature/beta` — the second', '\n### Wave two\n- `feature/beta` — the second');

test('approve: --spike --dry-run merges nothing, writes nothing, pushes nothing', () => {
  makeRepo(SPIKE_FIRST);
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { code, out } = run(['--spike', '--dry-run', '--who', 'jwloka', 'approve-me']);
  assert.equal(code, 0, out);
  assert.equal(hostState().state, 'OPEN', 'a dry run must not merge');
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore);
  assert.equal(git(repo, 'status', '--porcelain').trim(), '');
  assert.doesNotMatch(planOnMain(), /Spike approved:\*\* \d/);
  assert.equal(fs.existsSync(path.join(repo, '.plot', 'state', 'state-receipts')), false, 'no receipt either');
});

const SPIKE_KEY = 'docs/plans/2026-08-17-approve-me.md#Spike approved';
const spikeReceipts = () => {
  const dir = path.join(repo, '.plot', 'state', 'state-receipts');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).filter((t) => t.startsWith(`${SPIKE_KEY}\t`));
};
const spikeHold = () => ({
  '.plot/hold': ['feature/alpha review pending', 'feature/beta review pending', ''].join('\n'),
});

test('approve: --spike merges the draft plan PR pinned to its head, records the spike and clears only its hold', () => {
  makeRepo(SPIKE_FIRST, spikeHold());
  const head = pushPlanHead('docs/plans/2026-08-17-approve-me.md', 'spike-head-1');
  setHostState({ number: 42, state: 'OPEN', draft: true, headSha: head });
  const { code, out } = run(['--spike', '--who', 'jwloka', 'approve-me']);
  assert.equal(code, 0, out);

  assert.equal(hostState().state, 'MERGED');
  const calls = fs.readFileSync(path.join(stubDir, 'calls.log'), 'utf8');
  assert.match(calls, /^gh .*pr ready 42/m, calls);
  assert.match(calls, new RegExp(`^gh api -X PUT .*pulls/42/merge .*sha=${head}`, 'm'), calls);

  refreshMain();
  const plan = planOnMain();
  assert.match(plan, /- \*\*Spike approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, plan-PR #42 merged/, plan);
  assert.match(plan, /- \*\*Phase:\*\* Design/, 'the phase must stay Design');
  assert.doesNotMatch(plan, /- \*\*Approved:\*\* \d/, 'no whole-plan approval may be recorded');
  assert.equal(git(repo, 'log', '-1', '--format=%s', 'origin/main').trim(), 'plot: approve spike of approve-me');

  const hold = git(repo, 'show', 'origin/main:.plot/hold');
  assert.doesNotMatch(hold, /feature\/alpha/, `the spike hold must go:\n${hold}`);
  assert.match(hold, /feature\/beta/, `every other hold must stay:\n${hold}`);

  const receipts = spikeReceipts();
  assert.equal(receipts.length, 1, 'one receipt under the spike key');
  assert.match(receipts[0], /\t\d{4}-\d{2}-\d{2}, jwloka, plan-PR #42 merged, feature\/alpha\n$/);

  const log = fs.readFileSync(path.join(repo, '.plot', 'state', 'in-session-approvals.tsv'), 'utf8').trim().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /^\d{4}-\d{2}-\d{2}\tapprove-me\tjwloka\tscript\tspike$/, `the spike row is marked:\n${log[0]}`);
});

test('approve: --spike under PLOT_UNATTENDED=1 refuses and merges nothing', () => {
  makeRepo(SPIKE_FIRST, spikeHold());
  setHostState({ number: 42, state: 'OPEN', draft: true, headSha: pushPlanHead('docs/plans/2026-08-17-approve-me.md', 'spike-head-2') });
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  const { code, err } = run(['--spike', '--who', 'jwloka', 'approve-me'], { expectFail: true, env: { PLOT_UNATTENDED: '1' } });
  assert.equal(code, 1);
  assert.match(err, /a person approves the spike of 'approve-me'/, err);
  assert.equal(hostState().state, 'OPEN', 'the PR must not be merged');
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore, 'nothing may be pushed to main');
  assert.doesNotMatch(planOnMain(), /Spike approved:\*\* \d/);
  assert.deepEqual(spikeReceipts(), []);
});

test('approve: a second --spike refuses spike-approved', () => {
  makeRepo(SPIKE_FIRST, spikeHold());
  setHostState({ number: 42, state: 'OPEN', draft: false, headSha: pushPlanHead('docs/plans/2026-08-17-approve-me.md', 'spike-head-3') });
  assert.equal(run(['--spike', '--who', 'jwloka', 'approve-me']).code, 0);
  refreshMain();
  const shaBefore = git(repo, 'rev-parse', 'origin/main').trim();
  git(repo, 'pull', '-q', '--ff-only', 'origin', 'main');
  const { code, err } = run(['--spike', '--who', 'jwloka', 'approve-me'], { expectFail: true });
  assert.equal(code, 1);
  assert.match(err, /spike-approved|already carries a 'Spike approved:' record/, err);
  refreshMain();
  assert.equal(git(repo, 'rev-parse', 'origin/main').trim(), shaBefore, 'a re-run pushes nothing');
});
