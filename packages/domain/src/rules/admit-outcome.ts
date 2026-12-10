import type { RunLogLine } from '../ports/run-log.js';

/** A refusal reason as `admit` names it: lower case, digits and dashes. */
const REASON = /^[a-z][a-z0-9-]*$/;

/** One `admit` run-log line's outcome, decoded. */
export type AdmitOutcome =
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string }
  | { readonly kind: 'unparseable' };

/**
 * Encodes a refused `admit` as an `admit` run-log line's outcome,
 * `refused <reason>: <detail>`, the inverse of {@link admitOutcome}.
 *
 * Every run of white space in the detail, line breaks included, becomes one
 * space, so the outcome is one line.
 *
 * @param reason - the refusal reason `admit` printed.
 * @param detail - the refusal's text; may be empty.
 * @returns the outcome text, or `null` where the reason is not lower case, digits and dashes.
 */
export const encodeAdmitOutcome = (reason: string, detail: string): string | null =>
  REASON.test(reason) ? `refused ${reason}: ${detail.replace(/\s+/g, ' ').trim()}` : null;

/**
 * Decodes an `admit` run-log line's outcome, `refused <reason>: <detail>`.
 *
 * The text splits on its first `: `, so the detail may hold `:`.
 *
 * @param text - the line's outcome field.
 * @returns the reason and the detail, or `unparseable`.
 */
export const admitOutcome = (text: string): AdmitOutcome => {
  const m = /^refused ([a-z][a-z0-9-]*): ?(.*)$/s.exec(text);
  return m === null ? { kind: 'unparseable' } : { kind: 'refused', reason: m[1]!, detail: m[2]! };
};

/**
 * The key of one plan's refusal for one reason.
 *
 * @param plan - the plan as a run-log line names it.
 * @param reason - the refusal reason.
 * @returns `<plan>\t<reason>`.
 */
export const admitRefusalKey = (plan: string, reason: string): string => `${plan}\t${reason}`;

/**
 * The plan and reason pairs the run log already holds an `admit` refusal for.
 *
 * @param lines - the run log's lines.
 * @returns the keys {@link admitRefusalKey} builds.
 */
export const admitRefusalsOf = (lines: readonly RunLogLine[]): Set<string> => {
  const keys = new Set<string>();
  for (const line of lines) {
    if (line.step !== 'admit') continue;
    const decoded = admitOutcome(line.outcome);
    if (decoded.kind === 'refused') keys.add(admitRefusalKey(line.plan, decoded.reason));
  }
  return keys;
};
