import { declaresSpelling, resolvePerson, samePerson } from '../entities/person.ts';
import type { MineCounts, MineMode } from './mine-mode.ts';
import { comparableLogin, type Ownership, type Reader } from './ownership.ts';
import { planOwner, type PlanOwnerReadings } from './plan-owner.ts';

/**
 * Whose a Release delivery plan row is, by the Owner the row shows.
 *
 * The Owner is {@link planOwner}'s answer over the plan's person fields and the reader's `People` directory.
 * `unknown` where the row names no Owner or the reader has no comparable login. `mine` where the Owner resolves to
 * the reader. Otherwise `theirs`, except for an Assignee spelling the directory does not declare: the Assignee is
 * free text, so an undeclared spelling that differs from the login may still be the reader, and is `unknown`.
 *
 * @param readings - the plan's person fields, as `planOwner` reads them.
 * @param reader - who is reading.
 * @returns `mine`, `theirs` or `unknown`.
 */
export const releasePlanOwnership = (readings: PlanOwnerReadings, reader: Reader): Ownership => {
  const login = comparableLogin(reader);
  const directory = reader.directory ?? {};
  const owner = planOwner(readings, directory);
  if (login === '' || owner === '') return 'unknown';
  if (samePerson(resolvePerson(login, directory), resolvePerson(owner, directory))) return 'mine';
  const assignee = readings.assignee?.trim() ?? '';
  return assignee !== '' && !declaresSpelling(assignee, directory) ? 'unknown' : 'theirs';
};

/**
 * Whether «Mine» shows a Release delivery plan row.
 *
 * Every row shows in `all`. In `mine-and-unknown` a row hides where somebody else owns it. In `mine` only the
 * reader's own row shows, so a row with no known Owner hides too.
 *
 * @param readings - the plan's person fields, as `planOwner` reads them.
 * @param reader - who is reading.
 * @param mode - the effective «Mine» mode.
 * @returns true where the row shows.
 */
export const releasePlanShown = (readings: PlanOwnerReadings, reader: Reader, mode: MineMode): boolean => {
  if (mode === 'all') return true;
  const answer = releasePlanOwnership(readings, reader);
  return mode === 'mine' ? answer === 'mine' : answer !== 'theirs';
};

/**
 * Counts Release delivery plan rows by ownership, one per plan.
 *
 * @param plans - the person fields of each plan row before the «Mine» filter, keyed by plan slug.
 * @param reader - who is reading.
 * @returns the plans somebody else owns and the plans with no known owner.
 */
export const releasePlanCounts = (plans: ReadonlyMap<string, PlanOwnerReadings>, reader: Reader): MineCounts => {
  const answers = [...plans.values()].map((readings) => releasePlanOwnership(readings, reader));
  return { theirs: answers.filter((a) => a === 'theirs').length, unknown: answers.filter((a) => a === 'unknown').length };
};
