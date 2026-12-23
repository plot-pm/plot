/**
 * The board page's own addresses, relative to the path it is served under.
 *
 * A proxy can mount the board under a path and strip that path before it
 * forwards, as `tailscale serve --set-path /plot http://localhost:7777` does.
 * The board then answers `/api/board` for `/plot/api/board` and cannot tell
 * which path the page was opened at; the page can. Every address the page
 * requests or links goes through {@link boardUrl}, and every name it shares
 * with other pages of its origin goes through {@link boardScoped}.
 */

/**
 * The path the board page is served under, ending in `/`.
 *
 * The board serves its page only at `/` and `/index.html` of its own
 * namespace, so the page's path names its base. Leading slashes and
 * backslashes collapse to one `/`: the server also answers `//host/` with the
 * page, and a base of `//host/` would make every address protocol-relative,
 * on another origin.
 *
 * @param pathname - the page's `location.pathname`.
 * @returns a path on the page's own origin ending in `/`: `/` for `/` and `/index.html`;
 *   `/plot/` for `/plot`, `/plot/` and `/plot/index.html`.
 */
export const boardBaseOf = (pathname: string): string => {
  const dir = `/${pathname.replace(/\/index\.html$/, '/').replace(/^[/\\]+/, '')}`;
  return dir.endsWith('/') ? dir : `${dir}/`;
};

/**
 * The base of the page this code runs in, read at the moment of the call.
 *
 * @returns {@link boardBaseOf} of `location.pathname`, or `/` where there is no `location`.
 */
export const boardBase = (): string => (typeof location === 'undefined' ? '/' : boardBaseOf(location.pathname));

/**
 * An address under `base`.
 *
 * @param base - a base as {@link boardBaseOf} returns it.
 * @param address - a board route such as `/api/board` or `/plan/<file>`, or any other URL.
 * @returns `address` with `base` in place of its leading `/` where it is root-relative;
 *   any other value unchanged: an `https:` URL, a `//` URL, a `#` jump, an empty string.
 */
export const boardUrlAt = (base: string, address: string): string =>
  address.startsWith('/') && !address.startsWith('//') ? `${base}${address.slice(1)}` : address;

/**
 * An address under the base of the page this code runs in; at `/`, `address` itself.
 *
 * @param address - a board route such as `/api/board` or `/plan/<file>`, or any other URL.
 * @returns {@link boardUrlAt} of {@link boardBase}.
 */
export const boardUrl = (address: string): string => boardUrlAt(boardBase(), address);

/**
 * A name the page shares with other pages of its origin, made distinct per board.
 *
 * Web Locks, `BroadcastChannel` names, `localStorage` keys and a passkey's user
 * handle are per origin, and two boards behind one origin would share them.
 *
 * @param base - a base as {@link boardBaseOf} returns it.
 * @param name - the name a board at `/` uses.
 * @returns `name` at `/`, so a board at the root keeps what it stored; `<name>:<base>` under a path.
 */
export const boardScopedAt = (base: string, name: string): string => (base === '/' ? name : `${name}:${base}`);

/**
 * {@link boardScopedAt} for the page this code runs in.
 *
 * @param name - the name a board at `/` uses.
 * @returns the name for this page's base.
 */
export const boardScoped = (name: string): string => boardScopedAt(boardBase(), name);

/**
 * The address the board page should show for `pathname`.
 *
 * A proxy that strips its prefix answers `/plot` with the page and no redirect,
 * and an address the browser resolves against the page, such as a link in the
 * plan modal's `srcdoc`, would then lose the last segment of the prefix.
 *
 * @param pathname - the page's `location.pathname`.
 * @returns {@link boardBaseOf} of `pathname` where it differs from `pathname`; `null` where
 *   `pathname` is already its base or ends in `/index.html`.
 */
export const canonicalBoardPath = (pathname: string): string | null => {
  if (pathname.endsWith('/index.html')) return null;
  const base = boardBaseOf(pathname);
  return base === pathname ? null : base;
};
