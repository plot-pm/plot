import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { encodePersonOutcome, type PersonAct } from '@plot-pm/domain/rules/person-outcome';

/** One landed act of a person, and the line fields the act knows. */
export interface PersonLine {
  /** The act the controller performed. */
  act: PersonAct;
  /** The outcome's detail: a PR such as `#4050`, a branch, a head or a plan slug. */
  detail: string;
  /** The plan file name without `.md`; `''` where no plan names the act. */
  plan?: string;
  /** The branch the act named; `''` where none. */
  branch?: string;
  /** The PR number as a string; `''` where none. */
  pr?: string;
  /** The head commit; `''` where none. */
  head?: string;
}

/**
 * Appends one `person` run-log line for an act a controller landed.
 *
 * The outcome text is `<act>: <detail>`, built by `encodePersonOutcome`. A
 * caller appends only after the controller answered a landed result.
 *
 * @param log - the run log to append to.
 * @param line - the act, its detail and the fields it knows.
 * @param now - the act's time, epoch milliseconds.
 * @returns whether the append succeeded; `false` for a detail
 *   `encodePersonOutcome` refuses. Never rejects.
 */
export const appendPersonLine = async (log: RunLog, line: PersonLine, now: () => number = Date.now): Promise<boolean> => {
  const outcome = encodePersonOutcome({ act: line.act, detail: line.detail });
  if (outcome.kind !== 'text') return false;
  try {
    const appended = await log.append({
      plan: line.plan ?? '',
      branch: line.branch ?? '',
      pr: line.pr ?? '',
      head: line.head ?? '',
      step: 'person',
      outcome: outcome.text,
      at: new Date(now()).toISOString(),
    });
    return appended.ok;
  } catch {
    return false;
  }
};
