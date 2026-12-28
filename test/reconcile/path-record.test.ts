// evals/path/record.ts and evals/path/release-check.ts, against a stubbed eval
// command and a sandbox history. No test calls a model or a host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stubHost } from '../e2e/helpers.ts';
import { caseSkills } from '../../evals/path/lib/results.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RECORD = path.join(ROOT, 'evals', 'path', 'record.ts');
const CHECK = path.join(ROOT, 'evals', 'path', 'release-check.ts');
const RESULTS = path.join(ROOT, 'evals', 'path-results.md');

const ROW_SET_AT = '2026-12-20T10:00:00Z';

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });

/** The case directories `sandbox()` writes under `evals/path`, one per path skill. */
const SANDBOX_CASES = ['init', 'idea', 'approve', 'implement', 'board'];

/** A `case.yaml` in the shipped layout whose `execution.prompt` is `prompt`, quoted where `quoted`, and whose system prompt names another command. */
const caseYaml = (name: string, prompt: string, quoted: boolean) =>
  `schema_version: "1.0"\nname: ${name}\nexecution:\n  max_turns: 60\n  append_system_prompt: >-\n    Begin every question with the command, for example \`[/plot-deliver] Which ...?\`.\n  prompt: ${quoted ? `"${prompt}"` : prompt}\ngraders:\n  - name: x\n`;

/** Writes `<dir>/evals/path/<name>/case.yaml` with `prompt` as its execution prompt. */
const writeCase = (dir: string, name: string, prompt: string, quoted = false) => {
  fs.mkdirSync(path.join(dir, 'evals', 'path', name), { recursive: true });
  fs.writeFileSync(path.join(dir, 'evals', 'path', name, 'case.yaml'), caseYaml(name, prompt, quoted));
};

/** A git repository with one commit that holds one case per path skill under `evals/path`, removed by the returned `done`. */
const sandbox = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-path-record-'));
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(dir, 'README.md'), 'sandbox\n');
  for (const name of SANDBOX_CASES) writeCase(dir, name, `/plot-${name}`, name === 'idea' || name === 'board');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'init'], { GIT_AUTHOR_DATE: '2026-12-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-01T00:00:00Z' });
  return { dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
};

/** Commits `file` with `text` at the ISO date `at`. */
const commitAt = (dir: string, file: string, text: string, at: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, ['add', file]);
  git(dir, ['commit', '-q', '-m', `change ${file}`], { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at });
};

/**
 * An eval command that logs its arguments and writes a fixed `--json` result.
 * `plan` maps `<case glob> <runs>` to each case's run verdicts, and `extra`
 * maps the same key to fields merged into that result.
 */
const stubEval = (dir: string, plan: Record<string, Record<string, boolean[]>>, extra: Record<string, Record<string, unknown>> = {}) => {
  const script = path.join(dir, 'stub-eval.ts');
  const log = path.join(dir, 'stub-eval.log');
  fs.writeFileSync(script, `import fs from 'node:fs';
const argv = process.argv.slice(2);
const flag = (n: string) => argv[argv.indexOf(n) + 1] ?? '';
fs.appendFileSync(${JSON.stringify(log)}, argv.join(' ') + '\\n');
const plan: Record<string, Record<string, boolean[]>> = ${JSON.stringify(plan)};
const key = flag('--case') + ' ' + flag('--runs');
const cases = plan[key] ?? {};
const extra: Record<string, Record<string, unknown>> = ${JSON.stringify(extra)};
const result = {
  ...extra[key],
  costUsd: 1.25,
  durationSeconds: 42,
  cases: Object.entries(cases).map(([name, runs]) => ({ name, arms: { with: runs.map((passed) => ({ passed, costUsd: 0.1 })) } })),
};
fs.writeFileSync(flag('--json'), JSON.stringify(result));
`);
  return { script, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
};

/** One row set at `at` naming `rows`, with the `- ` lines in `meta`. */
const rowSetAt = (at: string, rows: [string, string][], meta: string[] = []) =>
  `## ${at}\n\n${meta.map((m) => `${m}\n`).join('')}${meta.length > 0 ? '\n' : ''}| Case | Pass rate | Runs | Fall |\n|---|---|---|---|\n${rows.map(([n, r]) => `| \`${n}\` | ${r} | ${r.split('/')[1]} | |`).join('\n')}\n`;

/** A results file with one row set at ROW_SET_AT naming `rows`, with the `- ` lines in `meta`. */
const resultsWith = (rows: [string, string][], meta: string[] = []) => `# Path eval pass rates\n\n${rowSetAt(ROW_SET_AT, rows, meta)}`;

/** The cost ceiling record.ts passes at three runs for the case directories under `dir`. */
const ceilingFor = (dir: string) => 1 * 3 * fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'case.yaml'))).length;

/** The cases `stub` ran, one `<case glob> <runs>` per call. */
const runsOf = (stub: { calls: () => string[] }) => stub.calls().map((c) => `${/--case (\S+)/.exec(c)?.[1]} ${/--runs (\d+)/.exec(c)?.[1]}`);

const record = (dir: string, evalScript: string, results: string, stub?: { dir: string }) =>
  spawnSync(process.execPath, [RECORD, '--eval', evalScript, '--results', results, '--repo', dir], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stub ? `${stub.dir}:` : ''}${process.env.PATH ?? ''}`,
      PLOT_HOST: 'github',
      PLOT_PATH_EVAL_REAL_HOST_REPO: '',
      PLOT_TRACKER: '',
    },
  });

/** The row set the run appended: the text after the last `## ` heading. */
const lastRowSet = (text: string) => text.slice(text.lastIndexOf('\n## '));

test('path record: writes one row per case with its rate and run count, and the cost and wall time', () => {
  const box = sandbox();
  try {
    const stub = stubEval(box.dir, { '* 3': { init: [true, true, true], idea: [true, false, true] } });
    const results = path.join(box.dir, 'path-results.md');
    const res = record(box.dir, stub.script, results);
    assert.equal(res.status, 0, res.stderr);
    const text = fs.readFileSync(results, 'utf8');
    assert.match(text, /^\| `init` \| 3\/3 \| 3 \| \|$/m);
    assert.match(text, /^\| `idea` \| 2\/3 \| 3 \| \|$/m);
    assert.match(text, /^- Cost: \$1\.25$/m);
    assert.match(text, /^- Wall time: 42 s$/m);
    assert.match(text, /^- Real-host case: none, because PLOT_PATH_EVAL_REAL_HOST_REPO is unset\.$/m);
    assert.deepEqual(stub.calls().map((c) => c.replace(/--json \S+/, '--json <path>')), [`--runs 3 --case * --max-cost-usd ${ceilingFor(path.join(ROOT, 'evals', 'path'))} --json <path>`]);
  } finally {
    box.done();
  }
});

test('path record: a fresh results file starts with the committed header, which quotes the script\'s fall rule', () => {
  const box = sandbox();
  try {
    const stub = stubEval(box.dir, { '* 3': { init: [true, true, true] } });
    const results = path.join(box.dir, 'path-results.md');
    assert.equal(record(box.dir, stub.script, results).status, 0);
    const fresh = fs.readFileSync(results, 'utf8');
    const committed = fs.readFileSync(RESULTS, 'utf8');
    const header = (t: string) => t.slice(0, t.indexOf('\n## '));
    assert.equal(header(committed), header(fresh));
    const help = spawnSync(process.execPath, [RECORD, '--help'], { encoding: 'utf8' }).stdout;
    const rule = /^fall rule: (.+)$/m.exec(help)?.[1] ?? '';
    assert.ok(rule.length > 0 && committed.includes(`**Fall rule:** ${rule}`), 'the header quotes the rule the script prints');
  } finally {
    box.done();
  }
});

test('path record: a case whose rate fell runs five more times, a case whose rate held runs three, and a confirmed fall opens one issue', () => {
  const box = sandbox();
  const host = stubHost('process.stdout.write("https://github.com/o/r/issues/9\\n")');
  try {
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'changed\n', '2026-12-22T00:00:00Z');
    const stub = stubEval(box.dir, {
      '* 3': { init: [true, true, true], idea: [true, false, false] },
      'idea 5': { idea: [true, false, false, false, true] },
    });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['init', '3/3'], ['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    const runs = stub.calls().map((c) => `${/--case (\S+)/.exec(c)?.[1]} ${/--runs (\d+)/.exec(c)?.[1]}`);
    assert.deepEqual(runs, ['* 3', 'idea 5'], 'idea reruns at five runs and init does not rerun');
    assert.match(stub.calls()[1] ?? '', /--max-cost-usd 5 /);
    const set = lastRowSet(fs.readFileSync(results, 'utf8'));
    assert.match(set, /^\| `init` \| 3\/3 \| 3 \| \|$/m);
    assert.match(set, /^\| `idea` \| 2\/5 \| 5 \| fell from 3\/3 to 1\/3; rerun 2\/5, confirmed \|$/m);
    assert.match(res.stdout, /^fell: idea from 3\/3 .* confirmed$/m);
    // The stub logs one call per line, and the issue body spans several.
    const log = host.calls().join('\n');
    assert.equal(log.match(/^gh issue create /gm)?.length, 1, log);
    assert.match(log, /^gh issue create --title Path eval: idea fell from 3\/3 to 2\/5 --body /m);
    assert.match(log, /--label ai-generated$/m);
    assert.match(log, /change skills\/plot-idea\/SKILL\.md/, 'the body names the path-skill commit since the previous row');
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a fall the rerun does not confirm opens no issue, is named, and exits 0', () => {
  const box = sandbox();
  const host = stubHost();
  try {
    const stub = stubEval(box.dir, {
      '* 3': { approve: [false, false, true] },
      'approve 5': { approve: [true, true, true, true, false] },
    });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['approve', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(stub.calls().map((c) => /--runs (\d+)/.exec(c)?.[1]), ['3', '5']);
    assert.match(res.stdout, /^fell: approve from 3\/3 .* not confirmed, no issue opened$/m);
    assert.deepEqual(host.calls().filter((c) => c.includes('issue')), []);
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `approve` \| 4\/5 \| 5 \| fell from 3\/3 to 1\/3; rerun 4\/5, not confirmed \|$/m);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a drop of one run is no fall and runs no rerun', () => {
  const box = sandbox();
  try {
    const stub = stubEval(box.dir, { '* 3': { board: [true, true, false] } });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['board', '3/3']]));
    assert.equal(record(box.dir, stub.script, results).status, 0);
    assert.equal(stub.calls().length, 1);
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `board` \| 2\/3 \| 3 \| \|$/m);
  } finally {
    box.done();
  }
});

const check = (dir: string, results: string) =>
  spawnSync(process.execPath, [CHECK, '--results', results, '--repo', dir], { cwd: dir, encoding: 'utf8' });

/** The path skills a release check output names, in order. */
const namedSkills = (stdout: string) => stdout.split('\n').filter((l) => /^plot-[a-z]+: /.test(l)).map((l) => l.split(':')[0]);

/** Rows that measure every sandbox case. */
const ALL_CASES: [string, string][] = SANDBOX_CASES.map((name) => [name, '3/3']);

/** The fallback lines a release check output holds. */
const fallbackLines = (stdout: string) => stdout.split('\n').filter((l) => l.startsWith('plot-path-release-check: '));

test('path release check: a row set with no commit compares commit dates, says so, and names a path skill changed after it, and no other', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-approve/SKILL.md', 'old\n', '2026-12-19T00:00:00Z');
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'new\n', '2026-12-21T00:00:00Z');
    commitAt(box.dir, 'skills/plot-deliver/SKILL.md', 'not a path skill\n', '2026-12-21T00:00:00Z');
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith(ALL_CASES));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the baseline row set ${ROW_SET_AT} names no commit; compared commit dates`]);
  } finally {
    box.done();
  }
});

test('path release check: prints nothing where no path skill changed after the commit the last row set names', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-init/SKILL.md', 'old\n', '2026-12-19T00:00:00Z');
    const measured = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-release/SKILL.md', 'not a path skill\n', '2026-12-21T00:00:00Z');
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['init', '3/3']], [`- Commit: ${measured}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, '');
  } finally {
    box.done();
  }
});

test('path release check: RELEASING.md names the command the check\'s usage line prints', () => {
  const usage = spawnSync(process.execPath, [CHECK, '--help'], { encoding: 'utf8' }).stdout;
  const command = /^usage: (node \S+)/.exec(usage)?.[1] ?? '';
  assert.ok(command.length > 0, usage);
  assert.ok(fs.readFileSync(path.join(ROOT, 'RELEASING.md'), 'utf8').includes(command), `RELEASING.md names ${command}`);
});

/** Merges `branch` into the checked-out branch with a merge commit at the ISO date `at`. */
const mergeAt = (dir: string, branch: string, at: string) =>
  git(dir, ['merge', '-q', '--no-ff', '-m', `merge ${branch}`, branch], { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at });

/** A sandbox whose side branch commits `skills/plot-idea/SKILL.md` before ROW_SET_AT and merges after it, with `measured` the main tip before the merge. */
const mergedAfterRowSet = () => {
  const box = sandbox();
  git(box.dir, ['checkout', '-q', '-b', 'side']);
  commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'side\n', '2026-12-19T00:00:00Z');
  git(box.dir, ['checkout', '-q', 'main']);
  commitAt(box.dir, 'notes.md', 'main\n', '2026-12-19T12:00:00Z');
  const measured = git(box.dir, ['rev-parse', 'HEAD']).trim();
  mergeAt(box.dir, 'side', '2026-12-21T00:00:00Z');
  return { ...box, measured };
};

test('path release check: names a skill commit dated before the last row set and merged after the commit it names', () => {
  const box = mergedAfterRowSet();
  try {
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']], [`- Commit: ${box.measured}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
    assert.deepEqual(fallbackLines(res.stdout), []);
  } finally {
    box.done();
  }
});

test('path release check: a commit the clone does not hold falls back to dates and names the commit and the reason', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'new\n', '2026-12-21T00:00:00Z');
    const missing = 'deadbeef'.repeat(5);
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']], [`- Commit: ${missing}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the baseline row set ${ROW_SET_AT} names commit ${missing}, which is not in this clone; compared commit dates`]);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
  } finally {
    box.done();
  }
});

test('path release check: a commit on a squashed side branch that HEAD does not reach falls back to dates and names no skill the dates do not', () => {
  const box = sandbox();
  try {
    git(box.dir, ['checkout', '-q', '-b', 'side']);
    commitAt(box.dir, 'notes.md', 'side\n', '2026-12-15T00:00:00Z');
    const measured = git(box.dir, ['rev-parse', 'HEAD']).trim();
    git(box.dir, ['checkout', '-q', 'main']);
    for (const skill of ['plot-init', 'plot-idea', 'plot-approve', 'plot-implement', 'plot-board']) commitAt(box.dir, `skills/${skill}/SKILL.md`, 'old\n', '2026-12-10T00:00:00Z');
    commitAt(box.dir, 'notes.md', 'side\n', '2026-12-21T00:00:00Z');
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith(ALL_CASES, [`- Commit: ${measured}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the baseline row set ${ROW_SET_AT} names commit ${measured}, which is not reached from HEAD; compared commit dates`]);
    assert.deepEqual(namedSkills(res.stdout), []);
  } finally {
    box.done();
  }
});

test('path release check: a row set naming a first-run and a rerun commit reads the range from the first', () => {
  const box = sandbox();
  try {
    const firstRun = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-approve/SKILL.md', 'between\n', '2026-12-19T00:00:00Z');
    commitAt(box.dir, 'notes.md', 'rerun\n', '2026-12-19T06:00:00Z');
    const rerun = git(box.dir, ['rev-parse', 'HEAD']).trim();
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['approve', '3/3']], [`- Commit: ${firstRun}; rerun ${rerun}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-approve']);
  } finally {
    box.done();
  }
});

test('path record: names the commits each run measured, and the issue lists a skill commit merged after the previous row\'s commit whatever its date', () => {
  const box = mergedAfterRowSet();
  const host = stubHost('process.stdout.write("https://github.com/o/r/issues/9\\n")');
  try {
    const stub = stubEval(
      box.dir,
      { '* 3': { idea: [true, false, false] }, 'idea 5': { idea: [true, false, false, false, false] } },
      { '* 3': { commit: 'a'.repeat(40) }, 'idea 5': { commit: 'b'.repeat(40) } },
    );
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']], [`- Commit: ${box.measured}`]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    const set = lastRowSet(fs.readFileSync(results, 'utf8'));
    assert.match(set, new RegExp(`^- Wall time: 84 s\\n- Commit: ${'a'.repeat(40)}; rerun ${'b'.repeat(40)}$`, 'm'));
    const log = host.calls().join('\n');
    assert.match(log, new RegExp(`Path-skill commits in ${box.measured}\\.\\.HEAD:`));
    assert.match(log, /change skills\/plot-idea\/SKILL\.md/, 'the body names the skill commit the merge brought in');
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a case with no runs is written not measured, and the next run reads the row before it as its baseline', () => {
  const box = sandbox();
  try {
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const cut = stubEval(box.dir, { '* 3': { idea: [] } });
    assert.equal(record(box.dir, cut.script, results).status, 0);
    assert.deepEqual(runsOf(cut), ['* 3'], 'a case with no runs runs no rerun');
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `idea` \| — \| 0 \| not measured \|$/m);
    fs.rmSync(path.join(box.dir, 'stub-eval.log'));
    const next = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': { idea: [true, true, true, true, true] } });
    assert.equal(record(box.dir, next.script, results).status, 0);
    assert.deepEqual(runsOf(next), ['* 3', 'idea 5'], 'the fall is read against 3/3, the row before the unmeasured one');
  } finally {
    box.done();
  }
});

test('path record: a rerun with no runs keeps the three-run rate and writes rerun not measured', () => {
  const box = sandbox();
  const host = stubHost();
  try {
    const stub = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': {} });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `idea` \| 1\/3 \| 3 \| fell from 3\/3 to 1\/3; rerun not measured \|$/m);
    assert.deepEqual(host.calls().filter((c) => c.includes('issue')), []);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a run-wide failure writes a Run: failed line, and the next run does not take that row set as its baseline', () => {
  const box = sandbox();
  try {
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '1/3']]));
    const failedRun = stubEval(box.dir, { '* 3': { idea: [true, true, true] } }, { '* 3': { runFailure: { untracked: ['stray.txt'] } } });
    assert.equal(record(box.dir, failedRun.script, results).status, 0);
    const text = fs.readFileSync(results, 'utf8');
    assert.match(lastRowSet(text), /^- Run: failed — the run left untracked paths in the repository: stray\.txt$/m);
    assert.match(lastRowSet(text), /^\| `idea` \| 3\/3 \| 3 \| \|$/m, 'the failed row set stays in the file');
    fs.rmSync(path.join(box.dir, 'stub-eval.log'));
    const next = stubEval(box.dir, { '* 3': { idea: [false, false, false] } });
    assert.equal(record(box.dir, next.script, results).status, 0);
    assert.deepEqual(runsOf(next), ['* 3'], '0/3 is no fall against 1/3; it would be against the failed run\'s 3/3');
  } finally {
    box.done();
  }
});

test('path record: the three-run ceiling follows the number of case directories', () => {
  const box = sandbox();
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-path-record-copy-'));
  try {
    const evalDir = path.join(copy, 'evals', 'path');
    fs.mkdirSync(path.join(evalDir, 'lib'), { recursive: true });
    fs.copyFileSync(RECORD, path.join(evalDir, 'record.ts'));
    fs.copyFileSync(path.join(ROOT, 'evals', 'path', 'lib', 'results.ts'), path.join(evalDir, 'lib', 'results.ts'));
    const addCase = (name: string) => {
      fs.mkdirSync(path.join(evalDir, name));
      fs.writeFileSync(path.join(evalDir, name, 'case.yaml'), 'name: x\n');
    };
    const ceilingOfRun = () => {
      const stub = stubEval(box.dir, { '* 3': { init: [true, true, true] } });
      const results = path.join(box.dir, 'path-results.md');
      const res = spawnSync(process.execPath, [path.join(evalDir, 'record.ts'), '--eval', stub.script, '--results', results, '--repo', box.dir], { cwd: box.dir, encoding: 'utf8' });
      assert.equal(res.status, 0, res.stderr);
      const ceiling = /--max-cost-usd (\d+)/.exec(stub.calls().at(-1) ?? '')?.[1];
      fs.rmSync(path.join(box.dir, 'stub-eval.log'));
      return Number(ceiling);
    };
    addCase('one');
    addCase('two');
    assert.equal(ceilingOfRun(), ceilingFor(evalDir));
    addCase('three');
    assert.equal(ceilingOfRun(), ceilingFor(evalDir));
    assert.equal(ceilingFor(evalDir), 9);
  } finally {
    box.done();
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

test('path release check: a last row set with a Run: failed line is no baseline, and the check reads after the row set before it', () => {
  const box = sandbox();
  try {
    const measured = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'new\n', '2026-12-21T00:00:00Z');
    const failedAt = '2026-12-22T10:00:00Z';
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, `${resultsWith([['idea', '3/3']], [`- Commit: ${measured}`])}\n${rowSetAt(failedAt, [['idea', '3/3']], [`- Commit: ${git(box.dir, ['rev-parse', 'HEAD']).trim()}`, '- Run: failed — the run left untracked paths in the repository: stray.txt'])}`);
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the row set ${failedAt} is no baseline (run failed)`]);
    assert.match(res.stdout, new RegExp(`^plot-idea: .* after the baseline row set ${ROW_SET_AT} \\(commit ${measured}\\) for idea, newest `, 'm'));
  } finally {
    box.done();
  }
});

test('path release check: a last row set where no case was measured is no baseline, and names the reason', () => {
  const box = sandbox();
  try {
    const measured = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-approve/SKILL.md', 'new\n', '2026-12-21T00:00:00Z');
    const emptyAt = '2026-12-22T10:00:00Z';
    const results = path.join(box.dir, 'path-results.md');
    const unmeasured = `## ${emptyAt}\n\n- Commit: ${git(box.dir, ['rev-parse', 'HEAD']).trim()}\n\n| Case | Pass rate | Runs | Fall |\n|---|---|---|---|\n| \`approve\` | — | 0 | not measured |\n`;
    fs.writeFileSync(results, `${resultsWith([['approve', '3/3']], [`- Commit: ${measured}`])}\n${unmeasured}`);
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-approve']);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the row set ${emptyAt} is no baseline (no case measured)`]);
  } finally {
    box.done();
  }
});

test('path release check: with only failed row sets every skip line prints, every path skill with a commit is named, and each reads after no baseline row set', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-init/SKILL.md', 'old\n', '2026-12-10T00:00:00Z');
    commitAt(box.dir, 'skills/plot-board/SKILL.md', 'old\n', '2026-12-11T00:00:00Z');
    const head = git(box.dir, ['rev-parse', 'HEAD']).trim();
    const secondAt = '2026-12-22T10:00:00Z';
    const failed = ['- Run: failed — the run left untracked paths in the repository: stray.txt'];
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, `${resultsWith([['init', '3/3']], [`- Commit: ${head}`, ...failed])}\n${rowSetAt(secondAt, [['init', '3/3']], [`- Commit: ${head}`, ...failed])}`);
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [
      `plot-path-release-check: the row set ${ROW_SET_AT} is no baseline (run failed)`,
      `plot-path-release-check: the row set ${secondAt} is no baseline (run failed)`,
    ]);
    assert.deepEqual(namedSkills(res.stdout), ['plot-init', 'plot-board']);
    assert.match(res.stdout, /^plot-init: .* after no baseline row set,/m);
  } finally {
    box.done();
  }
});

/** The skill line a release check output holds for `skill`. */
const skillLine = (stdout: string, skill: string) => stdout.split('\n').find((l) => l.startsWith(`${skill}: `)) ?? '';

test('path release check: a newer row set that measured only init does not hide a plot-idea change made before it', () => {
  const box = sandbox();
  try {
    const a = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'new\n', '2026-12-21T00:00:00Z');
    const b = git(box.dir, ['rev-parse', 'HEAD']).trim();
    const bAt = '2026-12-22T10:00:00Z';
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, `${resultsWith(ALL_CASES, [`- Commit: ${a}`])}\n${rowSetAt(bAt, [['init', '3/3']], [`- Commit: ${b}`])}`);
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
    assert.match(skillLine(res.stdout, 'plot-idea'), new RegExp(`after the baseline row set ${ROW_SET_AT} \\(commit ${a}\\) for idea, newest `));
    assert.deepEqual(fallbackLines(res.stdout), []);
  } finally {
    box.done();
  }
});

test('path release check: row sets A (all), B (init only) and C (failed) print one skip line for C, plot-idea after A and plot-init after B', () => {
  const box = sandbox();
  try {
    const a = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'idea\n', '2026-12-21T00:00:00Z');
    const b = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-init/SKILL.md', 'init\n', '2026-12-23T00:00:00Z');
    const bAt = '2026-12-22T10:00:00Z';
    const cAt = '2026-12-24T10:00:00Z';
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(
      results,
      `${resultsWith(ALL_CASES, [`- Commit: ${a}`])}\n${rowSetAt(bAt, [['init', '3/3']], [`- Commit: ${b}`])}\n${rowSetAt(cAt, [['init', '3/3']], [`- Commit: ${git(box.dir, ['rev-parse', 'HEAD']).trim()}`, '- Run: failed — the run left untracked paths in the repository: stray.txt'])}`,
    );
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the row set ${cAt} is no baseline (run failed)`]);
    assert.deepEqual(namedSkills(res.stdout), ['plot-init', 'plot-idea']);
    assert.match(skillLine(res.stdout, 'plot-idea'), new RegExp(`after the baseline row set ${ROW_SET_AT} \\(commit ${a}\\) for idea, `));
    assert.match(skillLine(res.stdout, 'plot-init'), new RegExp(`after the baseline row set ${bAt} \\(commit ${b}\\) for init, `));
  } finally {
    box.done();
  }
});

test('path release check: a row set that is a valid measurement and no skill\'s baseline gets no skip line', () => {
  const box = sandbox();
  try {
    const a = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'idea\n', '2026-12-21T00:00:00Z');
    const head = git(box.dir, ['rev-parse', 'HEAD']).trim();
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(
      results,
      `${resultsWith(ALL_CASES, [`- Commit: ${a}`])}\n${rowSetAt('2026-12-22T10:00:00Z', [['init', '3/3']], [`- Commit: ${head}`])}\n${rowSetAt('2026-12-23T10:00:00Z', [['init', '3/3']], [`- Commit: ${head}`])}`,
    );
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), []);
    assert.doesNotMatch(res.stdout, /undefined/);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
  } finally {
    box.done();
  }
});

test('path release check: a failed row set older than the only baseline prints its skip line where plot-idea has no baseline', () => {
  const box = sandbox();
  try {
    const head = git(box.dir, ['rev-parse', 'HEAD']).trim();
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'idea\n', '2026-12-10T00:00:00Z');
    const results = path.join(box.dir, 'path-results.md');
    const laterAt = '2026-12-22T10:00:00Z';
    fs.writeFileSync(
      results,
      `${resultsWith([['idea', '3/3']], [`- Commit: ${head}`, '- Run: failed — the run left untracked paths in the repository: stray.txt'])}\n${rowSetAt(laterAt, [['init', '3/3']], [`- Commit: ${git(box.dir, ['rev-parse', 'HEAD']).trim()}`])}`,
    );
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the row set ${ROW_SET_AT} is no baseline (run failed)`]);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea']);
    assert.match(skillLine(res.stdout, 'plot-idea'), / after no baseline row set, newest /);
  } finally {
    box.done();
  }
});

test('path release check: a row set that measured only a case whose prompt names no path skill is no baseline, and the case gets its line', () => {
  const box = sandbox();
  try {
    writeCase(box.dir, 'deliver', '/plot-deliver tally-sorted');
    git(box.dir, ['add', '.']);
    git(box.dir, ['commit', '-q', '-m', 'deliver case'], { GIT_AUTHOR_DATE: '2026-12-02T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-02T00:00:00Z' });
    const head = git(box.dir, ['rev-parse', 'HEAD']).trim();
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['deliver', '3/3']], [`- Commit: ${head}`]));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), [
      'plot-path-release-check: the case deliver names no path skill in its prompt; it is no baseline for any skill',
      `plot-path-release-check: the row set ${ROW_SET_AT} is no baseline (no path skill measured)`,
    ]);
  } finally {
    box.done();
  }
});

test('path release check: with no row set the skill line ends after no row set', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-init/SKILL.md', 'old\n', '2026-12-10T00:00:00Z');
    const res = check(box.dir, path.join(box.dir, 'path-results.md'));
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fallbackLines(res.stdout), []);
    assert.match(skillLine(res.stdout, 'plot-init'), / after no row set, newest /);
  } finally {
    box.done();
  }
});

test('path release check: a repository with no case.yaml under evals/path exits 2 and names the directory', () => {
  const box = sandbox();
  try {
    fs.rmSync(path.join(box.dir, 'evals'), { recursive: true, force: true });
    const res = check(box.dir, path.join(box.dir, 'path-results.md'));
    assert.equal(res.status, 2, res.stdout);
    assert.equal(res.stderr.trim(), `plot-path-release-check: no case.yaml under ${path.join(box.dir, 'evals', 'path')}`);
  } finally {
    box.done();
  }
});

test('path release check: two skills on one dateless baseline print the date-fallback line once', () => {
  const box = sandbox();
  try {
    commitAt(box.dir, 'skills/plot-idea/SKILL.md', 'idea\n', '2026-12-21T00:00:00Z');
    commitAt(box.dir, 'skills/plot-board/SKILL.md', 'board\n', '2026-12-21T01:00:00Z');
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith(ALL_CASES));
    const res = check(box.dir, results);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(namedSkills(res.stdout), ['plot-idea', 'plot-board']);
    assert.deepEqual(fallbackLines(res.stdout), [`plot-path-release-check: the baseline row set ${ROW_SET_AT} names no commit; compared commit dates`]);
    assert.match(skillLine(res.stdout, 'plot-board'), new RegExp(`after the baseline row set ${ROW_SET_AT} for board, newest `));
  } finally {
    box.done();
  }
});

test('path release check: caseSkills maps the shipped cases to the skills their prompts run', () => {
  assert.deepEqual(Object.fromEntries(caseSkills(path.join(ROOT, 'evals', 'path'))), {
    approve: 'plot-approve',
    board: 'plot-board',
    idea: 'plot-idea',
    implement: 'plot-implement',
    init: 'plot-init',
    node22: 'plot-init',
    'reused-name': 'plot-idea',
    'second-install': 'plot-board',
  });
});

test('path record: a failed three-run evaluation with a case that fell runs no rerun, opens no issue, and writes run failed, not confirmed', () => {
  const box = sandbox();
  const host = stubHost('process.stdout.write("https://github.com/o/r/issues/9\\n")');
  try {
    const stub = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': { idea: [false, false, false, false, false] } }, { '* 3': { runFailure: { untracked: ['stray.txt'] } } });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(runsOf(stub), ['* 3'], 'the eval runs once: no rerun after a failed run');
    const set = lastRowSet(fs.readFileSync(results, 'utf8'));
    assert.match(set, /^- Run: failed — the run left untracked paths in the repository: stray\.txt$/m);
    assert.match(set, /^\| `idea` \| 1\/3 \| 3 \| fell from 3\/3 to 1\/3; run failed, not confirmed \|$/m);
    assert.match(res.stdout, /^fell: idea .* no issue opened because the run failed$/m);
    assert.deepEqual(host.calls().filter((c) => c.includes('issue')), []);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a five-run rerun that fails as a whole opens no issue even where its count confirms the fall', () => {
  const box = sandbox();
  const host = stubHost('process.stdout.write("https://github.com/o/r/issues/9\\n")');
  try {
    const stub = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': { idea: [true, false, false, false, false] } }, { 'idea 5': { runFailure: { untracked: ['stray.txt'] } } });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(runsOf(stub), ['* 3', 'idea 5']);
    const set = lastRowSet(fs.readFileSync(results, 'utf8'));
    assert.match(set, /^\| `idea` \| 1\/5 \| 5 \| fell from 3\/3 to 1\/3; rerun 1\/5, rerun failed, not confirmed \|$/m);
    assert.match(set, /^- Run: failed — the run left untracked paths in the repository: stray\.txt$/m);
    assert.match(res.stdout, /^fell: idea .* no issue opened because the run failed$/m);
    assert.deepEqual(host.calls().filter((c) => c.includes('issue')), []);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a failed rerun that measured no run of the case writes rerun not measured with the three-run count', () => {
  const box = sandbox();
  const host = stubHost();
  try {
    const stub = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': {} }, { 'idea 5': { runFailure: { untracked: ['stray.txt'] } } });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `idea` \| 1\/3 \| 3 \| fell from 3\/3 to 1\/3; rerun not measured \|$/m);
    assert.deepEqual(host.calls().filter((c) => c.includes('issue')), []);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});

test('path record: a git log that fails while the issue is written still writes the row set and puts the failure in the issue body', () => {
  const box = sandbox();
  const host = stubHost('process.stdout.write("https://github.com/o/r/issues/9\\n")');
  try {
    // A git on PATH that fails `log` and passes every other command to the real git.
    const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(host.dir, 'git'), `#!/usr/bin/env bash\nfor a in "$@"; do [ "$a" = log ] && { echo 'fatal: stubbed log failure' >&2; exit 128; }; done\nexec ${JSON.stringify(realGit)} "$@"\n`);
    fs.chmodSync(path.join(host.dir, 'git'), 0o755);
    const stub = stubEval(box.dir, { '* 3': { idea: [true, false, false] }, 'idea 5': { idea: [true, false, false, false, false] } });
    const results = path.join(box.dir, 'path-results.md');
    fs.writeFileSync(results, resultsWith([['idea', '3/3']]));
    const res = record(box.dir, stub.script, results, host);
    assert.equal(res.status, 0, res.stderr);
    assert.match(lastRowSet(fs.readFileSync(results, 'utf8')), /^\| `idea` \| 1\/5 \| 5 \| fell from 3\/3 to 1\/3; rerun 1\/5, confirmed \|$/m);
    const log = host.calls().join('\n');
    assert.equal(log.match(/^gh issue create /gm)?.length, 1, log);
    assert.match(log, /`git log` failed: fatal: stubbed log failure/);
  } finally {
    box.done();
    fs.rmSync(host.dir, { recursive: true, force: true });
  }
});
