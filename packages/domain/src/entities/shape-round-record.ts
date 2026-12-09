import { z } from 'zod';

/**
 * The version word a shape-round record carries.
 *
 * A literal, so a future format's file fails the parse and reads as
 * UNREADABLE, never as no record: reading an unknown record as absent starts
 * a second round for the same head.
 */
export const SHAPE_ROUND_RECORD_VERSION = 1;

/**
 * One plan's blind shape round, keyed by the plan's basename and holding the
 * plan PR head the round was started for.
 *
 * fleetd writes `{v, plan, head, at}` BEFORE it starts the `Interrogate
 * command`, then adds `pid` and `pidStartedAt` once the run has a process. A
 * settled round carries `ended` (the time fleetd saw its process gone) or
 * `start` (the round never started, or its record never got a pid).
 */
export const ShapeRoundRecordSchema = z
  .object({
    v: z.literal(SHAPE_ROUND_RECORD_VERSION),
    /** The plan file's basename without `.md`. */
    plan: z.string().min(1),
    /** The plan PR head the round was started for. */
    head: z.string().min(1),
    /** ISO-8601, this machine's clock, written before the start. */
    at: z.string().min(1),
    pid: z.number().int().positive().optional(),
    /** Epoch milliseconds the process started, as the process table reports it. */
    pidStartedAt: z.number().optional(),
    // plot-state: reading — the start that did not happen or never got a pid,
    // recorded once by fleetd's shape-round pass; shapeRoundNext re-reads it.
    start: z.enum(['no-command', 'failed', 'lost']).optional(),
    // plot-state: reading — the time fleetd saw the round's process gone,
    // recorded once by fleetd's shape-round pass; shapeRoundNext re-reads it.
    ended: z.string().min(1).optional(),
  })
  .strict();
export type ShapeRoundRecord = z.infer<typeof ShapeRoundRecordSchema>;

/**
 * Parses a shape-round record file's text.
 *
 * @param text - the file's contents; `''` for a file that does not exist.
 * @returns `'none'` for empty text, `'unreadable'` for text that is not a
 *   record this version recognises, or the decoded record.
 */
export const decodeShapeRoundRecord = (text: string): ShapeRoundRecord | 'none' | 'unreadable' => {
  if (text.trim() === '') return 'none';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'unreadable';
  }
  const result = ShapeRoundRecordSchema.safeParse(parsed);
  return result.success ? result.data : 'unreadable';
};

/**
 * Renders a shape-round record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeShapeRoundRecord = (record: ShapeRoundRecord): string => `${JSON.stringify(record, null, 2)}\n`;
