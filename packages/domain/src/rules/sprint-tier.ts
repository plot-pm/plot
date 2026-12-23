/**
 * The tier cell of a Delivery tab row and of a Release delivery plan row, the tier order of rows, the grouping
 * mode of the Work items section, and the text of a tier heading, while the sprint filter is on.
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

/** The one-letter prefix of a tier. */
export type TierLetter = 'M' | 'S' | 'C';

const TIER_LETTER: Readonly<Record<ScopeTier, TierLetter>> = { must: 'M', should: 'S', could: 'C' };

const TIER_RANK: Readonly<Record<ScopeTier, number>> = { must: 0, should: 1, could: 2 };

/** The sort rank of an empty tier cell and of a row that shows no tier: after every tier. */
const NO_TIER_RANK = 3;

/** The tier a row reads under the sprint filter, and the sprint that gives it. */
export interface RowTier {
  readonly tier: ScopeTier;
  /** The title of the sprint that gives the tier. */
  readonly sprint: string;
}

/**
 * The tier cell of one row: the one-letter column at the start of the row while a tier shows.
 *
 * An empty cell (`key: null`) holds the column's space for a row that has no tier.
 */
export interface TierCell {
  /** The row's tier, or `null` for an empty cell. */
  readonly key: ScopeTier | null;
  /** `M`, `S` or `C`; `''` for an empty cell. */
  readonly letter: TierLetter | '';
  /** The cell's `title` and `aria-label`: `Must`, or `Must — <sprint>` where the row reads two or more sprints; `''` for an empty cell. */
  readonly label: string;
  /** The sort rank: 0 for Must, 1 for Should, 2 for Could, 3 for an empty cell. */
  readonly rank: number;
}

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
 * The tier of one row while the sprint filter is on.
 *
 * The tier is the strongest tier any selected sprint gives the plan; on a tie
 * the sprint first in `selected` names it. A plan under two tier headings of
 * one sprint keeps the stronger tier. A deferred member, a member with
 * `known: false` and a bare item give no tier.
 *
 * @param plan - the row's plan slug; `''` for a row with no plan.
 * @param selected - the sanitised sprint slugs `deliveryScope` gives as its selection; empty means the filter is off.
 * @param sprints - the Active sprints keyed by sprint slug.
 * @returns the tier and the title of the sprint that gives it, or `null` where the filter is off, the row has no plan, or no
 *   selected sprint gives the plan a tier. A selected slug that `sprints` does not hold gives no tier.
 */
export const tierOfRow = (
  plan: string,
  selected: readonly string[],
  sprints: ReadonlyMap<string, TierSprint>,
): RowTier | null => {
  if (plan === '' || selected.length === 0) return null;
  let best: RowTier | null = null;
  for (const slug of selected) {
    const sprint = sprints.get(slug);
    if (sprint === undefined) continue;
    const tier = strongestTier(plan, sprint);
    if (tier !== null && (best === null || TIER_STRENGTH[tier] > TIER_STRENGTH[best.tier])) best = { tier, sprint: sprint.title };
  }
  return best;
};

/**
 * The tier cell of a row from its tier reading.
 *
 * @param reading - the row's tier, or `null` for a row with no tier.
 * @param named - `true` where the row reads two or more sprints, so the label names the sprint.
 * @returns the cell; an empty cell where `reading` is `null`.
 */
export const tierCell = (reading: RowTier | null, named: boolean): TierCell => {
  if (reading === null) return { key: null, letter: '', label: '', rank: NO_TIER_RANK };
  const word = tierWord(reading.tier);
  return {
    key: reading.tier,
    letter: TIER_LETTER[reading.tier],
    label: named ? `${word} — ${reading.sprint}` : word,
    rank: TIER_RANK[reading.tier],
  };
};

/** One sprint of a Release delivery block, as {@link releaseRowTier} reads it. */
export interface ReleaseTierSprint {
  /** The sprint's slug, which the label names. */
  readonly slug: string;
  readonly members: readonly TierMember[];
}

/**
 * The tier cell of one plan row of the Release delivery table.
 *
 * The row reads the block's sprints that `selected` holds, by the rule of
 * {@link tierOfRow}. Where it reads two or more, the label names the sprint by
 * its slug: `Must — week-12-checkout`.
 *
 * @param plan - the row's plan slug.
 * @param selected - the sanitised sprint slugs `deliveryScope` gives as its selection; empty means the filter is off.
 * @param sprints - the Active sprints of the block: those whose release is the block's release, or the one sprint of a `my-sprint` block.
 * @returns `null` where the selection is empty, so no column shows; otherwise the cell, empty where no selected sprint of the block
 *   gives the plan a tier.
 */
export const releaseRowTier = (
  plan: string,
  selected: readonly string[],
  sprints: readonly ReleaseTierSprint[],
): TierCell | null => {
  if (selected.length === 0) return null;
  const chosen = new Set(selected);
  const bySlug = new Map<string, TierSprint>(
    sprints.filter((sp) => chosen.has(sp.slug)).map((sp) => [sp.slug, { title: sp.slug, members: sp.members }]),
  );
  return tierCell(tierOfRow(plan, [...bySlug.keys()], bySlug), bySlug.size > 1);
};

/**
 * The rows in tier order: Must, Should, Could, then the rows with no tier.
 *
 * The sort is stable, so rows of one tier keep the order they are given in.
 * A row whose cell is `null` sorts with the empty cells.
 *
 * @param rows - the rows in their stage order.
 * @param cellOf - the tier cell of a row.
 * @returns a new array; `rows` is not changed.
 */
export const tierOrdered = <T>(rows: readonly T[], cellOf: (row: T) => TierCell | null): T[] =>
  rows
    .map((row, at) => ({ row, at, rank: cellOf(row)?.rank ?? NO_TIER_RANK }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ row }) => row);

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
