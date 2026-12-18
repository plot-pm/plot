// Contract test: the shell launchers check Node 22.18 in one place, and the
// Node 22.18 CI job's bundle smoke names what it does not run.
//
// `plot-tmp.sh` holds the check. These tests source it under an injected
// version (`PLOT_NODE_VERSION`), as `nodeMajor`'s tests inject a string, so a
// Node 26 run proves the refusal without a Node 20 install.
//
// Part of docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXCLUDED, classify, smoke, smokeBundles } from './node-floor-smoke.ts';
import { BOARD_ARTIFACT_PATHS, BOARD_BUNDLE_ENTRIES } from '../../packages/board/src/contract/bundles.generated.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const scripts = path.join(root, 'skills', 'plot', 'scripts');
const floor = path.join(scripts, 'plot-tmp.sh');

const temps: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-floor-'));
  temps.push(d);
  return d;
};
test.after(() => {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
});

/** A directory holding a fake `node` that records each call and prints `version` for `--version`. */
const fakeNode = (version: string | null) => {
  const bin = tmp();
  const log = path.join(bin, 'calls');
  const answer = version === null ? 'exit 1' : `echo '${version}'; exit 0`;
  fs.writeFileSync(
    path.join(bin, 'node'),
    `#!/bin/sh\necho "$*" >> '${log}'\n[ "$1" = --version ] && { ${answer}; }\nexit 7\n`,
    { mode: 0o755 },
  );
  return { bin, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
};

/** Sources the floor file and runs `body` under bash with the given environment and a private TMPDIR. */
const run = (body: string, env: Record<string, string>) =>
  spawnSync('bash', ['-c', `. '${floor}'\n${body}`], { encoding: 'utf8', env: { PATH: process.env.PATH!, TMPDIR: tmp(), ...env } });

for (const version of ['v20.19.5', 'v22.17.0', 'v22.9.0', 'v21.7.3']) {
  test(`a node at ${version} refuses and names 22.18`, () => {
    const res = run('plot_node_floor plot-test', { PLOT_NODE_VERSION: version });
    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, /22\.18/);
    assert.match(res.stderr, new RegExp(`plot-test: node ${version.replace(/\./g, '\\.')} is older than 22\\.18`));
  });
}

for (const version of ['v22.18.0', 'v22.20.1', 'v24.0.0', 'v26.13.1', 'v100.0.0']) {
  test(`a node at ${version} passes silently`, () => {
    const res = run('plot_node_floor plot-test', { PLOT_NODE_VERSION: version });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
  });
}

test('an unreadable version refuses as unreadable, never as older', () => {
  for (const version of ['22', 'garbage', 'v22.x.1']) {
    const res = run('plot_node_floor plot-test', { PLOT_NODE_VERSION: version });
    assert.equal(res.status, 1, version);
    assert.match(res.stderr, /cannot read a version/, version);
    assert.match(res.stderr, /22\.18/, version);
    assert.doesNotMatch(res.stderr, /older/, version);
  }
  const node = fakeNode(null);
  const res = run('plot_node_floor plot-test', { PATH: `${node.bin}:${process.env.PATH}` });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /cannot read a version from 'node --version' \(it gave ''\)/);
});

test('plot_ts refuses below the floor before it runs the script', () => {
  const node = fakeNode('v20.19.5');
  const res = run('plot_ts /x/plot-merger-token.ts --arg', { PATH: `${node.bin}:${process.env.PATH}` });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /^plot-merger-token\.ts: node v20\.19\.5 is older than 22\.18/);
  assert.deepEqual(node.calls(), ['--version']);
});

test('plot_ts runs the script at the floor and returns its exit code', () => {
  const node = fakeNode('v22.18.0');
  const res = run('plot_ts /x/plot-merger-token.ts --arg', { PATH: `${node.bin}:${process.env.PATH}` });
  assert.equal(res.status, 7);
  assert.deepEqual(node.calls(), ['--version', '/x/plot-merger-token.ts --arg']);
});

/** The non-comment lines of the shipped launchers. */
const launcherLines = () =>
  fs
    .readdirSync(scripts)
    .filter((f) => f.endsWith('.sh'))
    .flatMap((f) =>
      fs
        .readFileSync(path.join(scripts, f), 'utf8')
        .split('\n')
        .map((line, i) => ({ at: `${f}:${i + 1}`, line }))
        .filter(({ line }) => !/^\s*#/.test(line)),
    );

// A `plot_on_exit` registration is exempt: it releases what a `plot_ts` call
// took, so the check ran before it (`plot-push-main.sh`'s push lock).
test('no launcher runs a shipped .ts script past the floor check', () => {
  const bare = launcherLines().filter(
    ({ line }) => /(^|[\s;&|(])node\s+("?\$[^\s"]*|\S*)\.ts\b/.test(line) && !/^\s*plot_on_exit\b/.test(line),
  );
  assert.deepEqual(bare.map((b) => `${b.at}: ${b.line.trim()}`), []);
});

test('no launcher keeps the node 20 refusal', () => {
  const old = launcherLines().filter(({ line }) => /node 20 or newer/i.test(line));
  assert.deepEqual(old.map((b) => b.at), []);
});

test('the smoke excludes exactly the worker and fleet starts and the plot-fleetctl.sh path', () => {
  assert.deepEqual([...EXCLUDED], ['plot-worker-start.mjs', 'plot-fleetctl-start.mjs', 'plot-fleetd.mjs', 'plot-fleetctl.sh']);
  const shipped = BOARD_ARTIFACT_PATHS.map((p) => path.basename(p));
  for (const name of EXCLUDED) {
    // A frozen bundle the board build no longer makes stays excluded while its copy ships.
    if (name.endsWith('.mjs'))
      assert.ok(shipped.includes(name) || fs.existsSync(path.join(scripts, 'board', name)), `${name} is no shipped bundle; the exclusion is stale`);
    else assert.ok(fs.existsSync(path.join(scripts, name)), `${name} is no shipped script; the exclusion is stale`);
  }
});

test('a start bundle is excluded by name, so a new one fails here rather than in the smoke', () => {
  const shipped = BOARD_ARTIFACT_PATHS.map((p) => path.basename(p)).filter((n) => n.endsWith('.mjs'));
  const starts = shipped.filter((n) => /-start\.mjs$|^plot-fleetd/.test(n));
  const pinned = BOARD_BUNDLE_ENTRIES.filter((e) => /\bnodePin\b/.test(fs.readFileSync(path.join(root, e.entry), 'utf8'))).map((e) =>
    path.basename(e.shipped),
  );
  for (const name of [...starts, ...pinned]) {
    assert.ok((EXCLUDED as readonly string[]).includes(name), `${name} starts a worker or the fleet, or reads the .nvmrc pin, and the smoke does not exclude it`);
  }
});

test('the smoke runs every shipped bundle it does not exclude', () => {
  const dir = tmp();
  for (const p of BOARD_ARTIFACT_PATHS) fs.writeFileSync(path.join(dir, path.basename(p)), '');
  const shipped = BOARD_ARTIFACT_PATHS.map((p) => path.basename(p)).filter((n) => n.endsWith('.mjs'));
  assert.deepEqual(smokeBundles(dir), shipped.filter((n) => !(EXCLUDED as readonly string[]).includes(n)).sort());
});

test('a load failure fails, an exit runs, and a bundle alive at the bound loaded', async () => {
  assert.equal(classify({ timedOut: false, stderr: 'usage: plot-x <slug>\n' }), 'ran');
  assert.equal(classify({ timedOut: true, stderr: '' }), 'loaded');
  assert.equal(classify({ timedOut: false, stderr: 'file:///x.mjs:3\n\nTypeError: fs.globSync is not a function\n    at x\n' }), 'failed');
  assert.equal(classify({ timedOut: false, stderr: "SyntaxError: Unexpected token '?'\n" }), 'failed');
  assert.equal(classify({ timedOut: false, stderr: 'Error [ERR_UNKNOWN_BUILTIN_MODULE]: No such built-in module: node:sqlite2\n' }), 'failed');

  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plot-usage.mjs'), "console.error('usage: plot-usage <slug>'); process.exit(2);\n");
  fs.writeFileSync(path.join(dir, 'plot-missing-api.mjs'), "import fs from 'node:fs';\nfs.apiNoNodeHas();\n");
  fs.writeFileSync(path.join(dir, 'plot-serves.mjs'), 'setInterval(() => {}, 1000);\n');
  fs.writeFileSync(path.join(dir, 'plot-fleetd.mjs'), "throw new TypeError('an excluded bundle never runs');\n");
  const runs = await smoke(dir, 1500);
  assert.deepEqual(
    runs.map((r) => [r.bundle, r.verdict]),
    [
      ['plot-missing-api.mjs', 'failed'],
      ['plot-serves.mjs', 'loaded'],
      ['plot-usage.mjs', 'ran'],
    ],
  );
});

/** The lines of the `node-floor` job in ci.yml, with the comment block above it. */
const nodeFloorJob = () => {
  const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const from = ci.indexOf('  # ── The adopter floor');
  const start = ci.indexOf('\n  node-floor:\n');
  assert.ok(from !== -1 && start > from, 'ci.yml holds the node-floor job and its comment');
  const next = ci.slice(start + 1).search(/\n {2}[#a-z]/);
  return ci.slice(from, start + 1 + next);
};

// `host.test.ts` names the shipped scripts too and runs in `helper-contracts-*`
// only; the job's comment says why.
test('the Node 22.18 job runs every test that names a shipped .ts script', () => {
  const job = nodeFloorJob();
  const ran = [...job.matchAll(/^ {12}(test\/reconcile\/\S+\.test\.ts)$/gm)].map((m) => m[1]);
  const shipped = fs.readdirSync(scripts).filter((f) => f.endsWith('.ts'));
  const naming = fs
    .readdirSync(path.join(root, 'test', 'reconcile'))
    .filter((f) => /\.test\.(ts|mjs)$/.test(f) && f !== 'host.test.ts')
    .filter((f) => {
      const text = fs.readFileSync(path.join(root, 'test', 'reconcile', f), 'utf8');
      return shipped.some((s) => text.includes(s));
    })
    .map((f) => `test/reconcile/${f}`);
  assert.deepEqual([...ran].sort(), naming.sort());
  assert.match(job, /node test\/reconcile\/node-floor-smoke\.ts/);
});

test('the Node 22.18 job names each excluded bundle', () => {
  const job = nodeFloorJob();
  for (const name of EXCLUDED) assert.ok(job.includes(`\`${name}\``), `the node-floor job does not name ${name}`);
  assert.match(job, /node-version: 22\.18\.0/);
});
