import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlanStore, PortResult, Scripts } from '@plot-pm/domain';
import { tellTrackerAbout } from '../../src/server/entry/release-tracker.js';

const answered = <T>(value: T): PortResult<T> => ({ ok: true, value });
const failed = <T>(): PortResult<T> => ({ ok: false, why: 'failed' });

/** A `Scripts` fake: the plan meta read fails for the `broken` plan, and every tracker call is recorded. */
const scriptsFake = (calls: { script: string; args: readonly string[] }[]): Scripts =>
  ({
    config: async (_key: string, fallback: string) => answered(fallback),
    planMeta: async (files: readonly string[]) =>
      files.some((file) => file.endsWith('-broken.md')) ? failed<string>() : answered('{"phase":"released","issues":[7]}\n'),
    awaited: async (script: string, args: readonly string[]) => {
      calls.push({ script, args });
      return { stdout: '7\twritten\nsummary: tracker=written\n', stderr: '', code: 0 };
    },
  }) as unknown as Scripts;

/** A `PlanStore` fake: every plan reads as text and every temp copy writes. */
const planStoreFake = (): PlanStore =>
  ({
    readText: async () => answered('# A plan\n'),
    writeText: async () => answered(undefined),
  }) as unknown as PlanStore;

describe('a released plan whose own issues cannot be read writes no tracker', () => {
  let tree = '';
  beforeEach(() => {
    tree = mkdtempSync(path.join(os.tmpdir(), 'release-tracker-unreadable-'));
    mkdirSync(path.join(tree, 'docs/plans'), { recursive: true });
  });
  afterEach(() => rmSync(tree, { recursive: true, force: true }));

  it('skips both tracker scripts for that plan, names the skip, counts one unreadable, and still writes the next plan', async () => {
    const calls: { script: string; args: readonly string[] }[] = [];
    let out = '';
    const summary = await tellTrackerAbout(
      tree,
      'v1.2.3',
      [
        { slug: 'broken', file: 'docs/plans/2026-12-07-broken.md' },
        { slug: 'fine', file: 'docs/plans/2026-12-07-fine.md' },
      ],
      { scripts: scriptsFake(calls), planStore: planStoreFake(), scriptDir: path.join(tree, 'scripts') },
      (s) => {
        out += s;
      },
    );

    const brokenCalls = calls.filter((call) => call.args[0]?.endsWith('-broken.md'));
    expect(brokenCalls).toEqual([]);
    expect(out).toContain("tracker: skipped — could not read the released plan's issues");
    expect(out).not.toContain('every issue this release names stays open');

    const fineScripts = calls.filter((call) => call.args[0]?.endsWith('-fine.md')).map((call) => call.script);
    expect(fineScripts).toEqual(['plot-issue-status.sh', 'plot-plan-state.sh']);

    expect(summary.perPlan).toEqual(['unreadable', 'written']);
    expect(summary.issues).toEqual({ closed: 1, leftOpen: 1, reasons: { unreadable: 1 } });
  });
});
