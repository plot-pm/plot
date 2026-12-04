import type { SlicePrStep } from './slice-pr-next.js';

/** What the conflict action of a row reads, as values. */
export interface ConflictActionReadings {
  /** fleetd's fixer step for the PR, as `fixerPrNext` answered it; `unread` where nobody read it. */
  readonly fixer: SlicePrStep | 'unread';
  /** The supervisor reading: `stopped` for a supervisor that is down or died, `unread` where nobody could ask. */
  readonly fleet: 'running' | 'stopped' | 'unread';
  /** A worker runs on the PR's branch. */
  readonly liveWorker: boolean;
}

/** What the fleet does about a conflicting PR, in words. */
export interface ConflictAction {
  /** The short form the DO cell of the row shows. */
  readonly does: string;
  /** The sentence the disabled `Resolve conflict` item shows. */
  readonly reason: string;
}

const action = (does: string, reason: string): ConflictAction => ({ does, reason });

/** The words of one fixer step. */
const fixerWords = (step: SlicePrStep): ConflictAction => {
  if (step.step === 'fixer') {
    return step.evidence === 'conflict'
      ? action('fixer merges the default branch in', 'the fleet fixer merges the default branch in on its next pass')
      : action(`fixer answers ${step.evidence}`, `the fleet fixer answers a ${step.evidence} finding on this head first`);
  }
  const why = step.step === 'none' ? step.why : step.step === 'hold' ? step.reason : step.step;
  if (why === 'fixer-in-flight') return action('fixer running', 'a fleet fixer merges the default branch in now');
  if (why === 'desk-alive') return action('desk holds it', 'a desk holds the branch, so its agent resolves the conflict and the fixer waits');
  if (why === 'conflict-attempts-spent') {
    return action('fixer budget spent', 'the fixer spent its conflict attempts on this PR, so a person merges the default branch in');
  }
  if (why === 'conflict-attempted') {
    return action('fixer tried this head', 'the fixer already tried this head against this base tip; it acts again when either moves');
  }
  if (step.step === 'none' && why === 'person-pushed-recently' && step.leftMs !== undefined) {
    const minutes = Math.ceil(step.leftMs / 60_000);
    return action(`fixer waits ${minutes}m`, `a person pushed the head in the last hour; the fixer waits ${minutes} more minutes`);
  }
  return action(`fixer: ${why}`, `the fleet fixer does not merge the default branch in: ${why}`);
};

/**
 * The conflict action a row of a conflicting PR offers: what the fleet does
 * about the conflict, or why it does not.
 *
 * The answer never offers a start: dispatch refuses a branch whose ref exists,
 * and the fleet's conflict fixer merges the base in. In order: a live worker on
 * the branch; a stopped fleet; the fixer's step. A `fixer` step with conflict
 * evidence, a `fixer-in-flight` hold, `desk-alive`, `conflict-attempts-spent`,
 * `conflict-attempted` and `person-pushed-recently` each have their own words;
 * any other step is named by its reason word. A fixer step nobody read answers
 * that it is not read, never that the fixer does not act.
 *
 * @param readings - the fixer step, the supervisor reading and the worker reading.
 * @returns the short form for the DO cell and the sentence for the disabled menu item.
 */
export const conflictActionOf = (readings: ConflictActionReadings): ConflictAction => {
  if (readings.liveWorker) return action('agent works on it', 'an agent runs on the branch, so it resolves the conflict');
  if (readings.fleet === 'stopped') return action('fleet stopped', 'the fleet is stopped, so no fixer merges the default branch in');
  if (readings.fixer === 'unread') return action('fixer not read', 'the board has not read the fixer\'s verdict for this PR');
  return fixerWords(readings.fixer);
};
