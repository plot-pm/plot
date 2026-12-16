import type { HeaderCountPart, PersonCard, PlanLinkKey, PlanRowFacts, ReleaseDeliveryCount, ReleaseDeliveryHeader, ReleaseGroupView } from '@plot-pm/domain';
import type { ReleaseHoldView } from '@plot-pm/domain/entities/release-hold-person';
import type { ReleasePrReading } from '@plot-pm/domain/rules/release-approvable';
import type { TierLabel } from '@plot-pm/domain/rules/sprint-tier-groups';
import type { AgentRow } from '../../contract/schema.ts';

/** One plan row of the Release delivery section, with the item anchors its In flight lines link to. */
export interface PlanRowView extends PlanRowFacts {
  /** Slice name → the anchor of its placed item, for the slices that have one. */
  anchors: Record<string, string>;
  /** Slice name → the item id, for the Start action. */
  itemIds: Record<string, string>;
  /** The plan's file, for the plan card Start acts on; `''` where no row names one. */
  planFile: string;
  /** The plan name's link target, `planRoute(planFile)`; `''` where no row names a plan file. */
  href: string;
  /** The plan name with its ticket keys, `planReference`'s label: the cell's `title`. */
  label: string;
  /** The plan's ticket keys, each linked to its ticket before the plan link, which prints `plan` alone. */
  keys: readonly PlanLinkKey[];
  /** `releaseRowTier`'s label over the block's sprints, marked `secondary`; `null` where no sprint of the block gives the plan a tier. */
  tier: TierLabel | null;
}

/** One figure of the Release delivery header line, with the anchor of the plan row its link scrolls to. */
export interface ReleaseHeaderCountView extends ReleaseDeliveryCount {
  /** `releasePlanAnchor(target)`, or `null` for a count of 0. */
  anchor: string | null;
}

/** The Release delivery section's header line: `releaseDeliveryHeader` with anchors. */
export interface ReleaseHeaderView {
  scope: string;
  /** The one block's full header wording, ticket wording included, or `''` where the section holds several blocks or none. */
  title: string;
  counts: ReleaseHeaderCountView[];
  /** `releaseDeliveryHeader`'s five-state bar and the plans with a blocked slice, for the folded summary. */
  bar: ReleaseDeliveryHeader['bar'];
  blockedPlans: number;
}

/** One target release's block. */
export interface ReleaseBlockView {
  release: string;
  /** The sprint a group belongs to under the `my-sprint` scope, `''` for a release block. */
  sprint: string;
  /** The sprint's name where the scope holds several sprints, `''` otherwise. */
  name: string;
  header: string;
  /** The header's figures, each with its words: the same figures `header` prints, apart from the ticket wording. */
  counts: HeaderCountPart[];
  plans: PlanRowView[];
  /** One card per sprint owner of the release; empty where no sprint names the release. */
  cards: PersonCard[];
}

/** The Release group, the release rows it binds, and each bound row's PR reading. */
export interface ReleaseGroupOf {
  group: ReleaseGroupView;
  /** By work item id. */
  rows: Record<string, AgentRow>;
  /** Each release row's PR reading, by work item id, for `releaseStatusLine`. */
  prReading: Record<string, ReleasePrReading | null>;
  /** The person hold of a release; `null` or absent where the payload carried none. */
  hold?: ReleaseHoldView | null;
}
