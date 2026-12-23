import { encodePersonOutcome, type PersonAct } from '@plot-pm/domain/rules/person-outcome';

/** One `person` line as a sink records it. */
export interface PersonLineRecord {
  plan: string;
  branch: string;
  pr: string;
  head: string;
  step: 'person';
  outcome: string;
  at: string;
}

/** Where a person line goes. No implementation of it is part of this repository. */
export interface PersonLineSink {
  /** Records one line; `ok: false` where the write failed. */
  append: (line: PersonLineRecord) => Promise<{ ok: boolean }>;
}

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
 * Appends one `person` line for an act a controller landed.
 *
 * The outcome text is `<act>: <detail>`, built by `encodePersonOutcome`. A
 * caller appends only after the controller answered a landed result.
 *
 * @param log - the sink to append to.
 * @param line - the act, its detail and the fields it knows.
 * @param now - the act's time, epoch milliseconds.
 * @returns whether the append succeeded; `false` for a detail
 *   `encodePersonOutcome` refuses. Never rejects.
 */
export const appendPersonLine = async (log: PersonLineSink, line: PersonLine, now: () => number = Date.now): Promise<boolean> => {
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

/**
 * Appends one `person` line, `<act>: <branch>`, for a desk act that started a run.
 *
 * A `refused` or `failed` outcome appends nothing. A failed append is reported
 * on `warn` and never changes the outcome.
 *
 * @param log - the sink to append to.
 * @param act - the desk act: `continue`, `restart` or `amend`.
 * @param branch - the slice branch the act named.
 * @param outcome - the controller's answer; only `kind: 'started'` is a landed act.
 * @param warn - where a failed append is reported; stderr where absent.
 * @returns `outcome` itself, unchanged. Never rejects.
 */
export const appendDeskActLine = async <T extends { kind: string }>(
  log: PersonLineSink,
  act: Extract<PersonAct, 'continue' | 'restart' | 'amend'>,
  branch: string,
  outcome: T,
  warn: (s: string) => void = (s) => process.stderr.write(s),
): Promise<T> => {
  if (outcome.kind !== 'started') return outcome;
  if (!(await appendPersonLine(log, { act, detail: branch, branch }))) {
    warn(`plot: ${act}: ${branch} started, but could not append its person line\n`);
  }
  return outcome;
};
