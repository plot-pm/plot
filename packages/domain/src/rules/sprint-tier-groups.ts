/**
 * The tier group of a Delivery tab Work items row, the label a row carries, and
 * the text of each tier group's heading, while the sprint filter is on.
 *
 * @concept sprint-tier
 */
import type { ScopeTier } from './release-scope.ts';
import { tierHeading, tierOfRow, type TierPlanReading, type TierSprint } from './sprint-tier.ts';

/** A Work items tier group: one of the three tiers, or `no-tier` for a row the selected sprint gives no tier. */
export type TierGroupKey = ScopeTier | 'no-tier';

/** The tier groups in the order the Work items section lists them. */
export const TIER_GROUP_ORDER: readonly TierGroupKey[] = ['must', 'should', 'could', 'no-tier'];

/** A row's tier label and its emphasis. A `secondary` label may hide where its row lacks room. */
export interface TierLabel {
  readonly text: string;
  readonly emphasis: 'secondary';
}

const TIER_OF_WORD: Readonly<Record<string, ScopeTier>> = { Must: 'must', Should: 'should', Could: 'could' };

/**
 * The tier label a row carries while the sprint filter is on.
 *
 * @param plan - the row's plan slug; `''` for a row with no plan.
 * @param selected - the sprint slugs `deliveryScope` gives as its selection.
 * @param sprints - the Active sprints keyed by sprint slug.
 * @returns the text {@link tierOfRow} gives, marked `secondary`; `null` where `tierOfRow` gives none.
 */
export const tierLabelOf = (
  plan: string,
  selected: readonly string[],
  sprints: ReadonlyMap<string, TierSprint>,
): TierLabel | null => {
  const text = tierOfRow(plan, selected, sprints);
  return text === null ? null : { text, emphasis: 'secondary' };
};

/**
 * The tier group a plan's rows land in, with exactly one sprint selected.
 *
 * The group is the tier {@link tierOfRow} names for the plan, so a row's group
 * and its label always agree.
 *
 * @param plan - the row's plan slug; `''` for a row with no plan.
 * @param selected - the sprint slugs `deliveryScope` gives as its selection.
 * @param sprints - the Active sprints keyed by sprint slug.
 * @returns the plan's tier; `no-tier` where the row has no plan, the sprint gives the plan no tier, or `selected` does not hold exactly one sprint.
 */
export const tierGroupOf = (
  plan: string,
  selected: readonly string[],
  sprints: ReadonlyMap<string, TierSprint>,
): TierGroupKey => {
  if (selected.length !== 1) return 'no-tier';
  const word = tierOfRow(plan, selected, sprints);
  return (word === null ? undefined : TIER_OF_WORD[word]) ?? 'no-tier';
};

/**
 * The heading text of one tier group, with exactly one sprint selected.
 *
 * A tier heading counts every plan the selected sprint puts in that tier, by
 * {@link tierGroupOf}, with {@link tierHeading}: `Must · 1 of 2 merged`. The
 * `no-tier` heading reads `No tier` and counts nothing.
 *
 * @param key - the group.
 * @param selected - the sprint slugs `deliveryScope` gives as its selection.
 * @param sprints - the Active sprints keyed by sprint slug.
 * @param readingOf - the phase and counted slices of a plan; `slices: undefined` where nobody read them.
 * @returns the heading text.
 */
export const tierGroupHeading = (
  key: TierGroupKey,
  selected: readonly string[],
  sprints: ReadonlyMap<string, TierSprint>,
  readingOf: (plan: string) => TierPlanReading,
): string => {
  if (key === 'no-tier') return 'No tier';
  const sprint = selected.length === 1 ? sprints.get(selected[0]!) : undefined;
  const plans = [...new Set((sprint?.members ?? []).map((m) => m.slug))]
    .filter((slug) => slug !== '' && tierGroupOf(slug, selected, sprints) === key);
  return tierHeading(key, plans.map(readingOf));
};
