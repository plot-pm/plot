import type { PortResult } from '../port-result.js';
import type { PrIndexRow } from '../entities/pr-index.js';
import type { ReleaseHoldRecord } from '../entities/release-hold.js';
import { RELEASE_HOLD_PERSON_VERSION, type ReleaseHoldPersonRecord } from '../entities/release-hold-person.js';
import type { ReleaseHoldPersonStore } from '../ports/release-hold-person.js';
import type { RemoteShaReading } from '../ports/refs.js';
import type { ReleaseHeadReading } from '../rules/release-head.js';
import { holdClock, releaseLiftTarget, releasePersonHold, releaseRowOf, type ReleaseLiftSource } from '../rules/release-hold-person.js';
import { releaseHoldable, type ReleaseHoldable } from '../rules/release-prepare.js';
import { sameCommit } from '../rules/same-commit.js';
import type { Caller } from './decision.js';

/** Why a hold or a lift refused. Each is the end of the action: nothing is written. */
export type ReleaseHoldRefusal =
  | 'unattended'
  | 'unaskable'
  | 'no-release-pr'
  | 'head-moved'
  | 'already-held'
  | 'nothing-held'
  | 'head-not-held'
  | 'index-behind'
  | Exclude<ReleaseHoldable, 'holdable'>;

/** What a hold or a lift answers, as one JSON line. */
export type ReleaseHoldResult =
  | { readonly ok: true; readonly act: 'hold' | 'lift'; readonly pr: number; readonly head: string; readonly at: string; readonly end?: string }
  | { readonly ok: false; readonly reason: ReleaseHoldRefusal; readonly detail: string };

/** The ports a hold or a lift needs. */
export interface ReleaseHoldPorts {
  /** Who asks; an unattended caller is refused before any read. */
  readonly caller: Caller;
  /** The person's name the record carries as `by`. */
  readonly who: string;
  /** The person hold's file. */
  readonly store: ReleaseHoldPersonStore;
  /** The PR index rows of the git host's connector; `answered(null)` where no index exists. */
  readonly rows: () => Promise<PortResult<readonly PrIndexRow[] | null>>;
  /** The default branch's name. */
  readonly defaultBranchName: () => Promise<PortResult<string>>;
  /** fleetd's automatic hold record, read only; absent reads as no record, `failed` as unread. */
  readonly auto?: () => Promise<PortResult<ReleaseHoldRecord | null>>;
  /** The commit a branch on origin points at; absent reads as `unaskable`. Read only on a mismatch. */
  readonly remoteSha?: (branch: string) => Promise<PortResult<RemoteShaReading>>;
  /** What a head changes against its merge base; absent or `null` reads as unread. */
  readonly headChanges?: (sha: string) => Promise<ReleaseHeadReading | null>;
  /** The hold's length, `Checks wait`, in milliseconds. */
  readonly checksWaitMs: number;
  /** The clock, as epoch milliseconds. */
  readonly now: () => number;
}

const no = (reason: ReleaseHoldRefusal, detail: string): ReleaseHoldResult => ({ ok: false, reason, detail });

const short = (sha: string | undefined): string => (sha === undefined || sha === '' ? 'none' : sha.slice(0, 12));

const changesOf = (ports: ReleaseHoldPorts, sha: string): Promise<ReleaseHeadReading | null> =>
  ports.headChanges === undefined ? Promise.resolve(null) : ports.headChanges(sha);

/**
 * The `index-behind` refusal where origin's release branch is at `sha` and the row names another head.
 *
 * @returns the refusal, or `null` where the tip is not `sha`, the row names `sha`, or the tip is unread.
 */
const indexBehind = async (ports: ReleaseHoldPorts, row: PrIndexRow, sha: string): Promise<ReleaseHoldResult | null> => {
  if (ports.remoteSha === undefined || row.headSha === undefined || row.headSha === '' || sameCommit(row.headSha, sha)) return null;
  const tip = await ports.remoteSha(row.head);
  if (!tip.ok || tip.value === 'unknown' || !sameCommit(tip.value.sha, sha)) return null;
  return no(
    'index-behind',
    `origin's ${row.head} is at ${short(tip.value.sha)}, and the PR index still reads release PR #${row.number} at ${short(row.headSha)}. `
      + `The next PR pass reads the tip; ask again then, or name ${short(row.headSha)}. Nothing was written.`,
  );
};

const sourcesText = (sources: readonly ReleaseLiftSource[]): string =>
  sources.length === 0 ? 'no source names a head' : sources.map((s) => `${s.source} #${s.pr} at ${short(s.head)}`).join(', ');

const UNATTENDED = 'an unattended caller does not hold or lift merges. The hold is a person\'s act, and this caller is no person.';

/**
 * Holds merges into the default branch for the release head `sha`, or refuses.
 *
 * Reads, in order: the caller, the PR index rows, the default branch's name,
 * the record, the head's changes and {@link releaseHoldable}. Where `sha` is
 * not the OPEN release row's head, it reads origin's release branch once: a
 * tip at `sha` refuses `index-behind`, naming both heads, and any other answer
 * refuses `head-moved`. It refuses
 * `already-held` while a hold holds, so a second press does not move `at`.
 * On a pass it writes `{ pr, act: 'hold', head, at, by }` as one whole file,
 * with `boundMs` where the caller gave one.
 *
 * @param ports - the hold's ports.
 * @param sha - the release head the person read.
 * @param boundMs - the hold's own length in milliseconds; the hold ends at the shorter of this and
 * `ports.checksWaitMs`. Absent holds for `ports.checksWaitMs`.
 * @returns the hold with its end, or the refusal naming its reason.
 */
export const releaseHoldAt = async (ports: ReleaseHoldPorts, sha: string, boundMs?: number): Promise<ReleaseHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const rows = await ports.rows();
  if (!rows.ok) return no('unaskable', 'the PR index could not be read. Nothing was written.');
  const name = await ports.defaultBranchName();
  if (!name.ok) return no('unaskable', 'the default branch\'s name could not be read. Nothing was written.');
  const list = rows.value ?? [];
  const row = releaseRowOf(list, name.value);
  if (row === null) return no('no-release-pr', `the PR index holds no open release PR into ${name.value}. Nothing was written.`);
  if (row.headSha === undefined || !sameCommit(row.headSha, sha)) {
    const behind = await indexBehind(ports, row, sha);
    if (behind !== null) return behind;
    return no('head-moved', `the head of release PR #${row.number} is ${short(row.headSha)}; the caller read ${short(sha)}. Read the new head, then ask again.`);
  }
  const record = await ports.store.read();
  if (!record.ok) return no('unaskable', 'the person hold file could not be read. Nothing was written.');
  const now = ports.now();
  const held = releasePersonHold(list, record.value, name.value, now, ports.checksWaitMs);
  if (held.holds) {
    return no('already-held', `release #${held.pr} already holds merges until ${holdClock(held.end)}. A second hold does not extend it.`);
  }
  const changes = await changesOf(ports, row.headSha);
  const holdable = releaseHoldable(row, changes, name.value);
  if (holdable !== 'holdable') {
    return no(holdable, `release PR #${row.number} at ${short(row.headSha)} is not holdable: ${holdable}. Nothing was written.`);
  }
  const at = new Date(now).toISOString();
  const next: ReleaseHoldPersonRecord = {
    v: RELEASE_HOLD_PERSON_VERSION, pr: row.number, act: 'hold', head: row.headSha, at, by: ports.who, ...(boundMs === undefined ? {} : { boundMs }),
  };
  const wrote = await ports.store.write(next);
  if (!wrote.ok) return no('unaskable', 'the person hold file could not be written. Nothing holds.');
  const length = boundMs === undefined ? ports.checksWaitMs : Math.min(boundMs, ports.checksWaitMs);
  return { ok: true, act: 'hold', pr: row.number, head: row.headSha, at, end: new Date(now + length).toISOString() };
};

/**
 * Lifts the release hold on the head `sha`, or refuses.
 *
 * Reads the caller, the person record, the PR index rows, the default branch's
 * name and fleetd's automatic record, and asks {@link releaseLiftTarget} which
 * source names `sha`: a person hold that holds, the automatic record of the
 * OPEN release row's PR, or that row's head. On a match it writes
 * `{ pr, act: 'lift', head, at, by }` with the matched source's PR and full
 * head, never the caller's sha; a lift for the row's head where nothing holds
 * still writes, so fleetd starts no automatic hold on that head later. A person
 * record that does not hold refuses nothing by itself. Where no source names
 * `sha`, it reads origin's release branch once: a tip at `sha` while the row
 * names another head refuses `index-behind`. Otherwise it refuses
 * `nothing-held` where no source exists, `unaskable` where a source could not
 * be read, and `head-not-held` naming every source's head. A failed person
 * record read refuses `unaskable`.
 *
 * @param ports - the hold's ports; `headChanges` is not read.
 * @param sha - the head the person lifts the hold on.
 * @returns the lift, or the refusal naming its reason.
 */
export const releaseHoldLiftAt = async (ports: ReleaseHoldPorts, sha: string): Promise<ReleaseHoldResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const record = await ports.store.read();
  if (!record.ok) return no('unaskable', 'the person hold file could not be read. Nothing was written.');
  const rows = await ports.rows();
  const name = await ports.defaultBranchName();
  const auto = ports.auto === undefined ? null : await ports.auto();
  const now = ports.now();
  const found = releaseLiftTarget({
    sha,
    rows: rows.ok ? rows.value ?? [] : 'unread',
    defaultBranchName: name.ok ? name.value : 'unaskable',
    person: record.value,
    auto: auto === null ? null : auto.ok ? auto.value : 'unread',
    now,
    boundMs: ports.checksWaitMs,
  });
  if (found.kind !== 'lift') {
    const row = rows.ok && name.ok ? releaseRowOf(rows.value ?? [], name.value) : null;
    const behind = row === null ? null : await indexBehind(ports, row, sha);
    if (behind !== null) return behind;
    if (found.kind === 'nothing-held') return no('nothing-held', 'no person hold holds, fleetd holds no release PR and the PR index holds no open release PR. Nothing was written.');
    if (found.kind === 'unaskable') {
      return no('unaskable', `the ${found.unread.join(', ')} source could not be read, and the read sources (${sourcesText(found.sources)}) do not name ${short(sha)}. Nothing was written.`);
    }
    return no('head-not-held', `${sourcesText(found.sources)}; the caller named ${short(sha)}. Nothing was written.`);
  }
  const { pr, head } = found.target;
  const at = new Date(now).toISOString();
  const next: ReleaseHoldPersonRecord = { v: RELEASE_HOLD_PERSON_VERSION, pr, act: 'lift', head, at, by: ports.who };
  const wrote = await ports.store.write(next);
  if (!wrote.ok) return no('unaskable', 'the person hold file could not be written. The hold stays.');
  return { ok: true, act: 'lift', pr, head, at };
};

/**
 * The text a hold button shows after its click.
 *
 * @param result - the hold's or the lift's answer, or `null` where the route sent no answer this reads.
 * @returns `merges held until <end>`, `hold lifted`, or `refused: <reason>: <detail>`.
 */
export const releaseHoldMessage = (result: ReleaseHoldResult | null): string => {
  if (result === null) return 'refused: the board sent no answer this reads';
  if (!result.ok) return `refused: ${result.reason}: ${result.detail}`;
  if (result.act === 'lift') return 'hold lifted';
  const end = result.end === undefined ? Number.NaN : Date.parse(result.end);
  return Number.isFinite(end) ? `merges held until ${holdClock(end)}` : 'merges held';
};
