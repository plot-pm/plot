/** A restart controller's answer, reduced to what {@link restartKept} reads. */
export type RestartAnswer =
  | { readonly kind: 'started' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed' };

/** Whether a stopped branch leaves the stopped-branches record or stays in it. */
export type RestartKept = 'done' | 'kept';

/** The refusals a later restart cannot answer differently: the branch reached review or has nothing left to restart. */
export const RESTART_FINAL_REFUSALS: readonly string[] = ['worker-finished', 'pr-open', 'reached-review', 'merged', 'no-work'];

/**
 * Classifies one restart answer for the stopped-branches record.
 *
 * @param answer - the restart controller's answer for one recorded branch.
 * @returns `done` for a started restart and for a refusal named in
 *   {@link RESTART_FINAL_REFUSALS}; `kept` for every other refusal, including
 *   `unattended` and `pr-unanswerable`, and for every `failed` answer.
 */
export const restartKept = (answer: RestartAnswer): RestartKept => {
  if (answer.kind === 'started') return 'done';
  if (answer.kind === 'refused' && RESTART_FINAL_REFUSALS.includes(answer.reason)) return 'done';
  return 'kept';
};
