// A board role's run through the `agentRun` port: one run per role through the
// SDK path against the stand-in `claude`, the command runner's environment and
// bound, and the state file after the board stops.
//
// The SDK runs are real `query()` calls whose `claude` is
// `test/fixtures/fake-claude/claude`, put first on PATH. It logs the argv it
// was started with and the prompt it received, and hands back
// `FAKE_CLAUDE_OUTPUT`.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as spawnProcess, spawnSync } from 'node:child_process';

import { useSdkConnector, type BuildBoardOptions } from '../../src/server/board.js';
import { boardSdkConnector } from '../../src/server/sdk-runner.js';
import {
  boardRunsSettled,
  endHeldRuns,
  markBoardRun,
  parseRunMarker,
  processStartedAt,
  readRunState,
  startBoardRun,
  NO_EXIT_RECORD,
  STOPPED_RECORD,
  type BoardConfigReader,
} from '../../src/server/board-run.js';
import { rmTree } from '../helpers.mjs';
import { signalRecorded } from '../../../../test/reconcile/own-process.mjs';

const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
const FAKE_CLAUDE_DIR = path.resolve(__dirname, '../fixtures/fake-claude');

const made: string[] = [];
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-run-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'home'));
  vi.stubEnv('HOME', path.join(dir, 'home'));
  vi.stubEnv('PATH', `${FAKE_CLAUDE_DIR}:${process.env.PATH ?? ''}`);
  vi.stubEnv('PLOT_AGENT_SETTINGS', '');
  vi.stubEnv('FAKE_CLAUDE_LOG', path.join(dir, 'argv.log'));
  vi.stubEnv('FAKE_CLAUDE_PROMPT_LOG', path.join(dir, 'prompt.log'));
  useSdkConnector(boardSdkConnector);
});

afterEach(async () => {
  await boardRunsSettled();
  vi.unstubAllEnvs();
  while (made.length) {
    const d = made.pop();
    if (d) rmTree(d);
  }
});

const opts = (): BuildBoardOptions => ({ repoRoot: dir, scriptsDir: SCRIPTS });

/** A config reader answering `keys`, and the fallback for every other key. */
const config =
  (keys: Record<string, string>): BoardConfigReader =>
  (_o, key, fallback) =>
    keys[key] ?? fallback;

/** Starts one run to its end and answers its state file and log. */
const ran = async (spec: {
  role: string;
  fragment: string;
  runner?: 'sdk' | 'command';
  agentModels?: string;
  boundSeconds?: number;
  tree?: string;
}): Promise<{ state: string; log: string }> => {
  const logFile = path.join(dir, `${spec.role}.log`);
  const statePath = path.join(dir, `${spec.role}.state`);
  fs.writeFileSync(logFile, '', 'utf8');
  markBoardRun(statePath, logFile);
  await startBoardRun(opts(), {
    role: spec.role,
    fragmentKey: 'Role command',
    readCfg: config({
      'Role command': spec.fragment,
      'Agent runner': spec.runner ?? 'sdk',
      'Agent models': spec.agentModels ?? '',
    }),
    tree: spec.tree ?? dir,
    prompt: 'Read the prompt file and follow it.',
    env: { PLOT_UNATTENDED: '1' },
    logFile,
    statePath,
    boundSeconds: spec.boundSeconds,
  });
  await boardRunsSettled();
  return { state: fs.readFileSync(statePath, 'utf8'), log: fs.readFileSync(logFile, 'utf8') };
};

const argvOfLastStart = (): string[] => {
  const lines = fs.readFileSync(path.join(dir, 'argv.log'), 'utf8').trim().split('\n');
  return (JSON.parse(lines[lines.length - 1]!) as { argv: string[] }).argv;
};

const lastPrompt = (): string => {
  const lines = fs.readFileSync(path.join(dir, 'prompt.log'), 'utf8').trim().split('\n');
  return JSON.parse(lines[lines.length - 1]!) as string;
};

const modelOf = (argv: string[]): string | undefined => {
  const at = argv.indexOf('--model');
  return at >= 0 ? argv[at + 1] : argv.find((a) => a.startsWith('--model='))?.slice('--model='.length);
};

describe('one run per role through the SDK path', () => {
  const written = ['idea', 'reslice', 'story', 'brief', 'implement', 'interrogate'];
  const outcome = ['approve', 'deliver', 'auto-deliver'];

  for (const role of written) {
    it(`${role}: hands back the written path, on its fragment's model, with its own protocol`, async () => {
      fs.writeFileSync(path.join(dir, 'docs/plans/made.md'), '# made\n', 'utf8');
      vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ written: 'docs/plans/made.md', summary: `${role} wrote it` }));
      const got = await ran({ role, fragment: 'claude -p --model haiku' });
      assert.equal(got.state, '0', got.log);
      assert.equal(modelOf(argvOfLastStart()), 'haiku');
      assert.ok(!lastPrompt().includes('next: pushed'), 'a board role is told the worker protocol');
      assert.ok(lastPrompt().includes('{ written, summary }'));
    });
  }

  for (const role of outcome) {
    it(`${role}: hands back done as 0 and refused as 1 with the summary`, async () => {
      vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ outcome: 'done', summary: 'delivered' }));
      const done = await ran({ role, fragment: 'claude -p --model haiku' });
      assert.equal(done.state, '0', done.log);
      assert.ok(lastPrompt().includes('{ outcome, summary }'));
      assert.ok(!lastPrompt().includes('next: pushed'));

      vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ outcome: 'refused', summary: 'a branch is not merged' }));
      const refused = await ran({ role, fragment: 'claude -p --model haiku' });
      assert.equal(refused.state, '1');
      assert.match(refused.log, new RegExp(`the ${role} run refused: a branch is not merged`));
    });
  }
});

describe('the model a board role runs on', () => {
  it('is the fragment --model with no Agent models entry, and the entry where one names the role', async () => {
    fs.writeFileSync(path.join(dir, 'docs/plans/made.md'), '# made\n', 'utf8');
    vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ written: 'docs/plans/made.md', summary: '' }));
    await ran({ role: 'idea', fragment: 'claude -p --model sonnet' });
    assert.equal(modelOf(argvOfLastStart()), 'sonnet');
    await ran({ role: 'idea', fragment: 'claude -p --model sonnet', agentModels: 'idea = opus' });
    assert.equal(modelOf(argvOfLastStart()), 'opus');
  });
});

describe('a written path the route cannot trust is a failed run', () => {
  for (const [written, reason] of [
    ['docs/plans/missing.md', /written path does not exist: 'docs\/plans\/missing.md'/],
    ['../../etc/passwd', /written path was refused: .*resolves outside the repository/],
    ['/etc/passwd', /written path was refused: .*resolves outside the repository/],
    ['', /ended with no written hand-back|ended with no hand-back/],
  ] as const) {
    it(`refuses '${written}'`, async () => {
      vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ written, summary: '' }));
      const got = await ran({ role: 'idea', fragment: 'claude -p' });
      assert.equal(got.state, '1');
      assert.match(got.log, reason);
    });
  }

  it('resolves the path against the tree the role ran in, not the repository root', async () => {
    const tree = path.join(dir, 'idea-tree');
    fs.mkdirSync(path.join(tree, 'docs/plans'), { recursive: true });
    fs.writeFileSync(path.join(tree, 'docs/plans/in-tree.md'), '# in tree\n', 'utf8');
    vi.stubEnv('FAKE_CLAUDE_OUTPUT', JSON.stringify({ written: 'docs/plans/in-tree.md', summary: '' }));
    assert.equal((await ran({ role: 'idea', fragment: 'claude -p', tree })).state, '0');
    assert.equal(fs.existsSync(path.join(dir, 'docs/plans/in-tree.md')), false);
  });
});

describe('the command runner', () => {
  it('runs a board role with the background gate set', async () => {
    const got = await ran({
      role: 'idea',
      runner: 'command',
      fragment: `sh -c 'printf "bg=%s\\n" "$CLAUDE_CODE_DISABLE_BACKGROUND_TASKS"' _`,
    });
    assert.equal(got.state, '0', got.log);
    assert.match(got.log, /bg=1/);
  });

  it('records a non-zero exit as the run not starting, naming the status', async () => {
    const got = await ran({ role: 'idea', runner: 'command', fragment: 'sh -c "exit 3" _' });
    assert.equal(got.state, '1');
    assert.match(got.log, /the idea run did not start: the command exited with status 3/);
  });

  it('records 124 for a run ended on its bound', async () => {
    const got = await ran({ role: 'implement', runner: 'command', fragment: "sh -c 'sleep 30' _", boundSeconds: 1 });
    assert.equal(got.state, '124');
    assert.match(got.log, /the implement run was ended at its time bound/);
  });
});

describe('a process without the SDK connector', () => {
  it('refuses a role on the SDK runner, naming why', async () => {
    useSdkConnector(undefined);
    const got = await ran({ role: 'brief', fragment: 'claude -p' });
    assert.equal(got.state, '1');
    assert.match(got.log, /does not carry the SDK runner/);
  });
});

describe('the state file after the board stops', () => {
  it('writes the board exit code into every run it still holds', async () => {
    const logFile = path.join(dir, 'held.log');
    const statePath = path.join(dir, 'held.state');
    const pidFile = path.join(dir, 'held.pid');
    fs.writeFileSync(logFile, '', 'utf8');
    markBoardRun(statePath, logFile);
    assert.equal(readRunState(statePath, logFile).state, 'running');
    await startBoardRun(opts(), {
      role: 'idea',
      fragmentKey: 'Role command',
      readCfg: config({ 'Role command': `sh -c 'echo $$ > "${pidFile}"; exec sleep 30' _`, 'Agent runner': 'command' }),
      tree: dir,
      prompt: 'p',
      env: {},
      logFile,
      statePath,
    });

    endHeldRuns(143);
    assert.equal(fs.readFileSync(statePath, 'utf8'), '143');
    assert.match(fs.readFileSync(logFile, 'utf8'), /the board exited with code 143 before the run ended/);
    assert.equal(readRunState(statePath, logFile).state, 'failed');

    // The real exit listener of the adapter ends the child with the process;
    // here the process lives on, so the test ends it by the pid it recorded.
    // The shell creates the pid file before it writes the pid and before
    // `exec sleep` replaces it, so the test retries until the signal is sent.
    let killed = false;
    for (let i = 0; i < 200 && !killed; i++) {
      killed = signalRecorded(pidFile, 'SIGKILL', { command: 'sleep' });
      if (!killed) await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(killed, `the held run's sleep was never signalled (pid file: ${fs.existsSync(pidFile) ? 'present' : 'missing'})`);
    await boardRunsSettled();
  });

  it('reads a running marker whose board is gone as failed, not running forever', () => {
    const logFile = path.join(dir, 'gone.log');
    const statePath = path.join(dir, 'gone.state');
    fs.writeFileSync(logFile, '', 'utf8');
    // A live process that is not this one reads running.
    fs.writeFileSync(statePath, `running ${process.ppid}`, 'utf8');
    assert.equal(readRunState(statePath, logFile).state, 'running');
    // 2^22 + 1 exceeds the pid range on macOS and Linux defaults.
    fs.writeFileSync(statePath, 'running 4194305', 'utf8');
    assert.deepEqual(readRunState(statePath, logFile), { state: 'failed', recorded: STOPPED_RECORD });
    // This board's own pid on a run it does not hold: a marker from before a
    // restart that reused the pid.
    fs.writeFileSync(statePath, `running ${process.pid}`, 'utf8');
    assert.equal(readRunState(statePath, logFile).state, 'failed');
  });

  it('reads a live pid that started after the record as failed — a reused pid', () => {
    const logFile = path.join(dir, 'recycled.log');
    const statePath = path.join(dir, 'recycled.state');
    fs.writeFileSync(logFile, '', 'utf8');
    const recordedAt = 1_000_000_000_000;
    fs.writeFileSync(statePath, `running ${process.ppid} ${recordedAt}`, 'utf8');
    // The pid is alive; only its start time differs from the record.
    assert.deepEqual(readRunState(statePath, logFile, () => recordedAt + 60_000), {
      state: 'failed',
      recorded: STOPPED_RECORD,
    });
    assert.equal(readRunState(statePath, logFile, () => recordedAt + 1000).state, 'running');
    // An earlier start is the recorded process read through another clock, never a reused pid.
    assert.equal(readRunState(statePath, logFile, () => recordedAt - 60_000).state, 'running');
    // No second signal (non-Linux): the pid check alone decides, as before.
    assert.equal(readRunState(statePath, logFile, () => null).state, 'running');
  });

  it('records the start time of this process in the marker, from the source the reader compares', () => {
    const logFile = path.join(dir, 'stamped.log');
    const statePath = path.join(dir, 'stamped.state');
    fs.writeFileSync(logFile, '', 'utf8');
    markBoardRun(statePath, logFile);
    const marker = parseRunMarker(fs.readFileSync(statePath, 'utf8'));
    assert.equal(marker?.pid, process.pid);
    const fromProc = processStartedAt(process.pid);
    if (fromProc !== null) {
      assert.equal(marker?.startedAt, fromProc);
    } else {
      assert.ok(Math.abs((marker?.startedAt ?? 0) - (Date.now() - process.uptime() * 1000)) < 5000);
    }
  });

  it('signalRecorded refuses a pid file whose pid was reused by another process — raw process.kill would not', async () => {
    const pidFile = path.join(dir, 'reused.pid');
    // Stands in for "the pid was reused": a real, alive, unrelated process
    // (not `sleep`) whose pid file's mtime is backdated past SKEW_MS.
    const impostor = spawnProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      fs.writeFileSync(pidFile, String(impostor.pid));
      const past = new Date(Date.now() - 20_000);
      fs.utimesSync(pidFile, past, past);
      // The old code was `process.kill(Number(fs.readFileSync(pidFile, 'utf8').trim()), 'SIGKILL')`
      // — it would have ended this process unconditionally.
      const sent = signalRecorded(pidFile, 'SIGKILL', { command: 'sleep' });
      assert.equal(sent, false, 'signalRecorded must not have signalled a reused pid');
      assert.doesNotThrow(() => process.kill(impostor.pid!, 0), 'the impostor must still be alive');
    } finally {
      impostor.kill('SIGKILL');
    }
  });
});

describe('parseRunMarker', () => {
  it('reads a marker with and without a start time', () => {
    assert.deepEqual(parseRunMarker('running 42 1700000000000'), { pid: 42, startedAt: 1_700_000_000_000, detached: false });
    assert.deepEqual(parseRunMarker('running 42\n'), { pid: 42, startedAt: null, detached: false });
    assert.deepEqual(parseRunMarker('running 42 1700000000000 detached'), {
      pid: 42,
      startedAt: 1_700_000_000_000,
      detached: true,
    });
  });

  it('reads an exit code, an empty file and other text as no marker', () => {
    assert.equal(parseRunMarker('0'), null);
    assert.equal(parseRunMarker(''), null);
    assert.equal(parseRunMarker('running'), null);
    assert.equal(parseRunMarker('running 42 later'), null);
  });
});

describe('a detached run on the command runner', () => {
  /** The pids from `pid` up to the root, read through `ps` as `plot-boardctl.sh` walks them. */
  const ancestors = (pid: number): number[] => {
    const chain: number[] = [];
    for (let p = pid, hops = 0; p > 1 && hops < 20; hops++) {
      const parent = Number(spawnSync('ps', ['-o', 'ppid=', '-p', String(p)], { encoding: 'utf8' }).stdout.trim());
      if (!Number.isInteger(parent) || parent < 1) break;
      chain.push(parent);
      p = parent;
    }
    return chain;
  };
  const waitFor = async (done: () => boolean, ms = 10_000): Promise<void> => {
    for (const end = Date.now() + ms; Date.now() < end && !done(); ) await new Promise((r) => setTimeout(r, 50));
  };

  it('has a parent outside the board, and books its exit code after a board stop', async () => {
    const logFile = path.join(dir, 'idea.log');
    const statePath = path.join(dir, 'idea.state');
    fs.writeFileSync(logFile, '', 'utf8');
    markBoardRun(statePath, logFile);
    let started = 0;
    await startBoardRun(opts(), {
      role: 'idea',
      fragmentKey: 'Role command',
      readCfg: config({ 'Role command': 'echo ran; sleep 1; exit 3 #', 'Agent runner': 'command' }),
      tree: dir,
      prompt: 'ignored',
      env: { PLOT_UNATTENDED: '1' },
      logFile,
      statePath,
      detached: { alsoState: [] },
      onDetached: (pid) => {
        started = pid;
      },
    });
    assert.ok(started > 0, 'the run reports its own pid');
    const marker = parseRunMarker(fs.readFileSync(statePath, 'utf8'));
    assert.equal(marker?.pid, started);
    assert.equal(marker?.detached, true);
    assert.notEqual(started, process.pid);
    assert.deepEqual(readRunState(statePath, logFile), { state: 'running', recorded: '' });
    assert.ok(!ancestors(started).includes(process.pid), 'the run is not a descendant of the board');

    // What the board's exit listener does on a stop: it must leave this file alone.
    endHeldRuns(143);
    await waitFor(() => /^\d+$/.test(fs.readFileSync(statePath, 'utf8').trim()));
    assert.equal(fs.readFileSync(statePath, 'utf8').trim(), '3');
    assert.deepEqual(readRunState(statePath, logFile), { state: 'failed', recorded: '3' });
    assert.ok(fs.readFileSync(logFile, 'utf8').includes('ran'));
    assert.ok(!fs.readFileSync(logFile, 'utf8').includes('the board exited'));
  });

  it('reads a run killed before it recorded an exit as failed with its own reason', async () => {
    const logFile = path.join(dir, 'idea.log');
    const statePath = path.join(dir, 'idea.state');
    fs.writeFileSync(logFile, '', 'utf8');
    markBoardRun(statePath, logFile);
    let started = 0;
    await startBoardRun(opts(), {
      role: 'idea',
      fragmentKey: 'Role command',
      readCfg: config({ 'Role command': 'sleep 30.17 #', 'Agent runner': 'command' }),
      tree: dir,
      prompt: 'ignored',
      env: {},
      logFile,
      statePath,
      detached: { alsoState: [] },
      onDetached: (pid) => {
        started = pid;
      },
    });
    process.kill(started, 'SIGKILL');
    await waitFor(() => readRunState(statePath, logFile).state === 'failed');
    assert.deepEqual(readRunState(statePath, logFile), { state: 'failed', recorded: NO_EXIT_RECORD });
    spawnSync('pkill', ['-f', 'sleep 30.17']);
  });
});

describe('a detached run that exits 0', () => {
  const waitFor = async (done: () => boolean, ms = 10_000): Promise<void> => {
    for (const end = Date.now() + ms; Date.now() < end && !done(); ) await new Promise((r) => setTimeout(r, 50));
  };
  /** Starts a detached `idea` run that prints `output` and exits 0; resolves with its state file and log once it records a code. */
  const ranPrinting = async (output: string): Promise<{ state: string; log: string; read: ReturnType<typeof readRunState> }> => {
    const logFile = path.join(dir, 'idea.log');
    const statePath = path.join(dir, 'idea.state');
    const printed = path.join(dir, 'printed.txt');
    fs.writeFileSync(printed, `${output}\n`, 'utf8');
    fs.writeFileSync(logFile, 'Background tasks still running after 600s; terminating. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.\n', 'utf8');
    markBoardRun(statePath, logFile);
    await startBoardRun(opts(), {
      role: 'idea',
      fragmentKey: 'Role command',
      readCfg: config({ 'Role command': `cat '${printed}'; exit 0 #`, 'Agent runner': 'command' }),
      tree: dir,
      prompt: 'ignored',
      env: {},
      logFile,
      statePath,
      detached: { alsoState: [] },
    });
    await waitFor(() => /^\d+$/.test(fs.readFileSync(statePath, 'utf8').trim()));
    return {
      state: fs.readFileSync(statePath, 'utf8').trim(),
      log: fs.readFileSync(logFile, 'utf8'),
      read: readRunState(statePath, logFile),
    };
  };

  it('records 1 with the usage-limit reason when its last line is a usage-limit line', async () => {
    const run = await ranPrinting("You've hit your session limit · resets 5:20pm (Europe/Zurich)");
    assert.equal(run.state, '1');
    assert.equal(run.read.state, 'failed');
    assert.match(run.log, /the idea run stopped at the account's usage limit/);
  });

  it('records 1 with the dropped-work reason when its turn ends waiting on background work', async () => {
    const run = await ranPrinting("I'll pause further polling and wait for the Monitor's notification before taking the next action.");
    assert.equal(run.state, '1');
    assert.equal(run.read.state, 'failed');
    assert.match(run.log, /the idea run ended with its background work dropped/);
  });

  it('records 0 and appends no reason for a finished turn, whatever an earlier run left in the log', async () => {
    const run = await ranPrinting('Wrote docs/ideas/one.md.');
    assert.equal(run.state, '0');
    assert.deepEqual(run.read, { state: 'done', recorded: '0' });
    assert.doesNotMatch(run.log, /the idea run/);
  });
});
