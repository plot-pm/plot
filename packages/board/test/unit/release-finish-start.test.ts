// `startFinish` runs the release finish after a passkey merge. A thrown error
// leaves the log line and a PR-keyed record; a record write that fails or
// throws is named in the log and never rejects.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { answered, failed, type Host } from '@plot-pm/domain';
import { releaseFinishRecordPath } from '@plot-pm/domain/adapters';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import type { ReleaseFinishRecord } from '@plot-pm/domain/entities/release-finish-record';
import type { ReleaseFinishRecordStore } from '@plot-pm/domain/ports/release-finish-record';
import { agentLogPathReadOnly } from '../../src/server/agent-log.ts';
import type { BuildBoardOptions } from '../../src/server/board.ts';
import type { FinishContext } from '../../src/server/entry/release-finish.ts';
import { startFinish } from '../../src/server/passkey.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const repo = (): string => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plot-start-finish-')));
  roots.push(root);
  execFileSync('git', ['init', '-q', '-b', 'main', root], { stdio: 'pipe' });
  return root;
};

const memoryStore = (): { store: ReleaseFinishRecordStore; held: Map<string, ReleaseFinishRecord> } => {
  const held = new Map<string, ReleaseFinishRecord>();
  return {
    held,
    store: {
      read: async (key) => answered(held.get(key) ?? null),
      write: async (record) => {
        held.set(record.version, record);
        return answered(undefined);
      },
    },
  };
};

/** A finish context whose host throws on the first question the finish asks. */
const throwingContext = (repoRoot: string, records: ReleaseFinishRecordStore): FinishContext =>
  ({
    repoRoot,
    refs: { defaultBranch: async () => answered('main') },
    host: { prState: async () => { throw new Error('host exploded'); } } as unknown as Host,
    caller: 'person',
    records,
    now: () => new Date('2026-12-03T10:00:00.000Z'),
    tagWaitMs: 0,
    pollMs: 1,
  }) as unknown as FinishContext;

const opts = (repoRoot: string): BuildBoardOptions => ({ repoRoot, scriptsDir: '/s' }) as unknown as BuildBoardOptions;
const logOf = (repoRoot: string, pr: number): string =>
  readFileSync(agentLogPathReadOnly(repoRoot, 'release', `approve-${pr}`, 'log'), 'utf8');

describe('startFinish', () => {
  it('records a thrown finish as refused finish-threw under the PR key, and keeps the log line', async () => {
    const root = repo();
    const { store, held } = memoryStore();

    await startFinish(opts(root), 3825, async () => throwingContext(root, store));

    expect([...held.keys()]).toEqual(['pr-3825']);
    expect(held.get('pr-3825')).toEqual({
      v: 1, version: 'pr-3825', at: '2026-12-03T10:00:00.000Z', caller: 'person',
      outcome: 'refused', reason: 'finish-threw', booked: [], notes: [], sprintClosed: null,
    });
    expect(logOf(root, 3825)).toContain('finish failed: host exploded');
  });

  it('names a failed or throwing record write in the log and does not reject', async () => {
    const root = repo();
    const refusing: ReleaseFinishRecordStore = { read: async () => failed(), write: async () => failed<void>() };
    const throwing: ReleaseFinishRecordStore = { read: async () => failed(), write: async () => { throw new Error('disk gone'); } };

    await expect(startFinish(opts(root), 7, async () => throwingContext(root, refusing))).resolves.toBeUndefined();
    await expect(startFinish(opts(root), 8, async () => throwingContext(root, throwing))).resolves.toBeUndefined();

    expect(logOf(root, 7)).toContain('record-unwritten: the outcome of pr-7');
    expect(logOf(root, 8)).toContain('record-unwritten: the outcome of pr-8');
  });

  it('records a context that cannot be built in the state home\'s file store, and does not reject', async () => {
    const root = repo();

    await expect(startFinish(opts(root), 9, async () => { throw new Error('no ports'); })).resolves.toBeUndefined();

    expect(logOf(root, 9)).toContain('finish failed: no ports');
    const answer = stateHomeAtSync(root);
    if (!('home' in answer)) throw new Error('the test repository has no state home');
    expect(JSON.parse(readFileSync(releaseFinishRecordPath(answer.home, 'pr-9'), 'utf8'))).toMatchObject({
      version: 'pr-9', caller: 'person', outcome: 'refused', reason: 'finish-threw',
    });
  });
});
