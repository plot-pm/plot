import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { answered } from '@plot-pm/domain';
import { prHoldPersonFile, runLogFile } from '@plot-pm/domain/adapters';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import type { PrHoldPersonRecord } from '@plot-pm/domain/entities/pr-hold-person';

import { run } from '../../src/server/entry/main.ts';
import { removeTree } from '../rm-tree.mjs';
import { gitStateHome } from '../state-home-root.ts';

/** `plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>` over a real state home. */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const HOLD: PrHoldPersonRecord = { v: 1, pr: 3940, act: 'hold', at: '2026-12-06T21:53:42.000Z', by: 'jwloka', reason: 'customer' };

const made: string[] = [];
const savedEnv = {
  root: process.env.PLOT_REPO_ROOT,
  scripts: process.env.PLOT_SCRIPTS_DIR,
  unattended: process.env.PLOT_UNATTENDED,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  vi.restoreAllMocks();
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_UNATTENDED', savedEnv.unattended);
  for (const dir of made.splice(0)) removeTree(dir);
});

const repoWithHold = async (record: PrHoldPersonRecord | null) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-pr-hold-'));
  made.push(repoRoot);
  const home = gitStateHome(repoRoot);
  if (record !== null) expect((await prHoldPersonFile(home).write(record)).ok).toBe(true);
  process.env.PLOT_REPO_ROOT = repoRoot;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_UNATTENDED;
  return prHoldPersonFile(home);
};

const HOLD_USAGE = 'usage: plot-ask.mjs pr-hold <pr> [--reason <text>] [--who <name>]\n';
const LIFT_USAGE = 'usage: plot-ask.mjs pr-hold-lift <pr> [--who <name>]\n';

describe('plot-ask pr-hold argv', () => {
  it.each([
    ['no PR', ['pr-hold'], HOLD_USAGE],
    ['a non-numeric PR', ['pr-hold', 'abc'], HOLD_USAGE],
    ['PR 0', ['pr-hold', '0'], HOLD_USAGE],
    ['--reason with no text', ['pr-hold', '3940', '--reason'], HOLD_USAGE],
    ['an unknown flag', ['pr-hold', '3940', '--force', 'x'], HOLD_USAGE],
    ['a repeated flag', ['pr-hold', '3940', '--who', 'a', '--who', 'b'], HOLD_USAGE],
    ['no PR on a lift', ['pr-hold-lift'], LIFT_USAGE],
    ['a non-numeric PR on a lift', ['pr-hold-lift', '#3940'], LIFT_USAGE],
    ['--reason on a lift', ['pr-hold-lift', '3940', '--reason', 'x'], LIFT_USAGE],
  ])('exits 2 with the usage line for %s', async (_name, argv, usage) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.fn();
    expect(await run(argv, '/nonexistent', out)).toBe(2);
    expect(err).toHaveBeenCalledWith(usage);
    expect(out).not.toHaveBeenCalled();
  });
});

describe('plot-ask pr-hold and pr-hold-lift', () => {
  it.each(['pr-hold', 'pr-hold-lift'])('%s refuses PLOT_UNATTENDED=1, exits 1 and writes nothing', async (act) => {
    const store = await repoWithHold(HOLD);
    process.env.PLOT_UNATTENDED = '1';
    const out = vi.fn();
    expect(await run([act, '3940'], HERE, out)).toBe(1);
    expect(out).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'unattended' });
    expect(await store.read(3940)).toEqual(answered({ kind: 'record', record: HOLD }));
  });

  it('refuses a second hold as already-held, prints one JSON line and exits 1', async () => {
    const store = await repoWithHold(HOLD);
    const out = vi.fn();
    expect(await run(['pr-hold', '3940', '--reason', 'again', '--who', 'eins78'], HERE, out)).toBe(1);
    expect(out).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'already-held' });
    expect(await store.read(3940)).toEqual(answered({ kind: 'record', record: HOLD }));
    expect(await runLogFile({ cwd: process.env.PLOT_REPO_ROOT }).read()).toEqual(answered([]));
  });

  it('lifts the hold in the repository\'s state home and exits 0', async () => {
    const store = await repoWithHold(HOLD);
    const out = vi.fn();
    expect(await run(['pr-hold-lift', '3940', '--who', 'eins78'], HERE, out)).toBe(0);
    expect(out).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: true, act: 'lift', pr: 3940, by: 'eins78' });
    expect(await store.read(3940)).toMatchObject(answered({ kind: 'record', record: { act: 'lift', by: 'eins78' } }));
    const log = await runLogFile({ cwd: process.env.PLOT_REPO_ROOT }).read();
    expect(log.ok && log.value.map((l) => [l.step, l.pr, personOutcome(l.outcome)])).toEqual([
      ['person', '3940', { kind: 'person', act: 'pr-hold-lift', detail: '#3940' }],
    ]);
  });

  it('refuses a lift of a PR with no hold as not-held and exits 1', async () => {
    const store = await repoWithHold(null);
    const out = vi.fn();
    expect(await run(['pr-hold-lift', '3940'], HERE, out)).toBe(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'not-held' });
    expect(await store.read(3940)).toEqual(answered({ kind: 'absent' }));
    expect(await runLogFile({ cwd: process.env.PLOT_REPO_ROOT }).read()).toEqual(answered([]));
  });
});
