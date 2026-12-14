import { answered, failed, isAnswered, type PortResult } from '../port-result.ts';
import type { Refs, TreeBlob } from '../ports/refs.ts';

/** The git mode of a symlink blob, whose content is its target's path. */
const LINK_MODE = '120000';

/** Whether a blob is a regular file rather than a symlink or a submodule. */
const isFile = (blob: TreeBlob): boolean => blob.mode === '100644' || blob.mode === '100755';

/** The sprint directory without a trailing slash, such as `docs/sprints`. */
const trimDir = (sprintDir: string): string => sprintDir.trim().replace(/\/+$/, '');

/**
 * A link target resolved against the directory the link sits in, by string
 * work alone.
 *
 * @returns the repository path, or null where the target climbs above the
 *   repository root.
 */
const resolveLink = (dir: string, link: string): string | null => {
  const stack = dir.split('/').filter((segment) => segment !== '');
  for (const segment of link.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.join('/');
};

/** Where an `active/` entry's text lives, or why it cannot be read. */
export type ResolvedEntry = { path: string } | { why: 'sprint-link-escapes' | 'sprint-link-missing' };

/** One active sprint read at a ref. */
export interface ActiveSprintFile {
  /** The regular file that holds the sprint text, such as `docs/sprints/2026-W50-s.md`. */
  readonly path: string;
  /** The `active/` entry that names the sprint, such as `docs/sprints/active/s.md`. */
  readonly entry: string;
  /** The sprint file's text. */
  readonly text: string;
}

/**
 * The `active/*.md` entries among the blobs listed under a sprint directory.
 *
 * @param blobs - every blob under `sprintDir` at one ref.
 * @param sprintDir - the configured sprint directory.
 * @returns the entries of mode `120000`, `100644` or `100755`, in listing order.
 */
export const activeEntriesOf = (blobs: readonly TreeBlob[], sprintDir: string): TreeBlob[] => {
  const activeDir = `${trimDir(sprintDir)}/active/`;
  return blobs.filter(
    (blob) => blob.path.startsWith(activeDir) && blob.path.endsWith('.md') && (isFile(blob) || blob.mode === LINK_MODE),
  );
};

/**
 * Resolves an `active/` entry to the regular file that holds its sprint text.
 *
 * A regular file resolves to itself. A symlink's target is read from its blob
 * and resolved against `active/`, the directory the link sits in.
 *
 * @param refs - the ref reader.
 * @param ref - the revision to read at.
 * @param entry - the `active/` entry.
 * @param sprintDir - the configured sprint directory.
 * @param blobs - every blob under `sprintDir` at `ref`.
 * @returns the target's path; `sprint-link-escapes` for a target outside
 *   `sprintDir`; `sprint-link-missing` for a target that is not a regular file
 *   at `ref`, or a link blob that cannot be read.
 */
export const resolveActiveEntry = async (
  refs: Refs,
  ref: string,
  entry: TreeBlob,
  sprintDir: string,
  blobs: readonly TreeBlob[],
): Promise<ResolvedEntry> => {
  if (entry.mode !== LINK_MODE) return { path: entry.path };
  const target = await refs.showFile(ref, entry.path);
  if (!isAnswered(target)) return { why: 'sprint-link-missing' };
  const link = target.value.trim();
  const resolved = link.startsWith('/') ? null : resolveLink(entry.path.slice(0, entry.path.lastIndexOf('/')), link);
  if (resolved === null || !resolved.startsWith(`${trimDir(sprintDir)}/`)) return { why: 'sprint-link-escapes' };
  return blobs.some((blob) => blob.path === resolved && isFile(blob)) ? { path: resolved } : { why: 'sprint-link-missing' };
};

/**
 * The active sprints at `ref`, read through their `active/` entries.
 *
 * Lists `sprintDir` once at `ref`. Each `active/*.md` entry of mode `120000`,
 * `100644` or `100755` is resolved by {@link resolveActiveEntry}, and every
 * target is read in one `readBlobs` batch. An entry whose link leaves
 * `sprintDir`, whose target is not a regular file, or whose blob is absent
 * from the batch is dropped, and the other entries are kept.
 *
 * @param refs - the ref reader.
 * @param ref - the revision to read at, such as `origin/main`.
 * @param sprintDir - the configured sprint directory, such as `docs/sprints/`.
 * @returns each readable active sprint in listing order. Fails where the
 *   listing or the blobs cannot be read.
 */
export const activeSprintFiles = async (
  refs: Refs,
  ref: string,
  sprintDir: string,
): Promise<PortResult<readonly ActiveSprintFile[]>> => {
  const dir = trimDir(sprintDir);
  const listing = await refs.listBlobs(ref, dir);
  if (!listing.ok) return failed();
  const blobs = listing.value;
  const found: { entry: string; target: TreeBlob }[] = [];
  for (const entry of activeEntriesOf(blobs, dir)) {
    const resolved = await resolveActiveEntry(refs, ref, entry, dir, blobs);
    if ('why' in resolved) continue;
    const target = blobs.find((blob) => blob.path === resolved.path);
    if (target !== undefined) found.push({ entry: entry.path, target });
  }
  if (found.length === 0) return answered([]);
  const texts = await refs.readBlobs(found.map(({ target }) => target.sha));
  if (!texts.ok) return failed();
  return answered(
    found.flatMap(({ entry, target }) => {
      const text = texts.value.get(target.sha);
      return text === undefined ? [] : [{ path: target.path, entry, text }];
    }),
  );
};
