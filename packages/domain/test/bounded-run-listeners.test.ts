// A finished bounded run leaves the process's listener counts where they were.
//
// `boundedRunProcess` adds an `'exit'` listener per run and removes it in
// `finish`. It prepends one listener per ending signal (SIGTERM, SIGINT,
// SIGHUP) on the first run in the process and keeps it, so a second run adds
// none.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { boundedRunProcess } from '../src/adapters/bounded-run/bounded-run-process.js';

const dir = mkdtempSync(join(tmpdir(), 'bounded-run-listeners-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const processes = { childrenOf: async () => ({ ok: true as const, value: [] }) };
const EVENTS = ['exit', 'SIGTERM', 'SIGINT', 'SIGHUP'] as const;

const counts = (): Record<string, number> =>
  Object.fromEntries(EVENTS.map((event) => [event, process.listenerCount(event)]));

const runOnce = async (): Promise<void> => {
  const result = await boundedRunProcess(processes).run('bash', ['-c', 'true'], { cwd: dir, boundSeconds: 5, outFile: join(dir, 'out') });
  expect(result.ok).toBe(true);
};

describe('a finished bounded run', () => {
  it('removes its exit listener', async () => {
    const before = process.listenerCount('exit');
    await runOnce();
    expect(process.listenerCount('exit')).toBe(before);
  });

  it('leaves the exit, SIGTERM, SIGINT and SIGHUP counts equal to the counts before it', async () => {
    await runOnce();
    const before = counts();
    await runOnce();
    expect(counts()).toEqual(before);
  });
});
