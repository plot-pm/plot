import { z } from 'zod';

/** The version word the main-run-blocking file carries; another value reads as no file. */
export const MAIN_RUN_BLOCKING_VERSION = 1;

/** One unconcluded run of another commit on the default branch, as the file holds it. */
export const BlockingRunSchema = z
  .object({
    /** The CI system's id for the run, as text. */
    id: z.string(),
    /** The commit the run is for. */
    sha: z.string(),
    /** The workflow's name; `''` where the CI system did not name it. */
    workflow: z.string(),
    /** What the run is doing, verbatim from the CI system. */
    status: z.string(),
    /** When it started, ISO-8601 as the CI system reported it; `''` when absent. */
    startedAt: z.string(),
    /** The run's address. */
    url: z.string(),
  })
  .strict();

/**
 * The unconcluded runs of other commits that the default branch's head waits behind.
 *
 * Facts, never a verdict: the age of a run and whether it blocks derive on
 * every read (`mainRunBlocked`). One process writes it, the writer of
 * `default-branch.json`.
 */
export const MainRunBlockingSchema = z
  .object({
    v: z.literal(MAIN_RUN_BLOCKING_VERSION),
    /** The default branch. */
    branch: z.string(),
    /** The head that waits, as the refresh read it. */
    headSha: z.string(),
    /** The unconcluded runs of other commits, newest first, as the CI system listed them. */
    runs: z.array(BlockingRunSchema),
    /** When the CI system answered the listing, ISO-8601. */
    askedAt: z.string(),
  })
  .strict();
export type MainRunBlocking = z.infer<typeof MainRunBlockingSchema>;

/**
 * Parses the file's text.
 *
 * @param text - the file's contents.
 * @returns the reading; null for empty or unparseable text, another `v`, or any other shape. Null reads as no row.
 */
export const decodeMainRunBlocking = (text: string): MainRunBlocking | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = MainRunBlockingSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a reading as the text written to disk.
 *
 * @param reading - the reading to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeMainRunBlocking = (reading: MainRunBlocking): string => `${JSON.stringify(reading, null, 2)}\n`;

/** The named run as the board payload carries it: `mainRunBlocked`'s answer, derived from the file on each read. */
export const MainRunBlockedReadingSchema = z
  .object({
    run: BlockingRunSchema,
    /** How long ago the run started, in milliseconds; null where `startedAt` is unparseable or in the future. */
    ageMs: z.number().nullable(),
    headSha: z.string(),
    blocking: z.boolean(),
    count: z.number(),
  })
  .strict();
