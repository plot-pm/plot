import { SprintStateSchema, type SprintState } from '../entities/sprint.ts';

/** The sprint states the board shows a card for. */
const SHOWN: ReadonlySet<SprintState> = new Set(SprintStateSchema.exclude(['Closed']).options);

/**
 * Whether the board shows a sprint with this state.
 *
 * @param state - the sprint's `State:` as written, such as `Planning`.
 * @returns `true` for `Planning`, `Committed` and `Active`; `false` for
 *   `Closed` and for a state `SprintStateSchema` does not admit.
 */
export const sprintIsShown = (state: string): boolean => {
  const parsed = SprintStateSchema.safeParse(state.trim());
  return parsed.success && SHOWN.has(parsed.data);
};

/**
 * Whether a sprint is Active.
 *
 * @param state - the sprint's `State:` as written, such as `Active`.
 * @returns `true` for `Active` alone; `false` for every other state and for
 *   a state `SprintStateSchema` does not admit.
 */
export const sprintIsActive = (state: string): boolean => {
  const parsed = SprintStateSchema.safeParse(state.trim());
  return parsed.success && parsed.data === SprintStateSchema.enum.Active;
};
