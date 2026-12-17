// Contract test: the release PR's `validate` check reports.
//
// The release PR's required `validate` check had never reported. `release.yml`
// pushes `changeset-release/main` with `secrets.GITHUB_TOKEN`, and GitHub
// starts no workflow from an event that token caused, except
// `workflow_dispatch` and `repository_dispatch`. Measured 2026-10-01 through
// the Actions API: 0 runs with `event=push` on that branch, ever; 18 of the 20
// most recent `pull_request` runs ended `action_required`; v2.22.0, v2.22.1
// and v2.22.2 all merged with `gh pr merge --admin`.
//
// So the release workflow dispatches CI itself, pinned to the head SHA it just
// wrote and to the one release branch.
//
// BOTH FILES ARE READ AS TEXT, the way `artifact.test.ts:249` reads `ci.yml`.
// No YAML parser is added: the repository carries none as a dependency.
//
// THE ASSERTIONS ARE SCOPED TO A NAMED BLOCK, not to the whole file. A
// whole-file match for `actions: write` passes with the permission on the
// `release` job, which is the rejected alternative; a guard found anywhere in
// `ci.yml` passes with `corpus` unguarded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '..', '..');

const read = (name: string) =>
  fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', name), 'utf8');

const CI = read('ci.yml');
const RELEASE = read('release.yml');

/**
 * The text of one top-level `jobs:` entry, from its own `  <name>:` line to the
 * next job at the same indentation (or the end of the file).
 *
 * Scoping is the point: every job-level assertion below must fail when the
 * thing it looks for sits in a sibling job.
 */
const jobBlock = (yaml: string, name: string) => {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l: string) => l === `  ${name}:`);
  assert.notEqual(start, -1, `${name}: must be a top-level job`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
};

/** Everything above `jobs:` — the triggers, permissions and concurrency block. */
const preamble = (yaml: string) => yaml.slice(0, yaml.indexOf('\njobs:'));

/**
 * The text of one trigger under `on:`, from its own `  <name>:` line to the next
 * key at that indentation, with comment lines dropped.
 *
 * SCOPED LIKE A JOB, AND FOR THE SAME REASON. The comment above
 * `workflow_dispatch` names `changeset-release/main` as prose — it has to, it
 * explains why the branch is no longer a push target — and a slice that ran to
 * the end of the preamble read that sentence as a `push` entry.
 */
const triggerBlock = (yaml: string, name: string) => {
  const lines = preamble(yaml).split('\n');
  const start = lines.findIndex((l: string) => l === `  ${name}:`);
  assert.notEqual(start, -1, `on.${name} must be declared`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines
    .slice(start, end)
    .filter((l: string) => !/^\s*#/.test(l))
    .join('\n');
};

// ── ci.yml: the trigger ──────────────────────────────────────────────────────

test('ci.yml declares workflow_dispatch with a required expected_sha input', () => {
  const block = triggerBlock(CI, 'workflow_dispatch');
  assert.match(block, /^ {6}expected_sha:/m, 'the dispatch must take an expected_sha input');
  // REQUIRED, because a gate that cannot be asked must fail rather than skip:
  // an empty `expected_sha` would otherwise dispatch an unpinned run.
  const input = block.slice(block.indexOf('      expected_sha:'));
  assert.match(input, /required: true/, 'expected_sha must be required');
});

test('ci.yml no longer lists changeset-release/main under push', () => {
  const push = triggerBlock(CI, 'push');
  assert.doesNotMatch(
    push,
    /changeset-release\/main/,
    'the push trigger must not list the release branch: a push by GITHUB_TOKEN starts no run',
  );
  assert.match(push, /branches: \[main\]/, 'the push trigger must keep main');
});

test('ci.yml starts a pull request run for main and sprint branches, and a push run for main only', () => {
  const pr = triggerBlock(CI, 'pull_request');
  assert.match(pr, /branches: \[main, 'sprint\/\*\*'\]/, 'a slice PR into a sprint branch must start a run');
  const push = triggerBlock(CI, 'push');
  assert.match(push, /branches: \[main\]/, 'the push trigger must stay main only');
  assert.doesNotMatch(push, /sprint/, 'a direct push to a sprint branch must start no run');
});

test('a pull request run into a sprint branch gets the group of a pull request run into main', () => {
  const head = preamble(CI);
  const block = head.slice(head.indexOf('\nconcurrency:'));
  const group = block.split('\n').find((l: string) => /^\s*group:/.test(l));
  assert.ok(group, 'ci.yml must declare a top-level concurrency group');
  assert.doesNotMatch(group, /base_ref/, 'the group must not branch on the PR base');
});

test("ci.yml's comment states the measured mechanism rather than the push run", () => {
  const head = preamble(CI);
  // The predecessor comment claimed a push-triggered run "reports without
  // anyone approving it". That run has never existed.
  assert.doesNotMatch(
    head,
    /without anyone approving it/,
    'the comment must not claim a push-triggered run reports',
  );
  assert.match(
    head,
    /workflow_dispatch/,
    'the comment must name the trigger that actually starts the release run',
  );
});

// ── ci.yml: the top-level blocks ─────────────────────────────────────────────

test('ci.yml carries a top-level permissions: contents: read', () => {
  const head = preamble(CI);
  assert.match(
    head,
    /^permissions:\n(?: +[a-z-]+: .*\n)*? {2}contents: read$/m,
    'ci.yml must pin contents: read at the top level rather than inherit the repository default',
  );
});

/**
 * Evaluates the `${{ }}` parts of one workflow line for one event, with the
 * subset of Actions expression syntax the concurrency block uses: string
 * literals, `==`, `!=`, `&&`, `||`, parentheses, `format()` and dotted context
 * reads. Evaluating, not grepping, because the comment block is part of
 * `preamble(CI)` and a regex finds `github.run_id` there as readily as in the
 * expression.
 */
const concurrencyValue = (yaml: string, key: string, ctx: any) => {
  const head = preamble(yaml);
  assert.notEqual(head.indexOf('\nconcurrency:'), -1, 'ci.yml must declare a top-level concurrency block');
  const pattern = new RegExp(`^\\s*${key}:`);
  const line = head
    .slice(head.indexOf('\nconcurrency:'))
    .split('\n')
    .find((l: string) => pattern.test(l));
  assert.ok(line, `ci.yml must declare a top-level concurrency ${key}`);
  const template = line.replace(new RegExp(`^\\s*${key}:\\s*`), '');
  return template.replace(/\$\{\{(.*?)\}\}/g, (_: any, expr: string) => {
    const js = expr
      .replace(/\bgithub\.[A-Za-z_.]+/g, (m: any) => `ctx[${JSON.stringify(m)}]`)
      .replace(/\bformat\(/g, 'fmt(')
      .replace(/==/g, '===')
      .replace(/!=/g, '!==');
    const fmt = (f: string, ...a: any[]) => f.replace(/\{(\d+)\}/g, (_m: any, i: any) => String(a[Number(i)]));
    return String(new Function('ctx', 'fmt', `return (${js});`)(ctx, fmt));
  });
};

/** Evaluates the top-level concurrency group of a workflow for one event. */
const concurrencyGroup = (yaml: string, ctx: { "github.event_name": string; "github.event.pull_request.number": any; "github.head_ref": any; "github.run_id": any; "github.run_attempt": string; }) => concurrencyValue(yaml, 'group', ctx);

/** Evaluates the top-level `cancel-in-progress` of a workflow for one event. */
const concurrencyCancel = (yaml: string, ctx: { "github.event_name": string; "github.event.pull_request.number": any; "github.head_ref": any; "github.run_id": any; "github.run_attempt": string; }) => concurrencyValue(yaml, 'cancel-in-progress', ctx);

// `github.run_attempt` is a string in Actions, and the evaluator maps `==` to
// `===`, so the contexts carry the string `'1'` GitHub supplies.
const PR_CTX = (n: number, headRef: string|any[]) => ({
  'github.event_name': 'pull_request',
  'github.event.pull_request.number': n,
  'github.head_ref': headRef,
  'github.run_id': 900000 + n * 7 + headRef.length,
  'github.run_attempt': '1',
});
const PUSH_CTX = (runId: number, attempt = '1') => ({
  'github.event_name': 'push',
  'github.event.pull_request.number': undefined,
  'github.head_ref': '',
  'github.run_id': runId,
  'github.run_attempt': attempt,
});
const DISPATCH_CTX = (runId: number) => ({
  'github.event_name': 'workflow_dispatch',
  'github.event.pull_request.number': undefined,
  'github.head_ref': '',
  'github.run_id': runId,
  'github.run_attempt': '1',
});

test('ci.yml cancels a superseded pull request or dispatched run, and never a running main push run', () => {
  assert.equal(concurrencyCancel(CI, PR_CTX(3277, 'sprint/x')), 'true');
  assert.equal(concurrencyCancel(CI, DISPATCH_CTX(1)), 'true');
  assert.equal(concurrencyCancel(CI, PUSH_CTX(111)), 'false', 'a newer main push must replace the pending run, not cancel the running one');
});

test('ci.yml shares one concurrency group across dispatched runs', () => {
  assert.equal(concurrencyGroup(CI, DISPATCH_CTX(1)), 'ci-release-dispatch');
  assert.equal(concurrencyGroup(CI, DISPATCH_CTX(2)), 'ci-release-dispatch');
});

test('ci.yml gives every run of one pull request the same group, and another pull request another', () => {
  const first = concurrencyGroup(CI, PR_CTX(3277, 'sprint/x'));
  const second = concurrencyGroup(CI, { ...PR_CTX(3277, 'sprint/x'), 'github.run_id': 42 });
  assert.equal(first, 'ci-pr-3277');
  assert.equal(second, first, 'two runs of one pull request must share a group so the older is cancelled');
  assert.notEqual(concurrencyGroup(CI, PR_CTX(3278, 'sprint/y')), first);
});

test('two first-attempt main push runs share ci-main-push', () => {
  assert.equal(concurrencyGroup(CI, PUSH_CTX(111)), 'ci-main-push');
  assert.equal(concurrencyGroup(CI, PUSH_CTX(222)), 'ci-main-push');
});

test('a main push re-run gets its own group', () => {
  const rerun = concurrencyGroup(CI, PUSH_CTX(111, '2'));
  assert.equal(rerun, 'ci-111', 'a re-run in main-push would replace the newest head pending run, or be cancelled by a later push');
  assert.notEqual(rerun, concurrencyGroup(CI, PUSH_CTX(222)));
});

test("ci.yml gives the release PR's pull request run its own group", () => {
  const a = concurrencyGroup(CI, { ...PR_CTX(3080, 'changeset-release/main'), 'github.run_id': 10 });
  const b = concurrencyGroup(CI, { ...PR_CTX(3080, 'changeset-release/main'), 'github.run_id': 11 });
  assert.equal(a, 'ci-10');
  assert.equal(b, 'ci-11');
  assert.notEqual(a, b, 'a regeneration must not cancel the run the ruleset counts');
});

test('no concurrency group in ci.yml is keyed on the ref', () => {
  // A ref-keyed group would cancel pull request runs against each other.
  const groups = CI.split('\n').filter((l) => /^\s*group:/.test(l));
  assert.ok(groups.length > 0, 'ci.yml must declare at least one concurrency group');
  for (const g of groups) {
    assert.doesNotMatch(g, /github\.ref/, `a concurrency group must not contain github.ref: ${g.trim()}`);
  }
});

// ── ci.yml: the guard, in each job by name ───────────────────────────────────

/**
 * The steps of one job as text, one entry per `      - ` item, in file order.
 * Comment lines between steps stay with the step below them.
 */
const jobSteps = (yaml: string, name: string) => {
  const block = jobBlock(yaml, name);
  const lines = block.slice(block.indexOf('\n    steps:')).split('\n');
  const steps = [];
  for (const line of lines) {
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length > 0) steps[steps.length - 1].push(line);
  }
  return steps.map((s) => s.join('\n'));
};

// BY NAME, EVERY JOB. A test that finds one guard anywhere in the file passes
// with `corpus` unguarded — and `corpus` being skipped on a dispatched run
// would make that pass by accident rather than by design.
//
// `validate`'s own split-job check now runs LAST, not ahead of the guard
// (moved 2026-10-24 so a failing split job does not hide every other
// `validate` gate), so every job starts with the guard alike.
for (const [job, skip] of [
  ['select', 0],
  ['corpus', 0],
  ['macos-shell-contract', 0],
  ['census-head', 0],
  ['census-base', 0],
  ['census-compare', 0],
  ['helper-contracts-1', 0],
  ['helper-contracts-2', 0],
  ['board-integration', 0],
  ['checks', 0],
  ['validate', 0],
] satisfies [string, number][]) {
  test(`ci.yml's ${job} job runs the dispatch guard before any checkout`, () => {
    const steps = jobSteps(CI, job);
    assert.ok(steps.length > skip, `${job} must have steps`);
    // A checkout ahead of the guard would run on an unpinned ref before
    // anything refused, so no step before it may use an action.
    for (const step of steps.slice(0, skip)) {
      assert.doesNotMatch(step, /^\s*-? ?uses:/m, `${job}: no step ahead of the guard may use an action`);
    }
    const guard = steps[skip];

    assert.match(
      guard,
      /if: \$\{\{ github\.event_name == 'workflow_dispatch' \}\}/,
      `${job}'s guard must run only on workflow_dispatch`,
    );
    assert.match(
      guard,
      /refs\/heads\/changeset-release\/main/,
      `${job}'s guard must refuse a dispatch on any other ref`,
    );
    assert.match(
      guard,
      /inputs\.expected_sha/,
      `${job}'s guard must refuse a github.sha that differs from expected_sha`,
    );
  });
}

// ── ci.yml: validate gates on the selected jobs ──────────────────────────────

// A FAILED `needs:` SKIPS THE DEPENDENT JOB, and the ruleset accepts a skipped
// required check. So `validate` must run unless the run was cancelled, and its
// last step must fail unless each needed job ended `success`, or ended
// `skipped` while the selection named it `false`.
// `ci-selection-jobs.test.ts` runs that step under each result.
test("ci.yml's validate needs the selection, gates, checks, both helper contract halves, board-integration, node-floor and fleet, and runs unless cancelled", () => {
  const head = jobBlock(CI, 'validate').split('\n    steps:')[0];
  assert.match(head, /^ {4}needs: \[select, gates, checks, helper-contracts-1, helper-contracts-2, board-integration, node-floor, fleet\]$/m);
  assert.match(head, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
});

// LAST, NOT FIRST (moved 2026-10-24): a step after a failed step is skipped
// by default, so this step must carry its own `if: !cancelled()`.
test("ci.yml's validate ends with a step that reads every needed job's result", () => {
  const steps = jobSteps(CI, 'validate');
  const last = steps[steps.length - 1];
  for (const job of ['gates', 'checks', 'helper-contracts-1', 'helper-contracts-2', 'board-integration']) {
    const key = job.replaceAll('-', '_').toUpperCase();
    assert.match(
      last,
      new RegExp(`${key}: \\$\\{\\{ needs\\.${job}\\.result \\}\\}`),
      `the last step must read needs.${job}.result`,
    );
  }
  assert.match(last, /exit 1/, 'the last step must exit 1 on a result other than success');
  assert.match(
    last,
    /^\s*if: \$\{\{ !cancelled\(\) \}\}/m,
    'the last step must carry its own if: !cancelled() to survive an earlier failed step',
  );
});

// ── release.yml: the dispatch job ────────────────────────────────────────────

test('release.yml exposes the release head SHA and PR number as job outputs', () => {
  const release = jobBlock(RELEASE, 'release');
  assert.match(release, /^ {4}outputs:/m, 'the release job must declare outputs');
  assert.match(release, /pr_number:/, 'the release job must output the release PR number');
  assert.match(release, /head_sha:/, 'the release job must output the release branch head SHA');
  // THE LOCAL REF, never the remote: the remote is the ref the guard
  // distrusts. `changeset-release/main` has no branch protection and no
  // ruleset (404 on 2026-10-01), so any writer can push between the
  // force-push and the dispatch.
  assert.match(
    release,
    /rev-parse[^\n]*changeset-release\/main/,
    'the head SHA must be read from the local changeset-release/main ref',
  );
  assert.doesNotMatch(
    release,
    /rev-parse[^\n]*origin\/changeset-release\/main/,
    'the head SHA must never be read from the remote ref',
  );
});

test("release.yml's release job permissions are unchanged and carry no actions: write", () => {
  const release = jobBlock(RELEASE, 'release');
  const perms = release.slice(release.indexOf('\n    permissions:'));
  const block = perms.slice(0, perms.indexOf('\n    steps:'));
  assert.match(block, /contents: write/, 'the release job keeps contents: write');
  assert.match(block, /pull-requests: write/, 'the release job keeps pull-requests: write');
  assert.match(block, /id-token: write/, 'the release job keeps id-token: write');
  // Widening the publishing job with actions: write was the rejected
  // alternative: it runs changesets/action, pnpm install and
  // create-release.sh.
  assert.doesNotMatch(block, /actions: write/, 'the release job must not gain actions: write');
});

test('release.yml has a dispatch-ci job that needs release and is gated on the PR number', () => {
  const job = jobBlock(RELEASE, 'dispatch-ci');
  assert.match(job, /needs: release/, 'dispatch-ci must run after the release job');
  assert.match(
    job,
    /if: \$\{\{ needs\.release\.outputs\.pr_number \}\}/,
    'dispatch-ci must run only when a release PR exists',
  );
});

test('dispatch-ci holds actions: write and nothing else', () => {
  const job = jobBlock(RELEASE, 'dispatch-ci');
  const perms = job.slice(job.indexOf('\n    permissions:'));
  const block = perms.slice(0, perms.indexOf('\n    steps:'));
  const declared = block
    .split('\n')
    .map((l: string) => l.trim())
    .filter((l: string) => /^[a-z-]+: /.test(l));
  assert.deepEqual(declared, ['actions: write'], 'dispatch-ci must hold exactly actions: write');
});

test('dispatch-ci checks nothing out and uses no action', () => {
  const job = jobBlock(RELEASE, 'dispatch-ci');
  // `gh` is preinstalled on the runner, so the job needs no action at all —
  // and a job with no `uses:` cannot drift off a pinned SHA.
  assert.doesNotMatch(job, /^\s*- uses:/m, 'dispatch-ci must add no action');
  assert.doesNotMatch(job, /actions\/checkout/, 'dispatch-ci must not check the repository out');
});

test('dispatch-ci dispatches ci.yml pinned to the ref and the expected SHA', () => {
  const job = jobBlock(RELEASE, 'dispatch-ci');
  assert.match(job, /gh workflow run ci\.yml/, 'dispatch-ci must dispatch ci.yml');
  assert.match(job, /--ref changeset-release\/main/, 'the dispatch must name the release branch');
  assert.match(job, /-f expected_sha=/, 'the dispatch must pin the run to the expected head SHA');
  assert.match(
    job,
    /GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/,
    'dispatch-ci must authenticate with GITHUB_TOKEN',
  );
  // The printed SHA is what makes a wrong-SHA dispatch diagnosable from the
  // release run's own log.
  assert.match(job, /echo/, 'dispatch-ci must print the SHA it dispatches');
});

test('a failed dispatch fails the release run', () => {
  const job = jobBlock(RELEASE, 'dispatch-ci');
  // It is the ONLY signal that the release PR carries no check.
  assert.doesNotMatch(job, /continue-on-error/, 'a failed dispatch must not be a warning');
  assert.doesNotMatch(job, /\|\| true/, 'a failed dispatch must not be swallowed');
});

// ── Both files: the action set did not move ──────────────────────────────────

test('every uses: in both workflows is still pinned to a full SHA', () => {
  for (const [name, yaml] of [['ci.yml', CI], ['release.yml', RELEASE]]) {
    const uses = [...yaml.matchAll(/^\s*- uses: (\S+)/gm)].map((m) => m[1]);
    assert.ok(uses.length > 0, `${name} must use at least one action`);
    for (const ref of uses) {
      assert.match(ref, /@[0-9a-f]{40}$/, `${name}: ${ref} must be pinned to a 40-hex SHA`);
    }
  }
});

test('the set of actions used did not grow', () => {
  // The dispatch adds none (`gh` is preinstalled). The two artifact actions
  // carry the census halves' reports to `census-compare` (`ci-tiers.test.ts`
  // holds their SHA pins).
  const expected = [
    'actions/checkout',
    'actions/download-artifact',
    'actions/setup-node',
    'actions/upload-artifact',
    'pnpm/action-setup',
  ];
  const used = new Set(
    [...`${CI}\n${RELEASE}`.matchAll(/^\s*- uses: ([^@\s]+)@/gm)].map((m) => m[1]),
  );
  assert.deepEqual([...used].sort(), expected, 'no new action may be added by this change');
});
