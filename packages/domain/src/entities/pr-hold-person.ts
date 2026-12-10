import { z } from 'zod';

/** The version word a PR hold file carries. Another version reads as unreadable. */
export const PR_HOLD_PERSON_VERSION = 1;

/**
 * A person's last act on one PR's hold: a hold or a lift.
 *
 * The file holds the act only. Whether the PR is held is derived on every read
 * by `prPersonHold` from this record.
 */
export const PrHoldPersonRecordSchema = z
  .object({
    v: z.literal(PR_HOLD_PERSON_VERSION),
    /** The PR's number. */
    pr: z.number().int().positive(),
    /** `hold` holds the PR; `lift` ends the hold. */
    // plot-state: classification — a person may hold after a lift and lift after a hold; each act replaces the last whole.
    act: z.enum(['hold', 'lift']),
    /** When the act was recorded, ISO-8601, this machine's clock. */
    at: z.string(),
    /** Who recorded the act. */
    by: z.string(),
    /** The person's reason for a hold; `''` where none was given and on a lift. */
    reason: z.string(),
  })
  .strict();
export type PrHoldPersonRecord = z.infer<typeof PrHoldPersonRecordSchema>;

/**
 * What the PR hold file of one PR reads.
 *
 * `absent` is no file. `unreadable` is a file that exists and does not decode as
 * a record of this version for that PR.
 */
export type PrHoldReading =
  | { readonly kind: 'absent' }
  | { readonly kind: 'record'; readonly record: PrHoldPersonRecord }
  | { readonly kind: 'unreadable' };

/**
 * Parses the file's text.
 *
 * @param text - the file's contents.
 * @returns the record, or `null` for empty text, unparseable JSON, another `v` or another shape.
 */
export const decodePrHoldPerson = (text: string): PrHoldPersonRecord | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = PrHoldPersonRecordSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodePrHoldPerson = (record: PrHoldPersonRecord): string => `${JSON.stringify(record, null, 2)}\n`;
