import type { ReleaseUnbooked } from './release-unbooked.ts';

/** The facts of one work item that the release placement reads. Every optional field is absent when nobody read it. */
export interface ReleaseItemReading {
  id: string;
  /** The item's kind; `release` stands for a release PR or a merged release. */
  kind: string;
  /** An approval the lifecycle needs from a person. */
  approvalOwed?: 'plan' | 'spike' | 'release';
  /** A merged release that still owes bookings: set only on a `release` item, absent where nobody read it. */
  unbooked?: ReleaseUnbooked;
}

/**
 * Whether a release card holds the item: a `release` item, or an item owing a
 * release approval, whose release owes no booking.
 *
 * @param item - the item's reading.
 * @returns `true` where the release cards hold the item and no other section does.
 */
export const releaseCardHolds = (item: ReleaseItemReading): boolean =>
  (item.kind === 'release' || item.approvalOwed === 'release') && item.unbooked === undefined;

/**
 * Whether the item is a merged release that still owes bookings.
 *
 * @param item - the item's reading.
 * @returns `true` for a `release` item with an `unbooked` reading.
 */
export const releaseOwesBooking = (item: ReleaseItemReading): boolean =>
  item.kind === 'release' && item.unbooked !== undefined;

/**
 * The ids of the items the release cards hold, in the order given.
 *
 * @param items - the work items as measured.
 * @returns the ids for which `releaseCardHolds` answers `true`.
 */
export const releaseItemIds = (items: readonly ReleaseItemReading[]): string[] =>
  items.filter(releaseCardHolds).map((item) => item.id);
