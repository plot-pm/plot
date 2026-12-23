import type { SprintRecord } from '../entities/board-readings.ts';
import { answered, failed, type PortResult } from '../port-result.ts';
import type { Refs, TreeBlob } from '../ports/refs.ts';
import { sprintRecordOf } from '../rules/sprint-record.ts';
import { sprintIsShown } from '../rules/sprint-shown.ts';

/** One sprint the board shows, read at a ref. */
export interface ShownSprintFile {
  /** The sprint file, such as `docs/sprints/2026-W50-s.md`. */
  readonly path: string;
  /** The sprint file's text. */
  readonly text: string;
  /** The sprint as `sprintRecordOf` reads it from `text`. */
  readonly sprint: SprintRecord;
}

/**
 * Whether a blob is a regular `.md` file directly under `dir`.
 *
 * @param blob - one blob of the listing.
 * @param dir - the sprint directory without a trailing slash.
 */
const isTopLevelSprintFile = (blob: TreeBlob, dir: string): boolean => {
  if (blob.mode !== '100644' && blob.mode !== '100755') return false;
  if (!blob.path.startsWith(`${dir}/`) || !blob.path.endsWith('.md')) return false;
  return !blob.path.slice(dir.length + 1).includes('/');
};

/**
 * The sprints the board shows at `ref`, read from the sprint files themselves.
 *
 * Lists `sprintDir` once at `ref` and reads every regular `.md` file directly
 * under it in one `readBlobs` batch. A file is kept where `sprintRecordOf`
 * reads a state that `sprintIsShown` accepts. The `active/` index is not read.
 *
 * @param refs - the ref reader.
 * @param ref - the revision to read at, such as `origin/main`.
 * @param sprintDir - the configured sprint directory, such as `docs/sprints/`.
 * @returns each Planning, Committed and Active sprint file in listing order.
 *   Fails where the listing or the blobs cannot be read.
 */
export const shownSprintFiles = async (
  refs: Refs,
  ref: string,
  sprintDir: string,
): Promise<PortResult<readonly ShownSprintFile[]>> => {
  const dir = sprintDir.trim().replace(/\/+$/, '');
  const listing = await refs.listBlobs(ref, dir);
  if (!listing.ok) return failed();
  const files = listing.value.filter((blob) => isTopLevelSprintFile(blob, dir));
  if (files.length === 0) return answered([]);
  const texts = await refs.readBlobs(files.map((blob) => blob.sha));
  if (!texts.ok) return failed();
  return answered(
    files.flatMap((blob) => {
      const text = texts.value.get(blob.sha);
      if (text === undefined) return [];
      const sprint = sprintRecordOf(text, blob.path);
      return sprint !== null && sprintIsShown(sprint.phase) ? [{ path: blob.path, text, sprint }] : [];
    }),
  );
};
