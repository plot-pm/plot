import type { Finding } from '@plot-pm/domain';
import { planStoreRef } from '@plot-pm/domain/adapters/plan-store/plan-store-ref';
import { fleetdLiveness } from '@plot-pm/domain/rules/fleetd-live';
import type { FleetdHeartbeat } from '@plot-pm/domain/entities/fleetd-heartbeat';
import {
  releaseUnbooked,
  releaseUnbookedShown,
  type ReleaseUnbookedAnswer,
  type ReleaseUnbookedShown,
} from '@plot-pm/domain/rules/release-unbooked';
import { releaseUnbookedReadingsFor } from '@plot-pm/fleet/shared/release-world';
import type { ReleaseTag, ReleaseTagsReading } from '@plot-pm/domain/rules/release-card';
import { normalizeVersion } from '@plot-pm/domain/entities/version';
import { lastFinishOf, prRecordKey, validVersion, type LastFinish } from '@plot-pm/domain/entities/release-finish-record';
import { MERGE_SUBJECT_FORMS } from '@plot-pm/domain/adapters/host/merge-subjects';
import { releasePrOfSubject } from '@plot-pm/domain/rules/release-pr-of-subject';
import type { ReleaseFinishRecordStore } from '@plot-pm/domain/ports/release-finish-record';
import type { BuildBoardOptions } from './board.js';
import { readConfigAsync } from './board.js';
import { realEstate } from './estate.js';
import { releaseFinishRecordIn, stateHomeFor } from './state-home.js';

/** The `releaseUnbooked` answer the Delivery tab shows, its source, and the owed release's last recorded finish. */
export interface ReleaseUnbookedWithFinish extends ReleaseUnbookedShown {
  /** The owed release's last finish record; `null` where no release is owed, no record reads, or the read failed. */
  readonly lastFinish: LastFinish | null;
}

/** The release PR a version's tag was merged from, or `null` where none reads. */
export type ReleasePrOf = (version: string) => Promise<number | null>;

/**
 * The release PR a version's tag was merged from, read from the subject of the commit the tag resolves to.
 *
 * @param opts - the board options.
 * @returns a reader answering the PR number, or `null` where the version is not
 *   `vN.N.N`, the tag does not read, or its commit's subject names no
 *   `changeset-release/` PR in any host's merge-subject form.
 */
export const releasePrOfTag = (opts: BuildBoardOptions): ReleasePrOf => async (version) => {
  if (!validVersion(version)) return null;
  const subjects = await realEstate(opts).refs.commitSubjects(`refs/tags/${version}^!`);
  const subject = subjects.ok ? subjects.value[0]?.subject : undefined;
  return subject === undefined ? null : releasePrOfSubject(subject, Object.values(MERGE_SUBJECT_FORMS).flat());
};

/**
 * The last recorded finish of the release an answer owes.
 *
 * Reads the version's record first. Only where that read answers no record, it
 * reads the record of the release PR the version's tag was merged from.
 *
 * @param shown - the answer and its source.
 * @param records - the release-finish record store.
 * @param releasePrOf - names the release PR of a version.
 * @returns `{ at, outcome, reason }` of the record; `null` where nothing is owed,
 *   no record reads, a read failed, or no release PR reads.
 */
const lastFinishFor = async (
  shown: ReleaseUnbookedShown,
  records: ReleaseFinishRecordStore,
  releasePrOf: ReleasePrOf,
): Promise<LastFinish | null> => {
  if (typeof shown.answer === 'string') return null;
  const read = await records.read(shown.answer.version).catch(() => ({ ok: false as const }));
  if (!read.ok) return null;
  if (read.value !== null) return lastFinishOf(read.value);
  const pr = await releasePrOf(shown.answer.version).catch(() => null);
  if (pr === null) return null;
  const prRead = await records.read(prRecordKey(pr)).catch(() => ({ ok: false as const }));
  return prRead.ok ? lastFinishOf(prRead.value) : null;
};

/** How long the board reuses its own reading, in milliseconds. */
export const RELEASE_UNBOOKED_READ_MS = 60_000;

/** What the board's own reading reads; real adapters over `repoRoot` where absent. */
export type OwnUnbookedRead = (opts: BuildBoardOptions) => Promise<ReleaseUnbookedAnswer>;

/**
 * Asks `releaseUnbooked` from this checkout at `origin/<default branch>`, through the fleet's release reader.
 *
 * @param opts - the board options.
 * @returns the rule's answer; `unaskable` where the default branch's name does not read.
 */
export const ownUnbookedRead: OwnUnbookedRead = async (opts) => {
  const { refs } = realEstate(opts);
  const branch = await refs.defaultBranch();
  if (!branch.ok) return 'unaskable';
  const ref = `origin/${branch.value}`;
  // Plans read at the same ref as tags and sprints: the working tree lags a booking pushed from a temporary worktree.
  const planDir = (await readConfigAsync(opts, 'Plan directory', 'docs/plans/')).replace(/\/+$/, '');
  const readings = await releaseUnbookedReadingsFor({
    refs,
    plans: planStoreRef(refs, { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, ref, planDir),
    ref,
    sprintDir: await readConfigAsync(opts, 'Sprint directory', 'docs/sprints/'),
  });
  return releaseUnbooked(readings);
};

const memo = new Map<string, { at: number; answer: ReleaseUnbookedAnswer }>();

/**
 * The `releaseUnbooked` answer the Delivery tab shows, and its source.
 *
 * While fleetd's heartbeat reads `live` and the channel's findings are held,
 * the answer is fleetd's `release unbooked` finding. Otherwise the board asks
 * the rule itself, at most once per {@link RELEASE_UNBOOKED_READ_MS} per repository.
 *
 * @param opts - the board options; `channelFindings` is the hub's copy of the findings.
 * @param heartbeat - fleetd's heartbeat, or `null` where none reads.
 * @param now - the current time, epoch milliseconds.
 * The owed release's last finish record is read on every call and decides nothing about the answer.
 *
 * @param own - the board's own reading.
 * @param records - the release-finish record store; the file store under the state home where absent.
 * @param releasePrOf - names the release PR of a version; the tag's commit subject where absent.
 * @returns the answer, its source, and the owed release's last recorded finish.
 */
export const releaseUnbookedFor = async (
  opts: BuildBoardOptions,
  heartbeat: FleetdHeartbeat | null,
  now: number,
  own: OwnUnbookedRead = ownUnbookedRead,
  records: ReleaseFinishRecordStore = releaseFinishRecordIn(stateHomeFor(opts)),
  releasePrOf: ReleasePrOf = releasePrOfTag(opts),
): Promise<ReleaseUnbookedWithFinish> => {
  const shown = await shownFor(opts, heartbeat, now, own);
  return { ...shown, lastFinish: await lastFinishFor(shown, records, releasePrOf) };
};

/** The answer and its source, before the last finish is read. */
const shownFor = async (
  opts: BuildBoardOptions,
  heartbeat: FleetdHeartbeat | null,
  now: number,
  own: OwnUnbookedRead,
): Promise<ReleaseUnbookedShown> => {
  const findings: readonly Finding[] | null =
    fleetdLiveness(heartbeat, now) === 'live' ? (opts.channelFindings?.() ?? null) : null;
  if (findings !== null) return releaseUnbookedShown(findings, () => 'unaskable');
  const held = memo.get(opts.repoRoot);
  if (held !== undefined && now - held.at >= 0 && now - held.at < RELEASE_UNBOOKED_READ_MS) {
    return releaseUnbookedShown(null, () => held.answer);
  }
  const answer = await own(opts).catch((): ReleaseUnbookedAnswer => 'unaskable');
  memo.set(opts.repoRoot, { at: now, answer });
  return releaseUnbookedShown(null, () => answer);
};

/**
 * Forgets the board's own reading, so the next poll asks the rule again.
 *
 * @param repoRoot - the repository whose reading to forget; every repository where absent.
 */
export const forgetReleaseUnbooked = (repoRoot?: string): void => {
  if (repoRoot === undefined) {
    memo.clear();
    tagMemo.clear();
    return;
  }
  memo.delete(repoRoot);
  for (const key of tagMemo.keys()) if (key.startsWith(`${repoRoot}\n`)) tagMemo.delete(key);
};

const tagMemo = new Map<string, { at: number; reading: ReleaseTagsReading }>();

/**
 * The release tags merged into `origin/<default branch>` that carry one of the named versions, each with its date.
 *
 * Reads at most once per {@link RELEASE_UNBOOKED_READ_MS} per repository and set of versions.
 *
 * @param opts - the board options.
 * @param versions - the versions the Active sprints name, with or without their `v`; compared through `normalizeVersion`.
 * @param now - the current time, epoch milliseconds.
 * @returns the matching tags, oldest version first, empty where none matches; `'unaskable'` where the default
 *   branch, the tag list or any matching tag's date does not read.
 */
export const releaseTagsFor = async (opts: BuildBoardOptions, versions: readonly string[], now: number): Promise<ReleaseTagsReading> => {
  const wanted = new Set(versions.map(normalizeVersion).filter((v) => v !== ''));
  if (wanted.size === 0) return [];
  const key = `${opts.repoRoot}\n${[...wanted].sort().join(' ')}`;
  const held = tagMemo.get(key);
  if (held !== undefined && now - held.at >= 0 && now - held.at < RELEASE_UNBOOKED_READ_MS) return held.reading;
  const reading = await readReleaseTags(opts, wanted).catch((): ReleaseTagsReading => 'unaskable');
  tagMemo.set(key, { at: now, reading });
  return reading;
};

const readReleaseTags = async (opts: BuildBoardOptions, wanted: ReadonlySet<string>): Promise<ReleaseTagsReading> => {
  const { refs } = realEstate(opts);
  const branch = await refs.defaultBranch();
  if (!branch.ok) return 'unaskable';
  const tags = await refs.releaseTagsMerged(`origin/${branch.value}`);
  if (!tags.ok) return 'unaskable';
  const found: ReleaseTag[] = [];
  for (const tag of tags.value.filter((t) => wanted.has(normalizeVersion(t)))) {
    const date = await refs.tagDate(tag);
    if (!date.ok) return 'unaskable';
    found.push({ tag, date: date.value });
  }
  return found;
};
