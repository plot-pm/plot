/** One review run fleetd started: `.plot/state/review-in-flight.json` holds one live entry per PR and head. */
export interface ReviewRunEntry {
  readonly pr: number;
  /** The head commit the run reviews. */
  readonly head: string;
  /** The pid of the detached `plot-review.mjs`; `0` where the process did not report one. */
  readonly pid: number;
  /** Epoch milliseconds of the start. */
  readonly startedAt: number;
  /** `review` runs the agent; `status-only` writes the status from the verdict file. */
  readonly mode: 'review' | 'status-only';
}

/**
 * The pid a review run lock names.
 *
 * `plot-review` writes the lock as one line, `<pid>\t<run id>`.
 *
 * @param text - the lock file's text.
 * @returns the pid, or `null` where the text is not such a line.
 */
export const reviewLockPid = (text: string): number | null => {
  const [pid, runId] = text.trim().split('\t');
  const parsed = Number(pid);
  return Number.isInteger(parsed) && parsed > 0 && runId !== undefined && runId !== '' ? parsed : null;
};

/**
 * Whether two commit names, either of which may be abbreviated, name the same commit.
 *
 * @param a - a commit name, full or abbreviated.
 * @param b - a commit name, full or abbreviated.
 * @returns `true` where the shorter is a prefix of the longer; an empty name matches nothing.
 */
export const sameHead = (a: string, b: string): boolean =>
  a !== '' && b !== '' && (a.length <= b.length ? b.startsWith(a) : a.startsWith(b));

/** How long a run whose pid is dead still counts as live, so a start is not repeated before the process shows. */
export const REVIEW_START_GRACE_MS = 30_000;

/** The most starts one head gets. */
export const REVIEW_START_BUDGET = 3;

/**
 * Whether a review run is live: it started inside `boundMs` plus
 * {@link REVIEW_START_GRACE_MS}, and its pid answers or it started inside
 * {@link REVIEW_START_GRACE_MS}. Past the bound and the grace the run is dead
 * whatever its pid answers.
 *
 * @param entry - the in-flight entry.
 * @param pidAlive - whether the entry's pid answers.
 * @param now - epoch milliseconds.
 * @param boundMs - the review run's bound in milliseconds: `plot-review` stops itself at it.
 * @returns `true` while the run counts as live.
 */
export const reviewRunLive = (entry: ReviewRunEntry, pidAlive: boolean, now: number, boundMs: number): boolean => {
  const age = now - entry.startedAt;
  return age < boundMs + REVIEW_START_GRACE_MS && (pidAlive || age < REVIEW_START_GRACE_MS);
};

export { reviewStartAllowed, REVIEW_BACKOFF_MS, type ReviewStart } from './head-start-budget.ts';
