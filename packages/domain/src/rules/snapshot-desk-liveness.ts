/**
 * Splits a batch of desks into those the snapshot holds a worker reading for
 * and those it does not.
 *
 * @param worktrees - the desks, in batch order.
 * @param answers - the snapshot's state for each desk, in the same order;
 *   `undefined` where the snapshot holds no worker reading for it.
 * @returns the desks with no snapshot answer, in batch order; empty where the
 *   snapshot answers every desk.
 */
export const snapshotUnreadDesks = (
  worktrees: readonly string[],
  answers: readonly (string | undefined)[],
): string[] => worktrees.filter((_, i) => answers[i] === undefined);

/**
 * Merges the snapshot's answers with a live read of the desks it left unread.
 *
 * @param answers - the snapshot's state for each desk, `undefined` where it
 *   holds none.
 * @param live - the live read's states for the unread desks, in their order.
 *   A batch whose length differs from the number of unread desks, including
 *   `[]`, answers nothing.
 * @returns one state per desk: the snapshot's answer where it holds one, the
 *   live answer where the live batch answered, and `unknown` otherwise.
 */
export const snapshotDeskStates = (
  answers: readonly (string | undefined)[],
  live: readonly string[],
): string[] => {
  const unread = answers.filter((answer) => answer === undefined).length;
  const fill = live.length === unread ? live : [];
  let next = 0;
  return answers.map((answer) => answer ?? fill[next++] ?? 'unknown');
};
