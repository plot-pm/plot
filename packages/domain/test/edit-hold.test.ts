import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { editHoldAt } from '../src/adapters/edit-hold/edit-hold-file.ts';
import {
  EDIT_HOLD_VERSION,
  decodeEditHoldAmend,
  decodeEditHoldPerson,
  encodeEditHold,
  editHoldStem,
  type EditHoldAmendReading,
  type EditHoldAmendRecord,
  type EditHoldPersonReading,
  type EditHoldPersonRecord,
} from '../src/entities/edit-hold.ts';
import { editHeldOnBranch, editHeldOnRow, editHold, editHoldPid, type EditHoldAmendReadings } from '../src/rules/edit-hold.ts';
import { editHoldAt as holdAt, editHoldLiftAt, type EditHoldPorts } from '../src/workflows/edit-hold.ts';
import type { EditHoldStore } from '../src/ports/edit-hold.ts';
import { failed } from '../src/port-result.ts';

const BRANCH = 'bug/a-claim-only-release-asks-the-pr-index';
const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const MOVED = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const personRecord: EditHoldPersonRecord = {
  v: EDIT_HOLD_VERSION, branch: BRANCH, act: 'hold', at: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: 'hand edit',
};
const personHold: EditHoldPersonReading = { kind: 'record', record: personRecord };
const personLift: EditHoldPersonReading = {
  kind: 'record',
  record: { v: EDIT_HOLD_VERSION, branch: BRANCH, act: 'lift', at: '2026-12-07T16:00:00.000Z', by: 'jwloka', reason: '' },
};
const absent = { kind: 'absent' } as const;
const amendRecord: EditHoldAmendRecord = {
  v: EDIT_HOLD_VERSION, branch: BRANCH, pr: 3971, head: HEAD, at: '2026-12-07T15:40:00.000Z', by: 'jwloka',
  pid: 4242, pidStartedAt: 'Mon Dec  7 15:40:01 2026',
};
const amendReading: EditHoldAmendReading = { kind: 'record', record: amendRecord };
const noAmend: EditHoldAmendReadings = { reading: absent, pid: 'unread', rowHead: null };
const amend = (over: Partial<EditHoldAmendReadings>): EditHoldAmendReadings => ({ reading: amendReading, pid: 'alive', rowHead: HEAD, ...over });

describe('editHold', () => {
  it('holds a branch a person holds', () => {
    expect(editHold(BRANCH, personHold, noAmend)).toEqual({
      holds: true, word: 'person-hold', branch: BRANCH, since: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: 'hand edit',
    });
  });

  it('holds nothing after a lift and with no file', () => {
    expect(editHold(BRANCH, personLift, noAmend)).toEqual({ holds: false, reason: 'lifted' });
    expect(editHold(BRANCH, absent, noAmend)).toEqual({ holds: false, reason: 'no-record' });
  });

  it('holds a branch whose file does not read as edit-hold-unreadable', () => {
    expect(editHold(BRANCH, { kind: 'unreadable' }, noAmend)).toEqual({ holds: true, word: 'edit-hold-unreadable', branch: BRANCH });
    expect(editHold(BRANCH, absent, { reading: { kind: 'unreadable' }, pid: 'unread', rowHead: null })).toMatchObject({
      holds: true, word: 'edit-hold-unreadable',
    });
  });

  it('holds while the amendment pid lives with its start time, though the head moved', () => {
    expect(editHold(BRANCH, absent, amend({ pid: 'alive', rowHead: MOVED }))).toMatchObject({ holds: true, word: 'amending', pr: 3971 });
  });

  it('holds while the row head equals the recorded head, though the pid is dead', () => {
    expect(editHold(BRANCH, absent, amend({ pid: 'dead', rowHead: HEAD }))).toMatchObject({ holds: true, word: 'amending' });
  });

  it('holds with no pid recorded yet', () => {
    const { pid: _pid, pidStartedAt: _start, ...unstarted } = amendRecord;
    expect(editHold(BRANCH, absent, { reading: { kind: 'record', record: unstarted }, pid: 'dead', rowHead: MOVED })).toMatchObject({ holds: true });
  });

  it('holds with an unread row or an unread pid', () => {
    expect(editHold(BRANCH, absent, amend({ pid: 'dead', rowHead: null }))).toMatchObject({ holds: true });
    expect(editHold(BRANCH, absent, amend({ pid: 'unread', rowHead: MOVED }))).toMatchObject({ holds: true });
  });

  it('holds nothing once the pid is dead and the head moved', () => {
    expect(editHold(BRANCH, absent, amend({ pid: 'dead', rowHead: MOVED }))).toEqual({ holds: false, reason: 'amend-ended' });
  });

  it('keeps a person hold after the amendment run ended', () => {
    expect(editHold(BRANCH, personHold, amend({ pid: 'dead', rowHead: MOVED }))).toMatchObject({ holds: true, word: 'person-hold' });
  });
});

describe('editHeldOnBranch', () => {
  const openRow = (headSha: string) => ({ number: 3971, head: BRANCH, state: 'OPEN' as const, headSha });

  it('holds a person hold with no PR row', () => {
    expect(editHeldOnBranch({ person: personHold, amend: absent, pid: 'unread' }, BRANCH, [])).toBe(true);
  });

  it('holds a failed read', () => {
    expect(editHeldOnBranch('unaskable', BRANCH, [])).toBe(true);
  });

  it('holds a dead amendment run while the index has no open row for its PR', () => {
    expect(editHeldOnBranch({ person: absent, amend: amendReading, pid: 'dead' }, BRANCH, [])).toBe(true);
  });

  it('ends a dead amendment run once its PR row carries a new head', () => {
    expect(editHeldOnBranch({ person: absent, amend: amendReading, pid: 'dead' }, BRANCH, [openRow(MOVED)])).toBe(false);
    expect(editHeldOnBranch({ person: absent, amend: amendReading, pid: 'dead' }, BRANCH, [openRow(HEAD)])).toBe(true);
  });

  it('does not hold a lifted branch', () => {
    expect(editHeldOnBranch({ person: personLift, amend: absent, pid: 'unread' }, BRANCH, [])).toBe(false);
  });
});

describe('editHeldOnRow', () => {
  const row = (over: Partial<{ number: number; state: 'OPEN' | 'MERGED'; headSha: string | undefined }> = {}) =>
    ({ number: 3971, head: BRANCH, state: 'OPEN' as const, headSha: MOVED, ...over });
  const deadRun = { person: absent, amend: amendReading, pid: 'dead' } as const;

  it('holds nothing with no reading, and holds a failed read', () => {
    expect(editHeldOnRow(undefined, row())).toBe(false);
    expect(editHeldOnRow('unaskable', null)).toBe(true);
  });

  it('holds nothing with no row', () => {
    expect(editHeldOnRow(deadRun, null)).toBe(false);
  });

  it('ends a dead amendment run once its open row carries a new head', () => {
    expect(editHeldOnRow(deadRun, row())).toBe(false);
  });

  it('holds a dead amendment run where the row is not its open PR or carries no head', () => {
    expect(editHeldOnRow(deadRun, row({ number: 1 }))).toBe(true);
    expect(editHeldOnRow(deadRun, row({ state: 'MERGED' }))).toBe(true);
    expect(editHeldOnRow(deadRun, row({ headSha: undefined }))).toBe(true);
  });

  it('holds a person hold on any row', () => {
    expect(editHeldOnRow({ person: personHold, amend: absent, pid: 'unread' }, row())).toBe(true);
  });
});

describe('editHoldPid', () => {
  const started = new Date(2026, 11, 7, 15, 40, 1).getTime();

  it('reads alive where the pid runs with its recorded start', () => {
    expect(editHoldPid(amendRecord, true, started)).toBe('alive');
  });

  it('reads a recycled pid with another start time as dead', () => {
    expect(editHoldPid(amendRecord, true, started + 3_600_000)).toBe('dead');
  });

  it('reads a gone pid as dead and an unanswered table as unread', () => {
    expect(editHoldPid(amendRecord, false, null)).toBe('dead');
    expect(editHoldPid(amendRecord, null, null)).toBe('unread');
  });

  it('reads a record with no readable start as unread', () => {
    expect(editHoldPid({ ...amendRecord, pidStartedAt: '' }, true, started)).toBe('unread');
    expect(editHoldPid({ ...amendRecord, pidStartedAt: 'yesterday' }, true, started)).toBe('unread');
    const { pidStartedAt: _dropped, ...noStart } = amendRecord;
    expect(editHoldPid(noStart, true, started)).toBe('unread');
    expect(editHoldPid(amendRecord, true, null)).toBe('unread');
  });
});

describe('the edit-hold record decoders', () => {
  it('decodes a written record back to itself', () => {
    expect(decodeEditHoldPerson(encodeEditHold(personRecord))).toEqual(personRecord);
    expect(decodeEditHoldAmend(encodeEditHold(amendRecord))).toEqual(amendRecord);
  });

  it('reads empty text, unparseable JSON, another version and another shape as no record', () => {
    expect(decodeEditHoldPerson('  \n')).toBeNull();
    expect(decodeEditHoldPerson('{')).toBeNull();
    expect(decodeEditHoldPerson(encodeEditHold({ ...personRecord, v: EDIT_HOLD_VERSION + 1 } as unknown as EditHoldPersonRecord))).toBeNull();
    expect(decodeEditHoldAmend(encodeEditHold(personRecord))).toBeNull();
  });
});

describe('editHoldStem', () => {
  it('encodes / and . so no branch name is a path and no stem collides', () => {
    expect(editHoldStem('feature/a.b')).toBe('feature%2Fa%2Eb');
    expect(editHoldStem('x.amend')).not.toBe(`${editHoldStem('x')}.amend`);
  });
});

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'edit-hold-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('editHoldAt (file adapter)', () => {
  it('writes both records under the encoded stem and reads them back', async () => {
    const dir = scratch();
    const store = editHoldAt(dir);
    expect((await store.writePerson(personRecord)).ok).toBe(true);
    expect((await store.writeAmend(amendRecord)).ok).toBe(true);
    expect(readdirSync(dir).sort()).toEqual([`${editHoldStem(BRANCH)}.amend.json`, `${editHoldStem(BRANCH)}.json`]);
    expect(await store.readPerson(BRANCH)).toEqual({ ok: true, value: personHold });
    expect(await store.readAmend(BRANCH)).toEqual({ ok: true, value: amendReading });
  });

  it('reads no file as absent and a file that does not decode as unreadable', async () => {
    const dir = scratch();
    const store = editHoldAt(dir);
    expect(await store.readPerson(BRANCH)).toEqual({ ok: true, value: { kind: 'absent' } });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${editHoldStem(BRANCH)}.json`), '{');
    expect(await store.readPerson(BRANCH)).toEqual({ ok: true, value: { kind: 'unreadable' } });
  });

  it('removes the amendment record, and a missing one answers removed', async () => {
    const dir = scratch();
    const store = editHoldAt(dir);
    await store.writeAmend(amendRecord);
    expect((await store.removeAmend(BRANCH)).ok).toBe(true);
    expect(existsSync(join(dir, `${editHoldStem(BRANCH)}.amend.json`))).toBe(false);
    expect((await store.removeAmend(BRANCH)).ok).toBe(true);
  });
});

describe('the edit-hold writers', () => {
  const portsIn = (dir: string, caller: EditHoldPorts['caller'] = 'person', clock = 1_765_000_000_000): EditHoldPorts => ({
    caller, who: 'jwloka', store: editHoldAt(dir), now: () => clock,
  });

  it('refuses an unattended caller before any read', async () => {
    const reads: string[] = [];
    const store = new Proxy(editHoldAt(scratch()), { get: (target, key) => { reads.push(String(key)); return Reflect.get(target, key); } });
    const ports: EditHoldPorts = { caller: 'unattended', who: 'x', store, now: () => 0 };
    expect(await holdAt(ports, BRANCH)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(await editHoldLiftAt(ports, BRANCH)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(reads).toEqual([]);
  });

  it('refuses a second hold as already-held and leaves at unmoved', async () => {
    const dir = scratch();
    const first = await holdAt(portsIn(dir, 'person', 1_000), BRANCH, 'hand edit');
    expect(first).toMatchObject({ ok: true, act: 'hold', at: new Date(1_000).toISOString() });
    expect(await holdAt(portsIn(dir, 'person', 2_000), BRANCH)).toMatchObject({ ok: false, reason: 'already-held' });
    const text = readFileSync(join(dir, `${editHoldStem(BRANCH)}.json`), 'utf8');
    expect(JSON.parse(text).at).toBe(new Date(1_000).toISOString());
  });

  it('lifts by writing lift and removing the amendment record', async () => {
    const dir = scratch();
    await editHoldAt(dir).writeAmend(amendRecord);
    expect(await editHoldLiftAt(portsIn(dir), BRANCH)).toMatchObject({ ok: true, act: 'lift' });
    expect(existsSync(join(dir, `${editHoldStem(BRANCH)}.amend.json`))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, `${editHoldStem(BRANCH)}.json`), 'utf8'))).toMatchObject({ act: 'lift' });
  });

  it('refuses a lift where neither record holds as not-held', async () => {
    const dir = scratch();
    expect(await editHoldLiftAt(portsIn(dir), BRANCH)).toMatchObject({ ok: false, reason: 'not-held' });
    await holdAt(portsIn(dir), BRANCH);
    await editHoldLiftAt(portsIn(dir), BRANCH);
    expect(await editHoldLiftAt(portsIn(dir), BRANCH)).toMatchObject({ ok: false, reason: 'not-held' });
  });
});

describe('the edit-hold writers on a broken store', () => {
  const holding: EditHoldPersonReading = personHold;
  const store = (over: Partial<EditHoldStore>): EditHoldStore => ({
    readPerson: async () => ({ ok: true, value: absent }),
    readAmend: async () => ({ ok: true, value: absent }),
    writePerson: async () => ({ ok: true, value: undefined }),
    writeAmend: async () => ({ ok: true, value: undefined }),
    removeAmend: async () => ({ ok: true, value: undefined }),
    ...over,
  });
  const ports = (over: Partial<EditHoldStore>): EditHoldPorts => ({ caller: 'person', who: 'jwloka', store: store(over), now: () => 0 });

  it('refuses a hold as unaskable where the person record cannot be read or written', async () => {
    expect(await holdAt(ports({ readPerson: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(await holdAt(ports({ writePerson: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('refuses a lift as unaskable where either record cannot be read', async () => {
    expect(await editHoldLiftAt(ports({ readPerson: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(await editHoldLiftAt(ports({ readAmend: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('refuses a lift as unaskable where the lift cannot be written or the amendment record cannot be removed', async () => {
    const held = { readPerson: async () => ({ ok: true as const, value: holding }) };
    expect(await editHoldLiftAt(ports({ ...held, writePerson: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(await editHoldLiftAt(ports({ ...held, removeAmend: async () => failed() }), BRANCH)).toMatchObject({ ok: false, reason: 'unaskable' });
  });
});
