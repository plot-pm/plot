import { z } from 'zod';

/** The version word the automatic hold file carries. Another version reads as no record. */
export const RELEASE_HOLD_VERSION = 1;

/**
 * fleetd's automatic hold of one release PR: the head it names, when the hold
 * on that head started, and the budget it has spent.
 *
 * The file holds facts only. Whether merges are held is derived on every pass
 * by `autoReleaseHold` from this record, the release PR's index row and the clock.
 */
export const ReleaseHoldRecordSchema = z
  .object({
    v: z.literal(RELEASE_HOLD_VERSION),
    /** The release PR's number. The budget belongs to this PR. */
    pr: z.number().int().positive(),
    /** The release PR head commit the last pass read. */
    head: z.string().min(1),
    /** When the hold on `head` started, ISO-8601; `null` where no hold runs on `head`. */
    since: z.string().nullable(),
    /** The milliseconds held for `pr` while fleetd ran, over every head. */
    spentMs: z.number().int().nonnegative(),
    /**
     * The `at` of the person lift that ended the hold on `head`, ISO-8601; absent
     * where no lift ended it. A pass on the same head reads it as an ended hold.
     */
    liftedAt: z.string().optional(),
    /** When the last pass wrote the record, ISO-8601, this machine's clock. */
    at: z.string(),
  })
  .strict();
export type ReleaseHoldRecord = z.infer<typeof ReleaseHoldRecordSchema>;

/**
 * Parses the file's text.
 *
 * @param text - the file's contents.
 * @returns the record, or `null` for empty text, unparseable JSON, another `v` or another shape.
 */
export const decodeReleaseHold = (text: string): ReleaseHoldRecord | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = ReleaseHoldRecordSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeReleaseHold = (record: ReleaseHoldRecord): string => `${JSON.stringify(record, null, 2)}\n`;
