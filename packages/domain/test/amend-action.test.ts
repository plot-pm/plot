import { describe, expect, it } from 'vitest';

import { amendAction, editHoldAction, editHoldLine, editHoldViewOf, type AmendFacts } from '../src/rules/amend-action.ts';
import { amendTarget, type AmendRefusal } from '../src/rules/amend-target.ts';
import { editHoldOnBranch, editHeldOnBranch, type EditHold } from '../src/rules/edit-hold.ts';
import { EDIT_HOLD_VERSION } from '../src/entities/edit-hold.ts';

const OPEN = { kind: 'open', number: 3971, head: 'a'.repeat(40) } as const;

/** A dead worker on a desk with an open PR: the one agent Amend acts on. */
const dead: AmendFacts = { unattended: false, busy: false, worker: 'finished', pr: OPEN, fixerInFlight: false };

describe('amendAction', () => {
  it('is enabled for a dead worker with an open PR', () => {
    expect(amendAction(dead)).toEqual({ enabled: true, reason: null });
  });

  it.each<[string, Partial<AmendFacts>, string]>([
    ['an unattended board', { unattended: true }, 'board runs unattended'],
    ['a request in flight', { busy: true }, 'sending'],
    ['no desk on this machine', { worker: 'elsewhere' }, 'no desk on this machine'],
    ['no PR', { pr: { kind: 'none' } }, 'no PR'],
    ['a merged PR', { pr: { kind: 'merged', number: 3971 } }, 'PR merged'],
    ['a closed PR', { pr: { kind: 'closed', number: 3971 } }, 'PR closed'],
    ['an unread PR', { pr: { kind: 'unanswerable' } }, 'PR not read'],
    ['a waiting worker', { worker: 'waiting' }, 'question waiting — use Continue'],
    ['a fixer in flight', { fixerInFlight: true }, 'fixer running on #3971'],
    ['a running worker', { worker: 'running' }, 'worker running'],
  ])('is disabled for %s', (_, change, reason) => {
    expect(amendAction({ ...dead, ...change })).toEqual({ enabled: false, reason });
  });

  it('is enabled for a branch a person holds for an edit', () => {
    // The facts carry no hold at all: a person hold never disables Amend, as
    // `amendTarget` has no edit-hold arm.
    expect(amendAction({ ...dead, worker: 'ended' })).toEqual({ enabled: true, reason: null });
  });

  // Each pair holds both refusals at once; the first one named must win in
  // both the control and the controller.
  const pairs: [AmendRefusal, string, Partial<AmendFacts>][] = [
    ['unattended', 'board runs unattended', { unattended: true, busy: true }],
    ['no-worktree', 'no desk on this machine', { worker: 'elsewhere', pr: { kind: 'none' } }],
    ['no-pr', 'no PR', { pr: { kind: 'none' }, worker: 'waiting' }],
    ['pr-merged', 'PR merged', { pr: { kind: 'merged', number: 3971 }, worker: 'waiting' }],
    ['pr-closed', 'PR closed', { pr: { kind: 'closed', number: 3971 }, fixerInFlight: true }],
    ['pr-unanswerable', 'PR not read', { pr: { kind: 'unanswerable' }, worker: 'waiting' }],
    ['blocked-marker', 'question waiting — use Continue', { worker: 'waiting', fixerInFlight: true }],
    ['fixer-in-flight', 'fixer running on #3971', { worker: 'running', fixerInFlight: true }],
  ];
  it.each(pairs)('names %s first where the next refusal also holds', (refusal, word, change) => {
    const facts = { ...dead, ...change };
    expect(amendAction(facts).reason).toBe(word);
    const controller = amendTarget({
      caller: facts.unattended ? 'unattended' : 'person',
      lookup: 'listed',
      worktree: facts.worker === 'elsewhere' ? '' : '/desk',
      desk: {
        pr: facts.pr,
        blockedMarker: facts.worker === 'waiting',
        fixerInFlight: facts.fixerInFlight,
        loop: facts.worker === 'running' ? { kind: 'alive', pid: '42', source: 'pid' } : { kind: 'none' },
        loopWaitsFree: false,
      },
    });
    expect(controller).toMatchObject({ kind: 'refused', reason: refusal });
  });
});

const BRANCH = 'bug/the-board-amends-a-slice-in-review';
const personHeld: EditHold = { holds: true, word: 'person-hold', branch: BRANCH, since: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: 'hand edit' };
const amending: EditHold = { holds: true, word: 'amending', branch: BRANCH, since: '2026-12-07T15:40:00.000Z', by: 'jwloka', pr: 3971 };
const unreadable: EditHold = { holds: true, word: 'edit-hold-unreadable', branch: BRANCH };

describe('editHoldAction', () => {
  it('offers Hold for edit on a branch nothing holds', () => {
    expect(editHoldAction(null, false)).toEqual({ control: 'hold', label: 'Hold for edit', enabled: true, reason: null });
  });

  it.each([personHeld, amending, unreadable])('offers Lift edit hold on a branch a $word holds', (hold) => {
    expect(editHoldAction(hold, false)).toEqual({ control: 'lift', label: 'Lift edit hold', enabled: true, reason: null });
  });

  it('disables either control on an unattended board, before sending', () => {
    expect(editHoldAction(null, true, true)).toMatchObject({ control: 'hold', enabled: false, reason: 'board runs unattended' });
    expect(editHoldAction(personHeld, true)).toMatchObject({ control: 'lift', enabled: false, reason: 'board runs unattended' });
  });

  it('disables the control while a request is in flight', () => {
    expect(editHoldAction(personHeld, false, true)).toMatchObject({ enabled: false, reason: 'sending' });
  });
});

describe('editHoldViewOf and editHoldLine', () => {
  it('finds the branch among the payload holds and reads null for an absent payload', () => {
    expect(editHoldViewOf([amending], BRANCH)).toBe(amending);
    expect(editHoldViewOf([amending], 'feature/other')).toBeNull();
    expect(editHoldViewOf(undefined, BRANCH)).toBeNull();
  });

  it('names who holds, since when, and why', () => {
    expect(editHoldLine(personHeld)).toBe('held by jwloka since 15:30 UTC · hand edit');
    expect(editHoldLine(amending)).toBe('held by an amendment of #3971 by jwloka since 15:40 UTC');
    expect(editHoldLine(unreadable)).toBe(`held: the edit-hold file of ${BRANCH} does not read · Lift edit hold ends the hold`);
    expect(editHoldLine(null)).toBeNull();
  });

  it('leaves out the time it cannot read and the reason a person did not give', () => {
    expect(editHoldLine({ ...personHeld, since: 'not a time', reason: '' })).toBe('held by jwloka');
  });
});

describe('editHoldOnBranch', () => {
  it('answers the hold editHeldOnBranch reads as held', () => {
    const reading = {
      person: { kind: 'record', record: { v: EDIT_HOLD_VERSION, branch: BRANCH, act: 'hold', at: personHeld.since, by: 'jwloka', reason: 'hand edit' } },
      amend: { kind: 'absent' },
      pid: 'unread',
    } as const;
    expect(editHoldOnBranch(reading, BRANCH, [])).toEqual(personHeld);
    expect(editHeldOnBranch(reading, BRANCH, [])).toBe(true);
    expect(editHoldOnBranch('unaskable', BRANCH, [])).toEqual(unreadable);
  });
});
