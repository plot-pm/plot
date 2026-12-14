// Contract test for skills/plot/scripts/plot-worker-state.sh — the ONE answer
// to "is a worker running in this worktree?", shared by plot-dispatch.sh's
// `--status` and plot-fleet-scan.sh's `--json`.
//
// THIS FILE EXISTS TO HOLD THE MERGE, and it belongs to neither of the two
// suites it drives. Until 2026-08-18 the classification lived twice — once in
// each consumer — and the copies had ALREADY drifted: a non-numeric exit code
// read as `ended` in the scan and `failed (exit abc)` in plot-dispatch. Nobody
// noticed, because no test had ever asked the two the same question about the
// same worktree.
//
// So that is the question this file asks, and it asks it from ONE fixture: a
// single worktree, mutated through each of the six states, read by both
// consumers at every step. A future edit to one renderer alone fails here.
//
// The two OUTPUT SHAPES are deliberately different and must stay so — prose for
// a person (`failed 1234 (exit 3)`), tab-separated fields for a machine
// (`failed\t1234\t3`). One computation, two renderings: this test asserts the
// STATE agrees, not that the bytes match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { record, signalOwn } from './own-process.ts';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const dispatch = path.join(scripts, 'plot-dispatch.sh');
const scan = path.join(scripts, 'plot-fleet-scan.sh');
const shared = path.join(scripts, 'plot-worker-state.sh');

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', cwd });
}

const BRANCH = 'feature/w';

/** The worker record a test plants: the pid and exit files' contents, each optional. */
type WorkerRecord = { pid?: number | string; exit?: number | string };

/**
 * A repo with one approved single-branch plan, and a real desk on its branch.
 *
 * The desk is cut HERE, by `git worktree add`, at exactly the path both
 * consumers look at — plot-dispatch globs `<prefix>*` beside the repo, the scan
 * reads `git worktree list`. A worktree only one of them can see would make
 * this test pass while proving nothing, so the path is the contract and this
 * fixture meets it directly.
 *
 * It used to come from `plot-dispatch --no-start`, which cut one as a side
 * effect. Dispatch hands a slice to the registry and prepares nothing, so that
 * source is gone — and it was never this file's subject. The subject is
 * `plot-worker-state.sh`, which reads a desk and does not care who cut it.
 */
function fixture(label: string) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), `plot-wstate-${label}-`));
  const o = path.join(t, 'origin.git');
  const r = path.join(t, 'repo');
  git(t, 'init', '--bare', '-q', '-b', 'main', o);
  git(t, 'clone', '-q', o, r);
  git(r, 'config', 'user.email', 'test@example.invalid');
  git(r, 'config', 'user.name', 'Plot Test');
  git(r, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(r, 'plans', 'active'), { recursive: true });
  fs.writeFileSync(path.join(r, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** plans/\n- **Active index:** plans/active/\n');
  fs.writeFileSync(path.join(r, 'plans', '2026-01-01-w.md'),
    `# W\n\n## Status\n\n- **Phase:** Approved\n\n## Branches\n\n### One\n- \`${BRANCH}\` — the work\n`);
  fs.symlinkSync('../2026-01-01-w.md', path.join(r, 'plans', 'active', 'w.md'));
  git(r, 'add', '-A');
  git(r, 'commit', '-qm', 'plan');
  git(r, 'push', '-q', 'origin', 'main');

  // The desk, and the claim ref that makes the scan report the branch at all.
  // The worker record is planted by hand below, which is how each state is
  // reached on demand.
  // The push sets the branch's UPSTREAM, and that is not incidental: the
  // `stalled` rule reads `@{upstream}..HEAD` and nothing else, so a desk on a
  // branch that tracks nothing can never report work only this machine holds.
  const wt = path.join(r, '.worktrees', BRANCH.replace('/', '-'));
  git(r, 'branch', BRANCH);
  git(r, 'push', '-q', '-u', 'origin', BRANCH);
  git(r, 'worktree', 'add', '-q', wt, BRANCH);
  assert.ok(fs.existsSync(wt), `the fixture must have made a worktree at ${wt}`);

  return {
    repo: r,
    wt,
    /** The state word plot-dispatch --status prints for this branch. */
    dispatchState() {
      const out = execFileSync('bash', [dispatch, '--status', 'w'],
        { encoding: 'utf8', cwd: r, timeout: 120_000 });
      // The branch's OWN line: the summary footer carries every state word as a
      // counter name, so a match over the whole report finds `finished=0`.
      const line = out.split('\n').find((l) => l.includes(`${BRANCH} —`)) ?? '';
      return { line, word: (line.match(/— (\w+)/) ?? [, ''])[1] };
    },
    /** The worker triple plot-fleet-scan --json reports for this branch. */
    scanState() {
      const doc = JSON.parse(execFileSync('bash', [scan, '--offline', '--json'],
        { encoding: 'utf8', cwd: r, timeout: 120_000 }));
      const b = doc.plans[0].waves[0].branches.find((x: { branch: string; }) => x.branch === BRANCH);
      assert.ok(b, `scan must report ${BRANCH}`);
      return { state: b.worker, pid: b.worker_pid, exit: b.worker_exit };
    },
    /** Put a file in the worktree, or remove it when content is null. */
    file(name: string, content: string | null) {
      const f = path.join(this.wt, name);
      if (content === null) fs.rmSync(f, { force: true });
      else fs.writeFileSync(f, content);
    },
    /** Commit everything in the worktree without pushing it. */
    commitLocally(message: string) {
      git(this.wt, 'add', '-A');
      git(this.wt, 'commit', '-qm', message);
    },
    /** Plant the worker record plot-dispatch's wrapper would have written. */
    worker({ pid, exit }: WorkerRecord = {}) {
      const pidFile = path.join(this.wt, '.plot-worker.pid');
      const exitFile = path.join(this.wt, '.plot-worker.exit');
      fs.rmSync(pidFile, { force: true });
      fs.rmSync(exitFile, { force: true });
      if (pid !== undefined) fs.writeFileSync(pidFile, `${pid}\n`);
      if (exit !== undefined) fs.writeFileSync(exitFile, `${exit}\n`);
    },
    cleanup() {
      fs.rmSync(wt, { recursive: true, force: true });
      fs.rmSync(t, { recursive: true, force: true });
    },
  };
}

// A pid that is valid, numeric, and certainly not running. The dispatch suite
// uses the same one for the same reason.
const DEAD = 2147483646;

// THE FUNCTION ITSELF, sourced rather than driven through a consumer. The
// table test above goes through `plot-dispatch --status` and the scan, and
// both hold the PR fact at arm's length — the scan runs `--offline` here by
// design, so neither can ever pass `pr`. This calls the classifier directly,
// which is the only way to vary the one input the consumers supply for you.
const wstate = path.join(scripts, 'plot-worker-state.sh');

/** The raw "state\tpid\tcode" triple for a worktree and a PR fact. */
function rawTriple(wt: string, hasPr: string) {
  return execFileSync('bash', ['-c',
    `source ${JSON.stringify(wstate)}; plot_worker_state ${JSON.stringify(wt)} ${JSON.stringify(hasPr)}`,
  ], { encoding: 'utf8', timeout: 30_000 });
}

/** Just the state word. */
function rawState(wt: string, hasPr: string) {
  return rawTriple(wt, hasPr).split('\t')[0].trim();
}

test('worker-state: both consumers agree across every state, from one fixture', () => {
  // THE POINT OF THIS WAVE. Two readers, one worktree, one verdict each time.
  // `none` and `no worker` are the same state under two spellings — each
  // renderer names it for its own audience, and this test knows the mapping
  // rather than demanding the bytes match.
  const f = fixture('agree');

  const cases: Array<[string, WorkerRecord, string, string]> = [
    // [ label, worker record, expected shared state, expected dispatch word ]
    ['no record at all',        {},                             'none',     'no'],
    ['a live process',          { pid: process.pid },           'running',  'running'],
    ['a clean exit',            { pid: DEAD, exit: 0 },         'finished', 'finished'],
    ['a non-zero exit',         { pid: DEAD, exit: 3 },         'failed',   'failed'],
    ['no exit record',          { pid: DEAD },                  'ended',    'ended'],
    ['an empty exit record',    { pid: DEAD, exit: '' },        'ended',    'ended'],
    ['a garbled exit record',   { pid: DEAD, exit: 'abc' },     'ended',    'ended'],
    ['pid 0',                   { pid: 0 },                     'none',     'no'],
    ['a non-numeric pid',       { pid: 'x1' },                  'none',     'no'],
  ];

  for (const [label, record, expected, dispatchWord] of cases) {
    f.worker(record);
    const d = f.dispatchState();
    const s = f.scanState();
    assert.equal(s.state, expected, `scan on ${label}:\n${JSON.stringify(s)}`);
    assert.equal(d.word, dispatchWord, `plot-dispatch on ${label}:\n${d.line}`);
  }

  // THE DRIFT THIS WAVE CAUGHT, asserted on the same fixture rather than a
  // fresh one — a fan-out is the expensive part of this file, and this needs no
  // repo of its own. Before the merge the copies split here: the scan said
  // `ended`, plot-dispatch said `failed (exit abc)`. `ended` wins on the scan's
  // own stated principle — an unreadable record licenses no verdict, and
  // "failed with code abc" invents one exactly as much as "finished" would.
  f.worker({ pid: DEAD, exit: 'not-a-number' });
  assert.equal(f.scanState().state, 'ended');
  const garbled = f.dispatchState();
  assert.match(garbled.line, /ended/,
    `plot-dispatch must not invent a verdict:\n${garbled.line}`);
  assert.doesNotMatch(garbled.line, /failed/,
    'a non-numeric exit code is not a failure with that code');

  f.cleanup();
});

test('worker-state: `elsewhere` stays the scan\'s alone', () => {
  // The one state the shared classifier does not produce. It answers "this
  // machine has no worktree to look in" — a question about the worktree LIST,
  // asked before there is anything to look inside. plot-dispatch iterates
  // worktrees it globbed off disk and so can never reach it.
  const f = fixture('elsewhere');
  f.worker({ pid: DEAD, exit: 0 });
  assert.equal(f.scanState().state, 'finished', 'with a worktree, the shared answer');

  // Remove the worktree the way a teammate's machine never had one.
  execFileSync('git', ['worktree', 'remove', '--force', f.wt],
    { encoding: 'utf8', cwd: f.repo });
  assert.equal(f.scanState().state, 'elsewhere', 'without one, the scan says so');

  // THE STRIPPER ALLOWS LEADING WHITESPACE, and that is the whole of the fix
  // this line once needed. Anchored at column 0 it kept only top-level
  // comments, so an INDENTED comment inside a function still counted as code —
  // and on 2026-09-08 a comment explaining that `elsewhere` is decided in
  // `plot-fleet-scan.sh`, which is the very split this test protects, failed
  // it. The guard is about what the classifier ANSWERS, so prose about the
  // state can never be the thing that breaks it.
  assert.doesNotMatch(fs.readFileSync(shared, 'utf8').replace(/^\s*#.*$/gm, ''),
    /elsewhere/, 'the shared classifier must not learn a state only one caller has');
  f.cleanup();
});

test('worker-state: every answer carries three fields, always', () => {
  // AN INVARIANT WITH TEETH, because `cut -f` is why it matters. POSIX `cut`
  // prints a line UNCHANGED when it contains no delimiter, so `cut -f3` on a
  // bare `none` yields "none" rather than "" — the state word would land in
  // plot-dispatch's exit-code slot with no error anywhere. Every return here
  // emits two tabs, including the ones with nothing to put between them, and
  // the renderer's correctness rests on that rather than on remembering it.
  const shell = (wt: string) => execFileSync('bash', ['-c',
    `. ${JSON.stringify(shared)}; plot_worker_state ${JSON.stringify(wt)} | od -An -c | tr -s ' '`],
    { encoding: 'utf8' });

  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-wstate-fields-'));
  const rows: string[] = [];
  const capture = () => {
    const raw = execFileSync('bash', ['-c',
      `. ${JSON.stringify(shared)}; plot_worker_state ${JSON.stringify(d)}`],
      { encoding: 'utf8' });
    rows.push(raw);
    return raw;
  };

  capture();                                                            // none
  fs.writeFileSync(path.join(d, '.plot-worker.pid'), `${DEAD}\n`);
  capture();                                                            // ended
  for (const code of ['0', '3', '', 'abc']) {
    fs.writeFileSync(path.join(d, '.plot-worker.exit'), `${code}\n`);
    capture();                                                          // the rest
  }
  fs.rmSync(path.join(d, '.plot-worker.exit'));
  fs.writeFileSync(path.join(d, '.plot-worker.pid'), '0\n');
  capture();                                                            // none again

  for (const row of rows) {
    assert.equal(row.split('\t').length, 3,
      `every row is exactly three tab-separated fields, got ${JSON.stringify(row)}`);
    assert.doesNotMatch(row, /\n/, `a row is one line, got ${JSON.stringify(row)}`);
  }
  assert.ok(shell(d).length > 0, 'and the function is reachable by sourcing alone');
  fs.rmSync(d, { recursive: true, force: true });
});

test('worker-state: the classification exists once, not once per consumer', () => {
  // The structural assertion, and the one that actually prevents the regression.
  // The states above could all agree while the logic sat in two places waiting
  // to drift again — that is precisely the position this wave started from. So
  // assert the SHAPE: exactly one `kill -0` liveness check in the fleet, and
  // both shell consumers sourcing the file that holds it. The scan is a
  // launcher over the domain walk, and the walk reads worker state through the
  // processes adapter, which decides with the domain rule `agentState`: a
  // declared duplicate that the corpus test `worker-readings` holds against
  // this file.
  const domain = path.join(scripts, '..', '..', '..', 'packages', 'domain');
  const processesAdapter = fs.readFileSync(path.join(domain, 'src', 'adapters', 'processes', 'processes-files.ts'), 'utf8');
  const corpus = fs.readFileSync(path.join(domain, 'corpus', 'worker-readings.corpus.test.ts'), 'utf8');
  const bodies: Record<string, string> = {
    'plot-worker-state.sh': fs.readFileSync(shared, 'utf8'),
    'plot-dispatch.sh': fs.readFileSync(dispatch, 'utf8'),
    'plot-fleet-scan.sh': fs.readFileSync(scan, 'utf8'),
  };
  // Strip comments: they discuss `kill -0` at length, and rightly so.
  const code = (s: string) => s.replace(/^\s*#.*$/gm, '');

  assert.match(code(bodies['plot-worker-state.sh']), /kill -0/,
    'the shared classifier is where liveness is decided');
  for (const consumer of ['plot-dispatch.sh', 'plot-fleet-scan.sh']) {
    // Match `kill -0` in ANY form, not one spelling of it: a re-inlined copy
    // would use its own variable name, and a check that only knows `"$pid"`
    // waves it through. Verified by mutation — the narrow form did.
    assert.doesNotMatch(code(bodies[consumer]), /kill\s+-0/,
      `${consumer} must ask the shared classifier, not re-derive liveness`);
  }
  assert.match(code(bodies['plot-dispatch.sh']), /\.\s+"\$script_dir\/plot-worker-state\.sh"/,
    'plot-dispatch.sh must source the shared classifier');
  assert.match(processesAdapter, /agentState\(/,
    'the walk behind plot-fleet-scan.sh must decide with the domain rule');
  assert.match(corpus, /plot_worker_state/,
    'and the corpus must hold the rule against the shared classifier');

  // The pid file is READ by nobody but the shared classifier. plot-dispatch is
  // exempt because it WRITES it — `start_worker` records the pid it just
  // spawned, and that is the producer, not a second reader. plot-fleet-scan is
  // read-only and has no such excuse: touching the record at all would mean it
  // had started classifying again.
  assert.doesNotMatch(code(bodies['plot-fleet-scan.sh']), /\.plot-worker\./,
    'the read-only scan must not touch the worker record itself');
});


// ---------------------------------------------------------------------------
// Wave 2: the task states — `waiting` and `stalled`
// ---------------------------------------------------------------------------
//
// The six states above answer "how did the PROCESS end?". These two answer
// "did the TASK finish?", and the whole defect is that the first cannot stand
// in for the second: measured across seven worktrees in a four-agent fleet run,
// EVERY worker exited 0 — including two that stopped mid-task. All three landed
// on `finished`, whose move is *review it*, and two of them needed an answer.
//
// So every case below plants a CLEAN EXIT (`exit 0`) and varies only the TREE.
// That is the point: the process record is identical throughout, and any
// difference in the verdict comes from the worktree or from nowhere.

test('worker-state: a clean exit is refined by the tree, from one fixture', () => {
  const f = fixture('tasks');
  f.worker({ pid: DEAD, exit: 0 });

  // BOTH CONSUMERS AT EVERY STEP, exactly as the six-state test does. The PR
  // fact is a new PARAMETER to the shared classifier, and a parameter one
  // consumer passes and the other forgets is the same one-fact-two-verdicts
  // drift wave 1 removed — re-entering through the very seam that fixed it.
  const agree = (expected: string, dispatchWord: string, label: string) => {
    const s = f.scanState();
    const d = f.dispatchState();
    assert.equal(s.state, expected, `scan on ${label}:\n${JSON.stringify(s)}`);
    assert.equal(d.word, dispatchWord, `plot-dispatch on ${label}:\n${d.line}`);
  };

  // A tidy worktree: nothing on the floor, so the clean exit stands. THIS IS
  // ALSO THE DEFECT, because the fixture's own tree documents the marker: its
  // CLAUDE.md carries a `## Plot Config` and — like every real checkout of this
  // repo — the fixture repo is where the marker is described. A contents grep
  // read `waiting` here off a clean exit; a file-existence check reads
  // `finished`, because no PLOT-BLOCKED* file stands. The direct, no-ambiguity
  // form of this assertion is the `plot_worker_blocked` unit test below.
  agree('finished', 'finished', 'a clean exit over a clean tree');

  // UNCOMMITTED WORK AND NO PR — the state this wave exists to name. Note the
  // process record has not changed: same pid, same `exit 0`, different verdict.
  f.file('feature.ts', 'export const x = 1;\n');
  agree('stalled', 'stalled', 'an uncommitted source file');

  // ONLY AN EDITOR LEFTOVER IS NOT WORK. Measured 2026-08-18: a guard restarted
  // a branch over an orphaned `plot-dispatch.sh.tmp1`, 10 KB belonging to no
  // commit and no task, while the worker was making progress and had just
  // committed.
  f.file('feature.ts', null);
  f.file('plot-dispatch.sh.tmp1', 'x'.repeat(64));
  agree('finished', 'finished', 'only a .tmp1');
  f.file('plot-dispatch.sh.tmp1', null);

  // A MARKER FILE OUTRANKS WORK ON THE FLOOR, and the file is dirty here on
  // purpose: a worker that stops to ask a question has almost always left the
  // work it was doing uncommitted beside the question. Checking dirtiness first
  // would report every waiting branch `stalled` and invite a restart into the
  // same wait — measured happening twice to one branch, the second restart
  // re-running work the first had finished.
  //
  // THE MARKER IS A FILE the worker writes, not a string inside its work. The
  // dirty source file below stays, so the tree is on the floor AND carrying a
  // marker; the PLOT-BLOCKED.md file is what makes it `waiting`.
  f.file('feature.ts', 'export const x = 1;\n');
  f.file('PLOT-BLOCKED.md', 'PLOT-BLOCKED: which retry semantics did you want?\n');
  agree('waiting', 'waiting', 'a PLOT-BLOCKED file beside dirty work');

  // A DIFFERENT PLOT-BLOCKED* NAME IS STILL A MARKER. The `Worker command` does
  // not name the file, and a prefix match accepts what workers produce.
  f.file('PLOT-BLOCKED.md', null);
  f.file('PLOT-BLOCKED', 'PLOT-BLOCKED: which retry semantics did you want?\n');
  agree('waiting', 'waiting', 'a PLOT-BLOCKED file with a different extension');
  f.file('PLOT-BLOCKED', null);

  // A FILE MERELY CONTAINING THE STRING IS NOT A MARKER — the exact regression
  // this whole change exists to prevent. A brief or a doc that documents the
  // marker used to read `waiting` off a pristine checkout; now it does not,
  // because it is not a PLOT-BLOCKED* file. The source file is still dirty, so
  // the honest verdict here is `stalled`, not `waiting`.
  f.file('feature.ts', '// we write PLOT-BLOCKED: to signal a stop; TODO(you) too\n');
  agree('stalled', 'stalled', 'a file that only mentions the marker string');
  f.file('feature.ts', null);

  // COMMITTED BUT UNPUSHED IS STILL WORK ONLY THIS MACHINE HOLDS. Committing
  // clears dirtiness, so a worker that tidied up and stopped before pushing
  // would otherwise read `finished` with nobody able to see its commits.
  // Measured on the branch that fixed the other half of this: 3 commits ahead,
  // 0 dirty files, no PR.
  f.file('feature.ts', 'export const x = 1;\n');
  f.commitLocally('the work nobody else can see');
  agree('stalled', 'stalled', 'a local commit with no upstream copy');

  f.cleanup();
});

test('worker-state: a desk holding only a rebuilt bundle reads `finished`, not `stalled`', () => {
  // `main` rebuilds and pushes every generated board bundle
  // (`bug/main-builds-its-bundles`, #1249), so a desk that rebuilt one locally
  // to test holds nothing an agent left on the floor. `plot_worker_dirty`
  // excuses it path by path, derived from the desk's own
  // `packages/board/build.ts` — the same set `check-bundle-attributes.sh`
  // and `scripts/check-no-bundle-diff.sh` already share.
  const f = fixture('bundle');
  f.worker({ pid: DEAD, exit: 0 });

  const agree = (expected: string, dispatchWord: string, label: string) => {
    const s = f.scanState();
    const d = f.dispatchState();
    assert.equal(s.state, expected, `scan on ${label}:\n${JSON.stringify(s)}`);
    assert.equal(d.word, dispatchWord, `plot-dispatch on ${label}:\n${d.line}`);
  };

  const boardDir = path.join(f.wt, 'packages', 'board');
  const bundleDir = path.join(f.wt, 'skills', 'plot', 'scripts', 'board');
  fs.mkdirSync(boardDir, { recursive: true });
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(
    path.join(boardDir, 'build.ts'),
    "const shippedArtifact = path.join(here, '../../skills/plot/scripts/board/board-server.mjs');\n",
  );
  fs.writeFileSync(path.join(bundleDir, 'board-server.mjs'), 'original bundle\n');
  f.commitLocally('board build + bundle');
  git(f.repo, 'push', '-q', 'origin', BRANCH);

  // A REBUILT BUNDLE ALONE — the clean exit must stand.
  fs.writeFileSync(path.join(bundleDir, 'board-server.mjs'), 'rebuilt locally\n');
  agree('finished', 'finished', 'a rebuilt bundle alone');

  // A SOURCE CHANGE BESIDE IT is still unlanded work.
  f.file('feature.ts', 'export const x = 1;\n');
  agree('stalled', 'stalled', 'a source change beside the rebuilt bundle');

  f.cleanup();
});

test('worker-state: the log records the question, the marker FILE records that it stands', () => {
  // THE MARKER IS A FILE, NOT A LINE IN THE LOG, and this is the assertion that
  // pins it. The log is the ONE file guaranteed to contain the marker token
  // whenever the worker mentioned writing one — a worker's final report says
  // what it left behind — so a CONTENTS search over the worktree would answer
  // `waiting` from the report of a question that was since ANSWERED.
  //
  // Measured: a restarted worker found its own question already answered in the
  // commit above it and carried on without asking again. The log still held the
  // question, and always will; only the marker FILE was deleted.
  //
  // A file-existence check makes the log-versus-tree split automatic: the log is
  // named `.plot-worker.log`, which is not a `PLOT-BLOCKED*` file, so it is
  // never mistaken for the marker. The old contents grep had to exclude it by
  // name and could regress silently if that exclusion leaned on `.gitignore`;
  // there is no such flag to forget any more.
  const f = fixture('logvtree');
  f.worker({ pid: DEAD, exit: 0 });

  f.file('.plot-worker.log',
    'I stopped and wrote a PLOT-BLOCKED: marker asking about retry semantics.\n');
  assert.equal(f.scanState().state, 'finished',
    'a question in the LOG is history — no marker file stands');

  // A rotated `.plot-worker.log.1` is not a marker either: it does not start
  // with `PLOT-BLOCKED`. The realistic case, kept.
  f.file('.plot-worker.log.1', 'PLOT-BLOCKED: an older run asked this\n');
  assert.equal(f.scanState().state, 'finished',
    "Plot's own records are never marker files");
  f.file('.plot-worker.log.1', null);

  // The same sentence, written into a PLOT-BLOCKED* FILE, IS the question.
  f.file('PLOT-BLOCKED.md', 'PLOT-BLOCKED: which retry semantics did you want?\n');
  assert.equal(f.scanState().state, 'waiting',
    'a PLOT-BLOCKED file in the tree is a question still open');

  // A file that merely NAMES the marker in its contents is not one — the exact
  // false positive this change removes. `question.md` is a document, not a
  // PLOT-BLOCKED* file, so it is NOT `waiting`. It is an untracked file, which
  // is work on the floor, so the honest verdict is `stalled` — anything but
  // `waiting`, which is the whole point: a mention no longer stops the branch.
  f.file('PLOT-BLOCKED.md', null);
  f.file('question.md', 'PLOT-BLOCKED: which retry semantics did you want?\n');
  const mention = f.scanState().state;
  assert.notEqual(mention, 'waiting',
    'a document that merely mentions the marker does not read waiting');
  assert.equal(mention, 'stalled',
    'the mention is not a marker; the untracked doc is work on the floor');

  f.cleanup();
});

test('worker-state: an open PR outranks everything the worktree still holds', () => {
  // THE PR FACT IS A PARAMETER, supplied by the caller — the scan caches one
  // host reply per branch per run behind its `--offline` gate, plot-dispatch
  // asks per branch when a person types `--status`. Neither can be driven from
  // this fixture, whose origin is a bare local repo with no host behind it, so
  // the override is asserted where it actually lives: at the classifier.
  //
  // WORTH ASSERTING SEPARATELY rather than skipping. Work that reached review
  // has left the worker's hands, so leftover local edits mean nothing there —
  // and without this arm every branch under review with a scratch file in its
  // worktree reads `stalled`, which is most of them.
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-wstate-pr-'));
  git(d, 'init', '-q', '-b', 'main', '.');
  git(d, 'config', 'user.email', 'test@example.invalid');
  git(d, 'config', 'user.name', 'Plot Test');
  git(d, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(d, 'a.txt'), 'hi\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'init');
  fs.writeFileSync(path.join(d, '.plot-worker.pid'), `${DEAD}\n`);
  fs.writeFileSync(path.join(d, '.plot-worker.exit'), '0\n');

  const classify = (prFact: string) => execFileSync('bash', ['-c',
    `. ${JSON.stringify(shared)}; plot_worker_state ${JSON.stringify(d)} ${JSON.stringify(prFact)}`],
    { encoding: 'utf8' }).split('\t')[0];

  // Dirty AND carrying an open question — the two things that would otherwise
  // answer `stalled` and `waiting`. The PR outranks both. The marker is a FILE;
  // the dirty source file sits beside it.
  fs.writeFileSync(path.join(d, 'feature.ts'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(d, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: still wondering\n');
  assert.equal(classify(''), 'waiting', 'without the PR fact, the tree answers');
  assert.equal(classify('pr'), 'finished', 'with an open PR, the tree is moot');

  // UNANSWERABLE IS NOT A YES, and the direction is the safe one. Offline, no
  // backend, or a host returning 503 all afternoon must not manufacture the one
  // state that tells a reader to stop looking. Anything that is not the fact
  // falls through to the local signals.
  for (const notAYes of ['', '-', 'CLOSED', 'NONE', 'maybe']) {
    assert.equal(classify(notAYes), 'waiting',
      `"${notAYes}" is not an open PR and must not read as one`);
  }

  fs.rmSync(d, { recursive: true, force: true });
});

test('worker-state: the task states are added once, not once per consumer', () => {
  // WAVE 1'S STRUCTURAL ASSERTION, EXTENDED TO WAVE 2. The states could agree
  // today while the marker match or the leftover exclusion sat in two places
  // waiting to drift — which is exactly the position wave 1 started from, and
  // the reason it went first. The marker is now a FILENAME the classifier globs
  // for rather than a token it greps; the assertion is the same in spirit — the
  // match lives with the classification, and only there.
  const bodies = {
    'plot-dispatch.sh': fs.readFileSync(dispatch, 'utf8'),
    'plot-fleet-scan.sh': fs.readFileSync(scan, 'utf8'),
  };
  const code = (s: string) => s.replace(/^\s*#.*$/gm, '');
  const sharedCode = code(fs.readFileSync(shared, 'utf8'));

  assert.match(sharedCode, /PLOT-BLOCKED/,
    'the marker filename Plot globs for lives with the classification');
  assert.match(sharedCode, /tmp\[0-9\]\*/,
    'so does the editor-leftover exclusion');

  for (const [name, body] of Object.entries(bodies)) {
    assert.doesNotMatch(code(body), /PLOT-BLOCKED|TODO\\\(\(you\|human\)\\\)/,
      `${name} must ask the shared classifier for the marker, not re-derive it`);
    assert.doesNotMatch(code(body), /tmp\[0-9\]\*/,
      `${name} must not carry its own copy of the leftover exclusion`);
  }

  // The scan stays READ-ONLY over the worktree record, as wave 1 pinned. The
  // new states read the tree, and reading is all they do — a `stalled` row
  // names what is on the floor and restarts nothing. Relaunching is
  // `/plot-dispatch`'s, and Manifesto Principle 1 keeps the pulse derived.
  assert.doesNotMatch(code(bodies['plot-fleet-scan.sh']), /\.plot-worker\./,
    'the read-only scan must not touch the worker record itself');
});

test('worker-state: plot_worker_blocked answers a marker FILE, not a mention', () => {
  // THE DEFECT, ASSERTED AT THE PREDICATE ITSELF, with no PR, no upstream, and
  // no dirty-work ordering in the way. Every other assertion in this file passed
  // with the bug in place; this is the one that did not. The old classifier
  // grepped file CONTENTS for the marker token and matched the 28 tracked files
  // on `main` that document the feature, so a pristine checkout read blocked
  // before any worker ran.
  //
  // Sourced and called directly under bash — the shell both callers declare.
  const blocked = (wt: string) => {
    try {
      execFileSync('bash', ['-c',
        `. ${JSON.stringify(shared)}; plot_worker_blocked ${JSON.stringify(wt)}`]);
      return true; // exit 0 → a person is owed an answer
    } catch {
      return false; // non-zero → not blocked
    }
  };

  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-blocked-'));

  // A tree that DOCUMENTS the marker is not blocked — the exact false positive.
  fs.writeFileSync(path.join(d, 'CLAUDE.md'),
    '- **Worker command:** ... write PLOT-BLOCKED: into a file ... TODO(you) ...\n');
  fs.writeFileSync(path.join(d, 'a-brief.md'),
    'the worker writes PLOT-BLOCKED: followed by the question\n');
  assert.equal(blocked(d), false,
    'a tree that only MENTIONS the marker is not waiting on anybody');

  // A real PLOT-BLOCKED* file at the root IS blocked, and the assertion is that
  // it is FOUND — not merely that a clean tree is not blocked, which a function
  // that always returned false would also satisfy.
  fs.writeFileSync(path.join(d, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter?\n');
  assert.equal(blocked(d), true, 'a PLOT-BLOCKED file is found');

  // Any PLOT-BLOCKED* name, since the instruction does not fix one.
  fs.rmSync(path.join(d, 'PLOT-BLOCKED.md'));
  fs.writeFileSync(path.join(d, 'PLOT-BLOCKED'), 'PLOT-BLOCKED: which adapter?\n');
  assert.equal(blocked(d), true, 'a bare PLOT-BLOCKED file is found');
  fs.rmSync(path.join(d, 'PLOT-BLOCKED'));

  // Root only: a marker buried in a subdirectory is not found, mirroring the
  // decision the plan settled (prefer root over any-depth).
  fs.mkdirSync(path.join(d, 'sub'));
  fs.writeFileSync(path.join(d, 'sub', 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: buried\n');
  assert.equal(blocked(d), false, 'a marker under a subdirectory is not a root marker');

  // A missing or empty worktree path is not blocked and never errors.
  assert.equal(blocked(path.join(d, 'gone')), false, 'a missing worktree is not blocked');
  assert.equal(blocked(''), false, 'an empty worktree argument is not blocked');

  fs.rmSync(d, { recursive: true, force: true });
});

test('worker-state: a PR outranks a non-zero exit, but only about the TASK', () => {
  // THE ROW SAID "someone is on it" OVER A DELIVERED BRANCH. Measured
  // 2026-08-24 on `bug/the-agents-tab-filters-on-membership`: a worker was
  // killed (SIGTERM, exit 143) AFTER its work was complete and pushed, and PR
  // #393 was open. The board rendered `worker crashed · someone is on it` and
  // could never stop — nothing about that branch would change the exit code,
  // so the row was frozen on a claim that was false when it was written.
  //
  // The cause is structural, not a bad code: `has_pr` was consulted ONLY in
  // the `0)` arm. Every other exit code returned `failed` without ever asking
  // whether the branch had shipped. But the exit code answers a question about
  // the PROCESS, and "someone is on it" is a claim about the TASK — and those
  // two come apart exactly when a finished worker is killed.
  //
  // The fix does NOT hide the failure. `failed` is still the answer when
  // nobody can say the work landed; the PR is the one fact that outranks it,
  // and only because a PR means the work reached a reviewer.
  const f = fixture('pr-outranks');

  // Without the PR fact, a non-zero exit is `failed` — UNCHANGED. This is the
  // guard: if the fix leaked into the no-PR case it would report `finished`
  // over a genuine crash, which is the failure in the other direction.
  f.worker({ pid: DEAD, exit: 143 });
  assert.equal(rawState(f.wt, ''), 'failed',
    'with no PR, a killed worker is still a failure');
  assert.equal(rawState(f.wt, 'no'), 'failed',
    'an explicit "no PR" is still a failure');

  // With the PR fact, the TASK is finished even though the PROCESS was killed.
  assert.equal(rawState(f.wt, 'pr'), 'finished',
    'a killed worker whose branch has a PR has delivered; nobody is on it');

  // A clean exit is unaffected — the arm that already consulted the PR.
  f.worker({ pid: DEAD, exit: 0 });
  assert.equal(rawState(f.wt, 'pr'), 'finished', 'exit 0 with a PR is unchanged');

  // AND THE EXIT CODE SURVIVES. The state changes; the record does not. A
  // reader must still be able to see that this worker was killed — reporting
  // `finished` while erasing 143 would trade one false row for a silent one.
  const triple = rawTriple(f.wt, 'pr');
  f.worker({ pid: DEAD, exit: 143 });
  assert.match(rawTriple(f.wt, 'pr'), /143/,
    `the exit code is still reported alongside the state:\n${triple}`);

  f.cleanup();
});

test('worker-state: a running worker whose child works reads apart from one whose child is idle', () => {
  // ITEM 5 OF THE PLAN, and the assertion a naive implementation fails. A cue
  // that never fires and one that always fires are equally useless, so BOTH
  // arms are asserted — and the trap is the discriminator: the loop SHELL is
  // near-zero CPU in every case (it waits on its child), so an implementation
  // reading the shell's own CPU reads identical in both and passes neither.
  //
  // `plot_worker_activity` is driven directly, the one input a consumer cannot
  // vary for you — the scan only calls it beside a `running` verdict, which
  // needs a live pid this test would otherwise have to fake with `process.pid`.
  //
  // THE INTERVAL IS GENEROUS ON PURPOSE, and 0.3 was too tight. The comparison
  // is `-gt` on integer CENTISECONDS, so a busy child must be scheduled for at
  // least 10ms of CPU inside the sample to read `working`. On a developer
  // machine that is never in doubt; on a shared CI runner competing with other
  // jobs it is — measured 2026-08-25, CI failed here with `actual: 'idle'`
  // while the same test passed locally.
  //
  // The fix belongs in the test, not in the cue: shortening the production
  // default would make real workers misread, and loosening the assertion to
  // "either word" would delete the property item 5 exists to pin. A longer
  // sample costs this one test a second and asks nothing of the scan, whose
  // own default (0.4) is unchanged.
  const activity = (pid: number|undefined) => execFileSync('bash', ['-c',
    `. ${JSON.stringify(shared)}; PLOT_ACTIVITY_INTERVAL=1.5 plot_worker_activity ${pid}`,
    ], { encoding: 'utf8', timeout: 30_000 }).trim();

  // A shell with a BUSY grandchild — the child's clock advances across the
  // sample. Spawned detached so we hold its pid and reap it afterwards.
  //
  // `detached: true` PUTS THE GRANDCHILD IN OUR PROCESS GROUP, and the reaper
  // below signals the GROUP. Measured 2026-09-07: `busy.kill()` alone kills the
  // child `sh` and leaves the grandchild spinning — one escaped this suite and
  // burned a full core for 22h58m, orphaned at ppid 1, contributing to a load
  // average of 36.7 that evicted the launchd supervisor.
  const busy = spawn('sh', ['-c', 'sh -c "while :; do :; done"'], { stdio: 'ignore', detached: true });
  // A shell with an IDLE child — it sleeps, so its clock is frozen. Spawned
  // detached too: the `finally` below group-signals `-idle.pid`, which only
  // reaches the `sleep 30` grandchild when `idle` leads its own group.
  const idle = spawn('sh', ['-c', 'sleep 30'], { stdio: 'ignore', detached: true });
  try {
    assert.equal(activity(busy.pid), 'working',
      'a worker whose descendant burns CPU across the interval reads `working`');
    assert.equal(activity(idle.pid), 'idle',
      'a worker whose descendants hold a frozen clock reads `idle`');
    // THE TWO DIFFER — the property item 5 pins, stated as a property so a
    // future edit that makes both read the same word fails here directly.
    assert.notEqual(activity(busy.pid), activity(idle.pid),
      'the cue MUST fire differently for a working child than for an idle one');
  } finally {
    // THE GROUP, NOT THE PID. A negative pid signals the whole process group,
    // which is the grandchild's too — see the note on `detached` above. Wrapped
    // because a group that has already exited throws ESRCH, and a cleanup that
    // throws would mask the assertion that brought us here.
    try { process.kill(-busy.pid!, 'SIGKILL'); } catch { /* already gone */ }
    try { process.kill(-idle.pid!, 'SIGKILL'); } catch { /* already gone */ }
    busy.kill('SIGKILL');
    idle.kill('SIGKILL');
  }
});

test('worker-state: a pid with nothing to measure gets no cue, not a false idle', () => {
  // ITEM 7's companion. A cue is only ever read beside a `running` verdict,
  // where a live pid is already established — but a pid that names no process
  // with a CPU clock at all (a dead pid, or a bare pid with no descendants)
  // must say NOTHING rather than invent `idle`. The absence of a child is not
  // the presence of an idle one.
  const activity = (pid: string|number) => execFileSync('bash', ['-c',
    `. ${JSON.stringify(shared)}; PLOT_ACTIVITY_INTERVAL=0.1 plot_worker_activity ${pid}`,
    ], { encoding: 'utf8', timeout: 30_000 });

  assert.equal(activity(DEAD), '', 'a dead pid yields no cue');
  assert.equal(activity('x1'), '', 'a non-numeric pid yields no cue');
  assert.equal(activity(''), '', 'an empty pid yields no cue');
});

// ---------------------------------------------------------------------------
// AN ABSENT AGENT IS NOTICED — the wrapper lives, the agent does not
// ---------------------------------------------------------------------------
//
// THE DEFECT. The pid this fleet records is the LOOP SHELL, and `kill -0` on it
// succeeds for the whole `Worker bound` (28800 s) whether or not an agent still
// runs inside it. Measured 2026-09-11, in one session: four agents ended
// mid-slice, none failed a build, none wrote a marker, and every one reported
// `running` with a plausible quiet time. Three left 8 commits and 9 uncommitted
// files on their desks — one step from done, and all three would have been
// reaped as abandoned.
//
// Measured again 2026-09-12 while this was built, on three live wrappers: two
// held an agent process in their subtree and one held only `bash` and `sleep`.
// That third had been running twelve hours and reported `running`. Every
// recorded pid was `bash` — the loop shell, never the agent.
//
// THE READING IS EXISTENCE, NOT MOTION. `plot_worker_activity` samples CPU
// twice and asks whether the subtree MOVES; an agent blocked on a network read
// is `idle` and perfectly alive. This asks whether an agent is in the subtree
// AT ALL, which is a set-membership test over one snapshot.
//
// `PLOT_AGENT_PROCESS` NAMES WHAT TO LOOK FOR and these tests set it to
// `sleep`, so no real agent binary is needed in a fixture: the reading is about
// process TOPOLOGY and the name is the project's (Principle 5).
//
// THE GRACE IS SET TO 0 WHERE A TEST WANTS AN ANSWER NOW. A wrapper younger
// than `PLOT_AGENT_GRACE_SECONDS` is deliberately UNASKABLE — it may be forking
// its agent this instant — and every tree a test builds is milliseconds old.

/** Spawn a detached wrapper holding `child`; returns its pid. */
const spawnWrapper = (child: string) =>
  // `nohup … &` detaches it from the runner's group, and `exec` replaces the
  // shell without changing the pid — the surviving-process idiom
  // `dispatch.test.ts` records, for the reason this repo already measured:
  // a child sharing the runner's pipe keeps it open and the runner never exits.
  // `record` stamps the pid, so a teardown signals it only while it is ours.
  record(execFileSync('bash', ['-c',
    `nohup sh -c ${JSON.stringify(child)} </dev/null >/dev/null 2>&1 & echo $!`,
  ], { encoding: 'utf8', timeout: 30_000 }).trim());

/** Ask the reading about a pid; returns 0 present, 1 absent, 2 unaskable. */
function agentAlive(pid: string|number|undefined, { grace = 0, want = 'sleep' } = {}) {
  const script = `source ${JSON.stringify(wstate)}; `
    + `PLOT_AGENT_PROCESS=${JSON.stringify(want)} `
    + `PLOT_AGENT_GRACE_SECONDS=${grace} `
    + `plot_worker_agent_alive ${JSON.stringify(String(pid))}; echo $?`;
  return Number(execFileSync('bash', ['-c', script], { encoding: 'utf8', timeout: 30_000 }).trim());
}

/** The state a worktree reads, with the agent name and grace pinned. */
function stateWithAgent(wt: string, hasPr: string|number, { grace = 0, want = 'sleep' } = {}) {
  const script = `source ${JSON.stringify(wstate)}; `
    + `PLOT_AGENT_PROCESS=${JSON.stringify(want)} `
    + `PLOT_AGENT_GRACE_SECONDS=${grace} `
    + `plot_worker_state ${JSON.stringify(wt)} ${JSON.stringify(hasPr)}`;
  return execFileSync('bash', ['-c', script], { encoding: 'utf8', timeout: 30_000 })
    .split('\t')[0].trim();
}

/** The readings line, with the agent name and grace pinned. */
function readingsWithAgent(wt: string, { grace = 0, want = 'sleep' } = {}) {
  const script = `source ${JSON.stringify(wstate)}; `
    + `PLOT_AGENT_PROCESS=${JSON.stringify(want)} `
    + `PLOT_AGENT_GRACE_SECONDS=${grace} `
    + `plot_worker_readings ${JSON.stringify(wt)}`;
  return execFileSync('bash', ['-c', script], { encoding: 'utf8', timeout: 30_000 }).split('\t');
}

test('agent presence: a wrapper whose agent is gone reads ABSENT', () => {
  // THE DEFECT ITSELF. A test that only proves a DEAD wrapper reads `ended`
  // passes on the code this fixes: the wrapper here is alive and answers
  // `kill -0`, which is exactly what made four stopped agents read `running`.
  const pid = spawnWrapper('sleep 300 & exec sleep 300');
  try {
    // Nothing named `nosuchagent` is anywhere in the tree.
    assert.equal(agentAlive(pid, { want: 'nosuchagent' }), 1,
      'a wrapper with no agent under it must read absent');
    // And the wrapper really is alive — otherwise this proves nothing.
    assert.doesNotThrow(() => process.kill(Number(pid), 0),
      'precondition: the wrapper answers kill -0');
  } finally {
    signalOwn(pid, 'SIGTERM');
  }
});

test('agent presence: a live agent still reads PRESENT', () => {
  // THE FALSE-POSITIVE ARM, and without it "always report absent" passes every
  // other test in this block and takes the fleet down.
  const pid = spawnWrapper('sleep 300 & exec sleep 300');
  try {
    assert.equal(agentAlive(pid), 0, 'an agent in the subtree must read present');
  } finally {
    signalOwn(pid, 'SIGTERM');
  }
});

test('agent presence: an agent TWO levels down counts', () => {
  // THE DEPTH ARM. The loop forks the agent, which forks its own tools —
  // measured 2026-09-12, a healthy agent sat THREE levels below the recorded
  // pid (`sh` → `bash` → `bash` → agent). A `pgrep -P` at depth 1 passes every
  // test above and fails in production, which is the real shape.
  const pid = spawnWrapper('sh -c "sleep 300 & exec sleep 300" & exec sleep 300');
  try {
    assert.equal(agentAlive(pid, { want: 'sleep' }), 0,
      'a grandchild agent must count');
  } finally {
    signalOwn(pid, 'SIGTERM');
  }
});

test('agent presence: the ROOT is excluded — a wrapper named like the agent is not one', () => {
  // The recorded pid is the loop shell by construction: measured 2026-09-12,
  // every recorded pid on this machine was `bash`. So a root match could only
  // ever be a false positive, and a tree whose ONLY match is the root reads
  // absent.
  const pid = spawnWrapper('exec sleep 300');
  try {
    assert.equal(agentAlive(pid, { want: 'sleep' }), 1,
      'the root itself must not satisfy the reading');
  } finally {
    signalOwn(pid, 'SIGTERM');
  }
});

test('agent presence: a pid nothing holds is UNASKABLE, never absent', () => {
  // ABSENT IS NOT FALSE. A failure to observe is not evidence of something to
  // see, and `2` is what the callers resolve to today's behaviour.
  assert.equal(agentAlive(DEAD), 2, 'a pid naming no process cannot be asked');
  assert.equal(agentAlive('x1'), 2, 'a non-numeric pid cannot be asked');
  assert.equal(agentAlive(''), 2, 'an empty pid cannot be asked');
});

test('agent presence: a wrapper younger than the grace is UNASKABLE', () => {
  // THE STARTUP WINDOW, and it is a measurement rather than a worry: `kill -0`
  // succeeds the instant the wrapper exists and the agent is forked some time
  // after — 37 to 237 ms for a trivial child on 2026-09-12, and a real agent
  // boots in seconds. A reading taken inside it sees a STARTING worker, and
  // acting on that hands its desk away as it boots.
  const pid = spawnWrapper('exec sleep 300');
  try {
    assert.equal(agentAlive(pid, { grace: 3600, want: 'nosuchagent' }), 2,
      'a young wrapper may be forking its agent right now');
    // The SAME tree, asked without the grace, is a definite absence. This is
    // what proves the guard is the grace and not a broken reading.
    assert.equal(agentAlive(pid, { grace: 0, want: 'nosuchagent' }), 1,
      'and with no grace the absence is definite');
  } finally {
    signalOwn(pid, 'SIGTERM');
  }
});

test('worker-state: an orphaned wrapper is classified by the DESK, not the process', () => {
  // WHERE THE FIX LANDS. The wrapper has not exited, so it has written no exit
  // file and the process has nothing left to say — the desk is the only thing
  // left to read. Measured 2026-09-11, three of four such desks held work one
  // step from done, so `ended` would have said the run was over when the WORK
  // was one push from done.
  const f = fixture('orphaned');
  // A wrapper that HOLDS a child, so one tree answers both arms: `nosuchagent`
  // finds nothing and is a definite absence, `sleep` finds the child and is a
  // live agent. Asking the same tree both ways is what proves the classification
  // turns on the READING rather than on the desk having changed.
  const pid = spawnWrapper('sleep 300 & exec sleep 300');
  try {
    fs.writeFileSync(path.join(f.wt, '.plot-worker.pid'), String(pid));
    // A DESK PLOT LAUNCHED A WORKER INTO. The agent question is asked only
    // where `.plot-worker.wrapper.pid` stands, because only the wrapper writes
    // it — a recorded pid without one was never started by `start_worker`, and
    // Plot has no grounds to expect an agent beneath a passer-by. Measured in
    // CI 2026-09-12: a desk whose pid was the test runner read `finished`.
    fs.writeFileSync(path.join(f.wt, '.plot-worker.wrapper.pid'), String(pid));

    // A desk holding unlanded work: `stalled`, which is what the plan names.
    fs.writeFileSync(path.join(f.wt, 'unfinished.txt'), 'work\n');
    assert.equal(stateWithAgent(f.wt, 0, { want: 'nosuchagent' }), 'stalled',
      'an orphaned wrapper over uncommitted work is stalled, never running');

    // A marker outranks dirtiness, the order `taskState` already fixes.
    fs.writeFileSync(path.join(f.wt, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: q\n');
    assert.equal(stateWithAgent(f.wt, 0, { want: 'nosuchagent' }), 'waiting',
      'a marker outranks a dirty desk');
    fs.rmSync(path.join(f.wt, 'PLOT-BLOCKED.md'));

    // A PR outranks everything: the work left the worker's hands.
    assert.equal(stateWithAgent(f.wt, 'pr', { want: 'nosuchagent' }), 'finished',
      'a PR outranks leftover local edits');

    // AND THE SAME DESK WITH A LIVE AGENT IS STILL RUNNING. Without this the
    // block proves only that something changed, not that it changed correctly.
    assert.equal(stateWithAgent(f.wt, 0, { want: 'sleep' }), 'running',
      'a live agent on the same desk still reads running');
  } finally {
    signalOwn(pid, 'SIGTERM');
    f.cleanup?.();
  }
});

test('worker-readings: the liveness field says `orphaned`, and the rule agrees', () => {
  // THE FIELD IS WHERE THE READING BELONGS. `stale` set the precedent — the pid
  // exists and is not our worker — and this is the same kind of fact: the pid
  // exists and our worker is no longer inside it. A private branch inside
  // `plot_worker_state` would put it where the domain rule cannot see it, and
  // the corpus test compares the two.
  const f = fixture('readings');
  const pid = spawnWrapper('sleep 300 & exec sleep 300');
  try {
    fs.writeFileSync(path.join(f.wt, '.plot-worker.pid'), String(pid));
    fs.writeFileSync(path.join(f.wt, '.plot-worker.wrapper.pid'), String(pid));
    fs.writeFileSync(path.join(f.wt, 'unfinished.txt'), 'work\n');

    const orphaned = readingsWithAgent(f.wt, { want: 'nosuchagent' });
    assert.equal(orphaned[2], 'orphaned', `liveness must say orphaned: ${orphaned.join('|')}`);

    const live = readingsWithAgent(f.wt, { want: 'sleep' });
    assert.equal(live[2], 'live', `a live agent must say live: ${live.join('|')}`);
  } finally {
    signalOwn(pid, 'SIGTERM');
    f.cleanup?.();
  }
});

test('worker-state: a desk Plot never launched a worker into is not asked about its agent', () => {
  // THE GATE, AND CI FOUND IT. `plot_worker_state` is called on desks whose
  // `.plot-worker.pid` Plot never wrote — a hand-made checkout, or a fixture
  // recording a pid by hand. For those the question *is an agent running under
  // this pid?* is malformed: Plot has no grounds to expect one, and asking
  // reinterprets every passer-by pid as an orphaned wrapper.
  //
  // Measured 2026-09-12 in CI: `--status` reported `finished` for a desk whose
  // recorded pid was the TEST RUNNER — alive 1436 s with no agent beneath it.
  // The grace window cannot catch that, because the process is old.
  //
  // `.plot-worker.wrapper.pid` IS THE PROOF, because only the wrapper writes
  // it. The manifest was tried first and defeated the detection outright — the
  // one genuinely orphaned desk on this machine carries none, its registry
  // having moved — so the gate would have excluded exactly the population the
  // reading exists to serve.
  const f = fixture('unlaunched');
  const pid = spawnWrapper('exec sleep 300');
  try {
    // A live pid with no agent under it, and nothing saying Plot started it.
    fs.writeFileSync(path.join(f.wt, '.plot-worker.pid'), String(pid));
    fs.writeFileSync(path.join(f.wt, 'unfinished.txt'), 'work\n');
    assert.equal(stateWithAgent(f.wt, 0, { want: 'nosuchagent' }), 'running',
      'without a wrapper file the pid is trusted, exactly as before this reading');

    // The SAME tree, once the wrapper's own file stands, is asked and answers.
    // One fixture, both arms: this is what proves the gate is the file rather
    // than something else about the desk.
    fs.writeFileSync(path.join(f.wt, '.plot-worker.wrapper.pid'), String(pid));
    assert.equal(stateWithAgent(f.wt, 0, { want: 'nosuchagent' }), 'stalled',
      'a desk Plot launched a worker into is asked, and its orphan is seen');
  } finally {
    signalOwn(pid, 'SIGTERM');
    f.cleanup?.();
  }
});

// THE MANIFEST LOOKUP, ASKED FROM INSIDE A DESK — #1086.
//
// `plot_manifest_for_worktree` derived its directory as the desk's
// `--show-toplevel`/.plot/agents. A linked worktree IS a git working tree, so
// that answers the DESK and not the main checkout, and the lookup read a
// directory that does not exist. Every worker-state reading taken from inside a
// dispatched desk therefore read its agent as unregistered — and the comment on
// the function claimed the opposite, which is why it survived.
//
// THE `cd` HAPPENS BEFORE THE `source`, AND THAT IS THE TEST. The old code only
// misbehaves when `--show-toplevel` answers the desk, which it does only when
// git is asked from inside one. A `git -C` added here would ask about the desk
// from the main checkout and the bug would not reproduce.

/** Writes the manifest the dispatcher writes, naming one desk. */
function plantManifest(
  dir: string,
  worktree: string,
  { name = 'agent.json', pid, started }: { name?: string; pid?: number; started?: string } = {},
) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  const fields = [`  "worktree": "${worktree}"`];
  if (pid !== undefined) fields.push(`  "pid": "${pid}"`);
  if (started !== undefined) fields.push(`  "startedAt": "${started}"`);
  fs.writeFileSync(file, `{\n${fields.join(',\n')}\n}\n`);
  return file;
}

/**
 * Ask `plot_manifest_for_worktree` for a desk, with the cwd INSIDE that desk.
 *
 * `PLOT_MANIFEST_DIR` is cleared, because a caller-set value is the arm that
 * already worked and the derivation is the subject. The exit code is reported
 * rather than thrown on: *no manifest* is an answer this function gives.
 */
/**
 * The same file, whichever form each side names it in.
 *
 * The lookup composes its directory from `pwd -P`, so it answers a PHYSICAL
 * path, while a fixture built with `path.join` holds the logical one. On macOS
 * `/var` is a symlink to `/private/var` and the two differ for every temp
 * fixture — the same asymmetry the lookup itself has to match across, so the
 * assertion resolves rather than requiring one form.
 */
function sameFile(actual: string, expected: string, message: string) {
  assert.equal(fs.realpathSync(actual), fs.realpathSync(expected), message);
}

function askFromInside(desk: string, env: NodeJS.ProcessEnv = {}) {
  // `PLOT_REPO_ROOT` IS SCRUBBED, not blanked. `plot-config.sh` prefers an
  // exported one over asking git, and the launchd supervisor sets it so it
  // travels supervisor -> dispatcher -> wrapper -> loop -> any suite a worker
  // runs: a run inside a worker read THIS repository's config for a fixture's
  // desk, and the registry case passed for the wrong reason. The `delete`
  // follows the caller's spread, which is the idiom
  // `sandbox-scrubs-repo-root.test.ts` gates.
  const sandboxEnv: NodeJS.ProcessEnv = { ...process.env, PLOT_MANIFEST_DIR: '', ...env };
  delete sandboxEnv.PLOT_REPO_ROOT;
  const out = execFileSync('bash', ['-c',
    'cd "$1" || exit 9\n' +
    '. "$2"\n' +
    'plot_manifest_for_worktree "$1" || exit 1\n',
    'bash', desk, shared],
    {
      encoding: 'utf8',
      env: sandboxEnv,
      cwd: desk,
      timeout: 60_000,
    });
  return out.trim();
}

test('worker-state: the manifest lookup finds a desk\'s manifest from INSIDE the desk', () => {
  const f = fixture('manifest-desk');
  try {
    // The manifest sits where the dispatcher puts it: the MAIN checkout's
    // `.plot/agents/`. The desk has no such directory, which is the point.
    const dir = path.join(f.repo, '.plot', 'agents');
    const file = plantManifest(dir, f.wt);
    assert.ok(!fs.existsSync(path.join(f.wt, '.plot', 'agents')),
      'the desk must NOT hold a registry of its own, or the old derivation would pass');

    sameFile(askFromInside(f.wt), file,
      'the lookup must resolve the main checkout through --git-common-dir, not the desk');
  } finally {
    f.cleanup();
  }
});

test('worker-state: the manifest lookup reads the `Agent registry` key', () => {
  const f = fixture('manifest-registry');
  try {
    // OUTSIDE BOTH CHECKOUTS, so no fallback can reach it by accident: a
    // registry inside the repo would also be found by the default `.plot/agents`.
    const registry = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-registry-'));
    const file = plantManifest(registry, f.wt);
    fs.appendFileSync(path.join(f.repo, 'CLAUDE.md'),
      `- **Agent registry:** ${registry}\n`);
    assert.ok(!fs.existsSync(path.join(f.repo, '.plot', 'agents')),
      'the default directory must not exist, or the key would not be the reason');

    try {
      sameFile(askFromInside(f.wt), file,
        'a configured registry must be read, from inside the desk as from the checkout');
    } finally {
      fs.rmSync(registry, { recursive: true, force: true });
    }
  } finally {
    f.cleanup();
  }
});

test('worker-state: TWO manifests naming one desk answer `several`, not the first', () => {
  const f = fixture('manifest-several');
  try {
    // Two agents on one desk is an estate DEFECT. Returning the first hides it,
    // so the lookup declines — the answer `deskManifest` gives as `several`, and
    // the one every caller in this slice reads as *no manifest*.
    const dir = path.join(f.repo, '.plot', 'agents');
    plantManifest(dir, f.wt, { name: 'one.json' });
    plantManifest(dir, f.wt, { name: 'two.json' });

    // The EXIT CODE is the contract, not the message: `execFileSync` words its
    // error differently across Node versions, and `1` is what the callers read.
    assert.throws(
      () => askFromInside(f.wt),
      (err) => execFailure(err).status === 1,
      'two manifests on one desk must not resolve to either of them',
    );
  } finally {
    f.cleanup();
  }
});

test('worker-state: a manifest naming a SYMLINKED desk is found by the real path', () => {
  const f = fixture('manifest-symlink');
  try {
    // The dispatcher records a resolved path and git may report either, but a
    // manifest may have been written against a symlinked one. Both sides carry
    // both forms, so either matches either. An explicit symlink, because
    // /tmp-against-/private/tmp is macOS's gift and CI runs Linux.
    const link = path.join(path.dirname(f.wt), 'desk-link');
    fs.symlinkSync(f.wt, link);
    const dir = path.join(f.repo, '.plot', 'agents');
    const file = plantManifest(dir, link);

    sameFile(askFromInside(f.wt), file,
      "a manifest naming the symlink must be found when asked by the desk's real path");
  } finally {
    f.cleanup();
  }
});
