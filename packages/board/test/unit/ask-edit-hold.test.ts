import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { answered } from '@plot-pm/domain';
import { editHoldFile, runLogFile } from '@plot-pm/domain/adapters';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import type { EditHoldAmendRecord, EditHoldPersonRecord } from '@plot-pm/domain/entities/edit-hold';

// Registers the fleet subcommands the plot-ask bundle composes into `run`.
import '../../src/server/fleet-ask-commands.ts';
import { run } from '../../src/server/entry/main.ts';
import { removeTree } from '../rm-tree.ts';
import { gitStateHome } from '../state-home-root.ts';

/** `plot-ask.mjs edit-hold <branch>` and `edit-hold-lift <branch>` over a real state home. */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const BRANCH = 'bug/a-claim-only-release-asks-the-pr-index';
const HOLD: EditHoldPersonRecord = { v: 1, branch: BRANCH, act: 'hold', at: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: 'hand edit' };
const AMEND: EditHoldAmendRecord = { v: 1, branch: BRANCH, pr: 3971, head: 'a'.repeat(40), at: '2026-12-07T15:40:00.000Z', by: 'jwloka' };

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

const repoWith = async (person: EditHoldPersonRecord | null, amend: EditHoldAmendRecord | null = null) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-edit-hold-'));
  made.push(repoRoot);
  const store = editHoldFile(gitStateHome(repoRoot));
  if (person !== null) expect((await store.writePerson(person)).ok).toBe(true);
  if (amend !== null) expect((await store.writeAmend(amend)).ok).toBe(true);
  process.env.PLOT_REPO_ROOT = repoRoot;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_UNATTENDED;
  return store;
};

const HOLD_USAGE = 'usage: plot-ask.mjs edit-hold <branch> [--reason <text>] [--who <name>]\n';
const LIFT_USAGE = 'usage: plot-ask.mjs edit-hold-lift <branch> [--who <name>]\n';
const lineOf = (out: ReturnType<typeof vi.fn>): unknown => JSON.parse(String(out.mock.calls[0]?.[0]));

describe('plot-ask edit-hold argv', () => {
  it.each([
    ['no branch', ['edit-hold'], HOLD_USAGE],
    ['a flag as the branch', ['edit-hold', '--who', 'x'], HOLD_USAGE],
    ['--reason with no text', ['edit-hold', BRANCH, '--reason'], HOLD_USAGE],
    ['an unknown flag', ['edit-hold', BRANCH, '--force', 'x'], HOLD_USAGE],
    ['no branch on a lift', ['edit-hold-lift'], LIFT_USAGE],
    ['--reason on a lift', ['edit-hold-lift', BRANCH, '--reason', 'x'], LIFT_USAGE],
  ])('exits 2 with the usage line for %s', async (_name, argv, usage) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.fn();
    expect(await run(argv, '/nonexistent', out)).toBe(2);
    expect(err).toHaveBeenCalledWith(usage);
    expect(out).not.toHaveBeenCalled();
  });
});

describe('plot-ask edit-hold and edit-hold-lift', () => {
  it.each(['edit-hold', 'edit-hold-lift'])('%s refuses PLOT_UNATTENDED=1, exits 1 and writes nothing', async (act) => {
    const store = await repoWith(null, AMEND);
    process.env.PLOT_UNATTENDED = '1';
    const out = vi.fn();
    expect(await run([act, BRANCH], HERE, out)).toBe(1);
    expect(lineOf(out)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(await store.readPerson(BRANCH)).toEqual(answered({ kind: 'absent' }));
    expect(await store.readAmend(BRANCH)).toEqual(answered({ kind: 'record', record: AMEND }));
  });

  it('holds a branch, exits 0, and refuses a second hold as already-held with at unmoved', async () => {
    const store = await repoWith(null);
    const out = vi.fn();
    expect(await run(['edit-hold', BRANCH, '--reason', 'hand edit', '--who', 'jwloka'], HERE, out)).toBe(0);
    expect(lineOf(out)).toMatchObject({ ok: true, act: 'hold', branch: BRANCH, by: 'jwloka', reason: 'hand edit' });
    const first = await store.readPerson(BRANCH);
    const again = vi.fn();
    expect(await run(['edit-hold', BRANCH, '--who', 'eins78'], HERE, again)).toBe(1);
    expect(lineOf(again)).toMatchObject({ ok: false, reason: 'already-held' });
    expect(await store.readPerson(BRANCH)).toEqual(first);
    const log = await runLogFile({ cwd: process.env.PLOT_REPO_ROOT }).read();
    expect(log.ok && log.value.map((l) => [l.step, l.branch, personOutcome(l.outcome)])).toEqual([
      ['person', BRANCH, { kind: 'person', act: 'edit-hold', detail: BRANCH }],
    ]);
  });

  it('lifts by writing lift and removing the amendment record, and exits 0', async () => {
    const store = await repoWith(HOLD, AMEND);
    const out = vi.fn();
    expect(await run(['edit-hold-lift', BRANCH, '--who', 'eins78'], HERE, out)).toBe(0);
    expect(lineOf(out)).toMatchObject({ ok: true, act: 'lift', branch: BRANCH, by: 'eins78' });
    expect(await store.readPerson(BRANCH)).toMatchObject(answered({ kind: 'record', record: { act: 'lift', by: 'eins78' } }));
    expect(await store.readAmend(BRANCH)).toEqual(answered({ kind: 'absent' }));
  });

  it('refuses a lift where neither record holds as not-held and exits 1', async () => {
    const store = await repoWith(null);
    const out = vi.fn();
    expect(await run(['edit-hold-lift', BRANCH], HERE, out)).toBe(1);
    expect(lineOf(out)).toMatchObject({ ok: false, reason: 'not-held' });
    expect(await store.readPerson(BRANCH)).toEqual(answered({ kind: 'absent' }));
  });
});
