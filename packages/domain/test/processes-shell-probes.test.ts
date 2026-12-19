import { spawn, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

import { parseEtime, processesShell } from '../src/adapters/processes/processes-shell.ts';
import { shellContext } from '../src/adapters/scripts.ts';

const processes = processesShell(shellContext(process.cwd()));

/** A pid no process holds: one that just exited. */
const deadPid = (): number => {
  const run = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
  return Number(run.stdout);
};

describe('parseEtime', () => {
  it('reads the three shapes ps prints', () => {
    expect(parseEtime('01:05')).toBe(65);
    expect(parseEtime(' 02:01:05\n')).toBe(7_265);
    expect(parseEtime('3-02:01:05')).toBe(266_465);
  });

  it('answers null for empty output and an unknown shape', () => {
    expect(parseEtime('')).toBeNull();
    expect(parseEtime('  \n')).toBeNull();
    expect(parseEtime('5 minutes')).toBeNull();
  });
});

describe('processesShell probes', () => {
  it('lists a child of a live process, and none for a dead pid', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'ignore' });
    try {
      const listed = await processes.childrenOf(process.pid);
      expect(listed.ok && listed.value).toContain(child.pid);
      expect(await processes.childrenOf(deadPid())).toEqual({ ok: true, value: [] });
    } finally {
      child.kill();
    }
  });

  it('reads the start time of this process, and fails for a dead pid', async () => {
    const started = await processes.startedAt(process.pid);
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.value).toBeLessThanOrEqual(Date.now());
    expect((await processes.startedAt(deadPid())).ok).toBe(false);
  });

  it('reads the uptime of this process, null for a dead pid, and refuses a pid at or below zero', async () => {
    const up = await processes.uptimeSeconds(process.pid);
    expect(up.ok && typeof up.value).toBe('number');
    expect(await processes.uptimeSeconds(deadPid())).toEqual({ ok: true, value: null });
    expect(await processes.uptimeSeconds(0)).toEqual({ ok: true, value: null });
    expect(await processes.uptimeSeconds(1.5)).toEqual({ ok: true, value: null });
  });
});
