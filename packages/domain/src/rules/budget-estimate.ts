import type { SpendRate } from './budget-record.ts';

/**
 * The remaining count a bucket's display reads: the stated count where the reading carries one, else an estimate.
 *
 * The estimate is `max(0, limit - spent)`, where `spent` is the window's summed `entry.spent` from
 * {@link SpendRate.spent}. It applies only where the newest reading has basis `predicted`, a known `limit` and no
 * `remaining`. An `actual` reading and a `predicted` reading that states a `remaining` answer that count unchanged.
 * A missing reading, an `unknown` basis and an unknown limit answer null.
 *
 * Display only: the call gate and the cadence read {@link SpendRate.headroom}, never this.
 *
 * @param rate - one bucket's spend over its window.
 * @returns the remaining count to show, or null where none is known.
 */
export const estimatedRemaining = (rate: SpendRate): number | null => {
  const reading = rate.reading;
  if (reading === null || reading.basis === 'unknown') return null;
  if (reading.remaining !== null) return rate.headroom;
  if (reading.basis !== 'predicted' || reading.limit === null) return null;
  return Math.max(0, reading.limit - rate.spent);
};
