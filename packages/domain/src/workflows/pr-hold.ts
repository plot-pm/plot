import { PR_HOLD_PERSON_VERSION, type PrHoldPersonRecord } from '../entities/pr-hold-person.ts';
import type { Host } from '../ports/host.ts';
import type { PrHoldPersonStore } from '../ports/pr-hold-person.ts';
import { prPersonHold } from '../rules/pr-hold-person.ts';
import type { Caller } from './decision.ts';

/** Why a PR hold or a lift refused. Each is the end of the action: nothing is written. */
export type PrHoldRefusal = 'unattended' | 'unaskable' | 'already-held' | 'pr-not-open' | 'not-held';

/** What a PR hold or a lift answers, as one JSON line. */
export type PrHoldResult =
  | { readonly ok: true; readonly act: 'hold' | 'lift'; readonly pr: number; readonly at: string; readonly by: string; readonly reason: string }
  | { readonly ok: false; readonly reason: PrHoldRefusal; readonly detail: string };

/** The ports a PR hold or a lift needs. */
export interface PrHoldPorts {
  /** Who asks; an unattended caller is refused before any read. */
  readonly caller: Caller;
  /** The person's name the record carries as `by`. */
  readonly who: string;
  /** The PR hold files. */
  readonly store: PrHoldPersonStore;
  /** The git host; a hold asks its PR state. A lift does not ask it. */
  readonly host: Pick<Host, 'prState'>;
  /** The clock, as epoch milliseconds. */
  readonly now: () => number;
}

const no = (reason: PrHoldRefusal, detail: string): PrHoldResult => ({ ok: false, reason, detail });

const UNATTENDED = 'an unattended caller does not hold or lift a PR. The hold is a person\'s act, and this caller is no person.';

/**
 * Holds the PR `pr` until a person lifts the hold, or refuses.
 *
 * Reads, in order: the caller, the PR's hold file, and the host's PR state. It
 * refuses `already-held` where a person's hold holds the PR, so a second hold
 * does not move `at`; `pr-not-open` where the host reports the PR merged,
 * closed or absent; `unaskable` where the host cannot answer or the file cannot
 * be read or written. A file that does not read is replaced by the hold. On a
 * pass it writes `{ pr, act: 'hold', at, by, reason }` as one whole file.
 *
 * @param ports - the hold's ports.
 * @param pr - the PR's number.
 * @param reason - the person's reason; `''` where none was given.
 * @returns the hold, or the refusal naming its reason.
 */
export const prHoldAt = async (ports: PrHoldPorts, pr: number, reason = ''): Promise<PrHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const reading = await ports.store.read(pr);
  if (!reading.ok) return no('unaskable', `the hold file of PR #${pr} could not be read. Nothing was written.`);
  const held = prPersonHold(pr, reading.value);
  if (held.holds && held.word === 'person-hold') {
    return no('already-held', `PR #${pr} is already held by ${held.by} since ${held.since}. A second hold does not move it.`);
  }
  const lookup = await ports.host.prState(pr);
  if (!lookup.ok) return no('unaskable', `the host could not say whether PR #${pr} is open. Nothing was written.`);
  if (lookup.value === null) return no('pr-not-open', `the host knows no PR #${pr}. Nothing was written.`);
  if (lookup.value.state !== 'OPEN') {
    return no('pr-not-open', `the host reports PR #${pr} as ${lookup.value.state}; only an open PR is held. Nothing was written.`);
  }
  const at = new Date(ports.now()).toISOString();
  const next: PrHoldPersonRecord = { v: PR_HOLD_PERSON_VERSION, pr, act: 'hold', at, by: ports.who, reason };
  const wrote = await ports.store.write(next);
  if (!wrote.ok) return no('unaskable', `the hold file of PR #${pr} could not be written. Nothing holds.`);
  return { ok: true, act: 'hold', pr, at, by: ports.who, reason };
};

/**
 * Lifts the person's hold on the PR `pr`, or refuses.
 *
 * Reads the caller, then the PR's hold file. A missing file and a lift refuse
 * `not-held`. A file that does not read is replaced by the lift, so a person
 * can always end a hold. On a pass it writes `{ pr, act: 'lift', at, by, reason: '' }`.
 * It does not ask the host and does not mark the PR ready.
 *
 * @param ports - the hold's ports; `host` is not read.
 * @param pr - the PR's number.
 * @returns the lift, or the refusal naming its reason.
 */
export const prHoldLiftAt = async (ports: PrHoldPorts, pr: number): Promise<PrHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const reading = await ports.store.read(pr);
  if (!reading.ok) return no('unaskable', `the hold file of PR #${pr} could not be read. Nothing was written.`);
  if (!prPersonHold(pr, reading.value).holds) return no('not-held', `no hold holds PR #${pr}. Nothing was written.`);
  const at = new Date(ports.now()).toISOString();
  const next: PrHoldPersonRecord = { v: PR_HOLD_PERSON_VERSION, pr, act: 'lift', at, by: ports.who, reason: '' };
  const wrote = await ports.store.write(next);
  if (!wrote.ok) return no('unaskable', `the hold file of PR #${pr} could not be written. The hold stays.`);
  return { ok: true, act: 'lift', pr, at, by: ports.who, reason: '' };
};
