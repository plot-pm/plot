import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import {
  decodeEditHoldAmend,
  decodeEditHoldPerson,
  editHoldStem,
  encodeEditHold,
  type EditHoldAmendRecord,
  type EditHoldFileReading,
  type EditHoldPersonRecord,
} from '../../entities/edit-hold.js';
import type { StateHome } from '../../entities/state-home.js';
import type { EditHoldStore } from '../../ports/edit-hold.js';

/** The directory the edit-hold files live in under a state home. */
export const editHoldDir = (home: StateHome): string => join(home, '.plot', 'state', 'edit-hold');

/**
 * Keeps the edit-hold records in `.plot/state/edit-hold/` under a state home.
 *
 * @param home - the state home the files live under.
 * @returns an `EditHoldStore` over that directory.
 */
export const editHoldFile = (home: StateHome): EditHoldStore => editHoldAt(editHoldDir(home));

const readRecord = async <R extends { readonly branch: string }>(
  path: string,
  branch: string,
  decode: (text: string) => R | null,
): Promise<PortResult<EditHoldFileReading<R>>> => {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return answered({ kind: 'absent' });
    return failed<EditHoldFileReading<R>>();
  }
  const record = decode(text);
  return answered(record === null || record.branch !== branch ? { kind: 'unreadable' } : { kind: 'record', record });
};

const writeRecord = async (dir: string, path: string, text: string): Promise<PortResult<void>> => {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(temp, text, { encoding: 'utf8' });
    await rename(temp, path);
    return answered(undefined);
  } catch {
    await unlink(temp).catch(() => undefined);
    return failed<void>();
  }
};

/**
 * Keeps one branch's records in `<dir>/<stem>.json` (the person record) and
 * `<dir>/<stem>.amend.json` (the amendment record), where the stem is
 * `editHoldStem(branch)`. Each is read and written whole.
 *
 * A write goes to a temp file in `dir` and is renamed over the record, so a
 * reader sees the old record or the new one and never part of one. The
 * directory is created on write.
 *
 * @param dir - the directory of the records.
 * @returns an `EditHoldStore` over that directory.
 */
export const editHoldAt = (dir: string): EditHoldStore => {
  const personPath = (branch: string): string => join(dir, `${editHoldStem(branch)}.json`);
  const amendPath = (branch: string): string => join(dir, `${editHoldStem(branch)}.amend.json`);
  return {
    readPerson: (branch) => readRecord(personPath(branch), branch, decodeEditHoldPerson),
    readAmend: (branch) => readRecord(amendPath(branch), branch, decodeEditHoldAmend),
    writePerson: (record: EditHoldPersonRecord) => writeRecord(dir, personPath(record.branch), encodeEditHold(record)),
    writeAmend: (record: EditHoldAmendRecord) => writeRecord(dir, amendPath(record.branch), encodeEditHold(record)),
    removeAmend: async (branch) => {
      try {
        await unlink(amendPath(branch));
        return answered(undefined);
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') return answered(undefined);
        return failed<void>();
      }
    },
  };
};
