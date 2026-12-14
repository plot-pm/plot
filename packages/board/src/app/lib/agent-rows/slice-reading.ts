import { sliceHold } from '@plot-pm/domain';
import { baseHoldReading } from '@plot-pm/domain/rules/slice-base';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import type { AgentRow, SliceVerdict, WaitingOn } from '../../../contract/schema.ts';

/** What a slice row says about itself, before its branch or its count speak. */
export interface SliceRowReading {
  /** Whether {@link sliceHold} holds the slice: every unsettled branch waits on an open `waits:`. */
  held: boolean;
  /** The slot-5 word, or `null` where the verdict itself is the word. */
  word: string | null;
  /** The note: the held branches' own notes, or the verdict's sentence. */
  note: string;
  /** The tone: `time` for a held `waiting` slice, `you` where only a plan edit clears it. */
  tone: WaitingOn | null;
  /** Whether the row offers a dispatch. */
  dispatch: boolean;
  /** Why the slice does not start here, where every branch row carries the domain's foreign reason; absent otherwise. */
  foreignReason?: string;
  /** The base hold's note, where every branch row carries `baseHold`; absent otherwise. */
  baseHold?: string;
}

/**
 * Reads a slice row's word, note, tone and dispatch gate from its verdict and
 * branch rows.
 *
 * A slice whose every branch row carries a `foreignReason` reads `foreign`,
 * with that reason as its note, and offers no dispatch. A slice whose every
 * branch row carries `baseHold` reads `held` with `baseHoldReading`'s note,
 * in the `you` tone, and offers no dispatch. A held slice reads
 * `waiting` with the held branches' notes joined by `; `. Any other slice
 * speaks its verdict.
 *
 * @param verdict - the slice's verdict, as the scan reports it.
 * @param rows - the slice's branch rows; `state` and `startability` feed {@link sliceHold}.
 * @returns the reading.
 */
export const sliceRowReading = (
  verdict: SliceVerdict | null,
  rows: readonly (Pick<AgentRow, 'branch' | 'state' | 'startability' | 'note'> & Partial<Pick<AgentRow, 'foreignReason' | 'baseHold'>>)[],
): SliceRowReading => {
  const foreign = rows.map((r) => r.foreignReason ?? '');
  if (foreign.length > 0 && foreign.every((r) => r !== '')) {
    const reason = [...new Set(foreign)].join('; ');
    return { held: false, word: 'foreign', note: reason, tone: null, dispatch: false, foreignReason: reason };
  }
  const based = baseHoldReading(rows);
  if (based !== null) return { held: true, word: 'held', note: based.note, tone: 'you', dispatch: based.dispatch, baseHold: based.note };
  const hold = sliceHold(
    verdict ?? '',
    rows.map((r) => ({ branch: r.branch, state: r.state, startability: r.startability })),
  );
  if (hold) {
    const note = rows
      .filter((r) => hold.held.includes(r.branch))
      .map((r) => r.note)
      .filter((n) => n !== '')
      .join('; ');
    return { held: true, word: 'waiting', note, tone: hold.blocked ? 'you' : 'time', dispatch: false };
  }
  switch (verdict) {
    case 'eligible':
      return { held: false, word: null, note: 'approved — nobody has taken it', tone: 'you', dispatch: true };
    case 'blocked':
      return { held: false, word: null, note: 'an earlier slice has to land first', tone: 'time', dispatch: false };
    case 'unapproved':
      return { held: false, word: null, note: 'the plan needs approving first', tone: 'you', dispatch: false };
    default:
      return { held: false, word: null, note: '', tone: null, dispatch: false };
  }
};

/**
 * The words a slice row shows for each open PR on its branches that the plan
 * names no PR for, read from the plan card's `progress.slicePrs`.
 *
 * @param facts - the plan card's facts; `null` or absent off-board.
 * @param branches - the slice's branch names.
 * @returns `#N not recorded in the plan` per such PR, joined by `; `, or `''`
 *   where the facts carry none or were not read.
 */
export const unrecordedPrWords = (
  facts: Pick<CardFacts, 'progress'> | null | undefined,
  branches: readonly string[],
): string =>
  (facts?.progress.slicePrs ?? [])
    .filter((pr) => !pr.recorded && branches.includes(pr.branch))
    .map((pr) => `#${pr.number} not recorded in the plan`)
    .join('; ');
