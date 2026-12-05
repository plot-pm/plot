import { describe, expect, it } from 'vitest';
import { parsePersonDirectory } from '../src/entities/person.js';
import { releasePlanCounts, releasePlanOwnership, releasePlanShown } from '../src/rules/release-plan-shown.js';

const reader = { hostUser: 'me', directory: parsePersonDirectory('me = Me, me@example.com; them = Them') };
const assigned = (assignee: string) => ({ assignee });
const me = assigned('me');
const them = assigned('them');
const nobody = {};

describe('releasePlanOwnership', () => {
  it('reads the reader\'s handle and a declared spelling of it as mine', () => {
    expect(releasePlanOwnership(me, reader)).toBe('mine');
    expect(releasePlanOwnership(assigned('Me'), reader)).toBe('mine');
    expect(releasePlanOwnership({ sprintOwner: 'me' }, reader)).toBe('mine');
  });

  it('reads another Owner as theirs and no Owner as unknown', () => {
    expect(releasePlanOwnership(them, reader)).toBe('theirs');
    expect(releasePlanOwnership(assigned('Them'), reader)).toBe('theirs');
    expect(releasePlanOwnership({ sprintOwner: 'them' }, reader)).toBe('theirs');
    expect(releasePlanOwnership({ approver: 'Them' }, reader)).toBe('theirs');
    expect(releasePlanOwnership(nobody, reader)).toBe('unknown');
    expect(releasePlanOwnership(assigned('  '), reader)).toBe('unknown');
  });

  it('reads an Assignee spelling the People directory does not declare as unknown', () => {
    expect(releasePlanOwnership(assigned('Jan'), reader)).toBe('unknown');
    expect(releasePlanOwnership(assigned('jan@example.com'), reader)).toBe('unknown');
    expect(releasePlanOwnership({ assignee: 'Jan', sprintOwner: 'them' }, reader)).toBe('unknown');
  });

  it('compares the handles alone for a reader with no People directory', () => {
    expect(releasePlanOwnership(me, { hostUser: 'me' })).toBe('mine');
    expect(releasePlanOwnership({ sprintOwner: 'them' }, { hostUser: 'me' })).toBe('theirs');
    expect(releasePlanOwnership(them, { hostUser: 'me' })).toBe('unknown');
  });

  it('reads every Owner as unknown for a reader with no comparable login', () => {
    expect(releasePlanOwnership(me, { hostUser: 'me@example.com' })).toBe('unknown');
  });
});

describe('releasePlanShown', () => {
  it('shows every plan in all', () => {
    for (const readings of [me, them, nobody]) expect(releasePlanShown(readings, reader, 'all')).toBe(true);
  });

  it('hides another Owner\'s plan and keeps an unowned one in mine-and-unknown', () => {
    expect([me, them, nobody, assigned('Jan')].map((r) => releasePlanShown(r, reader, 'mine-and-unknown'))).toEqual([true, false, true, true]);
  });

  it('keeps only the reader\'s plan in mine', () => {
    expect([me, them, nobody, assigned('Jan')].map((r) => releasePlanShown(r, reader, 'mine'))).toEqual([true, false, false, false]);
  });
});

describe('releasePlanCounts', () => {
  it('counts the plans by ownership, one per plan', () => {
    expect(releasePlanCounts(new Map([['a', me], ['b', them], ['c', nobody], ['d', them], ['e', assigned('Jan')]]), reader)).toEqual({ theirs: 2, unknown: 2 });
  });
});
