// The `editHolds` field of `/api/board`: a view over the edit-hold files,
// derived on every read, and an older payload without it still parses.
import { describe, expect, it } from 'vitest';
import { FleetReadingSchema } from '@plot-pm/domain/entities/fleet';
import { EDIT_HOLD_VERSION } from '@plot-pm/domain/entities/edit-hold';
import type { EditHoldReading } from '@plot-pm/domain/rules/edit-hold';
import { BoardSchema } from '../../src/contract/schema.js';
import { editHoldsOf } from '../../src/server/edit-hold-view.js';

const pulse = FleetReadingSchema.parse({
  main: 'main',
  head: 'abc',
  fetch_failed: false,
  summary: { plans: 1, waves: 1, branches: 3, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
  plans: [{
    file: 'docs/plans/p.md',
    phase: 'Approved',
    slices: [{
      name: 'S',
      verdict: 'eligible',
      branches: [
        { branch: 'feature/held', local_worktree: '/desk/a', worker: 'finished', worker_pid: '', state: 'wip', deferred: false, claimed: '' },
        { branch: 'feature/broken', local_worktree: '/desk/b', worker: 'finished', worker_pid: '', state: 'wip', deferred: false, claimed: '' },
        { branch: 'feature/free', local_worktree: '/desk/c', worker: 'finished', worker_pid: '', state: 'wip', deferred: false, claimed: '' },
        { branch: 'feature/no-desk', local_worktree: '', worker: 'elsewhere', worker_pid: '', state: 'wip', deferred: false, claimed: '' },
      ],
    }],
  }],
});

const held: EditHoldReading = {
  person: { kind: 'record', record: { v: EDIT_HOLD_VERSION, branch: 'feature/held', act: 'hold', at: '2026-12-08T10:00:00.000Z', by: 'jwloka', reason: 'hand edit' } },
  amend: { kind: 'absent' },
  pid: 'unread',
};
const free: EditHoldReading = { person: { kind: 'absent' }, amend: { kind: 'absent' }, pid: 'unread' };

describe('editHoldsOf', () => {
  it('carries the holds of the desks the pulse lists, and reads no branch without a desk', async () => {
    const asked: string[] = [];
    const holds = await editHoldsOf({
      pulse,
      rows: [],
      read: async (branch) => {
        asked.push(branch);
        return branch === 'feature/held' ? held : branch === 'feature/broken' ? 'unaskable' : free;
      },
    });
    expect(holds).toEqual([
      { holds: true, word: 'edit-hold-unreadable', branch: 'feature/broken' },
      { holds: true, word: 'person-hold', branch: 'feature/held', since: '2026-12-08T10:00:00.000Z', by: 'jwloka', reason: 'hand edit' },
    ]);
    expect(asked).not.toContain('feature/no-desk');
  });

  it('answers undefined, never an empty list, where the state home or the pulse is unread', async () => {
    expect(await editHoldsOf({ pulse, rows: [], read: null })).toBeUndefined();
    expect(await editHoldsOf({ pulse: null, rows: [], read: async () => free })).toBeUndefined();
  });
});

describe('the editHolds payload field', () => {
  const base = { generatedAt: '2026-12-08T10:00:00.000Z', columns: [], sprints: [], stories: [], checklist: null };

  it('parses a payload with no editHolds field, and leaves it absent rather than empty', () => {
    const board = BoardSchema.parse(base);
    expect(board.editHolds).toBeUndefined();
    expect(board.unattended).toBeUndefined();
  });

  it('parses each hold word', () => {
    const board = BoardSchema.parse({
      ...base,
      unattended: true,
      editHolds: [
        { holds: true, word: 'person-hold', branch: 'a', since: '2026-12-08T10:00:00.000Z', by: 'jw', reason: '' },
        { holds: true, word: 'amending', branch: 'b', since: '2026-12-08T10:00:00.000Z', by: 'jw', pr: 3971 },
        { holds: true, word: 'edit-hold-unreadable', branch: 'c' },
      ],
    });
    expect(board.editHolds).toHaveLength(3);
    expect(board.unattended).toBe(true);
  });
});
