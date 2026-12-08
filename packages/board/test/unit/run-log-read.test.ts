// The board's read of the run log: one stat per /api/fleet build, one parse per change of the file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { AgentRowSchema, type AgentRow } from '../../src/contract/schema.js';
import { runLogCache, runLogPathOf, withNobody } from '../../src/server/run-log-read.js';
import { fileStatKey } from '../../src/server/stat-cache.js';
import { removeTree } from '../rm-tree.mjs';

const HEAD = 'a'.repeat(40);
const made: string[] = [];
const tmp = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-run-log-read-'));
  made.push(dir);
  return dir;
};
afterEach(() => { for (const dir of made.splice(0)) removeTree(dir); });

const nobodyLine = (cause: string, at = '2026-12-08T10:00:00Z'): RunLogLine => ({
  plan: '2026-12-05-handoffs', branch: 'feature/x', pr: '12', head: HEAD, step: 'nobody', outcome: `sent: ${cause}`, at,
});

/** The file adapter over `home`, counting each read it is asked for. */
const counted = (home: string): { log: RunLog; reads: () => number } => {
  const file = runLogFile({ home });
  let reads = 0;
  return { log: { read: () => { reads++; return file.read(); }, append: (l) => file.append(l) }, reads: () => reads };
};

const row = (over: Partial<AgentRow> = {}): AgentRow => AgentRowSchema.parse({
  repo: 'plot', branch: 'feature/x', plan: 'a-plan', planFile: '2026-08-20-a-plan.md',
  wave: 'w', state: 'open', phase: 'Development', planState: 'approved', group: 'waiting-on-you',
  ageMinutes: 30, note: '', pr: { number: 12, url: 'https://host/pull/12', state: 'conflicts', headSha: HEAD }, ...over,
});

describe('the run log read', () => {
  it('parses an unchanged run-log.tsv once over two builds, and again when it changes', async () => {
    const home = tmp();
    const file = runLogFile({ home });
    await file.append(nobodyLine('ci-red-attempts-spent'));
    const { log, reads } = counted(home);
    const cache = runLogCache(() => fileStatKey(path.join(home, 'run-log.tsv')), log);

    const first = await cache.get();
    const second = await cache.get();
    expect(reads()).toBe(1);
    expect(second).toBe(first);
    expect(first).toEqual([nobodyLine('ci-red-attempts-spent')]);

    await file.append(nobodyLine('role-files-failed', '2026-12-08T11:00:00Z'));
    const third = await cache.get();
    expect(reads()).toBe(2);
    expect(third).toHaveLength(2);
  });

  it('drops a torn line through the file adapter rather than reading it', async () => {
    const home = tmp();
    fs.writeFileSync(path.join(home, 'run-log.tsv'), 'torn\tline\n');
    const cache = runLogCache(() => fileStatKey(path.join(home, 'run-log.tsv')), runLogFile({ home }));
    expect(await cache.get()).toEqual([]);
  });

  it('holds nothing after a failed read and asks again on the next build', async () => {
    let reads = 0;
    const failing: RunLog = { read: async () => { reads++; return { ok: false, reason: 'failed' } as never; }, append: async () => ({ ok: true, value: undefined }) };
    const cache = runLogCache(async () => '1:1', failing);
    expect(await cache.get()).toBeNull();
    await cache.get();
    expect(reads).toBe(2);
  });

  it('places the file under PLOT_RUN_LOG_HOME where set', () => {
    expect(runLogPathOf('/nowhere', { PLOT_RUN_LOG_HOME: '/state' })).toBe(path.join('/state', 'run-log.tsv'));
  });
});

describe('withNobody', () => {
  it('sets nobody on an open-PR row whose head a nobody line holds', () => {
    const [marked] = withNobody([row()], [nobodyLine('ci-red-attempts-spent')]);
    expect(marked!.nobody).toEqual({ cause: 'ci-red-attempts-spent', head: HEAD, at: '2026-12-08T10:00:00Z' });
  });

  it('leaves the field absent where the log was not read, the PR is closed, or the head moved', () => {
    expect(withNobody([row()], null)[0]!.nobody).toBeUndefined();
    expect(withNobody([row({ pr: { number: 12, url: '', state: 'closed', headSha: HEAD } as AgentRow['pr'] })], [nobodyLine('x')])[0]!.nobody).toBeUndefined();
    expect(withNobody([row({ pr: { number: 12, url: '', state: 'conflicts', headSha: 'b'.repeat(40) } as AgentRow['pr'] })], [nobodyLine('x')])[0]!.nobody).toBeUndefined();
  });
});
