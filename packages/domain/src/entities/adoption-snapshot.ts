import { z } from 'zod';

/** The version of the adoption snapshot's file format. */
export const ADOPTION_SNAPSHOT_VERSION = 1;

/** Where the snapshot lives, relative to the state home. */
export const ADOPTION_SNAPSHOT_PATH = '.plot/state/adoption.json';

/**
 * The work tree as an adoption found it, before its first write.
 *
 * `head` is the commit `HEAD` named, or `null` in a repository with no commit.
 * `status` is `git status --porcelain=v1 -z --untracked-files=all` verbatim.
 * `hashes` holds one entry per path that reading lists: the `git hash-object`
 * of its work-tree content, `null` where no file exists at the path, and `''`
 * where a file exists and git could not hash it.
 */
// plot-state: reading — the tree at one instant, written once per decided
//                       adoption by `plot-adopt.mjs` and replaced whole by the
//                       next; `plot-adopt.mjs commit` reads it.
export const AdoptionSnapshotSchema = z
  .object({
    v: z.literal(ADOPTION_SNAPSHOT_VERSION),
    head: z.string().nullable(),
    status: z.string(),
    hashes: z.record(z.string(), z.string().nullable()),
  })
  .strict();
export type AdoptionSnapshot = z.infer<typeof AdoptionSnapshotSchema>;

/**
 * Reads a snapshot from its file text.
 *
 * @param text - the file's text.
 * @returns the snapshot, or `null` where the text is empty, is not JSON, or does not match the schema.
 */
export const decodeAdoptionSnapshot = (text: string): AdoptionSnapshot | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = AdoptionSnapshotSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Writes a snapshot as file text.
 *
 * @param snapshot - the snapshot to write.
 * @returns pretty-printed JSON with a final newline.
 */
export const encodeAdoptionSnapshot = (snapshot: AdoptionSnapshot): string => `${JSON.stringify(snapshot, null, 2)}\n`;
