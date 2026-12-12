import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { describe, it, expect, vi } from 'vitest';

import {
  asJson,
  asJsonLines,
  asLines,
  asText,
  KILL_GRACE_MS,
  killGroup,
  resultOf,
  runProcess,
  runScript,
  type ScriptRun,
} from '../src/adapters/run-script.ts';

/**
 * The exit-code contract, asserted in the one place it is written.
 *
 * Every other adapter delegates here, so these assertions are what stop exit 3
 * and exit 4 from collapsing into each other — a collapse that turns a
 * permanent configuration fact into a transient incident.
 */

const run = (code: number, stdout = ''): ScriptRun => ({ code, stdout, stderr: '' });

describe('the exit code is the result type', () => {
  it('reads exit 0 as answered', () => {
    expect(resultOf(run(0, '7'), Number)).toEqual({ ok: true, value: 7 });
  });

  it('reads an empty payload on exit 0 as an answer', () => {
    // `NONE` is a payload. A branch with no PR and a host that could not be
    // asked are different facts, and only the second is a failure.
    expect(resultOf(run(0, ''), asLines)).toEqual({ ok: true, value: [] });
  });

  it('reads exit 1 as failed', () => {
    expect(resultOf(run(1), asText)).toEqual({ ok: false, why: 'failed' });
  });

  it('reads exit 3 as failed — asked, and it broke', () => {
    expect(resultOf(run(3), asText)).toEqual({ ok: false, why: 'failed' });
  });

  it('reads exit 4 as unaskable — this source has no answer at all', () => {
    expect(resultOf(run(4), asText)).toEqual({ ok: false, why: 'unaskable' });
  });

  it('keeps 3 and 4 apart', () => {
    // The whole reason the mapping is written once. An expired token will
    // succeed once somebody logs in; a Bitbucket repo with no tracker never
    // will, and a caller told to retry it retries forever.
    expect(resultOf(run(3), asText)).not.toEqual(resultOf(run(4), asText));
  });

  it('reads an unrecognised exit code as failed, never as unaskable', () => {
    // Guessing `unaskable` would turn a broken call into a confident
    // "there is none" — wrong in the reassuring direction.
    expect(resultOf(run(2), asText)).toEqual({ ok: false, why: 'failed' });
    expect(resultOf(run(127), asText)).toEqual({ ok: false, why: 'failed' });
  });

  it('reads malformed output on exit 0 as failed, not unaskable', () => {
    // The script was asked and answered nonsense: that is a break, and a
    // caller must keep retrying it rather than give the source up.
    expect(resultOf(run(0, 'not json'), asJson)).toEqual({ ok: false, why: 'failed' });
  });
});

describe('a process reports its exit code rather than throwing', () => {
  it('answers a command that succeeded', async () => {
    const result = await runScript('bash', ['-c', 'echo hello'], asText);
    expect(result).toEqual({ ok: true, value: 'hello' });
  });

  it('does not reject when the command exits non-zero', async () => {
    // `execFile` rejects on ANY non-zero exit, which would deliver 1, 3 and 4
    // as one indistinguishable Error — the collapse above, arriving through
    // the runtime instead of through a copied line.
    await expect(runProcess('bash', ['-c', 'exit 4'])).resolves.toMatchObject({ code: 4 });
    await expect(runProcess('bash', ['-c', 'exit 3'])).resolves.toMatchObject({ code: 3 });
  });

  it('maps a real exit 4 through to unaskable', async () => {
    const result = await runScript('bash', ['-c', 'exit 4'], asText);
    expect(result).toEqual({ ok: false, why: 'unaskable' });
  });

  it('reports a command that could not be started as failed', async () => {
    const result = await runScript('plot-no-such-binary-xyz', [], asText);
    expect(result.ok).toBe(false);
  });

  it('keeps stderr apart from stdout', async () => {
    const finished = await runProcess('bash', ['-c', 'echo out; echo err >&2']);
    expect(finished.stdout.trim()).toBe('out');
    expect(finished.stderr.trim()).toBe('err');
  });
});

describe('a process environment', () => {
  it('merges env over the current process environment by default', async () => {
    const run = await runProcess(process.execPath, ['-e', 'process.stdout.write(String(process.env.PATH !== undefined) + process.env.PLOT_X)'], { env: { PLOT_X: 'y' } });
    expect(run.stdout).toBe('truey');
  });

  it('runs with env alone where inheritEnv is false', async () => {
    const run = await runProcess(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(Object.keys(process.env).sort()))'], {
      env: { PLOT_X: 'y' },
      inheritEnv: false,
    });
    expect(JSON.parse(run.stdout).filter((k: string) => !k.startsWith('__CF'))).toEqual(['PLOT_X']);
  });
});

describe('the parsers read what the scripts print', () => {
  it('reads one JSON document', () => {
    expect(asJson<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });

  it('reads JSON lines, ignoring blank ones', () => {
    expect(asJsonLines<{ n: number }>('{"n":1}\n\n{"n":2}\n')).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('reads plain lines, dropping empties', () => {
    expect(asLines('a\n\n b \n')).toEqual(['a', 'b']);
  });

  it('trims one line of text', () => {
    expect(asText('  main \n')).toBe('main');
  });
});

describe('a timeout ends the whole process group (#1084)', () => {
  // The script starts a child that would outlive it, prints the child's pid,
  // then waits on it, as `plot-fleet-scan.sh` waits on `plot-host.sh`.
  const SCRIPT = 'sleep 30 & echo $!; wait';

  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 300));

  it('leaves no child running after runProcess times out', async () => {
    const started = Date.now();
    const run = await runProcess('bash', ['-c', `${SCRIPT}`], { timeoutMs: 500 });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(run.code).not.toBe(0);
    const child = Number(run.stdout.trim());
    expect(child).toBeGreaterThan(0);
    await settle();
    expect(alive(child)).toBe(false);
  });

  it('marks a run ended by the timeout as interrupted', async () => {
    const run = await runProcess('bash', ['-c', 'echo summary; sleep 30'], { timeoutMs: 500 });
    expect(run.code).toBe(1);
    expect(run.interrupted).toBe('timeout');
    expect(run.stdout).toBe('summary\n');
  });

  it('marks a run ended by a signal as interrupted', async () => {
    const run = await runProcess('bash', ['-c', 'kill -TERM $$'], { timeoutMs: 5_000 });
    expect(run.code).toBe(1);
    expect(run.interrupted).toBe('signal');
  });

  it('leaves a run that exits 1 on its own unmarked', async () => {
    const run = await runProcess('bash', ['-c', 'exit 1'], { timeoutMs: 5_000 });
    expect(run.code).toBe(1);
    expect(run.interrupted).toBeUndefined();
  });

  it('leaves a child started by a script that exits on its own', async () => {
    // A plain non-zero exit is not a timeout: a script may start work that is
    // meant to outlive it, and the group is left alone.
    const run = await runProcess('bash', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!; exit 3'], { timeoutMs: 5_000 });
    expect(run.code).toBe(3);
    const child = Number(run.stdout.trim());
    try {
      expect(alive(child)).toBe(true);
    } finally {
      process.kill(child, 'SIGKILL');
    }
  });
});

describe('a timeout sends TERM before KILL', () => {
  const PLOT_TMP = resolve(__dirname, '../../../skills/plot/scripts/plot-tmp.sh');

  const exited = (child: ChildProcess): Promise<NodeJS.Signals | null> =>
    new Promise((done) => child.once('exit', (_code, signal) => done(signal)));

  /**
   * Rejects with `message` when `pending` has not settled after `ms`, so a
   * signal that never arrives fails the test inside its `finally` block
   * instead of at vitest's own timeout, which skips it (#1594).
   */
  const withinMs = <T>(pending: Promise<T>, ms: number, message: string): Promise<T> => {
    let timer: NodeJS.Timeout;
    const bound = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${message} within ${ms}ms`)), ms);
    });
    return Promise.race([pending, bound]).finally(() => clearTimeout(timer));
  };

  /**
   * Reads whole lines from a stream. A line resolves only once its newline has
   * arrived, so a `data` chunk that ends mid-line never yields a partial pid.
   */
  const lineReader = (stream: Readable): (() => Promise<string>) => {
    let buffered = '';
    let wake: (() => void) | undefined;
    stream.on('data', (chunk: Buffer) => {
      buffered += chunk.toString();
      wake?.();
    });
    return () =>
      new Promise((done) => {
        const take = (): boolean => {
          const at = buffered.indexOf('\n');
          if (at === -1) return false;
          const line = buffered.slice(0, at);
          buffered = buffered.slice(at + 1);
          wake = undefined;
          done(line);
          return true;
        };
        if (!take()) wake = take;
      });
  };

  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const gone = async (pid: number): Promise<void> => {
    const deadline = Date.now() + 10_000;
    while (alive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  };

  it('waits five seconds between TERM and KILL by default', () => {
    expect(KILL_GRACE_MS).toBe(5_000);
  });

  it('ends a group that exits on TERM by TERM, and the later KILL finds no group', async () => {
    const child = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
    const kill = vi.spyOn(process, 'kill');
    try {
      const ended = exited(child);
      killGroup(child, 100);
      expect(await ended).toBe('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
      expect(kill.mock.calls).toEqual([
        [-child.pid!, 'SIGTERM'],
        [-child.pid!, 'SIGKILL'],
      ]);
    } finally {
      kill.mockRestore();
    }
  });

  it('sends KILL to a child that ignores TERM after its leader exited on TERM (#1084)', async () => {
    // `gone()` polls for up to 10s after the 2s grace; vitest's 5s default
    // would fire first and skip the `finally` block that cleans up the
    // straggler.
    //
    // The straggler reports surviving TERM itself: its trap prints a line and
    // the loop goes on. Reading that line proves it outlived TERM without
    // asking `kill -0` after the leader's exit event, which under load arrives
    // after the KILL (#1571). Its `sleep` does not ignore TERM, so only the
    // straggler's shell survives it.
    const leader = spawn(
      'bash',
      ['-c', `sh -c 'trap "echo survived TERM" TERM; echo ready; while :; do sleep 1; done' & echo $!; wait`],
      { detached: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    // The pid and 'ready' lines share one stdout.
    const nextLine = lineReader(leader.stdout);
    const straggler = Number(await nextLine());
    await nextLine(); // 'ready': the straggler's trap is installed.
    try {
      const ended = exited(leader);
      const survived = nextLine();
      // 2s: the straggler's `sleep` must die and its trap run before the KILL.
      killGroup(leader, 2_000);
      expect(await ended).toBe('SIGTERM');
      expect(await withinMs(survived, 8_000, 'the straggler never reported surviving TERM')).toBe('survived TERM');
      await gone(straggler);
      expect(alive(straggler)).toBe(false);
    } finally {
      if (alive(straggler)) process.kill(-leader.pid!, 'SIGKILL');
    }
  }, 20_000);

  it('sends KILL to a group that ignores TERM once the grace has passed', async () => {
    // An ignored signal stays ignored across `exec`, so `sleep` ignores TERM too.
    const child = spawn('sh', ['-c', 'trap "" TERM; echo ready; sleep 30'], {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    await new Promise((done) => child.stdout.once('data', done));
    const ended = exited(child);
    killGroup(child, 100);
    expect(await ended).toBe('SIGKILL');
  });

  it('signals the child alone when the group cannot be signalled', async () => {
    const kill = vi.fn();
    const child = { pid: 99_999_999, kill, once: vi.fn() } as unknown as ChildProcess;
    killGroup(child, 10);
    expect(kill).toHaveBeenCalledWith('SIGTERM');
    await new Promise((r) => setTimeout(r, 100));
    expect(kill).toHaveBeenLastCalledWith('SIGKILL');
  });

  it('does nothing for a child that never started', () => {
    expect(() => killGroup({ pid: undefined } as unknown as ChildProcess)).not.toThrow();
  });

  it('lets a script ended by TERM remove the temp paths it registered', async () => {
    // `gone()` polls for up to 10s after the grace; vitest's 5s default would
    // fire first. The test ends the group once the script has printed its pid
    // and directory, so no timer races the sourcing and the `mktemp` (#1544);
    // that `runProcess` sends TERM on a timeout is asserted above. The `sleep`
    // starts before the line is printed: a TERM that landed before the fork
    // would leave a `sleep` that outlives it and holds the trap for 30s.
    const tmp = mkdtempSync(join(tmpdir(), 'plot-kill-term-'));
    const child = spawn(
      'bash',
      ['-c', `source "${PLOT_TMP}"; plot_tmpdir work probe; sleep 30 & echo "$$ $work"; wait`],
      { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, TMPDIR: tmp } },
    );
    try {
      const [pid, work] = (await lineReader(child.stdout)()).split(' ');
      expect(work.startsWith(tmp)).toBe(true);
      killGroup(child);
      await gone(Number(pid));
      expect(alive(Number(pid))).toBe(false);
      expect(existsSync(work)).toBe(false);
    } finally {
      if (child.pid !== undefined && alive(child.pid)) process.kill(-child.pid, 'SIGKILL');
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 20_000);
});
