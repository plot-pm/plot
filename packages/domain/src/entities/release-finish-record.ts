import { z } from 'zod';

/**
 * The version word the release-finish record file carries.
 *
 * A literal, so a future format's file fails the parse rather than the reader.
 */
export const RELEASE_FINISH_RECORD_VERSION = 1;

/** The tag spelling a version record is keyed by: `vN.N.N`. */
const TAG = /^v\d+\.\d+\.\d+$/;

/** The key a PR record is stored by: `pr-<n>`, with `n` a positive integer and no leading zero. */
const PR_KEY = /^pr-[1-9]\d*$/;

/** Either key a record is stored by: the tag spelling or `pr-<n>`. */
const KEY = new RegExp(`${TAG.source}|${PR_KEY.source}`);

/**
 * Whether a version is the `vN.N.N` tag spelling, and so safe as a file name.
 *
 * @param version - the version as the caller holds it.
 * @returns `true` for `vN.N.N`; `false` for every other text, including `N.N.N`, `''` and a path.
 */
export const validVersion = (version: string): boolean => TAG.test(version);

/**
 * Whether a text is a record key, and so safe as a file name.
 *
 * @param key - the key as the caller holds it.
 * @returns `true` for `vN.N.N` and for `pr-<n>` with `n` a positive integer
 *   without a leading zero; `false` for every other text, including `pr-`,
 *   `pr-1e3` and a path.
 */
export const validRecordKey = (key: string): boolean => KEY.test(key);

/**
 * The key of a release PR's record.
 *
 * @param pr - the release PR's number.
 * @returns `pr-<pr>`; a text {@link validRecordKey} refuses where `pr` is not a positive integer.
 */
export const prRecordKey = (pr: number): string => `pr-${pr}`;

/**
 * How one release finish ended.
 *
 * `booked` the finish pushed a booking; `refused` it refused by name;
 * `already-released` the version owed nothing.
 */
// plot-state: reading — the outcome of one finish at one instant, written by the
//                       finish's entry and replaced whole by the next finish of
//                       the same version; the unbooked row reads it.
export const ReleaseFinishOutcomeSchema = z.enum(['booked', 'refused', 'already-released']);
export type ReleaseFinishOutcome = z.infer<typeof ReleaseFinishOutcomeSchema>;

/** Who ran a finish: the `Caller` the finish's entry was given. */
// plot-state: classification — who asked, read once per finish from the
//                              environment; one caller never becomes another.
export const ReleaseFinishCallerSchema = z.enum(['person', 'unattended', 'fleetd']);

/**
 * What one release finish left: its outcome, its refusal reason, and what it booked.
 *
 * `version` is the record's key: the tag spelling `vN.N.N` for a version
 * record, or `pr-<n>` for the record of a finish that refused before it read
 * a version, keyed by the release PR. `at` is an ISO-8601 instant. `caller`
 * is the caller the finish ran as. `reason` is the refusal's reason, or `''`
 * where the finish did not refuse. `booked` holds the booked plan slugs and
 * `notes` the finish's notes. `sprintClosed` is the closed sprint's slug, or `null`.
 */
export const ReleaseFinishRecordSchema = z
  .object({
    v: z.literal(RELEASE_FINISH_RECORD_VERSION),
    version: z.string().regex(KEY),
    at: z.string(),
    caller: ReleaseFinishCallerSchema,
    outcome: ReleaseFinishOutcomeSchema,
    reason: z.string(),
    booked: z.array(z.string()).readonly(),
    notes: z.array(z.string()).readonly(),
    sprintClosed: z.string().nullable(),
  })
  .strict();
export type ReleaseFinishRecord = z.infer<typeof ReleaseFinishRecordSchema>;

/**
 * Parses the record file's text.
 *
 * @param text - the file's text.
 * @returns the record, or `null` for empty or unparseable text, another `v`, or another shape.
 */
export const decodeReleaseFinishRecord = (text: string): ReleaseFinishRecord | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = ReleaseFinishRecordSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns pretty-printed JSON with a trailing newline.
 */
export const encodeReleaseFinishRecord = (record: ReleaseFinishRecord): string =>
  `${JSON.stringify(record, null, 2)}\n`;

/** The part of the last finish record the unbooked row shows. */
export interface LastFinish {
  readonly at: string;
  readonly outcome: ReleaseFinishOutcome;
  readonly reason: string;
}

/**
 * The last finish the unbooked row shows, from the record read.
 *
 * @param record - the record, or `null` where none reads.
 * @returns `{ at, outcome, reason }`, or `null` where there is no record.
 */
export const lastFinishOf = (record: ReleaseFinishRecord | null): LastFinish | null =>
  record === null ? null : { at: record.at, outcome: record.outcome, reason: record.reason };
