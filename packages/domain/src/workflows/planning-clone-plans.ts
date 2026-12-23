import type { DeliveredInput } from '../entities/board-readings.ts';
import type { PlanEntry } from '../entities/plan-readings.ts';
import { answered, failed, type PortResult } from '../port-result.ts';
import type { PlanStore } from '../ports/plan-store.ts';
import type { Refs } from '../ports/refs.ts';
import { parsedPlans } from '../rules/parsed-plans.ts';
import { readDeliveredInputs } from './board-card-reads.ts';
import { readEstate } from './plan-walk-estate.ts';
import { resolveRecordRef } from './record-listing.ts';

/** What {@link readPlanningClonePlans} reads of a declared planning clone. */
export interface PlanningCloneSource {
  /** The planning repository as `owner/repo`. */
  repo: string;
  /** The clone's default branch; plans are read at `origin/<mainBranch>`. */
  mainBranch: string;
  /** The clone's own `Plan directory`. */
  planDir: string;
  /** The clone's own `Active index`. */
  activeDir: string;
  /** The clone's own `Delivered index`. */
  deliveredDir: string;
  /** The clone's own `Branch prefixes`, without a trailing slash. */
  prefixes: readonly string[];
  /** The clone's own `State branch`; `''` where it declares none. */
  stateBranch: string;
  /** The ref reader over the clone. */
  refs: Refs;
  /** The plan store over the clone at a ref. */
  plans: (ref: string) => PlanStore;
}

/** The plans a planning clone holds, in the shape the board's cards read. */
export interface PlanningClonePlans {
  /** The planning repository as `owner/repo`; every plan below lives there. */
  repo: string;
  /** The parsed plans: the default branch's, then each prefix branch's that the default branch lacks. */
  plans: readonly PlanEntry[];
  /** Plan path → the git author of the commit that first added it; empty where the authors did not read. */
  authors: Readonly<Record<string, string>>;
  /** Plan path → the verification inputs of each plan in phase `delivered`. */
  delivered: Readonly<Record<string, DeliveredInput>>;
}

/**
 * Reads a planning clone's plans from its refs, never from its working tree.
 *
 * Reads the estate at `origin/<mainBranch>` and the clone's prefix branches,
 * the authors of the default branch's plan files, and the Delivered inputs at
 * the clone's record ref. Fetches nothing.
 *
 * @param source - the clone, as the planning-clone reader answered it.
 * @returns the plans, or `failed` where the estate or the Delivered inputs do
 *   not read. An unread author list answers an empty map.
 */
export const readPlanningClonePlans = async (source: PlanningCloneSource): Promise<PortResult<PlanningClonePlans>> => {
  const main = `origin/${source.mainBranch}`;
  const estate = await readEstate(source.refs, source.plans(main), {
    mainBranch: source.mainBranch,
    planDir: source.planDir,
    activeDir: source.activeDir,
    deliveredDir: source.deliveredDir,
    prefixes: source.prefixes,
    stateBranch: source.stateBranch,
  });
  if (!estate.ok) return failed();
  const seen = new Set<string>();
  const found = estate.value.plans.filter(({ record }) => {
    if (seen.has(record.file)) return false;
    seen.add(record.file);
    return true;
  });
  const recordRef = (await resolveRecordRef(source.refs, { stateBranch: source.stateBranch, defaultBranch: source.mainBranch })).ref;
  const delivered = await readDeliveredInputs(
    source.refs,
    found.filter(({ blob }) => blob.source === 'main').map(({ blob, record }) => ({ record, sha: blob.sha })),
    recordRef,
  );
  if (!delivered.ok) return failed();
  const authors = await source.refs.planAuthors(main, source.planDir);
  return answered({
    repo: source.repo,
    plans: parsedPlans(found.map(({ record }) => record)),
    authors: authors.ok ? Object.fromEntries(authors.value) : {},
    delivered: delivered.value,
  });
};
