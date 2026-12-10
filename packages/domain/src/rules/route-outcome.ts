import { z } from 'zod';

/** The route a finding took: the reviewer's `ticket` is written `same-sprint`. */
// plot-state: classification — one finding's route on one head. A route line
// never transitions into another: a later head or a fixer reroute writes its
// own line, and the reader picks which line answers.
export const RouteSchema = z.enum(['fixer', 'same-sprint', 'next-sprint', 'drop', 'unrouted']);
export type Route = z.infer<typeof RouteSchema>;

/** The reviewer's severity of a finding. */
// plot-state: classification — a finding's severity as the verdict counts it.
export const RouteSeveritySchema = z.enum(['HIGH', 'MEDIUM', 'LOW']);
export type RouteSeverity = z.infer<typeof RouteSeveritySchema>;

/** Who wrote a route line: the reviewer, or the fixer for a reroute (`by fixer`). */
// plot-state: classification — the writer of one route line. A source never
// transitions into another: a fixer reroute writes its own line beside the
// reviewer's.
export const RouteSourceSchema = z.enum(['reviewer', 'fixer']);
export type RouteSource = z.infer<typeof RouteSourceSchema>;

/** Why a text is not a valid route outcome. */
// plot-state: classification — one refusal of one decode or encode. A refusal
// never transitions into another: each call answers its own text.
export const RouteOutcomeRefusedSchema = z.enum(['unparseable', 'unknown-route', 'unknown-severity', 'high-drop', 'unrouted-key', 'no-reason']);

/**
 * One `route` run-log line's outcome, decoded.
 *
 * `route` holds the route, the severity, the finding key `F<n>` where the line
 * names one, the source (`reviewer`, or `fixer` for a fixer reroute) and the
 * reason. `refused` names why the text is not a valid route outcome.
 */
// plot-state: reading — a `route` line's outcome text, decoded on each read of
//                       the run log and never stored; `routeOutcome` is the
//                       only parser and `encodeRouteOutcome` the only writer.
export const RouteOutcomeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('route'),
    route: RouteSchema,
    severity: RouteSeveritySchema,
    key: z.string().regex(/^F[1-9][0-9]*$/).optional(),
    source: RouteSourceSchema,
    reason: z.string().min(1),
  }),
  z.object({
    kind: z.literal('refused'),
    why: RouteOutcomeRefusedSchema,
  }),
]);
export type RouteOutcome = z.infer<typeof RouteOutcomeSchema>;
export type RouteLineOutcome = Extract<RouteOutcome, { kind: 'route' }>;
export type RouteOutcomeRefusal = Extract<RouteOutcome, { kind: 'refused' }>;

const HEAD = /^(\S+) (\S+)(?: (F[1-9][0-9]*))?( by fixer)?$/;

/** The refusal a valid-looking route breaks, or `null`. */
const refusalOf = (route: Route, severity: RouteSeverity, key: string | undefined, reason: string): RouteOutcomeRefusal | null => {
  if (reason.trim() === '') return { kind: 'refused', why: 'no-reason' };
  if (route === 'drop' && severity === 'HIGH') return { kind: 'refused', why: 'high-drop' };
  if (route === 'unrouted' && key !== undefined) return { kind: 'refused', why: 'unrouted-key' };
  return null;
};

/**
 * Decodes a `route` run-log line's outcome,
 * `<route> <severity>[ <key>][ by fixer]: <reason>`.
 *
 * The text splits on its first `: `, so the reason may hold `:` and spaces. A
 * line with no key is valid; a line with no `by fixer` is the reviewer's.
 *
 * @param text - the line's outcome field.
 * @returns the decoded route, or `refused` with `unparseable` (no `: `, or a
 *   head that is not `<route> <severity>[ F<n>][ by fixer]`), `unknown-route`,
 *   `unknown-severity`, `no-reason` (an empty reason), `high-drop` (a HIGH
 *   routed `drop`) or `unrouted-key` (an `unrouted` line that names a key).
 */
export const routeOutcome = (text: string): RouteOutcome => {
  const split = text.indexOf(': ');
  if (split === -1) return { kind: 'refused', why: 'unparseable' };
  const head = HEAD.exec(text.slice(0, split));
  if (head === null) return { kind: 'refused', why: 'unparseable' };
  const route = RouteSchema.safeParse(head[1]);
  if (!route.success) return { kind: 'refused', why: 'unknown-route' };
  const severity = RouteSeveritySchema.safeParse(head[2]);
  if (!severity.success) return { kind: 'refused', why: 'unknown-severity' };
  const key = head[3];
  const reason = text.slice(split + 2);
  const refused = refusalOf(route.data, severity.data, key, reason);
  if (refused !== null) return refused;
  return {
    kind: 'route',
    route: route.data,
    severity: severity.data,
    ...(key === undefined ? {} : { key }),
    source: head[4] === undefined ? 'reviewer' : 'fixer',
    reason,
  };
};

/**
 * Encodes a route as a `route` run-log line's outcome text, the inverse of
 * {@link routeOutcome}.
 *
 * @param line - the route, severity, optional key, source and reason.
 * @returns the outcome text, or `refused` where {@link routeOutcome} would
 *   refuse the text: a malformed key or a reason holding a line break
 *   (`unparseable`), an empty reason, a HIGH `drop`, or an `unrouted` key.
 */
export const encodeRouteOutcome = (line: Omit<RouteLineOutcome, 'kind'>): { kind: 'text'; text: string } | RouteOutcomeRefusal => {
  if (line.key !== undefined && !/^F[1-9][0-9]*$/.test(line.key)) return { kind: 'refused', why: 'unparseable' };
  if (/[\r\n]/.test(line.reason)) return { kind: 'refused', why: 'unparseable' };
  const refused = refusalOf(line.route, line.severity, line.key, line.reason);
  if (refused !== null) return refused;
  const key = line.key === undefined ? '' : ` ${line.key}`;
  const source = line.source === 'fixer' ? ' by fixer' : '';
  return { kind: 'text', text: `${line.route} ${line.severity}${key}${source}: ${line.reason}` };
};
