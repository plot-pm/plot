/** One installed board extension, as the board's extension listing names it. */
export interface ReleaseOwnerListing {
  readonly id: string;
  readonly label: string;
  /** The board views the extension replaces; absent reads as none. */
  readonly replaces?: readonly string[];
}

/** What the Planning tab shows in place of its Release section. */
export type ReleaseSectionShown =
  | { readonly show: 'section' }
  | { readonly show: 'pointer'; readonly id: string; readonly label: string };

/**
 * Whether the Planning tab shows its Release section, or a pointer to the
 * extension tab that replaces it.
 *
 * @param listing - the extension listing the board shows, or `null` while it
 *   has not been read.
 * @returns `pointer` with the tab id and label of the first entry, in listing
 *   order, whose `replaces` holds `release`; `section` for `null` and for every
 *   listing in which no entry replaces `release`.
 */
export const releaseSectionShown = (listing: readonly ReleaseOwnerListing[] | null): ReleaseSectionShown => {
  const owner = listing?.find((entry) => entry.replaces?.includes('release') === true);
  return owner === undefined ? { show: 'section' } : { show: 'pointer', id: owner.id, label: owner.label };
};
