import { resolvePerson, samePerson } from '../entities/person.js';
import type { MineCounts, MineMode } from './mine-mode.js';
import { comparableLogin, type Ownership, type Reader } from './ownership.js';

/**
 * Whose a Release delivery plan row is, by the Owner the row shows.
 *
 * `unknown` where the row names no Owner or the reader has no comparable login. `mine` where the Owner resolves to
 * the reader through the `People` directory, `theirs` otherwise: the Owner is a handle, as {@link planOwner} answers it.
 *
 * @param owner - the row's Owner, `planOwner`'s answer; `''` where the plan names nobody.
 * @param reader - who is reading.
 * @returns `mine`, `theirs` or `unknown`.
 */
export const releasePlanOwnership = (owner: string, reader: Reader): Ownership => {
  const login = comparableLogin(reader);
  const by = owner.trim();
  if (login === '' || by === '') return 'unknown';
  const directory = reader.directory ?? {};
  return samePerson(resolvePerson(login, directory), resolvePerson(by, directory)) ? 'mine' : 'theirs';
};

/**
 * Whether «Mine» shows a Release delivery plan row.
 *
 * Every row shows in `all`. In `mine-and-unknown` a row hides where somebody else owns it. In `mine` only the
 * reader's own row shows, so a row with no Owner hides too.
 *
 * @param owner - the row's Owner, `planOwner`'s answer; `''` where the plan names nobody.
 * @param reader - who is reading.
 * @param mode - the effective «Mine» mode.
 * @returns true where the row shows.
 */
export const releasePlanShown = (owner: string, reader: Reader, mode: MineMode): boolean => {
  if (mode === 'all') return true;
  const answer = releasePlanOwnership(owner, reader);
  return mode === 'mine' ? answer === 'mine' : answer !== 'theirs';
};

/**
 * Counts Release delivery plan rows by ownership, one per plan.
 *
 * @param owners - the Owner of each plan row before the «Mine» filter, keyed by plan slug.
 * @param reader - who is reading.
 * @returns the plans somebody else owns and the plans with no known owner.
 */
export const releasePlanCounts = (owners: ReadonlyMap<string, string>, reader: Reader): MineCounts => {
  const answers = [...owners.values()].map((owner) => releasePlanOwnership(owner, reader));
  return { theirs: answers.filter((a) => a === 'theirs').length, unknown: answers.filter((a) => a === 'unknown').length };
};
