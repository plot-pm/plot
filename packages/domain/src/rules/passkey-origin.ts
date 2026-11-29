import { LOCAL_RP_ID } from '../entities/passkey.js';

/** An origin that may carry a passkey, and the relying party id its credential binds to. */
export interface PasskeySite {
  /** The relying party id: `localhost`, or the host of a declared `https://` origin. */
  readonly rpId: string;
  /** The exact origin, `http://localhost:<port>` or the declared origin. */
  readonly origin: string;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The declared origins that may carry a passkey of their own.
 *
 * @param declared - the origins `PLOT_BOARD_ORIGINS` declares.
 * @returns each declared `https://` origin whose host is a name: not an IP address and not `localhost`.
 * An `http://` origin, an IP address and an entry that does not parse are dropped.
 */
export const passkeyOrigins = (declared: readonly string[]): string[] =>
  declared.filter((origin) => {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return false;
    }
    if (url.protocol !== 'https:' || url.origin !== origin) return false;
    const host = url.hostname;
    return host !== LOCAL_RP_ID && !IPV4.test(host) && !host.startsWith('[');
  });

/**
 * The passkey site of an origin.
 *
 * @param origin - the page's origin or the request's `Origin` header.
 * @param port - the board's port.
 * @param declared - the origins `PLOT_BOARD_ORIGINS` declares.
 * @returns `{ rpId: 'localhost' }` for `http://localhost:<port>`, `{ rpId: <host> }` for an origin
 * {@link passkeyOrigins} keeps, and `null` for every other origin, which keeps the `localhost` limit.
 */
export const passkeySiteOf = (origin: string | undefined, port: number, declared: readonly string[]): PasskeySite | null => {
  if (origin === undefined) return null;
  if (origin === `http://localhost:${port}`) return { rpId: LOCAL_RP_ID, origin };
  if (!passkeyOrigins(declared).includes(origin)) return null;
  return { rpId: new URL(origin).hostname, origin };
};

/** The headers a forwarding proxy adds; `tailscale serve` adds the first three and `Tailscale-User-*`. */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'via'];

/**
 * Whether a request may issue an enrolment code.
 *
 * @param headers - the request's headers, lower-case names as Node reads them.
 * @param port - the board's port.
 * @returns `true` only where `Origin` is `http://localhost:<port>`, `Host` is `localhost:<port>`, and the
 * request carries no forwarding header (`X-Forwarded-*`, `Forwarded`, `Via`, `Tailscale-*`). An absent
 * `Origin` answers `false`.
 */
export const enrolmentFromLocal = (headers: Readonly<Record<string, string | string[] | undefined>>, port: number): boolean => {
  if (headers.origin !== `http://localhost:${port}`) return false;
  if (headers.host !== `localhost:${port}`) return false;
  return !Object.keys(headers).some((name) => FORWARDED.includes(name.toLowerCase()) || name.toLowerCase().startsWith('tailscale-'));
};
