import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import { runLogFile } from '@plot-pm/domain/adapters';
import { removeTree } from '../rm-tree.mjs';
import { routeLinesTick, type RouteLinesWorld } from '../../src/shared/route-lines.js';

const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const NOW = Date.parse('2026-12-09T12:00:00Z');
const HOUR = 60 * 60 * 1000;

const ROUTES_MEDIUM_2 =
  'F1 MEDIUM names a rule twice Route: fixer — inside the slice\n' +
  'F2 MEDIUM a stale comment Route: next-sprint — outside the slice\n' +
  'Findings: HIGH 0, MEDIUM 2, LOW 0\n' +
  'Routes: HIGH fixer 0 ticket 0 next-sprint 0; MEDIUM fixer 1 ticket 0 next-sprint 1 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0\n';

const rowOf = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 7,
  head: 'feature/x',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'https://host/pr/7',
  headSha: HEAD,
  ...over,
});

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

/** A repository root, a file run log and a world whose verdicts are keyed by `<pr>-<head>`. */
const setup = (verdicts: Record<string, string>) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'route-lines-'));
  roots.push(repoRoot);
  const home = path.join(repoRoot, 'run-log');
  const opts = { repoRoot, scriptsDir: repoRoot, runLog: runLogFile({ home }), planOf: async (branch: string) => (branch === 'feature/x' ? '2026-12-05-plan-a' : '') };
  const world: RouteLinesWorld = { readVerdictFile: (file) => verdicts[path.basename(file, '.md')] ?? null };
  return { opts, world, home };
};

const routeLines = async (runLog: ReturnType<typeof runLogFile>) => {
  const read = await runLog.read();
  if (!read.ok) throw new Error('run log unread');
  return read.value.filter((l) => l.step === 'route');
};

describe('routeLinesTick', () => {
  it('writes one reviewer line per finding key, MEDIUM 2 / HIGH 0', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: ROUTES_MEDIUM_2 });
    const result = await routeLinesTick([rowOf()], opts, NOW, world);
    expect(result.appended).toBe(2);
    const lines = await routeLines(opts.runLog);
    expect(lines.map((l) => l.outcome)).toEqual(['fixer MEDIUM F1: inside the slice', 'next-sprint MEDIUM F2: outside the slice']);
    expect(lines[0]).toMatchObject({ plan: '2026-12-05-plan-a', branch: 'feature/x', pr: '7', head: HEAD, at: new Date(NOW).toISOString() });
  });

  it('writes only the missing key, and nothing on a second or restarted pass', async () => {
    const { opts, world, home } = setup({ [`7-${HEAD}`]: ROUTES_MEDIUM_2 });
    await opts.runLog.append({ plan: '', branch: 'feature/x', pr: '7', head: HEAD, step: 'route', outcome: 'fixer MEDIUM F1: inside the slice', at: new Date(NOW).toISOString() });
    expect((await routeLinesTick([rowOf()], opts, NOW, world)).appended).toBe(1);
    expect((await routeLinesTick([rowOf()], opts, NOW, world)).appended).toBe(0);
    const restarted = { ...opts, runLog: runLogFile({ home }) };
    expect((await routeLinesTick([rowOf()], restarted, NOW, world)).appended).toBe(0);
    expect((await routeLines(restarted.runLog)).map((l) => l.outcome)).toEqual(['fixer MEDIUM F1: inside the slice', 'next-sprint MEDIUM F2: outside the slice']);
  });

  it('does not count a by-fixer line as the reviewer’s', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: ROUTES_MEDIUM_2 });
    await opts.runLog.append({ plan: '', branch: 'feature/x', pr: '7', head: HEAD, step: 'route', outcome: 'fixer MEDIUM F1 by fixer: fixed it', at: new Date(NOW).toISOString() });
    expect((await routeLinesTick([rowOf()], opts, NOW, world)).appended).toBe(2);
    expect((await routeLines(opts.runLog)).map((l) => l.outcome)).toContain('fixer MEDIUM F1: inside the slice');
  });

  it('writes a PR merged 2 h ago and skips one merged 30 h ago', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: ROUTES_MEDIUM_2, [`8-${HEAD}`]: ROUTES_MEDIUM_2 });
    const recent = rowOf({ state: 'MERGED', mergedAt: new Date(NOW - 2 * HOUR).toISOString() });
    const old = rowOf({ number: 8, state: 'MERGED', mergedAt: new Date(NOW - 30 * HOUR).toISOString() });
    await routeLinesTick([recent, old], opts, NOW, world);
    expect(new Set((await routeLines(opts.runLog)).map((l) => l.pr))).toEqual(new Set(['7']));
  });

  it('gives a new head its own lines', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: ROUTES_MEDIUM_2, [`7-${HEAD2}`]: ROUTES_MEDIUM_2 });
    await routeLinesTick([rowOf()], opts, NOW, world);
    expect((await routeLinesTick([rowOf({ headSha: HEAD2 })], opts, NOW, world)).appended).toBe(2);
    expect((await routeLines(opts.runLog)).map((l) => l.head)).toEqual([HEAD, HEAD, HEAD2, HEAD2]);
  });

  it('writes unrouted MEDIUM: no-routes-line once for a verdict with no Routes line', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: '- [MEDIUM] a stale comment\nFindings: HIGH 0, MEDIUM 1, LOW 0\n' });
    await routeLinesTick([rowOf()], opts, NOW, world);
    await routeLinesTick([rowOf()], opts, NOW, world);
    expect((await routeLines(opts.runLog)).map((l) => l.outcome)).toEqual(['unrouted MEDIUM: no-routes-line']);
  });

  it('writes unrouted LOW: routes-refused for a refused Routes block', async () => {
    const text =
      'F1 LOW a typo\nF2 LOW a typo\nF3 LOW a typo\n' +
      'Findings: HIGH 0, MEDIUM 0, LOW 3\n' +
      'Routes: HIGH fixer 0 ticket 0 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 3 ticket 0 next-sprint 0 drop 0\n';
    const { opts, world } = setup({ [`7-${HEAD}`]: text });
    await routeLinesTick([rowOf()], opts, NOW, world);
    expect((await routeLines(opts.runLog)).map((l) => l.outcome)).toEqual(['unrouted LOW: routes-refused']);
  });

  it('writes nothing for a verdict that counts no finding', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: 'Findings: HIGH 0, MEDIUM 0, LOW 0\n' });
    expect((await routeLinesTick([rowOf()], opts, NOW, world)).appended).toBe(0);
    expect(await routeLines(opts.runLog)).toEqual([]);
  });

  it('writes a reviewer ticket route as same-sprint', async () => {
    const text =
      'F1 HIGH leaks a token Route: ticket — needs its own slice\n' +
      'Findings: HIGH 1, MEDIUM 0, LOW 0\n' +
      'Routes: HIGH fixer 0 ticket 1 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 0; LOW fixer 0 ticket 0 next-sprint 0 drop 0\n';
    const { opts, world } = setup({ [`7-${HEAD}`]: text });
    await routeLinesTick([rowOf()], opts, NOW, world);
    expect((await routeLines(opts.runLog)).map((l) => l.outcome)).toEqual(['same-sprint HIGH F1: needs its own slice']);
  });

  it('writes nothing and names the row where the Findings line is refused', async () => {
    const { opts, world } = setup({ [`7-${HEAD}`]: 'no findings line here\n' });
    const result = await routeLinesTick([rowOf()], opts, NOW, world);
    expect(result).toEqual({ appended: 0, refused: [`7:${HEAD}`] });
  });
});
