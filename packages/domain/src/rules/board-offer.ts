/**
 * The board question at the end of `/plot-init`: what to do with the answer,
 * and what a run of start attempts proves.
 */

/** The question `/plot-init` asks once, after its verify step. */
export const BOARD_OFFER_QUESTION = 'Set up the board and start it now?';

/** The line an unattended run prints in place of the question. */
export const BOARD_OFFER_UNASKED =
  `PLOT-UNASKED: ${BOARD_OFFER_QUESTION} — refused — a running process is a change to the operator's machine; nothing started, run /plot-board-setup then /plot-board --start`;

/** How many times a start is attempted before the board is reported broken. */
export const BOARD_START_ATTEMPTS = 2;

/** What the answer to the board question calls for. */
export type BoardOfferAction =
  /** No person is present: start nothing and print {@link BOARD_OFFER_UNASKED}. */
  | 'unasked'
  /** The person said no: print the two commands and start nothing. */
  | 'declined'
  /** The person said yes, or gave no answer: probe and start the board. */
  | 'start';

/**
 * Decides what the answer to the board question calls for.
 *
 * Yes is the default, so an absent answer starts the board. `unattended`
 * outranks every answer: a default-yes with nobody present would start a
 * process nobody agreed to.
 *
 * @param unattended - whether `PLOT_UNATTENDED=1` is set.
 * @param answer - the person's answer: `yes`, `no`, or `''` where none was given.
 * @returns the action.
 */
export const boardOfferAction = (unattended: boolean, answer: string): BoardOfferAction => {
  if (unattended) return 'unasked';
  return answer.trim().toLowerCase() === 'no' ? 'declined' : 'start';
};

/** What a sequence of start attempts proves. */
export type BoardStartVerdict =
  /** The attempt numbered `run` proved a board answering `/api/board`. */
  | { readonly verdict: 'answers'; readonly run: number }
  /** No attempt has proved one yet and an attempt remains. */
  | { readonly verdict: 'retry'; readonly run: number }
  /** Every attempt failed; `run` is the attempt the report describes. */
  | { readonly verdict: 'broken'; readonly run: number };

/**
 * Judges the start attempts made so far.
 *
 * A single failure is not a verdict: a cold first start can exceed the
 * fetch bound that a second start meets. The board is broken only once
 * {@link BOARD_START_ATTEMPTS} attempts have failed.
 *
 * @param proved - one entry per attempt, in order: `true` where that attempt
 *   proved a board answering `/api/board`.
 * @returns the verdict, naming the attempt it describes (1-based). With no
 *   attempts it answers `retry` for run 1.
 */
export const boardStartVerdict = (proved: readonly boolean[]): BoardStartVerdict => {
  const at = proved.indexOf(true);
  if (at !== -1) return { verdict: 'answers', run: at + 1 };
  if (proved.length < BOARD_START_ATTEMPTS) return { verdict: 'retry', run: proved.length + 1 };
  return { verdict: 'broken', run: proved.length };
};

/**
 * The sentence `plot-boardctl.sh --start` prints where the port it would use
 * is held by a board that serves a different checkout.
 */
export const ANOTHER_CHECKOUT_REFUSAL = 'it serves ANOTHER checkout';

/**
 * Whether a refused start names another checkout's board as the holder of its port.
 *
 * Only that holder earns a start on another port. A holder that answers no
 * `/api/board`, this checkout's own board, and a reason that cannot be read
 * all answer `false`.
 *
 * @param reason - the refused start's output, `''` where it named none.
 * @returns `true` where the output names another checkout's board.
 */
export const heldByAnotherCheckout = (reason: string): boolean => reason.includes(ANOTHER_CHECKOUT_REFUSAL);
