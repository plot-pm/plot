/**
 * Which branch a slice is cut from, and where its plan and brief are read.
 *
 * A plan on the default branch has the default branch as its base. A plan
 * that only a sprint integration branch (`sprint/<slug>`) holds has that
 * sprint branch as its base: its slices are cut from it, its brief is booked
 * on it, and its slice PRs target it. A one-slice `Impl: same branch` plan
 * that only its work branch holds has that work branch as its home and the
 * default branch as its base.
 *
 * @concept slice-base
 */

import type { PlanRecord } from '../ports/plan-store.ts';
import type { RemoteHeadAnswer } from '../ports/refs.ts';

/** The prefix of a sprint integration branch, as `local-checks-base.ts` names it. */
export const SPRINT_BRANCH_PREFIX = 'sprint/';

/** One sprint branch's plan files, as its tree lists them. */
export interface SprintPlanListing {
  /** The branch name without `origin/`, such as `sprint/triggers-and-connectors`. */
  readonly branch: string;
  /** The plan paths the branch's tree holds. */
  readonly files: readonly string[];
  /**
   * Whether `origin/<default>` already contains the branch's tip. A merged
   * sprint branch that was not deleted holds no plan the default branch has
   * not seen, and its plan files may be ones the default branch since
   * renamed or removed.
   */
  readonly inDefault: boolean;
}

/** The plan files to read from one sprint branch. */
export interface SprintPlanRead {
  /** The branch name without `origin/`. */
  readonly branch: string;
  /** The plan paths that branch holds and the default branch does not. */
  readonly files: readonly string[];
}

/** A plan record beside the branch it was read from. */
export interface BasedPlan {
  /** The plan, as the plan store parsed it. */
  readonly record: PlanRecord;
  /**
   * The slice base without `origin/`: where a desk is cut and a slice PR goes;
   * `''` for the default branch.
   */
  readonly base: string;
  /**
   * The plan's home without `origin/`: where the plan file, its records and
   * its briefs live; `''` for the default branch. Absent where the caller
   * read only the base, which then is also the home.
   */
  readonly home?: string;
}

/**
 * The plan files each sprint branch holds that the default branch does not.
 *
 * A file the default branch holds is read there and never from a sprint
 * branch, so a default-branch plan keeps its base. A listing that names no
 * sprint branch, names a branch the default branch already contains, or
 * names no file off the default branch, reads nothing.
 *
 * @param mainFiles - the plan paths the default branch holds.
 * @param sprints - each sprint branch's plan paths, in ref order.
 * @returns the reads, in the order of `sprints`, without empty entries.
 */
export const sprintPlanReads = (
  mainFiles: readonly string[],
  sprints: readonly SprintPlanListing[],
): readonly SprintPlanRead[] => {
  const onMain = new Set(mainFiles);
  return sprints.flatMap((sprint) => {
    if (!sprint.branch.startsWith(SPRINT_BRANCH_PREFIX) || sprint.inDefault) return [];
    const files = sprint.files.filter((file) => !onMain.has(file));
    return files.length === 0 ? [] : [{ branch: sprint.branch, files }];
  });
};

/** What {@link planBaseOf} decides from. */
export interface PlanBaseReadings {
  /** Whether `origin/<default>` holds the plan file. */
  readonly onDefault: boolean;
  /** The plan's `Sprint:` slug, or `''`. */
  readonly sprint: string;
  /**
   * The sprint branches that hold the plan file off the default branch, in
   * ref order, as {@link sprintPlanReads} selects them.
   */
  readonly carriers: readonly string[];
  /** The plan's implementation home, normalized (`same-branch`); absent reads as none. */
  readonly impl?: string;
  /** Every branch the plan's slices name; absent reads as none. */
  readonly branches?: readonly string[];
  /**
   * Whether `origin/<work branch>` holds the plan file, where the plan names
   * exactly one slice branch; absent reads as `false`.
   */
  readonly onWorkBranch?: boolean;
}

/** Where a plan lives, as {@link planHomeOf} answers it. */
interface PlanHome {
  /** The home without `origin/`; `''` for the default branch. */
  readonly branch: string;
  /** Whether the home is the plan's own work branch rather than a shared branch. */
  readonly work: boolean;
}

/** The home of a plan: the default branch, a sprint carrier, or its one work branch. */
const planHomeOf = (readings: PlanBaseReadings): PlanHome => {
  if (readings.onDefault) return { branch: '', work: false };
  const slug = readings.sprint.trim();
  const named = `${SPRINT_BRANCH_PREFIX}${slug}`;
  if (slug !== '' && readings.carriers.includes(named)) return { branch: named, work: false };
  const carrier = readings.carriers[0];
  if (carrier !== undefined) return { branch: carrier, work: false };
  const branches = readings.branches ?? [];
  const work = readings.impl === 'same-branch' && branches.length === 1 && readings.onWorkBranch === true;
  return work ? { branch: branches[0]!, work: true } : { branch: '', work: false };
};

/**
 * The branch a plan lives on: where its file, its records and its briefs are
 * read.
 *
 * The default branch where it holds the plan file. Otherwise the sprint
 * branch the plan's `Sprint:` field names (`sprint/<slug>`) where it is a
 * carrier, else the first carrier in ref order. With no carrier, the plan's
 * work branch where the plan is `Impl: same branch`, names exactly one slice
 * branch, and `origin/<that branch>` holds the file. Otherwise the default
 * branch.
 *
 * @param readings - where the plan file is held, what its `Sprint:` says, and
 *   its implementation home and slice branches.
 * @returns the home branch without `origin/`; `''` for the default branch.
 */
export const planBaseOf = (readings: PlanBaseReadings): string => planHomeOf(readings).branch;

/**
 * One plan per file from the sprint-branch reads, each with its base.
 *
 * The base is {@link planBaseOf} over the branches that hold the file, read
 * with the `Sprint:` field of the first record. A record that carries a
 * parse error is dropped.
 *
 * @param candidates - every record read from a sprint branch, in ref order,
 *   with `base` set to the branch it was read from.
 * @returns one plan per file, in first-seen order.
 */
export const chooseSprintPlans = (candidates: readonly BasedPlan[]): readonly BasedPlan[] => {
  const byFile = new Map<string, BasedPlan[]>();
  for (const candidate of candidates) {
    if (candidate.record.error !== undefined) continue;
    const held = byFile.get(candidate.record.file);
    if (held === undefined) byFile.set(candidate.record.file, [candidate]);
    else held.push(candidate);
  }
  return [...byFile.values()].map((held) => {
    const base = planBaseOf({ onDefault: false, sprint: held[0]!.record.sprint, carriers: held.map((each) => each.base) });
    return held.find((candidate) => candidate.base === base)!;
  });
};

/**
 * The ref a slice is cut from and its brief is read on.
 *
 * @param base - the slice's base branch without `origin/`; `''` for the
 *   default branch.
 * @param defaultRef - the default branch's ref, such as `origin/main`.
 * @returns `origin/<base>`, or `defaultRef` where `base` is empty.
 */
export const sliceBaseRef = (base: string, defaultRef: string): string =>
  base.trim() === '' ? defaultRef : `origin/${base.trim()}`;

/** The answer of {@link sliceBaseOf}: a plan's home and its slice base. */
export type SliceBase =
  | {
      readonly kind: 'based';
      /** Where the plan file, its records and its briefs live, without `origin/`; `''` for the default branch. */
      readonly home: string;
      /** Where a desk is cut and a slice PR goes, without `origin/`; `''` for the default branch. */
      readonly base: string;
      /** Whether the plan's `Base:` line decided {@link base}. */
      readonly declared: boolean;
    }
  | {
      readonly kind: 'held';
      /** Where the plan file, its records and its briefs live, without `origin/`; `''` for the default branch. */
      readonly home: string;
      readonly reason: 'base-unreadable';
      /** The branch `Base:` declares; `null` where the plan on its home could not be read. */
      readonly declared: string | null;
    };

/** The plan's `Base:` line, as read from the plan file on its home. */
export type DeclaredBaseReading =
  /** The plan declares no `Base:`. */
  | { readonly kind: 'none' }
  /** The plan declares `Base: <base>`. */
  | { readonly kind: 'declared'; readonly base: string }
  /** The plan file on its home could not be read. */
  | { readonly kind: 'unread' };

/** What {@link sliceBaseOf} decides from. */
export interface SliceBaseReadings extends PlanBaseReadings {
  /** The `Base:` line of the plan file on `origin/<home>`. */
  readonly declared: DeclaredBaseReading;
  /**
   * `Refs.remoteHead` of the declared base; `'failed'` where the call failed.
   * Read only where {@link declared} is `declared`.
   */
  readonly baseHead: RemoteHeadAnswer | 'failed' | null;
}

/**
 * A plan's home and the branch its slices are cut from.
 *
 * The home is {@link planBaseOf}'s answer. The base is the declared base
 * where the plan declares one, else the home, except that a work-branch home
 * answers the default branch: a slice PR never targets its own head branch.
 * A declared base whose
 * `origin/<base>` ref reads `present` answers that base; `absent`, `unknown`
 * or a failed call holds the slice as `base-unreadable` and never answers the
 * default branch. A plan file the reader could not read on its home also
 * holds, with `declared: null`.
 *
 * @param readings - where the plan file is held, its `Base:` line and the
 *   declared base's remote head.
 * @returns `based` with the home, the base and whether `Base:` decided it,
 *   or `held` with the home, the reason and the declared base.
 */
export const sliceBaseOf = (readings: SliceBaseReadings): SliceBase => {
  const { branch: home, work } = planHomeOf(readings);
  const { declared } = readings;
  if (declared.kind === 'none') return { kind: 'based', home, base: work ? '' : home, declared: false };
  if (declared.kind === 'unread') return { kind: 'held', home, reason: 'base-unreadable', declared: null };
  return readings.baseHead === 'present'
    ? { kind: 'based', home, base: declared.base, declared: true }
    : { kind: 'held', home, reason: 'base-unreadable', declared: declared.base };
};

/** The base a branch's oldest claim commit records in its `Plot-Base` trailer. */
export type RecordedBase =
  /** The trailer names this base, without `origin/`. */
  | { readonly kind: 'recorded'; readonly base: string }
  /** No claim commit, or the oldest one carries no trailer. */
  | { readonly kind: 'none' }
  /** The branch's commits could not be read. */
  | { readonly kind: 'unread' };

/**
 * Parses a `Plot-Base` trailer value into the base it records.
 *
 * The value is `<branch>@<sha>`, or `<branch>` where the cut read no sha.
 *
 * @param value - the trailer's value.
 * @returns `recorded` with the part before the last `@`, or the whole value
 *   where it holds no `@<sha>`; `none` for an empty value.
 */
export const recordedBaseOf = (value: string): RecordedBase => {
  const trimmed = value.trim();
  if (trimmed === '') return { kind: 'none' };
  const match = trimmed.match(/^(.+)@[0-9a-fA-F]+$/);
  return { kind: 'recorded', base: match === null ? trimmed : match[1]!.trim() };
};

/** What {@link wrongCut} decides from. */
export interface WrongCutReadings {
  /** The plan's declared base without `origin/`; `null` for a plan without `Base:`. */
  readonly declaredBase: string | null;
  /** Whether the slice's branch exists locally. */
  readonly branchExists: boolean;
  /** The base the branch records; read only where the other two require it. */
  readonly recorded: () => RecordedBase;
}

/** The verdict of {@link wrongCut}. */
export type WrongCut = 'ok' | 'base-mismatch' | 'base-unreadable';

/**
 * Whether an existing local branch was cut from another base than the plan
 * declares.
 *
 * It compares names and never ancestry. A plan without `Base:` and a missing
 * local branch answer `ok` without asking `recorded`. A recorded base equal
 * to the declared one answers `ok`, and so does `none`, a branch claimed
 * before cuts recorded their base.
 *
 * @param readings - the declared base, whether the branch exists, and the
 *   recorded-base reading, asked lazily.
 * @returns `ok`; `base-mismatch` where the recorded name differs from the
 *   declared one; `base-unreadable` where the recorded base could not be read.
 */
export const wrongCut = (readings: WrongCutReadings): WrongCut => {
  if (readings.declaredBase === null || !readings.branchExists) return 'ok';
  const recorded = readings.recorded();
  if (recorded.kind === 'unread') return 'base-unreadable';
  if (recorded.kind === 'none') return 'ok';
  return recorded.base === readings.declaredBase ? 'ok' : 'base-mismatch';
};

/** The note a held row shows. */
export const BASE_HOLD_NOTE = 'base-unreadable — edit or remove Base:';

/** The reading {@link baseHoldReading} answers for a held slice. */
export interface BaseHoldReading {
  readonly kind: 'held';
  readonly note: typeof BASE_HOLD_NOTE;
  readonly dispatch: false;
}

/**
 * The Delivery tab's reading of a slice whose declared base is unreadable.
 *
 * @param rows - the slice's rows, each with the hold the server carried.
 * @returns `held`, the note and `dispatch: false` where at least one row
 *   exists and every row carries `base-unreadable`; `null` otherwise.
 */
export const baseHoldReading = (
  rows: readonly { readonly baseHold?: 'base-unreadable' }[],
): BaseHoldReading | null =>
  rows.length > 0 && rows.every((row) => row.baseHold === 'base-unreadable')
    ? { kind: 'held', note: BASE_HOLD_NOTE, dispatch: false }
    : null;
