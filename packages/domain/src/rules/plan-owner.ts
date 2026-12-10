import { declaresSpelling, resolvePerson, type PersonDirectory } from '../entities/person.js';

/** The person fields a plan row's Owner reads, each `''` or absent where nothing names one. */
export interface PlanOwnerReadings {
  /** The plan's `Assignee:` line. */
  readonly assignee?: string;
  /** The Owner handle of a sprint that names the plan. */
  readonly sprintOwner?: string;
  /** The name in the plan's `Approved:` record. */
  readonly approver?: string;
  /** The git author of the commit that added the plan file. */
  readonly author?: string;
}

/**
 * The handle of a person whose spelling the `People` directory declares.
 *
 * @param raw - a free-text person field, such as an approver or a git author.
 * @param directory - the declared `People` spellings.
 * @returns the declared person's handle, or `''` where `raw` is empty or the directory does not declare it.
 */
export const declaredPerson = (raw: string | undefined, directory: PersonDirectory): string => {
  const field = raw?.trim() ?? '';
  return field !== '' && declaresSpelling(field, directory) ? resolvePerson(field, directory).handle : '';
};

/**
 * The Owner a Release delivery plan row shows.
 *
 * The first of these that names someone: the plan's Assignee, the sprint Owner, the approver, the author. The
 * Assignee and the sprint Owner count as written; the approver and the author count only where
 * {@link declaredPerson} answers a handle, because both are free text that can name a channel or a tool. A declared
 * spelling shows as its handle. The approver counts here because the row asks who must act on a delivery; a plan
 * card's assignees, from `planCardFacts`, never name the approver.
 *
 * @param readings - the plan's person fields.
 * @param directory - the declared `People` spellings; absent reads as none.
 * @returns the Owner's handle, the Assignee as written where the directory does not declare it, or `''`.
 */
export const planOwner = (readings: PlanOwnerReadings, directory: PersonDirectory = {}): string => {
  const handle = (raw: string): string => (declaresSpelling(raw, directory) ? resolvePerson(raw, directory).handle : raw);
  const assignee = readings.assignee?.trim() ?? '';
  if (assignee !== '') return handle(assignee);
  const sprintOwner = readings.sprintOwner?.trim() ?? '';
  if (sprintOwner !== '') return sprintOwner;
  return declaredPerson(readings.approver, directory) || declaredPerson(readings.author, directory);
};
