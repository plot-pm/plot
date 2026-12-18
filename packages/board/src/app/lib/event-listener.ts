/** The slice of `document` the visibility rule reads, so a test can substitute one. */
export interface PageLike {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Whether a page in this visibility state polls.
 *
 * A hidden page does not, so a forgotten background tab keeps no board
 * watched. A page with no visibility reading counts as shown.
 */
export const pageShown = (visibility: DocumentVisibilityState | undefined): boolean => visibility !== 'hidden';

/**
 * Run `start` while the page is shown, and the stop it returns while hidden.
 *
 * `start` runs at once when the page is shown, and again each time it shows
 * after a hide. With no page, `start` runs once and nothing stops it but the
 * returned function.
 *
 * @param page the page to watch; `undefined` counts as always shown
 * @param start begins the work and returns the function that ends it
 * @param onShow called after `start` each time the page shows after a hide
 * @returns a function that ends the work and removes the listener
 */
const whileShown = (page: PageLike | undefined, start: () => () => void, onShow?: () => void): (() => void) => {
  let stop: (() => void) | undefined;
  const apply = (): void => {
    const shown = pageShown(page?.visibilityState);
    if (shown && !stop) {
      stop = start();
      onShow?.();
    } else if (!shown && stop) {
      stop();
      stop = undefined;
    }
  };
  if (pageShown(page?.visibilityState)) stop = start();
  page?.addEventListener('visibilitychange', apply);
  return () => {
    page?.removeEventListener('visibilitychange', apply);
    stop?.();
    stop = undefined;
  };
};

/**
 * Call `poll` every `ms` milliseconds while the page is shown.
 *
 * A hidden page clears the interval. A page that shows again restores it and
 * polls once at once, because it read nothing while hidden.
 *
 * @param page the page to watch; `undefined` counts as always shown
 * @returns a function that clears the interval and removes the listener
 */
export const pollWhileShown = (page: PageLike | undefined, poll: () => void, ms: number): (() => void) =>
  whileShown(
    page,
    () => {
      const id = setInterval(poll, ms);
      return () => clearInterval(id);
    },
    poll,
  );
