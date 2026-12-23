import { droppedBackgroundLine } from './prompt-exit.ts';
/**
 * Whether a prompt's turn ended with the background work it started dropped,
 * and what the loop tells the agent when it resumes the turn.
 *
 * Two shapes are read. The harness's termination line, matched at the start
 * of a line by the prefix the caller supplies from the harness table. And a
 * closing line of the agent's last message that says it waits for a
 * background task, a notification or a `Monitor`; that shape is the agent's
 * prose, so it needs no harness pattern.
 */

/** The heading of the correction a dropped turn writes. */
export const BACKGROUND_DROP_HEADING = '## The last turn ended with its background work dropped';

/**
 * The correction the loop hands an agent whose turn dropped its background
 * work, once, before it resumes the session.
 *
 * @param line - the line {@link droppedBackgroundLine} found, verbatim.
 * @returns the correction as Markdown, without a trailing separator.
 */
export const backgroundDropCorrection = (line: string): string =>
  `${BACKGROUND_DROP_HEADING}\n\n` +
  `The run reported: ${line}\n\n` +
  'Your last turn ended while work it started in the background was still running, and that work ended with the turn: it is lost. Background tasks are now disabled. Read what the worktree holds, then finish the slice in the FOREGROUND: run every command and subagent in the foreground, commit, push and open the pull request. End the turn only when nothing you started is still running. A second turn that ends this way is handed to a person.';

export { droppedBackgroundLine } from './prompt-exit.ts';
