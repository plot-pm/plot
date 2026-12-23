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

/**
 * The sprint filter's label for a sprint.
 *
 * @param title - the sprint's title.
 * @param state - the sprint's `State:` as written, such as `Planning`.
 * @returns the title alone for an Active sprint, and `<title> (<state>)`
 *   with the trimmed state for every other state.
 */
export const sprintOptionLabel = (title: string, state: string): string =>
  sprintIsActive(state) ? title : `${title} (${state.trim()})`;

/** The rank of each shown state in the sprint filter: Active first, Planning last. */
const OPTION_RANK: ReadonlyMap<string, number> = new Map([
  ['Active', 0],
  ['Committed', 1],
  ['Planning', 2],
]);

/**
 * Orders two sprints for the sprint filter: Active, then Committed, then
 * Planning, then by slug within a state. A state outside these three sorts
 * after Planning.
 *
 * @param a - one sprint's slug and `State:` as written.
 * @param b - the other sprint's slug and `State:` as written.
 * @returns a negative number where `a` comes first, a positive number where
 *   `b` comes first, and 0 where both share state and slug.
 */
export const compareSprintOptions = (
  a: { readonly slug: string; readonly state: string },
  b: { readonly slug: string; readonly state: string },
): number => {
  const rank = (state: string): number => OPTION_RANK.get(state.trim()) ?? OPTION_RANK.size;
  return rank(a.state) - rank(b.state) || a.slug.localeCompare(b.slug);
};
