/**
 * The `next-sprint` route of a Draft ticket plan that only a person can
 * approve, and the run-log lines that record it.
 *
 * @concept plan-shape
 */
import type { ShapeRoundRecord } from '../entities/shape-round-record.ts';
import type { RunLogLine } from '../entities/run-log-line.ts';
import { approvalArm, type ArmShape } from './approval-arm.ts';
import { personCause } from './person-cause.ts';
import { routeOutcome, type RouteSeverity } from './route-outcome.ts';
import { shapeRefusal } from './shape-refusal.ts';

/** Why a ticket plan waits for a person, as its route line names it. */
export type ShapeRouteCause = 'shape-h' | 'shape-disagreement' | 'shape-o' | 'shape-juror-absent';

/** The reason each cause's route line carries. */
export const SHAPE_ROUTE_REASONS: Readonly<Record<ShapeRouteCause, string>> = {
  'shape-h': 'shape-h — split into separate plans',
  'shape-disagreement': 'shape-disagreement — a person approves the plan',
  'shape-o': 'shape-o — a person approves the plan',
  'shape-juror-absent': 'shape-juror-absent — the shape round ended with no juror letter',
};

/** The readings {@link shapeRouteCause} decides from. */
export interface ShapeRouteReadings {
  /** The plan's slug. */
  readonly slug: string;
  /** The plan's normalized phase. */
  readonly phase: string;
  /** The plan's declared review channel. */
  readonly review: string;
  /** The plan's slice branches. */
  readonly branches: readonly string[];
  /** The shape reading at the plan PR's head. */
  readonly shape: ArmShape;
  /** Whether the shape round for that head has ended ({@link shapeRoundEnded}). */
  readonly roundEnded: boolean;
}

/**
 * Whether a plan's shape-round record says the round for a head has ended.
 *
 * @param record - the record, `none` for no file, or `unreadable`.
 * @param head - the plan PR's current head.
 * @returns true where the record names `head` and reads `start: 'no-command'`
 *   or carries `ended`; false for a record of another head, a started round
 *   with no `ended`, a `failed` or `lost` start, no file and an unreadable file.
 */
export const shapeRoundEnded = (record: ShapeRoundRecord | 'none' | 'unreadable', head: string): boolean =>
  typeof record === 'object' && record.head === head && (record.start === 'no-command' || record.ended !== undefined);

/**
 * The cause a Draft ticket plan's route line names, or `null`.
 *
 * `approve` asks `shapeRefusal` before the arm, and so does this rule: a
 * `shape-h` refusal answers `shape-h`, and every other shape refusal answers
 * `null`, because a person cannot approve past it. Otherwise the plan routes
 * where `approvalArm` answers `person` and `personCause` names a shape cause.
 * `shape-juror-absent` answers only where the round has ended.
 *
 * @param r - the readings.
 * @returns `shape-h` under `on`, `disagree` and `all`; `shape-disagreement`
 *   and `shape-juror-absent` under `disagree` and `all`; `shape-o` under
 *   `all`; `null` under `off` and for every reading that owes no shape route.
 */
export const shapeRouteCause = (r: ShapeRouteReadings): ShapeRouteCause | null => {
  if (r.shape.gates === 'off') return null;
  const refused = shapeRefusal(r.slug, r.shape, r.branches);
  if (refused !== undefined) return refused.reason === 'shape-h' ? 'shape-h' : null;
  const plan = { phase: r.phase, review: r.review };
  if (approvalArm(plan, r.shape) !== 'person') return null;
  const cause = personCause(plan, r.shape);
  if (cause === 'shape-disagree') return 'shape-disagreement';
  if (cause === 'shape-o') return 'shape-o';
  if (cause === 'shape-juror-absent') return r.roundEnded ? 'shape-juror-absent' : null;
  return null;
};

/**
 * The cause a `route` line's reason names, where the reason starts `shape-`.
 *
 * @param reason - the decoded route line's reason.
 * @returns the word before the first space, or `null` for a reason that does
 *   not start `shape-`.
 */
export const shapeRouteWord = (reason: string): string | null =>
  reason.startsWith('shape-') ? reason.replace(/ .*$/s, '') : null;

/**
 * The key of one shape route line.
 *
 * @returns `<pr>\t<head>\t<cause>`.
 */
export const shapeRouteKey = (pr: string, head: string, cause: string): string => `${pr}\t${head}\t${cause}`;

/**
 * The PR, head and cause triples the run log already holds a shape route line for.
 *
 * @param lines - the run log's lines.
 * @returns the keys {@link shapeRouteKey} builds, from every `route` line that
 *   decodes as `next-sprint` with a reason starting `shape-`.
 */
export const shapeRoutesOf = (lines: readonly RunLogLine[]): Set<string> => {
  const keys = new Set<string>();
  for (const line of lines) {
    if (line.step !== 'route') continue;
    const decoded = routeOutcome(line.outcome);
    if (decoded.kind !== 'route' || decoded.route !== 'next-sprint') continue;
    const word = shapeRouteWord(decoded.reason);
    if (word !== null) keys.add(shapeRouteKey(line.pr, line.head, word));
  }
  return keys;
};

/**
 * The severity of a finding's `same-sprint` route line on one head.
 *
 * @param lines - the run log's lines.
 * @param pr - the finding's PR.
 * @param head - the head the ticket covers first.
 * @returns the severity of the first such line, or `null` where none exists.
 */
export const findingRouteSeverity = (lines: readonly RunLogLine[], pr: number, head: string): RouteSeverity | null => {
  for (const line of lines) {
    if (line.step !== 'route' || line.pr !== String(pr) || line.head !== head) continue;
    const decoded = routeOutcome(line.outcome);
    if (decoded.kind === 'route' && decoded.route === 'same-sprint') return decoded.severity;
  }
  return null;
};
