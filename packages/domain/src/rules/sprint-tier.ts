/**
 * The tier label of a Delivery tab row and of a Release delivery plan row, the grouping mode of its Work items
 * section, and the text of a tier heading, while the sprint filter is on.
 *
 * @concept sprint-tier
 */
import { TIER_STRENGTH, type ScopeTier } from './release-scope.ts';
import type { CountedSlice } from './slice-states.ts';

/** One sprint member, as the payload's `SprintMemberSchema` carries it. */
export interface TierMember {
  /** The plan slug, or `''` for a bare item that names no plan. */
  readonly slug: string;
  readonly tier: ScopeTier | 'deferred';
  /** `false` where the board found no plan for the slug; absent reads as found. */
  readonly known?: boolean;
}

/** One Active sprint, as the tier rule reads it. */
export interface TierSprint {
  /** The sprint's title, which its chip shows as its label. */
  readonly title: string;
  readonly members: readonly TierMember[];
}

/** How the Work items section groups its rows. */
export type TierGrouping = 'tiers' | 'stages';

/** One plan under a tier heading: its phase and its counted slices. */
export interface TierPlanReading {
  /** The plan's phase, as the plan store reads it, e.g. `approved` or `delivered`. */
  readonly phase: string;
  /** The plan's counted slices, `[]` where it has none, `undefined` where nobody read them. */
  readonly slices: readonly CountedSlice[] | undefined;
}

const tierWord = (tier: ScopeTier): string => `${tier[0]!.toUpperCase()}${tier.slice(1)}`;

/**
 * The strongest tier a sprint gives a plan, or `null` where it names the plan in no tier.
 *
 * A deferred member and a member with `known: false` give no tier. A plan under
 * two tier headings keeps the stronger one, by `TIER_STRENGTH`.
 */
const strongestTier = (plan: string, sprint: TierSprint): ScopeTier | null => {
  let held: ScopeTier | null = null;
  for (const member of sprint.members) {
    if (member.slug !== plan || member.tier === 'deferred' || member.known === false) continue;
    if (held === null || TIER_STRENGTH[member.tier] > TIER_STRENGTH[held]) held = member.tier;
  }
  return held;
};

/**
 * The tier label of one row while the sprint filter is on.
 *
 * With one sprint selected the label is the bare tier: `Must`, `Should` or
 * `Could`. With two or more it is `<sprint title> · <Tier>`, for the strongest
 * tier any selected sprint gives the plan; on a tie the sprint first in
 * `selected` names it. A plan under two tier headings of one sprint keeps the
 * stronger tier. A deferred member, a member with `known: false` and a bare
 * item give no label.
 *
 * @param plan - the row's plan slug; `''` for a row with no plan.
 * @param selected - the sanitised sprint slugs `deliveryScope` gives as its selection; empty means the filter is off.
 * @param sprints - the Active sprints keyed by sprint slug.
 * @returns the label text, or `null` where the filter is off, the row has no plan, or no selected sprint gives the plan a tier.
 *   A selected slug that `sprints` does not hold gives no tier.
 */
export const tierOfRow = (
  plan: string,
  selected: readonly string[],
  sprints: ReadonlyMap<string, TierSprint>,
): string | null => {
  if (plan === '' || selected.length === 0) return null;
  let best: { tier: ScopeTier; title: string } | null = null;
  for (const slug of selected) {
    const sprint = sprints.get(slug);
    if (sprint === undefined) continue;
    const tier = strongestTier(plan, sprint);
    if (tier !== null && (best === null || TIER_STRENGTH[tier] > TIER_STRENGTH[best.tier])) best = { tier, title: sprint.title };
  }
  if (best === null) return null;
  return selected.length === 1 ? tierWord(best.tier) : `${best.title} · ${tierWord(best.tier)}`;
};

/** One sprint of a Release delivery block, as {@link releaseRowTier} reads it. */
export interface ReleaseTierSprint {
  /** The sprint's slug, which the label names. */
  readonly slug: string;
  readonly members: readonly TierMember[];
}

/**
 * The tier label of one plan row of the Release delivery table.
 *
 * With one sprint in the block the label is the bare tier: `Must`, `Should` or
 * `Could`. With two or more it is `<sprint slug> · <Tier>`, by the rule of
 * {@link tierOfRow} over the block's sprints, the sprint named by its slug.
 *
 * @param plan - the row's plan slug.
 * @param sprints - the Active sprints of the block: those whose release is the block's release, or the one sprint of a `my-sprint` block.
 * @returns the label text, or `null` where no sprint of the block gives the plan a tier.
 */
export const releaseRowTier = (plan: string, sprints: readonly ReleaseTierSprint[]): string | null => {
  const bySlug = new Map<string, TierSprint>(sprints.map((sp) => [sp.slug, { title: sp.slug, members: sp.members }]));
  return tierOfRow(plan, [...bySlug.keys()], bySlug);
};

/**
 * How the Work items section groups its rows.
 *
 * @param selected - the sanitised sprint slugs `deliveryScope` gives as its selection.
 * @returns `tiers` for exactly one selected sprint, `stages` for none and for two or more.
 */
export const tierGrouping = (selected: readonly string[]): TierGrouping =>
  selected.length === 1 ? 'tiers' : 'stages';

/**
 * The text of one tier heading: `<Tier> · <merged> of <total> merged`, e.g. `Must · 1 of 2 merged`.
 *
 * Each counted slice is one unit, merged where its merge answer is `merged`. A
 * plan with no slice is one unit, merged where its phase is `delivered` or
 * `released`. A plan whose slices nobody read is one unit that is not merged,
 * whatever its phase: a missing reading never counts as merged.
 *
 * @param tier - the heading's tier.
 * @param plans - the plans under the heading.
 * @returns the heading text.
 */
export const tierHeading = (tier: ScopeTier, plans: readonly TierPlanReading[]): string => {
  let merged = 0;
  let total = 0;
  for (const { phase, slices } of plans) {
    if (slices === undefined) {
      total += 1;
    } else if (slices.length === 0) {
      total += 1;
      const word = phase.trim().toLowerCase();
      if (word === 'delivered' || word === 'released') merged += 1;
    } else {
      total += slices.length;
      merged += slices.filter((s) => s.merge === 'merged').length;
    }
  }
  return `${tierWord(tier)} · ${merged} of ${total} merged`;
};
