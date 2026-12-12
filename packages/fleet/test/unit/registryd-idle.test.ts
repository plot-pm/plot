import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeRunLogLine, runLogFile } from '@plot-pm/domain/adapters';
import type { Notifier } from '@plot-pm/domain/ports/notifier';
import { notifiedSentAt } from '@plot-pm/domain/rules/notified-sent-at';
import { idleEpisodeKey, sliceIdle } from '@plot-pm/domain/rules/slice-idle';
import { MERGE_REASK_MS } from '@plot-pm/domain/rules/merge-reading';

import { mergeMemoOver, notifyIdleSlices, idleWorldForRepo } from '../../src/server/entry/registryd-main.ts';
import type { TickReport } from '../../src/server/entry/registryd.ts';

/**
 * `notifyIdleSlices` and `idleWorldForRepo` — wave 2's applier and reader,
 * mirroring `notifyEscalations — applies the tick's notify writes, once
 * each` in `registryd-main.test.ts`.
 */

const RUN_LOG_HOME_ENV = 'PLOT_RUN_LOG_HOME';

/** An `askMerged` for a reader that judges no desk; a call fails the test. */
const notAsked = async (branch: string): Promise<never> => {
  throw new Error(`askMerged called for ${branch}`);
};

const dirs: string[] = [];
const repo = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'plot-idle-notify-'));
  dirs.push(dir);
  return dir;
};

const readRunLog = (root: string) => {
  const raw = (() => {
    try {
      return readFileSync(join(root, 'run-log.tsv'), 'utf8');
    } catch {
      return '';
    }
  })();
  return raw
    .split('\n')
    .filter((l: string) => l !== '')
    .map((l: string) => decodeRunLogLine(l))
    .filter((l): l is NonNullable<typeof l> => l !== null);
};

const idleTick = (branch: string, episodeStart: string, message = 'idle'): TickReport => ({
  startedAt: 0,
  costMs: 1,
  agents: 1,
  incomplete: '',
  handOver: null,
  decision: {
    outcome: 'decided',
    workflow: 'supervise',
    writes: [{ kind: 'idle-notify', branch, episodeStart, message }],
    detail: {
      agents: [],
      left: [],
      reaping: [],
      correcting: [],
      needingAPerson: [],
      deferred: [],
      unclaimed: [],
    },
  },
});

describe('notifyIdleSlices — applies the tick\'s idle-notify writes, once each', () => {
  it('records sent on a successful send, with `at` the episode\'s clock start — not the send time', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const sent: string[] = [];
    const notifier: Notifier = { notify: async (m) => { sent.push(m); return { ok: true }; } };
    const clockStart = '2026-10-01T00:00:00.000Z';
    await notifyIdleSlices(idleTick('feature/x', clockStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    expect(sent).toEqual(['idle']);
    const lines = readRunLog(root);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ branch: 'feature/x', step: 'notified', at: clockStart });
    expect(lines[0]!.outcome).toMatch(/^sent: \d{4}-/);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('records unaskable without sending, when no Notify command is configured', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => ({ ok: false, why: 'unaskable' }) };
    await notifyIdleSlices(idleTick('feature/x', '2026-10-01T00:00:00.000Z'), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    expect(readRunLog(root)[0]!.outcome).toMatch(/^unaskable: \d{4}-/);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('records failed with the exit code on a broken command', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => ({ ok: false, why: 'failed', code: 7 }) };
    await notifyIdleSlices(idleTick('feature/x', '2026-10-01T00:00:00.000Z'), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    expect(readRunLog(root)[0]!.outcome).toMatch(/^failed 7: \d{4}-/);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('a notifier that throws does not end the tick — the caller\'s try/catch, not this function\'s', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => { throw new Error('boom'); } };
    await expect(
      notifyIdleSlices(idleTick('feature/x', '2026-10-01T00:00:00.000Z'), root, async () => notifier, async () => 'plan-a', () => {}, () => {}),
    ).rejects.toThrow('boom');
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('a second tick for the same episode does not re-notify, once the caller reads the recorded line back', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => ({ ok: true }) };
    const clockStart = '2026-10-01T00:00:00.000Z';
    await notifyIdleSlices(idleTick('feature/x', clockStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    const recorded = await idleWorldForRepo(root, '/nonexistent', Date.now(), async () => [], notAsked).recordedEpisodes();
    expect(recorded.has(idleEpisodeKey('feature/x', clockStart))).toBe(true);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('asks for the notifier only where the tick holds an idle-notify write', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    let asked = 0;
    const report = idleTick('feature/x', '2026-10-01T00:00:00.000Z');
    await notifyIdleSlices(
      { ...report, decision: { ...report.decision, writes: [] } },
      root,
      async () => { asked += 1; return { notify: async () => ({ ok: true }) }; },
      async () => 'plan-a',
      () => {},
      () => {},
    );
    expect(asked).toBe(0);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('sends every idle-notify write concurrently, so the slowest send bounds the pass', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    let inFlight = 0;
    let peak = 0;
    const notifier: Notifier = {
      notify: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 20));
        inFlight -= 1;
        return { ok: true };
      },
    };
    const report = idleTick('feature/a', '2026-10-01T00:00:00.000Z');
    const writes = ['feature/a', 'feature/b', 'feature/c'].map((branch) => ({
      kind: 'idle-notify' as const,
      branch,
      episodeStart: '2026-10-01T00:00:00.000Z',
      message: branch,
    }));
    await notifyIdleSlices(
      { ...report, decision: { ...report.decision, writes } },
      root,
      async () => notifier,
      async () => 'plan-a',
      () => {},
      () => {},
    );
    expect(peak).toBe(3);
    expect(readRunLog(root)).toHaveLength(3);
    delete process.env[RUN_LOG_HOME_ENV];
  });
});

describe('idleWorldForRepo', () => {
  it('reads an unparseable `createdAt` as absent, never throwing — the named createdAt gap', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const reader = idleWorldForRepo(root, '/nonexistent', Date.parse('2026-10-01T00:00:00.000Z'), async () => [
      { worktree: root, branch: 'feature/x' },
    ], async () => ({ ok: true, value: 'not-merged' }));
    const readings = await reader.readings();
    expect(readings).toHaveLength(1);
    expect(readings[0].pr.createdAt).toBe('');
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('excludes a branch the host reports merged', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const reader = idleWorldForRepo(root, '/nonexistent', Date.now(), async () => [
      { worktree: root, branch: 'feature/merged' },
    ], async () => ({ ok: true, value: 'merged' }));
    expect(await reader.readings()).toEqual([]);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('asks the host about an unmerged branch once per re-ask bound over the memo, not once per pass', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    let now = Date.parse('2026-11-19T12:00:00.000Z');
    const asked: string[] = [];
    const memo = mergeMemoOver(
      {
        prMerged: async (branch) => {
          asked.push(branch);
          return { ok: true, value: branch === 'feature/merged' ? 'merged' : 'not-merged' };
        },
      },
      async () => new Set(),
      () => now,
    );
    const reader = idleWorldForRepo(
      root,
      '/nonexistent',
      now,
      async () => [
        { worktree: root, branch: 'feature/open' },
        { worktree: root, branch: 'feature/merged' },
      ],
      (branch) => memo.ask(branch),
    );
    expect((await reader.readings()).map((r) => r.pr.branch)).toEqual(['feature/open']);
    memo.clear();
    now += MERGE_REASK_MS - 1;
    expect((await reader.readings()).map((r) => r.pr.branch)).toEqual(['feature/open']);
    expect(asked).toEqual(['feature/open', 'feature/merged']);
    memo.clear();
    now += 1;
    await reader.readings();
    expect(asked).toEqual(['feature/open', 'feature/merged', 'feature/open']);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('reuses a reading another consumer took for the bound and not for twice the bound', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const start = Date.parse('2026-11-19T12:00:00.000Z');
    let now = start;
    let calls = 0;
    const memo = mergeMemoOver(
      {
        prMerged: async () => {
          calls += 1;
          return { ok: true, value: 'not-merged' };
        },
      },
      async () => new Set(),
      () => now,
    );
    const reader = idleWorldForRepo(root, '/nonexistent', start, async () => [{ worktree: root, branch: 'feature/open' }], (branch) =>
      memo.ask(branch),
    );
    // The queue asks first; the idle pass first asks one millisecond before the bound.
    await memo.ask('feature/open');
    memo.clear();
    now = start + MERGE_REASK_MS - 1;
    await reader.readings();
    expect(calls).toBe(1);
    // A second hold stacked in the idle pass would reuse this reading until 2 x the bound.
    memo.clear();
    now = start + MERGE_REASK_MS;
    await reader.readings();
    expect(calls).toBe(2);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('reads recorded episodes from the `notified` lines already in the run log — no second ledger', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const clockStart = '2026-10-01T00:00:00.000Z';
    writeFileSync(
      join(root, 'run-log.tsv'),
      ['plan-a', 'feature/x', '', '', 'notified', 'sent', clockStart].join('\t') + '\n',
    );
    const reader = idleWorldForRepo(root, '/nonexistent', Date.now(), async () => [], notAsked);
    const recorded = await reader.recordedEpisodes();
    expect(recorded.has(idleEpisodeKey('feature/x', clockStart))).toBe(true);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('an unmoved slice round-trips its sentinel episode start through the run log', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => ({ ok: true }) };
    const [verdict] = sliceIdle({
      slices: [{ pr: { branch: 'feature/x', createdAt: '' }, lines: [], blocked: false }],
      fleetdStartedAt: 0,
      boundMs: 1,
      recordedEpisodes: new Set(),
      now: () => 10,
    });
    expect(verdict.isNew).toBe(true);
    await notifyIdleSlices(idleTick('feature/x', verdict.episodeStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    const recorded = await idleWorldForRepo(root, '/nonexistent', Date.now(), async () => [], notAsked).recordedEpisodes();
    expect(recorded.has(idleEpisodeKey('feature/x', verdict.episodeStart))).toBe(true);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('a fleetd restart over the same run log reads no new episode', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const notifier: Notifier = { notify: async () => ({ ok: true }) };
    const desks = async () => [{ worktree: root, branch: 'feature/x' }];
    const notMerged = async () => ({ ok: true as const, value: 'none' as never });
    const verdictAfter = async (fleetdStartedAt: number) => {
      const reader = idleWorldForRepo(root, '/nonexistent', fleetdStartedAt, desks, notMerged);
      return sliceIdle({
        slices: await reader.readings(),
        fleetdStartedAt,
        boundMs: 1,
        recordedEpisodes: await reader.recordedEpisodes(),
        now: () => fleetdStartedAt + 10,
      })[0];
    };
    const first = await verdictAfter(1_000);
    expect(first.isNew).toBe(true);
    await notifyIdleSlices(idleTick('feature/x', first.episodeStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
    const second = await verdictAfter(5_000_000);
    expect(second.idle).toBe(true);
    expect(second.isNew).toBe(false);
    delete process.env[RUN_LOG_HOME_ENV];
  });
});

describe('a moved line with an empty plan starts an idle episode, read through the file adapter', () => {
  it('a review-start line with an empty plan notifies once, and a second tick with no new moved line notifies nothing', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const movedAt = '2026-12-07T10:00:00.000Z';
    const appended = await runLogFile({ home: root }).append({
      plan: '',
      branch: 'feature/x',
      pr: '41',
      head: 'abc1234',
      step: 'review-start',
      outcome: 'moved',
      at: movedAt,
    });
    expect(appended.ok).toBe(true);
    const sent: string[] = [];
    const notifier: Notifier = { notify: async (message) => { sent.push(message); return { ok: true }; } };
    const desks = async () => [{ worktree: root, branch: 'feature/x' }];
    const notMerged = async () => ({ ok: true as const, value: 'not-merged' as const });
    const fleetdStartedAt = Date.parse('2026-12-07T09:00:00.000Z');
    const tick = async (now: number) => {
      const reader = idleWorldForRepo(root, '/nonexistent', fleetdStartedAt, desks, notMerged);
      const [verdict] = sliceIdle({
        slices: await reader.readings(),
        fleetdStartedAt,
        boundMs: 60_000,
        recordedEpisodes: await reader.recordedEpisodes(),
        now: () => now,
      });
      if (verdict.idle && verdict.isNew) {
        await notifyIdleSlices(idleTick('feature/x', verdict.episodeStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {});
      }
      return verdict;
    };
    const first = await tick(Date.parse(movedAt) + 120_000);
    expect(first.episodeStart).toBe(movedAt);
    expect(sent).toHaveLength(1);
    await tick(Date.parse(movedAt) + 240_000);
    expect(sent).toHaveLength(1);
    delete process.env[RUN_LOG_HOME_ENV];
  });
});

describe('a notified line holds its send time in the outcome, read through the file adapter', () => {
  it('reads `sent: <ISO>` with `at` the episode start, and a second tick on the same episode notifies nothing', async () => {
    const root = repo();
    process.env[RUN_LOG_HOME_ENV] = root;
    const movedAt = '2026-12-07T10:00:00.000Z';
    expect((await runLogFile({ home: root }).append({
      plan: 'plan-a', branch: 'feature/x', pr: '41', head: 'abc1234', step: 'review-start', outcome: 'moved', at: movedAt,
    })).ok).toBe(true);
    const sent: string[] = [];
    const notifier: Notifier = { notify: async (message) => { sent.push(message); return { ok: true }; } };
    const desks = async () => [{ worktree: root, branch: 'feature/x' }];
    const notMerged = async () => ({ ok: true as const, value: 'not-merged' as const });
    const fleetdStartedAt = Date.parse('2026-12-07T09:00:00.000Z');
    const tick = async (now: number) => {
      const reader = idleWorldForRepo(root, '/nonexistent', fleetdStartedAt, desks, notMerged);
      const [verdict] = sliceIdle({
        slices: await reader.readings(),
        fleetdStartedAt,
        boundMs: 60_000,
        recordedEpisodes: await reader.recordedEpisodes(),
        now: () => now,
      });
      if (verdict.idle && verdict.isNew) {
        await notifyIdleSlices(idleTick('feature/x', verdict.episodeStart), root, async () => notifier, async () => 'plan-a', () => {}, () => {}, () => now);
      }
      return verdict;
    };
    const sendAt = Date.parse(movedAt) + 120_000;
    await tick(sendAt);
    expect(sent).toHaveLength(1);
    const read = await runLogFile({ home: root }).read();
    if (!read.ok) throw new Error('run log unread');
    const notified = read.value.filter((l) => l.step === 'notified');
    expect(notified).toHaveLength(1);
    expect(notified[0]).toMatchObject({ outcome: `sent: ${new Date(sendAt).toISOString()}`, at: movedAt });
    expect(notifiedSentAt(notified[0]!)).toBe(new Date(sendAt).toISOString());
    await tick(sendAt + 120_000);
    expect(sent).toHaveLength(1);
    delete process.env[RUN_LOG_HOME_ENV];
  });

  it('decodes an old `sent` line with no time as null', async () => {
    const root = repo();
    expect((await runLogFile({ home: root }).append({
      plan: 'plan-a', branch: 'feature/x', pr: '', head: '', step: 'notified', outcome: 'sent', at: '2026-10-01T00:00:00.000Z',
    })).ok).toBe(true);
    const read = await runLogFile({ home: root }).read();
    if (!read.ok) throw new Error('run log unread');
    const [old] = read.value;
    expect(notifiedSentAt(old!)).toBeNull();
  });
});

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
