/** What {@link planHeadFold} reads of one Delivery plan head. */
export interface PlanHeadFoldReadings {
  /** The plan head's block key, which names its fold override. */
  key: string;
  /** `start` where every row of the plan is unbegun, else `progress`. */
  mode: 'start' | 'progress';
  /** Whether a `start` head draws a slice fold at all; a `progress` head ignores it. */
  sliceFold: boolean;
  /** Whether a row of the plan carries an exception. */
  exceptions: boolean;
  /** The number of slices the head holds. */
  slices: number;
}

/** What {@link planHeadFold} answers: whether the head's slices are on the page, and the override its caret toggles. */
export interface PlanHeadFold {
  /** `true` where the slices show, `false` where they are folded, `null` where the head has no fold. */
  shown: boolean | null;
  /** The override a click on the caret toggles, `open:<key>` or `shut:<key>`; `null` where the head has no fold. */
  toggleKey: string | null;
}

/**
 * Decides one Delivery plan head's fold: whether its slices show, and which override its caret toggles.
 *
 * A `start` head with no slice fold has no fold and answers `null` twice. A head with an exception, and a `progress`
 * head over fewer than two slices, is open by default: its caret toggles `shut:<key>`, and it shows unless that key is in
 * `overrides`. Every other head is folded by default: its caret toggles `open:<key>`, and it shows only where that key
 * is in `overrides`. An exception changes the default only; a person can still fold the head.
 *
 * @param readings - the head's mode, slice fold, exception and slice count, and its key.
 * @param overrides - the reader's fold overrides, keyed `open:<key>` and `shut:<key>`.
 * @returns the head's fold, both fields `null` or both set.
 */
export const planHeadFold = (readings: PlanHeadFoldReadings, overrides: ReadonlySet<string>): PlanHeadFold => {
  if (readings.mode === 'start' && !readings.sliceFold) return { shown: null, toggleKey: null };
  if (readings.exceptions || (readings.mode === 'progress' && readings.slices < 2)) {
    const toggleKey = `shut:${readings.key}`;
    return { shown: !overrides.has(toggleKey), toggleKey };
  }
  const toggleKey = `open:${readings.key}`;
  return { shown: overrides.has(toggleKey), toggleKey };
};
