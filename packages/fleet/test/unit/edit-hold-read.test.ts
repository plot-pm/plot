import { describe, expect, it } from 'vitest';
import type { EditHoldAmendRecord } from '@plot-pm/domain/entities/edit-hold';
import { readEditHold } from '../../src/shared/edit-hold-read.js';

const amend: EditHoldAmendRecord = {
  v: 1, branch: 'feature/x', pr: 7, head: 'a'.repeat(40), at: '2026-12-07T10:00:00Z', by: 'jwloka',
};

const storeOf = (amendRead: unknown, personRead: unknown = { ok: true, value: { kind: 'absent' } }) => ({
  readPerson: async () => personRead,
  readAmend: async () => amendRead,
}) as never;

const probeOf = (alive: boolean | null) => {
  const asked: string[] = [];
  return {
    asked,
    probe: {
      alive: (pid: string) => (asked.push(`alive ${pid}`), alive),
      startedAt: (pid: string) => (asked.push(`startedAt ${pid}`), null),
    } as never,
  };
};

describe('readEditHold', () => {
  it('answers unaskable where a read fails', async () => {
    const { probe } = probeOf(true);
    expect(await readEditHold(storeOf({ ok: false, error: 'eio' }), probe, 'feature/x')).toBe('unaskable');
    expect(await readEditHold(storeOf({ ok: true, value: { kind: 'absent' } }, { ok: false, error: 'eio' }), probe, 'feature/x')).toBe('unaskable');
  });

  it('asks the process table nothing where the amendment record names no pid', async () => {
    const { probe, asked } = probeOf(true);
    const out = await readEditHold(storeOf({ ok: true, value: { kind: 'record', record: amend } }), probe, 'feature/x');
    expect(out).toMatchObject({ pid: 'unread', amend: { kind: 'record' } });
    expect(asked).toEqual([]);
  });

  it('reads a named pid that is gone as dead, without asking its start', async () => {
    const { probe, asked } = probeOf(false);
    const record = { ...amend, pid: '4242', pidStartedAt: 'Mon Dec  7 10:00:00 2026' };
    const out = await readEditHold(storeOf({ ok: true, value: { kind: 'record', record } }), probe, 'feature/x');
    expect(out).toMatchObject({ pid: 'dead' });
    expect(asked).toEqual(['alive 4242']);
  });

  it('reads a live pid with no readable start as unread', async () => {
    const { probe, asked } = probeOf(true);
    const record = { ...amend, pid: '4242', pidStartedAt: 'Mon Dec  7 10:00:00 2026' };
    const out = await readEditHold(storeOf({ ok: true, value: { kind: 'record', record } }), probe, 'feature/x');
    expect(out).toMatchObject({ pid: 'unread' });
    expect(asked).toEqual(['alive 4242', 'startedAt 4242']);
  });
});
