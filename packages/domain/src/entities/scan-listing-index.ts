import { z } from 'zod';

import type { CarriedListing, ScanListingRow } from '../rules/scan-listing.js';

/**
 * The version word a scan listing file carries. A file with another version
 * fails the parse, and a reader then asks the host.
 */
export const SCAN_LISTING_INDEX_VERSION = 1;

/**
 * How long after its host read a scan listing file serves a reader, in ms:
 * two listing intervals, `2 * LISTING_REFRESH_MS` in `fleet-scan.ts`.
 */
export const SCAN_LISTING_BOUND_MS = 120_000;

/** One PR row as `scanListingRowsOf` reads it. */
export const ScanListingIndexRowSchema = z
  .object({
    head: z.string().min(1),
    state: z.string().min(1),
    updatedAt: z.string(),
    checks: z.string().optional(),
    draft: z.boolean().optional(),
  })
  .strict();

/**
 * fleetd's carried listing as the file holds it.
 *
 * `at` is the epoch ms of the host read that produced the rows, not of the
 * write. `fullReadAt` is the epoch ms of the last full read, or null where it
 * is unknown. `complete` is the listing's `.list-complete` licence. `tracked`
 * names the branches a Bitbucket read kept rows for, sorted, or is null where
 * the read kept every row.
 */
export const ScanListingIndexSchema = z
  .object({
    v: z.literal(SCAN_LISTING_INDEX_VERSION),
    backend: z.string().min(1),
    at: z.number(),
    fullReadAt: z.number().nullable(),
    complete: z.boolean(),
    tracked: z.array(z.string()).nullable(),
    rows: z.array(ScanListingIndexRowSchema),
  })
  .strict();

export type ScanListingIndex = z.infer<typeof ScanListingIndexSchema>;

/**
 * Parses a scan listing file's text.
 *
 * @param text - the file's contents.
 * @returns the parsed file, or null where the text is empty, is not JSON, or
 *   does not match the schema at {@link SCAN_LISTING_INDEX_VERSION}.
 */
export const decodeScanListingIndex = (text: string): ScanListingIndex | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = ScanListingIndexSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a scan listing file as the text written to disk.
 *
 * @param index - the file to render.
 * @returns the JSON text, two-space indented and newline-terminated.
 */
export const encodeScanListingIndex = (index: ScanListingIndex): string =>
  `${JSON.stringify(index, null, 2)}\n`;

/** What a reader brings to {@link usableScanListing}. */
export interface ScanListingReader {
  /** The reader's own backend word, e.g. `bitbucket`. */
  backend: string;
  /** The reader's clock, epoch ms. */
  now: number;
  /**
   * The branches the reader tracks, or null where the reader cannot read its
   * tracked set. Read only where the file names a tracked set.
   */
  tracked: readonly string[] | null;
}

/**
 * Decides whether a reader may take a scan listing file instead of asking the
 * host.
 *
 * @param index - the decoded file, or null where none was read.
 * @param reader - the reader's backend, clock and tracked branches.
 * @returns the file where it names the reader's backend, reads
 *   `complete: true`, has an `at` no more than {@link SCAN_LISTING_BOUND_MS}
 *   before `now` and not after it, and either names no tracked set or a
 *   tracked set that holds every branch the reader tracks; null otherwise.
 */
export const usableScanListing = (
  index: ScanListingIndex | null,
  reader: ScanListingReader,
): ScanListingIndex | null => {
  if (index === null) return null;
  if (index.backend !== reader.backend) return null;
  if (!index.complete) return null;
  const age = reader.now - index.at;
  if (!Number.isFinite(age) || age < 0 || age > SCAN_LISTING_BOUND_MS) return null;
  if (index.tracked !== null) {
    if (reader.tracked === null) return null;
    const held = new Set(index.tracked);
    if (!reader.tracked.every((branch) => held.has(branch))) return null;
  }
  return index;
};

/**
 * Builds the file from a listing fleetd adopted.
 *
 * @param backend - the backend word the listing was read from.
 * @param at - epoch ms of the host read.
 * @param held - the carried listing the read produced.
 * @param tracked - the branches the read kept rows for, or null where it kept every row.
 * @returns the file, with `tracked` sorted.
 */
export const scanListingIndexOf = (
  backend: string,
  at: number,
  held: CarriedListing,
  tracked: readonly string[] | null,
): ScanListingIndex => ({
  v: SCAN_LISTING_INDEX_VERSION,
  backend,
  at,
  fullReadAt: held.fullReadAt,
  complete: held.complete,
  tracked: tracked === null ? null : [...tracked].sort(),
  rows: held.rows.map((row) => ({ ...row })),
});

/**
 * Reads a file back into the carried listing it was built from.
 *
 * @param index - the file.
 * @returns the rows, completeness and full-read time.
 */
export const carriedListingOf = (index: ScanListingIndex): CarriedListing => ({
  rows: index.rows.map((row): ScanListingRow => ({ ...row })),
  complete: index.complete,
  fullReadAt: index.fullReadAt,
});
