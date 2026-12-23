import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import {
  decodeShapeRoundRecord,
  encodeShapeRoundRecord,
  type ShapeRoundRecord,
} from '../../entities/shape-round-record.ts';
import type { ShapeRoundRecordStore } from '../../ports/shape-round-record.ts';

/** The subdirectory under `.plot/state/` holding one file per plan, a sibling of `ticket-plans/`. */
const SUBDIR = 'shape-rounds';

/** A basename that is safe as one file name: no separator, no leading dot. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Where one plan's shape-round record lives under a repository root.
 *
 * @param repoRoot - the repository root.
 * @param plan - the plan file's basename without `.md`.
 * @returns the path, or `null` where the basename is not safe as a file name.
 */
export const shapeRoundRecordPath = (repoRoot: string, plan: string): string | null =>
  SAFE_NAME.test(plan) ? join(repoRoot, '.plot', 'state', SUBDIR, `${plan}.json`) : null;

let writeSeq = 0;

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/**
 * Keeps one repository's shape-round records, one JSON file per plan under
 * `.plot/state/shape-rounds/`. Machine-local, like the rest of `.plot/state/`.
 *
 * @param repoRoot - the repository the records belong to.
 * @returns a `ShapeRoundRecordStore` backed by one file per plan.
 */
export const shapeRoundRecordFile = (repoRoot: string): ShapeRoundRecordStore => ({
  read: async (plan: string): Promise<PortResult<ShapeRoundRecord | 'none' | 'unreadable'>> => {
    const path = shapeRoundRecordPath(repoRoot, plan);
    if (path === null) return failed<ShapeRoundRecord | 'none' | 'unreadable'>();
    try {
      return answered(decodeShapeRoundRecord(await readFile(path, 'utf8')));
    } catch (error) {
      if (isMissing(error)) return answered('none');
      return failed<ShapeRoundRecord | 'none' | 'unreadable'>();
    }
  },

  // ONE RENAME PER WRITE, so a reader sees the old record or the new one, never a torn file.
  write: async (record: ShapeRoundRecord): Promise<PortResult<void>> => {
    const path = shapeRoundRecordPath(repoRoot, record.plan);
    if (path === null) return failed<void>();
    // ONE TEMP FILE PER WRITE: two writes in flight at once must not share one.
    const temp = `${path}.${process.pid}.${++writeSeq}.tmp`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temp, encodeShapeRoundRecord(record), { encoding: 'utf8' });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      return failed<void>();
    }
  },
});
