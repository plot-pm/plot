import { z } from 'zod';

/** The version word both edit-hold records carry. Another version reads as unreadable. */
export const EDIT_HOLD_VERSION = 1;

/**
 * A person's last act on one branch's edit hold: a hold or a lift.
 *
 * The file holds the act only. Whether the branch is held is derived on every
 * read by `editHold` from this record and the amendment record.
 */
export const EditHoldPersonRecordSchema = z
  .object({
    v: z.literal(EDIT_HOLD_VERSION),
    /** The branch the hold names. */
    branch: z.string().min(1),
    /** `hold` holds the branch; `lift` ends the hold. */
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
export type EditHoldPersonRecord = z.infer<typeof EditHoldPersonRecordSchema>;

/**
 * The record of one amendment run on a branch in review.
 *
 * `pid` and `pidStartedAt` are absent until the run has started. `pidStartedAt`
 * is the process start time as `ps -o lstart=` prints it.
 */
export const EditHoldAmendRecordSchema = z
  .object({
    v: z.literal(EDIT_HOLD_VERSION),
    /** The branch the amendment runs on. */
    branch: z.string().min(1),
    /** The number of the branch's open PR. */
    pr: z.number().int().positive(),
    /** The PR's head SHA when the amendment was recorded. */
    head: z.string().min(1),
    /** When the amendment was recorded, ISO-8601, this machine's clock. */
    at: z.string(),
    /** Who asked for the amendment. */
    by: z.string(),
    /** The amendment run's process id, once it has started. */
    pid: z.number().int().positive().optional(),
    /** The amendment run's start time as `ps -o lstart=` prints it, once it has started. */
    pidStartedAt: z.string().optional(),
  })
  .strict();
export type EditHoldAmendRecord = z.infer<typeof EditHoldAmendRecordSchema>;

/**
 * What one edit-hold file reads.
 *
 * `absent` is no file. `unreadable` is a file that exists and does not decode as
 * a record of this version for that branch.
 */
export type EditHoldFileReading<R> =
  | { readonly kind: 'absent' }
  | { readonly kind: 'record'; readonly record: R }
  | { readonly kind: 'unreadable' };

/** What a branch's person record reads. */
export type EditHoldPersonReading = EditHoldFileReading<EditHoldPersonRecord>;

/** What a branch's amendment record reads. */
export type EditHoldAmendReading = EditHoldFileReading<EditHoldAmendRecord>;

const decodeWith = <R>(schema: z.ZodType<R>, text: string): R | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = schema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Parses a person record's text.
 *
 * @param text - the file's contents.
 * @returns the record, or `null` for empty text, unparseable JSON, another `v` or another shape.
 */
export const decodeEditHoldPerson = (text: string): EditHoldPersonRecord | null => decodeWith(EditHoldPersonRecordSchema, text);

/**
 * Parses an amendment record's text.
 *
 * @param text - the file's contents.
 * @returns the record, or `null` for empty text, unparseable JSON, another `v` or another shape.
 */
export const decodeEditHoldAmend = (text: string): EditHoldAmendRecord | null => decodeWith(EditHoldAmendRecordSchema, text);

/**
 * Renders either record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeEditHold = (record: EditHoldPersonRecord | EditHoldAmendRecord): string => `${JSON.stringify(record, null, 2)}\n`;

/**
 * The file-name stem of a branch's edit-hold records.
 *
 * Percent-encodes every character `encodeURIComponent` encodes, plus `.`, so the
 * stem holds no `/` and no `.`: `feature/a.b` becomes `feature%2Fa%2Eb`. The
 * person record is `<stem>.json` and the amendment record `<stem>.amend.json`,
 * and no branch's person record can share a name with another's amendment
 * record.
 *
 * @param branch - the branch name.
 * @returns the stem.
 */
export const editHoldStem = (branch: string): string => encodeURIComponent(branch).replace(/\./g, '%2E');
