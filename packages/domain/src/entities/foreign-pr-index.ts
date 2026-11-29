import { z } from 'zod';

/**
 * The version word a foreign PR store file carries. An unrecognised value fails
 * the parse, so a file of another format reads as no store.
 */
export const FOREIGN_PR_INDEX_VERSION = 1;

/**
 * One PR of another repository that its host answered `MERGED`.
 *
 * The store holds no other state: a merge cannot revert, and every other
 * answer can change.
 */
export const ForeignPrIndexRowSchema = z
  .object({
    /** The backend word of the host that answered, such as `github` or `bitbucket`. */
    backend: z.string(),
    /** The repository as `owner/repo`, in lower case. */
    repo: z.string(),
    /** The PR's number in that repository. */
    number: z.number().int().positive(),
    /** When the host's `MERGED` answer was read, ISO-8601, this machine's clock. */
    at: z.string(),
  })
  .strict();

export type ForeignPrIndexRow = z.infer<typeof ForeignPrIndexRowSchema>;

/** The foreign PR store: the merged foreign PRs the live plans name. */
export const ForeignPrIndexSchema = z
  .object({
    /** The format version; an unrecognised one fails the parse. */
    v: z.literal(FOREIGN_PR_INDEX_VERSION),
    /** When this machine wrote the file, ISO-8601. */
    at: z.string(),
    /** The merged PRs. */
    rows: z.array(ForeignPrIndexRowSchema),
  })
  .strict();

export type ForeignPrIndex = z.infer<typeof ForeignPrIndexSchema>;

/**
 * Parses a foreign PR store file's text.
 *
 * @param text - the file's contents.
 * @returns the store, or null where the text is empty, not JSON, of another
 *   version or of another shape.
 */
export const decodeForeignPrIndex = (text: string): ForeignPrIndex | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = ForeignPrIndexSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a foreign PR store as the text written to disk.
 *
 * @param index - the store.
 * @returns the file's contents, pretty-printed and newline-terminated.
 */
export const encodeForeignPrIndex = (index: ForeignPrIndex): string => `${JSON.stringify(index, null, 2)}\n`;
