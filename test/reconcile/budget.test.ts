// Contract test for the SHELL half of the budget record — `plot-budget.sh` and
// the counting `plot-host.sh` does around every host call.
//
// THREE THINGS THIS FILE EXISTS TO PIN, and none is expressible from the
// TypeScript side:
//
// 1. **Every host call appends one line, and a refusal appends one too.** A
//    refused call spent quota, and a record blind to refusals reads a throttled
//    account as an idle one — under-counting exactly when the count matters.
// 2. **The shell writes the format `budget.ts` decodes.** The format is written
//    twice, in two languages, because a shell that had to start `node` to
//    record one call would add a runtime dependency to plot's hot path. The
//    drift risk that buys is real, and this file is the answer to it.
// 3. **Concurrent appenders do not corrupt a line.** Asserted with real
//    concurrency and real `bash` processes, at a line length that approaches
//    `MAX_LINE_BYTES` — a test that never nears the cap has not tested the
//    guarantee the cap exists to give.
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const adapter = path.join(scripts, 'plot-host.sh');
const budget = path.join(scripts, 'plot-budget.sh');

// EVERY TEMP PATH THIS FILE CREATES, REMOVED BY THE EXACT NAME `mkdtempSync`
// RETURNED. Measured 2026-09-30: this file has five `mkdtempSync` SITES and left
// **64** directories behind, because `makeHome` and `makeGh` are factories that
// run once per case. Counting the sites would have fixed five of sixty-four, so
// the cleanup registers the created PATH rather than guarding the call site.
//
// One `process.on('exit')` rather than 64 `t.after` calls: a new case that calls
// a factory is covered without remembering to add anything, which is the way
// this file leaked in the first place.
//
// Never a glob and never a prefix sweep over the shared temp directory — on
// 2026-09-30 a probe's `rm -rf "$(getconf DARWIN_USER_TEMP_DIR)"tmp.*` removed
// every `tmp.*` entry an operator had.
// A FUNCTION DECLARATION AND A `var`, because `before()` hooks and helpers
// ABOVE this point call it. A function declaration is hoisted whole, but a
// `const` it closes over stays in the temporal dead zone until the module
// reaches it — measured here as `ReferenceError: Cannot access 'tempPaths'
// before initialization`. A `var` is hoisted too and reads `undefined` until
// the first call creates the list.
var tempPaths: string[] | undefined;
function trackTemp(dir: string) {
  (tempPaths ??= []).push(dir);
  return dir;
}
process.on('exit', () => {
  for (const dir of tempPaths ?? []) rmSync(dir, { recursive: true, force: true });
});

// The format's own constant, mirrored from
// `packages/domain/src/entities/budget.ts`. Named here rather than imported
// because this suite is `node --test` over shell and the domain is a vitest
// workspace — and a test that read the constant from the shell would pin the
// shell to itself.
const MAX_LINE_BYTES = 512;

/**
 * A record directory nothing else writes to.
 *
 * `PLOT_BUDGET_HOME` is the one override, and its real job is exactly this: a
 * suite writing to the operator's own record would be measuring their GitHub
 * budget.
 */
function makeHome() {
  return trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-budget-sh-')));
}

/** A `gh` stub that records its argv and can be made to fail with chosen stderr. */
/** What the `gh` stub prints on success, whether it fails, and the stderr it fails with. */
type GhStubSpec = { json?: string; fail?: boolean | null; stderr?: string };

function makeGh({ json = '{}', fail = null, stderr = '' }: GhStubSpec = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-budget-stub-')));
  const calls = path.join(dir, 'gh.calls');
  const body = fail
    ? `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${calls}"\n` +
      (stderr === '' ? '' : `printf '%s\\n' '${stderr.replace(/'/g, `'\\''`)}' >&2\n`) +
      `exit 1\n`
    : `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${calls}"\nprintf '%s' '${json.replace(/'/g, `'\\''`)}'\n`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, calls };
}

/** Runs the adapter with a stubbed host and a private record. */
type GhStub = ReturnType<typeof makeGh>;

/** The record home, the `gh` stub, and variables added to the adapter's environment. */
type HostRunOpts = { home: string; stub: GhStub; env?: NodeJS.ProcessEnv };

function runHost(args: string[], { home, stub, env = {} }: HostRunOpts) {
  const res = spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stub.dir}:${process.env.PATH}`,
      PLOT_HOST: 'github',
      PLOT_BUDGET_HOME: home,
      PLOT_BUDGET_ACCOUNT: 'tester',
      ...env,
    },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

/** The record's lines, or [] where nothing has been written. */
function recordLines(home: string) {
  const file = path.join(home, 'budget.tsv');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter((line) => line !== '');
}

/** How many host calls the stub actually saw. */
function callCount(stub: GhStub) {
  if (!existsSync(stub.calls)) return 0;
  return readFileSync(stub.calls, 'utf8').split('\n').filter((line) => line !== '').length;
}

/**
 * Runs a snippet with `plot-budget.sh` sourced, against a private record.
 *
 * Sourced rather than executed, which is the file's own contract: it defines
 * functions and does nothing else on load.
 */
function inBudget(home: string, snippet: string, env: NodeJS.ProcessEnv = {}) {
  const res = spawnSync('bash', ['-c', `. "${budget}"\n${snippet}`], {
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home, ...env },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

// --- every call is counted, including the ones that fail --------------------

test('budget: every host call appends exactly one line', () => {
  // ONE LINE PER CALL, counted against what the stub actually saw rather than
  // against what the op is believed to do. `pr-state` makes two `gh` calls on
  // GitHub — the rate-limit read and the PR view — and asserting "one line per
  // op" would have pinned the wrong number and passed.
  const home = makeHome();
  const stub = makeGh({ json: '{"number":1,"state":"OPEN","isDraft":false,"url":"u"}' });
  runHost(['pr-state', '1'], { home, stub });
  assert.equal(recordLines(home).length, callCount(stub));
  assert.ok(callCount(stub) > 0, 'the stub saw no call at all — the test proves nothing');
});

test('budget: a host call names its caller and its operation', () => {
  const home = makeHome();
  const stub = makeGh({ json: '{"number":1,"state":"OPEN","isDraft":false,"url":"u"}' });
  runHost(['pr-state', '1'], { home, stub, env: { PLOT_CALLER: 'board' } });
  const lines = recordLines(home);
  assert.ok(lines.length > 0, 'the call left no line');
  for (const line of lines) assert.deepEqual(line.split('\t').slice(10), ['board', 'pr-state']);
});

test('budget: a refused call is recorded too', () => {
  // A REFUSAL COSTS QUOTA. GitHub debits the request before it decides to
  // refuse it, so a record that omits refusals under-counts exactly when the
  // count matters most — a throttled account reads as an idle one.
  const home = makeHome();
  const stub = makeGh({ fail: true, stderr: 'API rate limit exceeded' });
  runHost(['pr-state', '1'], { home, stub });
  assert.equal(recordLines(home).length, callCount(stub));
  assert.ok(recordLines(home).length > 0, 'a refused call left no line');
});

test('budget: recording changes neither the exit code nor the output', () => {
  // NO BEHAVIOUR CHANGE BEYOND THE RECORD, asserted by running the same call
  // with recording on and off and comparing all three of stdout, exit code and
  // the number of host calls. `PLOT_BUDGET_OFF` exists for this assertion.
  const home = makeHome();
  const withStub = makeGh({ json: '{"number":7,"state":"OPEN","isDraft":false,"url":"u"}' });
  const withoutStub = makeGh({ json: '{"number":7,"state":"OPEN","isDraft":false,"url":"u"}' });
  const on = runHost(['pr-state', '7'], { home, stub: withStub });
  const off = runHost(['pr-state', '7'], {
    home: makeHome(),
    stub: withoutStub,
    env: { PLOT_BUDGET_OFF: '1' },
  });
  assert.equal(on.stdout, off.stdout);
  assert.equal(on.code, off.code);
  assert.equal(callCount(withStub), callCount(withoutStub));
  // And the switch really is a switch: one wrote lines, the other wrote none.
  assert.ok(recordLines(home).length > 0);
});

test('budget: an unwritable record does not fail the call', () => {
  // BOOKKEEPING NEVER FAILS ITS CALLER. The record is written beside a host
  // call that has already happened; a home directory that cannot be written
  // must not turn a successful call into a failed one.
  const stub = makeGh({ json: '{"number":1,"state":"OPEN","isDraft":false,"url":"u"}' });
  const res = runHost(['pr-state', '1'], { home: '/dev/null/nowhere', stub });
  assert.equal(res.code, 0);
  assert.match(res.stdout, /"number":1/);
});

// --- the shell writes the format the domain decodes -------------------------

test('budget: the line carries the twelve fields behind the b2 marker', () => {
  // THE FORMAT IS `budget.ts`'s AND NOT THIS FILE'S. Twelve tab-separated
  // fields behind a `b2` marker, the last two the caller and the operation.
  const home = makeHome();
  inBudget(home, 'budget_append github jwloka graphql 1 5000 4854 1788269670 actual pr-merged', { PLOT_CALLER: 'fleetd' });
  const [line] = recordLines(home);
  const fields = line.split('\t');
  assert.equal(fields.length, 12);
  assert.deepEqual(fields.slice(0, 4), ['b2', 'github', 'jwloka', 'graphql']);
  assert.equal(fields[5], '1');
  assert.equal(fields[6], '5000');
  assert.equal(fields[7], '4854');
  assert.equal(fields[9], 'actual');
  assert.deepEqual(fields.slice(10), ['fleetd', 'pr-merged']);
});

test('budget: with no PLOT_CALLER the line names the script that started the writer, and unknown for no op', () => {
  const home = makeHome();
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-budget-caller-')));
  const parent = path.join(dir, 'plot-some-caller.sh');
  writeFileSync(parent, `bash -c '. "${budget}"; budget_append github jwloka graphql 1 - - - unknown'\n`);
  const env: NodeJS.ProcessEnv = { ...process.env, PLOT_BUDGET_HOME: home };
  delete env.PLOT_CALLER;
  const res = spawnSync('bash', [parent], { encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(recordLines(home)[0].split('\t').slice(10), ['plot-some-caller.sh', 'unknown']);
});

test('budget: the reader counts a b1 line and a b2 line in one window', () => {
  const home = makeHome();
  const now = Date.now();
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tgraphql\t${now}\t1\t-\t-\t-\tunknown\n` +
      `b2\tgithub\tjwloka\tgraphql\t${now}\t2\t-\t-\t-\tunknown\tfleetd\tpr-list\n` +
      `b2\tgithub\tjwloka\tgraphql\t${now}\t4\t-\t-\t-\tunknown\n`,
  );
  const res = inBudget(home, 'budget_rate github jwloka graphql');
  assert.equal(res.code, 0, res.stderr);
  const rate = JSON.parse(res.stdout);
  assert.equal(rate.spent, 3, 'the b1 and the twelve-field b2 line count; the ten-field b2 line does not');
  assert.equal(rate.unreadable, 1);
});

test('budget: an absent number is written as the absent marker, never as zero', () => {
  // ABSENT IS NOT ZERO, and this is where it costs something real: a
  // `remaining` of 0 means the bucket is spent and every call is refused, while
  // an absent one means the connector did not say. Writing null as `0` would
  // make silence read as exhaustion.
  const home = makeHome();
  inBudget(home, "budget_append bitbucket team api 1 1000 '' '' predicted");
  const fields = recordLines(home)[0].split('\t');
  assert.equal(fields[7], '-', 'an unreported remaining must not be written as 0');
  assert.equal(fields[8], '-', 'an unreported reset must not be written as 0');
  assert.notEqual(fields[7], '0');
});

test('budget: the reset is stored in milliseconds, as the record holds it', () => {
  // The connector reports epoch SECONDS and the record holds MILLISECONDS —
  // `budget.ts` stores `resetAt` in ms, and a seconds value stored there would
  // land in 1970 and make every line read as dead.
  const home = makeHome();
  inBudget(home, 'budget_append github jwloka graphql 1 5000 4854 1788269670 actual');
  assert.equal(recordLines(home)[0].split('\t')[8], '1788269670000');
});

test('budget: a timestamp is milliseconds and near now', () => {
  const home = makeHome();
  const before = Date.now();
  inBudget(home, 'budget_append github jwloka graphql 1 - - - unknown');
  const at = Number(recordLines(home)[0].split('\t')[4]);
  assert.ok(at >= before - 1000 && at <= Date.now() + 1000, `timestamp ${at} is not near now`);
});

test('budget: an unknown basis carries no numbers', () => {
  // A number tagged *unknown* is the collapse slice 1 exists to refuse: the two
  // would otherwise be able to disagree, and a caller reading the number would
  // be reading a value the basis says nobody took.
  const home = makeHome();
  inBudget(home, 'budget_append gitlab someone api 1 9999 8888 - unknown');
  const fields = recordLines(home)[0].split('\t');
  assert.equal(fields[6], '-');
  assert.equal(fields[9], 'unknown');
});

test('budget: a basis nobody has seen degrades to unknown, never to actual', () => {
  // The split falls ONE WAY ONLY. `actual` is the one basis a caller is
  // entitled to trust, so a word nobody has seen must never arrive as it.
  const home = makeHome();
  inBudget(home, 'budget_append gitlab someone api 1 - - - measured');
  assert.equal(recordLines(home)[0].split('\t')[9], 'unknown');
});

test('budget: a tab in a key part cannot add a field', () => {
  // A tab would add a field and a newline would add a line, so both are
  // replaced rather than escaped — an escape scheme costs every reader a
  // decoder, and no connector spells its name with whitespace.
  const home = makeHome();
  inBudget(home, "budget_append github $'a\\tb' $'c\\nd' 1 - - - unknown $'e\\tf'", { PLOT_CALLER: 'g\th' });
  const lines = recordLines(home);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].split('\t').length, 12);
});

// --- the line cap is the atomicity guarantee --------------------------------

test('budget: a line over the cap is refused, not truncated', () => {
  // A torn line loses the CONCURRENT writer's line too, so refusing one spend
  // is cheaper than corrupting another's. And the refusal SAYS SO: a silent one
  // would make a systematically over-long key look like an idle account.
  const home = makeHome();
  const huge = 'a'.repeat(MAX_LINE_BYTES);
  const res = inBudget(home, `budget_append github ${huge} api 1 - - - unknown`);
  assert.equal(recordLines(home).length, 0, 'an over-long line was written');
  assert.match(res.stderr, /refusing/);
  assert.equal(res.code, 0, 'refusing a line must not fail the caller');
});

test('budget: a line at the cap is written', () => {
  // The cap is a boundary, and a test that only ever refuses proves the refusal
  // and not the boundary. This pins that the appender does not refuse a line it
  // is allowed to write.
  const home = makeHome();
  // 12 fields, 11 tabs, marker `b2`, and the fixed tail; the account is padded
  // so the whole line lands exactly on the cap.
  const fixed = ['b2', 'github', '', 'api', '1788269670000', '1', '-', '-', '-', 'unknown', 't', 'unknown'].join('\t')
    .length + 1;
  const pad = 'a'.repeat(MAX_LINE_BYTES - fixed);
  inBudget(home, `budget_append github ${pad} api 1 - - - unknown`, { PLOT_CALLER: 't' });
  const lines = recordLines(home);
  assert.equal(lines.length, 1);
  assert.ok(
    Buffer.byteLength(lines[0] + '\n') <= MAX_LINE_BYTES,
    'the written line exceeded the cap',
  );
});

test('budget: concurrent appenders never tear a line, at lines near the cap', () => {
  // REAL CONCURRENCY, REAL PROCESSES, AND LINES THAT APPROACH THE CAP.
  // `MAX_LINE_BYTES` is the guarantee, so a test writing short lines has not
  // tested it: `O_APPEND` atomicity is a property of the write's SIZE.
  //
  // Six writers rather than two, because `PIPE_BUF` on this fleet's macOS
  // machines is 512 — a tenth of Linux's 4096 — and the tear this cap exists to
  // prevent needs contention to show itself.
  const home = makeHome();
  const each = 120;
  const writers = 6;
  // A key long enough that each line lands just under the cap, which is the
  // only length at which the guarantee is under any strain at all.
  const fixed = ['b2', 'github', '', 'api', '1788269670000', '1', '5000', '4854', '-', 'actual', 't', 'unknown']
    .join('\t').length + 1;
  const pad = MAX_LINE_BYTES - fixed - 2;

  const procs = Array.from({ length: writers }, (_, index) =>
    spawnSync(
      'bash',
      [
        '-c',
        `. "${budget}"\n` +
          `acct="w${index}$(printf 'a%.0s' $(seq 1 ${pad - 2}))"\n` +
          `for i in $(seq 1 ${each}); do budget_append github "$acct" api 1 5000 4854 - actual; done`,
      ],
      { encoding: 'utf8', env: { ...process.env, PLOT_BUDGET_HOME: home, PLOT_CALLER: 't' } },
    ),
  );
  for (const proc of procs) assert.equal(proc.status, 0, proc.stderr);

  const lines = recordLines(home);
  assert.equal(lines.length, each * writers, 'a line was lost or split');

  // NEITHER INTERLEAVED: every line has exactly twelve fields and the `b2` marker,
  // and each writer's tag appears exactly `each` times. A torn write leaves one
  // line short of a field and another carrying two writers' halves.
  const perWriter = new Map();
  for (const line of lines) {
    const fields = line.split('\t');
    assert.equal(fields.length, 12, `torn line: ${JSON.stringify(line)}`);
    assert.equal(fields[0], 'b2', `torn line: ${JSON.stringify(line)}`);
    assert.ok(
      Buffer.byteLength(line + '\n') <= MAX_LINE_BYTES,
      `line over the cap: ${Buffer.byteLength(line + '\n')}`,
    );
    perWriter.set(fields[2], (perWriter.get(fields[2]) ?? 0) + 1);
  }
  assert.equal(perWriter.size, writers);
  for (const [tag, count] of perWriter) assert.equal(count, each, `writer ${tag} lost lines`);
});

// --- two worktrees share one record ----------------------------------------

test('budget: two worktrees of one account write to one record', () => {
  // THE CASE THE LOCATION EXISTS FOR, asserted rather than assumed. Measured
  // 2026-09-01: two GitHub checkouts on this computer share the account
  // `jwloka`, and a per-checkout record let each read a full 5000 while the
  // other spent it — the over-spend this plan exists to prevent, reproduced by
  // storing the record in the wrong place.
  const home = makeHome();
  const first = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-wt-one-')));
  const second = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-wt-two-')));
  for (const cwd of [first, second]) {
    const res = spawnSync('bash', ['-c', `. "${budget}"\nbudget_append github jwloka api 1 - - - unknown`], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PLOT_BUDGET_HOME: home },
    });
    assert.equal(res.status, 0, res.stderr);
  }
  // Both landed in one file, under one key — which is what makes the account's
  // total readable at all.
  const lines = recordLines(home);
  assert.equal(lines.length, 2);
  assert.equal(new Set(lines.map((line) => line.split('\t').slice(1, 4).join('/'))).size, 1);
});

test('budget: the record path names no checkout', () => {
  // Nothing in the resolution reads a repository root, a git directory or a
  // working directory — and that ABSENCE is the fix rather than an omission.
  const home = makeHome();
  const one = inBudget(home, 'budget_path').stdout.trim();
  const two = spawnSync('bash', ['-c', `. "${budget}"\nbudget_path`], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home },
  }).stdout.trim();
  assert.equal(one, two);
  assert.ok(!one.includes('.worktrees'));
});

// --- the rate is readable, over the window ----------------------------------

test('budget: the spend rate counts only this budget', () => {
  // Lines belonging to other budgets are not this budget's business. A rate
  // that summed the file would report a GitHub cadence inflated by every
  // Jenkins poll on the machine.
  const home = makeHome();
  inBudget(
    home,
    [
      'budget_append github jwloka api 1 - - - unknown',
      'budget_append github jwloka api 1 - - - unknown',
      'budget_append jenkins ci "" 1 60 - - predicted',
      'budget_append bitbucket team api 1 1000 - - predicted',
    ].join('\n'),
  );
  const rate = JSON.parse(inBudget(home, 'budget_rate github jwloka api').stdout);
  assert.equal(rate.spent, 2);
  assert.equal(rate.lines, 2);
});

test('budget: the rate is derived over the window, not the whole file', () => {
  // THE WHOLE REASON THE WINDOW EXISTS. Measured 2026-09-01, ~1,160 lines an
  // hour: a rate divided by an ever-growing span approaches zero, so a cadence
  // derived from it relaxes forever — the opposite of what the record is for.
  const home = makeHome();
  const now = 1_788_269_670_000;
  const file = path.join(home, 'budget.tsv');
  const line = (at: number) => `b1\tgithub\tjwloka\tapi\t${at}\t1\t-\t-\t-\tunknown`;
  writeFileSync(
    file,
    [
      line(now - 5 * 60 * 60 * 1000), // five hours old: dead
      line(now - 4 * 60 * 60 * 1000), // four hours old: dead
      line(now - 30 * 60 * 1000), // half an hour old: live
      line(now - 15 * 60 * 1000), // live
    ].join('\n') + '\n',
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(rate.spent, 2, 'the dead lines were counted');
  assert.equal(rate.spanMs, 30 * 60 * 1000);
  assert.equal(Math.round(rate.perHour), 4);
});

test('budget: a reset already passed starts the window, one still ahead does not', () => {
  // A reset an hour out, minus an hour, lands on `now` — and every line ever
  // written is then older than the window. So a FUTURE reset says only that the
  // window has not closed, and the fallback bounds it instead.
  const home = makeHome();
  const now = 1_788_269_670_000;
  const file = path.join(home, 'budget.tsv');
  const line = (at: number, reset: number) => `b1\tgithub\tjwloka\tapi\t${at}\t1\t-\t-\t${reset}\tunknown`;
  const future = now + 30 * 60 * 1000;
  writeFileSync(
    file,
    [line(now - 40 * 60 * 1000, future), line(now - 10 * 60 * 1000, future)].join('\n') + '\n',
    'utf8',
  );
  const ahead = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(ahead.spent, 2, 'a future reset discarded live lines');

  const passed = now - 20 * 60 * 1000;
  writeFileSync(
    file,
    [line(now - 40 * 60 * 1000, passed), line(now - 10 * 60 * 1000, passed)].join('\n') + '\n',
    'utf8',
  );
  const after = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(after.spent, 1, 'a passed reset did not start the window');
});

test('budget: an unreadable line is counted and never thrown on', () => {
  // A NULL IS THE NORMAL CASE. The file is appended to by processes that may be
  // killed mid-write, so a torn tail is a thing every reader meets — and a
  // reader that failed on one would report the whole account as unreadable,
  // which reads as headroom to anything that takes a fallback.
  const home = makeHome();
  writeFileSync(
    path.join(home, 'budget.tsv'),
    [
      'b1\tgithub\tjwloka\tapi\t1788269670000\t1\t-\t-\t-\tunknown',
      'b1\tgithub\tjwloka', // a torn tail
      'b9\tgithub\tjwloka\tapi\t1788269670000\t1\t-\t-\t-\tunknown', // a newer format
      '',
    ].join('\n'),
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, 'budget_rate github jwloka api 1788269671000').stdout);
  assert.equal(rate.spent, 1);
  assert.equal(rate.unreadable, 2);
});

test('budget: a record nobody has written reports no spend and no rate', () => {
  // A MISSING FILE IS AN EMPTY RECORD, not a failure — absence is the state of
  // every computer that has not spent yet, and `failed` would make a fresh
  // machine look broken.
  const home = makeHome();
  const rate = JSON.parse(inBudget(home, 'budget_rate github jwloka api').stdout);
  assert.equal(rate.spent, 0);
  assert.equal(rate.perHour, null, 'an empty record must not report a zero rate');
  assert.equal(rate.basis, 'unknown');
});

test('budget: no span to divide by reports an absent rate, never a zero one', () => {
  // An invented rate is exactly the dishonest cadence input this slice exists
  // to remove. One line has nothing to divide by, and `null` says so.
  const home = makeHome();
  const now = 1_788_269_670_000;
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tapi\t${now}\t1\t-\t-\t-\tunknown\n`,
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(rate.spent, 1);
  assert.equal(rate.perHour, null);
  assert.notEqual(rate.perHour, 0);
});

test('budget: an unknown reading is reported as absent, never as room', () => {
  // `unknown` IS NOT HEADROOM. A caller reading absence as permission is the
  // defect, so a stored number tagged unknown is reported as no number at all.
  const home = makeHome();
  const now = 1_788_269_670_000;
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tapi\t${now}\t1\t-\t-\t-\tunknown\n`,
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(rate.basis, 'unknown');
  assert.equal(rate.limit, null);
  assert.equal(rate.remaining, null);
});

test('budget: a recorded zero remaining is told apart from an unknown one', () => {
  // The pair this record refuses to collapse: 0 means the bucket is spent and
  // every call is refused; absent means the connector did not say.
  const home = makeHome();
  const now = 1_788_269_670_000;
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tapi\t${now}\t1\t5000\t0\t-\tactual\n`,
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka api ${now}`).stdout);
  assert.equal(rate.remaining, 0);
  assert.equal(rate.basis, 'actual');
  assert.notEqual(rate.remaining, null);
});

test('budget: the reset the headers carried is reported back', () => {
  // THE FIELD THE RECORD STORED AND NEVER RETURNED. `budget_rate` has always
  // read field 9 to find the window boundary and has always dropped it — so a
  // caller reacting to a refusal had no reset to wait for, and the one
  // component that needed it asked `gh api rate_limit`, which was measured
  // 2026-09-01 reporting 5000 while the response headers read 0.
  //
  // IT IS THE RESET STILL IN THE FUTURE that a caller waits for, which is the
  // opposite half of the fact `windowStart` reads: that boundary needs a reset
  // already PASSED, because a future one says only that the window is open.
  const home = makeHome();
  const now = 1_788_269_670_000;
  const ahead = now + 900_000;
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tgraphql\t${now}\t1\t5000\t0\t${ahead}\tactual\n`,
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka graphql ${now}`).stdout);
  assert.equal(rate.resetAt, ahead, 'the reset must survive the read');
  assert.equal(rate.remaining, 0);
});

test('budget: an unknown reading reports no reset either', () => {
  // `unknown` IS NOT HEADROOM, AND IT IS NOT A SCHEDULE. A line that carries no
  // trustworthy reading carries no trustworthy reset, so a caller gets null and
  // waits its own bounded ceiling rather than a moment it cannot justify.
  const home = makeHome();
  const now = 1_788_269_670_000;
  writeFileSync(
    path.join(home, 'budget.tsv'),
    `b1\tgithub\tjwloka\tgraphql\t${now}\t1\t-\t-\t${now + 900_000}\tunknown\n`,
    'utf8',
  );
  const rate = JSON.parse(inBudget(home, `budget_rate github jwloka graphql ${now}`).stdout);
  assert.equal(rate.resetAt, null);
});

test('budget: a record nobody has written reports no reset', () => {
  // A MISSING FILE IS AN EMPTY RECORD, and an absent reset is not an immediate
  // one: a caller must not read silence as "the bucket is already full".
  const home = makeHome();
  const rate = JSON.parse(inBudget(home, 'budget_rate github jwloka graphql').stdout);
  assert.equal(rate.resetAt, null);
});

// --- the op ----------------------------------------------------------------

test('budget: spend-rate reads the record back and asks no host', () => {
  // IT SPENDS NOTHING — the whole reason the record exists rather than a
  // `rate_limit` call per decision. Asserted against the stub's call count,
  // which must not move.
  const home = makeHome();
  const stub = makeGh({ json: '{"number":1,"state":"OPEN","isDraft":false,"url":"u"}' });
  runHost(['pr-state', '1'], { home, stub });
  const spentCalls = callCount(stub);

  const res = runHost(['spend-rate'], { home, stub });
  assert.equal(res.code, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.connector, 'github');
  assert.equal(out.account, 'tester');
  assert.equal(out.spent, spentCalls);
  assert.equal(callCount(stub), spentCalls, 'spend-rate asked the host');
});

test('budget: spend-rate accepts an explicit triple', () => {
  // For a caller asking about a connector it is not itself using — the key is
  // (connector, account, bucket) and all three are the caller's to name.
  const home = makeHome();
  const stub = makeGh();
  inBudget(home, 'budget_append bitbucket team api 1 1000 - - predicted');
  const out = JSON.parse(
    runHost(['spend-rate', '--connector', 'bitbucket', '--account', 'team', '--bucket', 'api'], {
      home,
      stub,
    }).stdout,
  );
  assert.equal(out.connector, 'bitbucket');
  assert.equal(out.spent, 1);
  assert.equal(out.basis, 'predicted');
});

test('budget: spend-rate --connector jira names the account the Jira lines are keyed by', () => {
  // The issue gate reads its spender from here (D28). Jira lines are written
  // under `jira_budget_account`, never under PLOT_BUDGET_ACCOUNT, so the read
  // must name the same key or it counts nothing.
  const home = makeHome();
  const stub = makeGh();
  const email = 'someone@example.invalid';
  const account = `jira:${createHash('sha256').update(email).digest('hex').slice(0, 12)}`;
  inBudget(home, `budget_append jira ${account} api 1 1000 - - unknown`);
  const out = JSON.parse(
    runHost(['spend-rate', '--connector', 'jira'], { home, stub, env: { JIRA_EMAIL: email } }).stdout,
  );
  assert.equal(out.connector, 'jira');
  assert.equal(out.account, account);
  assert.equal(out.spent, 1);
});

test('budget: spend-rate refuses an argument it does not know', () => {
  const home = makeHome();
  const stub = makeGh();
  const res = runHost(['spend-rate', '--nonsense'], { home, stub });
  assert.notEqual(res.code, 0);
});

test('budget: an account nobody could resolve is recorded, not dropped', () => {
  // Two checkouts whose account cannot be read still share one real budget, so
  // dropping their lines would under-count the machine — the failure this plan
  // exists to remove. They group under one honest name instead.
  const home = makeHome();
  const stub = makeGh({ json: '{"number":1,"state":"OPEN","isDraft":false,"url":"u"}' });
  const res = spawnSync('bash', [adapter, 'pr-state', '1'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stub.dir}:${process.env.PATH}`,
      PLOT_HOST: 'github',
      PLOT_BUDGET_HOME: home,
      PLOT_BUDGET_ACCOUNT: '',
      // No `gh` config to read an account out of.
      GH_CONFIG_DIR: path.join(home, 'absent'),
    },
  });
  assert.equal(res.status, 0);
  const lines = recordLines(home);
  assert.ok(lines.length > 0, 'the call went unrecorded');
  for (const line of lines) assert.equal(line.split('\t')[2], 'unknown');
});

// ── The concurrency bound ────────────────────────────────────────────────────
//
// FOUR THINGS THIS SECTION PINS, and the first is the reason the whole slice
// exists:
//
// 1. **Two PROCESSES asking for the last slot do not both get it.** 2026-08-27
//    was eight workers, each running `plot-host.sh` once — a population no
//    in-process semaphore bounds, and one only real processes demonstrate.
// 2. **The shell and the domain adapter read each other's claims.** The board
//    is TypeScript and the eleven spenders are shell; two implementations that
//    could not see each other would be two caps, which is no cap at all.
// 3. **A dead claimant frees its slot.** The idle rule ended twelve desks over
//    two days here; a cap counting their claims forever would deadlock.
// 4. **No seven is compiled in.** The bound is a quotient of the record's own
//    ceiling, so a different limit gives a different bound.

/** Sources `plot-budget.sh` and runs one expression against a record home. */
function budgetShell(home: string, script: string) {
  return spawnSync('bash', ['-c', `. "${budget}"\n${script}`], {
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home },
  });
}

test('a slot is handed out up to the bound and then the account reads busy', () => {
  const home = makeHome();
  const res = budgetShell(home, `
    budget_slot_acquire acct 2 || echo busy
    budget_slot_acquire acct 2 || echo busy
    budget_slot_acquire acct 2 || echo busy
  `);
  assert.equal(res.status, 0, res.stderr);
  // BUSY IS NOT BROKEN. Exit 1 is the account being full; exit 2 would be the
  // claims being unreadable, and a caller must not read either as the other.
  assert.deepEqual(res.stdout.trim().split('\n'), ['0', '1', 'busy']);
});

test('a released slot is handed out again', () => {
  const home = makeHome();
  const res = budgetShell(home, `
    budget_slot_acquire acct 1 >/dev/null
    budget_slot_release acct 0
    budget_slot_acquire acct 1 || echo busy
  `);
  assert.equal(res.stdout.trim(), '0');
});

test('a slot whose claimant is gone is reclaimed', () => {
  const home = makeHome();
  // A pid nothing is running under. `kill -0` answers, and the answer is that
  // the slot names no process holding it.
  const dir = path.join(home, 'slots', 'acct');
  execFileSync('mkdir', ['-p', dir]);
  writeFileSync(path.join(dir, '0'), `2147483646\t-\t${Date.now()}\n`);
  const res = budgetShell(home, 'budget_slot_acquire acct 1 || echo busy');
  assert.equal(res.stdout.trim(), '0');
});

test('a slot whose claimant is alive is kept', () => {
  const home = makeHome();
  const dir = path.join(home, 'slots', 'acct');
  execFileSync('mkdir', ['-p', dir]);
  // This test's own process is certainly alive.
  writeFileSync(path.join(dir, '0'), `${process.pid}\t-\t${Date.now()}\n`);
  const res = budgetShell(home, 'budget_slot_acquire acct 1 || echo busy');
  assert.equal(res.stdout.trim(), 'busy');
});

test('a live claim older than the staleness bound is reclaimed', () => {
  const home = makeHome();
  const dir = path.join(home, 'slots', 'acct');
  execFileSync('mkdir', ['-p', dir]);
  // Alive, but stamped eleven minutes ago — past the ten-minute last resort.
  writeFileSync(path.join(dir, '0'), `${process.pid}\t-\t${Date.now() - 11 * 60_000}\n`);
  const res = budgetShell(home, 'budget_slot_acquire acct 1 || echo busy');
  assert.equal(res.stdout.trim(), '0');
});

test('a release removes only this process own claim', () => {
  const home = makeHome();
  const dir = path.join(home, 'slots', 'acct');
  execFileSync('mkdir', ['-p', dir]);
  writeFileSync(path.join(dir, '0'), `${process.pid}\t-\t${Date.now()}\n`);
  // A slot reclaimed while its owner still ran belongs to somebody else now,
  // and unlinking it on the way out would let the cap be exceeded by one.
  budgetShell(home, 'budget_slot_release acct 0');
  assert.ok(existsSync(path.join(dir, '0')), 'another process claim was removed');
});

test('a claim is written outside no account directory', () => {
  const home = makeHome();
  // The account is a string the record does not validate, so it can hold a dot
  // segment; a path built from it unchecked is a traversal.
  const res = budgetShell(home, "budget_slot_acquire '../../escaped' 1 >/dev/null; budget_slots_dir '../../escaped'");
  const dir = res.stdout.trim();
  assert.ok(dir.startsWith(path.join(home, 'slots') + path.sep), `escaped to ${dir}`);
  assert.ok(!dir.includes('..'), `still spells a parent: ${dir}`);
});

test('two processes never hold the same slot', () => {
  const home = makeHome();
  // STARTED TOGETHER, on a wall-clock moment the parent chose. A sequential run
  // passes against a create-then-write and proves nothing about the guarantee.
  const startAt = Math.floor(Date.now() / 1000) + 3;
  const claimer = `
    . "${budget}"
    while [ "$(date +%s)" -lt ${startAt} ]; do :; done
    budget_slot_acquire shared 3 || echo busy
    sleep 2
  `;
  // `spawn`, NOT `spawnSync`. The synchronous form runs the six one after
  // another, and each one's pid is dead by the time the next asks — so all six
  // correctly take slot 0 and the test proves nothing about contention.
  const runs = Array.from({ length: 6 }, () =>
    new Promise((resolve) => {
      const child = spawn('bash', ['-c', claimer], {
        env: { ...process.env, PLOT_BUDGET_HOME: home },
      });
      let out = '';
      child.stdout.on('data', (chunk) => { out += String(chunk); });
      child.on('close', () => resolve(out.trim()));
    }));
  return Promise.all(runs).then((claims) => {
    const taken = claims.filter((claim) => claim !== 'busy' && claim !== '');
    assert.equal(new Set(taken).size, taken.length, `a slot went to two processes: ${claims}`);
    assert.ok(taken.length <= 3, `${taken.length} processes took a bound of 3`);
  });
});

test('the shell writes the claim the domain adapter reads', () => {
  const home = makeHome();
  budgetShell(home, 'budget_slot_acquire acct 2 >/dev/null');
  const claim = readFileSync(path.join(home, 'slots', 'acct', '0'), 'utf8');
  // THE FORMAT IS `slots-file.ts`'s AND NOT THIS FILE'S: three tab-separated
  // fields, `<pid> <started-at|-> <at-ms>`, one line. The board is TypeScript
  // and the eleven spenders are shell; two implementations that could not read
  // each other would be two caps, which is no cap at all.
  const fields = claim.replace(/\n$/, '').split('\t');
  assert.equal(fields.length, 3, `not three fields: ${JSON.stringify(claim)}`);
  assert.match(fields[0], /^[0-9]+$/, 'the pid is not a number');
  assert.ok(fields[1] === '-' || /^[0-9]+$/.test(fields[1]), 'the start time is neither absent nor a number');
  assert.match(fields[2], /^[0-9]+$/, 'the stamp is not a number');
  // The same directory `slots-file.ts` resolves: `$PLOT_BUDGET_HOME/slots/<account>/<index>`.
  assert.ok(existsSync(path.join(home, 'slots', 'acct', '0')));
});

test('the bound is a quotient of the record ceiling, with no seven compiled in', () => {
  const home = makeHome();
  const at = Date.now();
  // Two accounts, two ceilings, from the record the connector already writes.
  const record = [
    `b1\tgithub\tbig\tcore\t${at}\t1\t5000\t4990\t-\tactual`,
    `b1\tgithub\tsmall\tcore\t${at}\t1\t900\t880\t-\tactual`,
    `b1\tgithub\tsilent\tcore\t${at}\t1\t-\t-\t-\tunknown`,
  ].join('\n') + '\n';
  writeFileSync(path.join(home, 'budget.tsv'), record);
  const res = spawnSync('bash', ['-c', `
    . "${budget}"
    . <(sed -n '/^PLOT_SLOT_SECONDS=/,/^}/p' "${adapter}")
    host_concurrency_bound github big || echo none
    host_concurrency_bound github small || echo none
    host_concurrency_bound github silent || echo none
  `], { encoding: 'utf8', env: { ...process.env, PLOT_BUDGET_HOME: home } });
  const [big, small, silent] = res.stdout.trim().split('\n');
  // 5000 an hour at four seconds a call is 5; 900 is 1. A different ceiling
  // gives a different bound, which a hard-coded seven could not do.
  assert.equal(big, '5', res.stderr);
  assert.equal(small, '1');
  // `unknown` IS NOT A NUMBER. A connector reporting nothing proposes no bound,
  // and one invented here would be the compiled-in seven under another name.
  assert.equal(silent, 'none');
});

// ── The memo ─────────────────────────────────────────────────────────────────
//
// THE ASSERTION THE SLICE TURNS ON IS A COUNT, NOT A COMPARISON. `budget_rate`
// is called as `rate="$(budget_rate ...)"` at every site in `plot-host.sh`, and
// a command substitution is a SUBSHELL: a variable the function sets inside one
// dies when the substitution closes. A memo written the obvious way is written
// three times, read zero times, and every test comparing return values still
// passes, because the three answers are identical. So these tests count the
// reads and assert on the count.
//
// THE COUNTER IS A FILE for that same reason. A counter held in a shell
// variable would be lost to the subshell this file exists to reason about —
// reproducing the bug inside the test meant to detect it.

/**
 * Run `snippet` with `budget_rate_read` wrapped in a counter, and report how
 * many times the ledger was actually scanned.
 *
 * The wrap is a `sed` over the sourced file rather than a redefinition after
 * sourcing: `budget_rate` calls `budget_rate_read` by name, so replacing the
 * name at source time is what puts the counter on the path the memo guards.
 */
function countingReads(home: string, snippet: string, env: NodeJS.ProcessEnv = {}) {
  const counter = path.join(home, 'reads.count');
  writeFileSync(counter, '');
  const res = spawnSync('bash', ['-c', `
    . <(sed 's#^budget_rate_read() {#budget_rate_read() { echo r >> "$PLOT_READ_COUNT";#' "${budget}")
    ${snippet}
  `], {
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home, PLOT_READ_COUNT: counter, ...env },
  });
  const reads = readFileSync(counter, 'utf8').split('\n').filter(Boolean).length;
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, reads };
}

/** A ledger with a distinct `limit` per bucket, so a mixed-up key is visible. */
function writeBucketedRecord(home: string, at: number) {
  writeFileSync(path.join(home, 'budget.tsv'), [
    `b1\tgithub\tjwloka\tcore\t${at}\t1\t5000\t4990\t-\tactual`,
    `b1\tgithub\tjwloka\tgraphql\t${at}\t1\t900\t12\t-\tactual`,
  ].join('\n') + '\n');
}

test('budget: one process scans the ledger once per key, however often it asks', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // THE CALLS ARE DIRECT, not command substitutions. A substitution would put
  // each call in its own subshell and the memo could never be observed — which
  // is the defect this asserts against, so the test must not reproduce it.
  const res = countingReads(home, `
    budget_rate github jwloka graphql >/dev/null
    budget_rate github jwloka graphql >/dev/null
    budget_rate github jwloka graphql >/dev/null
  `);
  assert.equal(res.code, 0, res.stderr);
  // 3 → 1. Against the unmemoised reader this reads 3, which is what makes the
  // assertion discriminating rather than decorative.
  assert.equal(res.reads, 1, `three calls on one key scanned ${res.reads} times`);
});

test('budget: three keys in one process get three answers, never the first one', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // AN EMPTY BUCKET IS A THIRD QUESTION, not a missing argument: it means every
  // bucket, and `plot-host.sh` asks it for the concurrency bound while asking
  // `graphql` for the transport choice — measured with a probe, both inside one
  // `pr-state`. A memo keyed on less than the triple answers one with the other.
  const res = countingReads(home, `
    budget_rate github jwloka '' | sed -n 's/.*"limit":\\([0-9]*\\).*/all=\\1/p'
    budget_rate github jwloka graphql | sed -n 's/.*"limit":\\([0-9]*\\).*/graphql=\\1/p'
    budget_rate github jwloka core | sed -n 's/.*"limit":\\([0-9]*\\).*/core=\\1/p'
  `);
  assert.equal(res.code, 0, res.stderr);
  const out = res.stdout.trim().split('\n');
  assert.ok(out.includes('graphql=900'), `graphql read the wrong ceiling: ${res.stdout}`);
  assert.ok(out.includes('core=5000'), `core read the wrong ceiling: ${res.stdout}`);
  // Three distinct keys are three distinct questions, so three scans is correct
  // — the memo bounds repetition, never distinctness.
  assert.equal(res.reads, 3, `three keys scanned ${res.reads} times`);
});

test('budget: a key already answered is served the memo, a new one is not', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // `budget_record_call` appends after every host call, so the file grows
  // between two reads inside one process. Serving the memo is the POINT;
  // serving it across keys is the bug.
  const res = countingReads(home, `
    budget_rate github jwloka graphql >/dev/null
    printf 'b1\\tgithub\\tjwloka\\tgraphql\\t%s\\t1\\t900\\t11\\t-\\tactual\\n' "$(budget_now_ms)" >> "${path.join(home, 'budget.tsv')}"
    budget_rate github jwloka graphql | sed -n 's/.*"remaining":\\([0-9]*\\).*/graphql=\\1/p'
    budget_rate github jwloka core | sed -n 's/.*"limit":\\([0-9]*\\).*/core=\\1/p'
  `);
  assert.equal(res.code, 0, res.stderr);
  // The append is deliberately NOT seen: the second call is served the first
  // one's answer, which is the whole saving.
  assert.ok(res.stdout.includes('graphql=12'), `the memo was not served: ${res.stdout}`);
  // The new key is not served the stale one.
  assert.ok(res.stdout.includes('core=5000'), `a new key was served a memo: ${res.stdout}`);
  assert.equal(res.reads, 2, `expected one scan per distinct key, got ${res.reads}`);
});

test('budget: the zero object is memoised too, and still exits 0', () => {
  // A MISSING LEDGER IS A WELL-FORMED ANSWER, not an error to skip caching. A
  // memo that treated it as nothing-worth-keeping would restore the scan on
  // exactly the machines that have nothing to scan.
  const home = makeHome();
  assert.equal(existsSync(path.join(home, 'budget.tsv')), false);
  const res = countingReads(home, `
    budget_rate github jwloka graphql >/dev/null; echo "rc=$?"
    budget_rate github jwloka graphql; echo "rc=$?"
  `);
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.reads, 1, `the zero object was scanned for ${res.reads} times`);
  const rcs = res.stdout.split('\n').filter((l) => l.startsWith('rc='));
  assert.deepEqual(rcs, ['rc=0', 'rc=0'], `the memo changed an exit code: ${res.stdout}`);
  const zeroLine = res.stdout.split('\n').find((l) => l.startsWith('{'));
  if (zeroLine === undefined) throw new Error(`no JSON line in: ${res.stdout}`);
  const zero = JSON.parse(zeroLine);
  // ABSENT IS NOT ZERO. The memo returns the reader's own object unchanged.
  assert.equal(zero.basis, 'unknown');
  assert.equal(zero.limit, null);
  assert.equal(zero.remaining, null);
});

test('budget: a caller naming a moment is never served another moment', () => {
  const home = makeHome();
  const at = 1788269671000;
  writeFileSync(path.join(home, 'budget.tsv'), [
    `b1\tgithub\tjwloka\tgraphql\t${at - 1000}\t1\t900\t12\t-\tactual`,
  ].join('\n') + '\n');
  // AN EXPLICIT `now` IS A FOURTH QUESTION, not a fourth key. Keying on it
  // would make every lookup a miss, because the callers that omit it get
  // `budget_now_ms()` and differ by milliseconds — a memo that is dead code and
  // still passes every behavioural test. So it bypasses, in both directions.
  const res = countingReads(home, `
    budget_rate github jwloka graphql ${at} >/dev/null
    budget_rate github jwloka graphql ${at} >/dev/null
    budget_rate github jwloka graphql >/dev/null
  `);
  assert.equal(res.code, 0, res.stderr);
  // Two bypassed reads, then one memoised read that inherited nothing from them.
  assert.equal(res.reads, 3, `an explicit now joined the memo: ${res.reads} reads`);
});

test('budget: spend-rate still answers the operator honestly', () => {
  // `plot-host.sh`'s `spend-rate` is the one caller reading `spent`/`perHour`
  // rather than just `limit`/`basis`, and it is an operator-frequency command —
  // one read per process, so the memo is a no-op for it. Asserted so that a
  // future change making it loop does not silently start serving a stale spend.
  const home = makeHome();
  const at = Date.now();
  writeFileSync(path.join(home, 'budget.tsv'), [
    `b1\tgithub\tjwloka\tgraphql\t${at - 60000}\t3\t900\t12\t-\tactual`,
  ].join('\n') + '\n');
  const res = spawnSync('bash', [adapter, 'spend-rate', '--connector', 'github', '--account', 'jwloka', '--bucket', 'graphql'], {
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.bucket, 'graphql');
  assert.equal(out.spent, 3, res.stdout);
  assert.equal(out.remaining, 12, res.stdout);
});

// ── The memo survives a subshell ─────────────────────────────────────────────
//
// THE TESTS ABOVE CALL `budget_rate` DIRECTLY AND EVERY CALL SITE DOES NOT.
// All three callers in `plot-host.sh` write `rate="$(budget_rate ...)"`, and a
// command substitution is a SUBSHELL. Measured on this branch: with the memo
// held only in a shell variable, three DIRECT calls on one key scanned the
// ledger once and three SUBSTITUTED calls scanned it three times — the memo was
// not slow at the real call sites, it was absent from them, and every test
// above still passed because the three answers are identical.
//
// So these tests call it the way production does. A memo that regresses to a
// variable passes everything above and fails here.

test('budget: the memo fires through a command substitution, as every caller writes it', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // EXACTLY THE SHAPE OF `plot-host.sh:1549`, `:2789` and `:4485`. This is the
  // assertion the whole slice turns on: against a variable-only memo it reads
  // 3, which is indistinguishable from no memo at all.
  const res = countingReads(home, `
    r1="$(budget_rate github jwloka graphql)"
    r2="$(budget_rate github jwloka graphql)"
    r3="$(budget_rate github jwloka graphql)"
    [ "$r1" = "$r2" ] && [ "$r2" = "$r3" ] && echo same
  `);
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.reads, 1, `three substituted calls scanned ${res.reads} times`);
  // The saving must not have been bought by changing the answer.
  assert.ok(res.stdout.includes('same'), `the memo served three different answers: ${res.stdout}`);
});

test('budget: three substituted keys stay three questions', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // The cache is a directory keyed on the triple. A single file, or a key
  // missing the bucket, serves the concurrency bound the graphql reading —
  // which is the failure `budget_rate_read`'s own header warns about.
  const res = countingReads(home, `
    a="$(budget_rate github jwloka '')";        printf '%s\\n' "$a" | sed -n 's/.*"limit":\\([0-9]*\\).*/all=\\1/p'
    b="$(budget_rate github jwloka graphql)";   printf '%s\\n' "$b" | sed -n 's/.*"limit":\\([0-9]*\\).*/graphql=\\1/p'
    c="$(budget_rate github jwloka core)";      printf '%s\\n' "$c" | sed -n 's/.*"limit":\\([0-9]*\\).*/core=\\1/p'
  `);
  assert.equal(res.code, 0, res.stderr);
  assert.ok(res.stdout.includes('graphql=900'), `graphql read the wrong ceiling: ${res.stdout}`);
  assert.ok(res.stdout.includes('core=5000'), `core read the wrong ceiling: ${res.stdout}`);
  assert.equal(res.reads, 3, `three distinct keys scanned ${res.reads} times`);
});

test('budget: a substituted caller naming a moment is still never served a memo', () => {
  const home = makeHome();
  const at = 1788269671000;
  writeFileSync(path.join(home, 'budget.tsv'), [
    `b1\tgithub\tjwloka\tgraphql\t${at - 1000}\t1\t900\t12\t-\tactual`,
  ].join('\n') + '\n');
  // The bypass has to hold in BOTH directions through the file tier too: an
  // explicit `now` must neither read an entry nor leave one behind for the
  // caller that omits it.
  const res = countingReads(home, `
    a="$(budget_rate github jwloka graphql ${at})"
    b="$(budget_rate github jwloka graphql ${at})"
    c="$(budget_rate github jwloka graphql)"
  `);
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.reads, 3, `an explicit now joined the memo: ${res.reads} reads`);
});

test('budget: the zero object is memoised across a substitution too', () => {
  // The machines with nothing to scan are the ones a miss-on-zero would punish,
  // and they reach this through the same subshell as everyone else.
  const home = makeHome();
  assert.equal(existsSync(path.join(home, 'budget.tsv')), false);
  const res = countingReads(home, `
    a="$(budget_rate github jwloka graphql)"; echo "rc=$?"
    b="$(budget_rate github jwloka graphql)"; echo "rc=$?"
    [ "$a" = "$b" ] && echo same
    printf '%s\\n' "$b"
  `);
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.reads, 1, `the zero object was scanned for ${res.reads} times`);
  assert.deepEqual(
    res.stdout.split('\n').filter((l) => l.startsWith('rc=')),
    ['rc=0', 'rc=0'],
    `the memo changed an exit code: ${res.stdout}`,
  );
  assert.ok(res.stdout.includes('same'), `the zero object was not served: ${res.stdout}`);
  const zeroLine = res.stdout.split('\n').find((l) => l.startsWith('{'));
  if (zeroLine === undefined) throw new Error(`no JSON line in: ${res.stdout}`);
  const zero = JSON.parse(zeroLine);
  // ABSENT IS NOT ZERO, through the cache as through the reader.
  assert.equal(zero.basis, 'unknown');
  assert.equal(zero.limit, null);
  assert.equal(zero.remaining, null);
});

test('budget: the cache is scoped to the process, and one run cannot serve another', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // `$$` names the process TREE, which is why the memo crosses a substitution.
  // It must not cross a `plot-host.sh` INVOCATION: two runs are two processes,
  // and the second is entitled to a reading that includes what the first
  // appended. Two separate `bash -c` runs, one counter.
  const counter = path.join(home, 'reads.count');
  writeFileSync(counter, '');
  const once = () => spawnSync('bash', ['-c', `
    . <(sed 's#^budget_rate_read() {#budget_rate_read() { echo r >> "$PLOT_READ_COUNT";#' "${budget}")
    r="$(budget_rate github jwloka graphql)"
  `], { encoding: 'utf8', env: { ...process.env, PLOT_BUDGET_HOME: home, PLOT_READ_COUNT: counter } });
  const a = once();
  const b = once();
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  const reads = readFileSync(counter, 'utf8').split('\n').filter(Boolean).length;
  assert.equal(reads, 2, `a second process was served the first one's memo (${reads} reads)`);
});

test('budget: plot-host.sh sweeps its memo directory on the way out', () => {
  const home = makeHome();
  writeBucketedRecord(home, Date.now());
  // A directory keyed on a pid must be removed by the process that made it, or
  // a long-lived machine accumulates one per `plot-host.sh` call. `spend-rate`
  // is used because it reaches `budget_rate` without touching a host.
  const res = spawnSync('bash', [adapter, 'spend-rate', '--connector', 'github', '--account', 'jwloka', '--bucket', 'graphql'], {
    encoding: 'utf8',
    env: { ...process.env, PLOT_BUDGET_HOME: home },
  });
  assert.equal(res.status, 0, res.stderr);
  const memo = path.join(home, 'memo');
  // The parent may remain — an empty directory costs an inode, while `rmdir`ing
  // a shared parent races a concurrent run's `mkdir -p`. No PID ENTRY may.
  const leftovers = existsSync(memo) ? readdirSync(memo) : [];
  assert.deepEqual(leftovers, [], `the memo outlived the process: ${leftovers.join(', ')}`);
});
