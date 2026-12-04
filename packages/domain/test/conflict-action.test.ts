import { describe, expect, it } from 'vitest';

import { conflictActionOf, type ConflictActionReadings } from '../src/rules/conflict-action.js';

const base: ConflictActionReadings = { fixer: 'unread', fleet: 'running', liveWorker: false };

describe('conflictActionOf', () => {
  it('names the fixer that merges the default branch in on its next pass', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'fixer', head: 'abc', evidence: 'conflict' } })).toEqual({
      does: 'fixer merges the default branch in',
      reason: 'the fleet fixer merges the default branch in on its next pass',
    });
  });

  it('names the fixer that runs on the PR now', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'hold', reason: 'fixer-in-flight' } })).toEqual({
      does: 'fixer running',
      reason: 'a fleet fixer merges the default branch in now',
    });
  });

  it('names the desk that holds the branch', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'none', why: 'desk-alive' } })).toEqual({
      does: 'desk holds it',
      reason: 'a desk holds the branch, so its agent resolves the conflict and the fixer waits',
    });
  });

  it('names the spent conflict budget', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'hold', reason: 'conflict-attempts-spent' } })).toEqual({
      does: 'fixer budget spent',
      reason: 'the fixer spent its conflict attempts on this PR, so a person merges the default branch in',
    });
  });

  it('names the attempt already made on this head', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'hold', reason: 'conflict-attempted' } })).toEqual({
      does: 'fixer tried this head',
      reason: 'the fixer already tried this head against this base tip; it acts again when either moves',
    });
  });

  it('names the stopped fleet before any fixer verdict', () => {
    expect(conflictActionOf({ ...base, fleet: 'stopped', fixer: { step: 'fixer', head: 'abc', evidence: 'conflict' } })).toEqual({
      does: 'fleet stopped',
      reason: 'the fleet is stopped, so no fixer merges the default branch in',
    });
  });

  it('names the live worker before the fleet and the fixer', () => {
    expect(conflictActionOf({ ...base, liveWorker: true, fleet: 'stopped', fixer: { step: 'fixer', head: 'abc', evidence: 'conflict' } })).toEqual({
      does: 'agent works on it',
      reason: 'an agent runs on the branch, so it resolves the conflict',
    });
  });

  it('says the fixer verdict is not read, never that the fixer will not act', () => {
    const action = conflictActionOf({ ...base, fleet: 'unread' });
    expect(action).toEqual({ does: 'fixer not read', reason: 'the board has not read the fixer\'s verdict for this PR' });
    expect(action.reason).not.toMatch(/no conflict|will not/);
  });

  it('gives the minutes the quiet hour still holds', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'none', why: 'person-pushed-recently', leftMs: 25 * 60_000 } })).toEqual({
      does: 'fixer waits 25m',
      reason: 'a person pushed the head in the last hour; the fixer waits 25 more minutes',
    });
  });

  it('names a fixer that answers another finding first', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'fixer', head: 'abc', evidence: 'high' } })).toEqual({
      does: 'fixer answers high',
      reason: 'the fleet fixer answers a high finding on this head first',
    });
  });

  it('names any other reason by its word', () => {
    expect(conflictActionOf({ ...base, fixer: { step: 'none', why: 'repair-owned' } })).toEqual({
      does: 'fixer: repair-owned',
      reason: 'the fleet fixer does not merge the default branch in: repair-owned',
    });
    expect(conflictActionOf({ ...base, fixer: { step: 'merge', head: 'abc' } })).toEqual({
      does: 'fixer: merge',
      reason: 'the fleet fixer does not merge the default branch in: merge',
    });
    expect(conflictActionOf({ ...base, fixer: { step: 'hold', reason: 'unread' } })).toEqual({
      does: 'fixer: unread',
      reason: 'the fleet fixer does not merge the default branch in: unread',
    });
  });
});
