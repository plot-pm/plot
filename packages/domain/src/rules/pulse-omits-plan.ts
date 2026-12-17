/**
 * Which plans the pulse leaves out of its walk: a finished plan, and a
 * Delivered plan whose work is live once it merges.
 *
 * @concept pulse-omits-plan
 */

export { pulseOmitsPlan, liveOnMerge } from './counted-slices.ts';
