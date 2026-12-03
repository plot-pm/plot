import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import {
  decodeReleaseFinishRecord,
  encodeReleaseFinishRecord,
  validRecordKey,
  type ReleaseFinishRecord,
} from '../../entities/release-finish-record.js';
import type { StateHome } from '../../entities/state-home.js';
import type { ReleaseFinishRecordStore } from '../../ports/release-finish-record.js';

/**
 * Where the finish record of one key lives under a state home.
 *
 * @param home - the state home.
 * @param key - `vN.N.N` or `pr-<n>`; the caller checks it with {@link validRecordKey}.
 * @returns `.plot/state/release-finish/<key>.json` under `home`.
 */
export const releaseFinishRecordPath = (home: StateHome, key: string): string =>
  join(home, '.plot', 'state', 'release-finish', `${key}.json`);

/**
 * Keeps release finish records in `.plot/state/release-finish/<key>.json`,
 * where the key is `vN.N.N` or `pr-<n>`.
 *
 * A key that {@link validRecordKey} refuses has no file: it reads as no
 * record and refuses a write. A file whose `version` is not the key asked
 * reads as no record.
 *
 * @param home - the state home the files live under.
 * @returns a `ReleaseFinishRecordStore` over those files.
 */
export const releaseFinishRecordFile = (home: StateHome): ReleaseFinishRecordStore => ({
  read: async (key: string): Promise<PortResult<ReleaseFinishRecord | null>> => {
    if (!validRecordKey(key)) return answered<ReleaseFinishRecord | null>(null);
    let text: string;
    try {
      text = await readFile(releaseFinishRecordPath(home, key), 'utf8');
    } catch (error) {
      // No file is no record, which is an answer; any other error is a failure.
      if ((error as { code?: string }).code === 'ENOENT') return answered<ReleaseFinishRecord | null>(null);
      return failed<ReleaseFinishRecord | null>();
    }
    const record = decodeReleaseFinishRecord(text);
    return answered(record !== null && record.version === key ? record : null);
  },

  write: async (record: ReleaseFinishRecord): Promise<PortResult<void>> => {
    if (!validRecordKey(record.version)) return failed<void>();
    const path = releaseFinishRecordPath(home, record.version);
    // Whole or not at all: the rename is atomic within a directory.
    const temp = `${path}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temp, encodeReleaseFinishRecord(record), { encoding: 'utf8' });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      return failed<void>();
    }
  },
});
