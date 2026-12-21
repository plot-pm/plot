// Contract test: CI runs the jobs the selection names, and `validate` still
// reports every pull request.
//
// `ci.yml`'s `select` job asks `plot-local-checks.mjs --ci` and maps the answer
// to one output per job. Each gated job runs unless its output is `false`, and
// `validate` accepts a skipped job only when the selection named it `false`.
//
// THE TWO SCRIPTS RUN HERE, NOT ONLY READ. The map step and `validate`'s last
// step are cut out of `ci.yml` as text and run under `bash` with the inputs
// GitHub would give them, so a test fails when the script misbehaves, not
// only when a word moves.
//
// Part of docs/plans/2026-10-30-ci-runs-what-the-change-touches.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const CI = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

/** The text of one top-level job, from its `  <name>:` line to the next job. */
const jobBlock = (name: string) => {
  const lines = CI.split('\n');
  const start = lines.findIndex((l) => l === `  ${name}:`);
  assert.notEqual(start, -1, `${name}: must be a top-level job`);
  const rest = lines.slice(start + 1).findIndex((l) => /^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(l));
  return lines.slice(start, rest === -1 ? lines.length : start + 1 + rest).join('\n');
};

/** The `run: |` script of the step in `job` whose text matches `marker`. */
const stepScript = (job: string, marker: RegExp) => {
  const block = jobBlock(job);
  const steps = block.slice(block.indexOf('\n    steps:')).split(/\n(?= {6}- )/);
  const step = steps.find((s) => marker.test(s));
  assert.ok(step, `${job}: no step matches ${marker}`);
  const lines = step.split('\n');
  const at = lines.findIndex((l) => /^ {8}run: \|$/.test(l));
  assert.notEqual(at, -1, `${job}: the step must carry a run: | block`);
  return lines
    .slice(at + 1)
    .filter((l) => l === '' || l.startsWith('          '))
    .map((l) => l.slice(10))
    .join('\n');
};

/** The step in `job` whose text matches `marker`, as text. */
const stepText = (job: string, marker: RegExp) => {
  const block = jobBlock(job);
  const step = block.slice(block.indexOf('\n    steps:')).split(/\n(?= {6}- )/).find((s) => marker.test(s));
  assert.ok(step, `${job}: no step matches ${marker}`);
  return step;
};

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ci-selection-'));

/** The map step's inputs: the event, the ask step's outcome, the push base answer, the changed files and the selection text. */
interface MapInputs {
  event?: string;
  asked?: string;
  changed?: string;
  selection?: string | null;
  pushBase?: string;
  pushEvery?: string;
}

/**
 * Runs the map step with the given event, ask-step outcome, push base and files.
 *
 * @returns the outputs it wrote, as an object, and the step summary.
 */
const mapRun = ({ event = 'pull_request', asked = 'success', changed = '', selection = null, pushBase = '', pushEvery = '' }: MapInputs) => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'changed.txt'), changed);
    if (selection !== null) fs.writeFileSync(path.join(dir, 'selection.json'), selection);
    const env = {
      PATH: process.env.PATH,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: path.join(dir, 'out'),
      GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
      EVENT: event,
      ASKED: asked,
      PUSH_BASE: pushBase,
      PUSH_EVERY: pushEvery,
    };
    const res = spawnSync('bash', ['-c', stepScript('select', /id: map/)], { cwd: ROOT, env, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const out = Object.fromEntries(
      fs
        .readFileSync(env.GITHUB_OUTPUT, 'utf8')
        .split('\n')
        .filter((l) => l !== '')
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
    );
    const summary = fs.existsSync(env.GITHUB_STEP_SUMMARY) ? fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') : '';
    return { out, summary };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

/** Runs the map step and answers its outputs. */
const map = (inputs: MapInputs) => mapRun(inputs).out;

const JOBS = ['corpus', 'contracts', 'board', 'delivery', 'domain', 'e2e', 'macos', 'node22'];
/** The path-selected jobs and `checks`, which only a plan-only answer skips. */
const ALL_JOBS = [...JOBS, 'checks'];

/** One selected check in the `--ci` answer. */
interface CheckAnswer {
  suite: string;
  command: string;
  tests: string[];
  always: boolean;
}

/** The fields of a `plot-local-checks.mjs --ci` answer a test sets; `answer` fills the rest. */
interface SelectionAnswer {
  suites?: string[];
  checks?: CheckAnswer[];
  tests?: string[];
  corpus?: boolean;
  corpusTests?: string[];
  untested?: string[];
  estateTests?: string[];
  planDataOnly?: boolean;
  planOnly?: boolean;
  planOnlyReaders?: { contracts: string[]; corpus: string[] };
}

const answer = (over: SelectionAnswer) =>
  JSON.stringify({ suites: [], checks: [], tests: [], corpus: false, corpusTests: [], untested: [], ...over });

const always = { suite: '.', command: './scripts/check-script-names.sh', tests: [], always: true };

test('a dispatch and a failed ask select every job', () => {
  for (const [event, asked] of [
    ['workflow_dispatch', 'skipped'],
    ['push', 'failure'],
    ['pull_request', 'failure'],
    ['pull_request', 'skipped'],
  ]) {
    const out = map({ event, asked });
    for (const job of ALL_JOBS) assert.equal(out[job], 'true', `${event}/${asked}: ${job}`);
    assert.equal(out.contracts_tests, '', `${event}/${asked}: the whole contract suite runs`);
    assert.equal(out.corpus_tests, '', `${event}/${asked}: the whole corpus tier runs`);
  }
});

const PUSH_BASE = 'b'.repeat(40);

test('a push whose answer carries planDataOnly: true maps as a pull request does', () => {
  const out = map({
    event: 'push',
    pushBase: PUSH_BASE,
    changed: 'docs/plans/x.md\n.plot/briefs/b.md\n',
    selection: answer({ suites: ['.', 'corpus'], checks: [always], corpus: true, planDataOnly: true }),
  });
  assert.equal(out.corpus, 'true');
  for (const job of ['contracts', 'board', 'domain', 'e2e', 'macos']) assert.equal(out[job], 'false', job);
});

test('a push whose answer carries planDataOnly: false or no field selects every job', () => {
  for (const over of [{ planDataOnly: false }, {}]) {
    const { out, summary } = mapRun({
      event: 'push',
      pushBase: PUSH_BASE,
      changed: 'docs/plans/x.md\n',
      selection: answer({ suites: ['.', 'corpus'], checks: [always], corpus: true, ...over }),
    });
    for (const job of ALL_JOBS) assert.equal(out[job], 'true', `${JSON.stringify(over)}: ${job}`);
    assert.equal(out.corpus_tests, '');
    assert.match(summary, /more than plan data/);
  }
});

test('a push with an every= base answer selects every job and names the reason in the summary', () => {
  for (const reason of ['api-failed', 'no-green-run', 'not-on-line']) {
    const { out, summary } = mapRun({
      event: 'push',
      asked: 'skipped',
      pushEvery: reason,
      selection: answer({ corpus: true, planDataOnly: true }),
    });
    for (const job of ALL_JOBS) assert.equal(out[job], 'true', `${reason}: ${job}`);
    assert.match(summary, new RegExp(`Every job runs: .*${reason}`));
  }
  const { out } = mapRun({ event: 'push', asked: 'skipped' });
  for (const job of ALL_JOBS) assert.equal(out[job], 'true', `no base answer: ${job}`);
});

test('a push of .plot/hold with planDataOnly: true selects every job', () => {
  const out = map({
    event: 'push',
    pushBase: PUSH_BASE,
    changed: '.plot/hold\n',
    selection: answer({ checks: [always], untested: ['.plot/hold'], planDataOnly: true }),
  });
  for (const job of ALL_JOBS) assert.equal(out[job], 'true', job);
});

test('on push, select runs its install, build, base and ask steps', () => {
  for (const marker of [/name: Install/, /id: build/]) {
    assert.match(stepText('select', marker), /^ {8}if: \$\{\{ \(?github\.event_name == 'pull_request' \|\| github\.event_name == 'push'/m, `${marker}`);
  }
  assert.match(stepText('select', /id: base/), /^ {8}if: \$\{\{ github\.event_name == 'push' && steps\.build\.outcome == 'success' \}\}$/m);
  assert.match(
    stepText('select', /id: ask/),
    /^ {8}if: \$\{\{ \(github\.event_name == 'pull_request' \|\| \(github\.event_name == 'push' && steps\.base\.outputs\.base != ''\)\) && steps\.build\.outcome == 'success' \}\}$/m,
  );
});

test('the push diff reads its base from plot-local-checks.mjs --push-base', () => {
  const base = stepScript('select', /id: base/);
  assert.match(base, /plot-local-checks\.mjs --push-base "\$green" "\$RUNNER_TEMP\/first-parent\.txt"/);
  assert.match(base, /git rev-list --first-parent -n 50 HEAD/);
  assert.match(base, /actions\/workflows\/ci\.yml\/runs\?branch=main&event=push&status=success&per_page=1/);
  assert.match(stepText('select', /id: ask/), /PUSH_BASE: \$\{\{ steps\.base\.outputs\.base \}\}/);
  assert.match(stepScript('select', /id: ask/), /git diff --name-only --no-renames "\$PUSH_BASE" HEAD/);
  assert.match(jobBlock('select'), /^ {6}push_base: \$\{\{ steps\.base\.outputs\.base \}\}$/m);
});

test('a failed green-run call leaves no answer file, and the rule reads that as api-failed', () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho partial\nexit 1\n', { mode: 0o755 });
    // The stand-in rule answers by whether the answer file exists.
    fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\nif [ -e "$3" ]; then echo base=x; else echo every=api-failed; fi\n', { mode: 0o755 });
    const env = { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_OUTPUT: path.join(dir, 'out'), GITHUB_REPOSITORY: 'o/r' };
    const res = spawnSync('bash', ['-c', stepScript('select', /id: base/)], { cwd: ROOT, env, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'every=api-failed\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the push checkout carries fetch-depth: 51', () => {
  assert.match(
    stepText('select', /actions\/checkout@/),
    /^ {10}fetch-depth: \$\{\{ github\.event_name == 'push' && 51 \|\| 2 \}\}$/m,
  );
});

test('gates measures both push-mode steps from push_base where it is set', () => {
  for (const [marker, tool] of [
    [/name: The shell does not grow$/m, 'check-shell-lines.sh'],
    [/name: The shell that decides does not grow$/m, 'check-decision-count.sh'],
  ] as const) {
    const script = stepScript('gates', marker);
    assert.ok(script.includes(`./scripts/${tool} push "\${{ needs.select.outputs.push_base || github.event.before }}"`), tool);
  }
});

test('an answer that is not JSON selects every job', () => {
  const out = map({ changed: 'x.sh\n', selection: 'not json\n' });
  for (const job of ALL_JOBS) assert.equal(out[job], 'true', job);
});

test('a plan-only change selects the corpus tier and no other job', () => {
  const out = map({
    changed: 'docs/plans/x.md\n',
    selection: answer({ suites: ['.', 'corpus'], checks: [always], corpus: true }),
  });
  assert.equal(out.corpus, 'true');
  assert.equal(out.corpus_tests, '');
  for (const job of ['contracts', 'board', 'domain', 'e2e', 'macos']) assert.equal(out[job], 'false', job);
});

test('a plan-only change with estate readers runs them in contracts and starts no e2e run', () => {
  const estateTests = ['test/reconcile/parser.test.ts', 'test/reconcile/scan.test.ts'];
  const out = map({
    changed: 'docs/plans/x.md\n',
    selection: answer({ suites: ['.', 'corpus'], checks: [always], corpus: true, estateTests }),
  });
  assert.equal(out.corpus, 'true');
  assert.equal(out.contracts, 'true');
  assert.equal(out.contracts_tests, estateTests.join(' '));
  for (const job of ['board', 'domain', 'e2e', 'macos']) assert.equal(out[job], 'false', job);
});

test('an estate reader a check already selects is listed once in contracts_tests', () => {
  const tests = ['test/reconcile/parser.test.ts'];
  const out = map({
    changed: 'docs/plans/x.md\nskills/plot/scripts/plot-plan-meta.sh\n',
    selection: answer({
      checks: [{ suite: 'test/reconcile', command: 'node --test …', tests, always: false }, always],
      corpus: true,
      estateTests: ['test/reconcile/parser.test.ts', 'test/reconcile/scan.test.ts'],
    }),
  });
  assert.equal(out.contracts_tests, 'test/reconcile/parser.test.ts test/reconcile/scan.test.ts');
  assert.equal(out.e2e, 'true', 'the selected check still starts e2e');
});

test('a changeset or a document outside skills/ selects no job', () => {
  const out = map({
    changed: '.changeset/x.md\ndocs/notes.md\n',
    selection: answer({ checks: [always], untested: ['.changeset/x.md', 'docs/notes.md'] }),
  });
  for (const job of JOBS) assert.equal(out[job], 'false', job);
  assert.equal(out.checks, 'true', 'checks runs for every change that is not plan-only');
});

test('a planOnly answer selects no job, not checks, with empty test lists', () => {
  const out = map({
    changed: 'docs/plans/x.md\n.plot/panels/y.md\n',
    selection: answer({
      suites: ['.', 'corpus'],
      checks: [always],
      corpus: true,
      corpusTests: ['packages/domain/corpus/plan-walk-estate.corpus.test.ts'],
      estateTests: ['test/reconcile/parser.test.ts'],
      untested: ['pnpm-lock.yaml'],
      planOnly: true,
    }),
  });
  for (const job of ALL_JOBS) assert.equal(out[job], 'false', job);
  assert.equal(out.corpus_tests, '');
  assert.equal(out.contracts_tests, '');
});

const EIGHT_READERS = [
  'branch-claims',
  'plan-shape-blind',
  'plan-store',
  'plan-walk-estate',
  'sprint-item',
  'sprint-score',
  'slice-chain',
  'slice-pr-annotation',
].map((name) => `corpus/${name}.corpus.test.ts`);

test('a planOnly answer with readers runs the contract and corpus readers and nothing else', () => {
  const out = map({
    changed: 'docs/plans/x.md\n',
    selection: answer({
      suites: ['.', 'corpus'],
      checks: [always],
      corpus: true,
      estateTests: ['test/reconcile/parser.test.ts'],
      planOnly: true,
      planOnlyReaders: {
        contracts: ['test/reconcile/parser.test.ts'],
        corpus: EIGHT_READERS.map((file) => `packages/domain/${file}`),
      },
    }),
  });
  assert.equal(out.contracts, 'true');
  assert.equal(out.contracts_tests, 'test/reconcile/parser.test.ts');
  assert.equal(out.corpus, 'true');
  assert.equal(out.corpus_tests, EIGHT_READERS.join(' '));
  for (const job of ['board', 'delivery', 'domain', 'e2e', 'macos', 'checks']) {
    assert.equal(out[job], 'false', job);
  }
});

test('a planOnly answer with empty readers selects no job', () => {
  const out = map({
    changed: 'docs/stories/s/DESIGN.md\n',
    selection: answer({ checks: [always], planOnly: true, planOnlyReaders: { contracts: [], corpus: [] } }),
  });
  for (const job of ALL_JOBS) assert.equal(out[job], 'false', job);
  assert.equal(out.corpus_tests, '');
  assert.equal(out.contracts_tests, '');
});

test('a planDataOnly answer with planOnly false maps as it does with no planOnly field', () => {
  const selection = { suites: ['.', 'corpus'], checks: [always], corpus: true, estateTests: ['test/reconcile/parser.test.ts'], planDataOnly: true };
  const changed = 'docs/plans/x.md\n.plot/briefs/b.md\n';
  const before = map({ changed, selection: answer(selection) });
  const after = map({ changed, selection: answer({ ...selection, planOnly: false }) });
  assert.deepEqual(after, before);
  assert.equal(after.corpus, 'true');
  assert.equal(after.contracts, 'true');
  assert.equal(after.contracts_tests, 'test/reconcile/parser.test.ts');
  assert.equal(after.checks, 'true');
});

test('a push drops planOnly and maps as today', () => {
  const out = map({
    event: 'push',
    pushBase: PUSH_BASE,
    changed: 'docs/plans/x.md\n',
    selection: answer({ suites: ['.', 'corpus'], checks: [always], corpus: true, planDataOnly: true, planOnly: true }),
  });
  assert.equal(out.corpus, 'true');
  assert.equal(out.checks, 'true');
});

test('an untested path that is not markdown outside skills/ selects every job', () => {
  for (const untested of ['pnpm-lock.yaml', 'skills/plot/templates/plan.md']) {
    const out = map({ changed: `${untested}\n`, selection: answer({ checks: [always], untested: [untested] }) });
    for (const job of ALL_JOBS) assert.equal(out[job], 'true', `${untested}: ${job}`);
    assert.equal(out.contracts_tests, '', untested);
  }
});

test('a script named by contract tests selects those files, macOS for a .sh, and e2e', () => {
  const tests = ['test/reconcile/host.test.ts', 'test/reconcile/reap.test.mjs'];
  const out = map({
    changed: 'skills/plot/scripts/plot-host.sh\n',
    selection: answer({
      checks: [{ suite: 'test/reconcile', command: 'node --test …', tests, always: false }, always],
      corpusTests: ['packages/domain/corpus/refs.corpus.test.ts'],
    }),
  });
  assert.equal(out.contracts, 'true');
  assert.equal(out.contracts_tests, tests.join(' '));
  assert.equal(out.corpus, 'true');
  assert.equal(out.corpus_tests, 'corpus/refs.corpus.test.ts');
  assert.equal(out.macos, 'true');
  assert.equal(out.e2e, 'true');
  for (const job of ['board', 'domain']) assert.equal(out[job], 'false', job);
});

test('a domain check selects the board, which imports the domain', () => {
  const out = map({
    changed: 'packages/domain/src/rules/queue.ts\n',
    selection: answer({
      checks: [{ suite: 'packages/domain', command: 'vitest related …', tests: [], always: false }, always],
    }),
  });
  for (const job of ['domain', 'board', 'e2e']) assert.equal(out[job], 'true', job);
  for (const job of ['contracts', 'macos', 'corpus']) assert.equal(out[job], 'false', job);
});

test('a selected gate test selects macOS without a changed .sh', () => {
  const out = map({
    changed: 'test/reconcile/state-gate.test.ts\n',
    selection: answer({
      checks: [
        { suite: 'test/reconcile', command: 'node --test …', tests: ['test/reconcile/state-gate.test.ts'], always: false },
      ],
    }),
  });
  assert.equal(out.macos, 'true');
});

test('a shipped script, a build file or the workflow selects the Node 22.18 job, and nothing else does', () => {
  for (const file of [
    'skills/plot/scripts/plot-host.sh',
    'skills/plot/scripts/plot-new-script.ts',
    'packages/board/build.ts',
    '.github/workflows/ci.yml',
    'test/reconcile/node-floor-smoke.ts',
  ]) {
    const out = map({ changed: `${file}\n`, selection: answer({ checks: [always] }) });
    assert.equal(out.node22, 'true', file);
  }
  for (const [suite, file] of [
    ['packages/board', 'packages/board/src/server/fleet.ts'],
    ['packages/domain', 'packages/domain/src/rules/queue.ts'],
  ]) {
    const out = map({
      changed: `${file}\n`,
      selection: answer({ checks: [{ suite, command: 'vitest related …', tests: [], always: false }, always] }),
    });
    assert.equal(out.node22, 'false', file);
  }
});

test('validate fails a node-floor job that failed or skipped while selected', () => {
  assert.equal(aggregate({ ...green, NODE_FLOOR: 'failure' }), 1, 'failed');
  assert.equal(aggregate({ ...green, NODE_FLOOR: 'skipped' }), 1, 'skipped while selected');
  assert.equal(aggregate({ ...green, NODE_FLOOR: 'skipped', NODE_FLOOR_SELECTED: 'false' }), 0, 'not selected');
});

// ── the gated jobs ──────────────────────────────────────────────────────────

for (const [job, output] of [
  ['corpus', 'corpus'],
  ['macos-shell-contract', 'macos'],
  ['helper-contracts-1', 'contracts'],
  ['helper-contracts-2', 'contracts'],
]) {
  test(`${job} needs select and gates and runs unless select named it false`, () => {
    const head = jobBlock(job).split('\n    steps:')[0];
    assert.ok(head.includes('\n    needs: [select, gates]\n'), `${job} must say needs: [select, gates]`);
    assert.ok(
      head.includes(`    if: \${{ !cancelled() && needs.gates.result == 'success' && needs.select.outputs.${output} != 'false' }}`),
      `${job} must run when gates ended success, unless needs.select.outputs.${output} is 'false'`,
    );
  });
}

test('board-integration needs select and gates and runs unless select named it false', () => {
  const head = jobBlock('board-integration').split('\n    steps:')[0];
  assert.ok(head.includes('\n    needs: [select, gates]\n'), 'board-integration must say needs: [select, gates]');
  assert.ok(
    head.includes("    if: ${{ !cancelled() && needs.gates.result == 'success' && needs.select.outputs.board != 'false' }}"),
    'board-integration must run when gates ended success, unless needs.select.outputs.board is false',
  );
});

test('a Delivery-tab path selects delivery, and another board path does not', () => {
  for (const file of [
    'packages/board/src/app/components/AgentList.tsx',
    'packages/board/test/catalogue/states.ts',
    'docs/internal/superpowers/specs/2026-11-16-delivery-tab-mockups/fleet-section-v3.html',
  ]) {
    const out = map({ changed: `${file}\n`, selection: answer({ suites: ['.'], checks: [always] }) });
    assert.equal(out.delivery, 'true', file);
  }
  const out = map({ changed: 'packages/board/src/server/board.ts\n', selection: answer({ suites: ['.'], checks: [always] }) });
  assert.equal(out.delivery, 'false');
});

test('checks starts beside the split jobs, after gates, and runs unless cancelled or select named it false', () => {
  const head = jobBlock('checks').split('\n    steps:')[0];
  assert.match(head, /^ {4}needs: \[select, gates\]$/m);
  assert.match(head, /^ {4}if: \$\{\{ !cancelled\(\) && needs\.gates\.result == 'success' && needs\.select\.outputs\.checks != 'false' \}\}$/m);
  assert.match(jobBlock('select'), /^ {6}checks: \$\{\{ steps\.map\.outputs\.checks \}\}$/m);
});

test('gates needs select and runs unless cancelled', () => {
  const head = jobBlock('gates').split('\n    steps:')[0];
  assert.match(head, /^ {4}needs: select$/m);
  assert.match(head, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
});

// ── validate: the one required check ────────────────────────────────────────

test('validate needs select, gates, checks, both helper contract halves, board-integration and node-floor, and runs unless cancelled', () => {
  const head = jobBlock('validate').split('\n    steps:')[0];
  assert.match(head, /^ {4}needs: \[select, gates, checks, helper-contracts-1, helper-contracts-2, board-integration, node-floor\]$/m);
  assert.doesNotMatch(head, /helper-contracts[,\]]/, 'no needs: entry may name the unsplit helper-contracts job');
  assert.match(head, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
});

/** Runs validate's last step with the given results and selections. */
const aggregate = (env: NodeJS.ProcessEnv|undefined) =>
  spawnSync('bash', ['-c', stepScript('validate', /name: Require the selected jobs/)], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  }).status;

const green = {
  GATES: 'success',
  CHECKS: 'success',
  CHECKS_SELECTED: 'true',
  HELPER_CONTRACTS_1: 'success',
  HELPER_CONTRACTS_2: 'success',
  HELPER_CONTRACTS_SELECTED: 'true',
  BOARD_INTEGRATION: 'success',
  BOARD_INTEGRATION_SELECTED: 'true',
  NODE_FLOOR: 'success',
  NODE_FLOOR_SELECTED: 'true',
};

test('validate passes when every job ended success', () => {
  assert.equal(aggregate(green), 0);
});

test('validate passes a skipped job only when the selection named it false', () => {
  const skipped = {
    ...green,
    HELPER_CONTRACTS_1: 'skipped',
    HELPER_CONTRACTS_2: 'skipped',
    HELPER_CONTRACTS_SELECTED: 'false',
    BOARD_INTEGRATION: 'skipped',
    BOARD_INTEGRATION_SELECTED: 'false',
  };
  assert.equal(aggregate(skipped), 0);
  assert.equal(aggregate({ ...skipped, HELPER_CONTRACTS_SELECTED: 'true' }), 1, 'a selected job that skipped');
  assert.equal(aggregate({ ...skipped, BOARD_INTEGRATION_SELECTED: '' }), 1, 'a skip with no selection');
});

test('validate fails on a failed, cancelled or skipped gates job, selected or not', () => {
  for (const result of ['failure', 'cancelled', 'skipped']) {
    assert.equal(aggregate({ ...green, GATES: result }), 1, `gates ${result}`);
  }
});

test('validate fails on a tier-2 job that gates skipped while select named it', () => {
  const skipped = { ...green, GATES: 'failure', CHECKS: 'skipped', HELPER_CONTRACTS_1: 'skipped', HELPER_CONTRACTS_2: 'skipped', BOARD_INTEGRATION: 'skipped' };
  assert.equal(aggregate(skipped), 1);
  assert.equal(aggregate({ ...green, HELPER_CONTRACTS_1: 'skipped', HELPER_CONTRACTS_SELECTED: 'true' }), 1);
  assert.equal(aggregate({ ...green, HELPER_CONTRACTS_2: 'skipped', HELPER_CONTRACTS_SELECTED: 'true' }), 1);
});

test('validate fails on a failed, cancelled or skipped checks job and on a failed split job', () => {
  for (const result of ['failure', 'cancelled', 'skipped']) {
    assert.equal(aggregate({ ...green, CHECKS: result }), 1, `checks ${result}`);
    assert.equal(aggregate({ ...green, HELPER_CONTRACTS_1: result }), 1, `helper-contracts-1 ${result}`);
    assert.equal(aggregate({ ...green, HELPER_CONTRACTS_2: result }), 1, `helper-contracts-2 ${result}`);
    assert.equal(aggregate({ ...green, BOARD_INTEGRATION: result }), 1, `board-integration ${result}`);
  }
});

test("validate's last step reads each job's result and carries its own if: !cancelled()", () => {
  const block = jobBlock('validate');
  const last = block.slice(block.lastIndexOf('\n      - '));
  for (const job of ['gates', 'checks', 'helper-contracts-1', 'helper-contracts-2', 'board-integration']) {
    assert.ok(last.includes(`\${{ needs.${job}.result }}`), `the last step must read needs.${job}.result`);
  }
  assert.ok(last.includes('${{ needs.select.outputs.contracts }}'));
  assert.ok(last.includes('${{ needs.select.outputs.board }}'));
  assert.match(last, /^\s*if: \$\{\{ !cancelled\(\) \}\}/m);
});
