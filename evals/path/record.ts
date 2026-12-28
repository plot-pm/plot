// Runs every path case and appends one row set to `evals/path-results.md`.
//
//   node evals/path/record.ts [--eval <script.ts>] [--results <file>] [--repo <dir>]
//   PLOT_PATH_EVAL_REAL_HOST_REPO=<owner/repo> names the real-host test repository.
//
// It runs the eval command (`evals/path/run.ts` by default) once over every
// case at three runs, then once more at five runs for each case that fell
// against its previous row, by `FALL_RULE` in `lib/results.ts`. It reads each
// run's verdict, the run's cost and its wall time from the command's `--json`
// result, and writes one row per case: the rerun's count where a rerun ran,
// the three-run count where the rerun measured no run of the case, and no rate
// with `not measured` where the three-run evaluation measured none. The row
// set names the commit the first run measured in a `- Commit:` line, and the
// rerun's commit as well where it differs; a run-wide failure the command
// reports is written as a `- Run: failed` line. A run-wide failure confirms no
// fall: after a failed three-run evaluation no case reruns, and a case whose
// five-run rerun failed opens no issue; the Fall text says `not confirmed`.
// A confirmed fall opens one issue through `plot-host.sh issue-open` with the
// `ai-generated` label, which lists the path-skill commits in `<commit>..HEAD`
// from the previous row's commit, or by commit date where that row names no
// commit `HEAD` reaches. Where `git log` fails, the issue holds the failure in
// place of the list. It exits 0 whether or not a rate fell, and 2 where the
// eval command wrote no result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FALL_RULE, HEADER, PATH_SKILLS, changeBasis, fell, previousRow, readRowSets } from './lib/results.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const flag = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] ?? fallback : fallback;
};

if (process.argv.includes('--help')) {
  console.log('usage: node evals/path/record.ts [--eval <script.ts>] [--results <file>] [--repo <dir>]  (PLOT_PATH_EVAL_REAL_HOST_REPO=<owner/repo> names the real-host test repository)');
  console.log(`fall rule: ${FALL_RULE}`);
  process.exit(0);
}

const repo = path.resolve(flag('--repo', path.resolve(here, '..', '..')));
const evalScript = path.resolve(flag('--eval', path.join(here, 'run.ts')));
const resultsFile = path.resolve(flag('--results', path.join(repo, 'evals', 'path-results.md')));
const realHostVar = 'PLOT_PATH_EVAL_REAL_HOST_REPO';
const hostScript = path.resolve(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-host.sh');

// The ceiling `evals/path/README.md` derives: 3 USD per case at three runs,
// so 5 USD per case at five.
const USD_PER_RUN = 1;
const caseCount = fs.readdirSync(here).filter((d) => fs.existsSync(path.join(here, d, 'case.yaml'))).length;

type EvalRun = { passed: boolean };
type EvalResult = {
  costUsd: number;
  durationSeconds?: number;
  commit?: string;
  runFailure?: { untracked?: string[] };
  cases: { name: string; arms: { with: EvalRun[] } }[];
};

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-eval-record-'));
let calls = 0;

/** Runs the eval command over `caseGlob` at `runs` runs and returns its `--json` result. */
const evaluate = (caseGlob: string, runs: number, cases: number): EvalResult => {
  const json = path.join(scratch, `result-${++calls}.json`);
  const ceiling = String(USD_PER_RUN * runs * cases);
  spawnSync(process.execPath, [evalScript, '--runs', String(runs), '--case', caseGlob, '--max-cost-usd', ceiling, '--json', json], { cwd: repo, stdio: 'inherit' });
  if (!fs.existsSync(json)) {
    console.error(`plot-eval-record: ${path.relative(repo, evalScript) || evalScript} wrote no --json result for --case ${caseGlob} --runs ${runs}; nothing recorded`);
    fs.rmSync(scratch, { recursive: true, force: true });
    process.exit(2);
  }
  return JSON.parse(fs.readFileSync(json, 'utf8')) as EvalResult;
};

const count = (runs: EvalRun[]) => ({ passed: runs.filter((r) => r.passed).length, runs: runs.length });
const rate = (r: { passed: number; runs: number }) => `${r.passed}/${r.runs}`;

const started = new Date();
const at = started.toISOString().replace(/\.\d{3}Z$/, 'Z');
const existing = fs.existsSync(resultsFile) ? fs.readFileSync(resultsFile, 'utf8') : '';
const sets = readRowSets(existing);

const first = evaluate('*', 3, Math.max(caseCount, 1));
let cost = first.costUsd;
let seconds = first.durationSeconds ?? 0;
const rerunCommits: string[] = [];
const failures: string[] = [];

/** Collects what one eval result says about the run as a whole. */
const note = (result: EvalResult) => {
  if (result.runFailure !== undefined) failures.push(`the run left untracked paths in the repository: ${(result.runFailure.untracked ?? []).join(', ')}`);
};
note(first);

type Line = { name: string; passed: number; runs: number; fall: string };
const lines: Line[] = [];
const falls: string[] = [];
const issues: { name: string; title: string; body: string }[] = [];

/**
 * The path-skill commits after the row set taken at `at` that names `commit`,
 * one `<hash> <date> <subject>` per line, and the heading that says how they
 * were read.
 */
const skillCommits = (at: string, commit: string | undefined) => {
  const basis = changeBasis(repo, at, commit);
  if ('error' in basis) return { heading: `Path-skill commits: not read, because ${basis.error}`, text: '(not read)' };
  const which = 'range' in basis ? [basis.range] : [`--since=${basis.dates}`];
  const heading = 'range' in basis
    ? `Path-skill commits in ${basis.range}:`
    : `Path-skill commits since ${at}, by commit date, because the row set ${basis.reason}:`;
  const log = spawnSync('git', ['-C', repo, 'log', ...which, '--format=%h %cs %s', '--', ...PATH_SKILLS.map((s) => `skills/${s}/`)], { encoding: 'utf8' });
  if (log.status !== 0) return { heading, text: `\`git log\` failed: ${(log.stderr ?? '').trim() || `exit ${log.status}`}`, failed: true };
  return { heading, text: log.stdout.trim() };
};

for (const c of first.cases) {
  const three = count(c.arms.with);
  if (three.runs === 0) {
    lines.push({ name: c.name, ...three, fall: 'not measured' });
    continue;
  }
  const previous = previousRow(sets, c.name);
  const previousRate = previous ? previous.passed / previous.runs : undefined;
  if (previous === undefined || previousRate === undefined || !fell(three.passed, three.runs, previousRate)) {
    lines.push({ name: c.name, ...three, fall: '' });
    continue;
  }
  if (first.runFailure !== undefined) {
    lines.push({ name: c.name, ...three, fall: `fell from ${rate(previous)} to ${rate(three)}; run failed, not confirmed` });
    falls.push(`fell: ${c.name} from ${rate(previous)} (${previous.at}) to ${rate(three)}; the run failed, so no rerun ran: not confirmed, no issue opened because the run failed`);
    continue;
  }
  const rerun = evaluate(c.name, 5, 1);
  cost += rerun.costUsd;
  seconds += rerun.durationSeconds ?? 0;
  note(rerun);
  if (rerun.commit !== undefined && rerun.commit !== first.commit && !rerunCommits.includes(rerun.commit)) rerunCommits.push(rerun.commit);
  const five = count(rerun.cases.find((r) => r.name === c.name)?.arms.with ?? []);
  if (five.runs === 0) {
    lines.push({ name: c.name, ...three, fall: `fell from ${rate(previous)} to ${rate(three)}; rerun not measured` });
    falls.push(`fell: ${c.name} from ${rate(previous)} (${previous.at}) to ${rate(three)}; the five-run rerun measured no run: not confirmed, no issue opened`);
    continue;
  }
  if (rerun.runFailure !== undefined) {
    lines.push({ name: c.name, ...five, fall: `fell from ${rate(previous)} to ${rate(three)}; rerun ${rate(five)}, rerun failed, not confirmed` });
    falls.push(`fell: ${c.name} from ${rate(previous)} (${previous.at}) to ${rate(three)}; the five-run rerun scored ${rate(five)} and failed: not confirmed, no issue opened because the run failed`);
    continue;
  }
  const confirmed = fell(five.passed, five.runs, previousRate);
  const word = confirmed ? 'confirmed' : 'not confirmed';
  lines.push({ name: c.name, ...five, fall: `fell from ${rate(previous)} to ${rate(three)}; rerun ${rate(five)}, ${word}` });
  falls.push(`fell: ${c.name} from ${rate(previous)} (${previous.at}) to ${rate(three)}; the five-run rerun scored ${rate(five)}: ${confirmed ? 'confirmed' : 'not confirmed, no issue opened'}`);
  if (confirmed) {
    const commits = skillCommits(previous.at, previous.commit);
    issues.push({
      name: c.name,
      title: `Path eval: ${c.name} fell from ${rate(previous)} to ${rate(five)}`,
      body: [
        `The path eval case \`${c.name}\` fell, by the rule in \`evals/path/lib/results.ts\`.`,
        '',
        `- Previous rate: ${rate(previous)}, row set ${previous.at}`,
        `- Three-run rate: ${rate(three)}, row set ${at}`,
        `- Five-run rerun: ${rate(five)}`,
        '',
        commits.heading,
        '',
        commits.failed === true ? commits.text : commits.text === '' ? '(none)' : commits.text.split('\n').map((l) => `- ${l}`).join('\n'),
      ].join('\n'),
    });
  }
}

// No real-host mode exists in run.ts, so no case reaches a real host.
const realHost = process.env[realHostVar] ?? '';
const realHostLine = realHost === ''
  ? `- Real-host case: none, because ${realHostVar} is unset.`
  : `- Real-host case: none, because evals/path/run.ts has no real-host mode; ${realHostVar} names ${realHost}, which was not reached.`;

const rowSet = [
  `## ${at}`,
  '',
  `- Cost: $${cost.toFixed(2)}`,
  `- Wall time: ${Math.round(seconds)} s`,
  ...(first.commit === undefined ? [] : [`- Commit: ${first.commit}${rerunCommits.length === 0 ? '' : `; rerun ${rerunCommits.join(', ')}`}`]),
  ...(failures.length === 0 ? [] : [`- Run: failed — ${failures.join('; ')}`]),
  realHostLine,
  '',
  '| Case | Pass rate | Runs | Fall |',
  '|---|---|---|---|',
  ...lines.map((l) => `| \`${l.name}\` | ${l.runs === 0 ? '—' : rate(l)} | ${l.runs} |${l.fall === '' ? ' ' : ` ${l.fall} `}|`),
  '',
].join('\n');
fs.writeFileSync(resultsFile, `${existing === '' ? HEADER : existing.replace(/\n*$/, '\n\n')}${rowSet}`);
fs.rmSync(scratch, { recursive: true, force: true });

for (const l of lines) console.log(`${l.name}: ${l.runs === 0 ? 'not measured' : rate(l)}`);
for (const f of failures) console.log(`run failed: ${f}`);
for (const f of falls) console.log(f);

// The issue goes to the declared tracker. With none declared on a GitHub
// checkout, it goes to the repository's GitHub issues.
const hostEnv: NodeJS.ProcessEnv = { ...process.env };
const ask = (...args: string[]) => spawnSync('bash', [hostScript, ...args], { cwd: repo, env: hostEnv, encoding: 'utf8' });
if (issues.length > 0 && (hostEnv.PLOT_TRACKER ?? '') === '') {
  const tracker = spawnSync('bash', [path.join(path.dirname(hostScript), 'plot-config.sh'), 'get', 'Tracker', ''], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  if (tracker === '' && ask('backend').stdout.trim() === 'github') hostEnv.PLOT_TRACKER = 'github-issues';
}
for (const issue of issues) {
  const opened = ask('issue-open', issue.title, issue.body, '--label', 'ai-generated');
  if (opened.status === 0) console.log(`issue for ${issue.name}: ${opened.stdout.trim()}`);
  else console.log(`issue for ${issue.name} not opened (plot-host.sh exit ${opened.status}): ${opened.stderr.trim()}\n${issue.title}\n${issue.body}`);
}
console.log(`recorded ${lines.length} case(s) in ${path.relative(repo, resultsFile) || resultsFile}; cost $${cost.toFixed(2)}; wall time ${Math.round(seconds)} s`);
process.exit(0);
