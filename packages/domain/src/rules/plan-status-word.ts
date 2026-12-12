import type { PlanStatus } from './phase.js';

/** How a plan card shows its status word. */
export type PlanStatusTone = 'neutral';

/** The word a plan card shows for its status, and the tone it takes. */
export interface PlanStatusWord {
  /** The word the card shows. */
  word: 'proven';
  /** The tone the card draws the word in. */
  tone: PlanStatusTone;
}

/**
 * The status word a plan card shows.
 *
 * Answers `proven` in the `neutral` tone for a `proven` plan, and `null` for
 * every other status and for an absent one.
 *
 * @param status - the plan's measured status; absent where the server sent none.
 * @returns the word and its tone, or `null` where the card shows no word.
 */
export const planStatusWord = (status: PlanStatus | undefined): PlanStatusWord | null =>
  status === 'proven' ? { word: 'proven', tone: 'neutral' } : null;
