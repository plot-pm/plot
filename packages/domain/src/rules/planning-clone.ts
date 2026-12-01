/**
 * Why a declared `Plan source` gives no plans to read.
 *
 * - `clone-unreadable`: the path holds no git repository that answers.
 * - `no-origin`: the clone has no `origin`, or its URL names no `owner/repo`.
 * - `no-default-branch`: the clone's `origin/<default>` does not resolve.
 * - `not-fetched`: this process has not fetched the clone yet.
 * - `fetch-failed`: the last fetch of the clone failed.
 * - `own-plans-unread`: this repository's own plans could not be read, so
 *   `two-homes` cannot be ruled out.
 * - `same-repository`: the clone is this repository.
 * - `two-homes`: this repository still holds an unfinished plan of its own.
 */
export type PlanningCloneRefusal =
  | 'clone-unreadable'
  | 'no-origin'
  | 'no-default-branch'
  | 'not-fetched'
  | 'fetch-failed'
  | 'own-plans-unread'
  | 'same-repository'
  | 'two-homes';

/** What the plan-source decision reads. */
export interface PlanningCloneFacts {
  /** The `Plan source` value as configured, trimmed; `''` where the key is absent. */
  configured: string;
  /** This repository as `owner/repo`, or `null` where its origin is unread. */
  thisRepo: string | null;
  /** Whether the clone answered as a git repository. */
  cloneReadable: boolean;
  /** The clone's repository as `owner/repo` from its origin URL, or `null`. */
  cloneRepo: string | null;
  /** The clone's default branch, or `''` where `origin/<default>` does not resolve. */
  cloneDefault: string;
  /** The last fetch of the clone: `ok`, `failed`, `none` (never fetched) or `skipped` (an offline read). */
  fetched: 'ok' | 'failed' | 'none' | 'skipped';
  /** How many unfinished plans this repository holds itself, or `null` where unread. */
  ownUnfinished: number | null;
}

/** The plan-source decision. */
export type PlanningCloneVerdict =
  | { kind: 'own' }
  | { kind: 'source'; root: string; repo: string; mainBranch: string }
  | { kind: 'unknown'; reason: PlanningCloneRefusal };

/**
 * Where a fleet reads its plans: this repository, or a declared planning clone.
 *
 * An absent key reads this repository's plans. A declared key reads the clone
 * only where every fact answers; otherwise the answer is `unknown` with the
 * reason by name, and a caller claims nothing on it. An unknown answer is
 * never this repository's own plans and never an empty plan list.
 *
 * The order of the checks is the order a person fixes them in: the clone
 * first, then its fetch, then the two refusals of a clone that reads.
 *
 * @param facts - what the caller read.
 * @returns the verdict.
 */
export const planningCloneVerdict = (facts: PlanningCloneFacts): PlanningCloneVerdict => {
  if (facts.configured === '') return { kind: 'own' };
  if (!facts.cloneReadable) return { kind: 'unknown', reason: 'clone-unreadable' };
  if (facts.cloneRepo === null) return { kind: 'unknown', reason: 'no-origin' };
  if (facts.fetched === 'none') return { kind: 'unknown', reason: 'not-fetched' };
  if (facts.fetched === 'failed') return { kind: 'unknown', reason: 'fetch-failed' };
  if (facts.cloneDefault === '') return { kind: 'unknown', reason: 'no-default-branch' };
  if (facts.thisRepo !== null && facts.thisRepo.toLowerCase() === facts.cloneRepo.toLowerCase()) {
    return { kind: 'unknown', reason: 'same-repository' };
  }
  if (facts.ownUnfinished === null) return { kind: 'unknown', reason: 'own-plans-unread' };
  if (facts.ownUnfinished > 0) return { kind: 'unknown', reason: 'two-homes' };
  return { kind: 'source', root: facts.configured, repo: facts.cloneRepo, mainBranch: facts.cloneDefault };
};

/**
 * One sentence naming why a declared `Plan source` reads no plans.
 *
 * @param reason - the refusal.
 * @param root - the configured path.
 * @returns the sentence, naming the path.
 */
export const planningCloneSentence = (reason: PlanningCloneRefusal, root: string): string => {
  switch (reason) {
    case 'clone-unreadable': return `Plan source ${root} is not a git repository that answers`;
    case 'no-origin': return `Plan source ${root} has no origin naming an owner/repo`;
    case 'no-default-branch': return `Plan source ${root} has no origin/<default> to read plans at`;
    case 'not-fetched': return `Plan source ${root} has not been fetched yet`;
    case 'fetch-failed': return `Plan source ${root} could not be fetched`;
    case 'own-plans-unread': return `Plan source ${root} is declared, and this repository's own plans could not be read`;
    case 'same-repository': return `Plan source ${root} is this repository`;
    case 'two-homes': return `Plan source ${root} is declared while this repository still holds an unfinished plan of its own`;
  }
};
