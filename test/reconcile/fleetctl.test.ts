// Contract test for skills/plot/scripts/plot-fleetctl.sh — fleet control's
// mechanics, and the five refusals that stand between a person and an installed
// unit.
//
// THE REFUSALS ARE THE SUBJECT, because each is a measurement and each fails
// silently later if it is skipped. The worst of them is the node one: the unit
// bakes `$NODE` in permanently, so a wrong interpreter is a daemon that keeps
// restarting long after anybody is watching. Measured 2026-09-05 on the
// operator's own machine — `command -v node` answered 26.7.0 against a repo
// pinned to 24.
//
// NOTHING HERE TOUCHES THE REAL INIT SYSTEM. A test that ran `launchctl
// bootstrap` would install a job on the machine running the suite, and this
// suite runs on a machine that already supervises a live fleet. So the load is
// never reached: every case either refuses before it, or exercises the fill
// through the sourced form.
//
// AND EVERY CASE RUNS UNDER ITS OWN LABEL, which is the other half of that.
// `launchctl` keys by LABEL and answers about the whole machine — no `HOME`
// override reaches it — so a sandbox using the real label reads the operator's
// live fleet as its own. Measured here: `--status` reported `running` where
// the test had installed nothing, and `--start` refused with *already loaded*
// about a unit no test wrote. `sandbox()` mints a label per case and the runs
// pass it as `PLOT_FLEET_LABEL`; the suite never unloads anything, because
// `--stop` ends work in flight and is a person's call.
//
// CORRECTED 2026-09-22: BOTH SENTENCES WERE FALSE FOR THE FILE'S WHOLE LIFE.
// 9 of 21 call sites passed the label and none of the three `--stop` sites did,
// so those runs reached launchd under the production label and unloaded this
// machine's own supervisor — proven by loading a decoy under
// `com.plot-pm.registryd` and watching the suite boot it out. The claim is now
// enforced rather than asserted: `sandbox()` mints a `guardBin` with stub
// `launchctl` and `systemctl`, `run()` REFUSES a call that does not pass it,
// and the decoy survives.
//
// CI IS `ubuntu-latest` ONLY, so the launchd arm cannot run there at all — and
// that is the arm a macOS operator uses. What IS assertable everywhere is that
// both units FILL with no placeholder left and PARSE, which is what the last
// group below checks. Actually loading the plist stays a manual release step.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isOwn, record, signalOwn, signalRecorded } from './own-process.ts';
import { execFailure } from './exec-failure.ts';

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned — never by a glob over the shared temp directory.
const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');
const units = path.join(repo, 'skills', 'plot', 'units');

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/**
 * `ps`, `lsof` and `id` stubs that answer from fixture files, for the second
 * `--status` block, and pass every other call through to the real binary.
 *
 * THEY GO INTO EVERY STUB DIRECTORY, not only the cases about the block.
 * `--status` now reads the machine's process table, and a case that ran the
 * real `ps` would read the developer's own boards and scans and print a block
 * nobody asked about. With no `PLOT_TEST_PROCS` the snapshot is empty, which is
 * the machine with no Plot process on it.
 *
 * Only the exact snapshot call is answered from the fixture: the worker-state
 * probes call `ps -o lstart= -p <pid>` and `ps -o pid=,ppid=,time= -ax`, and
 * those still reach the real `ps`. `lsof` answers `-p <pid>` from
 * `<procs>/cwd/<pid>` and otherwise prints nothing and exits 1, which is the
 * shape measured for another user's process. `id -un <uid>` answers from
 * `<procs>/users/<uid>`.
 *
 * @param bin - the stub directory to write into
 */
const writeProcStubs = (bin: string) => {
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('ps', [
    'if [ "$*" = "axww -o pid=,ppid=,uid=,args=" ]; then',
    '  [ -n "${PLOT_TEST_PROCS:-}" ] && cat "$PLOT_TEST_PROCS/ps" 2>/dev/null',
    '  exit 0',
    'fi',
    // `PLOT_TEST_PS_ARGS_CALLS` counts the args-list reads, so a case can prove `--status` reads it once.
    'if [ "$*" = "axww -o args=" ] && [ -n "${PLOT_TEST_PS_ARGS_CALLS:-}" ]; then echo x >> "$PLOT_TEST_PS_ARGS_CALLS"; fi',
    'for p in /bin/ps /usr/bin/ps; do [ -x "$p" ] && exec "$p" "$@"; done',
    'exit 127',
  ].join('\n'));
  write('lsof', [
    // `PLOT_TEST_LSOF_HANG` makes every call hang the way an `lsof` in
    // uninterruptible kernel wait does, and records its pid there for the case to end.
    "if [ -n \"${PLOT_TEST_LSOF_HANG:-}\" ]; then echo $$ > \"$PLOT_TEST_LSOF_HANG/hung.$3\"; echo x >> \"$PLOT_TEST_LSOF_HANG/calls.$3\"; exec bash -c 'exec -a \"$0\" sleep 30' \"lsof -a -p $3 -d cwd -Fn\"; fi",
    'f="${PLOT_TEST_PROCS:-/nonexistent}/cwd/$3"',
    '[ -f "$f" ] || exit 1',
    'printf \'p%s\\nfcwd\\nn%s\\n\' "$3" "$(cat "$f")"',
  ].join('\n'));
  write('id', [
    'if [ "${1:-}" = -un ] && [ -n "${2:-}" ] && [ -f "${PLOT_TEST_PROCS:-/nonexistent}/users/$2" ]; then',
    '  cat "$PLOT_TEST_PROCS/users/$2"; exit 0',
    'fi',
    'for p in /usr/bin/id /bin/id; do [ -x "$p" ] && exec "$p" "$@"; done',
    'exit 127',
  ].join('\n'));
};

/**
 * A repository shaped like an adopting project: a git root, a `.nvmrc`, and
 * `skills/plot/scripts/` holding copies of the scripts under test.
 *
 * REAL COPIES rather than a symlink to the repo, because `--start` composes
 * `$repo_root/skills/plot/scripts/board/plot-fleetd.mjs` and the whole point
 * of refusal 1 is that this file may be absent.
 *
 * @param opts.nvmrc - the pinned major written to `.nvmrc` ('' writes no file)
 * @param opts.registryd - whether to place a stand-in supervisor artifact.
 *   `--start`/`--once` resolve `board/plot-fleetd.mjs` unconditionally,
 *   regardless of LABEL, so this writes the stand-in there; `plot-registryd.mjs`
 *   is a separate name the process-classifier tests stub directly, never a
 *   file the real resolution looks for.
 * @param opts.writeProbe - the stand-in for `board/plot-write-probe.mjs`,
 *   REFUSAL 5's probe. Defaults to `proceed`/exit 0, same as an observed `yes`
 *   — every case not ABOUT the probe needs one that passes, the same reason
 *   `registryd` above defaults to a stand-in that exits 0. `'refuse'` writes
 *   a stub that prints `refuse` and exits 1, matching an observed `no`;
 *   `'crash'` writes no file at all, reproducing a probe that could not run.
 */
function sandbox(
  label: string,
  { nvmrc = process.versions.node.split('.')[0], registryd = true, writeProbe = 'proceed' } = {},
) {
  // NESTED ONE LEVEL, and that is not tidiness. The default `Worktree root` is
  // `repo_root/..`, so a sandbox sitting directly in $TMPDIR enumerates every
  // OTHER sandbox as its own fleet — measured here on the first run, where an
  // empty repository reported eleven desks belonging to other test cases.
  const box = fs.realpathSync(scratch(`plot-fleetctl-${label}-`));
  const root = path.join(box, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Plot Test');
  git(root, 'config', 'commit.gpgsign', 'false');

  const dst = path.join(root, 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of ['plot-fleetctl.sh', 'plot-worker-state.sh', 'plot-config.sh', 'plot-monitor-subject.sh', 'plot-desk-root.sh', 'plot-desk-dirt.sh', 'board/plot-desk-root.mjs', 'board/plot-old-label.mjs', 'board/plot-fleetctl-start.mjs', 'board/plot-restart-stopped-command.mjs', 'board/plot-fleet-controls.mjs']) {
    const src = path.join(scripts, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dst, f));
  }
  fs.chmodSync(path.join(dst, 'plot-fleetctl.sh'), 0o755);
  fs.cpSync(units, path.join(root, 'skills', 'plot', 'units'), { recursive: true });

  if (registryd) fs.writeFileSync(path.join(dst, 'board', 'plot-fleetd.mjs'), 'process.exit(0);\n');
  if (writeProbe === 'proceed') {
    fs.writeFileSync(path.join(dst, 'board', 'plot-write-probe.mjs'), 'process.exit(0);\n');
  } else if (writeProbe === 'refuse') {
    fs.writeFileSync(
      path.join(dst, 'board', 'plot-write-probe.mjs'),
      'console.error("plot-fleetctl: The worker command was refused every write it tried (no marker file appeared after the probe run)."); process.exit(1);\n',
    );
  }
  // 'crash' writes no file: the real entry point's own MODULE_NOT_FOUND.
  if (nvmrc) fs.writeFileSync(path.join(root, '.nvmrc'), `${nvmrc}\n`);

  // A LABEL THIS MACHINE DOES NOT HOLD, and a distinct one per sandbox.
  //
  // `supervisor_loaded` asks launchd, which keys by LABEL and is MACHINE-GLOBAL
  // — no `HOME` override reaches it. Measured here: this machine supervises a
  // live fleet, so every sandbox using the real label read that fleet as its
  // own and `--status` reported `running` where the test had installed nothing.
  //
  // THE BRIEF PRESCRIBES EXACTLY THIS: test "under a different label, never by
  // unloading the running one" — `--stop` ends work in flight and is a person's
  // call, so a suite may never take that route.
  //
  // PER-SANDBOX rather than one spare label, because `node --test` runs files
  // concurrently: a shared label would let two sandboxes see each other's
  // plist, the same cross-talk this function's own worktree-root comment
  // describes. The pid keeps concurrent runs of the suite apart too.
  const fleetLabel = `com.plot-pm.registryd.test-${label}-${process.pid}`;

  // A `launchctl` THIS SUITE CANNOT REACH PAST, and it is the guard rather
  // than the label.
  //
  // The label above is necessary and was not sufficient: `run()` defaulted its
  // env, so a call that forgot `PLOT_FLEET_LABEL` inherited the OPERATOR'S
  // environment where it is unset, `plot-fleetctl.sh:84` fell back to
  // `com.plot-pm.registryd`, and `:672` ran `launchctl bootout` on it.
  // Measured 2026-09-22: **9 of 21 call sites passed a label and none of the
  // three `--stop` sites did**; this machine's supervisor went down three
  // times in one morning, each within two minutes of a suite run.
  //
  // WHY THE PATH AND NOT THE ARGUMENT. A required label closes ONE direction —
  // a call that unloads the operator's unit. It cannot close the other: a
  // sandbox whose plist is BOOTSTRAPPED under the production label occupies it,
  // and an operator cannot tell the two apart because both present as a
  // supervisor that is not there. A stub on `PATH` cannot `bootout` a real unit
  // and cannot `bootstrap` a leaked one, so one seam closes both. It also sees
  // a wrong-but-present label, which an unset-check never can.
  //
  // AND IT MAKES THE LAUNCHD ARM RUN ON CI, which has no launchd at all — the
  // reason `stubPlatform` already gives for existing, applied to every case
  // rather than two.
  const guardBin = path.join(box, 'guard-bin');
  fs.mkdirSync(guardBin, { recursive: true });
  for (const [name, body] of [
    // THE REAL EXIT CODES, so the arms under test see what they would see.
    // `113` is what launchctl answers for an absent label and is the code that
    // once reached the board; `supervisor_loaded` normalises it.
    ['launchctl', 'exit 113'],
    ['systemctl', 'exit 3'],
  ]) {
    const f = path.join(guardBin, name);
    fs.writeFileSync(f, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(f, 0o755);
  }
  writeProcStubs(guardBin);

  // A DEFAULT HARNESS, IN ITS OWN DIRECTORY AND NOT IN `guardBin`.
  //
  // `--start` resolves the agent harness on PATH and refuses when it cannot,
  // so every case that fills a unit needs one. Until this existed the suite
  // took it from the DEVELOPER'S OWN PATH: nine cases that never mention a
  // harness passed on a machine with `claude` installed and failed on CI with
  // `cannot resolve the agent harness 'claude'`.
  //
  // IT IS A SEPARATE DIRECTORY BECAUSE `guardBin` GOES FIRST. `startWith`
  // builds its own PATH and puts a case's stub dir after `guardBin`, so a
  // `claude` in `guardBin` would outrank the stub the case named and
  // `--start puts the resolved harness first` would assert against the wrong
  // binary. This dir is appended by `run()` instead, and `startWith`'s
  // explicit PATH leaves it out entirely — a case about the harness gets no
  // default, which is what those cases are for.
  const harnessBin = path.join(box, 'harness-default-bin');
  fs.mkdirSync(harnessBin, { recursive: true });
  const defaultHarness = path.join(harnessBin, 'claude');
  fs.writeFileSync(defaultHarness, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(defaultHarness, 0o755);

  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  return { root, box, fleetLabel, guardBin, harnessBin, ctl: path.join(dst, 'plot-fleetctl.sh') };
}

/** What `sandbox()` returns. */
type Sandbox = ReturnType<typeof sandbox>;

/** A held label's working directory: a path, `null` for none, or one derived from the sandbox. */
type WorkdirFor = string | null | ((s: Sandbox) => string);

// THE GUARD IS THE FIRST ARGUMENT AFTER THE CWD, AND IT IS REFUSED WHEN ABSENT.
//
// See `sandbox()`'s `guardBin` for what this closes and why the PATH rather
// than the label. The refusal is the gate per CLAUDE.md's *Gates Over Rules*:
// this file's header claimed *"the suite never unloads anything"* for its whole
// life and nothing enforced it, which is exactly a rule. A throw cannot be
// talked past.
//
// A CALLER MAY STILL OVERRIDE `PATH` through `env` — `stubPlatform`'s two cases
// do, deliberately, to drive a LOADED launchd. That is a stub too, so the
// guarantee holds: what this refuses is reaching the machine's own binary.
// THE PATH A CASE BUILDS, plus the sandbox's default harness at the END.
//
// Thirteen cases override PATH to put a platform stub first, which discards
// the harness dir `run()` appends. Each still needs a resolvable harness for
// `--start` to fill a unit at all, and none of them is about the harness — so
// the default goes last, where a case's own stub always outranks it.
const withHarness = (box: string, ...dirs: (string|undefined)[]) => [...dirs, path.join(box, 'harness-default-bin')].join(':');

function run(ctl: string, args: string[], cwd: string|undefined, guardBin: string|undefined, env: Record<string, string|undefined> = {}) {
  if (typeof guardBin !== 'string' || guardBin === '') {
    throw new Error(
      'fleetctl.test: run() needs the sandbox guard bin — an unguarded run '
      + "reaches this machine's launchctl and can unload the operator's own "
      + 'supervisor',
    );
  }
  try {
    return {
      status: 0,
      out: execFileSync('bash', [ctl, ...args], {
        encoding: 'utf8',
        cwd,
        timeout: 60000,
        env: {
          ...process.env,
          PLOT_FLEET_LABEL: undefined,
          // The sandbox's default harness sits AFTER `guardBin` and after the
          // machine's PATH, so it answers only when nothing else does. A case
          // that names its own harness dir overrides PATH entirely.
          PATH: `${guardBin}:${process.env.PATH}:${path.join(path.dirname(guardBin), 'harness-default-bin')}`,
          ...env,
        },
      }),
    };
  } catch (e) {
    const f = execFailure(e);
    return { status: f.status ?? 1, out: (f.stdout ?? '') + (f.stderr ?? '') };
  }
}

// ── The verbs refuse to be guessed ────────────────────────────────────────────

test('fleetctl: no verb is a refusal, not a default', () => {
  const { root, ctl, guardBin } = sandbox('noverb');
  const r = run(ctl, [], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /one of --status, --once, --start, --restart, --stop/);
});

test('fleetctl: an unknown argument is named rather than ignored', () => {
  const { root, ctl, guardBin } = sandbox('unknown');
  const r = run(ctl, ['--restart', '3'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /unknown argument '3'/);
});

test('fleetctl: --wait takes a number', () => {
  const { root, ctl, guardBin } = sandbox('waitarg');
  const r = run(ctl, ['--stop', '--wait', 'soon'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /--wait needs a number, got 'soon'/);
});

// ── Refusal 1: nothing to start ───────────────────────────────────────────────

test('refusal: no supervisor artifact names the build that makes one', () => {
  const { root, ctl, guardBin } = sandbox('noartifact', { registryd: false });
  const r = run(ctl, ['--start'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /no supervisor artifact/);
  assert.match(r.out, /pnpm build:board/);
});

test('refusal: --once refuses the same absence, and says the same repair', () => {
  const { root, ctl, guardBin } = sandbox('noartifact-once', { registryd: false });
  const r = run(ctl, ['--once'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /no supervisor artifact/);
  assert.match(r.out, /pnpm build:board/);
});

// ── Refusal 2: the wrong node, which is the one that fails silently later ─────

test('refusal: a node that is not the pinned major, before anything is written', () => {
  const { root, ctl, guardBin } = sandbox('wrongnode', { nvmrc: '99' });
  const r = run(ctl, ['--start'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /Plot pins 99/);
  assert.match(r.out, /bakes/);
  assert.match(r.out, /nvm use/);
});

test('refusal: the wrong node refuses --dry-run too — a probe is not a preview', () => {
  const { root, ctl, guardBin } = sandbox('wrongnode-dry', { nvmrc: '99' });
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin);
  assert.equal(r.status, 1);
  assert.match(r.out, /Plot pins 99/);
});

test('refusal: the wrong node leaves no unit behind', () => {
  const { root, ctl, guardBin } = sandbox('wrongnode-clean', { nvmrc: '99' });
  const home = path.join(root, 'home');
  fs.mkdirSync(home);
  run(ctl, ['--start'], root, guardBin, { HOME: home });
  // Nothing was filled: the probe runs before the first write.
  assert.equal(fs.existsSync(path.join(home, 'Library', 'LaunchAgents')), false);
  assert.equal(fs.existsSync(path.join(home, '.config', 'systemd')), false);
});

// ── The pin is read from .nvmrc, not from `engines` ───────────────────────────

test('the pin is .nvmrc — engines says >=26, which is a floor', () => {
  const { root, ctl } = sandbox('pin', { nvmrc: '24' });
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'; printf '%s' "$(pinned_major)"`;
  const out = execFileSync('bash', ['-c', probe], { encoding: 'utf8', cwd: root });
  assert.equal(out, '24');
});

test('no Plot .nvmrc reads as an empty pin, and --start refuses on it rather than skipping', () => {
  // THE EMPTY PIN WAS THE BUG. `[ -n "$want" ]` skipped refusal 2 on it, so
  // every consumer without a `.nvmrc` installed whatever node was on PATH.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('nopin', { nvmrc: '' });
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'; printf '[%s]' "$(pinned_major)"`;
  const out = execFileSync('bash', ['-c', probe], { encoding: 'utf8', cwd: root });
  assert.equal(out, '[]');

  const home = fakeHome(box);
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 1);
  assert.match(r.out, /cannot read Plot's node pin/);
  assert.match(r.out, /broken or partial installation/);
});

// ── --status starts nothing, and says so by its exit code ─────────────────────

test('--status starts nothing and reports the platform', () => {
  const { root, ctl, guardBin } = sandbox('status');
  const r = run(ctl, ['--status'], root, guardBin);
  assert.match(r.out, /^platform: /m);
  assert.match(r.out, /^summary: agents_running=\d+ /m);
  // No unit was filled by asking.
  assert.equal(fs.existsSync(path.join(root, '.plot', 'logs')), false);
});

test('--status names the fleet root when there are no worktrees', () => {
  const { root, ctl, guardBin } = sandbox('statusempty');
  const r = run(ctl, ['--status'], root, guardBin);
  assert.match(r.out, /no fleet worktrees under/);
});

// ── --status prints the board's state of each desk beside the shell's ────────

/** A stand-in `plot-ask.mjs` answering `desk-states` from a basename → state map, and recording its calls. */
const stubDeskStates = (root: string, states: { "desk-agree"?: string; "desk-differ"?: string; "desk-merged"?: string; "desk-open"?: string; }) => {
  const log = path.join(root, 'ask-calls.log');
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-ask.mjs'), [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    `fs.appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + '\\n');`,
    `const states = ${JSON.stringify(states)};`,
    "if (process.argv[2] === 'desk-states') for (const d of process.argv.slice(3)) process.stdout.write(`${d}\\t${states[path.basename(d)] ?? 'unknown'}\\n`);",
  ].join('\n'));
  return log;
};

test('--status prints the board state beside the shell state of each desk, and differs where they disagree', () => {
  const { root, ctl, guardBin } = sandbox('status-board');
  const agree = path.join(root, '.worktrees', 'desk-agree');
  const differ = path.join(root, '.worktrees', 'desk-differ');
  git(root, 'worktree', 'add', '-q', '-b', 'desk-agree', agree);
  git(root, 'worktree', 'add', '-q', '-b', 'desk-differ', differ);
  const log = stubDeskStates(root, { 'desk-agree': 'none', 'desk-differ': 'running' });
  try {
    const r = run(ctl, ['--status'], root, guardBin);
    assert.match(r.out, /^  desk-agree  none  board: none$/m, r.out);
    assert.match(r.out, /^  desk-differ  none  board: running \(differs\)$/m, r.out);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.deepEqual(calls.map((c) => c.split(' ')[0]), ['desk-states', 'desk-quiet'], 'each question is asked once per command, not once per desk');
    assert.match(calls[0], /^desk-states .*desk-agree .*desk-differ$/);
    assert.match(calls[1], /^desk-quiet .*desk-agree .*desk-differ$/);
  } finally {
    fs.rmSync(agree, { recursive: true, force: true });
    fs.rmSync(differ, { recursive: true, force: true });
  }
});

test('--status prints no board state where the bundle is missing', () => {
  const { root, ctl, guardBin } = sandbox('status-noboard');
  const desk = path.join(root, '.worktrees', 'desk-a');
  git(root, 'worktree', 'add', '-q', '-b', 'desk-a', desk);
  try {
    const r = run(ctl, ['--status'], root, guardBin);
    assert.match(r.out, /^  desk-a  none$/m, r.out);
  } finally {
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--status prints merged (PR #N) for a dead worker whose branch the PR index settles as merged', () => {
  const { root, ctl, guardBin } = sandbox('status-merged');
  const merged = path.join(root, '.worktrees', 'desk-merged');
  const open = path.join(root, '.worktrees', 'desk-open');
  git(root, 'worktree', 'add', '-q', '-b', 'desk-merged', merged);
  git(root, 'worktree', 'add', '-q', '-b', 'desk-open', open);
  stubDeskStates(root, { 'desk-merged': 'none\tmerged (PR #77)', 'desk-open': 'none' });
  try {
    const r = run(ctl, ['--status'], root, guardBin);
    assert.match(r.out, /^  desk-merged  merged \(PR #77\)  board: none$/m, r.out);
    assert.match(r.out, /^  desk-open  none  board: none$/m, r.out);
    assert.doesNotMatch(r.out, /restart/i, r.out);
  } finally {
    fs.rmSync(merged, { recursive: true, force: true });
    fs.rmSync(open, { recursive: true, force: true });
  }
});

test('--status names a usage-limit wait only for a numeric reset that lies ahead', () => {
  const { root, ctl, guardBin } = sandbox('status-limited');
  const shapes: [string, string, boolean][] = [
    ['desk-ahead', `${Math.floor(Date.now() / 1000) + 3600}\t2099-01-01T00:00:00Z\n`, true],
    ['desk-past', `${Math.floor(Date.now() / 1000) - 3600}\t2000-01-01T00:00:00Z\n`, false],
    ['desk-junk', 'soon\t2099-01-01T00:00:00Z\n', false],
    ['desk-empty', '\t2099-01-01T00:00:00Z\n', false],
  ];
  const sleepers: string[] = [];
  const desks: string[] = [];
  try {
    for (const [name, limited] of shapes) {
      const desk = path.join(root, '.worktrees', name);
      git(root, 'worktree', 'add', '-q', '-b', name, desk);
      desks.push(desk);
      const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
      sleepers.push(sleeper);
      fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);
      fs.writeFileSync(path.join(desk, '.plot-worker.limited'), limited);
    }
    const r = run(ctl, ['--status'], root, guardBin);
    for (const [name, , waits] of shapes) {
      const line = r.out.split('\n').find((l: string) => l.startsWith(`  ${name}  running`)) ?? '';
      assert.equal(/waiting on a usage limit until 2099-01-01T00:00:00Z/.test(line), waits, `${name}: ${r.out}`);
    }
  } finally {
    for (const sleeper of sleepers) signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    for (const desk of desks) fs.rmSync(desk, { recursive: true, force: true });
  }
  // Only the pids this case recorded are read, never the whole process list.
  const alive = (pid: string) => isOwn(pid, { command: 'sleep 30' });
  const until = Date.now() + 2_000;
  while (sleepers.some(alive) && Date.now() < until) execFileSync('sleep', ['0.1']);
  assert.deepEqual(sleepers.filter(alive), [], 'a sleeper this case started is still alive');
});

// ── --status reads each running desk's quiet through the domain ──────────────

/** Copies the built `plot-ask.mjs` into the sandbox, so `--status` asks the real rule. */
const realAsk = (root: string) => fs.copyFileSync(path.join(scripts, 'board', 'plot-ask.mjs'), path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-ask.mjs'));

/** Writes `name` in `dir` with an mtime `seconds` in the past. */
const aged = (dir: string, name: string, seconds: number) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x\n');
  const at = new Date(Date.now() - seconds * 1000);
  fs.utimesSync(file, at, at);
};

/** A desk under `.worktrees` whose worker is a live sleeper; `worktree: false` makes a plain directory with no HEAD. */
const runningDesk = (root: string, name: string, { worktree = true } = {}) => {
  const desk = path.join(root, '.worktrees', name);
  if (worktree) {
    git(root, 'worktree', 'add', '-q', '-b', name, desk);
    const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'old'], { cwd: desk, env: { ...process.env, GIT_AUTHOR_DATE: old, GIT_COMMITTER_DATE: old } });
  } else {
    fs.mkdirSync(desk, { recursive: true });
  }
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);
  return { desk, sleeper };
};

const lineOf = (out: string, name: string) => out.split('\n').find((l: string|string[]) => l.includes(` ${name}  running`)) ?? '';

test('--status reads quiet from the newest live signal, not from the log alone', () => {
  const { root, ctl, guardBin } = sandbox('status-quiet');
  realAsk(root);
  const { desk, sleeper } = runningDesk(root, 'desk-quiet');
  try {
    aged(desk, '.plot-worker.log', 7200);
    aged(desk, '.plot-worker.pass', 60);
    const r = run(ctl, ['--status'], root, guardBin);
    const quiet = Number(/ — quiet (\d+)s/.exec(lineOf(r.out, 'desk-quiet'))?.[1]);
    assert.ok(quiet >= 60 && quiet < 300, r.out);
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--status names a future usage-limit wait in place of the quiet reading', () => {
  const { root, ctl, guardBin } = sandbox('status-quiet-limited');
  realAsk(root);
  const { desk, sleeper } = runningDesk(root, 'desk-limited');
  try {
    aged(desk, '.plot-worker.pass', 60);
    fs.writeFileSync(path.join(desk, '.plot-worker.limited'), `${Math.floor(Date.now() / 1000) + 3600}\t2099-01-01T00:00:00Z\n`);
    const line = lineOf(run(ctl, ['--status'], root, guardBin).out, 'desk-limited');
    assert.match(line, /waiting on a usage limit until 2099-01-01T00:00:00Z/, line);
    assert.doesNotMatch(line, /quiet/, line);
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--status prints no quiet for a desk with none of the four signals', () => {
  const { root, ctl, guardBin } = sandbox('status-quiet-none');
  realAsk(root);
  const { desk, sleeper } = runningDesk(root, 'desk-silent', { worktree: false });
  try {
    // The ceiling keeps `git -C <desk>` from reading the sandbox's own HEAD.
    const r = run(ctl, ['--status'], root, guardBin, { GIT_CEILING_DIRECTORIES: path.join(root, '.worktrees') });
    const line = lineOf(r.out, 'desk-silent');
    assert.match(line, /running \(pid \d+\)/, r.out);
    assert.doesNotMatch(line, /quiet/, line);
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

// ── --stop orchestrates the one stop rule, and takes the supervisor last ──────

test('--stop with nothing running still reports, and does not invent an agent', () => {
  const { root, ctl, guardBin } = sandbox('stopempty');
  const r = run(ctl, ['--stop'], root, guardBin);
  assert.match(r.out, /no agents on a branch/);
  assert.match(r.out, /supervisor/);
});

test('--stop calls plot-dispatch --stop once per branch, and the supervisor last', () => {
  const { root, ctl, guardBin } = sandbox('stoporder');
  // A desk with a live worker, and a `plot-dispatch.sh` that records the call
  // rather than signalling anything. THE ORDER IS THE ASSERTION: an agent
  // stopped after the supervisor was unloaded would have been unwatched for the
  // length of the shutdown.
  const desk = path.join(root, '.worktrees', 'feature-a');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/a', desk);

  // A live process the state reader will find, and the pid file it reads.
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);

  const log = path.join(root, 'calls.log');
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\necho "dispatch $*" >> "${log}"\nps -o command= -p ${sleeper} | grep -qx 'sleep 30' && kill ${sleeper} 2>/dev/null\nexit 0\n`);
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);

  const r = run(ctl, ['--stop', '--wait', '10'], root, guardBin);
  try {
    const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
    assert.match(calls, /dispatch --stop feature\/a/,
      'the one stop rule was called with the branch named');
    assert.match(r.out, /feature\/a\s+signalled/);
    // The supervisor is ACTED ON after the branch, always. The header line
    // ("stopping 1 agent, then the supervisor") names the plan and is not the
    // act, so the comparison is against the outcome line.
    const iBranch = r.out.indexOf('feature/a  signalled');
    const iSuper = r.out.search(/supervisor (unloaded|was not loaded|did NOT unload)/);
    assert.ok(iBranch >= 0, 'the branch was reported');
    assert.ok(iSuper > iBranch, 'the supervisor is acted on last');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

// ── --stop records exactly the branches it confirmed stopped, and --start ────
// ── restarts exactly that list, through the restart controller ───────────────
//
// THE BUG: a branch stopped directly through `plot-dispatch.sh --stop`, never
// through `plot-fleetctl.sh --stop`, must never appear on the record a later
// `--start` reads — that record is this file's loop alone, and a direct
// dispatch stop never runs through it.

test('--stop records a confirmed-stopped branch, and --start restarts it through the restart controller', () => {
  const { root, ctl, guardBin } = sandbox('record-restart');
  // A Worker command, so the controller's refusal comes from the restart rule
  // and not from a missing config key. `unattended` refuses before it runs.
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Worker command:** false\n');
  const desk = path.join(root, '.worktrees', 'feature-a');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/a', desk);

  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);

  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\nps -o command= -p ${sleeper} | grep -qx 'sleep 30' && kill ${sleeper} 2>/dev/null\nexit 0\n`);
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);

  try {
    run(ctl, ['--stop', '--wait', '10'], root, guardBin);

    const recordPath = path.join(root, '.plot', 'state', 'fleet-stopped.json');
    assert.ok(fs.existsSync(recordPath), 'no stopped-branches record was written');
    const stoppedRecord = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.deepEqual(stoppedRecord.branches, ['feature/a']);
    assert.deepEqual(stoppedRecord.worktrees, { 'feature/a': desk }, 'the desk path was not recorded beside its branch');

    // --start's restart call, in isolation from the launchd/unit machinery this
    // file's header says the suite cannot reach — the bundle `--start` calls is
    // the subject here, not the unit load ahead of it.
    const bundle = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-restart-stopped-command.mjs');
    const restarted = spawnSync('node', [bundle], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PLOT_UNATTENDED: '1' },
    });
    const out = (restarted.stdout ?? '') + (restarted.stderr ?? '');
    // THIS SANDBOX HAS NO BRIDGED PULSE, as after a --stop older than the
    // bridge's age bound. Only the recorded desk path reaches the worktree, and
    // `unattended` is the first refusal past the worktree lookup; without the
    // path the controller refuses `no-pulse` instead.
    assert.match(out, /feature\/a: refused unattended/,
      `the recorded desk path did not carry the branch past the worktree lookup:\n${out}`);
    // `unattended` is not a final refusal (restartKept), so the pass writes the
    // branch back with its desk path for a later attended --start.
    assert.ok(fs.existsSync(recordPath), 'an unattended refusal dropped the record');
    const kept = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.deepEqual(kept.branches, ['feature/a'], 'the refused branch left the record');
    assert.deepEqual(kept.worktrees, { 'feature/a': desk }, 'the kept branch lost its desk path');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('a second --stop with nothing running keeps the first stop\'s record, and --start restarts its branch through the restart controller', () => {
  const { root, ctl, guardBin } = sandbox('second-stop');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Worker command:** false\n');
  const desk = path.join(root, '.worktrees', 'feature-a');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/a', desk);

  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);

  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\nps -o command= -p ${sleeper} | grep -qx 'sleep 30' && kill ${sleeper} 2>/dev/null\nexit 0\n`);
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);

  try {
    run(ctl, ['--stop', '--wait', '10'], root, guardBin);
    const recordPath = path.join(root, '.plot', 'state', 'fleet-stopped.json');
    assert.ok(fs.existsSync(recordPath), 'the first --stop wrote no stopped-branches record');
    const first = fs.readFileSync(recordPath, 'utf8');
    assert.deepEqual(JSON.parse(first).branches, ['feature/a']);

    // The agent is gone now, so this --stop confirms no branch stopped.
    run(ctl, ['--stop', '--wait', '10'], root, guardBin);
    assert.ok(fs.existsSync(recordPath), 'the second --stop removed the record');
    assert.equal(fs.readFileSync(recordPath, 'utf8'), first, 'the second --stop changed the first stop\'s record');

    const bundle = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-restart-stopped-command.mjs');
    const restarted = spawnSync('node', [bundle], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PLOT_UNATTENDED: '1' },
    });
    const out = (restarted.stdout ?? '') + (restarted.stderr ?? '');
    // `unattended` is the restart controller's first refusal past the worktree
    // lookup, so reaching it proves the first list's branch reached the controller.
    assert.match(out, /feature\/a: refused unattended/,
      `--start did not reach the restart controller with the first stop's branch:\n${out}`);
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('a branch stopped directly via plot-dispatch.sh --stop, bypassing plot-fleetctl.sh --stop, never reaches the record', () => {
  const { root } = sandbox('bypass-stop');
  const desk = path.join(root, '.worktrees', 'feature-b');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/b', desk);

  try {
    // A direct call, exactly as the bug report names it — never through
    // plot-fleetctl.sh, so plot-fleetctl's --stop loop never ran at all.
    execFileSync('bash', [path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), '--stop', 'feature/b'], {
      cwd: root,
      stdio: 'ignore',
    }).toString?.();
  } catch {
    // plot-dispatch.sh may refuse with no real desk state behind it; what
    // matters is that plot-fleetctl.sh --stop's loop never ran.
  }

  const recordPath = path.join(root, '.plot', 'state', 'fleet-stopped.json');
  assert.equal(fs.existsSync(recordPath), false,
    'a directly-dispatch-stopped branch produced a fleet-level stopped record');

  // With no record at all, --start's restart pass restarts nothing.
  const bundle = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-restart-stopped-command.mjs');
  const out = execFileSync('node', [bundle], { cwd: root, encoding: 'utf8' });
  assert.match(out, /no stopped branches recorded/);
  fs.rmSync(desk, { recursive: true, force: true });
});

test('--start runs the restart pass before dispatch, so dispatch counts the restarted loops', () => {
  // `plot-dispatch.sh --start` counts live loops against the machine bound. A
  // restart pass after it starts workers that count never saw, so N stopped
  // agents restarted beside N new ones run 2N. Both stand-ins append their
  // name to one log, and the log's order is the assertion.
  const { root, box, ctl, guardBin } = sandbox('restart-order');
  const scriptsDir = path.join(root, 'skills', 'plot', 'scripts');
  const order = path.join(box, 'call-order');
  fs.writeFileSync(path.join(scriptsDir, 'plot-dispatch.sh'), `#!/usr/bin/env bash\necho dispatch >> '${order}'\nexit 0\n`);
  fs.chmodSync(path.join(scriptsDir, 'plot-dispatch.sh'), 0o755);
  fs.writeFileSync(path.join(scriptsDir, 'board', 'plot-restart-stopped-command.mjs'),
    `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(order)}, 'restart\\n');\n`);
  const bin = stubPlatform(box, {});
  // A launchd that accepts the bootstrap, so the run reaches the agents. Every
  // other question answers 113, the absent label `supervisor_loaded` reads.
  fs.writeFileSync(path.join(bin, 'launchctl'),
    '#!/bin/sh\n[ "$1" = list ] && exit 0\n[ "$1" = bootstrap ] && exit 0\nexit 113\n');
  fs.chmodSync(path.join(bin, 'launchctl'), 0o755);
  const r = run(ctl, ['--start'], root, guardBin, { HOME: fakeHome(box), PATH: withHarness(box, bin, process.env.PATH) });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(fs.readFileSync(order, 'utf8').trim().split('\n'), ['restart', 'dispatch'],
    `the restart pass did not run before dispatch:\n${r.out}`);
});

test('--start skips a recorded branch whose desk a person removed, and exits 0 with no stack trace', () => {
  // Issue #4227: a desk removed after --stop made the restart pass throw ENOENT
  // on the lock write and leave the record unchanged, so every --start threw again.
  const { root } = sandbox('gone-desk');
  const gone = path.join(root, '.worktrees', 'feature-gone');
  const recordPath = path.join(root, '.plot', 'state', 'fleet-stopped.json');
  fs.mkdirSync(path.dirname(recordPath), { recursive: true });
  fs.writeFileSync(recordPath, JSON.stringify({
    v: 1,
    branches: ['feature/gone'],
    worktrees: { 'feature/gone': gone },
    at: '2026-12-14T00:00:00.000Z',
  }));
  const bundle = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-restart-stopped-command.mjs');
  const restarted = spawnSync('node', [bundle], { cwd: root, encoding: 'utf8' });
  const out = (restarted.stdout ?? '') + (restarted.stderr ?? '');
  assert.equal(restarted.status, 0, out);
  assert.match(restarted.stdout ?? '', /feature\/gone: skipped — worktree gone\n/);
  assert.doesNotMatch(out, /ENOENT|\n\s+at /, `the pass printed a stack trace:\n${out}`);
  assert.equal(fs.existsSync(recordPath), false, 'the skipped entry stayed in the record');
});

test('--start reports a restart pass that exits non-zero, and still starts the agents', () => {
  const { root, box, ctl } = sandbox('restart-exit');
  const scriptsDir = path.join(root, 'skills', 'plot', 'scripts');
  const dispatched = path.join(box, 'dispatched');
  fs.writeFileSync(path.join(scriptsDir, 'plot-dispatch.sh'), `#!/usr/bin/env bash\necho dispatch >> '${dispatched}'\nexit 0\n`);
  fs.chmodSync(path.join(scriptsDir, 'plot-dispatch.sh'), 0o755);
  fs.writeFileSync(path.join(scriptsDir, 'board', 'plot-restart-stopped-command.mjs'), 'process.exit(1);\n');
  const bin = stubPlatform(box, {});
  fs.writeFileSync(path.join(bin, 'launchctl'),
    '#!/bin/sh\n[ "$1" = list ] && exit 0\n[ "$1" = bootstrap ] && exit 0\nexit 113\n');
  fs.chmodSync(path.join(bin, 'launchctl'), 0o755);
  // `run` returns stdout alone on a zero exit, and the line goes to stderr.
  const r = spawnSync('bash', [ctl, '--start'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, PLOT_FLEET_LABEL: undefined, HOME: fakeHome(box), PATH: withHarness(box, bin, process.env.PATH) },
  });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  assert.equal(r.status, 0, out);
  assert.match(r.stderr ?? '', /plot-fleetctl: restart of stopped branches exited 1 — see above/);
  assert.equal(fs.readFileSync(dispatched, 'utf8'), 'dispatch\n', `dispatch did not run after the failed pass:\n${out}`);
});

// ── The unload is VERIFIED to a bound, and a reported failure exits non-zero ──
//
// EXIT CODES ARE ASSERTED EXACTLY, never merely zero/non-zero, for the reason
// the `--status` cases above give: a caller gates on the number.

/** Where the sandbox's stop marker lives. */
const stopMarkerOf = (root: string) => path.join(root, '.plot', 'state', 'fleet-stopped');

/** Arm a sandbox with a stop marker, and answer where it is. */
const armedStopMarker = (root: string) => {
  const marker = stopMarkerOf(root);
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '');
  return marker;
};

/** Arm a sandbox with a start marker, and answer where it is. */
function armedMarker(root: string) {
  const marker = path.join(root, '.plot', 'state', 'fleet-start.done');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, 'ts\n');
  return marker;
}

test('--stop polls the unload past a still-loaded first answer, clears the marker, exits 0', () => {
  // THE MEASURED FAILURE, REPRODUCED. `sticky: 2` makes the first two questions
  // after `bootout` answer *still loaded* — which is what the machine answered
  // on 2026-09-24 — so the confirmed arm is reachable only by asking again.
  // A single-sample implementation prints `did NOT unload` here and fails.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopunloadok');
  const marker = armedMarker(root);
  const bin = stubUnload(box, { sticky: 2, workdir: root });
  const r = run(ctl, ['--stop', '--wait', '10'], root, guardBin, {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, 'a confirmed unload is a clean stop');
  assert.match(r.out, /supervisor unloaded/);
  assert.doesNotMatch(r.out, /did NOT unload/,
    'the first still-loaded answer was reported as a failure');
  // THE MARKER IS ASSERTED, NOT ONLY THE TEXT. It is what the next `--status`
  // reads, and leaving it is how a deliberate stop came to render as a crash.
  assert.equal(fs.existsSync(marker), false, 'a confirmed unload clears the start marker');
});

test('--stop keeps the marker and exits 1 when the unload is never confirmed', () => {
  // `sticky: 'forever'` is the supervisor that does not go away — a stuck
  // teardown, or launchd restarting it under `KeepAlive`. `--wait 1` keeps the
  // case fast; the bound is the contract, not its value.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopunloadfail');
  const marker = armedMarker(root);
  const bin = stubUnload(box, { sticky: 'forever', workdir: root });
  const r = run(ctl, ['--stop', '--wait', '1'], root, guardBin, {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 1, 'a stop that printed a failure may not exit 0');
  assert.match(r.out, /did NOT unload within 1s/);
  assert.match(r.out, /pid 4242/,
    'the pid at the bound is the reading that distinguishes a restart from a stuck teardown');
  assert.equal(fs.existsSync(marker), true,
    'an unconfirmed unload keeps the marker: the run it records is still the live one');
  assert.equal(fs.existsSync(stopMarkerOf(root)), false,
    'an unconfirmed unload wrote a stop marker for a supervisor that is still loaded');
});

test('--status after a confirmed --stop reads stopped, not interrupted', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopthenstatus');
  armedMarker(root);
  const bin = stubUnload(box, { sticky: 1, workdir: root });
  const env = {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  };
  const stop = run(ctl, ['--stop', '--wait', '10'], root, guardBin, env);
  assert.equal(stop.status, 0, stop.out);
  assert.equal(fs.existsSync(stopMarkerOf(root)), true, 'a confirmed unload wrote no stop marker');
  const r = run(ctl, ['--status'], root, guardBin, env);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^summary:.*supervisor=down install=stopped$/m, r.out);
  assert.doesNotMatch(r.out, /A --start filled this unit/, 'a deliberate stop still reads as an interrupted start');
  assert.doesNotMatch(r.out, /launchctl bootstrap|fleetd\.log/, r.out);
  assert.match(r.out, /\/plot-fleet --stop ended this fleet/, r.out);
  assert.match(r.out, /start it: \/plot-fleet --start/, r.out);
});

// ── --dry-run works with --start only; every other mode refuses it ───────────
//
// THE BUG: the parser sets `dry_run=1` in any mode, and only --start reads it.
// --stop signalled every agent, unloaded the supervisor and removed the start
// marker under a flag that promised nothing was done (#3099). The fix is a
// refusal immediately after the mode-required check, read from the FINAL
// `$mode` the last-mode-wins parser settles on — never from flag order.

test('--stop --dry-run refuses before it signals an agent, writes a record or unloads the supervisor', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopdryrun');
  const desk = path.join(root, '.worktrees', 'feature-a');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/a', desk);
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);

  const marker = armedMarker(root);
  const log = path.join(root, 'calls.log');
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\necho "dispatch $*" >> "${log}"\nexit 0\n`);
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);
  const bin = stubUnload(box, { sticky: 1, workdir: root });

  try {
    const r = run(ctl, ['--stop', '--dry-run'], root, guardBin, {
      HOME: fakeHome(box, { unit: true, label: fleetLabel }),
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    // Each assertion below catches a different destructive step; asserting
    // only the exit code would pass for a refusal printed after the damage.
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /--dry-run/);
    assert.match(r.out, /--stop/);
    assert.match(r.out, /--start/);
    assert.equal(fs.existsSync(log), false, 'plot-dispatch --stop was called');
    assert.equal(fs.existsSync(path.join(box, 'unload-ticks')), false, 'the supervisor was asked to unload');
    assert.equal(fs.existsSync(marker), true, 'the start marker was removed');
    assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-stopped.json')), false,
      'a stop record was written');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--dry-run --stop (flag first) refuses too — the check reads the final mode, not flag order', () => {
  const { root, ctl, guardBin } = sandbox('dryrunstop');
  const log = path.join(root, 'calls.log');
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\necho "dispatch $*" >> "${log}"\nexit 0\n`);
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);

  const r = run(ctl, ['--dry-run', '--stop'], root, guardBin);
  assert.equal(r.status, 1, r.out);
  assert.equal(fs.existsSync(log), false, 'plot-dispatch --stop was called');
});

test('--once --dry-run and --status --dry-run refuse and name the mode', () => {
  const onceBox = sandbox('oncedryrun');
  const onceResult = run(onceBox.ctl, ['--once', '--dry-run'], onceBox.root, onceBox.guardBin);
  assert.equal(onceResult.status, 1, onceResult.out);
  assert.match(onceResult.out, /--dry-run works with --start and --restart only, not --once/);

  const statusBox = sandbox('statusdryrun');
  const statusResult = run(statusBox.ctl, ['--status', '--dry-run'], statusBox.root, statusBox.guardBin);
  assert.equal(statusResult.status, 1, statusResult.out);
  assert.match(statusResult.out, /--dry-run works with --start and --restart only, not --status/);
});

// ── Two different mode flags refuse; the same flag twice is one mode ──────────

const stubDispatch = (root: string) => {
  const log = path.join(root, 'calls.log');
  const p = path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh');
  fs.writeFileSync(p, `#!/usr/bin/env bash\necho "dispatch $*" >> "${log}"\nexit 0\n`);
  fs.chmodSync(p, 0o755);
  return log;
};

test('a second mode flag refuses: --start --stop signals no agent, writes no record, unloads nothing', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('modeconflictstartstop');
  const desk = path.join(root, '.worktrees', 'feature-a');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/a', desk);
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);
  const marker = armedMarker(root);
  const log = stubDispatch(root);
  const bin = stubUnload(box, { sticky: 1, workdir: root });
  try {
    const r = run(ctl, ['--start', '--stop'], root, guardBin, {
      HOME: fakeHome(box, { unit: true, label: fleetLabel }),
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /--start and --stop are different modes/);
    assert.equal(fs.existsSync(log), false, 'plot-dispatch was called');
    assert.equal(fs.existsSync(path.join(box, 'unload-ticks')), false, 'the supervisor was asked to unload');
    assert.equal(fs.existsSync(marker), true, 'the start marker was removed');
    assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-stopped.json')), false,
      'a stop record was written');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('a second mode flag refuses: --stop --start fills no unit, loads nothing, starts no agent', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('modeconflictstopstart');
  const log = stubDispatch(root);
  const bin = stubUnload(box, { sticky: 1, workdir: root });
  const home = fakeHome(box);
  const r = run(ctl, ['--stop', '--start'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /--stop and --start are different modes/);
  assert.equal(fs.existsSync(path.join(home, 'Library', 'LaunchAgents', `${fleetLabel}.plist`)), false,
    'a unit was filled');
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  assert.doesNotMatch(calls, /dispatch --start/);
  assert.doesNotMatch(calls, /dispatch --stop/);
  assert.equal(fs.existsSync(path.join(box, 'unload-ticks')), false, 'the init system was asked to unload');
});

test('a second mode flag refuses: --status --once', () => {
  const { root, ctl, guardBin } = sandbox('modeconflictstatusonce');
  const r = run(ctl, ['--status', '--once'], root, guardBin);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /--status and --once are different modes/);
});

test('a second mode flag refuses: --start 3 --stop names --start, not the count', () => {
  const { root, ctl, guardBin } = sandbox('modeconflictcount');
  const r = run(ctl, ['--start', '3', '--stop'], root, guardBin);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /--start and --stop are different modes/);
});

test('the same mode flag twice is one mode: --stop --stop', () => {
  const { root, ctl, guardBin } = sandbox('modesame');
  const r = run(ctl, ['--stop', '--stop'], root, guardBin);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /no agents on a branch/);
  assert.doesNotMatch(r.out, /different modes/);
});

test('--start N still takes its count: --start 3 --dry-run', () => {
  const { root, box, ctl, guardBin } = sandbox('modecount');
  const r = run(ctl, ['--start', '3', '--dry-run'], root, guardBin, { HOME: fakeHome(box) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /plot-dispatch\.sh --start 3$/m);
  assert.doesNotMatch(r.out, /different modes/);
});

test('-h exits 0 and prints --wait and --dry-run', () => {
  const { root, ctl, guardBin } = sandbox('help');
  const r = run(ctl, ['-h'], root, guardBin);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /--wait S/);
  assert.match(r.out, /--dry-run {3}with --start/);
  assert.match(r.out, /with --restart: report the unit/);
  assert.match(r.out, /--restart {3}load the current fleetd bundle/);
  assert.match(r.out, /every other mode refuses it and exits 1/);
});

test('--stop reports BOTH a stuck agent and an unconfirmed unload, then exits 1', () => {
  // THE EARLY-EXIT TRAP. The agent summary prints after the supervisor block,
  // so an `exit 1` inside that block swallows it — and this is exactly the run
  // where an operator needs both halves. The flag-and-one-exit shape is what
  // this asserts.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopboth');
  const desk = path.join(root, '.worktrees', 'feature-b');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/b', desk);
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);
  // A dispatch stop that is accepted and kills nothing: the agent stays running
  // past the bound, which is the `n_still` arm.
  const dispatch = path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh');
  fs.writeFileSync(dispatch, '#!/usr/bin/env bash\nexit 0\n');
  fs.chmodSync(dispatch, 0o755);

  const bin = stubUnload(box, { sticky: 'forever', workdir: root });
  try {
    const r = run(ctl, ['--stop', '--wait', '1'], root, guardBin, {
      HOME: fakeHome(box, { unit: true, label: fleetLabel }),
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    assert.equal(r.status, 1, 'both failures reach one non-zero exit');
    assert.match(r.out, /did NOT unload within 1s/, 'the supervisor failure is reported');
    assert.match(r.out, /1 agent\(s\) did not exit within 1s/,
      'the agent summary survives the supervisor failure — it prints after that block');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

// ── --stop refuses to unload a supervisor that is not this checkout's own ────
//
// THE BUG: --stop booted out whatever held the resolved label with no check
// on which checkout it served. These cases are the fix's own table —
// `another`/`unknown` refuse before anything is touched, `this` proceeds,
// and the TOCTOU case closes the race the brief named: another process's
// `--start` can load the label for a different checkout while this run's
// agent-stop loop is still going.

test("--stop refuses a supervisor serving ANOTHER checkout, and leaves it loaded", () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-stopother-'));
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopother');
  const marker = armedMarker(root);
  const calls = holdLabel(box, guardBin, other);
  const r = run(ctl, ['--stop'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, new RegExp(`serves ANOTHER checkout \\(${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\), not this repository`));
  assert.match(r.out, /it was not unloaded/);
  assert.match(r.out, /Run --stop in that checkout, or give this checkout its own label/);
  assert.deepEqual(launchctlCalls(calls), [], 'nothing was booted out');
  assert.equal(fs.existsSync(marker), true, 'the start marker survives a refused stop');
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-stopped.json')), false,
    'no stop record was written for a refused stop');
});

test('--stop refuses when the serving checkout cannot be determined', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopunknown');
  const marker = armedMarker(root);
  const calls = holdLabel(box, guardBin, null);
  const r = run(ctl, ['--stop'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /is loaded, and which checkout it serves cannot be determined — it was not unloaded/);
  assert.match(r.out, /names no working directory for it, so it may be another checkout's/);
  assert.doesNotMatch(r.out, /serves ANOTHER checkout/);
  assert.deepEqual(launchctlCalls(calls), []);
  assert.equal(fs.existsSync(marker), true);
});

// A BUNDLE THAT CANNOT BE ASKED REFUSES, at the `--stop` read as well as at
// the migration's. The decision runs through a command substitution, which
// keeps only stdout: a broken install returns 1 having written to stderr only,
// so a test on the WORD alone reads that empty answer as permission and boots
// out whatever holds the label — the very bug the cases above close. The label
// is held for ANOTHER checkout in both cases, so an unload here is the bug.
for (const [name, rule] of [
  ['its bundle is missing', 'missing'],
  ['its bundle exits non-zero without answering', 'silent'],
]) {
  test(`--stop refuses when ${name}, and unloads nothing`, () => {
    const other = fs.realpathSync(scratch(`plot-fleetctl-stopbroken-${rule}-`));
    const { root, box, ctl, fleetLabel, guardBin } = sandbox(`stopbroken${rule}`);
    const marker = armedMarker(root);
    const bundle = path.join(path.dirname(ctl), 'board', 'plot-old-label.mjs');
    if (rule === 'missing') fs.rmSync(bundle);
    else fs.writeFileSync(bundle, 'process.exit(3);\n');
    const calls = holdLabel(box, guardBin, other);
    const r = run(ctl, ['--stop'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /broken or partial installation of Plot/, r.out);
    assert.deepEqual(launchctlCalls(calls), [],
      `a broken old-label bundle was read as permission to unload another checkout's supervisor:\n${r.out}`);
    assert.equal(fs.existsSync(marker), true, 'the start marker was removed on a refused stop');
    assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-stopped.json')), false,
      'a stop record was written although the rule could not be asked');
  });
}

test("--stop's refusal lists this checkout's own ready-to-stop supervisor, not a blank report", () => {
  // `plot_processes_block`'s comparison-root mode is what the refusal falls
  // back on: a person stopped by the owner check still needs the command for
  // THEIR OWN supervisor, if the process table shows one.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopotherown');
  const other = fs.realpathSync(scratch('plot-fleetctl-stopotherown-other-'));
  holdLabel(box, guardBin, other);
  const procs = path.join(box, 'procs');
  fs.mkdirSync(path.join(procs, 'cwd'), { recursive: true });
  fs.mkdirSync(path.join(procs, 'users'), { recursive: true });
  // A registryd-shaped row the process-classifier reads as this checkout's
  // own supervisor, distinct from the label held above.
  fs.writeFileSync(path.join(procs, 'ps'), `9001 1 501 node ${path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs')}\n`);
  fs.writeFileSync(path.join(procs, 'cwd', '9001'), root);
  fs.writeFileSync(path.join(procs, 'users', '501'), `${os.userInfo().username}\n`);
  const r = run(ctl, ['--stop'], root, guardBin, {
    HOME: fakeHome(box),
    PLOT_FLEET_LABEL: fleetLabel,
    PLOT_TEST_PROCS: procs,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /this checkout's own supervisor\(s\), if any, may still be stopped:/);
  assert.match(r.out, /PLOT_FLEET_LABEL=\S+ .*--stop/,
    `the refusal did not list a ready --stop command for this checkout's own supervisor:\n${r.out}`);
  assert.doesNotMatch(r.out, /no supervisor serving this checkout was found/);
});

test('--stop proceeds and cleanly unloads a supervisor that serves this checkout', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopthis');
  const marker = armedMarker(root);
  const bin = stubUnload(box, { sticky: 1, workdir: root });
  const r = run(ctl, ['--stop', '--wait', '10'], root, guardBin, {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor unloaded/);
  assert.doesNotMatch(r.out, /it was not unloaded/, 'a stop that proceeds on `this` prints no owner refusal');
  assert.equal(fs.existsSync(marker), false, 'a confirmed unload on `this` clears the start marker');
});

test('--stop reads this checkout through a symlink as `this`, and still proceeds', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopthislink');
  const marker = armedMarker(root);
  const link = path.join(box, 'linked-repo');
  fs.symlinkSync(root, link);
  const bin = stubUnload(box, { sticky: 1, workdir: link });
  const r = run(ctl, ['--stop', '--wait', '10'], root, guardBin, {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor unloaded/, 'physical paths are compared, so the symlinked workdir still reads as this checkout');
  assert.equal(fs.existsSync(marker), false);
});

test('--stop run from a desk compares against the main checkout, not the desk', () => {
  // THE WHOLE REASON --stop reads `plot_repo_root` rather than `$repo_root`:
  // the supervisor always serves the MAIN checkout. A stub whose workdir is
  // the main root, read from a desk whose OWN root differs, must still read
  // `this` rather than `another` — proving the comparison root travelled.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopfromdesk');
  const desk = path.join(root, '.worktrees', 'feature-c');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/c', desk);
  // `start_marker()` reads `$repo_root`, which is the DESK here — `--start` is
  // never run from a desk in practice, so the marker always lives beside
  // whichever root `--stop` itself resolves to, same as every other case here.
  const marker = armedMarker(desk);
  const bin = stubUnload(box, { sticky: 1, workdir: root });
  try {
    const r = run(ctl, ['--stop', '--wait', '10'], desk, guardBin, {
      HOME: fakeHome(box, { unit: true, label: fleetLabel }),
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /supervisor unloaded/,
      `a desk's own root must not be compared in place of the main checkout's:\n${r.out}`);
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--stop closes the race: an owner that changes between the two reads leaves the summary intact and the supervisor loaded', () => {
  // THE SECOND READ, RIGHT BEFORE unload_supervisor, is what this proves. The
  // agent-stop loop runs between the two reads; a `plot-dispatch.sh --stop`
  // that takes a moment is this test's stand-in for that window. The stub
  // answers `this` on every read UNTIL `plot-dispatch.sh` has run, then
  // answers `another` — so the FIRST read (before the loop) proceeds, and the
  // SECOND read (right before the unload) refuses.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stoprace');
  const marker = armedMarker(root);
  const desk = path.join(root, '.worktrees', 'feature-d');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/d', desk);
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);

  const flipped = path.join(box, 'owner-flipped');
  const dispatch = path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh');
  fs.writeFileSync(dispatch,
    `#!/usr/bin/env bash\ntouch '${flipped}'\nps -o command= -p ${sleeper} | grep -qx 'sleep 30' && kill ${sleeper} 2>/dev/null\nexit 0\n`);
  fs.chmodSync(dispatch, 0o755);

  const other = fs.realpathSync(scratch('plot-fleetctl-stoprace-other-'));
  const bin = path.join(box, 'race-bin');
  fs.mkdirSync(bin, { recursive: true });
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  // `print` answers `this` (this checkout's root) until the dispatch call has
  // run, then `another` (a different checkout). `bootout`/`bootstrap` are
  // never reached once the second read refuses, so they just log.
  write('launchctl', [
    `if [ "$1" = print ]; then`,
    `  if [ -f '${flipped}' ]; then`,
    `    printf '%s\\n' '\tworking directory = ${other}' '\tpid = 4242'`,
    '  else',
    `    printf '%s\\n' '\tworking directory = ${root}' '\tpid = 4242'`,
    '  fi',
    '  exit 0',
    'fi',
    `echo "$*" >> '${path.join(box, 'launchctl.calls')}'`,
    'exit 0',
  ].join('\n'));
  try {
    const r = run(ctl, ['--stop', '--wait', '10'], root, guardBin, {
      HOME: fakeHome(box, { unit: true, label: fleetLabel }),
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    assert.equal(r.status, 1, r.out);
    // The agent summary survives: the first read let the stop loop run, and
    // the branch was confirmed stopped before the second read ever refused.
    assert.match(r.out, /feature\/d\s+signalled.*exited/s,
      `the agent-stop loop did not complete before the second owner check:\n${r.out}`);
    assert.match(r.out, new RegExp(`serves ANOTHER checkout \\(${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\), not this repository`),
      'the second read did not refuse the unload');
    assert.deepEqual(launchctlCalls(path.join(box, 'launchctl.calls')), [],
      'the supervisor was never booted out once the second read refused');
    assert.equal(fs.existsSync(marker), true, 'an unconfirmed-by-refusal unload keeps the start marker');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--stop of an unloaded supervisor still exits 0 and says so', () => {
  // THE REGRESSION THE POLL MUST NOT CAUSE. Nothing was loaded, so nothing is
  // waited for and nothing failed. `stubPlatform` with no `loaded` answers 113
  // from the first call, which is a machine that never held the label.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('stopnotloaded');
  const bin = stubPlatform(box, {});
  const r = run(ctl, ['--stop'], root, guardBin, {
    HOME: fakeHome(box, { unit: true, label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, 'nothing was loaded, so nothing failed');
  assert.match(r.out, /supervisor was not loaded/);
});

// ── The unit finds the harness the operator's shell finds ─────────────────────

// THE SUBJECT IS WHAT THE WORKER RESOLVES, NOT WHAT THE UNIT FILE SAYS.
// `plot-dispatch.sh:1447` exports `PLOT_HARNESS` on every launch, empty unless a
// charter names a harness, so a value baked into that variable would be
// overwritten and a grep for it would pass while proving nothing. These cases
// read the filled unit's `PATH` and ask a clean shell what `command -v` answers.
//
// A REAL `--start`, stopped by the guard. The guard's `launchctl` answers 113
// and its `systemctl` answers 3, so the unit is filled and then the load fails:
// the file is left behind for the test to read, and nothing reaches launchd.

const onLaunchd = os.platform() === 'darwin';

const unitTemplate = () =>
  path.join(units, onLaunchd ? 'pm.plot.fleetd.plist' : 'plot-fleetd.service');

// THE UNIT NAME FOLLOWS THE LABEL ON BOTH PLATFORMS since #1053. This
// hardcoded `plot-registryd.service` while a labelled `--start` writes
// `plot-registryd-<name>.service`, so on Linux it looked for a file that is
// never written and reported `no unit was filled` about a unit that was.
const unitFile = (home: string, fleetLabel: string, ctl: string) =>
  onLaunchd
    ? path.join(home, 'Library', 'LaunchAgents', `${fleetLabel}.plist`)
    : path.join(home, '.config', 'systemd', 'user', `${unitNameFor(ctl, fleetLabel)}.service`);

const unitPath = (body: string) => {
  const m = onLaunchd
    ? body.match(/<key>PATH<\/key>\s*<string>([^<]*)<\/string>/)
    : body.match(/^Environment="PATH=([^"]*)"$/m);
  assert.ok(m, 'the unit carries no PATH');
  return m[1];
};

// The unit's own PATH with the node and harness entries removed: the template's
// fixed list.
const defaultUnitPath = () =>
  unitPath(fs.readFileSync(unitTemplate(), 'utf8')).replace('__NODE_DIR__:__HARNESS_DIR__:', '');

const resolvedBy = (searchPath: string, name: string) =>
  execFileSync('/usr/bin/env', ['-i', `PATH=${searchPath}`, '/bin/sh', '-c', `command -v ${name}`],
    { encoding: 'utf8' }).trim();

const stubHarness = (box: string, name: string) => {
  const dir = path.join(box, 'harness-bin');
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, name);
  fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(bin, 0o755);
  return { dir, bin };
};

// ONLY THE DIRECTORIES THE CASE NAMES, plus node's own, so a `claude` this
// machine has installed cannot answer in the stub's place.
const startWith = (label: string, { searchDirs = [], harness, systemd = !onLaunchd, editTemplate, writeProbe }: {
  searchDirs?: string[];
  harness?: string;
  systemd?: boolean;
  editTemplate?: (template: string) => string;
  writeProbe?: string;
} = {}) => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox(label, writeProbe ? { writeProbe } : {});
  if (editTemplate) {
    const tpl = path.join(root, 'skills', 'plot', 'units', onLaunchd && !systemd ? 'pm.plot.fleetd.plist' : 'plot-fleetd.service');
    fs.writeFileSync(tpl, editTemplate(fs.readFileSync(tpl, 'utf8')));
  }
  const home = path.join(box, 'home');
  fs.mkdirSync(home);
  // ON LINUX ONLY, A SYSTEMD THAT ACCEPTS `daemon-reload`. `guardBin`'s stub
  // exits 3 for every call, which is right for the launchd arm these cases
  // were written for and fatal on Linux: `--start` fills the unit and then
  // refuses, so the case reads `no unit was filled` about a file on disk.
  //
  // IT IS NOT ADDED ON macOS, and that is the whole reason for the guard:
  // `stubSystemd` also fakes `uname -s` as Linux, so adding it here would
  // drive the systemd arm on a Darwin host while `onLaunchd` still says
  // launchd, and the two would disagree about where the unit lands.
  const sd = systemd ? stubSystemd(box) : null;
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
    PLOT_HARNESS: harness,
    PATH: [...(sd ? [sd.bin] : []), guardBin, ...searchDirs,
      path.dirname(process.execPath), defaultUnitPath()].join(':'),
  });
  const file = systemd && onLaunchd
    ? path.join(home, '.config', 'systemd', 'user', `${unitNameFor(ctl, fleetLabel)}.service`)
    : unitFile(home, fleetLabel, ctl);
  return { r, box, home, file };
};

test('--start puts the resolved harness first, and a clean shell on the unit PATH finds it', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-harness-stub-')));
  try {
    const { dir, bin } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('harness-default', { searchDirs: [dir] });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const searched = unitPath(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(searched.split(':').slice(0, 2), [path.dirname(process.execPath), dir]);
    assert.equal(resolvedBy(searched, 'claude'), bin,
      'a worker on the unit PATH does not run the harness --start resolved');
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('--start honours PLOT_HARNESS when it resolves the harness', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-harness-named-')));
  try {
    const { dir, bin } = stubHarness(stubBox, 'my-harness');
    const { r, file } = startWith('harness-named', { searchDirs: [dir], harness: 'my-harness' });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const searched = unitPath(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(searched.split(':').slice(0, 2), [path.dirname(process.execPath), dir]);
    assert.equal(resolvedBy(searched, 'my-harness'), bin);
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('refusal: a PLOT_HARNESS that names nothing on PATH refuses and writes no unit', () => {
  const { r, home, file } = startWith('harness-missing', { harness: 'my-harness' });
  assert.equal(r.status, 1);
  assert.match(r.out, /cannot resolve the agent harness 'my-harness'/);
  assert.match(r.out, /PLOT_HARNESS is set to 'my-harness'/);
  assert.match(r.out, /bakes/);
  assert.equal(fs.existsSync(file), false, 'a refused start left a unit behind');
  assert.equal(fs.existsSync(path.join(home, 'Library', 'LaunchAgents')), false);
  assert.equal(fs.existsSync(path.join(home, '.config', 'systemd')), false);
});

test('refusal: an unresolvable harness refuses --dry-run too', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('harness-missing-dry');
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, {
    HOME: fakeHome(box),
    PLOT_FLEET_LABEL: fleetLabel,
    PLOT_HARNESS: 'my-harness',
    PATH: [guardBin, path.dirname(process.execPath), defaultUnitPath()].join(':'),
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /my-harness/);
});

// ── REFUSAL 5 — the worker command's write probe ─────────────────────────────
//
// `plot-write-probe.mjs` is a generated board bundle, never committed from a
// branch (`scripts/check-no-bundle-diff.sh` refuses one that main itself has
// not built yet). So `sandbox()`'s `writeProbe` option writes a STAND-IN at
// `board/plot-write-probe.mjs`, the same shape `registryd` gives
// `board/plot-fleetd.mjs` — real tests of the probe's OWN decision belong to
// `packages/domain/test/write-probe.test.ts`; this file only asserts that
// `--start` reads the stand-in's exit code the way the real bundle would
// report `proceed` or `refuse`.

test('refusal 5: an observed refusal to write blocks --start, and fills no unit', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('write-probe-refuse', { writeProbe: 'refuse' });
  const home = fakeHome(box);
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /no marker file appeared after the probe run/, r.out);
  assert.equal(fs.existsSync(unitFile(home, fleetLabel, ctl)), false, 'a refused probe left a unit behind');
});

test('refusal 5: the refusal runs before launchctl bootstrap — no unit loads, nothing is written', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('write-probe-no-load', { writeProbe: 'refuse' });
  const home = path.join(box, 'home');
  fs.mkdirSync(home);
  run(ctl, ['--start'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
  });
  assert.equal(fs.existsSync(path.join(home, 'Library', 'LaunchAgents')), false);
  assert.equal(fs.existsSync(path.join(home, '.config', 'systemd')), false);
});

test('refusal 5: --dry-run names the probe command and refuses nothing — a preview runs no probe', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('write-probe-dry', { writeProbe: 'refuse' });
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, {
    HOME: fakeHome(box),
    PLOT_FLEET_LABEL: fleetLabel,
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /would probe: node .*board\/plot-write-probe\.mjs/, r.out);
});

test('refusal 5: a missing bundle is a hard shell failure, not a silent proceed', () => {
  // `writeProbe: 'crash'` writes no `board/plot-write-probe.mjs` at all,
  // reproducing the real entry point's absence. "Absent is not false" is a
  // guarantee `write-probe.ts`'s own `run()` makes for an UNANSWERABLE PORT
  // RESULT (no harness, no scratch desk, a timeout the probe itself catches)
  // — it does not reach a node process that cannot even start. The shell side
  // reads only an exit code (`plot-fleetctl.sh`'s `|| { ...; exit 1; }`), so a
  // `MODULE_NOT_FOUND` here is indistinguishable from an observed refusal and
  // --start refuses exactly as refusal 1 would for any other missing bundle.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('write-probe-missing', { writeProbe: 'crash' });
  const home = fakeHome(box);
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Cannot find module|MODULE_NOT_FOUND/, r.out);
  assert.equal(fs.existsSync(unitFile(home, fleetLabel, ctl)), false, 'a crashed probe left a unit behind');
});

test('a harness already on the default unit PATH resolves to the same binary', () => {
  // THE UNCHANGED CASE. `sh` stands in for a harness installed where the unit
  // already looked: prepending its directory repeats an entry and must not
  // change which file answers.
  const before = resolvedBy(defaultUnitPath(), 'sh');
  const { r, file } = startWith('harness-already', { harness: 'sh' });
  assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
  const searched = unitPath(fs.readFileSync(file, 'utf8'));
  assert.equal(resolvedBy(searched, 'sh'), before);
});

// ── The unit's children run the pinned node ──────────────────────────────────

// THE SUBJECT IS WHICH `node` A CHILD OF THE DAEMON RESOLVES. The daemon runs the
// absolute `__NODE__`, but the worker loop, `pnpm` and `node --test` look `node`
// up on the unit's PATH. A harness directory that also holds another node major
// (a shim directory, /opt/homebrew/bin) answers that lookup unless the pinned
// node's directory comes first.

// A `node` that IS the running node, so `--start`'s major check passes on it.
const pinnedNodeDir = (box: string, name = 'pinned-node-bin') => {
  const dir = path.join(box, name);
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'node');
  fs.writeFileSync(bin, `#!/bin/sh\nexec '${process.execPath}' "$@"\n`);
  fs.chmodSync(bin, 0o755);
  return { dir, bin };
};

test('--start puts the pinned node first, ahead of a harness directory holding another major', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-first-')));
  try {
    const pinned = pinnedNodeDir(stubBox);
    const { dir } = stubHarness(stubBox, 'claude');
    const other = path.join(dir, 'node');
    fs.writeFileSync(other, '#!/bin/sh\necho v26.7.0\n');
    fs.chmodSync(other, 0o755);
    const { r, file } = startWith('node-first', { searchDirs: [pinned.dir, dir] });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const searched = unitPath(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(searched.split(':').slice(0, 2), [pinned.dir, dir]);
    assert.equal(resolvedBy(searched, 'node'), pinned.bin,
      'a child on the unit PATH runs a node other than the one --start pinned');
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('--start names the pinned node directory once when the harness lives in it', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-once-')));
  try {
    const pinned = pinnedNodeDir(stubBox);
    const harness = path.join(pinned.dir, 'claude');
    fs.writeFileSync(harness, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(harness, 0o755);
    const { r, file } = startWith('node-once', { searchDirs: [pinned.dir] });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const searched = unitPath(fs.readFileSync(file, 'utf8')).split(':');
    assert.equal(searched[0], pinned.dir);
    assert.equal(searched.filter((d: string) => d === pinned.dir).length, 1);
    assert.equal(searched.slice(1).join(':'), defaultUnitPath());
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('--start removes the pinned node directory from the template\'s fixed list', () => {
  // A distro node lives in /usr/bin, which the template's fixed list already
  // names. The sandbox template lists the pinned directory in the fixed list so
  // the case runs where no node is installed in /usr/bin.
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-fixed-')));
  try {
    const pinned = pinnedNodeDir(stubBox);
    const { dir } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('node-fixed', {
      searchDirs: [pinned.dir, dir],
      editTemplate: (t: string) => t.replace(':/usr/bin:', `:${pinned.dir}:/usr/bin:`),
    });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const searched = unitPath(fs.readFileSync(file, 'utf8')).split(':');
    assert.equal(searched.filter((d: string) => d === pinned.dir).length, 1,
      `the pinned node directory appears more than once on the unit PATH: ${searched.join(':')}`);
    assert.ok(searched.includes('/usr/bin'), 'the fixed list lost an unrelated directory');
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('refusal: a harness of the same name in the pinned node directory shadows the resolved one', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-shadow-')));
  try {
    const pinned = pinnedNodeDir(stubBox);
    fs.writeFileSync(path.join(pinned.dir, 'claude'), '#!/bin/sh\nexit 1\n');
    fs.chmodSync(path.join(pinned.dir, 'claude'), 0o755);
    const { dir } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('harness-shadowed', { searchDirs: [dir, pinned.dir] });
    assert.equal(r.status, 1);
    assert.match(r.out, /node's directory holds another 'claude'/);
    assert.equal(fs.existsSync(file), false, 'a refused start left a unit behind');
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('a directory named like the harness in the pinned node directory is not a shadow', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-shadow-dir-')));
  try {
    const pinned = pinnedNodeDir(stubBox);
    fs.mkdirSync(path.join(pinned.dir, 'claude'));
    const { dir } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('harness-shadow-dir', { searchDirs: [dir, pinned.dir] });
    assert.ok(fs.existsSync(file), `a directory refused --start as a shadow:\n${r.out}`);
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('--start fills a node directory holding sed-special characters and a space into the PATH line', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-odd-')));
  try {
    const pinned = pinnedNodeDir(stubBox, 'odd|dir more.v[1]');
    const { dir } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('node-odd', { searchDirs: [pinned.dir, dir] });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    assert.deepEqual(unitPath(fs.readFileSync(file, 'utf8')).split(':').slice(0, 2), [pinned.dir, dir]);
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

test('a systemd fill quotes ExecStart and PLOT_REPO_ROOT and doubles % in a path with a space', () => {
  const stubBox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-node-pct-')));
  try {
    const pinned = pinnedNodeDir(stubBox, 'odd dir 100%');
    const { dir } = stubHarness(stubBox, 'claude');
    const { r, file } = startWith('node-pct', { searchDirs: [pinned.dir, dir], systemd: true });
    assert.ok(fs.existsSync(file), `no unit was filled:\n${r.out}`);
    const body = fs.readFileSync(file, 'utf8');
    const doubled = (p: string) => p.replaceAll('%', '%%');
    assert.match(body, new RegExp(`^ExecStart="${doubled(pinned.bin).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" "[^"]+" --start-agents`, 'm'));
    assert.match(body, /^Environment="PLOT_REPO_ROOT=[^"]+"$/m);
    assert.equal(body.match(/^Environment="PATH=([^"]*)"$/m)![1].split(':')[0], doubled(pinned.dir));
  } finally {
    fs.rmSync(stubBox, { recursive: true, force: true });
  }
});

// ── The units fill and parse — the check CI can actually run on Linux ─────────

// EACH TEMPLATE HAS ITS OWN SET. The plist carries `__LABEL__` because launchd
// keys a job by the `Label` inside it (#1051); a systemd unit has no label
// field, so the service keeps five and its identity problem is #1053's.
const PLACEHOLDERS = {
  'pm.plot.fleetd.plist': ['__FLEETD__', '__HARNESS_DIR__', '__LABEL__', '__NODE_DIR__', '__NODE__', '__REPO_ROOT__'],
  'plot-fleetd.service': ['__FLEETD__', '__HARNESS_DIR__', '__NODE_DIR__', '__NODE__', '__REPO_ROOT__'],
};

test('each unit template carries exactly its documented placeholders', () => {
  for (const [f, expected] of Object.entries(PLACEHOLDERS)) {
    const body = fs.readFileSync(path.join(units, f), 'utf8');
    const found = new Set(body.match(/__[A-Z_]+__/g) ?? []);
    assert.deepEqual([...found].sort(), expected,
      `${f} names a placeholder the fill does not replace`);
  }
});

test('the fill leaves no placeholder in either unit', () => {
  for (const f of Object.keys(PLACEHOLDERS)) {
    const body = fs.readFileSync(path.join(units, f), 'utf8')
      .replaceAll('__LABEL__', 'com.example.fill')
      .replaceAll('__REPO_ROOT__', '/tmp/repo')
      .replaceAll('__NODE__', '/tmp/node')
      .replaceAll('__NODE_DIR__', '/tmp')
      .replaceAll('__HARNESS_DIR__', '/tmp/harness')
      .replaceAll('__FLEETD__', '/tmp/fleetd.mjs');
    assert.equal(body.match(/__[A-Z_]+__/g), null, `${f} still holds a placeholder after the fill`);
  }
});

test('the filled plist is valid XML', () => {
  const filled = fs.readFileSync(path.join(units, 'pm.plot.fleetd.plist'), 'utf8')
    .replaceAll('__LABEL__', 'com.example.supplied')
    .replaceAll('__REPO_ROOT__', '/tmp/repo')
    .replaceAll('__NODE__', '/tmp/node')
    .replaceAll('__NODE_DIR__', '/tmp')
    .replaceAll('__HARNESS_DIR__', '/tmp/harness')
    .replaceAll('__FLEETD__', '/tmp/fleetd.mjs');
  const tmp = path.join(os.tmpdir(), `plot-plist-${process.pid}.plist`);
  fs.writeFileSync(tmp, filled);
  try {
    // `plutil` is macOS-only, so on Linux this asserts well-formedness the way
    // CI can: every open tag closes, and the document has one root.
    const tags = [...filled.matchAll(/<(\/?)([a-z]+)(?:\s[^<>]*?)?(\/?)>/g)];
    const stack: string[] = [];
    for (const [, close, name, self] of tags) {
      if (self) continue;
      if (close) assert.equal(stack.pop(), name, `${name} closes a tag that was not open`);
      else stack.push(name);
    }
    assert.deepEqual(stack, [], 'a tag was left open in the filled plist');
    assert.match(filled, /<key>Label<\/key>\s*<string>com\.example\.supplied<\/string>/,
      'the filled Label is not the one the fill supplied');
    assert.match(filled, /<key>KeepAlive<\/key>\s*<true\/>/);
    assert.match(filled, /<key>StandardOutPath<\/key>\s*<string>\/tmp\/repo\/\.plot\/logs\/fleetd\.log<\/string>/,
      'the launchd unit does not send stdout to fleetd.log');
    assert.match(filled, /<key>StandardErrorPath<\/key>\s*<string>\/tmp\/repo\/\.plot\/logs\/fleetd\.err<\/string>/,
      'the launchd unit does not send stderr to fleetd.err');
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

test('the filled systemd unit is well-formed', () => {
  const filled = fs.readFileSync(path.join(units, 'plot-fleetd.service'), 'utf8')
    .replaceAll('__REPO_ROOT__', '/tmp/repo')
    .replaceAll('__NODE__', '/tmp/node')
    .replaceAll('__NODE_DIR__', '/tmp')
    .replaceAll('__HARNESS_DIR__', '/tmp/harness')
    .replaceAll('__FLEETD__', '/tmp/fleetd.mjs');
  for (const section of ['[Unit]', '[Service]', '[Install]']) {
    assert.ok(filled.includes(section), `the unit has no ${section} section`);
  }
  assert.match(filled, /^ExecStart="\/tmp\/node" "\/tmp\/fleetd\.mjs" --start-agents --sweep-temp$/m);
  assert.match(filled, /^Environment="PLOT_REPO_ROOT=\/tmp\/repo"$/m);
  assert.match(filled, /^Environment="PATH=[^"]*"$/m);
  assert.match(filled, /^Restart=always$/m);
  assert.match(filled, /^WantedBy=default\.target$/m);
  // Every non-comment, non-blank, non-section line is `Key=Value`.
  for (const line of filled.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('[')) continue;
    assert.match(t, /^[A-Za-z][A-Za-z0-9]*=/, `not a systemd directive: ${t}`);
  }
});

// THE TEMPLATE IS THE SUBJECT HERE, NOT THE PARSER. `argsFrom` has parsed
// `--start-agents` correctly since the flag existed — that is not where this
// broke. What went unread for the life of the feature is the unit file: both
// shipped templates named `__NODE__ __FLEETD__` and nothing else, so every
// installation that followed `/plot-fleet --start` got a supervisor that
// computed every hand-over and performed none. Measured 2026-09-07: `handed=2`
// for three consecutive ticks against two free agents whose manifests read
// `branch: ""` and had been quiet 3,067 seconds.
//
// BOTH UNITS, because a fleet that assigns on macOS and not on Linux is a
// defect reproducing on half the installations.

test('both units start the daemon with --start-agents', () => {
  const plist = fs.readFileSync(path.join(units, 'pm.plot.fleetd.plist'), 'utf8');
  const service = fs.readFileSync(path.join(units, 'plot-fleetd.service'), 'utf8');

  // The plist names it as its own `ProgramArguments` entry — a flag appended to
  // the `__FLEETD__` string would reach the daemon as part of a path.
  assert.match(plist, /<string>--start-agents<\/string>/,
    'the launchd unit does not pass --start-agents, so its supervisor hands nothing over');
  assert.match(service, /^ExecStart=.* --start-agents(\s|$)/m,
    'the systemd unit does not pass --start-agents, so its supervisor hands nothing over');
});

test('the launchd unit does not declare ProcessType: Background', () => {
  const plist = fs.readFileSync(path.join(units, 'pm.plot.fleetd.plist'), 'utf8');

  // `Background` is the class macOS deprioritises AND evicts first. Measured
  // 2026-09-07: six evictions in one session, every one under load, caught at
  // load 43.68 — `runs = 1`, `never exited`, `registryd.err` 0 bytes each time.
  // `node --watch board-server.mjs` survived all six on the same machine under
  // the same load, and this key is the only difference between them.
  assert.doesNotMatch(plist, /<key>ProcessType<\/key>\s*<string>Background<\/string>/,
    'ProcessType: Background makes the supervisor evictable at exactly the load a working fleet produces');

  // The politeness the removed class carried is kept, by a key that is priority
  // alone: the daemon still must never be what makes a worker slow.
  assert.match(plist, /<key>Nice<\/key>\s*<integer>-?\d+<\/integer>/,
    'the launchd unit dropped Background without keeping any scheduling politeness');
});

test('the systemd unit keeps its Nice, which is priority without eviction', () => {
  const service = fs.readFileSync(path.join(units, 'plot-fleetd.service'), 'utf8');

  // NOTHING TO FIX HERE, and that is the argument rather than an exception.
  // `Nice` and `IOSchedulingClass` evict nothing, so the Linux supervisor was
  // never taken; the two platforms disagreed only in the field that matters.
  assert.match(service, /^Nice=-?\d+$/m,
    'the systemd unit lost its scheduling politeness');
  assert.match(service, /^IOSchedulingClass=idle$/m,
    'the systemd unit lost its IO politeness');
});

test('the systemd unit stops only its daemon', () => {
  const service = fs.readFileSync(path.join(units, 'plot-fleetd.service'), 'utf8');

  // THE DEFAULT IS THE DEFECT, so the assertion is on the directive's presence
  // and not on its absence. systemd's `KillMode=control-group` signals every
  // process in the cgroup, and `--start-agents` puts each agent there: a stop,
  // a restart or a crash ended work no operator asked to end. There is no
  // systemd on a macOS runner, so this holds the one line that fixes it where
  // `systemd-analyze verify` cannot run.
  assert.match(service, /^KillMode=process$/m,
    'the systemd unit stops its agents along with its daemon');
});

// ── The completion marker: did the LAST --start finish? ───────────────────────
//
// THE MEASURED FAILURE, 2026-09-09: the fleet was stopped for hours and nothing
// said so. `launchctl list` showed no `com.plot-pm.registryd` while the plist
// sat on disk, correct and 5344 bytes, and one `launchctl bootstrap` restored
// it. `--start` fills the unit, bootstraps, THEN cuts agent desks — one
// `git worktree add` each, which is the slow part — so a run interrupted there
// left a state with no name and `--status` collapsed it into *not installed*.
//
// THE TWO READINGS ARE ASSERTED TOGETHER, because neither settles it alone.
// `.plot/state/` is machine-local and gitignored, so a fresh clone has no
// marker either; only the unit file separates *never installed* from
// *interrupted*. These drive `fleet_install_state` through the sourced seam
// with `platform` and `supervisor_loaded` stubbed, which is what makes the
// launchd arm reachable on CI's `ubuntu-latest`.

/**
 * Asks `fleet_install_state` with the platform and BOTH readings pinned.
 *
 * The real probes are stubbed AFTER sourcing so the launchd branch of
 * `unit_target` is exercised on Linux too — the arm a macOS operator uses, and
 * the one CI could otherwise never run.
 *
 * `supervisor_pid` IS PINNED TOO, AND IT IS THE SECOND READING. The label and
 * the process are different facts since 2026-09-22, so a seam that pinned only
 * the label left the other probe reaching the real machine: `loaded: true`
 * then answered `running` on a developer's macOS and `loaded-not-running` on
 * CI, where `systemctl` reports nothing for a label nothing holds. Measured on
 * the branch that introduced the split — the suite passed locally and failed
 * on `ubuntu-latest`, which is the direction this seam exists to prevent.
 *
 * @param opts.loaded - whether the init system holds the label
 * @param opts.pid - the process behind it; defaults to one when loaded, none otherwise
 */
function installState(root: string, ctl: string, home: string, { loaded = false, plat = 'launchd', pid }: { loaded?: boolean; plat?: string; pid?: string } = {}) {
  const pinnedPid = pid ?? (loaded ? '4242' : '');
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'
platform() { echo ${plat}; }
supervisor_loaded() { return ${loaded ? 0 : 1}; }
supervisor_pid() { printf '%s' '${pinnedPid}'; }
printf '%s' "$(fleet_install_state)"`;
  return execFileSync('bash', ['-c', probe], {
    encoding: 'utf8', cwd: root, env: { ...process.env, HOME: home },
  });
}

/**
 * A fake HOME with the launchd unit directory, and optionally the unit in it.
 *
 * THE UNIT IS NAMED FOR THE SANDBOX'S LABEL, not the real one. `unit_target`
 * composes `$HOME/Library/LaunchAgents/$LABEL.plist`, so a plist written under
 * the default name is invisible to a run that overrides the label — the
 * reading would be `not-installed` for a test that just installed a unit.
 *
 * THE DEFAULT IS THE NEW BARE DEFAULT, `pm.plot.fleetd` — the label a run
 * with no `PLOT_FLEET_LABEL` override resolves to (`plot-fleetctl.sh:90`).
 * `installState()`'s callers pass no override, so a unit written under the
 * OLD default was invisible to them: `unit_target` composed a path this
 * default never matched, and two marker tests read `not-installed` for a
 * unit this call had just written.
 *
 * @param label - the sandbox's `fleetLabel`; omitted only where no unit is written
 */
function fakeHome(box: string, { unit = false, label = 'pm.plot.fleetd' } = {}) {
  const home = path.join(box, 'home');
  const agents = path.join(home, 'Library', 'LaunchAgents');
  fs.mkdirSync(agents, { recursive: true });
  if (unit) fs.writeFileSync(path.join(agents, `${label}.plist`), '<plist/>\n');
  return home;
}

test('marker: no unit and no marker is NOT INSTALLED, not interrupted', () => {
  // THE FRESH-CLONE CASE. `.plot/state/` is gitignored, so a machine that never
  // ran `--start` has no marker — reading the marker alone would send every new
  // checkout to a `launchctl bootstrap` for a unit that does not exist.
  const { root, box, ctl } = sandbox('state-fresh');
  assert.equal(installState(root, ctl, fakeHome(box)), 'not-installed');
});

test('marker: a unit with no marker is INTERRUPTED — the state that read as absent', () => {
  const { root, box, ctl } = sandbox('state-interrupted');
  assert.equal(installState(root, ctl, fakeHome(box, { unit: true })), 'interrupted');
});

test('marker: a unit with a marker is INSTALLED', () => {
  const { root, box, ctl } = sandbox('state-installed');
  fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.plot', 'state', 'fleet-start.done'), '2026-09-09T00:00:00Z\n');
  assert.equal(installState(root, ctl, fakeHome(box, { unit: true })), 'installed');
});

test('marker: a unit with a stop marker is STOPPED', () => {
  const { root, box, ctl } = sandbox('state-stopped');
  armedStopMarker(root);
  assert.equal(installState(root, ctl, fakeHome(box, { unit: true })), 'stopped');
});

test('marker: a LOADED supervisor with a stop marker is running', () => {
  const { root, box, ctl } = sandbox('state-running-stopmarker');
  armedStopMarker(root);
  assert.equal(installState(root, ctl, fakeHome(box, { unit: true }), { loaded: true }), 'running');
});

test('marker: a LOADED supervisor is running whatever the marker says', () => {
  // LOADED IS TESTED FIRST AND THE MARKER IS NOT CONSULTED. Measured on this
  // machine 2026-09-09: a supervisor loaded at pid 81406 with no marker beside
  // it, because the marker post-dates the run that started it. A reading that
  // took the marker as authoritative would call a healthy fleet interrupted.
  const { root, box, ctl } = sandbox('state-running');
  assert.equal(installState(root, ctl, fakeHome(box, { unit: true }), { loaded: true }), 'running');
});

test('marker: a loaded label with no process behind it is not running', () => {
  // THE LABEL IS NOT THE PROCESS, and the marker is not consulted for either.
  // A held label with nothing behind it is the state measured twice in ninety
  // minutes on 2026-09-22, and `fleet_install_state` must name it rather than
  // answering `running` for any held label.
  const { root, box, ctl } = sandbox('state-loaded-no-pid');
  fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.plot', 'state', 'fleet-start.done'), '2026-09-22T00:00:00Z\n');
  assert.equal(
    installState(root, ctl, fakeHome(box, { unit: true }), { loaded: true, pid: '' }),
    'loaded-not-running');
});

// ── --status names the third state, and prints its repair ─────────────────────

test('supervisor_loaded answers 1 for an absent label, never the init system code', () => {
  // THE REGRESSION LOCK FOR THE 113, and it runs on Linux too.
  //
  // `launchctl print` exits 113 for a label it does not hold. `supervisor_loaded`
  // ended with its `case`, so the function's status WAS launchctl's — and
  // `--status`, whose last two lines are `supervisor_loaded; exit $?`, handed
  // 113 to a board that reads 0 loaded and 1 not
  // (`rules/supervisor-reading.ts`). Anything else renders as a run it could
  // not interpret.
  //
  // THE STUB RETURNS 113 DIRECTLY rather than calling launchctl, so the
  // assertion is about the function's own normalisation and holds on a machine
  // with no launchd at all. The default label masked the defect — launchctl
  // answers 1 for some absences and 113 for others — so a case pinned to the
  // real label could never have found it.
  const { root, ctl } = sandbox('loaded-rc');
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'
platform() { echo launchd; }
launchctl() { return 113; }
supervisor_loaded; printf '%s' "$?"`;
  const out = execFileSync('bash', ['-c', probe], { encoding: 'utf8', cwd: root });
  assert.equal(out, '1', 'the init system exit code reached the caller');
});

test('--status says NOT LOADED and prints the one-line bootstrap for an installed unit', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-interrupted');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const r = run(ctl, ['--status'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });

  // Only meaningful where the platform probe answers launchd; on CI it does
  // not, and the state machine itself is asserted above.
  if (!/^platform: launchd$/m.test(r.out)) return;

  assert.match(r.out, /NOT LOADED/,
    'the state that read as *not installed* for hours is not named');
  // THE REPAIR NAMES THIS RUN'S UNIT, so the label is matched rather than
  // hardcoded: a printed path that is not the one `unit_target` composed sends
  // the reader to bootstrap somebody else's plist.
  assert.match(r.out, new RegExp(`launchctl bootstrap gui/\\$\\(id -u\\) \\S*${fleetLabel}\\.plist`),
    'the repair is not printed, so a reader pays for the wrong one');
  assert.doesNotMatch(r.out, /supervisor: not installed/,
    'the two failures are still collapsed into one word');
});

test('--status says NOT INSTALLED where there is no unit at all', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-fresh');
  const r = run(ctl, ['--status'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  if (!/^platform: launchd$/m.test(r.out)) return;
  assert.match(r.out, /not installed/);
  assert.match(r.out, /start it: \/plot-fleet --start/);
  assert.doesNotMatch(r.out, /launchctl bootstrap/,
    'a fresh clone was told to bootstrap a unit that does not exist');
});

test('--status says a supervisor DIED where a start finished and nothing unloaded it', () => {
  // THE STATE THAT LIED. `installed` means the unit is on disk and the last
  // `--start` recorded that it finished — and `--stop` clears that record only
  // after a clean unload, so reaching it means the supervisor went away on its
  // own. It printed *not installed — no unit on this machine*, false about the
  // machine and silent about the death.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-died');
  fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.plot', 'state', 'fleet-start.done'), '2026-09-18T00:00:00Z\n');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const r = run(ctl, ['--status'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
  if (!/^platform: launchd$/m.test(r.out)) return;

  // THE NEGATIVE IS THE ASSERTION THAT CATCHES IT. Asserting only the new
  // prose passes while the old line is still printed beside it — which is
  // exactly what a naive arm that echoes before falling through would do.
  assert.doesNotMatch(r.out, /not installed/,
    'the machine is still told it has no unit, which is the defect');
  assert.match(r.out, /STOPPED/, 'the death is not named');
  // THE LOG IS THE POINT, not the restart. `--start` works here; what an
  // operator skips when told *not installed* is reading why it died, and a
  // supervisor that crashed once crashes again after a start.
  assert.match(r.out, /fleetd\.log/,
    'the reader is sent to restart without being sent to the log first');
});

test('--status reports its install state ON the summary line, in every state', () => {
  // ON THE LINE AND NOT BESIDE IT. The board decides `summarised` by testing
  // that line's PRESENCE, and that is what separates a finished run from one
  // killed at a bounded wait. A field on its own line is absent from exactly
  // the killed runs that most need explaining — and a naive implementation
  // that prints it separately passes every OTHER test in this file, because
  // `summarised` only needs the prefix present.
  //
  // So the assertion is anchored: the state must appear on the same line as
  // `agents_running=`, matched in one regex that cannot span a newline.
  const summaryCases: [string, boolean, boolean][] = [
    ['fresh', false, false],
    ['interrupted', false, true],
    ['died', true, true],
  ];
  for (const [name, marker, unit] of summaryCases) {
    const { root, box, ctl, fleetLabel, guardBin } = sandbox(`summary-${name}`);
    if (marker) {
      fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
      fs.writeFileSync(path.join(root, '.plot', 'state', 'fleet-start.done'), 'ts\n');
    }
    const home = fakeHome(box, { unit, label: fleetLabel });
    const r = run(ctl, ['--status'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
    assert.match(r.out, /^summary: agents_running=\d+ agents_other=\d+ supervisor=\S+ install=\S+$/m,
      `${name}: the install state is not on the summary line the board reads`);
  }
});

/**
 * A `PATH` directory that makes any machine answer as a chosen platform.
 *
 * THE SEAM IS `PATH`, NOT THE SOURCED FORM. `PLOT_FLEETCTL_SOURCED` returns
 * before the argument parsing, so a sourced script has no `--status` arm to
 * run at all — a probe that sources it can only call the functions it then
 * stubs, which asserts that a stub returns what the stub returns. Measured
 * here on 2026-09-18: with `exit $?` mutated to answer 7 for every not-loaded
 * state, the sourced probe still passed and only the launchd-guarded case
 * below caught it — on CI, where that case returns early, the mutant shipped.
 *
 * `platform` keys off `uname -s` and `command -v launchctl`, and both resolve
 * through `PATH`. Stubbing them drives the REAL arm — the state machine, the
 * summary line, and `exit $?` — on Linux and macOS alike.
 *
 * THE KERNEL IS WHAT MAKES `none` REACHABLE, not a missing binary. Prepending
 * to `PATH` can only ADD a command — the machine's real `launchctl` still sits
 * behind the stub — so `platform: none` cannot be produced by withholding one.
 * `platform`'s `case` recognises only `Darwin` and `Linux` and falls through to
 * `echo none` for anything else, and that arm runs before any `command -v`.
 *
 * THE PID IS A SEPARATE READING FROM THE LABEL, and a stub that emits none
 * IS the loaded-but-dead machine rather than a simplification of a healthy
 * one. `supervisor_pid` parses `pid = N` out of `launchctl print`, so a bare
 * `exit 0` answers *the label is held and nothing is behind it* — which is
 * precisely the state measured on this estate on 2026-09-22 and precisely
 * what `--status` used to call `running`.
 *
 * So `loaded: true` emits a pid and means a healthy supervisor, and
 * `loaded: 'no-pid'` holds the label while naming no process. Passing the pid
 * through the stub rather than through `supervisor_pid` keeps the real
 * function under test: the parse is the part that reads launchd's output.
 *
 * @param box - the sandbox directory to place the stubs in
 * @param opts.kernel - what `uname -s` answers; anything but Darwin/Linux is `none`
 * @param opts.loaded - `false` not loaded, `true` loaded with a live pid,
 *   `'no-pid'` loaded with none. `true`/`'no-pid'` answer loaded for WHATEVER
 *   label is asked. `{ label, workdir }` answers loaded, with that working
 *   directory line, ONLY for that one label; every other label gets launchd's
 *   real 113. A test needs that when two labels are in play: the resolved
 *   `$LABEL` and the default `pm.plot.fleetd`. `workdir` of `null` omits
 *   the working-directory line (the "cannot determine" case
 *   `supervisor_checkout` reads as `unknown`).
 * @param opts.unloadOnBootout - with `loaded: { label }` only: a `bootout` or
 *   `disable` of that label appends the call to `<box>/launchctl.calls` and
 *   writes `<box>/keyed-label.gone`; `print` of that label then exits 113.
 *   Without it, every subcommand but `print` and `list` exits 113 and records
 *   nothing, so an unload never lands.
 * @returns the directory to prepend to `PATH`
 */
/** What `stubPlatform`'s init system holds: nothing, a live pid, a label with no pid, or one label only. */
type StubLoaded = boolean | 'no-pid' | { label: string; workdir?: string | null };

function stubPlatform(box: string, { kernel = 'Darwin', loaded = false, unloadOnBootout = false }: { kernel?: string; loaded?: StubLoaded; unloadOnBootout?: boolean } = {}) {
  const bin = path.join(box, 'stub-bin');
  fs.mkdirSync(bin, { recursive: true });
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', `[ "$1" = "-s" ] && echo ${kernel} || exec /usr/bin/uname "$@"`);
  // EXIT 113 FOR AN ABSENT LABEL, which is what launchctl really answers and is
  // the code that once reached the board. The normalisation is
  // `supervisor_loaded`'s; this only reproduces the input.
  //
  // THE PID GOES TO `print` ONLY. `supervisor_loaded` and `supervisor_pid`
  // both shell to `launchctl print`; the first discards its output and the
  // second parses `pid = N` out of it, so one stub serves both and the
  // pid-bearing case has to name the subcommand to stay honest about which
  // call sees what.
  // `list` ANSWERS FROM THE FIXTURE, for the second block's label reading,
  // which finds a supervisor's row by its pid. Every other subcommand is
  // unchanged.
  const keyedByLabel = loaded && typeof loaded === 'object';
  write('launchctl', `[ "$1" = list ] && { cat "\${PLOT_TEST_PROCS:-/nonexistent}/launchctl-list" 2>/dev/null; exit 0; }\n${
    keyedByLabel
      ? [
        ...(unloadOnBootout
          ? [
            'case "$1 $2" in',
            `  "bootout "*/${loaded.label}|"disable "*/${loaded.label}) echo "$*" >> '${path.join(box, 'launchctl.calls')}'; : > '${path.join(box, 'keyed-label.gone')}'; exit 0 ;;`,
            'esac',
          ]
          : []),
        '[ "$1" = print ] || exit 113',
        'case "$2" in',
        `  */${loaded.label}) ${[
          ...(unloadOnBootout ? [`[ -f '${path.join(box, 'keyed-label.gone')}' ] && exit 113`] : []),
          'printf \'\\tpid = 4242\\n\'',
          ...(loaded.workdir === null ? [] : [`printf '\\tworking directory = ${loaded.workdir}\\n'`]),
          'exit 0',
        ].join('; ')} ;;`,
        '  *) exit 113 ;;',
        'esac',
      ].join('\n')
      : loaded
        ? `[ "$1" = print ] && [ "${loaded === 'no-pid' ? 'no' : 'yes'}" = yes ] && echo "	pid = 4242"\nexit 0`
        : 'exit 113'
  }`);
  // `systemctl show -p MainPID --value` answers 0 for a unit with no process,
  // and `supervisor_pid` greps that zero out. So the dead-but-loaded case is
  // the init system's own way of saying the same thing launchd's `-` does.
  write('systemctl', loaded && !keyedByLabel
    ? `[ "$1" = show ] && echo ${loaded === 'no-pid' ? 0 : 4242}\nexit 0`
    : 'exit 3');
  writeProcStubs(bin);
  return bin;
}

/**
 * A `launchctl`/`systemctl` stub that CHANGES ITS ANSWER, which the static one
 * above cannot express.
 *
 * `stubPlatform` answers one fixed state, so it can say *loaded* or *not
 * loaded* but never *loaded, then unloaded after `bootout`* — and that
 * sequence is the whole subject of the bounded unload poll. A test built on the
 * static stub passes against the single-sample code, which is the code the
 * poll replaces.
 *
 * THE COUNTER IS A FILE, because each `launchctl` call is a fresh process and
 * a shell variable cannot outlive one. `bootout` (or `disable`) arms it; every
 * `print` after that spends one tick, answering *loaded* while `sticky` ticks
 * remain and `113` afterwards.
 *
 * WITH `sticky >= 1` THE CONFIRMED ARM IS ONLY REACHABLE BY POLLING. The first
 * question after `bootout` answers *still loaded*, exactly as the machine
 * answered on 2026-09-24 — so a single-sample implementation reports a failure
 * here and the test fails against it.
 *
 * @param box - the sandbox directory to place the stubs in
 * @param opts.sticky - how many `print` calls after `bootout` still answer loaded; `'forever'` never unloads
 * @param opts.workdir - the working directory `print`/`show -p WorkingDirectory`
 *   answers while loaded, so `supervisor_checkout` reads `this <workdir>` rather
 *   than `unknown` — omit for the handful of cases that test the `unknown`
 *   reading itself.
 * @returns the directory to prepend to `PATH`
 */
function stubUnload(box: string, { sticky = 1, workdir }: { sticky?: number | 'forever'; workdir?: string } = {}) {
  const bin = path.join(box, 'stub-bin');
  fs.mkdirSync(bin, { recursive: true });
  const ticks = path.join(box, 'unload-ticks');
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  // THE PID IS EMITTED ON EVERY LOADED ANSWER, so the unconfirmed report can
  // name it. `supervisor_pid` parses `pid = N` out of this same output.
  //
  // A `show -p WorkingDirectory` READ is told apart from `-p MainPID` BY ITS
  // OWN FLAG, not by call order — `supervisor_checkout`'s `supervisor_workdir`
  // and `supervisor_pid` both shell to `show`, and only the argument says which
  // question this call is.
  const body = (bootoutVerb: string) => `
TICKS="${ticks}"
if [ "$1" = ${bootoutVerb} ]; then echo ${sticky === 'forever' ? -1 : sticky} > "$TICKS"; exit 0; fi
if [ "$1" = print ] || [ "$1" = is-active ] || [ "$1" = show ]; then
  if [ ! -f "$TICKS" ]; then EMIT=yes; else
    n=$(cat "$TICKS")
    if [ "$n" -lt 0 ]; then EMIT=yes
    elif [ "$n" -gt 0 ]; then echo $((n - 1)) > "$TICKS"; EMIT=yes
    else EMIT=no; fi
  fi
  if [ "$EMIT" = yes ]; then
    if [ "$1" = print ]; then
      echo "	pid = 4242"
      ${workdir ? `echo "\\tworking directory = ${workdir}"` : ''}
    fi
    if [ "$1" = show ]; then
      case "$*" in
        *WorkingDirectory*) ${workdir ? `echo '${workdir}'` : 'echo ""'} ;;
        *) echo 4242 ;;
      esac
    fi
    exit 0
  fi
  exit ${bootoutVerb === 'bootout' ? 113 : 3}
fi
exit 0`;
  write('launchctl', body('bootout'));
  // `systemctl --user disable --now` arms the same counter; `is-active` and
  // `show -p MainPID`/`-p WorkingDirectory` are the reads the systemd arm makes.
  write('systemctl', body('disable'));
  return bin;
}

test('--status exits exactly 1 for every not-loaded state, on any platform', () => {
  // PLATFORM-INDEPENDENT, so CI runs it. The launchd-guarded case below returns
  // early on `ubuntu-latest`, which is every CI run — so the contract that
  // matters most would otherwise be asserted nowhere CI can see.
  //
  // THE CODE MUST NOT CARRY THE STATE. A naive implementation encodes which
  // stop this is in the exit code; `supervisorState` gates on exactly 0 and 1
  // and answers `unknown` for everything else, so that would render `unknown`
  // from every machine in the new state — the alarm nobody can act on, from
  // the machines that most need one.
  //
  // ALL FOUR NOT-LOADED STATES, each built from the facts that produce it
  // rather than from a stub of the function that reports it: no unit at all,
  // a unit launchd was never told about, a unit whose start marker survives,
  // and a machine with no init system on PATH.
  for (const [state, { unit, marker, stop, kernel }] of Object.entries({
    'not-installed': { unit: false, marker: false },
    interrupted: { unit: true, marker: false },
    installed: { unit: true, marker: true },
    stopped: { unit: true, marker: false, stop: true },
    none: { unit: false, marker: false, kernel: 'PlotTestKernel' },
  })) {
    const { root, box, ctl, fleetLabel, guardBin } = sandbox(`exit-${state}`);
    if (marker) {
      fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
      fs.writeFileSync(path.join(root, '.plot', 'state', 'fleet-start.done'), 'ts\n');
    }
    if (stop) armedStopMarker(root);
    const home = fakeHome(box, { unit, label: fleetLabel });
    const bin = stubPlatform(box, kernel ? { kernel } : {});
    const r = run(ctl, ['--status'], root, guardBin, {
      HOME: home,
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });
    assert.equal(r.status, 1,
      `${state}: the state reached the exit code the board branches on`);
    assert.match(r.out, new RegExp(`^summary:.*install=${state}$`, 'm'),
      `${state}: the summary line does not name this state`);
  }
});

test('--status exits 0 and says up where the init system holds the label', () => {
  // THE OTHER HALF OF THE CONTRACT, and it runs on CI too. Without it the
  // case above is satisfied by a script that answers 1 unconditionally — and
  // since 2026-09-22 it is also what keeps the new middle row from swallowing
  // the healthy one: a script that answered `loaded, not running` for every
  // held label would satisfy that row and fail here.
  //
  // THE STUB EMITS A PID, and that is the contract moving rather than a
  // regression. `loaded: true` used to be a bare `exit 0` with no stdout, so
  // `supervisor_pid` parsed empty and this sandbox WAS the loaded-but-dead
  // machine — the state now under test one case below.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('exit-loaded');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: true });
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, 'a loaded supervisor did not answer 0');
  assert.match(r.out, /^supervisor: running \(pid 4242\)/m,
    'a loaded supervisor with a live process is not reported as running with its pid');
  assert.match(r.out, /^summary:.*supervisor=up install=running$/m,
    'a loaded supervisor is not reported as running on the summary line');
});

test('--status carries the tick age on the running summary line, and only with a log', () => {
  // 2026-09-23: `--status` said running while the supervisor's log was 25 hours
  // old. The field is evidence for the board's rule; the shell judges nothing.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('tick-age-stale');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: true });
  const env = { HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH) };

  // No log: the field is absent, never 0.
  const bare = run(ctl, ['--status'], root, guardBin, env);
  assert.equal(bare.status, 0);
  assert.match(bare.out, /^summary:.*supervisor=up install=running$/m,
    'with no log the summary line gained a field');
  assert.doesNotMatch(bare.out, /tick_age=/, 'a missing log produced a tick age');
  assert.doesNotMatch(bare.out, /last tick:/, 'a missing log printed a last tick line');

  const log = path.join(root, '.plot', 'logs', 'fleetd.log');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, 'tick\n');
  const past = new Date(Date.now() - 90_061_000);
  fs.utimesSync(log, past, past);
  const r = run(ctl, ['--status'], root, guardBin, env);
  assert.equal(r.status, 0, 'a stale tick changed the exit code');
  assert.match(r.out, /^summary:.*supervisor=up install=running tick_age=\d+$/m,
    'the running summary line does not carry tick_age=');
  const age = Number(/^summary:.* tick_age=(\d+)$/m.exec(r.out)![1]);
  assert.ok(age >= 90_000, `tick_age=${age} does not reflect the backdated log`);
  // The person reads the same number the machine does, on its own line.
  const line = /^\s+last tick: (\d+)s ago/m.exec(r.out);
  assert.ok(line, 'the running arm printed no last tick line for a person');
  assert.ok(Number(line[1]) >= 90_000, `last tick: ${line[1]}s does not reflect the backdated log`);
});

test('--status reads the tick age from registryd.log while fleetd.log is absent', () => {
  // A unit filled before the rename keeps writing registryd.log until
  // `--stop` then `--start` fills it again.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('tick-age-old-log');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: true });
  const env = { HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH) };
  const logs = path.join(root, '.plot', 'logs');
  fs.mkdirSync(logs, { recursive: true });
  const old = path.join(logs, 'registryd.log');
  fs.writeFileSync(old, 'tick\n');
  const past = new Date(Date.now() - 90_061_000);
  fs.utimesSync(old, past, past);

  const r = run(ctl, ['--status'], root, guardBin, env);
  assert.equal(r.status, 0);
  const age = Number((/^summary:.* tick_age=(\d+)$/m.exec(r.out) ?? [])[1]);
  assert.ok(age >= 90_000, `registryd.log alone gave no tick age: ${r.out}`);

  // A fresh, empty fleetd.log does not win by existing: registryd.log is the
  // one a pre-change process keeps ticking into, and the newer mtime is read.
  const fresh = path.join(logs, 'fleetd.log');
  fs.writeFileSync(fresh, '');
  const older = new Date(Date.now() - 180_000_000);
  fs.utimesSync(fresh, older, older);
  const ticking = run(ctl, ['--status'], root, guardBin, env);
  const tickingAge = Number((/^summary:.* tick_age=(\d+)$/m.exec(ticking.out) ?? [])[1]);
  assert.ok(tickingAge >= 90_000 && tickingAge < 180_000, `tick_age=${tickingAge} did not read the newer registryd.log beside an older fleetd.log`);

  // Once fleetd.log is the newer file it is the reading, and the old file is left alone.
  const now = new Date();
  fs.utimesSync(fresh, now, now);
  const after = run(ctl, ['--status'], root, guardBin, env);
  const freshAge = Number((/^summary:.* tick_age=(\d+)$/m.exec(after.out) ?? [])[1]);
  assert.ok(freshAge < 90_000, `tick_age=${freshAge} still reads registryd.log beside a newer fleetd.log`);
  assert.ok(fs.existsSync(old), '--status moved or removed registryd.log');
});

test('--status prints no tick age outside the running arm', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('tick-age-dead');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: 'no-pid' });
  const log = path.join(root, '.plot', 'logs', 'fleetd.log');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, 'tick\n');
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^\s+last tick: \d+s ago/m, 'the loaded-not-running arm lost its tick line');
  assert.doesNotMatch(r.out, /^summary:.*tick_age=/m, 'a non-running arm carried tick_age=');

  // Both arms print one line, apart from the number.
  const upBin = stubPlatform(fs.mkdtempSync(path.join(box, 'up-')), { loaded: true });
  const up = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, upBin, process.env.PATH),
  });
  assert.equal(up.status, 0);
  const tickLine = (out: string) => (/^\s+last tick: .*$/m.exec(out) ?? [''])[0].replace(/\d+s ago/, 'Ns ago');
  const caveat = '  last tick: Ns ago (a busy tick writes at most every 60 s)';
  assert.equal(tickLine(r.out), caveat, 'the loaded-not-running arm changed its wording');
  assert.equal(tickLine(up.out), caveat, 'the running arm words its tick line differently');
});

// ── --status names a bundle the loaded unit still points at, but is gone ──────
//
// `supervisor_bundle_path` reads the bundle path from the LOADED job's own
// argv (`plot-fleetctl.sh:239-247`) — never a unit file on disk, because the
// RUNNING process already holds the old file open and a bundle removed out
// from under it is invisible to the pid check alone. The call site is the
// running arm only (`:734-742`), after the tick-age line and before the
// shared `summary:` line, so neither the summary's own regex nor the
// loaded-not-running arm is touched by this feature.
//
// `stubPlatform` ABOVE NEVER EMITS `arguments = { ... }`, only a bare
// `pid = 4242` line, so a dedicated stub is needed here rather than reusing
// it or `holdLabel` — neither prints the block this probe parses.

/**
 * Arm the sandbox's guard bin as a Darwin machine holding the label with a
 * live pid, whose `launchctl print` also names the given bundle path in an
 * `arguments = { ... }` block — the shape `supervisor_bundle_path` parses.
 *
 * @param bundlePath - the `.mjs` path the loaded job's argv names; omitted
 *   prints no `arguments` block at all, so the reading is empty
 */
function stubLoadedWithBundle(box: string, bundlePath: string|null) {
  const bin = path.join(box, 'bundle-stub-bin');
  fs.mkdirSync(bin, { recursive: true });
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  const lines = [
    'gui/501/x = {',
    '\tactive count = 1',
    '\tpid = 4242',
    ...(bundlePath
      ? ['\targuments = {', `\t\t/usr/bin/node`, `\t\t${bundlePath}`, '\t}']
      : []),
    '}',
  ].map((l) => `printf '%s\\n' '${l}'`).join('\n');
  write('launchctl', `[ "$1" = print ] && { ${lines}; exit 0; }\nexit 113`);
  write('systemctl', `[ "$1" = show ] && { [ "$4" = MainPID ] && echo 4242; [ "$4" = ExecStart ] && printf '%s' "/usr/bin/node ${bundlePath ?? ''}"; exit 0; }\nexit 3`);
  return bin;
}

test('--status: a bundle the loaded unit names but that no longer exists is reported MISSING', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('bundle-missing');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const missing = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd-old.mjs');
  const bin = stubLoadedWithBundle(box, missing);
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^supervisor: running \(pid 4242\)/m, r.out);
  assert.match(r.out, new RegExp(`^  BUNDLE MISSING: ${missing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} no longer exists — the loaded unit still names it$`, 'm'),
    r.out);
  assert.match(r.out, /^    Rebuild it, or reinstall: \/plot-fleet --stop, then \/plot-fleet --start$/m, r.out);
});

test('--status: a bundle that still exists prints no BUNDLE MISSING line', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('bundle-present');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const present = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs');
  assert.ok(fs.existsSync(present), 'the sandbox default bundle is gone; the fixture changed');
  const bin = stubLoadedWithBundle(box, present);
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^supervisor: running \(pid 4242\)/m, r.out);
  assert.doesNotMatch(r.out, /BUNDLE MISSING/, r.out);
});

test('--status: a loaded job naming no argv at all is read as no bundle, not a missing one', () => {
  // EMPTY MEANS *do not report*, never *report a missing bundle at an empty
  // path*. `supervisor_bundle_path` always exits 0 (`:246`), so an empty
  // reading is indistinguishable from "the probe found nothing", and the call
  // site's own guard is `[ -n "$bundle" ] && [ ! -f "$bundle" ]` — the first
  // half refuses exactly this case.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('bundle-none');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubLoadedWithBundle(box, null);
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /BUNDLE MISSING/, r.out);
});

test('--status: BUNDLE MISSING never appears in the loaded-not-running arm', () => {
  // THE CALL SITE IS THE RUNNING ARM ONLY. A label held with no pid behind it
  // never reaches `supervisor_bundle_path` at all — proving the arm, not just
  // the text, stays out of the other states this command already narrates.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('bundle-not-running');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: 'no-pid' });
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.equal(r.status, 1, r.out);
  assert.doesNotMatch(r.out, /BUNDLE MISSING/, r.out);
});

test('--status says loaded, not running when the label is held and no process is behind it', () => {
  // THE MIDDLE ROW, AND THE WHOLE SLICE. Measured twice in ninety minutes on
  // 2026-09-22: `--status` said `supervisor: running`, no `registryd.mjs`
  // process existed, and `launchctl list` showed the label with `-` in its
  // FIRST column — launchd saying *no pid*. An operator was told the fleet was
  // healthy while dispatched slices sat unserved.
  //
  // ON CI TOO, through the `PATH` seam the cases above use. The launchd arm is
  // reachable on `ubuntu-latest` because `uname` and `launchctl` both resolve
  // through `PATH` — an earlier draft claimed otherwise and was measured wrong.
  for (const plat of ['launchd', 'systemd']) {
    const kernel = plat === 'launchd' ? 'Darwin' : 'Linux';
    const { root, box, ctl, fleetLabel, guardBin } = sandbox(`loaded-no-pid-${plat}`);
    const home = fakeHome(box, { unit: true, label: fleetLabel });
    const bin = stubPlatform(box, { kernel, loaded: 'no-pid' });
    const r = run(ctl, ['--status'], root, guardBin, {
      HOME: home,
      PLOT_FLEET_LABEL: fleetLabel,
      PATH: withHarness(box, bin, process.env.PATH),
    });

    // THE EXIT CODE IS THE HALF A NAIVE FIX MISSES. `supervisor_loaded` was
    // called four times in this arm and the LAST one composed the exit code
    // from the label alone, after the message was printed — so a change to the
    // prose alone prints this row correctly and still exits 0. The question a
    // caller asks is *can I rely on it*, and here the answer is no.
    assert.equal(r.status, 1, `${plat}: a loaded label with no process behind it did not exit 1`);

    // THE FIELD GAINS A THIRD VALUE RATHER THAN REUSING `running`. Accepting
    // `install=running` beside `exit 1` would put the same contradiction one
    // field deeper — a caller reading the field while reading the code has to
    // know which to believe, and that is the defect being removed.
    assert.match(r.out, /^summary:.*supervisor=down install=loaded-not-running$/m,
      `${plat}: the summary line does not carry the third state`);

    // BOTH READINGS ON SEPARATE LINES, which is all that survives of the
    // `plot-boardctl.sh` precedent — its two-facts-must-agree rule belongs to
    // `--stop`, where a wrong guess kills a process.
    assert.match(r.out, /^\s+label:\s+loaded$/m, `${plat}: the label reading is not reported`);
    assert.match(r.out, /^\s+process:\s+absent$/m, `${plat}: the process reading is not reported`);

    // THE REPAIR IS IN THE MESSAGE, NEVER IN THE COMMAND — the rule this arm
    // already holds: a status that started what it was asked about could never
    // report an absence.
    assert.match(r.out, /--stop.*--start/s, `${plat}: the two-command repair is not named`);
    assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-start.done')), false,
      `${plat}: --status wrote the completion marker`);
  }
});

test('--status keeps the summary line shape in the loaded-but-dead state', () => {
  // THE BOARD'S CONTRACT, asserted for the new state as it is for the other
  // three. `rules/supervisor-reading.ts` finds the state on the `summary:`
  // line, and a field printed on its own line would be absent from exactly the
  // killed runs that most need explaining.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('summary-loaded-no-pid');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { loaded: 'no-pid' });
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: home,
    PLOT_FLEET_LABEL: fleetLabel,
    PATH: withHarness(box, bin, process.env.PATH),
  });
  assert.match(r.out, /^summary: agents_running=\d+ agents_other=\d+ supervisor=\S+ install=\S+$/m,
    'the loaded-but-dead state is not on the summary line the board reads');
});

test('--status starts nothing in any state, and keeps the board contract', () => {
  // TWO CONTRACTS AT ONCE. `rules/supervisor-reading.ts` reads the exit code
  // (0 loaded, 1 not) and the `summary:` line that proves the code was the
  // script's; widening the prose must change neither, or the board renders
  // `down` from a run it could not interpret.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-inert');
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const r = run(ctl, ['--status'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });

  assert.match(r.out, /^summary: agents_running=\d+ /m, 'the summary line the board reads is gone');
  if (/^platform: launchd$/m.test(r.out)) {
    // EXACTLY 1, NEVER MERELY NON-ZERO. `launchctl print` answers 113 for a
    // label it does not hold, and `supervisor_loaded` passed that straight
    // through `exit $?` — so this read 113 where the board reads 1, and
    // `rules/supervisor-reading.ts` renders anything else as a run it could
    // not interpret. A `notEqual(0)` here would have accepted the defect.
    assert.equal(r.status, 1, 'an unloaded supervisor must still exit 1');
  }
  // NOTHING WAS INSTALLED BY ASKING. A status that started what it was asked
  // about could never report an absence.
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-start.done')), false,
    '--status wrote the completion marker');
  assert.equal(fs.existsSync(path.join(root, '.plot', 'logs')), false, '--status made the log directory');
});

// ── --start records that it finished ──────────────────────────────────────────

test('--start writes no completion marker when it is interrupted cutting desks', () => {
  // THE MEASURED FAILURE, REPRODUCED. `plot-dispatch.sh --start` is where a run
  // spends its time and where both interruptions happened; a stand-in that
  // fails stands for one. The marker's ABSENCE is the assertion.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('start-interrupted');
  const home = fakeHome(box);
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    '#!/usr/bin/env bash\necho "cutting desks" >&2\nexit 1\n');
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);

  const r = run(ctl, ['--start'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
  // The launchd/systemd load is never reached under a fake HOME on CI; where it
  // refuses earlier there is nothing to assert beyond the marker's absence,
  // which holds in both cases and is the point.
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-start.done')), false,
    'an interrupted --start left a marker saying it finished');
  assert.notEqual(r.status, 0);
});

test('--start after --stop removes the stop marker, so an interrupted start reads interrupted', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('start-after-stop');
  armedStopMarker(root);
  fs.writeFileSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'),
    '#!/usr/bin/env bash\necho "cutting desks" >&2\nexit 1\n');
  fs.chmodSync(path.join(root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh'), 0o755);
  const r = run(ctl, ['--start'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.notEqual(r.status, 0);
  assert.equal(fs.existsSync(stopMarkerOf(root)), false, 'a --start left the stop marker in place');
  const probeHome = fakeHome(path.join(box, 'probe'), { unit: true });
  assert.equal(installState(root, ctl, probeHome), 'interrupted',
    'a half-finished start reads as a clean stop');
});

test('--dry-run reports the state it would act on, and writes nothing', () => {
  // THE LABEL IS THE SANDBOX'S, or refusal 4 fires on the operator's own fleet.
  // `--start` refuses a label that is already loaded, launchd keys by label,
  // and this machine holds `com.plot-pm.registryd` — so the default made every
  // `--start` case here exit 1 on a refusal about a unit the test never wrote.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('start-dry');
  const home = fakeHome(box);
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 0);
  assert.match(r.out, /^state: (not-installed|interrupted|installed|running)$/m);
  assert.equal(fs.existsSync(path.join(root, '.plot', 'state', 'fleet-start.done')), false,
    '--dry-run wrote the completion marker');
});

// ── The label reaches the unit, not only its filename (#1051) ─────────────────
//
// THE FILENAME WAS ALWAYS RIGHT, which is why every case below reads the
// WRITTEN plist. launchd keys a job by the `Label` inside it, so an override
// that renamed the file and kept the template's literal loaded under the
// default. A test asserting `x.plist` exists passes against that defect.
//
// `stubPlatform` answers Darwin, so the launchd arm runs on CI's Linux too, and
// its `launchctl` refuses the bootstrap: the run exits after the fill and
// before anything reaches an init system.

/** Runs `--start` under a Darwin stub and returns the filled plist's `Label`. */
/**
 * @param opts.plotConfig - written as this sandbox's `CLAUDE.md`, for a
 *   configured `Fleet label` key
 * @param opts.defaultLoaded - a `{ workdir }` passed through to `stubPlatform`
 *   as `loaded: { label: 'pm.plot.fleetd', workdir }`, so `launchctl
 *   print` answers LOADED only for the bare default label and absent for the
 *   resolved `$LABEL` — the two-label case this slice adds. `workdir` may be
 *   a function receiving the sandbox's own `root`, for "serves this
 *   checkout". Omitted keeps the flat `stubPlatform` stub, where no label is
 *   ever loaded.
 * @param opts.unloadOnBootout - passed through to `stubPlatform` with
 *   `defaultLoaded`, so a `bootout` of the default label lands and is recorded.
 * @param opts.expectRefusal - when true, `--start` is expected to refuse
 *   before filling a unit, so no plist is asserted into existence. The result
 *   then also carries the sandbox, the fake home and the run's environment, for
 *   a test that runs fleetctl again in the same sandbox.
 * @param opts.writtenLabel - the label the unit is expected to be filled
 *   under, when it differs from `PLOT_FLEET_LABEL` (e.g. resolved from a
 *   `Fleet label` config key instead of the variable).
 */
/** What `startAndReadLabel` sets up besides the label override. */
type StartLabelOpts = {
  plotConfig?: string;
  defaultLoaded?: { workdir: string | null | ((root: string) => string); label?: string };
  unloadOnBootout?: boolean;
  expectRefusal?: boolean;
  writtenLabel?: string;
};

const startAndReadLabel = (label: string, env: { PLOT_FLEET_LABEL?: string; }, opts: StartLabelOpts = {}) => {
  const { root, box, ctl, guardBin } = sandbox(label);
  if (opts.plotConfig) fs.writeFileSync(path.join(root, 'CLAUDE.md'), opts.plotConfig);
  const home = fakeHome(box);
  const bin = stubPlatform(box, opts.defaultLoaded
    ? {
      loaded: { label: opts.defaultLoaded.label ?? 'pm.plot.fleetd', workdir: typeof opts.defaultLoaded.workdir === 'function' ? opts.defaultLoaded.workdir(root) : opts.defaultLoaded.workdir },
      unloadOnBootout: opts.unloadOnBootout,
    }
    : {});
  const runEnv = { HOME: home, PATH: withHarness(box, bin, process.env.PATH), ...env };
  const r = run(ctl, ['--start'], root, guardBin, runEnv);
  if (opts.expectRefusal) return { r, root, box, ctl, guardBin, home, runEnv };
  const unitName = `${opts.writtenLabel ?? env.PLOT_FLEET_LABEL ?? 'pm.plot.fleetd'}.plist`;
  const target = path.join(home, 'Library', 'LaunchAgents', unitName);
  assert.ok(fs.existsSync(target), `no unit was filled at ${target}:\n${r.out}`);
  const unit = fs.readFileSync(target, 'utf8');
  assert.equal(unit.match(/__[A-Z_]+__/g), null, 'a placeholder survived the fill');
  return { r, unit, label: unit.match(/<key>Label<\/key>\s*<string>([^<]*)<\/string>/)?.[1] };
};

test('label: an override is the Label inside the written plist', () => {
  const { unit, label } = startAndReadLabel('label-override', { PLOT_FLEET_LABEL: 'com.example.x' });
  assert.equal(label, 'com.example.x', `the written plist loads under another label:\n${unit}`);
});

test('label: an unset override writes the default Label, never an empty one', () => {
  // A FILL THAT SUBSTITUTES AN EMPTY STRING passes the placeholder gate — no
  // `__LABEL__` survives it — and installs a job launchd cannot key.
  const { unit, label } = startAndReadLabel('label-default', {});
  assert.equal(label, 'pm.plot.fleetd', `the default label did not reach the unit:\n${unit}`);
});

// ── The label is resolved from config too, and the variable outranks it ───────
//
// `#2408`: the default label belongs to whichever checkout happens to be
// loaded under it, and a repository that declares its own `Fleet label` key
// in `## Plot Config` was never asked — `LABEL` read only `PLOT_FLEET_LABEL`
// or the hardcoded default. Each case below names a label distinct from the
// others and from the hardcoded default, so a wrong precedence disagrees
// rather than passing by coincidence.

test('label: the Fleet label config key is read when the variable is unset', () => {
  const { root, box, ctl, guardBin } = sandbox('label-key');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Fleet label:** com.example.key-only\n');
  const home = fakeHome(box);
  const bin = stubPlatform(box, {});
  const r = run(ctl, ['--start'], root, guardBin, { HOME: home, PATH: withHarness(box, bin, process.env.PATH) });
  const target = path.join(home, 'Library', 'LaunchAgents', 'com.example.key-only.plist');
  assert.ok(fs.existsSync(target), `no unit was filled at ${target}:\n${r.out}`);
  const label = fs.readFileSync(target, 'utf8').match(/<key>Label<\/key>\s*<string>([^<]*)<\/string>/)?.[1];
  assert.equal(label, 'com.example.key-only', 'the config key did not reach the unit');
});

test('label: the variable outranks the config key when both are set', () => {
  const { root, box, ctl, guardBin } = sandbox('label-both');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Fleet label:** com.example.key-loses\n');
  const home = fakeHome(box);
  const bin = stubPlatform(box, {});
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home, PATH: withHarness(box, bin, process.env.PATH), PLOT_FLEET_LABEL: 'com.example.var-wins',
  });
  const target = path.join(home, 'Library', 'LaunchAgents', 'com.example.var-wins.plist');
  assert.ok(fs.existsSync(target), `no unit was filled at ${target}:\n${r.out}`);
  const label = fs.readFileSync(target, 'utf8').match(/<key>Label<\/key>\s*<string>([^<]*)<\/string>/)?.[1];
  assert.equal(label, 'com.example.var-wins', 'the config key outranked the variable');
});

test('label: --dry-run names the label that --start then writes', () => {
  // THE OPERATOR-VISIBLE HALF. `--dry-run` always printed the override; the
  // defect was that the written unit disagreed with it. One value, both ends.
  const override = 'com.example.dry';
  const { root, box, ctl, guardBin } = sandbox('label-dry');
  const bin = stubPlatform(box, {});
  const dry = run(ctl, ['--start', '--dry-run'], root, guardBin, {
    HOME: fakeHome(box), PATH: withHarness(box, bin, process.env.PATH), PLOT_FLEET_LABEL: override,
  });
  assert.equal(dry.status, 0, dry.out);
  const reported = dry.out.match(/^would fill and load (\S+) \(launchd\)$/m)?.[1];
  assert.equal(reported, override, `--dry-run reported another label:\n${dry.out}`);

  const { label } = startAndReadLabel('label-dry-written', { PLOT_FLEET_LABEL: override });
  assert.equal(label, reported, 'the written Label is not the one --dry-run reported');
});

// ── A configured label does not hide a default-label supervisor (#2536) ───────
//
// `$LABEL` is the only label refusal 4 ever asked about, by name. A checkout
// that declares its own `Fleet label` key but still has a supervisor loaded
// under the OLD default `pm.plot.fleetd` — e.g. right after the key was
// added but before anything unloaded that unit — was invisible to that check:
// `--start` would load a SECOND supervisor under the configured label, and
// two supervisors now watch one estate's queue concurrently.

const CONFIGURED_LABEL = '# t\n\n## Plot Config\n\n- **Fleet label:** com.example.configured\n';

test('label: a default-label supervisor serving this checkout refuses --start under a configured label, and its printed stop unloads it', () => {
  const refused = startAndReadLabel('label-default-this', {}, {
    plotConfig: CONFIGURED_LABEL,
    defaultLoaded: { workdir: (root: string) => root },
    unloadOnBootout: true,
    expectRefusal: true,
  });
  if (refused.runEnv === undefined) throw new Error('startAndReadLabel: expectRefusal returns the sandbox');
  const { r, root, box, ctl, guardBin, home, runEnv } = refused;
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /'pm\.plot\.fleetd' is already loaded, serving THIS repository/, r.out);
  const printed = r.out.match(/PLOT_FLEET_LABEL=(\S+) plot-fleetctl\.sh --stop/)?.[1];
  assert.equal(printed, 'pm.plot.fleetd', `the refusal names no stop under the default label:\n${r.out}`);

  // THE ADVICE, FOLLOWED. A string test cannot show that the printed stop
  // unloads the job; this run does.
  const stop = run(ctl, ['--stop', '--wait', '1'], root, guardBin, { ...runEnv, PLOT_FLEET_LABEL: printed });
  const calls = launchctlCalls(path.join(box, 'launchctl.calls'));
  assert.ok(calls.includes(`bootout gui/${process.getuid!()}/pm.plot.fleetd`),
    `the printed stop booted out nothing:\n${calls.join('\n')}\n${stop.out}`);

  // The guarded `launchctl bootstrap` exits 1 after the fill; only the refusal's absence is asserted.
  const again = run(ctl, ['--start'], root, guardBin, runEnv);
  assert.doesNotMatch(again.out, /'pm\.plot\.fleetd' is already loaded/, again.out);
  const target = path.join(home, 'Library', 'LaunchAgents', 'com.example.configured.plist');
  assert.ok(fs.existsSync(target), `no unit was filled at ${target}:\n${again.out}`);
});

test('label: a default-label supervisor serving another checkout does not block --start under a configured label', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { label } = startAndReadLabel('label-default-other', {}, {
    plotConfig: CONFIGURED_LABEL,
    defaultLoaded: { workdir: other },
    writtenLabel: 'com.example.configured',
  });
  assert.equal(label, 'com.example.configured', 'the configured label did not reach the unit');
});

test('label: a default-label supervisor cannot be determined and does not block --start under a configured label', () => {
  const { label } = startAndReadLabel('label-default-unknown', {}, {
    plotConfig: CONFIGURED_LABEL,
    defaultLoaded: { workdir: null },
    writtenLabel: 'com.example.configured',
  });
  assert.equal(label, 'com.example.configured', 'the configured label did not reach the unit');
});

test('label: with no configured Fleet label, a default-label supervisor elsewhere still refuses under ordinary refusal 4', () => {
  // With no `Fleet label` key, `$LABEL` is `pm.plot.fleetd`, so the
  // default-label check never runs (its `[ "$LABEL" != pm.plot.fleetd ]`
  // guard) — the refusal below comes from refusal 4 asking about `$LABEL`.
  const { r } = startAndReadLabel('label-default-no-key', {}, {
    defaultLoaded: { workdir: (root: string) => root },
    expectRefusal: true,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /'pm\.plot\.fleetd' is already loaded, serving THIS repository/, r.out);
});

// ── A consumer repository: Plot installed somewhere else (#969) ───────────────
//
// EVERY SANDBOX ABOVE HOLDS PLOT INSIDE THE REPOSITORY, so `$repo_root` and the
// script's own directory coincide and a path built from either passes. In a
// repository that consumes Plot as a plugin they do not: the consumer has no
// `skills/` and no `.nvmrc`, and the bundle and the pin live in the plugin.
// These cases separate the two roots, which is the only shape in which the
// defect reproduces.

/**
 * A consumer checkout and a separate Plot installation, the plugin shape.
 *
 * The consumer is a git repository with NO `skills/` directory and NO
 * `.nvmrc`. Plot is a plain directory elsewhere — the plugin cache is not a
 * git checkout — holding the scripts, the units, the bundle and Plot's pin.
 *
 * @param opts.nvmrc - Plot's pinned major ('' writes no file); defaults to the running node's
 * @param opts.registryd - whether the plugin carries the supervisor bundle
 */
function consumerSandbox(label: string, { nvmrc = process.versions.node.split('.')[0], registryd = true } = {}) {
  const { box, fleetLabel, guardBin } = sandbox(label, { nvmrc: '', registryd: false });
  const plugin = path.join(box, 'plugin-cache', 'plot', '9.9.9');
  const dst = path.join(plugin, 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of ['plot-fleetctl.sh', 'plot-worker-state.sh', 'plot-config.sh', 'plot-monitor-subject.sh', 'plot-desk-root.sh', 'plot-desk-dirt.sh', 'board/plot-desk-root.mjs', 'board/plot-old-label.mjs', 'board/plot-fleetctl-start.mjs', 'board/plot-restart-stopped-command.mjs', 'board/plot-fleet-controls.mjs']) {
    const src = path.join(scripts, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dst, f));
  }
  fs.chmodSync(path.join(dst, 'plot-fleetctl.sh'), 0o755);
  fs.cpSync(units, path.join(plugin, 'skills', 'plot', 'units'), { recursive: true });
  const bundle = path.join(dst, 'board', 'plot-fleetd.mjs');
  if (registryd) {
    fs.writeFileSync(bundle, 'console.log("fleetd ran:", process.argv.slice(2).join(" "));\n');
  }
  fs.writeFileSync(path.join(dst, 'board', 'plot-write-probe.mjs'), 'process.exit(0);\n');
  if (nvmrc) fs.writeFileSync(path.join(plugin, '.nvmrc'), `${nvmrc}\n`);

  const consumer = path.join(box, 'consumer');
  fs.mkdirSync(consumer);
  git(consumer, 'init', '-q', '-b', 'main');
  git(consumer, 'config', 'user.email', 'test@example.invalid');
  git(consumer, 'config', 'user.name', 'Plot Test');
  git(consumer, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(consumer, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  git(consumer, 'add', '-A');
  git(consumer, 'commit', '-qm', 'init');
  assert.equal(fs.existsSync(path.join(consumer, 'skills')), false);
  assert.equal(fs.existsSync(path.join(consumer, '.nvmrc')), false);

  return { box, consumer, plugin, bundle, fleetLabel, guardBin, ctl: path.join(dst, 'plot-fleetctl.sh') };
}

test('consumer: --once runs the bundle that ships beside the script', () => {
  const { consumer, ctl, fleetLabel, guardBin } = consumerSandbox('consumer-once');
  const r = run(ctl, ['--once'], consumer, guardBin, { PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /fleetd ran: --once/);
  assert.doesNotMatch(r.out, /no supervisor artifact/);
});

test('consumer: the filled unit names the plugin bundle, never the consumer checkout', () => {
  // THE PERMANENT HALF. `--once` is re-resolved on every run; the unit is
  // written once and read by the init system for as long as it stays loaded.
  const { box, consumer, bundle, ctl, fleetLabel, guardBin } = consumerSandbox('consumer-fill');
  const home = fakeHome(box);
  // The stubbed launchctl/systemctl refuse the LOAD, so the run exits after
  // the fill and before anything reaches the init system or starts an agent.
  run(ctl, ['--start'], consumer, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });

  // THE SCRIPT'S OWN ANSWER, never a second copy of the naming rule: a test
  // that hardcoded the systemd name kept passing after the name stopped
  // following the label (#1053).
  const target = process.platform === 'darwin'
    ? path.join(home, 'Library', 'LaunchAgents', `${fleetLabel}.plist`)
    : path.join(home, '.config', 'systemd', 'user', `${unitNameFor(ctl, fleetLabel, consumer)}.service`);
  assert.ok(fs.existsSync(target), `no unit was filled at ${target}`);
  const unit = fs.readFileSync(target, 'utf8');
  assert.ok(unit.includes(bundle), `the unit does not name the plugin bundle ${bundle}:\n${unit}`);
  assert.equal(unit.includes(path.join(consumer, 'skills')), false,
    `the unit names a path inside the consumer checkout:\n${unit}`);
  assert.equal(unit.match(/__[A-Z_]+__/g), null, 'a placeholder survived the fill');
});

test("consumer: the node refusal fires on Plot's pin where the consumer has none", () => {
  // THE REGRESSION THE PANEL FOUND. The consumer has no `.nvmrc`, so a pin
  // read from `$repo_root` was empty and a wrong node went into the unit.
  const { box, consumer, ctl, fleetLabel, guardBin } = consumerSandbox('consumer-node', { nvmrc: '24' });
  const stubBin = path.join(box, 'node-bin');
  fs.mkdirSync(stubBin);
  fs.writeFileSync(path.join(stubBin, 'node'), '#!/bin/sh\necho v26.7.0\n');
  fs.chmodSync(path.join(stubBin, 'node'), 0o755);
  const home = fakeHome(box);

  const r = run(ctl, ['--start'], consumer, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, stubBin, guardBin, process.env.PATH),
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /node on PATH is 26, Plot pins 24/);
  assert.match(r.out, /nvm install 24 && nvm use 24/);
  assert.equal(fs.readdirSync(path.join(home, 'Library', 'LaunchAgents')).length, 0,
    'the refusal wrote a unit');
});

test('consumer: a missing bundle still refuses, and names the build only for a development checkout', () => {
  const { consumer, ctl, fleetLabel, guardBin, box } = consumerSandbox('consumer-nobundle', { registryd: false });
  const home = fakeHome(box);
  for (const args of [['--once'], ['--start']]) {
    const r = run(ctl, args, consumer, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /no supervisor artifact at .*plugin-cache/);
    assert.match(r.out, /broken or partial installation of Plot/);
    assert.match(r.out, /Reinstall or update the Plot plugin/);
    for (const line of r.out.split('\n').filter((l: string|string[]) => l.includes('build:board'))) {
      assert.match(line, /In a development checkout/, `build:board offered to a consumer: ${line}`);
    }
  }
});

// ── Which checkout the loaded supervisor serves ───────────────────────────────
//
// REFUSAL 4 said `'<label>' is already loaded` and nothing more, so an operator
// ran `launchctl print` by hand to learn whose supervisor held the label. The
// reading is the loaded job's `working directory`, compared with this checkout.
//
// THE STUB PRINTS WHAT `launchctl print` PRINTS: `working directory = <path>`
// under a tab, lowercase with a space. The plist's `WorkingDirectory` key never
// appears in that output, so a stub fed the plist shape would pass against the
// template and find nothing on a live machine.
//
// THE STUB REPLACES THE SANDBOX'S OWN GUARD. Every call lands in the sandbox's
// `guardBin`; `print` answers the case, and every other subcommand is recorded
// so a test can assert that nothing was booted out or bootstrapped.

/**
 * Arm the sandbox's guard bin as a Darwin machine holding the label.
 *
 * @param workdir - the job's working directory; null prints no such line
 * @returns the file every non-`print` launchctl call is appended to
 */
function holdLabel(box: string, guardBin: string, workdir: string|null) {
  const calls = path.join(box, 'launchctl.calls');
  const write = (name: string, body: string) => {
    const p = path.join(guardBin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  const printed = [
    `gui/501/x = {`,
    `\tactive count = 1`,
    ...(workdir === null ? [] : [`\tworking directory = ${workdir}`]),
    `\tpid = 4242`,
    `}`,
  ].map((l) => `printf '%s\\n' '${l}'`).join('\n');
  write('launchctl', `if [ "$1" = print ]; then\n${printed}\nexit 0\nfi\necho "$*" >> '${calls}'\nexit 0`);
  return calls;
}

const launchctlCalls = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : []);

/** Run `--start` against a held label and return the run plus what it touched. */
function startAgainst(label: string, workdir: WorkdirFor) {
  const s = sandbox(label);
  const calls = holdLabel(s.box, s.guardBin, typeof workdir === 'function' ? workdir(s) : workdir);
  const home = fakeHome(s.box);
  const r = run(s.ctl, ['--start'], s.root, s.guardBin, { HOME: home, PLOT_FLEET_LABEL: s.fleetLabel });
  return { ...s, r, calls: launchctlCalls(calls), units: fs.readdirSync(path.join(home, 'Library', 'LaunchAgents')) };
}

test('refusal 4: a label held by another checkout names that checkout', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { r, calls, units, root } = startAgainst('held-other', other);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, new RegExp(`serving ANOTHER checkout \\(${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`),
    'the refusal names the other checkout by path');
  assert.match(r.out, new RegExp(`This repository is ${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.deepEqual(calls, [], 'nothing was booted out or bootstrapped');
  assert.deepEqual(units, [], 'no unit was written');
});

test('refusal 4: a label held by THIS checkout says so, and still refuses', () => {
  const { r, calls, units } = startAgainst('held-this', (s: Sandbox) => s.root);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /serving THIS repository/);
  assert.deepEqual(calls, []);
  assert.deepEqual(units, []);
});

test('refusal 4: this checkout through a symlink is still this checkout', () => {
  const { r } = startAgainst('held-link', (s: Sandbox) => {
    const link = path.join(s.box, 'linked-repo');
    fs.symlinkSync(s.root, link);
    return link;
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /serving THIS repository/, 'physical paths are compared');
});

test('refusal 4: no working directory answers cannot determine, and still refuses', () => {
  // THE DANGEROUS MISREADING. An implementation that reads empty as *this
  // repository* passes the two cases above and invites an overwrite of a
  // supervisor that is not this checkout's.
  const { r, calls, units } = startAgainst('held-unknown', null);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /cannot be determined/);
  assert.doesNotMatch(r.out, /THIS repository/, 'an unreadable job is never read as this checkout');
  assert.deepEqual(calls, []);
  assert.deepEqual(units, []);
});

test('--status names the checkout the running supervisor serves', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-serves');
  const calls = holdLabel(box, guardBin, other);
  const r = run(ctl, ['--status'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor: running \(pid 4242\)/);
  assert.match(r.out, new RegExp(`serves:  ANOTHER checkout \\(${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`));
  assert.match(r.out, /^summary: /m, 'the summary line the board reads is still there');
  assert.deepEqual(launchctlCalls(calls), []);
});

test('--status says cannot determine where the job names no working directory', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('status-serves-unknown');
  holdLabel(box, guardBin, null);
  const r = run(ctl, ['--status'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /serves:  cannot determine/);
});

test('supervisor_workdir returns 0 when launchctl answers 113', () => {
  // A reader ending in a launchctl pipeline must not leak the init system's code.
  const { root, ctl } = sandbox('workdir-rc');
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'
platform() { echo launchd; }
launchctl() { return 113; }
out=$(supervisor_workdir); rc=$?; printf '%s|%s|%s' "$rc" "$out" "$(supervisor_checkout)"`;
  const out = execFileSync('bash', ['-c', probe], { encoding: 'utf8', cwd: root });
  assert.equal(out, '0||unknown');
});

// ── --start migrates an old-label unit serving this checkout (the rename) ─────
//
// THE LABEL CHANGED DEFAULT from `com.plot-pm.registryd` to `pm.plot.fleetd`
// (`plot-fleetctl.sh:90`), and `--start` under the bare NEW default migrates an
// old-label unit that belongs to THIS checkout rather than leaving it orphaned
// — `plot-fleetctl.sh:1013-1040`. Nothing here used `PLOT_FLEET_LABEL` to name
// the sandbox's own per-test label, because the migration branch only runs
// `if [ "$LABEL" = pm.plot.fleetd ]` — the bare default, unset. Every case
// below runs with no override, so the suite's own mutual-exclusion concern
// (why `sandbox()` mints a label this machine does not hold) does not apply to
// `pm.plot.fleetd` itself: this machine's real fleet, if any, runs under
// its own developer-chosen label or the legacy default, never under a
// `.test-<label>-<pid>` suffix, so the bare new default is itself as safe to
// probe as a minted one — and the bare OLD default is exactly what this block
// exists to detect and migrate, never to stub around.
//
// THE STUB ANSWERS BY LABEL, which `holdLabel` above does not: the migration
// block probes the OLD label specifically (`gui/$(id -u)/com.plot-pm.registryd`)
// after switching `$LABEL`/`$UNIT_NAME`, so a stub that answers every `print`
// identically cannot distinguish "the new default is not loaded" (needed for
// the migration branch and refusal 4 to both read false) from "the old default
// is loaded, serving some workdir" (needed to drive the three cases below).

/** The older of the two old default labels, before `com.plot-pm.fleetd`. */
const OLD_DEFAULT = 'com.plot-pm.registryd';
/** The default until the rename to `pm.plot.fleetd`. */
const OLD_FLEETD = 'com.plot-pm.fleetd';

/**
 * Arm the sandbox's guard bin as a Darwin machine that answers `launchctl
 * print` differently depending on which label is asked about: the bare OLD
 * default (`com.plot-pm.registryd`) is loaded with the given working
 * directory; every other label — including the bare NEW default this suite
 * runs `--start` under — answers absent, launchd's real 113.
 *
 * @param oldWorkdir - the old-label job's working directory; null prints no
 *   such line (the "cannot determine" case)
 * @returns the file every non-`print` launchctl call is appended to
 */
function holdOldLabelOnly(box: string, guardBin: string, oldWorkdir: string|null, { unloads = false, old = OLD_DEFAULT } = {}) {
  const calls = path.join(box, 'launchctl.calls');
  const gone = path.join(box, 'old-label.gone');
  const write = (name: string, body: string) => {
    const p = path.join(guardBin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  const printed = [
    `gui/501/${old} = {`,
    `\tactive count = 1`,
    ...(oldWorkdir === null ? [] : [`\tworking directory = ${oldWorkdir}`]),
    `\tpid = 4242`,
    `}`,
  ].map((l) => `printf '%s\\n' '${l}'`).join('\n');
  write('launchctl', [
    'if [ "$1" = print ]; then',
    '  case "$2" in',
    `    */${old}) [ -f '${gone}' ] && exit 113; ${printed}; exit 0 ;;`,
    '    *) exit 113 ;;',
    '  esac',
    'fi',
    `echo "$*" >> '${calls}'`,
    ...(unloads ? [`case "$*" in "bootout "*/${old}) : > '${gone}'; exit 0 ;; esac`] : []),
    'exit 113',
  ].join('\n'));
  return calls;
}

/**
 * Run fleetctl with no label override, so the old-label branch's own guard
 * fires. The fake home holds the old label's plist, so a removal is visible.
 *
 * @param args - the verb and its flags; `--wait 1` bounds an unload that never lands
 * @param opts.unloads - whether a bootout of the old label takes effect
 * @param opts.rule - `missing` moves the old-label rule's bundle away; `silent`
 *   replaces it with one that exits 3 and prints nothing
 */
function underNewDefault(label: string, oldWorkdir: WorkdirFor, args = ['--start'], { unloads = false, rule, old = OLD_DEFAULT }: { unloads?: boolean; rule?: 'missing' | 'silent'; old?: string } = {}) {
  const s = sandbox(label);
  const bundle = path.join(path.dirname(s.ctl), 'board', 'plot-old-label.mjs');
  if (rule === 'missing') fs.renameSync(bundle, path.join(s.box, 'moved-plot-old-label.mjs'));
  if (rule === 'silent') fs.writeFileSync(bundle, 'process.exit(3);\n');
  const calls = holdOldLabelOnly(s.box, s.guardBin, typeof oldWorkdir === 'function' ? oldWorkdir(s) : oldWorkdir, { unloads, old });
  const home = fakeHome(s.box, { unit: true, label: old });
  const r = run(s.ctl, args, s.root, s.guardBin, { HOME: home });
  const oldPlist = path.join(home, 'Library', 'LaunchAgents', `${old}.plist`);
  return { ...s, r, calls: launchctlCalls(calls), oldPlist, bundle };
}
// The stub unloads on the first `bootout`, so `--wait` is never spent when
// `unloads` is set: a runner-load-proof bound costs nothing there. Only a stub
// that never unloads needs the short bound, to keep the refusal case fast.
const UNLOAD_WAIT = (opts: { unloads?: boolean } | undefined) => (opts?.unloads ? '60' : '1');
const startUnderNewDefault = (label: string, oldWorkdir: WorkdirFor, opts?: { unloads?: boolean; rule?: 'missing' | 'silent'; old?: string }) =>
  underNewDefault(label, oldWorkdir, ['--start', '--wait', UNLOAD_WAIT(opts)], opts);
const OLD_BOOTOUT = `bootout gui/${process.getuid!()}/${OLD_DEFAULT}`;

test('migration: an old-label unit serving this checkout is booted out and removed', () => {
  const armed = (s: Sandbox) => { armedStopMarker(s.root); return s.root; };
  const { r, calls, oldPlist, root } = startUnderNewDefault('migrate-this', armed, { unloads: true });
  assert.equal(fs.existsSync(stopMarkerOf(root)), false, 'a stop marker outlived the migrating --start');
  assert.match(r.out, /unloading the old label 'com.plot-pm.registryd' — it serves this repository/, r.out);
  assert.match(r.out, /^  unloaded and removed$/m, r.out);
  assert.ok(calls.includes(OLD_BOOTOUT), `no bootout of the old label was recorded:\n${calls.join('\n')}`);
  assert.equal(fs.existsSync(oldPlist), false, "the old label's plist survived the migration");
  // THE RUN CONTINUES UNDER THE NEW LABEL and exits 1 later, at the
  // `launchctl bootstrap` the sandbox's guard refuses (exit 113).
  assert.match(r.out, /filled .*pm\.plot\.fleetd\.plist/, r.out);
});

test('migration: an old-label unit that does not unload refuses, keeps its plist and installs nothing', () => {
  // `bootout` exits 113 and the label stays loaded past the `--wait` bound.
  // Installing beside it would run two supervisors over one estate.
  const { r, calls, oldPlist } = startUnderNewDefault('migrate-stuck', (s: Sandbox) => s.root);
  assert.equal(r.status, 1, r.out);
  assert.ok(calls.includes(OLD_BOOTOUT), calls.join('\n'));
  assert.match(r.out, /did NOT unload within 1s/, r.out);
  assert.doesNotMatch(r.out, /unloaded and removed/, r.out);
  assert.ok(fs.existsSync(oldPlist), 'the old plist was removed although its job is still loaded');
  assert.doesNotMatch(r.out, /filled .*pm\.plot\.fleetd\.plist/, r.out);
});

test('migration: --dry-run names the migration and boots out nothing', () => {
  const dry = underNewDefault('migrate-dry', (s: Sandbox) => s.root, ['--start', '--dry-run'], { unloads: true });
  assert.equal(dry.r.status, 0, dry.r.out);
  assert.match(dry.r.out, /would migrate the old label 'com.plot-pm.registryd'/, dry.r.out);
  assert.deepEqual(dry.calls, [], 'a dry run called launchctl beyond print');
  assert.ok(fs.existsSync(dry.oldPlist), 'a dry run removed the old plist');
});

test('migration: an old-label unit naming no working directory refuses rather than installing beside it', () => {
  const { r, calls, oldPlist } = startUnderNewDefault('migrate-unknown', null, { unloads: true });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /com\.plot-pm\.registryd.*cannot be determined/, r.out);
  assert.match(r.out, /launchctl print gui\/\$\(id -u\)\/com\.plot-pm\.registryd/, r.out);
  assert.deepEqual(calls, [], 'nothing was booted out or bootstrapped');
  assert.ok(fs.existsSync(oldPlist));
});

test('old label: --status names a supervisor still running under it', () => {
  const { r, calls } = underNewDefault('old-status', (s: Sandbox) => s.root, ['--status']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor: running \(pid 4242\) — com\.plot-pm\.registryd/, r.out);
  assert.match(r.out, /^  under the old label; \/plot-fleet --start migrates it$/m, r.out);
  assert.doesNotMatch(r.out, /not installed/, r.out);
  assert.deepEqual(calls, []);
});

test('old label: --status leaves an old-label supervisor of another checkout out', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { r } = underNewDefault('old-status-other', other, ['--status']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not installed \(pm\.plot\.fleetd\)/, r.out);
});

test('old label: --stop unloads it, confirmed, and removes its plist', () => {
  const armed = (s: Sandbox) => { armedStopMarker(s.root); return s.root; };
  const { r, calls, oldPlist, root } = underNewDefault('old-stop', armed, ['--stop', '--wait', '60'], { unloads: true });
  assert.equal(fs.existsSync(stopMarkerOf(root)), true, "the old label's retirement removed the stop marker");
  assert.equal(r.status, 0, r.out);
  assert.ok(calls.includes(OLD_BOOTOUT), calls.join('\n'));
  assert.match(r.out, /unloading the old label 'com\.plot-pm\.registryd'/, r.out);
  assert.match(r.out, /^  unloaded and removed$/m, r.out);
  assert.ok(!fs.existsSync(oldPlist), r.out);
});

test('old label: --stop exits 1 and keeps the plist when the unload is never confirmed', () => {
  const { r, calls, oldPlist } = underNewDefault('old-stop-stuck', (s: Sandbox) => s.root, ['--stop', '--wait', '1']);
  assert.equal(r.status, 1, r.out);
  assert.ok(calls.includes(OLD_BOOTOUT), calls.join('\n'));
  assert.match(r.out, /'com\.plot-pm\.registryd' did NOT unload within 1s/, r.out);
  assert.ok(fs.existsSync(oldPlist));
});

test('old label: --stop never touches an old-label supervisor of another checkout', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { r, calls, oldPlist } = underNewDefault('old-stop-other', other, ['--stop', '--wait', '60'], { unloads: true });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(calls, []);
  assert.ok(fs.existsSync(oldPlist));
});

// ── The default before the rename to `pm.plot.*` is migrated like registryd ───
//
// `com.plot-pm.fleetd` was the default until it became `pm.plot.fleetd`. A unit
// loaded under it that serves this checkout is the same fleet under its old
// name, so `--start` under the new default retires it rather than installing a
// second supervisor beside it. Each case below is the registryd case above,
// asked of the other old label.

const fleetdOld = { old: OLD_FLEETD };
const FLEETD_BOOTOUT = `bootout gui/${process.getuid!()}/${OLD_FLEETD}`;

test('migration: a com.plot-pm.fleetd unit serving this checkout is booted out and removed', () => {
  const armed = (s: Sandbox) => { armedStopMarker(s.root); return s.root; };
  const { r, calls, oldPlist, root } = underNewDefault('migrate-fleetd', armed, ['--start', '--wait', '60'], { unloads: true, ...fleetdOld });
  assert.equal(fs.existsSync(stopMarkerOf(root)), false, 'a stop marker outlived the migrating --start');
  assert.match(r.out, /unloading the old label 'com\.plot-pm\.fleetd' — it serves this repository/, r.out);
  assert.match(r.out, /^  unloaded and removed$/m, r.out);
  assert.ok(calls.includes(FLEETD_BOOTOUT), `no bootout of the old label was recorded:\n${calls.join('\n')}`);
  assert.equal(fs.existsSync(oldPlist), false, "the old label's plist survived the migration");
  assert.match(r.out, /filled .*pm\.plot\.fleetd\.plist/, r.out);
});

test('migration: a com.plot-pm.fleetd unit that does not unload refuses and installs nothing', () => {
  const { r, calls, oldPlist } = underNewDefault('migrate-fleetd-stuck', (s: Sandbox) => s.root, ['--start', '--wait', '1'], fleetdOld);
  assert.equal(r.status, 1, r.out);
  assert.ok(calls.includes(FLEETD_BOOTOUT), calls.join('\n'));
  assert.match(r.out, /did NOT unload within 1s/, r.out);
  assert.ok(fs.existsSync(oldPlist), 'the old plist was removed although its job is still loaded');
  assert.doesNotMatch(r.out, /filled .*pm\.plot\.fleetd\.plist/, r.out);
});

test('migration: --dry-run names the com.plot-pm.fleetd migration and boots out nothing', () => {
  const dry = underNewDefault('migrate-fleetd-dry', (s: Sandbox) => s.root, ['--start', '--dry-run'], { unloads: true, ...fleetdOld });
  assert.equal(dry.r.status, 0, dry.r.out);
  assert.match(dry.r.out, /would migrate the old label 'com\.plot-pm\.fleetd'/, dry.r.out);
  assert.deepEqual(dry.calls, []);
  assert.ok(fs.existsSync(dry.oldPlist), 'a dry run removed the old plist');
});

test('migration: a com.plot-pm.fleetd unit serving another checkout is never touched', () => {
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { r, calls, oldPlist } = underNewDefault('migrate-fleetd-other', other, ['--start', '--wait', '1'], { unloads: true, ...fleetdOld });
  assert.doesNotMatch(r.out, /unloading the old label/, r.out);
  assert.ok(!calls.includes(FLEETD_BOOTOUT), calls.join('\n'));
  assert.ok(fs.existsSync(oldPlist));
});

test('migration: a com.plot-pm.fleetd unit naming no working directory refuses rather than installing beside it', () => {
  const { r, calls, oldPlist } = underNewDefault('migrate-fleetd-unknown', null, ['--start', '--wait', '1'], { unloads: true, ...fleetdOld });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /com\.plot-pm\.fleetd.*cannot be determined/, r.out);
  assert.deepEqual(calls, []);
  assert.ok(fs.existsSync(oldPlist));
});

test('old label: --status names a supervisor still running under com.plot-pm.fleetd', () => {
  const { r, calls } = underNewDefault('old-fleetd-status', (s: Sandbox) => s.root, ['--status'], fleetdOld);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor: running \(pid 4242\) — com\.plot-pm\.fleetd/, r.out);
  assert.match(r.out, /^  under the old label; \/plot-fleet --start migrates it$/m, r.out);
  assert.deepEqual(calls, []);
});

test('old label: --stop unloads a com.plot-pm.fleetd unit, confirmed, and removes its plist', () => {
  const { r, calls, oldPlist } = underNewDefault('old-fleetd-stop', (s: Sandbox) => s.root, ['--stop', '--wait', '60'], { unloads: true, ...fleetdOld });
  assert.equal(r.status, 0, r.out);
  assert.ok(calls.includes(FLEETD_BOOTOUT), calls.join('\n'));
  assert.ok(!fs.existsSync(oldPlist), r.out);
});

test('label: a PLOT_FLEET_LABEL of com.plot-pm.fleetd is kept exactly', () => {
  const { label, unit } = startAndReadLabel('label-keeps-old-prefix', { PLOT_FLEET_LABEL: OLD_FLEETD });
  assert.equal(label, OLD_FLEETD, `the override was renamed:\n${unit}`);
});

test('label: a PLOT_FLEET_LABEL of com.plot-pm.fleetd still refuses beside a pm.plot.fleetd supervisor serving this checkout', () => {
  const refused = startAndReadLabel('label-old-prefix-beside-default', { PLOT_FLEET_LABEL: OLD_FLEETD }, {
    defaultLoaded: { workdir: (root: string) => root },
    unloadOnBootout: true,
    expectRefusal: true,
  });
  if (refused.runEnv === undefined) throw new Error('startAndReadLabel: expectRefusal returns the sandbox');
  const { r, box } = refused;
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /'pm\.plot\.fleetd' is already loaded, serving THIS repository/, r.out);
  const calls = launchctlCalls(path.join(box, 'launchctl.calls'));
  assert.deepEqual(calls, [], 'the refusal booted out or bootstrapped something');
});

test('label: a configured label still refuses beside a com.plot-pm.fleetd supervisor serving this checkout', () => {
  const refused = startAndReadLabel('label-configured-beside-old-default', {}, {
    plotConfig: CONFIGURED_LABEL,
    defaultLoaded: { workdir: (root: string) => root, label: OLD_FLEETD },
    unloadOnBootout: true,
    expectRefusal: true,
  });
  if (refused.runEnv === undefined) throw new Error('startAndReadLabel: expectRefusal returns the sandbox');
  const { r, box } = refused;
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /'com\.plot-pm\.fleetd' is already loaded, serving THIS repository/, r.out);
  assert.deepEqual(launchctlCalls(path.join(box, 'launchctl.calls')), [], 'the refusal booted out or bootstrapped something');
});

test('label: a configured Fleet label under com.plot-pm. is kept exactly', () => {
  const { label, unit } = startAndReadLabel('label-config-old-prefix', {}, {
    plotConfig: `# t\n\n## Plot Config\n\n- **Fleet label:** ${OLD_FLEETD}.configured\n`,
    writtenLabel: `${OLD_FLEETD}.configured`,
  });
  assert.equal(label, `${OLD_FLEETD}.configured`, `the configured label was renamed:\n${unit}`);
});

test('unit name: the new default maps to plot-fleetd and a label under it to plot-fleetd-<name>', () => {
  const { ctl } = sandbox('unitname-new-default');
  assert.equal(unitNameFor(ctl, 'pm.plot.fleetd'), 'plot-fleetd');
  assert.equal(unitNameFor(ctl, 'pm.plot.fleetd.ewz-kus-portal'), 'plot-fleetd-ewz-kus-portal');
  assert.equal(unitNameFor(ctl, 'com.plot-pm.fleetd'), 'plot-fleetd');
});

// A RULE THAT CANNOT BE ASKED NAMES ITS BUNDLE, never the unreadable checkout:
// the old-label unit below names this checkout as its working directory, so a
// refusal saying *cannot be determined* would name a condition that holds.
test('old label: a missing rule bundle refuses --start as a broken installation and names the bundle', () => {
  const { r, calls, oldPlist, bundle } = startUnderNewDefault('old-rule-missing', (s: Sandbox) => s.root, { unloads: true, rule: 'missing' });
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(`plot-fleetctl: no old-label rule at ${bundle}\n`), r.out);
  assert.match(r.out, /broken or partial installation of Plot/, r.out);
  assert.match(r.out, /run 'pnpm build:board'/, r.out);
  assert.doesNotMatch(r.out, /cannot be determined/, r.out);
  assert.deepEqual(calls, [], 'nothing was booted out or bootstrapped');
  assert.ok(fs.existsSync(oldPlist));
});

test('old label: a rule bundle that gives no answer refuses --stop and names the bundle and node', () => {
  const { r, calls, oldPlist, bundle } = underNewDefault('old-rule-silent', (s: Sandbox) => s.root, ['--stop', '--wait', '60'], { unloads: true, rule: 'silent' });
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(`plot-fleetctl: the old-label rule at ${bundle} gave no answer\n  node on PATH: `), r.out);
  assert.match(r.out, /broken or partial installation of Plot/, r.out);
  assert.doesNotMatch(r.out, /cannot be determined/, r.out);
  assert.deepEqual(calls, []);
  assert.ok(fs.existsSync(oldPlist));
});

test('old label: --status with a missing rule bundle names the bundle and does not read the old label as this fleet', () => {
  const { r, bundle } = underNewDefault('old-rule-status', (s: Sandbox) => s.root, ['--status'], { rule: 'missing' });
  assert.ok(r.out.includes(`plot-fleetctl: no old-label rule at ${bundle}\n`), r.out);
  assert.doesNotMatch(r.out, /under the old label/, r.out);
});

test('migration: an old-label unit serving another checkout is never touched', () => {
  // `calls` ALSO CARRIES THE NEW LABEL'S OWN `bootstrap`, which is this run
  // continuing normally after the migration guard declines to fire — an
  // unrelated call this test must not mistake for evidence against it. What
  // must never appear is a call NAMING THE OLD LABEL.
  const other = fs.realpathSync(scratch('plot-fleetctl-other-'));
  const { r, calls, oldPlist } = startUnderNewDefault('migrate-another', other);
  assert.doesNotMatch(r.out, /unloading the old label/, r.out);
  assert.ok(!calls.some((c) => c.includes('com.plot-pm.registryd') || c.includes('plot-registryd')),
    `the old label was touched: ${calls.join('\n')}`);
  assert.ok(fs.existsSync(oldPlist), "another checkout's old plist was removed");
});

test('migration: no old-label unit loaded is silently skipped', () => {
  // THE DEFAULT GUARD ALREADY ANSWERS THIS. `sandbox()`'s `guardBin` gives every
  // label — old or new — a bare `exit 113`, launchd's real answer for a label
  // nothing holds, so no stub beyond the sandbox's own is needed here.
  const { root, box, ctl, guardBin } = sandbox('migrate-none');
  const home = fakeHome(box);
  const r = run(ctl, ['--start'], root, guardBin, { HOME: home });
  assert.doesNotMatch(r.out, /unloading the old label/, r.out);
});

test('migration: a custom label never enters the migration branch', () => {
  // THE GUARD IS `$LABEL = pm.plot.fleetd` EXACTLY. An operator's own
  // label — this sandbox's minted `fleetLabel`, itself under the old prefix —
  // must never probe or touch `com.plot-pm.registryd`, even when that old
  // default happens to be loaded and serving this very checkout: the migration
  // is for the rename, not for every `--start` under every label.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('migrate-custom');
  const calls = holdOldLabelOnly(box, guardBin, root);
  const home = fakeHome(box);
  const r = run(ctl, ['--start'], root, guardBin, { HOME: home, PLOT_FLEET_LABEL: fleetLabel });
  assert.doesNotMatch(r.out, /unloading the old label/, r.out);
  // The run still bootstraps the CUSTOM label itself normally — this asserts
  // only that the bare OLD DEFAULT, distinct from this sandbox's own minted
  // label, is never named in a recorded call.
  assert.ok(!launchctlCalls(calls).some((c) => c === `bootout gui/${process.getuid!()}/com.plot-pm.registryd`),
    `the bare old default was booted out under a custom label: ${launchctlCalls(calls).join('\n')}`);
});

// ── The systemd unit name follows the label (#1053) ───────────────────────────
//
// launchd keys a job by the label inside the plist; systemd keys a unit by its
// FILENAME. With the name hardcoded, two checkouts wrote one file, and refusal
// 4 asked `is-active` about the default unit while naming the operator's label.
// These cases run the systemd arm on any host through a `uname` and a
// `systemctl` on `PATH`, and the `systemctl` stub RECORDS its argv: `disable`
// output is discarded by the script, so a wrong name still exits cleanly and
// only the recorded call can show which unit was asked about.

// THE CWD IS A PARAMETER, because sourcing the script resolves a repo root and
// refuses outside one. `path.dirname(ctl)` is a git repository for a `sandbox`
// ctl and NOT for a `consumerSandbox` one, whose ctl lives in a plugin cache —
// so the default masked the failure everywhere but the one call site that
// needed it, and only on a runner whose temp dir is outside any checkout.
const unitNameFor = (ctl: string, label: string|undefined, cwd = path.dirname(ctl)) => {
  const probe = `PLOT_FLEETCTL_SOURCED=1 . '${ctl}'; printf '%s' "$UNIT_NAME"`;
  const env = { ...process.env, PLOT_FLEET_LABEL: label };
  if (label === undefined) delete env.PLOT_FLEET_LABEL;
  return execFileSync('bash', ['-c', probe], { encoding: 'utf8', cwd, env });
};

// A systemd whose active units are files in a directory, so `disable --now`
// can make one inactive and the `--stop` poll sees it go. `daemon-reload`
// succeeds and `enable` fails, so a `--start` records the enable call and exits
// before it starts any agent.
//
// `opts.workdir`, LIKE `stubUnload`'s, answers `-p WorkingDirectory` so
// `supervisor_checkout` reads `this <workdir>` for an active unit rather than
// `unknown` — omitted where a test is about the `unknown` reading itself.
const stubSystemd = (box: string, { active = [], workdir }: { active?: string[]; workdir?: string } = {}) => {
  const bin = path.join(box, 'systemd-bin');
  const state = path.join(box, 'systemd-active');
  const log = path.join(box, 'systemctl.log');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  for (const name of active) fs.writeFileSync(path.join(state, name), '');
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Linux || exec /usr/bin/uname "$@"');
  write('systemctl', [
    `printf '%s\\n' "$*" >> '${log}'`,
    '[ "$1" = --user ] && shift',
    'case "$1" in',
    `  is-active) [ -f '${state}'/"$3" ] && exit 0; exit 3 ;;`,
    `  show) [ -f '${state}'/"$2" ] && { [ "$4" = MainPID ] && echo 4242; ${workdir ? `[ "$4" = WorkingDirectory ] && echo '${workdir}';` : ''} }; exit 0 ;;`,
    `  disable) rm -f '${state}'/"$3"; exit 0 ;;`,
    '  daemon-reload) exit 0 ;;',
    '  *) exit 1 ;;',
    'esac',
  ].join('\n'));
  return { bin, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
};

test('unit name: the default label is now plot-fleetd', () => {
  const { ctl } = sandbox('unitname-default');
  assert.equal(unitNameFor(ctl, undefined), 'plot-fleetd');
});

test('unit name: the old default label keeps plot-registryd, for every existing install with it', () => {
  const { ctl } = sandbox('unitname-default-old');
  assert.equal(unitNameFor(ctl, 'com.plot-pm.registryd'), 'plot-registryd');
});

test('unit name: another label strips the default prefix and keeps the rest distinct', () => {
  const { ctl } = sandbox('unitname-derived');
  // THE SHAPE `units/README.md` DOCUMENTS for a second repository, under the
  // new default prefix.
  assert.equal(unitNameFor(ctl, 'com.plot-pm.fleetd.ewz-kus-portal'), 'plot-fleetd-ewz-kus-portal');
  // The old prefix keeps its own mapping forever, for every existing install.
  assert.equal(unitNameFor(ctl, 'com.plot-pm.registryd.ewz-kus-portal'), 'plot-registryd-ewz-kus-portal');
  // Two labels sharing a last segment stay two units.
  assert.notEqual(unitNameFor(ctl, 'com.a.portal'), unitNameFor(ctl, 'com.b.portal'));
  assert.equal(unitNameFor(ctl, 'com.a.portal'), 'plot-fleetd-com.a.portal');
});

test('unit name: a label under neither known prefix is filed under plot-fleetd, not the retired name', () => {
  const { ctl } = sandbox('unitname-neither');
  assert.equal(unitNameFor(ctl, 'com.quatico.ewz.fleetd'), 'plot-fleetd-com.quatico.ewz.fleetd');
});

test('unit name: bytes systemd refuses in a unit name are replaced', () => {
  const { ctl } = sandbox('unitname-sanitise');
  const name = unitNameFor(ctl, 'com.plot-pm.registryd.my label/x$y');
  assert.equal(name, 'plot-registryd-my-label-x-y');
  assert.match(name, /^[A-Za-z0-9:_.-]+$/);
});

test('systemd: --start under a label writes and enables the unit that label names', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('unitname-start');
  const home = fakeHome(box);
  const sd = stubSystemd(box);
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH),
  });
  const name = fleetLabel.replace(/^com\.plot-pm\.registryd\./, 'plot-registryd-');
  const units = path.join(home, '.config', 'systemd', 'user');
  assert.ok(fs.existsSync(path.join(units, `${name}.service`)), `no ${name}.service:\n${r.out}`);
  assert.equal(fs.existsSync(path.join(units, 'plot-fleetd.service')), false,
    'a labelled start wrote the default unit, which another checkout owns');
  assert.ok(sd.calls().includes(`--user enable --now ${name}`), sd.calls().join('\n'));
});

test('systemd: --start with no label now writes plot-fleetd.service', () => {
  const { root, box, ctl, guardBin } = sandbox('unitname-unset');
  const home = fakeHome(box);
  const sd = stubSystemd(box);
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH),
  });
  assert.ok(fs.existsSync(path.join(home, '.config', 'systemd', 'user', 'plot-fleetd.service')), r.out);
  assert.ok(sd.calls().includes('--user enable --now plot-fleetd'), sd.calls().join('\n'));
});

test('systemd: refusal 4 asks about the unit it names, so a second label is not refused', () => {
  // A's default unit is active; B starts under its own label. Asking the
  // hardcoded name refused B and told it to do what it just did.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('unitname-refusal');
  const home = fakeHome(box);
  const sd = stubSystemd(box, { active: ['plot-registryd'] });
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH),
  });
  assert.doesNotMatch(r.out, /is already loaded/, r.out);
  const name = fleetLabel.replace(/^com\.plot-pm\.registryd\./, 'plot-registryd-');
  assert.ok(sd.calls().includes(`--user is-active --quiet ${name}`), sd.calls().join('\n'));
  assert.equal(sd.calls().some((c) => / plot-registryd$/.test(c)), false,
    `a call named the default unit:\n${sd.calls().join('\n')}`);
});

test('systemd: refusal 4 still refuses when the label\'s own unit is active', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('unitname-taken');
  const home = fakeHome(box);
  const name = fleetLabel.replace(/^com\.plot-pm\.registryd\./, 'plot-registryd-');
  const sd = stubSystemd(box, { active: [name] });
  const r = run(ctl, ['--start'], root, guardBin, {
    HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH),
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /is already loaded/);
  assert.match(r.out, new RegExp(`systemctl --user show ${name.replace(/[.]/g, '\\.')}`));
});

test('systemd: the old and the new default are one unit, so a live plot-fleetd is not migrated away', () => {
  // BOTH DEFAULTS MAP TO `plot-fleetd.service`. Read as an old label serving this
  // checkout, the live unit would be unloaded and removed by the very `--start`
  // that is about to rewrite it.
  const { root, box, ctl, guardBin } = sandbox('systemd-one-unit');
  const home = fakeHome(box);
  const sd = stubSystemd(box, { active: ['plot-fleetd'], workdir: root });
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, {
    HOME: home, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH),
  });
  assert.doesNotMatch(r.out, /migrate the old label|unloading the old label/, r.out);
});

test('systemd: --status and --stop ask about the unit --start wrote', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('unitname-stop');
  const home = fakeHome(box);
  const name = fleetLabel.replace(/^com\.plot-pm\.registryd\./, 'plot-registryd-');
  const sd = stubSystemd(box, { active: [name, 'plot-registryd'], workdir: root });
  const env = { HOME: home, PLOT_FLEET_LABEL: fleetLabel, PATH: withHarness(box, sd.bin, guardBin, process.env.PATH) };

  run(ctl, ['--status'], root, guardBin, env);
  assert.ok(sd.calls().includes(`--user is-active --quiet ${name}`), sd.calls().join('\n'));

  const r = run(ctl, ['--stop', '--wait', '5'], root, guardBin, env);
  // THE RECORDED CALL, NOT THE EXIT CODE: `disable` output is discarded.
  assert.ok(sd.calls().includes(`--user disable --now ${name}`), `${sd.calls().join('\n')}\n${r.out}`);
  assert.equal(sd.calls().includes('--user disable --now plot-registryd'), false,
    'a labelled --stop disabled the default unit, which another checkout owns');
  assert.ok(fs.existsSync(path.join(box, 'systemd-active', 'plot-registryd')),
    'the other checkout\'s unit was stopped');
});

test('gate: no systemctl call or systemd unit path in plot-fleetctl.sh hardcodes plot-registryd outside the migration block', () => {
  // THE SHIPPED TEMPLATE'S FILENAME IS EXCLUDED by construction: that line
  // names `$UNIT_DIR`, carries no `systemctl` and no `systemd/user`, and is the
  // file the fill reads rather than a unit anybody routes to.
  //
  // THE MIGRATION BLOCK IS EXCLUDED TOO, and deliberately — it is the one
  // place that is SUPPOSED to hardcode the old unit name: it boots out an
  // old-labelled job serving this same checkout when `--start` runs under the
  // new default label, and `systemctl --user disable --now plot-registryd`
  // plus the matching `rm -f .../plot-registryd.service` are exactly that.
  const lines = fs.readFileSync(path.join(scripts, 'plot-fleetctl.sh'), 'utf8').split('\n');
  const offenders = lines
    .map((line, i): [number, string] => [i + 1, line])
    .filter(([, line]) => !/^\s*#/.test(line))
    .filter(([, line]) => /systemctl|systemd\/user/.test(line))
    .filter(([, line]) => /plot-registryd(?![-\w]*\.mjs)/.test(line.replace(/\$UNIT_NAME/g, '')))
    .filter(([, line]) => !/disable --now plot-registryd|systemd\/user\/plot-registryd\.service/.test(line));
  assert.deepEqual(offenders, [], `hardcoded unit name:\n${offenders.map(([n, l]) => `${n}: ${l}`).join('\n')}`);
  // The template line survives and stays hardcoded — at the new default name.
  assert.ok(lines.some((line) => line.includes('template="$UNIT_DIR/plot-fleetd.service"')));
});

// ── Every Plot process on this machine ────────────────────────────────────────
//
// `--status` answered about ONE label. Measured 2026-09-29: it printed one
// healthy supervisor while 17 scan processes from five installations loaded the
// machine, every one spawned by a board. The second block finds supervisors,
// boards and top-level scans by process, and prints only when one serves
// another checkout or a scan is orphaned.
//
// EVERY macOS CASE RUNS UNDER A DARWIN KERNEL STUB. CI is `ubuntu-latest`, and
// without the stub these cases take the `readlink` arm, print `cannot
// determine`, and pass for the wrong reason.

const SCAN = 'skills/plot/scripts/plot-fleet-scan.sh';
const BOARD = 'skills/plot/scripts/board/board-server.mjs';
// Both suffixes name a supervisor process, permanently: some other
// installation on this machine keeps running the old-named bundle forever,
// so the classifier recognizes `plot-registryd.mjs` and `plot-fleetd.mjs`
// side by side rather than as a migration shim for one or the other.
const REGD = 'skills/plot/scripts/board/plot-registryd.mjs';
const FLEETD = 'skills/plot/scripts/board/plot-fleetd.mjs';

/**
 * Writes one process-table fixture for the stubs `writeProcStubs` installs.
 *
 * @param dir - a fresh directory to hold the fixture
 * @param spec.ps - rows of `[pid, ppid, uid, args]`
 * @param spec.cwd - pid → the working directory `lsof` answers
 * @param spec.users - uid → the name `id -un` answers
 * @param spec.list - rows of `[pid, label]` for `launchctl list`
 * @returns the directory, for `PLOT_TEST_PROCS`
 */
/** One `ps` row: `[pid, ppid, uid, args]`; the pid is a spawned child's, which may be unset. */
type ProcRow = [number | undefined, number, number, string];

/** The process table `writeProcs` writes. */
type ProcSpec = {
  ps?: ProcRow[];
  cwd?: Record<number, string>;
  users?: Record<number, string>;
  list?: [number, string][];
};

const writeProcs = (dir: string, { ps = [], cwd = {}, users = {}, list = [] }: ProcSpec = {}) => {
  fs.mkdirSync(path.join(dir, 'cwd'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'users'), { recursive: true });
  const pad = (v: number | undefined) => String(v).padStart(5);
  fs.writeFileSync(path.join(dir, 'ps'),
    ps.map(([pid, ppid, uid, args]) => `${pad(pid)} ${pad(ppid)} ${pad(uid)} ${args}\n`).join(''));
  for (const [pid, d] of Object.entries(cwd)) fs.writeFileSync(path.join(dir, 'cwd', pid), d);
  for (const [uid, name] of Object.entries(users)) fs.writeFileSync(path.join(dir, 'users', uid), name);
  fs.writeFileSync(path.join(dir, 'launchctl-list'),
    `PID\tStatus\tLabel\n${list.map(([pid, label]) => `${pid}\t0\t${label}\n`).join('')}`);
  return dir;
};

/**
 * A sandbox whose `--status` can be run against several process tables. The
 * supervisor the first block names is loaded at pid 4242.
 *
 * @param label - the sandbox's name
 * @param opts.kernel - what `uname -s` answers
 * @returns `{ root, box, home, status(spec, env) }`, where `status` answers
 *   `{ status, out, block }` and `block` is the text after the block's heading
 */
const procSandbox = (label: string, { kernel = 'Darwin' } = {}) => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox(label);
  const home = fakeHome(box, { unit: true, label: fleetLabel });
  const bin = stubPlatform(box, { kernel, loaded: true });
  const status = (spec: ProcSpec = {}, env: Record<string, string> = {}) => {
    const dir = writeProcs(fs.mkdtempSync(path.join(box, 'procs-')), spec);
    const r = run(ctl, ['--status'], root, guardBin, {
      HOME: home,
      PLOT_FLEET_LABEL: fleetLabel,
      PLOT_TEST_PROCS: dir,
      PATH: withHarness(box, bin, process.env.PATH),
      ...env,
    });
    const at = r.out.indexOf('\nplot processes on this machine:\n');
    return { ...r, block: at < 0 ? '' : r.out.slice(at) };
  };
  return { root, box, home, status };
};

// A board serving another checkout, so a case asserting what is NOT reported
// reads a block that printed rather than one that stayed silent.
const SENTINEL: ProcRow = [900, 1, 501, `node /inst/${BOARD}`];
const SENTINEL_CWD: Record<number, string> = { 900: '/repos/other' };

const row = (kind: string, pid: number|undefined, lines: { label?: string; serves: string; installed: string; }) => `  ${kind.padEnd(10)}  pid ${pid}${lines.label ? `  ${lines.label}` : ''}\n`
  + `    serves:     ${lines.serves}\n    installed:  ${lines.installed}\n`;

test('processes: two supervisors, a --watch board and a plain board are all named', () => {
  const { root, home, status } = procSandbox('procs-four');
  const cache = `${home}/.claude/plugins/cache/plot-marketplace/plot/2.21.0`;
  const r = status({
    ps: [
      [501, 1, 501, `/usr/local/bin/node /inst/a/${REGD} --start-agents`],
      [502, 1, 501, `node ${cache}/${REGD}`],
      [601, 40, 501, `node --watch ${BOARD}`],
      [602, 601, 501, `/usr/local/bin/node ${BOARD}`],
      [603, 1, 501, `node /opt/App Support/inst/${BOARD} --port 7778`],
    ],
    cwd: { 501: '/repos/a', 502: '/repos/b', 601: root, 602: root, 603: '/repos/b' },
    list: [[501, 'com.plot-pm.registryd.a'], [502, 'com.quatico.ewz.registryd']],
  });
  assert.equal(r.status, 0, 'the block changed the exit code');
  assert.ok(r.block.includes(row('supervisor', 501, { label: 'com.plot-pm.registryd.a', serves: '/repos/a', installed: '/inst/a' })), r.out);
  // A label nobody told the enumeration about is found, because it reads none.
  assert.ok(r.block.includes(row('supervisor', 502, {
    label: 'com.quatico.ewz.registryd', serves: '/repos/b', installed: '~/.claude/plugins/cache/plot-marketplace/plot/2.21.0',
  })), r.out);
  // The --watch pair is one row, and it carries the watcher's pid. The
  // relative artifact path resolves against the cwd.
  assert.ok(r.block.includes(row('board', 601, { serves: 'THIS repository', installed: 'THIS repository' })), r.out);
  assert.doesNotMatch(r.block, /pid 602/, 'the --watch child was reported beside its watcher');
  // An installation path holding a space prints whole.
  assert.ok(r.block.includes(row('board', 603, { serves: '/repos/b', installed: '/opt/App Support/inst' })), r.out);
  // The summary line stays first-of-its-kind and ahead of the block.
  assert.ok(r.out.indexOf('\nsummary:') < r.out.indexOf('plot processes on this machine:'));
  assert.doesNotMatch(r.block, /^summary:/m, 'a block line starts with summary:');
});

test('processes: the old and the new bundle suffix are both named a supervisor, permanently', () => {
  // THIS IS NOT A MIGRATION SHIM. The classifier recognizes both bundle-path
  // suffixes forever, because some other installation on this machine keeps
  // running the old-named bundle for as long as it is never restarted under
  // the new default label — restarting it is what the migration block does,
  // and nothing forces that to happen everywhere at once.
  const { status } = procSandbox('procs-dual-suffix');
  const r = status({
    ps: [
      [701, 1, 501, `node /inst/old/${REGD}`],
      [702, 1, 501, `node /inst/new/${FLEETD}`],
    ],
    cwd: { 701: '/repos/old', 702: '/repos/new' },
    list: [[701, 'com.plot-pm.registryd'], [702, 'com.plot-pm.fleetd']],
  });
  assert.ok(r.block.includes(row('supervisor', 701, { label: 'com.plot-pm.registryd', serves: '/repos/old', installed: '/inst/old' })), r.out);
  assert.ok(r.block.includes(row('supervisor', 702, { label: 'com.plot-pm.fleetd', serves: '/repos/new', installed: '/inst/new' })), r.out);
});

test('processes: a command string that names an artifact is not a Plot process', () => {
  const { status } = procSandbox('procs-decoys');
  const cwd = { ...SENTINEL_CWD };
  const decoys = [
    `bash -c 'sleep 45; : /x/${BOARD} x'`,
    `zsh -c 'sleep 45; : /x/${REGD}'`,
    `node -e "require('/x/${BOARD}')"`,
    `grep ${BOARD.split('/').pop()}`,
    `bash -c 'sleep 45; : /opt/App Support/${SCAN}'`,
    `bash -lc 'sleep 45; /x/${SCAN}'`,
    `/bin/bash -ec : /x/${SCAN}`,
    `sh -xc : /x/${SCAN}`,
    `node -pe require('/x/${BOARD}')`,
    `node --eval=require('/x/${BOARD}') x`,
    `node --print /x/${BOARD}`,
    `node /x/${BOARD}.bak`,
    `node -e require('/x/${BOARD}')`,
    `node /x/${BOARD}')`,
    `sudo bash /x/${SCAN}`,
    // Only the `-e`/`-p` rule excludes these: the artifact name ends the args.
    `node -e 1 /x/${BOARD}`,
    `node -pe 1 /x/${BOARD}`,
    `node --eval 1 /x/${BOARD}`,
  ];
  const ps: ProcRow[] = [SENTINEL, ...decoys.map((args, i): ProcRow => [700 + i, 40, 501, args])];
  decoys.forEach((_, i) => { cwd[700 + i] = '/repos/x'; });
  const r = status({ ps, cwd });
  assert.match(r.block, /pid 900/, 'the sentinel board is missing, so the block proves nothing');
  assert.doesNotMatch(r.block, /pid 7\d\d/, r.out);
  assert.doesNotMatch(r.block, /scans/, `a decoy counted as a scan:\n${r.out}`);
});

test('processes: options are read as options, never as the artifact path', () => {
  const { status } = procSandbox('procs-options');
  const r = status({
    ps: [
      [801, 1, 501, `node --max-old-space-size 4096 /x/${BOARD}`],
      [802, 40, 501, `bash -o pipefail /y/${SCAN}`],
      [803, 40, 501, `bash --norc /z/${SCAN}`],
    ],
    cwd: { 801: '/repos/o', 802: '/repos/o', 803: '/repos/o' },
  });
  assert.ok(r.block.includes(row('board', 801, { serves: '/repos/o', installed: '/x' })), r.out);
  assert.ok(r.block.includes('  scans       1 in flight, 0 orphaned\n    serves:     /repos/o\n    installed:  /y\n'), r.out);
  // A long option does not trip the single-dash `c` rule.
  assert.ok(r.block.includes('  scans       1 in flight, 0 orphaned\n    serves:     /repos/o\n    installed:  /z\n'), r.out);
});

test('processes: an interpreter path holding a space must name an executable file', () => {
  const { box, status } = procSandbox('procs-spaced-node');
  const interp = path.join(box, 'Library', 'Application Support', 'fnm', 'node-versions', 'v24', 'installation', 'bin', 'node');
  const spec = (): ProcSpec => ({
    ps: [SENTINEL, [810, 1, 501, `${interp} /x/${REGD} --start-agents`],
      [811, 40, 501, `/bin/zsh -c cd x; /bin/bash /x/${SCAN} --json`]],
    cwd: { ...SENTINEL_CWD, 810: '/repos/s', 811: '/repos/s' },
    list: [[810, 'com.plot-pm.registryd.fnm']],
  });
  fs.mkdirSync(path.dirname(interp), { recursive: true });
  fs.writeFileSync(interp, '#!/bin/sh\n');
  fs.chmodSync(interp, 0o755);
  const found = status(spec());
  assert.ok(found.block.includes(row('supervisor', 810, { label: 'com.plot-pm.registryd.fnm', serves: '/repos/s', installed: '/x' })), found.out);
  // The widened argv[0] match lands inside the zsh command string, which names no file.
  assert.doesNotMatch(found.block, /pid 811|scans/, found.out);

  fs.rmSync(interp);
  const gone = status(spec());
  assert.match(gone.block, /pid 900/);
  assert.doesNotMatch(gone.block, /pid 810/, 'a deleted spaced interpreter was found — the stated limit moved');

  fs.mkdirSync(interp);
  const dir = status(spec());
  assert.match(dir.block, /pid 900/);
  assert.doesNotMatch(dir.block, /pid 810/, 'a directory at the interpreter path passed the check');

  const nowhere = status({ ...spec(), ps: [SENTINEL, [810, 1, 501, `/no such/dir/bin/node /x/${REGD}`]] });
  assert.match(nowhere.block, /pid 900/);
  assert.doesNotMatch(nowhere.block, /pid 810/, 'an interpreter path naming no file was found');
});

test('processes: --status executes nothing read from another process', () => {
  const { box, status } = procSandbox('procs-safety');
  const pwned = path.join(box, 'pwned');
  const r = status({
    ps: [
      [820, 40, 501, `/bin/zsh -c x$(touch ${pwned}) /bin/bash /x/${SCAN}`],
      [821, 40, 501, `/bin/zsh -c x;touch ${pwned}; /bin/bash /x/${SCAN}`],
      [822, 40, 501, `/bin/zsh -c x\`touch ${pwned}\` /bin/bash /x/${SCAN}`],
      [823, 40, 501, `/bin/zsh -c x$(( $(touch ${pwned}) )) /bin/bash /x/${SCAN}`],
      [824, 1, 501, `node /x/${BOARD}`],
    ],
    // The cwd is read from another process too, and is data like the argv.
    cwd: { 820: '/r', 821: '/r', 822: '/r', 823: '/r', 824: `/r/$(touch ${pwned})` },
  });
  assert.equal(fs.existsSync(pwned), false, `--status ran text from another process:\n${r.out}`);
  assert.doesNotMatch(r.block, /pid 82[0-3]|scans/, r.out);
  assert.ok(r.block.includes(`    serves:     /r/$(touch ${pwned})\n`), r.out);
});

test('processes: a scan is attributed by its cwd and its resolved installation', () => {
  const { box, status } = procSandbox('procs-install');
  const scripts = path.join(box, 'inst', 'skills', 'plot', 'scripts');
  const r = status({
    ps: [
      [830, 40, 501, 'bash plot-fleet-scan.sh'],
      [831, 40, 501, 'bash plot-fleet-scan.sh --json'],
      [832, 40, 501, `bash ${SCAN} --json`],
      [833, 40, 501, `node ${BOARD}`],
    ],
    cwd: { 830: '/c', 831: scripts, 832: '/repos/other' },
    users: { 501: 'op' },
  });
  // A bare name resolves to a file, not an installation.
  assert.ok(r.block.includes('  scans       1 in flight, 0 orphaned\n    serves:     /c\n    installed:  cannot determine\n'), r.out);
  assert.ok(r.block.includes(`  scans       1 in flight, 0 orphaned\n    serves:     ${scripts}\n    installed:  ${path.join(box, 'inst')}\n`), r.out);
  assert.ok(r.block.includes('  scans       1 in flight, 0 orphaned\n    serves:     /repos/other\n    installed:  /repos/other\n'), r.out);
  // A relative path with no readable cwd names no installation.
  assert.ok(r.block.includes(row('board', 833, { serves: 'cannot determine (owner op)', installed: 'cannot determine' })), r.out);
});

test('processes: a domain walk process is a scan', () => {
  const { status } = procSandbox('procs-walk');
  const r = status({
    ps: [[840, 40, 501, 'node /r/skills/plot/scripts/board/plot-scan-walk.mjs 00001 taken main']],
    cwd: { 840: '/c' },
    users: { 501: 'op' },
  });
  assert.ok(r.block.includes('  scans       1 in flight, 0 orphaned\n'), r.out);
});

test('processes: one scan is one scan, and a scan whose parent exited is orphaned', () => {
  const { root, status } = procSandbox('procs-orphans');
  const r = status({
    ps: [
      [840, 1, 501, `node /i/${BOARD}`],
      [841, 840, 501, `bash /i/${SCAN} --stream`],
      [842, 841, 501, `bash /i/${SCAN} --stream`],
      [843, 841, 501, `bash /i/${SCAN} --stream`],
      [844, 843, 501, `bash /i/${SCAN} --stream`],
      [845, 1, 501, `bash /i/${SCAN} --stream`],
      [846, 845, 501, `bash /i/${SCAN} --stream`],
    ],
    cwd: { 840: root, 841: root, 845: root },
  });
  assert.equal(r.status, 0);
  assert.ok(r.block.includes('  scans       1 in flight, 1 orphaned\n    serves:     THIS repository\n    installed:  /i\n'), r.out);
  assert.doesNotMatch(r.block, /parent|timed out|board died/i, 'the block claims why a parent exited');
});

test('processes: an unreadable cwd prints cannot determine with the owner', () => {
  const { status } = procSandbox('procs-owner');
  const r = status({
    ps: [[850, 1, 1234, `node /i/${BOARD}`]],
    users: { 1234: 'twelvecharsx' },
  });
  assert.ok(r.block.includes(row('board', 850, { serves: 'cannot determine (owner twelvecharsx)', installed: '/i' })), r.out);
});

test('processes: a second --status starts no lsof for a pid a stuck one still holds', () => {
  const { box, status } = procSandbox('procs-lsof-dedup');
  const procs = fs.mkdtempSync(path.join(box, 'dedup-'));
  const procsArg: ProcSpec = {
    ps: [[920, 1, 501, `node /i/${BOARD}`]],
    cwd: { 920: '/repos/a' },
    users: { 501: 'op' },
  };
  try {
    status(procsArg, { PLOT_TEST_LSOF_HANG: procs });
    const second = status(procsArg, { PLOT_TEST_LSOF_HANG: procs });
    const calls = fs.readFileSync(path.join(procs, 'calls.920'), 'utf8').trim().split('\n');
    assert.equal(calls.length, 1, `lsof started ${calls.length} times for one pid`);
    assert.ok(second.block.includes(row('board', 920, { serves: 'cannot determine (owner op)', installed: '/i' })), second.out);
  } finally {
    for (const f of fs.readdirSync(procs).filter((n) => n.startsWith('hung.'))) {
      signalRecorded(path.join(procs, f), 'SIGTERM', { command: 'lsof -a -p' });
    }
  }
});

test('processes: --status reads the args list once for two candidate pids', () => {
  const { box, status } = procSandbox('procs-ps-once');
  const calls = path.join(fs.mkdtempSync(path.join(box, 'ps-calls-')), 'calls');
  const r = status({
    ps: [[930, 1, 501, `node /i/${BOARD}`], [931, 1, 501, `node /j/${BOARD}`]],
    cwd: { 930: '/repos/a', 931: '/repos/b' },
    users: { 501: 'op' },
  }, { PLOT_TEST_PS_ARGS_CALLS: calls });
  assert.ok(r.block.includes(row('board', 930, { serves: '/repos/a', installed: '/i' })), r.out);
  assert.ok(r.block.includes(row('board', 931, { serves: '/repos/b', installed: '/j' })), r.out);
  const reads = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').length : 0;
  assert.equal(reads, 1, `--status read the args list ${reads} times for two candidate pids`);
});

test('processes: a hanging lsof ends --status within its bound, as cannot determine', () => {
  const { box, status } = procSandbox('procs-lsof-hang');
  const procs = fs.mkdtempSync(path.join(box, 'hang-'));
  const started = Date.now();
  const r = status({
    ps: [[910, 1, 501, `node /i/${BOARD}`], [911, 1, 501, `node /j/${BOARD}`], [912, 1, 501, `node /k/${BOARD}`]],
    cwd: { 910: '/repos/a', 911: '/repos/b', 912: '/repos/c' },
    users: { 501: 'op' },
  }, { PLOT_TEST_LSOF_HANG: procs });
  const took = Date.now() - started;
  try {
    assert.ok(took < 8_000, `--status took ${took} ms with a hanging lsof`);
    assert.match(r.out, /^summary: .*supervisor=up/m, r.out);
    for (const [pid, at] of [[910, '/i'], [911, '/j'], [912, '/k']] as const) {
      assert.ok(r.block.includes(row('board', pid, { serves: 'cannot determine (owner op)', installed: at })), r.out);
    }
  } finally {
    for (const f of fs.readdirSync(procs).filter((n) => n.startsWith('hung.'))) {
      signalRecorded(path.join(procs, f), 'SIGTERM', { command: 'lsof -a -p' });
    }
  }
});

test('processes: nothing to report leaves the output byte-identical', () => {
  const { root, home, status } = procSandbox('procs-silent');
  const baseline = status();
  const own: ProcRow = [4242, 1, 501, `node ${root}/${REGD}`];
  const market = `${home}/.claude/plugins/marketplaces/plot-marketplace`;
  for (const [name, spec] of Object.entries<ProcSpec>({
    'the supervisor alone': { ps: [own], cwd: { 4242: root } },
    'a board and one in-flight scan': {
      ps: [own, [860, 40, 501, `node --watch ${BOARD}`], [861, 860, 501, `node ${BOARD}`],
        [862, 861, 501, `bash ${SCAN} --stream`], [863, 862, 501, `bash ${SCAN} --stream`]],
      cwd: { 4242: root, 860: root, 861: root, 862: root, 863: root },
    },
    // THE DECIDED SILENT CASE: an adopting repository's board always runs from
    // a plugin installation, so keying silence on the installation would print
    // on every adopting machine.
    'a foreign installation serving this checkout': {
      ps: [own, [870, 1, 501, `node ${market}/${BOARD}`]],
      cwd: { 4242: root, 870: root },
    },
  })) {
    const r = status(spec);
    assert.equal(r.out, baseline.out, `${name}: the output changed`);
    assert.equal(r.status, baseline.status, `${name}: the exit code changed`);
  }
});

test('processes: the Linux arm reads a live process cwd through /proc', { skip: process.platform !== 'linux' }, async () => {
  const { box, status } = procSandbox('procs-proc', { kernel: 'Linux' });
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(box, 'cwd-')));
  const { spawn } = await import('node:child_process');
  const sleeper = spawn('sleep', ['30'], { cwd: dir, stdio: 'ignore' });
  try {
    const r = status({
      // The sleeper's parent is no Plot process: under pid 1 listed as a board,
      // the top-level rule would fold it into that board.
      ps: [[sleeper.pid, 40, 501, `node /i/${BOARD}`], [1, 0, 0, `node /j/${BOARD}`]],
    });
    assert.ok(r.block.includes(row('board', sleeper.pid, { serves: dir, installed: '/i' })), r.out);
    // Pid 1 is root's, and the runner is not root.
    assert.ok(r.block.includes(row('board', 1, { serves: 'cannot determine (owner root)', installed: '/j' })), r.out);
  } finally {
    sleeper.kill();
  }
});

/**
 * A `/proc`-shaped fixture for `PLOT_PROC_ROOT`: `<root>/<pid>/cwd` as a
 * symlink and `<root>/<pid>/cgroup` as a file.
 */
const procRoot = (box: string, entries: Record<number, { cwd?: string; cgroup?: string }>) => {
  const root = fs.mkdtempSync(path.join(box, 'proc-'));
  for (const [pid, { cwd, cgroup }] of Object.entries(entries)) {
    fs.mkdirSync(path.join(root, pid));
    if (cwd) fs.symlinkSync(cwd, path.join(root, pid, 'cwd'));
    if (cgroup !== undefined) fs.writeFileSync(path.join(root, pid, 'cgroup'), cgroup);
  }
  return root;
};

test('processes: the Linux arm names a unit from the cgroup v2 line, and orphans under systemd --user', () => {
  const { box, status } = procSandbox('procs-unit', { kernel: 'Linux' });
  const proc = procRoot(box, {
    880: { cwd: '/repos/e', cgroup: '0::/user.slice/user-1001.slice/user@1001.service/app.slice/plot-registryd-ewz.service\n' },
    881: { cwd: '/repos/e', cgroup: '12:pids:/user.slice\n1:name=systemd:/user.slice/plot-registryd-v1.service\n' },
    882: { cwd: '/repos/e', cgroup: '0::/user.slice/user-1001.slice/user@1001.service/app.slice\n' },
    884: { cwd: '/repos/e' },
  });
  const r = status({
    ps: [
      [880, 1, 1001, `node /i/${REGD}`],
      [881, 1, 1001, `node /i/${REGD}`],
      [882, 1, 1001, `node /i/${REGD}`],
      [883, 1, 1001, '/usr/lib/systemd/systemd --user'],
      [884, 883, 1001, `bash /i/${SCAN}`],
    ],
  }, { PLOT_PROC_ROOT: proc });
  assert.ok(r.block.includes(row('supervisor', 880, { label: 'unit plot-registryd-ewz', serves: '/repos/e', installed: '/i' })), r.out);
  assert.ok(r.block.includes(row('supervisor', 881, { serves: '/repos/e', installed: '/i' })), 'a cgroup v1 line named a unit');
  assert.ok(r.block.includes(row('supervisor', 882, { serves: '/repos/e', installed: '/i' })), 'a non-.service segment named a unit');
  assert.ok(r.block.includes('  scans       0 in flight, 1 orphaned\n    serves:     /repos/e\n'), r.out);
});

test('processes: the arm follows uname, not platform(), so a host with no init system still prints', () => {
  // `platform()` answers `none` on a Linux host with no `systemctl`, and a
  // board runs there. A PATH is built that holds every command but the two
  // init systems, because the runner's own `/usr/bin/systemctl` would
  // otherwise answer.
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('procs-uname');
  const only = path.join(box, 'only-bin');
  fs.mkdirSync(only);
  const uname = stubPlatform(box, { kernel: 'Linux' });
  for (const name of ['uname', 'ps', 'lsof', 'id']) fs.copyFileSync(path.join(uname, name), path.join(only, name));
  for (const name of ['uname', 'ps', 'lsof', 'id']) fs.chmodSync(path.join(only, name), 0o755);
  for (const d of process.env.PATH!.split(':')) {
    let names: string[] = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (n === 'systemctl' || n === 'launchctl' || fs.existsSync(path.join(only, n))) continue;
      try { fs.symlinkSync(path.join(d, n), path.join(only, n)); } catch { /* a name seen twice */ }
    }
  }
  const proc = procRoot(box, { 890: { cwd: '/repos/n' } });
  const procs = writeProcs(fs.mkdtempSync(path.join(box, 'procs-')), { ps: [[890, 1, 501, `node /i/${BOARD}`]] });
  const r = run(ctl, ['--status'], root, guardBin, {
    HOME: fakeHome(box, { label: fleetLabel }),
    PLOT_FLEET_LABEL: fleetLabel,
    PLOT_TEST_PROCS: procs,
    PLOT_PROC_ROOT: proc,
    PATH: withHarness(box, only),
  });
  assert.match(r.out, /^platform: none$/m, r.out);
  assert.equal(r.status, 1, 'the block changed the exit code');
  assert.ok(r.out.includes(row('board', 890, { serves: '/repos/n', installed: '/i' })), r.out);
});

// THE OLD-LABEL RULE, ASKED THROUGH ITS BUNDLE. The three readings
// `supervisor_checkout` prints and the one word each answers per verb; an
// unreadable line or verb exits 2, which `old_label_action` refuses on.
// `start`, `start-default`, `stop` and `serves` take four more arguments:
// label, platform, read command, root.
const LABEL_ARGS = ['pm.plot.fleetd', 'launchd', "launchctl print gui/501/pm.plot.fleetd", '/repos/a'];
const askOldLabel = (line: string, verb?: string, extra: string[] = []) => {
  const bundle = path.join(scripts, 'board', 'plot-old-label.mjs');
  return spawnSync(process.execPath, [bundle, ...(verb ? [verb] : []), ...extra], { input: line, encoding: 'utf8' });
};
test('old-label bundle: retire unloads this checkout, leaves another, refuses unknown', () => {
  assert.equal(askOldLabel('this /repos/a\n', 'retire').stdout, 'unload-and-remove\n');
  assert.equal(askOldLabel('another /repos/b\n', 'retire').stdout, 'leave\n');
  assert.equal(askOldLabel('unknown\n', 'retire').stdout, 'refuse\n');
});
test('old-label bundle: status notes this checkout and leaves another and unknown', () => {
  assert.equal(askOldLabel('this /repos/a\n', 'status').stdout, 'note\n');
  assert.equal(askOldLabel('another /repos/b\n', 'status').stdout, 'leave\n');
  assert.equal(askOldLabel('unknown\n', 'status').stdout, 'leave\n');
});
test('old-label bundle: start refuses every reading, word for word as refuse_label printed it', () => {
  const this_ = askOldLabel('this /repos/a\n', 'start', LABEL_ARGS);
  assert.equal(this_.stdout, 'refuse\n');
  assert.match(this_.stderr, /is already loaded, serving THIS repository \(\/repos\/a\)/);
  assert.match(this_.stderr, /To restart it: \/plot-fleet --stop, then \/plot-fleet --start/);

  const another = askOldLabel('another /repos/b\n', 'start', LABEL_ARGS);
  assert.equal(another.stdout, 'refuse\n');
  assert.match(another.stderr, /is already loaded, serving ANOTHER checkout \(\/repos\/b\)/);
  assert.match(another.stderr, /This repository is \/repos\/a\. That supervisor is not yours to stop\./);

  const unknown = askOldLabel('unknown\n', 'start', LABEL_ARGS);
  assert.equal(unknown.stdout, 'refuse\n');
  assert.match(unknown.stderr, /and which checkout it serves cannot be determined/);
  assert.match(unknown.stderr, /launchd names no working directory for it/);
});
test('old-label bundle: start-default refuses only this checkout and names the stop under its own label', () => {
  const this_ = askOldLabel('this /repos/a\n', 'start-default', LABEL_ARGS);
  assert.equal(this_.stdout, 'refuse\n');
  assert.match(this_.stderr, /is already loaded, serving THIS repository \(\/repos\/a\)/);
  assert.match(this_.stderr, /PLOT_FLEET_LABEL=pm\.plot\.fleetd plot-fleetctl\.sh --stop/);
  assert.doesNotMatch(this_.stderr, /--restart/);
  assert.doesNotMatch(this_.stderr, /--stop, then/);
  assert.match(this_.stderr, /~\/Library\/LaunchAgents\/pm\.plot\.fleetd\.plist/);
  assert.match(this_.stderr, /stops the dispatched agents of this checkout/);

  // The printed label is the one the bundle was asked about, never a constant.
  const other = askOldLabel('this /repos/a\n', 'start-default', ['com.example.asked', ...LABEL_ARGS.slice(1)]);
  assert.match(other.stderr, /PLOT_FLEET_LABEL=com\.example\.asked plot-fleetctl\.sh --stop/);
  assert.match(other.stderr, /~\/Library\/LaunchAgents\/com\.example\.asked\.plist/);

  for (const platform of ['systemd', 'none']) {
    const off = askOldLabel('this /repos/a\n', 'start-default', [LABEL_ARGS[0], platform, ...LABEL_ARGS.slice(2)]);
    assert.match(off.stderr, /PLOT_FLEET_LABEL=pm\.plot\.fleetd plot-fleetctl\.sh --stop/, platform);
    assert.doesNotMatch(off.stderr, /LaunchAgents/, `${platform} named a launchd unit file`);
  }

  const start = askOldLabel('this /repos/a\n', 'start', LABEL_ARGS);
  assert.match(start.stderr, /The fleet is already supervised here\. See it: \/plot-fleet --status/);
  assert.match(start.stderr, /To restart it: \/plot-fleet --stop, then \/plot-fleet --start/);
  assert.doesNotMatch(start.stderr, /PLOT_FLEET_LABEL=/);

  assert.equal(askOldLabel('another /repos/b\n', 'start-default', LABEL_ARGS).stdout, 'proceed\n');
  assert.equal(askOldLabel('unknown\n', 'start-default', LABEL_ARGS).stdout, 'proceed\n');
});
test('old-label bundle: stop proceeds only on this checkout and prints new refusal wording', () => {
  assert.equal(askOldLabel('this /repos/a\n', 'stop', LABEL_ARGS).stdout, 'proceed\n');

  const another = askOldLabel('another /repos/b\n', 'stop', LABEL_ARGS);
  assert.equal(another.stdout, 'refuse\n');
  assert.match(another.stderr, /serves ANOTHER checkout \(\/repos\/b\), not this repository \(\/repos\/a\) — it was not unloaded\./);
  assert.match(another.stderr, /Run --stop in that checkout/);
  assert.doesNotMatch(another.stderr, /not yours to stop/);

  const unknown = askOldLabel('unknown\n', 'stop', LABEL_ARGS);
  assert.equal(unknown.stdout, 'refuse\n');
  assert.match(unknown.stderr, /which checkout it serves cannot be determined — it was not unloaded\./);
});
test('old-label bundle: serves prints the --status line for every reading and never refuses', () => {
  assert.equal(askOldLabel('this /repos/a\n', 'serves', LABEL_ARGS).stdout, '  serves:  THIS repository (/repos/a)\n');
  assert.equal(
    askOldLabel('another /repos/b\n', 'serves', LABEL_ARGS).stdout,
    '  serves:  ANOTHER checkout (/repos/b) — this repository is /repos/a\n',
  );
  assert.equal(
    askOldLabel('unknown\n', 'serves', LABEL_ARGS).stdout,
    '  serves:  cannot determine — launchd names no working directory for pm.plot.fleetd\n',
  );
});
test('old-label bundle: a missing label argument exits 2 and prints no action', () => {
  const r = askOldLabel('this /repos/a\n', 'stop', ['pm.plot.fleetd', 'launchd']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
});
test('old-label bundle: an unreadable line or verb exits 2 and prints no action', () => {
  for (const r of [askOldLabel('somewhere /repos/c\n', 'retire'), askOldLabel('this /repos/a\n'), askOldLabel('this /repos/a\n', 'bogus')]) {
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
  }
});

// ── A stop stays in its estate (#1439) ────────────────────────────────────────

test('--stop and --status refuse from a linked worktree outside the estate and touch no desk', () => {
  const { root, box, ctl, guardBin } = sandbox('foreign-wt');
  const desks = path.join(root, '.worktrees');
  fs.mkdirSync(path.join(desks, 'desk-a'), { recursive: true });
  const foreign = path.join(box, 'foreign-wt');
  git(root, 'worktree', 'add', '-q', '-b', 'scratch', foreign);
  for (const verb of ['--stop', '--status']) {
    const r = run(ctl, [verb], fs.realpathSync(foreign), guardBin);
    assert.equal(r.status, 3, `${verb}: ${r.out}`);
    assert.match(r.out, /not part of the estate at/);
    assert.match(r.out, new RegExp(fs.realpathSync(foreign).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(r.out, /nothing was done/);
  }
});

test('--status from a desk under the estate own desk root is not refused', () => {
  const { root, ctl, guardBin } = sandbox('own-desk');
  const desk = path.join(root, '.worktrees', 'desk-a');
  git(root, 'worktree', 'add', '-q', '-b', 'desk-a', desk);
  const r = run(ctl, ['--status'], fs.realpathSync(desk), guardBin);
  assert.doesNotMatch(r.out, /not part of the estate/);
});

test('--status in a submodule checkout exits as a normal checkout does (#3043)', () => {
  // The submodule's common dir is `<ws>/.git/modules/app/web`; its parent is
  // not the checkout, so the estate check refused the checkout itself.
  const { root, box, guardBin } = sandbox('submodule');
  const ws = path.join(box, 'ws');
  fs.mkdirSync(ws);
  git(ws, 'init', '-q', '-b', 'main');
  git(ws, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', root, 'app/web');
  const sub = path.join(ws, 'app', 'web');
  const subCtl = path.join(sub, 'skills', 'plot', 'scripts', 'plot-fleetctl.sh');
  const normal = run(path.join(root, 'skills', 'plot', 'scripts', 'plot-fleetctl.sh'), ['--status'], root, guardBin);
  const r = run(subCtl, ['--status'], sub, guardBin);
  assert.doesNotMatch(r.out, /not part of the estate/, r.out);
  assert.notEqual(r.status, 3, r.out);
  assert.equal(r.status, normal.status, `submodule: ${r.out}\nnormal: ${normal.out}`);
});

// ── The desk root is compared as a physical path (#1586) ──────────────────────

const symlinkedDeskRoot = (label: string) => {
  const s = sandbox(label);
  const real = path.join(s.box, 'real-desks');
  const link = path.join(s.box, 'link-desks');
  fs.mkdirSync(real);
  fs.symlinkSync(real, link);
  fs.writeFileSync(path.join(s.root, 'CLAUDE.md'), `## Plot Config\n\n- **Worktree root:** ${link}\n`);
  return { ...s, real };
};

test('--status from a desk reached through a symlinked desk root is not refused', () => {
  const { root, real, ctl, guardBin } = symlinkedDeskRoot('symlink-desks');
  const desk = path.join(real, 'desk-a');
  git(root, 'worktree', 'add', '-q', '-b', 'desk-a', desk);
  const r = run(ctl, ['--status'], fs.realpathSync(desk), guardBin);
  assert.doesNotMatch(r.out, /not part of the estate/);
});

test('--status from a linked worktree outside a symlinked desk root is still refused', () => {
  const { root, box, ctl, guardBin } = symlinkedDeskRoot('symlink-foreign');
  const foreign = path.join(box, 'foreign-wt');
  git(root, 'worktree', 'add', '-q', '-b', 'scratch', foreign);
  const r = run(ctl, ['--status'], fs.realpathSync(foreign), guardBin);
  assert.equal(r.status, 3, r.out);
  assert.match(r.out, /not part of the estate at/);
});

// ── --restart: reload the supervisor, signal no agent ────────────────────────
//
// A `launchctl` that logs every call and answers `print` from a counter file:
// the pid before the first `kickstart` and the pid after it, or the same pid
// forever with `stuck`. `workdir` names this checkout so `--start`'s label
// check passes, and `arguments` names the bundle the unit runs — by default
// this checkout's, the way `--start` fills it — so the reported commit is read
// from the bundle's checkout (#3367).

const stubRestartLaunchctl = (box: string, root: string, fleetLabel: string, { loaded = true, stuck = false, kickExit = 0, bundle = path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs'), workdir = root }: { loaded?: boolean; stuck?: boolean; kickExit?: number; bundle?: string; workdir?: string | null } = {}) => {
  const bin = path.join(box, 'restart-bin');
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(box, 'launchctl.log');
  const kicked = path.join(box, 'kicked');
  const write = (name: string, body: string) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
    fs.chmodSync(p, 0o755);
  };
  write('uname', '[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"');
  write('launchctl', [
    `echo "$*" >> '${log}'`,
    loaded ? `[ "$1" = print ] && [ "$2" != "gui/${process.getuid!()}/${fleetLabel}" ] && exit 113` : '[ "$1" = print ] && exit 113',
    `[ "$1" = kickstart ] && [ ${kickExit} != 0 ] && exit ${kickExit}`,
    `[ "$1" = kickstart ] && touch '${kicked}'`,
    'if [ "$1" = print ]; then',
    `  if [ -f '${kicked}' ] && [ ${stuck ? 0 : 1} = 1 ]; then pid=5555; else pid=4242; fi`,
    `  printf '${workdir === null ? '' : `\\tworking directory = ${workdir}\\n`}\\tpid = %s\\n' "$pid"`,
    `  printf '\\targuments = {\\n\\t\\t/usr/bin/node\\n\\t\\t${bundle}\\n\\t}\\n'`,
    'fi',
    'exit 0',
  ].join('\n'));
  return { bin, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
};

const restartEnv = (box: string, bin: string, fleetLabel: string, extra = {}) => ({
  HOME: fakeHome(box, { unit: true, label: fleetLabel }),
  PLOT_FLEET_LABEL: fleetLabel,
  PATH: withHarness(box, bin, process.env.PATH),
  ...extra,
});

const standIn = () => Number(execFileSync('bash', ['-c', 'sleep 60 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('--restart kickstarts the supervisor, reports both pids and the commit, and every agent survives', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-ok');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'seed');
  const commit = git(root, 'rev-parse', '--short', 'HEAD').trim();
  const marker = armedMarker(root);
  const before = fs.statSync(marker);
  const content = fs.readFileSync(marker, 'utf8');
  const calls = stubDispatch(root);
  const { bin, calls: launchctl } = stubRestartLaunchctl(box, root, fleetLabel);
  const freeLoop = standIn();
  const busyAgent = standIn();
  try {
    const r = run(ctl, ['--restart', '--wait', '10'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /old pid: 4242/);
    assert.match(r.out, /new pid: 5555/);
    assert.ok(r.out.includes(`bundle commit: ${commit}`), r.out);
    assert.equal(alive(freeLoop), true, 'the free loop was signalled');
    assert.equal(alive(busyAgent), true, 'the busy agent was signalled');
    const verbs = launchctl().filter((l) => !l.startsWith('print'));
    assert.deepEqual(verbs, [`kickstart -k gui/${process.getuid!()}/${fleetLabel}`]);
    assert.equal(fs.readFileSync(marker, 'utf8'), content, 'the start marker was rewritten');
    assert.equal(fs.statSync(marker).mtimeMs, before.mtimeMs, 'the start marker was touched');
    assert.equal(fs.existsSync(calls), false, 'plot-dispatch.sh ran');
  } finally {
    for (const pid of [freeLoop, busyAgent]) try { process.kill(pid); } catch { /* already gone */ }
  }
});

test('--restart exits 1 naming the unit when the pid never changes', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-stuck');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel, { stuck: true });
  const r = run(ctl, ['--restart', '--wait', '1'], root, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(`'${fleetLabel}' reported no new pid within 1s`), r.out);
});

test('--restart names a failed reload and its exit code, and polls no pid', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-reloadfail');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel, { kickExit: 37 });
  const r = run(ctl, ['--restart', '--wait', '10'], root, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(`the reload of '${fleetLabel}' failed with exit 37: launchctl kickstart -k gui/${process.getuid!()}/${fleetLabel}`), r.out);
  assert.doesNotMatch(r.out, /reported no new pid/);
});

test('--restart with no loaded unit refuses, names /plot-fleet --start, and kickstarts nothing', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-unloaded');
  const { bin, calls } = stubRestartLaunchctl(box, root, fleetLabel, { loaded: false });
  const r = run(ctl, ['--restart'], root, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\/plot-fleet --start/);
  assert.equal(calls().some((l) => l.startsWith('kickstart')), false);
});

test("--start's refusals reach --restart: the node pin, another checkout's label and an unwritable probe", () => {
  const wrong = sandbox('restart-wrongnode', { nvmrc: '99' });
  const w = stubRestartLaunchctl(wrong.box, wrong.root, wrong.fleetLabel);
  const r1 = run(wrong.ctl, ['--restart'], wrong.root, wrong.guardBin, restartEnv(wrong.box, w.bin, wrong.fleetLabel));
  assert.equal(r1.status, 1, r1.out);
  assert.match(r1.out, /node on PATH is .*, Plot pins 99/);
  assert.equal(w.calls().some((l) => l.startsWith('kickstart')), false);

  const other = sandbox('restart-other');
  const o = stubRestartLaunchctl(other.box, fs.realpathSync(scratch('plot-fleetctl-restart-elsewhere-')), other.fleetLabel);
  const r2 = run(other.ctl, ['--restart'], other.root, other.guardBin, restartEnv(other.box, o.bin, other.fleetLabel));
  assert.equal(r2.status, 1, r2.out);
  assert.match(r2.out, /serves ANOTHER checkout/);
  assert.equal(o.calls().some((l) => l.startsWith('kickstart')), false);

  const probe = sandbox('restart-probe', { writeProbe: 'refuse' });
  const p = stubRestartLaunchctl(probe.box, probe.root, probe.fleetLabel);
  const r3 = run(probe.ctl, ['--restart'], probe.root, probe.guardBin, restartEnv(probe.box, p.bin, probe.fleetLabel));
  assert.equal(r3.status, 1, r3.out);
  assert.match(r3.out, /refused every write/);
  assert.equal(p.calls().some((l) => l.startsWith('kickstart')), false);
});

test('--restart --dry-run prints the unit, the pid and the commit, and reloads nothing', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-dry');
  const { bin, calls } = stubRestartLaunchctl(box, root, fleetLabel);
  const r = run(ctl, ['--restart', '--dry-run'], root, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(`would reload ${fleetLabel}`), r.out);
  assert.match(r.out, /supervisor pid: 4242/);
  assert.match(r.out, /bundle commit: /);
  assert.equal(calls().some((l) => l.startsWith('kickstart')), false);
});

// ── --restart reports the bundle's commit and asks from the main checkout ────
//
// `sandbox()` puts the scripts inside the sandbox root, so the repository, the
// script's checkout and the bundle's checkout are one directory there. These
// fixtures separate them: a plugin outside the consumer, a plugin with no
// `.git`, and a linked worktree ahead of main (#3367).

const commitOnce = (dir: string) => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Plot Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'seed');
  return git(dir, 'rev-parse', '--short', 'HEAD').trim();
};

const restartConsumer = (label: string, { pluginGit = false, parentGit = false } = {}) => {
  const c = consumerSandbox(label);
  const pluginHead = pluginGit ? commitOnce(c.plugin) : '';
  if (parentGit) commitOnce(path.dirname(c.plugin));
  const consumerHead = git(c.consumer, 'rev-parse', '--short', 'HEAD').trim();
  const restart = (args: string[]) => {
    const { bin } = stubRestartLaunchctl(c.box, c.consumer, c.fleetLabel, { bundle: c.bundle });
    return run(c.ctl, args, c.consumer, c.guardBin, restartEnv(c.box, bin, c.fleetLabel));
  };
  return { ...c, pluginHead, consumerHead, restart };
};

test("--restart reports the plugin checkout's commit, not the consumer's", () => {
  const { pluginHead, consumerHead, restart } = restartConsumer('restart-plugin-git', { pluginGit: true });
  assert.notEqual(pluginHead, consumerHead);
  const r = restart(['--restart', '--wait', '10']);
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(`bundle commit: ${pluginHead}\n`), r.out);
  assert.equal(r.out.includes(consumerHead), false, r.out);
  const d = restart(['--restart', '--dry-run']);
  assert.equal(d.status, 0, d.out);
  assert.ok(d.out.includes(`bundle commit:  ${pluginHead}\n`), d.out);
  assert.equal(d.out.includes(consumerHead), false, d.out);
});

test('--restart reports an unknown commit for a plugin with no .git, even inside a git parent', () => {
  for (const parentGit of [false, true]) {
    const { consumerHead, restart } = restartConsumer(`restart-plugin-nogit-${parentGit}`, { parentGit });
    const r = restart(['--restart', '--wait', '10']);
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes('bundle commit: unknown\n'), r.out);
    assert.equal(r.out.includes(consumerHead), false, r.out);
    const d = restart(['--restart', '--dry-run']);
    assert.equal(d.status, 0, d.out);
    assert.ok(d.out.includes('bundle commit:  unknown\n'), d.out);
  }
});

const aheadWorktree = (label: string) => {
  const s = sandbox(label);
  git(s.root, 'commit', '-q', '--allow-empty', '-m', 'seed');
  const mainHead = git(s.root, 'rev-parse', '--short', 'HEAD').trim();
  const wt = path.join(s.box, 'ahead');
  git(s.root, 'worktree', 'add', '-q', '-b', 'feature/ahead', wt);
  git(wt, 'commit', '-q', '--allow-empty', '-m', 'ahead of main');
  const wtHead = git(wt, 'rev-parse', '--short', 'HEAD').trim();
  const { bin, calls } = stubRestartLaunchctl(s.box, s.root, s.fleetLabel);
  return { ...s, wt, mainHead, wtHead, bin, calls };
};

test("--restart from a worktree ahead of main restarts the main checkout's supervisor and reports its commit", () => {
  const { box, ctl, fleetLabel, guardBin, wt, mainHead, wtHead, bin } = aheadWorktree('restart-worktree');
  assert.notEqual(mainHead, wtHead);
  const r = run(ctl, ['--restart', '--wait', '10'], wt, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /serves ANOTHER checkout/);
  assert.match(r.out, /old pid: 4242/);
  assert.match(r.out, /new pid: 5555/);
  assert.ok(r.out.includes(`bundle commit: ${mainHead}\n`), r.out);
  assert.equal(r.out.includes(wtHead), false, r.out);
});

test('--start from a worktree refuses a loaded unit as serving THIS repository', () => {
  const { box, ctl, fleetLabel, guardBin, wt, bin, calls } = aheadWorktree('start-worktree');
  const r = run(ctl, ['--start'], wt, guardBin, restartEnv(box, bin, fleetLabel));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /is already loaded, serving THIS repository/);
  assert.equal(calls().some((l) => l.startsWith('bootstrap') || l.startsWith('kickstart')), false);
});

test('--stop --dry-run, --once --dry-run and --status --dry-run still refuse', () => {
  for (const mode of ['--stop', '--once', '--status']) {
    const { root, ctl, guardBin } = sandbox(`restart-dry-refuse${mode}`);
    const r = run(ctl, [mode, '--dry-run'], root, guardBin);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /--dry-run works with --start and --restart only/);
  }
});

test('--restart --start refuses as two different modes', () => {
  const { root, ctl, guardBin } = sandbox('restart-conflict');
  const r = run(ctl, ['--restart', '--start'], root, guardBin);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /--restart and --start are different modes/);
});

test('--restart succeeds under PLOT_UNATTENDED=1', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('restart-unattended');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel);
  const r = run(ctl, ['--restart', '--wait', '10'], root, guardBin, restartEnv(box, bin, fleetLabel, { PLOT_UNATTENDED: '1' }));
  assert.equal(r.status, 0, r.out);
});

// ── --restart --agents: stop each free loop, name every agent kept ───────────
//
// A desk is a worktree under `.worktrees/` holding a worker pid. `plot-host.sh`
// and `plot-dispatch.sh` are stubs: the host answers `pr-state` from one JSON
// file per branch (no file = the call fails), and dispatch's `--stop` kills the
// pid the desk records, which is all the real one does that these tests see.

const agentsDesk = (root: string, name: string, { branch = '', pid, start = 'current', dirty = false, blocked = false }: { branch?: string; pid?: number; start?: string; dirty?: boolean; blocked?: boolean } = {}) => {
  const desk = path.join(root, '.worktrees', name);
  if (branch) git(root, 'worktree', 'add', '-q', '-b', branch, desk);
  else git(root, 'worktree', 'add', '-q', '--detach', desk);
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${pid}\n`);
  const lstart = start === 'current'
    ? execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    : 'Mon Jan  1 00:00:00 2001';
  fs.writeFileSync(path.join(desk, '.plot-worker.pid.startedAt'), `${lstart}\n`);
  if (dirty) fs.writeFileSync(path.join(desk, 'unfinished.txt'), 'work\n');
  if (blocked) fs.writeFileSync(path.join(desk, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: a question\n');
  return desk;
};

const agentsStubs = (root: string, prs: Record<string, string> = {}) => {
  const scripts = path.join(root, 'skills', 'plot', 'scripts');
  const answers = path.join(root, 'pr-answers');
  fs.mkdirSync(answers, { recursive: true });
  for (const [branch, state] of Object.entries(prs)) {
    fs.writeFileSync(path.join(answers, branch.replace(/\//g, '-')), JSON.stringify({ number: 7, state, draft: false, url: '', mergeable: '' }));
  }
  const host = path.join(scripts, 'plot-host.sh');
  fs.writeFileSync(host, `#!/usr/bin/env bash\n[ "$1" = pr-state ] || exit 1\nf="${answers}/$(printf '%s' "$2" | tr '/' '-')"\n[ -f "$f" ] && cat "$f" || exit 1\n`);
  fs.chmodSync(host, 0o755);
  const log = path.join(root, 'calls.log');
  const dispatch = path.join(scripts, 'plot-dispatch.sh');
  fs.writeFileSync(dispatch, `#!/usr/bin/env bash\necho "dispatch $*" >> "${log}"\nbr="$2"\nwt="${root}/.worktrees/$(printf '%s' "$br" | tr '/' '-')"\n[ "$1" = --stop ] && kill "$(tr -d ' \\n' < "$wt/.plot-worker.pid")"\nexit 0\n`);
  fs.chmodSync(dispatch, 0o755);
  return { calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) };
};

const settle = () => execFileSync('sleep', ['1']);

test('--restart --agents stops free loops through the right door and keeps every other agent, naming why', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-mixed');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'seed');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel);
  const pids = { detached: standIn(), merged: standIn(), open: standIn(), holds: standIn(), blocked: standIn(), dirty: standIn(), noPr: standIn() };
  try {
    agentsDesk(root, 'free-detached', { pid: pids.detached });
    agentsDesk(root, 'feature-merged', { branch: 'feature/merged', pid: pids.merged });
    agentsDesk(root, 'feature-open', { branch: 'feature/open', pid: pids.open });
    agentsDesk(root, 'feature-holds', { branch: 'feature/holds', pid: pids.holds });
    agentsDesk(root, 'busy-blocked', { pid: pids.blocked, blocked: true });
    agentsDesk(root, 'busy-dirty', { pid: pids.dirty, dirty: true });
    agentsDesk(root, 'feature-nopr', { branch: 'feature/nopr', pid: pids.noPr });
    const { calls } = agentsStubs(root, { 'feature/merged': 'MERGED', 'feature/open': 'OPEN', 'feature/holds': 'CLOSED', 'feature/nopr': 'NONE' });
    const r = run(ctl, ['--restart', '--agents', '--wait', '5'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    settle();
    assert.equal(alive(pids.detached), false, `the free detached loop survived:\n${r.out}`);
    assert.equal(alive(pids.merged), false, `the free branch loop survived:\n${r.out}`);
    for (const k of ['open', 'holds', 'blocked', 'dirty', 'noPr'] as const) assert.equal(alive(pids[k]), true, `${k} was signalled:\n${r.out}`);
    assert.deepEqual(calls(), ['dispatch --stop feature/merged'], 'only the branch desk goes through the dispatcher');
    assert.match(r.out, /feature\/open .*kept — .*open PR/);
    assert.match(r.out, /feature\/holds .*kept — holds feature\/holds/);
    assert.match(r.out, /busy-blocked .*kept — .*PLOT-BLOCKED marker/);
    assert.match(r.out, /busy-dirty .*kept — .*uncommitted files \(1\)/);
    assert.match(r.out, /free-detached .*free loop/);
  } finally {
    for (const pid of Object.values(pids)) try { process.kill(pid); } catch { /* already gone */ }
  }
});

test('--restart --agents never signals a recycled pid and says so', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-recycled');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel);
  const stranger = standIn();
  try {
    agentsDesk(root, 'recycled', { pid: stranger, start: 'stale' });
    agentsStubs(root);
    const r = run(ctl, ['--restart', '--agents', '--wait', '5'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    settle();
    assert.equal(alive(stranger), true, `the recycled pid was signalled:\n${r.out}`);
    assert.match(r.out, /recycled .*refused — .*belongs to another process/);
  } finally {
    try { process.kill(stranger); } catch { /* already gone */ }
  }
});

test('--restart --agents keeps an agent whose PR cannot be read, and one with no recorded start', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-unreadable');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel);
  const noPrAnswer = standIn();
  const noStart = standIn();
  try {
    agentsDesk(root, 'feature-silent', { branch: 'feature/silent', pid: noPrAnswer });
    const bare = agentsDesk(root, 'no-start', { pid: noStart });
    fs.rmSync(path.join(bare, '.plot-worker.pid.startedAt'));
    agentsStubs(root);
    const r = run(ctl, ['--restart', '--agents', '--wait', '5'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    settle();
    assert.equal(alive(noPrAnswer), true, r.out);
    assert.equal(alive(noStart), true, r.out);
    assert.match(r.out, /feature\/silent .*kept — .*PR unreadable/);
    assert.match(r.out, /no-start .*kept — process start unreadable/);
  } finally {
    for (const pid of [noPrAnswer, noStart]) try { process.kill(pid); } catch { /* already gone */ }
  }
});

test('--restart without --agents stops no agent, free or not', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-plain');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel);
  const free = standIn();
  try {
    agentsDesk(root, 'free-detached', { pid: free });
    const { calls } = agentsStubs(root);
    const r = run(ctl, ['--restart', '--wait', '5'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    assert.equal(alive(free), true, r.out);
    assert.deepEqual(calls(), []);
    assert.match(r.out, /agents untouched/);
  } finally {
    try { process.kill(free); } catch { /* already gone */ }
  }
});

test('--restart --agents stops nothing when the reload fails', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-stuck');
  const { bin } = stubRestartLaunchctl(box, root, fleetLabel, { stuck: true });
  const free = standIn();
  try {
    agentsDesk(root, 'free-detached', { pid: free });
    agentsStubs(root);
    const r = run(ctl, ['--restart', '--agents', '--wait', '1'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 1, r.out);
    settle();
    assert.equal(alive(free), true, r.out);
  } finally {
    try { process.kill(free); } catch { /* already gone */ }
  }
});

test('--restart --agents refuses an unattended caller before the reload and before any signal', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-unattended');
  const { bin, calls: launchctl } = stubRestartLaunchctl(box, root, fleetLabel);
  const free = standIn();
  try {
    agentsDesk(root, 'free-detached', { pid: free });
    agentsStubs(root);
    const r = run(ctl, ['--restart', '--agents'], root, guardBin, restartEnv(box, bin, fleetLabel, { PLOT_UNATTENDED: '1' }));
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /unattended/);
    assert.equal(launchctl().some((l) => l.startsWith('kickstart')), false, 'the supervisor was reloaded');
    assert.equal(alive(free), true, r.out);
  } finally {
    try { process.kill(free); } catch { /* already gone */ }
  }
});

test('--restart --agents --dry-run says what it would stop and keep, and signals and reloads nothing', () => {
  const { root, box, ctl, fleetLabel, guardBin } = sandbox('agents-dry');
  const { bin, calls: launchctl } = stubRestartLaunchctl(box, root, fleetLabel);
  const free = standIn();
  const busy = standIn();
  try {
    agentsDesk(root, 'free-detached', { pid: free });
    agentsDesk(root, 'busy-dirty', { pid: busy, dirty: true });
    const { calls } = agentsStubs(root);
    const r = run(ctl, ['--restart', '--agents', '--dry-run'], root, guardBin, restartEnv(box, bin, fleetLabel));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /free-detached .*would stop/);
    assert.match(r.out, /busy-dirty .*would keep — .*uncommitted files/);
    assert.equal(alive(free), true, r.out);
    assert.equal(alive(busy), true, r.out);
    assert.deepEqual(calls(), []);
    assert.equal(launchctl().some((l) => l.startsWith('kickstart')), false);
  } finally {
    for (const pid of [free, busy]) try { process.kill(pid); } catch { /* already gone */ }
  }
});

test('--agents refuses every mode but --restart', () => {
  for (const mode of ['--stop', '--once', '--status', '--start']) {
    const { root, ctl, guardBin } = sandbox(`agents-refuse${mode}`);
    const r = run(ctl, [mode, '--agents'], root, guardBin);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /--agents works with --restart only/);
  }
});

// ── --start and --status print the controls in force (#3838) ─────────────────

/** A sandbox whose config says Auto-dispatch false and Auto-review true, with an optional controls file. */
const controlsSandbox = (label: string, file?: { autoDispatch?: boolean; parallelAgents?: number; machineOverride?: boolean; autoReview: boolean; autoVerify: boolean; autoDesign?: boolean; autoAdmit?: boolean; }) => {
  const s = sandbox(label);
  fs.writeFileSync(
    path.join(s.root, 'CLAUDE.md'),
    '# t\n\n## Plot Config\n\n- **Auto-dispatch:** false\n- **Auto-review:** true\n- **Parallel agents:** 2\n',
  );
  if (file) {
    fs.mkdirSync(path.join(s.root, '.plot', 'state'), { recursive: true });
    fs.writeFileSync(path.join(s.root, '.plot', 'state', 'fleet-controls.json'), JSON.stringify(file));
  }
  return s;
};
const controlsOf = (out: string) => out.split('\n').find((l: string) => l.startsWith('controls: ')) ?? '';
const controlsFile = (root: string) => path.join(root, '.plot', 'state', 'fleet-controls.json');

test('--status prints a switch the file holds over a config that says false', () => {
  const { root, ctl, guardBin } = controlsSandbox('controls-file', {
    autoDispatch: true, parallelAgents: 5, machineOverride: false, autoReview: false, autoVerify: false, autoDesign: false, autoAdmit: false,
  });
  const r = run(ctl, ['--status'], root, guardBin);
  const line = controlsOf(r.out);
  assert.equal(
    line,
    `controls: auto-dispatch on, auto-review off, auto-verify off, auto-design off, auto-admit off, cap 5 — ${controlsFile(root)}`,
    r.out,
  );
  assert.ok(r.out.indexOf(line) < r.out.indexOf('summary: '), r.out);
});

test('--status with no controls file prints every switch as (config)', () => {
  const { root, ctl, guardBin } = controlsSandbox('controls-none');
  const r = run(ctl, ['--status'], root, guardBin);
  assert.equal(
    controlsOf(r.out),
    `controls: auto-dispatch off (config), auto-review on (config), auto-verify off (config), auto-design off (config), auto-admit off (config), cap 2 — ${controlsFile(root)}`,
    r.out,
  );
});

test('--status with a file holding two switches marks the other five (config)', () => {
  const { root, ctl, guardBin } = controlsSandbox('controls-half', { autoVerify: true, autoReview: false });
  const r = run(ctl, ['--status'], root, guardBin);
  assert.match(
    controlsOf(r.out),
    /^controls: auto-dispatch off \(config\), auto-review off, auto-verify on, auto-design off \(config\), auto-admit off \(config\), cap 2 — /,
    r.out,
  );
});

test('--status keeps its exit code with the controls line: 1 where nothing is loaded', () => {
  const { root, ctl, guardBin } = controlsSandbox('controls-exit');
  const r = run(ctl, ['--status'], root, guardBin);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^controls: /m, r.out);
});

test('--start --dry-run prints the controls line', () => {
  const { root, box, ctl, fleetLabel, guardBin } = controlsSandbox('controls-dry');
  const r = run(ctl, ['--start', '--dry-run'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 0, r.out);
  assert.match(controlsOf(r.out), /^controls: auto-dispatch off \(config\), auto-review on \(config\), /, r.out);
});

test('--start prints the controls line before the write probe runs', () => {
  const { root, box, ctl, fleetLabel, guardBin } = controlsSandbox('controls-order');
  // A probe that names itself on stdout and refuses, so the start stops before
  // the load and stdout holds both lines in the order they printed.
  fs.writeFileSync(
    path.join(root, 'skills', 'plot', 'scripts', 'board', 'plot-write-probe.mjs'),
    'console.log("probe-ran"); process.exit(1);\n',
  );
  const r = run(ctl, ['--start'], root, guardBin, { HOME: fakeHome(box), PLOT_FLEET_LABEL: fleetLabel });
  assert.equal(r.status, 1, r.out);
  const controls = r.out.indexOf('controls: ');
  assert.ok(controls >= 0, r.out);
  assert.ok(controls < r.out.indexOf('probe-ran'), r.out);
});

// ── A supervisor started in a linked worktree belongs to its repository ───────
//
// `--start` fills the unit with the checkout it runs in, so a fleet started from
// a board worktree W of a repository whose main checkout is M loads a job whose
// working directory is W. One repository has one estate: its desks, its claims
// and its state home all hang off M, whichever worktree the supervisor was
// started in. Two checks read that job and disagreed about it:
//
// - `--status` compared the job's directory with the checkout it ran in (W),
//   printed `serves: THIS repository`, and went on to the estate check.
// - `--restart` and `--stop` compared it with M and refused it as ANOTHER
//   checkout's. The estate check refused `--stop` and `--status` from W as well,
//   because W is neither M nor a desk.
//
// So no verb could restart or stop that supervisor from any checkout, and the
// refusal told the operator to run the verb "in that checkout".
//
// THE RULE UNDER TEST: a job serves THIS repository when its working directory
// lies in a checkout of the repository, the main checkout or any worktree that
// shares its git directory. A directory of another repository, a directory that
// cannot be entered, and a missing reading never do. A linked worktree belongs
// to the estate when it is the checkout the loaded job serves.

const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A repository with every checkout a job can name, and the ones it cannot.
 *
 * `root` is the main checkout M. `board` is a linked worktree that is neither M
 * nor a desk under M's desk root. `stray` is another such worktree. `desk` is
 * a desk. `foreign` and `foreignWt` are a second repository and a worktree of it.
 */
function boardEstate(label: string) {
  const s = sandbox(label);
  const board = path.join(s.box, 'board');
  const stray = path.join(s.box, 'stray');
  const desk = path.join(s.root, '.worktrees', 'desk-a');
  git(s.root, 'worktree', 'add', '-q', '-b', 'board/served', board);
  git(s.root, 'worktree', 'add', '-q', '-b', 'stray/unserved', stray);
  git(s.root, 'worktree', 'add', '-q', '-b', 'desk-a', desk);
  const foreign = fs.realpathSync(scratch('plot-fleetctl-foreign-'));
  commitOnce(foreign);
  const foreignWt = path.join(fs.realpathSync(scratch('plot-fleetctl-foreign-wt-')), 'wt');
  git(foreign, 'worktree', 'add', '-q', '-b', 'elsewhere', foreignWt);
  return { ...s, board, stray, desk, foreign, foreignWt, gone: path.join(s.box, 'gone') };
}

type Estate = ReturnType<typeof boardEstate>;

/** Run one verb from `cwd` against a job that serves `workdir` (null: the job names none). */
function against(e: Estate, workdir: string|null, cwd: string, args: string[]) {
  const { bin, calls } = stubRestartLaunchctl(e.box, e.root, e.fleetLabel, { workdir });
  const r = run(e.ctl, args, cwd, e.guardBin, {
    ...restartEnv(e.box, bin, e.fleetLabel),
    // The guard bin after the launchctl stub: its `ps` and `lsof` stubs keep the
    // machine's own boards and supervisors out of the process block.
    PATH: withHarness(e.box, bin, e.guardBin, process.env.PATH),
  });
  return { r, kicked: calls().some((l) => l.startsWith('kickstart')) };
}

test('--restart from the worktree its supervisor serves reloads it', () => {
  const e = boardEstate('wt-restart');
  const dry = against(e, e.board, e.board, ['--restart', '--dry-run']);
  assert.equal(dry.r.status, 0, dry.r.out);
  assert.doesNotMatch(dry.r.out, /ANOTHER checkout/);
  assert.ok(dry.r.out.includes(`would reload ${e.fleetLabel}`), dry.r.out);
  assert.equal(dry.kicked, false, 'a dry run reloads nothing');

  // `--agents` reads the estate's desks, which the estate check guards.
  const agents = against(e, e.board, e.board, ['--restart', '--dry-run', '--agents']);
  assert.equal(agents.r.status, 0, agents.r.out);
  assert.match(agents.r.out, /^agents:$/m);

  const real = against(e, e.board, e.board, ['--restart', '--wait', '10']);
  assert.equal(real.r.status, 0, real.r.out);
  assert.match(real.r.out, /old pid: 4242/);
  assert.match(real.r.out, /new pid: 5555/);
  assert.equal(real.kicked, true, 'the supervisor was kickstarted');
});

test('--restart from the main checkout reloads a supervisor serving a linked worktree', () => {
  const e = boardEstate('wt-restart-main');
  const real = against(e, e.board, e.root, ['--restart', '--wait', '10']);
  assert.equal(real.r.status, 0, real.r.out);
  assert.equal(real.kicked, true);
});

test('--stop from the worktree its supervisor serves stops the estate agents, then unloads it', () => {
  // THE DESKS ARE THE REPOSITORY'S, NOT THE WORKTREE'S: the agent below lives
  // under M's desk root, and the run starts in W.
  const e = boardEstate('wt-stop');
  const desk = path.join(e.root, '.worktrees', 'feature-d');
  git(e.root, 'worktree', 'add', '-q', '-b', 'feature/d', desk);
  const sleeper = record(execFileSync('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${sleeper}\n`);
  const stopped = path.join(e.box, 'dispatch.stopped');
  const dispatch = path.join(e.root, 'skills', 'plot', 'scripts', 'plot-dispatch.sh');
  fs.writeFileSync(dispatch,
    `#!/usr/bin/env bash\necho "$*" >> '${stopped}'\nps -o command= -p ${sleeper} | grep -qx 'sleep 30' && kill ${sleeper} 2>/dev/null\nexit 0\n`);
  fs.chmodSync(dispatch, 0o755);
  const marker = armedMarker(e.board);
  const bin = stubUnload(e.box, { sticky: 1, workdir: e.board });
  try {
    const r = run(e.ctl, ['--stop', '--wait', '10'], e.board, e.guardBin, {
      HOME: fakeHome(e.box, { unit: true, label: e.fleetLabel }),
      PLOT_FLEET_LABEL: e.fleetLabel,
      PATH: withHarness(e.box, bin, e.guardBin, process.env.PATH),
    });
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.out, /not part of the estate|ANOTHER checkout/);
    assert.match(r.out, /feature\/d\s+signalled.*exited/s, r.out);
    assert.match(r.out, /supervisor unloaded/);
    assert.equal(fs.readFileSync(stopped, 'utf8').trim(), '--stop feature/d');
    assert.equal(fs.existsSync(marker), false, 'the start marker of the checkout that started the fleet is cleared');
  } finally {
    signalOwn(sleeper, 'SIGTERM', { command: 'sleep 30' });
    fs.rmSync(desk, { recursive: true, force: true });
  }
});

test('--stop from the main checkout unloads a supervisor serving a linked worktree', () => {
  const e = boardEstate('wt-stop-main');
  const bin = stubUnload(e.box, { sticky: 1, workdir: e.board });
  const r = run(e.ctl, ['--stop', '--wait', '10'], e.root, e.guardBin, {
    HOME: fakeHome(e.box, { unit: true, label: e.fleetLabel }),
    PLOT_FLEET_LABEL: e.fleetLabel,
    PATH: withHarness(e.box, bin, e.guardBin, process.env.PATH),
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /supervisor unloaded/);
});

test('--status from the worktree its supervisor serves reads the repository estate', () => {
  const e = boardEstate('wt-status');
  const { r } = against(e, e.board, e.board, ['--status']);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /not part of the estate/);
  assert.match(r.out, new RegExp(`^  serves:  THIS repository \\(${rx(e.board)}\\)$`, 'm'), r.out);
  assert.match(r.out, new RegExp(`desk-a|no fleet worktrees under ${rx(path.join(e.root, '.worktrees'))}`), 'the desks are read from the main checkout');
  assert.match(r.out, /^summary: /m);
});

test('--start names a supervisor serving a linked worktree as this repository, not as another checkout', () => {
  const e = boardEstate('wt-start');
  for (const cwd of [e.root, e.board]) {
    const { r } = against(e, e.board, cwd, ['--start']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /is already loaded, serving THIS repository/, r.out);
    assert.doesNotMatch(r.out, /ANOTHER checkout|not yours to stop/);
  }
});

test('--start under a configured label refuses beside a default-label supervisor serving a linked worktree', () => {
  const { r } = startAndReadLabel('label-default-worktree', {}, {
    plotConfig: CONFIGURED_LABEL,
    defaultLoaded: {
      workdir: (root: string) => {
        const board = path.join(path.dirname(root), 'board');
        git(root, 'worktree', 'add', '-q', '-b', 'board/served', board);
        return board;
      },
    },
    expectRefusal: true,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /'pm\.plot\.fleetd' is already loaded, serving THIS repository/, r.out);
});

// THE TWO READINGS AGREE. For every directory a job can name and every checkout
// the verbs can run from, the `serves:` line of `--status` and the outcome of
// `--restart --dry-run` come from one reading: restart proceeds exactly when
// the line says THIS repository.
const SERVES = {
  'the linked worktree': { at: (e: Estate) => e.board, word: 'THIS repository' },
  'the main checkout': { at: (e: Estate) => e.root, word: 'THIS repository' },
  'a desk': { at: (e: Estate) => e.desk, word: 'THIS repository' },
  'a directory inside the main checkout': { at: (e: Estate) => path.join(e.root, 'skills'), word: 'THIS repository' },
  'another repository': { at: (e: Estate) => e.foreign, word: 'ANOTHER checkout' },
  'a worktree of another repository': { at: (e: Estate) => e.foreignWt, word: 'ANOTHER checkout' },
  'a directory that is gone': { at: (e: Estate) => e.gone, word: 'ANOTHER checkout' },
  'no working directory': { at: () => null, word: 'cannot determine' },
};

test('--status and --restart agree on which jobs serve this repository, from every checkout', () => {
  const e = boardEstate('wt-agree');
  for (const [name, { at, word }] of Object.entries(SERVES)) {
    for (const [from, cwd] of [['the main checkout', e.root], ['a desk', e.desk], ['the linked worktree', e.board]]) {
      const where = `a job in ${name}, run from ${from}`;
      const status = against(e, at(e), cwd, ['--status']).r;
      const line = status.out.match(/^  serves:  (THIS repository|ANOTHER checkout|cannot determine)/m)?.[1];
      assert.equal(line, word, `${where}: --status said ${line}\n${status.out}`);
      const restart = against(e, at(e), cwd, ['--restart', '--dry-run']);
      const proceeds = word === 'THIS repository';
      assert.equal(restart.r.status, proceeds ? 0 : 1, `${where}: --restart --dry-run\n${restart.r.out}`);
      assert.equal(/would reload/.test(restart.r.out), proceeds, `${where}: --restart --dry-run\n${restart.r.out}`);
    }
  }
});

test('--restart and --stop still refuse a supervisor of another repository, and touch nothing', () => {
  const others: [string, (e: Estate) => string][] = [['another repository', (e) => e.foreign], ['a worktree of another repository', (e) => e.foreignWt]];
  for (const [name, workdir] of others) {
    const e = boardEstate(`wt-other-${name.replace(/\W+/g, '-')}`);
    for (const cwd of [e.root, e.desk]) {
      const restart = against(e, workdir(e), cwd, ['--restart', '--wait', '10']);
      assert.equal(restart.r.status, 1, restart.r.out);
      assert.match(restart.r.out, new RegExp(`serves ANOTHER checkout \\(${rx(workdir(e))}\\), not this repository`), restart.r.out);
      assert.equal(restart.kicked, false, `${name}: nothing was reloaded`);
    }
    const marker = armedMarker(e.root);
    const calls = holdLabel(e.box, e.guardBin, workdir(e));
    const stop = run(e.ctl, ['--stop'], e.root, e.guardBin, { HOME: fakeHome(e.box), PLOT_FLEET_LABEL: e.fleetLabel });
    assert.equal(stop.status, 1, stop.out);
    assert.match(stop.out, /serves ANOTHER checkout .*not this repository .* it was not unloaded/s, stop.out);
    assert.deepEqual(launchctlCalls(calls), [], `${name}: nothing was booted out`);
    assert.equal(fs.existsSync(marker), true, 'the start marker survives a refused stop');
  }
});

test('--restart refuses a job that names no working directory, and reloads nothing', () => {
  const e = boardEstate('wt-restart-unknown');
  const { r, kicked } = against(e, null, e.root, ['--restart', '--wait', '10']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /which checkout it serves cannot be determined/);
  assert.doesNotMatch(r.out, /THIS repository/);
  assert.equal(kicked, false);
});

test('a worktree the supervisor does not serve stays outside the estate', () => {
  // THE EXCEPTION IS ONE DIRECTORY WIDE. #1439: a scratch worktree of the
  // repository reached the main checkout's desks. The loaded job names W, so W
  // is in the estate; `stray` shares the git directory and is not.
  const e = boardEstate('wt-stray');
  for (const workdir of [e.root, e.board]) {
    for (const args of [['--stop'], ['--status'], ['--restart', '--dry-run', '--agents']]) {
      const { r, kicked } = against(e, workdir, e.stray, args);
      assert.equal(r.status, 3, `${args.join(' ')} against a job in ${workdir}\n${r.out}`);
      assert.match(r.out, new RegExp(`run from ${rx(e.stray)}, which is not part of the estate at ${rx(e.root)}`));
      assert.equal(kicked, false);
    }
  }
});

test('a job that names no working directory makes no worktree part of the estate', () => {
  // `cd ""` succeeds in bash and stays where it is, so an empty reading
  // compared as a path would match the very worktree the verb runs in.
  const e = boardEstate('wt-stray-unknown');
  for (const args of [['--stop'], ['--status']]) {
    const { r } = against(e, null, e.board, args);
    assert.equal(r.status, 3, `${args.join(' ')}\n${r.out}`);
    assert.match(r.out, /which is not part of the estate at/);
  }
});
