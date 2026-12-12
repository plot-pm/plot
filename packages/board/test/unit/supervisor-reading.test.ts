import { describe, it, expect } from 'vitest';
import type { Scripts } from '@plot-pm/domain';
import type { BuildBoardOptions } from '../../src/server/board.ts';
import { readSupervisor } from '../../src/server/supervisor-reading.ts';

/**
 * The tick age travels on the `summary:` line only. The prose above it prints
 * `last tick: <N>s ago`, and a loose match would read a value out of that
 * sentence.
 */

const opts = { repoRoot: '/nonexistent', scriptsDir: '/nonexistent' } as unknown as BuildBoardOptions;

const answering = (stdout: string, code = 0): Scripts =>
  ({ awaited: async () => ({ stdout, stderr: '', code }) }) as unknown as Scripts;

const RUNNING = 'supervisor: running (pid 3260) — com.plot-pm.fleetd\n  last tick: 5s ago (a busy tick writes at most every 60 s)\n';

describe('readSupervisor — the tick age', () => {
  it('reads tick_age off the summary line, not the prose', async () => {
    const run = await readSupervisor(
      opts,
      answering(`${RUNNING}summary: agents=0 supervisor=up install=running tick_age=90061\n`),
    );
    expect(run.tickAgeSeconds).toBe(90061);
    expect(run.install).toBe('running');
  });

  it('reads no summary field as absent, whatever the prose says', async () => {
    const run = await readSupervisor(opts, answering(`${RUNNING}summary: agents=0 supervisor=up install=running\n`));
    expect(run.tickAgeSeconds).toBeUndefined();
  });

  it('reads an empty or non-numeric value as absent, never as 0', async () => {
    for (const value of ['', 'abc', '-5', '1.5']) {
      const run = await readSupervisor(
        opts,
        answering(`summary: agents=0 supervisor=up install=running tick_age=${value}\n`),
      );
      expect(run.tickAgeSeconds).toBeUndefined();
    }
  });

  it('reads nothing when the run printed no summary line', async () => {
    const run = await readSupervisor(opts, answering('tick_age=90061\n', 1));
    expect(run.summarised).toBe(false);
    expect(run.tickAgeSeconds).toBeUndefined();
  });
});

describe('readSupervisor — a run cut short at the time limit', () => {
  const cut = (stdout: string): Scripts =>
    ({ awaited: async () => ({ stdout, stderr: '', code: 1, interrupted: 'timeout' }) }) as unknown as Scripts;

  it('reports the cut and the summary line it printed', async () => {
    const run = await readSupervisor(opts, cut(`${RUNNING}summary: agents_running=3 supervisor=up install=running tick_age=9\n`));
    expect(run.interrupted).toBe(true);
    expect(run.supervisor).toBe('up');
    expect(run.summarised).toBe(true);
  });

  it('reports a run that ended on its own as not interrupted', async () => {
    const run = await readSupervisor(opts, answering('summary: agents_running=0 supervisor=down install=none\n', 1));
    expect(run.interrupted).toBe(false);
    expect(run.supervisor).toBe('down');
  });
});
