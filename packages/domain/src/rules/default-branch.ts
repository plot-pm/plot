import type { WorkflowShaRun } from '../entities/build.ts';
import type {
  DefaultBranchReading,
  FailingRun,
  RunsState,
  SettledReading,
} from '../entities/default-branch.ts';
import { reading as stamped, readingAge } from '../entities/identity.ts';
import type { HostNotice } from './pr-status.ts';

const RED_CONCLUSIONS: ReadonlySet<string> = new Set(['failure', 'timed_out', 'startup_failure']);
const PENDING_CONCLUSIONS: ReadonlySet<string> = new Set(['queued', 'in_progress', 'action_required', 'waiting', 'requested', 'pending']);
const GREEN_CONCLUSIONS: ReadonlySet<string> = new Set(['success', 'neutral', 'skipped']);

/** The word a run counts as: its conclusion once it has one, otherwise its status. */
const wordOf = (run: WorkflowShaRun): string => run.conclusion ?? run.status;

/**
 * Reads the `Default branch checks` config value as a list of workflow names.
 *
 * @param value - the comma-separated value; empty where the key is absent.
 * @returns the trimmed, non-empty names, in the order given.
 */
export const checkNamesOf = (value: string): string[] =>
  value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');

/**
 * The workflow a declared check name points into.
 *
 * Where the CI system names a job as `<workflow>/<job>`, the workflow is the
 * part before the name's last `/`, and a bare name is a workflow. Where it does
 * not, the name is returned whole, because a path such as a Jenkins job's
 * contains `/` and is itself the run's name.
 *
 * @param name - one declared name, from {@link checkNamesOf}.
 * @param jobForm - whether the CI system reads `<workflow>/<job>`; the caller decides from its connector.
 * @returns the workflow name.
 */
export const workflowOfCheck = (name: string, jobForm: boolean): string => {
  const slash = name.lastIndexOf('/');
  return jobForm && slash > 0 ? name.slice(0, slash) : name;
};

/**
 * Keeps the runs of the workflows a project declares as its checks.
 *
 * The default-branch fold reads only these, so a workflow outside the list —
 * one that publishes or releases rather than tests — cannot turn the branch
 * red or green. An empty list keeps every run. A name matches a run's
 * `workflow` as a whole; a `<workflow>/<job>` name matches the job entry the
 * CI connector adds for it (`BuildPort.runsForSha`), never the whole run.
 *
 * @param runs - every workflow run of one commit.
 * @param checks - the declared workflow names, from {@link checkNamesOf}.
 * @returns the runs whose `workflow` is declared, or every run for an empty list.
 */
export const declaredRuns = (
  runs: readonly WorkflowShaRun[],
  checks: readonly string[],
): WorkflowShaRun[] =>
  checks.length === 0 ? [...runs] : runs.filter((run) => checks.includes(run.workflow));

/**
 * The declared check names that match none of the runs' `workflow` values.
 *
 * `declaredRuns` folds "a declared name matches nothing" and "no runs exist
 * at all" into the same empty list; this tells them apart, so a caller can
 * report a config typo rather than let it read as a quiet repository.
 *
 * @param runs - every workflow run of one commit.
 * @param checks - the declared workflow names, from {@link checkNamesOf}.
 * @returns the declared names with no matching run, in the order given;
 *   empty for an empty `checks` list or where every name matches.
 */
export const unmatchedChecks = (
  runs: readonly WorkflowShaRun[],
  checks: readonly string[],
): string[] => {
  const workflows = new Set(runs.map((run) => run.workflow));
  return checks.filter((name) => !workflows.has(name));
};

/**
 * Adds up the runs of one commit.
 *
 * `red` is tested first: one failure is red whatever else is still running.
 * Then any run queued, in progress or awaiting a person is `pending`. Then at
 * least one run, all of them success, neutral or skipped, is `green`. No runs,
 * a cancelled run with nothing failed, and any word not listed is `unknown`.
 *
 * @param runs - every workflow run of one commit.
 * @returns the commit's state.
 */
export const foldRuns = (runs: readonly WorkflowShaRun[]): RunsState => {
  const words = runs.map(wordOf);
  if (words.some((word) => RED_CONCLUSIONS.has(word))) return 'red';
  if (words.some((word) => PENDING_CONCLUSIONS.has(word))) return 'pending';
  if (words.length > 0 && words.every((word) => GREEN_CONCLUSIONS.has(word))) return 'green';
  return 'unknown';
};

/**
 * What a revert candidate's runs read: a {@link RunsState}, `cancelled`, or
 * `none` where the host lists no run at all for the commit.
 *
 * {@link candidateRunsOf} never answers `none`; the caller that holds the raw
 * rows sets it where the row list is empty.
 */
export type CandidateRuns = RunsState | 'cancelled' | 'none';

/**
 * Adds up the runs of one commit, and tells a cancelled or waiting run apart
 * from no run at all.
 *
 * Folds the declared entries with {@link foldRuns}; a `red`, `green` or
 * `pending` fold is the answer. Where that fold is `unknown`:
 * - with at least one declared entry, it answers `cancelled` where every
 *   declared entry concluded `cancelled`;
 * - with no declared entry, it reads the runs of the workflows the declared
 *   names point into ({@link workflowOfCheck}): `pending` where one of them
 *   reads a pending word, and `cancelled` where at least one exists and every
 *   one of them concluded `cancelled`.
 *
 * Every other shape answers `unknown`. A run that waits in a concurrency group
 * has created no jobs, so it carries no `<workflow>/<job>` entry; its
 * run-level row is what reads `pending`.
 *
 * @param runs - every workflow run of one commit, not only the declared ones.
 * @param checks - the declared check names, from {@link checkNamesOf}.
 * @param jobForm - whether the CI system reads `<workflow>/<job>`; the caller decides from its connector.
 * @returns the commit's state, or `cancelled`.
 */
export const candidateRunsOf = (
  runs: readonly WorkflowShaRun[],
  checks: readonly string[],
  jobForm: boolean,
): Exclude<CandidateRuns, 'none'> => {
  const declared = declaredRuns(runs, checks);
  const folded = foldRuns(declared);
  if (folded !== 'unknown') return folded;
  if (declared.length > 0) {
    return declared.every((run) => wordOf(run) === 'cancelled') ? 'cancelled' : 'unknown';
  }
  const workflows = new Set(checks.map((name) => workflowOfCheck(name, jobForm)));
  const ofWorkflows = runs.filter((run) => workflows.has(run.workflow));
  if (ofWorkflows.some((run) => PENDING_CONCLUSIONS.has(wordOf(run)))) return 'pending';
  if (ofWorkflows.length > 0 && ofWorkflows.every((run) => wordOf(run) === 'cancelled')) return 'cancelled';
  return 'unknown';
};

/**
 * Lists the runs that concluded as failures.
 *
 * @param runs - every workflow run of one commit.
 * @returns the red runs, in the order given.
 */
export const failingRunsOf = (runs: readonly WorkflowShaRun[]): FailingRun[] =>
  runs
    .filter((run) => RED_CONCLUSIONS.has(wordOf(run)))
    .map((run) => ({ workflow: run.workflow, conclusion: wordOf(run), url: run.url }));

/**
 * Advances the settled part with one reading of the head.
 *
 * The settled part moves only when the head's runs have all concluded, that is
 * when `head` is `red` or `green`. A `pending` or `unknown` head leaves the
 * previous settled reading untouched, so a red commit keeps holding while its
 * successor is still running.
 *
 * @param settled - the previous settled reading, if any.
 * @param headSha - the commit the runs belong to.
 * @param head - what those runs add up to.
 * @returns the settled reading after this one.
 */
export const advanceSettled = (
  settled: SettledReading | undefined,
  headSha: string,
  head: RunsState,
): SettledReading | undefined =>
  head === 'red' || head === 'green' ? { sha: headSha, state: head } : settled;

/** How many first-parent ancestors of the head one refresh asks CI about, at most. The walk resumes past the last one asked ({@link ancestorsToAsk}), so a longer burst takes more refreshes rather than more asks. */
export const ANCESTOR_ASKS_MAX = 5;

/** How many commits the local first-parent walk from the head reads, the head included. */
export const ANCESTOR_WALK_DEPTH = 50;

/**
 * The commits between the head and the settled commit whose runs a refresh asks, newest first.
 *
 * Reads the head's first-parent line as git walked it. Only commits strictly
 * between the head and the settled commit qualify, so a settled part advanced
 * from this list never moves to an older commit than the one it holds. The
 * settled commit must be on the line itself: equality over the walk, not an
 * ancestry test.
 *
 * A walk resumes past `after`, the oldest commit an earlier refresh of the
 * same head found not yet concluded, so a burst of more than `max` commits is
 * covered across refreshes instead of re-asking the same newest `max`. Where
 * `after` is not between the head and the settled commit, or nothing older
 * remains, the walk starts again from the newest. A resumed walk skips the
 * commits newer than `after`, which may have concluded since; the caller
 * re-asks them ({@link newerAncestors}) before it accepts an answer from past
 * `after`.
 *
 * @param line - the head and its first-parent ancestors, newest first.
 * @param headSha - the head the walk must start at.
 * @param settled - the settled reading the walk must reach, if any.
 * @param max - how many commits to return at most.
 * @param after - the commit the previous walk ended on without a concluded answer, if any.
 * @returns the newest `max` commits between the head and the settled commit, past `after`;
 *   empty where there is no settled reading, the line does not start at the
 *   head, or the settled commit is not on the line (rewritten history, or
 *   deeper than the walk).
 */
export const ancestorsToAsk = (
  line: readonly string[],
  headSha: string,
  settled: SettledReading | undefined,
  max: number,
  after?: string,
): string[] => {
  if (settled === undefined || line[0] !== headSha) return [];
  const at = line.indexOf(settled.sha);
  if (at < 1) return [];
  const resumed = after === undefined ? -1 : line.indexOf(after);
  const from = resumed > 0 && resumed + 1 < at ? resumed + 1 : 1;
  return line.slice(from, at).slice(0, max);
};

/**
 * The first-parent ancestors of the head that are newer than `sha`, newest first.
 *
 * These are the commits a walk resumed at `sha` skipped. Their runs may have
 * concluded since an earlier refresh found them pending, so a concluded answer
 * from `sha` or older is the newest concluded commit only once each of them is
 * asked again and none has concluded.
 *
 * @param line - the head and its first-parent ancestors, newest first.
 * @param sha - the first commit the resumed walk asked.
 * @returns the commits strictly between the head and `sha`; empty where `sha`
 *   is the head, the head's parent, or not on the line.
 */
export const newerAncestors = (line: readonly string[], sha: string): string[] => {
  const at = line.indexOf(sha);
  return at > 1 ? line.slice(1, at) : [];
};

/**
 * What one ancestor's answer means for the walk past a pending head.
 *
 * A concluded commit (`red` or `green`) moves the settled part to it. It is the
 * newest concluded commit only when every newer commit between it and the head
 * was asked in the same refresh and none had concluded: a walk from the newest
 * asks them first, and a resumed walk re-asks the commits it skipped
 * ({@link newerAncestors}). A `pending` or `unknown` commit says nothing yet,
 * so the walk asks the next older one. No answer stops the walk and keeps the
 * previous settled reading: the commit the host did not answer for may be red.
 *
 * @param sha - the ancestor the runs belong to.
 * @param state - what the ancestor's runs add up to; null where the host did not answer.
 * @returns the new settled reading; `older` to ask the next older commit; `stop` to keep the previous one.
 */
export const ancestorStep = (sha: string, state: RunsState | null): SettledReading | 'older' | 'stop' => {
  if (state === null) return 'stop';
  return state === 'red' || state === 'green' ? { sha, state } : 'older';
};

/**
 * Whether the newest settled commit of a reading is red, whatever the reading's age.
 *
 * Reads only the settled part. A pending head never lifts the hold and never
 * raises one; no reading, no settled commit and an unknown state are not red.
 * Callers that hold work back use {@link defaultBranchRed}, which also ages
 * the reading.
 *
 * @param reading - the default-branch reading, or null where there is none.
 * @returns true when the newest settled commit is red.
 */
export const settledRed = (reading: DefaultBranchReading | null): boolean =>
  reading?.settled?.state === 'red';

/** The `Checks wait` default, in seconds. */
export const CHECKS_WAIT_DEFAULT_SECONDS = 3600;

/**
 * Reads the `Checks wait` config value as milliseconds.
 *
 * @param value - the value in seconds, as the config holds it; empty where the key is absent.
 * @returns the value in milliseconds when it is a positive finite number;
 *   {@link CHECKS_WAIT_DEFAULT_SECONDS} in milliseconds for anything else,
 *   including `0`, a negative number and a word.
 */
export const checksWaitMsOf = (value: string): number => {
  const seconds = Number(value);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : CHECKS_WAIT_DEFAULT_SECONDS) * 1000;
};

/** The `Main repair bound` default, in seconds. */
export const MAIN_REPAIR_BOUND_DEFAULT_SECONDS = 3600;

/**
 * Reads the `Main repair bound` config value as milliseconds.
 *
 * Takes seconds, like `Checks wait`, and parses the same way: a non-positive
 * or non-finite value — including `0`, a negative number and a word — falls
 * back to the default rather than refusing.
 *
 * @param value - the value in seconds, as the config holds it; empty where the key is absent.
 * @returns the value in milliseconds when it is a positive finite number;
 *   {@link MAIN_REPAIR_BOUND_DEFAULT_SECONDS} in milliseconds for anything else.
 */
export const mainRepairBoundMsOf = (value: string): number => {
  const seconds = Number(value);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : MAIN_REPAIR_BOUND_DEFAULT_SECONDS) * 1000;
};

/**
 * How long ago a host last answered for a reading.
 *
 * @param reading - the default-branch reading.
 * @param now - the current time, as epoch milliseconds.
 * @returns the age of `askedAt` in milliseconds, never negative; null when `askedAt` does not parse.
 */
export const defaultBranchAgeMs = (reading: DefaultBranchReading, now: number): number | null => {
  const askedAt = Date.parse(reading.askedAt);
  return Number.isNaN(askedAt) ? null : readingAge(stamped(reading, askedAt), now);
};

/**
 * Whether the default branch is red for queueing purposes.
 *
 * A reading whose `askedAt` — when a host last answered — is older than
 * `checksWaitMs`, or does not parse, counts as no reading and holds nothing: a
 * red that no host confirmed within the bound is not evidence about the branch
 * now, whether fleetd stopped or the host kept failing. Otherwise reads only
 * the settled part, as {@link settledRed} does. A hold is reversible, so an old
 * reading lifts it; the merge controller refuses an old reading instead
 * (`default-branch-stale`), because a merge cannot be undone.
 *
 * @param reading - the default-branch reading, or null where there is none.
 * @param now - the current time, as epoch milliseconds.
 * @param checksWaitMs - the `Checks wait` bound, in milliseconds.
 * @returns true when the newest settled commit is red and the reading is within the bound.
 */
export const defaultBranchRed = (
  reading: DefaultBranchReading | null,
  now: number,
  checksWaitMs: number,
): boolean => {
  if (reading === null || !settledRed(reading)) return false;
  const age = defaultBranchAgeMs(reading, now);
  return age !== null && age <= checksWaitMs;
};

/**
 * Whether the default-branch holds apply to a PR's merge.
 *
 * A merge into another branch does not move the default branch, so its
 * reading says nothing about that merge. The holds apply where the PR's base
 * is the default branch, and also where either name is unknown: an empty
 * `base` or an unread default-branch name never lifts a hold.
 *
 * @param base - the PR's base branch as the host names it, or `''`.
 * @param defaultName - the default branch name, `'unaskable'`, or absent.
 * @returns false only where both names are known and differ.
 */
export const holdsApply = (base: string, defaultName: string | 'unaskable' | undefined): boolean =>
  base === '' || defaultName === undefined || defaultName === 'unaskable' || defaultName === '' || base === defaultName;

/**
 * Whether a PR's base branch is red for queueing purposes.
 *
 * True where `baseReading` names `base` and {@link defaultBranchRed} holds for
 * it. A reading of another branch, an absent reading, and one older than
 * `checksWaitMs` hold nothing.
 *
 * @param base - the PR's base branch as the host names it.
 * @param baseReading - the reading kept for that base, or null where there is none.
 * @param now - the current time, as epoch milliseconds.
 * @param checksWaitMs - the `Checks wait` bound, in milliseconds.
 * @returns true when the base's newest settled commit is red within the bound.
 */
export const baseBranchRed = (
  base: string,
  baseReading: DefaultBranchReading | null,
  now: number,
  checksWaitMs: number,
): boolean => baseReading !== null && baseReading.branch === base && defaultBranchRed(baseReading, now, checksWaitMs);

/**
 * One thing a board has to report, independent of which panel renders it.
 *
 * Declared here rather than in `StatusPanel.tsx` because the domain cannot
 * import board code, and this is the one shape both a domain rule and a board
 * component must agree on. `StatusPanel.tsx` reuses this definition.
 */
export interface BoardStatus {
  /** Stable identity across pulses — what arrival and paging are keyed on. */
  key: string;
  /** How loud this is. Higher sorts first. */
  severity: number;
  /** The sentence the reader reads. */
  text: string;
  /** `rose` for the whole view being gone, `amber` for a lesser state. */
  tone: 'rose' | 'amber';
  /**
   * Informational lines that explain the reading without being part of the
   * cause — rendered in an expandable diagnostics view beside `text`, never
   * folded into it. Absent or empty where the status carries none.
   */
  notices?: HostNotice[];
}

/**
 * How long ago a reading was taken, in words.
 *
 * Under a minute reads `under a minute ago`; under an hour, whole minutes
 * (`3 min ago`); under a day, whole hours (`5 h ago`); otherwise whole days
 * (`3 d ago`). A timestamp in the future reads as under a minute.
 *
 * @param at - when the reading was taken, ISO-8601.
 * @param now - the current time, ISO-8601.
 * @returns the age in words, or null when either timestamp does not parse.
 */
export const ageInWords = (at: string, now: string): string | null => {
  const elapsed = Date.parse(now) - Date.parse(at);
  if (Number.isNaN(elapsed)) return null;
  const minutes = Math.max(0, Math.floor(elapsed / 60000));
  if (minutes === 0) return 'under a minute ago';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
};

/** The distinct, non-empty workflow names of the failing runs, joined for a reader. */
const failingNames = (runs: readonly FailingRun[]): string =>
  [...new Set(runs.map((failing) => failing.workflow).filter((name) => name !== ''))].join(', ');

/**
 * The status panel entry for a red default branch, or null where it is not red.
 *
 * Reads only `settledRed(reading)` — never `reading.head` — so a pending
 * head after a red settled commit still holds: the status line and the queue's
 * `default-branch-red` hold must agree on the same reading.
 *
 * The text names the branch, the short settled SHA, the failing workflows in
 * parentheses where `failingRuns` names any, and the age of `askedAt`
 * (`main is red on 5d82dc3 (CI), read 4 min ago.`). A stale reading is still
 * shown with its age. An `askedAt` that does not parse gives
 * `the reading's age is unknown` and no number.
 *
 * @param reading - the default-branch reading, or null where there is none.
 * @param now - the current time, ISO-8601. Defaults to the actual time.
 * @returns the entry while the branch is red; null otherwise.
 */
export const defaultBranchStatus = (
  reading: DefaultBranchReading | null,
  now: string = new Date().toISOString(),
): BoardStatus | null => {
  if (!settledRed(reading) || reading === null || reading.settled === undefined) return null;
  const age = ageInWords(reading.askedAt, now);
  const names = failingNames(reading.failingRuns);
  const which = names === '' ? '' : ` (${names})`;
  const when = age === null ? "the reading's age is unknown" : `read ${age}`;
  return {
    key: 'default-branch-red',
    severity: 25,
    tone: 'amber',
    text: `${reading.branch} is red on ${reading.settled.sha.slice(0, 7)}${which}, ${when}.`,
  };
};
