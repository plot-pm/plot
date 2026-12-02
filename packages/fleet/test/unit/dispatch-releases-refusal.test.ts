// A person's dispatch ends a refused slice's hold; fleetd's and an unattended
// dispatch keep it (#3837).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refusedSlicesFile, refusedSlicesFixture, runLogFixture } from '@plot-pm/domain/adapters';
import { whyNotReady, type QueuedSlice } from '@plot-pm/domain/rules/queue';
import type { Scripts, StartOptions } from '@plot-pm/domain';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { failed, type PortResult } from '@plot-pm/domain';
import type { RefusedSliceRecord, SliceRefusal } from '@plot-pm/domain/ports/refused-slices';
import { dispatchCallerOf, runHandOver } from '../../src/server/entry/dispatch-command.js';
import { DISPATCH_CALLER_ENV } from '../../src/shared/action-log.js';
import { runAutoDispatch } from '../../src/shared/auto-dispatch.js';
import { refusalReleaseReport, releaseRefusedSlice } from '../../src/shared/dispatch-command.js';
import { removeTree as rmTree } from '../rm-tree.mjs';

const BRANCH = 'bug/a';
const NEIGHBOUR = 'bug/ab';
const SLUG = 'a-plan';
const AT = () => new Date('2026-12-02T12:00:00.000Z');

const made: string[] = [];
afterEach(() => {
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

/** A record directory holding the named branch's line and its neighbour's. */
const seededHome = (): { home: string; tsv: string } => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-release-'));
  made.push(home);
  const tsv = path.join(home, 'refused-slices.tsv');
  fs.writeFileSync(tsv, `${NEIGHBOUR}\tsess-2\tother\t2026-12-01T09:00:00.000Z\n${BRANCH}\tsess-1\tthe desk was refused\t2026-12-01T10:00:00.000Z\n`);
  return { home, tsv };
};

/** The queue's slice for the branch, refused as fleetd's tick reads it from the record. */
const queued = async (record: RefusedSliceRecord): Promise<QueuedSlice> => {
  const has = await record.has(BRANCH);
  return {
    branch: BRANCH,
    slug: SLUG,
    base: '',
    briefPresent: true,
    claimable: true,
    unnamed: false,
    landed: 'not-landed',
    priorUnknown: false,
    assignedTo: '',
    refused: has.ok && has.value,
    waitsOn: [],
    waitHeld: '',
  };
};

describe('releaseRefusedSlice', () => {
  it("removes a person's dispatched branch's line, logs one receipt, and the next queue pass reads the slice as ready", async () => {
    const { home, tsv } = seededHome();
    const record = refusedSlicesFile({ home });
    const runLog = runLogFixture();
    expect(whyNotReady(await queued(record))).toBe('refused');

    const release = await releaseRefusedSlice({ record, runLog, slug: SLUG, branch: BRANCH, caller: 'person', now: AT });

    expect(release).toEqual({ kind: 'released', refusal: { session: 'sess-1', reason: 'the desk was refused', at: '2026-12-01T10:00:00.000Z' } });
    expect(fs.readFileSync(tsv, 'utf8')).toBe(`${NEIGHBOUR}\tsess-2\tother\t2026-12-01T09:00:00.000Z\n`);
    expect(whyNotReady(await queued(record))).toBeNull();
    expect(runLog.lines).toEqual([
      { plan: SLUG, branch: BRANCH, pr: '', head: '', step: 'dispatch', outcome: 'moved: released refusal, session sess-1, by person', at: '2026-12-02T12:00:00.000Z' },
    ]);
  });

  it.each(['unattended', 'fleetd'] as const)('keeps the line for a %s dispatch and logs nothing', async (caller) => {
    const { home, tsv } = seededHome();
    const before = fs.readFileSync(tsv, 'utf8');
    const record = refusedSlicesFile({ home });
    const runLog = runLogFixture();

    const release = await releaseRefusedSlice({ record, runLog, slug: SLUG, branch: BRANCH, caller });

    expect(release.kind).toBe('kept');
    expect(fs.readFileSync(tsv, 'utf8')).toBe(before);
    expect(whyNotReady(await queued(record))).toBe('refused');
    expect(runLog.lines).toEqual([]);
    expect(refusalReleaseReport(BRANCH, release)).toBe(`    kept the refusal of ${BRANCH} by session sess-1 — a ${caller} dispatch does not release it`);
  });

  it('releases nothing and logs nothing where the record holds no line for the branch', async () => {
    const record = refusedSlicesFixture([NEIGHBOUR]);
    const runLog = runLogFixture();

    const release = await releaseRefusedSlice({ record, runLog, slug: SLUG, branch: BRANCH, caller: 'person' });

    expect(release).toEqual({ kind: 'none' });
    expect(record.branches).toEqual([NEIGHBOUR]);
    expect(runLog.lines).toEqual([]);
    expect(refusalReleaseReport(BRANCH, release)).toBe('');
  });

  it('releases nothing on a failed read, and reports it', async () => {
    let released = false;
    const record: RefusedSliceRecord = {
      has: async () => failed<boolean>(),
      refusal: async (): Promise<PortResult<SliceRefusal | null>> => failed<SliceRefusal | null>(),
      record: async () => failed<void>(),
      release: async () => {
        released = true;
        return failed<void>();
      },
    };
    const runLog = runLogFixture();

    const release = await releaseRefusedSlice({ record, runLog, slug: SLUG, branch: BRANCH, caller: 'person' });

    expect(release).toEqual({ kind: 'unread' });
    expect(released).toBe(false);
    expect(runLog.lines).toEqual([]);
    expect(refusalReleaseReport(BRANCH, release)).toMatch(/could not read the refused-slice record/);
  });
});

describe('runHandOver', () => {
  it('reports the release before the hand-over, and the in-flight report after it', async () => {
    const { home, tsv } = seededHome();
    let out = '';
    const code = await runHandOver([SLUG, BRANCH, '    in flight: bug/c'], home, { record: refusedSlicesFile({ home }), runLog: runLogFixture(), caller: 'person' }, (s) => {
      out += s;
    });
    expect(code).toBe(0);
    expect(out).toBe(`    released the refusal of ${BRANCH} by session sess-1\nhanded over ${BRANCH} → the registry\n    in flight: bug/c\n`);
    expect(fs.readFileSync(tsv, 'utf8')).not.toContain(`${BRANCH}\t`);
  });

  it('refuses bad arguments with exit 2 and prints no hand-over', async () => {
    let out = '';
    const code = await runHandOver([SLUG], '/', {}, (s) => {
      out += s;
    }, () => {});
    expect(code).toBe(2);
    expect(out).toBe('');
  });
});

describe('dispatchCallerOf', () => {
  it('reads fleetd, unattended and person from the environment', () => {
    expect(dispatchCallerOf({ [DISPATCH_CALLER_ENV]: 'fleetd', PLOT_UNATTENDED: '1' })).toBe('fleetd');
    expect(dispatchCallerOf({ PLOT_UNATTENDED: '1' })).toBe('unattended');
    expect(dispatchCallerOf({})).toBe('person');
  });
});

describe('runAutoDispatch', () => {
  it('starts plot-dispatch.sh with fleetd as the caller, so its hand-over keeps a refused line', () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-auto-caller-'));
    made.push(parent);
    const repoRoot = path.join(parent, 'repo');
    fs.mkdirSync(repoRoot);
    const started: { script: string; options?: StartOptions }[] = [];
    const scripts = {
      start: (script: string, _args: readonly string[], options?: StartOptions) => {
        started.push({ script, options });
        return { pid: 1 };
      },
    } as unknown as Scripts;
    const pulse = FleetReadingSchema.parse({
      main: 'main',
      head: 'abc1234',
      plans: [],
      summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
    });

    runAutoDispatch({ repoRoot, scriptsDir: parent, scripts, runLog: runLogFixture() }, pulse, [{ slug: SLUG, max: 1 }], new Set());

    expect(started).toHaveLength(1);
    expect(started[0]?.options?.env).toEqual({ [DISPATCH_CALLER_ENV]: 'fleetd' });
  });
});
