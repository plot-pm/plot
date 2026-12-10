import { EDIT_HOLD_VERSION, type EditHoldPersonRecord } from '../entities/edit-hold.js';
import type { EditHoldStore } from '../ports/edit-hold.js';
import { editHold } from '../rules/edit-hold.js';
import type { Caller } from './decision.js';

/** Why an edit hold or a lift refused. Each is the end of the action: nothing is written. */
export type EditHoldRefusal = 'unattended' | 'unaskable' | 'already-held' | 'not-held';

/** What an edit hold or a lift answers, as one JSON line. */
export type EditHoldResult =
  | { readonly ok: true; readonly act: 'hold' | 'lift'; readonly branch: string; readonly at: string; readonly by: string; readonly reason: string }
  | { readonly ok: false; readonly reason: EditHoldRefusal; readonly detail: string };

/** The ports an edit hold or a lift needs. */
export interface EditHoldPorts {
  /** Who asks; an unattended caller is refused before any read. */
  readonly caller: Caller;
  /** The person's name the record carries as `by`. */
  readonly who: string;
  /** The edit-hold files. */
  readonly store: EditHoldStore;
  /** The clock, as epoch milliseconds. */
  readonly now: () => number;
}

const no = (reason: EditHoldRefusal, detail: string): EditHoldResult => ({ ok: false, reason, detail });

const UNATTENDED = 'an unattended caller does not hold or lift a branch for a hand edit. The hold is a person\'s act, and this caller is no person.';

/**
 * Holds the branch `branch` for a person's hand edit until a person lifts the
 * hold, or refuses.
 *
 * Reads the caller, then the branch's person record. It refuses `already-held`
 * where a person's hold holds the branch, so a second hold does not move `at`,
 * and `unaskable` where the file cannot be read or written. A file that does not
 * read is replaced by the hold. The amendment record is neither read nor
 * written. On a pass it writes `{ branch, act: 'hold', at, by, reason }` as one
 * whole file.
 *
 * @param ports - the hold's ports.
 * @param branch - the branch name.
 * @param reason - the person's reason; `''` where none was given.
 * @returns the hold, or the refusal naming its reason.
 */
export const editHoldAt = async (ports: EditHoldPorts, branch: string, reason = ''): Promise<EditHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const reading = await ports.store.readPerson(branch);
  if (!reading.ok) return no('unaskable', `the edit-hold file of ${branch} could not be read. Nothing was written.`);
  if (reading.value.kind === 'record' && reading.value.record.act === 'hold') {
    const { by, at } = reading.value.record;
    return no('already-held', `${branch} is already held by ${by} since ${at}. A second hold does not move it.`);
  }
  const at = new Date(ports.now()).toISOString();
  const next: EditHoldPersonRecord = { v: EDIT_HOLD_VERSION, branch, act: 'hold', at, by: ports.who, reason };
  const wrote = await ports.store.writePerson(next);
  if (!wrote.ok) return no('unaskable', `the edit-hold file of ${branch} could not be written. Nothing holds.`);
  return { ok: true, act: 'hold', branch, at, by: ports.who, reason };
};

/**
 * Lifts every edit hold on the branch `branch`, or refuses.
 *
 * Reads the caller, then both records. It refuses `not-held` where neither
 * record holds, reading an amendment record as holding wherever it exists,
 * because a lift reads no pid and no index row. A file that does not read is
 * replaced by the lift, so a person can always end a hold. On a pass it writes
 * `{ branch, act: 'lift', at, by, reason: '' }` and then removes the amendment
 * record.
 *
 * @param ports - the lift's ports.
 * @param branch - the branch name.
 * @returns the lift, or the refusal naming its reason.
 */
export const editHoldLiftAt = async (ports: EditHoldPorts, branch: string): Promise<EditHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const person = await ports.store.readPerson(branch);
  const amend = await ports.store.readAmend(branch);
  if (!person.ok || !amend.ok) return no('unaskable', `the edit-hold files of ${branch} could not be read. Nothing was written.`);
  const held = editHold(branch, person.value, { reading: amend.value, pid: 'unread', rowHead: null });
  if (!held.holds) return no('not-held', `no edit hold holds ${branch}. Nothing was written.`);
  const at = new Date(ports.now()).toISOString();
  const next: EditHoldPersonRecord = { v: EDIT_HOLD_VERSION, branch, act: 'lift', at, by: ports.who, reason: '' };
  const wrote = await ports.store.writePerson(next);
  if (!wrote.ok) return no('unaskable', `the edit-hold file of ${branch} could not be written. The hold stays.`);
  const removed = await ports.store.removeAmend(branch);
  if (!removed.ok) return no('unaskable', `the amendment record of ${branch} could not be removed. The amendment hold stays.`);
  return { ok: true, act: 'lift', branch, at, by: ports.who, reason: '' };
};
