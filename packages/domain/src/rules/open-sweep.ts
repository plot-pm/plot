import type { PrIndex } from '../entities/pr-index.js';
import type { PrListing } from '../ports/host.js';

/** The shortest time between two open sweeps, in ms: one hour. */
export const OPEN_SWEEP_MS = 3_600_000;

/**
 * Whether an open sweep is due.
 *
 * @param lastAt - epoch ms of the last sweep, or null where none ran.
 * @param now - the clock in epoch ms.
 * @returns true where no sweep ran or the last one is at least {@link OPEN_SWEEP_MS} old.
 */
export const openSweepDue = (lastAt: number | null, now: number): boolean =>
  lastAt === null || now - lastAt >= OPEN_SWEEP_MS;

/**
 * Whether an open listing holds every PR the host holds open.
 *
 * @param listing - the host's answer to an unwindowed open listing.
 * @returns true where it answered `whole` for `open`, or answered with no rows and no refusal.
 */
const listingIsWhole = (listing: PrListing): boolean =>
  listing.answer === 'answered'
  && (listing.complete.open === 'whole' || (listing.rows.length === 0 && listing.refusal === null));

/**
 * The numbers of the stored OPEN rows, draft included, that a whole open listing does not hold.
 *
 * @param held - the PR index, or null where none is held.
 * @param listing - the host's answer to an unwindowed open listing.
 * @returns the numbers, highest first; empty where the store is null or the listing is not whole.
 */
export const vanishedOpenNumbers = (held: PrIndex | null, listing: PrListing): number[] => {
  if (held === null || !listingIsWhole(listing)) return [];
  const listed = new Set(listing.rows.map((row) => row.number));
  return [...new Set(held.rows.filter((row) => row.state === 'OPEN' && !listed.has(row.number)).map((row) => row.number))]
    .sort((a, b) => b - a);
};
