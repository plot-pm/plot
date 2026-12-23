/**
 * The hand-back a worker role's turn ended with.
 *
 * **A READING, NEVER A STATE.** `agentLoop` carries nothing between passes;
 * this is one more field the caller fills from the run just finished, read
 * only where `AgentRunResult.end` is `ran`.
 */
export type AgentHandBack =
  | { readonly next: 'checks'; readonly summary: string }
  | { readonly next: 'pushed'; readonly summary: string }
  | { readonly next: 'blocked'; readonly summary: string }
  | { readonly next: 'done'; readonly summary: string };

/**
 * The hand-back a board role's turn ended with.
 *
 * Distinguished from {@link AgentHandBack} by shape rather than by a shared
 * discriminant field: a board role's vocabulary (a written path, or a
 * done/refused outcome) has nothing in common with the worker's `next` enum,
 * so a reader tells the two apart with `'next' in handBack` /
 * `'written' in handBack` / `'outcome' in handBack`.
 */
export type BoardHandBack =
  | { readonly written: string; readonly summary: string }
  | { readonly outcome: 'done' | 'refused'; readonly summary: string };

/**
 * Why a run ended, mapped to the loop's existing vocabulary.
 *
 * `sdkRunExit` is what classifies an SDK result into one of these; a
 * `command` adapter answers `ran` or `unstarted` by exit status, as
 * `promptExit` already does.
 */
export type AgentRunEnd =
  | { readonly answer: 'unstarted'; readonly detail: string }
  /** A usage limit the loop may wait out; `resetEpoch` is the reset in epoch seconds. */
  | { readonly answer: 'wait'; readonly resetEpoch: number }
  | { readonly answer: 'end-limited'; readonly cause: 'no-reset' | 'past-bound' | 'no-progress' }
  | { readonly answer: 'bound' }
  | { readonly answer: 'turn-limit' }
  | { readonly answer: 'spend-limit' }
  /** The turn ended with its background work dropped; `line` is the output line that shows it. */
  | { readonly answer: 'dropped'; readonly line: string }
  | { readonly answer: 'ran'; readonly handBack: AgentHandBack | BoardHandBack | null };

