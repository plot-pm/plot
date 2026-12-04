/** The words the parallel-agents control shows and announces. */
export interface ParallelAgentsCapText {
  /** The visible label and the control's accessible name. */
  readonly label: string;
  /** The value as a screen reader announces it. */
  readonly valueText: string;
}

/**
 * The words of the parallel-agents control. The label names the value as a
 * cap, so a reader does not take it for a count of running agents beside the
 * free count.
 *
 * @param count - the cap.
 * @returns the label and the value text.
 */
export const parallelAgentsCapText = (count: number): ParallelAgentsCapText => ({
  label: 'parallel agents cap',
  valueText: `${count} agents cap`,
});
