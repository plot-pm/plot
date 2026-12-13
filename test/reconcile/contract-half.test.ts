// Contract test: `scripts/contract-half.sh` places every helper contract file
// in exactly one of two CI halves, and the two `helper-contracts` jobs run
// what it prints.
//
// A file named in `scripts/contract-halves.txt` takes the half that list
// gives it; every other file takes `cksum` of its base name, modulo 2, plus 1.
// The CI step is cut out of `ci.yml` as text and run under `bash` with stub
// runners, so a half with no selected file is shown to run no test.
//
// Part of docs/plans/2026-11-29-the-helper-contracts-fit-their-limit.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WithImplicitCoercion } from 'node:buffer';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'contract-half.sh');
const LIST = path.join(ROOT, 'scripts', 'contract-halves.txt');
const CI = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
const MAX_RATIO = 1.25;

const half = (n: number, args = [], cwd = ROOT) => spawnSync('bash', [SCRIPT, String(n), ...args], { cwd, encoding: 'utf8' });

const lines = (text: string) => text.split('\n').filter((l: string) => l !== '');

const allFiles = () =>
  fs
    .readdirSync(path.join(ROOT, 'test', 'reconcile'))
    .filter((f) => f.endsWith('.test.mjs') || f.endsWith('.test.ts'))
    .map((f) => `test/reconcile/${f}`)
    .sort();

/** The committed list as `{ half, seconds, name }` rows. */
const listed = () =>
  lines(fs.readFileSync(LIST, 'utf8'))
    .filter((l: string) => !l.startsWith('#'))
    .map((l: { split: (arg0: string) => [any,any,any]; }) => {
      const [h, seconds, name] = l.split(' ');
      return { half: Number(h), seconds: Number(seconds), name };
    });

/** POSIX `cksum`'s CRC of a string, so the expected half does not come from the script under test. */
const posixCksum = (text: WithImplicitCoercion<string>) => {
  const bytes = [...Buffer.from(text, 'utf8')];
  for (let n = bytes.length; n > 0; n = Math.floor(n / 256)) bytes.push(n % 256);
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 24;
    for (let i = 0; i < 8; i++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
    crc >>>= 0;
  }
  return ~crc >>> 0;
};

test('every test/reconcile file falls in exactly one half', () => {
  const one = lines(half(1).stdout);
  const two = lines(half(2).stdout);
  assert.equal(half(1).status, 0);
  assert.equal(half(2).status, 0);
  assert.deepEqual([...one, ...two].sort(), allFiles(), 'the union of the halves is the whole suite');
  assert.deepEqual(one.filter((f: any) => two.includes(f)), [], 'no file is in both halves');
  assert.ok(one.length > 0 && two.length > 0, 'neither half is empty');
});

test('the committed list names each file once, in half 1 or 2, and only files that exist', () => {
  const rows = listed();
  const names = rows.map((r: { name: any; }) => r.name);
  assert.equal(new Set(names).size, names.length, 'a file is listed once');
  for (const r of rows) {
    assert.ok(r.half === 1 || r.half === 2, `${r.name}: half ${r.half}`);
    assert.ok(Number.isFinite(r.seconds) && r.seconds > 0, `${r.name}: measured seconds ${r.seconds}`);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'reconcile', r.name)), `${r.name} must exist`);
  }
});

test('the listed files split within the stated ratio by their measured time', () => {
  const sums = [1, 2].map((h) => listed().filter((r: { half: number; }) => r.half === h).reduce((s: any, r: { seconds: any; }) => s + r.seconds, 0));
  const [shorter, longer] = [...sums].sort((a, b) => a - b);
  assert.ok(shorter > 0, `both halves carry measured time: ${sums}`);
  assert.ok(longer / shorter <= MAX_RATIO, `the longer half is ${(longer / shorter).toFixed(3)} times the shorter, at most ${MAX_RATIO}: ${sums}`);
  const slowest = [...listed()].sort((a, b) => b.seconds - a.seconds).slice(0, 2);
  assert.notEqual(slowest[0].half, slowest[1].half, `${slowest[0].name} and ${slowest[1].name} run in different halves`);
});

test('a new file name lands in exactly one half, by cksum of its name, with no list edit', () => {
  const names = ['a-file-no-list-names.test.mjs', 'another-new-contract.test.mjs', 'zz-brand-new.test.mjs'];
  const before = fs.readFileSync(LIST, 'utf8');
  for (const name of names) {
    assert.ok(!before.includes(name), `${name} must not be listed`);
    const file = `test/reconcile/${name}`;
    const where = [1, 2].filter((h) => lines(half(h, [file]).stdout).includes(file));
    assert.deepEqual(where, [(posixCksum(name) % 2) + 1], `${name} goes to the half its cksum names`);
  }
  assert.equal(fs.readFileSync(LIST, 'utf8'), before, 'the list is not edited');
});

test('a selected subset splits into the two halves with nothing lost', () => {
  const all = allFiles();
  const subset = all.filter((_, i) => i % 7 === 0);
  const one = lines(half(1, subset).stdout);
  const two = lines(half(2, subset).stdout);
  assert.deepEqual([...one, ...two].sort(), [...subset].sort());
  assert.deepEqual(one.filter((f: any) => two.includes(f)), []);
  const wholeOne = lines(half(1).stdout);
  for (const f of one) assert.ok(wholeOne.includes(f), `${f} keeps its half inside a subset`);
});

test('a bad half argument exits non-zero and prints nothing', () => {
  for (const args of [['3'], ['0'], ['x'], []]) {
    const r = spawnSync('bash', [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 2, `args ${JSON.stringify(args)}`);
    assert.equal(r.stdout, '', `args ${JSON.stringify(args)}`);
  }
});

test('a directory with no test/reconcile files exits non-zero rather than answering an empty half', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-contract-half-'));
  try {
    const r = half(1, [], dir);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── the two CI jobs ─────────────────────────────────────────────────────────

/** The text of one top-level job, from its `  <name>:` line to the next job. */
const jobBlock = (name: string) => {
  const all = CI.split('\n');
  const start = all.findIndex((l) => l === `  ${name}:`);
  assert.notEqual(start, -1, `${name}: must be a top-level job`);
  const rest = all.slice(start + 1).findIndex((l) => /^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(l));
  return all.slice(start, rest === -1 ? all.length : start + 1 + rest).join('\n');
};

/** The `Helper contract tests` step of a job. */
const testStep = (job: string) => {
  const block = jobBlock(job);
  const step = block.split(/\n(?= {6}- )/).find((s) => /name: Helper contract tests\n/.test(s));
  assert.ok(step, `${job}: no Helper contract tests step`);
  return step;
};

/** The `run: |` script of a step. */
const runScript = (step: string) => {
  const all = step.split('\n');
  const at = all.findIndex((l: string) => /^ {8}run: \|$/.test(l));
  assert.notEqual(at, -1, 'the step must carry a run: | block');
  return all
    .slice(at + 1)
    .filter((l: string) => l === '' || l.startsWith('          '))
    .map((l: string|any[]) => l.slice(10))
    .join('\n');
};

for (const h of [1, 2]) {
  const job = `helper-contracts-${h}`;

  test(`${job} asks contract-half.sh ${h} and bounds the run no higher than its step limit`, () => {
    const step = testStep(job);
    const script = runScript(step);
    assert.match(script, new RegExp(`\\./scripts/contract-half\\.sh ${h} `));
    const stepLimit = Number(/^ {8}timeout-minutes: (\d+)$/m.exec(step)?.[1]);
    const bound = Number(/\.\/scripts\/bounded\.sh (\d+) /.exec(script)?.[1]);
    assert.ok(stepLimit > 0, `${job}: the step carries timeout-minutes`);
    assert.ok(bound > 0, `${job}: the run goes through bounded.sh with a number`);
    assert.ok(bound <= stepLimit * 60, `${job}: bounded.sh ${bound} s must not exceed the step's ${stepLimit * 60} s`);
    const jobLimit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobBlock(job).split('\n    steps:')[0])?.[1]);
    assert.equal(jobLimit, stepLimit + 2, `${job}: the job limit is 2 minutes above the step limit`);
    assert.match(script, /\.\/scripts\/owned-run\.sh \.\/scripts\/bounded\.sh/);
  });

  test(`${job} copies the job: the dispatch guard first, the board build, and the diagnostic step`, () => {
    const block = jobBlock(job);
    const steps = block.slice(block.indexOf('\n    steps:')).split(/\n(?= {6}- )/).slice(1);
    assert.match(steps[0], /name: Guard the dispatched run/);
    assert.ok(steps.some((s) => /name: Build the board bundles/.test(s)));
    assert.match(steps.at(-1), /name: What was still running/);
    assert.match(steps.at(-1), /if: failure\(\)/);
  });

  /** Runs the step's script in a scratch tree whose runners only record their arguments. */
  const stepRun = (selected: string, { failHalf = false } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-contract-step-'));
    try {
      fs.mkdirSync(path.join(dir, 'scripts'));
      fs.mkdirSync(path.join(dir, 'test', 'reconcile'), { recursive: true });
      for (const f of allFiles()) fs.writeFileSync(path.join(dir, f), '');
      fs.copyFileSync(LIST, path.join(dir, 'scripts', 'contract-halves.txt'));
      const halfPath = path.join(dir, 'scripts', 'contract-half.sh');
      if (failHalf) fs.writeFileSync(halfPath, '#!/usr/bin/env bash\nexit 2\n');
      else fs.copyFileSync(SCRIPT, halfPath);
      const record = path.join(dir, 'ran.txt');
      fs.writeFileSync(path.join(dir, 'scripts', 'owned-run.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > '${record}'\n`);
      for (const f of ['contract-half.sh', 'owned-run.sh']) fs.chmodSync(path.join(dir, 'scripts', f), 0o755);
      const r = spawnSync('bash', ['-c', runScript(testStep(job))], {
        cwd: dir,
        env: { PATH: process.env.PATH, CONTRACTS_TESTS: selected },
        encoding: 'utf8',
      });
      const ran = fs.existsSync(record) ? lines(fs.readFileSync(record, 'utf8')) : null;
      return { status: r.status, ran };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  test(`${job}'s step runs the whole half when nothing is selected`, () => {
    const { status, ran } = stepRun('');
    assert.equal(status, 0);
    const files = ran.filter((a: string) => a.endsWith('.test.mjs') || a.endsWith('.test.ts'));
    assert.deepEqual(files, lines(half(h).stdout));
  });

  test(`${job}'s step ends success with no test run when no selected file is in its half`, () => {
    const other = lines(half(h === 1 ? 2 : 1).stdout).slice(0, 3);
    const { status, ran } = stepRun(other.join(' '));
    assert.equal(status, 0);
    assert.equal(ran, null, 'node --test with no file would run every test it finds, so nothing may start');
  });

  test(`${job}'s step runs only the selected files of its half`, () => {
    const mine = lines(half(h).stdout).slice(0, 2);
    const other = lines(half(h === 1 ? 2 : 1).stdout).slice(0, 2);
    const { status, ran } = stepRun([...other, ...mine].join(' '));
    assert.equal(status, 0);
    assert.deepEqual(ran.filter((a: string) => a.endsWith('.test.mjs') || a.endsWith('.test.ts')), mine);
  });

  test(`${job}'s step fails, and starts nothing, when contract-half.sh exits non-zero`, () => {
    const { status, ran } = stepRun('', { failHalf: true });
    assert.notEqual(status, 0);
    assert.equal(ran, null);
  });
}

test('both halves run under the same condition, and no job keeps the unsplit name', () => {
  const ifOf = (job: string) => /^ {4}if: (.*)$/m.exec(jobBlock(job).split('\n    steps:')[0])?.[1];
  assert.equal(ifOf('helper-contracts-1'), ifOf('helper-contracts-2'));
  assert.doesNotMatch(CI, /^ {2}helper-contracts:$/m);
});
