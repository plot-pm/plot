import { z } from 'zod';

/** The version word a route decision file carries. Another version reads as unreadable. */
export const ROUTE_DECISION_VERSION = 1;

/**
 * A person's decision on one PR head that holds as `route-next-sprint`.
 *
 * The file holds what the person did. Whether the decision is open is derived
 * on every read by `routeDecisionReading` from this record, the PR's current
 * head and the fixer attempts record.
 */
export const RouteDecisionRecordSchema = z
  .object({
    v: z.literal(ROUTE_DECISION_VERSION),
    /** The PR's number. */
    pr: z.number().int().positive(),
    /** The head SHA the decision names. */
    head: z.string().min(1),
    /** `accept` ends the hold with the findings on the ticket; `fixer` sends the findings to the fixer. */
    // plot-state: classification — a person decides once per hold; a later hold of the same head takes either decision whatever the last one was.
    decision: z.enum(['accept', 'fixer']),
    /** When the decision was recorded, ISO-8601, this machine's clock. */
    at: z.string(),
    /** Who recorded the decision. */
    by: z.string(),
    /**
     * The started HIGH fixer attempts on `head` when the decision was written.
     * A `fixer` decision is closed once the head carries more. Absent reads as 0.
     */
    attempts: z.number().int().nonnegative().optional(),
  })
  .strict();
export type RouteDecisionRecord = z.infer<typeof RouteDecisionRecordSchema>;

/** The decision a person takes on a held head. */
export type RouteDecisionWord = RouteDecisionRecord['decision'];

/**
 * What the route decision file of one PR reads.
 *
 * `absent` is no file. `unreadable` is a file that exists and does not decode as
 * a record of this version for that PR.
 */
export type RouteDecisionFileReading =
  | { readonly kind: 'absent' }
  | { readonly kind: 'record'; readonly record: RouteDecisionRecord }
  | { readonly kind: 'unreadable' };

/**
 * Parses the file's text.
 *
 * @param text - the file's contents.
 * @returns the record, or `null` for empty text, unparseable JSON, another `v` or another shape.
 */
export const decodeRouteDecision = (text: string): RouteDecisionRecord | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = RouteDecisionRecordSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeRouteDecision = (record: RouteDecisionRecord): string => `${JSON.stringify(record, null, 2)}\n`;
