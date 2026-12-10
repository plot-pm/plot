import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.js';
import {
  decodeRouteDecision,
  encodeRouteDecision,
  type RouteDecisionFileReading,
  type RouteDecisionRecord,
} from '../../entities/route-decision.js';
import type { StateHome } from '../../entities/state-home.js';
import type { ReviewVerdictFiles, RouteDecisionStore } from '../../ports/route-decision.js';

/** The directory the route decision files live in under a state home. */
export const routeDecisionDir = (home: StateHome): string => join(home, '.plot', 'state', 'route-decision');

/**
 * Keeps the route decision records in `.plot/state/route-decision/<pr>.json` under a state home.
 *
 * @param home - the state home the files live under.
 * @returns a `RouteDecisionStore` over that directory.
 */
export const routeDecisionFile = (home: StateHome): RouteDecisionStore => routeDecisionAt(routeDecisionDir(home));

/**
 * Keeps one route decision record per PR in `<dir>/<pr>.json`, each read and written whole.
 *
 * A write goes to a temp file in `dir` and is renamed over the record, so a
 * reader sees the old record or the new one and never part of one. The
 * directory is created on write.
 *
 * @param dir - the directory of the records.
 * @returns a `RouteDecisionStore` over that directory.
 */
export const routeDecisionAt = (dir: string): RouteDecisionStore => ({
  read: async (pr: number): Promise<PortResult<RouteDecisionFileReading>> => {
    let text: string;
    try {
      text = await readFile(join(dir, `${pr}.json`), 'utf8');
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return answered({ kind: 'absent' });
      return failed<RouteDecisionFileReading>();
    }
    const record = decodeRouteDecision(text);
    return answered(record === null || record.pr !== pr ? { kind: 'unreadable' } : { kind: 'record', record });
  },

  write: async (record: RouteDecisionRecord): Promise<PortResult<void>> => {
    const path = join(dir, `${record.pr}.json`);
    const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(temp, encodeRouteDecision(record), { encoding: 'utf8' });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      await unlink(temp).catch(() => undefined);
      return failed<void>();
    }
  },
});

/**
 * Reads review verdict files `<dir>/<pr>-<head>.md`.
 *
 * @param dir - the directory of the verdict files.
 * @returns a `ReviewVerdictFiles` over that directory.
 */
export const reviewVerdictFilesAt = (dir: string): ReviewVerdictFiles => ({
  read: async (pr: number, head: string): Promise<PortResult<string | null>> => {
    try {
      return answered(await readFile(join(dir, `${pr}-${head}.md`), 'utf8'));
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return answered(null);
      return failed<string | null>();
    }
  },
});
