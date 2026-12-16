import { z } from 'zod';
import { PrIndexRowSchema } from './pr-row.ts';

/**
 * The version word a store file carries.
 *
 * **A LITERAL, SO AN UNRECOGNISED VALUE FAILS THE PARSE RATHER THAN THE
 * READER.** A reader comparing the string itself would have to remember to
 * compare it; a schema that only accepts this one makes a future format's file
 * unparseable by construction, which is the fallback the store is required to
 * take.
 */
export const PR_INDEX_VERSION = 10;

/**
 * What one connector's store file holds.
 *
 * **`complete` IS RECORDED, NEVER INFERRED.** `plot-fleet-scan.sh:1031` falls
 * through to one host call per branch when a bundled list cannot be proven
 * whole — measured 2026-08-23, 28 of 29 such calls were for branches with no
 * ref and no PR, re-learning `NONE` forever at ~3600 calls/hour. A store that
 * let a reader infer wholeness from "the file exists" would license the answer
 * *asked, and there is no PR* from a partial read. So a partial answer marks the
 * store `complete: false` and the flag survives until a whole answer clears it.
 *
 * **`complete` ANSWERS ONE QUESTION, AND `wholeAt` ANSWERS THE OTHER.**
 * `complete` says *the store holds every PR up to its watermark*, which a
 * healthy delta leaves true. `wholeAt` says *when this machine last replaced
 * the store from a full read*, which only a full read advances. The kind of
 * answer a refresh received is `PrIndexUpdate.kind`'s and is not stored: it
 * describes the call, not the file.
 */
export const PrIndexSchema = z
  .object({
    /** The format version; an unrecognised one fails the parse. */
    v: z.literal(PR_INDEX_VERSION),
    /** Which connector answered — `github`, `bitbucket`. */
    connector: z.string(),
    /**
     * The newest `updatedAt` any stored row carries, or `null`.
     *
     * **THE HOST'S OWN VALUE, NEVER `Date.now()`.** A client clock two seconds
     * ahead of the host excludes a PR updated in that gap from every later
     * `updated:>` window — forever, silently, because the window never reopens.
     */
    watermark: z.string().nullable(),
    /** Whether the store holds every PR the host has up to its watermark. */
    complete: z.boolean(),
    /**
     * Present, and `true`, where the store's last full read stopped at its row
     * limit: the store then reads `complete: false` and holds the rows that read
     * returned plus the rows it held before. Absent where the last full read
     * returned every row, and on a store no full read has replaced. A `partial`
     * fold removes it.
     */
    truncated: z.literal(true).optional(),
    /** When this machine wrote the file, ISO-8601 — for an operator, not a window. */
    at: z.string(),
    /**
     * When this machine last folded a `whole` answer, ISO-8601.
     *
     * **THE FULL READ'S CLOCK, AND `at` CANNOT BE IT.** Every delta rewrites
     * `at`, so once a delta keeps the store whole a healthy board's `at` never
     * ages past the full-read interval and the daily full read — the only
     * answer that sees a DELETED PR — would never run again.
     *
     * **THIS MACHINE'S CLOCK, NEVER THE WATERMARK.** The watermark is the
     * host's and answers *how far have we asked*; on a repository whose newest
     * PR is a month old it is a month old too, and reading it as the store's
     * age would make that board do a full read every single refresh.
     *
     * Optional, so *no full read has been recorded* stays expressible: a store
     * with no `wholeAt` reads as due rather than as freshly replaced.
     */
    wholeAt: z.string().optional(),
    /** The rows, keyed by PR number. */
    rows: z.array(PrIndexRowSchema),
  })
  .strict();

export type PrIndex = z.infer<typeof PrIndexSchema>;

/**
 * Parses a store file's text, or null where it is not one this Plot knows.
 *
 * **EVERY FAILURE IS `null`, AND THAT IS THE CONTRACT.** Unparseable JSON, an
 * unrecognised `v`, a row whose shape changed, an empty file — each means one
 * full read, which is exactly today's behaviour. The store is an optimisation;
 * its absence may cost time and nothing else.
 *
 * @param text - the file's contents.
 * @returns the parsed store, or null where it cannot be read as one.
 */
export const decodePrIndex = (text: string): PrIndex | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = PrIndexSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a store as the text written to disk.
 *
 * Pretty-printed with two spaces: the file is read by operators diagnosing a
 * board that asked too much or too little, and a 933-row single line is one
 * nobody can diff.
 *
 * @param index - the store to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodePrIndex = (index: PrIndex): string =>
  `${JSON.stringify(index, null, 2)}\n`;

export { type PrIndexRow, PrIndexRowSchema } from './pr-row.ts';
