import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import { decodePrHoldPerson, encodePrHoldPerson, type PrHoldPersonRecord, type PrHoldReading } from '../../entities/pr-hold-person.ts';
import type { StateHome } from '../../entities/state-home.ts';
import type { PrHoldPersonStore } from '../../ports/pr-hold-person.ts';

/** The directory the PR hold files live in under a state home. */
export const prHoldPersonDir = (home: StateHome): string => join(home, '.plot', 'state', 'pr-hold');

/**
 * Keeps the PR hold records in `.plot/state/pr-hold/<pr>.json` under a state home.
 *
 * @param home - the state home the files live under.
 * @returns a `PrHoldPersonStore` over that directory.
 */
export const prHoldPersonFile = (home: StateHome): PrHoldPersonStore => prHoldPersonAt(prHoldPersonDir(home));

/**
 * Keeps one PR hold record per PR in `<dir>/<pr>.json`, each read and written whole.
 *
 * A write goes to a temp file in `dir` and is renamed over the record, so a
 * reader sees the old record or the new one and never part of one. The
 * directory is created on write.
 *
 * @param dir - the directory of the records.
 * @returns a `PrHoldPersonStore` over that directory.
 */
export const prHoldPersonAt = (dir: string): PrHoldPersonStore => ({
  read: async (pr: number): Promise<PortResult<PrHoldReading>> => {
    let text: string;
    try {
      text = await readFile(join(dir, `${pr}.json`), 'utf8');
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return answered({ kind: 'absent' });
      return failed<PrHoldReading>();
    }
    const record = decodePrHoldPerson(text);
    return answered(record === null || record.pr !== pr ? { kind: 'unreadable' } : { kind: 'record', record });
  },

  write: async (record: PrHoldPersonRecord): Promise<PortResult<void>> => {
    const path = join(dir, `${record.pr}.json`);
    const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(temp, encodePrHoldPerson(record), { encoding: 'utf8' });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      await unlink(temp).catch(() => undefined);
      return failed<void>();
    }
  },
});
